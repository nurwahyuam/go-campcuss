import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import Icon, { Logo } from './Icon'
import { Avatar } from './UI'
import { useAuth, useRealtime } from '../context/AppContext'

function TabLink({ to, icon, label, end }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) =>
      'flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-semibold transition ' + (isActive ? 'text-brand' : 'text-mute')}>
      {({ isActive }) => (
        <>
          <span className={'grid h-8 w-14 place-items-center rounded-full transition ' + (isActive ? 'bg-brand-50' : '')}><Icon name={icon} size={20} /></span>
          {label}
        </>
      )}
    </NavLink>
  )
}

/** Desktop sidebar shared by every role (hidden below the lg breakpoint, where bottom tabs take over). */
function SideNav({ links, roleLabel }) {
  const { user, logout } = useAuth()
  const nav = useNavigate()
  return (
    <aside className="hidden w-64 shrink-0 flex-col bg-ink p-5 text-white lg:flex">
      <Logo dark className="mb-8 mt-1" />
      <nav className="flex flex-1 flex-col gap-1" aria-label="Menu utama">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) =>
            'flex items-center gap-3 rounded-2xl px-4 py-3 text-[15px] font-semibold transition ' + (isActive ? 'bg-brand text-white shadow-pop' : 'text-white/70 hover:bg-white/10 hover:text-white')}>
            <Icon name={l.icon} size={19} />{l.label}
          </NavLink>
        ))}
      </nav>
      <div className="mt-4 flex items-center gap-3 rounded-2xl bg-white/10 p-3">
        <Avatar name={user.name} size={38} tone="sun" src={user.avatar} />
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{user.name}</p><p className="truncate text-xs text-white/60">{roleLabel}</p></div>
        <button onClick={() => { logout(); nav('/') }} className="grid h-9 w-9 place-items-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white" aria-label="Keluar"><Icon name="logout" size={18} /></button>
      </div>
    </aside>
  )
}

/** Customer and driver shell: sidebar on desktop, bottom tabs on phones and tablets. Content uses the full width. */
export function MobileShell({ tabs, roleLabel = 'Pengguna' }) {
  return (
    <div className="flex h-[100dvh] w-full flex-col bg-paper lg:flex-row">
      <SideNav links={tabs} roleLabel={roleLabel} />
      <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto"><Outlet /></main>
      <nav className="safe-b z-[1000] flex border-t border-line bg-white lg:hidden" aria-label="Navigasi utama">
        {tabs.map((t) => <TabLink key={t.to} {...t} />)}
      </nav>
    </div>
  )
}

export function ConnDot() {
  const { online } = useRealtime()
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-mute" title={online ? 'Terhubung realtime' : 'Menyambung ulang…'}>
      <span className={'h-2 w-2 rounded-full ' + (online ? 'bg-mint' : 'bg-sun animate-pulse')} />
      {online ? 'Live' : 'Menyambung'}
    </span>
  )
}

export function AdminShell() {
  const { logout } = useAuth()
  const nav = useNavigate()
  const links = [
    { to: '/admin', icon: 'chart', label: 'Ringkasan', end: true },
    { to: '/admin/live', icon: 'map', label: 'Peta live' },
    { to: '/admin/orders', icon: 'list', label: 'Pesanan' },
    { to: '/admin/users', icon: 'users', label: 'Pengguna' },
    { to: '/admin/requests', icon: 'wallet', label: 'Tanggungan driver' },
    { to: '/admin/settings', icon: 'sliders', label: 'Pengaturan' },
  ]
  return (
    <div className="flex h-[100dvh] flex-col lg:flex-row">
      <SideNav links={links} roleLabel="Administrator" />
      <header className="flex items-center justify-between bg-ink px-4 py-3 text-white lg:hidden">
        <Logo dark />
        <button onClick={() => { logout(); nav('/') }} className="grid h-9 w-9 place-items-center rounded-xl bg-white/10" aria-label="Keluar"><Icon name="logout" size={18} /></button>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto bg-paper"><Outlet /></main>
      <nav className="safe-b flex overflow-x-auto border-t border-line bg-white lg:hidden no-scrollbar" aria-label="Menu admin">
        {links.map((l) => <TabLink key={l.to} to={l.to} icon={l.icon} label={l.label.split(' ')[0]} end={l.end} />)}
      </nav>
    </div>
  )
}

export function PageHead({ title, sub, right }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 px-5 pb-4 pt-6">
      <div><h1 className="font-display text-[28px] font-extrabold leading-tight">{title}</h1>{sub && <p className="mt-1 text-sm text-mute">{sub}</p>}</div>
      {right}
    </div>
  )
}
