export const CATEGORIES = [
  'tops',
  'dresses',
  'bottoms',
  'outerwear',
  'activewear',
  'underwear',
  'swimwear',
  'towels',
  'footwear',
  'accessories',
] as const
export type Category = (typeof CATEGORIES)[number]

export const PHOTO_ROLES = ['front', 'back', 'detail', 'tag', 'scale'] as const
export type PhotoRole = (typeof PHOTO_ROLES)[number]

export const PATTERNS = ['solid', 'floral', 'polka-dot', 'graphic', 'striped', 'textured', 'check', 'colorblock', 'other'] as const
export type Pattern = (typeof PATTERNS)[number]

export const FITS = ['slim', 'regular', 'relaxed', 'oversized', 'athletic'] as const
export type Fit = (typeof FITS)[number]

export const WEIGHTS = ['light', 'medium', 'heavy'] as const
export type Weight = (typeof WEIGHTS)[number]

/** The id of an OccasionDef in the settings. An id no longer in the settings is still valid on a garment. */
export type Occasion = string

export const WEATHERS = ['hot', 'mild', 'cool'] as const
export type Weather = (typeof WEATHERS)[number]

export const CONDITIONS = ['like-new', 'good', 'worn', 'retire-candidate'] as const
export type Condition = (typeof CONDITIONS)[number]

export const TRIAGE_STATUSES = ['undecided', 'keep', 'donate', 'toss'] as const
export type TriageStatus = (typeof TRIAGE_STATUSES)[number]

export type SizeChart = 'mens' | 'womens'

/** What clothes an occasion accepts. The stylist and the audit read this, never the occasion's id. */
export interface OccasionRule {
  /** Typical weather, used by the audit and by trip outfit counts. */
  weather: Weather
  /** Sports tops may be worn. */
  activewear: boolean
  /** Swimwear may be worn as the bottom half. */
  swimwear: boolean
  /** Dressy tops are tucked in. */
  tuck: boolean
}

export interface OccasionDef {
  id: string
  label: string
  rule: OccasionRule
}

export interface AiSettings {
  /** Provider id. Null means nobody has chosen one. */
  provider: string | null
  /** Tried only when the chosen provider fails. */
  fallback: string | null
  /** Image model override per provider id. */
  models: Record<string, string>
  textModels: Record<string, string>
}

export interface Settings {
  sizeChart: SizeChart
  occasions: OccasionDef[]
  ai: AiSettings
  setupDone: boolean
}

export interface AiProviderStatus {
  id: string
  label: string
  kind: 'key' | 'command'
  ready: boolean
  keySource: 'env' | 'saved' | null
  keyUrl: string | null
  keyHint: string
  imageModels: string[]
  textModels: string[]
  canDescribe: boolean
}

export interface AiStatus {
  providers: AiProviderStatus[]
}

export interface GarmentPhoto {
  id: string
  garmentId: string
  file: string
  role: PhotoRole
  url: string
  thumbUrl: string
  originalUrl: string
  width: number
  height: number
  sortOrder: number
}

export interface Garment {
  id: string
  name: string
  category: Category
  subcategory: string
  brand: string | null
  size: string | null
  fabric: string | null
  colorName: string
  colorHex: string
  secondaryColorHex: string | null
  pattern: Pattern
  fit: Fit
  weight: Weight
  breathability: number
  formality: number
  occasions: Occasion[]
  condition: Condition
  conditionNote: string | null
  triageStatus: TriageStatus
  quantity: number
  dimensionsCm: string | null
  notes: string | null
  favorite: boolean
  wearCount: number
  /** False while it is only being thought about: tried on, but not in the wardrobe. */
  owned: boolean
  /** The page it is sold on. */
  shopUrl: string | null
  /** As the shop shows it, currency included. */
  price: string | null
  createdAt: string
  updatedAt: string
  photos: GarmentPhoto[]
}

/** A dress fills both the top and the bottom. */
export const OUTFIT_SLOTS = ['top', 'dress', 'layer', 'bottom', 'footwear', 'accessory'] as const
export type OutfitSlot = (typeof OUTFIT_SLOTS)[number]

export interface OutfitItemRef {
  garmentId: string
  slot: OutfitSlot
  tucked?: boolean
}

export interface Outfit {
  id: string
  name: string
  occasion: Occasion
  weather: Weather
  notes: string | null
  renderUrl: string | null
  score: number | null
  createdAt: string
  items: OutfitItemRef[]
}

export interface CollectionItem {
  garmentId: string
  packed: boolean
  qtyPacked: number
  notes: string | null
}

export interface CollectionTarget {
  category: Category
  target: number
  label: string
}

export interface Collection {
  id: string
  name: string
  description: string | null
  startDate: string | null
  endDate: string | null
  location: string | null
  gapsNote: string | null
  targets: CollectionTarget[]
  createdAt: string
  items: CollectionItem[]
}

export interface BodyMeasurements {
  heightCm: number | null
  weightKg: number | null
  chestCm: number | null
  waistCm: number | null
  hipCm: number | null
  shoulderCm: number | null
  sleeveCm: number | null
  inseamCm: number | null
  outseamCm: number | null
  footLeftCm: number | null
  footRightCm: number | null
  /** When the tape measurements were taken. */
  measuredOn: string | null
  /** When height and weight were taken. */
  weighedOn: string | null
}

export interface DuplicateGroup {
  id: string
  label: string
  reason: string
  garmentIds: string[]
  keepSuggestionId: string
}

export interface AuditFindingItem {
  garmentId: string
  reason: string
  severity: 'high' | 'medium' | 'low'
}

export interface AuditReport {
  totalItems: number
  totalPieces: number
  markedClearCount: number
  markedClearPieces: number
  reductionPercent: number
  wearCandidates: AuditFindingItem[]
  duplicateGroups: DuplicateGroup[]
  orphans: AuditFindingItem[]
  sizeOutliers: AuditFindingItem[]
}

export interface RecommendationQuery {
  occasion: Occasion
  weather: Weather
  collectionId?: string
  anchorItemId?: string
  limit?: number
}

export interface OutfitRecommendation {
  id: string
  name: string
  occasion: Occasion
  weather: Weather
  score: number
  rationale: string
  items: OutfitItemRef[]
  breakdown: {
    occasion: number
    weather: number
    color: number
    fit: number
    condition: number
  }
}

/** A photo of an outfit on the wearer that is still being made, or that failed. */
export interface RenderJob {
  id: string
  name: string
  items: OutfitItemRef[]
  status: 'waiting' | 'rendering' | 'failed'
  elapsedSeconds: number
  message: string | null
}

/** Something to know about a photo that was just finished. The id is the look's. */
export interface RenderNotice {
  id: string
  message: string
}

export type GarmentKind = Pick<Garment, 'category' | 'subcategory'>

/** What a shop's page says about something it sells. */
export interface ShopFind extends Pick<Garment, 'brand' | 'price'> {
  url: string
  shop: string
  name: string | null
  colorName: string | null
  /** What it seems to be, going by its name. */
  kind: GarmentKind | null
  /** Previews are data: addresses. The url is the shop's own. */
  pictures: Array<{ url: string; preview: string }>
}

export interface CatalogResponse {
  garments: Garment[]
  outfits: Outfit[]
  collections: Collection[]
  audit: AuditReport
  measurements: BodyMeasurements | null
  /** The wearer's photo, or null until one is added. */
  person: { photoUrl: string } | null
  settings: Settings
  ai: AiStatus
}
