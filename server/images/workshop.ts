import { fork } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { UnreadableImageError } from './errors.ts'
import type { Job, JobResults, Reply } from './worker.ts'

const WORKER = fileURLToPath(new URL('./worker.ts', import.meta.url))
/** A large model on a small computer needs minutes; past this it is stuck. */
const JOB_LIMIT_MS = 10 * 60_000

/** The workshop stopped before it answered. */
export class WorkshopStopped extends Error {
  readonly killed: boolean
  constructor(message: string, killed: boolean) {
    super(message)
    this.killed = killed
  }
}

export interface Workshop {
  /** Jobs wait their turn: one photo at a time. */
  run<K extends keyof JobResults>(job: Extract<Job, { kind: K }> | (Job & { kind: K })): Promise<JobResults[K]>
  close(): void
}

/** Starts the worker process when there is work and ends it after `idleMs` without any, which frees the model's memory. */
export function createWorkshop({ idleMs = 120_000 }: { idleMs?: number } = {}): Workshop {
  let child: ChildProcess | null = null
  let idle: NodeJS.Timeout | undefined
  let queue: Promise<unknown> = Promise.resolve()
  let closed = false

  function stop(): void {
    clearTimeout(idle)
    child?.kill('SIGKILL')
    child = null
  }

  function start(): ChildProcess {
    // Only what a program needs to start: the server's own environment can hold AI keys
    const { PATH, HOME, SystemRoot, TMPDIR } = process.env
    const started = fork(WORKER, {
      execArgv: ['--disable-warning=ExperimentalWarning'],
      serialization: 'advanced',
      // ONNX Runtime reports usage to Microsoft unless told not to
      env: { PATH, HOME, SystemRoot, TMPDIR, ORT_DISABLE_TELEMETRY: '1' },
    })
    started.on('error', () => {})
    started.once('exit', () => {
      if (child === started) child = null
    })
    return started
  }

  function perform(job: Job): Promise<JobResults[keyof JobResults]> {
    if (closed) return Promise.reject(new WorkshopStopped('Vesto is shutting down.', false))
    clearTimeout(idle)
    child ??= start()
    const worker = child
    worker.ref()
    worker.channel?.ref()
    return new Promise<JobResults[keyof JobResults]>((resolve, reject) => {
      const limit = setTimeout(() => {
        stop()
        reject(new WorkshopStopped('This photo took too long to process.', false))
      }, JOB_LIMIT_MS)
      const settle = () => {
        clearTimeout(limit)
        worker.off('message', onReply)
        worker.off('exit', onExit)
      }
      const onReply = (reply: Reply) => {
        settle()
        if ('result' in reply) return resolve(reply.result)
        reject(reply.unreadable ? new UnreadableImageError(reply.error) : new Error(reply.error))
      }
      const onExit = (_code: number | null, signal: NodeJS.Signals | null) => {
        settle()
        reject(closed ? new WorkshopStopped('Vesto is shutting down.', false) : new WorkshopStopped('Photo processing stopped. Try again.', signal !== null))
      }
      worker.on('message', onReply)
      worker.on('exit', onExit)
      worker.send(job, (err) => {
        if (!err) return
        settle()
        console.error(`Photo worker: ${err.message}`)
        reject(new WorkshopStopped('Photo processing stopped. Try again.', false))
      })
    }).finally(() => {
      // An idle worker must not keep a finished program alive
      worker.unref()
      worker.channel?.unref()
      idle = setTimeout(stop, idleMs)
      idle.unref()
    })
  }

  return {
    run<K extends keyof JobResults>(job: Job & { kind: K }) {
      const result = queue.then(() => perform(job))
      queue = result.catch(() => {})
      return result as Promise<JobResults[K]>
    },
    close() {
      closed = true
      stop()
    },
  }
}
