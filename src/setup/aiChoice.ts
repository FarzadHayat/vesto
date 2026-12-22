import type { AiProviderStatus, AiSettings, AiStatus } from '../../shared/types.ts'

type Choice = Pick<AiSettings, 'provider' | 'fallback'>

/** The service that will do a job, by the same rules as the server: the chosen one or its fallback. With no choice made, the only one ready. */
export function providerFor(
  { provider, fallback }: Choice,
  { providers }: AiStatus,
  able: (p: AiProviderStatus) => boolean = () => true,
): AiProviderStatus | null {
  const ready = providers.filter((p) => p.ready)
  if (!provider && !fallback) return ready.length === 1 && able(ready[0]) ? ready[0] : null
  const usable = (id: string | null) => ready.find((p) => p.id === id && able(p))
  return usable(provider) ?? usable(fallback) ?? null
}

export const describerFor = (choice: Choice, status: AiStatus) => providerFor(choice, status, (p) => p.canDescribe)

/** Why new pieces come without details, or null when a service reads their photos. */
export function whyNoDetails(choice: Choice, status: AiStatus): string | null {
  if (describerFor(choice, status)) return null
  const current = providerFor(choice, status)
  if (current && !current.canDescribe) return `${current.label} only makes pictures and does not read photos.`
  if (status.providers.some((p) => p.ready)) return 'No AI service that is ready is chosen in the settings.'
  return 'No AI is set up.'
}

/** Who gets the wearer's photo when a picture is made. Null when nobody can. */
export function pictureMakers(choice: Choice, status: AiStatus): string | null {
  const first = providerFor(choice, status)
  if (!first) return null
  const second = status.providers.find((p) => p.ready && p.id === choice.fallback && p.id !== first.id)
  return second ? `${first.label}, or to ${second.label} if that fails` : first.label
}

export const choose = (ai: Choice, id: string): Choice => ({ provider: id, fallback: ai.fallback === id ? null : ai.fallback })

/** A second key must not switch AI off or change which service is used, so what was in use becomes the choice. */
export const afterKeySaved = (ai: Choice, before: AiStatus, id: string): Choice => choose(ai, providerFor(ai, before)?.id ?? id)

export function afterKeyRemoved({ provider, fallback }: Choice, id: string): Choice {
  if (provider === id) return { provider: fallback === id ? null : fallback, fallback: null }
  return { provider, fallback: fallback === id ? null : fallback }
}
