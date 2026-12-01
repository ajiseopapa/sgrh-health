'use client'

// 관리자: 챌린지 시상 도우미 — 끝난 챌린지를 달(끝난 날 기준)로 묶어
// 완주상 명단 · 모임상(달성자 가장 많은 챌린지) · 개설자상 · 행운상 추첨을 보여 준다.
// 추첨은 이 화면에서만 하고 저장하지 않는다(결과는 복사해서 공지).
import { useMemo, useState } from 'react'
import { Empty, Notice } from '@/lib/ui'

export interface Achiever { id: string; name: string; number: string; dept: string | null; retired: boolean }
export interface AwardChallenge {
  id: string; title: string; start_date: string; end_date: string; status: 'upcoming' | 'active' | 'ended'
  participants: number; achieved: number; creator?: string | null; creatorId?: string | null; achievers?: Achiever[]
}

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1
const monthLabel = (ym: string) => `${Number(ym.slice(0, 4))}년 ${Number(ym.slice(5, 7))}월`
function pick<T>(pool: T[], n: number, key: (x: T) => string): T[] {
  // 같은 사람은 한 번만 뽑힌다(기회가 여러 장이어도)
  const left = [...pool], out: T[] = [], seen = new Set<string>()
  while (left.length && out.length < n) {
    const r = new Uint32Array(1); crypto.getRandomValues(r)
    const [x] = left.splice(r[0] % left.length, 1)
    if (seen.has(key(x))) continue
    seen.add(key(x)); out.push(x)
  }
  return out
}

export default function ChallengeAwards({ list }: { list: AwardChallenge[] }) {
  const ended = list.filter((c) => c.status === 'ended')
  const months = Array.from(new Set(ended.map((c) => c.end_date.slice(0, 7)))).sort().reverse()
  const [month, setMonth] = useState<string | null>(null)
  const ym = month ?? months[0] ?? null
  const [minPeople, setMinPeople] = useState(true)
  const [minDays, setMinDays] = useState(true)
  const [count, setCount] = useState('3')
  const [weighted, setWeighted] = useState(true)
  const [drawn, setDrawn] = useState<{ at: string; names: Person[] } | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  type Person = Achiever & { wins: string[] }
  const view = useMemo(() => {
    const inMonth = ended.filter((c) => c.end_date.slice(0, 7) === ym)
    const why = (c: AwardChallenge) =>
      minPeople && c.participants < 3 ? '참여 3명 미만' : minDays && days(c.start_date, c.end_date) < 14 ? '기간 2주 미만' : null
    const counted = inMonth.filter((c) => !why(c))
    const people = new Map<string, Person>()
    for (const c of counted) for (const a of c.achievers ?? []) {
      if (a.retired) continue
      const p = people.get(a.id) ?? { ...a, wins: [] }
      p.wins.push(c.title); people.set(a.id, p)
    }
    const finishers = Array.from(people.values()).sort((a, b) => b.wins.length - a.wins.length || a.name.localeCompare(b.name, 'ko'))
    const top = Math.max(0, ...counted.map((c) => c.achieved))
    const groups = top > 0 ? counted.filter((c) => c.achieved === top) : []
    const openers = counted.filter((c) => c.creatorId && c.achieved >= 3)
    return { inMonth, why, counted, finishers, groups, openers }
  }, [ended, ym, minPeople, minDays])

  if (!ym) return <Empty title="끝난 챌린지가 아직 없어요." />

  async function copy(label: string, text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(label) } catch { setCopied(null) }
    setTimeout(() => setCopied(null), 2000)
  }
  const line = (p: Achiever, extra = '') => [p.name, p.number, p.dept ?? '부서 없음', extra].filter(Boolean).join('\t')

  function draw() {
    const n = Math.max(1, Math.min(50, Number(count) || 1))
    const pool = weighted ? view.finishers.flatMap((p) => p.wins.map(() => p)) : view.finishers
    const at = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' }).format(new Date())
    setDrawn({ at, names: pick(pool, n, (p) => p.id) })
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[13px] font-semibold text-ink-600">어느 달에 끝난 챌린지로 시상할까요?</p>
        <div role="radiogroup" aria-label="시상 달" className="mt-2 flex flex-wrap gap-2">
          {months.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={m === ym} className="chip" onClick={() => { setMonth(m); setDrawn(null) }}>{monthLabel(m)}</button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" role="checkbox" aria-checked={minPeople} className="chip" onClick={() => { setMinPeople(!minPeople); setDrawn(null) }}>참여 3명 이상만</button>
          <button type="button" role="checkbox" aria-checked={minDays} className="chip" onClick={() => { setMinDays(!minDays); setDrawn(null) }}>기간 2주 이상만</button>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-500">진행 중인 챌린지는 끝난 다음에 여기 나와요. 퇴사한 직원은 명단과 추첨에서 빠져요.</p>
      </div>

      <div>
        <p className="text-[15px] font-bold text-ink-900">시상 대상 챌린지</p>
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {view.inMonth.map((c) => {
            const w = view.why(c)
            return (
              <li key={c.id} className="flex items-baseline justify-between gap-3 py-2.5">
                <span className={`min-w-0 text-[14px] ${w ? 'text-ink-400 line-through' : 'text-ink-900'}`}>{c.title}</span>
                <span className="shrink-0 text-[13px] tabular-nums text-ink-500">{w ?? `참여 ${c.participants} · 달성 ${c.achieved}`}</span>
              </li>
            )
          })}
        </ul>
      </div>

      <section>
        <div className="flex items-baseline justify-between">
          <p className="text-[15px] font-bold text-ink-900">완주상 · {view.finishers.length}명</p>
          {view.finishers.length > 0 && (
            <button className="pill-action text-brand-600" onClick={() => copy('finish', ['이름\t사번\t부서\t달성한 챌린지', ...view.finishers.map((p) => line(p, p.wins.join(', ')))].join('\n'))}>
              {copied === 'finish' ? '복사했어요' : '명단 복사'}
            </button>
          )}
        </div>
        <p className="text-[13px] text-ink-500">목표를 달성한 사람 모두 · 한 사람은 한 번만</p>
        {view.finishers.length === 0 ? <p className="mt-2 text-[14px] text-ink-500">달성한 사람이 없어요.</p> : (
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {view.finishers.map((p) => (
              <li key={p.id} className="py-2.5">
                <p className="text-[14px] text-ink-900"><b>{p.name}</b> <span className="text-ink-500">{p.dept ?? '부서 없음'} · {p.number}</span></p>
                <p className="text-[13px] text-ink-500">{p.wins.join(', ')}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <p className="text-[15px] font-bold text-ink-900">행운상 추첨</p>
        <p className="text-[13px] text-ink-500">완주상 명단에서 뽑아요. 같은 사람은 한 번만 뽑혀요.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-[14px] text-ink-700">
            <input type="number" inputMode="numeric" min={1} max={50} value={count} onChange={(e) => setCount(e.target.value)} className="input-field w-20 py-2 text-right tabular-nums" aria-label="뽑을 사람 수" />명
          </label>
          <button type="button" role="checkbox" aria-checked={weighted} className="chip" onClick={() => setWeighted(!weighted)}>달성한 챌린지 수만큼 기회</button>
        </div>
        <button className="btn-primary mt-3" disabled={view.finishers.length === 0} onClick={draw}>{drawn ? '다시 뽑기' : '추첨하기'}</button>
        {drawn && (
          <div className="mt-3 rounded-2xl bg-brand-50 p-4">
            <div className="flex items-baseline justify-between">
              <p className="text-[13px] text-ink-600">{drawn.at} 추첨 · {drawn.names.length}명</p>
              <button className="pill-action text-brand-600" onClick={() => copy('draw', [`${monthLabel(ym)} 챌린지 행운상 (${drawn.at} 추첨)`, ...drawn.names.map((p) => line(p))].join('\n'))}>
                {copied === 'draw' ? '복사했어요' : '결과 복사'}
              </button>
            </div>
            <ol className="mt-2 space-y-1">
              {drawn.names.map((p, i) => (
                <li key={p.id} className="text-[15px] text-ink-900"><span className="tabular-nums text-ink-500">{i + 1}.</span> <b>{p.name}</b> <span className="text-[13px] text-ink-500">{p.dept ?? '부서 없음'}</span></li>
              ))}
            </ol>
            <p className="mt-2 text-[12px] text-ink-500">결과는 저장되지 않아요. 공지 전에 복사해 두세요.</p>
          </div>
        )}
      </section>

      <section>
        <p className="text-[15px] font-bold text-ink-900">모임상</p>
        <p className="text-[13px] text-ink-500">달성자가 가장 많은 챌린지 · 그 챌린지 달성자 모두</p>
        {view.groups.length === 0 ? <p className="mt-2 text-[14px] text-ink-500">해당 챌린지가 없어요.</p> : view.groups.map((c) => (
          <div key={c.id} className="mt-2 rounded-2xl border border-line p-3">
            <p className="text-[14px] font-bold text-ink-900">{c.title} <span className="font-normal text-ink-500">· 달성 {c.achieved}명 / 참여 {c.participants}명</span></p>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-700">{(c.achievers ?? []).filter((a) => !a.retired).map((a) => a.name).join(', ')}</p>
          </div>
        ))}
        {view.groups.length > 1 && <Notice tone="info">달성 인원이 같은 챌린지가 {view.groups.length}개예요. 달성률이나 공동 수상으로 정해 주세요.</Notice>}
      </section>

      <section>
        <p className="text-[15px] font-bold text-ink-900">개설자상</p>
        <p className="text-[13px] text-ink-500">직원이 연 챌린지 중 달성자 3명 이상</p>
        {view.openers.length === 0 ? <p className="mt-2 text-[14px] text-ink-500">해당하는 사람이 없어요.</p> : (
          <ul className="mt-2 space-y-1">
            {view.openers.map((c) => (
              <li key={c.id} className="text-[14px] text-ink-900"><b>{c.creator}</b> <span className="text-ink-500">— {c.title} (달성 {c.achieved}명)</span></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
