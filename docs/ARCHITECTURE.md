# Arsitektur

## Gambaran

```
 Browser (React SPA)                      Server (Go, satu binary)
 ┌──────────────────────┐   REST/JSON   ┌─────────────────────────────┐
 │ Customer / Driver /  │ ────────────► │ httpapi  (routing, handler) │
 │ Admin pages          │               │   ├─ auth      (JWT, PBKDF2)│
 │                      │ ◄──────────── │   ├─ realtime  (hub → SSE)  │
 │ Leaflet + OSM tiles  │  SSE events   │   ├─ geo       (jarak, tarif)│
 └─────────┬────────────┘               │   └─ store     (JSON atomik)│
           │                            └─────────────────────────────┘
           ├── OSRM demo server  (rute dan jarak)
           └── Nominatim         (cari alamat)
```

Peta, rute, dan geocoding dipanggil **langsung dari browser** ke layanan gratis OpenStreetMap. Server hanya memvalidasi jarak yang dikirim klien (`geo.SaneDistance`) dan menghitung ulang tarif sendiri.

## Struktur folder

```
backend/
  cmd/server/          entrypoint (config, graceful shutdown)
  internal/
    config/            baca environment variable
    domain/            entitas: User, Order, Settings, Transaction, ...
    store/             database in-memory + persister (MySQL, atau file JSON)
    auth/              hash password, JWT HS256, rate limiter, tiket SSE sekali pakai
    realtime/          hub publish/subscribe untuk SSE
    geo/               haversine, validasi koordinat, kalkulasi tarif
    httpapi/           routing, middleware, handler per role, housekeeping, seed
frontend/src/
  services/            api.js (fetch + SSE), geo.js (OSRM, Nominatim, GPS)
  context/             AppContext: auth, toast, realtime bus, konfigurasi publik
  components/          Icon, UI (Modal, Sheet, ...), MapView (Leaflet), Layouts
  pages/               customer/, driver/, admin/, shared/, Landing, Auth
  utils/               format.js, fare.js (+ test)
docs/  deploy/  .github/workflows/
```

Aturan dependensi backend: `domain` tidak bergantung pada paket lain; `httpapi` adalah satu-satunya paket yang menggabungkan semuanya.

## Alur pesanan

```
searching ──accept──► accepted ──► arrived ──► ongoing ──► completed
                                                  └─(QRIS)─► payment ──► completed
    │                     │            │
    └── cancel / timeout / admin cancel (tidak bisa saat ongoing, kecuali admin)
```

1. Customer membuat pesanan. Server menghitung tarif (metode bayar: tunai atau QRIS; QRIS hanya bila ada driver dengan QRIS yang disetujui admin; pesanan QRIS hanya dikirim ke driver tersebut), lalu mem-broadcast `new_order` ke driver online yang kendaraannya cocok dan berada dalam radius.
2. Driver pertama yang menerima menang (dicek di bawah lock, jadi tidak ada double accept).
3. Posisi driver dikirim tiap ±3 detik; server meneruskannya ke customer lewat event `driver_loc`.
4. Pesanan QRIS: sampai tujuan driver menekan "Sampai tujuan" (status `payment`), customer scan QRIS milik driver lalu menekan "Saya sudah bayar" (`paid_at`), driver menyelesaikan pesanan. Admin juga bisa menyelesaikannya dari daftar pesanan.
5. Saat selesai: QRIS dan tunai → uang langsung diterima driver, biaya platform dicatat sebagai **tanggungan** driver (`users.dues`, `due_since`). Tanggungan dibayar ke admin lewat pengajuan yang disetujui admin; jatuh tempo 30 hari sejak tanggungan pertama (`domain.DueDays`). Driver yang lewat jatuh tempo tidak menerima broadcast order dan ditolak saat menerima order (402) sampai lunas. Batal: tidak ada uang yang bergerak (pesanan lama berbayar saldo tetap dikembalikan). Pesanan `searching` yang melewati batas waktu dibatalkan otomatis oleh housekeeping.

## Chat pesanan

Customer dan driver bisa chat (teks dan foto; foto bisa dipotret langsung lewat kamera di dalam aplikasi, atau dipilih dari galeri) selama pesanan berjalan dan sudah ada driver. Chat hanya ada di memori server (`httpapi/chat.go`), tidak pernah ditulis ke database atau disk. Begitu pesanan selesai atau dibatalkan, `pushOrderLocked` menghapus seluruh ruang chat beserta fotonya, dan housekeeping menghapus sisa ruang bila ada. Server yang restart juga membuang semua chat.

## Keamanan

- Password: PBKDF2-SHA256, 120.000 iterasi, salt acak.
- Token: JWT HS256 (7 hari); secret dibuat acak dan disimpan di data file. Algoritma selain HS256 ditolak.
- Role diperiksa di server pada setiap route (`authed(...)`); status akun dimuat ulang dari store pada setiap request sehingga penangguhan langsung berlaku.
- Stream realtime memakai tiket sekali pakai (30 detik) sehingga JWT tidak pernah masuk URL.
- Rate limit login/daftar: 20 permintaan per menit per IP. Ukuran body dibatasi 1 MB.
- Perubahan tanggungan driver lewat satu fungsi (`duesLocked`) yang mencatat ke buku transaksi (`order_fee` menambah, `dues_payment` mengurangi). `creditLocked` hanya tersisa untuk data lama (saldo).

## Konkurensi

`store.Store` menyimpan seluruh data di memori, dilindungi satu `RWMutex`. Handler yang mengubah data mengambil lock tulis sepanjang operasi, sehingga transisi status dan perubahan saldo atomik. Penyimpanan di-debounce 300 ms lewat antarmuka `Persister` (`store/persister.go`): `MySQL` (default, hanya baris yang berubah yang ditulis dalam satu transaksi) atau `JSONFile` (tulis file sementara lalu rename). Detail di [DATABASE.md](DATABASE.md).

Konsekuensinya: **satu instance server saja**. Untuk skala horizontal, ganti `store` dengan lapisan repository berbasis query dan pindahkan hub ke Redis pub/sub atau NATS.
