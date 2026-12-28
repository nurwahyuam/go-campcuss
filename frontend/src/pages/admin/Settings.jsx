import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import { PageHead } from '../../components/Layouts'
import LocationPhoto, { locImageUrl } from '../../components/LocationPhoto'
import MapView from '../../components/MapView'
import PayInfoEditor from '../../components/PayInfoEditor'
import { Field, Modal, PageLoader, Spinner } from '../../components/UI'
import { api } from '../../services/api'
import { useToast } from '../../context/AppContext'
import { toDataUrl } from '../../utils/image'

const num = (v) => (v === '' ? '' : Number(v))

const TABS = [
  { id: 'umum', label: 'Umum', icon: 'list' },
  { id: 'tarif', label: 'Layanan & tarif', icon: 'bike' },
  { id: 'bayar', label: 'Pembayaran', icon: 'wallet' },
  { id: 'lokasi', label: 'Lokasi kampus', icon: 'pin' },
]
const SAVES = ['umum', 'tarif', 'bayar'] // tabs whose fields are saved by the bottom bar

function Group({ title, hint, children }) {
  return (
    <section className="card">
      <h2 className="text-lg font-bold">{title}</h2>
      {hint && <p className="mt-0.5 text-sm text-mute">{hint}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  )
}

export default function Settings() {
  const toast = useToast()
  const [s, setS] = useState(null)
  const [saved, setSaved] = useState('')
  const [locs, setLocs] = useState([])
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState(null) // location being edited/added; edit.photo = new photo (data URL) or null to remove, undefined to keep
  const [imgV, setImgV] = useState(1) // bumps after a photo changes, so thumbnails reload
  const photoInput = useRef(null)
  const [tab, setTab] = useState(() => { const h = window.location.hash.slice(1); return TABS.some((t) => t.id === h) ? h : 'umum' })

  const load = () => api('/admin/settings').then((d) => { setS(d.settings); setSaved(JSON.stringify(d.settings)); setLocs(d.locations) })
  useEffect(() => { load() }, [])
  const dirty = useMemo(() => !!s && JSON.stringify(s) !== saved, [s, saved])
  useEffect(() => { // warn before leaving with unsaved changes
    if (!dirty) return
    const f = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', f)
    return () => window.removeEventListener('beforeunload', f)
  }, [dirty])
  if (!s) return <PageLoader />

  const go = (id) => { setTab(id); try { window.history.replaceState(null, '', '#' + id) } catch { /* ignore */ } }
  const up = (k) => (e) => setS({ ...s, [k]: e.target.type === 'number' ? num(e.target.value) : e.target.value })
  const upSvc = (i, k, v) => setS({ ...s, services: s.services.map((x, j) => (j === i ? { ...x, [k]: v } : x)) })

  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    try { const d = await api('/admin/settings', { method: 'PUT', body: s }); setS(d); setSaved(JSON.stringify(d)); toast({ title: 'Pengaturan tersimpan', kind: 'success' }) }
    catch (x) { toast({ title: 'Gagal menyimpan', body: x.message, kind: 'error' }) } finally { setBusy(false) }
  }
  const saveLoc = async (e) => {
    e.preventDefault()
    try {
      const body = { name: edit.name, category: edit.category, lat: Number(edit.lat), lng: Number(edit.lng) }
      const saved = edit.id ? await api(`/admin/locations/${edit.id}`, { method: 'PUT', body }) : await api('/admin/locations', { method: 'POST', body })
      try {
        if (edit.photo) await api(`/admin/locations/${saved.id}/image`, { method: 'PUT', body: { image: edit.photo } })
        else if (edit.photo === null && edit.has_image) await api(`/admin/locations/${saved.id}/image`, { method: 'DELETE' })
      } catch (x) { toast({ title: 'Lokasi tersimpan, tapi foto gagal diunggah', body: x.message, kind: 'error' }) }
      setEdit(null); setImgV((n) => n + 1); const d = await api('/admin/settings'); setLocs(d.locations); toast({ title: 'Lokasi tersimpan', kind: 'success' })
    } catch (x) { toast({ title: x.message, kind: 'error' }) }
  }
  const pickPhoto = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try { setEdit((cur) => ({ ...cur, photo: undefined, photoBusy: true })); const url = await toDataUrl(file, 960); setEdit((cur) => ({ ...cur, photo: url, photoBusy: false })) }
    catch (x) { setEdit((cur) => ({ ...cur, photoBusy: false })); toast({ title: 'Foto belum bisa dipakai', body: x.message, kind: 'error' }) }
  }
  const delLoc = async (l) => { try { await api(`/admin/locations/${l.id}`, { method: 'DELETE' }); const d = await api('/admin/settings'); setLocs(d.locations) } catch (x) { toast({ title: x.message, kind: 'error' }) } }

  return (
    <div className="mx-auto max-w-4xl pb-12">
      <PageHead title="Pengaturan" sub="Atur kampus, tarif, pembayaran, dan lokasi." />

      <div className="sticky top-0 z-20 -mt-1 bg-paper/95 px-5 pb-3 pt-1 backdrop-blur">
        <div role="tablist" aria-label="Bagian pengaturan" className="flex gap-1.5 overflow-x-auto rounded-2xl bg-white p-1.5 ring-1 ring-line [scrollbar-width:none]">
          {TABS.map((t) => (
            <button key={t.id} role="tab" id={'tab-' + t.id} aria-selected={tab === t.id} aria-controls={'panel-' + t.id} onClick={() => go(t.id)}
              className={'flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ' + (tab === t.id ? 'bg-brand text-white shadow-pop' : 'text-mute hover:bg-paper hover:text-ink')}>
              <Icon name={t.icon} size={16} />{t.label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={save} className="space-y-4 px-5">
        {tab === 'umum' && (
          <div role="tabpanel" id="panel-umum" aria-labelledby="tab-umum" className="space-y-4">
            <Group title="Kampus dan peta" hint="Nama yang tampil di aplikasi dan titik awal peta.">
              <Field label="Nama kampus"><input className="field" value={s.campus_name} onChange={up('campus_name')} maxLength={60} /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Latitude pusat peta"><input className="field" type="number" step="any" value={s.center_lat} onChange={up('center_lat')} /></Field>
                <Field label="Longitude pusat peta"><input className="field" type="number" step="any" value={s.center_lng} onChange={up('center_lng')} /></Field>
              </div>
            </Group>
            <Group title="Aturan pesanan" hint="Berlaku untuk semua layanan.">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Biaya layanan platform (%)" hint="Dipotong dari tarif tiap pesanan selesai, lalu dicatat sebagai tanggungan driver."><input className="field" type="number" min="0" max="50" value={s.platform_fee_pct} onChange={up('platform_fee_pct')} /></Field>
                <Field label="Jarak maksimum pesanan (km)"><input className="field" type="number" min="1" value={s.max_distance_km} onChange={up('max_distance_km')} /></Field>
                <Field label="Radius pencarian driver (km)"><input className="field" type="number" step="0.5" min="0.5" value={s.search_radius_km} onChange={up('search_radius_km')} /></Field>
                <Field label="Batas waktu cari driver (detik)"><input className="field" type="number" min="30" value={s.search_timeout_sec} onChange={up('search_timeout_sec')} /></Field>
              </div>
            </Group>
          </div>
        )}

        {tab === 'tarif' && (
          <div role="tabpanel" id="panel-tarif" aria-labelledby="tab-tarif" className="space-y-4">
            {s.services.map((v, i) => (
              <section key={v.key} className={'card transition ' + (v.enabled ? '' : 'opacity-70')}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand"><Icon name={v.vehicle === 'car' ? 'car' : 'bike'} /></span>
                    <input className="field !w-56 max-w-full !py-2 font-bold" value={v.name} onChange={(e) => upSvc(i, 'name', e.target.value)} aria-label="Nama layanan" />
                  </div>
                  <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-4 w-4 accent-brand" checked={v.enabled} onChange={(e) => upSvc(i, 'enabled', e.target.checked)} />{v.enabled ? 'Aktif' : 'Nonaktif'}</label>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Tarif dasar (Rp)"><input className="field" type="number" min="0" value={v.base} onChange={(e) => upSvc(i, 'base', num(e.target.value))} /></Field>
                  <Field label="Per km (Rp)"><input className="field" type="number" min="0" value={v.per_km} onChange={(e) => upSvc(i, 'per_km', num(e.target.value))} /></Field>
                  <Field label="Tarif minimum (Rp)"><input className="field" type="number" min="0" value={v.min} onChange={(e) => upSvc(i, 'min', num(e.target.value))} /></Field>
                </div>
              </section>
            ))}
          </div>
        )}

        {tab === 'bayar' && (
          <div role="tabpanel" id="panel-bayar" aria-labelledby="tab-bayar" className="space-y-4">
            <Group title="Pesan untuk driver" hint="Tampil di halaman Tanggungan driver, di atas tujuan pembayaran.">
              <Field label="Instruksi bayar tanggungan"><textarea className="field min-h-24" maxLength={600} value={s.topup_instructions} onChange={up('topup_instructions')} /></Field>
              <p className="text-xs text-mute">Disimpan lewat tombol "Simpan perubahan" di bawah.</p>
            </Group>
          </div>
        )}

        {SAVES.includes(tab) && (
          <div className="sticky bottom-3 z-10 flex items-center justify-between gap-3 rounded-2xl bg-ink px-4 py-3 text-white shadow-lift">
            <p className="text-sm font-semibold" role="status">{dirty ? 'Ada perubahan yang belum disimpan' : 'Semua perubahan sudah tersimpan'}</p>
            <div className="flex gap-2">
              {dirty && <button type="button" className="btn-sm rounded-xl px-3.5 py-2 text-sm font-bold text-white/80 hover:bg-white/10" onClick={() => setS(JSON.parse(saved))}>Batalkan</button>}
              <button className="btn-primary btn-sm" disabled={busy || !dirty}>{busy ? <Spinner /> : 'Simpan perubahan'}</button>
            </div>
          </div>
        )}
      </form>

      {tab === 'bayar' && <div className="mt-4 px-5"><PayInfoEditor initial={s} /></div>}

      {tab === 'lokasi' && (
        <section role="tabpanel" id="panel-lokasi" aria-labelledby="tab-lokasi" className="card mx-5">
          <div className="mb-1 flex items-center justify-between gap-3"><h2 className="text-lg font-bold">Lokasi kampus</h2><button className="btn-soft btn-sm" onClick={() => setEdit({ name: '', category: 'Gedung', lat: s.center_lat, lng: s.center_lng })}><Icon name="plus" size={16} />Tambah lokasi</button></div>
          <p className="mb-3 text-sm text-mute">Titik yang bisa dipilih customer sebagai jemput atau tujuan. Foto gedung tampil di rekomendasi tujuan customer.</p>
          {locs.length === 0 && <p className="rounded-2xl bg-paper p-6 text-center text-sm text-mute">Belum ada lokasi. Tambahkan gedung, gerbang, atau fasilitas kampus.</p>}
          <ul className="divide-y divide-line">
            {locs.map((l) => (
              <li key={l.id} className="flex items-center gap-3 py-3">
                <LocationPhoto loc={l} v={imgV} className="h-14 w-14 shrink-0 rounded-xl" iconSize={20} />
                <div className="min-w-0 flex-1"><p className="truncate font-semibold">{l.name}</p><p className="truncate text-xs text-mute">{l.category} · {l.lat.toFixed(5)}, {l.lng.toFixed(5)}</p></div>
                <button className="grid h-9 w-9 place-items-center rounded-xl text-mute hover:bg-paper" onClick={() => setEdit(l)} aria-label={`Ubah ${l.name}`}><Icon name="edit" size={17} /></button>
                <button className="grid h-9 w-9 place-items-center rounded-xl text-coral-700 hover:bg-coral-100" onClick={() => delLoc(l)} aria-label={`Hapus ${l.name}`}><Icon name="trash" size={17} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Ubah lokasi' : 'Tambah lokasi'} wide>
        {edit && (
          <form onSubmit={saveLoc} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nama"><input className="field" required maxLength={60} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="Kategori"><input className="field" maxLength={30} value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })} /></Field>
            </div>
            <div>
              <p className="mb-1.5 text-sm font-semibold">Foto lokasi</p>
              {(() => {
                const shown = edit.photo ? edit.photo : edit.photo === null || !edit.has_image ? '' : locImageUrl(edit.id, imgV)
                return (
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="grid h-28 w-44 shrink-0 place-items-center overflow-hidden rounded-2xl bg-paper ring-1 ring-line">
                      {edit.photoBusy ? <Spinner /> : shown ? <img src={shown} alt="Pratinjau foto lokasi" className="h-full w-full object-cover" /> : <span className="px-3 text-center text-xs text-mute">Belum ada foto</span>}
                    </div>
                    <div className="space-y-2">
                      <input ref={photoInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pickPhoto} aria-label="Pilih foto lokasi" />
                      <button type="button" className="btn-soft btn-sm" onClick={() => photoInput.current?.click()}><Icon name="image" size={16} />{shown ? 'Ganti foto' : 'Unggah foto'}</button>
                      {shown && <button type="button" className="btn-ghost btn-sm block" onClick={() => setEdit({ ...edit, photo: null })}>Hapus foto</button>}
                      <p className="max-w-[16rem] text-xs text-mute">JPG, PNG, atau WebP. Otomatis dikecilkan. Tampil di daftar tujuan customer.</p>
                    </div>
                  </div>
                )
              })()}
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
