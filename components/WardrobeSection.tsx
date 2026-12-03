'use client'

// 프로필 탭 › 캐릭터 옷(11-20 정원에서 옮김) — 햇빛으로 사서 입고 벗습니다(11-19 TK).
// 11-20 TK: 운동복(기본) + 유니폼(SHOP_KEYS)만. 꾸미기(모자·안경 등)는 중단.
// 12-02 TK: 꾸미기 다시 엶 — 새 그림이 있는 29종(WEAR_READY). 칸마다 하나씩, 운동복·단발녀 위에 겹치고 유니폼이면 안 보임
//   (꾸미기를 고르면 서버가 유니폼을 벗김). 단발녀를 입은 채로 꾸미기를 해도 단발녀는 그대로
// 11-27 TK: 햇빛으로 사는 캐릭터(단발녀)도 이 목록의 운동복 바로 다음 칸. 입으면 캐릭터가 바뀌고(game_profiles.character),
//   운동복·유니폼을 누르면 원래 캐릭터(남성형·여성형)로 돌아감. 원래 캐릭터는 이 기기에 기억(BASE_KEY)
// 가격·잔액·가진 아이템 확인과 "옷 한 벌만" 규칙은 모두 서버가 합니다. 이 화면은 보여 주고 요청만 보냅니다.
import { useCallback, useState } from 'react'
import { api } from '@/lib/api'
import { WARDROBE_OPEN, CHARACTERS, characterOf, Equipped, isClothes, Item, itemIcon, ITEMS, SHOP_KEYS, Slot, WEAR_READY, wornClothes } from '@/lib/game'
import { Notice } from '@/lib/ui'
import CharacterFigure from './CharacterFigure'
import InfoTip from './InfoTip'
import { Sheet } from './Profile'

export interface WardrobeGame {
  sunlight: { balance: number }
  character: { owned: string[]; equipped: Equipped }
  characterKey: string | null
  outfitKey?: string | null
  ownedCharacters?: string[]
}

const SHOP_CHARS = CHARACTERS.filter((c) => c.shopKey)
/** 꾸미기 묶음(화면 표시용). 날개는 칸은 '등(back)'이지만 특별에, 배낭은 가방·소품에 보여 줌 */
const WEAR_GROUPS: { title: string; has: (it: Item) => boolean }[] = [
  { title: '모자', has: (it) => it.slot === 'hat' },
  { title: '머리 장식', has: (it) => it.slot === 'hair' },
  { title: '안경·얼굴', has: (it) => it.slot === 'face' },
  { title: '가방·소품', has: (it) => it.slot === 'hand' || (it.slot === 'back' && it.key !== 'back_wings') },
  { title: '특별', has: (it) => it.slot === 'effect' || it.key === 'back_wings' },
]
type ShopChar = (typeof SHOP_CHARS)[number]

function hasBatchim(word: string) {
  const c = word.charCodeAt(word.length - 1)
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0
}
const obj = (w: string) => `${w}${hasBatchim(w) ? '을' : '를'}`

export default function WardrobeSection<G extends WardrobeGame>({ game, onChange, bare = false }: { game: G; onChange: (g: G) => void; bare?: boolean }) {
  const [preview, setPreview] = useState<Item | ShopChar | null>(null) // 안 산 옷을 누르면 입어 본 모습을 먼저 보여 줌(11-20 TK)
  const closePreview = useCallback(() => setPreview(null), [])
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const { owned, equipped } = game.character
  const shopChar = SHOP_CHARS.find((c) => c.key === game.characterKey) ?? null // 지금 단발녀를 입고 있으면
  // 원래 캐릭터: 단발녀를 입는 동안 유니폼 칸 그림과, 벗을 때 돌아갈 캐릭터 — 단발녀는 여성형 전용이라 늘 여성형
  const base: string = shopChar ? (shopChar.base as string) : characterOf(game.characterKey).key
  const shopChars = SHOP_CHARS.filter((c) => c.base === base) // 남성형이면 단발녀 칸이 안 보임
  const worn = shopChar ? null : wornClothes(equipped)
  const ownedChars = game.ownedCharacters ?? []

  async function equip(slot: Slot, key: string | null) {
    const r = await api<{ game: G }>('/api/me/game/equip', { method: 'PUT', body: { slot, item: key } })
    if (!r.ok) { setMsg({ tone: 'error', text: r.message || '처리하지 못했어요.' }); return null }
    onChange({ ...r.data.game, characterKey: r.data.game.characterKey })
    return r.data.game
  }

  /** 캐릭터 바꾸기(단발녀 입기·벗기) */
  async function setCharacter(key: string, from: G = game) {
    const r = await api('/api/me/game/profile', { method: 'PUT', body: { character: key } })
    if (!r.ok) { setMsg({ tone: 'error', text: r.message || '처리하지 못했어요.' }); return false }
    onChange({ ...from, characterKey: key })
    return true
  }
  /** 단발녀를 입고 있으면 원래 캐릭터로 */
  async function takeOffShopChar(from: G = game) {
    if (!shopChar) return true
    return setCharacter(base, from)
  }

  const putOnText = (it: Item, bought: boolean) => isClothes(it.slot)
    ? `${obj(it.name)} ${bought ? '사서 ' : ''}입었어요.`
    : `${obj(it.name)} ${bought ? '사서 ' : ''}착용했어요.${worn?.uniform ? ' 유니폼은 벗었어요.' : ''}`
  const takeOffText = (it: Item) => isClothes(it.slot) ? `${obj(it.name)} 벗었어요.` : `${obj(it.name)} 뺐어요.`

  async function press(it: Item) {
    if (busy) return
    setMsg(null)
    const have = owned.includes(it.key)
    const wear = !isClothes(it.slot) // 꾸미기는 단발녀 위에도 그대로
    const on = (wear || !shopChar) && equipped[it.slot] === it.key
    if (!have) { setPreview(it); return }
    setBusy(it.key)
    if (!wear && !(await takeOffShopChar())) { setBusy(null); return } // 단발녀를 벗고 원래 캐릭터로 유니폼을 입음
    const done = await equip(it.slot, on ? null : it.key)
    setBusy(null)
    if (done) setMsg({ tone: 'success', text: on ? takeOffText(it) : putOnText(it, false) })
  }

  /** 미리보기 창에서 사기 → 바로 입기 */
  async function buy(it: Item) {
    if (busy || game.sunlight.balance < it.price) return
    setMsg(null)
    setBusy(it.key)
    const b = await api<{ game: G }>('/api/me/game/purchase', { method: 'POST', body: { item: it.key } })
    if (!b.ok) { setBusy(null); setPreview(null); setMsg({ tone: 'error', text: b.message || '사지 못했어요.' }); return }
    onChange(b.data.game)
    if (shopChar && isClothes(it.slot)) await takeOffShopChar(b.data.game)
    const done = await equip(it.slot, it.key)
    setBusy(null)
    setPreview(null)
    if (done) setMsg({ tone: 'success', text: putOnText(it, true) })
  }

  /** 단발녀 칸: 안 샀으면 미리보기, 샀으면 바꾸기, 입고 있으면 원래 캐릭터로 */
  async function pressChar(c: ShopChar) {
    if (busy) return
    setMsg(null)
    if (!ownedChars.includes(c.key)) { setPreview(c); return }
    setBusy(c.key)
    if (shopChar?.key === c.key) {
      if (await takeOffShopChar()) setMsg({ tone: 'success', text: '여성형으로 돌아왔어요.' })
    } else {
      if (await setCharacter(c.key)) setMsg({ tone: 'success', text: `${c.name}${hasBatchim(c.name) ? '이' : '가'} 됐어요.` })
    }
    setBusy(null)
  }

  async function buyChar(c: ShopChar) {
    if (busy || game.sunlight.balance < c.price) return
    setMsg(null); setBusy(c.key)
    const b = await api<{ game: G }>('/api/me/game/purchase', { method: 'POST', body: { item: c.shopKey } })
    if (!b.ok) { setBusy(null); setPreview(null); setMsg({ tone: 'error', text: b.message || '사지 못했어요.' }); return }
    const g = b.data.game
    onChange(g)
    const ok = await setCharacter(c.key, g)
    setBusy(null); setPreview(null)
    if (ok) setMsg({ tone: 'success', text: `${obj(c.name)} 사서 바꿨어요.` })
  }

  /** 입어 보기 그림 — 그 아이템 하나만(12-03 TK). 지금 입은 꾸미기를 겹치면 모자·안경·청진기·가방이 한꺼번에 붙어 아이템이 안 보임.
   *  지금 모습은 옆의 '지금' 그림이 보여 줌 */
  function tryOn(it: Item): Equipped {
    return { [it.slot]: it.key }
  }

  /** 운동복으로 — 입은 옷을 벗음(단발녀면 원래 캐릭터로) */
  async function toWorkout() {
    if (busy) return
    if (shopChar) {
      setMsg(null); setBusy('workout')
      const ok = await takeOffShopChar()
      setBusy(null)
      if (ok) setMsg({ tone: 'success', text: '운동복으로 갈아입었어요.' })
      return
    }
    if (!worn) return
    setMsg(null); setBusy('workout')
    const done = await equip(worn.slot, null)
    setBusy(null)
    if (done) setMsg({ tone: 'success', text: '운동복으로 갈아입었어요.' })
  }

  const list = ITEMS.filter((i) => SHOP_KEYS.has(i.key) && isClothes(i.slot))
  const wearItems = (has: (it: Item) => boolean) => ITEMS.filter((i) => WEAR_READY.has(i.key) && has(i))
  const card = (on: boolean) => `flex w-full flex-col items-center gap-1 rounded-xl border-2 px-1 pb-2 pt-2 disabled:opacity-60 ${on ? 'border-ink-900 bg-brand-300' : 'border-line bg-sheet'}`
  const workoutOn = !worn && !shopChar

  if (!WARDROBE_OPEN) return (
    <section className={bare ? 'pb-6 pt-2' : 'border-t border-line py-6'}>
      <p className="text-[14px] font-bold text-ink-700">캐릭터 옷</p>
      <div className="mt-3 rounded-2xl bg-brand-50 px-5 py-6 text-center">
        <p className="text-[15px] font-bold text-ink-900">업데이트 중이에요</p>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-600">옷과 꾸미기 아이템을 더 예쁘게 바꾸고 있어요. 조금만 기다려 주세요.<br />가지고 있는 햇빛과 산 아이템은 그대로 남아 있어요.</p>
      </div>
    </section>
  )

  const pc = preview && 'shopKey' in preview ? preview : null // 캐릭터(단발녀) 미리보기
  const pi = preview && !pc ? (preview as Item) : null

  return (
    <section className={bare ? 'pb-6 pt-2' : 'border-t border-line py-6'}>
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-[14px] font-bold text-ink-700">캐릭터 옷</p>
          <p className="mt-1 text-[13px] text-ink-500">햇빛으로 유니폼과 꾸미기를 사서 입어요.</p>
          <InfoTip label="옷 안내" className="mt-1">
            <ul className="space-y-1">
              <li>운동복은 기본 옷이에요. 유니폼은 햇빛으로 사서 입어요.</li>
              <li>산 유니폼은 계속 내 것이에요. 입은 유니폼을 다시 누르거나 운동복을 고르면 벗어요.</li>
              <li>여성형은 단발녀도 햇빛으로 사서 바꿀 수 있어요. 운동복이나 유니폼을 누르면 원래 여성형으로 돌아가요.</li>
              <li>꾸미기는 종류마다 하나씩 할 수 있어요. 운동복과 단발녀 위에 함께 보이고, 유니폼을 입으면 안 보여요. 유니폼을 입은 채로 꾸미기를 고르면 유니폼을 벗어요.</li>
            </ul>
          </InfoTip>
        </div>
        <p className="shrink-0 pb-0.5 text-[13px] text-ink-500">보유 햇빛 <span className="font-bold tabular-nums text-ink-900">{game.sunlight.balance}개</span></p>
      </div>

      <div className="mt-4 lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:items-start lg:gap-x-10">
        <div className="flex flex-col items-center gap-2 rounded-2xl bg-brand-50 py-4 lg:sticky lg:top-20">
          <CharacterFigure charKey={game.characterKey} outfit={null} equipped={equipped} width={128} label="지금 내 캐릭터" />
          <p className="text-[12px] font-bold text-ink-700">{shopChar ? shopChar.name : worn ? worn.name : '운동복'}</p>
        </div>

        <div className="mt-4 space-y-4 lg:mt-0">
          <div>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-6">
              <li>
                <button type="button" onClick={toWorkout} disabled={!!busy} aria-pressed={workoutOn}
                  aria-label={`운동복, 기본 옷${workoutOn ? ', 입는 중' : ', 눌러서 갈아입기'}`} className={card(workoutOn)}>
                  <CharacterFigure charKey={base} outfit={null} equipped={null} width={48} label="" />
                  <span className="text-[12px] font-bold leading-tight text-ink-900">운동복</span>
                  <span className={`text-[11px] leading-tight ${workoutOn ? 'font-bold text-ink-900' : 'text-ink-500'}`}>
                    {busy === 'workout' ? '처리 중' : workoutOn ? '입는 중' : '기본'}
                  </span>
                </button>
              </li>
              {shopChars.map((c) => {
                const have = ownedChars.includes(c.key)
                const on = shopChar?.key === c.key
                const short = !have && game.sunlight.balance < c.price
                return (
                  <li key={c.key}>
                    <button type="button" onClick={() => pressChar(c)} disabled={!!busy} aria-pressed={on}
                      aria-label={`${c.name}, ${on ? '입는 중, 눌러서 여성형으로' : have ? '가지고 있음, 눌러서 바꾸기' : `햇빛 ${c.price}개로 사기`}`}
                      className={card(on)}>
                      <span className={short ? 'opacity-50' : ''}><CharacterFigure charKey={c.key} outfit={null} equipped={null} width={48} label="" /></span>
                      <span className="text-[12px] font-bold leading-tight text-ink-900">{c.name}</span>
                      <span className={`text-[11px] leading-tight ${on ? 'font-bold text-ink-900' : 'text-ink-500'}`}>
                        {busy === c.key ? '처리 중' : on ? '입는 중' : have ? '가지고 있음' : `☀ ${c.price}`}
                      </span>
                    </button>
                  </li>
                )
              })}
              {list.map((it) => {
                const have = owned.includes(it.key)
                const on = worn?.key === it.key
                const short = !have && game.sunlight.balance < it.price
                return (
                  <li key={it.key}>
                    <button type="button" onClick={() => press(it)} disabled={!!busy} aria-pressed={on}
                      aria-label={`${it.name}, ${on ? '입는 중, 눌러서 벗기' : have ? '가지고 있음, 눌러서 입기' : `햇빛 ${it.price}개로 사기`}`}
                      className={card(on)}>
                      <span className={short ? 'opacity-50' : ''}><CharacterFigure charKey={base} outfit={null} equipped={{ [it.slot]: it.key }} width={48} label="" /></span>
                      <span className="text-[12px] font-bold leading-tight text-ink-900">{it.name}</span>
                      <span className={`text-[11px] leading-tight ${on ? 'font-bold text-ink-900' : 'text-ink-500'}`}>
                        {busy === it.key ? '처리 중' : on ? '입는 중' : have ? '가지고 있음' : `☀ ${it.price}`}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
          {WEAR_GROUPS.map((grp) => {
            const items = wearItems(grp.has)
            if (!items.length) return null
            return (
              <div key={grp.title}>
                <p className="mb-2 text-[13px] font-bold text-ink-700">{grp.title}</p>
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-6">
                  {items.map((it) => {
                    const have = owned.includes(it.key)
                    const on = equipped[it.slot] === it.key && !worn?.uniform
                    const short = !have && game.sunlight.balance < it.price
                    return (
                      <li key={it.key}>
                        <button type="button" onClick={() => press(it)} disabled={!!busy} aria-pressed={on}
                          aria-label={`${it.name}, ${on ? '착용 중, 눌러서 빼기' : have ? '가지고 있음, 눌러서 착용' : `햇빛 ${it.price}개로 사기`}`}
                          className={card(on)}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={itemIcon(it)} alt="" width={48} height={48} className={`h-12 w-12 object-contain ${short ? 'opacity-50' : ''}`} />
                          <span className="text-[12px] font-bold leading-tight text-ink-900">{it.name}</span>
                          <span className={`text-[11px] leading-tight ${on ? 'font-bold text-ink-900' : 'text-ink-500'}`}>
                            {busy === it.key ? '처리 중' : on ? '착용 중' : have ? '가지고 있음' : `☀ ${it.price}`}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          {preview && (() => {
            const short = Math.max(0, preview.price - game.sunlight.balance)
            return (
              <Sheet title="입어 보기" titleId="wardrobe-preview-title" onClose={closePreview}>
                <div className="flex flex-col items-center gap-3">
                  <div className="flex w-full justify-center gap-6 rounded-2xl bg-brand-50 py-5">
                    <div className="flex flex-col items-center gap-1">
                      <CharacterFigure charKey={game.characterKey} outfit={null} equipped={equipped} width={88} label="지금 모습" />
                      <span className="text-[12px] text-ink-500">지금</span>
                    </div>
                    <div className="flex flex-col items-center gap-1">
                      {pc
                        ? <CharacterFigure charKey={pc.key} outfit={null} equipped={null} width={136} label={`${pc.name} 캐릭터`} />
                        : <CharacterFigure charKey={isClothes(pi!.slot) ? base : game.characterKey} outfit={null} equipped={tryOn(pi!)} width={136} label={`${obj(preview.name)} 입은 모습`} />}
                      <span className="text-[12px] font-bold text-ink-900">{preview.name}</span>
                    </div>
                  </div>
                  <p className="text-[14px] text-ink-700">햇빛 <span className="font-bold text-ink-900">{preview.price}개</span> · 보유 {game.sunlight.balance}개</p>
                  <p className="text-center text-[12px] text-ink-500">
                    {pc ? '산 캐릭터는 계속 내 것이고, 햇빛으로 되돌릴 수 없어요. 운동복을 누르면 원래 여성형으로 돌아가요.' : pi && !isClothes(pi.slot) ? `산 꾸미기는 계속 내 것이고, 햇빛으로 되돌릴 수 없어요.${worn?.uniform ? ' 착용하면 유니폼은 벗어요.' : ''}` : '산 유니폼은 계속 내 것이고, 햇빛으로 되돌릴 수 없어요.'}
                  </p>
                  <div className="flex w-full gap-2">
                    <button type="button" onClick={closePreview} className="flex min-h-[48px] flex-1 items-center justify-center rounded-xl border-2 border-line bg-sheet text-[15px] font-bold text-ink-700">닫기</button>
                    <button type="button" onClick={() => (pc ? buyChar(pc) : buy(pi!))} disabled={!!busy || short > 0}
                      className="flex min-h-[48px] flex-[2] items-center justify-center rounded-xl bg-ink-900 text-[15px] font-bold text-paper disabled:bg-ink-300">
                      {busy === (pc ? pc.key : preview.name) || busy === (pi?.key ?? '') ? '사는 중' : short > 0 ? `햇빛 ${short}개 모자라요` : `햇빛 ${preview.price}개로 사서 ${pc ? '바꾸기' : pi && !isClothes(pi.slot) ? '착용' : '입기'}`}
                    </button>
                  </div>
                </div>
              </Sheet>
            )
          })()}
        </div>
      </div>
    </section>
  )
}
