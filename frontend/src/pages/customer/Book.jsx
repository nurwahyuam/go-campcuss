import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon'
import LocationPhoto from '../../components/LocationPhoto'
import MapView from '../../components/MapView'
import { Sheet, Spinner } from '../../components/UI'
import { api } from '../../services/api'
import { useAuth, useConfig, useToast } from '../../context/AppContext'
import { getPosition, getRoute, reverseGeocode, searchPlaces } from '../../services/geo'
import { idr, km as fmtKm, SERVICE_ICON } from '../../utils/format'
import { fareOf } from '../../utils/fare'
import { getPrefs } from '../../utils/prefs'


function SearchPanel({ field, center, campus, onSelect, onMap, onLocate, onClose }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState([])
  const [busy, setBusy] = useState(false)
  const inputRef = useRef(null)
  useEffect(() => { inputRef.current?.focus() }, [])

  useEffect(() => {
    if (q.trim().length < 3) { setRes([]); return }
    const ctl = new AbortController()
    setBusy(true)
    const t = setTimeout(async () => {
      try { setRes(await searchPlaces(q.trim(), center, ctl.signal)) } catch { /* aborted/offline */ }
      setBusy(false)
    }, 550)
    return () => { clearTimeout(t); ctl.abort(); setBusy(false) }
  }, [q, center])

  const local = campus.filter((l) => !q || l.name.toLowerCase().includes(q.toLowerCase()))
  const title = field === 'pickup' ? 'Titik jemput' : 'Tujuan'
  return (
    <div className="absolute inset-0 z-[1200] flex animate-fade flex-col bg-white">
      <div className="flex items-center gap-2 border-b border-line p-4">
        <button onClick={onClose} className="grid h-10 w-10 place-items-center rounded-xl bg-paper" aria-label="Kembali"><Icon name="left" /></button>
        <div className="relative flex-1">
          <Icon name="search" size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-mute" />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} className="field !rounded-xl !py-2.5 pl-10" placeholder={`Cari ${title.toLowerCase()}`} aria-label={`Cari ${title}`} />
          {busy && <Spinner className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand" />}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        <div className="mb-4 grid grid-cols-2 gap-2">
          {field === 'pickup' && <button onClick={onLocate} className="btn-soft btn-sm"><Icon name="locate" size={16} />Lokasi saya</button>}
          <button onClick={onMap} className={'btn-soft btn-sm ' + (field === 'pickup' ? '' : 'col-span-2')}><Icon name="pin" size={16} />Pilih di peta</button>
        </div>
        {local.length > 0 && (
          <>
            <p className="mb-2 text-sm font-semibold text-mute">Lokasi kampus</p>
            <ul className="mb-4">
              {local.map((l) => (
                <li key={l.id}>
                  <button onClick={() => onSelect({ lat: l.lat, lng: l.lng, address: l.name })} className="flex w-full items-center gap-3 rounded-2xl p-3 text-left hover:bg-paper">
                    <LocationPhoto loc={l} className="h-12 w-12 shrink-0 rounded-xl" iconSize={18} />
                    <span className="min-w-0"><span className="block truncate font-semibold">{l.name}</span><span className="block text-xs text-mute">{l.category}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {res.length > 0 && (
          <>
            <p className="mb-2 text-sm font-semibold text-mute">Hasil pencarian peta</p>
            <ul>
              {res.map((p) => (
                <li key={p.id}>
                  <button onClick={() => onSelect({ lat: p.lat, lng: p.lng, address: p.name })} className="flex w-full items-center gap-3 rounded-2xl p-3 text-left hover:bg-paper">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-sun-100 text-sun-600"><Icon name="search" size={18} /></span>
                    <span className="min-w-0"><span className="block truncate font-semibold">{p.name}</span><span className="block truncate text-xs text-mute">{p.address}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {q.trim().length >= 3 && !busy && res.length === 0 && local.length === 0 && (
          <p className="py-10 text-center text-sm text-mute">Tidak ada hasil untuk “{q}”. Coba kata kunci lain atau pilih di peta.</p>
        )}
      </div>
    </div>
  )
}

export default function Book() {
  const cfg = useConfig()
  const { user } = useAuth()
  const toast = useToast()
  const nav = useNavigate()

  const [pickup, setPickup] = useState(null)
  const [dropoff, setDropoff] = useState(null)
  const [search, setSearch] = useState(null) // 'pickup' | 'dropoff'
  const [picking, setPicking] = useState(null)
  const [mapCenter, setMapCenter] = useState(null)
  const [focus, setFocus] = useState(null)
  const [route, setRoute] = useState(null)
  const [routing, setRouting] = useState(false)
  const [service, setService] = useState(() => getPrefs().service || 'ride')
  const [payment, setPayment] = useState(() => getPrefs().payment || 'cash')
  const [notes, setNotes] = useState('')
  const [nearby, setNearby] = useState(null)
  const [busy, setBusy] = useState(false)
  const [me, setMe] = useState(null)
  const [gpsTried, setGpsTried] = useState(false)

  useEffect(() => { if (user.active_order) nav(`/app/order/${user.active_order}`, { replace: true }) }, [user.active_order, nav])

  // default pickup = GPS position (if allowed), else wait for user choice
  useEffect(() => {
    let off = false
    getPosition().then(async (p) => {
      if (off) return
      setMe(p)
      const address = await reverseGeocode(p.lat, p.lng).catch(() => 'Lokasi saya')
      if (!off) setPickup((cur) => cur || { lat: p.lat, lng: p.lng, address })
    }).catch(() => {}).finally(() => !off && setGpsTried(true))
    return () => { off = true }
  }, [])

  const center = cfg?.center || { lat: -7.4478, lng: 112.7183 }
  const services = useMemo(() => cfg?.services || [], [cfg])
  // destinations with a photo first, then the rest in the admin's order
  const quick = useMemo(() => { const all = cfg?.locations || []; return [...all.filter((l) => l.has_image), ...all.filter((l) => !l.has_image)].slice(0, 10) }, [cfg])
  useEffect(() => { if (payment === 'qris' && cfg && !cfg.qris_available) setPayment('cash') }, [payment, cfg])
  useEffect(() => { if (services.length && !services.find((s) => s.key === service)) setService(services[0].key) }, [services, service])

  // route (OSRM, free)
  useEffect(() => {
    if (!pickup || !dropoff) { setRoute(null); return }
    const ctl = new AbortController()
    setRouting(true)
    getRoute(pickup, dropoff, ctl.signal).then((r) => { setRoute(r); setRouting(false) }).catch(() => {})
    return () => ctl.abort()
  }, [pickup, dropoff])

  const sc = services.find((s) => s.key === service)
  const fare = sc && route ? fareOf(sc, route.km) : 0
  useEffect(() => {
    if (!route || !pickup || !dropoff) { setNearby(null); return }
    api('/fare', { method: 'POST', body: { service, pickup, dropoff, distance_km: route.km } })
      .then((r) => setNearby(r.drivers_nearby)).catch((e) => { setNearby(null); if (e.status === 400) toast({ title: e.message, kind: 'error' }) })
  }, [service, route]) // eslint-disable-line react-hooks/exhaustive-deps

  const markers = useMemo(() => {
    const m = []
    if (pickup) m.push({ id: 'p', kind: 'pickup', lat: pickup.lat, lng: pickup.lng })
    if (dropoff) m.push({ id: 'd', kind: 'drop', lat: dropoff.lat, lng: dropoff.lng })
    if (me && !picking) m.push({ id: 'me', kind: 'me', lat: me.lat, lng: me.lng })
    return m
  }, [pickup, dropoff, me, picking])
  const fit = useMemo(() => (pickup && dropoff ? [pickup, dropoff] : pickup ? [pickup] : null), [pickup, dropoff])
  const routeCoords = useMemo(() => route?.coords, [route])
  const onMove = useCallback((c) => setMapCenter(c), [])

  const choose = (place) => {
    if (search === 'pickup') setPickup(place); else setDropoff(place)
    setSearch(null)
  }
  const locate = async () => {
    try {
      const p = await getPosition()
      setMe(p)
      const address = await reverseGeocode(p.lat, p.lng)
      setPickup({ lat: p.lat, lng: p.lng, address })
      setSearch(null)
    } catch (e) { toast({ title: 'Lokasi belum tersedia', body: e.message, kind: 'error' }) }
  }
  const startPick = (field) => { setSearch(null); setPicking(field) }
  const confirmPick = async () => {
    if (!mapCenter) return
    const field = picking
    setPicking(null)
    const place = { lat: mapCenter.lat, lng: mapCenter.lng, address: 'Mencari alamat…' }
    field === 'pickup' ? setPickup(place) : setDropoff(place)
    const address = await reverseGeocode(mapCenter.lat, mapCenter.lng).catch(() => 'Titik di peta')
    const upd = (cur) => (cur && cur.lat === place.lat ? { ...cur, address } : cur)
    field === 'pickup' ? setPickup(upd) : setDropoff(upd)
  }

  const order = async () => {
    setBusy(true)
    try {
      const o = await api('/orders', { method: 'POST', body: { service, pickup, dropoff, distance_km: route.km, duration_min: route.min, payment, notes } })
      nav(`/app/order/${o.id}`)
    } catch (e) { toast({ title: 'Pesanan belum bisa dibuat', body: e.message, kind: 'error' }) } finally { setBusy(false) }
  }

  const sheetPad = dropoff && pickup ? 360 : 200
  const qrisOn = !!cfg?.qris_available

  return (
    <div className="relative h-full">
      <MapView center={pickup || center} zoom={16} markers={markers} route={routeCoords} fit={fit} padding={{ top: 120, bottom: sheetPad }}
        onMove={onMove} focus={focus} controls={false} />

      {/* crosshair for "pick on map" */}
      {picking && (
        <>
          <div className="pointer-events-none absolute left-1/2 top-1/2 z-[800] -translate-x-1/2 -translate-y-full">
            <div className="flex flex-col items-center animate-fade">
              <span className="rounded-lg bg-ink px-2.5 py-1 text-xs font-semibold text-white">{picking === 'pickup' ? 'Jemput di sini' : 'Tujuan di sini'}</span>
              <Icon name="pin" size={40} stroke={2.4} className={picking === 'pickup' ? 'text-brand' : 'text-sun-600'} />
            </div>
          </div>
          <Sheet>
            <div className="p-5 pt-3">
              <p className="mb-3 text-sm text-mute">Geser peta sampai pin berada tepat di titik yang kamu mau.</p>
              <div className="grid grid-cols-2 gap-3">
                <button className="btn-ghost" onClick={() => setPicking(null)}>Batal</button>
                <button className="btn-primary" onClick={confirmPick}>Pilih titik ini</button>
              </div>
            </div>
          </Sheet>
        </>
      )}

      {!picking && (
        <>
          {/* route card */}
          <div className="absolute inset-x-0 top-0 z-[900] mx-auto max-w-xl p-3 lg:mx-0 lg:max-w-[452px] lg:p-4">
            <div className="rounded-3xl bg-white p-2 shadow-lift ring-1 ring-line">
              <button onClick={() => setSearch('pickup')} className="flex w-full items-center gap-3 rounded-2xl p-2.5 text-left hover:bg-paper">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50"><span className="h-3.5 w-3.5 rounded-full bg-brand ring-4 ring-brand-200" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-mute">Jemput</span>
                  <span className="block truncate font-semibold">{pickup?.address || (gpsTried ? 'Pilih titik jemput' : 'Mencari lokasimu…')}</span>
                </span>
              </button>
              <div className="ml-[26px] h-px w-[calc(100%-3rem)] bg-line" />
              <button onClick={() => setSearch('dropoff')} className="flex w-full items-center gap-3 rounded-2xl p-2.5 text-left hover:bg-paper">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sun-100"><span className="h-3.5 w-3.5 rounded-[5px] bg-sun ring-4 ring-sun/30" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-mute">Tujuan</span>
                  <span className={'block truncate font-semibold ' + (dropoff ? '' : 'text-mute')}>{dropoff?.address || 'Mau ke mana?'}</span>
                </span>
              </button>
            </div>
          </div>

          {pickup && !dropoff && (
            <button onClick={() => { setFocus({ lat: pickup.lat, lng: pickup.lng, n: Date.now(), zoom: 17 }) }} className="absolute right-3 top-[150px] z-[800] grid h-11 w-11 place-items-center rounded-2xl bg-white shadow-lift" aria-label="Ke titik jemput"><Icon name="locate" /></button>
          )}

          <Sheet>
            {!dropoff ? (
              <div className="p-5 pt-3">
                <h2 className="text-xl font-bold">Mau ke mana hari ini?</h2>
                <p className="mb-4 text-sm text-mute">Pilih tujuan cepat atau cari di peta.</p>
                <div className="no-scrollbar -mx-5 flex snap-x gap-3 overflow-x-auto px-5 pb-2">
                  {quick.map((l) => (
                    <button key={l.id} disabled={!pickup} onClick={() => setDropoff({ lat: l.lat, lng: l.lng, address: l.name })}
                      className="group w-36 shrink-0 snap-start overflow-hidden rounded-2xl bg-white text-left ring-1 ring-line transition duration-200 hover:-translate-y-0.5 hover:shadow-lift active:scale-[.97] disabled:opacity-50 disabled:hover:translate-y-0">
                      <LocationPhoto loc={l} className="h-20 w-full transition-transform duration-300 group-hover:scale-105" />
                      <span className="block px-2.5 py-2"><span className="block truncate text-sm font-bold">{l.name}</span><span className="block truncate text-xs text-mute">{l.category}</span></span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="max-h-[calc(100dvh-72px-170px)] overflow-y-auto p-5 pt-3">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-xl font-bold">Pilih layanan</h2>
                    <p className="text-sm text-mute">
                      {routing ? 'Menghitung rute…' : route ? `${fmtKm(route.km)} · sekitar ${route.min} menit${route.approx ? ' (perkiraan)' : ''}` : ''}
                    </p>
                  </div>
                  <button onClick={() => setDropoff(null)} className="grid h-9 w-9 place-items-center rounded-xl bg-paper text-mute" aria-label="Hapus tujuan"><Icon name="x" size={18} /></button>
                </div>
                <div className="space-y-2" role="radiogroup" aria-label="Layanan">
                  {services.map((s) => {
                    const sel = s.key === service
                    return (
                      <button key={s.key} role="radio" aria-checked={sel} onClick={() => setService(s.key)}
                        className={'flex w-full items-center gap-3 rounded-2xl p-3 text-left ring-1 transition ' + (sel ? 'bg-brand-50 ring-brand' : 'bg-white ring-line hover:bg-paper')}>
                        <span className={'grid h-12 w-12 shrink-0 place-items-center rounded-2xl ' + (sel ? 'bg-brand text-white' : 'bg-paper text-ink')}><Icon name={SERVICE_ICON[s.key] || 'bike'} /></span>
                        <span className="min-w-0 flex-1"><span className="block font-bold">{s.name}</span><span className="block truncate text-xs text-mute">{s.desc}</span></span>
                        <span className="font-display text-lg font-extrabold">{route ? idr(fareOf(s, route.km)) : '—'}</span>
                      </button>
                    )
                  })}
                </div>
                <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} className="field mt-3 !py-2.5" placeholder="Catatan untuk driver (opsional)" aria-label="Catatan" />
                <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Metode bayar">
                  <button role="radio" aria-checked={payment === 'cash'} onClick={() => setPayment('cash')} className={'flex items-center gap-2 rounded-2xl px-3 py-2.5 text-left text-sm font-semibold ring-1 ' + (payment === 'cash' ? 'bg-brand-50 text-brand ring-brand' : 'ring-line')}>
                    <Icon name="cash" size={18} />Tunai
                  </button>
                  <button role="radio" aria-checked={payment === 'qris'} disabled={!qrisOn} onClick={() => setPayment('qris')} className={'flex items-center gap-2 rounded-2xl px-3 py-2.5 text-left text-sm font-semibold ring-1 disabled:opacity-50 ' + (payment === 'qris' ? 'bg-brand-50 text-brand ring-brand' : 'ring-line')}>
                    <Icon name="qr" size={18} /><span className="min-w-0"><span className="block">QRIS</span><span className="block truncate text-xs font-medium text-mute">{qrisOn ? 'Bayar saat sampai tujuan' : 'Belum ada driver QRIS'}</span></span>
                  </button>
                </div>
                {!user.has_avatar && (
                  <div className="mt-3 flex items-start gap-3 rounded-2xl bg-coral-100 p-3 text-sm text-coral-700" role="alert">
                    <Icon name="user" size={18} className="mt-0.5 shrink-0" />
                    <p><b>Foto profil belum ada.</b> Driver perlu mengenali kamu, jadi unggah foto dulu sebelum memesan.</p>
                  </div>
                )}
                <button className="btn-primary mt-3 w-full py-3.5" disabled={user.has_avatar && (busy || !route || routing)} onClick={user.has_avatar ? order : () => nav('/app/profile')}>
                  {busy ? <Spinner /> : user.has_avatar ? `Pesan ${sc?.name || ''} · ${idr(fare)}` : 'Unggah foto profil dulu'}
                </button>
                {nearby === 0 && <p className="mt-2 text-center text-xs font-semibold text-sun-600">Belum ada driver online di sekitarmu. Pesanan tetap bisa dibuat dan akan menunggu.</p>}
                {nearby > 0 && <p className="mt-2 text-center text-xs font-semibold text-mint-700">{nearby} driver tersedia di sekitar titik jemput</p>}
              </div>
            )}
          </Sheet>
        </>
      )}

      {search && (
        <SearchPanel field={search} center={center} campus={cfg?.locations || []} onSelect={choose} onMap={() => startPick(search)} onLocate={locate} onClose={() => setSearch(null)} />
      )}
    </div>
  )
}
