// 内装のテクスチャ（手続き生成）。Canvas に描く。木の部分は、Poly Haven の写真の木目（woodTextures.ts）が届いたら描き直す。
// 参考にした内装：クラシックなホテルのラウンジ（濃いマホガニーの板張りに金の縁取り、金の額縁の飾りパネル、
// 暗い木と金の格天井）。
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
