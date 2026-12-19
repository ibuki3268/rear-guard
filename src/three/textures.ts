// 内装のテクスチャ（手続き生成）。Canvas に描く。木の部分は、Poly Haven の写真の木目（woodTextures.ts）が届いたら描き直す。
// 参考にした内装：クラシックなホテルのラウンジ（濃いマホガニーの板張りに金の縁取り、金の額縁の飾りパネル、
// 暗い木と金の格天井、部屋いっぱいの深紅のカーペット）。
// 乱数は固定の種から作る（Math.random を使わない）。毎回同じ模様になる。
import * as THREE from 'three'
import { whenWoodImage } from './woodTextures'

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

/**
 * 下地の木：写真の木目が届いていればそれを敷いて少し暗くし、無ければ描いた木目
 */
function fillWood(ctx: CanvasRenderingContext2D, size: number, wood: HTMLImageElement | null, rand: () => number): void {
  if (wood) {
    ctx.drawImage(wood, 0, 0, size, size)
    ctx.fillStyle = 'rgba(40, 14, 6, 0.35)'
    ctx.fillRect(0, 0, size, size)
  } else {
    woodGrain(ctx, 0, 0, size, size, rand)
  }
}

// ---- 金の額縁の飾りパネル（壁の上部） ---------------------------------------------------

/** 飾りパネルの1単位の大きさ m */
export const UPPER_PANEL_TILE = { width: 1.3, height: 1.3 } as const

/**
 * 暗い赤茶のダマスク柄の布を、金の額縁で囲んだパネル。周りはマホガニー。
 * 色にも凹凸（bump）にも使う
 */
export function createUpperPanelTexture(): THREE.CanvasTexture {
  const size = 512
  const [c, ctx] = canvas(size, size)
  /** 描く。wood が届く前は描いた木目、届いたら写真の木目で描き直す */
  const paint = (wood: HTMLImageElement | null) => {
    const rand = seeded(37)
    // 周りのマホガニー
    ctx.fillStyle = '#4a2414'
    ctx.fillRect(0, 0, size, size)
    fillWood(ctx, size, wood, rand)

    const m = 46
    const inner = size - m * 2
    // 布の地
    ctx.fillStyle = '#5a1a16'
    ctx.fillRect(m, m, inner, inner)
    // ダマスク柄：ひし形の格子に、葉を4枚組み合わせた花
    const cell = inner / 4
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const cx = m + (gx + 0.5) * cell
        const cy = m + (gy + 0.5) * cell
        ctx.fillStyle = 'rgba(150, 70, 40, 0.35)'
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + Math.PI / 4
          ctx.beginPath()
          ctx.ellipse(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14, 16, 7, a, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.fillStyle = 'rgba(190, 130, 60, 0.35)'
        ctx.beginPath()
        ctx.arc(cx, cy, 5, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    // 金の額縁：外側が明るく、内側に影
    const frame = (inset: number, width: number, color: string) => {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.strokeRect(m - inset, m - inset, inner + inset * 2, inner + inset * 2)
    }
    frame(12, 10, '#8a6224')
    frame(14, 4, '#d6aa5a')
    frame(6, 3, '#5a3a10')
    frame(2, 2, '#c49446')
    grain(ctx, size, size, 10, rand)
  }
  paint(null)
  const texture = toTexture(c)
  whenWoodImage('table', (image) => {
    paint(image)
    texture.needsUpdate = true
  })
  return texture
}

// ---- 格天井 ----------------------------------------------------------------------

/** 格天井の1区画の大きさ m */
export const COFFER_TILE = 1.1

/** 暗い木の格子に金の縁取り、区画の中は赤茶に金のロゼット（花の飾り） */
export function createCofferTexture(): THREE.CanvasTexture {
  const size = 512
  const [c, ctx] = canvas(size, size)
  /** 描く。wood が届く前は描いた木目、届いたら写真の木目で描き直す */
  const paint = (wood: HTMLImageElement | null) => {
    const rand = seeded(41)
    // 格子（梁）
    ctx.fillStyle = '#3a1e12'
    ctx.fillRect(0, 0, size, size)
    fillWood(ctx, size, wood, rand)
    const b = 60
    // 段々にへこむ区画：外から内へ、少しずつ色を変える
    const steps: [number, string][] = [
      [b, '#c09048'],
      [b + 6, '#4a2418'],
      [b + 26, '#a87a36'],
      [b + 31, '#6a2a1c'],
    ]
    for (const [inset, color] of steps) {
      ctx.fillStyle = color
      ctx.fillRect(inset, inset, size - inset * 2, size - inset * 2)
    }
    // ロゼット
    const cx = size / 2
    ctx.fillStyle = 'rgba(200, 150, 70, 0.85)'
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      ctx.beginPath()
      ctx.ellipse(cx + Math.cos(a) * 26, cx + Math.sin(a) * 26, 22, 9, a, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#e0b866'
    ctx.beginPath()
    ctx.arc(cx, cx, 12, 0, Math.PI * 2)
    ctx.fill()
    // 梁の中心の金線
    ctx.fillStyle = 'rgba(200, 150, 70, 0.6)'
    ctx.fillRect(0, 0, size, 3)
    ctx.fillRect(0, 0, 3, size)
    grain(ctx, size, size, 10, rand)
  }
  paint(null)
  const texture = toTexture(c)
  whenWoodImage('table', (image) => {
    paint(image)
    texture.needsUpdate = true
  })
  return texture
}

// ---- 部屋いっぱいのカーペット ----------------------------------------------------------

/** 床のカーペットの柄の1単位 m */
export const FLOOR_CARPET_TILE = 0.8

/** 深紅の地に、金と濃紺の小さなメダリオンを互い違いに並べた柄。毛足のむらを細かく足す */
export function createFloorCarpetTexture(): THREE.CanvasTexture {
  const size = 512
  const [c, ctx] = canvas(size, size)
  const rand = seeded(59)
  ctx.fillStyle = '#5c0a12'
  ctx.fillRect(0, 0, size, size)
  const motif = (cx: number, cy: number, r: number) => {
    // 外側の八角の花
    ctx.fillStyle = 'rgba(30, 2, 6, 0.4)'
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      ctx.beginPath()
      ctx.ellipse(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.42, r * 0.18, a, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = 'rgba(150, 100, 40, 0.5)'
    ctx.beginPath()
    ctx.arc(cx, cy, r * 0.3, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(30, 30, 60, 0.7)'
    ctx.beginPath()
    ctx.arc(cx, cy, r * 0.15, 0, Math.PI * 2)
    ctx.fill()
  }
  const h = size / 2
  for (const [x, y] of [
    [0, 0],
    [size, 0],
    [0, size],
    [size, size],
  ]) motif(x, y, 90)
  motif(h, h, 90)
  // 間をつなぐ細い蔓
  ctx.strokeStyle = 'rgba(170, 110, 40, 0.4)'
  ctx.lineWidth = 3
  for (const [x, y] of [
    [h, 0],
    [0, h],
    [size, h],
    [h, size],
  ]) {
    ctx.beginPath()
    ctx.arc(x, y, 40, 0, Math.PI * 2)
    ctx.stroke()
  }
  grain(ctx, size, size, 24, rand)
  return toTexture(c)
}

// ---- 光のにじみ ---------------------------------------------------------------------

/** 中心が明るく外へ消える丸。壁の燭台のまわりの、光のにじみに使う（加算で重ねる） */
export function createGlowTexture(): THREE.CanvasTexture {
  const size = 128
  const [c, ctx] = canvas(size, size)
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(255, 255, 255, 1)')
  g.addColorStop(0.25, 'rgba(255, 255, 255, 0.45)')
  g.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const texture = toTexture(c)
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  return texture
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
