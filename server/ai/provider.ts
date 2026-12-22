export interface ImageRequest {
  prompt: string
  images: Array<{ name: string; png: Buffer }>
  signal?: AbortSignal
}

export interface DescribeRequest {
  prompt: string
  jpeg: Buffer
  schema: object
}

/** Everything a provider needs for one call. The key travels here so that no provider reads the environment itself. */
export interface Call {
  key: string
  model: string
  fetch: typeof fetch
  signal?: AbortSignal
}

/** One way to reach a model. To add one, write a file that exports this and add it to the list in index.ts. */
export interface Provider {
  id: string
  label: string
  kind: 'key' | 'command'
  /** Environment variable that holds the key. Null when the provider needs no key. */
  keyEnv: string | null
  keyUrl: string | null
  keyHint: string
  /** The first one is the default. */
  imageModels: string[]
  textModels: string[]
  /** Can it run at all, apart from its key. */
  available(): boolean
  /** A free call that throws an AiError when the key does not work. */
  checkKey?(call: Omit<Call, 'model'>): Promise<void>
  makeImage(req: ImageRequest, call: Call): Promise<Buffer>
  /** The model's reply as text. It is untrusted, see describe.ts. */
  describe?(req: DescribeRequest, call: Call): Promise<string>
}

/** What came back, and what the user should know about how: null when the chosen service did it. */
export interface Answer<T> {
  value: T
  notice: string | null
}

export type AiErrorKind = 'key' | 'quota' | 'refused' | 'busy' | 'bad-response'

/** The message is shown to the user, so it never holds a key or anything a service or program replied. */
export class AiError extends Error {
  kind: AiErrorKind
  retryable: boolean

  constructor(kind: AiErrorKind, message: string, retryable = kind === 'busy') {
    super(message)
    this.name = 'AiError'
    this.kind = kind
    this.retryable = retryable
  }
}
