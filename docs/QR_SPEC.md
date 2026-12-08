# Spesifikasi QR Dinamis SI PARKIR DATI II (v1)

*Dibuat 2026-12-08 · menggantikan "QR" SVG palsu 8×8 sel yang bukan QR sungguhan.*

Seluruh QR pada ekosistem SI-PARKIR kini **ISO/IEC 18004 asli**, di-generate secara lokal di perangkat (tanpa internet, tanpa server) memakai pustaka MIT `qrcode-generator` (di-vendor di `apps/qrcode-generator.js`), dan di-decode memakai **jsQR** (Apache-2.0, di-vendor di `apps/jsqr.js`) dengan fast-path `BarcodeDetector` bila tersedia.

## 1. Payload QR Dinamis User (dibuat di `user-app`, dibaca `jukir-scanner`)

```json
{"v":1,"app":"siparkir","uid":"USR-001","veh":"R2","exp":1793827200}
```

| Field | Arti |
|---|---|
| `v` | Versi skema payload. Harus `1`. Payload dengan `v` lain **ditolak**. |
| `app` | Harus `"siparkir"` — menolak QR aplikasi lain yang kebetulan berisi JSON. |
| `uid` | ID warga di `siparkir_users.id` (mis. `USR-001`). |
| `veh` | Hint jenis kendaraan (`SP`/`R2`/`R3`/`R4`) — informatif, bukan dasar penagihan (tarif dihitung dari data warga terdaftar). |
| `exp` | Batas kedaluwarsa (**unix detik**). QR dinamis berlaku ±45 detik sejak dibuat. |

Perilaku:
- QR **berganti otomatis tiap 30 detik** di layar warga.
- Ketuk QR → tampilan **fullscreen** (diperbesar) supaya mudah dipindai Jukir.
- Scanner Jukir memvalidasi `exp` **sebelum** menyentuh database: QR kedaluwarsa/asing **ditolak** dengan pesan jelas ("QR KEDALUWARSA — minta warga membuka ulang aplikasi").

## 2. Kode karcis polos (bukan JSON)

Kode berikut **tidak** berbentuk JSON dan diterima apa adanya sebagai "raw code":

| Kode | Dicetak oleh | Dipindai di | Isinya |
|---|---|---|---|
| `WK-…` | POS Admin Lahan (Karcis Walk-In) | Scanner Jukir → kolom **No. Karcis** (otomatis terisi) | No. faktur `siparkir_token_pos.invoice_no` |
| `EVT-…` | POS Gerbang (SI PARKIR EVENT) | Gerbang Event (📷 Scan QR Karcis) → `#gate-no` | `siparkir_event_tickets.ticket_no` |
| `USR-…` / plat nomor | Kartu hybrid / cetakan lama | Scanner Jukir → `#scan-ref` | ID atau plat warga |
| ID Pegawai (mis. `JK-042`) | Kartu ID A6 (Super Admin & Admin Lahan) | Scanner apa pun (Code 39 **+** QR berdampingan) | ID pegawai |

Helper bersama: `apps/qr-dynamic.js` → `window.SIPARKIR_QR`
- `buildUserPayload(uid, veh, ttlSec)` — bangun payload dinamis
- `parse(text)` → `{ ok, kind:'dynamic'|'raw', uid?, code, exp?, reason? }`
- `isTicketCode(text)` → `true` untuk `WK-…` / `EVT-…`

## 3. Alur scan di perangkat

**Scanner Jukir (`jukir-scanner`)**
1. Jukir → 📷 Buka Kamera (kamera belakang, `facingMode: environment`).
2. Loop 250 ms: frame kamera → `BarcodeDetector` (bila tersedia) **atau** canvas → `jsQR`.
3. Hasil decode → `SIPARKIR_QR.parse()` →
   - `WK-…`/`EVT-…` → isi kolom **No. Karcis**, scanner berhenti (tidak auto-check-in).
   - payload dinamis user valid → isi `#scan-ref`, **langsung check-in** (auto-debet token, alur A1 audit).
   - QR kedaluwarsa/asing → toast error, **tidak ada** perubahan data.
   - teks polos lain (USR-/plat) → isi `#scan-ref`, check-in seperti biasa.

**Gerbang Event (`penyelenggara-event`)**
1. Panitia → pane Gerbang → 📷 Scan QR Karcis.
2. Decode → `#gate-no` terisi otomatis → panitia tekan **MASUK** atau **KELUAR** (tidak pernah otomatis — keselamatan).
3. Karcis `EVT-…` yang sudah dipakai ditolak sesuai status (`TERJUAL`→`MASUK`→`KELUAR`).

## 4. Cara menguji (round-trip)

**A. Uji nyata (direkomendasikan)** — dua perangkat/kamera:
1. Buka `user-app` → QR tampil → ketuk untuk fullscreen.
2. Di `jukir-scanner` → 📷 Buka Kamera → arahkan ke layar user-app → toast "QR terbaca: USR-001 (QR dinamis ✓ terverifikasi)" → saldo USR-001 berkurang sesuai tarif.
3. POS Admin Lahan → jual Karcis Walk-In → cetak → scan QR di karcis dengan kamera jukir → kolom Karcis terisi → Check-In Tamu → karcis berstatus terpakai (1×, lihat migrasi 008).
4. POS Gerbang event → jual karcis → scan QR di gerbang → MASUK/KELUAR.

**B. Uji headless (yang dilakukan saat pengembangan, 2026-12-08)** — Node:
- Generate QR via `qrcode-generator` → render piksel (quiet zone 4, scale 8) → decode via `jsQR` → payload identik untuk payload dinamis, `WK-…`, `EVT-…` → **3/3 PASS**.
- Seluruh inline `<script>` 5 aplikasi lolos `node --check`; semua file pustaka & halaman HTTP 200 via `python3 -m http.server`.

**C. Catatan keterbatasan**
- `jsQR` butuh `getUserMedia` (kamera). Di desktop tanpa kamera, gunakan input manual — alur tidak berubah.
- `BarcodeDetector` hanya ada di Chrome/Edge/Android; di Firefox/Safari fallback jsQR otomatis dipakai (tidak ada konfigurasi).
- QR dinamis tidak "ditandatangani" secara kriptografis; kekuatannya adalah `exp` pendek + pengikatan ke `uid` di server. Penandatanganan HMAC = keputusan produk lanjutan (butuh rahasia bersama + migrasi).
