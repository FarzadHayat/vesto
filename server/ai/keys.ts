import { randomUUID } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** The AI keys saved from the UI, in `keys.json`. Only the owner of the file may read it. */
export class KeyStore {
  private path: string

  constructor(dataDir: string) {
    this.path = join(dataDir, 'keys.json')
  }

  get(id: string): string | null {
    return this.read().get(id) ?? null
  }

  set(id: string, key: string) {
    this.write(this.read().set(id, key))
  }

  remove(id: string) {
    const keys = this.read()
    if (keys.delete(id)) this.write(keys)
  }

  private read(): Map<string, string> {
    try {
      if ((statSync(this.path).mode & 0o777) !== 0o600) chmodSync(this.path, 0o600)
      const saved: unknown = JSON.parse(readFileSync(this.path, 'utf8'))
      if (typeof saved !== 'object' || saved === null) return new Map()
      return new Map(Object.entries(saved).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return new Map()
      // The parser's own message quotes the file
      if (err instanceof SyntaxError) {
        console.error('keys.json is not valid JSON. Save the AI keys again.')
        return new Map()
      }
      throw err
    }
  }

  private write(keys: Map<string, string>) {
    mkdirSync(join(this.path, '..'), { recursive: true })
    const draft = `${this.path}.${randomUUID()}`
    try {
      writeFileSync(draft, `${JSON.stringify(Object.fromEntries(keys), null, 2)}\n`, { mode: 0o600, flag: 'wx', flush: true })
      renameSync(draft, this.path)
    } finally {
      rmSync(draft, { force: true })
    }
  }
}
