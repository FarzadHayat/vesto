import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DEFAULT_CUTOUT_MODEL } from './images/models.ts'

/** Server-level options from the hand-edited `config.json` in the data folder. The API never writes them. */
export interface VestoConfig {
  /** Extra host names the server answers to, beyond localhost and IP addresses. */
  allowedHosts: string[]
  /** Hosts behind a login proxy: requests must carry this header with this value. */
  access: Array<{ host: string; header: string; value: string }>
  inboxDir: string
  /** A key of the cutout model table. */
  cutoutModel: string
  /** A local program that makes pictures. Argument array, no shell. */
  imageCommand: { label: string; argv: string[]; timeoutSeconds: number } | null
}

const DEFAULT_TIMEOUT_SECONDS = 240

/** A missing file means defaults. A bad one throws, so a typo can never quietly open the server up. */
export function loadConfig(dataDir: string, env: NodeJS.ProcessEnv = process.env): VestoConfig {
  const path = join(dataDir, 'config.json')
  try {
    const config = parseConfig(readConfig(path), dataDir)
    if (env.VESTO_ALLOWED_HOSTS) config.allowedHosts.push(...env.VESTO_ALLOWED_HOSTS.split(',').filter((h) => h.trim()).map(hostname))
    if (env.VESTO_INBOX) config.inboxDir = folder(env.VESTO_INBOX, dataDir)
    return config
  } catch (err) {
    throw new Error(`Cannot use ${path}: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function readConfig(path: string): unknown {
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw err
  }
  try {
    return JSON.parse(raw)
  } catch {
    // The parser's own message quotes the file, which may hold an access value
    throw new Error('it is not valid JSON')
  }
}

function parseConfig(input: unknown, dataDir: string): VestoConfig {
  const { allowedHosts, access, inboxDir, cutoutModel, imageCommand, ...rest } = record(input, 'the file')
  onlyKnown(rest, 'the file')
  return {
    allowedHosts: allowedHosts === undefined ? [] : list(allowedHosts, 'allowedHosts').map(hostname),
    access: access === undefined ? [] : list(access, 'access').map(parseAccess),
    inboxDir: inboxDir === undefined ? join(dataDir, 'inbox') : folder(text(inboxDir, 'inboxDir'), dataDir),
    cutoutModel: cutoutModel === undefined ? DEFAULT_CUTOUT_MODEL : text(cutoutModel, 'cutoutModel'),
    imageCommand: imageCommand === undefined || imageCommand === null ? null : parseImageCommand(imageCommand),
  }
}

function parseAccess(value: unknown): VestoConfig['access'][number] {
  const { host, header, value: expected, ...rest } = record(value, 'access')
  onlyKnown(rest, 'access')
  const name = text(header, 'access header').toLowerCase()
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error('access header must be a header name')
  return { host: hostname(host), header: name, value: text(expected, 'access value') }
}

function parseImageCommand(value: unknown): NonNullable<VestoConfig['imageCommand']> {
  const { label, argv, timeoutSeconds, ...rest } = record(value, 'imageCommand')
  onlyKnown(rest, 'imageCommand')
  const seconds = timeoutSeconds === undefined ? DEFAULT_TIMEOUT_SECONDS : timeoutSeconds
  if (typeof seconds !== 'number' || !(seconds > 0 && seconds <= 3600)) {
    throw new Error('imageCommand.timeoutSeconds must be a number from 1 to 3600')
  }
  const args = list(argv, 'imageCommand.argv')
  if (args.length === 0 || !args.every((a) => typeof a === 'string') || !args[0]) {
    throw new Error('imageCommand.argv must be a list of texts, starting with the program')
  }
  return { label: text(label, 'imageCommand.label'), argv: args as string[], timeoutSeconds: seconds }
}

function hostname(value: unknown): string {
  const host = text(value, 'host').toLowerCase()
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(host)) throw new Error(`"${host}" must be a bare host name, without https:// or a port`)
  return host
}

function folder(path: string, dataDir: string): string {
  return resolve(dataDir, path.replace(/^~(?=\/|$)/, homedir()))
}

function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${what} must be an object`)
  return value as Record<string, unknown>
}

function onlyKnown(rest: Record<string, unknown>, what: string) {
  const [extra] = Object.keys(rest)
  if (extra) throw new Error(`unknown setting "${extra}" in ${what}`)
}

function list(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${what} must be a list`)
  return value
}

function text(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${what} must be a text`)
  return value.trim()
}
