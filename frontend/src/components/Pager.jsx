import { useEffect, useMemo, useState } from 'react'
import Icon from './Icon'

/**
 * Client-side paging for a list.
 * const pg = usePaged(list, 10, tab)   // 3rd argument: any value that should send the reader back to page 1
 * render pg.items, then <Pager pg={pg} />
 */
export function usePaged(list, size = 10, resetKey = '') {
  const [page, setPage] = useState(1)
  const total = list ? list.length : 0
  const pages = Math.max(1, Math.ceil(total / size))
  useEffect(() => { setPage(1) }, [resetKey])
  const cur = Math.min(page, pages) // list shrank (e.g. an order was removed): stay on the last page
  const items = useMemo(() => (list ? list.slice((cur - 1) * size, cur * size) : []), [list, cur, size])
  return { items, page: cur, pages, total, size, setPage }
}

export default function Pager({ pg, className = '' }) {
  if (!pg || pg.pages <= 1) return null
  const from = (pg.page - 1) * pg.size + 1
  const to = Math.min(pg.total, pg.page * pg.size)
  const go = (p) => pg.setPage(Math.min(pg.pages, Math.max(1, p)))
  const btn = 'inline-flex h-10 items-center gap-1 rounded-full bg-white px-4 text-sm font-bold ring-1 ring-line transition hover:ring-brand/40 disabled:cursor-not-allowed disabled:opacity-40'
  return (
    <nav className={'mt-4 flex flex-wrap items-center justify-between gap-3 ' + className} aria-label="Halaman">
      <p className="text-xs text-mute">Menampilkan {from}–{to} dari {pg.total}</p>
      <div className="flex items-center gap-2">
        <button className={btn} onClick={() => go(pg.page - 1)} disabled={pg.page <= 1} aria-label="Halaman sebelumnya"><Icon name="left" size={16} />Sebelumnya</button>
        <span className="min-w-[4.5rem] text-center text-sm font-bold" aria-live="polite">{pg.page} / {pg.pages}</span>
        <button className={btn} onClick={() => go(pg.page + 1)} disabled={pg.page >= pg.pages} aria-label="Halaman berikutnya">Berikutnya<Icon name="right" size={16} /></button>
      </div>
    </nav>
  )
}
