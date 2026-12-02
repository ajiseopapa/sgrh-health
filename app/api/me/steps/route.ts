import { NextRequest, NextResponse } from 'next/server'
import { serverDb } from '@/lib/server/db'
import { checkCsrf, handle, limitWrites, ok, requireEmployee, writeAudit } from '@/lib/server/guard'
import { STEPS_NOT_READY, addDays, hashStepToken, newStepToken, seoulDate } from '@/lib/server/steps'

export const dynamic = 'force-dynamic'

// 내 걸음 수 연동 — 본인만
//  GET    → { ready, linked, lastUsedAt, today, days:[{date, steps}] 최근 7일 }
//  POST   → 새 연동 코드 발급 { token } — 원문은 이때 한 번만 보여 줌(서버엔 해시만). 옛 코드는 무효
//  DELETE → 연동 끊기(코드 삭제, 쌓인 걸음 수는 남김)
export const GET = handle(async () => {
  const auth = await requireEmployee()
  if (auth instanceof NextResponse) return auth
  const db = serverDb()
  const { data: link, error } = await db.from('step_tokens').select('created_at, last_used_at').eq('employee_id', auth.employeeId).maybeSingle()
  if (error) {
    if (STEPS_NOT_READY.has(error.code)) return ok({ ready: false })
    throw new Error('STEP_LINK_LOAD_FAILED')
  }
  const today = seoulDate()
  const from = addDays(today, -6)
  const { data: rows, error: rErr } = await db.from('step_logs').select('day, steps')
    .eq('employee_id', auth.employeeId).gte('day', from).lte('day', today)
  if (rErr) throw new Error('STEP_LOGS_LOAD_FAILED')
  const map = new Map((rows ?? []).map((r: { day: string; steps: number }) => [r.day, r.steps]))
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(from, i)
    return { date, steps: map.get(date) ?? null }
  })
  return ok({ ready: true, linked: !!link, lastUsedAt: link?.last_used_at ?? null, today, days })
})

export const POST = handle(async (req: NextRequest) => {
  const csrf = checkCsrf(req)
  if (csrf) return csrf
  const limited = await limitWrites(req)
  if (limited) return limited
  const auth = await requireEmployee()
  if (auth instanceof NextResponse) return auth
  const token = newStepToken()
  const { error } = await serverDb().from('step_tokens').upsert(
    { employee_id: auth.employeeId, token_hash: hashStepToken(token), created_at: new Date().toISOString(), last_used_at: null },
    { onConflict: 'employee_id' },
  )
  if (error) {
    if (STEPS_NOT_READY.has(error.code)) return ok({ ready: false })
    throw new Error('STEP_TOKEN_SAVE_FAILED')
  }
  await writeAudit({ table: 'step_tokens', recordId: null, action: 'insert', actorType: 'employee', actorEmployeeId: auth.employeeId })
  return ok({ ready: true, token })
})

export const DELETE = handle(async (req: NextRequest) => {
  const csrf = checkCsrf(req)
  if (csrf) return csrf
  const auth = await requireEmployee()
  if (auth instanceof NextResponse) return auth
  const { error } = await serverDb().from('step_tokens').delete().eq('employee_id', auth.employeeId)
  if (error && !STEPS_NOT_READY.has(error.code)) throw new Error('STEP_TOKEN_DELETE_FAILED')
  await writeAudit({ table: 'step_tokens', recordId: null, action: 'delete', actorType: 'employee', actorEmployeeId: auth.employeeId })
  return ok({})
})
