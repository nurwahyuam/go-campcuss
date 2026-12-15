# Go Campcuss

Aplikasi antar-jemput kampus ala Gojek berbasis web. Backend **Go**, frontend **React**, tiga role (**customer, driver, admin**), peta dan tracking **gratis** (OpenStreetMap), **tanpa payment gateway**.

## Fitur

- **Customer**: pilih jemput/tujuan (lokasi kampus, cari alamat, atau geser pin di peta), lihat tarif 4 layanan (Ride, Car, Send, Titip), bayar **tunai atau QRIS** (QRIS dibayar langsung ke QRIS driver saat sampai tujuan), pantau driver live beserta **jalur yang dilalui driver**, batalkan, beri rating, riwayat, saldo.
- **Driver**: daftar dengan data kendaraan (disetujui admin), online dengan GPS, order masuk realtime, alur status tiba / mulai / selesai, pendapatan harian dan grafik 7 hari (catatan saja, uang tunai/QRIS langsung ke driver), **dokumen wajib** (foto, KTP, KTM, SIM sesuai kendaraan; tombol online terkunci sampai lengkap) dan **tanggungan biaya layanan** yang dilunasi sekaligus ke admin (dengan bukti transfer) maksimal 30 hari sejak tanggungan pertama (telat = tidak bisa menerima order baru). Ada **mode simulasi** (ketuk peta untuk menggerakkan posisi) untuk uji di laptop tanpa GPS.
- **Admin**: ringkasan, **peta live** armada, pesanan, dan jalur driver (bisa dimatikan), kelola pesanan, setujui/tangguhkan pengguna, periksa dokumen driver (foto, KTP, KTM, SIM), periksa dan setujui QRIS milik driver, atur tujuan pembayaran tanggungan (QRIS, rekening bank, OVO, DANA, ShopeePay), validasi bukti transfer driver lalu setujui pembayarannya, sesuaikan tanggungan, atur tarif, biaya platform, radius, dan lokasi kampus.

## Mulai cepat

Butuh Go 1.24+, Node 20+, dan MySQL 5.7+/8 (atau MariaDB 10.3+) yang berjalan lokal. Panduan database: [docs/DATABASE.md](docs/DATABASE.md).

```bash
make install     # dependensi frontend
make deps        # driver MySQL Go (sekali saja)
make run         # build frontend + backend, lalu jalankan di http://localhost:8080
```

Mode pengembangan dengan hot reload: `make dev-api` di satu terminal dan `make dev-web` di terminal lain (buka http://localhost:5173).
Dengan Docker: `docker compose up --build`.

Perintah lain: `make test`, `make lint`, `make help`.

## Akun demo

Dibuat otomatis saat database kosong (matikan dengan `SEED_DEMO=0`).

| Role | Email | Password |
|---|---|---|
| Admin | admin@campcuss.id | Admin#12345 |
| Customer | budi@campcuss.id | Demo#12345 |
| Driver motor | dewi@campcuss.id | Demo#12345 |
| Driver mobil | rahmat@campcuss.id | Demo#12345 |

Mencoba alur penuh: buka dua jendela browser. Jendela A login sebagai Dewi, centang "Mode simulasi", nyalakan online. Jendela B login sebagai Budi, pilih tujuan, pesan. Dewi menerima order di A, dan Budi melihat driver bergerak live di B.

## Struktur proyek

```
backend/      Go: cmd/server + internal/{config,domain,store,auth,realtime,geo,httpapi}
frontend/     React + Vite + Tailwind + Leaflet (src/{services,context,components,pages,utils})
docs/         ARCHITECTURE.md, API.md, DEPLOYMENT.md
deploy/       Contoh konfigurasi Caddy
.github/      CI: format, vet, test -race, build, docker
```

## Konfigurasi

Lihat [`.env.example`](.env.example). Variabel utama: `PORT`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_DSN`, `DB_AUTO_CREATE`, `DB_DRIVER` (`mysql` atau `json`), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SEED_DEMO`, `CORS_ORIGIN`, `STATIC_DIR`, `TZ_NAME`. Tarif, radius, dan lokasi kampus diatur dari **Admin > Pengaturan**; pusat peta default di Surabaya sebagai contoh.

## Layanan gratis yang dipakai

Tile OpenStreetMap resmi (tile.openstreetmap.org) dengan Leaflet, rute OSRM (cadangan: garis lurus), pencarian alamat Nominatim, realtime dengan Server-Sent Events, dan GPS browser. Tidak ada API key.

## Dokumentasi

- [Arsitektur dan aturan bisnis](docs/ARCHITECTURE.md)
- [Referensi API dan event realtime](docs/API.md)
- [Deployment dan checklist produksi](docs/DEPLOYMENT.md)

## Batasan yang perlu diketahui

Data disimpan ke MySQL dengan pola write-behind: seluruh data bekerja di memori dan perubahan ditulis ke MySQL sekitar 300 ms kemudian. Cocok untuk satu instance server (development, demo, kampus kecil). Untuk skala besar, ganti paket `store` dengan lapisan repository berbasis query. Server demo OSRM dan Nominatim punya batas pemakaian wajar; untuk trafik tinggi pasang sendiri.

## Lisensi

MIT, lihat [LICENSE](LICENSE).
