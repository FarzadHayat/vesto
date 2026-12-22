import { afterEach, expect, it, vi } from 'vitest'
import { askBeforeLeaving } from './leaving.ts'

afterEach(() => vi.unstubAllGlobals())

it('keeps asking until the last photo is done', () => {
  const window = new EventTarget()
  vi.stubGlobal('window', window)
  const asks = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  const clothes = askBeforeLeaving()
  const person = askBeforeLeaving()
  person()
  person()
  expect(asks()).toBe(true)
  clothes()
  expect(asks()).toBe(false)
})
