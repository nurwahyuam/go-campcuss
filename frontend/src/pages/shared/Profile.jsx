import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon'
import { PageHead } from '../../components/Layouts'
import { Avatar, Field, Spinner, Stars } from '../../components/UI'
import QrisUpload from '../../components/QrisUpload'
import DriverDocs from '../../components/DriverDocs'
import { api } from '../../services/api'
import { useAuth, useToast } from '../../context/AppContext'

export default function Profile() {
  const { user, setUser, logout } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [f, setF] = useState({ name: user.name, phone: user.phone })
  const [v, setV] = useState(user.vehicle || { type: 'motor', plate: '', model: '', color: '' })
  const [busy, setBusy] = useState(false)

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      setUser(await api('/me', { method: 'PATCH', body: { ...f, vehicle: user.role === 'driver' ? v : undefined } }))
      toast({ title: 'Profil tersimpan', kind: 'success' })
    } catch (x) { toast({ title: 'Gagal menyimpan', body: x.message, kind: 'error' }) } finally { setBusy(false) }
  }
  return (
    <div className="mx-auto max-w-3xl pb-8">
      <PageHead title="Akun" />
      <div className="px-4">
        <div className="mb-5 flex items-center gap-4 rounded-3xl bg-white p-5 ring-1 ring-line">
          <Avatar name={user.name} size={60} />
          <div className="min-w-0">
            <p className="truncate font-display text-xl font-bold">{user.name}</p>
            <p className="truncate text-sm text-mute">{user.email}</p>
            {user.role === 'driver' && <div className="mt-1 flex items-center gap-2"><Stars value={user.rating} size={14} /><span className="text-xs text-mute">{user.rating ? user.rating.toFixed(1) : 'Belum ada rating'}</span></div>}
          </div>
        </div>
        <form onSubmit={save} className="space-y-4 rounded-3xl bg-white p-5 ring-1 ring-line">
          <Field label="Nama"><input className="field" value={f.name} minLength={2} maxLength={60} required onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Nomor HP"><input className="field" type="tel" value={f.phone} required onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          {user.role === 'driver' && (
            <fieldset className="space-y-3 rounded-2xl bg-brand-50 p-4">
              <legend className="px-1 text-sm font-bold text-brand">Kendaraan</legend>
              <div className="grid grid-cols-2 gap-2">
                {[['motor', 'Motor', 'bike'], ['car', 'Mobil', 'car']].map(([k, l, i]) => (
                  <button key={k} type="button" aria-pressed={v.type === k} onClick={() => setV({ ...v, type: k })} className={'flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold ring-1 ' + (v.type === k ? 'bg-white text-brand ring-brand' : 'bg-white/60 text-mute ring-transparent')}><Icon name={i} size={17} />{l}</button>
                ))}
              </div>
              <input className="field" placeholder="Plat nomor" value={v.plate} onChange={(e) => setV({ ...v, plate: e.target.value })} aria-label="Plat nomor" />
              <input className="field" placeholder="Model" value={v.model} onChange={(e) => setV({ ...v, model: e.target.value })} aria-label="Model" />
              <input className="field" placeholder="Warna" value={v.color} onChange={(e) => setV({ ...v, color: e.target.value })} aria-label="Warna" />
            </fieldset>
          )}
          <button className="btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : 'Simpan perubahan'}</button>
        </form>
        {user.role === 'driver' && <DriverDocs />}
        {user.role === 'driver' && <QrisUpload />}
        <button onClick={() => { logout(); nav('/') }} className="btn-danger mt-5 w-full"><Icon name="logout" size={18} />Keluar</button>
      </div>
    </div>
  )
}
