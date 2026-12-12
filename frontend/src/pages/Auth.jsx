import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import Icon, { Logo } from '../components/Icon'
import { Field, Spinner } from '../components/UI'
import { useAuth, homeFor } from '../context/AppContext'

function AuthFrame({ title, sub, children, foot }) {
  return (
    <div className="grid min-h-full lg:grid-cols-[1fr_1.05fr]">
      <div className="relative hidden overflow-hidden bg-brand p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <Logo dark />
        <div className="relative z-10">
          <p className="font-display text-5xl font-extrabold leading-[1.05]">Kampus bergerak lebih cepat.</p>
          <p className="mt-5 max-w-sm text-lg text-white/80">Pesan, pantau, dan bayar dalam satu aplikasi buatan untuk lingkungan kampus.</p>
        </div>
        <div className="absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-sun" />
        <div className="absolute -bottom-10 right-40 h-40 w-40 rounded-full bg-brand-600" />
        <p className="relative z-10 text-sm text-white/70">Peta gratis dari OpenStreetMap.</p>
      </div>
      <div className="flex flex-col px-5 py-8 sm:px-12">
        <Link to="/" className="mb-8 lg:hidden"><Logo /></Link>
        <div className="m-auto w-full max-w-md">
          <h1 className="text-3xl font-extrabold">{title}</h1>
          <p className="mb-7 mt-1.5 text-mute">{sub}</p>
          {children}
          <p className="mt-6 text-center text-sm text-mute">{foot}</p>
        </div>
      </div>
    </div>
  )
}

const DEMOS = [
  { label: 'Customer', email: 'budi@campcuss.id', pw: 'Demo#12345' },
  { label: 'Driver motor', email: 'dewi@campcuss.id', pw: 'Demo#12345' },
  { label: 'Driver mobil', email: 'rahmat@campcuss.id', pw: 'Demo#12345' },
  { label: 'Admin', email: 'admin@campcuss.id', pw: 'Admin#12345' },
]

export function Login() {
  const { user, login } = useAuth()
  const nav = useNavigate()
  const [f, setF] = useState({ email: '', password: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  if (user) return <Navigate to={homeFor(user.role)} replace />

  const submit = async (e) => {
    e.preventDefault()
    setErr(''); setBusy(true)
    try { await login(f.email, f.password); nav('/') } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <AuthFrame title="Selamat datang kembali" sub="Masuk untuk melanjutkan perjalananmu." foot={<>Belum punya akun? <Link to="/register" className="font-bold text-brand">Daftar</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email"><input className="field" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="nama@kampus.ac.id" /></Field>
        <Field label="Password"><input className="field" type="password" autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="Password kamu" /></Field>
        {err && <p className="rounded-2xl bg-coral-100 px-4 py-3 text-sm font-semibold text-coral-700" role="alert">{err}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : 'Masuk'}</button>
      </form>
      <div className="mt-8 rounded-3xl bg-white p-4 ring-1 ring-line">
        <p className="mb-3 text-sm font-semibold text-ink-soft">Coba dengan akun demo</p>
        <div className="grid grid-cols-2 gap-2">
          {DEMOS.map((d) => (
            <button key={d.label} type="button" onClick={() => setF({ email: d.email, password: d.pw })} className="btn-soft btn-sm justify-start">
              <Icon name="bolt" size={15} />{d.label}
            </button>
          ))}
        </div>
      </div>
    </AuthFrame>
  )
}

export function Register() {
  const { user, register } = useAuth()
  const nav = useNavigate()
  const [sp] = useSearchParams()
  const [role, setRole] = useState(sp.get('role') === 'driver' ? 'driver' : 'customer')
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '' })
  const [v, setV] = useState({ type: 'motor', plate: '', model: '', color: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  if (user) return <Navigate to={homeFor(user.role)} replace />

  const submit = async (e) => {
    e.preventDefault()
    setErr(''); setBusy(true)
    try {
      await register({ ...f, role, vehicle: role === 'driver' ? v : undefined })
      nav('/')
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  return (
    <AuthFrame title="Buat akun baru" sub="Gratis dan selesai dalam satu menit." foot={<>Sudah punya akun? <Link to="/login" className="font-bold text-brand">Masuk</Link></>}>
      <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-2xl bg-white p-1.5 ring-1 ring-line" role="tablist">
        {[['customer', 'Customer', 'user'], ['driver', 'Driver', 'bike']].map(([k, l, i]) => (
          <button key={k} type="button" role="tab" aria-selected={role === k} onClick={() => setRole(k)}
            className={'flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition ' + (role === k ? 'bg-brand text-white shadow-pop' : 'text-mute hover:text-ink')}>
            <Icon name={i} size={17} />{l}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nama lengkap"><input className="field" required minLength={2} maxLength={60} autoComplete="name" value={f.name} onChange={set('name')} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email"><input className="field" type="email" required autoComplete="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="Nomor HP"><input className="field" type="tel" required autoComplete="tel" placeholder="08xxxxxxxxxx" value={f.phone} onChange={set('phone')} /></Field>
        </div>
        <Field label="Password" hint="Minimal 8 karakter."><input className="field" type="password" required minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>

        {role === 'driver' && (
          <fieldset className="space-y-4 rounded-3xl bg-brand-50 p-4">
            <legend className="px-2 text-sm font-bold text-brand">Data kendaraan</legend>
            <div className="grid grid-cols-2 gap-2">
              {[['motor', 'Motor', 'bike'], ['car', 'Mobil', 'car']].map(([k, l, i]) => (
                <button key={k} type="button" onClick={() => setV({ ...v, type: k })} aria-pressed={v.type === k}
                  className={'flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold ring-1 transition ' + (v.type === k ? 'bg-white text-brand ring-brand' : 'bg-white/60 text-mute ring-transparent')}>
                  <Icon name={i} size={18} />{l}
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <input className="field" required placeholder="Plat nomor" maxLength={12} value={v.plate} onChange={(e) => setV({ ...v, plate: e.target.value })} aria-label="Plat nomor" />
              <input className="field" required placeholder="Model (Honda Beat)" maxLength={40} value={v.model} onChange={(e) => setV({ ...v, model: e.target.value })} aria-label="Model kendaraan" />
            </div>
            <input className="field" placeholder="Warna" maxLength={20} value={v.color} onChange={(e) => setV({ ...v, color: e.target.value })} aria-label="Warna" />
            <p className="flex gap-2 text-xs text-ink-soft"><Icon name="info" size={15} className="mt-0.5 shrink-0" />Akun driver aktif setelah disetujui admin.</p>
          </fieldset>
        )}
        {err && <p className="rounded-2xl bg-coral-100 px-4 py-3 text-sm font-semibold text-coral-700" role="alert">{err}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : role === 'driver' ? 'Daftar sebagai driver' : 'Buat akun'}</button>
      </form>
    </AuthFrame>
  )
}
