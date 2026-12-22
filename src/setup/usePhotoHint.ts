import { useVestoStore } from '../store.ts'
import { pictureMakers } from './aiChoice.ts'

/** What a photo still needs, or who gets to see the wearer's photo. Pressing the button anyway opens the setting that is missing. */
export function usePhotoHint(): string {
  const person = useVestoStore((s) => s.person)
  const makers = useVestoStore((s) => pictureMakers(s.settings.ai, s.ai))
  if (!person) return 'To see it on you, add a photo of yourself first.'
  return makers ? `Your photo and these clothes go to ${makers}.` : 'To see it on you, connect an AI service first.'
}
