import { NextRequest, NextResponse } from 'next/server'
import { serverDb } from '@/lib/server/db'
import { checkDistanceType, isDistanceNotReady, parseChallenge } from '@/lib/server/challenge-input'
import { fail, guardAdminWrite, handle, ok, readJson, requireAdmin, writeAudit } from '@/lib/server/guard'
import { challengeProgress, challengeStatus, ChallengeRow, dailyCredits, kstToday, loadLogs, readAllRows } from '@/lib/server/engagement'

export const dynamic = 'force-dynamic'

// 관리자: 챌린지 목록 + 참여 인원·달성 인원
export const GET = handle(async () => {
  const admin = await requireAdmin()
  if (admin instanceof NextResponse) return admin
  const db = serverDb()
  const today = kstToday()
  const [{ data: chs }, parts] = await Promise.all([
    db.from('challenges').select('*').order('start_date', { ascending: false }),
    readAllRows<{ challenge_id: string; employee_id: string }>(() => db.from('challenge_participants').select('challenge_id, employee_id'), ['challenge_id', 'employee_id']),
  ])
  const list = (chs ?? []) as ChallengeRow[]
  const minStart = list.reduce((m, c) => (c.start_date < m ? c.start_date : m), today)
  const credits = list.length ? dailyCredits(await loadLogs(db, { from: minStart })) : []
  // 직원이 연 챌린지(040 created_by)는 연 사람 이름을 함께
  const creatorIds = Array.from(new Set(list.map((c) => (c as { created_by?: string | null }).created_by).filter((x): x is string => !!x)))
  const typeIds = Array.from(new Set(list.map((c) => c.exercise_type_id).filter((x): x is string => !!x)))
  const typeNames = new Map<string, string>()
  if (typeIds.length) for (const t of (await db.from('exercise_types').select('id, name').in('id', typeIds)).data ?? []) typeNames.set(t.id, t.name)
  const names = new Map<string, string>()
  if (creatorIds.length) for (const e of (await db.from('employees').select('id, name').in('id', creatorIds)).data ?? []) names.set(e.id, e.name)
  // 시상용: 달성자 이름·사번·지금 부서(퇴사자는 표시만, 추첨에서 뺌)
  const partIds = Array.from(new Set(parts.map((p) => p.employee_id)))
  const people = new Map<string, { id: string; name: string; number: string; dept: string | null; retired: boolean }>()
  if (partIds.length) {
    const [emps, open, depts] = await Promise.all([
      readAllRows<{ id: string; name: string; employee_number: string; left_at: string | null }>(() => db.from('employees').select('id, name, employee_number, left_at').in('id', partIds), ['id']),
      readAllRows<{ employee_id: string; department_id: string }>(() => db.from('employee_departments').select('employee_id, department_id').is('end_date', null).in('employee_id', partIds), ['employee_id']),
      db.from('departments').select('id, name').then((r) => (r.data ?? []) as { id: string; name: string }[]),
    ])
    const deptName = new Map(depts.map((d) => [d.id, d.name]))
    const deptOf = new Map(open.map((o) => [o.employee_id, deptName.get(o.department_id) ?? null]))
    for (const e of emps) people.set(e.id, { id: e.id, name: e.name, number: e.employee_number, dept: deptOf.get(e.id) ?? null, retired: !!e.left_at })
  }
  return ok({
    challenges: list.map((c) => {
      const ps = parts.filter((p) => p.challenge_id === c.id)
      const winners = ps.filter((p) => challengeProgress(c, credits.filter((x) => x.employeeId === p.employee_id), today) >= c.target)
      const by = (c as { created_by?: string | null }).created_by
      return {
        ...c, status: challengeStatus(c, today), participants: ps.length, achieved: winners.length,
        creator: by ? names.get(by) ?? '퇴사·삭제된 직원' : null,
        creatorId: by ?? null,
        award: !by,
        exerciseType: c.exercise_type_id ? typeNames.get(c.exercise_type_id) ?? '지워진 종목' : null,
        achievers: winners
          .map((p) => people.get(p.employee_id))
          .filter((x): x is NonNullable<typeof x> => !!x)
          .sort((x, y) => x.name.localeCompare(y.name, 'ko')),
      }
    }),
  })
})

export const POST = handle(async (req: NextRequest) => {
  const g = await guardAdminWrite(req)
  if (g) return g
  const p = parseChallenge(await readJson<Record<string, unknown>>(req))
  if ('error' in p) return fail(400, p.error as string)
  const db = serverDb()
  const typeErr = await checkDistanceType(db, p.value)
  if (typeErr) return fail(400, typeErr)
  const { data, error } = await db.from('challenges').insert(p.value).select('*').single()
  if (error && p.value.metric === 'distance' && isDistanceNotReady(error.code)) return fail(503, '거리 챌린지는 준비 중이에요. (DB 043 실행 필요)')
  if (error) throw new Error('CHALLENGE_CREATE_FAILED')
  await writeAudit({ table: 'challenges', recordId: data.id, action: 'insert', actorType: 'admin', after: data })
  return ok({ challenge: data })
})
