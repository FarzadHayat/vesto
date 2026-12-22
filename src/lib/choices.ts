/** What was last picked in this browser. Ids can be stale: check them against the catalog. */
export interface Choices {
  occasion: string
  weather: string
  /** The trip open in the suitcase. */
  trip: string
  /** The trip whose clothes the suggestions use. Empty means all clothes. */
  source: string
}

const KEY = 'vesto:choices'

export function recallChoices(): Partial<Choices> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (typeof saved !== 'object' || saved === null) return {}
    return Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value === 'string'))
  } catch {
    return {}
  }
}

/** Private browsing or a full disk only costs the memory of the choice. */
export function rememberChoice(choice: Partial<Choices>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...recallChoices(), ...choice }))
  } catch {
    // Nothing to do: the choice still holds until the page is closed
  }
}
