import { useEffect, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import Icon, { Logo } from '../components/Icon'
import HeroScene from '../components/HeroScene'
import { useAuth, homeFor } from '../context/AppContext'

/** Fades and lifts its children in when scrolled into view. Without IntersectionObserver it just shows. */
function useReveal() {
  useEffect(() => {
    const root = document.documentElement
    const els = [...document.querySelectorAll('[data-reveal], .lp-line')]
    if (!('IntersectionObserver' in window)) return
    root.classList.add('js-reveal')
    const io = new IntersectionObserver((list) => {
      list.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) } })
    }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' })
    els.forEach((el) => io.observe(el))
    return () => { io.disconnect(); root.classList.remove('js-reveal') }
  }, [])
}

function Reveal({ as: Tag = 'div', delay = 0, kind = '', className = '', children, ...rest }) {
  return <Tag data-reveal={kind || ''} style={{ '--d': delay + 'ms' }} className={className} {...rest}>{children}</Tag>
}

function Words({ text, start = 0, step = 70 }) {
  return text.split(' ').map((w, i) => (
    <span key={i} className="mr-[.22em] inline-block overflow-hidden align-bottom pb-[.08em]">
      <span className="lp-word" style={{ animationDelay: start + i * step + 'ms' }}>{w}</span>
    </span>
  ))
}

const SERVICES = [
  { icon: 'bike', t: 'Ojek motor' }, { icon: 'car', t: 'Mobil' }, { icon: 'package', t: 'Kirim paket' }, { icon: 'bag', t: 'Titip beli' },
  { icon: 'qr', t: 'Bayar QRIS' }, { icon: 'cash', t: 'Bayar tunai' }, { icon: 'map', t: 'Peta langsung' }, { icon: 'chat', t: 'Chat dengan driver' },
]

const FEATURES = [
  { icon: 'map', t: 'Pantau langsung di peta', d: 'Posisi driver bergerak di peta, lengkap dengan estimasi tiba dan jalur menuju titikmu.', span: 'md:col-span-2', tone: 'bg-brand text-white', ic: 'bg-white/20' },
  { icon: 'qr', t: 'Tunai atau QRIS', d: 'Bayar saat sampai tujuan. QRIS langsung masuk ke driver.', span: '', tone: 'bg-white ring-1 ring-line', ic: 'bg-sun-100 text-sun-600' },
  { icon: 'chat', t: 'Chat dan kirim foto', d: 'Kirim foto lokasimu ke driver. Chat terhapus otomatis begitu pesanan selesai.', span: '', tone: 'bg-white ring-1 ring-line', ic: 'bg-brand-50 text-brand' },
  { icon: 'shield', t: 'Driver terverifikasi', d: 'Foto, KTP, KTM, dan SIM setiap driver diperiksa admin sebelum bisa menerima order.', span: 'md:col-span-2', tone: 'bg-ink text-white', ic: 'bg-white/15' },
]

const ROLES = [
  { icon: 'user', title: 'Customer', text: 'Pesan ojek, mobil, kirim paket, atau titip beli. Pantau driver langsung di peta.', cta: 'Daftar sebagai customer', to: '/register?role=customer', tone: 'bg-brand text-white', btn: 'btn-sun' },
  { icon: 'bike', title: 'Driver', text: 'Online kapan saja, terima order di sekitar kampus, dan lihat pendapatan harian.', cta: 'Daftar jadi driver', to: '/register?role=driver', tone: 'bg-sun text-ink', btn: 'btn-dark' },
  { icon: 'shield', title: 'Admin', text: 'Setujui driver, pantau armada di peta live, atur tarif, dan proses tanggungan driver.', cta: 'Masuk admin', to: '/login', tone: 'bg-ink text-white', btn: 'btn-sun' },
]

const STEPS = [
  ['Tentukan rute', 'Pilih titik jemput dan tujuan dari lokasi kampus atau cari alamat di peta.'],
  ['Pilih layanan', 'Lihat tarif sebelum memesan, lalu bayar tunai atau QRIS saat sampai tujuan.'],
  ['Pantau driver', 'Driver terdekat menerima pesananmu dan posisinya bergerak langsung di peta.'],
  ['Beri rating', 'Selesai diantar, nilai driver supaya layanan makin baik.'],
]

const FLY = [
  { i: 'pin', c: 'bg-white text-brand', x: '45%', y: '4%', dx: 16, dy: 22, t: 7, d: 0 },
  { i: 'star', c: 'bg-sun text-ink', x: '58%', y: '-1%', dx: -14, dy: 18, t: 8.5, d: -2 },
  { i: 'chat', c: 'bg-white text-mint-700', x: '72%', y: '-2%', dx: 12, dy: 24, t: 9, d: -4 },
  { i: 'qr', c: 'bg-ink text-white', x: '88%', y: '10%', dx: -18, dy: 16, t: 7.5, d: -1 },
  { i: 'package', c: 'bg-brand text-white', x: '95%', y: '48%', dx: -14, dy: -20, t: 8, d: -3 },
  { i: 'bolt', c: 'bg-white text-sun-600', x: '47%', y: '72%', dx: 18, dy: -16, t: 9.5, d: -5 },
  { i: 'cash', c: 'bg-mint-100 text-mint-700', x: '84%', y: '84%', dx: -16, dy: -18, t: 8, d: -2.5 },
  { i: 'bike', c: 'bg-white text-coral', x: '72%', y: '93%', dx: 14, dy: -22, t: 10, d: -6 },
]

/** Icons that drift around the hero. Decorative only, so they are hidden from assistive tech. */
function FlyIcons() {
  return (
    <div className="pointer-events-none absolute inset-0 z-[1] hidden lg:block" aria-hidden="true">
      {FLY.map((f) => (
        <span key={f.i} className="absolute" style={{ left: f.x, top: f.y }}>
          <span className="lp-pop block" style={{ animationDelay: 900 + Math.abs(f.d) * 160 + 'ms' }}>
            <span className={'lp-fly grid h-12 w-12 place-items-center rounded-2xl shadow-lift ring-1 ring-black/5 ' + f.c} style={{ '--dx': f.dx + 'px', '--dy': f.dy + 'px', animationDuration: f.t + 's', animationDelay: f.d + 's' }}>
              <Icon name={f.i} size={22} />
            </span>
          </span>
        </span>
      ))}
    </div>
  )
}

function Header() {
  const [solid, setSolid] = useState(false)
  useEffect(() => {
    const f = () => setSolid(window.scrollY > 12)
    f(); window.addEventListener('scroll', f, { passive: true })
    return () => window.removeEventListener('scroll', f)
  }, [])
  return (
    <header className={'sticky top-0 z-40 transition-all duration-300 ' + (solid ? 'bg-white/80 shadow-[0_1px_0_#E4E6F2] backdrop-blur-xl' : 'bg-transparent')}>
      <div className={'mx-auto flex max-w-6xl items-center justify-between px-5 transition-all duration-300 ' + (solid ? 'py-3' : 'py-5')}>
        <Logo />
        <nav className="hidden items-center gap-7 text-sm font-semibold text-ink-soft md:flex" aria-label="Navigasi halaman">
          <a href="#fitur" className="hover:text-brand">Fitur</a>
          <a href="#peran" className="hover:text-brand">Peran</a>
          <a href="#cara" className="hover:text-brand">Cara pesan</a>
        </nav>
        <div className="flex items-center gap-2">
          <Link to="/login" className="btn-ghost btn-sm">Masuk</Link>
          <Link to="/register" className="btn-primary btn-sm">Daftar</Link>
        </div>
      </div>
    </header>
  )
}

export default function Landing() {
  const { user } = useAuth()
  const ref = useRef(null)
  useReveal()
  if (user) return <Navigate to={homeFor(user.role)} replace />
  const group = [...SERVICES, ...SERVICES, ...SERVICES] // each half is wider than any screen, so the loop never shows a gap
  return (
    <div ref={ref} className="min-h-full overflow-x-clip bg-paper">
      <Header />

      <section className="relative">
        <div className="pointer-events-none absolute inset-0 -z-0 overflow-hidden" aria-hidden="true">
          <div className="lp-dots absolute inset-0" />
          <div className="lp-drift absolute -left-24 top-10 h-72 w-72 rounded-full bg-brand/20 blur-3xl" />
          <div className="lp-drift absolute -right-20 top-48 h-80 w-80 rounded-full bg-sun/30 blur-3xl" style={{ animationDelay: '-6s' }} />
        </div>

        <div className="relative mx-auto grid max-w-6xl items-center gap-4 px-5 pb-10 pt-6 lg:grid-cols-[.85fr_1.15fr] lg:gap-0 lg:pt-8">
          <FlyIcons />
          <div className="relative z-10">
            <h1 className="text-[44px] font-extrabold leading-[1.02] sm:text-6xl lg:text-[52px] xl:text-[64px]">
              <Words text="Dari gerbang" />
              <br />
              <Words text="ke kelas," start={140} />
              <br />
              <span className="lp-mark"><Words text="tanpa telat." start={420} /></span>
            </h1>
            <p className="lp-rise mt-6 max-w-md text-lg lg:max-w-[26rem] xl:max-w-md leading-relaxed text-ink-soft" style={{ animationDelay: '700ms' }}>
              Go Campcuss menghubungkan mahasiswa dengan driver kampus. Pesan dalam hitungan detik, pantau lewat peta, bayar tunai atau scan QRIS saat sampai tujuan.
            </p>
            <div className="lp-rise mt-8 flex flex-wrap gap-3" style={{ animationDelay: '850ms' }}>
              <Link to="/register?role=customer" className="btn-primary lp-shine px-6 py-3.5">Pesan sekarang</Link>
              <Link to="/register?role=driver" className="btn-ghost px-6 py-3.5">Jadi driver kampus</Link>
            </div>
            <dl className="lp-rise mt-10 grid max-w-md grid-cols-3 gap-4 text-sm" style={{ animationDelay: '1000ms' }}>
              {[['4', 'layanan'], ['Gratis', 'peta OpenStreetMap'], ['0', 'payment gateway']].map(([a, b]) => (
                <div key={b}><dt className="font-display text-2xl font-extrabold">{a}</dt><dd className="text-mute">{b}</dd></div>
              ))}
            </dl>
          </div>

          <div className="lp-rise relative -mx-3 lg:-mr-12 lg:-ml-4 xl:-mr-24 2xl:-mr-44" style={{ animationDelay: '250ms' }}>
            <HeroScene />
          </div>
        </div>
      </section>

      <div className="border-y border-line bg-white/70 py-4 backdrop-blur" aria-label="Layanan dan fitur">
        <div className="overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
          <div className="lp-marquee flex w-max">
            {[0, 1].map((g) => (
              <ul key={g} aria-hidden={g === 1} className="flex shrink-0 gap-3 pr-3">
                {group.map((s, i) => (
                  <li key={i} className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-paper px-4 py-2 text-sm font-semibold ring-1 ring-line">
                    <span className="text-brand"><Icon name={s.icon} size={16} /></span>{s.t}
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      </div>

      <section id="fitur" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20">
        <Reveal as="h2" className="max-w-xl text-3xl font-extrabold sm:text-4xl">Semua yang dibutuhkan satu perjalanan kampus.</Reveal>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {FEATURES.map((f, i) => (
            <Reveal key={f.t} kind="scale" delay={i * 90} className={'group flex min-h-[220px] flex-col justify-between rounded-[28px] p-7 transition-transform duration-300 hover:-translate-y-1 ' + f.span + ' ' + f.tone}>
              <span className={'grid h-12 w-12 place-items-center rounded-2xl transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 ' + f.ic}><Icon name={f.icon} size={24} /></span>
              <div className="mt-10"><h3 className="text-xl font-bold">{f.t}</h3><p className="mt-1.5 max-w-sm opacity-80">{f.d}</p></div>
            </Reveal>
          ))}
        </div>
      </section>

      <section id="peran" className="mx-auto max-w-6xl scroll-mt-20 px-5 pb-20">
        <Reveal as="h2" className="max-w-xl text-3xl font-extrabold sm:text-4xl">Satu aplikasi, tiga peran.</Reveal>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {ROLES.map((r, i) => (
            <Reveal as="article" key={r.title} delay={i * 110} className={'group flex flex-col rounded-[28px] p-7 transition-transform duration-300 hover:-translate-y-1.5 ' + r.tone}>
              <span className="mb-10 grid h-12 w-12 place-items-center rounded-2xl bg-white/20 transition-transform duration-300 group-hover:scale-110 group-hover:rotate-6"><Icon name={r.icon} size={24} /></span>
              <h3 className="text-2xl font-bold">{r.title}</h3>
              <p className="mb-8 mt-2 flex-1 opacity-85">{r.text}</p>
              <Link to={r.to} className={r.btn + ' lp-shine w-full'}>{r.cta}</Link>
            </Reveal>
          ))}
        </div>
      </section>

      <section id="cara" className="mx-auto max-w-6xl scroll-mt-20 px-5 pb-20">
        <div className="grid gap-10 rounded-[32px] bg-white p-8 ring-1 ring-line md:grid-cols-[1fr_1.4fr] md:p-12">
          <Reveal as="h2" className="text-3xl font-extrabold md:sticky md:top-28 md:self-start">Cara pesan</Reveal>
          <ol className="relative space-y-8">
            <span className="lp-line absolute bottom-4 left-[17px] top-4 w-0.5 rounded bg-brand/25" aria-hidden="true" />
            {STEPS.map(([t, d], i) => (
              <Reveal as="li" key={t} delay={i * 120} className="relative flex gap-4">
                <span className="relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand font-display font-bold text-white shadow-pop">{i + 1}</span>
                <div><h3 className="font-display text-lg font-bold">{t}</h3><p className="text-mute">{d}</p></div>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-20">
        <Reveal kind="scale" className="relative overflow-hidden rounded-[36px] bg-ink px-8 py-14 text-center text-white md:py-20">
          <div className="lp-drift pointer-events-none absolute -left-10 -top-16 h-64 w-64 rounded-full bg-brand/60 blur-3xl" aria-hidden="true" />
          <div className="lp-drift pointer-events-none absolute -bottom-20 -right-10 h-72 w-72 rounded-full bg-sun/40 blur-3xl" style={{ animationDelay: '-8s' }} aria-hidden="true" />
          <div className="relative">
            <h2 className="mx-auto max-w-2xl text-3xl font-extrabold sm:text-5xl">Siap berangkat ke kelas?</h2>
            <p className="mx-auto mt-4 max-w-md text-white/75">Daftar gratis dan pesan perjalanan pertamamu sekarang.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link to="/register?role=customer" className="btn-sun lp-shine px-7 py-3.5">Daftar dan pesan</Link>
              <Link to="/login" className="btn bg-white/10 px-7 py-3.5 text-white ring-1 ring-white/25 hover:bg-white/20">Sudah punya akun</Link>
            </div>
          </div>
        </Reveal>
      </section>

      <footer className="border-t border-line py-8 text-center text-sm text-mute">
        Peta oleh OpenStreetMap contributors. Rute oleh OSRM. Go Campcuss tidak memakai payment gateway.
      </footer>
    </div>
  )
}
