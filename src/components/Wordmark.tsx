/** The Vesto name, with its V hung by the hook. Same shape as public/icon.svg. */
export function Wordmark() {
  return (
    <span className="wordmark" role="img" aria-label="Vesto">
      <svg viewBox="92 70 340 382" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M352 218C366 190 392 172 392 134A46 46 0 0 0 300 134" strokeWidth="26" />
        <path d="M128 218L228 408C233 418 247 418 252 408L352 218" strokeWidth="64" />
      </svg>
      <span aria-hidden="true">esto</span>
    </span>
  )
}
