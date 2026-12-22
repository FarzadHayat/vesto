import sharp from 'sharp'
import type { AiSettings, AiStatus, OccasionDef } from '../../shared/types.ts'
import type { VestoConfig } from '../config.ts'
import { clearStaleWork, commandProvider } from './command.ts'
import { describeRequest, parseDescription } from './describe.ts'
import type { GarmentDescription } from './describe.ts'
import { gemini } from './gemini.ts'
import { KeyStore } from './keys.ts'
import { openai } from './openai.ts'
import { AiError } from './provider.ts'
import type { Answer, Call, ImageRequest, Provider } from './provider.ts'

export { AiError } from './provider.ts'
export type { AiErrorKind, ImageRequest } from './provider.ts'
export type { GarmentDescription } from './describe.ts'

export interface Ai {
  status(): AiStatus
  /** Checks the key with a free call, then saves it. */
  saveKey(id: string, key: string): Promise<void>
  removeKey(id: string): void
  imageReady(): boolean
  describeReady(): boolean
  makeImage(req: ImageRequest): Promise<Answer<Buffer>>
  describeGarment(photo: Buffer, occasions: OccasionDef[]): Promise<Answer<GarmentDescription>>
}

interface AiOptions {
  dataDir: string
  config: VestoConfig
  getSettings: () => AiSettings
  env?: NodeJS.ProcessEnv
  fetch?: typeof fetch
}

export function createAi({ dataDir, config, getSettings, env = process.env, fetch = globalThis.fetch }: AiOptions): Ai {
  clearStaleWork(dataDir)
  const keys = new KeyStore(dataDir)
  const providers: Provider[] = [
    gemini,
    openai,
    ...(config.imageCommand ? [commandProvider(config.imageCommand, dataDir, env)] : []),
  ]

  const envKey = (p: Provider) => (p.keyEnv && env[p.keyEnv]?.trim()) || null
  const keyOf = (p: Provider) => envKey(p) ?? keys.get(p.id)
  const isReady = (p: Provider) => p.available() && (p.keyEnv === null || keyOf(p) !== null)

  function withKey(id: string): Provider {
    const provider = providers.find((p) => p.id === id && p.keyEnv !== null)
    if (!provider) throw new AiError('key', 'There is no such AI service to set a key for.')
    return provider
  }

  /** The chosen provider, then the fallback. Photos go nowhere else once there is a choice. Without one: the only one ready. */
  function candidates(able: (p: Provider) => boolean): Provider[] {
    const { provider, fallback } = getSettings()
    const ready = providers.filter(isReady)
    const chosen = provider || fallback ? [provider, fallback].flatMap((id) => ready.find((p) => p.id === id) ?? []) : ready.length === 1 ? ready : []
    return [...new Set(chosen)].filter(able)
  }

  /** Set when the chosen provider could have done the job but has no key, or its program is gone. */
  function skipped(able: (p: Provider) => boolean, used: Provider): string | null {
    const choice = providers.find((p) => p.id === getSettings().provider)
    return choice && choice !== used && able(choice) ? `${choice.label} is not ready, so ${used.label} was used instead.` : null
  }

  /** Moves on to the fallback only after a failure. If both fail, the user hears about both. */
  async function attempt<T>(able: (p: Provider) => boolean, signal: AbortSignal | undefined, use: (p: Provider) => Promise<T>): Promise<Answer<T>> {
    const [first, second] = candidates(able)
    if (!first) throw new AiError('key', 'No AI service is ready. Choose one and add its key in the settings.')
    try {
      return { value: await use(first), notice: skipped(able, first) }
    } catch (err) {
      if (signal?.aborted || !(err instanceof AiError) || !second) throw err
      console.warn(`${first.label} failed (${err.kind}), trying ${second.label}`)
      try {
        return { value: await use(second), notice: `${first.label} did not work, so ${second.label} was used instead.` }
      } catch (next) {
        if (signal?.aborted || !(next instanceof AiError)) throw next
        throw new AiError(err.kind, `${err.message} ${next.message}`, err.retryable || next.retryable)
      }
    }
  }

  function call(p: Provider, models: string[], overrides: Record<string, string>, signal?: AbortSignal): Call {
    return { key: keyOf(p) ?? '', model: overrides[p.id] || models[0], fetch, signal }
  }

  const makesImages = () => true
  const describes = (p: Provider) => p.describe !== undefined

  return {
    status: () => ({
      providers: providers.map((p) => ({
        id: p.id,
        label: p.label,
        kind: p.kind,
        ready: isReady(p),
        keySource: envKey(p) ? 'env' : p.keyEnv && keys.get(p.id) ? 'saved' : null,
        keyUrl: p.keyUrl,
        keyHint: p.keyHint,
        imageModels: [...p.imageModels],
        textModels: [...p.textModels],
        canDescribe: describes(p),
      })),
    }),

    async saveKey(id, input) {
      const provider = withKey(id)
      const key = input.trim()
      if (!/^[\x21-\x7e]{8,512}$/.test(key)) throw new AiError('key', 'That does not look like a key. Copy the whole key and paste it again.')
      await provider.checkKey?.({ key, fetch })
      keys.set(id, key)
    },

    removeKey: (id) => keys.remove(withKey(id).id),
    imageReady: () => candidates(makesImages).length > 0,
    describeReady: () => candidates(describes).length > 0,

    makeImage: (req) => attempt(makesImages, req.signal, async (p) => {
      const picture = await p.makeImage(req, call(p, p.imageModels, getSettings().models, req.signal))
      await assertPicture(picture, p.label)
      return picture
    }),

    async describeGarment(photo, occasions) {
      if (candidates(describes).length === 0) throw new AiError('key', 'No AI service that can read photos is ready. Add a key in the settings.')
      const req = await describeRequest(photo, occasions)
      return attempt(describes, undefined, async (p) => {
        const reply = await p.describe!(req, call(p, p.textModels, getSettings().textModels))
        return parseDescription(reply, occasions)
      })
    },
  }
}

/** A provider's word that this is a picture is not enough: a broken one should count as a failure here, not later. */
async function assertPicture(data: Buffer, label: string) {
  try {
    await sharp(data).stats()
  } catch {
    throw new AiError('bad-response', `${label} sent back a picture that could not be opened. Try again.`, true)
  }
}
