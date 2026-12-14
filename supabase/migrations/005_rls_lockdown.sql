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

-- 1a) Pastikan RLS benar-benar aktif di SEMUA tabel SIPARKIR.
-- Policy tidak memberi perlindungan apa pun bila row-level security belum di-enable.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname LIKE 'siparkir_%'
       AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.relname);
  END LOOP;
END $$;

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

-- 4a) Pulihkan akses terbatas untuk modul Akuntansi/SDM yang dibuat migrasi 006.
-- Blok pembersihan policy di atas menghapus policy lama pada tabel-tabel ini.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'siparkir_coa','siparkir_journal','siparkir_journal_lines','siparkir_staff',
    'siparkir_treasury_log','siparkir_baznas_disbursements','siparkir_research'
  ] LOOP
    EXECUTE format('CREATE POLICY admin_read_%s ON public.%I FOR SELECT TO authenticated USING (public.siparkir_role() IN (''admin'',''superadmin''))', t, t);
    EXECUTE format('CREATE POLICY admin_write_%s ON public.%I FOR INSERT TO authenticated WITH CHECK (public.siparkir_role() IN (''admin'',''superadmin''))', t, t);
    EXECUTE format('CREATE POLICY admin_update_%s ON public.%I FOR UPDATE TO authenticated USING (public.siparkir_role() IN (''admin'',''superadmin'')) WITH CHECK (public.siparkir_role() IN (''admin'',''superadmin''))', t, t);
    EXECUTE format('CREATE POLICY admin_delete_%s ON public.%I FOR DELETE TO authenticated USING (public.siparkir_role() IN (''admin'',''superadmin''))', t, t);
  END LOOP;
END $$;

-- 4b) Pulihkan kebijakan tenant event dari migrasi 009 setelah policy demo dibersihkan.
CREATE POLICY ev_read ON public.siparkir_events FOR SELECT TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));
CREATE POLICY ev_insert ON public.siparkir_events FOR INSERT TO authenticated
  WITH CHECK (public.siparkir_role() IN ('admin','superadmin','eventadmin') AND (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin')));
CREATE POLICY ev_update ON public.siparkir_events FOR UPDATE TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'))
  WITH CHECK (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));
CREATE POLICY ev_delete ON public.siparkir_events FOR DELETE TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));

CREATE POLICY evt_read ON public.siparkir_event_tickets FOR SELECT TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));
CREATE POLICY evt_insert ON public.siparkir_event_tickets FOR INSERT TO authenticated
  WITH CHECK (organizer_uid = auth.uid() AND public.siparkir_role() IN ('admin','superadmin','eventadmin'));
CREATE POLICY evt_update ON public.siparkir_event_tickets FOR UPDATE TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'))
  WITH CHECK (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));
CREATE POLICY evt_delete ON public.siparkir_event_tickets FOR DELETE TO authenticated
  USING (public.siparkir_role() IN ('admin','superadmin'));

CREATE POLICY evl_read ON public.siparkir_event_gate_logs FOR SELECT TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));
CREATE POLICY evl_insert ON public.siparkir_event_gate_logs FOR INSERT TO authenticated
  WITH CHECK (organizer_uid = auth.uid() AND public.siparkir_role() IN ('admin','superadmin','eventadmin'));
CREATE POLICY evl_delete ON public.siparkir_event_gate_logs FOR DELETE TO authenticated
  USING (public.siparkir_role() IN ('admin','superadmin'));

-- 4c) Penukaran karcis Walk-In atomik: jukir tidak diberi UPDATE umum atas tabel POS.
CREATE OR REPLACE FUNCTION public.siparkir_redeem_walkin(p_invoice_no text, p_redeemed_by text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_ticket public.siparkir_token_pos%ROWTYPE;
  v_count integer;
BEGIN
  IF public.siparkir_role() NOT IN ('jukir','admin','superadmin') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN');
  END IF;
  IF public.siparkir_role() = 'jukir'
     AND coalesce(nullif(trim(p_redeemed_by), ''), '')
         <> coalesce(auth.jwt() -> 'app_metadata' ->> 'attendant_id', '') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN_ATTENDANT');
  END IF;
  IF nullif(trim(p_invoice_no), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_INVOICE');
  END IF;

  SELECT count(*) INTO v_count
    FROM public.siparkir_token_pos
   WHERE invoice_no = trim(p_invoice_no)
     AND user_id = 'WALK-IN';
  IF v_count = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  ELSIF v_count > 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'DUPLICATE_INVOICE');
  END IF;

  UPDATE public.siparkir_token_pos
     SET redeemed_at = now(),
         redeemed_by = coalesce(nullif(trim(p_redeemed_by), ''), 'UNKNOWN')
   WHERE invoice_no = trim(p_invoice_no)
     AND user_id = 'WALK-IN'
     AND redeemed_at IS NULL
   RETURNING * INTO v_ticket;

  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'invoice_no', v_ticket.invoice_no,
      'token_qty', v_ticket.token_qty, 'total_rp', v_ticket.total_rp,
      'redeemed_at', v_ticket.redeemed_at, 'redeemed_by', v_ticket.redeemed_by);
  END IF;

  SELECT * INTO v_ticket FROM public.siparkir_token_pos
   WHERE invoice_no = trim(p_invoice_no) AND user_id = 'WALK-IN'
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  END IF;
  RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_REDEEMED',
    'redeemed_at', v_ticket.redeemed_at, 'redeemed_by', v_ticket.redeemed_by);
END $$;
REVOKE ALL ON FUNCTION public.siparkir_redeem_walkin(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.siparkir_redeem_walkin(text, text) TO authenticated;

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
