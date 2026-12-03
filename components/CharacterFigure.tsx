// 캐릭터 그림 — 기본 캐릭터·의상·입은 아이템을 겹쳐 그립니다(lib/game.ts characterLayers).
// 모든 그림이 같은 캔버스라 같은 크기로 겹치기만 하면 제자리에 맞습니다. 아이템이 없으면 한 장짜리 그림 그대로.
// 판 6(12-03, 기준서 3-1): 새 판은 512×928(옛 512×768 위에 빈칸 160px, 모자 자리). 칸은 그대로 2:3이고,
// 그림마다 아래를 칸 바닥에 맞추고 높이는 그림 비율대로 둠 → 옛 판(768)은 칸에 꼭 맞고, 새 판(928)은 위 160행이 칸 위로 삐져나옴.
// 그래서 옛 그림에 빈칸을 붙여 다시 저장하지 않아도 두 판이 섞여서 제자리에 겹침
import { characterLayers, characterOf, Equipped } from '@/lib/game'

export default function CharacterFigure({ charKey, outfit, equipped, width, className = '', label, reserveTop = false }: {
  charKey: string | null | undefined
  outfit?: string | null
  equipped?: Equipped | null
  width: number
  className?: string
  /** 화면 읽기용 이름. 없으면 'OO형 캐릭터' */
  label?: string
  /** 모자를 썼을 때 칸 위로 올라가는 만큼(판 6 빈칸 160/512) 위에 자리를 비움. 스크롤 창 맨 위처럼 위가 잘리는 곳에서 씀 */
  reserveTop?: boolean
}) {
  const layers = characterLayers(charKey, outfit, equipped)
  const height = Math.round((width * 3) / 2)
  const top = reserveTop && layers.some((src) => src.includes('/item-hat-')) ? Math.round((width * 160) / 512) : 0
  return (
    <span role="img" aria-label={label ?? `${characterOf(charKey).name} 캐릭터`}
      className={`relative inline-block shrink-0 overflow-visible ${className}`} style={{ width, height, marginTop: top || undefined }}>
      {layers.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={src + i} src={src} alt="" draggable={false} width={width}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-auto w-full max-w-none select-none" />
      ))}
    </span>
  )
}
