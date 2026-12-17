import { useEffect, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import { PageHead } from '../../components/Layouts'
import { Field, Modal, PageLoader, Spinner, TxList } from '../../components/UI'
import { api } from '../../services/api'
import { useConfig, useEvent, useToast } from '../../context/AppContext'
import { dateTime, idr } from '../../utils/format'
import { toDataUrl } from '../../utils/image'
import { KINDS } from '../../components/PayInfoEditor'
import Pager, { usePaged } from '../../components/Pager'

const REQ = { pending: ['Menunggu admin', 'bg-sun-100 text-sun-600'], approved: ['Disetujui', 'bg-mint-100 text-mint-700'], rejected: ['Ditolak', 'bg-coral-100 text-coral-700'] }
const dayMs = 86400000

// Halaman driver: tanggungan biaya layanan. Uang tunai/QRIS langsung masuk ke driver, biaya platform dibayar belakangan ke admin.
export default function Wallet() {
  const cfg = useConfig()
  const toast = useToast()
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState(null)
  const [proof, setProof] = useState('')
  const file = useRef(null)
  const reqPg = usePaged(data?.requests, 5)
  const txPg = usePaged(data?.transactions, 10)
  const load = () => api('/wallet').then(setData).catch(() => {})
  useEffect(() => { load() }, [])
  useEvent('wallet', load)
  useEffect(() => { if (open) api('/wallet/pay-info').then(setInfo).catch(() => setInfo({ methods: [], qris: '' })) }, [open])

  const pickProof = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    try { setProof(await toDataUrl(f, 1000)) } catch (x) { toast({ title: 'Gambar tidak bisa dipakai', body: x.message, kind: 'error' }) }
  }
  const copy = (t) => navigator.clipboard?.writeText(t).then(() => toast({ title: 'Nomor disalin', kind: 'success' })).catch(() => {})

  if (!data) return <PageLoader />
  const days = data.due_at ? Math.ceil((new Date(data.due_at).getTime() - Date.now()) / dayMs) : null
  const tone = data.dues === 0 ? 'bg-brand' : data.overdue ? 'bg-coral-700' : 'bg-brand'

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await api('/wallet/pay-dues', { method: 'POST', body: { amount: data.dues, note, proof } })
      toast({ title: 'Pembayaran terkirim', body: 'Tanggungan berkurang setelah admin menyetujui.', kind: 'success' })
      setOpen(false); setNote(''); setProof(''); load()
    } catch (x) { toast({ title: 'Belum berhasil', body: x.message, kind: 'error' }) } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-3xl pb-6">
      <PageHead title="Tanggungan" sub="Biaya layanan platform dari pesanan yang sudah kamu selesaikan." />
      <div className="px-4">
        <div className={'relative overflow-hidden rounded-[28px] p-6 text-white shadow-pop ' + tone}>
          <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-sun" />
          <div className="absolute -right-2 top-14 h-20 w-20 rounded-full bg-white/20" />
          <p className="relative text-sm font-semibold text-white/80">Tanggungan saat ini</p>
          <p className="relative mt-1 font-display text-4xl font-extrabold">{idr(data.dues)}</p>
          <p className="relative mt-2 text-sm font-semibold text-white/90">
            {data.dues === 0 ? 'Tidak ada tanggungan. Kamu bisa menerima order.'
              : data.overdue ? `Jatuh tempo ${dateTime(data.due_at)}. Order baru dikunci sampai lunas.`
              : `Bayar sebelum ${dateTime(data.due_at)} (${days} hari lagi).`}
          </p>
          <div className="relative mt-6">
            <button className="btn-sun w-full" disabled={data.dues === 0 || data.pending > 0} onClick={() => setOpen(true)}>
              <Icon name="plus" size={18} />{data.pending > 0 ? 'Menunggu persetujuan admin' : 'Lunasi tanggungan'}
            </button>
          </div>
        </div>
        <p className="mt-3 flex gap-2 rounded-2xl bg-white p-3 text-xs text-mute ring-1 ring-line"><Icon name="info" size={15} className="mt-0.5 shrink-0 text-brand" />
          Uang tunai dan QRIS dari penumpang langsung jadi milikmu, tidak ada penarikan. Biaya layanan ({cfg?.fee_pct}% per pesanan) dicatat sebagai tanggungan dan harus dilunasi sekaligus ke admin paling lambat {data.due_days} hari sejak tanggungan pertama.
        </p>

        {data.requests.length > 0 && (
          <section className="mt-6">
            <h2 className="mb-2 text-lg font-bold">Pembayaran yang kamu kirim</h2>
            <ul className="space-y-2">
              {reqPg.items.map((r) => (
                <li key={r.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-line">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-paper text-ink"><Icon name="up" size={18} /></span>
                  <div className="min-w-0 flex-1"><p className="text-sm font-bold">{idr(r.amount)}</p><p className="truncate text-xs text-mute">{dateTime(r.created_at)}{r.resolve_note ? ` · ${r.resolve_note}` : ''}</p></div>
                  <span className={'chip ' + REQ[r.status][1]}>{REQ[r.status][0]}</span>
                </li>
              ))}
            </ul>
            <Pager pg={reqPg} />
          </section>
        )}
        <section className="mt-6">
          <h2 className="mb-1 text-lg font-bold">Riwayat tanggungan</h2>
          <div className="rounded-3xl bg-white px-4 ring-1 ring-line"><TxList txs={txPg.items} debt /></div>
          <Pager pg={txPg} />
        </section>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Bayar tanggungan">
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-3 rounded-2xl bg-brand-50 p-3">
            <p className="text-sm font-semibold text-ink">1. Transfer ke salah satu tujuan ini</p>
            {!info ? <Spinner /> : (
              <>
                {info.qris && <img src={info.qris} alt="QRIS admin" className="mx-auto h-44 w-44 rounded-xl bg-white object-contain p-1 ring-1 ring-line" />}
                {info.methods.map((m, i) => (
                  <div key={i} className="flex items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-line">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-mute">{KINDS[m.kind]}{m.kind === 'bank' || m.kind === 'other' ? ` ${m.name}` : ''}{m.holder ? ` · a.n. ${m.holder}` : ''}</p>
                      <p className="font-display text-lg font-extrabold tracking-wide">{m.number}</p>
                    </div>
                    <button type="button" className="btn-soft btn-sm" onClick={() => copy(m.number.replace(/\D/g, ''))}>Salin</button>
                  </div>
                ))}
                {!info.qris && info.methods.length === 0 && <p className="text-sm text-ink-soft">{info.instructions || 'Admin belum mengisi tujuan pembayaran. Hubungi admin.'}</p>}
              </>
            )}
          </div>
          <div className="rounded-2xl bg-paper p-4">
            <p className="text-sm font-semibold text-mute">Yang harus dibayar (lunas sekaligus)</p>
            <p className="font-display text-3xl font-extrabold">{idr(data.dues)}</p>
            <p className="mt-1 text-xs text-mute">Transfer persis sejumlah ini. Tanggungan tidak bisa dicicil.</p>
          </div>
          <Field label="Catatan (opsional)">
            <input className="field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div>
            <p className="mb-2 text-sm font-semibold text-ink">2. Unggah bukti transfer</p>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pickProof} aria-label="Pilih bukti transfer" />
            {proof ? <img src={proof} alt="Bukti transfer" className="mb-2 max-h-56 rounded-xl ring-1 ring-line" /> : null}
            <button type="button" className="btn-soft" onClick={() => file.current?.click()}><Icon name="up" size={16} />{proof ? 'Ganti bukti' : 'Pilih foto / screenshot bukti'}</button>
          </div>
          <button className="btn-primary w-full" disabled={busy || !proof}>{busy ? <Spinner /> : 'Kirim pembayaran'}</button>
        </form>
      </Modal>
    </div>
  )
}
