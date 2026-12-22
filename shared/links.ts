/** The first web address in a text. Apps share a sentence with the link somewhere in it, and people leave out the https. */
export function firstLink(text: string): string | null {
  const full = /https?:\/\/[^\s<>"']+/i.exec(text)?.[0].replace(/[.,;!?)\]]+$/, '')
  const link = full ?? (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(text.trim()) ? `https://${text.trim()}` : null)
  return link && URL.canParse(link) ? link : null
}

export const isWebLink = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 2000 && /^https?:\/\//i.test(value) && URL.canParse(value)
