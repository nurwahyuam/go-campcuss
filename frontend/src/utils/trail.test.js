import { describe, expect, it } from 'vitest'
import { addPoint } from './trail'

describe('addPoint', () => {
  it('appends the first point', () => {
    expect(addPoint([], -7.4478, 112.7183)).toEqual([[-7.4478, 112.7183]])
  })
  it('ignores jitter under 5 m and keeps the same array', () => {
    const a = [[-7.4478, 112.7183]]
    expect(addPoint(a, -7.44781, 112.71831)).toBe(a)
  })
  it('appends real movement without mutating the input', () => {
    const a = [[-7.4478, 112.7183]]
    const b = addPoint(a, -7.4490, 112.7200)
    expect(b).toHaveLength(2)
    expect(a).toHaveLength(1)
  })
})
