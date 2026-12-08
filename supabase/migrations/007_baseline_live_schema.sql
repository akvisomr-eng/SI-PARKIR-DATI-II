-- 007_baseline_live_schema.sql — STAGED, DO NOT APPLY WITHOUT REVIEW.
-- Tujuan: merekonsiliasi skema LIVE (yang dibuat manual di Dashboard) dengan repo,
-- supaya database bisa direkonstruksi dari migrations saja. Semua CREATE TABLE IF NOT EXISTS
-- bersifat no-op di project live jchezcgblexrjnsxjxhr.
-- Di-introspeksi langsung dari information_schema project live pada 2026-12-07.
-- ⚠ BELUM TER-INTROSPECT (connector Supabase intermittent 502 saat introspeksi):
--   siparkir_media_hub, siparkir_vehicle_locations, siparkir_watchlist, siparkir_integrations
--   → isi dari Dashboard → Database → Tables (atau rerun query introspeksi di docs/AUDIT_SISTEM_2026-12-07.md)
-- PK/FK/constraint disengaja tidak diikutkan agar aman sebagai no-op; indeks kritis disediakan sbg blok opsional.

-- ── siparkir_zones ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.siparkir_zones (
  id            text PRIMARY KEY,
  zone_name     text NOT NULL,
  district      text NOT NULL DEFAULT 'Kecamatan Kota',
  capacity_r2   integer NOT NULL DEFAULT 30,
  capacity_r3   integer NOT NULL DEFAULT 10,
  capacity_r4   integer NOT NULL DEFAULT 15,
  status        text NOT NULL DEFAULT 'AKTIF',
  updated_at    timestamptz NOT NULL DEFAULT now(),
  token_quota   integer NOT NULL DEFAULT 500
);

-- ── siparkir_news ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.siparkir_news (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title           text NOT NULL,
  category        text NOT NULL DEFAULT 'Info Kota',
  content         text NOT NULL,
  author_id       text NOT NULL DEFAULT 'USR-001',
  author_name     text NOT NULL DEFAULT 'Budi Santoso',
  image_data      text,
  ai_ethics_score integer NOT NULL DEFAULT 95,
  ai_note         text NOT NULL DEFAULT 'Bahasa sopan, faktual, bebas SARA & hoaks',
  editor_status   text NOT NULL DEFAULT 'MENUNGGU_EDITOR',
  reward_tokens   integer NOT NULL DEFAULT 5,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ── siparkir_token_pos (user_id NOT NULL → sentinel 'WALK-IN') ─
CREATE TABLE IF NOT EXISTS public.siparkir_token_pos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no     text NOT NULL,
  zone_id        text NOT NULL,
  user_id        text NOT NULL,           -- warga: 'USR-xxx' · karcis loket tanpa aplikasi: 'WALK-IN'
  user_name      text NOT NULL,
  token_qty      integer NOT NULL,
  total_rp       integer NOT NULL,
  payment_method text NOT NULL DEFAULT 'TUNAI',
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_siparkir_token_pos_invoice ON public.siparkir_token_pos (invoice_no);
CREATE INDEX IF NOT EXISTS idx_siparkir_token_pos_created ON public.siparkir_token_pos (created_at DESC);

-- ── siparkir_assets ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.siparkir_assets (
  id          text PRIMARY KEY,
  asset_name  text NOT NULL,
  category    text NOT NULL,
  zone_name   text NOT NULL,
  qty         integer NOT NULL DEFAULT 1,
  condition   text NOT NULL DEFAULT 'BAIK',
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ── siparkir_bookings ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.siparkir_bookings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         text NOT NULL,
  zone_name       text NOT NULL,
  vehicle_type    text NOT NULL,
  status          text NOT NULL DEFAULT 'BOOKED_15M',
  created_at      timestamptz NOT NULL DEFAULT now(),
  booking_code    text,
  vehicle_plate   text,
  slot_date       date,
  slot_time       time,
  duration_min    integer DEFAULT 60,
  facilities      jsonb DEFAULT '[]'::jsonb,
  idempotency_key uuid,
  refund_given    boolean DEFAULT false,
  expires_at      timestamptz,
  updated_at      timestamptz DEFAULT now()
);

-- ── siparkir_circular_logs ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.siparkir_circular_logs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      text NOT NULL,
  feature_type text NOT NULL,
  description  text NOT NULL,
  token_delta  integer NOT NULL DEFAULT 0,
  poin_delta   integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- ── siparkir_cms_config ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.siparkir_cms_config (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_app  text NOT NULL,
  section_key text NOT NULL,
  title       text NOT NULL,
  content     text NOT NULL,
  is_active   boolean NOT NULL DEFAULT true,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ── siparkir_hrd_leaves ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.siparkir_hrd_leaves (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attendant_id   text NOT NULL,
  attendant_name text NOT NULL,
  leave_type     text NOT NULL DEFAULT 'CUTI',
  leave_date     text NOT NULL,
  reason         text NOT NULL,
  status         text NOT NULL DEFAULT 'PENDING',
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ── siparkir_payroll ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.siparkir_payroll (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period           text NOT NULL,
  attendant_id     text NOT NULL,
  attendant_name   text NOT NULL,
  base_salary_rp   integer NOT NULL DEFAULT 1500000,
  commission_rp    integer NOT NULL DEFAULT 0,
  bpjs_deduction_rp integer NOT NULL DEFAULT 75000,
  net_pay_rp       integer NOT NULL DEFAULT 1425000,
  status           text NOT NULL DEFAULT 'MENUNGGU',
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- ── Karcis sekali pakai: DIPINDAH ke 008_token_pos_redeemed.sql (SUDAH diterapkan 2026-12-07) ──

-- ── TODO introspeksi (isi sebelum dianggap lengkap) ─────────────
-- siparkir_media_hub, siparkir_vehicle_locations, siparkir_watchlist, siparkir_integrations
-- Query: SELECT table_name, column_name, ordinal_position, data_type, is_nullable, column_default
--        FROM information_schema.columns WHERE table_schema='public' AND table_name='<NAMA_TABEL>' ORDER BY ordinal_position;
