import { useCallback, useEffect, useState } from 'react'
import { PageHead } from '../../components/Layouts'
import Pager, { usePaged } from '../../components/Pager'
import { Confirm, Empty, Modal, PageLoader, StatusChip } from '../../components/UI'
import { OrderDetail } from '../shared/History'
import { api } from '../../services/api'
import { useEvent, useToast } from '../../context/AppContext'
import { dateTime, idr } from '../../utils/format'

const TABS = [['', 'Semua'], ['active', 'Berjalan'], ['completed', 'Selesai'], ['cancelled', 'Dibatalkan']]

export default function Orders() {
  const toast = useToast()
  const [tab, setTab] = useState('')
  const [list, setList] = useState(null)
  const [sel, setSel] = useState(null)
  const [cancel, setCancel] = useState(null)
  const pg = usePaged(list, 15, tab)
  const load = useCallback(() => api('/admin/orders' + (tab ? `?status=${tab}` : '')).then(setList).catch(() => setList([])), [tab])
  useEffect(() => { setList(null); load() }, [load])
  useEvent('admin_refresh', load)

  const doCancel = async () => {
    try { await api(`/admin/orders/${cancel.id}/cancel`, { method: 'POST' }); toast({ title: 'Pesanan dibatalkan', kind: 'success' }); setCancel(null); setSel(null); load() }
    catch (e) { toast({ title: e.message, kind: 'error' }); setCancel(null) }
  }
  const confirmPay = async () => {
    try { await api(`/admin/orders/${sel.id}/confirm-payment`, { method: 'POST' }); toast({ title: 'Pembayaran dikonfirmasi, pesanan selesai', kind: 'success' }); setSel(null); load() }
    catch (e) { toast({ title: e.message, kind: 'error' }) }
  }
  return (
    <div className="mx-auto max-w-6xl pb-10">
      <PageHead title="Pesanan" sub="Semua pesanan di platform." />
      <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto px-5" role="tablist">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={'shrink-0 rounded-full px-4 py-2 text-sm font-bold transition ' + (tab === k ? 'bg-ink text-white' : 'bg-white text-mute ring-1 ring-line')}>{l}</button>)}
      </div>
      {!list ? <PageLoader /> : list.length === 0 ? <Empty icon="list" title="Belum ada pesanan" text="Pesanan akan tampil di sini." /> : (
        <div className="mx-5 overflow-x-auto rounded-3xl bg-white ring-1 ring-line">
          <table className="w-full min-w-[760px]">
            <thead className="border-b border-line"><tr><th className="th">Kode</th><th className="th">Waktu</th><th className="th">Customer</th><th className="th">Driver</th><th className="th">Rute</th><th className="th">Tarif</th><th className="th">Status</th></tr></thead>
            <tbody className="divide-y divide-line">
              {pg.items.map((o) => (
                <tr key={o.id} onClick={() => setSel(o)} className="cursor-pointer hover:bg-paper">
                  <td className="td font-bold">{o.code}</td>
                  <td className="td text-mute">{dateTime(o.created_at)}</td>
                  <td className="td">{o.customer?.name}</td>
                  <td className="td">{o.driver?.name || '—'}</td>
                  <td className="td max-w-[220px] truncate text-mute">{o.pickup.address} → {o.dropoff.address}</td>
                  <td className="td font-bold">{idr(o.fare)}</td>
                  <td className="td"><StatusChip status={o.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list && list.length > 0 && <div className="px-5"><Pager pg={pg} /></div>}
      <Modal open={!!sel} onClose={() => setSel(null)} title={sel ? `Pesanan ${sel.code}` : ''}>
        {sel && (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2"><StatusChip status={sel.status} />
              <span className="text-sm text-mute">{sel.customer?.name} ({sel.customer?.phone}){sel.driver ? ` · ${sel.driver.name} (${sel.driver.phone})` : ''}</span></div>
            <OrderDetail o={sel} role="admin" />
            {sel.status === 'payment' && <button className="btn-primary mt-5 w-full" onClick={confirmPay}>Pembayaran QRIS sudah masuk, selesaikan pesanan</button>}
            {['searching', 'accepted', 'arrived', 'ongoing', 'payment'].includes(sel.status) && <button className="btn-danger mt-5 w-full" onClick={() => setCancel(sel)}>Batalkan pesanan</button>}
          </>
        )}
      </Modal>
      <Confirm open={!!cancel} onClose={() => setCancel(null)} onConfirm={doCancel} danger title="Batalkan pesanan ini?" confirmLabel="Ya, batalkan" text="Pelanggan dan driver akan diberi tahu. Pesanan lama yang dibayar dari saldo dikembalikan otomatis ke customer." />
    </div>
  )
}
