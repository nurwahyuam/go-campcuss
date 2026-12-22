import Icon from './Icon'

export function Section({ title, hint, children }) {
  return (
    <section className="rounded-3xl bg-white p-5 ring-1 ring-line">
      <h2 className="text-lg font-bold">{title}</h2>
      {hint && <p className="mt-0.5 text-sm text-mute">{hint}</p>}
      <div className="mt-2 divide-y divide-line">{children}</div>
    </section>
  )
}

/** A label on the left, a control on the right (or below on narrow screens). */
export function Row({ label, hint, children, stack = false }) {
  return (
    <div className={'py-3.5 ' + (stack ? 'space-y-3' : 'flex items-center justify-between gap-4')}>
      <div className="min-w-0"><p className="font-semibold">{label}</p>{hint && <p className="text-sm text-mute">{hint}</p>}</div>
      <div className={stack ? '' : 'shrink-0'}>{children}</div>
    </div>
  )
}

export function Switch({ checked, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={'relative h-8 w-14 rounded-full transition ' + (checked ? 'bg-brand' : 'bg-line')}>
      <span className={'absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ' + (checked ? 'left-7' : 'left-1')} />
    </button>
  )
}

export function Segmented({ value, options, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} disabled={o.disabled} onClick={() => onChange(o.value)}
          className={'rounded-xl px-4 py-2 text-sm font-bold ring-1 transition disabled:opacity-40 ' + (value === o.value ? 'bg-brand-50 text-brand ring-brand' : 'bg-white text-mute ring-line hover:bg-paper')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function LinkRow({ icon, label, hint, onClick }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 py-3.5 text-left">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand"><Icon name={icon} size={18} /></span>
      <span className="min-w-0 flex-1"><span className="block font-semibold">{label}</span>{hint && <span className="block text-sm text-mute">{hint}</span>}</span>
      <Icon name="right" size={18} className="text-mute" />
    </button>
  )
}
