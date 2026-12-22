import sharp from 'sharp'
import type { Category } from '../../shared/types.ts'

/** Which part of the picture to look at, from top to bottom. In a shop's picture somebody is often wearing it. */
const PART: Partial<Record<Category, [number, number]>> = { tops: [0.25, 0.5], outerwear: [0.25, 0.5], activewear: [0.25, 0.5], bottoms: [0.5, 0.8], swimwear: [0.4, 0.7] }

/** The most common color of a cutout, or null when nothing solid is there. */
export async function mainColor(path: string, category: Category): Promise<string | null> {
  const { data, info } = await sharp(path).ensureAlpha().resize(90, 120, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true })
  const [from, to] = PART[category] ?? [0.2, 0.8]
  const shades = new Map<number, { count: number; sum: [number, number, number] }>()
  for (let y = Math.floor(info.height * from); y < info.height * to; y++) {
    for (let x = Math.floor(info.width * 0.25); x < info.width * 0.75; x++) {
      const at = (y * info.width + x) * 4
      if (data[at + 3] < 120) continue
      const [r, g, b] = data.subarray(at, at + 3)
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5)
      const shade = shades.get(key) ?? { count: 0, sum: [0, 0, 0] }
      shade.count++
      shade.sum[0] += r
      shade.sum[1] += g
      shade.sum[2] += b
      shades.set(key, shade)
    }
  }
  const [main] = [...shades.values()].sort((a, b) => b.count - a.count)
  return main ? `#${main.sum.map((v) => Math.round(v / main.count).toString(16).padStart(2, '0')).join('')}`.toUpperCase() : null
}
