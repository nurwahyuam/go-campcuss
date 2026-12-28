# Referensi API

Base URL: `/api`. Body dan respons berupa JSON. Autentikasi memakai header `Authorization: Bearer <token>`.
Error selalu berbentuk `{"error": "pesan"}` dengan status HTTP yang sesuai (400, 401, 402, 403, 404, 409, 429).

## Publik

| Method | Path | Keterangan |
|---|---|---|
| GET | `/health` | Cek kesehatan |
| GET | `/config` | Nama kampus, pusat peta, layanan aktif, lokasi kampus, minimal sekali bayar tanggungan, `fee_pct` |
| POST | `/auth/register` | `{name,email,phone,password,role,vehicle?}`; role `customer` atau `driver`. Driver berstatus `pending` sampai disetujui admin |
| POST | `/auth/login` | `{email,password}` → `{token,user}` |

## Semua pengguna login

| Method | Path | Keterangan |
|---|---|---|
| GET / PATCH | `/me` | Profil sendiri (nama, HP, kendaraan untuk driver) |
| GET | `/orders/{id}/chat` | Customer atau driver pesanan: `{messages:[{id,order_id,from,from_role,kind,text,image,lat,lng,acc,at}]}`; menandai terbaca. 409 bila belum ada driver atau pesanan sudah selesai |
| POST | `/orders/{id}/chat` | `{kind:"text",text}`, `{kind:"image",image}` (PNG/JPEG/WebP maks 300 KB), atau `{kind:"location",lat,lng,acc}`. Maks 500 karakter, 150 pesan dan 15 foto per pesanan, 20 pesan per menit per pengirim. Lawan bicara menerima event realtime `chat` |
| GET | `/orders/{id}/chat/meta` | `{unread}` jumlah pesan belum dibaca |
| POST | `/orders/{id}/chat/read` | Tandai semua pesan terbaca |
| PUT | `/me/password` | `{current,new}` ganti kata sandi (baru 8-100 karakter dan berbeda dari yang lama; 403 bila sandi lama salah) |
| PUT | `/me/avatar` | Customer: `{image}` foto profil (data URL PNG/JPEG/WebP maks 300 KB). Customer tanpa foto tidak bisa memesan (403 di `POST /orders`). Driver memakai dokumen `photo` sebagai foto akun. `/me` memuat `has_avatar` dan `avatar` (hanya untuk diri sendiri) |
| POST | `/events/ticket` | Tiket sekali pakai (30 detik) untuk membuka stream |
| GET | `/events?ticket=…` | Stream Server-Sent Events |
| GET | `/orders/{id}` | Detail pesanan (hanya pihak terkait dan admin). Menyertakan `trail`: `[[lat,lng],...]` jalur yang benar-benar dilalui driver (titik dengan jarak minimal 5 m, maks 3000). Hanya direkam selama fase penjemputan (`accepted`, `arrived`); begitu perjalanan dimulai (`ongoing`) jejaknya dihapus dan tidak direkam lagi. Disimpan di memori server, hilang saat restart, dan dibuang 24 jam setelah pesanan dibuat. Tidak ada di `GET /orders` (daftar) |

## Customer dan driver

| Method | Path | Keterangan |
|---|---|---|
| GET | `/orders` | Riwayat (100 terakhir) |
| GET | `/wallet` | Driver: `{dues,due_at,overdue,due_days,pending,transactions,requests}`. Tanggungan biaya layanan dan 50 catatan terakhir |
| GET | `/driver/docs` | Driver: dokumen miliknya `{docs,states,reviews,sim_label}`; `reviews[kind].reason` alasan penolakan |
| PUT | `/driver/docs/{kind}` | Driver unggah satu dokumen (`photo`, `ktp`, `ktm`, `sim`): `{image}` data URL PNG/JPEG/WebP maks 300 KB. Boleh saat akun masih `pending`. Dokumen masuk status `pending` sampai admin memeriksanya; mengganti dokumen yang sudah disetujui mengembalikannya ke `pending`. Driver tidak bisa online (403) dan tidak menerima order sampai keempatnya `approved`. `/me` memuat `profile_complete` (semua disetujui), `docs_missing`, `docs_pending`, `doc_states`, `sim_label` (SIM C motor, SIM A mobil) |
| GET | `/wallet/pay-info` | Driver: tujuan pembayaran dari admin `{methods:[{kind,name,number,holder}],qris,instructions}` |
| POST | `/wallet/pay-dues` | Driver: `{amount,note,proof}` → permintaan bayar tanggungan menunggu admin. `amount` harus sama dengan seluruh tanggungan (lunas sekaligus, tidak bisa dicicil). `proof` = bukti transfer (data URL PNG/JPEG/WebP, maks 300 KB) wajib. 400 jika bukti tidak valid atau nominal tidak sama dengan tanggungan, 409 jika tidak ada tanggungan atau masih ada pembayaran menunggu persetujuan |
| POST | `/orders/{id}/cancel` | `{reason}`; tidak bisa saat `ongoing` atau `payment` |
| GET | `/qris` | Driver: `{image,status}` QRIS miliknya. Customer: QRIS driver pesanannya `{image,driver_name}`, hanya saat status `payment`. Selain itu 404 |

## Customer

| Method | Path | Keterangan |
|---|---|---|
| POST | `/fare` | `{service,pickup,dropoff,distance_km}` → `{fare,distance_km,drivers_nearby}` |
| POST | `/orders` | `{service,pickup,dropoff,distance_km,duration_min,payment,notes}`; `payment` = `cash` atau `qris` (`wallet` ditolak, 400). 409 jika masih ada pesanan aktif atau belum ada driver dengan QRIS disetujui |
| POST | `/orders/{id}/paid` | Customer menyatakan sudah membayar QRIS (hanya saat status `payment`) |
| POST | `/orders/{id}/rate` | `{rating:1-5,review}` untuk pesanan selesai |

`pickup`/`dropoff`: `{lat,lng,address}`.

## Driver

| Method | Path | Keterangan |
|---|---|---|
| POST | `/driver/status` | `{online,lat,lng}`; wajib akun aktif |
| POST | `/driver/location` | `{lat,lng,heading}` → 204 |
| GET | `/driver/available` | Order `searching` di radius dan sesuai kendaraan |
| GET | `/driver/stats` | Pendapatan hari ini, total, 7 hari, rating |
| POST | `/orders/{id}/accept` | Terima order. 409 jika sudah diambil; 402 jika tanggungan driver sudah lewat jatuh tempo |
| POST | `/orders/{id}/status` | `{status}`: `arrived` → `ongoing` → `completed` (urutan dipaksa server). Pesanan QRIS: `ongoing` → `payment` (sampai tujuan) → `completed`, lalu driver menyelesaikan setelah uang terlihat masuk (`/paid` dari customer hanya informasi) |

## Admin

| Method | Path | Keterangan |
|---|---|---|
| GET | `/admin/stats` | Ringkasan dashboard |
| GET | `/admin/live` | Driver online dan pesanan aktif |
| GET | `/admin/users?role=&q=` | Daftar pengguna |
| PATCH | `/admin/users/{id}` | `{status: active\|suspended}` (menyetujui driver = `active`) |
| POST | `/admin/users/{id}/adjust` | Hanya driver: `{amount,note}` menambah (positif) atau mengurangi (negatif) tanggungan, tidak boleh di bawah 0 |
| GET | `/admin/orders?status=` | Semua pesanan (`active`, `completed`, `cancelled`) |
| POST | `/admin/orders/{id}/cancel` | Batalkan pesanan aktif |
| POST | `/admin/orders/{id}/confirm-payment` | Selesaikan pesanan berstatus `payment` setelah uang QRIS terlihat masuk (tanpa menunggu customer atau driver) |
| PUT / DELETE | `/driver/qris` | Driver unggah / hapus QRIS sendiri: `{image}` data URL PNG, JPEG, atau WebP, maksimal 300 KB. Status jadi `pending` sampai disetujui admin. 409 bila ada pesanan QRIS aktif |
| GET / POST | `/admin/users/{id}/qris` | Admin lihat gambar QRIS driver, atau `{approve:bool}` untuk menyetujui / menolak. `GET /config` memuat `qris_available` (ada driver aktif ber-QRIS disetujui) |
| PUT | `/admin/pay-info` | `{qris,methods}`: QRIS admin (opsional) dan maksimal 10 rekening bank / e-wallet (`kind`: bank, ovo, dana, shopeepay, gopay, other) |
| GET | `/admin/users/{id}/docs` | Dokumen driver beserta status tiap dokumen, untuk diperiksa admin |
| POST | `/admin/users/{id}/docs/{kind}` | `{approve,reason}` setujui atau tolak satu dokumen. Ditolak = gambar dihapus dan driver diminta unggah ulang. Driver yang profilnya belum lengkap disetujui dibuat offline |
| GET | `/admin/requests/{id}/proof` | `{image}` bukti transfer sebuah permintaan. Daftar permintaan hanya memuat `has_proof` |
| GET | `/admin/requests?status=` | Pembayaran tanggungan dari driver (`type: dues`) |
| POST | `/admin/requests/{id}/approve` · `/reject` | `{note}` |
| GET / PUT | `/admin/settings` | Tarif, biaya platform, radius, batas waktu, instruksi bayar tanggungan |
| POST / PUT / DELETE | `/admin/locations[/{id}]` | Kelola lokasi kampus |
| PUT / DELETE | `/admin/locations/{id}/image` | Unggah (`{image}` data URL PNG/JPG/WebP, maks 300 KB) atau hapus foto lokasi |
| GET | `/locations/{id}/image` | Foto lokasi sebagai gambar asli (publik, pakai ETag). `/config` hanya memuat `has_image` |

## Event realtime (SSE)

Setiap pesan: `data: {"type": "...", "data": ...}`.

| type | Penerima | Isi |
|---|---|---|
| `hello` | semua | koneksi siap |
| `order` | customer dan driver terkait | `OrderView` terbaru |
| `new_order` | driver yang memenuhi syarat | order baru + `pickup_distance_km` |
| `order_gone` | semua driver | `{id}` order sudah diambil/dibatalkan |
| `driver_loc` | customer pesanan aktif | `{order_id,lat,lng,heading}` |
| `driver_loc_admin` | admin | `{id,lat,lng,heading}` |
| `wallet` | driver | `{dues,due_at,overdue}` |
| `notify` | pengguna tertentu | `{title,body,kind}` untuk toast |
| `admin_refresh` | admin | topik yang perlu dimuat ulang |
