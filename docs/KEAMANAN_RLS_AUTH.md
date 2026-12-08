# KEAMANAN, LOGIN & RLS — Panduan Produksi

## Apa yang berubah
1. **Login wajib** di semua aplikasi (email + kata sandi, Supabase Auth). Layar login muncul otomatis; aplikasi terkunci sampai masuk.
2. **RLS (Row Level Security)** menggantikan policy demo `allow_all_demo_*`:
   - **Publik hanya baca**: tarif, zona, kapasitas, berita, media hub.
   - **Staf terautentikasi** (read/write): warga, sesi parkir, booking, audit, absensi, GPS, laporan pungli, cuti/izin, perawatan aset.
   - **Manajerial** (baca: staf; tulis: hanya role `admin`/`superadmin`): jukir, payroll, aset, top-up POS, watchlist, CMS, integrasi.
3. **RPC booking** (`siparkir_book_slot`, `siparkir_cancel_booking`, `siparkir_release_expired`) hanya bisa dipanggil `authenticated`.
4. **WebAuthn server-verified** (masalah #6): sidik jari diverifikasi DI SERVER oleh Edge Function `webauthn-attendance` (challenge + attestation/assertion + counter anti-replay). Absensi ditulis server setelah verifikasi — perangkat tidak bisa memalsukan hasil.

## Model role (app_metadata)
`{ "role": "superadmin" | "admin" | "jukir" | "user", "attendant_id": "JK-042" }` — set via Supabase Dashboard → Authentication → Users → Edit user → **Raw App Meta Data**.

## URUTAN DEPLOY YANG AMAN (penting!)
1. `git push` (repo memuat: login gate, edge function, migration 004 selesai diterapkan, workflow release).
2. Tunggu Pages redeploy (~1–2 menit) + Actions build APK selesai.
3. **Buat akun** di Supabase Dashboard → Authentication → Users → **Add user** (centang Auto Confirm). Disarankan:
   | Akun contoh | role (app_metadata) | Catatan |
   |---|---|---|
   | superadmin@dati2.go.id | superadmin | Panel Super Admin |
   | admin@dati2.go.id | admin | Dashboard Admin Lahan |
   | jukir@dati2.go.id | jukir + attendant_id JK-042 | Scanner Jukir + sidik jari |
   | warga@dati2.go.id | user | Aplikasi Warga |
4. **Kunci publik**: jalankan migration `supabase/migrations/005_rls_lockdown.sql` di SQL Editor (atau minta agent yang punya akses connector menjalankannya).
   ⚠ Jangan jalankan 005 SEBELUM langkah 3 — staf akan terkunci (tidak ada akun untuk login) dan aplikasi lama berhenti bekerja.
5. Verifikasi:
   - Buka salah satu aplikasi → layar login tampil.
   - Login sebagai admin → data tampil; login akun warga → Super Admin menolak masuk.
   - `curl` dengan anon key ke `…/rest/v1/siparkir_users` → `[]` (bukan data warga).

## Rollback darurat (bila 005 bermasalah)
```sql
DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT policyname, tablename FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'siparkir_%' LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;
DO $$ DECLARE t text;
BEGIN
  FOREACH t IN ARRAY (SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 'siparkir_%') LOOP
    EXECUTE format('CREATE POLICY allow_all_demo_%s ON public.%I FOR ALL USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;
```

## Absensi Sidik Jari (Jukir, Android)
1. Install APK Jukir terbaru (Releases).
2. Login sebagai akun `jukir` (role jukir + attendant_id).
3. Menu **Profil → Daftarkan Sidik Jari** (sekali per perangkat; terikat hardware fingerprint/face, tidak bisa disalin).
4. **Absen Masuk / Pulang** → sensor sidik jari → diverifikasi SERVER (challenge tersimpan 5 menit, sekali pakai) → absensi tercatat (`note: WEBAUTHN_SERVER`) + audit `ABSEN_WEBAUTHN`.
5. Perangkat tanpa sensor/biometric: tampil error jelas; tidak ada "simulasi sensor" di jalur Android. (Di browser/desktop: absensi tercatat `MODE_BROWSER`.)

## Link APK (debug build terbaru)
Setelah setiap push: **Releases** otomatis terbit di
`https://github.com/akvisomr-eng/SI-PARKIR-DATI-II/releases/latest`
Direct download (tanpa buka GitHub):
- User: `https://github.com/akvisomr-eng/SI-PARKIR-DATI-II/releases/latest/download/SI-PARKIR-User.apk`
- Jukir: `https://github.com/akvisomr-eng/SI-PARKIR-DATI-II/releases/latest/download/SI-PARKIR-Jukir.apk`
Artifact Actions tetap tersedia di run #18+ (`SI-PARKIR-Android-APKs`, masa berlaku 90 hari).
