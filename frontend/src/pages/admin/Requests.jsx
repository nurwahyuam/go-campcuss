import { useCallback, useEffect, useState } from 'react'
import Icon from '../../components/Icon'
import { PageHead } from '../../components/Layouts'
import Pager, { usePaged } from '../../components/Pager'
import { Avatar, Empty, Modal, PageLoader, Spinner } from '../../components/UI'
import { api } from '../../services/api'
import { useEvent, useToast } from '../../context/AppContext'
import { dateTime, idr } from '../../utils/format'

// Fetches the transfer receipt on demand (list responses leave the heavy image out).
function Proof({ id }) {
  const [img, setImg] = useState(undefined)
  useEffect(() => { setImg(undefined); api(`/admin/requests/${id}/proof`).then((d) => setImg(d.image)).catch(() => setImg('')) }, [id])
  if (img === undefined) return <div className="grid h-40 place-items-center"><Spinner /></div>
  return img ? <img src={img} alt="Bukti transfer" className="max-h-[60vh] w-full rounded-xl bg-paper object-contain ring-1 ring-line" /> : <p className="rounded-xl bg-paper p-3 text-sm text-mute">Bukti transfer tidak tersedia.</p>
}

const TABS = [['pending', 'Menunggu'], ['', 'Semua']]
const ST = { pending: ['Menunggu', 'bg-sun-100 text-sun-600'], approved: ['Disetujui', 'bg-mint-100 text-mint-700'], rejected: ['Ditolak', 'bg-coral-100 text-coral-700'] }

export default function Requests() {
  const toast = useToast()
  const [tab, setTab] = useState('pending')
  const [list, setList] = useState(null)
  const [act, setAct] = useState(null) // {req, action}
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState(null) // request whose proof is open
  const pg = usePaged(list, 10, tab)
  const load = useCallback(() => api('/admin/requests' + (tab ? `?status=${tab}` : '')).then(setList).catch(() => setList([])), [tab])
  useEffect(() => { setList(null); load() }, [load])
  useEvent('admin_refresh', load)

  const resolve = async () => {
    setBusy(true)
    try { await api(`/admin/requests/${act.req.id}/${act.action}`, { method: 'POST', body: { note } }); toast({ title: act.action === 'approve' ? 'Permintaan disetujui' : 'Permintaan ditolak', kind: 'success' }); setAct(null); setNote(''); load() }
    catch (e) { toast({ title: e.message, kind: 'error' }) } finally { setBusy(false) }
  }
  return (
    <div className="mx-auto max-w-4xl pb-10">
      <PageHead title="Pembayaran tanggungan" sub="Terima uang dari driver (loket atau transfer), cek bukti transfernya, lalu setujui agar tanggungannya lunas." />
      <div className="mb-4 flex gap-2 px-5" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={'rounded-full px-4 py-2 text-sm font-bold transition ' + (tab === k ? 'bg-ink text-white' : 'bg-white text-mute ring-1 ring-line')}>{l}</button>)}</div>
      {!list ? <PageLoader /> : list.length === 0 ? <Empty icon="wallet" title="Tidak ada permintaan" text="Pembayaran tanggungan dari driver akan muncul di sini." /> : (
        <ul className="space-y-3 px-5">
          {pg.items.map((r) => (
            <li key={r.id} className="card !p-4">
              <div className="flex flex-wrap items-center gap-3">
                <Avatar name={r.user_name} tone={r.user_role === 'driver' ? 'sun' : 'brand'} />
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{r.user_name} <span className="text-xs font-medium capitalize text-mute">· {r.user_role}</span></p>
                  <p className="text-xs text-mute">{r.user_phone} · {dateTime(r.created_at)}</p>
                </div>
                <div className="text-right"><p className="flex items-center justify-end gap-1 font-display text-xl font-extrabold"><Icon name={r.type === 'withdraw' ? 'up' : 'down'} size={16} className={r.type === 'withdraw' ? 'text-coral-700' : 'text-mint-700'} />{idr(r.amount)}</p><p className="text-xs font-semibold text-mute">{{ dues: 'Bayar tanggungan', topup: 'Top up (lama)', withdraw: 'Penarikan (lama)' }[r.type] || r.type}</p></div>
              </div>
              {r.note && <p className="mt-3 rounded-xl bg-paper px-3 py-2 text-sm">“{r.note}”</p>}
              {r.has_proof && <button className="btn-soft btn-sm mt-3" onClick={() => setView(r)}><Icon name="list" size={15} />Lihat bukti transfer</button>}
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className={'chip ' + ST[r.status][1]}>{ST[r.status][0]}{r.resolve_note ? ` · ${r.resolve_note}` : ''}</span>
                {r.status === 'pending' && (
                  <div className="flex gap-2">
                    <button className="btn-danger btn-sm" onClick={() => setAct({ req: r, action: 'reject' })}>Tolak</button>
                    <button className="btn-primary btn-sm" onClick={() => setAct({ req: r, action: 'approve' })}>Setujui</button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {list && list.length > 0 && <div className="px-5"><Pager pg={pg} /></div>}
      <Modal open={!!view} onClose={() => setView(null)} title={view ? `Bukti dari ${view.user_name} · ${idr(view.amount)}` : ''}>
        {view && <Proof id={view.id} />}
      </Modal>
      <Modal open={!!act} onClose={() => setAct(null)} title={act?.action === 'approve' ? 'Setujui permintaan' : 'Tolak permintaan'}>
        {act && (
          <div className="space-y-4">
            <p className="text-[15px] text-mute">
              {act.action === 'approve'
                ? act.req.type === 'withdraw' ? `Pastikan kamu sudah membayarkan ${idr(act.req.amount)} kepada ${act.req.user_name}. Saldo akan dikurangi.` : act.req.type === 'topup' ? `Pastikan uang ${idr(act.req.amount)} dari ${act.req.user_name} sudah kamu terima. Saldo akan bertambah.` : `Pastikan uang ${idr(act.req.amount)} dari ${act.req.user_name} sudah kamu terima. Tanggungannya akan berkurang.`
                : `Permintaan ${idr(act.req.amount)} dari ${act.req.user_name} akan ditolak tanpa mengubah tanggungan.`}
            </p>
            {act.req.has_proof && <Proof id={act.req.id} />}
            <input className="field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan untuk pengguna (opsional)" aria-label="Catatan" />
            <div className="grid grid-cols-2 gap-3">
              <button className="btn-ghost" onClick={() => setAct(null)}>Kembali</button>
              <button className={act.action === 'approve' ? 'btn-primary' : 'btn-danger'} disabled={busy} onClick={resolve}>{busy ? <Spinner /> : act.action === 'approve' ? 'Setujui' : 'Tolak'}</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
