import { describe, expect, it, vi } from 'vitest'
import { AiError } from './ai/index.ts'
import type { Outfit } from '../shared/types.ts'
import { RenderQueue } from './renderQueue.ts'

const made = { outfit: { id: 'one' } as Outfit, notice: null }
const quick = { pause: async () => {} }
const items = [{ garmentId: 'a', slot: 'top' as const }]
const settled = (queue: RenderQueue) => vi.waitFor(() => expect(queue.busy).toBe(false))

describe('RenderQueue', () => {
  it('makes a limited number at once and moves on by itself', async () => {
    const queue = new RenderQueue({ concurrency: 1 })
    let finish = () => {}
    queue.add('one', 'One', items, () => new Promise((res) => { finish = () => res(made) }))
    const second = vi.fn(async () => made)
    queue.add('two', 'Two', items, second)
    expect(queue.list().map((j) => j.status)).toEqual(['rendering', 'waiting'])
    expect(queue.remove('one')).toBe(false)
    finish()
    await settled(queue)
    expect(second).toHaveBeenCalledOnce()
    expect(queue.list()).toEqual([])
  })

  it('does not make the same look twice at the same time', () => {
    const queue = new RenderQueue()
    const run = vi.fn(() => new Promise<never>(() => {}))
    queue.add('one', 'One', items, run)
    queue.add('one', 'One', items, run)
    expect(run).toHaveBeenCalledOnce()
  })

  it('tries again once, then keeps the failure until it is retried or dismissed', async () => {
    const queue = new RenderQueue(quick)
    const run = vi.fn(async () => Promise.reject(new AiError('busy', 'The service is busy.')))
    queue.add('one', 'One', items, run)
    await vi.waitFor(() => expect(queue.list()[0].status).toBe('failed'))
    expect(run).toHaveBeenCalledTimes(2)
    expect(queue.list()[0].message).toBe('The service is busy.')
    expect(queue.busy).toBe(false)
    queue.add('one', 'One', items, async () => made)
    await vi.waitFor(() => expect(queue.list()).toEqual([]))
  })

  it('does not repeat a request that can only fail again', async () => {
    const queue = new RenderQueue()
    const run = vi.fn(async () => Promise.reject(new AiError('key', 'The key was refused.')))
    queue.add('one', 'One', items, run)
    await settled(queue)
    expect(run).toHaveBeenCalledOnce()
    expect(queue.list()[0].message).toBe('The key was refused.')
  })

  it('keeps the inner workings of other failures out of the message', async () => {
    const queue = new RenderQueue(quick)
    queue.add('one', 'One', items, async () => Promise.reject(new Error('ENOENT /some/path')))
    await settled(queue)
    expect(queue.list()[0].message).not.toContain('/some/path')
  })

  it('takes a breath before it tries a busy service again', async () => {
    let rested = () => {}
    const queue = new RenderQueue({ pause: () => new Promise((res) => { rested = res }) })
    const run = vi.fn(async () => made).mockRejectedValueOnce(new AiError('busy', 'The service is busy.'))
    queue.add('one', 'One', items, run)
    await new Promise((res) => setTimeout(res, 20))
    expect(run).toHaveBeenCalledOnce()
    rested()
    await settled(queue)
    expect(run).toHaveBeenCalledTimes(2)
    expect(queue.list()).toEqual([])
  })

  it('lets a caller wait for the photo, and tells what is worth knowing about it', async () => {
    const queue = new RenderQueue({ concurrency: 1, ...quick })
    queue.add('one', 'One', items, async () => ({ ...made, notice: 'B was used instead.' }))
    queue.add('two', 'Two', items, async () => made)
    const cancelled = queue.finished('two')
    queue.remove('two')
    expect(await queue.finished('one')).toMatchObject({ outfit: { id: 'one' } })
    expect(await cancelled).toBeNull()
    expect(queue.notices()).toEqual([{ id: 'one', message: 'B was used instead.' }])
    queue.add('one', 'One', items, async () => Promise.reject(new AiError('key', 'No key.')))
    await expect(queue.finished('one')).rejects.toThrow('No key.')
    expect(queue.notices()).toEqual([])
  })
})
