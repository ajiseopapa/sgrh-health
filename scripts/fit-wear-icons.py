# 꾸미기 덧입히기 그림을 새 아이콘(디자이너 v9 시트)으로 다시 만듭니다 — 12-02 TK
#   옛 v5 덧입히기 그림(item-<칸>-<이름>-<m|f>.png)이 있던 자리·크기를 기준으로 새 아이콘을 얹고,
#   아이템마다 크기(k)·옮김(dx, dy)·상자(box)를 손으로 맞춥니다. 좌표는 512×768 캔버스 픽셀.
#   판 6(12-03, 기준서 3-1): 모자 칸은 512×928(위 빈칸 160px)로 저장해 모자가 머리 위로 올라갈 수 있음.
#   나머지 칸은 512×768 그대로 — 앱(CharacterFigure)이 그림마다 아래를 맞춰 겹치므로 두 판이 섞여도 제자리.
#   python scripts/fit-wear-icons.py <출력 폴더> [--preview]
#   출력 폴더를 public/game/v22/wear 로 주면 실제 그림을 덮어씁니다(옛 그림은 git 에 남아 있음).
import re, sys, os
from PIL import Image, ImageDraw, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W = os.path.join(ROOT, 'public/game/v22/wear')
C = os.path.join(ROOT, 'public/game/v22/characters')
SRC = os.path.join(ROOT, 'design/wear-v5-overlays')  # 옛 덧입히기 그림(자리 기준) 보관본
TOP = 160  # 판 6: 모자 그림은 위에 이만큼 빈칸을 붙인 512×928로 저장
HAT_DIR = os.path.join(ROOT, 'design/hat-rule-2026-12-02/received-2026-12-03')  # 12-03 디자이너 모자(1024×1536, 가운데 정렬)

# k: 옛 상자 대비 배율 · dx, dy: 옮김 · box: (가로, 세로) 직접 지정 · center: (x, y) 직접 지정(캐릭터 가운데 기준 dx)
TUNE = {
  'hair_greenribbon':  dict(k=1.5, dy=-6),
  'hair_creamribbon':  dict(k=1.5, dy=-6),
  'hair_whiteflower':  dict(k=1.5, dy=-6),
  'hair_pinkflower':   dict(k=1.5, dy=-6),
  'hair_hairpins':     dict(k=1.35),
  'hair_sproutclip':   dict(k=1.6, dy=-8),
  'hand_idbadge':      dict(box=(78, 170), cx=0, top=372),
  'hand_pen':          dict(k=1.4),
  'hand_smartwatch':   dict(k=1.5),
  'hand_towel':        dict(box=(150, 120), cx=105, top=500),
  'back_greenbackpack':dict(box=(330, 330), cx=0, top=330),
  'effect_sparkles':   dict(special='sparkles'),
}

def char_cx(g):
  bb = Image.open(f'{C}/char-{g}-workout.png').getbbox()
  return (bb[0] + bb[2]) // 2

def icon(key):
  s, i = key.split('_', 1)
  im = Image.open(f'{W}/icon-{s}-{i}.png').convert('RGBA')
  return im.crop(im.getbbox())

def paste_fit(layer, im, box_w, box_h, cx, cy):
  sc = min(box_w / im.width, box_h / im.height)
  im = im.resize((max(1, round(im.width * sc)), max(1, round(im.height * sc))), Image.LANCZOS)
  layer.alpha_composite(im, (round(cx - im.width / 2), round(cy - im.height / 2)))

# 머리 치수(12-02 눈금으로 잼): 머리카락 좌우, 눈 위쪽, 귀 가운데(좌, 우, 높이)
HEAD = {
  'm': dict(l=60, r=440, eye=235, ear=(110, 392, 275)),
  'f': dict(l=63, r=403, eye=230, ear=(89, 375, 272)),
  'b': dict(l=66, r=436, eye=210, ear=(127, 383, 250)),
}
# 모자: 가로 = 머리카락 폭 × w, 아래 끝 = 눈 위쪽 - gap(눈·안경을 가리지 않음). 위가 잘리면 줄임
HATS = {
  # 12-03 TK: 버킷햇·밀짚모자는 머리카락이 모자 위·바깥으로 안 보일 만큼 키움(포니테일 윗부분 포함),
  #   야구모자는 얼굴보다 커 보여 줄임, 비니는 세로를 90%로 납작하게(sy). 삐짐은 scratchpad hat_tune.py로 셈
  'hat_buckethat': dict(w=1.12, gap=14, src='hat-buckethat.webp'),
  'hat_strawhat':  dict(w=1.3, gap=14, src='hat-strawhat.webp'),
  'hat_hairband':  dict(w=0.86, gap=26, src='hat-hairband.webp'),
  'hat_baseballcap': dict(w=0.94, gap=8, src='hat-baseballcap.webp'),  # 12-03 TK: 받은 그림으로 먼저 씀(디자이너 새 판 그림이 오면 바꿈)
  'hat_beanie':      dict(w=1.06, gap=10, sy=0.9, src='hat-beanie.webp'),
  'effect_laurel': dict(w=1.0, gap=12),    # 머리에 얹은 월계관(아래 끝이 눈 위)
}

def hat_src(t):
  # 받은 모자 그림: 바탕 얼룩(알파 40 미만)은 지우고 거의 불투명(245 이상)은 불투명으로, 반으로 줄여 잘라 냄
  im = Image.open(os.path.join(HAT_DIR, t['src'])).convert('RGBA')
  a = im.getchannel('A').point(lambda v: 0 if v < 40 else (255 if v >= 245 else v))
  im.putalpha(a)
  im = im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
  return im.crop(im.getbbox())

def tall(layer):
  # 512×768 그림을 512×928(위 빈칸 TOP)로
  out = Image.new('RGBA', (512, 768 + TOP), (0, 0, 0, 0))
  out.alpha_composite(layer, (0, TOP))
  return out

def hat_layer(key, g):
  h = HEAD[g]; t = HATS[key]
  ic = hat_src(t) if 'src' in t else icon(key)
  hw = h['r'] - h['l']; cx = (h['l'] + h['r']) / 2
  top = TOP if key.startswith('hat_') else 0  # 모자는 512×928, 월계관은 옛 판
  bottom = h['eye'] - t['gap'] + top
  sy = t.get('sy', 1.0)  # 세로 배율(1보다 작으면 납작하게)
  k = min(hw * t['w'] / ic.width, (bottom - 2) / (ic.height * sy))
  ic = ic.resize((round(ic.width * k), round(ic.height * k * sy)), Image.LANCZOS)
  layer = Image.new('RGBA', (512, 768 + top), (0, 0, 0, 0))
  layer.alpha_composite(ic, (round(cx - ic.width / 2), bottom - ic.height))
  return layer

def headphones_layer(g):
  # 이어컵 가운데가 귀에 오게: 아이콘에서 두 컵 가운데는 가로 17%·83%, 세로 81% 자리
  h = HEAD[g]; el, er, ey = h['ear']
  ic = icon('hat_catheadphones')
  k = (er - el) / (ic.width * 0.66)
  ic = ic.resize((round(ic.width * k), round(ic.height * k)), Image.LANCZOS)
  x = round((el + er) / 2 - ic.width / 2); y = round(ey - ic.height * 0.81)
  layer = Image.new('RGBA', (512, 768), (0, 0, 0, 0))
  layer.alpha_composite(ic, (x, max(2, y)))
  return layer

# 디자이너가 '입은 모양'으로 따로 그린 것(12-02, design/wear-worn-2026-12-02): 1024×1536(캐릭터 캔버스의 2배)에 남성형 기준 자리.
#   몸에 거는 것은 그대로 반으로 줄여 씀. 모자는 머리 가운데·눈 높이에 맞춰 옮김(단발녀는 위가 잘리지 않게 줄임)
WORN = {
  'hand_crossbodybag': 'body', 'hand_stethoscope': 'body', 'hand_towel': 'body',
  'back_greenbackpack': 'body', 'hat_baseballcap': 'hat',
}
# 몸통(셔츠) 윗가운데와 크기(남성형 대비) — 12-02 셔츠 색으로 잼
BODY = {
  'm': dict(cx=256.5, top=358, k=1.0),
  'f': dict(cx=234, top=376, k=0.86),
  'b': dict(cx=250.5, top=364, k=0.92),
}
WORN_DIR = os.path.join(ROOT, 'design/wear-worn-2026-12-02')
FRONT = {'back_greenbackpack'}  # 몸 뒤(가방) + 몸 앞(어깨끈) 두 장

def worn_src(key, front=False):
  s, i = key.split('_', 1)
  im = Image.open(f'{WORN_DIR}/worn-{s}-{i}{"-front" if front else ""}.png').convert('RGBA')
  return im.resize((512, 768), Image.LANCZOS)

def worn_layer(key, g, front=False):
  im = worn_src(key, front)
  if WORN[key] == 'body':
    # 몸통(셔츠) 윗가운데를 기준으로 옮기고 몸통 크기만큼 줄임 — 남성형 그림 기준
    t = BODY[g]; mb = BODY['m']
    if g == 'm': return im
    k = t['k']
    sm = im.resize((round(512 * k), round(768 * k)), Image.LANCZOS)
    out = Image.new('RGBA', (512, 768), (0, 0, 0, 0))
    out.alpha_composite(sm, (round(t['cx'] - mb['cx'] * k), round(t['top'] - mb['top'] * k)))
    return out
  bb = im.getbbox(); part = im.crop(bb)
  h = HEAD[g]; m = HEAD['m']
  cx = (bb[0] + bb[2]) / 2 + ((h['l'] + h['r']) - (m['l'] + m['r'])) / 2
  bottom = bb[3] + (h['eye'] - m['eye'])
  k = min(1.0, (bottom - 2) / part.height)
  part = part.resize((round(part.width * k), round(part.height * k)), Image.LANCZOS)
  out = Image.new('RGBA', (512, 768), (0, 0, 0, 0))
  out.alpha_composite(part, (round(cx - part.width / 2), round(bottom - part.height)))
  return out

def build(key, g):
  if key in HATS: return hat_layer(key, g)  # 받은 모자 그림(src)이 있으면 '입은 모양'보다 먼저
  if key in WORN: return worn_layer(key, g)
  if key == 'hat_catheadphones': return headphones_layer(g)
  s, i = key.split('_', 1)
  old = Image.open(f'{SRC}/item-{s}-{i}-{g}.png').convert('RGBA')
  bb = old.getbbox()
  layer = Image.new('RGBA', old.size, (0, 0, 0, 0))
  t = TUNE.get(key, {})
  ic = icon(key)
  if t.get('special') == 'sparkles':
    # 반짝이 묶음을 머리 양옆에 크고 작게 둘
    ccx = char_cx(g)
    paste_fit(layer, ic, 120, 120, ccx + 165, 150)
    paste_fit(layer, ImageOps.mirror(ic), 84, 84, ccx - 170, 300)
    return layer
  if 'box' in t:
    bw, bh = t['box']
    cx = char_cx(g) + t.get('cx', 0)
    sc = min(bw / ic.width, bh / ic.height)
    cy = t['top'] + ic.height * sc / 2
    paste_fit(layer, ic, bw, bh, cx, cy)
    return layer
  k = t.get('k', 1.0)
  bw, bh = (bb[2] - bb[0]) * k, (bb[3] - bb[1]) * k
  cx = (bb[0] + bb[2]) / 2 + t.get('dx', 0)
  cy = (bb[1] + bb[3]) / 2 + t.get('dy', 0)
  paste_fit(layer, ic, bw, bh, cx, cy)
  return layer

# 아이콘 모양 그대로는 '입은 모습'이 안 나와 디자이너가 새로 그릴 5종(design/wear-redraw-2026-12-02) — 여기서는 만들지 않음
# 비니는 12-03 받은 그림(판 6 빈칸 덕에 머리 폭으로 들어감)으로 해결해서 뺌
REDRAW = {'hat_catheadphones'}   # 이어컵이 커서 귀에 맞추면 얼굴·안경을 덮음

# 단발녀(b, 11-27): 여성형 그림을 옮겨서 만듦. 눈 가운데가 여성형(228, 257) → 단발녀(255, 232), 머리숱이 더 위·옆으로 큼
BOB = {
  'hat':    dict(dx=27, dy=-40, k=1.08),
  'hair':   dict(dx=40, dy=-25, k=1.0),
  'face':   dict(dx=27, dy=-25, k=1.0),
  'effect': dict(dx=27, dy=-25, k=1.0),
  'back':   dict(dx=0, dy=0, k=1.0),
  'hand':   dict(dx=0, dy=0, k=1.0),
}
BOB_KEY = {'effect_crown': dict(dx=27, dy=-8, k=1.0), 'effect_sprout': dict(dx=27, dy=-12, k=1.0)}

# 머리를 덮는 모자: 단발녀는 머리가 캔버스 위쪽에 붙어 있어 그냥 올리면 잘리고, 내리면 눈을 가림
#   → 모자 아래 끝을 눈 바로 위(y=220)에 맞추고, 위가 잘리지 않을 만큼 줄임
BOB_CAP = {'hat_beanie', 'hat_buckethat', 'hat_strawhat'}

def bob_layer(f_layer, key):
  if key in BOB_CAP:
    bb = f_layer.getbbox()
    part = f_layer.crop(bb)
    k = min(1.08, (220 - 2) / part.height)
    part = part.resize((round(part.width * k), round(part.height * k)), Image.LANCZOS)
    out = Image.new('RGBA', f_layer.size, (0, 0, 0, 0))
    cx = (bb[0] + bb[2]) / 2 + 27
    out.paste(part, (round(cx - part.width / 2), 220 - part.height), part)
    return out
  t = BOB_KEY.get(key) or BOB[key.split('_', 1)[0]]
  k = t['k']
  im = f_layer
  if k != 1.0:
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
  out = Image.new('RGBA', f_layer.size, (0, 0, 0, 0))
  # 눈 가운데(228, 257)를 기준으로 키우고 옮김
  ox = round(228 - 228 * k + t['dx']); oy = round(257 - 257 * k + t['dy'])
  top = im.getbbox()[1] + oy
  if top < 2: oy += 2 - top  # 캔버스 위로 잘리지 않게
  out.paste(im, (ox, oy), im)
  return out

def keys():
  src = open(os.path.join(ROOT, 'lib/game.ts'), encoding='utf8').read()
  ks = [f'{s}_{i}' for s, i in re.findall(r"item\('(hat|hair|face|back|hand|effect)', '(\w+)'", src)]
  only = [a.split('=', 1)[1] for a in sys.argv if a.startswith('--only=')]  # 예: --only=hat (칸만 만듦)
  return [k for k in ks if ('--all' in sys.argv or k not in REDRAW) and (not only or k.split('_')[0] in only)]

def fit_top(layer, slot):
  # 모자 칸은 모두 512×928로 저장(판 6). 옛 방식으로 만든 512×768 모자(고양이 헤드폰·입은 모양)는 위에 빈칸만 붙임
  return tall(layer) if slot == 'hat' and layer.height == 768 else layer

def main():
  out = sys.argv[1]
  os.makedirs(out, exist_ok=True)
  for key in keys():
    s, i = key.split('_', 1)
    for g in 'mf':
      layer = build(key, g)
      fit_top(layer, s).save(f'{out}/item-{s}-{i}-{g}.png', optimize=True)
      if key in FRONT:
        worn_layer(key, g, front=True).save(f'{out}/item-{s}-{i}-front-{g}.png', optimize=True)
      if g == 'f':
        bl = build(key, 'b') if (key in HATS or key in WORN) else bob_layer(layer, key)
        fit_top(bl, s).save(f'{out}/item-{s}-{i}-b.png', optimize=True)
        if key in FRONT:
          worn_layer(key, 'b', front=True).save(f'{out}/item-{s}-{i}-front-b.png', optimize=True)
  if '--preview' in sys.argv:
    for g in 'mfb':
      tiles = []
      for key in keys():
        s, i = key.split('_', 1)
        base = Image.open(f'{C}/char-{g}-workout.png').convert('RGBA')
        it = Image.open(f'{out}/item-{s}-{i}-{g}.png').convert('RGBA')
        base = tall(base)  # 미리보기는 모두 512×928 판(모자가 머리 위로 올라가는 모습까지)
        if it.height == 768: it = tall(it)
        bg = Image.new('RGBA', base.size, (236, 244, 224, 255))
        if s == 'back':
          bg.alpha_composite(it); bg.alpha_composite(base)
          if key in FRONT: bg.alpha_composite(Image.open(f'{out}/item-{s}-{i}-front-{g}.png').convert('RGBA'))
        else: bg.alpha_composite(base); bg.alpha_composite(it)
        bg = bg.resize((192, 348), Image.LANCZOS)
        ImageDraw.Draw(bg).text((4, 3), i, fill=(0, 0, 0))
        tiles.append(bg)
      cols = 12
      rows = (len(tiles) + cols - 1) // cols
      sheet = Image.new('RGB', (cols * 192, rows * 348), (255, 255, 255))
      for n, t in enumerate(tiles): sheet.paste(t, ((n % cols) * 192, (n // cols) * 348))
      sheet.save(f'{out}/preview-{g}.png')
  print('ok', len(keys()))

main()
