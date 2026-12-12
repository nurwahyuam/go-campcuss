import { useEffect, useState } from 'react'
import Icon from '../../components/Icon'
import { PageHead } from '../../components/Layouts'
import { Field, Modal, PageLoader, Spinner, TxList } from '../../components/UI'
import { api } from '../../services/api'
import { useAuth, useConfig, useEvent, useToast } from '../../context/AppContext'
import { dateTime, idr } from '../../utils/format'

const QUICK = [20000, 50000, 100000, 200000]
const REQ = { pending: ['Menunggu admin', 'bg-sun-100 text-sun-600'], approved: ['Disetujui', 'bg-mint-100 text-mint-700'], rejected: ['Ditolak', 'bg-coral-100 text-coral-700'] }

export default function Wallet() {
  const { user } = useAuth()
  const cfg = useConfig()
  const toast = useToast()
  const [data, setData] = useState(null)
  const [mode, setMode] = useState(null) // topup | withdraw
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => api('/wallet').then(setData).catch(() => {})
  useEffect(() => { load() }, [])
  useEvent('wallet', load)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await api(`/wallet/${mode}`, { method: 'POST', body: { amount: Number(amount), note } })
      toast({ title: mode === 'topup' ? 'Permintaan top up terkirim' : 'Permintaan penarikan terkirim', body: 'Admin akan memprosesnya segera.', kind: 'success' })
      setMode(null); setAmount(''); setNote(''); load()
    } catch (x) { toast({ title: 'Belum berhasil', body: x.message, kind: 'error' }) } finally { setBusy(false) }
  }
  if (!data) return <PageLoader />
  const isDriver = user.role === 'driver'
  return (
    <div className="mx-auto max-w-3xl pb-6">
      <PageHead title="Saldo" />
      <div className="px-4">
        <div className="relative overflow-hidden rounded-[28px] bg-brand p-6 text-white shadow-pop">
          <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-sun" />
          <div className="absolute -right-2 top-14 h-20 w-20 rounded-full bg-brand-600" />
          <p className="relative text-sm font-semibold text-white/80">Saldo Go Campcuss</p>
          <p className="relative mt-1 font-display text-4xl font-extrabold">{idr(data.balance)}</p>
          <div className="relative mt-6 grid grid-cols-2 gap-3">
            <button className="btn-sun" onClick={() => setMode('topup')}><Icon name="plus" size={18} />Top up</button>
            {isDriver ? <button className="btn bg-white/15 text-white hover:bg-white/25" onClick={() => setMode('withdraw')}><Icon name="up" size={18} />Tarik saldo</button> : <span />}
          </div>
        </div>
        <p className="mt-3 flex gap-2 rounded-2xl bg-white p-3 text-xs text-mute ring-1 ring-line"><Icon name="info" size={15} className="mt-0.5 shrink-0 text-brand" />Tanpa payment gateway. Setiap top up dan penarikan diproses manual oleh admin kampus.</p>

        {data.requests.length > 0 && (
          <section className="mt-6">
            <h2 className="mb-2 text-lg font-bold">Permintaan</h2>
            <ul className="space-y-2">
              {data.requests.map((r) => (
                <li key={r.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-line">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-paper text-ink"><Icon name={r.type === 'topup' ? 'down' : 'up'} size={18} /></span>
                  <div className="min-w-0 flex-1"><p className="text-sm font-bold">{r.type === 'topup' ? 'Top up' : 'Penarikan'} {idr(r.amount)}</p><p className="truncate text-xs text-mute">{dateTime(r.created_at)}{r.resolve_note ? ` · ${r.resolve_note}` : ''}</p></div>
                  <span className={'chip ' + REQ[r.status][1]}>{REQ[r.status][0]}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="mt-6">
          <h2 className="mb-1 text-lg font-bold">Riwayat saldo</h2>
          <div className="rounded-3xl bg-white px-4 ring-1 ring-line"><TxList txs={data.transactions} /></div>
        </section>
      </div>

      <Modal open={!!mode} onClose={() => setMode(null)} title={mode === 'topup' ? 'Top up saldo' : 'Tarik saldo'}>
        <form onSubmit={submit} className="space-y-4">
          {mode === 'topup' && <p className="rounded-2xl bg-brand-50 p-3 text-sm text-ink-soft">{cfg?.topup_instructions}</p>}
          <Field label="Nominal" hint={`Minimal ${idr(mode === 'topup' ? cfg?.min_topup : cfg?.min_withdraw)}`}>
            <input className="field" inputMode="numeric" required value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="50000" />
          </Field>
          {mode === 'topup' && <div className="flex flex-wrap gap-2">{QUICK.map((q) => <button type="button" key={q} onClick={() => setAmount(String(q))} className="btn-soft btn-sm">{idr(q)}</button>)}</div>}
          <Field label={mode === 'topup' ? 'Catatan (misal: setor tunai di loket)' : 'Catatan (misal: nomor rekening/e-wallet)'}>
            <input className="field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <button className="btn-primary w-full" disabled={busy || !amount}>{busy ? <Spinner /> : 'Kirim permintaan'}</button>
        </form>
      </Modal>
    </div>
  )
}
