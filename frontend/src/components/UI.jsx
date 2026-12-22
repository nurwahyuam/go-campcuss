import { useEffect } from 'react'
import Icon from './Icon'
import { STATUS, idr, dateTime, TX_LABEL } from '../utils/format'

export function Spinner({ className = '' }) {
  return <span className={'inline-block h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent ' + className} role="status" aria-label="Memuat" />
}

export function PageLoader() {
  return <div className="grid h-full min-h-[40vh] place-items-center text-brand"><Spinner className="h-8 w-8" /></div>
}

export function Empty({ icon = 'list', title, text, action }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span className="mb-4 grid h-16 w-16 place-items-center rounded-3xl bg-brand-50 text-brand"><Icon name={icon} size={28} /></span>
      <p className="font-display text-lg font-bold">{title}</p>
      {text && <p className="mt-1 max-w-xs text-sm text-mute">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function StatusChip({ status }) {
  const s = STATUS[status] || { label: status, cls: 'bg-paper text-mute' }
  return <span className={'chip ' + s.cls}>{s.label}</span>
}

export function Stars({ value = 0, onChange, size = 22 }) {
  return (
    <div className="inline-flex gap-1" role={onChange ? 'radiogroup' : 'img'} aria-label={`Rating ${value} dari 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={!onChange} onClick={() => onChange?.(n)} aria-label={`${n} bintang`}
          className={'transition disabled:cursor-default ' + (n <= Math.round(value) ? 'text-sun' : 'text-line')}>
          <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><path d="M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.8l6.5-.9z" /></svg>
        </button>
      ))}
    </div>
  )
}

export function Avatar({ name = '?', size = 44, tone = 'brand', src }) {
  const t = { brand: 'bg-brand text-white', sun: 'bg-sun text-ink', ink: 'bg-ink text-white' }[tone]
  if (src) return <img src={src} alt="" className="shrink-0 rounded-2xl bg-paper object-cover ring-1 ring-line" style={{ width: size, height: size }} />
  return (
    <span className={'grid shrink-0 place-items-center rounded-2xl font-display font-bold ' + t} style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {name.trim().slice(0, 1).toUpperCase()}
    </span>
  )
}

export function Modal({ open, onClose, title, children, wide }) {
  useEffect(() => {
    if (!open) return
    const k = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', k)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = prev }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[1500] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 animate-fade bg-ink/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className={'relative max-h-[92dvh] w-full animate-rise overflow-y-auto rounded-t-[28px] bg-white p-6 shadow-sheet sm:rounded-[28px] ' + (wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}>
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="font-display text-xl font-bold">{title}</h2>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-xl bg-paper text-mute hover:text-ink" aria-label="Tutup"><Icon name="x" size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** Bottom sheet over a full-screen map on phones; a floating left panel on desktop (lg+) */
export function Sheet({ children, className = '', handle = true }) {
  return (
    <div className={'absolute inset-x-0 bottom-0 z-[900] mx-auto max-w-xl animate-rise rounded-t-[28px] bg-white shadow-sheet safe-b ' +
      // desktop: a floating panel on the left of the full-screen map instead of a bottom sheet
      'lg:inset-x-auto lg:bottom-4 lg:left-4 lg:mx-0 lg:max-h-[calc(100%-7.5rem)] lg:w-[420px] lg:max-w-none lg:animate-fade lg:overflow-y-auto lg:rounded-[28px] lg:shadow-lift lg:ring-1 lg:ring-line ' + className}>
      {handle && <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-line lg:hidden" />}
      {children}
    </div>
  )
}

export function Field({ label, children, hint }) {
  return (
    <label className="block">
      {label && <span className="label">{label}</span>}
      {children}
      {hint && <span className="mt-1 block text-xs text-mute">{hint}</span>}
    </label>
  )
}

export function Confirm({ open, onClose, onConfirm, title, text, confirmLabel = 'Ya, lanjutkan', danger, busy }) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-[15px] text-mute">{text}</p>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <button className="btn-ghost" onClick={onClose}>Kembali</button>
        <button className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm} disabled={busy}>{busy ? <Spinner /> : confirmLabel}</button>
      </div>
    </Modal>
  )
}

// debt=true: a positive amount means the driver owes more (shown neutral/warning), a negative one means paid down (green)
export function TxList({ txs, debt }) {
  if (!txs?.length) return <Empty icon="wallet" title="Belum ada catatan" text="Biaya layanan dan pembayaran tanggunganmu akan muncul di sini." />
  return (
    <ul className="divide-y divide-line">
      {txs.map((t) => (
        <li key={t.id} className="flex items-center gap-3 py-3">
          <span className={'grid h-10 w-10 shrink-0 place-items-center rounded-2xl ' + ((debt ? t.amount < 0 : t.amount >= 0) ? 'bg-mint-100 text-mint-700' : 'bg-paper text-mute')}>
            <Icon name={(debt ? t.amount < 0 : t.amount >= 0) ? 'down' : 'up'} size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{TX_LABEL[t.type] || t.type}</p>
            <p className="truncate text-xs text-mute">{t.note || ''} · {dateTime(t.created_at)}</p>
          </div>
          <p className={'text-sm font-bold ' + ((debt ? t.amount < 0 : t.amount >= 0) ? 'text-mint-700' : 'text-ink')}>{t.amount >= 0 ? '+' : '−'}{idr(Math.abs(t.amount))}</p>
        </li>
      ))}
    </ul>
  )
}
