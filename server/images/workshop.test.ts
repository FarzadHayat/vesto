import { execFileSync } from 'node:child_process'
import sharp from 'sharp'
import { expect, it } from 'vitest'
import { createWorkshop, WorkshopStopped } from './workshop.ts'

const photo = () => sharp({ create: { width: 400, height: 300, channels: 3, background: '#468' } }).png().toBuffer()
const workers = () => {
  const table = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,args='], { encoding: 'utf8' })
  return table.split('\n').map((line) => line.trim().split(/\s+/)).filter(([, parent, ...args]) => Number(parent) === process.pid && args.join(' ').includes('images/worker.ts')).map(([pid]) => Number(pid))
}

it('ends the worker once it is idle and starts a new one for the next photo', async () => {
  const workshop = createWorkshop({ idleMs: 100 })
  try {
    await workshop.run({ kind: 'detail', input: await photo() })
    expect(workers()).toHaveLength(1)
    await expect.poll(workers, { timeout: 3000 }).toEqual([])
    await expect(workshop.run({ kind: 'detail', input: await photo() })).resolves.toMatchObject({ width: 1200 })
  } finally {
    workshop.close()
  }
})

it('survives the system killing the worker', async () => {
  const workshop = createWorkshop()
  try {
    const input = await photo()
    const doomed = workshop.run({ kind: 'detail', input })
    const caught = expect(doomed).rejects.toMatchObject({ killed: true })
    await expect.poll(workers).toHaveLength(1)
    process.kill(workers()[0], 'SIGKILL')
    await caught
    await expect(workshop.run({ kind: 'check', input })).resolves.toBeNull()
  } finally {
    workshop.close()
  }
})

it('answers waiting jobs when it closes', async () => {
  const workshop = createWorkshop()
  const input = await photo()
  const jobs = [workshop.run({ kind: 'detail', input }), workshop.run({ kind: 'detail', input })]
  const settled = Promise.allSettled(jobs)
  await Promise.resolve()
  workshop.close()
  for (const result of await settled) expect(result).toMatchObject({ status: 'rejected', reason: expect.any(WorkshopStopped) })
})
