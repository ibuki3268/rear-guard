import type { GameEvents } from '../contracts'
import type { EscapePuzzle } from '../game/escapePuzzle'
import './escape-overlay.css'

type EscapeState = GameEvents['escape:changed']

const EXHIBIT_NAMES: Readonly<Record<string, string>> = {
  vase: '壺',
  statue: '像',
  aquarium: '水槽',
  painting: '名画',
  dino: '恐竜の骨',
}

function characterCount(text: string): number {
  return Array.from(text).length
}

export function EscapeOverlay({
  state,
  puzzle,
  cluesOpen,
  onCloseClues,
  onRetry,
}: {
  state: EscapeState | null
  puzzle: EscapePuzzle | null
  cluesOpen: boolean
  onCloseClues(): void
  onRetry(): void
}) {
  if (!state) return null

  return (
    <>
      {state.status === 'playing' && (
        <section className="escape-hud" aria-label="脱出状況">
          <h2>脱出手順</h2>
          <p>{Math.min(state.step + 1, 5)} / 5</p>
          <p>
            {state.activeId
              ? `${EXHIBIT_NAMES[state.activeId]}を${state.clickCount}回`
              : '次の作品を見つける'}
          </p>
          <p className="escape-mistakes">誤答 {state.mistakes} / 3</p>
          {state.notice && <p className="escape-notice" role="alert">{state.notice}</p>}
        </section>
      )}

      {state.status === 'escaped' && (
        <section className="escape-ending escape-success" role="status">
          <p className="escape-kicker">ESCAPE COMPLETE</p>
          <h2>出口の扉が開いた</h2>
          <p>あなたは展示室を脱出した。</p>
          <button className="escape-retry" type="button" onClick={onRetry}>Retry</button>
        </section>
      )}

      {state.status === 'bad-end' && (
        <section className="escape-ending escape-bad-end" role="alert">
          <p className="escape-kicker">BAD END</p>
          <h2>新たな展示品</h2>
          <p className="escape-specimen-name">「{state.playerName}」</p>
          <p>あなたは標本として展示ケースに収められた。</p>
          <button className="escape-retry" type="button" onClick={onRetry}>Retry</button>
        </section>
      )}

      {cluesOpen && puzzle && state.status === 'playing' && (
        <div className="escape-clues-backdrop">
          <section
            aria-labelledby="escape-clues-heading"
            aria-modal="true"
            className="escape-clues"
            role="dialog"
          >
            <header className="escape-clues-header">
              <div>
                <p className="escape-kicker">ARCHIVE OF EXHIBITS</p>
                <h2 id="escape-clues-heading">展示品の記録と手掛かり</h2>
              </div>
              <button type="button" onClick={onCloseClues}>閉じる</button>
            </header>
            <p className="escape-rule">
              順番：（餌の説明の文字数 + 順番の鍵）を5で割った余り + 1
              <br />
              回数：（特徴の説明の文字数 + 回数の鍵）を6で割った余り + 2
            </p>
            <ol className="escape-clue-list">
              {puzzle.entries.map((entry) => (
                <li className="escape-clue" key={entry.id}>
                  <h3>{entry.specimen.name}</h3>
                  <p className="escape-scientific-name">{entry.specimen.scientificName}</p>
                  <dl>
                    <dt>特徴</dt>
                    <dd>{entry.specimen.features}</dd>
                    <dt>餌</dt>
                    <dd>{entry.specimen.diet}</dd>
                  </dl>
                  <p className="escape-keys">
                    餌の説明は{characterCount(entry.specimen.diet)}文字・順番の鍵は{entry.orderKey}
                    <br />
                    特徴の説明は{characterCount(entry.specimen.features)}文字・回数の鍵は{entry.clickKey}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </>
  )
}
