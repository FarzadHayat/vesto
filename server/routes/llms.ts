import type { VestoDb } from '../db.ts'

/** The page agents read to learn what this server can do. */
export function describeForAgents(db: VestoDb): string {
  const all = db.listGarments()
  const garments = all.filter((g) => g.owned)
  const pieces = garments.reduce((sum, g) => sum + Math.max(1, g.quantity), 0)
  const trips = db.listCollections().map((t) => `- ${t.id}: ${t.name} (${t.items.length} items, ${t.startDate ?? 'no date'} to ${t.endDate ?? 'no date'})`)
  const occasions = db.getSettings().occasions.map((o) => `- ${o.id}: ${o.label}`)
  return `# Vesto Wardrobe API

One person's wardrobe: garments, outfit ideas, photos of the wearer in an outfit, and packing for trips.
Total garments: ${garments.length} (${pieces} pieces including multiples). Thinking of buying: ${all.length - garments.length}.

## Trips
${trips.join('\n') || 'None yet.'}

## Endpoints
- GET /api/catalog -> garments, outfits, collections (trips), audit, measurements, person, settings, ai
- GET /api/settings, PATCH /api/settings -> { settings }: size chart, occasions, AI choice
- GET /api/measurements -> body measurements in cm and kg, for sizing and shopping advice
- PATCH /api/measurements -> update any of them, e.g. { "weightKg": 70, "weighedOn": "YYYY-MM-DD" }
- GET /api/items?category=&q=&occasion= -> search the wardrobe. With shopping=true: pieces being considered, not owned yet
- POST /api/items -> create a garment, { name, category } at least
- PATCH /api/items/:id -> edit garment details, quantity, notes, triageStatus
- POST /api/items/:id/photos (multipart: file, role) -> add a photo to a garment
- POST /api/garments/from-photo (multipart: file, category) -> new garment from a photo, described by AI when it is set up
- POST /api/shop/find { url } -> { find }: name, brand, price and pictures from a shop's product page
- POST /api/shop/items (multipart: pictureUrl or file, name, category, size, brand, price, colorName, shopUrl) -> { item } to try on, with owned: false. PATCH it to owned: true once bought
- GET /api/outfits/recommend?occasion=&weather=&collectionId=&anchorItemId=&limit=8
- POST /api/renders { items: [{ garmentId, slot: "top"|"bottom"|"dress"|"layer"|"footwear"|"accessory", tucked }], name } -> a "dress" replaces top and bottom; photo of the wearer in it: { outfit } if already made, else { job }. 409 with needs "person" or "ai" when that is not set up
- GET /api/renders -> { jobs, outfits }; a job disappears when its photo is ready as outfit.renderUrl (about a minute)
- GET /api/collections -> list trips
- POST /api/collections { name, startDate, endDate, location } -> new trip, dates as YYYY-MM-DD
- GET /api/collections/:id -> trip with packed status
- PUT /api/collections/:id/items -> add or change what is on the packing list, fields left out stay as they are: { mode: "merge"|"replace", items: [{ garmentId, packed, qtyPacked, notes }] }
- GET /api/audit -> declutter audit (wear candidates, duplicates, orphans, sizes that do not suit the measurements)
- POST /api/sync/inbox -> import new photos from the import folder

## Occasions
${occasions.join('\n')}

## Weather
hot, mild, cool
`
}
