const COLORS: Array<[string, string]> = [
  ['Black', '#18191D'], ['Charcoal', '#3A3C40'], ['Grey', '#7B7E82'], ['Light grey', '#BFC1C2'], ['White', '#F2F1ED'], ['Cream', '#E9DFC8'],
  ['Beige', '#CDB999'], ['Tan', '#B08A5B'], ['Brown', '#6A4A32'], ['Navy', '#1F2A44'], ['Blue', '#33599B'], ['Light blue', '#A5C1DD'],
  ['Teal', '#2B6E70'], ['Green', '#3C7A4A'], ['Olive', '#646744'], ['Yellow', '#E3C24A'], ['Orange', '#D9772F'], ['Rust', '#A6463B'],
  ['Red', '#B9252C'], ['Burgundy', '#5E1F2D'], ['Pink', '#E0A3B1'], ['Purple', '#6B4A86'],
]

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))

/** The everyday name of a color. */
export function nameColor(hex: string): string {
  const from = channels(hex)
  const distance = (other: string) => channels(other).reduce((sum, v, i) => sum + (v - from[i]) ** 2, 0)
  return COLORS.reduce((best, color) => (distance(color[1]) < distance(best[1]) ? color : best))[0]
}
