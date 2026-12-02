// 걸음 수 연동(아이폰 단축어) 시험 — 시험 DB 전용. 실행 전 dev 서버가 떠 있어야 합니다.
//   GARDEN_TEST_PIN=... PG_MODULE=file:///.../pg/lib/index.js node scripts/step-sync-test.mjs [http://localhost:3576]
// 시험 직원 S001로 로그인해 코드를 받고, 단축어처럼 쿠키 없이 /api/steps 로 보냅니다. 시작 때 S001 걸음 기록을 지웁니다.
import fs from 'node:fs'
const pg = (await import(process.env.PG_MODULE || 'pg')).default

const H = process.argv[2] || 'http://localhost:3576'
const env = fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
if (!env.includes('tqmacchjfkziftziwhrn')) { console.error('시험 DB 가 아님 — 중단'); process.exit(1) }
const PIN = process.env.GARDEN_TEST_PIN
if (!PIN) { console.error('GARDEN_TEST_PIN 필요'); process.exit(1) }
const dbUrl = env.match(/^SUPABASE_DB_URL=(.+)$/m)?.[1]?.trim()

function client() {
  let ck = ''
  return async (p, o = {}) => {
    const r = await fetch(H + p, { method: o.method || 'GET', headers: { 'x-sgrh-request': o.noCsrf ? '0' : '1', 'Content-Type': 'application/json', Origin: H, cookie: ck }, body: o.body ? JSON.stringify(o.body) : undefined })
    for (const c of r.headers.getSetCookie?.() || []) { const kv = c.split(';')[0]; if (!kv.endsWith('=')) ck = (ck ? ck + '; ' : '') + kv }
    return { status: r.status, ...(await r.json().catch(() => ({}))) }
  }
}
/** 단축어처럼: 쿠키·CSRF 헤더 없이 */
async function send(token, body, { inBody = false } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (token && !inBody) headers.Authorization = `Bearer ${token}`
  const r = await fetch(H + '/api/steps', { method: 'POST', headers, body: JSON.stringify(inBody ? { ...body, token } : body) })
  return { status: r.status, ...(await r.json().catch(() => ({}))) }
}
let pass = 0, fail = 0
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✅', name) } else { fail++; console.log('  ❌', name, extra) } }
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date())
const plus = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

const me = client(), anon = client()
const emps = (await anon('/api/employees')).employees
const s1 = emps.find((e) => e.employee_number === 'S001')
const db = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } })
await db.connect()
await db.query('delete from step_logs where employee_id = $1', [s1.id])
await db.query('delete from step_tokens where employee_id = $1', [s1.id])

console.log('본인 API')
check('로그인 없이 보기 401', (await anon('/api/me/steps')).status === 401)
check('로그인 없이 코드 받기 401', (await anon('/api/me/steps', { method: 'POST' })).status === 401)
check('로그인', (await me('/api/auth/login', { method: 'POST', body: { employeeId: s1.id, pin: PIN } })).status === 200)
let g = await me('/api/me/steps')
check('처음엔 연동 안 됨', g.status === 200 && g.ready === true && g.linked === false && g.days?.length === 7, JSON.stringify(g))
check('CSRF 없이 코드 받기 403', (await me('/api/me/steps', { method: 'POST', noCsrf: true })).status === 403)
const r1 = await me('/api/me/steps', { method: 'POST' })
const t1 = r1.token
check('코드 받기', r1.status === 200 && typeof t1 === 'string' && t1.startsWith('umt_'))
const row = (await db.query('select token_hash from step_tokens where employee_id = $1', [s1.id])).rows[0]
check('DB엔 원문 대신 해시만', row && row.token_hash !== t1 && !row.token_hash.includes(t1) && row.token_hash.length === 64)

console.log('단축어 보내기')
check('코드 없이 401', (await send('', { steps: 100 })).status === 401)
check('틀린 코드 401', (await send('umt_wrong', { steps: 100 })).status === 401)
let s = await send(t1, { steps: 4321 })
check('오늘 4321보', s.status === 200 && s.steps === 4321 && s.day === today, JSON.stringify(s))
check('안내 문구', typeof s.message === 'string' && s.message.includes('4,321'), s.message)
check('더 작은 값은 큰 값 유지', (await send(t1, { steps: 1000 })).steps === 4321)
check('문자 "8,123.4" → 8123', (await send(t1, { steps: '8,123.4' })).steps === 8123)
check('본문 token 으로도 됨', (await send(t1, { steps: 9000 }, { inBody: true })).steps === 9000)
check('어제 날짜', (await send(t1, { steps: 7000, date: plus(today, -1) })).day === plus(today, -1))
check('6일 전 됨', (await send(t1, { steps: 500, date: plus(today, -6) })).status === 200)
check('7일 전 400', (await send(t1, { steps: 500, date: plus(today, -7) })).status === 400)
check('내일 400', (await send(t1, { steps: 500, date: plus(today, 1) })).status === 400)
check('음수 400', (await send(t1, { steps: -5 })).status === 400)
check('10만 초과 400', (await send(t1, { steps: 100001 })).status === 400)
check('걸음 수 없음 400', (await send(t1, {})).status === 400)
check('갤럭시 앱(source android) 저장', (await send(t1, { steps: 300, date: plus(today, -2), source: 'android' })).status === 200 &&
  (await db.query('select source from step_logs where employee_id = $1 and day = $2', [s1.id, plus(today, -2)])).rows[0]?.source === 'android')
check('모르는 source 는 ios-shortcut', (await send(t1, { steps: 9000, source: 'hack' })).status === 200 &&
  (await db.query('select source from step_logs where employee_id = $1 and day = $2', [s1.id, today])).rows[0]?.source === 'ios-shortcut')

g = await me('/api/me/steps')
const by = Object.fromEntries((g.days || []).map((d) => [d.date, d.steps]))
check('화면 값: 오늘 9000·어제 7000·6일 전 500', by[today] === 9000 && by[plus(today, -1)] === 7000 && by[plus(today, -6)] === 500, JSON.stringify(by))
check('연동됨·마지막 받은 때', g.linked === true && !!g.lastUsedAt)

console.log('코드 다시 받기·끊기')
const t2 = (await me('/api/me/steps', { method: 'POST' })).token
check('새 코드는 다름', t2 && t2 !== t1)
check('옛 코드 401', (await send(t1, { steps: 9500 })).status === 401)
check('새 코드 됨', (await send(t2, { steps: 9500 })).steps === 9500)
check('CSRF 없이 끊기 403', (await me('/api/me/steps', { method: 'DELETE', noCsrf: true })).status === 403)
check('끊기', (await me('/api/me/steps', { method: 'DELETE' })).status === 200)
check('끊은 뒤 코드 401', (await send(t2, { steps: 9600 })).status === 401)
g = await me('/api/me/steps')
check('끊어도 걸음 기록은 남음', g.linked === false && g.days.find((d) => d.date === today)?.steps === 9500)

await db.end()
console.log(`\n${pass}/${pass + fail}`)
process.exit(fail ? 1 : 0)
