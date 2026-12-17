import { useCallback, useEffect, useState } from 'react'
import { PageHead } from '../../components/Layouts'
import Pager, { usePaged } from '../../components/Pager'
import { Avatar, Empty, Field, Modal, PageLoader, Spinner } from '../../components/UI'
import { api } from '../../services/api'
import { useEvent, useToast } from '../../context/AppContext'
import { idr } from '../../utils/format'

const TABS = [['', 'Semua'], ['driver', 'Driver'], ['customer', 'Customer']]
const QR = { pending: ['QRIS menunggu', 'bg-sun-100 text-sun-600'], approved: ['QRIS disetujui', 'bg-mint-100 text-mint-700'], rejected: ['QRIS ditolak', 'bg-coral-100 text-coral-700'] }
const ST = { active: ['Aktif', 'bg-mint-100 text-mint-700'], pending: ['Menunggu', 'bg-sun-100 text-sun-600'], suspended: ['Ditangguhkan', 'bg-coral-100 text-coral-700'] }

export default function Users() {
  const toast = useToast()
  const [tab, setTab] = useState('')
  const [q, setQ] = useState('')
  const [list, setList] = useState(null)
  const [adj, setAdj] = useState(null)
  const [amt, setAmt] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [qr, setQr] = useState(null) // { user, image }
  const [dc, setDc] = useState(null) // driver documents under review
  const [why, setWhy] = useState('')
  const pg = usePaged(list, 12, tab + '|' + q)
  const load = useCallback(() => api(`/admin/users?role=${tab}&q=${encodeURIComponent(q)}`).then(setList).catch(() => setList([])), [tab, q])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])
  useEvent('admin_refresh', load)

  const setStatus = async (u, status) => {
    try { await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { status } }); toast({ title: status === 'active' ? 'Akun diaktifkan' : 'Akun ditangguhkan', kind: 'success' }); load() }
    catch (e) { toast({ title: e.message, kind: 'error' }) }
  }
  const adjust = async (e) => {
    e.preventDefault(); setBusy(true)
    try { await api(`/admin/users/${adj.id}/adjust`, { method: 'POST', body: { amount: Number(amt), note } }); toast({ title: 'Tanggungan disesuaikan', kind: 'success' }); setAdj(null); setAmt(''); setNote(''); load() }
    catch (x) { toast({ title: x.message, kind: 'error' }) } finally { setBusy(false) }
  }
  const openDocs = async (u) => {
    try { const d = await api(`/admin/users/${u.id}/docs`); setDc({ user: u, ...d }); setWhy('') }
    catch (x) { toast({ title: 'Gagal memuat dokumen', body: x.message, kind: 'error' }) }
  }
  const reviewDoc = async (k, approve) => {
    setBusy(true)
    try {
      await api(`/admin/users/${dc.user.id}/docs/${k}`, { method: 'POST', body: { approve, reason: why } })
      toast({ title: approve ? 'Dokumen disetujui' : 'Dokumen ditolak', body: approve ? undefined : 'Driver diminta mengunggah ulang.', kind: 'success' })
      const d = await api(`/admin/users/${dc.user.id}/docs`); setDc({ user: dc.user, ...d }); setWhy(''); load()
    } catch (x) { toast({ title: 'Gagal', body: x.message, kind: 'error' }) } finally { setBusy(false) }
  }
  const approveAll = async () => {
    setBusy(true)
    try {
      for (const k of Object.keys(dc.states).filter((x) => dc.states[x] === 'pending')) await api(`/admin/users/${dc.user.id}/docs/${k}`, { method: 'POST', body: { approve: true } })
      toast({ title: 'Dokumen disetujui', kind: 'success' })
      const d = await api(`/admin/users/${dc.user.id}/docs`); setDc({ user: dc.user, ...d }); load()
    } catch (x) { toast({ title: 'Gagal', body: x.message, kind: 'error' }) } finally { setBusy(false) }
  }
  const openQris = async (u) => {
    try { const d = await api(`/admin/users/${u.id}/qris`); setQr({ user: u, image: d.image, status: d.status }) }
    catch (e) { toast({ title: e.message, kind: 'error' }) }
  }
  const review = async (approve) => {
    setBusy(true)
    try { await api(`/admin/users/${qr.user.id}/qris`, { method: 'POST', body: { approve } }); toast({ title: approve ? 'QRIS disetujui' : 'QRIS ditolak', kind: 'success' }); setQr(null); load() }
    catch (e) { toast({ title: e.message, kind: 'error' }) } finally { setBusy(false) }
  }
  return (
    <div className="mx-auto max-w-6xl pb-10">
      <PageHead title="Pengguna" sub="Setujui driver baru dan kelola akun." />
      <div className="mb-4 flex flex-wrap items-center gap-3 px-5">
        <div className="flex gap-2" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={'rounded-full px-4 py-2 text-sm font-bold transition ' + (tab === k ? 'bg-ink text-white' : 'bg-white text-mute ring-1 ring-line')}>{l}</button>)}</div>
        <input className="field max-w-xs !rounded-full !py-2" placeholder="Cari nama, email, HP" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari pengguna" />
      </div>
      {!list ? <PageLoader /> : list.length === 0 ? <Empty icon="users" title="Tidak ada pengguna" text="Coba ubah filter atau kata kunci." /> : (
        <ul className="grid gap-3 px-5 md:grid-cols-2">
          {pg.items.map((u) => (
            <li key={u.id} className="card !p-4">
              <div className="flex items-center gap-3">
                <Avatar name={u.name} tone={u.role === 'driver' ? 'sun' : u.role === 'admin' ? 'ink' : 'brand'} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{u.name}</p>
                  <p className="truncate text-xs text-mute">{u.email} · {u.phone}</p>
                </div>
                <span className={'chip ' + ST[u.status][1]}>{ST[u.status][0]}</span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mute">
                <span className="font-semibold capitalize text-ink">{u.role}</span>
                {u.vehicle && <span>{u.vehicle.model} · {u.vehicle.plate}</span>}
                {u.role === 'driver' && <span>★ {u.rating ? u.rating.toFixed(1) : '—'}</span>}
                {u.role === 'driver' && (u.profile_complete ? <span className="chip bg-mint-100 text-mint-700">Dokumen disetujui</span>
                  : (u.docs_pending || []).length > 0 ? <span className="chip bg-sun-100 text-sun-600">Dokumen menunggu periksa {(u.docs_pending || []).length}</span>
                  : <span className="chip bg-coral-100 text-coral-700">Dokumen kurang {(u.docs_missing || []).length}</span>)}
                {u.qris_status && <span className={'chip ' + QR[u.qris_status][1]}>{QR[u.qris_status][0]}</span>}
                {u.role === 'driver' && <span className={'ml-auto font-bold ' + (u.overdue ? 'text-coral-700' : 'text-ink')}>Tanggungan {idr(u.dues)}{u.overdue ? ' · telat' : ''}</span>}
              </div>
              {u.role !== 'admin' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {u.status !== 'active' && <button className="btn-primary btn-sm" onClick={() => setStatus(u, 'active')}>{u.status === 'pending' ? 'Setujui' : 'Aktifkan'}</button>}
                  {u.status === 'active' && <button className="btn-danger btn-sm" onClick={() => setStatus(u, 'suspended')}>Tangguhkan</button>}
                  {(u.qris_status === 'pending' || u.qris_status === 'approved') && <button className={u.qris_status === 'pending' ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'} onClick={() => openQris(u)}>{u.qris_status === 'pending' ? 'Periksa QRIS' : 'Lihat QRIS'}</button>}
                  {u.role === 'driver' && <button className={(u.docs_pending || []).length > 0 ? 'btn-primary btn-sm' : 'btn-soft btn-sm'} onClick={() => openDocs(u)}>Periksa dokumen</button>}
                  {u.role === 'driver' && <button className="btn-ghost btn-sm" onClick={() => setAdj(u)}>Sesuaikan tanggungan</button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {list && list.length > 0 && <div className="px-5"><Pager pg={pg} /></div>}
      <Modal open={!!dc} onClose={() => setDc(null)} title={dc ? `Dokumen ${dc.user.name}` : ''}>
        {dc && (
          <div className="space-y-4">
            <p className="text-sm text-mute">Cocokkan nama dan wajah di KTP, KTM, dan {dc.sim_label} dengan foto profil. Driver baru bisa online setelah keempatnya disetujui. Dokumen yang ditolak dihapus dan driver diminta mengunggah ulang.</p>
            <input className="field" maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Alasan jika ditolak (opsional), misal: foto buram" aria-label="Alasan penolakan" />
            {Object.values(dc.states).some((x) => x === 'pending') && <button className="btn-primary w-full" disabled={busy} onClick={approveAll}>{busy ? <Spinner /> : 'Setujui semua yang menunggu'}</button>}
            <ul className="grid gap-3 sm:grid-cols-2">
              {[['photo', 'Foto profil'], ['ktp', 'KTP'], ['ktm', 'KTM kampus'], ['sim', dc.sim_label]].map(([k, l]) => {
                const st = dc.states[k]
                const chip = { '': ['Belum diunggah', 'bg-white text-mute'], pending: ['Menunggu', 'bg-sun-100 text-sun-600'], approved: ['Disetujui', 'bg-mint-100 text-mint-700'], rejected: ['Ditolak', 'bg-coral-100 text-coral-700'] }[st || '']
                return (
                  <li key={k} className="rounded-2xl bg-paper p-2">
                    <div className="mb-1 flex items-center gap-2 px-1"><p className="text-sm font-bold">{l}</p><span className={'chip ml-auto ' + chip[1]}>{chip[0]}</span></div>
                    {dc.docs[k] ? (
                      <>
                        <a href={dc.docs[k]} target="_blank" rel="noreferrer"><img src={dc.docs[k]} alt={l} className="h-44 w-full rounded-xl bg-white object-contain ring-1 ring-line" /></a>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <button className="btn-danger btn-sm" disabled={busy} onClick={() => reviewDoc(k, false)}>Tolak</button>
                          <button className="btn-primary btn-sm" disabled={busy || st === 'approved'} onClick={() => reviewDoc(k, true)}>{st === 'approved' ? 'Disetujui' : 'Setujui'}</button>
                        </div>
                      </>
                    ) : <p className="grid h-44 place-items-center rounded-xl bg-white px-3 text-center text-sm text-mute ring-1 ring-line">{st === 'rejected' ? `Ditolak${dc.reviews[k]?.reason ? `: ${dc.reviews[k].reason}` : ''}. Menunggu unggah ulang.` : 'Belum diunggah'}</p>}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </Modal>
      <Modal open={!!qr} onClose={() => setQr(null)} title={qr ? `QRIS ${qr.user.name}` : ''}>
        {qr && (
          <div className="space-y-4">
            <p className="text-sm text-mute">Pastikan QRIS ini milik driver yang bersangkutan (nama merchant atau pemilik tampil saat discan). Customer akan membayar ke kode ini.</p>
            <div className="mx-auto grid h-64 w-64 place-items-center overflow-hidden rounded-2xl bg-paper p-2 ring-1 ring-line"><img src={qr.image} alt={`QRIS ${qr.user.name}`} className="h-full w-full object-contain" /></div>
            {qr.status === 'pending' ? (
              <div className="grid grid-cols-2 gap-2">
                <button className="btn-danger" disabled={busy} onClick={() => review(false)}>Tolak</button>
                <button className="btn-primary" disabled={busy} onClick={() => review(true)}>{busy ? <Spinner /> : 'Setujui'}</button>
              </div>
            ) : <button className="btn-danger w-full" disabled={busy} onClick={() => review(false)}>Cabut persetujuan</button>}
          </div>
        )}
      </Modal>
      <Modal open={!!adj} onClose={() => setAdj(null)} title={adj ? `Tanggungan ${adj.name}` : ''}>
        <form onSubmit={adjust} className="space-y-4">
          <p className="text-sm text-mute">Tanggungan saat ini {idr(adj?.dues)}. Angka positif menambah (misal denda), negatif mengurangi (misal pembayaran yang dicatat manual).</p>
          <Field label="Nominal"><input className="field" required inputMode="numeric" pattern="-?[0-9]+" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d-]/g, ''))} placeholder="50000 atau -20000" /></Field>
          <Field label="Alasan"><input className="field" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Misal: bayar tunai di loket" /></Field>
          <button className="btn-primary w-full" disabled={busy || !amt}>{busy ? <Spinner /> : 'Simpan penyesuaian'}</button>
        </form>
      </Modal>
    </div>
  )
}
