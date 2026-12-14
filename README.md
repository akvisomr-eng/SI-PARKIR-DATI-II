# SI-PARKIR DATI II
### Sistem Parkir Token Hybrid Terpadu untuk Transparansi PAD & Pemberantasan Pungli

**SI-PARKIR DATI II** adalah ekosistem parkir digital untuk Pemerintah Daerah Tingkat II (Kabupaten/Kota) yang terdiri dari **4 aplikasi operasional terpisah**, satu portal penyelenggara event, dan **simulasi zona parkir 3D interaktif**. Aplikasi operasional berbagi database **Supabase** (`jchezcgblexrjnsxjxhr`); simulasi 3D berjalan mandiri dengan data demo lokal.

---

## Struktur Repositori
```text
SI-PARKIR-DATI-II/
├── apps/
│   ├── index.html                  # Portal Launcher aplikasi operasional & simulasi
│   ├── supabase-client.js          # Klien REST Supabase Terpadu
│   ├── qrcode-generator.js         # Generator QR asli (MIT, di-vendor lokal) — dipakai user-app & cetak karcis
│   ├── jsqr.js                     # Decoder QR asli (Apache-2.0, di-vendor lokal) — kamera jukir & gerbang event
│   ├── qr-dynamic.js               # Skema payload QR dinamis v1 (build/parse/validasi exp) — dipakai bersama
│   ├── user-app/index.html         # 1. Aplikasi Pemilik Kendaraan (User)
│   ├── jukir-scanner/index.html    # 2. Aplikasi Scanner Juru Parkir
│   ├── admin-lahan/index.html      # 3. Dashboard Admin Lahan Parkir
│   ├── superadmin-pemda/index.html # 4. Dashboard Super Admin Pemda (Dishub/Bapenda)
│   ├── penyelenggara-event/index.html  # SI PARKIR EVENT — Portal Penyelenggara Non-Pemda (Mode Event)
│   └── simulasi-3d/                 # Simulasi WebGL 3D: zona, 48 petak, kendaraan, okupansi demo
├── supabase/
│   └── migrations/
│       ├── 001_create_siparkir_schema.sql
│       ├── 002_upgrade_bookings.sql      # Reservasi lahan zero-error (atomik, idempoten)
│       ├── 003_attendance_asset_maintenance.sql  # Rekap absensi jukir + log perawatan aset
│       ├── 004_webauthn_tables.sql       # WebAuthn sidik jari (applied)
│       ├── 005_rls_lockdown.sql          # RLS lockdown publik — STAGED, jangan terapkan sebelum deploy login
│       ├── 006_akuntansi_staff_treasury.sql    # Modul Akuntansi RKUD + staff/treasury (applied)
│       ├── 007_baseline_live_schema.sql  # Rekonstruksi skema live — STAGED (referensi)
│       ├── 008_token_pos_redeemed.sql    # Karcis walk-in 1× pakai (applied)
│       ├── 009_event_tenant.sql          # Mode Event non-Pemda: multi-tenant RLS (applied)
│       └── 010_walkin_atomic_ticket_redeem.sql # Klaim karcis Walk-In atomik (applied)
└── docs/
    ├── BLUEPRINT_SISTEM_PARKIR_DATI2.md
    ├── QR_SPEC.md                     # Spesifikasi QR Dinamis v1 + cara uji (2026-12-08)
    ├── Proposal_SI_PARKIR_DATI2.docx
    └── Presentasi_SI_PARKIR_DATI2.pptx
```

## Cara Menjalankan Secara Lokal
```bash
cd apps
python3 -m http.server 8080
```
Lalu buka `http://localhost:8080` di browser Anda. Simulasi 3D dapat dibuka dari kartu **Simulasi 3D Zona Parkir** di portal, atau langsung melalui `http://localhost:8080/simulasi-3d/`.

## Modul (2026-12)
- **SIMULASI 3D PARKIR (baru)**: scene WebGL/Three.js lokal tanpa CDN; 48 petak dalam 3 preset zona, model kendaraan R2/R3/R4/sepeda, okupansi dan omzet demo, reservasi, klik petak, rotasi/zoom kamera, kendaraan masuk/keluar manual atau otomatis. Seluruh data simulasi hidup di memori browser dan tidak memanggil Supabase.
- **PRINTER & CETAK**: pilihan ukuran kertas EDC 58×90mm / Thermal Mini 58mm / A4 di semua aplikasi; cetak laporan & slip gaji kop resmi Dishub.
- **Admin Lahan (ERP)**: CRM & Pengaduan · ERP & Aset Perangkat · **HRD & Payroll** (Data Jukir, Rekap Absensi sidik jari, Cuti/Izin, Slip Gaji, Laporan) · POS Top-Up & Faktur (riwayat + pembatalan/reversal) · Lokasi Terakhir 7 Hari (🚩 Curanmor → Watchlist) · Master Zona/Tarif/**Kapasitas Reservasi** — semua dengan CRUD lengkap + Export CSV + Cetak A4.
- **Jukir (Android)**: sidik jari **hanya aktif di aplikasi Android** untuk absensi; Pengaturan Printer (jenis/koneksi USB kabel data, Bluetooth, WiFi, EDC); Kartu ID Petugas (foto).
- Lihat `docs/MODUL_ERP_CETAK.md` untuk detail lengkap.
- **SI PARKIR EVENT (Portal Penyelenggara Non-Pemda)**: event bazar/konser swasta — jual karcis di gerbang, kapasitas real-time, settlement dua pihak, multi-tenant RLS. Baca `docs/ARSITEKTUR_MODE_EVENT.md`. Akun uji: `event@dati2.go.id` (role `eventadmin`).
- **QR SUNGGUHAN (2026-12-08)**: QR dinamis user asli (ISO/IEC 18004, payload v1 ±45 dtk, ketuk untuk fullscreen); karcis Walk-In `WK-…` & karcis Event `EVT-…` tercetak ber-QR; Kartu ID pegawai ber-QR; gerbang event & Scanner Jukir memindai via kamera (BarcodeDetector + fallback **jsQR** untuk semua browser) dengan validasi kedaluwarsa. Masa trial 7 hari **dihapus** untuk pekerjaan pengembangan. Lihat `docs/QR_SPEC.md`.

## Database Supabase
Seluruh tabel telah di-deploy ke project Supabase (lihat juga `007_baseline_live_schema.sql` untuk rekonstruksi penuh & `009_event_tenant.sql` untuk Mode Event):
`https://supabase.com/dashboard/project/jchezcgblexrjnsxjxhr`

- **Status operasional & keamanan live (2026-12-14):** lihat [`docs/STATUS_LIVE_2026-12-14.md`](docs/STATUS_LIVE_2026-12-14.md). Catatan penting: policy demo di tabel inti masih mengizinkan akses publik; migration lockdown 005 tetap ditahan sampai pemetaan `auth.uid()` dan RPC sensitif selesai.
- **Karcis Walk-In sekali pakai:** migration `010_walkin_atomic_ticket_redeem.sql` sudah diterapkan pada database live; karcis diklaim atomik oleh satu jukir saja. Signup Auth publik juga dinonaktifkan; akun dibuat administrator.
