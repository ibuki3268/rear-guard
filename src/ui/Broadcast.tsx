// 館内放送の字幕。部屋と同じアール・デコの真ちゅうのプレートに、文字を1文字ずつ浮かび上がらせる。
// broadcast イベントで出し、読み終わる頃に消す（チャイムの音は src/effects/chime.ts）。
// 怒り段階（anger:changed）が上がるほど、枠が赤く焼け、ひびと火花が出て荒れていく。
// 連打されても新しい放送で上書きするだけで、溜まらない。
import { type CSSProperties, useEffect, useState } from 'react'
import type { GameEventBus } from '../contracts'
import './broadcast.css'

/** 表示時間の基本 ms */
const BASE_MS = 2200
/** 1文字ごとに足す表示時間 ms（読む時間） */
const PER_CHAR_MS = 90
/**
 * 読む時間の上限 ms。文字が浮かび上がるまでの時間（displayMs の reveal）は、この外に足す。
 * なので表示時間全体の上限は、MAX_MS + TEXT_DELAY_MS + MAX_CHARS × CHAR_STEP_MS[0]（約 10.9 秒）
 */
const MAX_MS = 7000
/** 消えるアニメーションの長さ ms（broadcast.css の bc-out と揃える） */
const FADE_MS = 400
/** 字幕に出す文字数の上限。長すぎる文面で画面が埋まらないようにする */
const MAX_CHARS = 80
/** 見た目を変える怒り段階の上限。これより上は同じ見た目 */
const MAX_ANGER_STYLE = 3
/** プレートが出てから文字が出始めるまで ms（チャイムの1音目に合わせる） */
const TEXT_DELAY_MS = 250
/** 1文字が浮かぶ間隔 ms（怒り段階ごと。怒るほど早口） */
const CHAR_STEP_MS: readonly number[] = [45, 38, 26, 16]
/** 激怒のときに枠から飛ぶ火花の数 */
const SPARKS = 10

/** 怒り段階ごとの見出し */
const LABELS: readonly string[] = ['館内放送', '館内放送', '【注意】館内放送', '【緊急】館内放送']

interface Shown {
  text: string
  /** 放送ごとに変わる番号。同じ文面が続いても出し直しのアニメーションを効かせる */
  seq: number
  /** 出した時点の怒り段階。表示中に段階が変わっても、文字の速さはそのまま */
  anger: number
}

/** 表示時間。読む時間に、文字が浮かび上がるまでの時間を足す */
function displayMs(text: string, anger: number): number {
  const chars = Array.from(text).length
  const reveal = TEXT_DELAY_MS + chars * CHAR_STEP_MS[anger]
  return Math.min(MAX_MS, BASE_MS + chars * PER_CHAR_MS) + reveal
}

/** CSS 変数を style に渡す（React の型は -- で始まる名前を知らない） */
function cssVars(vars: Record<string, string | number>): CSSProperties {
  return vars as CSSProperties
}

/** アール・デコの角飾り（左上用。ほかの角は CSS で反転させる） */
function Corner({ at }: { at: 'tl' | 'tr' | 'bl' | 'br' }) {
  return (
    <svg className={`bc-corner bc-corner-${at}`} viewBox="0 0 40 40" aria-hidden="true">
      <path d="M2 38 V2 H38" />
      <path d="M8 38 V8 H38" />
      <path d="M14 26 V14 H26" />
      <rect x="15" y="15" width="6" height="6" transform="rotate(45 18 18)" />
    </svg>
  )
}

/** 放送のしるし（スピーカーと音の波） */
function Speaker() {
  return (
    <svg className="bc-speaker" viewBox="0 0 24 24" aria-hidden="true">
      <path className="bc-speaker-body" d="M3 9 H7 L12 5 V19 L7 15 H3 Z" />
      <path className="bc-wave bc-wave-1" d="M15 9.5 Q17 12 15 14.5" />
      <path className="bc-wave bc-wave-2" d="M17.5 7 Q21 12 17.5 17" />
    </svg>
  )
}

/** 怒ったときのひび。文字に重ならないよう、プレートの左右の端（幅の5%ほど）だけに入れる */
function Cracks() {
  return (
    <svg className="bc-cracks" viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 18 L8 26 L14 20 L20 34" />
      <path d="M8 26 L12 46 L6 64 L10 82" />
      <path d="M400 74 L392 66 L386 76 L380 62" />
      <path d="M392 66 L389 44 L394 28" />
    </svg>
  )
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
    /** 今の怒り段階。放送を出すときに、文字の速さと表示時間を決めるのに使う */
    let angerNow = 0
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
      setShown({ text: clipped, seq, anger: angerNow })
      setLeaving(false)
      hideTimer = setTimeout(() => {
        setLeaving(true)
        removeTimer = setTimeout(() => setShown(null), FADE_MS)
      }, displayMs(clipped, angerNow))
    })

    const offAnger = bus.on('anger:changed', ({ level }) => {
      angerNow = toAngerStyle(level)
      setAnger(angerNow)
    })

    // 呼び込みに戻ったら、前のプレイの放送と怒りを残さない
    const offMode = bus.on('mode:changed', ({ to }) => {
      if (to !== 'attract') return
      clearTimers()
      setShown(null)
      setLeaving(false)
      angerNow = 0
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
          <Corner at="tl" />
          <Corner at="tr" />
          <Corner at="bl" />
          <Corner at="br" />
          <span className="bc-head">
            <Speaker />
            <span className="bc-rule" />
            <span className="bc-label">{LABELS[anger]}</span>
            <span className="bc-rule" />
          </span>
          {/* 読み上げ用には文面をそのまま置き、1文字ずつの飾りは読ませない */}
          <span className="bc-sr">{shown.text}</span>
          <span className="bc-text" aria-hidden="true">
            {Array.from(shown.text).map((ch, i) => (
              <span
                key={i}
                className="bc-char"
                style={cssVars({ '--d': `${TEXT_DELAY_MS + i * CHAR_STEP_MS[shown.anger]}ms` })}
              >
                {ch}
              </span>
            ))}
          </span>
          <span className="bc-sheen" aria-hidden="true" />
          {anger >= 2 && <Cracks />}
          {anger >= 3 && (
            <span className="bc-sparks" aria-hidden="true">
              {Array.from({ length: SPARKS }, (_, i) => (
                // 位置と向きは番号から決める（乱数を使わない）
                <span
                  key={i}
                  className="bc-spark"
                  style={cssVars({
                    '--x': `${((i * 37) % 100).toFixed(0)}%`,
                    '--dx': `${(((i * 53) % 21) - 10) * 4}px`,
                    '--delay': `${(i * 137) % 900}ms`,
                    '--top': i % 2,
                  })}
                />
              ))}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
