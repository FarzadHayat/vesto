import { describe, expect, it } from 'vitest'
import { DEFAULT_SILHOUETTE, silhouetteFromAlpha } from './silhouette.ts'

function image(cols: number, rows: number, opaque: (x: number, y: number) => boolean) {
  return Array.from({ length: cols * rows }, (_, i) => (opaque(i % cols, Math.floor(i / cols)) ? 255 : 0))
}

describe('silhouetteFromAlpha', () => {
  it('finds the collar and ignores a hanger hook above it', () => {
    const alpha = image(60, 80, (x, y) => (y >= 10 && y < 20 && x === 40) || (y >= 20 && x >= 30 && x < 50))
    const s = silhouetteFromAlpha(alpha, 60, 80)
    expect(s.top).toBe(0.25)
    expect(s.neckX).toBeCloseTo(40 / 60)
    expect(s.neckWidth).toBeCloseTo(20 / 60)
  })

  it('falls back when the image is empty', () => {
    expect(silhouetteFromAlpha(image(60, 80, () => false), 60, 80)).toEqual(DEFAULT_SILHOUETTE)
  })
})
