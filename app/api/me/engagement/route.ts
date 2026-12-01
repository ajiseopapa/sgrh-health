import { NextResponse } from 'next/server'
import { serverDb } from '@/lib/server/db'
import { handle, ok, requireEmployee } from '@/lib/server/guard'
import { employeeOverview } from '@/lib/server/engagement'
import { listChallenges } from '@/lib/server/challenge-list'

export const dynamic = 'force-dynamic'

// 도전 화면용 내 현황: 이번 주 기록·목표·연속·배지·내가 볼 수 있는 챌린지 진행률
// 본인 세션의 직원 ID만 씁니다(다른 직원 ID를 받지 않음).
export const GET = handle(async () => {
  const auth = await requireEmployee()
  if (auth instanceof NextResponse) return auth
  const db = serverDb()
  const o = await employeeOverview(db, auth.employeeId)
  const challenges = await listChallenges(db, o.today, { employeeId: auth.employeeId, credits: o.credits })

  const { credits: _omit, ...rest } = o
  void _omit
  return ok({ ...rest, challenges })
})
