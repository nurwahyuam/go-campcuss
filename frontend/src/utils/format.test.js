import { describe, expect, it } from 'vitest'
import { idr, km, timeAgo, STATUS } from './format'
import { fareOf } from './fare'

describe('format', () => {
  it('formats rupiah with Indonesian separators', () => {
    expect(idr(8000)).toBe('Rp8.000')
    expect(idr(1250000)).toBe('Rp1.250.000')
    expect(idr(undefined)).toBe('Rp0')
  })
  it('formats distance in m or km', () => {
    expect(km(0.31)).toBe('310 m')
    expect(km(2.46)).toBe('2,5 km')
  })
  it('survives a missing distance (API omits zero)', () => {
    expect(km(undefined)).toBe('0 m')
    expect(km(null)).toBe('0 m')
    expect(km(0)).toBe('0 m')
  })
  it('describes elapsed time', () => {
    expect(timeAgo(new Date().toISOString())).toBe('baru saja')
    expect(timeAgo(new Date(Date.now() - 5 * 60000).toISOString())).toBe('5 menit lalu')
  })
  it('knows every order status', () => {
    for (const s of ['searching', 'accepted', 'arrived', 'ongoing', 'completed', 'cancelled']) expect(STATUS[s].label).toBeTruthy()
  })
})

describe('fareOf', () => {
  const ride = { base: 4000, per_km: 2500, min: 8000 }
  it('applies the minimum fare', () => expect(fareOf(ride, 0.3)).toBe(8000))
  it('rounds up to the next Rp500', () => {
    expect(fareOf(ride, 3)).toBe(11500)
    expect(fareOf(ride, 3.1)).toBe(12000)
  })
})
