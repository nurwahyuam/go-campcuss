import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon'
import { Field, Spinner } from '../../components/UI'
import { LinkRow, Row, Section, Segmented, Switch } from '../../components/SettingsUI'
import { api } from '../../services/api'
import { useAuth, useConfig, useToast } from '../../context/AppContext'
import { buzz, playDing, setPrefs, usePrefs } from '../../utils/prefs'

function Password() {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ current: '', next: '', again: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => { setErr(''); setF({ ...f, [k]: e.target.value }) }

  const submit = async (e) => {
    e.preventDefault()
    if (f.next.length < 8) return setErr('Kata sandi baru minimal 8 karakter.')
    if (f.next !== f.again) return setErr('Pengulangan kata sandi baru belum sama.')
    setBusy(true)
    try {
      await api('/me/password', { method: 'PUT', body: { current: f.current, new: f.next } })
      toast({ title: 'Kata sandi diganti', body: 'Gunakan yang baru saat masuk berikutnya.', kind: 'success' })
      setF({ current: '', next: '', again: '' }); setOpen(false)
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }

  if (!open) return <LinkRow icon="shield" label="Ubah kata sandi" hint="Ganti secara berkala agar akunmu tetap aman." onClick={() => setOpen(true)} />
  return (
    <form onSubmit={submit} className="space-y-4 py-4">
      <Field label="Kata sandi sekarang"><input className="field" type="password" autoComplete="current-password" required value={f.current} onChange={set('current')} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kata sandi baru" hint="Minimal 8 karakter."><input className="field" type="password" autoComplete="new-password" required value={f.next} onChange={set('next')} /></Field>
        <Field label="Ulangi kata sandi baru"><input className="field" type="password" autoComplete="new-password" required value={f.again} onChange={set('again')} /></Field>
      </div>
      {err && <p className="rounded-xl bg-coral-100 px-3 py-2 text-sm font-semibold text-coral-700" role="alert">{err}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>{busy ? <Spinner /> : 'Simpan kata sandi'}</button>
        <button type="button" className="btn-soft" onClick={() => { setOpen(false); setErr('') }}>Batal</button>
      </div>
    </form>
  )
}

/** Settings shown inside the Akun page, beside the identity card. onProfile(anchor) switches back to the profile view. */
export default function SettingsPanel({ onProfile }) {
  const { user } = useAuth()
  const cfg = useConfig()
  const nav = useNavigate()
  const p = usePrefs()
  const driver = user.role === 'driver'
  const services = (cfg?.services || []).filter((s) => s.enabled !== false)
  const qrisOn = !!cfg?.qris_available

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-extrabold leading-tight">Pengaturan</h2>
        <p className="text-sm text-mute">Pilihan suara, getar, dan pemesanan disimpan di perangkat ini.</p>
      </div>
      <div className="space-y-5">
        {!driver && (
          <Section title="Pemesanan" hint="Pilihan awal saat kamu membuka halaman pesan. Tetap bisa diubah per pesanan.">
            <Row label="Layanan favorit" stack>
              <Segmented label="Layanan favorit" value={p.service || services[0]?.key} onChange={(v) => setPrefs({ service: v })}
                options={services.map((s) => ({ value: s.key, label: s.name }))} />
            </Row>
            <Row label="Pembayaran favorit" hint={qrisOn ? undefined : 'QRIS tersedia kalau ada driver yang sudah mengaktifkannya.'} stack>
              <Segmented label="Pembayaran favorit" value={p.payment} onChange={(v) => setPrefs({ payment: v })}
                options={[{ value: 'cash', label: 'Tunai' }, { value: 'qris', label: 'QRIS' }]} />
            </Row>
          </Section>
        )}

        <Section title={driver ? 'Order masuk' : 'Pemberitahuan'} hint={driver ? 'Cara aplikasi memberi tahu saat ada order baru atau status berubah.' : 'Cara aplikasi memberi tahu saat driver ditemukan atau status pesanan berubah.'}>
          <Row label="Suara" hint="Bunyi singkat saat ada pemberitahuan."><Switch label="Suara" checked={p.sound} onChange={(v) => { setPrefs({ sound: v }); if (v) playDing() }} /></Row>
          <Row label="Getar" hint="Berlaku di HP yang mendukung getar."><Switch label="Getar" checked={p.vibrate} onChange={(v) => { setPrefs({ vibrate: v }); if (v) buzz() }} /></Row>
          <Row label="Coba pemberitahuan"><button type="button" className="btn-soft btn-sm" onClick={() => { playDing(); buzz() }}><Icon name="bell" size={16} />Coba</button></Row>
        </Section>

        {driver && (
          <Section title="Lokasi" hint="Pengaturan untuk uji coba tanpa GPS.">
            <Row label="Mode simulasi lokasi" hint="Aktifkan hanya untuk mencoba aplikasi. Posisimu digerakkan dengan mengetuk peta."><Switch label="Mode simulasi lokasi" checked={p.sim} onChange={(v) => setPrefs({ sim: v })} /></Row>
          </Section>
        )}

        {driver && (
          <Section title="Penghasilan dan pembayaran">
            <LinkRow icon="wallet" label="Tanggungan" hint="Lihat dan bayar biaya layanan." onClick={() => nav('/driver/wallet')} />
            <LinkRow icon="qr" label="QRIS pembayaran" hint="Atur QRIS agar customer bisa membayar nontunai." onClick={() => onProfile('qris')} />
            <LinkRow icon="shield" label="Dokumen driver" hint="Foto, KTP, KTM, dan SIM." onClick={() => onProfile('dokumen')} />
          </Section>
        )}

        <Section title="Keamanan">
          <Password />
        </Section>

        <Section title="Tentang">
          <Row label="Kampus">{cfg?.campus_name || 'Go Campcuss'}</Row>
          <Row label="Masuk sebagai"><span className="text-sm text-mute">{user.email}</span></Row>
        </Section>
      </div>
    </div>
  )
}
