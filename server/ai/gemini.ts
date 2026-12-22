import { AiError } from './provider.ts'
import type { Call, Provider } from './provider.ts'
import { CHECK_TIMEOUT, IMAGE_TIMEOUT, TEXT_TIMEOUT, callJson, field, items, limitImages, promptWithNames, refused, throwIfFailed, unreadable } from './http.ts'
import type { Service } from './http.ts'

// Read on 2026-12-22. Shutdown dates: https://aistudio.google.com/docs/deprecations
// https://aistudio.google.com/docs/image-generation#model-selection
const IMAGE_MODELS = ['gemini-nano-banana-3', 'gemini-nano-banana-2.1', 'gemini-3-pro-image']
// https://aistudio.google.com/docs/choosing-a-model (Flash-Lite is the one for structured extraction, and has a free tier)
const TEXT_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium', 'gemini-4-neon']

const API = 'https://generativelanguage.googleapis.com/v1beta'
const MAX_IMAGES = 14

// https://aistudio.google.com/docs/api-errors
const SERVICE: Service = {
  label: 'Google Gemini',
  refused: new Set([
    'safety', 'recitation', 'language', 'prohibited_content', 'spii', 'blocklist', 'content_blocked',
    'image_safety', 'image_prohibited_content', 'image_recitation', 'image_other',
  ]),
  spent: new Set(['quota_exceeded', 'payment_required', 'failed_precondition']),
}

/** https://aistudio.google.com/docs/interactions-overview */
async function interact(call: Call, timeout: number, body: object): Promise<unknown[]> {
  const reply = await callJson(SERVICE, `${API}/interactions`, {
    ...call,
    headers: { 'x-goog-api-key': call.key, 'Api-Revision': '2026-05-20' },
    // Google keeps every request unless told not to, and these are photos of a person
    body: { model: call.model, store: false, ...body },
    timeout,
  })
  throwIfFailed(SERVICE, reply)
  return items(field(reply, 'steps'))
    .filter((step) => field(step, 'type') === 'model_output')
    .flatMap((step) => items(field(step, 'content')))
}

const image = (mimeType: string, data: Buffer) => ({ type: 'image', mime_type: mimeType, data: data.toString('base64') })

export const gemini: Provider = {
  id: 'gemini',
  label: SERVICE.label,
  kind: 'key',
  keyEnv: 'GEMINI_API_KEY',
  keyUrl: 'https://aistudio.google.com/apikey',
  keyHint: 'Filling in clothing details works on the free tier, where Google may use what you send. Making pictures needs billing.',
  imageModels: IMAGE_MODELS,
  textModels: TEXT_MODELS,
  available: () => true,

  // https://aistudio.google.com/api-reference/models
  async checkKey({ key, fetch, signal }) {
    try {
      await callJson(SERVICE, `${API}/models?pageSize=1`, { fetch, signal, headers: { 'x-goog-api-key': key }, timeout: CHECK_TIMEOUT })
    } catch (err) {
      // Nothing in this request can be wrong except the key
      if (err instanceof AiError && err.kind === 'bad-response') throw new AiError('key', `${SERVICE.label} did not accept the key. Check it, or make a new one.`)
      throw err
    }
  },

  // https://aistudio.google.com/docs/image-generation#use-14-images
  async makeImage(req, call) {
    limitImages(SERVICE, req, MAX_IMAGES)
    const content = await interact(call, IMAGE_TIMEOUT, {
      input: [{ type: 'text', text: promptWithNames(req) }, ...req.images.map((i) => image('image/png', i.png))],
      response_format: { type: 'image', mime_type: 'image/png', aspect_ratio: '3:4', image_size: '2K' },
    })
    const data = field(content.find((part) => field(part, 'type') === 'image'), 'data')
    if (typeof data === 'string' && data) return Buffer.from(data, 'base64')
    // It answered in words instead, which is how it turns a request down
    throw content.length > 0 ? refused(SERVICE) : unreadable(SERVICE)
  },

  // https://aistudio.google.com/docs/structured-output
  async describe(req, call) {
    const content = await interact(call, TEXT_TIMEOUT, {
      input: [{ type: 'text', text: req.prompt }, image('image/jpeg', req.jpeg)],
      response_format: { type: 'text', mime_type: 'application/json', schema: req.schema },
    })
    const text = content.map((part) => field(part, 'text')).filter((t) => typeof t === 'string').join('')
    if (!text) throw unreadable(SERVICE)
    return text
  },
}
