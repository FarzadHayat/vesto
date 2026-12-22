import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { createAdaptorServer } from '@hono/node-server'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'

// The wardrobe holds photos of a person: files made here are for this user only
process.umask(0o077)

const env = process.env
const hostname = env.VESTO_HOST || '127.0.0.1'
const port = Number(env.VESTO_PORT) || 4780
const repoRoot = resolve(import.meta.dirname, '..')

const dataDir = resolve(env.VESTO_DATA || join(homedir(), '.local/share/vesto'))

const vesto = createApp({
  dataDir,
  config: readConfig(),
  distDir: resolve(repoRoot, 'dist'),
  repoRoot,
})

/** A server with a bad config must not start: it could answer hosts it was told to guard. */
function readConfig() {
  try {
    return loadConfig(dataDir)
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  }
}

const idleMinutes = env.VESTO_IDLE_MINUTES === undefined ? 30 : Number(env.VESTO_IDLE_MINUTES)
let lastRequest = Date.now()

const server = createAdaptorServer({
  fetch: (req, bindings) => {
    lastRequest = Date.now()
    return vesto.app.fetch(req, bindings)
  },
})

const activated = Number(env.LISTEN_FDS) >= 1
if (activated) {
  server.listen({ fd: 3 }, () => console.log('Vesto started on demand'))
  if (idleMinutes > 0) {
    setInterval(() => {
      if (!vesto.isRendering() && Date.now() - lastRequest > idleMinutes * 60_000) {
        console.log(`Idle for ${idleMinutes} minutes, stopping`)
        shutdown()
      }
    }, 30_000).unref()
  }
} else {
  server.listen(port, hostname, () => {
    console.log(`Vesto running at http://${hostname}:${port}`)
  })
}

let closing = false
function shutdown() {
  if (closing) return
  closing = true
  const drained = new Promise<void>((res) => server.close(() => res()))
  void vesto.close().then(() => drained).finally(() => process.exit(0))
  setTimeout(() => process.exit(0), 2000).unref()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
