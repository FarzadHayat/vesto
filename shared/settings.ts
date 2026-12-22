import { WEATHERS } from './types.ts'
import type { AiSettings, OccasionDef, OccasionRule, Settings } from './types.ts'

export const MAX_OCCASIONS = 16
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const PLAIN: OccasionRule = { weather: 'mild', activewear: false, swimwear: false, tuck: false }

export const DEFAULT_OCCASIONS: OccasionDef[] = [
  { id: 'casual', label: 'Casual', rule: { ...PLAIN, activewear: true, swimwear: true } },
  { id: 'work', label: 'Work', rule: { ...PLAIN, tuck: true } },
  { id: 'night-out', label: 'Night out', rule: { ...PLAIN, tuck: true } },
  { id: 'formal', label: 'Formal', rule: { ...PLAIN, tuck: true } },
  { id: 'training', label: 'Training', rule: { ...PLAIN, activewear: true } },
  { id: 'beach', label: 'Beach', rule: { weather: 'hot', activewear: true, swimwear: true, tuck: false } },
  { id: 'transit', label: 'Travel days', rule: PLAIN },
  { id: 'lounge', label: 'Lounge', rule: { ...PLAIN, activewear: true, swimwear: true } },
]

export const DEFAULT_SETTINGS: Settings = {
  sizeChart: 'mens',
  occasions: DEFAULT_OCCASIONS,
  ai: { provider: null, fallback: null, models: {}, textModels: {} },
  setupDone: false,
}

/** An occasion that is no longer in the settings has the plainest rule. */
export function occasionRule(id: string, occasions: OccasionDef[]): OccasionRule {
  return occasions.find((o) => o.id === id)?.rule ?? PLAIN
}

/** An occasion that is no longer in the settings is named after its id. */
export function occasionLabel(id: string, occasions: OccasionDef[]): string {
  const known = occasions.find((o) => o.id === id)
  if (known) return known.label
  const words = id.replace(/-+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export type SettingsPatch = Partial<Omit<Settings, 'ai'>> & { ai?: Partial<AiSettings> }

export function mergeSettings(settings: Settings, patch: SettingsPatch): Settings {
  const ai = { ...settings.ai, ...patch.ai }
  return {
    ...settings,
    ...patch,
    ai: { ...ai, models: mergeModels(settings.ai.models, patch.ai?.models), textModels: mergeModels(settings.ai.textModels, patch.ai?.textModels) },
  }
}

/** Each service keeps its own model. An empty name goes back to the standard one. */
function mergeModels(saved: Record<string, string>, patch: Record<string, string> = {}): Record<string, string> {
  return Object.fromEntries(Object.entries({ ...saved, ...patch }).filter(([, model]) => model !== ''))
}

/**
 * The occasions of a wardrobe that never had settings, from the ids on its clothes, most used first.
 * Null when the standard ones already cover them.
 */
export function occasionsInUse(ids: string[]): OccasionDef[] | null {
  const uses = new Map<string, number>()
  for (const id of ids) if (id.length <= 40 && SLUG.test(id)) uses.set(id, (uses.get(id) ?? 0) + 1)
  const isStandard = (id: string) => DEFAULT_OCCASIONS.some((o) => o.id === id)
  if ([...uses.keys()].every(isStandard)) return null
  return [...uses]
    .sort(([, a], [, b]) => b - a)
    .slice(0, MAX_OCCASIONS)
    .map(([id]) => DEFAULT_OCCASIONS.find((o) => o.id === id) ?? { id, label: occasionLabel(id, []).slice(0, 30).trim(), rule: PLAIN })
}

/** Validates an untrusted partial update. Throws with a readable message on bad input. */
export function parseSettingsPatch(input: unknown): SettingsPatch {
  const patch: SettingsPatch = {}
  for (const [key, value] of entries(input, 'settings')) {
    if (key === 'sizeChart') {
      if (value !== 'mens' && value !== 'womens') throw new Error('sizeChart must be mens or womens')
      patch.sizeChart = value
    } else if (key === 'setupDone') {
      patch.setupDone = flag(value, 'setupDone')
    } else if (key === 'occasions') {
      patch.occasions = parseOccasions(value)
    } else if (key === 'ai') {
      patch.ai = parseAi(value)
    } else {
      throw new Error(`Unknown setting: ${key}`)
    }
  }
  return patch
}


function parseOccasions(value: unknown): OccasionDef[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_OCCASIONS) throw new Error(`Keep between 1 and ${MAX_OCCASIONS} occasions`)
  const occasions = value.map(parseOccasion)
  if (new Set(occasions.map((o) => o.id)).size < occasions.length) throw new Error('Two occasions have the same id')
  return occasions
}

function parseOccasion(value: unknown): OccasionDef {
  const { id, label, rule, ...rest } = record(value, 'occasion')
  onlyKnown(rest, 'occasion')
  if (typeof id !== 'string' || id.length > 40 || !SLUG.test(id)) {
    throw new Error('An occasion id must be lowercase letters, numbers and dashes')
  }
  const name = typeof label === 'string' ? label.trim() : ''
  if (name.length < 1 || name.length > 30) throw new Error('An occasion name must be 1 to 30 characters')
  const { weather, activewear, swimwear, tuck, ...others } = record(rule, `rule of ${id}`)
  onlyKnown(others, `rule of ${id}`)
  const known = WEATHERS.find((w) => w === weather)
  if (!known) throw new Error(`The weather of ${id} must be hot, mild or cool`)
  return {
    id,
    label: name,
    rule: { weather: known, activewear: flag(activewear, 'activewear'), swimwear: flag(swimwear, 'swimwear'), tuck: flag(tuck, 'tuck') },
  }
}

function parseAi(value: unknown): Partial<AiSettings> {
  const ai: Partial<AiSettings> = {}
  for (const [key, v] of entries(value, 'ai')) {
    if (key === 'provider' || key === 'fallback') {
      if (v !== null && !(typeof v === 'string' && v.length <= 40 && SLUG.test(v))) throw new Error(`ai.${key} must be a provider id or null`)
      ai[key] = v
    } else if (key === 'models' || key === 'textModels') {
      ai[key] = parseModels(v, key)
    } else {
      throw new Error(`Unknown setting: ai.${key}`)
    }
  }
  return ai
}

/** An empty model name clears the override, see mergeModels. */
function parseModels(value: unknown, field: string): Record<string, string> {
  const models: Record<string, string> = {}
  for (const [id, model] of entries(value, `ai.${field}`)) {
    if (!SLUG.test(id)) throw new Error(`ai.${field} must be keyed by provider id`)
    if (typeof model !== 'string' || model.length > 100 || (model && !/^[\w:-][\w.:-]*(\/[\w:-][\w.:-]*)*$/.test(model))) {
      throw new Error(`The ${id} model name is not valid`)
    }
    models[id] = model
  }
  return models
}

function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`Expected an object for ${what}`)
  return value as Record<string, unknown>
}

function entries(value: unknown, what: string): Array<[string, unknown]> {
  return Object.entries(record(value, what))
}

function onlyKnown(rest: Record<string, unknown>, what: string) {
  const [extra] = Object.keys(rest)
  if (extra) throw new Error(`Unknown field in ${what}: ${extra}`)
}

function flag(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${name} must be true or false`)
  return value
}
