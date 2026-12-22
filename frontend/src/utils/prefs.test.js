import { describe, expect, it } from 'vitest'
import { DEFAULT_PREFS, getPrefs, setPrefs } from './prefs'

describe('prefs', () => {
  it('starts from sensible defaults when storage is unavailable', () => {
    expect(getPrefs()).toEqual(DEFAULT_PREFS)
  })
  it('merges changes and keeps the rest', () => {
    setPrefs({ sound: false })
    expect(getPrefs().sound).toBe(false)
    expect(getPrefs().payment).toBe('cash')
    setPrefs({ sound: true })
  })
})
