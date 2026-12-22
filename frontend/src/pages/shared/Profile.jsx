import { useRef, useState } from 'react'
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

function Card({ title, hint, children, className = '' }) {
  return (
    <section className={'rounded-3xl bg-white p-5 ring-1 ring-line ' + className}>
      {title && <h2 className="text-lg font-bold">{title}</h2>}
      {hint && <p className="mt-0.5 text-sm text-mute">{hint}</p>}
      <div className={title ? 'mt-4' : ''}>{children}</div>
    </section>
  )
}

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
    <div className="relative h-24 w-24 shrink-0">
      <div className="grid h-24 w-24 place-items-center overflow-hidden rounded-[28px] bg-brand font-display text-4xl font-extrabold text-white ring-4 ring-white shadow-lift">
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

export default function Profile() {
  const { user, setUser, logout } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const driver = user.role === 'driver'
  const [f, setF] = useState({ name: user.name, phone: user.phone })
  const [v, setV] = useState(user.vehicle || { type: 'motor', plate: '', model: '', color: '' })
  const [busy, setBusy] = useState(false)

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      setUser(await api('/me', { method: 'PATCH', body: { ...f, vehicle: driver ? v : undefined } }))
      toast({ title: 'Profil tersimpan', kind: 'success' })
    } catch (x) { toast({ title: 'Gagal menyimpan', body: x.message, kind: 'error' }) } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-3xl pb-8">
      <PageHead title="Akun" />
      <div className="space-y-4 px-4">
        <Card>
          <div className="flex items-center gap-5">
            <PhotoPicker />
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-2xl font-extrabold leading-tight">{user.name}</p>
              <p className="truncate text-sm text-mute">{user.email}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="chip bg-brand-50 text-brand">{ROLE[user.role] || user.role}</span>
                {driver && <span className="flex items-center gap-1.5"><Stars value={user.rating} size={14} /><span className="text-xs text-mute">{user.rating ? user.rating.toFixed(1) : 'Belum ada rating'}</span></span>}
              </div>
            </div>
          </div>
          {user.role === 'customer' && !user.avatar && (
            <p className="mt-4 flex items-start gap-2 rounded-2xl bg-coral-100 p-3 text-sm text-coral-700" role="alert"><Icon name="camera" size={18} className="mt-0.5 shrink-0" /><span><b>Foto profil wajib.</b> Kamu baru bisa memesan setelah mengunggah foto yang menampakkan wajahmu.</span></p>
          )}
          {user.role === 'customer' && user.avatar && <p className="mt-4 text-sm text-mute">Foto ini dipakai sebagai foto akunmu. Ketuk ikon kamera untuk menggantinya.</p>}
          {driver && <p className="mt-4 text-sm text-mute">Foto akun diambil dari dokumen <b>Foto profil</b>. Menggantinya perlu diperiksa ulang oleh admin, dan kamu offline selama pemeriksaan.</p>}
        </Card>

        <form onSubmit={save} className="space-y-4">
          <Card title="Data diri">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nama"><input className="field" value={f.name} minLength={2} maxLength={60} required onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="Nomor HP"><input className="field" type="tel" value={f.phone} required onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
            </div>
          </Card>
          {driver && (
            <Card title="Kendaraan" hint="Jenis kendaraan menentukan SIM yang diminta dan layanan yang bisa kamu terima.">
              <div className="grid grid-cols-2 gap-2">
                {[['motor', 'Motor', 'bike'], ['car', 'Mobil', 'car']].map(([k, l, i]) => (
                  <button key={k} type="button" aria-pressed={v.type === k} onClick={() => setV({ ...v, type: k })} className={'flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold ring-1 transition ' + (v.type === k ? 'bg-brand-50 text-brand ring-brand' : 'bg-white text-mute ring-line hover:bg-paper')}><Icon name={i} size={18} />{l}</button>
                ))}
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <Field label="Plat nomor"><input className="field" value={v.plate} onChange={(e) => setV({ ...v, plate: e.target.value })} /></Field>
                <Field label="Model"><input className="field" value={v.model} onChange={(e) => setV({ ...v, model: e.target.value })} /></Field>
                <Field label="Warna"><input className="field" value={v.color} onChange={(e) => setV({ ...v, color: e.target.value })} /></Field>
              </div>
            </Card>
          )}
          <button className="btn-primary w-full py-3.5 sm:w-auto sm:px-8" disabled={busy}>{busy ? <Spinner /> : 'Simpan perubahan'}</button>
        </form>

        {driver && <DriverDocs />}
        {driver && <QrisUpload />}
        <button onClick={() => { logout(); nav('/') }} className="btn-danger w-full sm:w-auto"><Icon name="logout" size={18} />Keluar</button>
      </div>
    </div>
  )
}
