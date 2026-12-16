import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import MapView from '../../components/MapView'
import { Avatar, Confirm, Sheet, Spinner } from '../../components/UI'
import { api } from '../../services/api'
import { Link } from 'react-router-dom'
import { useAuth, useConfig, useEvent, useToast } from '../../context/AppContext'
import { getPosition, getRoute } from '../../services/geo'
import { dateTime, idr, km as fmtKm, payLabel, SERVICE_ICON } from '../../utils/format'
import { addPoint } from '../../utils/trail'

const NEXT = {
  accepted: { to: 'arrived', label: 'Saya sudah tiba di titik jemput', icon: 'pin' },
  arrived: { to: 'ongoing', label: 'Mulai perjalanan', icon: 'bolt' },
  ongoing: { to: 'completed', label: 'Selesaikan perjalanan', icon: 'check' },
}
// QRIS orders end with a payment step at the destination
const nextOf = (o) => {
  if (o.status === 'ongoing' && o.payment === 'qris') return { to: 'payment', label: 'Sampai tujuan · minta bayar QRIS', icon: 'qr' }
  if (o.status === 'payment') return { to: 'completed', label: 'Pembayaran diterima, selesaikan', icon: 'check' }
  return NEXT[o.status]
}

function JobCard({ o, onAccept, busy }) {
  return (
    <li className="rounded-3xl bg-white p-4 ring-1 ring-line">
      <div className="mb-3 flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-50 text-brand"><Icon name={SERVICE_ICON[o.service] || 'bike'} /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{o.customer?.name}</p>
          <p className="text-xs text-mute">{fmtKm(o.pickup_distance_km)} dari kamu · {fmtKm(o.distance_km)} perjalanan</p>
        </div>
        <div className="text-right"><p className="font-display text-lg font-extrabold">{idr(o.driver_earning)}</p><p className="text-xs text-mute">{payLabel(o.payment)}</p></div>
      </div>
      <div className="mb-3 flex items-start gap-3 rounded-2xl bg-paper p-3 text-sm">
        <div className="flex flex-col items-center pt-1"><span className="h-2.5 w-2.5 rounded-full bg-brand" /><span className="my-1 h-4 w-px bg-line" /><span className="h-2.5 w-2.5 rounded-[3px] bg-sun" /></div>
        <div className="min-w-0 space-y-2"><p className="truncate font-semibold">{o.pickup.address}</p><p className="truncate font-semibold">{o.dropoff.address}</p></div>
      </div>
      {o.notes && <p className="mb-3 rounded-xl bg-sun-100 px-3 py-2 text-xs"><b>Catatan:</b> {o.notes}</p>}
      <button className="btn-primary w-full" disabled={busy} onClick={() => onAccept(o)}>Terima order</button>
    </li>
  )
}

export default function DriverHome() {
  const { user, setUser, refresh } = useAuth()
  const cfg = useConfig()
  const toast = useToast()
  const center = cfg?.center || { lat: -7.4478, lng: 112.7183 }

  const [pos, setPos] = useState(user.lat ? { lat: user.lat, lng: user.lng } : null)
  const [sim, setSim] = useState(false)
  const [jobs, setJobs] = useState([])
  const [order, setOrder] = useState(null)
  const [route, setRoute] = useState(null)
  const [trail, setTrail] = useState([])
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(null) // 'complete' | 'cancel'
  const [focus, setFocus] = useState(null)
  const posRef = useRef(pos)
  posRef.current = pos

  const online = user.online
  const pending = user.status !== 'active'

  // ---- active order
  useEffect(() => {
    if (!user.active_order) { setOrder(null); return }
    api(`/orders/${user.active_order}`).then((o) => { setOrder(o); setTrail(o.trail || []) }).catch(() => setOrder(null))
  }, [user.active_order])
  useEvent('order', (o) => {
    if (o.driver_id !== user.id && order?.id !== o.id) return
    setOrder(o)
    if (o.status === 'cancelled' || o.status === 'completed') { refresh() }
  })

  // ---- job feed
  const loadJobs = useCallback(() => { if (online && !user.active_order) api('/driver/available').then(setJobs).catch(() => {}); else setJobs([]) }, [online, user.active_order])
  useEffect(() => { loadJobs() }, [loadJobs])
  useEvent('new_order', (o) => {
    setJobs((j) => [o, ...j.filter((x) => x.id !== o.id)])
    toast({ title: 'Order baru! 🛵', body: `${o.pickup.address} → ${o.dropoff.address}`, kind: 'info' })
  })
  useEvent('order_gone', (d) => setJobs((j) => j.filter((x) => x.id !== d.id)))

  // ---- GPS tracking while online
  const sendLoc = useCallback((p) => { api('/driver/location', { method: 'POST', body: { lat: p.lat, lng: p.lng, heading: p.heading || 0 } }).catch(() => {}) }, [])
  useEffect(() => {
    if (!online || sim || !navigator.geolocation) return
    let last = 0
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const np = { lat: p.coords.latitude, lng: p.coords.longitude, heading: p.coords.heading || 0 }
        setPos(np)
        if (Date.now() - last > 3000) { last = Date.now(); sendLoc(np) }
      },
      () => {}, { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 })
    return () => navigator.geolocation.clearWatch(id)
  }, [online, sim, sendLoc])
  useEffect(() => { // heartbeat keeps the driver "fresh" even when standing still
    if (!online) return
    const i = setInterval(() => posRef.current && sendLoc(posRef.current), 20000)
    return () => clearInterval(i)
  }, [online, sendLoc])

  const goOnline = async (next) => {
    setBusy(true)
    try {
      let p = pos
      if (next) {
        if (sim) p = p || center
        else {
          try { p = await getPosition() } catch (e) {
            toast({ title: 'GPS tidak tersedia', body: e.message + ' Kamu bisa pakai mode simulasi.', kind: 'error' })
            setBusy(false); return
          }
        }
        setPos(p)
      }
      setUser(await api('/driver/status', { method: 'POST', body: { online: next, lat: p?.lat || 0, lng: p?.lng || 0 } }))
    } catch (e) { toast({ title: 'Gagal mengubah status', body: e.message, kind: 'error' }) } finally { setBusy(false) }
  }

  const accept = async (o) => {
    setBusy(true)
    try { const r = await api(`/orders/${o.id}/accept`, { method: 'POST' }); setOrder(r); setJobs([]); refresh() }
    catch (e) { toast({ title: 'Tidak bisa menerima', body: e.message, kind: 'error' }); loadJobs() } finally { setBusy(false) }
  }
  const advance = async () => {
    const nx = nextOf(order)
    setBusy(true)
    try {
      const r = await api(`/orders/${order.id}/status`, { method: 'POST', body: { status: nx.to } })
      setOrder(r)
      if (nx.to === 'completed') { toast({ title: 'Perjalanan selesai 🎉', body: `Pendapatan ${idr(r.driver_earning)}`, kind: 'success' }); refresh(); setConfirm(null) }
    } catch (e) { toast({ title: 'Gagal memperbarui', body: e.message, kind: 'error' }) } finally { setBusy(false) }
  }
  const cancel = async () => {
    setBusy(true)
    try { await api(`/orders/${order.id}/cancel`, { method: 'POST', body: { reason: '' } }); setConfirm(null); refresh() }
    catch (e) { toast({ title: 'Gagal membatalkan', body: e.message, kind: 'error' }); setConfirm(null) } finally { setBusy(false) }
  }

  // simulation: tap the map to move the driver
  const onMapClick = (p) => { if (!sim || !online) return; setPos(p); sendLoc(p) }

  // route to the current target (leg 1) and, before the ride starts, pickup -> destination (leg 2)
  const active = order && ['accepted', 'arrived', 'ongoing', 'payment'].includes(order.status) ? order : null
  const aId = active?.id
  const aStatus = active?.status
  const pk = active?.pickup, dp = active?.dropoff
  const posKey = pos ? `${pos.lat.toFixed(3)},${pos.lng.toFixed(3)}` : '' // refetch roughly every 100 m
  useEffect(() => {
    if (!aId || aStatus === 'payment' || !pos) { setRoute(null); return }
    const to = aStatus === 'ongoing' ? dp : pk
    const ctl = new AbortController()
    getRoute(pos, to, ctl.signal).then((r) => setRoute(r)).catch(() => {})
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aId, aStatus, posKey])
  const [leg2, setLeg2] = useState(null)
  useEffect(() => {
    if (!aId || !['accepted', 'arrived'].includes(aStatus)) { setLeg2(null); return }
    const ctl = new AbortController()
    getRoute(pk, dp, ctl.signal).then((r) => setLeg2(r)).catch(() => {})
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aId, aStatus])

  // path actually driven for this order (the server keeps its own copy for the customer and admin)
  const activeId = active?.id
  useEffect(() => {
    if (!activeId) { setTrail([]); return }
    if (pos) setTrail((t) => addPoint(t, pos.lat, pos.lng))
  }, [activeId, pos])
  const trails = useMemo(() => (trail.length > 1 ? [{ id: 'me', coords: trail }] : undefined), [trail])

  const markers = useMemo(() => {
    const m = []
    if (active) {
      m.push({ id: 'p', kind: 'pickup', lat: active.pickup.lat, lng: active.pickup.lng })
      m.push({ id: 'd', kind: 'drop', lat: active.dropoff.lat, lng: active.dropoff.lng })
    } else jobs.forEach((j) => m.push({ id: 'j' + j.id, kind: 'pickup', lat: j.pickup.lat, lng: j.pickup.lng }))
    if (pos && online) m.push({ id: 'me', kind: 'me', lat: pos.lat, lng: pos.lng })
    return m
  }, [active, jobs, pos, online])
  const fit = useMemo(() => {
    if (active && pos) return ['ongoing', 'payment'].includes(active.status) ? [pos, active.dropoff] : [pos, active.pickup, active.dropoff]
    if (jobs.length && pos) return [pos, ...jobs.map((j) => j.pickup)]
    return pos ? [pos] : null
  }, [active, jobs, pos])

  const c = active?.customer
  return (
    <div className="relative h-full">
      <MapView center={pos || center} zoom={16} markers={markers} route={route?.coords} route2={leg2?.coords} trails={trails} fit={fit} padding={{ top: 90, bottom: active ? 330 : 300 }} onClick={onMapClick} focus={focus} />

      {/* top bar */}
      <div className="absolute inset-x-0 top-0 z-[900] mx-auto flex max-w-xl items-center gap-3 p-3 lg:mx-0 lg:max-w-[452px] lg:p-4">
        <div className="flex flex-1 items-center gap-3 rounded-3xl bg-white p-2 pr-4 shadow-lift ring-1 ring-line">
          <Avatar name={user.name} size={40} tone="ink" />
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{user.name}</p><p className="truncate text-xs text-mute">{user.vehicle?.model} · {user.vehicle?.plate}</p></div>
          <span className={'chip ' + (online ? 'bg-mint-100 text-mint-700' : 'bg-paper text-mute')}><span className={'h-1.5 w-1.5 rounded-full ' + (online ? 'bg-mint' : 'bg-mute')} />{online ? 'Online' : 'Offline'}</span>
        </div>
        {pos && <button onClick={() => setFocus({ ...pos, n: Date.now() })} className="grid h-14 w-14 shrink-0 place-items-center rounded-3xl bg-white shadow-lift ring-1 ring-line" aria-label="Ke posisiku"><Icon name="locate" /></button>}
      </div>

      <Sheet>
        <div className="max-h-[62dvh] overflow-y-auto p-5 pt-3">
          {pending && (
            <div className="text-center">
              <span className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-sun-100 text-sun-600"><Icon name="clock" size={26} /></span>
              <h2 className="text-xl font-bold">{user.status === 'suspended' ? 'Akun ditangguhkan' : 'Menunggu persetujuan admin'}</h2>
              <p className="mt-1 text-sm text-mute">{user.status === 'suspended' ? 'Hubungi admin untuk informasi lebih lanjut.' : 'Kamu akan mendapat notifikasi begitu akunmu disetujui, lalu bisa mulai menerima order.'}</p>
              {user.status === 'pending' && (user.docs_missing || []).length > 0 && (
                <Link to="/driver/profile#dokumen" className="btn-primary mt-4 inline-flex">Lengkapi foto, KTP, KTM, dan SIM</Link>
              )}
            </div>
          )}

          {!pending && !active && (
            <>
              <div className="flex items-center gap-4">
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-bold">{online ? (jobs.length ? `${jobs.length} order di sekitarmu` : 'Menunggu order…') : 'Kamu sedang offline'}</h2>
                  <p className="text-sm text-mute">{online ? 'Tetap buka halaman ini agar lokasimu terkirim.' : 'Online untuk mulai menerima order.'}</p>
                </div>
                <button onClick={() => goOnline(!online)} disabled={busy || (!online && !user.profile_complete)} role="switch" aria-checked={online} aria-label="Status online"
                  className={'relative h-10 w-[76px] shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ' + (online ? 'bg-mint' : 'bg-line')}>
                  <span className={'absolute top-1 grid h-8 w-8 place-items-center rounded-full bg-white shadow transition-all ' + (online ? 'left-[40px]' : 'left-1')}>{busy ? <Spinner className="h-4 w-4 text-mute" /> : <Icon name="power" size={16} className={online ? 'text-mint-700' : 'text-mute'} />}</span>
                </button>
              </div>
              {!user.profile_complete && ((user.docs_missing || []).length > 0 ? (
                <Link to="/driver/profile#dokumen" className="mt-3 block rounded-xl bg-coral-100 px-3 py-2 text-xs font-semibold text-coral-700">
                  Lengkapi profil dulu agar bisa online. Belum diunggah: {(user.docs_missing || []).map((k) => ({ photo: 'foto profil', ktp: 'KTP', ktm: 'KTM', sim: user.sim_label || 'SIM' }[k])).join(', ')}. Ketuk untuk melengkapi.
                </Link>
              ) : (
                <Link to="/driver/profile#dokumen" className="mt-3 block rounded-xl bg-sun-100 px-3 py-2 text-xs font-semibold text-sun-600">
                  Dokumenmu sedang diperiksa admin. Kamu bisa online setelah semuanya disetujui.
                </Link>
              ))}
              {user.overdue ? (
                <Link to="/driver/wallet" className="mt-3 block rounded-xl bg-coral-100 px-3 py-2 text-xs font-semibold text-coral-700">
                  Tanggungan {idr(user.dues)} sudah jatuh tempo. Kamu tidak menerima order baru sampai dibayar.
                </Link>
              ) : user.dues > 0 && (
                <Link to="/driver/wallet" className="mt-3 block rounded-xl bg-paper px-3 py-2 text-xs font-semibold text-ink-soft">
                  Tanggungan biaya layanan {idr(user.dues)}, bayar sebelum {dateTime(user.due_at)}.
                </Link>
              )}
              {user.qris_status !== 'approved' && (
                <Link to="/driver/profile" className="mt-3 block rounded-xl bg-sun-100 px-3 py-2 text-xs font-semibold text-sun-600">
                  {user.qris_status === 'pending' ? 'QRIS-mu menunggu persetujuan admin. Order QRIS belum masuk.' : 'Unggah QRIS di menu Akun agar bisa menerima order dengan pembayaran QRIS.'}
                </Link>
              )}
              <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-mute">
                <input type="checkbox" checked={sim} disabled={online} onChange={(e) => { setSim(e.target.checked); if (e.target.checked && !pos) setPos(center) }} className="h-4 w-4 accent-brand" />
                Mode simulasi (tanpa GPS): ketuk peta untuk memindahkan posisimu{online && sim ? '' : online ? ' — matikan online dulu untuk mengubah' : ''}
              </label>
              {online && (
                <ul className="mt-4 space-y-3">
                  {jobs.map((j) => <JobCard key={j.id} o={j} onAccept={accept} busy={busy} />)}
                  {jobs.length === 0 && <li className="rounded-3xl bg-paper p-6 text-center text-sm text-mute">Belum ada order di radius pencarian. Order baru muncul otomatis di sini.</li>}
                </ul>
              )}
            </>
          )}

          {active && (
            <>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-xl font-bold">{active.status === 'payment' ? 'Menunggu pembayaran' : active.status === 'ongoing' ? 'Antar ke tujuan' : active.status === 'arrived' ? 'Tunggu penumpang' : 'Jemput penumpang'}</h2>
                  <p className="truncate text-sm text-mute">{['ongoing', 'payment'].includes(active.status) ? active.dropoff.address : active.pickup.address}</p>
                </div>
                {route && active.status !== 'payment' && <div className="shrink-0 rounded-2xl bg-brand-50 px-3.5 py-2 text-center"><p className="font-display text-lg font-extrabold leading-none text-brand">{fmtKm(route.km)}</p><p className="text-xs font-semibold text-brand">{route.min} mnt</p></div>}
              </div>
              <div className="mb-3 flex items-center gap-3 rounded-3xl bg-paper p-3">
                <Avatar name={c?.name || '?'} tone="sun" />
                <div className="min-w-0 flex-1"><p className="truncate font-bold">{c?.name}</p><p className="text-xs text-mute">{active.code} · {fmtKm(active.distance_km)}</p></div>
                {c?.phone && <a href={`tel:${c.phone}`} className="grid h-11 w-11 place-items-center rounded-2xl bg-brand text-white shadow-pop" aria-label={`Telepon ${c.name}`}><Icon name="phone" size={18} /></a>}
              </div>
              {active.notes && <p className="mb-3 rounded-xl bg-sun-100 px-3 py-2 text-sm"><b>Catatan:</b> {active.notes}</p>}
              <div className="mb-3 flex items-center justify-between rounded-2xl ring-1 ring-line px-4 py-3 text-sm">
                <span className="text-mute">{active.payment === 'cash' ? 'Tagih tunai' : 'Dibayar via QRIS-mu'}</span>
                <span className="font-display text-lg font-extrabold">{idr(active.fare)}</span>
              </div>
              {active.status === 'payment' && (
                <p className={'mb-3 rounded-xl px-3 py-2 text-sm font-semibold ' + (active.paid_at ? 'bg-mint-100 text-mint-700' : 'bg-sun-100 text-sun-600')}>
                  {active.paid_at ? 'Customer menyatakan sudah membayar. Cek uang masuk di aplikasi bankmu, lalu selesaikan.' : 'Customer sedang scan QRIS-mu. Cek uang masuk di aplikasi bankmu sebelum menyelesaikan.'}
                </p>
              )}
              <button className="btn-primary w-full py-3.5" disabled={busy}
                onClick={() => (nextOf(active).to === 'completed' ? setConfirm('complete') : advance())}>
                <Icon name={nextOf(active).icon} size={18} />{nextOf(active).label}
              </button>
              {['accepted', 'arrived'].includes(active.status) && <button className="btn-danger mt-2 w-full" onClick={() => setConfirm('cancel')}>Batalkan order</button>}
              {sim && <p className="mt-3 text-center text-xs text-mute">Mode simulasi: ketuk peta untuk menggerakkan posisimu dan lihat pelanggan melacak secara live.</p>}
            </>
          )}
        </div>
      </Sheet>

      <Confirm open={confirm === 'complete'} onClose={() => setConfirm(null)} onConfirm={advance} busy={busy} title="Selesaikan perjalanan?" confirmLabel="Ya, selesai"
        text={active?.payment === 'cash' ? `Pastikan kamu sudah menerima uang tunai ${idr(active.fare)} dari penumpang. Biaya layanan ${idr(active.fee)} masuk ke tanggunganmu.` : `Pastikan ${idr(active?.fare)} dari QRIS sudah masuk ke rekeningmu. Biaya layanan ${idr(active?.fee)} masuk ke tanggunganmu.`} />
      <Confirm open={confirm === 'cancel'} onClose={() => setConfirm(null)} onConfirm={cancel} busy={busy} danger title="Batalkan order?" confirmLabel="Ya, batalkan"
        text="Penumpang akan diberi tahu dan perlu memesan ulang. Hindari membatalkan terlalu sering." />
    </div>
  )
}
