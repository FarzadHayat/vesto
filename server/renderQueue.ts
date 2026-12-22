import type { OutfitItemRef, RenderJob, RenderNotice } from '../shared/types.ts'
import { AiError } from './ai/index.ts'
import type { MadePhoto } from './render.ts'

interface Entry {
  id: string
  name: string
  items: OutfitItemRef[]
  status: RenderJob['status']
  startedAt: number
  message: string | null
  /** Makes the photo. Throws when that fails. */
  run: () => Promise<MadePhoto>
  /** Settles with the job. Null when it was taken out of the queue. */
  result: PromiseWithResolvers<MadePhoto | null>
}

const KEPT_NOTICES = 20
const FAILED = 'The photo could not be made. Try again in a few minutes.'

/** A busy service needs a moment. The spread keeps two photos from coming back at the same time. */
const catchBreath = () => new Promise<void>((resolve) => setTimeout(resolve, 5_000 + Math.random() * 15_000))

/**
 * Photos take about a minute each, so they are made here in the background and the page only checks in.
 * A finished job leaves the queue (its photo is then on the outfit); a failed one stays until retried or dismissed.
 */
export class RenderQueue {
  private entries = new Map<string, Entry>()
  private concurrency: number
  private attempts: number
  private pause: () => Promise<void>
  private told = new Map<string, string>()

  constructor({ concurrency = 2, attempts = 2, pause = catchBreath } = {}) {
    this.concurrency = concurrency
    this.attempts = attempts
    this.pause = pause
  }

  get busy(): boolean {
    return [...this.entries.values()].some((e) => e.status !== 'failed')
  }

  add(id: string, name: string, items: OutfitItemRef[], run: Entry['run']): RenderJob {
    let entry = this.entries.get(id)
    if (!entry || entry.status === 'failed') {
      entry = { id, name, items, run, status: 'waiting', startedAt: 0, message: null, result: Promise.withResolvers() }
      // Mostly nobody waits for it, and a failure is on the job itself
      entry.result.promise.catch(() => {})
      this.told.delete(id)
      this.entries.delete(id)
      this.entries.set(id, entry)
      this.advance()
    }
    return this.describe(entry)
  }

  list(): RenderJob[] {
    return [...this.entries.values()].map((e) => this.describe(e))
  }

  /** Waits for a job that was just added. Throws what the last attempt threw. */
  async finished(id: string): Promise<MadePhoto | null> {
    return this.entries.get(id)?.result.promise ?? null
  }

  /** What there is to know about photos that were finished lately, such as that another service made them. */
  notices(): RenderNotice[] {
    return [...this.told].map(([id, message]) => ({ id, message }))
  }

  /** Drops a waiting or failed job. One that is already being made runs to the end. */
  remove(id: string): boolean {
    const entry = this.entries.get(id)
    if (!entry || entry.status === 'rendering') return false
    entry.result.resolve(null)
    return this.entries.delete(id)
  }

  private describe({ id, name, items, status, startedAt, message }: Entry): RenderJob {
    const elapsedSeconds = status === 'rendering' ? Math.round((Date.now() - startedAt) / 1000) : 0
    return { id, name, items, status, elapsedSeconds, message }
  }

  private tell(id: string, message: string) {
    this.told.set(id, message)
    for (const old of [...this.told.keys()].slice(0, -KEPT_NOTICES)) this.told.delete(old)
  }

  private advance() {
    const all = [...this.entries.values()]
    const free = this.concurrency - all.filter((e) => e.status === 'rendering').length
    for (const entry of all.filter((e) => e.status === 'waiting').slice(0, Math.max(0, free))) void this.work(entry)
  }

  private async work(entry: Entry) {
    entry.status = 'rendering'
    entry.startedAt = Date.now()
    let failure: unknown
    for (let attempt = 1; attempt <= this.attempts; attempt++) {
      try {
        const made = await entry.run()
        if (made.notice) this.tell(made.outfit.id, made.notice)
        this.entries.delete(entry.id)
        entry.result.resolve(made)
        return this.advance()
      } catch (err) {
        entry.message = err instanceof AiError ? err.message : FAILED
        console.error(`Photo ${entry.id} failed: ${err instanceof Error ? err.message : String(err)}`)
        failure = err
        if (err instanceof AiError && !err.retryable) break
        if (attempt < this.attempts) await this.pause()
      }
    }
    entry.status = 'failed'
    entry.result.reject(failure)
    this.advance()
  }
}
