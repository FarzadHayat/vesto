import { useEffect, useState } from 'react'
import { request } from '../lib/api.ts'

interface ModelStatus {
  ready: boolean
  downloading: boolean
  percent: number | null
  sizeMb: number
}

const sizeText = (mb: number) => (mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`)

/** The first photo ever waits for a download. Says so before it starts, and shows how far it is. */
export function ModelNote({ working }: { working: boolean }) {
  const [status, setStatus] = useState<ModelStatus | null>(null)
  const ready = status?.ready ?? false

  useEffect(() => {
    if (ready) return
    let stopped = false
    let timer: number | undefined
    const check = async () => {
      const now = await request<ModelStatus>('/api/images/status').catch(() => null)
      if (stopped) return
      if (now) setStatus(now)
      if (working) timer = window.setTimeout(check, 1500)
    }
    void check()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [working, ready])

  if (!status || ready) return null
  const size = status.sizeMb > 0 ? ` (${sizeText(status.sizeMb)})` : ''
  return (
    <div className="fit-line model-note">
      <p>
        {status.downloading
          ? `First time only: downloading the tool that cuts out backgrounds${size}.`
          : `The first photo takes longer. Vesto then downloads the tool that cuts out backgrounds${size}, once.`}
      </p>
      {status.downloading && (
        <div className="model-progress">
          <progress max={100} value={status.percent ?? undefined} aria-label="Download" />
          {status.percent !== null && <span>{status.percent}%</span>}
        </div>
      )}
    </div>
  )
}
