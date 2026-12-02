'use client'

// 걸음 수 연동 — 아이폰 '건강' 앱의 걸음 수를 단축어가 매일 보내 줍니다.
// 연동 코드는 받을 때 한 번만 보여 줌(서버엔 해시만 저장). 걸음 수는 지금은 보기용(운동 기록·순위와 별개).
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { useMe } from '@/lib/me'
import { useDialog } from '@/lib/dialog'
import { Loading, NeedLogin, Notice } from '@/lib/ui'
import InfoTip from './InfoTip'

type Day = { date: string; steps: number | null }
type Loaded = { ready: boolean; linked?: boolean; lastUsedAt?: string | null; today?: string; days?: Day[] }

/** 단축어 공유 링크(iCloud). TK님이 만든 단축어를 공유하면 Vercel 환경변수로 넣습니다. */
const SHORTCUT_URL = process.env.NEXT_PUBLIC_STEPS_SHORTCUT_URL ?? ''
/** 갤럭시 앱(android/ 폴더, build-apk.ps1 로 빌드) */
const APK_URL = '/downloads/umteuda-steps.apk'
const DOW = ['일', '월', '화', '수', '목', '금', '토']

function isIos() {
  return typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)
}
function isAndroid() {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
}
/**
 * 갤럭시 앱을 열면서 코드를 넘겨 줌.
 * 앱이 아직 없으면 브라우저가 플레이스토어로 보내 "항목을 찾을 수 없음"이 뜨므로(스토어에 없는 앱),
 * browser_fallback_url 로 APK 내려받기로 대신 보냄.
 */
function appLink(token: string) {
  const fallback = typeof window !== 'undefined' ? `${window.location.origin}${APK_URL}` : APK_URL
  return `intent://link?code=${encodeURIComponent(token)}#Intent;scheme=umteuda;package=org.sgrh.umteuda.steps;S.browser_fallback_url=${encodeURIComponent(fallback)};end`
}
function fmtWhen(iso: string) {
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))
}

export default function StepSync() {
  const { me, requireMe } = useMe()
  const dialog = useDialog()
  const [state, setState] = useState<Loaded | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null)
  const [ios, setIos] = useState(false)
  const [android, setAndroid] = useState(false)

  async function load() {
    const r = await api<Loaded>('/api/me/steps')
    setState(r.ok ? r.data : { ready: false })
  }

  useEffect(() => {
    setIos(isIos())
    setAndroid(isAndroid())
    if (!me) { setState(null); setToken(null); return }
    load()
  }, [me])

  if (!me) return <NeedLogin text="본인 확인을 하면 아이폰 걸음 수를 움트다로 가져올 수 있어요." onLogin={() => requireMe()} />
  if (!state) return <Loading lines={2} />
  if (!state.ready) return <p className="text-[14px] text-ink-500">걸음 수 연동은 준비 중이에요.</p>

  async function issue() {
    if (state?.linked && !(await dialog.confirm({
      title: '새 연동 코드를 받을까요?',
      message: '지금 단축어에 넣어 둔 옛 코드는 더 이상 쓸 수 없어요. 새 코드를 단축어에 다시 넣어야 해요.',
      confirmText: '새로 받기',
    }))) return
    setBusy(true); setMsg(null)
    const r = await api<{ ready?: boolean; token?: string }>('/api/me/steps', { method: 'POST' })
    setBusy(false)
    if (!r.ok || !r.data.token) { setMsg({ tone: 'error', text: r.message || '코드를 받지 못했어요.' }); return }
    setToken(r.data.token)
    setState((cur) => (cur ? { ...cur, linked: true, lastUsedAt: null } : cur))
  }

  async function unlink() {
    if (!(await dialog.confirm({
      title: '걸음 수 연동을 끊을까요?',
      message: '단축어가 더 이상 걸음 수를 보낼 수 없어요. 지금까지 받은 걸음 수는 남아요.',
      confirmText: '연동 끊기',
      tone: 'danger',
    }))) return
    setBusy(true); setMsg(null)
    const r = await api('/api/me/steps', { method: 'DELETE' })
    setBusy(false)
    if (!r.ok) { setMsg({ tone: 'error', text: r.message || '연동을 끊지 못했어요.' }); return }
    setToken(null)
    setState((cur) => (cur ? { ...cur, linked: false, lastUsedAt: null } : cur))
    setMsg({ tone: 'info', text: '연동을 끊었어요. 아이폰 단축어 앱에서 ‘움트다 걸음 수’ 단축어와 자동화도 지워 주세요.' })
  }

  async function copy() {
    if (!token) return
    try {
      await navigator.clipboard.writeText(token)
      setMsg({ tone: 'success', text: '코드를 복사했어요. 단축어를 추가할 때 붙여 넣어 주세요.' })
    } catch {
      setMsg({ tone: 'info', text: '복사가 안 되면 코드를 길게 눌러 직접 복사해 주세요.' })
    }
  }

  const days = state.days ?? []
  const todaySteps = days.find((d) => d.date === state.today)?.steps ?? null
  const maxSteps = Math.max(8000, ...days.map((d) => d.steps ?? 0))
  const hasAny = days.some((d) => d.steps !== null)

  return (
    <div className="space-y-4">
      {state.linked && (
        <>
          <div className="flex items-end justify-between gap-4">
            <p className="num text-[44px] leading-[0.9] text-ink-900">
              {todaySteps === null ? '—' : todaySteps.toLocaleString('ko-KR')}<span className="ml-1 text-[16px] font-black tracking-normal text-ink-500">보</span>
            </p>
            <p className="pb-1 text-right text-[12px] font-semibold text-ink-500">
              {state.lastUsedAt ? <>마지막으로 받은 때<br />{fmtWhen(state.lastUsedAt)}</> : hasAny ? <>새 코드로는<br />아직 받지 않았어요</> : '아직 받은 걸음 수가 없어요'}
            </p>
          </div>
          {hasAny && (
            <>
              <div className="flex h-[72px] items-end gap-2" aria-hidden="true">
                {days.map((d) => {
                  const isToday = d.date === state.today
                  const h = d.steps ? Math.max(6, Math.round((d.steps / maxSteps) * 56)) : 4
                  return (
                    <div key={d.date} className="flex flex-1 flex-col items-center gap-1.5">
                      <div className={`w-full rounded-md ${d.steps ? (isToday ? 'bg-brand-300 ring-2 ring-ink-900' : 'bg-ink-900') : 'bg-ink-100'}`} style={{ height: h }} />
                      <span className={`text-[12px] ${isToday ? 'font-black text-ink-900' : 'font-semibold text-ink-500'}`}>{DOW[new Date(`${d.date}T00:00:00Z`).getUTCDay()]}</span>
                    </div>
                  )
                })}
              </div>
              <p className="sr-only">{days.map((d) => `${d.date.slice(5)} ${d.steps ?? 0}보`).join(', ')}</p>
            </>
          )}
        </>
      )}

      {!state.linked && !token && (
        <p className="text-[14px] leading-relaxed text-ink-700">
          {android
            ? '갤럭시는 ‘움트다 걸음 수’ 앱이 삼성 헬스 걸음 수를 움트다로 보내 줘요. 앱을 깔고 연동 코드를 한 번만 넣으면 돼요.'
            : <>아이폰 &lsquo;건강&rsquo; 앱의 걸음 수를 단축어가 매일 움트다로 보내 줘요. 연동 코드를 받아 단축어에 한 번만 넣으면 돼요.</>}
        </p>
      )}

      {token && android && (
        <div className="space-y-3 rounded-lg border-2 border-ink-900 p-4">
          <p className="text-[13px] font-bold text-ink-900">내 연동 코드 <span className="font-semibold text-ink-500">(지금만 보여요)</span></p>
          <p className="select-all break-all rounded-md bg-ink-50 px-3 py-2 font-mono text-[13px] text-ink-900">{token}</p>
          <a href={appLink(token)} className="btn-primary block w-full text-center">갤럭시 앱에 코드 넣기</a>
          <div className="flex gap-2">
            <a href={APK_URL} download className="btn-secondary flex-1 text-center">앱 받기</a>
            <button type="button" onClick={copy} className="btn-secondary flex-1">코드 복사</button>
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-ink-700">
            <li>&lsquo;앱 받기&rsquo;로 설치해요. &lsquo;출처를 알 수 없는 앱&rsquo; 경고가 뜨면 이번만 허용해 주세요.</li>
            <li>&lsquo;갤럭시 앱에 코드 넣기&rsquo;를 누르면 앱이 열리며 코드가 들어가요.</li>
            <li>앱에서 &lsquo;저장하고 연결하기&rsquo; → 걸음 수 읽기를 허용하면 끝이에요. 그 뒤로는 2시간마다 알아서 보내요.</li>
          </ol>
          <p className="text-[12px] text-ink-500">걸음 수가 0이면 삼성 헬스 › 설정 › Health Connect에서 걸음 수 보내기를 켜 주세요. 이 코드는 남에게 보여 주지 마세요.</p>
        </div>
      )}

      {token && !android && (
        <div className="space-y-3 rounded-lg border-2 border-ink-900 p-4">
          <p className="text-[13px] font-bold text-ink-900">내 연동 코드 <span className="font-semibold text-ink-500">(지금만 보여요)</span></p>
          <p className="select-all break-all rounded-md bg-ink-50 px-3 py-2 font-mono text-[13px] text-ink-900">{token}</p>
          <div className="flex gap-2">
            <button type="button" onClick={copy} className="btn-secondary flex-1">코드 복사</button>
            {SHORTCUT_URL && (
              <a href={SHORTCUT_URL} target="_blank" rel="noopener noreferrer" className="btn-primary flex-1 text-center">단축어 받기</a>
            )}
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-ink-700">
            <li>&lsquo;코드 복사&rsquo;를 누르고 &lsquo;단축어 받기&rsquo;로 단축어를 추가해요.</li>
            <li>추가할 때 코드를 묻는 칸에 붙여 넣어요.</li>
            <li>처음 한 번 실행하면 건강 데이터 접근을 물어요. &lsquo;걸음&rsquo;을 허용해 주세요.</li>
            <li>단축어 앱 › 자동화 › 매일 저녁 시간에 이 단축어를 &lsquo;즉시 실행&rsquo;으로 걸어 두면 끝이에요.</li>
          </ol>
          <p className="text-[12px] text-ink-500">이 코드는 비밀번호처럼 남에게 보여 주지 마세요. 잃어버리면 새로 받으면 돼요.</p>
        </div>
      )}

      {android && !token && (
        <a href={APK_URL} download className="pill-action -ml-2.5 inline-block text-ink-900 underline">갤럭시 앱(움트다 걸음 수) 받기</a>
      )}
      {!ios && !android && !state.linked && !token && (
        <Notice tone="info">아이폰은 단축어로, 갤럭시는 &lsquo;움트다 걸음 수&rsquo; 앱으로 연동해요. 휴대폰에서 이 화면을 열어 주세요.</Notice>
      )}

      <div className="flex gap-2">
        <button type="button" onClick={issue} disabled={busy} className={state.linked ? 'btn-secondary flex-1' : 'btn-primary flex-1'}>
          {busy ? '처리 중…' : state.linked ? '새 연동 코드 받기' : '연동 코드 받기'}
        </button>
        {state.linked && (
          <button type="button" onClick={unlink} disabled={busy} className="btn-secondary">연동 끊기</button>
        )}
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <InfoTip label="걸음 수 안내">
        <ul className="space-y-1">
          <li>걸음 수는 내 화면에만 보여요. 운동 기록·순위·나무에는 아직 들어가지 않아요.</li>
          <li>같은 날 여러 번 보내면 가장 큰 숫자가 남아요. 단축어가 하루 빠져도 6일 전까지는 다시 보낼 수 있어요.</li>
          <li>애플워치·갤럭시 워치 걸음도 폰 건강 앱에서 합쳐져 들어와요(겹친 걸음은 한 번만 셈).</li>
        </ul>
      </InfoTip>
    </div>
  )
}
