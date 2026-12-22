import { describe, expect, it } from 'vitest'
import { checkTripDates, nextTrip, parseTripPatch } from './trips.ts'

describe('trips', () => {
  it('rejects bad names, days and targets', () => {
    expect(() => parseTripPatch({ name: ' ' })).toThrow('name')
    expect(() => parseTripPatch({ startDate: '2026-02-30' })).toThrow('startDate')
    expect(() => parseTripPatch({ endDate: 'June' })).toThrow('endDate')
    expect(() => parseTripPatch({ targets: [{ category: 'hats', target: 1, label: 'Hats' }] })).toThrow('category')
    expect(() => checkTripDates({ startDate: '2026-05-02', endDate: '2026-05-01' })).toThrow('before it starts')
    expect(parseTripPatch({ name: ' Lake ', startDate: null, items: [] })).toEqual({ name: 'Lake', startDate: null })
  })

  it('finds the trip under way or coming up next', () => {
    const trip = (startDate: string | null, endDate: string | null = startDate) => ({ startDate, endDate })
    const [undated, past, now, later] = [trip(null), trip('2026-01-01'), trip('2026-05-01', '2026-05-09'), trip('2026-06-01')]
    expect(nextTrip([undated, later, now, past], '2026-05-04')).toBe(now)
    expect(nextTrip([undated, later, now, past], '2026-05-10')).toBe(later)
    expect(nextTrip([undated, past], '2026-05-04')).toBeNull()
  })
})
