import { Component } from 'react'

/** Keeps one broken screen from blanking the whole app: shows a message and a way back. */
export default class ErrorBoundary extends Component {
  state = { err: null }
  static getDerivedStateFromError(err) { return { err } }
  componentDidCatch(err, info) { console.error('UI error:', err, info?.componentStack) }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div className="grid min-h-screen place-items-center bg-paper p-6">
        <div className="max-w-sm rounded-3xl bg-white p-6 text-center shadow-pop ring-1 ring-line">
          <h1 className="font-display text-xl font-extrabold">Halaman ini bermasalah</h1>
          <p className="mt-2 text-sm text-mute">Terjadi kesalahan saat menampilkan halaman. Muat ulang untuk mencoba lagi. Kalau terus terjadi, laporkan ke admin.</p>
          <p className="mt-3 break-words rounded-xl bg-paper p-2 text-xs text-mute">{String(this.state.err?.message || this.state.err)}</p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button className="btn-ghost" onClick={() => { window.location.href = '/' }}>Ke beranda</button>
            <button className="btn-primary" onClick={() => window.location.reload()}>Muat ulang</button>
          </div>
        </div>
      </div>
    )
  }
}
