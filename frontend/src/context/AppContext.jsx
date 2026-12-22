import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, openRealtime, setToken, getToken } from '../services/api'
import Icon from '../components/Icon'
import { alertUser } from '../utils/prefs'

// ---------------- Toasts ----------------
const ToastCtx = createContext(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((t) => {
    const id = Math.random().toString(36).slice(2)
    const item = typeof t === 'string' ? { title: t, kind: 'info' } : t
    setItems((s) => [...s.slice(-3), { id, ...item }])
    if (item.kind !== 'error' && item.kind !== 'success') alertUser()
    setTimeout(() => setItems((s) => s.filter((x) => x.id !== id)), 4500)
  }, [])
  const tone = { success: 'bg-mint text-white', error: 'bg-coral text-white', info: 'bg-brand text-white' }
  const icon = { success: 'check', error: 'x', info: 'bell' }
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[2000] flex flex-col items-center gap-2 p-3" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="pointer-events-auto flex w-full max-w-sm animate-toast items-start gap-3 rounded-2xl bg-white p-3 pr-4 shadow-lift ring-1 ring-line">
            <span className={'mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl ' + (tone[t.kind] || tone.info)}>
              <Icon name={icon[t.kind] || 'bell'} size={16} />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold">{t.title}</p>
              {t.body && <p className="text-sm text-mute">{t.body}</p>}
            </div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

// ---------------- Realtime bus ----------------
const RtCtx = createContext({ on: () => () => {}, online: false })
export const useRealtime = () => useContext(RtCtx)

/** subscribe to an event type for the lifetime of the component */
export function useEvent(type, handler) {
  const { on } = useRealtime()
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => on(type, (d) => ref.current(d)), [on, type])
}

// ---------------- Config (public) ----------------
const CfgCtx = createContext(null)
export const useConfig = () => useContext(CfgCtx)

// ---------------- Auth ----------------
const AuthCtx = createContext(null)
export const useAuth = () => useContext(AuthCtx)

export function AppProvider({ children }) {
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(false)
  const [config, setConfig] = useState(null)
  const [online, setOnline] = useState(false)
  const toast = useToast()
  const listeners = useRef(new Map())

  const on = useCallback((type, fn) => {
    const m = listeners.current
    if (!m.has(type)) m.set(type, new Set())
    m.get(type).add(fn)
    return () => m.get(type)?.delete(fn)
  }, [])

  const refreshConfig = useCallback(() => api('/config').then(setConfig).catch(() => {}), [])
  const refresh = useCallback(async () => {
    try { setUser(await api('/me')) } catch { /* handled by 401 listener */ }
  }, [])

  useEffect(() => {
    refreshConfig()
    ;(async () => {
      if (getToken()) {
        try { setUser(await api('/me')) } catch { setToken(null) }
      }
      setReady(true)
    })()
    const un = () => { setToken(null); setUser(null) }
    window.addEventListener('gc:unauthorized', un)
    return () => window.removeEventListener('gc:unauthorized', un)
  }, [refreshConfig])

  const uid = user?.id
  useEffect(() => {
    if (!uid) { setOnline(false); return }
    return openRealtime((ev) => {
      listeners.current.get(ev.type)?.forEach((fn) => fn(ev.data))
      if (ev.type === 'notify') toast({ title: ev.data.title, body: ev.data.body, kind: ev.data.kind })
      if (ev.type === 'profile') setUser((u) => (u ? { ...u, docs_missing: ev.data.docs_missing, docs_pending: ev.data.docs_pending, doc_states: ev.data.doc_states, profile_complete: ev.data.profile_complete, sim_label: ev.data.sim_label, online: ev.data.online } : u))
      if (ev.type === 'wallet') setUser((u) => (u ? { ...u, dues: ev.data.dues, due_at: ev.data.due_at, overdue: ev.data.overdue } : u))
    }, setOnline)
  }, [uid, toast])

  const authenticate = useCallback((res) => { setToken(res.token); setUser(res.user) }, [])
  const login = useCallback(async (email, password) => authenticate(await api('/auth/login', { method: 'POST', body: { email, password } })), [authenticate])
  const register = useCallback(async (body) => authenticate(await api('/auth/register', { method: 'POST', body })), [authenticate])
  const logout = useCallback(() => { setToken(null); setUser(null) }, [])

  const auth = useMemo(() => ({ user, setUser, ready, login, register, logout, refresh }), [user, ready, login, register, logout, refresh])
  const rt = useMemo(() => ({ on, online }), [on, online])

  return (
    <AuthCtx.Provider value={auth}>
      <CfgCtx.Provider value={config}>
        <RtCtx.Provider value={rt}>{children}</RtCtx.Provider>
      </CfgCtx.Provider>
    </AuthCtx.Provider>
  )
}

export const homeFor = (role) => ({ customer: '/app', driver: '/driver', admin: '/admin' })[role] || '/'
