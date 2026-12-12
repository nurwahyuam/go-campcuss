import { useCallback, useEffect, useMemo, useState } from 'react'
import Icon from '../../components/Icon'
import { ConnDot } from '../../components/Layouts'
import MapView from '../../components/MapView'
import { Empty, StatusChip } from '../../components/UI'
import { api } from '../../services/api'
import { useConfig, useEvent } from '../../context/AppContext'
import { idr } from '../../utils/format'
import { addPoint } from '../../utils/trail'

export default function Live() {
  const cfg = useConfig()
  const [drivers, setDrivers] = useState([])
  const [orders, setOrders] = useState([])
  const [focus, setFocus] = useState(null)
  const [showTrails, setShowTrails] = useState(true)
  const load = useCallback(() => api('/admin/live').then((d) => { setDrivers(d.drivers); setOrders(d.orders) }).catch(() => {}), [])
  useEffect(() => { load(); const i = setInterval(load, 15000); return () => clearInterval(i) }, [load])
  useEvent('admin_refresh', load)
  useEvent('driver_loc_admin', (d) => {
    setDrivers((list) => list.map((x) => (x.id === d.id ? { ...x, lat: d.lat, lng: d.lng, heading: d.heading } : x)))
    setOrders((list) => list.map((o) => (o.driver?.id === d.id && o.status !== 'searching' ? { ...o, trail: addPoint(o.trail || [], d.lat, d.lng) } : o)))
  })
  const trails = useMemo(
    () => (showTrails ? orders.filter((o) => o.trail?.length > 1).map((o) => ({ id: o.id, coords: o.trail })) : undefined),
    [orders, showTrails])

  const markers = useMemo(() => {
    const m = drivers.map((d) => ({ id: 'd' + d.id, kind: 'driver', vehicle: d.vehicle?.type, busy: d.busy, small: true, label: d.name.split(' ')[0], lat: d.lat, lng: d.lng }))
    orders.filter((o) => o.status === 'searching').forEach((o) => m.push({ id: 'o' + o.id, kind: 'pickup', lat: o.pickup.lat, lng: o.pickup.lng }))
    return m
  }, [drivers, orders])
  const center = cfg?.center || { lat: -7.4478, lng: 112.7183 }

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <div className="relative min-h-[45dvh] flex-1">
        <MapView center={center} zoom={16} markers={markers} trails={trails} controls focus={focus} />
        <div className="absolute left-3 top-3 z-[800] flex items-center gap-3 rounded-2xl bg-white px-4 py-2.5 shadow-lift">
          <ConnDot />
          <span className="text-sm font-semibold">{drivers.length} driver · {orders.length} pesanan</span>
          <label className="flex cursor-pointer items-center gap-1.5 border-l border-line pl-3 text-sm font-semibold">
            <input type="checkbox" className="h-4 w-4 accent-[#FFB020]" checked={showTrails} onChange={(e) => setShowTrails(e.target.checked)} />Jalur
          </label>
        </div>
      </div>
      <aside className="max-h-[45dvh] w-full overflow-y-auto border-t border-line bg-white lg:max-h-none lg:w-96 lg:border-l lg:border-t-0">
        <div className="p-5">
          <h2 className="mb-3 text-lg font-bold">Driver online</h2>
          {drivers.length === 0 ? <p className="text-sm text-mute">Belum ada driver online.</p> : (
            <ul className="space-y-2">
              {drivers.map((d) => (
                <li key={d.id}>
                  <button onClick={() => setFocus({ lat: d.lat, lng: d.lng, n: Date.now() })} className="flex w-full items-center gap-3 rounded-2xl bg-paper p-3 text-left hover:bg-brand-50">
                    <span className={'grid h-9 w-9 place-items-center rounded-xl ' + (d.busy ? 'bg-mint-100 text-mint-700' : 'bg-sun-100 text-sun-600')}><Icon name={d.vehicle?.type === 'car' ? 'car' : 'bike'} size={18} /></span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{d.name}</span><span className="block text-xs text-mute">{d.vehicle?.plate}</span></span>
                    <span className={'chip ' + (d.busy ? 'bg-mint-100 text-mint-700' : 'bg-sun-100 text-sun-600')}>{d.busy ? 'Bertugas' : 'Siaga'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <h2 className="mb-3 mt-7 text-lg font-bold">Pesanan aktif</h2>
          {orders.length === 0 ? <Empty icon="list" title="Tidak ada pesanan aktif" /> : (
            <ul className="space-y-2">
              {orders.map((o) => (
                <li key={o.id}>
                  <button onClick={() => setFocus({ lat: o.pickup.lat, lng: o.pickup.lng, n: Date.now() })} className="w-full rounded-2xl ring-1 ring-line p-3 text-left hover:bg-paper">
                    <div className="mb-1 flex items-center justify-between"><span className="text-sm font-bold">{o.code}</span><StatusChip status={o.status} /></div>
                    <p className="truncate text-xs text-mute">{o.pickup.address} → {o.dropoff.address}</p>
                    <p className="mt-1 text-xs"><b>{o.customer?.name}</b>{o.driver ? ` · ${o.driver.name}` : ''} · {idr(o.fare)}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  )
}
