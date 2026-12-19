// 内装のテクスチャ（手続き生成）。外部の画像は使わず、Canvas に描く。
// 参考にした内装：アール・デコの洋館の広間（木の格子パネル、灰緑の浮き彫りの帯、明るい石の床、深紅のカーペット）。
// 乱数は固定の種から作る（Math.random を使わない）。毎回同じ模様になる。
import * as THREE from 'three'

/** 固定の種の乱数（mulberry32） */
function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('[textures] 2D canvas is not available')
  return [c, ctx]
}

function toTexture(c: HTMLCanvasElement, color = true): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(c)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  if (color) texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** 全体に細かいむらを足す（綺麗すぎるとCGに見えるため） */
function grain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, rand: () => number): void {
  const image = ctx.getImageData(0, 0, w, h)
  const d = image.data
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * amount
    d[i] += n
    d[i + 1] += n
    d[i + 2] += n
  }
  ctx.putImageData(image, 0, 0)
}

/** 縦の木目を描く */
function woodGrain(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rand: () => number): void {
  for (let i = 0; i < w * 0.9; i++) {
    const gx = x + rand() * w
    const dark = rand() < 0.5
    ctx.strokeStyle = dark ? `rgba(60, 30, 12, ${0.05 + rand() * 0.12})` : `rgba(255, 210, 160, ${0.03 + rand() * 0.06})`
    ctx.lineWidth = 0.5 + rand() * 1.8
    ctx.beginPath()
    ctx.moveTo(gx, y)
    // ゆるく波打つ線
    const wobble = 2 + rand() * 5
    for (let gy = y; gy <= y + h; gy += 16) {
      ctx.lineTo(gx + Math.sin(gy * 0.02 + i) * wobble, gy)
    }
    ctx.stroke()
  }
}

// ---- 木の格子パネル（腰壁） ------------------------------------------------------------

/** 腰壁の1単位の大きさ m。テクスチャ1枚がこの範囲を表す */
export const WOOD_PANEL_TILE = { width: 1.2, height: 1.45 } as const

/** 2列×2段の四角い板。板ごとに色味が少し違い、溝と面取りの陰影がある */
export function createWoodPanelTexture(): THREE.CanvasTexture {
  const w = 512
  const h = 620
  const [c, ctx] = canvas(w, h)
  const rand = seeded(11)
  ctx.fillStyle = '#7a4a26'
  ctx.fillRect(0, 0, w, h)

  const cols = 2
  const rows = 2
  const gap = 10
  const cw = w / cols
  const rh = h / rows
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cw + gap / 2
      const y = r * rh + gap / 2
      const pw = cw - gap
      const ph = rh - gap
      // 板ごとの色むら
      const tone = 0.88 + rand() * 0.24
      ctx.fillStyle = `rgb(${Math.round(150 * tone)}, ${Math.round(92 * tone)}, ${Math.round(50 * tone)})`
      ctx.fillRect(x, y, pw, ph)
      woodGrain(ctx, x, y, pw, ph, rand)
      // 面取り：上と左は明るく、下と右は暗く
      ctx.fillStyle = 'rgba(255, 220, 180, 0.18)'
      ctx.fillRect(x, y, pw, 3)
      ctx.fillRect(x, y, 3, ph)
      ctx.fillStyle = 'rgba(30, 12, 4, 0.35)'
      ctx.fillRect(x, y + ph - 3, pw, 3)
      ctx.fillRect(x + pw - 3, y, 3, ph)
    }
  }
  // 板の間の溝
  ctx.fillStyle = 'rgba(25, 10, 3, 0.85)'
  for (let col = 0; col <= cols; col++) ctx.fillRect(col * cw - gap / 4, 0, gap / 2, h)
  for (let r = 0; r <= rows; r++) ctx.fillRect(0, r * rh - gap / 4, w, gap / 2)
  grain(ctx, w, h, 10, rand)
  return toTexture(c)
}

/** 付け柱・蛇腹・手すりに使う、縦の木目 */
export function createWoodGrainTexture(): THREE.CanvasTexture {
  const w = 256
  const h = 1024
  const [c, ctx] = canvas(w, h)
  const rand = seeded(23)
  ctx.fillStyle = '#8f5a30'
  ctx.fillRect(0, 0, w, h)
  woodGrain(ctx, 0, 0, w, h, rand)
  grain(ctx, w, h, 8, rand)
  return toTexture(c)
}

// ---- 灰緑の浮き彫りの帯（壁の上部） ------------------------------------------------------

/** 浮き彫りの1単位の大きさ m */
export const RELIEF_TILE = { width: 2.6, height: 1.3 } as const

/**
 * 木立とアーチを図案化した浮き彫り。明るい面と影を少しずらして描き、彫りの深さを出す。
 * 返すテクスチャは色用。bump は同じ絵を明るさとして使う
 */
export function createReliefTexture(): THREE.CanvasTexture {
  const w = 1024
  const h = 512
  const [c, ctx] = canvas(w, h)
  const rand = seeded(37)
  // 地：灰緑のしっくい
  const base = ctx.createLinearGradient(0, 0, 0, h)
  base.addColorStop(0, '#8a8c7c')
  base.addColorStop(1, '#7c7e6f')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)

  /** 同じ形を、影（右下へずらして暗く）→ 面（明るく）の順に描く */
  const carve = (draw: () => void) => {
    ctx.save()
    ctx.translate(3, 4)
    ctx.fillStyle = 'rgba(40, 42, 34, 0.32)'
    ctx.strokeStyle = 'rgba(40, 42, 34, 0.32)'
    draw()
    ctx.restore()
    ctx.fillStyle = 'rgba(176, 178, 160, 0.42)'
    ctx.strokeStyle = 'rgba(176, 178, 160, 0.42)'
    draw()
  }

  // 背景のアーチ（列柱）
  ctx.lineWidth = 6
  for (let i = 0; i < 4; i++) {
    const cx = i * (w / 4) + w / 8
    carve(() => {
      ctx.beginPath()
      ctx.moveTo(cx - 70, h)
      ctx.lineTo(cx - 70, h * 0.45)
      ctx.arc(cx, h * 0.45, 70, Math.PI, 0)
      ctx.lineTo(cx + 70, h)
      ctx.stroke()
    })
  }
  // 木立：幹と、丸くまとまった葉
  for (let i = 0; i < 7; i++) {
    const tx = (i + 0.5) * (w / 7) + (rand() - 0.5) * 40
    const top = h * (0.18 + rand() * 0.15)
    carve(() => {
      ctx.fillRect(tx - 5, top + 40, 10, h - top - 40)
      for (let k = 0; k < 5; k++) {
        ctx.beginPath()
        ctx.ellipse(tx + (rand() - 0.5) * 70, top + rand() * 70, 26 + rand() * 18, 18 + rand() * 12, 0, 0, Math.PI * 2)
        ctx.fill()
      }
    })
  }
  // 足元の草むら（アール・デコらしい扇形の連なり）
  for (let x = 0; x < w; x += 48) {
    carve(() => {
      ctx.beginPath()
      ctx.arc(x + 24, h, 22, Math.PI, 0)
      ctx.fill()
    })
  }
  // 上下の縁取り
  ctx.fillStyle = 'rgba(60, 62, 52, 0.6)'
  ctx.fillRect(0, 0, w, 6)
  ctx.fillRect(0, h - 6, w, 6)
  grain(ctx, w, h, 14, rand)
  return toTexture(c)
}

// ---- 明るい石の床 ------------------------------------------------------------------

/** 床の石1枚の大きさ m。テクスチャ1枚に 2×2 枚 */
export const STONE_TILE = 0.9

export function createStoneFloorTexture(): THREE.CanvasTexture {
  const size = 1024
  const [c, ctx] = canvas(size, size)
  const rand = seeded(53)
  const half = size / 2
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      const x = tx * half
      const y = ty * half
      const tone = 0.94 + rand() * 0.08
      ctx.fillStyle = `rgb(${Math.round(176 * tone)}, ${Math.round(166 * tone)}, ${Math.round(150 * tone)})`
      ctx.fillRect(x, y, half, half)
      // うっすらした石の筋
      for (let v = 0; v < 6; v++) {
        ctx.strokeStyle = rand() < 0.6 ? `rgba(150, 138, 118, ${0.12 + rand() * 0.15})` : `rgba(240, 234, 222, ${0.2 + rand() * 0.2})`
        ctx.lineWidth = 0.6 + rand() * 1.6
        ctx.beginPath()
        ctx.moveTo(x + rand() * half, y)
        ctx.bezierCurveTo(
          x + rand() * half,
          y + half * 0.33,
          x + rand() * half,
          y + half * 0.66,
          x + rand() * half,
          y + half,
        )
        ctx.stroke()
      }
    }
  }
  // 目地
  ctx.fillStyle = 'rgba(110, 98, 82, 0.7)'
  for (const p of [0, half]) {
    ctx.fillRect(p, 0, 3, size)
    ctx.fillRect(0, p, size, 3)
  }
  grain(ctx, size, size, 9, rand)
  return toTexture(c)
}

// ---- 深紅のカーペット --------------------------------------------------------------

/**
 * カーペット1枚分の絵（縁取りまで含む）。地は深紅にうっすら唐草風の模様、
 * 内側に金のジグザグの帯、外周に暗い縁。毛足のむらを細かく足す。
 * 縦横比はカーペットに合わせる（幅:長さ ≒ 2.8:8.7）
 */
export function createCarpetTexture(): THREE.CanvasTexture {
  const w = 640
  const h = 2080
  const [c, ctx] = canvas(w, h)
  const rand = seeded(71)

  // 地
  ctx.fillStyle = '#6e0f18'
  ctx.fillRect(0, 0, w, h)

  // 地の模様：ひし形の格子と、中に小さな花
  const cell = 80
  for (let y = 0; y < h + cell; y += cell) {
    for (let x = 0; x < w + cell; x += cell) {
      const ox = (Math.floor(y / cell) % 2) * (cell / 2)
      const cx = x + ox
      ctx.strokeStyle = 'rgba(150, 30, 40, 0.35)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(cx, y - cell / 2)
      ctx.lineTo(cx + cell / 2, y)
      ctx.lineTo(cx, y + cell / 2)
      ctx.lineTo(cx - cell / 2, y)
      ctx.closePath()
      ctx.stroke()
      ctx.fillStyle = 'rgba(40, 4, 8, 0.35)'
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2
        ctx.beginPath()
        ctx.ellipse(cx + Math.cos(a) * 8, y + Math.sin(a) * 8, 7, 4, a, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  // 縁取り：外周の暗い帯 → 金の帯（ジグザグ） → 細い金線
  const outer = 34
  const band = 46
  ctx.fillStyle = '#2e0508'
  ctx.fillRect(0, 0, w, outer)
  ctx.fillRect(0, h - outer, w, outer)
  ctx.fillRect(0, 0, outer, h)
  ctx.fillRect(w - outer, 0, outer, h)

  ctx.fillStyle = '#8a6528'
  const b0 = outer
  ctx.fillRect(b0, b0, w - b0 * 2, band)
  ctx.fillRect(b0, h - b0 - band, w - b0 * 2, band)
  ctx.fillRect(b0, b0, band, h - b0 * 2)
  ctx.fillRect(w - b0 - band, b0, band, h - b0 * 2)

  // 金の帯の中のジグザグ（暗い赤で描く）
  ctx.strokeStyle = '#4a0a10'
  ctx.lineWidth = 5
  const zig = (x0: number, y0: number, x1: number, y1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0)
    const steps = Math.floor(len / 22)
    const ux = (x1 - x0) / len
    const uy = (y1 - y0) / len
    ctx.beginPath()
    for (let i = 0; i <= steps; i++) {
      const s = i * 22
      const off = (i % 2 === 0 ? -1 : 1) * (band * 0.28)
      const px = x0 + ux * s - uy * off
      const py = y0 + uy * s + ux * off
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()
  }
  const m = b0 + band / 2
  zig(m, m, w - m, m)
  zig(m, h - m, w - m, h - m)
  zig(m, m, m, h - m)
  zig(w - m, m, w - m, h - m)

  // 内側の細い金線
  ctx.strokeStyle = '#a88034'
  ctx.lineWidth = 3
  const inner = b0 + band + 14
  ctx.strokeRect(inner, inner, w - inner * 2, h - inner * 2)

  // 中央のメダリオン（長い通路の目印）
  for (const cy of [h * 0.25, h * 0.5, h * 0.75]) {
    ctx.strokeStyle = 'rgba(168, 128, 52, 0.75)'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.ellipse(w / 2, cy, 120, 160, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = 'rgba(120, 20, 30, 0.6)'
    ctx.beginPath()
    ctx.ellipse(w / 2, cy, 110, 150, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(168, 128, 52, 0.55)'
    ctx.lineWidth = 2
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(w / 2, cy)
      ctx.lineTo(w / 2 + Math.cos(a) * 95, cy + Math.sin(a) * 130)
      ctx.stroke()
    }
  }

  // 毛足のむら：細かい明暗を強めに
  grain(ctx, w, h, 22, rand)
  const texture = toTexture(c)
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  return texture
}
