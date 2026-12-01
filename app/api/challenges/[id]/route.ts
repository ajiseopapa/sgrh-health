import { NextRequest, NextResponse } from 'next/server'
import { serverDb } from '@/lib/server/db'
import { checkCsrf, fail, handle, limitWrites, ok, readJson, requireEmployee, writeAudit } from '@/lib/server/guard'
import { UUID_RE, cleanText } from '@/lib/server/validate'
import { addDays, challengeStatus, ChallengeRow, kstToday } from '@/lib/server/engagement'
import { parseMeetup } from '@/lib/server/challenge-input'

export const dynamic = 'force-dynamic'

type Row = ChallengeRow & { created_by?: string | null }

/** 연 사람 본인인지 확인하고 챌린지를 돌려줍니다 */
async function ownChallenge(req: NextRequest, id: string) {
  const csrf = checkCsrf(req)
  if (csrf) return csrf
  const limited = await limitWrites(req)
  if (limited) return limited
  const auth = await requireEmployee()
  if (auth instanceof NextResponse) return auth
  if (!UUID_RE.test(id)) return fail(400, '요청 형식이 올바르지 않아요.')
  const db = serverDb()
  const { data } = await db.from('challenges').select('*').eq('id', id).maybeSingle()
  const c = data as Row | null
  if (!c) return fail(404, '챌린지를 찾을 수 없어요.')
  if (!c.created_by || c.created_by !== auth.employeeId) return fail(403, '연 사람만 바꿀 수 있어요.')
  return { db, auth, c }
}

// 연 사람: 이름·설명·모임 안내 고치기, 또는 지금 끝내기(endNow)
// 기준·목표·기간은 참여자 사이 규칙이라 바꾸지 않음(바꾸려면 끝내고 새로 열기)
export const PATCH = handle(async (req: NextRequest, { params }: { params: { id: string } }) => {
  const r = await ownChallenge(req, params.id)
  if (r instanceof NextResponse) return r
  const { db, auth, c } = r
  const today = kstToday()
  if (challengeStatus(c, today) === 'ended') return fail(400, '이미 끝난 챌린지예요.')

  const body = await readJson<Record<string, unknown>>(req)
  let patch: Record<string, unknown>
  if (body?.endNow === true) {
    const end = addDays(today, -1) >= c.start_date ? addDays(today, -1) : c.start_date
    patch = { end_date: end, closed: true }
  } else {
    const title = cleanText(body?.title, 40)
    if (!title) return fail(400, '챌린지 이름을 입력해주세요. (40자까지)')
    const desc = typeof body?.description === 'string' ? body.description.trim() : ''
    if (desc.length > 200) return fail(400, '설명은 200자까지 쓸 수 있어요.')
    const m = parseMeetup(body?.meetup)
    if ('error' in m) return fail(400, m.error)
    patch = { title, description: desc || null, meetup: m.value }
  }
  const { data, error } = await db.from('challenges').update(patch).eq('id', c.id).select('*').single()
  if (error) throw new Error('CHALLENGE_UPDATE_FAILED')
  await writeAudit({ table: 'challenges', recordId: c.id, action: 'update', actorType: 'employee', actorEmployeeId: auth.employeeId, before: c, after: data })
  return ok({ challenge: data })
})

// 연 사람: 지우기 — 나 말고 참여한 사람이 없을 때만 (있으면 '지금 끝내기')
export const DELETE = handle(async (req: NextRequest, { params }: { params: { id: string } }) => {
  const r = await ownChallenge(req, params.id)
  if (r instanceof NextResponse) return r
  const { db, auth, c } = r
  const { data: ps } = await db.from('challenge_participants').select('employee_id').eq('challenge_id', c.id)
  if ((ps ?? []).some((p) => p.employee_id !== auth.employeeId)) return fail(400, '함께 참여한 사람이 있어 지울 수 없어요. 대신 끝낼 수 있어요.')
  const { error } = await db.from('challenges').delete().eq('id', c.id)
  if (error) throw new Error('CHALLENGE_DELETE_FAILED')
  await writeAudit({ table: 'challenges', recordId: c.id, action: 'delete', actorType: 'employee', actorEmployeeId: auth.employeeId, before: c })
  return ok({ deleted: true })
})
