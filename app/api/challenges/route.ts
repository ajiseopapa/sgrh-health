import { NextRequest, NextResponse } from 'next/server'
import { serverDb } from '@/lib/server/db'
import { checkCsrf, fail, handle, limitWrites, ok, readJson, requireEmployee, writeAudit } from '@/lib/server/guard'
import { addDays, challengeStatus, ChallengeRow, kstToday } from '@/lib/server/engagement'
import { listChallenges } from '@/lib/server/challenge-list'
import { checkDistanceType, isDistanceNotReady, isMissingColumn, OPEN_LIMIT, parseChallenge, parseMeetup } from '@/lib/server/challenge-input'

export const dynamic = 'force-dynamic'

// 공개: 진행 중·예정·최근 끝난 챌린지와 참여 인원 수 (누가 참여했는지는 내보내지 않음)
// 내 진행률·참여자 이름은 로그인 후 /api/me/engagement 에서 받습니다.
export const GET = handle(async () => {
  const today = kstToday()
  return ok({ today, challenges: await listChallenges(serverDb(), today) })
})

// 직원 누구나 챌린지 열기 — 연 사람은 자동으로 참여
export const POST = handle(async (req: NextRequest) => {
  const csrf = checkCsrf(req)
  if (csrf) return csrf
  const limited = await limitWrites(req)
  if (limited) return limited
  const auth = await requireEmployee()
  if (auth instanceof NextResponse) return auth

  const body = await readJson<Record<string, unknown>>(req)
  const p = parseChallenge(body)
  if ('error' in p) return fail(400, p.error as string)
  const m = parseMeetup(body?.meetup)
  if ('error' in m) return fail(400, m.error)

  const today = kstToday()
  const v = p.value
  if (v.start_date < today) return fail(400, '시작일은 오늘부터 고를 수 있어요.')
  if (v.start_date > addDays(today, OPEN_LIMIT.maxStartAheadDays)) return fail(400, `시작일은 ${OPEN_LIMIT.maxStartAheadDays}일 안으로 골라주세요.`)
  if (v.end_date > addDays(v.start_date, OPEN_LIMIT.maxDays - 1)) return fail(400, '기간은 최대 3달까지예요.')

  const db = serverDb()
  const typeErr = await checkDistanceType(db, v)
  if (typeErr) return fail(400, typeErr)
  const { data: mineOpen, error: readErr } = await db.from('challenges').select('*').eq('created_by', auth.employeeId).gte('end_date', today)
  if (readErr) {
    if (isMissingColumn(readErr.code)) return fail(503, '챌린지 열기는 준비 중이에요.') // 040 전
    throw new Error('CHALLENGE_READ_FAILED')
  }
  const openCount = ((mineOpen ?? []) as ChallengeRow[]).filter((c) => challengeStatus(c, today) !== 'ended').length
  if (openCount >= OPEN_LIMIT.maxOpenPerEmployee) return fail(400, `챌린지는 한 사람이 ${OPEN_LIMIT.maxOpenPerEmployee}개까지 열어 둘 수 있어요. 끝난 뒤 다시 열어주세요.`)

  const { data, error } = await db.from('challenges').insert({ ...v, meetup: m.value, created_by: auth.employeeId }).select('*').single()
  if (error) {
    if (v.metric === 'distance' && isDistanceNotReady(error.code)) return fail(503, '거리 챌린지는 준비 중이에요. 다른 기준으로 열어 주세요.')
    if (isMissingColumn(error.code)) return fail(503, '챌린지 열기는 준비 중이에요.')
    throw new Error('CHALLENGE_CREATE_FAILED')
  }
  await db.from('challenge_participants').upsert({ challenge_id: data.id, employee_id: auth.employeeId }, { onConflict: 'challenge_id,employee_id', ignoreDuplicates: true })
  await writeAudit({ table: 'challenges', recordId: data.id, action: 'insert', actorType: 'employee', actorEmployeeId: auth.employeeId, after: data })
  return ok({ challenge: data })
})
