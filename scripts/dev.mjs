// Runs the API server (restarts when its files change) and Vite together.
// Ports: VESTO_PORT for the server, VITE_PORT for the page. Other host names: VESTO_ALLOWED_HOSTS, comma separated.
import { spawn } from 'node:child_process'

const env = {
  ...process.env,
  VESTO_PORT: process.env.VESTO_PORT || '4781',
  VITE_PORT: process.env.VITE_PORT || '5180',
}

const procs = [
  spawn('node', ['--watch', 'server/main.ts'], { stdio: 'inherit', env }),
  spawn('pnpm', ['exec', 'vite'], { stdio: 'inherit', env }),
]

let stopping = false
function stop(code = 0) {
  if (stopping) return
  stopping = true
  for (const p of procs) p.kill('SIGTERM')
  process.exit(code)
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
for (const p of procs) {
  p.on('exit', (code) => stop(code ?? 0))
}
