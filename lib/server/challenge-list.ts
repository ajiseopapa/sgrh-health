// 챌린지 목록(공개 화면·내 현황 공용) — 연 사람 이름, 모임 안내, 참여 인원
// 로그인한 직원에게는 참여자 이름도 보여 줍니다(같이 할 사람을 보고 참여하도록). 비로그인에는 인원 수만.
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays, challengeProgress, challengeStatus, ChallengeRow, DayCredit, readAllRows } from './engagement'

type Row = ChallengeRow & { created_by?: string | null; meetup?: string | null }

export interface ListedChallenge extends ChallengeRow {
  status: 'upcoming' | 'active' | 'ended'
  participants: number
  meetup: string | null
  creator: string | null // 연 직원 이름(관리자가 연 챌린지는 null)
  mine: boolean          // 내가 연 챌린지
  award: boolean         // 시상 챌린지 = 관리자가 연 챌린지(직원이 연 건 시상 없음)
  exerciseType: string | null // 거리 챌린지의 종목 이름(043)
  joined?: boolean
  progress?: number | null
  members?: string[]     // 로그인했을 때만: 참여자 이름(먼저 참여한 순)
}

export async function listChallenges(
  db: SupabaseClient,
  today: string,
  viewer?: { employeeId: string; credits: DayCredit[] },
): Promise<ListedChallenge[]> {
  // select('*') — 040 전 DB(created_by·meetup 칸 없음)에서도 그대로 동작
  const { data: chs } = await db.from('challenges').select('*').gte('end_date', addDays(today, -30)).order('start_date')
  const rows = (chs ?? []) as Row[]
  const ids = rows.map((c) => c.id)
  const parts = ids.length
    ? await readAllRows<{ challenge_id: string; employee_id: string; joined_at: string }>(
        () => db.from('challenge_participants').select('challenge_id, employee_id, joined_at').in('challenge_id', ids),
        ['challenge_id', 'employee_id'],
      )
    : []

  const needNames = new Set<string>()
  for (const c of rows) if (c.created_by) needNames.add(c.created_by)
  if (viewer) for (const p of parts) needNames.add(p.employee_id)
  const typeIds = Array.from(new Set(rows.map((c) => c.exercise_type_id).filter((x): x is string => !!x)))
  const typeNames = new Map<string, string>()
  if (typeIds.length) for (const t of (await db.from('exercise_types').select('id, name').in('id', typeIds)).data ?? []) typeNames.set(t.id, t.name)
  const names = new Map<string, string>()
  if (needNames.size) {
    const { data: emps } = await db.from('employees').select('id, name').in('id', Array.from(needNames))
    for (const e of emps ?? []) names.set(e.id, e.name)
  }

  return rows.map((c) => {
    const ps = parts.filter((p) => p.challenge_id === c.id).sort((a, b) => a.joined_at.localeCompare(b.joined_at))
    const joined = !!viewer && ps.some((p) => p.employee_id === viewer.employeeId)
    const { created_by, meetup, ...base } = c
    return {
      ...base,
      status: challengeStatus(c, today),
      participants: ps.length,
      meetup: meetup ?? null,
      creator: created_by ? names.get(created_by) ?? null : null,
      mine: !!viewer && created_by === viewer.employeeId,
      award: !created_by,
      exerciseType: c.exercise_type_id ? typeNames.get(c.exercise_type_id) ?? '지워진 종목' : null,
      ...(viewer
        ? {
            joined,
            progress: joined ? challengeProgress(c, viewer.credits, today) : null,
            members: ps.map((p) => names.get(p.employee_id)).filter((n): n is string => !!n),
          }
        : {}),
    }
  })
}
