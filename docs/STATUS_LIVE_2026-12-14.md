# Status SI-PARKIR — Live Check 14 Desember 2026

Pemeriksaan dilakukan setelah PR #1 (`Harden RLS lockdown and one-time Walk-In ticket redemption`) digabung ke `main` pada 14 Desember 2026.

## Deployment aplikasi

- Commit `269de24a3cabb8117618a5c8504952dc95661774` sudah menjadi HEAD `main` saat pemeriksaan.
- Deployment GitHub Pages untuk commit tersebut berstatus sukses.
- Workflow **Build Android APK (User & Jukir)** untuk commit tersebut berstatus sukses.
- Situs utama: <https://akvisomr-eng.github.io/SI-PARKIR-DATI-II/>.

## Supabase

- Project `jchezcgblexrjnsxjxhr`, region `ap-southeast-1`.
- Health check Auth, DB, DB Postgres user, dan REST berstatus `ACTIVE_HEALTHY`; Realtime dilaporkan tidak sehat dan tidak dibutuhkan oleh alur utama saat ini (aplikasi memakai polling).
- Pemeriksaan skema menemukan 34 tabel `siparkir_*`; 34 tabel mengaktifkan RLS.
- **RLS belum aman untuk produksi:** tabel inti `siparkir_users`, `siparkir_sessions`, `siparkir_bookings`, `siparkir_token_pos`, dan `siparkir_attendants` masih memiliki policy demo `allow_all_demo_*` untuk role `public`. Dengan policy tersebut, RLS aktif tetapi data tetap dapat diakses/dimutasi oleh klien anonim.
- Tabel Event mempunyai policy tenant; tabel Akuntansi mempunyai policy admin. Migrasi lockdown 005 belum tercatat diterapkan.
- Skema belum mempunyai kolom `auth_uid` pada profil warga/jukir. Login role saja belum mengisolasi data per pemilik.

## Perubahan Auth yang diterapkan

Agar sesuai model akun yang diterbitkan oleh administrator dan menutup pendaftaran mandiri:

- `disable_signup = true`.
- URL situs Auth diperbarui ke GitHub Pages.
- Redirect yang diizinkan: GitHub Pages dan `http://localhost:3000/**` untuk pengembangan lokal.
- Login email yang ada tetap diaktifkan; nomor telepon tetap nonaktif.

Akun baru harus dibuat/dikelola oleh administrator melalui Supabase Dashboard. Tidak ada kredensial atau data personal akun yang disalin ke dokumen ini.

## Perubahan database sempit yang diterapkan

Migrasi `20261214154927 walkin_atomic_ticket_redeem` telah diterapkan melalui Supabase pada 14 Desember 2026. Migrasi ini hanya menambah/mengganti fungsi `siparkir_redeem_walkin`; tidak mengubah policy tabel atau data transaksi.

- Hanya role `jukir`, `admin`, atau `superadmin` yang dapat menukar karcis.
- Role `jukir` harus mengirim ID yang cocok dengan `app_metadata.attendant_id`.
- Klaim memakai conditional `UPDATE ... WHERE redeemed_at IS NULL`, sehingga hanya satu petugas yang dapat menang pada kondisi balapan.
- Nomor faktur ganda ditolak dengan `DUPLICATE_INVOICE`.
- Hak `EXECUTE` dicabut dari `PUBLIC` dan `anon`; diberikan kepada `authenticated`.
- Verifikasi DB mengonfirmasi function `SECURITY DEFINER`, `search_path=public, pg_temp`, anon tidak memiliki `EXECUTE`, dan role authenticated memilikinya.
- Migrasi lokal tersimpan di `supabase/migrations/010_walkin_atomic_ticket_redeem.sql`. Migration 005 memuat implementasi yang sama untuk deployment berurutan/rekonstruksi.

## Hal yang sengaja belum dilakukan

**Jangan menerapkan `005_rls_lockdown.sql` dulu.** Policy 005 menghapus policy lama; meskipun versi repo sekarang memulihkan policy Event dan Akuntansi, akses operasionalnya masih berdasarkan role authenticated dan bukan ikatan profil ke `auth.uid()`. Sebelum menerapkan lockdown, perlu:

1. Menambah dan mengisi pemetaan `auth_uid` warga/jukir tanpa menebak akun berdasarkan email/nama.
2. Mengganti write sensitif (debit token, top-up, booking, check-in/out, karcis POS) dengan RPC server yang menurunkan identitas dari JWT dan memvalidasi transisi.
3. Menguji role `user`, `jukir`, `admin`, `superadmin`, dan `eventadmin` dengan skenario akses lintas-profil.
4. Menerapkan migration RLS hanya setelah tes negatif lintas-tenant/profile lulus dan ada prosedur rollback.

Realtime belum aktif; gunakan polling sampai status service kembali sehat. Database berstatus sehat tidak mengubah keputusan untuk menahan 005.
