interface Props<T extends string> {
  label: string
  options: Array<{ value: T; label: string }>
  value: T | null
  onChange: (value: T) => void
}

/** Recessed brass track with one raised position. */
export function Switch<T extends string>({ label, options, value, onChange }: Props<T>) {
  return (
    <div className="switch" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
