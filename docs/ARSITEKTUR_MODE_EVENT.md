# ARSITEKTUR — SI PARKIR Mode Event (Kegunaan Pihak Non-Pemda)

**Pertanyaan:** bisakah SI PARKIR dijalankan bukan oleh Pemda — mis. bazar/konser/event swasta, untuk sesi tertentu?
**Jawaban: YA.** Dokumen ini mendefinisikan dua model implementasi, dan salah satunya **sudah dibangun & sudah berfungsi** (Model A).

---

## 0. Ringkasan eksekutif

| Model | Untuk siapa | Data | Isolasi | Status |
|---|---|---|---|---|
| **A. SI PARKIR EVENT (tenant bersama)** | Panitia bazar/konser/olahraga/pasar rakyat — skala kecil–menengah, kontrak singkat | Tabel `siparkir_events*` di project Pemda, **scoped per penyelenggara via RLS** | Logis (RLS per `auth.uid()`), bukan fisik | ✅ Dibangun & aktif (migrasi **009**, app **penyelenggara-event**, akun `event@dati2.go.id`) |
| **B. SI PARKIR White-Label (dedicated)** | Organisasi besar / pengelola parkir swasta / operator venue — skala tetap, multi-tahun | Project Supabase & deployment **milik tenant**, nol data Pemda | Fisik (project terpisah) | 📐 Langkah implementasi di §6 — 1–2 hari kerja |

Yang **tidak berubah**: aplikasi warga/jukir/admin/super-admin Pemda tetap seperti semula — tidak dihapus, tidak diubah perilakunya.

---

## 1. Kebutuhan fungsional (Mode A)

Penyelenggara perlu, tanpa melibatkan sistem inti Pemda:
1. Membuat event (nama, venue, jadwal, tarif per jenis kendaraan, kuota, porsi bagi hasil).
2. Menjual **karcis event** di gerbang/loket (tunai/QRIS/debit/e-wallet) dengan harga sesuai jenis kendaraan.
3. Mencatat **masuk/keluar** per kendaraan by no. karcis (sekali masuk, sekali keluar).
4. Melihat kapasitas tersisa real-time; menolak penjualan saat penuh.
5. Rekonsiliasi: karcis terjual vs omzet vs masuk/keluar; **settlement** dua pihak (porsi penyelenggara vs Pemda/pemilik lahan).
6. Export CSV & cetak A4 settlement untuk ditandatangani.

## 2. Aktor & peran

| Aktor | Peran Auth | Hak |
|---|---|---|
| Pemda (Super Admin / Admin Lahan) | `superadmin`, `admin` | Pengawasan: lihat & kelola **semua** event (RLS: `siparkir_role() IN ('admin','superadmin')`) |
| Penyelenggara Event | `eventadmin` | Buat/kelola event **miliknya**, jual karcis, gerbang, settlement-nya sendiri |
| Petugas gerbang / kasir | (memakai akun eventadmin event ybs., atau akun admin Pemda bila ditugaskan) | Operasional POS & gerbang |
| Warga/pengendara umum | tidak perlu akun | Beli & pakai karcis |

## 3. Model data (migrasi 009 — SUDAH diterapkan, additive)

```
siparkir_events            (id PK, organizer_uid uuid default auth.uid(),
                            organizer_name, event_name, venue, starts_at, ends_at,
                            capacity_r2/r3/r4, price_r2/r3/r4/sp,
                            organizer_share_pct (default 70), status DRAFT|AKTIF|SELESAI,
                            created_at)
siparkir_event_tickets     (id PK, event_id FK→events ON DELETE CASCADE,
                            organizer_uid uuid default auth.uid(),
                            ticket_no UNIQUE ('EVT-XXXXXX-NN'),
                            vehicle_type SP|R2|R3|R4, plate_number?,
                            payment_method, price_rp,
                            status TERJUAL→MASUK→KELUAR, in_at?, out_at?,
                            sold_by default 'Event POS', created_at)
siparkir_event_gate_logs   (id PK, ticket_id FK, event_id FK, organizer_uid uuid default auth.uid(),
                            direction IN|OUT, gate_name default 'Gate-1', logged_at)
```

**Kenapa tenant-scoped, bukan tabel per event:** biaya operasional ~0, kueri seragam, dan RLS menegakkan isolasi — penyelenggara A **tidak dapat** membaca karcis/log milik penyelenggara B, apa pun aplikasinya.

**Kebijakan RLS (ringkasan; detail: `supabase/migrations/009_event_tenant.sql`):**
- `siparkir_events`: SELECT = pemilik atau Pemda · INSERT = peran eventadmin/admin/superadmin & baris miliknya · UPDATE/DELETE = pemilik atau Pemda.
- `siparkir_event_tickets`: SELECT/INSERT/UPDATE = pemilik (atau Pemda) · DELETE = Pemda saja.
- `siparkir_event_gate_logs`: SELECT/INSERT = pemilik · DELETE = Pemda.
- `anon`: **tidak ada akses apa pun.**
- Migrasi **005** (staged) bila diterapkan nanti, sudah menyertakan ulang blok kebijakan untuk tabel event agar konsisten pasca-lockdown.

## 4. Alur kerja end-to-end (Model A)

```
Persiapan        Operasional                          Penutupan
─────────────    ───────────────────────────────      ─────────────
1. Super Admin   3. Kasir buka POS Gerbang:           6. Panitia klik
   terbitkan        pilih event AKTIF → pilih jenis      SELESAI di Kelola Event
   akun           → harga & sisa kuota tampil →        7. Settlement:
   eventadmin       JUAL → karcis EVT-… tercetak         Laporan & Settlement →
2. Penyelenggara   (kuota berkurang otomatis; penuh     filter tanggal → CSV /
   buat event di     → penjualan ditolak)               Cetak A4 (2 tanda tangan)
   Kelola Event  →   4. Kendaraan di gerbang: ketik/     → jurnal akuntansi oleh
   status AKTIF       scan no. karcis → MASUK            Pemda (di luar app)
                   5. Keluar: no. karcis → KELUAR
                   (1 karcis = 1 masuk + 1 keluar)
```

Integrasi dengan sistem Pemda (opsional, oleh Super Admin): settlement dapat dibukukan ke modul **Akuntansi RKUD** (jurnal penerimaan kas/reklasifikasi porsi Pemda). Tidak otomatis — by design, agar penyelenggara tidak bisa menulis jurnal.

## 5. Struktur repo — yang baru vs yang lama

```
apps/
  penyelenggara-event/index.html   ← BARU (Portal Penyelenggara; login eventadmin/admin/superadmin)
  user-app/  jukir-scanner/  admin-lahan/  superadmin-pemda/   ← LAMA, tidak dihapus
docs/ARSITEKTUR_MODE_EVENT.md      ← BARU
supabase/migrations/
  009_event_tenant.sql             ← BARU (sudah diterapkan 2026-12-07)
  005_rls_lockdown.sql             ← staged (belum)
```

App ini **tidak** memakai pembatas percobaan apa pun (`trial-guard.js` sudah dihapus 2026-12-08 atas perintah pemilik untuk pekerjaan pengembangan) dan **tidak** menyentuh data tarif/warga/sesi Pemda.

## 6. Model B — White-Label independen (untuk kontrak serius / non-Pemda penuh)

Walaupun Model A sudah independen secara logis, ada pelanggan yang menuntut isolasi fisik & branding sendiri (operator venue, ritel, sport center). Langkah persis:

1. **Clone repo** ke organisasi GitHub tenant: `git clone https://github.com/<tenant>/...` (atau fork internal).
2. **Buat project Supabase tenant** → ambil URL + `anon` key.
3. **Jalankan migrasi** berurutan di SQL Editor tenant: `001_create_siparkir_schema.sql` → `003` → `004` → `007_baseline_live_schema.sql` (opsional, rekonstruksi) → `008_token_pos_redeemed.sql` → `009_event_tenant.sql` → `005_rls_lockdown.sql` (setelah akun dibuat).
4. **Ganti 2 konstanta** di `apps/supabase-client.js`: `SUPABASE_URL`, `SUPABASE_ANON_KEY` → milik tenant. (Jangan commit key tenant ke repo publik.)
5. **Ganti branding**: `assets/logo-3d.png`, teks "SI PARKIR" → nama tenant; email domain support; `index.html` root bila perlu.
6. **Buat akun** tenant: superadmin/eventadmin milik mereka (pola sama seperti provisioning di docs/KEAMANAN_RLS_AUTH.md).
7. **Deploy**: GitHub Pages (gratis) atau Nginx/Apache on-premise; APK: workflow `.github/workflows/build-apk.yml` tenant (ganti `applicationId` bila dagang di Play Store).
8. **SLA & support**: tenant mengelola env sendiri; Pemda Dati II tidak punya akses (dan sebaliknya) bila dikontrak penuh — negosiasi bisnis, bukan teknis.

Biaya operasional tipikal: Supabase Free/Pro + GitHub + domain ≈ Rp 0–300 ribu/bulan (volume kecil) hingga paket dedicated lebih besar.

## 7. Keamanan & kepatuhan

- Semua endpoint event **di belakang Auth**; RLS aktif di 3 tabel; uji round-trip DML lulus; data uji sudah dibersihkan.
- `eventadmin` tidak bisa membaca event penyelenggara lain (RLS by `auth.uid()`) — dibuktikan dari definisi policy.
- Karcis single-use untuk arah IN dan OUT; reuse ditolak eksplisit di UI + tidak menyentuh data warga.
- Audit: setiap jual/masuk/keluar menulis `siparkir_audit_logs` (via `SIPARKIR_DB.addAudit`).
- Privasi: karcis tanpa plat = valid; plat bersifat opsional (minimalkan data pribadi, selaras UU PDP). Tidak ada data warga Pemda yang dipakai/duplikat.
- **Sertifikasi produksi** tetap butuh: review kontrak, backup terjadwal project tenant (Model B), WAF/rate-limit di gateway, dan uji beban gerbang (kasir & ponsel jukir saat puncak event).

## 8. Kinerja & operasional lapangan

- Polling kapasitas/daftar setiap 5 dtk; untuk puncak >1.000 kendaraan disarankan Realtime (Supabase) atau caché 10 dtk.
- Koneksi putus di gerbang: pakai HP hotspot/cadangan; karcis tercetak tetap valid diverifikasi setelah online (log tersimpan lokal? — TIDAK di v1: butuh koneksi. **Roadmap: Mode Offline PWA** — outbox di localStorage + sinkron saat online).
- Printer: thermal 58/80mm via dialog cetak (sama seperti jukir-scanner); EDC/POS gratis kompatibel (cetak via ESC/POS lewat driver OS).

## 9. Roadmap disarankan

| Fase | Isi | Usaha |
|---|---|---|
| v1 (sekarang) | Event CRUD, POS gerbang, IN/OUT, settlement CSV/A4, tenant RLS | ✅ |
| v1.1 | Mode Offline PWA di gerbang; QRIS dinamis (Midtrans/Xendit sandbox→prod) | 3–5 hri |
| v1.2 | Multi-gate per event + laporan per gerbang; TV kapasitas (display board) | 2–3 hri |
| v2 | Settlement otomatis ke Akuntansi RKUD (jurnal penerimaan porsi Pemda); WA notif ke penyelenggara | 2–3 hri |
| v3 (Model B) | Paket white-label + lisensi; app terpisah "SI PARKIR EVENT Pro" | kontrak |

## 10. FAQ

**Q: Event malam hari konser — bisa offline kalau sinyal jelek?** v1 butuh koneksi; v1.1 PWA offline di roadmap. Sementara: hotspot cadangan wajib di SOP.
**Q: Penyelenggara nakal mengubah tarif?** Tarif tersimpan per event & bisa diaudit; Pemda (admin/superadmin) bisa lihat & kunci event SELESAI; log audit menyimpan jejak.
**Q: Bagaimana kalau event di lahan milik swasta penuh?** Tetap pakai Mode A/B; "Porsi Pemda" bisa diset 0% — settlement tetap tercatat sebagai dokumen resmi.
**Q: Bisakah untuk banyak event bersamaan (festival 3 hari, 2 stage)?** Ya — setiap event terpisah; POS & gerbang memilih event aktif; laporan bisa per event atau digabung.
**Q: Apakah data warga Pemda bocor ke penyelenggara?** Tidak — app event tidak punya menu/query ke tabel warga/sesi Pemda; RLS menolak akses lintas-tenant untuk peran eventadmin.

## 11. Yang belum (jujur)

- QR dinamis per karcis (v1 = ketik/scan teks 1-dimensi; kompatibel dengan scanner USB/HID & keyboard HP).
- Verifikasi ganda karcis (tanda air/QR ke kamera ponsel) — v1.2.
- Auto-jurnal settlement ke Akuntansi RKUD — menunggu keputusan akuntansi (akun revenue mana, PPN?) — lihat juga catatan auto-post di `docs/AUDIT_SISTEM_2026-12-07.md`.
- **Migrasi 005 RLS lockdown tetap BELUM diterapkan** — sengaja ditahan sampai situs live terverifikasi pasca-push (lihat audit doc §B2), karena menerapkan sebelum deploy akan memutus akses warga/staf ke versi live yang masih lama.
