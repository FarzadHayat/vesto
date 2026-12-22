import { describe, expect, it } from 'vitest'
import { DEFAULT_OCCASIONS, DEFAULT_SETTINGS, mergeSettings, occasionLabel, occasionsInUse, parseSettingsPatch } from './settings.ts'

const gala = { id: 'gala-night', label: ' Gala ', rule: { weather: 'mild', activewear: false, swimwear: false, tuck: true } }
const parse = (occasion: object) => parseSettingsPatch({ occasions: [occasion] })

describe('parseSettingsPatch', () => {
  it('accepts its own defaults and a new occasion', () => {
    expect(parseSettingsPatch(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS)
    expect(parse(gala).occasions).toEqual([{ ...gala, label: 'Gala' }])
  })

  it.each([
    [{ colour: 'red' }, 'Unknown setting'],
    [{ sizeChart: 'kids' }, 'sizeChart'],
    [{ setupDone: 'yes' }, 'setupDone'],
    [{ occasions: [] }, 'between 1 and 16'],
    [{ occasions: [gala, gala] }, 'same id'],
    [{ occasions: [{ ...gala, id: 'Gala Night' }] }, 'lowercase'],
    [{ occasions: [{ ...gala, label: 'x'.repeat(31) }] }, '1 to 30'],
    [{ occasions: [{ ...gala, rule: { ...gala.rule, weather: 'snow' } }] }, 'weather'],
    [{ occasions: [{ ...gala, rule: { ...gala.rule, tuck: 1 } }] }, 'tuck'],
    [{ ai: { key: 'x' } }, 'ai.key'],
    [{ ai: { provider: '../x' } }, 'ai.provider'],
    [{ ai: { models: { gemini: '../../other' } } }, 'model name'],
    [[], 'Expected an object'],
  ])('rejects %j', (input, message) => {
    expect(() => parseSettingsPatch(input)).toThrow(message)
  })

  it('changes only the AI choice it is given', () => {
    const chosen = mergeSettings(DEFAULT_SETTINGS, parseSettingsPatch({ ai: { provider: 'gemini' } }))
    const next = mergeSettings(chosen, parseSettingsPatch({ ai: { models: { gemini: 'some-model-2.5', openai: '' } } }))
    expect(next.ai).toEqual({ provider: 'gemini', fallback: null, models: { gemini: 'some-model-2.5' }, textModels: {} })
  })
})

describe('AI models', () => {
  it('are kept per service, and an empty name goes back to the standard one', () => {
    const steps = [{ gemini: 'model-a' }, { openai: 'model-b' }, { gemini: '' }]
    const settings = steps.reduce((s, models) => mergeSettings(s, parseSettingsPatch({ ai: { models } })), DEFAULT_SETTINGS)
    expect(settings.ai.models).toEqual({ openai: 'model-b' })
  })
})

describe('occasionsInUse', () => {
  it('lists the most used first, with the usual rule for the ones it knows', () => {
    const found = occasionsInUse(['beach', 'garden-party', 'garden-party', 'Not An Id'])
    expect(found?.map((o) => o.label)).toEqual(['Garden party', 'Beach'])
    expect(found?.[1]).toEqual(DEFAULT_OCCASIONS.find((o) => o.id === 'beach'))
    expect(parseSettingsPatch({ occasions: found })).toEqual({ occasions: found })
    expect(occasionsInUse(['casual', 'work'])).toBeNull()
  })
})

describe('occasionLabel', () => {
  it('names an occasion that was removed after its id', () => {
    expect(occasionLabel('transit', DEFAULT_OCCASIONS)).toBe('Travel days')
    expect(occasionLabel('garden-party', DEFAULT_OCCASIONS)).toBe('Garden party')
  })
})
