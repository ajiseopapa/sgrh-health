import { NextRequest } from 'next/server'
import { serverDb } from '@/lib/server/db'
import { UUID_RE } from '@/lib/server/validate'
import { fail, guardAdminWrite, handle, ok, readJson, writeAudit } from '@/lib/server/guard'

export const dynamic = 'force-dynamic'

// 관리자: 부서 합치기 — 잘못 만든 부서(예: 엑셀 일괄 등록 때 분류 이름이 부서로 들어간 경우)의
// 소속 직원을 다른 부서로 "처음부터 그 부서였던 것"으로 옮기고, 원래 부서는 지웁니다.
// 이동(전보)이 아니라 바로잡기라서 이력에 새 줄을 만들지 않고 부서만 바꿉니다. 그 부서의 인사팀 인원 자료는 함께 지워져요.
export const POST = handle(async (req: NextRequest, { params }: { params: { id: string } }) => {
  const g = await guardAdminWrite(req)
  if (g) return g
  const body = await readJson<{ intoId?: string; keep?: boolean }>(req)
  // keep=true: '모두 다른 부서로 이동' — 지금 소속인 직원만 바로잡기로 옮기고 이 부서는 남김(지난 이력 그대로)
  const keep = body?.keep === true
  const intoId = body?.intoId ?? ''
  if (!UUID_RE.test(params.id) || !UUID_RE.test(intoId)) return fail(400, '합칠 부서를 다시 골라주세요.')
  if (params.id === intoId) return fail(400, '같은 부서로는 합칠 수 없어요.')

  const db = serverDb()
  const [{ data: from }, { data: into }] = await Promise.all([
    db.from('departments').select('*').eq('id', params.id).maybeSingle(),
    db.from('departments').select('*').eq('id', intoId).maybeSingle(),
  ])
  if (!from || !into) return fail(404, '부서를 찾을 수 없어요.')

  if (keep) {
    const { data: movedOpen, error: kErr } = await db.from('employee_departments').update({ department_id: intoId }).eq('department_id', params.id).is('end_date', null).select('id, employee_id')
    if (kErr) throw new Error('DEPT_MOVE_ALL_FAILED')
    await writeAudit({ table: 'employee_departments', recordId: params.id, action: 'update', actorType: 'admin', before: from, after: { mode: 'move_all', into, employee_ids: (movedOpen ?? []).map((m) => m.employee_id) } })
    return ok({ moved: (movedOpen ?? []).length, into: into.name, kept: true })
  }
  const { data: moved, error } = await db.from('employee_departments').update({ department_id: intoId }).eq('department_id', params.id).select('id, employee_id')
  if (error) throw new Error('DEPT_MERGE_MOVE_FAILED')
  const { error: delErr } = await db.from('departments').delete().eq('id', params.id)
  if (delErr) throw new Error('DEPT_MERGE_DELETE_FAILED')

  await writeAudit({
    table: 'departments', recordId: params.id, action: 'delete', actorType: 'admin',
    before: from, after: { mode: 'merge', into, moved_rows: (moved ?? []).length, employee_ids: [...new Set((moved ?? []).map((m) => m.employee_id))] },
  })
  return ok({ moved: new Set((moved ?? []).map((m) => m.employee_id)).size, into: into.name })
})
