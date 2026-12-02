// 걸음 수 연동 공통 — 연동 코드 만들기·해시, 날짜·걸음 수 확인
import { createHash, randomBytes } from 'crypto'

/** 042 실행 전 DB: 표가 없음 */
export const STEPS_NOT_READY = new Set(['42P01', 'PGRST205'])

export const STEPS_MAX = 100000
/** 지난 며칠까지 받을지(오늘 포함 7일) — 단축어가 하루 못 돌았을 때 다음 날 보낼 수 있게 */
export const STEPS_BACK_DAYS = 6

/** 단축어에 붙여 넣을 연동 코드. 앞머리로 무엇인지 알아보게 함. */
export function newStepToken(): string {
  return `umt_${randomBytes(24).toString('base64url')}`
}

export function hashStepToken(token: string): string {
  return createHash('sha256').update(`sgrh-steps:${token}`).digest('hex')
}

export function seoulDate(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

export function addDays(day: string, n: number): string {
  const t = new Date(`${day}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}

/** 단축어가 보낸 걸음 수. 숫자·"8,123"·"8123.0" 모두 받음. 문제가 있으면 null */
export function parseSteps(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[,\s]/g, '')) : NaN
  if (!Number.isFinite(n)) return null
  const r = Math.round(n)
  return r >= 0 && r <= STEPS_MAX ? r : null
}

/** 날짜(없으면 오늘). 오늘~6일 전만 받음. 문제가 있으면 null */
export function parseStepDay(v: unknown, today = seoulDate()): string | null {
  if (v === undefined || v === null || v === '') return today
  if (typeof v !== 'string') return null
  const day = v.trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return null
  if (day > today || day < addDays(today, -STEPS_BACK_DAYS)) return null
  return day
}
