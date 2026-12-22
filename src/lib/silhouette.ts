/** Where a garment sits inside its transparent cutout, as fractions of the image. */
export interface Silhouette {
  /** First row wide enough to be cloth (skips a hanger hook caught in the photo). */
  top: number
  /** Horizontal centre of the collar or waistband. */
  neckX: number
  /** Width of the collar or waistband. */
  neckWidth: number
}

export const DEFAULT_SILHOUETTE: Silhouette = { top: 0.16, neckX: 0.5, neckWidth: 0.4 }

const COLS = 60
const ROWS = 80
const MIN_CLOTH = 0.12

export function silhouetteFromAlpha(alpha: ArrayLike<number>, cols: number, rows: number): Silhouette {
  const span = (y: number) => {
    let left = -1
    let right = -1
    let filled = 0
    for (let x = 0; x < cols; x++) {
      if (alpha[y * cols + x] < 90) continue
      if (left < 0) left = x
      right = x
      filled++
    }
    return { left, right, filled }
  }
  for (let y = 0; y < rows; y++) {
    if (span(y).filled < cols * MIN_CLOTH) continue
    const band = span(Math.min(rows - 1, y + Math.round(rows * 0.025)))
    const { left, right } = band.filled > 0 ? band : span(y)
    return { top: y / rows, neckX: (left + right + 1) / 2 / cols, neckWidth: (right - left + 1) / cols }
  }
  return DEFAULT_SILHOUETTE
}

const cache = new Map<string, Silhouette>()

export function cachedSilhouette(src: string): Silhouette | undefined {
  return cache.get(src)
}

export function measureSilhouette(img: HTMLImageElement, src: string): Silhouette {
  const hit = cache.get(src)
  if (hit) return hit
  const canvas = document.createElement('canvas')
  canvas.width = COLS
  canvas.height = ROWS
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return DEFAULT_SILHOUETTE
  ctx.drawImage(img, 0, 0, COLS, ROWS)
  const { data } = ctx.getImageData(0, 0, COLS, ROWS)
  const alpha = new Uint8Array(COLS * ROWS)
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]
  const result = silhouetteFromAlpha(alpha, COLS, ROWS)
  cache.set(src, result)
  return result
}
