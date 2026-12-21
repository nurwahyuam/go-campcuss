# Database (MySQL)

Go Campcuss memakai MySQL 5.7+/8 atau MariaDB 10.3+ (XAMPP dan Laragon cocok). Tabel dibuat otomatis saat server pertama kali jalan.

## Mulai cepat (lokal)

1. Jalankan MySQL (XAMPP/Laragon: start MySQL).
2. Unduh driver Go, cukup sekali:
   ```bash
   make deps
   ```
3. Jalankan:
   ```bash
   make run
   ```

Default koneksi: `root` tanpa password di `127.0.0.1:3306`, database `gocampcuss`. Database dibuat otomatis (`DB_AUTO_CREATE=1`). Ubah lewat `.env` atau environment variable:

| Variabel | Default | Keterangan |
|---|---|---|
| `DB_DRIVER` | `mysql` | `mysql` atau `json` (file, tanpa MySQL) |
| `DB_HOST` / `DB_PORT` | `127.0.0.1` / `3306` | |
| `DB_USER` / `DB_PASSWORD` | `root` / kosong | |
| `DB_NAME` | `gocampcuss` | Hanya huruf, angka, underscore |
| `DB_AUTO_CREATE` | `1` | `1` = `CREATE DATABASE IF NOT EXISTS` |
| `DB_DSN` | kosong | DSN lengkap; wajib memuat `parseTime=true&loc=UTC&charset=utf8mb4` |

## Skema

Didefinisikan di `backend/internal/store/schema.sql` (`CREATE TABLE IF NOT EXISTS`, InnoDB, utf8mb4).

| Tabel | Isi |
|---|---|
| `users` | Customer, driver, admin; kendaraan, lokasi terakhir, rating, tanggungan biaya layanan (`dues`, `due_since`) |
| `orders` | Pesanan; relasi ke customer dan driver. Kolom `code` hanya diindeks, tidak unik |
| `transactions` | Buku besar dompet; hanya bertambah (append-only) |
| `wallet_requests` | Pembayaran tanggungan dari driver (`type=dues`); baris lama top up/tarik tetap terbaca |
| `locations` | Titik populer kampus |
| `services` | Layanan dan tarif |
| `settings` | Pengaturan global (satu baris, `id = 1`) |
| `meta` | Pasangan kunci-nilai; menyimpan `jwt_secret` |

## Cara kerja penyimpanan (penting)

Aplikasi memakai pola **write-behind**:

- Saat start, semua tabel dibaca ke memori.
- Request membaca dan mengubah data di memori. MySQL tidak dikueri saat runtime.
- Sekitar 300 ms setelah ada perubahan, hanya baris yang berubah (dibandingkan lewat hash) ditulis dalam satu transaksi: `INSERT ... ON DUPLICATE KEY UPDATE`. Lokasi dan layanan yang dihapus ikut di-`DELETE`.
- Jika penulisan gagal (misal MySQL mati), error dicatat di log dan diulang setelah 2 detik.
- Saat server dimatikan dengan normal (SIGINT/SIGTERM), perubahan yang tertunda ditulis dulu.

Konsekuensi:

- **Satu instance server saja.** Dua server pada database yang sama akan saling menimpa.
- Jika proses mati mendadak (kill -9, listrik padam), perubahan sekitar 300 ms terakhir bisa hilang.
- Mengubah data langsung lewat SQL saat server hidup tidak terlihat oleh aplikasi dan bisa tertimpa. Hentikan server dulu, lalu ubah.
- Cocok untuk development dan demo. Untuk produksi skala besar, ganti paket `store` dengan lapisan repository berbasis query.

## Pembaruan skema otomatis

Saat server start, skema lama diperbarui sendiri (aman dijalankan berulang): kolom `orders.paid_at`, `users.qris_image`, `users.qris_status`, `users.dues`, `users.due_since`, `wallet_requests.proof`, `settings.pay_methods`, `settings.pay_qris`, serta `users.doc_photo`, `users.doc_ktp`, `users.doc_ktm`, `users.doc_sim`, `users.doc_review` (status pemeriksaan per dokumen, JSON), `users.avatar` (foto profil customer, data URL) ditambahkan bila belum ada. User MySQL perlu hak `ALTER` untuk langkah ini.

## Data lama dari JSON

Data di `data/db.json` tidak diimpor otomatis. Database MySQL yang kosong akan diisi akun admin awal (dan akun demo bila `SEED_DEMO=1`). Untuk tetap memakai file JSON: `DB_DRIVER=json`.

## Backup dan restore

```bash
mysqldump -u root -p gocampcuss > backup.sql
mysql -u root -p gocampcuss < backup.sql    # hentikan server dulu saat restore
```

## Memeriksa hasilnya

```bash
mysql -u root -e "USE gocampcuss; SHOW TABLES; SELECT id, email, role FROM users;"
```

## Pemecahan masalah

- **gagal terhubung / timeout**: MySQL belum jalan, atau host/port salah. Server mencoba 30 kali (30 detik) sebelum berhenti.
- **`Access denied`**: periksa `DB_USER` dan `DB_PASSWORD`. Di MySQL 8 user `root` bisa memakai password sungguhan walau kosong di XAMPP.
- **`CREATE DATABASE` ditolak**: user tidak punya hak CREATE. Buat database sendiri (`CREATE DATABASE gocampcuss CHARACTER SET utf8mb4;`) lalu set `DB_AUTO_CREATE=0`.
- **Waktu salah atau error `unsupported Scan ... time`**: pada `DB_DSN` buatan sendiri, tambahkan `parseTime=true&loc=UTC`.
- **`cannot find module providing package github.com/go-sql-driver/mysql`**: jalankan `make deps`.
- **Docker**: compose menjalankan MySQL sendiri (`DB_HOST=db`). Jalankan `make deps` dulu agar `go.mod` dan `go.sum` ikut ter-build ke image.
