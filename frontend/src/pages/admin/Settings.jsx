import { useEffect, useState } from 'react'
import Icon from '../../components/Icon'
import { PageHead } from '../../components/Layouts'
import MapView from '../../components/MapView'
import { Field, Modal, PageLoader, Spinner } from '../../components/UI'
import { api } from '../../services/api'
import { useToast } from '../../context/AppContext'

const num = (v) => (v === '' ? '' : Number(v))

export default function Settings() {
  const toast = useToast()
  const [s, setS] = useState(null)
  const [locs, setLocs] = useState([])
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState(null) // location being edited/added

  const load = () => api('/admin/settings').then((d) => { setS(d.settings); setLocs(d.locations) })
  useEffect(() => { load() }, [])
  if (!s) return <PageLoader />

  const up = (k) => (e) => setS({ ...s, [k]: e.target.type === 'number' ? num(e.target.value) : e.target.value })
  const upSvc = (i, k, v) => setS({ ...s, services: s.services.map((x, j) => (j === i ? { ...x, [k]: v } : x)) })

  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    try { setS(await api('/admin/settings', { method: 'PUT', body: s })); toast({ title: 'Pengaturan tersimpan', kind: 'success' }) }
    catch (x) { toast({ title: 'Gagal menyimpan', body: x.message, kind: 'error' }) } finally { setBusy(false) }
  }
  const saveLoc = async (e) => {
    e.preventDefault()
    try {
      const body = { name: edit.name, category: edit.category, lat: Number(edit.lat), lng: Number(edit.lng) }
      edit.id ? await api(`/admin/locations/${edit.id}`, { method: 'PUT', body }) : await api('/admin/locations', { method: 'POST', body })
      setEdit(null); load(); toast({ title: 'Lokasi tersimpan', kind: 'success' })
    } catch (x) { toast({ title: x.message, kind: 'error' }) }
  }
  const delLoc = async (l) => { try { await api(`/admin/locations/${l.id}`, { method: 'DELETE' }); load() } catch (x) { toast({ title: x.message, kind: 'error' }) } }

  return (
    <div className="mx-auto max-w-4xl pb-12">
      <PageHead title="Pengaturan" sub="Tarif, area layanan, dan lokasi kampus." />
      <form onSubmit={save} className="space-y-4 px-5">
        <section className="card space-y-4">
          <h2 className="text-lg font-bold">Umum</h2>
          <Field label="Nama kampus"><input className="field" value={s.campus_name} onChange={up('campus_name')} maxLength={60} /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Latitude pusat peta"><input className="field" type="number" step="any" value={s.center_lat} onChange={up('center_lat')} /></Field>
            <Field label="Longitude pusat peta"><input className="field" type="number" step="any" value={s.center_lng} onChange={up('center_lng')} /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Biaya layanan platform (%)" hint="Dipotong dari tarif untuk setiap pesanan selesai."><input className="field" type="number" min="0" max="50" value={s.platform_fee_pct} onChange={up('platform_fee_pct')} /></Field>
            <Field label="Radius pencarian driver (km)"><input className="field" type="number" step="0.5" min="0.5" value={s.search_radius_km} onChange={up('search_radius_km')} /></Field>
            <Field label="Batas waktu cari driver (detik)"><input className="field" type="number" min="30" value={s.search_timeout_sec} onChange={up('search_timeout_sec')} /></Field>
            <Field label="Jarak maksimum pesanan (km)"><input className="field" type="number" min="1" value={s.max_distance_km} onChange={up('max_distance_km')} /></Field>
            <Field label="Minimal top up (Rp)"><input className="field" type="number" value={s.min_topup} onChange={up('min_topup')} /></Field>
            <Field label="Minimal penarikan (Rp)"><input className="field" type="number" value={s.min_withdraw} onChange={up('min_withdraw')} /></Field>
          </div>
          <Field label="Instruksi top up manual (tampil ke pengguna)"><textarea className="field min-h-24" maxLength={600} value={s.topup_instructions} onChange={up('topup_instructions')} /></Field>
        </section>

        <section className="card space-y-4">
          <h2 className="text-lg font-bold">Layanan dan tarif</h2>
          {s.services.map((v, i) => (
            <div key={v.key} className="rounded-2xl bg-paper p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2"><Icon name={v.vehicle === 'car' ? 'car' : 'bike'} className="text-brand" /><input className="field !w-52 !py-2 font-bold" value={v.name} onChange={(e) => upSvc(i, 'name', e.target.value)} aria-label="Nama layanan" /></div>
                <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-4 w-4 accent-brand" checked={v.enabled} onChange={(e) => upSvc(i, 'enabled', e.target.checked)} />Aktif</label>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Field label="Tarif dasar"><input className="field !py-2" type="number" min="0" value={v.base} onChange={(e) => upSvc(i, 'base', num(e.target.value))} /></Field>
                <Field label="Per km"><input className="field !py-2" type="number" min="0" value={v.per_km} onChange={(e) => upSvc(i, 'per_km', num(e.target.value))} /></Field>
                <Field label="Minimum"><input className="field !py-2" type="number" min="0" value={v.min} onChange={(e) => upSvc(i, 'min', num(e.target.value))} /></Field>
              </div>
            </div>
          ))}
        </section>
        <button className="btn-primary w-full py-3.5 sm:w-auto" disabled={busy}>{busy ? <Spinner /> : 'Simpan pengaturan'}</button>
      </form>

      <section className="card mx-5 mt-6">
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold">Lokasi kampus</h2><button className="btn-soft btn-sm" onClick={() => setEdit({ name: '', category: 'Gedung', lat: s.center_lat, lng: s.center_lng })}><Icon name="plus" size={16} />Tambah</button></div>
        <ul className="divide-y divide-line">
          {locs.map((l) => (
            <li key={l.id} className="flex items-center gap-3 py-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand"><Icon name="pin" size={18} /></span>
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{l.name}</p><p className="text-xs text-mute">{l.category} · {l.lat.toFixed(5)}, {l.lng.toFixed(5)}</p></div>
              <button className="grid h-9 w-9 place-items-center rounded-xl text-mute hover:bg-paper" onClick={() => setEdit(l)} aria-label={`Ubah ${l.name}`}><Icon name="edit" size={17} /></button>
              <button className="grid h-9 w-9 place-items-center rounded-xl text-coral-700 hover:bg-coral-100" onClick={() => delLoc(l)} aria-label={`Hapus ${l.name}`}><Icon name="trash" size={17} /></button>
            </li>
          ))}
        </ul>
      </section>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Ubah lokasi' : 'Tambah lokasi'} wide>
        {edit && (
          <form onSubmit={saveLoc} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nama"><input className="field" required maxLength={60} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="Kategori"><input className="field" maxLength={30} value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })} /></Field>
            </div>
            <p className="text-sm text-mute">Ketuk peta untuk menentukan titik.</p>
            <div className="h-64 overflow-hidden rounded-2xl ring-1 ring-line">
              <MapView center={{ lat: Number(edit.lat), lng: Number(edit.lng) }} zoom={17} markers={[{ id: 'x', kind: 'drop', lat: Number(edit.lat), lng: Number(edit.lng) }]} onClick={(p) => setEdit({ ...edit, lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) })} controls />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Latitude"><input className="field" type="number" step="any" required value={edit.lat} onChange={(e) => setEdit({ ...edit, lat: e.target.value })} /></Field>
              <Field label="Longitude"><input className="field" type="number" step="any" required value={edit.lng} onChange={(e) => setEdit({ ...edit, lng: e.target.value })} /></Field>
            </div>
            <button className="btn-primary w-full">Simpan lokasi</button>
          </form>
        )}
      </Modal>
    </div>
  )
}
