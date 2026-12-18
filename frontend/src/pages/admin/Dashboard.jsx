import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { ConnDot, PageHead } from '../../components/Layouts'
import { PageLoader } from '../../components/UI'
import { api } from '../../services/api'
import { useEvent } from '../../context/AppContext'
import { idr } from '../../utils/format'

function Stat({ icon, label, value, tone = 'bg-brand-50 text-brand', sub }) {
  return (
    <div className="card !p-5">
      <span className={'mb-4 grid h-11 w-11 place-items-center rounded-2xl ' + tone}><Icon name={icon} /></span>
      <p className="font-display text-3xl font-extrabold leading-none">{value}</p>
      <p className="mt-2 text-sm font-semibold text-mute">{label}</p>
      {sub && <p className="mt-0.5 text-xs text-mute">{sub}</p>}
    </div>
  )
}

export default function Dashboard() {
  const [s, setS] = useState(null)
  const load = useCallback(() => api('/admin/stats').then(setS).catch(() => {}), [])
  useEffect(() => { load(); const i = setInterval(load, 30000); return () => clearInterval(i) }, [load])
  useEvent('admin_refresh', load)
  if (!s) return <PageLoader />
  const max = Math.max(1, ...s.week.map((d) => d.orders))
  return (
    <div className="mx-auto max-w-6xl pb-10">
      <PageHead title="Ringkasan" sub="Kondisi layanan kampus saat ini." right={<ConnDot />} />
      {(s.pending_drivers > 0 || s.pending_requests > 0) && (
        <div className="mx-5 mb-4 flex flex-wrap gap-3">
          {s.pending_drivers > 0 && <Link to="/admin/users" className="flex items-center gap-3 rounded-2xl bg-sun-100 px-4 py-3 text-sm font-semibold text-ink"><Icon name="users" size={18} />{s.pending_drivers} driver menunggu persetujuan<Icon name="right" size={16} /></Link>}
          {s.pending_requests > 0 && <Link to="/admin/requests" className="flex items-center gap-3 rounded-2xl bg-sun-100 px-4 py-3 text-sm font-semibold text-ink"><Icon name="wallet" size={18} />{s.pending_requests} pembayaran tanggungan menunggu<Icon name="right" size={16} /></Link>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 px-5 lg:grid-cols-4">
        <Stat icon="bolt" label="Pesanan berjalan" value={s.active_orders} />
        <Stat icon="list" label="Pesanan hari ini" value={s.today_orders} tone="bg-sun-100 text-sun-600" sub={`${s.completed_today} selesai · ${s.cancelled_today} batal`} />
        <Stat icon="bike" label="Driver online" value={`${s.drivers_online}/${s.drivers}`} tone="bg-mint-100 text-mint-700" />
        <Stat icon="users" label="Customer" value={s.customers} tone="bg-paper text-ink" />
      </div>
      <div className="mt-4 grid gap-3 px-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="card">
          <h2 className="mb-1 text-lg font-bold">Pesanan 7 hari terakhir</h2>
          <p className="mb-5 text-sm text-mute">Jumlah pesanan yang dibuat per hari.</p>
          <div className="flex items-end gap-3" role="img" aria-label="Grafik pesanan 7 hari">
            {s.week.map((d, i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-2">
                <span className="text-xs font-bold text-mute">{d.orders}</span>
                <div className="flex h-32 w-full items-end"><div className={'w-full rounded-t-xl ' + (i === 6 ? 'bg-brand' : 'bg-brand-200')} style={{ height: Math.max(4, Math.round((d.orders / max) * 128)) + 'px' }} /></div>
                <span className="text-xs font-semibold text-mute">{d.label}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card space-y-5">
          <div><p className="text-sm font-semibold text-mute">Transaksi hari ini</p><p className="font-display text-3xl font-extrabold">{idr(s.gmv_today)}</p></div>
          <div><p className="text-sm font-semibold text-mute">Pendapatan platform hari ini</p><p className="font-display text-2xl font-extrabold text-brand">{idr(s.fee_today)}</p></div>
          <div className="border-t border-line pt-4"><p className="text-sm font-semibold text-mute">Tanggungan driver belum dibayar</p><p className="font-display text-xl font-extrabold">{idr(s.dues_total)}</p><p className="text-xs text-mute">{s.overdue_drivers > 0 ? `${s.overdue_drivers} driver lewat jatuh tempo` : 'Tidak ada yang lewat jatuh tempo'}</p></div>
          <div className="border-t border-line pt-4"><p className="text-sm font-semibold text-mute">Total sepanjang waktu</p><p className="font-display text-xl font-extrabold">{idr(s.gmv_total)}</p><p className="text-xs text-mute">Platform {idr(s.fee_total)}</p></div>
        </div>
      </div>
    </div>
  )
}
