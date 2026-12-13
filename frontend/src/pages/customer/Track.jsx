import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Icon from '../../components/Icon'
import MapView from '../../components/MapView'
import { Avatar, Confirm, PageLoader, Sheet, Spinner, Stars } from '../../components/UI'
import { api } from '../../services/api'
import { useAuth, useEvent, useToast } from '../../context/AppContext'
import { getRoute, haversine } from '../../services/geo'
import { idr, km as fmtKm, payLabel } from '../../utils/format'
import { addPoint } from '../../utils/trail'

const STEPS = ['accepted', 'arrived', 'ongoing', 'payment', 'completed']
const COPY = {
  accepted: ['Driver menuju titik jemput', 'Tunggu di titik jemput ya.'],
  arrived: ['Driver sudah tiba', 'Temui driver di titik jemput.'],
  ongoing: ['Dalam perjalanan', 'Duduk manis, hati-hati di jalan.'],
  payment: ['Sudah sampai tujuan', 'Bayar ke driver dengan scan QRIS.'],
}

export default function Track() {
  const { id } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const { refresh } = useAuth()
  const [o, setO] = useState(null)
  const [gone, setGone] = useState(false)
  const [driverPos, setDriverPos] = useState(null)
  const [trail, setTrail] = useState([])
  const [route, setRoute] = useState(null)
  const [eta, setEta] = useState(null)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rating, setRating] = useState(0)
  const [review, setReview] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [qris, setQris] = useState(null)
  const [payee, setPayee] = useState('')
  const lastRouteFrom = useRef(null)

  useEffect(() => { api(`/orders/${id}`).then((x) => { setO(x); setTrail(x.trail || []) }).catch(() => setGone(true)) }, [id])
  useEvent('order', (d) => { if (d.id === id) { setO(d); refresh() } })
  useEvent('driver_loc', (d) => {
    if (d.order_id !== id) return
    setDriverPos({ lat: d.lat, lng: d.lng })
    setTrail((t) => addPoint(t, d.lat, d.lng))
  })

  useEffect(() => {
    if (o?.status !== 'searching') return
    const t0 = new Date(o.created_at).getTime()
    const tick = () => setElapsed(Math.floor((Date.now() - t0) / 1000))
    tick()
    const i = setInterval(tick, 1000)
    return () => clearInterval(i)
  }, [o?.status, o?.created_at])

  // the QRIS is only handed out while this order waits for payment
  useEffect(() => {
    if (o?.status !== 'payment') return
    api('/qris').then((d) => { setQris(d.image); setPayee(d.driver_name || '') }).catch(() => setQris(''))
  }, [o?.status])

  const dPos = driverPos || (o?.driver ? { lat: o.driver.lat, lng: o.driver.lng } : null)
  const status = o?.status

  // route: driver -> pickup while waiting, pickup -> dropoff while riding
  useEffect(() => {
    if (!o) return
    let from, to
    if (status === 'accepted' && dPos) { from = dPos; to = o.pickup }
    else if (status === 'ongoing') { from = dPos || o.pickup; to = o.dropoff }
    else if (status === 'searching' || status === 'arrived') { from = o.pickup; to = o.dropoff }
    else { setRoute(null); return }
    const key = status
    const last = lastRouteFrom.current
    if (last && last.key === key && haversine(last.from, from) < 0.15) return
    lastRouteFrom.current = { key, from }
    const ctl = new AbortController()
    getRoute(from, to, ctl.signal).then((r) => { setRoute(r.coords); setEta(Math.max(1, r.min)); }).catch(() => {})
    return () => ctl.abort()
  }, [o, status, dPos])

  const markers = useMemo(() => {
    if (!o) return []
    const m = [{ id: 'p', kind: 'pickup', lat: o.pickup.lat, lng: o.pickup.lng }, { id: 'd', kind: 'drop', lat: o.dropoff.lat, lng: o.dropoff.lng }]
    if (dPos && ['accepted', 'arrived', 'ongoing', 'payment'].includes(status)) m.push({ id: 'v', kind: 'driver', vehicle: o.driver?.vehicle?.type, busy: true, lat: dPos.lat, lng: dPos.lng })
    return m
  }, [o, dPos, status])
  const trails = useMemo(() => (trail.length > 1 ? [{ id: 'driver', coords: trail }] : undefined), [trail])
  const fit = useMemo(() => {
    if (!o) return null
    // include up to ~30 points of the driven path so the whole trail stays in view
    const step = Math.max(1, Math.ceil(trail.length / 30))
    const seen = trail.filter((_, i) => i % step === 0).map(([lat, lng]) => ({ lat, lng }))
    if (dPos && ['accepted', 'arrived'].includes(status)) return [dPos, o.pickup, ...seen]
    if (dPos && (status === 'ongoing' || status === 'payment')) return [dPos, o.dropoff, ...seen]
    return [o.pickup, o.dropoff]
  }, [o, dPos, status, trail])

  const markPaid = async () => {
    setBusy(true)
    try { setO(await api(`/orders/${id}/paid`, { method: 'POST' })) }
    catch (e) { toast({ title: 'Gagal mengirim konfirmasi', body: e.message, kind: 'error' }) } finally { setBusy(false) }
  }

  const cancel = useCallback(async () => {
    setBusy(true)
    try { await api(`/orders/${id}/cancel`, { method: 'POST', body: { reason: '' } }); setConfirm(false); refresh() }
    catch (e) { toast({ title: 'Gagal membatalkan', body: e.message, kind: 'error' }); setConfirm(false) }
    finally { setBusy(false) }
  }, [id, refresh, toast])

  const submitRating = async () => {
    setBusy(true)
    try { setO(await api(`/orders/${id}/rate`, { method: 'POST', body: { rating, review } })); toast({ title: 'Terima kasih atas penilaianmu!', kind: 'success' }) }
    catch (e) { toast({ title: e.message, kind: 'error' }) } finally { setBusy(false) }
  }

  if (gone) return <div className="p-8 text-center"><p className="mb-4 font-bold">Pesanan tidak ditemukan.</p><button className="btn-primary" onClick={() => nav('/app')}>Kembali</button></div>
  if (!o) return <PageLoader />

  const d = o.driver
  const stepIdx = STEPS.indexOf(status)
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0'), ss = String(elapsed % 60).padStart(2, '0')

  return (
    <div className="relative h-full">
      <MapView center={o.pickup} zoom={16} markers={markers} route={route} trails={trails} fit={fit} padding={{ top: 40, bottom: 330 }} />
      <button onClick={() => nav('/app')} className="absolute left-3 top-3 z-[800] grid h-11 w-11 place-items-center rounded-2xl bg-white shadow-lift" aria-label="Kembali ke beranda"><Icon name="left" /></button>
      {trails && (
        <div className="absolute left-16 top-3 z-[800] flex h-11 items-center gap-2 rounded-2xl bg-white px-3.5 text-sm font-semibold shadow-lift">
          <span className="h-1.5 w-6 rounded-full bg-sun" aria-hidden="true" />Jalur yang dilalui driver
        </div>
      )}

      <Sheet className={status === 'payment' ? 'max-h-[88dvh] overflow-y-auto' : ''}>
        <div className="p-5 pt-3">
          {status === 'searching' && (
            <div className="text-center">
              <div className="relative mx-auto mb-4 mt-1 grid h-20 w-20 place-items-center">
                <span className="absolute inset-0 animate-ring rounded-full bg-brand/30" />
                <span className="absolute inset-0 animate-ring rounded-full bg-brand/30 [animation-delay:.9s]" />
                <span className="relative grid h-16 w-16 place-items-center rounded-full bg-brand text-white shadow-pop"><Icon name="bike" size={28} /></span>
              </div>
              <h2 className="text-xl font-bold">Mencari driver terdekat…</h2>
              <p className="mt-1 text-sm text-mute">Sudah {mm}:{ss}. Kami batalkan otomatis kalau belum ada yang menerima.</p>
            </div>
          )}

          {['accepted', 'arrived', 'ongoing', 'payment'].includes(status) && d && (
            <>
              <div className="mb-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-xl font-bold">{COPY[status][0]}</h2>
                  <p className="text-sm text-mute">{COPY[status][1]}</p>
                </div>
                {eta && (status === 'accepted' || status === 'ongoing') && <div className="shrink-0 rounded-2xl bg-brand-50 px-3.5 py-2 text-center"><p className="font-display text-xl font-extrabold leading-none text-brand">{eta}</p><p className="text-xs font-semibold text-brand">menit</p></div>}
              </div>
              <div className="mb-4 flex gap-1.5" aria-hidden="true">
                {[0, 1, 2].map((i) => <span key={i} className={'h-1.5 flex-1 rounded-full ' + (i <= stepIdx ? 'bg-brand' : 'bg-line')} />)}
              </div>
              <div className="flex items-center gap-3 rounded-3xl bg-paper p-3">
                <Avatar name={d.name} tone="ink" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{d.name}</p>
                  <p className="flex items-center gap-1 text-sm text-mute"><Icon name="star" size={14} className="text-sun" />{d.rating ? d.rating.toFixed(1) : 'Baru'}{d.rating_count ? ` (${d.rating_count})` : ''}</p>
                </div>
                <div className="text-right">
                  <p className="rounded-lg bg-white px-2.5 py-1 font-display text-sm font-bold ring-1 ring-line">{d.vehicle?.plate}</p>
                  <p className="mt-1 text-xs text-mute">{d.vehicle?.model}{d.vehicle?.color ? ` · ${d.vehicle.color}` : ''}</p>
                </div>
                <a href={`tel:${d.phone}`} className="grid h-11 w-11 place-items-center rounded-2xl bg-brand text-white shadow-pop" aria-label={`Telepon ${d.name}`}><Icon name="phone" size={18} /></a>
              </div>
              {status === 'payment' && (
                <div className="mt-4 rounded-3xl bg-brand-50 p-4 text-center ring-1 ring-brand/20">
                  <p className="text-sm font-semibold text-brand">{payee ? `Bayar ke ${payee}` : 'Total yang dibayar'}</p>
                  <p className="font-display text-3xl font-extrabold">{idr(o.fare)}</p>
                  <div className="mx-auto mt-3 grid h-56 w-56 place-items-center overflow-hidden rounded-2xl bg-white p-2 ring-1 ring-line">
                    {qris === null ? <Spinner /> : qris ? <img src={qris} alt={`Kode QRIS untuk membayar ${idr(o.fare)}`} className="h-full w-full object-contain" /> : <p className="px-3 text-sm text-mute">QRIS driver tidak bisa dimuat. Minta driver membayar tunai atau hubungi admin.</p>}
                  </div>
                  <p className="mt-3 text-xs text-mute">Scan dengan aplikasi bank atau e-wallet, masukkan nominal {idr(o.fare)}, lalu bayar. Uang masuk langsung ke driver.</p>
                  {o.paid_at ? (
                    <p className="mt-3 flex items-center justify-center gap-2 rounded-2xl bg-white py-3 text-sm font-bold text-mint-700"><Icon name="check" size={16} stroke={3} />Menunggu driver mengecek uang masuk</p>
                  ) : (
                    <button className="btn-primary mt-3 w-full py-3.5" disabled={busy} onClick={markPaid}>{busy ? <Spinner /> : 'Saya sudah bayar'}</button>
                  )}
                </div>
              )}
            </>
          )}

          {status === 'completed' && (
            <div className="text-center">
              <span className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-mint text-white"><Icon name="check" size={28} stroke={3} /></span>
              <h2 className="text-xl font-bold">Sampai tujuan!</h2>
              <p className="mt-1 text-sm text-mute">Total {idr(o.fare)} · {o.payment === 'cash' ? 'bayar tunai ke driver' : o.payment === 'qris' ? 'dibayar dengan QRIS' : 'sudah dibayar dari saldo'}</p>
              {o.rating ? (
                <div className="mt-4 flex flex-col items-center gap-2"><Stars value={o.rating} /><p className="text-sm text-mute">Kamu sudah memberi penilaian.</p><button className="btn-primary mt-2 w-full" onClick={() => nav('/app')}>Pesan lagi</button></div>
              ) : (
                <div className="mt-4 space-y-3">
                  <p className="text-sm font-semibold">Bagaimana perjalananmu dengan {d?.name}?</p>
                  <Stars value={rating} onChange={setRating} size={36} />
                  <input className="field" placeholder="Tulis ulasan (opsional)" maxLength={300} value={review} onChange={(e) => setReview(e.target.value)} aria-label="Ulasan" />
                  <div className="grid grid-cols-2 gap-3">
                    <button className="btn-ghost" onClick={() => nav('/app')}>Lewati</button>
                    <button className="btn-primary" disabled={!rating || busy} onClick={submitRating}>{busy ? <Spinner /> : 'Kirim'}</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {status === 'cancelled' && (
            <div className="text-center">
              <span className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-coral-100 text-coral-700"><Icon name="x" size={28} stroke={3} /></span>
              <h2 className="text-xl font-bold">Pesanan dibatalkan</h2>
              <p className="mt-1 text-sm text-mute">{o.cancel_reason}{o.payment === 'wallet' ? ' Dana sudah dikembalikan ke saldo kamu.' : ''}</p>
              <button className="btn-primary mt-5 w-full" onClick={() => nav('/app')}>Pesan lagi</button>
            </div>
          )}

          {['searching', 'accepted', 'arrived', 'ongoing', 'payment'].includes(status) && (
            <div className="mt-4 space-y-3">
              <div className="flex items-start gap-3 rounded-2xl ring-1 ring-line p-3 text-sm">
                <div className="flex flex-col items-center pt-1"><span className="h-2.5 w-2.5 rounded-full bg-brand" /><span className="my-1 h-5 w-px bg-line" /><span className="h-2.5 w-2.5 rounded-[3px] bg-sun" /></div>
                <div className="min-w-0 flex-1 space-y-2.5"><p className="truncate font-semibold">{o.pickup.address}</p><p className="truncate font-semibold">{o.dropoff.address}</p></div>
                <div className="text-right"><p className="font-display font-extrabold">{idr(o.fare)}</p><p className="text-xs text-mute">{payLabel(o.payment)} · {fmtKm(o.distance_km)}</p></div>
              </div>
              {['searching', 'accepted', 'arrived'].includes(status) && <button className="btn-danger w-full" onClick={() => setConfirm(true)}>Batalkan pesanan</button>}
            </div>
          )}
        </div>
      </Sheet>
      <Confirm open={confirm} onClose={() => setConfirm(false)} onConfirm={cancel} busy={busy} danger title="Batalkan pesanan?" confirmLabel="Ya, batalkan"
        text={o.payment === 'wallet' ? 'Dana pesanan akan dikembalikan penuh ke saldo kamu.' : 'Pesanan akan dibatalkan dan driver diberi tahu.'} />
    </div>
  )
}
