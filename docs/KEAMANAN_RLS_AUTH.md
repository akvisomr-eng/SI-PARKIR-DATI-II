# KEAMANAN, LOGIN & RLS — Panduan Produksi

## Yang disiapkan dalam RLS/Auth (005 masih STAGED)
1. **Login gate** tersedia di semua aplikasi (email + kata sandi via Supabase Auth); setiap aplikasi membatasi role di UI.
2. Migration 005 menyiapkan RLS untuk publik (baca data referensi), operasi, manajerial, Event, dan Akuntansi. Migration **belum diterapkan**; hak akses saat ini tetap ditentukan oleh skema/policy live.
3. RPC booking dirancang untuk akun `authenticated`; sebelum produksi, otorisasi RPC harus mengikat pemilik booking ke identitas akun (kini `p_user_id` masih dapat diberikan dari client).
4. **WebAuthn server-verified** tersedia melalui Edge Function `webauthn-attendance` (challenge + attestation/assertion + counter anti-replay). Absensi ditulis server setelah verifikasi.

## Model role (app_metadata)
`{ "role": "superadmin" | "admin" | "jukir" | "user", "attendant_id": "JK-042" }` — set via Supabase Dashboard → Authentication → Users → Edit user → **Raw App Meta Data**.

## URUTAN DEPLOY YANG AMAN (penting!)

> **Jangan terapkan migration 005 dulu.** Migration ini masih STAGED dan bukan pengganti isolasi data per pengguna. Aplikasi saat ini masih memakai persona warga/jukir hardcoded (`USR-001` / `JK-042`); kebijakan operasional `TO authenticated` karena itu belum mengikat data sesi/reservasi ke pemilik akun. Setiap akun yang berhasil login berpotensi mengakses data operasional lintas pengguna. Sebelum produksi, wajib rancang dan terapkan pemetaan `auth.uid()` ke profil warga/jukir, lalu uji RLS dengan akun dari setiap role.

Langkah aman sebelum lockdown:
1. `git push` kode ke branch yang ditetapkan dan verifikasi deployment (Pages + APK workflow).
2. Pastikan project Supabase berstatus sehat; verifikasi skema/tabel dan akun role aktif melalui dashboard.
3. Selesaikan pemetaan identitas akun ke profil, dan pastikan seluruh query serta RPC mematuhi pemetaan tersebut.
4. Review SQL 005 pada skema live; jalankan hanya setelah uji hak akses lintas-role lulus.
5. Setelah penerapan, uji login, akses terbatas per role, alur karcis Walk-In, dan RPC reservasi sebelum mengumumkan siap produksi.

**Perbaikan yang sudah masuk ke file 005 (belum diterapkan):** RLS di-enable eksplisit untuk semua tabel `siparkir_*`; policy Event tenant dan Akuntansi yang sebelumnya terhapus saat pembersihan policy dibangun kembali; verifikasi karcis Walk-In memakai RPC atomik satu-kali-pakai. Ini memperbaiki celah implementasi migration, tetapi **tidak** menyelesaikan pemetaan warga/jukir ke `auth.uid()`.

Akun contoh untuk uji (pastikan akun tersedia dan role `app_metadata` benar; jangan menaruh kata sandi di repo/chat):

| Akun contoh | role (`app_metadata`) | Catatan |
|---|---|---|
| superadmin@dati2.go.id | superadmin | Panel Super Admin |
| admin@dati2.go.id | admin | Dashboard Admin Lahan |
| jukir@dati2.go.id | jukir + attendant_id JK-042 | Scanner Jukir + sidik jari |
| warga@dati2.go.id | user | Aplikasi Warga |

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
