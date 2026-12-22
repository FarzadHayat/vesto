import { describe, expect, it } from 'vitest'
import { DEFAULT_OCCASIONS, parseSettingsPatch } from '../../shared/settings.ts'
import { nameProblem, newOccasion, occasionId } from './occasionEdits.ts'

describe('occasions', () => {
  it('makes ids the server accepts', () => {
    for (const label of ['Hiking', 'Café & bar', 'Día 2', '仕事', '--', 'Casual']) {
      const added = newOccasion(label, DEFAULT_OCCASIONS)
      expect(parseSettingsPatch({ occasions: [...DEFAULT_OCCASIONS, added] }).occasions).toHaveLength(9)
    }
  })
  it('gives a removed occasion its old id back', () => {
    expect(occasionId('Night out', ['casual'])).toBe('night-out')
    expect(occasionId('Night out', ['night-out'])).toBe('night-out-2')
  })
  it('refuses empty and repeated names', () => {
    expect(nameProblem('  ', [])).not.toBeNull()
    expect(nameProblem('casual ', ['Casual'])).not.toBeNull()
    expect(nameProblem('Hiking', ['Casual'])).toBeNull()
  })
})
