// 챌린지 입력 검증 (관리자·직원 생성, 수정 공용)
import { cleanText, isValidDate } from './validate'

export const METRICS = ['sessions', 'minutes', 'active_days'] as const

export function parseChallenge(body: Record<string, unknown> | null) {
  const title = cleanText(body?.title, 40)
  const description = cleanText(body?.description ?? '', 200)
  const metric = String(body?.metric ?? '')
  const target = Number(body?.target)
  const start_date = String(body?.startDate ?? '')
  const end_date = String(body?.endDate ?? '')
  if (!title) return { error: '챌린지 이름을 입력해주세요.' }
  if (!(METRICS as readonly string[]).includes(metric)) return { error: '목표 기준을 골라주세요.' }
  if (!Number.isInteger(target) || target < 1 || target > 100000) return { error: '목표 값을 숫자로 입력해주세요.' }
  if (!isValidDate(start_date) || !isValidDate(end_date)) return { error: '기간을 다시 골라주세요.' }
  if (end_date < start_date) return { error: '종료일이 시작일보다 앞서요.' }
  return { value: { title, description: description || null, metric, target, start_date, end_date } }
}

/** 모임 안내(선택) — 비우면 null, 80자 넘으면 오류 */
export function parseMeetup(v: unknown): { value: string | null } | { error: string } {
  const t = typeof v === 'string' ? v.trim() : ''
  if (!t) return { value: null }
  if (t.length > 80) return { error: '모임 안내는 80자까지 쓸 수 있어요.' }
  return { value: t }
}

// 직원이 여는 챌린지 제한
export const OPEN_LIMIT = {
  maxOpenPerEmployee: 3, // 한 사람이 동시에 열어 둘 수 있는 (끝나지 않은) 챌린지
  maxDays: 92,           // 기간은 최대 3달
  maxStartAheadDays: 30, // 시작일은 오늘부터 30일 안
}

/** DB에 040(created_by·meetup 칸)이 아직 없을 때 나는 오류 */
export function isMissingColumn(code?: string) {
  return code === '42703' || code === 'PGRST204'
}

/** 마이그레이션 전 DB에서 새 표·칸이 없을 때 나는 오류(표 42P01·PGRST205, 칸 42703·PGRST204) */
export function isMissingSchema(code?: string) {
  return isMissingColumn(code) || code === '42P01' || code === 'PGRST205'
}
