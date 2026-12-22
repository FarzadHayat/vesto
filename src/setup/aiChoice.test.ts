import { describe, expect, it } from 'vitest'
import type { AiProviderStatus, AiStatus } from '../../shared/types.ts'
import { afterKeyRemoved, afterKeySaved, describerFor, pictureMakers, providerFor, whyNoDetails } from './aiChoice.ts'

const service = (id: string, ready: boolean, canDescribe = true): AiProviderStatus => ({
  id, label: id, kind: canDescribe ? 'key' : 'command', ready, keySource: ready && canDescribe ? 'saved' : null,
  keyUrl: null, keyHint: '', imageModels: [], textModels: [], canDescribe,
})
const status = (...providers: AiProviderStatus[]): AiStatus => ({ providers })
const none = { provider: null, fallback: null }

describe('providerFor', () => {
  it('uses the only one that is ready when none is chosen', () => {
    expect(providerFor(none, status(service('a', true), service('b', false)))?.id).toBe('a')
  })
  it('uses nothing when two are ready and none is chosen', () => {
    expect(providerFor(none, status(service('a', true), service('b', true)))).toBeNull()
  })
  it('does not swap a chosen service without a key for another one', () => {
    expect(providerFor({ provider: 'a', fallback: null }, status(service('a', false), service('b', true)))).toBeNull()
  })
  it('gives photos to read only to a service that was chosen, and says why when none can', () => {
    const all = status(service('local', true, false), service('a', true))
    const only = { provider: 'local', fallback: null }
    expect(providerFor(only, all)?.id).toBe('local')
    expect(describerFor(only, all)).toBeNull()
    expect(whyNoDetails(only, all)).toContain('local only makes pictures')
    const both = { provider: 'local', fallback: 'a' }
    expect(describerFor(both, all)?.id).toBe('a')
    expect(whyNoDetails(both, all)).toBeNull()
    expect(whyNoDetails(none, all)).toContain('chosen')
    expect(whyNoDetails(none, status())).toBe('No AI is set up.')
  })
  it('names everyone who can get a photo of the wearer', () => {
    const all = status(service('a', true), service('b', true))
    expect(pictureMakers({ provider: 'a', fallback: null }, all)).toBe('a')
    expect(pictureMakers({ provider: 'a', fallback: 'b' }, all)).toBe('a, or to b if that fails')
    expect(pictureMakers(none, all)).toBeNull()
  })
})

describe('keys', () => {
  it('keeps the service in use when a second key is added', () => {
    expect(afterKeySaved(none, status(service('a', true), service('b', false)), 'b')).toEqual({ provider: 'a', fallback: null })
  })
  it('uses a new key when the chosen service has none', () => {
    expect(afterKeySaved({ provider: 'a', fallback: null }, status(service('a', false), service('b', false)), 'b').provider).toBe('b')
  })
  it('moves on to the fallback when the chosen key is removed', () => {
    expect(afterKeyRemoved({ provider: 'a', fallback: 'b' }, 'a')).toEqual({ provider: 'b', fallback: null })
    expect(afterKeyRemoved({ provider: 'a', fallback: 'b' }, 'b')).toEqual({ provider: 'a', fallback: null })
  })
})
