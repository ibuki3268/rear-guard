// 開発用のボタン。?debug=1 のときだけ出す。
// 進行（src/game/）ができるまで、放送や怒り段階のイベントを手で流して見た目を確かめる。
// 文面は仮。本物は src/data/lines.json から来る。
// 部屋にまだ無い展示物（水槽・恐竜の骨）も、触ったことにして進捗を確かめられる。
import { useRef } from 'react'
import type { Clock, ExhibitId, GameEventBus } from '../contracts'

const TOUCHABLE: readonly { id: ExhibitId; label: string }[] = [
  { id: 'vase', label: '壺' },
  { id: 'statue', label: '像' },
  { id: 'aquarium', label: '水槽' },
  { id: 'painting', label: '名画' },
  { id: 'dino', label: '恐竜' },
]

const SAMPLES: readonly { level: number; text: string }[] = [
  { level: 0, text: 'ご来館のお客様に申し上げます。展示物にはお手を触れないようお願いいたします。' },
  { level: 1, text: 'お客様、展示物にはお手を触れないでください。' },
  { level: 2, text: 'そこのお客様！ 触らないでくださいと申し上げております！' },
  { level: 3, text: 'いい加減にしてください！！ 警備員を呼びますよ！！' },
]

/** 連打の確認で一気に流す回数 */
const BURST_COUNT = 8

export function DevPanel({ bus, clock }: { bus: GameEventBus; clock: Clock }) {
  /** 触ったことにした回数（main.tsx と同じく通算で数える） */
  const touchCounts = useRef(new Map<ExhibitId, number>())

  const touch = (id: ExhibitId) => {
    const count = (touchCounts.current.get(id) ?? 0) + 1
    touchCounts.current.set(id, count)
    bus.emit('exhibit:touched', { id, count, at: clock.now() })
  }

  const send = (level: number, text: string) => {
    bus.emit('anger:changed', { level, at: clock.now() })
    bus.emit('broadcast', { text, at: clock.now() })
  }

  return (
    <div
      style={{
        position: 'absolute',
        top: 8,
        left: 8,
        display: 'flex',
        flexWrap: 'wrap',
        gap: 4,
        maxWidth: 360,
        padding: 6,
        background: 'rgba(0, 0, 0, 0.6)',
        font: '12px sans-serif',
        // UI 全体は pointer-events: none なので、ここだけ押せるようにする
        pointerEvents: 'auto',
      }}
    >
      {SAMPLES.map(({ level, text }) => (
        <button key={level} type="button" onClick={() => send(level, text)}>
          放送 怒り{level}
        </button>
      ))}
      <button
        type="button"
        onClick={() => {
          for (let i = 0; i < BURST_COUNT; i++) {
            const { level, text } = SAMPLES[i % SAMPLES.length]
            send(level, text)
          }
        }}
      >
        連打×{BURST_COUNT}
      </button>
      <button type="button" onClick={() => send(0, 'あ'.repeat(200))}>
        長文
      </button>
      <button type="button" onClick={() => bus.emit('mode:changed', { from: 'play', to: 'attract', at: clock.now() })}>
        呼び込みへ
      </button>
      <button type="button" onClick={() => bus.emit('mode:changed', { from: 'attract', to: 'play', at: clock.now() })}>
        プレイへ
      </button>
      {TOUCHABLE.map(({ id, label }) => (
        <button key={id} type="button" onClick={() => touch(id)}>
          触る:{label}
        </button>
      ))}
    </div>
  )
}
