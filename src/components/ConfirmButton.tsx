import { useEffect, useRef, useState } from 'react'

interface Props {
  label: string
  question: string
  confirm: string
  busy?: boolean
  onConfirm: () => void
}

/** Asks once more, in place, before something that cannot be undone. */
export function ConfirmButton({ label, question, confirm, busy = false, onConfirm }: Props) {
  const [asking, setAsking] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const cancelled = useRef(false)

  useEffect(() => {
    if (!asking && cancelled.current) button.current?.focus()
    cancelled.current = false
  }, [asking])

  if (!asking) {
    return (
      <button ref={button} type="button" className="btn btn-danger" disabled={busy} onClick={() => setAsking(true)}>
        {label}
      </button>
    )
  }
  const answer = (yes: boolean) => {
    cancelled.current = true
    setAsking(false)
    if (yes) onConfirm()
  }
  return (
    <div className="row confirm" role="group" aria-label={question}>
      <span>{question}</span>
      <button type="button" className="btn" autoFocus onClick={() => answer(false)}>Cancel</button>
      <button type="button" className="btn btn-danger" onClick={() => answer(true)}>{confirm}</button>
    </div>
  )
}
