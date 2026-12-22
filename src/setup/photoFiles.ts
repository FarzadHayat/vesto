/** Desktop browsers do not count HEIC as an image, so it is named. */
export const PHOTO_ACCEPT = 'image/*,.heic,.heif'

const MAX_BYTES = 30 * 1024 * 1024

/** What is wrong with a chosen file, before it is sent. The server has the final say. */
export function photoProblem(file: File): string | null {
  const isPhoto = file.type.startsWith('image/') || /\.(heic|heif|avif|jpe?g|png|webp)$/i.test(file.name)
  if (!isPhoto || file.type === 'image/svg+xml') return 'This is not a photo.'
  if (file.size > MAX_BYTES) return 'This photo is over 30 MB. Use a smaller one.'
  return null
}
