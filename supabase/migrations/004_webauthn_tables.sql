-- 004_webauthn_tables.sql — tabel sidik jari (absensi jukir verifikasi SERVER). Additive, aman untuk prod.
CREATE TABLE IF NOT EXISTS siparkir_webauthn_credentials (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attendant_id  text NOT NULL UNIQUE,
  credential_id text NOT NULL UNIQUE,
  public_key    text NOT NULL,
  counter       bigint NOT NULL DEFAULT 0,
  transports    text,
  created_at    timestamptz DEFAULT now()
);
ALTER TABLE siparkir_webauthn_credentials ENABLE ROW LEVEL SECURITY;  -- deny-all; hanya service role (edge function)

CREATE TABLE IF NOT EXISTS siparkir_webauthn_challenges (
  challenge    text PRIMARY KEY,
  attendant_id text NOT NULL,
  kind         text NOT NULL DEFAULT 'auth' CHECK (kind IN ('register','auth')),
  expires_at   timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
  created_at   timestamptz DEFAULT now()
);
ALTER TABLE siparkir_webauthn_challenges ENABLE ROW LEVEL SECURITY;
