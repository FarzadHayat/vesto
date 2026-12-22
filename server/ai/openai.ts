import type { Provider } from './provider.ts'
import { CHECK_TIMEOUT, IMAGE_TIMEOUT, TEXT_TIMEOUT, callJson, field, items, limitImages, promptWithNames, refused, throwIfFailed, unreadable } from './http.ts'
import type { Service } from './http.ts'

// Read on 2026-12-22. Shutdown dates: https://developers.openai.com/api/docs/deprecations
// https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst (fine detail) and gpt-image-2.6-flare (quick)
const IMAGE_MODELS = ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare']
// https://developers.openai.com/api/docs/models
const TEXT_MODELS = ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol']

const API = 'https://api.openai.com/v1'
const MAX_IMAGES = 16

// https://developers.openai.com/api/docs/guides/error-codes
const SERVICE: Service = {
  label: 'OpenAI',
  refused: new Set(['moderation_blocked']),
  spent: new Set([
    'insufficient_quota', 'credit_balance_exhausted', 'organization_spend_limit_exceeded', 'project_spend_limit_exceeded',
    'api_key_spend_limit_exceeded', 'organization_usage_limit_exceeded',
  ]),
}

const bearer = (key: string) => ({ Authorization: `Bearer ${key}` })
const dataUrl = (mimeType: string, data: Buffer) => `data:${mimeType};base64,${data.toString('base64')}`

export const openai: Provider = {
  id: 'openai',
  label: SERVICE.label,
  kind: 'key',
  keyEnv: 'OPENAI_API_KEY',
  keyUrl: 'https://platform.openai.com/settings/organization/api-keys',
  keyHint: 'You pay OpenAI for each use, and the account needs credit. A ChatGPT plan does not include this.',
  imageModels: IMAGE_MODELS,
  textModels: TEXT_MODELS,
  available: () => true,

  // https://developers.openai.com/api/reference/resources/models/methods/list
  async checkKey({ key, fetch, signal }) {
    await callJson(SERVICE, `${API}/models?limit=1`, { fetch, signal, headers: bearer(key), timeout: CHECK_TIMEOUT })
  },

  // https://developers.openai.com/api/reference/resources/images/methods/edit
  async makeImage(req, call) {
    limitImages(SERVICE, req, MAX_IMAGES)
    const reply = await callJson(SERVICE, `${API}/images/edits`, {
      ...call,
      headers: bearer(call.key),
      body: {
        model: call.model,
        prompt: promptWithNames(req),
        images: req.images.map((i) => ({ image_url: dataUrl('image/png', i.png) })),
        size: '1200x1600',
        output_format: 'png',
        // OpenAI keeps edits unless told not to, and these are photos of a person
        store: false,
      },
      timeout: IMAGE_TIMEOUT,
    })
    throwIfFailed(SERVICE, reply)
    const data = field(items(field(reply, 'data'))[0], 'b64_json')
    if (typeof data !== 'string' || !data) throw unreadable(SERVICE)
    return Buffer.from(data, 'base64')
  },

  // https://developers.openai.com/api/docs/guides/structured-outputs and https://developers.openai.com/api/docs/guides/images-vision
  async describe(req, call) {
    const reply = await callJson(SERVICE, `${API}/responses`, {
      ...call,
      headers: bearer(call.key),
      body: {
        model: call.model,
        store: false,
        input: [{
          role: 'user',
          content: [
            { type: 'input_text', text: req.prompt },
            { type: 'input_image', image_url: dataUrl('image/jpeg', req.jpeg) },
          ],
        }],
        text: { format: { type: 'json_schema', name: 'garment', strict: true, schema: req.schema } },
      },
      timeout: TEXT_TIMEOUT,
    })
    throwIfFailed(SERVICE, reply)
    const content = items(field(reply, 'output'))
      .filter((item) => field(item, 'type') === 'message')
      .flatMap((item) => items(field(item, 'content')))
    if (content.some((part) => field(part, 'type') === 'refusal')) throw refused(SERVICE)
    const text = content.map((part) => field(part, 'text')).filter((t) => typeof t === 'string').join('')
    if (!text) throw unreadable(SERVICE)
    return text
  },
}
