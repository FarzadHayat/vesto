import { execFile } from 'node:child_process'
import { accessSync, constants, readdirSync, realpathSync, rmSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { delimiter, isAbsolute, join, resolve, sep } from 'node:path'
import type { VestoConfig } from '../config.ts'
import { AiError } from './provider.ts'
import type { ImageRequest, Provider } from './provider.ts'

type ImageCommand = NonNullable<VestoConfig['imageCommand']>

/**
 * Makes pictures with a program on this machine, set as `imageCommand` in config.json.
 *
 * The program starts directly, without a shell, so nothing in a prompt can run as a command. It gets the server's
 * whole environment unchanged, because such tools need PATH, HOME and often their own settings from there. That
 * includes any AI keys in the environment, so only set a program you trust.
 */
export function commandProvider(command: ImageCommand, dataDir: string, env: NodeJS.ProcessEnv): Provider {
  return {
    id: 'command',
    label: command.label,
    kind: 'command',
    keyEnv: null,
    keyUrl: null,
    keyHint: 'A program on the server, set in config.json.',
    imageModels: [],
    textModels: [],
    available: () => isInstalled(command.argv[0], env),
    async makeImage(req) {
      const work = join(dataDir, 'work')
      await mkdir(work, { recursive: true })
      const dir = await mkdtemp(join(work, 'image-'))
      try {
        return await runIn(dir, command, req, env)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    },
  }
}

/** A crash can leave a work folder behind, with the wearer's photo in it. */
export function clearStaleWork(dataDir: string) {
  const work = join(dataDir, 'work')
  try {
    for (const entry of readdirSync(work, { withFileTypes: true })) {
      if (entry.isDirectory() && /^image-\w{6}$/.test(entry.name)) rmSync(join(work, entry.name), { recursive: true, force: true })
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.error(`Could not clean up ${work}: ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function runIn(dir: string, command: ImageCommand, req: ImageRequest, env: NodeJS.ProcessEnv): Promise<Buffer> {
  const refs = join(dir, 'refs')
  const output = join(dir, 'output.png')
  await mkdir(refs)
  const files = req.images.map((image, i) => ({ name: image.name, path: join(refs, fileName(image.name, i)) }))
  await Promise.all(files.map((file, i) => writeFile(file.path, req.images[i].png)))

  const values: Record<string, string> = { prompt: withPaths(req.prompt, files), refs, output }
  const argv = command.argv.map((arg) => arg.replace(/\{(prompt|refs|output)\}/g, (_, name: string) => values[name]))
  const stdout = await run(command, argv, { cwd: dir, env, signal: req.signal })

  for (const path of [output, ...printedPaths(stdout, dir)]) {
    if (await isResult(path, refs)) return readFile(path)
  }
  throw new AiError('bad-response', `${command.label} finished without making a picture. Try again.`, true)
}

function run({ label, timeoutSeconds }: ImageCommand, argv: string[], opts: { cwd: string; env: NodeJS.ProcessEnv; signal?: AbortSignal }): Promise<string> {
  return new Promise((done, fail) => {
    const child = execFile(argv[0], argv.slice(1), {
      ...opts,
      timeout: timeoutSeconds * 1000,
      killSignal: 'SIGKILL',
      maxBuffer: 16 * 1024 * 1024,
    }, (err, stdout) => {
      if (!err) return done(stdout)
      if (opts.signal?.aborted) return fail(opts.signal.reason)
      // The error's own message repeats the whole command line, so only its code is used
      if (err.code === 'ENOENT' || err.code === 'EACCES') return fail(new AiError('bad-response', `${label} could not be started. Check imageCommand in config.json.`))
      if (err.killed && err.code == null) return fail(new AiError('busy', `${label} took too long and was stopped. Try again.`))
      fail(new AiError('bad-response', `${label} stopped with an error. Try again.`, true))
    })
    // Some programs wait for piped input to end before they begin
    child.stdin?.end()
  })
}

/** Numbered, and safe whatever the name holds. */
function fileName(name: string, index: number): string {
  const slug = name.replace(/\.png$/i, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return `${String(index + 1).padStart(2, '0')}${slug && `-${slug}`}.png`
}

/** The program reads the references from disk, so each file name in the prompt becomes its full path. */
function withPaths(prompt: string, files: Array<{ name: string; path: string }>): string {
  const byName = new Map(files.filter((f) => f.name).map((f) => [f.name, f.path]))
  const used = new Set<string>()
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const text = names.length === 0 ? prompt : prompt.replace(new RegExp(`(?<![\\w-])(?:${names.join('|')})(?![\\w-])`, 'g'), (name) => {
    const path = byName.get(name)!
    used.add(path)
    return path
  })
  const missing = files.filter((f) => !used.has(f.path))
  return missing.length === 0 ? text : `${text}\n\nReference images:\n${missing.map((f) => `${f.name}: ${f.path}`).join('\n')}`
}

/** Whole lines first, since a path can hold spaces, then anything in the text that looks like a path. */
function printedPaths(stdout: string, cwd: string): string[] {
  const lines = stdout.split('\n').map((line) => line.trim().replace(/^["'`]+|["'`]+$/g, '')).filter((line) => /\.(?:png|jpe?g|webp)$/i.test(line))
  const inText = stdout.match(/\/[^\s"'`]+\.(?:png|jpe?g|webp)/gi) ?? []
  return [...lines, ...inText].map((path) => resolve(cwd, path))
}

/** A program can also print the reference photos, which are not the result. */
async function isResult(path: string, refs: string): Promise<boolean> {
  try {
    const info = await stat(path)
    return info.isFile() && info.size > 0 && !realpathSync(path).startsWith(realpathSync(refs) + sep)
  } catch {
    return false
  }
}

function isInstalled(program: string, env: NodeJS.ProcessEnv): boolean {
  const places = isAbsolute(program) ? [program] : (env.PATH ?? '').split(delimiter).filter(Boolean).map((dir) => join(dir, program))
  return places.some((path) => {
    try {
      accessSync(path, constants.X_OK)
      return true
    } catch {
      return false
    }
  })
}
