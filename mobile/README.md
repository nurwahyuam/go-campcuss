# Go Campcuss — aplikasi mobile (Flutter)

Satu aplikasi untuk **customer** dan **driver motor**; tampilannya mengikuti peran akun saat login.
Admin tetap memakai website. Database & API sama dengan website (backend Go).

- Customer hanya bisa memilih titik jemput & tujuan dari **daftar lokasi kampus yang diinput admin** (lengkap dengan foto). Server yang menentukan koordinatnya.
- Tarif dihitung server dari jarak (tarif dasar + per km di pengaturan admin).
- Driver: motor saja (SIM C). Dokumen (foto, KTP, KTM, SIM) harus disetujui admin sebelum bisa online.

## Menjalankan

1. Pasang Flutter SDK (https://docs.flutter.dev/get-started/install) dan Android Studio / emulator.
2. Di folder ini (`mobile/`), buat folder platform sekali saja:
   ```
   flutter create --org id.campcuss --project-name gocampcuss .
   ```
   Perintah ini TIDAK menimpa `lib/` dan `pubspec.yaml` yang sudah ada. Jika `pubspec.yaml` terganti, kembalikan dari zip.
3. Buka `android/app/src/main/AndroidManifest.xml`, tambahkan di dalam `<manifest>` (sebelum `<application>`):
   ```xml
   <uses-permission android:name="android.permission.INTERNET"/>
   <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"/>
   <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION"/>
   <uses-permission android:name="android.permission.CAMERA"/>
   <queries>
     <intent><action android:name="android.intent.action.DIAL"/><data android:scheme="tel"/></intent>
   </queries>
   ```
   dan pada tag `<application ...>` tambahkan atribut `android:usesCleartextTraffic="true"` (hanya untuk pengembangan lewat http; produksi sebaiknya HTTPS).
4. Jalankan backend (`make run`), lalu:
   ```
   flutter pub get
   flutter analyze
   flutter run
   ```
5. Alamat server: bawaan `http://10.0.2.2:8080` (emulator Android). Untuk HP asli, ketuk ikon server di layar login dan isi `http://IP-KOMPUTER:8080` (HP dan komputer satu WiFi; izinkan port 8080 di firewall Windows).

iOS: tambahkan `NSLocationWhenInUseUsageDescription`, `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription` di `ios/Runner/Info.plist`.

## Batasan saat ini
- Pembaruan realtime memakai polling (3–5 detik), bukan SSE.
- Lokasi driver hanya terkirim saat aplikasi terbuka (belum ada layanan latar belakang).
- Peta memakai tile OpenStreetMap publik (cukup untuk uji coba; untuk produksi pakai penyedia tile sendiri).
