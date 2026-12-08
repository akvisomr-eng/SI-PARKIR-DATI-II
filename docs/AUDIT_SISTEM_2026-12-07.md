# AUDIT SISTEM — SI-PARKIR DATI II (2026-12-07)

Audit menyeluruh 4 aplikasi (user-app, jukir-scanner, admin-lahan, superadmin-pemda) + skema Supabase live `jchezcgblexrjnsxjxhr`.
Legenda status: **SELESAI** = sudah di-fix di kode; **TERCOVER** = teratasi sebagai efek fix lain; **DOKUMENTASI** = dicatat, tidak di-fix (keputusan/produk); **STAGED** = migrasi dibuat tapi BELUM diterapkan.

## A. Temuan yang sudah di-fix (SELESAI)

| # | Severity | Temuan | Dampak | Fix |
|---|----------|--------|--------|-----|
| A1 | **KRITIS** | `scanUserApp()` di jukir-scanner selalu `select … id=eq.USR-001` — QR warga mana pun yang dipindai tetap memotong saldo **USR-001** | Semua check-in QR menagih orang yang salah; uang/token warga lain tidak tersentuh | Input baru **"Hasil Scan QR / ID-Plat Warga"** (`#scan-ref`); lookup by `id` lalu fallback `plate_number` (uppercase, `encodeURIComponent`); error jelas bila tidak ditemukan |
| A2 | **KRITIS** | **Tidak ada jalur transaksi untuk warga TANPA HP/aplikasi**. POS kasir hanya top-up saldo akun (wajib USR-xxx); scan fisik tidak menagih; tidak ada karcis berbayar | Gerbang parkir tidak bisa melayani segmen non-smartphone — persis celah yang ditanyakan | **Menu baru "🏧 Kasir Tunai Tanpa Aplikasi — Karcis & Token Fisik (Walk-In)"** di Dashboard Admin Lahan → POS Top-Up & Faktur: plat opsional + jenis kendaraan + qty + metode bayar → menulis `siparkir_token_pos` (`user_id='WALK-IN'`, faktur `WK-…`), memotong `token_quota` zona, audit `POS_WALKIN`, mencetak karcis. Jukir memverifikasi No. Faktur di scan ("Tamu / Lupa HP", `#fk-karcis`): tampil ✓ TERVERIFIKASI / ⚠ TIDAK TERDAFTAR (tidak memblok — tetap parkir, tercatat audit `CHECK_IN_GUEST`) |
| A3 | **TINGGI** | `scanPhysical()` (Kartu Fisik / Tamu-Lupa HP) tidak mengisi `pad_share_rp`/`jukir_share_rp` dan tidak menambah komisi jukir | PAD & setoran jukir kurang hitung untuk transaksi tunai/fisik; laporan Akuntansi RKUD & ERP understate | Samakan dengan jalur QR: `pad = Rp token×2.000×60%`, `comm = ×25%`; ditulis ke sesi + `commission_rp` jukir ditambah |
| A4 | **TINGGI** | POS top-up wajib **ID persis** (`value="USR-001"` placeholder) — kasir harus hafal ID warga | Antrean loket, salah input | Input jadi searchable + `<datalist>` (ID · Nama · Plat); `findUserPos()` mencari by ID → plat → nama (substring); tarif dihitung dari `siparkir_tariffs.rupiah_per_token` per jenis kendaraan (sebelumnya hardcode ×2000) |
| A5 | **SEDANG** | `posVoid()` menarik kembali token pelanggan — untuk faktur WALK-IN akan query `id=eq.WALK-IN` (0 baris, aman tapi membingungkan di audit) | Audit "token ditarik −N dari WALK-IN" menyesatkan | Jika `user_id='WALK-IN'`: hapus faktur saja, tanpa potong saldo (token fisik tidak masuk saldo aplikasi) |
| A6 | **SEDANG** | Nav admin-lahan berjudul "Cetak Invoice & Karcis" padahal hanya invoice PAD; tarif pada faktur memakai angka Rp 2.000 tetap | Judul menjanjikan fitur yang tidak ada | Judul nav jujur: "Invoice Setoran PAD" |
| A7 | **SEDANG** | user-app "Top-Up" **mengisi token gratis tanpa pembayaran apa pun** (`topUp(5/10)` langsung `token_balance + n`) | Menghancurkan integritas POS/Treasury bila dipakai produksi | Relabel jujur: chip "Simulasi · resmi via POS", tombol "(Simulasi — bayar resmi di POS)", audit `TOP_UP_SIMULASI` (bukan lagi `TOP_UP`) |
| A8 | **RENDAH** | `INV-2026-001` hardcoded | ✅ **SELESAI** — nomor invoice PAD otomatis (lihat B6) |

## B. Temuan DOKUMENTASI / belum di-fix (butuh keputusan Anda)

| # | Severity | Temuan | Catatan |
|---|----------|--------|---------|
| B1 | **KRITIS (proses)** | **GitHub belum di-push** — situs live masih versi 07 Des (54.827 B), bukan hasil kerja kita | Setelah push + hard-refresh, semua fix di atas baru tampil live. Lihat prosedur `git bundle` |
| B2 | **TINGGI** | **Migrasi 005 (RLS lockdown) belum diterapkan** | **SENGAJA DITAHAN** — situs live masih versi lama (belum ada login gate); menerapkan sebelum deploy akan memutus data untuk semua orang. Terapkan HANYA setelah push terverifikasi live. Walau akun Auth sudah lengkap & terverifikasi (5 akun, incl. `event@dati2.go.id`) |
| B3 | **TINGGI** | 13 tabel live tidak ada di repo migrations (dulu dibuat manual) | **007_baseline_live_schema.sql** dibuat dari introspeksi live (STAGED, tidak diterapkan). 4 tabel belum ter-introspect (connector 502 berkala): `siparkir_media_hub`, `siparkir_vehicle_locations`, `siparkir_watchlist`, `siparkir_integrations` — isi dari Dashboard → Database → Tables |
| B4 | **SEDANG** | `siparkir_token_pos.user_id` di live **NOT NULL** → sentinel `WALK-IN` dipakai; pencarian `id=eq.<angka>` tetap aman | Bila nanti ingin bersih: migrasi `DROP NOT NULL`, atau tabel karcis terpisah |
| B5 | **SEDANG** | ~~Verifikasi karcis walk-in lookup-only~~ | ✅ **SELESAI** — migrasi **008_token_pos_redeemed.sql** DITERAPKAN 2026-12-07 (`redeemed_at`, `redeemed_by`); jukir-scanner menolak karcis terpakai & menandai terpakai saat check-in; karcis walk-in kini 1× pakai. Harga otomatis dari `siparkir_tariffs` per kendaraan (1 kendaraan = 1 karcis) |
| B6 | **SEDANG** | ~~Invoice PAD hardcoded & rumus 60%~~ | ✅ **SELESAI** — PDF/layar Invoice Setoran PAD menjumlahkan `pad_share_rp` sesi COMPLETED (fallback 60% bila kolom kosong); nomor invoice otomatis `INV-<yyyymmdd>-NNN` |
| B7 | **RENDAH** | ~~Kamera QR tidak decode~~ | ✅ **SELESAI** — `BarcodeDetector` (Chrome/Android) aktif saat kamera terbuka: QR terbaca → isi `#scan-ref` → auto check-in. Fallback manual tetap tersedia di browser lama; scanner USB-HID tetap kompatibel (berperilaku sebagai keyboard) |
| B8 | **RENDAH** | Persona hardcoded: `USER_ID="USR-001"` (user-app), `JUKIR_ID="JK-042"` (jukir-scanner) — Auth belum ter-link ke profil warga/jukir | Butuh kolom `auth_uid uuid` di `siparkir_users`/`siparkir_attendants` + migrasi + perubahan `syncData` semua app. Usulan migrasi 008 terpisah |
| B9 | **RENDAH** | user-app menampilkan saldo "DAK" & tombol free top-up—sekarang dilabeli simulasi; program DAK/subsidi belum punya disbursement flow | Non-fungsional saat ini |
| B10 | **INFO** | duplicate id `f-id`/`f-nom` di user-app — **false positive** (dipakai di template dinamis satu per satu, satu node aktif dalam modal) | Tidak perlu fix |
| B11 | **INFO** | Akuntansi RKUD (jurnal/GL/COA) adalah modul **view + input manual**; belum ada auto-post dari transaksi POS/sesi parkir | Keputusan desain; auto-post = migrasi + trigger, sebaiknya proyek tersendiri |

## C. Ringkasan konsistensi lintas-aplikasi (setelah fix)

| Alur | Sebelum | Sesudah |
|---|---|---|
| Warga app → scan di jukir | Potong saldo USR-001 (salah orang) | Mencocokkan ID/plat yang dipindai |
| Warga tanpa HP → parkir | Tidak ada jalur | POS Walk-In: karcis `WK-…` → jukir verifikasi `#fk-karcis` |
| PAD/komisi transaksi fisik | 0 / tidak dikredit | 60% PAD & 25% komisi, sama dengan jalur QR |
| Laporan POS CSV | Hanya top-up akun | Mencakup faktur akun + karcis Walk-In |
| Laporan Akuntansi RKUD | PAD dari sesi QR saja | PAD dari semua sesi (QR + fisik) |

## D. Cara verifikasi pasca-deploy (butuh push dulu)

1. Hard-refresh → Admin Lahan → POS Top-Up → ketik "USR" → datalist muncul; pilih → proses → faktur POS-…
2. Isi Plat `B 1234 XYZ`, qty 2 → "Jual Karcis Walk-In" → faktur `WK-…` tercetak.
3. Jukir-Scanner → masukkan plat sama → "Tamu / Lupa HP" → masuk loket No. Faktur `WK-…` → toast "TERVERIFIKASI ✓".
4. Keluar (Check-Out) → sesi COMPLETED; Penghasilan PAD sesi fisik ikut terhitung di overview/akuntansi.
5. Warga app → saldo tetap utuh (top-up simulasi tidak dijual di loket sebagai wajib).

## E. Yang TIDAK saya lakukan (sengaja)

- Tidak menerapkan 005/007 ke database live.
- Tidak menghapus data `siparkir_token_pos` lama (semua faktur lama tetap valid).
- Tidak mengubah angka bisnis (2.000/token, 60/25/15) — hanya membuat jalur fisik mengikutinya.
- Tidak mengubah RLS/Auth selain yang sudah ada.

*File migrasi terkait: `supabase/migrations/006_akuntansi_staff_treasury.sql` (applied), `005_rls_lockdown.sql` (staged), `007_baseline_live_schema.sql` (staged).*


---

## F. Follow-up (sesi lanjutan, 2026-12-07/08)

| # | Item | Hasil |
|---|------|-------|
| F1 | **SI PARKIR EVENT (mode non-Pemda)** dibangun penuh | ✅ App `apps/penyelenggara-event/` (Beranda · Kelola Event · POS Gerbang · Gerbang IN/OUT · Laporan & Settlement), tidak menghapus apa pun; migrasi **009_event_tenant.sql** DITERAPKAN (3 tabel, RLS tenant-scoped, round-trip DML lulus, data uji dibersihkan); akun uji `event@dati2.go.id` (role `eventadmin`) dibuat & login terverifikasi; link dari Super Admin (▸ SI PARKIR EVENT) |
| F2 | Arsitektur resmi Mode Event | ✅ `docs/ARSITEKTUR_MODE_EVENT.md` — Model A (tenant bersama, sudah jalan) & Model B (white-label dedicated untuk kontrak serius; langkah 1–2 hari) |
| F3 | README + audit diperbarui | ✅ Struktur repo, daftar migrasi (applied/staged) & cara uji dijalankan |
| F4 | Walk-In diperketat | ✅ 1 kendaraan = 1 karcis, harga otomatis dari tarif; karcis sekali pakai (F/B5) |
| F5 | Invoice PAD | ✅ Sum `pad_share_rp` + nomor otomatis |
| F6 | QR decode jukir | ✅ **Pemindai universal** — BarcodeDetector (cepat, Chrome/Android) + **jsQR** fallback untuk SEMUA browser (Firefox/Safari/desktop), decode kamera → canvas → isi `#scan-ref` / `#fk-karcis` otomatis |
| F7 | **005** | ⏸ tetap staged — jangan terapkan sebelum `git push` terverifikasi live (lihat B2). Perintah apply + rollback sudah ada di docs/KEAMANAN_RLS_AUTH.md |
| F8 | 007 | ⏸ tetap STAGED (referensi rekonstruksi; 4 tabel belum sempat ter-introspect karena connector 502 berkala) |
| F9 | Sisa pekerjaan user | ❶ `git push` (bundle terbaru) ❷ setelah live OK → terapkan 005 ❸ rotasi semua password yang tampil di percakapan |

## G. Follow-up (2026-12-08) — QR SUNGGUHAN & penghapusan masa trial

**Perintah pemilik:** "buat aplikasi ini real — QR masih teks, scanner yang benar-benar membaca QR, QR generator sungguhan — hapus dulu masa trial 7 untuk pekerjaan pengembangan ini" + "tambahkan fitur yang mendukung pengembangan ini."

| # | Item | Hasil |
|---|------|-------|
| G1 | **Masa trial 7 hari DIHAPUS** | ✅ `apps/trial-guard.js` dihapus; referensi `<script>` di `user-app` & `jukir-scanner` dihapus; langkah `cp`/`sed` di workflow APK dihapus. APK & situs tidak lagi dibatasi 7 hari. (Kebutuhan re-aktivasi nanti = keputusan produk terpisah, bukan penghalang pengembangan.) |
| G2 | **QR dinamis user SUNGGUHAN** | ✅ `user-app`: QR asli ISO/IEC 18004 via `qrcode-generator` (MIT, di-vendor lokal `apps/qrcode-generator.js` — tanpa internet). Payload v1: `{"v":1,"app":"siparkir","uid":"USR-001","veh":"R2","exp":<unix>}` berlaku ±45 dtk, berganti tiap 30 dtk. Ketuk QR → tampilan fullscreen (diperbesar untuk dipindai Jukir). Sebelumnya: SVG 8×8 sel palsu (bukan QR). |
| G3 | **Parser QR bersama** | ✅ `apps/qr-dynamic.js` — `SIPARKIR_QR.buildUserPayload()`, `parse()` (validasi `app`, `v`, `exp` — QR kedaluwarsa DITOLAK sebelum menyentuh data), `isTicketCode()` (WK-/EVT-). Dipakai user-app & jukir-scanner; ikut di-bundle workflow APK. |
| G4 | **Scanner jukir SUNGGUHAN** | ✅ Loop kamera → canvas → **jsQR** (`apps/jsqr.js`, Apache-2.0, di-vendor) di semua browser; BarcodeDetector tetap jadi fast-path bila tersedia. QR karcis (`WK-…`/`EVT-…`) → otomatis mengisi kolom No. Karcis (tidak auto-check-in) + scanner berhenti. QR dinamis user → isi `#scan-ref` + check-in, dengan validasi `exp`. |
| G5 | **Karcis Event ber-QR** | ✅ POS Gerbang tercetak dengan QR berisi `EVT-…`; cetak ulang (reprint) ikut ber-QR. **Gerbang IN/OUT kini punya scanner kamera** (tombol 📷 Scan QR Karcis) — scan mengisi `#gate-no`, petugas pilih MASUK/KELUAR. Bug cetak diperbaiki: `printKarcis()` menyalin karcis ke `#print-area` (sebelumnya hanya mencetak area laporan kosong karena `@media print` menyembunyikan sisanya). |
| G6 | **Karcis Walk-In ber-QR** | ✅ Slip `WK-…` dari POS Admin Lahan memuat QR berisi No. Karcis — dipindai Scanner Jukir (Tamu/Lupa HP) mengisi kolom Karcis → alur 1× pakai (008) tetap berlaku. |
| G7 | **Kartu ID Jukir/Pegawai ber-QR** | ✅ Kartu ID A6 (Super Admin & Admin Lahan): Code 39 barcode (lama) **+ QR ID Pegawai** berdampingan — dua-duanya bisa dipindai. |
| G8 | **Fix cetak karcis event** | ✅ lihat G5 (bug `window.print()` kosong). |
| G9 | **Verifikasi round-trip headless** | ✅ Diuji di Node: QR di-generate `qrcode-generator` → di-render ke piksel (8× scale + quiet zone) → di-decode `jsQR` → payload identik untuk (a) payload dinamis user, (b) `WK-…`, (c) `EVT-…` → **3/3 PASS**. Seluruh inline script 5 app lolos `node --check`. HTTP smoke 200 untuk semua app & pustaka. |
| G10 | **Workflow APK** | ✅ `apps/qrcode-generator.js`, `apps/jsqr.js`, `apps/qr-dynamic.js` ikut di-copy ke `build-user/www` & `build-jukir/www` + `sed` path diperbarui; `trial-guard.js` dihapus dari workflow. |

**Belum/ sengaja TIDAK dilakukan:**
- 005 tetap STAGED (jangan terapkan sebelum push terverifikasi live) — lihat B2.
- 007 tetap STAGED — lihat B3/F8.
- Persona hardcoded (`USR-001`/`JK-042`) — tetap, butuh migrasi `auth_uid` (B8).
- Tidak ada perubahan angka bisnis / RLS / data live.

**Cara uji manual (butuh 2 perangkat atau kamera laptop):** buka user-app → QR tampil (ketuk untuk fullscreen) → buka jukir-scanner → 📷 Buka Kamera → arahkan ke QR di layar user-app → toast "QR terbaca: USR-001 (QR dinamis ✓ terverifikasi)" → saldo USR-001 terpotong 1 token. Karcis WK-…: scan → kolom No. Karcis terisi → Check-In Tamu → karcis ditandai terpakai (sekali pakai, 008).
