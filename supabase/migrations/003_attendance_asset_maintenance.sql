-- 003: Rekap absensi jukir + log perawatan aset (idempotent) — DITERAPKAN via connector Supabase 2026-12-07
CREATE TABLE IF NOT EXISTS siparkir_attendance (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attendant_id  text NOT NULL,
  attendant_name text,
  work_date     date NOT NULL DEFAULT CURRENT_DATE,
  check_in      text,
  check_out     text,
  status        text NOT NULL DEFAULT 'HADIR' CHECK (status IN ('HADIR','TERLAMBAT','IJIN','SAKIT','CUTI','ALPHA')),
  note          text,
  created_at    timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS attendance_unique_day ON siparkir_attendance (attendant_id, work_date);
CREATE INDEX IF NOT EXISTS attendance_date_idx ON siparkir_attendance (work_date);

CREATE TABLE IF NOT EXISTS siparkir_asset_maintenance (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id    text NOT NULL,
  action_type text NOT NULL CHECK (action_type IN ('PERBAIKAN','KALIBRASI','INSPEKSI','PENGGANTIAN')),
  officer     text,
  cost_rp     integer DEFAULT 0,
  note        text,
  created_at  timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS asset_maint_asset_idx ON siparkir_asset_maintenance (asset_id);

ALTER TABLE siparkir_attendance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_demo_siparkir_attendance" ON siparkir_attendance;
CREATE POLICY "allow_all_demo_siparkir_attendance" ON siparkir_attendance FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE siparkir_asset_maintenance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_demo_siparkir_asset_maintenance" ON siparkir_asset_maintenance;
CREATE POLICY "allow_all_demo_siparkir_asset_maintenance" ON siparkir_asset_maintenance FOR ALL USING (true) WITH CHECK (true);
