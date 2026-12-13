export const idr = (n) => 'Rp' + Math.round(n || 0).toLocaleString('id-ID')
export const km = (n) => (n < 1 ? Math.round(n * 1000) + ' m' : n.toFixed(1).replace('.', ',') + ' km')

export function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'baru saja'
  if (s < 3600) return Math.floor(s / 60) + ' menit lalu'
  if (s < 86400) return Math.floor(s / 3600) + ' jam lalu'
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })
}

export const dateTime = (iso) =>
  new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export const STATUS = {
  searching: { label: 'Mencari driver', cls: 'bg-sun-100 text-sun-600' },
  accepted: { label: 'Driver menuju jemput', cls: 'bg-brand-50 text-brand' },
  arrived: { label: 'Driver tiba', cls: 'bg-brand-50 text-brand' },
  ongoing: { label: 'Dalam perjalanan', cls: 'bg-mint-100 text-mint-700' },
  payment: { label: 'Menunggu pembayaran', cls: 'bg-sun-100 text-sun-600' },
  completed: { label: 'Selesai', cls: 'bg-mint-100 text-mint-700' },
  cancelled: { label: 'Dibatalkan', cls: 'bg-coral-100 text-coral-700' },
}

export const PAY_LABEL = { cash: 'Tunai', qris: 'QRIS', wallet: 'Saldo' }
export const payLabel = (p) => PAY_LABEL[p] || p

export const SERVICE_ICON = { ride: 'bike', car: 'car', send: 'package', titip: 'bag' }
export const TX_LABEL = {
  topup: 'Top up', withdraw: 'Penarikan', order_payment: 'Bayar pesanan', order_earning: 'Pendapatan',
  order_fee: 'Biaya layanan', refund: 'Pengembalian dana', adjust: 'Penyesuaian admin',
}
