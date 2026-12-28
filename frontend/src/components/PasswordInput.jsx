import { useState } from 'react'

/** 0 to 4: length, mixed case, digit, symbol. Only a hint for the person typing, the server is the real check. */
export function passwordScore(v = '') {
  let n = 0
  if (v.length >= 8) n++
  if (/[a-z]/.test(v) && /[A-Z]/.test(v)) n++
  if (/\d/.test(v)) n++
  if (/[^A-Za-z0-9]/.test(v) || v.length >= 14) n++
  return v.length < 8 ? Math.min(n, 1) : n
}

const LEVELS = [
  ['Terlalu pendek', 'bg-coral'],
  ['Lemah', 'bg-coral'],
  ['Cukup', 'bg-sun'],
  ['Kuat', 'bg-mint'],
  ['Sangat kuat', 'bg-mint'],
]

/** A password field with a show/hide eye, a Caps Lock warning and, optionally, a strength meter. */
export default function PasswordInput({ meter = false, className = '', value = '', ...rest }) {
  const [show, setShow] = useState(false)
  const [caps, setCaps] = useState(false)
  const score = passwordScore(value)
  const [label, tone] = LEVELS[value.length < 8 ? (value ? 0 : 0) : score]
  return (
    <>
      <span className="relative block">
        <input
          {...rest}
          value={value}
          type={show ? 'text' : 'password'}
          className={'field pr-12 ' + className}
          onKeyUp={(e) => setCaps(!!e.getModifierState?.('CapsLock'))}
          onBlur={() => setCaps(false)}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
          aria-pressed={show}
          className={'absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-xl transition-colors hover:bg-brand-50 ' + (show ? 'text-brand' : 'text-mute hover:text-brand')}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r={show ? 3 : 3.2} className="transition-all duration-200" />
            <line x1="4" y1="4" x2="20" y2="20" pathLength="1" strokeDasharray="1" strokeDashoffset={show ? 0 : 1} style={{ transition: 'stroke-dashoffset .3s ease' }} />
          </svg>
        </button>
      </span>
      {caps && <span role="status" className="mt-1.5 block text-xs font-semibold text-sun-600">Caps Lock sedang aktif</span>}
      {meter && value && (
        <span className="mt-2 block" aria-live="polite">
          <span className="flex gap-1.5" aria-hidden="true">
            {[1, 2, 3, 4].map((i) => (
              <span key={i} className={'h-1.5 flex-1 rounded-full transition-colors duration-300 ' + (value.length >= 8 && score >= i ? tone : value.length < 8 && i === 1 ? tone : 'bg-line')} />
            ))}
          </span>
          <span className="mt-1 block text-xs text-mute">Kekuatan: <b className="text-ink-soft">{label}</b></span>
        </span>
      )}
    </>
  )
}
