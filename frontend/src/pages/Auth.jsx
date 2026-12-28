import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import Icon, { Logo } from '../components/Icon'
import { Field, Spinner } from '../components/UI'
import HeroScene from '../components/HeroScene'
import PasswordInput from '../components/PasswordInput'
import { useAuth, homeFor } from '../context/AppContext'

const CHIPS = [
  { i: 'pin', c: 'bg-white text-brand', l: '74%', t: '63%', dx: 10, dy: 16, d: 7, w: 0 },
  { i: 'star', c: 'bg-sun text-ink', l: '86%', t: '5%', dx: -12, dy: 14, d: 8, w: -2 },
  { i: 'chat', c: 'bg-white text-mint-700', l: '90%', t: '44%', dx: -10, dy: -18, d: 9, w: -4 },
  { i: 'qr', c: 'bg-ink text-white', l: '4%', t: '60%', dx: 14, dy: -14, d: 7.5, w: -1 },
]

function Words({ text, start = 0, step = 70 }) {
  return text.split(' ').map((w, i) => (
    <span key={i} className="mr-[.22em] inline-block overflow-hidden align-bottom pb-[.08em]">
      <span className="lp-word" style={{ animationDelay: start + i * step + 'ms' }}>{w}</span>
    </span>
  ))
}

function AuthFrame({ title, sub, children, foot }) {
  return (
    <div className="grid min-h-full lg:grid-cols-[1fr_1.05fr]">
      <div className="relative hidden overflow-hidden bg-brand p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="lp-drift absolute -left-20 -top-24 h-80 w-80 rounded-full bg-brand-600" />
          <div className="lp-drift absolute -bottom-24 -right-16 h-96 w-96 rounded-full bg-sun/90" style={{ animationDelay: '-7s' }} />
          <div className="lp-drift absolute right-1/4 top-1/3 h-40 w-40 rounded-full bg-white/10 blur-2xl" style={{ animationDelay: '-3s' }} />
          {CHIPS.map((c) => (
            <span key={c.i} className="absolute" style={{ left: c.l, top: c.t }}>
              <span className="lp-pop block" style={{ animationDelay: 900 + Math.abs(c.w) * 200 + 'ms' }}>
                <span className={'lp-fly grid h-12 w-12 place-items-center rounded-2xl shadow-lift ' + c.c} style={{ '--dx': c.dx + 'px', '--dy': c.dy + 'px', animationDuration: c.d + 's', animationDelay: c.w + 's' }}><Icon name={c.i} size={22} /></span>
              </span>
            </span>
          ))}
        </div>
        <Link to="/" className="relative z-10 w-fit"><Logo dark /></Link>
        <div className="relative z-10">
          <p className="font-display text-5xl font-extrabold leading-[1.05]"><Words text="Kampus bergerak" /><br /><Words text="lebih cepat." start={200} /></p>
          <p className="lp-rise mt-5 max-w-sm text-lg text-white/80" style={{ animationDelay: '600ms' }}>Pesan, pantau, dan bayar dalam satu aplikasi buatan untuk lingkungan kampus.</p>
        </div>
        <div className="lp-rise relative z-10 mx-auto w-full" style={{ animationDelay: '400ms', maxWidth: 'min(100%, 62vh)' }}>
          <HeroScene hud={false} />
        </div>
        <p className="relative z-10 text-sm text-white/70">Peta gratis dari OpenStreetMap.</p>
      </div>
      <div className="flex flex-col px-5 py-8 sm:px-12">
        <Link to="/" className="lp-rise mb-8 lg:hidden"><Logo /></Link>
        <div className="m-auto w-full max-w-md">
          <div className="lp-rise"><h1 className="text-3xl font-extrabold">{title}</h1><p className="mb-7 mt-1.5 text-mute">{sub}</p></div>
          {children}
          <p className="lp-rise mt-6 text-center text-sm text-mute" style={{ animationDelay: '900ms' }}>{foot}</p>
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
  const [shake, setShake] = useState(0)
  if (user) return <Navigate to={homeFor(user.role)} replace />

  const submit = async (e) => {
    e.preventDefault()
    setErr(''); setBusy(true)
    try { await login(f.email, f.password); nav('/') } catch (x) { setErr(x.message); setShake((n) => n + 1) } finally { setBusy(false) }
  }
  return (
    <AuthFrame title="Selamat datang kembali" sub="Masuk untuk melanjutkan perjalananmu." foot={<>Belum punya akun? <Link to="/register" className="font-bold text-brand">Daftar</Link></>}>
      <form onSubmit={submit} className="lp-stagger space-y-4">
        <Field label="Email"><input className="field" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="nama@kampus.ac.id" /></Field>
        <Field label="Password"><PasswordInput autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="Password kamu" /></Field>
        {err && <p key={shake} className="lp-shake rounded-2xl bg-coral-100 px-4 py-3 text-sm font-semibold text-coral-700" role="alert">{err}</p>}
        <button className="btn-primary lp-shine w-full" disabled={busy}>{busy ? <Spinner /> : 'Masuk'}</button>
      </form>
      <div className="lp-rise mt-8 rounded-3xl bg-white p-4 ring-1 ring-line" style={{ animationDelay: '750ms' }}>
        <p className="mb-3 text-sm font-semibold text-ink-soft">Coba dengan akun demo</p>
        <div className="grid grid-cols-2 gap-2">
          {DEMOS.map((d) => (
            <button key={d.label} type="button" onClick={() => setF({ email: d.email, password: d.pw })} className="btn-soft btn-sm justify-start transition-transform active:scale-95 hover:-translate-y-0.5">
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
  const [shake, setShake] = useState(0)
  if (user) return <Navigate to={homeFor(user.role)} replace />

  const submit = async (e) => {
    e.preventDefault()
    setErr(''); setBusy(true)
    try {
      await register({ ...f, role, vehicle: role === 'driver' ? v : undefined })
      nav('/')
    } catch (x) { setErr(x.message); setShake((n) => n + 1) } finally { setBusy(false) }
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  return (
    <AuthFrame title="Buat akun baru" sub="Gratis dan selesai dalam satu menit." foot={<>Sudah punya akun? <Link to="/login" className="font-bold text-brand">Masuk</Link></>}>
      <div className="lp-rise relative mb-5 grid grid-cols-2 gap-1.5 rounded-2xl bg-white p-1.5 ring-1 ring-line" role="tablist" style={{ animationDelay: '80ms' }}>
        <span className="lp-tab absolute inset-y-1.5 left-1.5 w-[calc(50%-9px)] rounded-xl bg-brand shadow-pop" style={{ transform: role === 'driver' ? 'translateX(calc(100% + 6px))' : 'none' }} aria-hidden="true" />
        {[['customer', 'Customer', 'user'], ['driver', 'Driver', 'bike']].map(([k, l, i]) => (
          <button key={k} type="button" role="tab" aria-selected={role === k} onClick={() => setRole(k)}
            className={'relative z-10 flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition-colors duration-300 ' + (role === k ? 'text-white' : 'text-mute hover:text-ink')}>
            <Icon name={i} size={17} />{l}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="lp-stagger space-y-4">
        <Field label="Nama lengkap"><input className="field" required minLength={2} maxLength={60} autoComplete="name" value={f.name} onChange={set('name')} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email"><input className="field" type="email" required autoComplete="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="Nomor HP"><input className="field" type="tel" required autoComplete="tel" placeholder="08xxxxxxxxxx" value={f.phone} onChange={set('phone')} /></Field>
        </div>
        <Field label="Password" hint="Minimal 8 karakter."><PasswordInput meter required minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>

        {role === 'driver' && (
          <fieldset className="lp-rise space-y-4 rounded-3xl bg-brand-50 p-4">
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
        {err && <p key={shake} className="lp-shake rounded-2xl bg-coral-100 px-4 py-3 text-sm font-semibold text-coral-700" role="alert">{err}</p>}
        <button className="btn-primary lp-shine w-full" disabled={busy}>{busy ? <Spinner /> : role === 'driver' ? 'Daftar sebagai driver' : 'Buat akun'}</button>
      </form>
    </AuthFrame>
  )
}
