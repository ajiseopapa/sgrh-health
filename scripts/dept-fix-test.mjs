// 부서 합치기·지우기·소속 바로잡기 시험 — 시험 DB 전용. dev 서버가 떠 있어야 합니다.
//   node scripts/dept-fix-test.mjs [http://localhost:3576]
// 시험용 부서 '[시험]분류A'·'[시험]진짜B'와 시험 직원 2명을 만들어 쓰고 끝나면 정리합니다(직원은 퇴사 처리 대신 그대로 둠 → 사번 T-DEPT-*).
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
check('관리자 아님 → 합치기 거절', [401, 403].includes((await anon('/api/admin/departments/00000000-0000-4000-8000-000000000000/merge', { method: 'POST', body: { intoId: '00000000-0000-4000-8000-000000000001' } })).status))
check('관리자 로그인', (await ad('/api/verify-admin', { method: 'POST', body: { password: pw } })).status === 200)

const stamp = Date.now().toString().slice(-6)
const mk = async (name) => (await ad('/api/admin/departments', { method: 'POST', body: { name } })).department
const A = await mk(`[시험]분류A${stamp}`), B = await mk(`[시험]진짜B${stamp}`), C = await mk(`[시험]빈C${stamp}`)
check('시험 부서 3개 만들기', !!(A && B && C))

// 엑셀 일괄 등록으로 분류 부서에 직원 2명
const rows = [
  { employeeNumber: `T-DEPT-${stamp}-1`, department: A.name, name: `[시험]가${stamp}` },
  { employeeNumber: `T-DEPT-${stamp}-2`, department: A.name, name: `[시험]나${stamp}` },
]
check('일괄 등록 200', (await ad('/api/admin/employees/bulk', { method: 'POST', body: { rows } })).status === 200)
const emps = (await ad('/api/admin/employees')).employees
const e1 = emps.find((e) => e.employee_number === rows[0].employeeNumber), e2 = emps.find((e) => e.employee_number === rows[1].employeeNumber)
check('두 직원이 분류A 소속', e1?.department?.id === A.id && e2?.department?.id === A.id)

let d = await ad('/api/admin/departments')
const dA = d.departments.find((x) => x.id === A.id)
check('부서 목록에 소속 이름', JSON.stringify(dA?.memberNames) === JSON.stringify([rows[0].name, rows[1].name].sort((a, b) => a.localeCompare(b, 'ko'))), JSON.stringify(dA?.memberNames))

console.log('— 소속 바로잡기')
const fix = (id, body) => ad(`/api/admin/employees/${id}/department`, { method: 'POST', body })
check('바로잡기 200', (await fix(e1.id, { departmentId: B.id, correct: true })).status === 200)
const after1 = (await ad('/api/admin/employees')).employees.find((e) => e.id === e1.id)
check('바로잡으면 B 소속·시작일 그대로', after1?.department?.id === B.id && after1?.department?.since === e1.department.since)
check('바로잡기로 부서 없음 200', (await fix(e1.id, { departmentId: null, correct: true })).status === 200)
check('부서 없음이 됨', (await ad('/api/admin/employees')).employees.find((e) => e.id === e1.id)?.department === null)
check('다시 A로(이력 없던 직원은 새로 배정)', (await fix(e1.id, { departmentId: A.id, correct: true })).status === 200)

console.log('— 지우기')
check('직원 있는 부서 지우기 400', (await ad(`/api/admin/departments/${A.id}`, { method: 'DELETE' })).status === 400)
check('빈 부서 지우기 200', (await ad(`/api/admin/departments/${C.id}`, { method: 'DELETE' })).status === 200)
check('지운 부서 다시 지우기 404', (await ad(`/api/admin/departments/${C.id}`, { method: 'DELETE' })).status === 404)

console.log('— 합치기')
check('같은 부서로 합치기 400', (await ad(`/api/admin/departments/${A.id}/merge`, { method: 'POST', body: { intoId: A.id } })).status === 400)
check('잘못된 id 400', (await ad(`/api/admin/departments/${A.id}/merge`, { method: 'POST', body: { intoId: 'nope' } })).status === 400)
check('없는 부서로 합치기 404', (await ad(`/api/admin/departments/${A.id}/merge`, { method: 'POST', body: { intoId: '00000000-0000-4000-8000-000000000000' } })).status === 404)
const m = await ad(`/api/admin/departments/${A.id}/merge`, { method: 'POST', body: { intoId: B.id } })
check('합치기 200·2명 옮김', m.status === 200 && m.moved === 2, JSON.stringify(m))
const list2 = (await ad('/api/admin/employees')).employees
check('두 직원 모두 B 소속', list2.find((e) => e.id === e1.id)?.department?.id === B.id && list2.find((e) => e.id === e2.id)?.department?.id === B.id)
d = await ad('/api/admin/departments')
check('A 부서 사라짐', !d.departments.some((x) => x.id === A.id))
check('B 배정 2명', d.departments.find((x) => x.id === B.id)?.members === 2)

// 정리: 시험 직원 퇴사 처리 후 B 부서는 이력이 있어 남김(이름에 [시험])
for (const e of [e1, e2]) await ad(`/api/admin/employees/${e.id}/retire`, { method: 'POST', body: { leftAt: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()) } })
console.log(`\n결과: ${pass}/${pass + fail}`)
process.exit(fail ? 1 : 0)
