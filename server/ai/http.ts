import { AiError } from './provider.ts'
import type { Call, ImageRequest } from './provider.ts'

/** Large pictures can take several minutes: https://aistudio.google.com/docs/image-generation#limitations */
export const IMAGE_TIMEOUT = 300_000
export const TEXT_TIMEOUT = 90_000
export const CHECK_TIMEOUT = 15_000

export interface Service {
  label: string
  /** Error codes that mean the service will not make this content. */
  refused: ReadonlySet<string>
  /** Error codes that mean waiting a moment will not help: credit or a daily limit ran out. */
  spent: ReadonlySet<string>
}

interface HttpCall extends Pick<Call, 'fetch' | 'signal'> {
  headers: Record<string, string>
  body?: object
  model?: string
  timeout: number
}

/** Calls a JSON API. Every failure becomes an AiError, except a cancel by the caller, which is passed on as it is. */
export async function callJson(service: Service, url: string, call: HttpCall): Promise<unknown> {
  const deadline = AbortSignal.timeout(call.timeout)
  try {
    const res = await call.fetch(url, {
      method: call.body ? 'POST' : 'GET',
      headers: call.body ? { ...call.headers, 'Content-Type': 'application/json' } : call.headers,
      body: call.body && JSON.stringify(call.body),
      // A redirect could carry the key to another host
      redirect: 'error',
      signal: call.signal ? AbortSignal.any([call.signal, deadline]) : deadline,
    })
    if (res.ok) return await readJson(res, service)
    throw httpError(service, res.status, errorCodes(await res.json().catch(() => null)), call.model)
  } catch (err) {
    if (err instanceof AiError) throw err
    call.signal?.throwIfAborted()
    // The original error can quote a header, so it is dropped here
    if (deadline.aborted) throw new AiError('busy', `${service.label} took too long to answer. Try again in a moment.`)
    throw new AiError('busy', `${service.label} could not be reached. Check the internet connection and try again.`)
  }
}

async function readJson(res: Response, service: Service): Promise<unknown> {
  try {
    return await res.json()
  } catch (err) {
    if (err instanceof SyntaxError) throw unreadable(service)
    throw err
  }
}

function httpError(service: Service, status: number, codes: string[], model: string | undefined): AiError {
  const { label } = service
  if (codes.some((c) => service.refused.has(c))) return refused(service)
  if (status === 401 || codes.includes('API_KEY_INVALID')) {
    return new AiError('key', `${label} did not accept the key. Check it, or make a new one.`)
  }
  if (status === 402 || codes.some((c) => service.spent.has(c))) {
    return new AiError('quota', `The ${label} account has no credit left or reached its limit. Check its billing page.`)
  }
  if (status === 403) {
    return new AiError('key', `${label} does not allow this key to do that. Check the key's permissions and the account's billing.`)
  }
  if (status === 404) {
    return new AiError('bad-response', `${label} does not offer ${model ? `the model ${model}` : 'this'} to your account. Choose another model.`)
  }
  if (status === 429) return new AiError('busy', `${label} is getting too many requests. Wait a minute and try again.`)
  if (status === 408 || status === 409 || status >= 500) return new AiError('busy', `${label} is busy right now. Try again in a moment.`)
  if (status === 413) return new AiError('bad-response', `The photos are too large for ${label}. Use fewer pieces.`)
  return new AiError('bad-response', `${label} could not handle the request. Try another model.`)
}

/** Both the current and the older Google error shape, which can arrive wrapped in a list, and the OpenAI one. */
function errorCodes(body: unknown): string[] {
  const error = field(Array.isArray(body) ? body[0] : body, 'error')
  const details = field(error, 'details')
  const reasons = Array.isArray(details) ? details.map((d) => field(d, 'reason')) : []
  return [field(error, 'code'), field(error, 'type'), ...reasons].filter((c) => typeof c === 'string')
}

/** For a reply that arrived with status 200 but reports an error inside. */
export function throwIfFailed(service: Service, body: unknown) {
  const codes = errorCodes(body)
  if (codes.some((c) => service.refused.has(c))) throw refused(service)
  if (codes.length > 0) throw unreadable(service)
}

export function refused(service: Service): AiError {
  return new AiError('refused', `${service.label} declined to do this because of its content rules. Try other pieces or another photo.`)
}

export function unreadable(service: Service): AiError {
  return new AiError('bad-response', `${service.label} sent back something Vesto could not use. Try again.`, true)
}

/** Reads one field of untrusted JSON. */
export function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined
}

export function items(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** Attached pictures carry no file name, so the prompt says which is which. */
export function promptWithNames(req: ImageRequest): string {
  if (req.images.length === 0) return req.prompt
  const names = req.images.map((image, i) => `${i + 1}. ${image.name}`)
  return `${req.prompt}\n\nThe reference images are attached in this order:\n${names.join('\n')}`
}

export function limitImages(service: Service, req: ImageRequest, max: number) {
  if (req.images.length > max) {
    throw new AiError('bad-response', `${service.label} takes at most ${max} photos at once. Use fewer pieces.`)
  }
}
