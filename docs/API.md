# Referensi API

Base URL: `/api`. Body dan respons berupa JSON. Autentikasi memakai header `Authorization: Bearer <token>`.
Error selalu berbentuk `{"error": "pesan"}` dengan status HTTP yang sesuai (400, 401, 402, 403, 404, 409, 429).

## Publik

| Method | Path | Keterangan |
|---|---|---|
| GET | `/health` | Cek kesehatan |
| GET | `/config` | Nama kampus, pusat peta, layanan aktif, lokasi kampus, minimal top up/tarik |
| POST | `/auth/register` | `{name,email,phone,password,role,vehicle?}`; role `customer` atau `driver`. Driver berstatus `pending` sampai disetujui admin |
| POST | `/auth/login` | `{email,password}` → `{token,user}` |

## Semua pengguna login

| Method | Path | Keterangan |
|---|---|---|
| GET / PATCH | `/me` | Profil sendiri (nama, HP, kendaraan untuk driver) |
| POST | `/events/ticket` | Tiket sekali pakai (30 detik) untuk membuka stream |
| GET | `/events?ticket=…` | Stream Server-Sent Events |
| GET | `/orders/{id}` | Detail pesanan (hanya pihak terkait dan admin). Menyertakan `trail`: `[[lat,lng],...]` jalur yang benar-benar dilalui driver (titik dengan jarak minimal 5 m, maks 3000). Disimpan di memori server, hilang saat restart, dan dibuang 24 jam setelah pesanan dibuat. Tidak ada di `GET /orders` (daftar) |

## Customer dan driver

| Method | Path | Keterangan |
|---|---|---|
| GET | `/orders` | Riwayat (100 terakhir) |
| GET | `/wallet` | Saldo, 50 transaksi terakhir, permintaan top up/tarik |
| POST | `/wallet/topup` | `{amount,note}` → permintaan menunggu admin |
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
| POST | `/orders/{id}/accept` | Terima order. 409 jika sudah diambil; 402 jika saldo kurang untuk biaya order tunai |
| POST | `/orders/{id}/status` | `{status}`: `arrived` → `ongoing` → `completed` (urutan dipaksa server). Pesanan QRIS: `ongoing` → `payment` (sampai tujuan) → `completed`, lalu driver menyelesaikan setelah uang terlihat masuk (`/paid` dari customer hanya informasi) |
| POST | `/wallet/withdraw` | `{amount,note}` |

## Admin

| Method | Path | Keterangan |
|---|---|---|
| GET | `/admin/stats` | Ringkasan dashboard |
| GET | `/admin/live` | Driver online dan pesanan aktif |
| GET | `/admin/users?role=&q=` | Daftar pengguna |
| PATCH | `/admin/users/{id}` | `{status: active\|suspended}` (menyetujui driver = `active`) |
| POST | `/admin/users/{id}/adjust` | `{amount,note}` (negatif untuk mengurangi) |
| GET | `/admin/orders?status=` | Semua pesanan (`active`, `completed`, `cancelled`) |
| POST | `/admin/orders/{id}/cancel` | Batalkan pesanan aktif |
| POST | `/admin/orders/{id}/confirm-payment` | Selesaikan pesanan berstatus `payment` setelah uang QRIS terlihat masuk (tanpa menunggu customer atau driver) |
| PUT / DELETE | `/driver/qris` | Driver unggah / hapus QRIS sendiri: `{image}` data URL PNG, JPEG, atau WebP, maksimal 300 KB. Status jadi `pending` sampai disetujui admin. 409 bila ada pesanan QRIS aktif |
| GET / POST | `/admin/users/{id}/qris` | Admin lihat gambar QRIS driver, atau `{approve:bool}` untuk menyetujui / menolak. `GET /config` memuat `qris_available` (ada driver aktif ber-QRIS disetujui) |
| GET | `/admin/requests?status=` | Permintaan top up/tarik |
| POST | `/admin/requests/{id}/approve` · `/reject` | `{note}` |
| GET / PUT | `/admin/settings` | Tarif, biaya platform, radius, batas waktu, instruksi top up |
| POST / PUT / DELETE | `/admin/locations[/{id}]` | Kelola lokasi kampus |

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
| `wallet` | pemilik saldo | `{balance}` |
| `notify` | pengguna tertentu | `{title,body,kind}` untuk toast |
| `admin_refresh` | admin | topik yang perlu dimuat ulang |
