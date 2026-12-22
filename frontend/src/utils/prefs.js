import { useSyncExternalStore } from 'react'

// Per-device preferences (kept in this browser, not on the server).
const KEY = 'gc_prefs'
export const DEFAULT_PREFS = { sound: true, vibrate: true, service: '', payment: 'cash', sim: false }

const listeners = new Set()
const read = () => {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { ...DEFAULT_PREFS } }
}
let cache = read()

export const getPrefs = () => cache
export function setPrefs(patch) {
  cache = { ...cache, ...patch }
  try { localStorage.setItem(KEY, JSON.stringify(cache)) } catch { /* storage blocked: keep in memory only */ }
  listeners.forEach((f) => f())
}
const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f) }
export const usePrefs = () => useSyncExternalStore(subscribe, getPrefs)

let ctx
/** Short two-tone chime. Browsers only allow it after the person has interacted with the page once. */
export function playDing() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state === 'suspended') ctx.resume()
    ;[[880, 0], [1320, 0.16]].forEach(([f, at]) => {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at)
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.3)
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.32)
    })
  } catch { /* no audio support */ }
}
export const buzz = () => { try { navigator.vibrate?.([120, 60, 120]) } catch { /* unsupported */ } }

/** Alert the person according to their preferences (called for info/success notifications). */
export function alertUser() {
  const p = getPrefs()
  if (p.sound) playDing()
  if (p.vibrate) buzz()
}
