import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { Spinner } from './UI'
import { api } from '../services/api'
import { useAuth, useToast } from '../context/AppContext'
import { toDataUrl } from '../utils/image'

const CHIP = {
  '': ['Belum diunggah', 'bg-paper text-mute'],
  pending: ['Menunggu admin', 'bg-sun-100 text-sun-600'],
  approved: ['Disetujui', 'bg-mint-100 text-mint-700'],
  rejected: ['Ditolak', 'bg-coral-100 text-coral-700'],
}

/** Driver: upload the documents required before going online (profile photo, KTP, KTM, SIM for the vehicle). */
export default function DriverDocs() {
  const { user, setUser } = useAuth()
  const toast = useToast()
  const [docs, setDocs] = useState({})
  const [info, setInfo] = useState({ states: {}, reviews: {} })
  const [busy, setBusy] = useState('')
  const refs = useRef({})
  const load = () => api('/driver/docs').then((d) => { setDocs(d.docs); setInfo({ states: d.states, reviews: d.reviews }) }).catch(() => {})
  useEffect(() => { load() }, [user.profile_complete, user.docs_pending?.length, user.docs_missing?.length, user.avatar?.length]) // reloads when an admin reviews one
  useEffect(() => { if (window.location.hash === '#dokumen') document.getElementById('dokumen')?.scrollIntoView({ block: 'start' }) }, [])

  const tiles = [
    { k: 'photo', label: 'Foto profil', hint: 'Foto wajah yang jelas, tanpa kacamata hitam atau masker.', capture: 'user' },
    { k: 'ktp', label: 'KTP', hint: 'Seluruh kartu terlihat, tulisan terbaca.' },
    { k: 'ktm', label: 'KTM kampus', hint: 'Kartu Tanda Mahasiswa yang masih berlaku.' },
    { k: 'sim', label: user.sim_label || 'SIM', hint: user.vehicle?.type === 'car' ? 'SIM A untuk mobil, masih berlaku.' : 'SIM C untuk motor, masih berlaku.' },
  ]
  const done = tiles.filter((t) => info.states[t.k] === 'approved').length

  const pick = async (k, e) => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setBusy(k)
    try {
      const image = await toDataUrl(f, k === 'photo' ? 480 : 1280)
      setUser(await api(`/driver/docs/${k}`, { method: 'PUT', body: { image } }))
      setDocs((d) => ({ ...d, [k]: image }))
      load()
      toast({ title: 'Terunggah', kind: 'success' })
    } catch (x) { toast({ title: 'Belum berhasil', body: x.message, kind: 'error' }) } finally { setBusy('') }
  }

  return (
    <section id="dokumen" className="rounded-3xl bg-white p-5 ring-1 ring-line" aria-labelledby="docs-h">
      <div className="flex items-center gap-3">
        <h2 id="docs-h" className="text-lg font-bold">Dokumen driver</h2>
        <span className={'chip ml-auto ' + (done === 4 ? 'bg-mint-100 text-mint-700' : 'bg-sun-100 text-sun-600')}>{done} dari 4 disetujui</span>
      </div>
      <p className="mt-1 text-sm text-mute">Setiap dokumen diperiksa admin. Kamu bisa online setelah keempatnya disetujui. Hanya admin yang bisa melihat dokumen ini.</p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {tiles.map((t) => (
          <li key={t.k} className="flex gap-3 rounded-2xl bg-paper p-3">
            <div className="grid h-24 w-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-white ring-1 ring-line">
              {docs[t.k] ? <img src={docs[t.k]} alt={t.label} className="h-full w-full object-cover" /> : <Icon name="up" size={22} className="text-mute" />}
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              <p className="font-bold">{t.label}</p>
              <p className="mt-0.5"><span className={'chip ' + CHIP[info.states[t.k] || ''][1]}>{CHIP[info.states[t.k] || ''][0]}</span></p>
              <p className="mt-1 text-xs text-mute">
                {info.states[t.k] === 'rejected' ? <span className="font-semibold text-coral-700">Ditolak{info.reviews[t.k]?.reason ? `: ${info.reviews[t.k].reason}` : ''}. Unggah ulang.</span>
                  : info.states[t.k] === 'approved' ? 'Mengganti dokumen yang disetujui perlu diperiksa ulang oleh admin.' : t.hint}
              </p>
              <input ref={(el) => { refs.current[t.k] = el }} type="file" accept="image/png,image/jpeg,image/webp" capture={t.capture} className="sr-only" onChange={(e) => pick(t.k, e)} aria-label={`Pilih file ${t.label}`} />
              <button type="button" disabled={!!busy} onClick={() => refs.current[t.k]?.click()} className={'mt-auto self-start ' + (docs[t.k] ? 'btn-ghost btn-sm' : 'btn-primary btn-sm')}>
                {busy === t.k ? <Spinner /> : info.states[t.k] === 'rejected' ? 'Unggah ulang' : docs[t.k] ? 'Ganti' : 'Unggah'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
