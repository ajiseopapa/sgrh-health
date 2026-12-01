// 직원이 여는 챌린지 시험 — 시험 DB 전용. 실행 전 dev 서버가 떠 있어야 합니다.
//   GARDEN_TEST_PIN=... node scripts/challenge-open-test.mjs [http://localhost:3576]
// 시험 직원 S001로 로그인합니다. 다른 직원이 참여한 경우(지우기 거부)는 시험 DB에 직접 참여 줄을 넣어 확인합니다.
import fs from 'node:fs'
// pg 는 앱 의존성이 아니므로 따로 설치한 위치를 PG_MODULE(파일 URL)로 넘길 수 있음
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
let pass = 0, fail = 0
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✅', name) } else { fail++; console.log('  ❌', name, extra) } }
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date())
const plus = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

const me = client(), anon = client()
const emps = (await anon('/api/employees')).employees
const s1 = emps.find((e) => e.employee_number === 'S001'), s2 = emps.find((e) => e.employee_number === 'S002')
check('로그인', (await me('/api/auth/login', { method: 'POST', body: { employeeId: s1.id, pin: PIN } })).status === 200)

const db = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } })
await db.connect()
// 지난 시험에서 남은 S001의 '[시험]' 챌린지 정리(3개 제한에 걸리지 않게)
await db.query(`delete from challenges where created_by = $1 and title like '[시험]%'`, [s1.id])

const base = { title: '[시험] 저녁반 달리기 모집', metric: 'sessions', target: 8, startDate: today, endDate: plus(today, 13), meetup: '화·목 저녁 7시 온천천 입구, 각자 뛰어도 OK' }
const open = (b, c = me, o = {}) => c('/api/challenges', { method: 'POST', body: b, ...o })

console.log('— 거부되는 요청')
check('로그인 없이 열기 401', (await open(base, anon)).status === 401)
check('CSRF 없이 열기 403', (await open(base, me, { noCsrf: true })).status === 403)
check('이름 없음 400', (await open({ ...base, title: '  ' })).status === 400)
check('지난 날짜 시작 400', (await open({ ...base, startDate: plus(today, -1) })).status === 400)
check('31일 뒤 시작 400', (await open({ ...base, startDate: plus(today, 31), endDate: plus(today, 40) })).status === 400)
check('3달 넘는 기간 400', (await open({ ...base, endDate: plus(today, 92) })).status === 400)
check('모임 안내 81자 400', (await open({ ...base, meetup: '가'.repeat(81) })).status === 400)
check('잘못된 기준 400', (await open({ ...base, metric: 'km' })).status === 400)

console.log('— 열기·목록')
const a = await open(base)
check('열기 200', a.status === 200 && !!a.challenge?.id, JSON.stringify(a).slice(0, 160))
const id = a.challenge?.id
check('연 사람 저장', a.challenge?.created_by === s1.id)
check('모임 안내 저장', a.challenge?.meetup === base.meetup)
check('3달 딱 맞으면 200', (await open({ ...base, title: '[시험] 석 달', endDate: plus(today, 91), meetup: '' })).status === 200)
check('모임 안내 없이도 200', true)
const third = await open({ ...base, title: '[시험] 세 번째', meetup: undefined })
check('세 번째 200', third.status === 200)
check('네 번째는 400(3개 제한)', (await open({ ...base, title: '[시험] 네 번째' })).status === 400)

const eng = await me('/api/me/engagement')
const mineRow = eng.challenges?.find((c) => c.id === id)
check('내 현황에 보임', !!mineRow)
check('연 사람은 자동 참여', mineRow?.joined === true && mineRow?.participants === 1)
check('내가 연 표시(mine)', mineRow?.mine === true)
check('연 사람 이름', mineRow?.creator === s1.name)
check('참여자 이름(로그인)', JSON.stringify(mineRow?.members) === JSON.stringify([s1.name]))
const pubRow = (await anon('/api/challenges')).challenges?.find((c) => c.id === id)
check('비로그인 목록에도 보임', !!pubRow && pubRow.participants === 1)
check('비로그인엔 참여자 이름 없음', pubRow && pubRow.members === undefined && pubRow.mine === false)
check('응답에 created_by·PIN·사번 없음', !JSON.stringify(pubRow).match(/created_by|pin|employee_number/i))

console.log('— 고치기·나가기')
const patch = (cid, b, c = me) => c(`/api/challenges/${cid}`, { method: 'PATCH', body: b })
check('로그인 없이 고치기 401', (await patch(id, { title: '바꿈' }, anon)).status === 401)
check('잘못된 id 400', (await patch('nope', { title: '바꿈' })).status === 400)
check('고치기 200', (await patch(id, { title: '[시험] 저녁반 달리기', meetup: '수 저녁 7시', description: '초보 환영' })).status === 200)
const after = (await me('/api/me/engagement')).challenges.find((c) => c.id === id)
check('고친 내용 반영', after?.title === '[시험] 저녁반 달리기' && after?.meetup === '수 저녁 7시' && after?.description === '초보 환영')
check('고쳐도 기준·목표는 그대로', after?.metric === 'sessions' && after?.target === 8)
check('연 사람은 나가기 400', (await me(`/api/challenges/${id}/join`, { method: 'DELETE' })).status === 400)

// 관리자가 연(created_by 없음) 챌린지는 직원이 못 고침 — 시험용으로 하나 만들어 확인
const { rows: [adm] } = await db.query(`insert into challenges (title, metric, target, start_date, end_date) values ('[시험] 관리자 챌린지', 'sessions', 5, $1, $2) returning id`, [today, plus(today, 6)])
check('관리자 챌린지 고치기 403', (await patch(adm.id, { title: '바꿈' })).status === 403)
check('관리자 챌린지 지우기 403', (await me(`/api/challenges/${adm.id}`, { method: 'DELETE' })).status === 403)
check('관리자 챌린지 참여 200', (await me(`/api/challenges/${adm.id}/join`, { method: 'POST' })).status === 200)
check('참여 그만두기 200', (await me(`/api/challenges/${adm.id}/join`, { method: 'DELETE' })).status === 200)
const left = (await me('/api/me/engagement')).challenges.find((c) => c.id === adm.id)
check('그만두면 참여 0명', left?.joined === false && left?.participants === 0)
await db.query('delete from challenges where id = $1', [adm.id])

console.log('— 지우기·끝내기')
await db.query('insert into challenge_participants (challenge_id, employee_id) values ($1, $2) on conflict do nothing', [id, s2.id])
check('다른 사람이 참여하면 지우기 400', (await me(`/api/challenges/${id}`, { method: 'DELETE' })).status === 400)
const withS2 = (await me('/api/me/engagement')).challenges.find((c) => c.id === id)
check('참여자 이름 2명(먼저 온 순)', JSON.stringify(withS2?.members) === JSON.stringify([s1.name, s2.name]), JSON.stringify(withS2?.members))
check('지금 끝내기 200', (await patch(id, { endNow: true })).status === 200)
const ended = (await me('/api/me/engagement')).challenges.find((c) => c.id === id)
check('끝남 상태', ended?.status === 'ended')
check('끝난 챌린지 고치기 400', (await patch(id, { title: '바꿈' })).status === 400)
check('끝나면 새로 열 수 있음(3개 제한 풀림)', (await open({ ...base, title: '[시험] 다시 열기' })).status === 200)
check('혼자인 챌린지 지우기 200', (await me(`/api/challenges/${third.challenge.id}`, { method: 'DELETE' })).status === 200)

// 정리
await db.query(`delete from challenges where created_by = $1 and title like '[시험]%'`, [s1.id])
await db.end()
console.log(`\n결과: ${pass}/${pass + fail}`)
process.exit(fail ? 1 : 0)
