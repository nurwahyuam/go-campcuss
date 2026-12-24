import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'
import { Spinner } from './UI'
import { api } from '../services/api'
import { useAuth, useEvent, useToast } from '../context/AppContext'
import { toDataUrl } from '../utils/image'

const OPEN = ['accepted', 'arrived', 'ongoing', 'payment']
const QUICK = {
  customer: ['Saya sudah di titik jemput', 'Mohon tunggu sebentar ya', 'Saya pakai jaket warna…'],
  driver: ['Saya sudah dekat', 'Saya sudah di titik jemput', 'Kamu di sebelah mana?'],
}
const hhmm = (iso) => new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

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
      <p className={'mt-1 text-right text-[11px] ' + (mine ? 'text-white/70' : 'text-mute')}>{hhmm(m.at)}</p>
    </div>
  )
}

/** Live camera view: opens the device camera in the page, takes one photo and hands it back as a Blob. */
function CameraCapture({ onShot, onClose, onUnavailable }) {
  const video = useRef(null)
  const stream = useRef(null)
  const [facing, setFacing] = useState('environment')
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    let dead = false
    setReady(false); setErr('')
    if (!navigator.mediaDevices?.getUserMedia) { onUnavailable('Kamera tidak bisa dibuka di browser ini.'); return }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 } }, audio: false })
      .then((st) => {
        if (dead) { st.getTracks().forEach((t) => t.stop()); return }
        stream.current = st
        if (video.current) { video.current.srcObject = st; video.current.play().catch(() => {}) }
      })
      .catch((e) => {
        if (dead) return
        const denied = e?.name === 'NotAllowedError' || e?.name === 'SecurityError'
        setErr(denied ? 'Izin kamera ditolak. Aktifkan izin kamera di pengaturan browser, lalu coba lagi.' : 'Kamera tidak ditemukan atau sedang dipakai aplikasi lain.')
      })
    return () => { dead = true; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null }
  }, [facing]) // eslint-disable-line react-hooks/exhaustive-deps

  const shoot = () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d').drawImage(v, 0, 0)
    c.toBlob((b) => b && onShot(b), 'image/jpeg', 0.9)
  }
  const mirror = facing === 'user' ? '[transform:scaleX(-1)]' : ''
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-black" role="dialog" aria-label="Kamera">
      <div className="relative min-h-0 flex-1">
        <video ref={video} playsInline muted onPlaying={() => setReady(true)} className={'h-full w-full object-cover ' + mirror} />
        {!ready && !err && <div className="absolute inset-0 grid place-items-center text-white"><Spinner className="h-8 w-8" /></div>}
        {err && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-white">
            <div><p className="font-bold">Kamera belum bisa dipakai</p><p className="mt-1 text-sm text-white/75">{err}</p>
              <button type="button" onClick={() => onUnavailable('')} className="mt-4 rounded-2xl bg-white/15 px-4 py-2 text-sm font-semibold">Pilih foto dari perangkat</button></div>
          </div>
        )}
        <button type="button" onClick={onClose} className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-xl bg-black/40 text-white" aria-label="Tutup kamera"><Icon name="x" size={20} /></button>
      </div>
      <div className="flex items-center justify-center gap-10 bg-black px-6 pb-6 pt-4">
        <span className="h-11 w-11" />
        <button type="button" onClick={shoot} disabled={!ready} className="grid h-[68px] w-[68px] place-items-center rounded-full bg-white/20 ring-4 ring-white disabled:opacity-40" aria-label="Ambil foto"><span className="h-[52px] w-[52px] rounded-full bg-white" /></button>
        <button type="button" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} className="grid h-11 w-11 place-items-center rounded-full bg-white/15 text-white" aria-label="Ganti kamera depan atau belakang">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5" /></svg>
        </button>
      </div>
    </div>
  )
}

function ChatSheet({ order, peer, onClose }) {
  const { user } = useAuth()
  const toast = useToast()
  const [msgs, setMsgs] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState('') // '' | 'send' | 'image'
  const [big, setBig] = useState('')
  const [shooting, setShooting] = useState(false)
  const end = useRef(null)
  const file = useRef(null)
  const cam = useRef(null)
  const url = `/orders/${order.id}/chat`

  useEffect(() => { api(url).then((d) => setMsgs(d.messages)).catch((e) => { toast({ title: e.message, kind: 'error' }); onClose() }) }, [url]) // eslint-disable-line react-hooks/exhaustive-deps
  useEvent('chat', (m) => {
    if (m.order_id !== order.id) return
    setMsgs((l) => (l && !l.some((x) => x.id === m.id) ? [...l, m] : l))
    api(url + '/read', { method: 'POST' }).catch(() => {})
  })
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs])
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && (shooting ? setShooting(false) : big ? setBig('') : onClose())
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [big, shooting, onClose])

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
  const sendPhoto = async (f) => {
    setBusy('image')
    try { await post({ kind: 'image', image: await toDataUrl(f, 960) }, 'image') }
    catch (x) { toast({ title: 'Foto belum bisa dipakai', body: x.message, kind: 'error' }); setBusy('') }
  }
  const pickImage = (e) => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (f) sendPhoto(f)
  }
  const openCamera = () => setShooting(true)
  // No live camera (denied, or no camera): fall back to the device's own capture/picker.
  const cameraFallback = (msg) => {
    setShooting(false)
    if (msg) toast({ title: msg, kind: 'info' })
    setTimeout(() => cam.current?.click(), 50)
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
                <p className="mt-1 text-sm text-mute">Kirim pesan atau foto supaya {peer} mudah menemukanmu. Ketuk ikon kamera untuk memotret langsung.</p></div>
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
            <input ref={cam} type="file" accept="image/*" capture="environment" className="sr-only" onChange={pickImage} aria-label="Ambil foto dengan kamera" />
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pickImage} aria-label="Pilih foto dari galeri" />
            <button type="button" disabled={!!busy} onClick={openCamera} className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-paper text-ink ring-1 ring-line hover:bg-brand-50 disabled:opacity-50" aria-label="Foto dengan kamera">{busy === 'image' ? <Spinner /> : <Icon name="camera" size={19} />}</button>
            <button type="button" disabled={!!busy} onClick={() => file.current?.click()} className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-paper text-ink ring-1 ring-line hover:bg-brand-50 disabled:opacity-50" aria-label="Kirim foto dari galeri"><Icon name="image" size={19} /></button>
            <input className="field !h-11 min-w-0 flex-1 !py-2" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="Tulis pesan" aria-label="Tulis pesan" />
            <button className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand text-white shadow-pop disabled:opacity-50" disabled={!!busy || !text.trim()} aria-label="Kirim">{busy === 'send' ? <Spinner /> : <Icon name="send" size={18} />}</button>
          </form>
        </div>
      </div>

      {shooting && <CameraCapture onClose={() => setShooting(false)} onUnavailable={cameraFallback} onShot={(b) => { setShooting(false); sendPhoto(b) }} />}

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
export default function ChatButton({ order, peer }) {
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
    toast({ title: `Pesan dari ${peer}`, body: m.kind === 'text' ? m.text : 'Mengirim foto', kind: 'info' })
  })
  if (!live) return null
  return (
    <>
      <button type="button" onClick={() => { setOpen(true); setUnread(0) }} className="relative grid h-11 w-11 place-items-center rounded-2xl bg-white text-brand shadow-pop ring-1 ring-brand/30" aria-label={`Chat dengan ${peer}${unread ? `, ${unread} pesan baru` : ''}`}>
        <Icon name="chat" size={18} />
        {unread > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-coral px-1 text-[11px] font-bold text-white ring-2 ring-white">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && createPortal(<ChatSheet order={order} peer={peer} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}
