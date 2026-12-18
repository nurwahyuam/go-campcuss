import { useEffect, useState } from 'react'
import { PageHead } from '../../components/Layouts'
import { PageLoader, Stars } from '../../components/UI'
import { api } from '../../services/api'
import { useEvent } from '../../context/AppContext'
import { idr } from '../../utils/format'

export default function Earnings() {
  const [s, setS] = useState(null)
  const load = () => api('/driver/stats').then(setS).catch(() => {})
  useEffect(() => { load() }, [])
  useEvent('order', load)
  if (!s) return <PageLoader />
  const max = Math.max(1, ...s.week.map((d) => d.earning))
  return (
    <div className="mx-auto max-w-3xl pb-8">
      <PageHead title="Pendapatan" sub="Bersih setelah biaya layanan." />
      <div className="space-y-4 px-4">
        <div className="rounded-[28px] bg-ink p-6 text-white">
          <p className="text-sm font-semibold text-white/70">Hari ini</p>
          <p className="mt-1 font-display text-4xl font-extrabold">{idr(s.today_earning)}</p>
          <p className="mt-1 text-sm text-white/70">{s.today_trips} perjalanan selesai</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="card !p-4"><p className="text-xs font-semibold text-mute">Total pendapatan</p><p className="mt-1 font-display text-xl font-extrabold">{idr(s.total_earning)}</p></div>
          <div className="card !p-4"><p className="text-xs font-semibold text-mute">Total perjalanan</p><p className="mt-1 font-display text-xl font-extrabold">{s.total_trips}</p></div>
        </div>
        <div className="card">
          <h2 className="mb-4 text-lg font-bold">7 hari terakhir</h2>
          <div className="flex items-end gap-2" role="img" aria-label="Grafik pendapatan 7 hari">
            {s.week.map((d, i) => (
              <div key={d.date} className="flex flex-1 flex-col items-center gap-2">
                <div className="flex h-28 w-full items-end">
                  <div className={'w-full rounded-t-xl ' + (i === 6 ? 'bg-brand' : 'bg-brand-200')} style={{ height: Math.max(4, Math.round((d.earning / max) * 112)) + 'px' }} title={idr(d.earning)} />
                </div>
                <span className="text-[11px] font-semibold text-mute">{d.label}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card flex items-center justify-between">
          <div><p className="text-sm font-semibold text-mute">Rating kamu</p><p className="font-display text-2xl font-extrabold">{s.rating ? s.rating.toFixed(2) : '—'}</p></div>
          <div className="text-right"><Stars value={s.rating} /><p className="mt-1 text-xs text-mute">{s.rating_count} ulasan</p></div>
        </div>
      </div>
    </div>
  )
}
