import { NextRequest } from 'next/server'
import { serverDb } from '@/lib/server/db'
import { cleanText, UUID_RE } from '@/lib/server/validate'
import { isMissingSchema } from '@/lib/server/challenge-input'
import { fail, guardAdminWrite, handle, ok, readJson, writeAudit } from '@/lib/server/guard'

export const dynamic = 'force-dynamic'

// 관리자: 대분류 이름·순서 바꾸기
export const PATCH = handle(async (req: NextRequest, { params }: { params: { id: string } }) => {
  const g = await guardAdminWrite(req)
  if (g) return g
  if (!UUID_RE.test(params.id)) return fail(400, '요청 형식이 올바르지 않아요.')
  const body = await readJson<{ name?: string; sortOrder?: unknown }>(req)
  const patch: Record<string, unknown> = {}
  if (body?.name !== undefined) {
    const name = cleanText(body.name, 20)
    if (!name) return fail(400, '대분류 이름을 입력해주세요.')
    patch.name = name
  }
  if (body?.sortOrder !== undefined) {
    const n = Number(body.sortOrder)
    if (!Number.isInteger(n) || n < 0 || n > 1000) return fail(400, '순서 값이 올바르지 않아요.')
    patch.sort_order = n
  }
  if (Object.keys(patch).length === 0) return fail(400, '바꿀 내용이 없어요.')
  const db = serverDb()
  const { data: before, error: bErr } = await db.from('department_groups').select('*').eq('id', params.id).maybeSingle()
  if (bErr && isMissingSchema(bErr.code)) return fail(503, '대분류 기능을 준비 중이에요. (DB 041 실행 필요)')
  if (!before) return fail(404, '대분류를 찾을 수 없어요.')
  const { data, error } = await db.from('department_groups').update(patch).eq('id', params.id).select('*').single()
  if (error) return fail(400, error.code === '23505' ? '이미 있는 대분류 이름이에요.' : '수정하지 못했어요.')
  await writeAudit({ table: 'department_groups', recordId: params.id, action: 'update', actorType: 'admin', before, after: data })
  return ok({ group: data })
})

// 관리자: 대분류 지우기 — 안의 부서는 지우지 않고 '대분류 없음'으로 남김(041 on delete set null)
export const DELETE = handle(async (req: NextRequest, { params }: { params: { id: string } }) => {
  const g = await guardAdminWrite(req)
  if (g) return g
  if (!UUID_RE.test(params.id)) return fail(400, '요청 형식이 올바르지 않아요.')
  const db = serverDb()
  const { data: before, error: bErr } = await db.from('department_groups').select('*').eq('id', params.id).maybeSingle()
  if (bErr && isMissingSchema(bErr.code)) return fail(503, '대분류 기능을 준비 중이에요. (DB 041 실행 필요)')
  if (!before) return fail(404, '대분류를 찾을 수 없어요.')
  const { data: inside } = await db.from('departments').select('id').eq('group_id', params.id)
  const { error } = await db.from('department_groups').delete().eq('id', params.id)
  if (error) throw new Error('DEPT_GROUP_DELETE_FAILED')
  await writeAudit({ table: 'department_groups', recordId: params.id, action: 'delete', actorType: 'admin', before, after: { ungrouped_departments: (inside ?? []).map((d) => d.id) } })
  return ok({ deleted: true, ungrouped: (inside ?? []).length })
})
