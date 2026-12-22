import { useState } from 'react'
import type { CSSProperties } from 'react'
import type { HangKind } from '../lib/hanging.ts'
import { cachedSilhouette, DEFAULT_SILHOUETTE, measureSilhouette } from '../lib/silhouette.ts'

const HOOK = 'M60 41 V31 C60 25 70 24 70 15 A10 10 0 1 0 50 14'

function HangerArt({ kind }: { kind: 'hanger' | 'clips' }) {
  return (
    <svg className="hanger-art" viewBox="0 0 120 72" aria-hidden="true">
      <path d={HOOK} fill="none" stroke="#3b3a36" strokeWidth="4.4" strokeLinecap="round" />
      <path d={HOOK} fill="none" stroke="#d9d6cc" strokeWidth="2.2" strokeLinecap="round" />
      {kind === 'hanger' && (
        <path
          d="M60 38 C68 38 74 43 84 49 L110 62 C117 66 114 72 107 70 L60 53 L13 70 C6 72 3 66 10 62 L36 49 C46 43 52 38 60 38Z"
          fill="#b98249"
          stroke="#6d431f"
          strokeWidth="1.2"
        />
      )}
    </svg>
  )
}

interface Props {
  src: string
  alt: string
  kind: HangKind
  className?: string
}

/** A garment cutout, lined up so its own collar or waistband meets the hanger. */
export function Hung({ src, alt, kind, className = '' }: Props) {
  const [measured, setMeasured] = useState<{ src: string } | null>(null)
  const s = cachedSilhouette(src) ?? DEFAULT_SILHOUETTE
  const ready = Boolean(measured?.src === src || cachedSilhouette(src))
  const style = {
    '--top': s.top,
    '--shift': Math.max(-0.1, Math.min(0.1, 0.5 - s.neckX)),
    '--waist': s.neckWidth,
  } as CSSProperties

  return (
    <span className={`hung hung-${kind} ${className}`} style={style}>
      {(kind === 'hanger' || kind === 'clips') && <HangerArt kind={kind} />}
      {src ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          className={ready ? 'ready' : ''}
          onLoad={(e) => {
            measureSilhouette(e.currentTarget, src)
            setMeasured({ src })
          }}
        />
      ) : (
        <span className="no-photo">No photo yet</span>
      )}
      {kind === 'clips' && (
        <span className="clip-bar" aria-hidden="true">
          <i />
          <i />
        </span>
      )}
    </span>
  )
}
