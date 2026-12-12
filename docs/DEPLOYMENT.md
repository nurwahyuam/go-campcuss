# Deployment

## Opsi 1: Docker Compose (paling mudah)

```bash
cp .env.example .env      # ubah ADMIN_PASSWORD, CORS_ORIGIN, SEED_DEMO=0
docker compose up -d --build
```

Compose menjalankan MySQL 8.4 (`db`, volume `gcmysql`) dan aplikasi. Sebelum `docker compose up`, jalankan `make deps` sekali agar `go.mod` dan `go.sum` memuat driver MySQL. Aplikasi berjalan di port 8080.

## Opsi 2: Binary biasa

```bash
make build
cd backend && DB_PASSWORD='...' PORT=8080 ADMIN_PASSWORD='...' SEED_DEMO=0 ./bin/server
```

Jalankan di bawah systemd atau supervisor agar otomatis restart. Binary membaca frontend dari `STATIC_DIR` (default `../frontend/dist`).

## HTTPS (wajib)

GPS browser hanya aktif di HTTPS (atau localhost). Pakai reverse proxy; contoh Caddy ada di `deploy/Caddyfile` (HTTPS otomatis). Untuk Nginx, matikan buffering untuk stream realtime:

```nginx
location /api/events {
    proxy_pass http://127.0.0.1:8080;
    proxy_buffering off;
    proxy_read_timeout 1h;
}
```

## Checklist produksi

- [ ] `ADMIN_PASSWORD` kuat, `SEED_DEMO=0`
- [ ] `CORS_ORIGIN` diisi domain frontend (atau kosongkan jika satu domain)
- [ ] Backup rutin database MySQL (`mysqldump`, lihat DATABASE.md); berisi saldo dan secret JWT
- [ ] Pakai user MySQL khusus (bukan root) dengan password kuat
- [ ] Satu instance saja selama memakai persistensi write-behind
- [ ] Untuk trafik tinggi, pasang OSRM dan Nominatim sendiri, atau pakai penyedia berbayar. Server demo publik memiliki batas pemakaian wajar
- [ ] Ubah koordinat pusat kampus, tarif, dan lokasi di **Admin > Pengaturan**
