import { useEffect, useRef } from 'react'
import { useVestoStore } from '../store.ts'

/** Shown as a popover so it stays above an open dialog. */
export function Toast() {
  const toast = useVestoStore((s) => s.toast)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || !toast) return
    el.showPopover()
    // A dialog that opens later would cover the message
    const raise = (e: Event) => {
      if (!(e.target instanceof HTMLDialogElement) || !e.target.open) return
      el.hidePopover()
      el.showPopover()
    }
    document.addEventListener('toggle', raise, true)
    return () => {
      document.removeEventListener('toggle', raise, true)
      el.hidePopover()
    }
  }, [toast])

  return (
    <div ref={ref} className="toast" popover="manual" role="status" aria-live="polite">
      {toast}
    </div>
  )
}
