import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const apiPort = process.env.VESTO_PORT || '4780'
const webPort = Number(process.env.VITE_PORT || 5180)
const allowedHosts = (process.env.VESTO_ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean)

// The server checks the Host and Origin of a change against each other, so the browser's Host has to reach it unchanged
const api = { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false }

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: webPort,
    strictPort: true,
    allowedHosts: allowedHosts,
    proxy: {
      '/api': api,
      '/media': api,
      '/llms.txt': api,
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
  },
})
