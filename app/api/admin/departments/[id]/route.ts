import { NextRequest } from 'next/server'
import { serverDb } from '@/lib/server/db'
import { cleanText, UUID_RE } from '@/lib/server/validate'
import { isMissingSchema } from '@/lib/server/challenge-input'
import { fail, guardAdminWrite, handle, ok, readJson, writeAudit } from '@/lib/server/guard'

export const dynamic = 'force-dynamic'

// 관리자: 부서 이름·순서·대분류(groupId, null=대분류 없음) 변경. 지우기는 소속 이력이 없는 부서만(아래 DELETE), 있으면 합치기(merge)
export const PATCH = handle(async (req: NextRequest, { params }: { params: { id: string } }) => {
  const g = await guardAdminWrite(req)
  if (g) return g
  if (!UUID_RE.test(params.id)) return fail(400, '요청 형식이 올바르지 않아요.')
  const body = await readJson<{ name?: string; sortOrder?: unknown; groupId?: string | null }>(req)
  const patch: Record<string, unknown> = {}
  if (body?.name !== undefined) {
    const name = cleanText(body.name, 30)
    if (!name) return fail(400, '부서 이름을 입력해주세요.')
    patch.name = name
  }
  if (body?.sortOrder !== undefined) {
    const n = Number(body.sortOrder)
    if (!Number.isInteger(n) || n < 0 || n > 1000) return fail(400, '순서 값이 올바르지 않아요.')
    patch.sort_order = n
  }
  if (body?.groupId !== undefined) {
    if (body.groupId !== null && !UUID_RE.test(String(body.groupId))) return fail(400, '대분류를 다시 골라주세요.')
    patch.group_id = body.groupId
  }
  if (Object.keys(patch).length === 0) return fail(400, '바꿀 내용이 없어요.')
  const db = serverDb()
  const { data: before } = await db.from('departments').select('*').eq('id', params.id).maybeSingle()
  if (!before) return fail(404, '부서를 찾을 수 없어요.')
  if (patch.group_id) {
    const { data: grp, error: gErr } = await db.from('department_groups').select('id').eq('id', patch.group_id as string).maybeSingle()
    if (gErr && isMissingSchema(gErr.code)) return fail(503, '대분류 기능을 준비 중이에요. (DB 041 실행 필요)')
    if (!grp) return fail(404, '대분류를 찾을 수 없어요.')
  }
  const { data, error } = await db.from('departments').update(patch).eq('id', params.id).select('*').single()
  if (error && isMissingSchema(error.code)) return fail(503, '대분류 기능을 준비 중이에요. (DB 041 실행 필요)')
  if (error) return fail(400, error.code === '23505' ? '이미 있는 부서 이름이에요.' : '수정하지 못했어요.')
  await writeAudit({ table: 'departments', recordId: params.id, action: 'update', actorType: 'admin', before, after: data })
  return ok({ department: data })
})

// 관리자: 부서 지우기 — 소속 이력이 하나도 없는 부서만(있으면 '합치기'를 씀). 인사팀 인원 자료는 함께 지워짐
export const DELETE = handle(async (req: NextRequest, { params }: { params: { id: string } }) => {
  const g = await guardAdminWrite(req)
  if (g) return g
  if (!UUID_RE.test(params.id)) return fail(400, '요청 형식이 올바르지 않아요.')
  const db = serverDb()
  const { data: before } = await db.from('departments').select('*').eq('id', params.id).maybeSingle()
  if (!before) return fail(404, '부서를 찾을 수 없어요.')
  const { count } = await db.from('employee_departments').select('id', { count: 'exact', head: true }).eq('department_id', params.id)
  if ((count ?? 0) > 0) return fail(400, '이 부서에 소속됐던 직원이 있어요. 다른 부서로 합쳐 주세요.')
  const { error } = await db.from('departments').delete().eq('id', params.id)
  if (error) throw new Error('DEPT_DELETE_FAILED')
  await writeAudit({ table: 'departments', recordId: params.id, action: 'delete', actorType: 'admin', before })
  return ok({ deleted: true })
})
