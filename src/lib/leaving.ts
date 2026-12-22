const warn = (e: BeforeUnloadEvent) => e.preventDefault()
let busy = 0

/** Makes the browser ask before the page closes, since a photo on its way would be lost. Call what it returns when that is over. */
export function askBeforeLeaving(): () => void {
  if (busy++ === 0) window.addEventListener('beforeunload', warn)
  let over = false
  return () => {
    if (over) return
    over = true
    if (--busy === 0) window.removeEventListener('beforeunload', warn)
  }
}
