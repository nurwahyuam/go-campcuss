import { useRef, useState } from 'react'
import Icon from './Icon'
import { Field, Spinner } from './UI'
import { api } from '../services/api'
import { useToast } from '../context/AppContext'
import { toDataUrl } from '../utils/image'

export const KINDS = { bank: 'Bank', ovo: 'OVO', dana: 'DANA', shopeepay: 'ShopeePay', gopay: 'GoPay', other: 'Lainnya' }
const blank = () => ({ kind: 'bank', name: '', number: '', holder: '' })

/** Admin: where drivers pay their fee debt (a QRIS image plus bank / e-wallet accounts). */
export default function PayInfoEditor({ initial }) {
  const toast = useToast()
  const input = useRef(null)
  const [qris, setQris] = useState(initial.pay_qris || '')
  const [methods, setMethods] = useState(initial.pay_methods || [])
  const [busy, setBusy] = useState(false)
  const set = (i, k, v) => setMethods((m) => m.map((x, j) => {
    if (j !== i) return x
    const n = { ...x, [k]: v }
    if (k === 'kind' && v !== 'other' && v !== 'bank') n.name = KINDS[v] // e-wallets are named after the app
    return n
  }))

  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    try { setQris(await toDataUrl(f)) } catch (x) { toast({ title: 'Gambar tidak bisa dipakai', body: x.message, kind: 'error' }) }
  }
  const save = async () => {
    setBusy(true)
    try { await api('/admin/pay-info', { method: 'PUT', body: { qris, methods } }); toast({ title: 'Tujuan pembayaran tersimpan', kind: 'success' }) }
    catch (x) { toast({ title: 'Gagal menyimpan', body: x.message, kind: 'error' }) } finally { setBusy(false) }
  }

  return (
    <section className="card mx-5 mt-6" aria-labelledby="pay-h">
      <h2 id="pay-h" className="text-lg font-bold">Tujuan pembayaran tanggungan</h2>
      <p className="mt-1 text-sm text-mute">Driver melihat ini saat membayar tanggungan, lalu mengunggah bukti transfernya untuk kamu periksa.</p>
      <div className="mt-4 flex flex-wrap items-center gap-5">
        <div className="grid h-36 w-36 shrink-0 place-items-center overflow-hidden rounded-2xl bg-paper ring-1 ring-line">
          {qris ? <img src={qris} alt="QRIS admin" className="h-full w-full object-contain" /> : <span className="px-3 text-center text-sm text-mute">Belum ada QRIS</span>}
        </div>
        <div className="space-y-2">
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pick} aria-label="Pilih gambar QRIS admin" />
          <button type="button" className="btn-soft" onClick={() => input.current?.click()}><Icon name="qr" size={16} />{qris ? 'Ganti QRIS' : 'Unggah QRIS'}</button>
          {qris && <button type="button" className="btn-ghost block" onClick={() => setQris('')}>Hapus QRIS</button>}
        </div>
      </div>

      <h3 className="mt-6 font-bold">Rekening bank dan e-wallet</h3>
      {methods.length === 0 && <p className="mt-2 text-sm text-mute">Belum ada. Tambahkan nomor rekening, OVO, DANA, atau ShopeePay.</p>}
      <ul className="mt-3 space-y-3">
        {methods.map((m, i) => (
          <li key={i} className="rounded-2xl bg-paper p-3">
            <div className="grid gap-3 sm:grid-cols-[9rem_1fr_1fr_1fr_auto] sm:items-end">
              <Field label="Jenis"><select className="field !py-2" value={m.kind} onChange={(e) => set(i, 'kind', e.target.value)}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              <Field label={m.kind === 'bank' || m.kind === 'other' ? 'Nama bank / layanan' : 'Layanan'}><input className="field !py-2" maxLength={30} value={m.name} onChange={(e) => set(i, 'name', e.target.value)} placeholder="BCA" /></Field>
              <Field label="Nomor"><input className="field !py-2" inputMode="numeric" maxLength={32} value={m.number} onChange={(e) => set(i, 'number', e.target.value)} placeholder="1234567890" /></Field>
              <Field label="Atas nama"><input className="field !py-2" maxLength={60} value={m.holder} onChange={(e) => set(i, 'holder', e.target.value)} /></Field>
              <button type="button" className="btn-ghost btn-sm" onClick={() => setMethods(methods.filter((_, j) => j !== i))} aria-label="Hapus rekening">Hapus</button>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-3">
        {methods.length < 10 && <button type="button" className="btn-soft" onClick={() => setMethods([...methods, blank()])}><Icon name="plus" size={16} />Tambah rekening / e-wallet</button>}
        <button type="button" className="btn-primary" disabled={busy} onClick={save}>{busy ? <Spinner /> : 'Simpan tujuan pembayaran'}</button>
      </div>
    </section>
  )
}
