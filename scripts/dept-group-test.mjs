// 부서 대분류(041)·모두 이동 시험 — 시험 DB 전용. dev 서버가 떠 있어야 합니다.
//   node scripts/dept-group-test.mjs [http://localhost:3576]
// 시험용 대분류 '[시험]대분류*'와 부서 '[시험]이동*'을 만들고, 대분류는 끝나면 지웁니다.
import fs from 'node:fs'

const H = process.argv[2] || 'http://localhost:3576'
const env = fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
if (!env.includes('tqmacchjfkziftziwhrn')) { console.error('시험 DB 가 아님 — 중단'); process.exit(1) }
const pw = env.match(/^ADMIN_PASSWORD=(.*)$/m)[1].trim().replace(/^["']|["']$/g, '')

function client() {
  let ck = ''
  return async (p, o = {}) => {
    const r = await fetch(H + p, { method: o.method || 'GET', headers: { 'x-sgrh-request': '1', 'Content-Type': 'application/json', Origin: H, cookie: ck }, body: o.body ? JSON.stringify(o.body) : undefined })
    for (const c of r.headers.getSetCookie?.() || []) { const kv = c.split(';')[0]; if (!kv.endsWith('=')) ck = (ck ? ck + '; ' : '') + kv }
    return { status: r.status, ...(await r.json().catch(() => ({}))) }
  }
}
let pass = 0, fail = 0
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✅', name) } else { fail++; console.log('  ❌', name, extra) } }

const ad = client(), anon = client()
check('관리자 아님 → 대분류 만들기 거절', [401, 403].includes((await anon('/api/admin/department-groups', { method: 'POST', body: { name: 'x' } })).status))
check('관리자 로그인', (await ad('/api/verify-admin', { method: 'POST', body: { password: pw } })).status === 200)

const stamp = Date.now().toString().slice(-6)
const g1 = (await ad('/api/admin/department-groups', { method: 'POST', body: { name: `[시험]대분류${stamp}` } })).group
check('대분류 만들기', !!g1?.id)
check('같은 이름 대분류 400', (await ad('/api/admin/department-groups', { method: 'POST', body: { name: g1.name } })).status === 400)
check('빈 이름 400', (await ad('/api/admin/department-groups', { method: 'POST', body: { name: '  ' } })).status === 400)
check('대분류 이름 변경', (await ad(`/api/admin/department-groups/${g1.id}`, { method: 'PATCH', body: { name: `[시험]진료부${stamp}` } })).status === 200)

const A = (await ad('/api/admin/departments', { method: 'POST', body: { name: `[시험]이동A${stamp}`, groupId: g1.id } })).department
const B = (await ad('/api/admin/departments', { method: 'POST', body: { name: `[시험]이동B${stamp}` } })).department
check('대분류 안에 부서 만들기', A?.group_id === g1.id, JSON.stringify(A))
check('잘못된 대분류로 부서 만들기 400', (await ad('/api/admin/departments', { method: 'POST', body: { name: `[시험]x${stamp}`, groupId: 'nope' } })).status === 400)
check('부서 대분류 변경', (await ad(`/api/admin/departments/${B.id}`, { method: 'PATCH', body: { groupId: g1.id } })).department?.group_id === g1.id)
check('없는 대분류로 변경 404', (await ad(`/api/admin/departments/${B.id}`, { method: 'PATCH', body: { groupId: '00000000-0000-4000-8000-000000000000' } })).status === 404)

let d = await ad('/api/admin/departments')
check('목록에 groups·groupsReady', d.groupsReady === true && d.groups.some((g) => g.id === g1.id))
check('부서에 group_id·memberList', d.departments.find((x) => x.id === A.id)?.group_id === g1.id && Array.isArray(d.departments.find((x) => x.id === A.id)?.memberList))

// 직원 2명을 A에 넣고 모두 이동(keep)
const rows = [1, 2].map((i) => ({ employeeNumber: `T-GRP-${stamp}-${i}`, department: A.name, name: `[시험]묶${stamp}${i}` }))
check('일괄 등록', (await ad('/api/admin/employees/bulk', { method: 'POST', body: { rows } })).status === 200)
d = await ad('/api/admin/departments')
const listA = d.departments.find((x) => x.id === A.id)?.memberList ?? []
check('A memberList 2명(사번·시작일)', listA.length === 2 && listA.every((m) => m.number && m.since), JSON.stringify(listA))
const mv = await ad(`/api/admin/departments/${A.id}/merge`, { method: 'POST', body: { intoId: B.id, keep: true } })
check('모두 이동 200·2명·부서 남김', mv.status === 200 && mv.moved === 2 && mv.kept === true, JSON.stringify(mv))
d = await ad('/api/admin/departments')
check('A 남고 0명, B 2명', d.departments.find((x) => x.id === A.id)?.members === 0 && d.departments.find((x) => x.id === B.id)?.members === 2)

// 대분류 지우면 부서는 대분류 없음
const del = await ad(`/api/admin/department-groups/${g1.id}`, { method: 'DELETE' })
check('대분류 지우기 200·부서 2개 풀림', del.status === 200 && del.ungrouped === 2, JSON.stringify(del))
d = await ad('/api/admin/departments')
check('부서는 남고 group_id null', d.departments.find((x) => x.id === A.id)?.group_id === null && d.departments.find((x) => x.id === B.id)?.group_id === null)
check('빈 A 지우기 200', (await ad(`/api/admin/departments/${A.id}`, { method: 'DELETE' })).status === 200)

// 정리: 시험 직원 퇴사 처리(B는 이력 있어 남김, 이름에 [시험])
const emps = (await ad('/api/admin/employees')).employees.filter((e) => e.employee_number.startsWith(`T-GRP-${stamp}`))
for (const e of emps) await ad(`/api/admin/employees/${e.id}/retire`, { method: 'POST', body: { leftAt: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()) } })
console.log(`\n결과: ${pass}/${pass + fail}`)
process.exit(fail ? 1 : 0)
