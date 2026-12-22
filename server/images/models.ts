import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, mkdirSync, statSync } from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import { homedir, totalmem } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export interface CutoutModel {
  url: string
  bytes: number
  sha256: string
  licence: 'MIT' | 'Apache-2.0'
  /** Where the weights and their licence were published. */
  source: string
  /** Side of the square picture the network reads. */
  inputSize: number
  mean: [number, number, number]
  std: [number, number, number]
  /** Whether the raw scores still need squashing to 0..1. */
  sigmoid: boolean
  /** Memory one photo needs at its peak, measured, in GB. */
  memoryGb: number
}

const RELEASE = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0'
const IMAGENET = { mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225] } satisfies Pick<CutoutModel, 'mean' | 'std'>

/** Every file is a rembg release asset; each checksum was taken from a file that also matched the md5 rembg publishes. */
export const CUTOUT_MODELS: Record<string, CutoutModel> = {
  'birefnet-general-lite': {
    url: `${RELEASE}/BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx`,
    bytes: 224005088,
    sha256: '5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333',
    licence: 'MIT',
    source: 'https://github.com/ZhengPeng7/BiRefNet',
    inputSize: 1024,
    ...IMAGENET,
    sigmoid: true,
    memoryGb: 7,
  },
  'birefnet-general': {
    url: `${RELEASE}/BiRefNet-general-epoch_244.onnx`,
    bytes: 972666916,
    sha256: '58f621f00f5d756097615970a88a791584600dcf7c45b18a0a6267535a1ebd3c',
    licence: 'MIT',
    source: 'https://github.com/ZhengPeng7/BiRefNet',
    inputSize: 1024,
    ...IMAGENET,
    sigmoid: true,
    memoryGb: 8,
  },
  'isnet-general-use': {
    url: `${RELEASE}/isnet-general-use.onnx`,
    bytes: 178648008,
    sha256: '60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a',
    licence: 'Apache-2.0',
    source: 'https://github.com/xuebinqin/DIS',
    inputSize: 1024,
    mean: [0.5, 0.5, 0.5],
    std: [1, 1, 1],
    sigmoid: false,
    memoryGb: 1.5,
  },
  u2net: {
    url: `${RELEASE}/u2net.onnx`,
    bytes: 175997641,
    sha256: '8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491',
    licence: 'Apache-2.0',
    source: 'https://github.com/xuebinqin/U-2-Net',
    inputSize: 320,
    ...IMAGENET,
    sigmoid: false,
    memoryGb: 1,
  },
}

/**
 * Measured on 14 phone photos of clothes and one of a person, against birefnet-general cutouts made with rembg.
 * Median overlap, seconds per photo on 16 threads, peak memory:
 *   birefnet-general       0.997   20 s   8.2 GB   closest, nothing lost
 *   birefnet-general-lite  0.996   12 s   7.2 GB   crisp edges, lost thin hooks and once kept a picture on the wall
 *   isnet-general-use      0.994    2 s   1.4 GB   crisp edges, but erased one grey shirt and left holes in another
 *   u2net                  0.988    1 s   1.1 GB   softer edges, lost thin hooks, kept every garment whole
 * So: the lite model where it fits next to everything else, and u2net on small servers, where running out of memory
 * could take other programs down too.
 */
export function defaultCutoutModel(memoryBytes: number): string {
  return memoryBytes >= 12e9 ? 'birefnet-general-lite' : 'u2net'
}

/** A container's own limit counts, not the size of the computer it runs on. No limit reads as zero or as an absurdly large number. */
const usableMemory = (): number => Math.min(totalmem(), process.constrainedMemory() || Infinity)

export const DEFAULT_CUTOUT_MODEL = defaultCutoutModel(usableMemory())

/** The model could not be fetched or run. The message is meant for the person using the app. */
export class CutoutModelError extends Error {}

export interface ModelStatus {
  ready: boolean
  downloading: boolean
  percent: number | null
  sizeMb: number
}

export interface ModelStore {
  /** The model file, downloaded first if needed. Calls made meanwhile share one download. */
  ensure(): Promise<string>
  status(): ModelStatus
  close(): void
}

/** VESTO_MODELS points at a folder of models to share, such as one rembg already filled. */
export function modelsDir(dataDir: string, env: NodeJS.ProcessEnv = process.env): string {
  const override = env.VESTO_MODELS?.trim()
  return override ? override.replace(/^~(?=\/|$)/, homedir()) : join(dataDir, 'models')
}

const fileSize = (path: string): number => statSync(path, { throwIfNoEntry: false })?.size ?? 0

export function createModelStore(opts: {
  dir: string
  name: string
  model: Pick<CutoutModel, 'url' | 'bytes' | 'sha256'>
  /** Give up on a connection that has gone quiet for this long. */
  stallMs?: number
}): ModelStore {
  const { dir, name, model, stallMs = 60_000 } = opts
  const target = join(dir, `${name}.onnx`)
  const part = `${target}.part`
  const places = [target, join(dir, name, `${name}.onnx`)]
  const stop = new AbortController()
  let inflight: Promise<string> | null = null
  let received = 0

  const installed = (): string | undefined => places.find((path) => fileSize(path) === model.bytes)

  async function fetchFile(): Promise<void> {
    const have = fileSize(part)
    const hash = createHash('sha256')
    const stall = new AbortController()
    let timer = setTimeout(() => stall.abort(), stallMs)
    const progress = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        clearTimeout(timer)
        timer = setTimeout(() => stall.abort(), stallMs)
        hash.update(chunk)
        received += chunk.length
        done(received > model.bytes ? new Error('More data than expected') : null, chunk)
      },
    })
    try {
      received = 0
      const signal = AbortSignal.any([stop.signal, stall.signal])
      const complete = have === model.bytes
      const res = complete ? null : await fetch(model.url, { signal, headers: have ? { Range: `bytes=${have}-` } : {} })
      if (res && !res.ok) {
        // 416: what is on disk does not fit the file any more, so the next try starts over
        if (res.status === 416) await rm(part, { force: true })
        throw new Error(`The download server answered ${res.status}`)
      }
      const resuming = complete || res?.status === 206
      if (resuming) {
        for await (const chunk of createReadStream(part)) hash.update(chunk as Buffer)
        received = have
      }
      if (res?.body) {
        await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), progress, createWriteStream(part, { flags: resuming ? 'a' : 'w' }), { signal })
      }
    } finally {
      clearTimeout(timer)
    }
    if (received < model.bytes) throw new Error('The connection closed early')
    if (hash.digest('hex') !== model.sha256) {
      await rm(part, { force: true })
      throw new Error('The file arrived damaged')
    }
    await rename(part, target)
  }

  async function download(): Promise<string> {
    mkdirSync(dirname(target), { recursive: true })
    const attempts = 3
    for (let attempt = 1; ; attempt++) {
      try {
        await fetchFile()
        return target
      } catch (err) {
        if (stop.signal.aborted) throw new CutoutModelError('Vesto is shutting down.')
        if ((err as NodeJS.ErrnoException).code === 'ENOSPC') {
          throw new CutoutModelError(`Not enough disk space for the cutout model (${sizeMb} MB). Free some space and try again.`)
        }
        if (attempt === attempts) {
          throw new CutoutModelError(
            `Could not download the cutout model (${sizeMb} MB). Check the internet connection and try again; it continues where it stopped.`,
            { cause: err },
          )
        }
      }
    }
  }

  const sizeMb = Math.round(model.bytes / 1e6)
  return {
    async ensure() {
      const found = installed()
      if (found) return found
      inflight ??= download().finally(() => {
        inflight = null
      })
      return inflight
    },
    status() {
      const downloading = inflight !== null
      return {
        ready: !downloading && installed() !== undefined,
        downloading,
        percent: downloading ? Math.min(100, Math.floor((received / model.bytes) * 100)) : null,
        sizeMb,
      }
    },
    close: () => stop.abort(),
  }
}

export function requireModel(name: string): CutoutModel {
  if (!Object.hasOwn(CUTOUT_MODELS, name)) {
    throw new CutoutModelError(`Unknown cutout model "${name}". Choose one of: ${Object.keys(CUTOUT_MODELS).join(', ')}.`)
  }
  return CUTOUT_MODELS[name]
}
