import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { Spinner } from './UI'
import { api } from '../services/api'
import { useAuth, useEvent, useToast } from '../context/AppContext'

const MAX_SIDE = 720
const MAX_BYTES = 280_000 // the server accepts 300 KB

/** Downscale a picked image to a PNG (or JPEG if PNG is too big) data URL, on a white background. */
async function toDataUrl(file) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  const g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(bmp, 0, 0, c.width, c.height)
  const size = (u) => Math.floor(((u.length - u.indexOf(',') - 1) * 3) / 4)
  let url = c.toDataURL('image/png')
  if (size(url) > MAX_BYTES) url = c.toDataURL('image/jpeg', 0.92)
  if (size(url) > MAX_BYTES) throw new Error('Gambar terlalu besar. Pakai gambar QRIS yang lebih kecil.')
  return url
}

const STATUS = {
  pending: ['Menunggu persetujuan admin', 'bg-sun-100 text-sun-600'],
  approved: ['Disetujui', 'bg-mint-100 text-mint-700'],
  rejected: ['Ditolak, unggah ulang QRIS yang benar', 'bg-coral-100 text-coral-700'],
}

/** Driver panel: upload the QRIS customers scan to pay this driver at the destination. */
export default function QrisUpload() {
  const toast = useToast()
  const { user, refresh } = useAuth()
  const input = useRef(null)
  const [img, setImg] = useState(undefined) // undefined = loading, '' = none
  const [busy, setBusy] = useState(false)
  const status = img ? user.qris_status : user.qris_status === 'rejected' ? 'rejected' : ''

  const load = () => api('/qris').then((d) => setImg(d.image)).catch(() => setImg(''))
  useEffect(() => { load() }, [])
  // the admin's decision arrives as a notification: reload both the profile and the image
  useEvent('notify', () => { refresh(); load() })

  const pick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const url = await toDataUrl(file)
      await api('/driver/qris', { method: 'PUT', body: { image: url } })
      setImg(url); await refresh()
      toast({ title: 'QRIS terkirim', body: 'Menunggu persetujuan admin.', kind: 'success' })
    } catch (err) { toast({ title: 'Gagal mengunggah QRIS', body: err.message, kind: 'error' }) } finally { setBusy(false) }
  }
  const remove = async () => {
    setBusy(true)
    try { await api('/driver/qris', { method: 'DELETE' }); setImg(''); await refresh(); toast({ title: 'QRIS dihapus', kind: 'info' }) }
    catch (err) { toast({ title: err.message, kind: 'error' }) } finally { setBusy(false) }
  }

  return (
    <section className="card mt-5" aria-labelledby="qris-h">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="qris-h" className="text-lg font-bold">QRIS pembayaran</h2>
        {status && <span className={'chip ' + STATUS[status][1]}>{STATUS[status][0]}</span>}
      </div>
      <p className="mt-1 text-sm text-mute">Unggah QRIS dari aplikasi bank atau e-wallet milikmu. Customer yang memilih QRIS membayar langsung ke kamu saat sampai tujuan. Pesanan QRIS baru masuk setelah admin menyetujui.</p>
      <div className="mt-4 flex flex-wrap items-center gap-5">
        <div className="grid h-40 w-40 shrink-0 place-items-center overflow-hidden rounded-2xl bg-paper ring-1 ring-line">
          {img === undefined ? <Spinner /> : img ? <img src={img} alt="QRIS milikmu" className="h-full w-full object-contain" /> : <span className="px-4 text-center text-sm text-mute">Belum ada QRIS</span>}
        </div>
        <div className="space-y-2">
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pick} aria-label="Pilih gambar QRIS" />
          <button type="button" className="btn-primary" disabled={busy} onClick={() => input.current?.click()}>{busy ? <Spinner /> : <><Icon name="qr" size={16} />{img ? 'Ganti gambar QRIS' : 'Unggah gambar QRIS'}</>}</button>
          {img && <button type="button" className="btn-ghost block" disabled={busy} onClick={remove}>Hapus QRIS</button>}
          <p className="text-xs text-mute">PNG, JPG, atau WebP. Gambar dikecilkan otomatis. Mengganti gambar perlu persetujuan ulang.</p>
        </div>
      </div>
    </section>
  )
}
