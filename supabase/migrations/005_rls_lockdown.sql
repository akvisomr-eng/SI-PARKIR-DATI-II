-- 005_rls_lockdown.sql — KUNCI PUBLIK (UU PDP). ⚠ Jalankan HANYA setelah (1) aplikasi versi baru ter-deploy,
-- (2) akun Supabase Auth + role app_metadata dibuat (lihat docs/KEAMANAN_RLS_AUTH.md).
-- Urutan: push aplikasi → buat akun → jalankan file ini → verifikasi login & data.

-- Sebelum 005: semua tabel memakai policy demo "allow_all_demo_*" (ANYONE bisa baca/tulis).
-- Sesudah 005: anon HANYA bisa membaca referensi publik (tarif, zona, kapasitas, berita); sisanya butuh login.
-- Aman diterapkan SETELAH semua aplikasi memakai SIPARKIR_DB.requireAuth() + akun Supabase Auth dibuat.

-- 0) Hapus semua policy demo lama
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname, tablename FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'siparkir_%' LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- 1) Helper role dari JWT app_metadata
CREATE OR REPLACE FUNCTION public.siparkir_role() RETURNS text
LANGUAGE sql STABLE AS $$ SELECT coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') $$;

-- 2) Tier PUBLIK: baca-saja data referensi (non-pribadi)
CREATE POLICY pub_read_tariffs       ON public.siparkir_tariffs       FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY pub_read_zones         ON public.siparkir_zones         FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY pub_read_zcapacity     ON public.siparkir_zone_capacity FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY pub_read_news          ON public.siparkir_news          FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY pub_read_media         ON public.siparkir_media_hub     FOR SELECT TO anon, authenticated USING (true);

-- 3) Tier OPERASIONAL: semua staf terautentikasi (baca/tulis)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'siparkir_users','siparkir_sessions','siparkir_bookings','siparkir_audit_logs',
    'siparkir_attendance','siparkir_vehicle_locations','siparkir_circular_logs',
    'siparkir_reports','siparkir_hrd_leaves','siparkir_asset_maintenance'
  ] LOOP
    EXECUTE format('CREATE POLICY auth_all_%s ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

-- 4) Tier MANAJERIAL: baca untuk staf, tulis hanya admin/superadmin
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'siparkir_attendants','siparkir_payroll','siparkir_assets','siparkir_token_pos',
    'siparkir_watchlist','siparkir_cms_config','siparkir_integrations'
  ] LOOP
    EXECUTE format('CREATE POLICY staff_read_%s      ON public.%I FOR SELECT TO authenticated USING (true)', t, t);
    EXECUTE format('CREATE POLICY admin_write_%s     ON public.%I FOR INSERT TO authenticated WITH CHECK (public.siparkir_role() IN (''admin'',''superadmin''))', t, t);
    EXECUTE format('CREATE POLICY admin_update_%s    ON public.%I FOR UPDATE TO authenticated USING (public.siparkir_role() IN (''admin'',''superadmin'')) WITH CHECK (public.siparkir_role() IN (''admin'',''superadmin''))', t, t);
    EXECUTE format('CREATE POLICY admin_delete_%s    ON public.%I FOR DELETE TO authenticated USING (public.siparkir_role() IN (''admin'',''superadmin''))', t, t);
  END LOOP;
END $$;

-- 5) RPC booking: cabut eksekusi publik, hanya authenticated (RPC security definer tetap jalan)
REVOKE ALL ON FUNCTION public.siparkir_book_slot(text, text, text, text, date, time, integer, jsonb, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.siparkir_cancel_booking(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.siparkir_release_expired() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.siparkir_book_slot(text, text, text, text, date, time, integer, jsonb, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.siparkir_cancel_booking(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.siparkir_release_expired() TO authenticated;

-- 7) Bersihkan challenge kedaluwarsa (boleh dipanggil dari pg_cron bila tersedia)
CREATE OR REPLACE FUNCTION public.siparkir_purge_webauthn_challenges() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE n integer;
BEGIN
  DELETE FROM public.siparkir_webauthn_challenges WHERE expires_at < now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.siparkir_purge_webauthn_challenges() FROM PUBLIC, anon;
