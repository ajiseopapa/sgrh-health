// 챌린지 입력 검증 (관리자·직원 생성, 수정 공용)
import type { SupabaseClient } from '@supabase/supabase-js'
import { cleanText, isValidDate, UUID_RE } from './validate'

export const METRICS = ['sessions', 'minutes', 'active_days', 'distance'] as const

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
  // 거리(043): 셀 종목이 꼭 있어야 함. 다른 기준엔 칸 자체를 안 넣음(043 전 DB에서도 열 수 있게)
  if (metric === 'distance') {
    const t = String(body?.exerciseTypeId ?? '')
    if (!UUID_RE.test(t)) return { error: '거리를 셀 종목을 골라주세요.' }
    if (target > 10000) return { error: '목표 거리는 10,000km까지예요.' }
    return { value: { title, description: description || null, metric, target, start_date, end_date, exercise_type_id: t } }
  }
  return { value: { title, description: description || null, metric, target, start_date, end_date } as { title: string; description: string | null; metric: string; target: number; start_date: string; end_date: string; exercise_type_id?: string } }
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

/** 거리 챌린지 종목 확인 — 있는 종목이고 거리 기록이 켜져 있어야 함. 문제 있으면 오류 문구 */
export async function checkDistanceType(db: SupabaseClient, v: { metric: string; exercise_type_id?: string }) {
  if (v.metric !== 'distance') return null
  const { data } = await db.from('exercise_types').select('id, track_distance').eq('id', v.exercise_type_id!).maybeSingle()
  if (!data) return '종목을 찾을 수 없어요.'
  if (!data.track_distance) return '거리를 기록하는 종목만 고를 수 있어요.'
  return null
}

/** 043 전 DB에서 거리 챌린지를 넣을 때 나는 오류(칸 없음·기준 검사 위반) */
export function isDistanceNotReady(code?: string) {
  return code === '23514' || code === '42703' || code === 'PGRST204'
}

/** DB에 040(created_by·meetup 칸)이 아직 없을 때 나는 오류 */
export function isMissingColumn(code?: string) {
  return code === '42703' || code === 'PGRST204'
}

/** 마이그레이션 전 DB에서 새 표·칸이 없을 때 나는 오류(표 42P01·PGRST205, 칸 42703·PGRST204) */
export function isMissingSchema(code?: string) {
  return isMissingColumn(code) || code === '42P01' || code === 'PGRST205'
}
