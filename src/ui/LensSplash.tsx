// 像のくしゃみで、カメラ（画面）が濡れる演出。
// 画面の手前に水滴を重ねる。水滴は後ろの3D画面をぼかして明るくするので、レンズに付いた水のように見える。
// 最初は霧で全体が白くかすみ、大きい水滴はゆっくり垂れて、やがて乾いて消える。
//
// 軽くするため、後ろをぼかすのは画面全体の「ぼかしの膜」3枚（水滴・しぶき・大きなかたまり）だけにする。
// 膜には水滴の形の型（mask-image）を毎フレーム作り、水滴のある所だけぼかしが見えるようにする。
// 水滴1個ずつに backdrop-filter を付けると、1個ごとに毎フレーム後ろの画面を読み直すので、160個ほどで目に見えて重くなる。
// 水滴1個ずつの要素は、光り方（ハイライト・ふちの光）の絵だけを描く。動きは CSS のアニメーションのまま。
//
// くしゃみは触ってすぐではなく、息を吸い込んだあとに出る（exhibits/marbleBust.ts の INHALE / SHATTER_INHALE）。
// くしゃみの瞬間を知らせるイベントは無いので、像と同じ決まりで時刻を計算して合わせる。
//   - 吸い込み中にもう一度触っても、くしゃみは早まらない（同じくしゃみのまま）
//   - 6回目以降は長く吸い込んで木っ端みじんになる。しぶきも多い
//   - 一度砕けたら、そのプレイの間はもう濡らさない（呼び込みに戻ると元どおり）。
//     像は画面の1コマごとに時間を進めるので、実時間で「いつ元に戻ったか」を計算するとずれる。
//     ずれて、砕けたままの像を触ったのに濡れることがないよう、時刻では判断しない
// 呼び込みの実演はイベントを出さないので、ここでは濡れない。
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import type { GameEventBus } from '../contracts'
import './lens-splash.css'

/** くしゃみが出るまで ms（marbleBust.ts の INHALE と揃える） */
const INHALE_MS = 550
/** 木っ端みじんのときの吸い込み ms（marbleBust.ts の SHATTER_INHALE と揃える） */
const SHATTER_INHALE_MS = 1100
/** 何回目から木っ端みじんか（marbleBust.ts の SHATTER_AT と揃える） */
const SHATTER_AT = 6

/** 水滴の数（ふつう・木っ端みじん）。ふつうのくしゃみは回数で増える（GROW_UNTIL・GROW_MAX） */
const DROPS = { normal: 22, big: 36 }
/** この回数で、ふつうのくしゃみの水滴が最大になる（effects/bursts.ts の ESCALATE_UNTIL と揃える） */
const GROW_UNTIL = 5
/** 最大のときの水滴・しぶきの数の倍率（1回目は 1） */
const GROW_MAX = 1.6
/** ピントの合わない大きな水のかたまりの数 */
const BLOBS = { normal: 3, big: 5 }
/** 大きな水のかたまりの大きさ px */
const BLOB_PX: readonly [number, number] = [140, 260]
/** 細かいしぶきの数 */
const SPECKS = { normal: 36, big: 64 }
/** 水滴の大きさ px（小〜大）。小さい物ほど多い */
const DROP_PX: readonly [number, number] = [10, 64]
/** これより大きい水滴は垂れる px */
const SLIDE_FROM_PX = 30
/** 濡れたまま止まっている時間 ms */
const HOLD_MS: readonly [number, number] = [900, 2200]
/** 乾いて消えるまでの時間 ms */
const DRY_MS: readonly [number, number] = [1200, 2200]
/** 同時に残す濡れの数。連打しても画面が水滴で埋まらない */
const MAX_SPLASHES = 2

interface Drop {
  x: number
  y: number
  size: number
  /** 当たるまでのずれ ms（全部が同時には当たらない） */
  hit: number
  hold: number
  dry: number
  /** 垂れる距離 vh（0 なら垂れない） */
  slide: number
  /** 水滴のゆがみ（横長・縦長） */
  squash: number
}

interface Splash {
  seq: number
  /** くしゃみまでの待ち ms */
  delay: number
  drops: Drop[]
  blobs: Drop[]
  specks: Drop[]
}

/** mulberry32。触った時刻と回数から決まるので、同じ操作なら同じ水滴になる */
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

function makeDrops(rand: () => number, n: number, sizePx: readonly [number, number], slides: boolean): Drop[] {
  const between = (a: number, b: number) => a + rand() * (b - a)
  return Array.from({ length: n }, () => {
    // 2乗で小さい物を多くする
    const size = sizePx[0] + rand() ** 2 * (sizePx[1] - sizePx[0])
    return {
      // 真ん中寄り（くしゃみはカメラの正面から来る）
      x: 50 + (rand() + rand() - 1) * 52,
      y: 48 + (rand() + rand() - 1) * 48,
      size,
      hit: rand() * 90,
      hold: between(HOLD_MS[0], HOLD_MS[1]),
      dry: between(DRY_MS[0], DRY_MS[1]),
      slide: slides && size >= SLIDE_FROM_PX ? between(10, 30) : 0,
      squash: between(0.85, 1.15),
    }
  })
}

function makeSplash(seq: number, delay: number, big: boolean, seed: number, count: number): Splash {
  const rand = seeded(seed)
  const kind = big ? 'big' : 'normal'
  // 何度もくしゃみさせるほど、たくさん濡れる（木っ端みじんは最初から最大）
  const level = big ? 0 : Math.min(1, Math.max(0, (count - 1) / (GROW_UNTIL - 1)))
  const grow = 1 + (GROW_MAX - 1) * level
  return {
    seq,
    delay,
    drops: makeDrops(rand, Math.round(DROPS[kind] * grow), big ? [DROP_PX[0], DROP_PX[1] * 1.3] : DROP_PX, true),
    blobs: makeDrops(rand, BLOBS[kind], BLOB_PX, false),
    specks: makeDrops(rand, Math.round(SPECKS[kind] * grow), [3, 8], false),
  }
}

/** 垂れる水滴は、乾き終わるのが乾く時間のこの倍（lens-splash.css の .ls-slides と揃える） */
const SLIDE_DRY_SCALE = 1.4

/** 最後の水滴が消えるまで ms */
function lifetime(s: Splash): number {
  let end = 0
  for (const d of [...s.drops, ...s.blobs, ...s.specks]) {
    end = Math.max(end, d.hit + d.hold + d.dry * (d.slide > 0 ? SLIDE_DRY_SCALE : 1))
  }
  return s.delay + end + 100
}

type DropStyle = CSSProperties & Record<`--${string}`, string>

function dropStyle(d: Drop, delay: number): DropStyle {
  return {
    left: `${d.x}%`,
    top: `${d.y}%`,
    width: `${d.size * d.squash}px`,
    height: `${d.size / d.squash}px`,
    '--hit': `${delay + d.hit}ms`,
    '--hold': `${delay + d.hit + d.hold}ms`,
    '--dry': `${d.dry}ms`,
    '--slide': `${d.slide}vh`,
  }
}

// ---- ぼかしの膜の型（lens-splash.css の動きと同じ計算） --------------------------------

/** 3次ベジェの緩急（CSS の cubic-bezier と同じ）。x（時間の割合）から y（進み）を出す */
function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const bx = (t: number) => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3
  const by = (t: number) => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3
  return (x) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    // 二分法で t を探す（20回で十分な細かさ）
    let lo = 0
    let hi = 1
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2
      if (bx(mid) < x) lo = mid
      else hi = mid
    }
    return by((lo + hi) / 2)
  }
}

/** lens-splash.css の緩急と同じ */
const EASE_HIT = cubicBezier(0.2, 1.6, 0.4, 1)
const EASE_SLIDE = cubicBezier(0.5, 0, 0.9, 0.6)
const EASE_IN = cubicBezier(0.42, 0, 1, 1)
/** 水滴が当たってふくらむ時間 ms（.ls-bead の ls-hit と揃える） */
const HIT_MS = 160
/** 垂れたとき縦に伸びる倍率（ls-slide と揃える） */
const SLIDE_STRETCH = 0.25

/** 膜の種類ごとの、型のふちのぼかし（楕円の半径に対する割合：ここまで濃い → ここで消える） */
const MASK_EDGE = {
  drops: [92, 100],
  specks: [92, 100],
  blobs: [49, 99],
} as const

type Layer = keyof typeof MASK_EDGE

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** 1つの水滴の、今の型（楕円）。見えなければ null */
function dropMask(d: Drop, delay: number, t: number, w: number, h: number, edge: readonly [number, number]): string | null {
  const hitAt = delay + d.hit
  if (t < hitAt) return null
  const holdAt = hitAt + d.hold
  const scale = EASE_HIT(clamp01((t - hitAt) / HIT_MS))
  let opacity: number
  let slidePx = 0
  let stretch = 1
  if (d.slide > 0) {
    const p = EASE_SLIDE(clamp01((t - holdAt) / (d.dry * SLIDE_DRY_SCALE)))
    slidePx = (d.slide / 100) * h * p
    stretch = 1 + SLIDE_STRETCH * p
    opacity = 1 - EASE_IN(clamp01((t - holdAt - d.dry * 0.4) / d.dry))
  } else {
    opacity = 1 - EASE_IN(clamp01((t - holdAt) / d.dry))
  }
  if (opacity <= 0.002 || scale <= 0.002) return null
  const bw = d.size * d.squash * scale
  const bh = (d.size / d.squash) * scale * stretch
  const cx = (d.x / 100) * w
  const cy = (d.y / 100) * h + slidePx
  const a = opacity.toFixed(3)
  // 楕円の型を、水滴の箱の大きさ・位置に1つ置く
  return (
    `radial-gradient(closest-side, rgba(0,0,0,${a}) ${edge[0]}%, transparent ${edge[1]}%) ` +
    `${(cx - bw / 2).toFixed(1)}px ${(cy - bh / 2).toFixed(1)}px / ${bw.toFixed(1)}px ${bh.toFixed(1)}px no-repeat`
  )
}

/** 膜ごとの型（mask の値）。水滴が1つも見えなければ空 */
function layerMask(splashes: readonly Splash[], starts: ReadonlyMap<number, number>, now: number, layer: Layer): string {
  const w = window.innerWidth
  const h = window.innerHeight
  const parts: string[] = []
  for (const s of splashes) {
    const start = starts.get(s.seq)
    if (start === undefined) continue
    const t = now - start
    for (const d of s[layer]) {
      const m = dropMask(d, s.delay, t, w, h, MASK_EDGE[layer])
      if (m) parts.push(m)
    }
  }
  return parts.join(', ')
}

/** ぼかしの膜3枚。見えている間だけ、毎フレーム型を作り直す */
function Refraction({ splashes }: { splashes: readonly Splash[] }) {
  const refs = useRef<Record<Layer, HTMLDivElement | null>>({ drops: null, specks: null, blobs: null })
  /** 濡れごとの始まり（画面に出た時刻）。CSS のアニメーションも出た時に始まる */
  const starts = useRef(new Map<number, number>())

  useEffect(() => {
    if (splashes.length === 0) {
      starts.current.clear()
      // 型のない膜は画面全体をぼかすので、膜ごと隠す
      for (const el of Object.values(refs.current)) {
        if (!el) continue
        el.style.display = 'none'
        el.style.mask = ''
      }
      return
    }
    let frame = 0
    const tick = (now: number) => {
      for (const s of splashes) if (!starts.current.has(s.seq)) starts.current.set(s.seq, now)
      for (const seq of [...starts.current.keys()]) if (!splashes.some((s) => s.seq === seq)) starts.current.delete(seq)
      for (const layer of Object.keys(MASK_EDGE) as Layer[]) {
        const el = refs.current[layer]
        if (!el) continue
        const mask = layerMask(splashes, starts.current, now, layer)
        // 型が空のときは膜ごと消す（何もぼかさない）
        el.style.display = mask ? '' : 'none'
        if (mask) el.style.mask = mask
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [splashes])

  return (
    <>
      {(Object.keys(MASK_EDGE) as Layer[]).map((layer) => (
        <div
          key={layer}
          ref={(el) => {
            refs.current[layer] = el
          }}
          className={`ls-refract ls-refract-${layer}`}
          style={{ display: 'none' }}
        />
      ))}
    </>
  )
}

export function LensSplash({ bus }: { bus: GameEventBus }) {
  const [splashes, setSplashes] = useState<Splash[]>([])

  useEffect(() => {
    let seq = 0
    /** くしゃみが出る時刻。それまでの連打は同じくしゃみ */
    let sneezeAt = -Infinity
    /** このプレイで砕けたか。砕けたら、呼び込みに戻るまで濡らさない */
    let shattered = false
    const timers = new Set<ReturnType<typeof setTimeout>>()

    const show = (splash: Splash, replace: boolean) => {
      setSplashes((list) => {
        const kept = replace ? list.slice(0, -1) : list
        return [...kept, splash].slice(-MAX_SPLASHES)
      })
      const timer = setTimeout(() => {
        timers.delete(timer)
        setSplashes((list) => list.filter((s) => s.seq !== splash.seq))
      }, lifetime(splash))
      timers.add(timer)
    }

    const offTouched = bus.on('exhibit:touched', ({ id, count, at }) => {
      if (id !== 'statue' || shattered) return
      const big = count >= SHATTER_AT
      if (at < sneezeAt) {
        // 吸い込み中の6回目：同じ時刻に、木っ端みじんのしぶきで出し直す
        if (big) {
          shattered = true
          show(makeSplash(++seq, sneezeAt - at, true, at ^ (count * 0x9e3779b1), count), true)
        }
        return
      }
      const delay = big ? SHATTER_INHALE_MS : INHALE_MS
      sneezeAt = at + delay
      if (big) shattered = true
      show(makeSplash(++seq, delay, big, at ^ (count * 0x9e3779b1), count), false)
    })

    // 呼び込みに戻ると像はすぐ元に戻る。次のプレイではまた濡れる
    const offMode = bus.on('mode:changed', ({ to }) => {
      if (to === 'attract') shattered = false
    })

    return () => {
      offTouched()
      offMode()
      for (const t of timers) clearTimeout(t)
    }
  }, [bus])

  return (
    <div className="ls-wrap" aria-hidden="true">
      {/* 霧 → ぼかしの膜 → 水滴の光り方 の順に重ねる（水滴のぼかしに霧も映る） */}
      {splashes.map((s) => (
        <div key={`m${s.seq}`} className="ls-mist" style={{ '--hit': `${s.delay}ms` } as DropStyle} />
      ))}
      <Refraction splashes={splashes} />
      {splashes.map((s) => (
        <div key={s.seq} className="ls-splash">
          {s.blobs.map((d, i) => (
            <div key={`b${i}`} className="ls-drop ls-blob" style={dropStyle(d, s.delay)}>
              <div className="ls-bead" />
            </div>
          ))}
          {s.specks.map((d, i) => (
            <div key={`s${i}`} className="ls-drop ls-speck" style={dropStyle(d, s.delay)}>
              <div className="ls-bead" />
            </div>
          ))}
          {s.drops.map((d, i) => (
            <div key={`d${i}`} className={d.slide > 0 ? 'ls-drop ls-slides' : 'ls-drop'} style={dropStyle(d, s.delay)}>
              <div className="ls-bead" />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
