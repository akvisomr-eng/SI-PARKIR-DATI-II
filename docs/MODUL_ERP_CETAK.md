# SI-PARKIR DATI II — Modul ERP & Cetak Terpadu (2026-12)

## Ukuran Kertas Cetak (semua aplikasi)
| Ukuran | Ukuran Fisik | Kegunaan | `@page` |
|---|---|---|---|
| EDC | 58×90 mm | Struk mesin EDC / mini bank printer | `size:58mm 90mm; margin:2mm` |
| Thermal Mini 58mm | 58 mm (gulungan) | Karcis parkir, struk POS, bukti reservasi | `size:58mm auto; margin:2mm` |
| A4 | 210×297 mm | Laporan resmi, slip gaji, invoice, rekap | `size:A4; margin:12mm` |

Pilihan ukuran tersimpan di `localStorage` per aplikasi (`jukir_print_size`, `admin_print_size`, `user_print_size`) dan diterapkan lewat `<style id="...print-style">` dinamis. Mode cetak **A4** mencetak dokumen kop resmi DISHUB DATI II lengkap dengan blok tanda tangan (Kabag/Kabid/Kepala Dinas & Petugas).

## SI PARKIR Jukir — tambahan
- **Printer**: pengaturan Jenis Printer (Thermal 58/80mm ESC/POS, EDC Bank internal, Printer A4), Koneksi (Bluetooth, **USB kabel data — Web Serial + baud rate 9600–115200**, WiFi/LAN, EDC internal), Auto-Cut, Salinan, Test Print per ukuran.
- **Profil**: Kartu Identitas Petugas (foto `assets/jukir-ahmad.png`, ID JK-042, zona, shift, BPJS, sertifikasi) + Cetak Kartu ID.
- **Absensi**: Absen Masuk/Pulang **wajib verifikasi sidik jari HANYA di aplikasi Android** (WebView APK / Capacitor / Chrome Android; WebAuthn platform authenticator + fallback simulasi sensor EDC bila perangkat tidak mendukung). Di browser/desktop, absensi langsung tercatat dan ditandai `MODE_BROWSER` di audit & catatan. Aplikasi lain (User, Admin Lahan, Super Admin) **tidak** menggunakan sidik jari. Hasil tercatat ke tabel `siparkir_attendance` (1 baris per jukir per hari, unique index) + audit log.
- **A4**: Laporan Shift Harian, Slip Gaji, Rekap Setoran Token.
- **Kendaraan Aktif**: tombol "• • Out" → ikon `mapPin` (Kirim posisi GPS ke HP User — tersimpan ke `siparkir_vehicle_locations`), ikon `print` (Cetak ulang karcis), ikon `logout` + "Out" (Check-Out).

## Dashboard Admin Lahan — modul ERP (CRUD + Cetak A4 + CSV)
Setiap modul: form detil (Insert/Update), tabel (Edit/Hapus per baris), Export CSV, Cetak A4 kop resmi, KPI ringkas.
- **CRM & Pengaduan**: sub-modul *Pelanggan* (tambah/edit/hapus warga, cari, subsidi DAK) & *Tiket Pengaduan* (buat tiket, proses/hapus, cetak rekap).
- **ERP & Aset**: sub-modul *Aset & Inventaris* (CRUD, kondisi, cari) & *Log Perawatan* (`siparkir_asset_maintenance`: PERBAIKAN/KALIBRASI/INSPEKSI/PENGGANTIAN, biaya, cetak log).
- **HRD & Payroll**: sub-modul *Data Jukir* (CRUD), *Rekap Absensi* (input manual / otomatis dari sidik jari Jukir; rekap per jukir per bulan: H/T/I/S/C/A; cetak rekap A4), *Cuti & Izin* (Pengajuan → Setujui/Tolak, tersinkron ke super admin), *Payroll* (generate massal + per jukir; **Slip Gaji A4** per orang; rekap BPJS), *Laporan* (4 dokumen A4 kop resmi).
- **POS Top-Up**: KPI faktur hari ini; riwayat faktur 50 terakhir; **cetak ulang** & **pembatalan (reversal)** — token ditarik kembali dari pelanggan, faktur dihapus, tercatat di audit log; rekap A4.
- **Lokasi Terakhir (7 Hari)**: cari plat/zona; tombol 🚩 Curanmor → langsung masuk `siparkir_watchlist` (terlihat Jukir & Super Admin); cetak A4; retensi 7 hari tetap berlaku.
- **Master Data**: 3 sub-modul — *Zona* (CRUD), *Tarif Perda* (edit biaya), *Kapasitas Reservasi* (`siparkir_zone_capacity`: isi 0 = tutup reservasi zona, langsung berlaku di RPC `siparkir_book_slot`).

## Integrasi Lintas Aplikasi
- **SI PARKIR User**: Reservasi Saya — chips ukuran kertas (EDC/Thermal/A4) + tombol *Cetak Bukti Reservasi* per booking (kop resmi A4 / struk 58mm).
- **Super Admin PEMDA**: panel **Monitor Absensi Jukir via Sidik Jari** kini membaca `siparkir_attendance` (real-time, gabung dengan audit log).
- **Admin Lahan**: baca pivot `siparkir_zone_capacity` ↔ reservasi; modul GPS menulis ke `siparkir_watchlist`.

## Database (migrasi, sudah diterapkan)
- `002_upgrade_bookings.sql` — reservasi zero-error (atomik, idempoten).
- `003_attendance_asset_maintenance.sql` — `siparkir_attendance` (unique per jukir/hari) + `siparkir_asset_maintenance`. Idempoten.
