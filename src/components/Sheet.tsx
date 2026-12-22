import { useLayoutEffect, useRef } from 'react'
import type { MouseEvent, ReactNode } from 'react'

interface Props {
  label: string
  variant: 'side' | 'center'
  onClose: () => void
  children: ReactNode
}

/** True on the darkened page around the dialog. Its own scrollbar is inside. */
function isBackdrop(e: MouseEvent<HTMLDialogElement>): boolean {
  if (e.target !== e.currentTarget) return false
  const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect()
  return e.clientX < left || e.clientX >= right || e.clientY < top || e.clientY >= bottom
}

/**
 * Native modal dialog: traps focus, closes on Escape or backdrop, and returns focus on close.
 * Focus starts at the field marked with data-autofocus, if there is one.
 */
export function Sheet({ label, variant, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressedOutside = useRef(false)

  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    dialog?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => {
      dialog?.close()
      // When the button that opened this is gone too, go to the dialog underneath, or else the page
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return
        const next = [...document.querySelectorAll<HTMLElement>('dialog[open]')].at(-1) ?? document.querySelector('main')
        next?.focus({ preventScroll: true })
      })
    }
  }, [])

  // Fields save when they lose focus, which closing the dialog would otherwise skip
  const leave = () => {
    const field = document.activeElement
    if (field instanceof HTMLElement && ref.current?.contains(field)) field.blur()
    onClose()
  }

  return (
    <dialog
      ref={ref}
      className={`sheet sheet-${variant}`}
      aria-label={label}
      tabIndex={-1}
      onCancel={(e) => {
        if (e.target !== ref.current) return
        e.preventDefault()
        leave()
      }}
      onMouseDown={(e) => {
        pressedOutside.current = isBackdrop(e)
      }}
      onClick={(e) => {
        if (pressedOutside.current && isBackdrop(e)) leave()
        pressedOutside.current = false
      }}
    >
      <div className="sheet-paper">{children}</div>
    </dialog>
  )
}
