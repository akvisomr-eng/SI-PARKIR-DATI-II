-- SI-PARKIR DATI II Unified Database Schema
CREATE TABLE IF NOT EXISTS siparkir_tariffs (
  vehicle_type TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  token_cost INTEGER NOT NULL DEFAULT 1,
  rupiah_per_token INTEGER NOT NULL DEFAULT 2000,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS siparkir_users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  plate_number TEXT NOT NULL,
  vehicle_type TEXT NOT NULL DEFAULT 'R2',
  token_balance INTEGER NOT NULL DEFAULT 12,
  subsidy_active BOOLEAN NOT NULL DEFAULT TRUE,
  physical_card_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS siparkir_attendants (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  zone_name TEXT NOT NULL,
  commission_rp INTEGER NOT NULL DEFAULT 0,
  in_geofence BOOLEAN NOT NULL DEFAULT TRUE,
  is_online BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS siparkir_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_code TEXT NOT NULL,
  user_id TEXT,
  user_name TEXT NOT NULL,
  plate_number TEXT NOT NULL,
  vehicle_type TEXT NOT NULL,
  zone_name TEXT NOT NULL,
  attendant_id TEXT NOT NULL,
  media_type TEXT NOT NULL DEFAULT 'QR Dinamis',
  token_cost INTEGER NOT NULL DEFAULT 1,
  pad_share_rp INTEGER NOT NULL DEFAULT 0,
  jukir_share_rp INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  lat DOUBLE PRECISION DEFAULT -6.200000,
  lng DOUBLE PRECISION DEFAULT 106.816666,
  checkin_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checkout_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS siparkir_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_code TEXT NOT NULL,
  zone_name TEXT NOT NULL,
  report_type TEXT NOT NULL,
  description TEXT NOT NULL,
  reporter_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Baru',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS siparkir_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type TEXT NOT NULL,
  message TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
