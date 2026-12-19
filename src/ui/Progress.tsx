// 進捗の表示。5つの展示物のうち、どれを何回触ったかを「お触り記録」として右上に出す。
// 触った展示物には赤い「触」の判子が押される。
//
// 回数はこの部品で数える。exhibit:touched の count は起動からの通算で、
// 呼び込みに戻っても減らないため、1プレイ分の回数には使えない。
// 前提：ATTRACT 中の自動反応では exhibit:touched を出さない（出すと記録に数えてしまう）。
import { useEffect, useState } from 'react'
import type { ExhibitId, GameEventBus, SessionType } from '../contracts'
import './progress.css'

/** 並び順（部屋の配置とは関係なく、見やすい順） */
const ORDER: readonly ExhibitId[] = ['vase', 'statue', 'aquarium', 'painting', 'dino']

/** 展示物の表示名 */
const NAMES: Record<ExhibitId, string> = {
  vase: '壺',
  statue: '像',
  aquarium: '水槽',
  painting: '名画',
  dino: '恐竜の骨',
}

/** 回数表示の上限。これを超えたら「99+」 */
const MAX_COUNT_SHOWN = 99

type Counts = Partial<Record<ExhibitId, number>>

export function Progress({ bus, sessionType }: { bus: GameEventBus; sessionType: SessionType }) {
  const [counts, setCounts] = useState<Counts>({})
  const [hidden, setHidden] = useState(true)

  useEffect(() => {
    const offTouched = bus.on('exhibit:touched', ({ id }) => {
      // 知らない id（契約外の値）は数えない
      if (!Object.hasOwn(NAMES, id)) return
      setCounts((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }))
    })

    // 呼び込み中は隠して記録を消す。PLAY・RESULT では出す
    const offMode = bus.on('mode:changed', ({ to }) => {
      if (to === 'attract') {
        setCounts({})
        setHidden(true)
      } else {
        setHidden(false)
      }
    })

    return () => {
      offTouched()
      offMode()
    }
  }, [bus])

  if (hidden || sessionType === 'escape') return null

  const done = ORDER.filter((id) => (counts[id] ?? 0) > 0).length
  const complete = done === ORDER.length

  return (
    <section
      className={complete ? 'pg pg-complete' : 'pg'}
      aria-label={`お触り記録 ${ORDER.length}点中${done}点`}
    >
      <header className="pg-head">
        <span className="pg-title">お触り記録</span>
        <span className="pg-score" key={done}>
          {done}
          <small>/{ORDER.length}</small>
        </span>
      </header>
      <ol className="pg-list">
        {ORDER.map((id) => {
          const count = counts[id] ?? 0
          return (
            <li
              key={id}
              className={count > 0 ? 'pg-item pg-done' : 'pg-item'}
              aria-label={count > 0 ? `${NAMES[id]} ${count}回` : `${NAMES[id]} まだ`}
            >
              <span className="pg-name">{NAMES[id]}</span>
              {count > 1 && (
                // 回数が増えるたびに出し直して、ぴょこっと動かす
                <span className="pg-count" key={count} aria-hidden="true">
                  ×{count > MAX_COUNT_SHOWN ? `${MAX_COUNT_SHOWN}+` : count}
                </span>
              )}
              {count > 0 && (
                <span className="pg-stamp" aria-hidden="true">
                  触
                </span>
              )}
            </li>
          )
        })}
      </ol>
      {complete && <p className="pg-done-all">全展示物 お触り済</p>}
    </section>
  )
}
