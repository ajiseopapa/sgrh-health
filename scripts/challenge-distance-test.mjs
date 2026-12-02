// 거리 챌린지(043) 시험 — 시험 DB 전용. dev 서버가 떠 있어야 합니다.
//   GARDEN_TEST_PIN=... PG_MODULE=... node scripts/challenge-distance-test.mjs [http://localhost:3576]
// 시험 직원 S001로 로그인, 관리자 로그인. 시험 기록은 메모 '[시험]거리'로 넣고 끝나면 지웁니다.
import fs from 'node:fs'
const pg = (await import(process.env.PG_MODULE || 'pg')).default

const H = process.argv[2] || 'http://localhost:3576'
const env = fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
if (!env.includes('tqmacchjfkziftziwhrn')) { console.error('시험 DB 가 아님 — 중단'); process.exit(1) }
const PIN = process.env.GARDEN_TEST_PIN
if (!PIN) { console.error('GARDEN_TEST_PIN 필요'); process.exit(1) }
const dbUrl = env.match(/^SUPABASE_DB_URL=(.+)$/m)?.[1]?.trim()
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
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date())
const plus = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

const db = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } })
await db.connect()
const types = (await db.query(`select id, name, track_distance from exercise_types`)).rows
const run = types.find((t) => t.track_distance && t.name === '러닝') ?? types.find((t) => t.track_distance)
const swim = types.find((t) => t.track_distance && t.id !== run.id)
const yoga = types.find((t) => !t.track_distance)

const me = client(), ad = client(), anon = client()
const emps = (await anon('/api/employees')).employees
const s1 = emps.find((e) => e.employee_number === 'S001')
check('직원 로그인', (await me('/api/auth/login', { method: 'POST', body: { employeeId: s1.id, pin: PIN } })).status === 200)
check('관리자 로그인', (await ad('/api/verify-admin', { method: 'POST', body: { password: pw } })).status === 200)
await db.query(`delete from challenges where title like '[시험]거리%'`)
await db.query(`delete from exercise_logs where memo = '[시험]거리'`)

const base = { title: '[시험]거리 달리기 30km', metric: 'distance', target: 30, startDate: today, endDate: plus(today, 13), exerciseTypeId: run.id }
const open = (b) => me('/api/challenges', { method: 'POST', body: b })

console.log('— 거부')
check('종목 없이 400', (await open({ ...base, exerciseTypeId: undefined })).status === 400)
check('잘못된 종목 id 400', (await open({ ...base, exerciseTypeId: 'x' })).status === 400)
check('없는 종목 400', (await open({ ...base, exerciseTypeId: '00000000-0000-4000-8000-000000000000' })).status === 400)
if (yoga) check('거리 기록 안 하는 종목 400', (await open({ ...base, exerciseTypeId: yoga.id })).status === 400)
check('목표 10,001km 400', (await open({ ...base, target: 10001 })).status === 400)

console.log('— 열기·진척')
const a = await open(base)
check('직원이 거리 챌린지 열기 200', a.status === 200 && a.challenge?.metric === 'distance' && a.challenge?.exercise_type_id === run.id, JSON.stringify(a).slice(0, 200))
const other = await open({ ...base, title: '[시험]거리 횟수', metric: 'sessions', target: 5, exerciseTypeId: run.id })
check('다른 기준이면 종목 칸 비움', other.status === 200 && !other.challenge?.exercise_type_id, JSON.stringify(other).slice(0, 200))

// 러닝 5.5km + 4.3km, 수영 2km(안 셈), 러닝인데 거리 없음(안 셈)
const ins = (t, km) => db.query(`insert into exercise_logs (employee_id, exercise_type_id, log_date, duration_minutes, distance_km, memo) values ($1,$2,$3,30,$4,'[시험]거리')`, [s1.id, t, today, km])
await ins(run.id, 5.5); await ins(run.id, 4.3); if (swim) await ins(swim.id, 2); await ins(run.id, null)
const eng = await me('/api/me/engagement')
const mine = eng.challenges?.find((c) => c.id === a.challenge.id)
const before = (await db.query(`select coalesce(sum(distance_km),0)::float km from exercise_logs where employee_id=$1 and exercise_type_id=$2 and log_date between $3 and $4 and memo is distinct from '[시험]거리'`, [s1.id, run.id, today, today])).rows[0].km
check('진척 = 러닝 거리만(9.8km + 기존)', mine && Math.abs(mine.progress - Math.round((9.8 + before) * 10) / 10) < 0.01, JSON.stringify(mine?.progress) + ' 기존 ' + before)
check('목록에 종목 이름', mine?.exerciseType === run.name, mine?.exerciseType)
const pub = (await anon('/api/challenges')).challenges.find((c) => c.id === a.challenge.id)
check('공개 목록에도 종목 이름·진척 없음', pub?.exerciseType === run.name && pub?.progress === undefined)

console.log('— 관리자')
const adm = await ad('/api/admin/challenges', { method: 'POST', body: { ...base, title: '[시험]거리 관리자 3km', target: 3 } })
check('관리자 거리 챌린지 200', adm.status === 200)
await db.query(`insert into challenge_participants (challenge_id, employee_id) values ($1,$2) on conflict do nothing`, [adm.challenge.id, s1.id])
const list = (await ad('/api/admin/challenges')).challenges
const row = list.find((c) => c.id === adm.challenge.id)
check('관리자 현황: 달성 1명·종목 이름', row?.achieved === 1 && row?.exerciseType === run.name, JSON.stringify({ a: row?.achieved, t: row?.exerciseType }))
check('관리자 거리 종목 없이 400', (await ad('/api/admin/challenges', { method: 'POST', body: { ...base, exerciseTypeId: '' } })).status === 400)

// 정리
await db.query(`delete from exercise_logs where memo = '[시험]거리'`)
await db.query(`delete from challenges where title like '[시험]거리%'`)
await db.end()
console.log(`\n결과: ${pass}/${pass + fail}`)
process.exit(fail ? 1 : 0)
