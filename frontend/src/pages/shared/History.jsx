import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon'
import { PageHead } from '../../components/Layouts'
import Pager, { usePaged } from '../../components/Pager'
import { Empty, Modal, PageLoader, StatusChip, Stars } from '../../components/UI'
import { api } from '../../services/api'
import { useAuth, useEvent } from '../../context/AppContext'
import { dateTime, idr, km, payLabel, SERVICE_ICON } from '../../utils/format'

export function OrderDetail({ o, role }) {
  const rows = [
    ['Kode', o.code], ['Waktu', dateTime(o.created_at)], ['Jarak', km(o.distance_km)],
    ['Pembayaran', payLabel(o.payment) + (o.payment === 'qris' && o.status === 'payment' ? (o.paid_at ? ' · customer sudah bayar' : ' · menunggu customer') : '')],
    ['Total tarif', idr(o.fare)],
    ...(role === 'driver' ? [['Biaya layanan', '−' + idr(o.fee)], ['Pendapatan bersih', idr(o.driver_earning)]] : []),
    ...(role === 'customer' && o.driver ? [['Driver', `${o.driver.name} · ${o.driver.vehicle?.plate || ''}`]] : []),
    ...(role === 'driver' && o.customer ? [['Penumpang', o.customer.name]] : []),
  ]
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-2xl bg-paper p-3 text-sm">
        <div className="flex flex-col items-center pt-1"><span className="h-2.5 w-2.5 rounded-full bg-brand" /><span className="my-1 h-5 w-px bg-line" /><span className="h-2.5 w-2.5 rounded-[3px] bg-sun" /></div>
        <div className="min-w-0 space-y-2.5"><p className="font-semibold">{o.pickup.address}</p><p className="font-semibold">{o.dropoff.address}</p></div>
      </div>
      <dl className="divide-y divide-line text-sm">
        {rows.map(([a, b]) => <div key={a} className="flex justify-between gap-4 py-2.5"><dt className="text-mute">{a}</dt><dd className="text-right font-semibold">{b}</dd></div>)}
      </dl>
      {o.notes && <p className="rounded-2xl bg-sun-100 p-3 text-sm"><b>Catatan:</b> {o.notes}</p>}
      {o.status === 'cancelled' && <p className="rounded-2xl bg-coral-100 p-3 text-sm text-coral-700">{o.cancel_reason}</p>}
      {o.rating > 0 && <div className="flex items-center gap-2"><Stars value={o.rating} size={18} /><span className="text-sm text-mute">{o.review}</span></div>}
    </div>
  )
}

export default function History({ base }) {
  const { user } = useAuth()
  const nav = useNavigate()
  const [list, setList] = useState(null)
  const [sel, setSel] = useState(null)
  const pg = usePaged(list, 10)
  const load = () => api('/orders').then(setList).catch(() => setList([]))
  useEffect(() => { load() }, [])
  useEvent('order', load)

  if (!list) return <PageLoader />
  return (
    <div className="mx-auto max-w-3xl pb-6">
      <PageHead title="Riwayat" sub={user.role === 'driver' ? 'Perjalanan yang pernah kamu ambil.' : 'Semua pesananmu.'} />
      {list.length === 0 ? (
        <Empty icon="list" title="Belum ada pesanan" text={user.role === 'driver' ? 'Order yang kamu selesaikan akan muncul di sini.' : 'Pesan perjalanan pertamamu dan riwayatnya muncul di sini.'}
          action={user.role === 'customer' && <button className="btn-primary" onClick={() => nav('/app')}>Pesan sekarang</button>} />
      ) : (
        <ul className="space-y-3 px-4">
          {pg.items.map((o) => (
            <li key={o.id}>
              <button onClick={() => (o.status !== 'completed' && o.status !== 'cancelled' && user.role === 'customer' ? nav(`${base}/order/${o.id}`) : setSel(o))}
                className="flex w-full items-center gap-3 rounded-3xl bg-white p-4 text-left ring-1 ring-line transition hover:ring-brand/40">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand"><Icon name={SERVICE_ICON[o.service] || 'bike'} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{o.dropoff.address}</span>
                  <span className="block truncate text-xs text-mute">{dateTime(o.created_at)} · {o.code}</span>
                  <span className="mt-1.5 inline-block"><StatusChip status={o.status} /></span>
                </span>
                <span className="text-right font-display font-extrabold">{idr(user.role === 'driver' ? o.driver_earning : o.fare)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && <div className="px-4"><Pager pg={pg} /></div>}
      <Modal open={!!sel} onClose={() => setSel(null)} title={sel ? `Pesanan ${sel.code}` : ''}>
        {sel && <OrderDetail o={sel} role={user.role} />}
      </Modal>
    </div>
  )
}
