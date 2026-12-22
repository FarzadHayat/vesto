import type { Category, GarmentKind } from './types.ts'

const KINDS: Array<[RegExp, Category, string?]> = [
  [/(swim|board) ?(shorts|trunks)|swimsuit|bikini|swimwear/, 'swimwear'],
  [/t-?shirts?|tees?/, 'tops', 't-shirt'],
  [/shirts?|overshirts?|blouses?|polos?|tank tops?|tanks?|singlets?|camis?|camisoles?|bodysuits?|tops?|henleys?/, 'tops'],
  [/jumpers?|sweaters?|sweatshirts?|hoodies?|knits?|pullovers?|cardigans?|turtlenecks?/, 'tops'],
  [/dress(es)?|gowns?|jumpsuits?|playsuits?|rompers?/, 'dresses'],
  [/jeans?|trousers?|pants?|chinos?|shorts?|skirts?|skorts?|joggers?|sweatpants|cargos?|slacks/, 'bottoms'],
  [/leggings?|sports bras?/, 'activewear'],
  [/jackets?|coats?|blazers?|parkas?|bombers?|gilets?|vests?|waistcoats?|anoraks?|windbreakers?|raincoats?/, 'outerwear'],
  [/boxers?|briefs?|trunks|underwear|socks?|bras?|panties|thongs?/, 'underwear'],
  [/towels?/, 'towels'],
  [/shoes?|sneakers?|trainers?|boots?|sandals?|loafers?|heels?|flats|slides|mules?|espadrilles?|oxfords|derbies/, 'footwear'],
  [/hats?|caps?|beanies?|belts?|bags?|totes?|backpacks?|scarf|scarves|sunglasses|glasses|watch(es)?|ties?|necklaces?|earrings?|bracelets?|rings?|gloves?/, 'accessories'],
]

const WORDS = KINDS.map(([words, category, subcategory]) => ({ words: new RegExp(`(?<![\\w-])(?:${words.source})(?![\\w-])`, 'g'), category, subcategory }))

/** What a product name says it is. The last word that names clothing counts: a shirt dress is a dress, a dress shirt a shirt. */
export function guessKind(name: string): GarmentKind | null {
  const text = name.toLowerCase()
  // "Linen shirt with chest pocket, belt included": what it is comes before the details
  const head = text.split(/\s(?:with|in|for|and|by|w\/)\s|[,(|/]|\s-\s/)[0]
  return lastKind(head) ?? lastKind(text)
}

function lastKind(text: string): GarmentKind | null {
  let best: (GarmentKind & { end: number; length: number }) | null = null
  for (const { words, category, subcategory } of WORDS) {
    for (const match of text.matchAll(words)) {
      const end = match.index + match[0].length
      if (best && (end < best.end || (end === best.end && match[0].length <= best.length))) continue
      best = { category, subcategory: subcategory ?? match[0], end, length: match[0].length }
    }
  }
  return best && { category: best.category, subcategory: best.subcategory }
}
