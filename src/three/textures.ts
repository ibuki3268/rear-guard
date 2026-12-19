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

// ---- 絨毯の金の模様（型） -------------------------------------------------------------

/**
 * 中央の通路の絨毯に重ねる金の模様の「型」。2 層を色の成分に入れる：
 * - R：明るい金の模様
 * - G：濃い金の陰影（模様を少し太らせて右下へずらし、ぼかしたもの）。模様が浮き彫りのように見える
 * 絨毯全体を1枚で覆う（繰り返さない）。width・length は絨毯の大きさ m
 * - ふち：ひし形の透かしを連ねた太い帯と、内側の細い線 2 本
 * - 四隅：花の飾り
 * - 中央：大きなメダリオンと、前後の小さなメダリオン。つる草の線でつなぐ
 * - 地：小さな四つ星をひし形の格子に散らす
 */
export function createRunnerPatternTexture(width: number, length: number): THREE.CanvasTexture {
  const ppm = 220 // 1m あたりの画素
  const w = Math.round(width * ppm)
  const h = Math.round(length * ppm)
  const [c, ctx] = canvas(w, h)
  const m = (v: number) => v * ppm
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#fff'
  ctx.strokeStyle = '#fff'
  ctx.lineCap = 'round'

  // ---- ふち ----
  const outer = m(0.08)
  const band = m(0.17)
  ctx.fillRect(outer, outer, w - outer * 2, band)
  ctx.fillRect(outer, h - outer - band, w - outer * 2, band)
  ctx.fillRect(outer, outer, band, h - outer * 2)
  ctx.fillRect(w - outer - band, outer, band, h - outer * 2)
  // 帯の中にひし形の透かし（抜く）
  ctx.globalCompositeOperation = 'destination-out'
  const step = m(0.16)
  const diamond = (x: number, y: number, r: number) => {
    ctx.beginPath()
    ctx.moveTo(x, y - r)
    ctx.lineTo(x + r, y)
    ctx.lineTo(x, y + r)
    ctx.lineTo(x - r, y)
    ctx.closePath()
    ctx.fill()
  }
  const mid = outer + band / 2
  const r = band * 0.3
  for (let x = mid + step; x < w - mid - step / 2; x += step) {
    diamond(x, mid, r)
    diamond(x, h - mid, r)
  }
  for (let y = mid + step; y < h - mid - step / 2; y += step) {
    diamond(mid, y, r)
    diamond(w - mid, y, r)
  }
  ctx.globalCompositeOperation = 'source-over'
  // 内側の細い線 2 本
  for (const [inset, lw] of [
    [0.32, 5],
    [0.37, 2.5],
  ] as const) {
    ctx.lineWidth = lw
    ctx.strokeRect(m(inset), m(inset), w - m(inset) * 2, h - m(inset) * 2)
  }

  // ---- 花の飾り（四隅・メダリオンに使う） ----
  const flower = (x: number, y: number, size: number, petals: number) => {
    for (let k = 0; k < petals; k++) {
      const a = (k / petals) * Math.PI * 2
      ctx.beginPath()
      ctx.ellipse(x + Math.cos(a) * size * 0.55, y + Math.sin(a) * size * 0.55, size * 0.45, size * 0.18, a, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(x, y, size * 0.18, 0, Math.PI * 2)
    ctx.fill()
  }
  const corner = m(0.52)
  for (const [x, y] of [
    [corner, corner],
    [w - corner, corner],
    [corner, h - corner],
    [w - corner, h - corner],
  ]) {
    flower(x, y, m(0.13), 8)
  }

  // ---- 中央のメダリオン ----
  const medallion = (cy: number, scale: number) => {
    const rx = m(0.62) * scale
    const ry = m(0.85) * scale
    ctx.lineWidth = 6 * scale
    ctx.beginPath()
    ctx.ellipse(w / 2, cy, rx, ry, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 2.5 * scale
    ctx.beginPath()
    ctx.ellipse(w / 2, cy, rx * 0.88, ry * 0.88, 0, 0, Math.PI * 2)
    ctx.stroke()
    // 輪の外側の小さな飾り
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2
      diamond(w / 2 + Math.cos(a) * rx * 1.08, cy + Math.sin(a) * ry * 1.08, 7 * scale)
    }
    // 内側：放射状の花びらと、中心の花
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2
      ctx.beginPath()
      ctx.ellipse(
        w / 2 + Math.cos(a) * rx * 0.48,
        cy + Math.sin(a) * ry * 0.48,
        rx * 0.26,
        rx * 0.08,
        Math.atan2(Math.sin(a) * ry, Math.cos(a) * rx),
        0,
        Math.PI * 2,
      )
      ctx.fill()
    }
    ctx.lineWidth = 3 * scale
    ctx.beginPath()
    ctx.ellipse(w / 2, cy, rx * 0.25, ry * 0.25, 0, 0, Math.PI * 2)
    ctx.stroke()
    flower(w / 2, cy, rx * 0.2, 8)
  }
  const cy = h / 2
  const side = m(2.3)
  medallion(cy, 1)
  medallion(cy - side, 0.55)
  medallion(cy + side, 0.55)
  // つる草の線：メダリオンどうしを波打つ線でつなぐ
  ctx.lineWidth = 3
  for (const dir of [-1, 1]) {
    const from = cy + dir * m(0.95)
    const to = cy + dir * (side - m(0.5))
    for (const phase of [0, Math.PI]) {
      ctx.beginPath()
      for (let i = 0; i <= 40; i++) {
        const t = i / 40
        const y = from + (to - from) * t
        const x = w / 2 + Math.sin(t * Math.PI * 3 + phase) * m(0.1)
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
  }

  // ---- 地の四つ星（メダリオンとつる草のまわりは避ける） ----
  const star = (x: number, y: number, s: number) => {
    ctx.beginPath()
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      const rr = k % 2 === 0 ? s : s * 0.3
      ctx.lineTo(x + Math.sin(a) * rr, y - Math.cos(a) * rr)
    }
    ctx.closePath()
    ctx.fill()
  }
  const grid = m(0.42)
  const left = m(0.55)
  for (let gy = m(0.6), row = 0; gy < h - m(0.55); gy += grid / 2, row++) {
    for (let gx = left + (row % 2) * (grid / 2); gx < w - left + 1; gx += grid) {
      const nearCenter = Math.abs(gx - w / 2) < m(0.3)
      const nearMedallion =
        Math.abs(gy - cy) < m(1.0) || Math.abs(gy - (cy - side)) < m(0.6) || Math.abs(gy - (cy + side)) < m(0.6)
      if (nearCenter || (nearMedallion && Math.abs(gx - w / 2) < m(0.75))) continue
      star(gx, gy, m(0.035))
    }
  }

  // ---- 2 層にまとめる：R = 模様、G = 陰影 ----
  const [, shadowCtx] = canvas(w, h)
  shadowCtx.filter = `blur(${RUNNER_SHADOW.blur}px)`
  // 太らせる：周りに少しずつずらして重ね描き → 右下へずらす
  const { offset, spread } = RUNNER_SHADOW
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2
    shadowCtx.drawImage(c, offset + Math.cos(a) * spread, offset * 1.2 + Math.sin(a) * spread)
  }
  const pattern = ctx.getImageData(0, 0, w, h)
  const shadow = shadowCtx.getImageData(0, 0, w, h)
  const out = new ImageData(w, h)
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = pattern.data[i + 3]
    out.data[i + 1] = shadow.data[i + 3]
    out.data[i + 2] = 0
    out.data[i + 3] = 255
  }
  ctx.putImageData(out, 0, 0)

  const texture = toTexture(c, false)
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  return texture
}

/** 絨毯の模様の陰影：ずらす量・太らせる量・ぼかし（画素） */
const RUNNER_SHADOW = { offset: 5, spread: 3, blur: 2.5 } as const
