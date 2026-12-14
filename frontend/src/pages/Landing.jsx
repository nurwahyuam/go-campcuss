import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import Icon, { Logo } from '../components/Icon'
import MapView from '../components/MapView'
import { useAuth, useConfig, homeFor } from '../context/AppContext'

const FALLBACK = { lat: -7.4478, lng: 112.7183 }

/** A looping demo trip so the hero shows what the product does, not a stock photo. */
function useDemoTrip(c) {
  const [t, setT] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setT((v) => (v + 1) % 14), 1000)
    return () => clearInterval(id)
  }, [])
  return useMemo(() => {
    const p = (dy, dx) => ({ lat: c.lat + dy, lng: c.lng + dx })
    const pts = [p(-0.0004, -0.0024), p(0.0002, -0.0012), p(0.0004, 0.0004), p(0.0016, 0.0012), p(0.0026, 0.0014)]
    const pickup = pts[0], drop = pts[pts.length - 1]
    const seg = pts.length - 1
    const f = Math.min(t / 12, 1) * seg
    const i = Math.min(Math.floor(f), seg - 1)
    const k = f - i
    const driver = { lat: pts[i].lat + (pts[i + 1].lat - pts[i].lat) * k, lng: pts[i].lng + (pts[i + 1].lng - pts[i].lng) * k }
    return { pts, pickup, drop, driver, eta: Math.max(0, 3 - Math.floor(t / 4)) }
  }, [c.lat, c.lng, t])
}

function HeroMap({ center }) {
  const d = useDemoTrip(center)
  const markers = useMemo(() => [
    { id: 'p', kind: 'pickup', lat: d.pickup.lat, lng: d.pickup.lng },
    { id: 'd', kind: 'drop', lat: d.drop.lat, lng: d.drop.lng },
    { id: 'v', kind: 'driver', vehicle: 'motor', busy: true, lat: d.driver.lat, lng: d.driver.lng },
  ], [d])
  const route = useMemo(() => d.pts.map((x) => [x.lat, x.lng]), [d.pts])
  const fit = useMemo(() => d.pts, [d.pts])
  return (
    <div className="relative h-full w-full">
      <MapView center={center} zoom={17} markers={markers} route={route} fit={fit} padding={{ bottom: 150 }} />
      <div className="absolute inset-x-3 bottom-3 z-[500] rounded-3xl bg-white p-4 shadow-lift">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-50 text-brand"><Icon name="bike" /></span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">Dewi menuju lokasi jemput</p>
            <p className="truncate text-xs text-mute">Honda Beat · L 1234 CC</p>
          </div>
          <div className="text-right"><p className="font-display text-xl font-extrabold leading-none">{d.eta || 1}</p><p className="text-xs text-mute">menit</p></div>
        </div>
        <div className="mt-3 flex items-center justify-between rounded-2xl bg-paper px-3 py-2 text-sm">
          <span className="text-mute">Gerbang Utama → Fakultas Teknik</span><b>Rp8.000</b>
        </div>
      </div>
    </div>
  )
}

const ROLES = [
  { icon: 'user', title: 'Customer', text: 'Pesan ojek, mobil, kirim paket, atau titip beli. Pantau driver langsung di peta.', cta: 'Daftar sebagai customer', to: '/register?role=customer', tone: 'bg-brand text-white', btn: 'btn-sun' },
  { icon: 'bike', title: 'Driver', text: 'Online kapan saja, terima order di sekitar kampus, dan lihat pendapatan harian.', cta: 'Daftar jadi driver', to: '/register?role=driver', tone: 'bg-sun text-ink', btn: 'btn-dark' },
  { icon: 'shield', title: 'Admin', text: 'Setujui driver, pantau armada di peta live, atur tarif, dan proses tanggungan driver.', cta: 'Masuk admin', to: '/login', tone: 'bg-ink text-white', btn: 'btn-sun' },
]

export default function Landing() {
  const { user } = useAuth()
  const cfg = useConfig()
  if (user) return <Navigate to={homeFor(user.role)} replace />
  const center = cfg?.center || FALLBACK
  return (
    <div className="min-h-full bg-paper">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Logo />
        <div className="flex items-center gap-2">
          <Link to="/login" className="btn-ghost btn-sm">Masuk</Link>
          <Link to="/register" className="btn-primary btn-sm">Daftar</Link>
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-6 lg:grid-cols-[1.1fr_.9fr] lg:pt-12">
        <div>
          <h1 className="text-[44px] font-extrabold leading-[1.02] sm:text-6xl lg:text-7xl">
            Dari gerbang ke kelas, <span className="text-brand">tanpa telat.</span>
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-soft">
            Go Campcuss menghubungkan mahasiswa dengan driver kampus. Pesan dalam hitungan detik, pantau lewat peta, bayar tunai atau scan QRIS saat sampai tujuan.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/register?role=customer" className="btn-primary px-6 py-3.5">Pesan sekarang</Link>
            <Link to="/register?role=driver" className="btn-ghost px-6 py-3.5">Jadi driver kampus</Link>
          </div>
          <dl className="mt-10 grid max-w-md grid-cols-3 gap-4 text-sm">
            {[['4', 'layanan'], ['Gratis', 'peta OpenStreetMap'], ['0', 'payment gateway']].map(([a, b]) => (
              <div key={b}><dt className="font-display text-2xl font-extrabold">{a}</dt><dd className="text-mute">{b}</dd></div>
            ))}
          </dl>
        </div>
        <div className="relative mx-auto w-full max-w-md">
          <div className="absolute -inset-4 -z-10 rotate-3 rounded-[40px] bg-sun" />
          <div className="aspect-[4/5] overflow-hidden rounded-[32px] bg-white shadow-lift ring-1 ring-line"><HeroMap center={center} /></div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-16">
        <h2 className="max-w-xl text-3xl font-extrabold sm:text-4xl">Satu aplikasi, tiga peran.</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {ROLES.map((r) => (
            <article key={r.title} className={'flex flex-col rounded-[28px] p-7 ' + r.tone}>
              <span className="mb-10 grid h-12 w-12 place-items-center rounded-2xl bg-white/20"><Icon name={r.icon} size={24} /></span>
              <h3 className="text-2xl font-bold">{r.title}</h3>
              <p className="mb-8 mt-2 flex-1 opacity-85">{r.text}</p>
              <Link to={r.to} className={r.btn + ' w-full'}>{r.cta}</Link>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-20">
        <div className="grid gap-10 rounded-[32px] bg-white p-8 ring-1 ring-line md:grid-cols-[1fr_1.4fr] md:p-12">
          <h2 className="text-3xl font-extrabold">Cara pesan</h2>
          <ol className="space-y-6">
            {[
              ['Tentukan rute', 'Pilih titik jemput dan tujuan dari lokasi kampus atau cari alamat di peta.'],
              ['Pilih layanan', 'Lihat tarif sebelum memesan, lalu bayar tunai atau QRIS saat sampai tujuan.'],
              ['Pantau driver', 'Driver terdekat menerima pesananmu dan posisinya bergerak langsung di peta.'],
              ['Beri rating', 'Selesai diantar, nilai driver supaya layanan makin baik.'],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-4">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 font-display font-bold text-brand">{i + 1}</span>
                <div><h3 className="font-display text-lg font-bold">{t}</h3><p className="text-mute">{d}</p></div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <footer className="border-t border-line py-8 text-center text-sm text-mute">
        Peta oleh OpenStreetMap contributors. Rute oleh OSRM. Go Campcuss tidak memakai payment gateway.
      </footer>
    </div>
  )
}
