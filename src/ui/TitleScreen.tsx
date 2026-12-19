import './title-screen.css'

export function TitleScreen({ onStart }: { onStart(): void }) {
  return (
    <main className="title-screen">
      <section className="title-card" aria-labelledby="title-heading">
        <svg
          className="title-emblem"
          viewBox="0 0 96 96"
          role="img"
          aria-label="Rear Guard emblem"
        >
          <path d="M16 78V42a32 32 0 0 1 64 0v36" />
          <path d="M26 78V43a22 22 0 0 1 44 0v35" />
          <path d="M10 78h76M37 78V55a11 11 0 0 1 22 0v23" />
          <circle cx="48" cy="33" r="4" />
        </svg>
        <p className="title-kicker">NO TOUCH. NO EXCEPTIONS.</p>
        <h1 id="title-heading">
          <span className="title-stamp" aria-hidden="true">絶対</span>
          <span className="title-name">お触り禁止展</span>
        </h1>
        <div className="title-rule" aria-hidden="true" />
        <p className="title-caption">触れてはいけない展示室へ。</p>
        <button className="title-start" type="button" onClick={onStart}>
          入館する
          <span aria-hidden="true">→</span>
        </button>
      </section>
    </main>
  )
}
