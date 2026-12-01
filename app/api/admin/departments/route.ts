import { NextRequest, NextResponse } from 'next/server'
import { serverDb } from '@/lib/server/db'
import { cleanText, UUID_RE } from '@/lib/server/validate'
import { isMissingSchema } from '@/lib/server/challenge-input'
import { fail, guardAdminWrite, handle, ok, readJson, requireAdmin, writeAudit } from '@/lib/server/guard'
import { departmentRanking, kstToday, readAllRows } from '@/lib/server/engagement'

export const dynamic = 'force-dynamic'

// 관리자: 대분류(041) + 부서 목록 + 현재 소속 인원 수(배정 기준)·소속 직원 + 이번 달 인사팀 확인 인원
export const GET = handle(async () => {
  const admin = await requireAdmin()
  if (admin instanceof NextResponse) return admin
  const db = serverDb()
  const ym = kstToday().slice(0, 7)
  const [{ data: depts }, { data: open }, { data: heads }] = await Promise.all([
    db.from('departments').select('*').order('sort_order').order('name'),
    readAllRows<{ employee_id: string; department_id: string; start_date: string }>(
      () => db.from('employee_departments').select('employee_id, department_id, start_date').is('end_date', null), ['employee_id']
    ).then((data) => ({ data })),
    db.from('department_headcounts').select('department_id, year_month, headcount, source, updated_at').order('year_month', { ascending: false }),
  ])
  // 대분류 — 041 전 DB면 표가 없으니 빈 목록 + groupsReady=false
  const gr = await db.from('department_groups').select('id, name, sort_order').order('sort_order').order('name')
  const groupsReady = !gr.error
  if (gr.error && !isMissingSchema(gr.error.code)) throw new Error('DEPT_GROUPS_READ_FAILED')
  const members = new Map<string, number>()
  for (const o of open ?? []) members.set(o.department_id, (members.get(o.department_id) ?? 0) + 1)
  // 부서별 지금 소속 직원 이름(잘못 분류된 부서를 찾아 합치기 위해). 퇴사자는 표시
  const emps = await readAllRows<{ id: string; name: string; employee_number: string; left_at: string | null }>(() => db.from('employees').select('id, name, employee_number, left_at'), ['id'])
  const empById = new Map(emps.map((e) => [e.id, e]))
  const names = new Map<string, string[]>()
  type M = { id: string; name: string; number: string; since: string; retired: boolean }
  const people = new Map<string, M[]>()
  for (const o of open ?? []) {
    const e = empById.get(o.employee_id)
    if (!e) continue
    names.set(o.department_id, [...(names.get(o.department_id) ?? []), e.left_at ? `${e.name}(퇴사)` : e.name])
    people.set(o.department_id, [...(people.get(o.department_id) ?? []), { id: e.id, name: e.name, number: e.employee_number, since: o.start_date, retired: !!e.left_at }])
  }
  // 이번 달 참여 인원이 인사팀 인원보다 많은 부서 = 자료 불일치 경고 (원래 값은 그대로 보여줌)
  const month = await departmentRanking(db, 'month')
  const mismatches = month.departments
    .filter((d) => d.rateStatus === 'check_needed')
    .map((d) => ({ id: d.id, name: d.name, participants: d.participants, headcount: d.headcount }))
  return ok({
    yearMonth: ym,
    groupsReady,
    groups: gr.data ?? [],
    mismatches,
    departments: (depts ?? []).map((d) => ({
      ...d,
      group_id: (d as { group_id?: string | null }).group_id ?? null,
      memberList: (people.get(d.id) ?? []).sort((a, b) => Number(a.retired) - Number(b.retired) || a.name.localeCompare(b.name, 'ko')),
      members: members.get(d.id) ?? 0,
      memberNames: (names.get(d.id) ?? []).sort((a, b) => a.localeCompare(b, 'ko')),
      headcount: (heads ?? []).find((h) => h.department_id === d.id && h.year_month === ym) ?? null,
      headcounts: (heads ?? []).filter((h) => h.department_id === d.id).slice(0, 6),
    })),
    assignments: open ?? [],
  })
})

export const POST = handle(async (req: NextRequest) => {
  const g = await guardAdminWrite(req)
  if (g) return g
  const body = await readJson<{ name?: string; groupId?: string | null }>(req)
  const name = cleanText(body?.name, 30)
  if (!name) return fail(400, '부서 이름을 입력해주세요.')
  const groupId = body?.groupId ?? null
  if (groupId !== null && !UUID_RE.test(groupId)) return fail(400, '대분류를 다시 골라주세요.')
  const db = serverDb()
  const { count } = await db.from('departments').select('id', { count: 'exact', head: true })
  const { data, error } = await db.from('departments').insert({ name, sort_order: count ?? 0, ...(groupId ? { group_id: groupId } : {}) }).select('*').single()
  if (error && isMissingSchema(error.code)) return fail(503, '대분류 기능을 준비 중이에요. (DB 041 실행 필요)')
  if (error) return fail(400, error.code === '23505' ? '이미 있는 부서예요.' : '부서를 만들지 못했어요.')
  await writeAudit({ table: 'departments', recordId: data.id, action: 'insert', actorType: 'admin', after: data })
  return ok({ department: data })
})
