import './title-screen.css'
import './guide-screen.css'
import { useState } from 'react'
import type { SessionType } from '../contracts'

const COPY = {
  guideLead: '展示品には、決して、触れることのないよう、\nご注意お願いいたします。',
  guideRules: [
    '館内では走らないでください。',
    'フラッシュ撮影はご遠慮ください。',
    '万一触れた場合は、館内放送が対応いたします。',
  ],
  guideAccept: '触らないと誓います',
} as const

export function GuideScreen({
  sessionType,
  onAccept,
}: {
  sessionType: SessionType
  onAccept(playerName: string): void
}) {
  const [playerName, setPlayerName] = useState('')
  const escaping = sessionType === 'escape'

  return (
    <main className="title-screen guide-screen">
      <section className="title-card guide-card" aria-labelledby="guide-heading">
        <p className="title-kicker">BEFORE YOU ENTER</p>
        <h1 className="guide-heading" id="guide-heading">
          {escaping ? '脱出モードのご案内' : '館内のご案内'}
        </h1>
        <div className="title-rule" aria-hidden="true" />
        <p className="guide-lead">
          {escaping ? (
            <>作品説明に隠された手掛かりを解き、<br />出口の扉を目指してください。</>
          ) : COPY.guideLead}
        </p>
        <ul className="guide-rules">
          {(escaping
            ? ['像の台座にある説明札から、作品と手掛かりの一覧を確認できます。', '作品を必要な回数だけクリックしてください。カメラが引くと回数を判定します。', '誤答が3回に達すると、脱出不可能になります。']
            : COPY.guideRules
          ).map((rule) => <li key={rule}>{rule}</li>)}
        </ul>
        {escaping && (
          <label className="player-name-field" htmlFor="player-name">
            署名
            <input
              id="player-name"
              maxLength={24}
              onChange={(event) => setPlayerName(event.currentTarget.value)}
              placeholder="署名を入力"
              required
              value={playerName}
            />
          </label>
        )}
        <button
          className="title-start"
          disabled={escaping && playerName.trim().length === 0}
          type="button"
          onClick={() => onAccept(playerName.trim())}
        >
          {COPY.guideAccept}
        </button>
      </section>
    </main>
  )
}
