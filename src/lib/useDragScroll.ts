import { useEffect, useRef } from 'react'
import type { DragEvent, MouseEvent, PointerEvent } from 'react'
import { prefersStill } from './motion.ts'

/** Movement below this is a click, not a drag */
const SLOP = 5
/** Share of speed kept per millisecond after letting go */
const FRICTION = 0.996
/** A pause this long before letting go means "stop here" */
const REST_MS = 80

/** Lets a mouse drag a sideways list, with a little glide on release. Touch and pen keep native scrolling. */
export function useDragScroll() {
  const drag = useRef<{ x: number; left: number; lastX: number; lastTime: number; speed: number; moved: boolean } | null>(null)
  const swallowClick = useRef(false)
  const frame = useRef(0)

  const stopGlide = () => cancelAnimationFrame(frame.current)
  useEffect(() => stopGlide, [])

  const glideOn = (row: HTMLElement, speed: number) => {
    let position = row.scrollLeft
    let last = performance.now()
    const step = (now: number) => {
      const elapsed = Math.max(0, now - last)
      last = now
      position += speed * elapsed
      speed *= FRICTION ** elapsed
      row.scrollLeft = position
      const atEnd = position < 0 || position > row.scrollWidth - row.clientWidth
      if (!atEnd && Math.abs(speed) > 0.02) frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }

  const finish = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current
    drag.current = null
    if (!d?.moved) return
    const row = e.currentTarget
    row.classList.remove('is-dragging')
    // The click that follows a drag arrives before this timer
    setTimeout(() => { swallowClick.current = false })
    if (e.type === 'pointerup' && e.timeStamp - d.lastTime < REST_MS && !prefersStill()) glideOn(row, d.speed)
  }

  return {
    stopGlide,
    handlers: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        stopGlide()
        const row = e.currentTarget
        if (e.pointerType !== 'mouse' || e.button !== 0 || row.scrollWidth <= row.clientWidth) return
        // Below the items is the scrollbar, which drags itself
        if (e.clientY > row.getBoundingClientRect().top + row.clientHeight) return
        drag.current = { x: e.clientX, left: row.scrollLeft, lastX: e.clientX, lastTime: e.timeStamp, speed: 0, moved: false }
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const d = drag.current
        if (!d) return
        // Released outside the row before the drag began
        if (!(e.buttons & 1)) {
          finish(e)
          return
        }
        const row = e.currentTarget
        if (!d.moved) {
          if (Math.abs(e.clientX - d.x) < SLOP) return
          d.moved = true
          swallowClick.current = true
          row.setPointerCapture(e.pointerId)
          row.classList.add('is-dragging')
        }
        const elapsed = e.timeStamp - d.lastTime
        if (elapsed > 0) {
          d.speed = 0.6 * ((d.lastX - e.clientX) / elapsed) + 0.4 * d.speed
          d.lastX = e.clientX
          d.lastTime = e.timeStamp
        }
        row.scrollLeft = d.left + d.x - e.clientX
      },
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
      onWheel: stopGlide,
      onClickCapture: (e: MouseEvent) => {
        if (!swallowClick.current) return
        swallowClick.current = false
        e.preventDefault()
        e.stopPropagation()
      },
      // Otherwise the browser picks up the picture instead of the row
      onDragStart: (e: DragEvent) => e.preventDefault(),
    },
  }
}
