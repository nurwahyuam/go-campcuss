import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import L from 'leaflet'
import Icon from './Icon'
import { Spinner } from './UI'
import { api } from '../services/api'
import { TILE_URL, getAccuratePosition } from '../services/geo'
import { useAuth, useEvent, useToast } from '../context/AppContext'
import { toDataUrl } from '../utils/image'

const OPEN = ['accepted', 'arrived', 'ongoing', 'payment']
const QUICK = {
  customer: ['Saya sudah di titik jemput', 'Mohon tunggu sebentar ya', 'Saya pakai jaket warna…'],
  driver: ['Saya sudah dekat', 'Saya sudah di titik jemput', 'Kamu di sebelah mana?'],
}
const hhmm = (iso) => new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

/** A small, non-interactive map of a shared location, with a circle for its accuracy. */
function MiniMap({ lat, lng, acc }) {
  const el = useRef(null)
  useEffect(() => {
    const m = L.map(el.current, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, keyboard: false, boxZoom: false })
    L.tileLayer(TILE_URL, { maxZoom: 19 }).addTo(m)
    m.setView([lat, lng], 17)
    if (acc > 0) L.circle([lat, lng], { radius: acc, color: '#3b46ff', weight: 1, fillOpacity: 0.12 }).addTo(m)
    L.circleMarker([lat, lng], { radius: 7, color: '#fff', weight: 3, fillColor: '#3b46ff', fillOpacity: 1 }).addTo(m)
    return () => m.remove()
  }, [lat, lng, acc])
  return <div ref={el} className="h-32 w-full overflow-hidden rounded-xl bg-paper" />
}

function Bubble({ m, mine, onImage }) {
  const base = mine ? 'ml-auto bg-brand text-white rounded-br-md' : 'mr-auto bg-paper text-ink rounded-bl-md'
  return (
    <div className={'max-w-[82%] rounded-3xl px-3.5 py-2.5 ' + base}>
      {m.kind === 'text' && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
      {m.kind === 'image' && (
        <button type="button" onClick={() => onImage(m.image)} className="block overflow-hidden rounded-xl" aria-label="Lihat foto">
          <img src={m.image} alt="Foto dalam chat" className="max-h-60 w-full object-cover" />
        </button>
      )}
      {m.kind === 'location' && (
        <div className="w-56 max-w-full">
          <MiniMap lat={m.lat} lng={m.lng} acc={m.acc} />
          <p className="mt-2 flex items-center gap-1.5 text-sm font-bold"><Icon name="pin" size={15} />Lokasi {mine ? 'kamu' : 'terkini'}{m.acc ? <span className="font-normal opacity-80"> · akurasi ±{Math.round(m.acc)} m</span> : null}</p>
          <a className={'mt-1.5 inline-block text-sm font-bold underline ' + (mine ? 'text-white' : 'text-brand')} href={`https://www.openstreetmap.org/?mlat=${m.lat}&mlon=${m.lng}#map=18/${m.lat}/${m.lng}`} target="_blank" rel="noreferrer">Buka di peta</a>
        </div>
      )}
      <p className={'mt-1 text-right text-[11px] ' + (mine ? 'text-white/70' : 'text-mute')}>{hhmm(m.at)}</p>
    </div>
  )
}

function ChatSheet({ order, peer, fallbackPos, onClose }) {
  const { user } = useAuth()
  const toast = useToast()
  const [msgs, setMsgs] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState('') // '' | 'send' | 'image' | 'loc'
  const [big, setBig] = useState('')
  const end = useRef(null)
  const file = useRef(null)
  const url = `/orders/${order.id}/chat`

  useEffect(() => { api(url).then((d) => setMsgs(d.messages)).catch((e) => { toast({ title: e.message, kind: 'error' }); onClose() }) }, [url]) // eslint-disable-line react-hooks/exhaustive-deps
  useEvent('chat', (m) => {
    if (m.order_id !== order.id) return
    setMsgs((l) => (l && !l.some((x) => x.id === m.id) ? [...l, m] : l))
    api(url + '/read', { method: 'POST' }).catch(() => {})
  })
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs])
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && (big ? setBig('') : onClose())
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [big, onClose])

  const post = async (body, what) => {
    setBusy(what)
    try {
      const m = await api(url, { method: 'POST', body })
      setMsgs((l) => [...(l || []), m])
      return true
    } catch (e) { toast({ title: 'Pesan belum terkirim', body: e.message, kind: 'error' }); return false } finally { setBusy('') }
  }
  const sendText = async (t) => {
    const v = (t ?? text).trim()
    if (!v) return
    if (t === undefined) setText('')
    if (!(await post({ kind: 'text', text: v }, 'send')) && t === undefined) setText(v)
  }
  const pickImage = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setBusy('image')
    try { await post({ kind: 'image', image: await toDataUrl(f, 960) }, 'image') }
    catch (x) { toast({ title: 'Foto belum bisa dipakai', body: x.message, kind: 'error' }); setBusy('') }
  }
  const sendLocation = async () => {
    setBusy('loc')
    let p
    try { p = await getAccuratePosition() } catch (x) {
      if (fallbackPos) p = { ...fallbackPos, acc: 0 } // simulated location of a driver without GPS
      else { toast({ title: 'Lokasi belum bisa diambil', body: x.message, kind: 'error' }); setBusy(''); return }
    }
    await post({ kind: 'location', lat: p.lat, lng: p.lng, acc: p.acc }, 'loc')
  }

  const mine = (m) => m.from === user.id
  return (
    <div className="fixed inset-0 z-[1600] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={`Chat dengan ${peer}`}>
      <div className="absolute inset-0 animate-fade bg-ink/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative flex h-[88dvh] w-full animate-rise flex-col overflow-hidden rounded-t-[28px] bg-white shadow-sheet sm:h-[640px] sm:max-w-md sm:rounded-[28px]">
        <header className="flex items-center gap-3 border-b border-line px-5 py-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand"><Icon name="chat" size={20} /></span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-lg font-bold leading-tight">{peer}</h2>
            <p className="text-xs text-mute">Chat dihapus otomatis saat pesanan selesai</p>
          </div>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-xl bg-paper text-mute hover:text-ink" aria-label="Tutup chat"><Icon name="x" size={18} /></button>
        </header>

        <div className="flex-1 space-y-2.5 overflow-y-auto bg-white px-4 py-4" aria-live="polite">
          {msgs === null && <div className="grid h-full place-items-center text-brand"><Spinner className="h-7 w-7" /></div>}
          {msgs?.length === 0 && (
            <div className="grid h-full place-items-center text-center">
              <div className="max-w-[16rem]"><span className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand"><Icon name="chat" size={26} /></span>
                <p className="font-bold">Belum ada pesan</p>
                <p className="mt-1 text-sm text-mute">Kirim pesan, foto, atau lokasi akurat supaya {peer} mudah menemukanmu.</p></div>
            </div>
          )}
          {msgs?.map((m) => <div key={m.id} className="flex"><Bubble m={m} mine={mine(m)} onImage={setBig} /></div>)}
          <div ref={end} />
        </div>

        <div className="border-t border-line bg-white px-3 pb-3 pt-2">
          <div className="mb-2 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {(QUICK[user.role] || []).map((q) => <button key={q} type="button" disabled={!!busy} onClick={() => sendText(q)} className="shrink-0 rounded-full bg-paper px-3 py-1.5 text-xs font-semibold text-ink ring-1 ring-line hover:bg-brand-50 disabled:opacity-50">{q}</button>)}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); sendText() }} className="flex items-end gap-2">
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pickImage} aria-label="Pilih foto untuk dikirim" />
            <button type="button" disabled={!!busy} onClick={() => file.current?.click()} className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-paper text-ink ring-1 ring-line hover:bg-brand-50 disabled:opacity-50" aria-label="Kirim foto">{busy === 'image' ? <Spinner /> : <Icon name="image" size={19} />}</button>
            <button type="button" disabled={!!busy} onClick={sendLocation} className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-paper text-ink ring-1 ring-line hover:bg-brand-50 disabled:opacity-50" aria-label="Kirim lokasi akurat saya">{busy === 'loc' ? <Spinner /> : <Icon name="pin" size={19} />}</button>
            <input className="field !h-11 min-w-0 flex-1 !py-2" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="Tulis pesan" aria-label="Tulis pesan" />
            <button className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand text-white shadow-pop disabled:opacity-50" disabled={!!busy || !text.trim()} aria-label="Kirim">{busy === 'send' ? <Spinner /> : <Icon name="send" size={18} />}</button>
          </form>
          {busy === 'loc' && <p className="mt-2 text-center text-xs text-mute">Mengambil lokasi seakurat mungkin, tunggu beberapa detik…</p>}
        </div>
      </div>

      {big && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-ink/90 p-4" onClick={() => setBig('')} role="dialog" aria-label="Foto">
          <img src={big} alt="Foto dalam chat" className="max-h-full max-w-full rounded-2xl object-contain" />
          <button className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-xl bg-white/15 text-white" aria-label="Tutup foto"><Icon name="x" size={20} /></button>
        </div>
      )}
    </div>
  )
}

/** The chat button that sits beside the phone button. Shows an unread badge and opens the chat room. */
export default function ChatButton({ order, peer, fallbackPos }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const live = !!order && OPEN.includes(order.status)
  const id = order?.id

  useEffect(() => {
    if (!live) { setOpen(false); setUnread(0); return }
    api(`/orders/${id}/chat/meta`).then((d) => setUnread(d.unread)).catch(() => {})
  }, [id, live])
  useEvent('chat', (m) => {
    if (!live || m.order_id !== id || open) return
    setUnread((n) => n + 1)
    toast({ title: `Pesan dari ${peer}`, body: m.kind === 'text' ? m.text : m.kind === 'image' ? 'Mengirim foto' : 'Membagikan lokasi', kind: 'info' })
  })
  if (!live) return null
  return (
    <>
      <button type="button" onClick={() => { setOpen(true); setUnread(0) }} className="relative grid h-11 w-11 place-items-center rounded-2xl bg-white text-brand shadow-pop ring-1 ring-brand/30" aria-label={`Chat dengan ${peer}${unread ? `, ${unread} pesan baru` : ''}`}>
        <Icon name="chat" size={18} />
        {unread > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-coral px-1 text-[11px] font-bold text-white ring-2 ring-white">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && createPortal(<ChatSheet order={order} peer={peer} fallbackPos={fallbackPos} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}
