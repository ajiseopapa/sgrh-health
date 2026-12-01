import { NextRequest } from 'next/server'
import { serverDb } from '@/lib/server/db'
import { cleanText } from '@/lib/server/validate'
import { isMissingSchema } from '@/lib/server/challenge-input'
import { fail, guardAdminWrite, handle, ok, readJson, writeAudit } from '@/lib/server/guard'

export const dynamic = 'force-dynamic'

// 관리자: 부서 대분류 만들기(041 department_groups). 목록은 /api/admin/departments 가 함께 내려줌
export const POST = handle(async (req: NextRequest) => {
  const g = await guardAdminWrite(req)
  if (g) return g
  const body = await readJson<{ name?: string }>(req)
  const name = cleanText(body?.name, 20)
  if (!name) return fail(400, '대분류 이름을 입력해주세요.')
  const db = serverDb()
  const { count, error: cErr } = await db.from('department_groups').select('id', { count: 'exact', head: true })
  if (cErr) return isMissingSchema(cErr.code) ? fail(503, '대분류 기능을 준비 중이에요. (DB 041 실행 필요)') : fail(400, '대분류를 만들지 못했어요.')
  const { data, error } = await db.from('department_groups').insert({ name, sort_order: count ?? 0 }).select('*').single()
  if (error) return fail(400, error.code === '23505' ? '이미 있는 대분류예요.' : '대분류를 만들지 못했어요.')
  await writeAudit({ table: 'department_groups', recordId: data.id, action: 'insert', actorType: 'admin', after: data })
  return ok({ group: data })
})
