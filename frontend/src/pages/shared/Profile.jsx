import { useRef, useState } from 'react'
import SettingsPanel from './Settings'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon'
import { PageHead } from '../../components/Layouts'
import { Field, Spinner, Stars } from '../../components/UI'
import QrisUpload from '../../components/QrisUpload'
import DriverDocs from '../../components/DriverDocs'
import { api } from '../../services/api'
import { useAuth, useToast } from '../../context/AppContext'
import { toDataUrl } from '../../utils/image'

const ROLE = { customer: 'Customer', driver: 'Driver', admin: 'Admin' }

/** Big round photo with a camera button. Customers upload it here; for drivers it is their "Foto profil" document. */
function PhotoPicker() {
  const { user, setUser } = useAuth()
  const toast = useToast()
  const input = useRef(null)
  const [busy, setBusy] = useState(false)
  const driver = user.role === 'driver'

  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setBusy(true)
    try {
      if (driver) {
        setUser(await api('/driver/docs/photo', { method: 'PUT', body: { image: await toDataUrl(f, 480) } }))
        toast({ title: 'Foto diganti', body: 'Admin akan memeriksa foto barumu. Kamu offline sampai disetujui.', kind: 'info' })
      } else {
        setUser(await api('/me/avatar', { method: 'PUT', body: { image: await toDataUrl(f, 320) } }))
        toast({ title: 'Foto profil tersimpan', kind: 'success' })
      }
    } catch (x) { toast({ title: 'Foto belum bisa dipakai', body: x.message, kind: 'error' }) } finally { setBusy(false) }
  }

  return (
    <div className="relative h-24 w-24 shrink-0 lg:h-28 lg:w-28">
      <div className="grid h-full w-full place-items-center overflow-hidden rounded-[28px] bg-brand font-display text-4xl font-extrabold text-white ring-4 ring-white shadow-lift">
        {user.avatar ? <img src={user.avatar} alt={`Foto profil ${user.name}`} className="h-full w-full object-cover" /> : user.name.trim().slice(0, 1).toUpperCase()}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pick} aria-label="Pilih foto profil" />
      <button type="button" disabled={busy} onClick={() => input.current?.click()} aria-label={user.avatar ? 'Ganti foto profil' : 'Unggah foto profil'}
        className="absolute -bottom-1 -right-1 grid h-10 w-10 place-items-center rounded-full bg-ink text-white shadow-lift ring-4 ring-white transition hover:bg-brand disabled:opacity-60">
        {busy ? <Spinner /> : <Icon name="camera" size={18} />}
      </button>
    </div>
  )
}

export default function Profile({ initial = '' }) {
  const { user, setUser, logout } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const driver = user.role === 'driver'
  const [f, setF] = useState({ name: user.name, phone: user.phone })
  const [v, setV] = useState(user.vehicle || { type: 'motor', plate: '', model: '', color: '' })
  const [busy, setBusy] = useState(false)
  // the right side swaps between profile and settings without leaving the page
  const [view, setView] = useState(() => (initial === 'settings' || window.location.hash === '#pengaturan' ? 'settings' : 'profile'))
  const show = (v, anchor = '') => {
    try { window.history.replaceState(null, '', anchor ? '#' + anchor : v === 'settings' ? '#pengaturan' : window.location.pathname.replace(/\/settings$/, '/profile')) } catch { /* ignore */ }
    setView(v)
    if (anchor) setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ block: 'start' }), 80)
    else window.scrollTo?.({ top: 0 })
  }

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      setUser(await api('/me', { method: 'PATCH', body: { ...f, vehicle: driver ? v : undefined } }))
      toast({ title: 'Profil tersimpan', kind: 'success' })
    } catch (x) { toast({ title: 'Gagal menyimpan', body: x.message, kind: 'error' }) } finally { setBusy(false) }
  }

  const field = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const veh = (k) => (e) => setV({ ...v, [k]: e.target.value })

  return (
    <div className="mx-auto max-w-5xl pb-10">
      <PageHead title="Akun" />
      <div className="grid gap-5 px-5 lg:grid-cols-[300px_1fr] lg:items-start">
        {/* identity: sits on the left on large screens, on top on phones */}
        <aside className="rounded-3xl bg-white p-5 ring-1 ring-line lg:sticky lg:top-6">
          <div className="flex items-center gap-5 lg:flex-col lg:text-center">
            <PhotoPicker />
            <div className="min-w-0 flex-1 lg:w-full">
              <p className="truncate font-display text-2xl font-extrabold leading-tight">{user.name}</p>
              <p className="truncate text-sm text-mute">{user.email}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 lg:justify-center">
                <span className="chip bg-brand-50 text-brand">{ROLE[user.role] || user.role}</span>
                {driver && (user.rating > 0
                  ? <span className="flex items-center gap-1.5"><Stars value={user.rating} size={14} /><span className="text-xs font-semibold text-mute">{user.rating.toFixed(1)}</span></span>
                  : <span className="text-xs text-mute">Belum ada rating</span>)}
              </div>
            </div>
          </div>
          {user.role === 'customer' && !user.avatar && (
            <p className="mt-4 flex items-start gap-2 rounded-2xl bg-coral-100 p-3 text-left text-sm text-coral-700" role="alert"><Icon name="camera" size={18} className="mt-0.5 shrink-0" /><span><b>Foto profil wajib.</b> Kamu baru bisa memesan setelah mengunggah foto yang menampakkan wajahmu.</span></p>
          )}
          {user.role === 'customer' && user.avatar && <p className="mt-4 text-sm text-mute lg:text-center">Ketuk ikon kamera untuk mengganti foto akunmu.</p>}
          {driver && <p className="mt-4 text-sm text-mute lg:text-center">Foto akun diambil dari dokumen <b>Foto profil</b>. Menggantinya perlu diperiksa ulang oleh admin, dan kamu offline selama pemeriksaan.</p>}
          <div className="mt-5 grid grid-cols-2 gap-2 border-t border-line pt-5">
            <button type="button" aria-pressed={view === 'settings'} className={'btn-sm justify-center ' + (view === 'settings' ? 'btn-primary' : 'btn-soft')} onClick={() => show(view === 'settings' ? 'profile' : 'settings')}><Icon name={view === 'settings' ? 'user' : 'sliders'} size={16} />{view === 'settings' ? 'Profil' : 'Pengaturan'}</button>
            <button type="button" className="btn-danger btn-sm justify-center" onClick={() => { logout(); nav('/') }}><Icon name="logout" size={16} />Keluar</button>
          </div>
        </aside>

        {view === 'settings' ? <SettingsPanel onProfile={(anchor) => show('profile', anchor)} /> : (
        <div className="space-y-5">
          <form onSubmit={save} className="rounded-3xl bg-white p-5 ring-1 ring-line">
            <h2 className="text-lg font-bold">Data diri</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Nama"><input className="field" value={f.name} minLength={2} maxLength={60} required onChange={field('name')} /></Field>
              <Field label="Nomor HP"><input className="field" type="tel" value={f.phone} required onChange={field('phone')} /></Field>
            </div>

            {driver && (
              <>
                <hr className="my-6 border-line" />
                <h2 className="text-lg font-bold">Kendaraan</h2>
                <p className="mt-0.5 text-sm text-mute">Jenis kendaraan menentukan SIM yang diminta dan layanan yang bisa kamu terima.</p>
                <div className="mt-4 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Jenis kendaraan">
                  {[['motor', 'Motor', 'bike'], ['car', 'Mobil', 'car']].map(([k, l, i]) => (
                    <button key={k} type="button" role="radio" aria-checked={v.type === k} onClick={() => setV({ ...v, type: k })} className={'flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold ring-1 transition ' + (v.type === k ? 'bg-brand-50 text-brand ring-brand' : 'bg-white text-mute ring-line hover:bg-paper')}><Icon name={i} size={18} />{l}</button>
                  ))}
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  <Field label="Plat nomor"><input className="field" value={v.plate} onChange={veh('plate')} /></Field>
                  <Field label="Model"><input className="field" value={v.model} onChange={veh('model')} /></Field>
                  <Field label="Warna"><input className="field" value={v.color} onChange={veh('color')} /></Field>
                </div>
              </>
            )}

            <div className="mt-6 flex justify-end border-t border-line pt-5">
              <button className="btn-primary w-full sm:w-auto sm:px-8" disabled={busy}>{busy ? <Spinner /> : 'Simpan perubahan'}</button>
            </div>
          </form>

          {driver && <DriverDocs />}
          {driver && <QrisUpload />}
        </div>
        )}
      </div>
    </div>
  )
}
