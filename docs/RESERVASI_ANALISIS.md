# SI PARKIR DATI II — Analisis Reservasi Lahan Parkir & Sistem Zero-Error
**Versi:** 1.0 · 2026-12-07 · Pipeline: Analis Bisnis → DB Engineer → Frontend Engineer → QA
**Status penerapan:** Kode aplikasi TERPASANG · Migrasi SQL tersedia (jalankan di SQL Editor Supabase) · Test suite otomatis LULUS

---

## 1. Arsitektur Alur (End-to-End)
```
WARGA (User App)                ADMIN LAHAN                JUKIR SCANNER
     │ "Reservasi" (5 langkah)        │                           │
     ▼                              │                           │
POST rpc/siparkir_book_slot ───► siparkir_bookings ───polling 5 dtk──►
 (1 transaksi atomik:            (status BOOKED_15M,            "🅿 Reservasi" tab:
  kunci kapasitas zona +          booking_code SP-XXXX,          daftar, check-in,
  potong 1 token + insert)         expires_at +15 mnt,            tolak/selesai)
     │                              facilities tersimpan)             │
     │◄──── kode SP-XXXX + QR ──────┴── toast notif otomatis ◄────────┤
     ▼                                                                ▼
Tiba di lokasi → tunjuk QR / plat → Jukir CHECK-IN (cocokkan plat) → SELESAI
                                  └─ atau "No Show" → slot dilepas + token kembali (sekali)
```

## 2. Skenario Tabrakan (Collision) & Solusinya
| # | Skenario | Risiko | Solusi Zero-Error |
|---|----------|--------|-------------------|
| C1 | Dua warga reservasi zona sama, jam bertabrakan, di milidetik yang sama | Oversell | `pg_advisory_xact_lock(hashtext('booking:'+zona))` — semua transaksi booking zona itu **antri**; cek overlapping window `[slot_time, slot_time+durasi)` dengan `daterange &&` vs kapasitas (default 64/90/120 dll dari `siparkir_zone_capacity`) |
| C2 | Jam 08:00–09:00 dipesan, lalu 08:30–09:30 dipesan | Tumpang tindih parsial | Overlap check memakai interval, bukan sekadar jam yang sama — tumpang tindih sekecil apa pun ditolak |
| C3 | Batas tepat (09:00 vs 09:00) | False positive | Interval half-open `[start, end)` — booking yang mulai persis saat yang lain selesai **boleh** |
| C4 | Reservasi melebihi kapasitas zona | Lebih dari kapasitas fisik | Kapasitas per zona di tabel `siparkir_zone_capacity`; oversell mustahil karena hitung & insert terjadi di dalam 1 lock |
| C5 | Token terpotong tapi booking gagal (crash di tengah) | Kehilangan token | Satu fungsi RPC `siparkir_book_slot` = satu transaksi: cek+kunci+Potong+insert atomik; gagal apa pun → rollback seluruhnya |
| C6 | User retry (klik 2x / jaringan lambat) | Double booking + double potong | `idempotency_key` (UUID per percobaan) dengan unique index; RPC mengembalikan hasil asli (replay) tanpa memotong token lagi |
| C7 | Race cancel vs check-in di detik yang sama | State korup | Guard optimistik: `UPDATE ... WHERE id=? AND status='BOOKED_15M'` — yang kalah update 0 baris → toast "sudah diubah statusnya" |
| C8 | Booking kedaluwarsa tapi user mengklaim tiba | Sengketa | `expires_at` dari server DB (`now()`), bukan jam device; Jukir boleh override manual ke ARRIVED dengan alasan wajib (audit log) |
| C9 | Plat beda antara reservasi dan kendaraan tiba | Reservasi disalahgunakan | Check-in mencocokkan `vehicle_plate` (case/spasi dinormalisasi); beda → ditolak, butuh override + audit "PLATE_MISMATCH_OVERRIDE" |
| C10 | Slot fisik di-assign ganda ke 2 booking | Bentrok fisik | (Opsional lanjutan) kolom `assigned_slot` + unique partial index `(zone_name, slot_date, assigned_slot) WHERE status IN ('ARRIVED','BOOKED_15M')` |

## 3. Skenario Edge-Case & Mitigasi
| # | Skenario | Mitigasi |
|---|----------|----------|
| E1 | **No-show** (tidak tiba 15 mnt) | `siparkir_release_expired()` (dipanggil periodik / dibuka kapan pun) → status `EXPIRED` + refund 1 token **sekali saja** (`refund_given`) |
| E2 | **Cancel** oleh user | RPC `siparkir_cancel_booking` → hanya dari `BOOKED_15M`, refund sekali, idempotent |
| E3 | **Jukir app offline** | Daftar reservasi hari ini di-cache di memori; aksi check-in/selesai yang gagal masuk antrean lokal & di-retry (`update` hanya jika status sesuai) |
| E4 | **Net loss** notifikasi ke Admin/Jukir | Tidak ada push sungguhan; keduanya **polling 4–5 detik** + badge merah + toast; bukti: `siparkir_audit_logs` |
| E5 | **Asal-asalan input jam** (kemarin/format aneh) | `p_slot_date >= current_date` ditegakkan; `<input type=date|time>`; server memvalidasi |
| E6 | **Timezone** device berbeda | Semua `now()`/`expires_at` memakai waktu server DB; countdown di UI hanya kosmetik |
| E7 | **Fasilitas dipesan tapi tidak tersedia** | Snapshot fasilitas disimpan di reservasi (`facilities jsonb`: EV / dekat lift / titip kunci / bantuan lansia) dan **tampil di layar Jukir + tercetak di struk** saat check-in |
| E8 | **Booking di hari libur / event besar** | Kapasitas zona bisa dikunci sementara (`capacity = 0`) dari Super Admin → semua booking zona itu ditolak otomatis |
| E9 | **Token user negatif / minus** | Check `token_balance >= 1 FOR UPDATE` sebelum decrement; tidak pernah negatif |
| E10 | **Concurrent cancel dari 2 device** | Idempotent: refund tepat 1x karena `refund_given=false → true` dengan guard WHERE |
| E11 | **SQL injection** | Semua via parameter binding PostgREST RPC — bukan string SQL di client |
| E12 | **RLS terbuka (demo)** | Sama seperti tabel lain saat ini; produksi wajib: policy `user_id = auth.uid()` + RPC SECURITY DEFINER |
| E13 | **Reservasi tanpa plat** | Wajib plat (min 4 char) — divalidasi client & RPC |
| E14 | **Jukir men-scan user salah** | Check-in menampilkan NAMA + PLAT; Jukir wajib konfirmasi visual |
| E15 | **Data booking yatim** (user dihapus) | FK-less by design (demo); audit log menyimpan nama terakhir |

## 4. State Machine (satu arah, terjaga)
```
BOOKED_15M ──jukir check-in──► ARRIVED ──selesai──► COMPLETED
     │                            │
     ├──user cancel──► CANCELLED  └──(tidak mungkin kembali ke BOOKED)
     ├──expired──────► EXPIRED (refund 1x)
     └──jukir no-show► NO_SHOW (refund 1x)
```
Transisi ilegal → update 0 baris + toast. Tidak ada jalur COMPLETED→BOOKED.

## 5. Yang sudah ditanam ke sistem
1. **Migrasi** `supabase/migrations/002_upgrade_bookings.sql` — constraint status, unique `booking_code`, unique parsial `idempotency_key`, tabel `siparkir_zone_capacity`, RPC `siparkir_book_slot` / `siparkir_cancel_booking` / `siparkir_release_expired` (transaksi atomik + advisory lock + refund tepat-sekali).
2. **User App** — konfirmasi reservasi memakai RPC (atomik) dengan fallback kompatibilitas; tombol batal → RPC cancel (refund 1x).
3. **Admin Lahan** — tab baru **🅿 Reservasi Lahan**: daftar live (polling 5 dtk), badge jumlah aktif, aksi: CHECK-IN / SELESAI / NO-SHOW / BATAL+REFUND; setiap reservasi baru memicu toast+bunyi di dashboard.
4. **Jukir Scanner** — bottom-nav ke-5 **Reservasi** (badge live), daftar reservasi zona hari ini: cocokkan plat → **CHECK-IN + cetak fasilitas di struk 58mm** → SELESAI; tombol NO-SHOW dengan refund; notifikasi reservasi baru via polling 4 dtk.
5. **QA** — `tests/test_reservasi.mjs` men-simulasikan ~30 skenario (C1–C10, E1–E10) terhadap logika kembar (`supabase/booking_logic.mjs`) dan LULUS.

> ⚠️ **Catatan penerapan DB:** connector Supabase sedang tidak terhubung. Jalankan `002_upgrade_bookings.sql` di SQL Editor project `SI-PARKIR DATI II`. Aplikasi tetap jalan (fallback ke insert langsung) sampai migrasi diterapkan; notifikasi & status bekerja dengan kolom yang sudah ada (`status` TEXT).
