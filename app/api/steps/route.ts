import { NextRequest } from 'next/server'
import { serverDb } from '@/lib/server/db'
import { clientIpHash, fail, handle, hitRateLimit, isRateLimited, ok, readJson } from '@/lib/server/guard'
import { STEPS_NOT_READY, hashStepToken, parseStepDay, parseSteps, seoulDate } from '@/lib/server/steps'

export const dynamic = 'force-dynamic'

// 걸음 수 받기 — 아이폰 단축어·갤럭시 앱(android/)이 부릅니다(쿠키 없음, 연동 코드로 본인 확인).
//  POST { steps, date?, source? ('android'|그 밖은 ios-shortcut) }  머리줄 Authorization: Bearer <연동 코드>  (또는 본문 token)
//  date 가 없으면 오늘(서울). 오늘~6일 전만 받음. 같은 날은 큰 값을 남김.
// 화면 쿠키를 쓰지 않으므로 CSRF 헤더는 요구하지 않습니다(남의 사이트가 보내도 코드가 없으면 소용없음).
const FAIL_PER_IP = { limit: 30, window: 600 }
const SENDS_PER_TOKEN = { limit: 30, window: 600 }

export const POST = handle(async (req: NextRequest) => {
  const ipBucket = `steps-fail-ip:${clientIpHash(req)}`
  if (await isRateLimited(ipBucket, FAIL_PER_IP.limit, FAIL_PER_IP.window)) {
    return fail(429, '요청이 너무 많아요. 잠시 후 다시 시도해주세요.')
  }

  const body = await readJson<{ steps?: unknown; date?: unknown; token?: unknown; source?: unknown }>(req)
  const header = req.headers.get('authorization') ?? ''
  const token = (header.toLowerCase().startsWith('bearer ') ? header.slice(7) : typeof body?.token === 'string' ? body.token : '').trim()
  if (!token) return fail(401, '연동 코드가 없어요. 움트다 › 홈 › 걸음 수 연동에서 코드를 받아 단축어에 넣어 주세요.')

  const db = serverDb()
  const { data: link, error: linkErr } = await db.from('step_tokens').select('employee_id').eq('token_hash', hashStepToken(token)).maybeSingle()
  if (linkErr) {
    if (STEPS_NOT_READY.has(linkErr.code)) return fail(503, '걸음 수 연동은 아직 준비 중이에요.')
    throw new Error('STEP_TOKEN_LOOKUP_FAILED')
  }
  if (!link) {
    await hitRateLimit(ipBucket, FAIL_PER_IP.limit, FAIL_PER_IP.window)
    return fail(401, '연동 코드가 맞지 않아요. 움트다에서 새 코드를 받아 단축어에 다시 넣어 주세요.')
  }
  const employeeId = link.employee_id as string

  // 퇴사한 직원의 코드는 쓰지 않음
  const today = seoulDate()
  const { data: emp } = await db.from('employees').select('left_at').eq('id', employeeId).maybeSingle()
  if (!emp || (emp.left_at && emp.left_at < today)) return fail(401, '연동 코드가 맞지 않아요.')

  if (!(await hitRateLimit(`steps-send:${employeeId}`, SENDS_PER_TOKEN.limit, SENDS_PER_TOKEN.window))) {
    return fail(429, '너무 자주 보냈어요. 잠시 후 다시 보내 주세요.')
  }

  const steps = parseSteps(body?.steps)
  if (steps === null) return fail(400, '걸음 수를 읽지 못했어요. 단축어의 걸음 수 칸을 확인해 주세요.')
  const day = parseStepDay(body?.date, today)
  if (!day) return fail(400, '날짜는 오늘부터 6일 전까지만 보낼 수 있어요.')

  const { data: before } = await db.from('step_logs').select('steps').eq('employee_id', employeeId).eq('day', day).maybeSingle()
  const kept = Math.max(steps, (before?.steps as number | undefined) ?? 0)
  const now = new Date().toISOString()
  const { error } = await db.from('step_logs').upsert(
    { employee_id: employeeId, day, steps: kept, source: body?.source === 'android' ? 'android' : 'ios-shortcut', updated_at: now },
    { onConflict: 'employee_id,day' },
  )
  if (error) throw new Error('STEP_SAVE_FAILED')
  await db.from('step_tokens').update({ last_used_at: now }).eq('employee_id', employeeId)

  const label = day === today ? '오늘' : `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일`
  return ok({ day, steps: kept, message: `${label} ${kept.toLocaleString('ko-KR')}보를 움트다에 보냈어요.` })
})
