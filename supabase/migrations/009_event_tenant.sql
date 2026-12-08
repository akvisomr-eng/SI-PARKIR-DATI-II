-- 009_event_tenant.sql — SI PARKIR EVENT MODE (pihak non-Pemda). DITERAPKAN 2026-12-07.
-- Additive: TIDAK mengubah/menghapus tabel maupun policy lama. Aman terhadap skema live & 001–008.
-- Model: multi-tenant dalam satu project (tenant = organizer, diikat auth.uid()).
--   • eventadmin  : membuat & mengelola event miliknya sendiri, jual karcis, buka/tutup gerbang, cetak settlement.
--   • admin/superadmin (Pemda): baca & kelola semua event (pengawasan). Named roles only — bukan akses warga.
--   • anon        : TIDAK ada akses apa pun ke tabel event.
-- Untuk deployment INDEPENDEN penuh (tenant besar / kontrak): lihat docs/ARSITEKTUR_MODE_EVENT.md (Model B white-label: project Supabase terpisah + repo ini).

-- ── Tabel ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.siparkir_events (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_uid       uuid NOT NULL DEFAULT auth.uid(),
  organizer_name      text NOT NULL,
  event_name          text NOT NULL,
  venue               text NOT NULL,
  starts_at           timestamptz NOT NULL,
  ends_at             timestamptz NOT NULL,
  capacity_r2         integer NOT NULL DEFAULT 50,
  capacity_r3         integer NOT NULL DEFAULT 20,
  capacity_r4         integer NOT NULL DEFAULT 20,
  price_r2            integer NOT NULL DEFAULT 2000,
  price_r3            integer NOT NULL DEFAULT 4000,
  price_r4            integer NOT NULL DEFAULT 6000,
  price_sp            integer NOT NULL DEFAULT 0,
  organizer_share_pct integer NOT NULL DEFAULT 70,   -- % omzet milik penyelenggara (sisanya Pemda/ pengelola lahan)
  status              text NOT NULL DEFAULT 'DRAFT', -- DRAFT | AKTIF | SELESAI
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.siparkir_event_tickets (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id       uuid NOT NULL REFERENCES public.siparkir_events(id) ON DELETE CASCADE,
  organizer_uid  uuid NOT NULL DEFAULT auth.uid(),
  ticket_no      text NOT NULL UNIQUE,
  vehicle_type   text NOT NULL,                    -- SP | R2 | R3 | R4
  plate_number   text,
  payment_method text NOT NULL DEFAULT 'TUNAI',
  price_rp       integer NOT NULL,
  status         text NOT NULL DEFAULT 'TERJUAL',  -- TERJUAL -> MASUK -> KELUAR
  in_at          timestamptz,
  out_at         timestamptz,
  sold_by        text NOT NULL DEFAULT 'Event POS',
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.siparkir_event_gate_logs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id     uuid NOT NULL REFERENCES public.siparkir_event_tickets(id) ON DELETE CASCADE,
  event_id      uuid NOT NULL REFERENCES public.siparkir_events(id) ON DELETE CASCADE,
  organizer_uid uuid NOT NULL DEFAULT auth.uid(),
  direction     text NOT NULL,                     -- IN | OUT
  gate_name     text NOT NULL DEFAULT 'Gate-1',
  logged_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_events_organizer      ON public.siparkir_events (organizer_uid, status);
CREATE INDEX IF NOT EXISTS idx_event_tickets_event   ON public.siparkir_event_tickets (event_id, status);
CREATE INDEX IF NOT EXISTS idx_event_tickets_no      ON public.siparkir_event_tickets (ticket_no);
CREATE INDEX IF NOT EXISTS idx_event_logs_event      ON public.siparkir_event_gate_logs (event_id, logged_at);

-- ── RLS: ENABLE + kebijakan (tenant-scoped) ────────────────────
ALTER TABLE public.siparkir_events          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.siparkir_event_tickets   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.siparkir_event_gate_logs ENABLE ROW LEVEL SECURITY;

-- EVENTS: baca = pemilik atau Pemda; tulis = eventadmin pemilik / Pemda
DROP POLICY IF EXISTS ev_read   ON public.siparkir_events;
DROP POLICY IF EXISTS ev_insert ON public.siparkir_events;
DROP POLICY IF EXISTS ev_update ON public.siparkir_events;
DROP POLICY IF EXISTS ev_delete ON public.siparkir_events;
CREATE POLICY ev_read   ON public.siparkir_events FOR SELECT TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));
CREATE POLICY ev_insert ON public.siparkir_events FOR INSERT TO authenticated
  WITH CHECK (public.siparkir_role() IN ('admin','superadmin','eventadmin') AND (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin')));
CREATE POLICY ev_update ON public.siparkir_events FOR UPDATE TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'))
  WITH CHECK (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));
CREATE POLICY ev_delete ON public.siparkir_events FOR DELETE TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));

-- TICKETS: baca & tulis = pemilik event atau Pemda
DROP POLICY IF EXISTS evt_read   ON public.siparkir_event_tickets;
DROP POLICY IF EXISTS evt_insert ON public.siparkir_event_tickets;
DROP POLICY IF EXISTS evt_update ON public.siparkir_event_tickets;
DROP POLICY IF EXISTS evt_delete ON public.siparkir_event_tickets;
CREATE POLICY evt_read   ON public.siparkir_event_tickets FOR SELECT TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));
CREATE POLICY evt_insert ON public.siparkir_event_tickets FOR INSERT TO authenticated
  WITH CHECK (organizer_uid = auth.uid() AND public.siparkir_role() IN ('admin','superadmin','eventadmin'));
CREATE POLICY evt_update ON public.siparkir_event_tickets FOR UPDATE TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'))
  WITH CHECK (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));
CREATE POLICY evt_delete ON public.siparkir_event_tickets FOR DELETE TO authenticated
  USING (public.siparkir_role() IN ('admin','superadmin'));

-- LOGS: baca/tulis = pemilik event atau Pemda; hapus: Pemda saja
DROP POLICY IF EXISTS evl_read   ON public.siparkir_event_gate_logs;
DROP POLICY IF EXISTS evl_insert ON public.siparkir_event_gate_logs;
DROP POLICY IF EXISTS evl_delete ON public.siparkir_event_gate_logs;
CREATE POLICY evl_read   ON public.siparkir_event_gate_logs FOR SELECT TO authenticated
  USING (organizer_uid = auth.uid() OR public.siparkir_role() IN ('admin','superadmin'));
CREATE POLICY evl_insert ON public.siparkir_event_gate_logs FOR INSERT TO authenticated
  WITH CHECK (organizer_uid = auth.uid() AND public.siparkir_role() IN ('admin','superadmin','eventadmin'));
CREATE POLICY evl_delete ON public.siparkir_event_gate_logs FOR DELETE TO authenticated
  USING (public.siparkir_role() IN ('admin','superadmin'));
