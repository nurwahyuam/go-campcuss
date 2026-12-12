const BASE = import.meta.env.VITE_API_URL || ''

let token = null
try { token = localStorage.getItem('gc_token') } catch { /* ignore */ }

export function setToken(t) {
  token = t
  try { t ? localStorage.setItem('gc_token', t) : localStorage.removeItem('gc_token') } catch { /* ignore */ }
}
export const getToken = () => token

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status }
}

export async function api(path, { method = 'GET', body } = {}) {
  let res
  try {
    res = await fetch(BASE + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('Tidak bisa terhubung ke server. Periksa koneksi internet kamu.', 0)
  }
  if (res.status === 204) return null
  let data = null
  try { data = await res.json() } catch { /* ignore */ }
  if (!res.ok) {
    if (res.status === 401 && token) window.dispatchEvent(new Event('gc:unauthorized'))
    throw new ApiError(data?.error || 'Terjadi kesalahan (' + res.status + ')', res.status)
  }
  return data
}

// ---- realtime (Server-Sent Events with one-time ticket) ----
export function openRealtime(onEvent, onState) {
  let es = null
  let stopped = false
  let retry = 0
  let timer = null

  async function connect() {
    if (stopped) return
    try {
      const { ticket } = await api('/events/ticket', { method: 'POST' })
      if (stopped) return
      es = new EventSource(`${BASE}/api/events?ticket=${encodeURIComponent(ticket)}`)
      es.onopen = () => { retry = 0; onState?.(true) }
      es.onmessage = (m) => { try { onEvent(JSON.parse(m.data)) } catch { /* ignore */ } }
      es.onerror = () => {
        es?.close(); es = null
        onState?.(false)
        schedule()
      }
    } catch {
      schedule()
    }
  }
  function schedule() {
    if (stopped) return
    retry = Math.min(retry + 1, 6)
    timer = setTimeout(connect, 1000 * retry)
  }
  connect()
  return () => { stopped = true; clearTimeout(timer); es?.close() }
}
