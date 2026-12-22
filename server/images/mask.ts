/** Pixel work on 8-bit pictures, kept free of image libraries so it can be tested with plain arrays. */

export interface Raster {
  data: Uint8Array
  width: number
  height: number
}

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** Half width of each row of a 7x7 ellipse. */
const ELLIPSE = [0, 2, 3, 3, 3, 2, 0]
/** Islands smaller than this many pixels are noise whatever their share. */
const MIN_ISLAND = 1500

/** Drop stray specks: keep the largest shape and anything at least `minShare` of its size. Changes the mask in place. */
export function dropIslands(mask: Raster, minShare: number): void {
  const { data, width, height } = mask
  const labels = new Int32Array(data.length)
  const areas = [0]
  const stack: number[] = []
  for (let start = 0; start < data.length; start++) {
    if (data[start] <= 96 || labels[start]) continue
    const label = areas.length
    let area = 0
    labels[start] = label
    stack.push(start)
    while (stack.length) {
      const at = stack.pop()!
      area++
      const x = at % width
      const y = (at - x) / width
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const next = ny * width + nx
          if (data[next] <= 96 || labels[next]) continue
          labels[next] = label
          stack.push(next)
        }
      }
    }
    areas.push(area)
  }
  if (areas.length === 1) return

  let largest = 1
  for (let label = 2; label < areas.length; label++) if (areas[label] > areas[largest]) largest = label
  const kept = areas.map((area, label) => label === largest || (area >= MIN_ISLAND && area >= areas[largest] * minShare))
  kept[0] = false

  // Grow what is kept a little, so the soft edge around it survives
  const near = new Uint8Array(data.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x
      if (!kept[labels[at]]) continue
      const inside = x > 0 && x < width - 1 && y > 0 && y < height - 1
        && kept[labels[at - 1]] && kept[labels[at + 1]] && kept[labels[at - width]] && kept[labels[at + width]]
      if (inside) {
        near[at] = 1
        continue
      }
      for (let dy = -3; dy <= 3; dy++) {
        const row = y + dy
        if (row < 0 || row >= height) continue
        const reach = ELLIPSE[dy + 3]
        near.fill(1, row * width + Math.max(0, x - reach), row * width + Math.min(width - 1, x + reach) + 1)
      }
    }
  }
  for (let i = 0; i < data.length; i++) if (!near[i]) data[i] = 0
}

/** The box around every pixel more solid than `threshold`, or null when there is none. */
export function boundsOf(mask: Raster, threshold: number): Box | null {
  const { data, width, height } = mask
  let [x0, y0, x1, y1] = [width, height, -1, -1]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[y * width + x] <= threshold) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      y1 = y
    }
  }
  return x1 < 0 ? null : { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }
}

/** The value below which `share` of the counted pixels fall, between neighbours when it lands between two. */
function percentile(counts: Uint32Array, total: number, share: number): number {
  const rank = (total - 1) * share
  const valueAt = (index: number): number => {
    let seen = 0
    for (let value = 0; value < 256; value++) {
      seen += counts[value]
      if (seen > index) return value
    }
    return 255
  }
  const low = valueAt(Math.floor(rank))
  return low + (valueAt(Math.ceil(rank)) - low) * (rank % 1)
}

/** Lift a dark photo, calm a glaring one and take a trace of haze off, judged by the garment alone. Changes `rgb` in place. */
export function gentleWhiteBalance(rgb: Uint8Array, alpha: Uint8Array): void {
  const counts = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]
  let solid = 0
  let sum = 0
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] <= 200) continue
    solid++
    for (let c = 0; c < 3; c++) {
      const value = rgb[i * 3 + c]
      counts[c][value]++
      sum += value
    }
  }
  if (solid < 500) return

  const low = counts.map((channel) => percentile(channel, solid, 0.02))
  const high = counts.map((channel) => percentile(channel, solid, 0.98))
  const mean = sum / (solid * 3)
  const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
  let gain = 1
  if (mean < 90) gain = Math.min(1.16, 100 / Math.max(mean, 1))
  else if (mean > 205) gain = Math.max(0.92, 195 / mean)
  const hazy = average(high) - average(low) > 40
  const stretch = 255 / Math.max(255 - average(low) * 0.12, 1)

  // Each channel is a fixed curve, so work it out once for the 256 possible values
  const curves = low.map((black) =>
    Uint8ClampedArray.from({ length: 256 }, (_, value) => {
      const lit = Math.min(255, value * gain)
      if (!hazy) return lit
      const stretched = Math.min(255, Math.max(0, (lit - black * 0.12) * stretch))
      return lit * 0.85 + stretched * 0.15
    }),
  )
  for (let i = 0; i < rgb.length; i++) rgb[i] = curves[i % 3][rgb[i]]
}
