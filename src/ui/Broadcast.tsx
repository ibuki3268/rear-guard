// 館内放送の字幕。broadcast イベントで文字を出し、読み終わる頃に消す。
// 怒り段階（anger:changed）が上がるほど、見た目が荒れていく。
// 連打されても新しい放送で上書きするだけで、溜まらない。
import { useEffect, useState } from 'react'
import type { GameEventBus } from '../contracts'
import './broadcast.css'

/** 表示時間の基本 ms */
const BASE_MS = 2200
/** 1文字ごとに足す表示時間 ms（読む時間） */
const PER_CHAR_MS = 90
/** 表示時間の上限 ms */
const MAX_MS = 7000
/** 消えるアニメーションの長さ ms（broadcast.css の bc-out と揃える） */
const FADE_MS = 400
/** 字幕に出す文字数の上限。長すぎる文面で画面が埋まらないようにする */
const MAX_CHARS = 80
/** 見た目を変える怒り段階の上限。これより上は同じ見た目 */
const MAX_ANGER_STYLE = 3

/** 怒り段階ごとの見出し */
const LABELS: readonly string[] = ['館内放送', '館内放送', '【注意】館内放送', '【緊急】館内放送']

interface Shown {
  text: string
  /** 放送ごとに変わる番号。同じ文面が続いても出し直しのアニメーションを効かせる */
  seq: number
}

function displayMs(text: string): number {
  return Math.min(MAX_MS, BASE_MS + text.length * PER_CHAR_MS)
}

function toAngerStyle(level: number): number {
  if (!Number.isFinite(level)) return 0
  return Math.min(MAX_ANGER_STYLE, Math.max(0, Math.floor(level)))
}

export function Broadcast({ bus }: { bus: GameEventBus }) {
  const [shown, setShown] = useState<Shown | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [anger, setAnger] = useState(0)

  useEffect(() => {
    let seq = 0
    let hideTimer: ReturnType<typeof setTimeout> | undefined
    let removeTimer: ReturnType<typeof setTimeout> | undefined
    const clearTimers = () => {
      clearTimeout(hideTimer)
      clearTimeout(removeTimer)
    }

    const offBroadcast = bus.on('broadcast', ({ text }) => {
      const trimmed = typeof text === 'string' ? text.trim() : ''
      if (!trimmed) return
      // 文字（コードポイント）単位で数えて切る。.slice だと絵文字などの2単位の文字が
      // 真ん中で割れて、末尾が化けることがある
      const chars = Array.from(trimmed)
      const clipped = chars.length > MAX_CHARS ? `${chars.slice(0, MAX_CHARS - 1).join('')}…` : trimmed
      clearTimers()
      seq += 1
      setShown({ text: clipped, seq })
      setLeaving(false)
      hideTimer = setTimeout(() => {
        setLeaving(true)
        removeTimer = setTimeout(() => setShown(null), FADE_MS)
      }, displayMs(clipped))
    })

    const offAnger = bus.on('anger:changed', ({ level }) => setAnger(toAngerStyle(level)))

    // 呼び込みに戻ったら、前のプレイの放送と怒りを残さない
    const offMode = bus.on('mode:changed', ({ to }) => {
      if (to !== 'attract') return
      clearTimers()
      setShown(null)
      setLeaving(false)
      setAnger(0)
    })

    return () => {
      offBroadcast()
      offAnger()
      offMode()
      clearTimers()
    }
  }, [bus])

  return (
    // 読み上げ環境向けに、入れ物は出し入れせず中身だけ変える
    <div className="bc-wrap" role="status" aria-live="polite">
      {shown && (
        <div
          key={shown.seq}
          className={leaving ? 'bc bc-leaving' : 'bc'}
          data-anger={anger}
        >
          <span className="bc-label">{LABELS[anger]}</span>
          <span className="bc-text">{shown.text}</span>
        </div>
      )}
    </div>
  )
}
