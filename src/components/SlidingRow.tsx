import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { glide } from '../lib/motion.ts'
import { useDragScroll } from '../lib/useDragScroll.ts'

interface Props {
  className: string
  /** What the row holds, for the arrow names: "Show more photos" */
  label: string
  children: ReactNode
}

/** A list that slides sideways. Swipe it, or drag it or use the brass arrows with a mouse. */
export function SlidingRow({ className, label, children }: Props) {
  const ref = useRef<HTMLUListElement>(null)
  const { handlers, stopGlide } = useDragScroll()
  const [before, setBefore] = useState(false)
  const [after, setAfter] = useState(false)

  const measure = useCallback(() => {
    const row = ref.current
    if (!row) return
    setBefore(row.scrollLeft > 1)
    setAfter(row.scrollLeft + row.clientWidth < row.scrollWidth - 1)
  }, [])

  // The list can grow or shrink on any render
  useEffect(measure)
  useEffect(() => {
    const observer = new ResizeObserver(measure)
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [measure])

  const slide = (direction: 1 | -1) => {
    const row = ref.current!
    stopGlide()
    row.scrollBy({ left: direction * row.clientWidth * 0.8, behavior: glide() })
  }

  // Tab already moves through the items and slides the row along, so the arrows stay out of the tab order
  return (
    <div className="sliding-row">
      <ul ref={ref} className={className} onScroll={measure} {...handlers}>{children}</ul>
      <button type="button" className="slide-arrow slide-back" tabIndex={-1} hidden={!before} aria-label={`Show previous ${label}`} onClick={() => slide(-1)}>
        <Chevron d="M15 5 8 12l7 7" />
      </button>
      <button type="button" className="slide-arrow slide-on" tabIndex={-1} hidden={!after} aria-label={`Show more ${label}`} onClick={() => slide(1)}>
        <Chevron d="m9 5 7 7-7 7" />
      </button>
    </div>
  )
}

function Chevron({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}
