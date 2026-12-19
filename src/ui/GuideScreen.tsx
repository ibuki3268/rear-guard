import './title-screen.css'
import './guide-screen.css'

const COPY = {
  guideLead: '展示品には、決して、触れることのないよう、\nご注意お願いいたします。',
  guideRules: [
    '館内では走らないでください。',
    'フラッシュ撮影はご遠慮ください。',
    '万一触れた場合は、館内放送が対応いたします。',
  ],
  guideAccept: '触らないと誓います',
} as const

export function GuideScreen({ onAccept }: { onAccept(): void }) {
  return (
    <main className="title-screen guide-screen">
      <section className="title-card guide-card" aria-labelledby="guide-heading">
        <p className="title-kicker">BEFORE YOU ENTER</p>
        <h1 className="guide-heading" id="guide-heading">館内のご案内</h1>
        <div className="title-rule" aria-hidden="true" />
        <p className="guide-lead">{COPY.guideLead}</p>
        <ul className="guide-rules">
          {COPY.guideRules.map((rule) => <li key={rule}>{rule}</li>)}
        </ul>
        <button className="title-start" type="button" onClick={onAccept}>
          {COPY.guideAccept}
        </button>
      </section>
    </main>
  )
}
