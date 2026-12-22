import { describe, expect, it } from 'vitest'
import { boundsOf, dropIslands, gentleWhiteBalance } from './mask.ts'
import type { Box, Raster } from './mask.ts'

function maskWith(width: number, height: number, boxes: Array<Box & { value?: number }>): Raster {
  const data = new Uint8Array(width * height)
  for (const { left, top, width: w, height: h, value = 255 } of boxes) {
    for (let y = top; y < top + h; y++) data.fill(value, y * width + left, y * width + left + w)
  }
  return { data, width, height }
}

describe('dropIslands', () => {
  const garment = { left: 20, top: 20, width: 100, height: 100 }

  it('removes specks and keeps a second real piece', () => {
    const mask = maskWith(300, 200, [garment, { left: 150, top: 20, width: 50, height: 40 }, { left: 250, top: 150, width: 8, height: 8 }])
    dropIslands(mask, 0.02)
    expect(mask.data[25 * 300 + 160]).toBe(255)
    expect(mask.data[153 * 300 + 253]).toBe(0)
  })

  it('removes a piece that is small next to the garment', () => {
    const mask = maskWith(600, 400, [{ left: 0, top: 0, width: 400, height: 400 }, { left: 500, top: 100, width: 50, height: 40 }])
    dropIslands(mask, 0.05)
    expect(boundsOf(mask, 0)).toEqual({ left: 0, top: 0, width: 400, height: 400 })
  })

  it('keeps the soft edge around the garment but not haze further out', () => {
    const mask = maskWith(200, 200, [{ left: 10, top: 10, width: 120, height: 120, value: 60 }, garment])
    dropIslands(mask, 0.02)
    expect(boundsOf(mask, 0)).toEqual({ left: 17, top: 17, width: 106, height: 106 })
  })

  it('leaves an empty mask alone', () => {
    const mask = maskWith(10, 10, [])
    dropIslands(mask, 0.02)
    expect(boundsOf(mask, 0)).toBeNull()
  })
})

describe('gentleWhiteBalance', () => {
  const flat = (r: number, g: number, b: number, count = 1000) => Uint8Array.from({ length: count * 3 }, (_, i) => [r, g, b][i % 3])
  const solid = new Uint8Array(1000).fill(255)

  it('leaves a well lit garment as it is', () => {
    const rgb = flat(120, 130, 140)
    gentleWhiteBalance(rgb, solid)
    expect(rgb).toEqual(flat(120, 130, 140))
  })

  it('lifts a dark garment by no more than 16 percent', () => {
    const rgb = flat(50, 50, 50)
    gentleWhiteBalance(rgb, solid)
    expect(rgb[0]).toBe(58)
  })

  it('judges by the garment and not by the floor', () => {
    const rgb = new Uint8Array([...flat(130, 130, 130), ...flat(0, 0, 0, 5000)])
    gentleWhiteBalance(rgb, new Uint8Array([...solid, ...new Uint8Array(5000)]))
    expect(rgb[0]).toBe(130)
  })
})
