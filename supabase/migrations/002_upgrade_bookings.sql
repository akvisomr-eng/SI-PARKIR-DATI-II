-- SI PARKIR DATI II — 002: Reservasi lahan zero-error (idempotent; aman dijalankan berulang)
-- Terapkan via SQL Editor Supabase (project jchezcgblexrjnsxjxhr).

-- 1. Perkuat siparkir_bookings
ALTER TABLE siparkir_bookings
  ADD COLUMN IF NOT EXISTS booking_code  text,
  ADD COLUMN IF NOT EXISTS vehicle_plate text,
  ADD COLUMN IF NOT EXISTS slot_date     date,
  ADD COLUMN IF NOT EXISTS slot_time     time,
  ADD COLUMN IF NOT EXISTS duration_min  integer DEFAULT 60,
  ADD COLUMN IF NOT EXISTS facilities    jsonb   DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS idempotency_key uuid,
  ADD COLUMN IF NOT EXISTS refund_given  boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS expires_at    timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at    timestamptz DEFAULT now();

UPDATE siparkir_bookings
   SET booking_code = 'SP-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6))
 WHERE booking_code IS NULL;

ALTER TABLE siparkir_bookings
  DROP CONSTRAINT IF EXISTS bookings_status_chk,
  ADD CONSTRAINT bookings_status_chk CHECK (status IN ('BOOKED_15M','ARRIVED','COMPLETED','NO_SHOW','CANCELLED','EXPIRED'));

CREATE UNIQUE INDEX IF NOT EXISTS bookings_code_uniq ON siparkir_bookings (booking_code);
CREATE UNIQUE INDEX IF NOT EXISTS bookings_idem_uniq ON siparkir_bookings (idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS bookings_zone_slot_idx ON siparkir_bookings (zone_name, slot_date, status);
CREATE INDEX IF NOT EXISTS bookings_status_exp_idx ON siparkir_bookings (status, expires_at);

-- 2. Kapasitas fisik per zona (dapat dikunci ke 0 saat event besar / hari libur)
CREATE TABLE IF NOT EXISTS siparkir_zone_capacity (
  zone_name  text PRIMARY KEY,
  capacity   integer NOT NULL DEFAULT 10 CHECK (capacity >= 0),
  updated_at timestamptz DEFAULT now()
);
INSERT INTO siparkir_zone_capacity (zone_name, capacity) VALUES
  ('Zona A — Alun-Alun Kota', 64),
  ('Zona B — Mall Dati II',   120),
  ('Zona C — RSUD Dati II',   80),
  ('Zona D — Pasar Pagi Kota', 90),
  ('Zona E — Terminal / Stasiun', 150),
  ('Zona F — Wisata Taman Kota', 60)
ON CONFLICT (zone_name) DO NOTHING;

-- 3. RPC: booking atomik (satu transaksi: lock zona → cek kapasitas & window → cek & potong token → insert)
CREATE OR REPLACE FUNCTION siparkir_book_slot(
  p_user_id       text,
  p_zone_name     text,
  p_vehicle_type  text,
  p_plate         text,
  p_slot_date     date,
  p_slot_time     time,
  p_duration_min  integer,
  p_facilities    jsonb,
  p_idempotency   uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_cap    integer;
  v_used   integer;
  v_bal    integer;
  v_code   text;
  v_exist  siparkir_bookings%ROWTYPE;
  v_now    timestamptz := now();
  v_exp    timestamptz;
BEGIN
  IF p_slot_date < current_date THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PAST_DATE', 'message', 'Tanggal reservasi tidak boleh di masa lalu');
  END IF;
  IF char_length(trim(p_plate)) < 4 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_PLATE', 'message', 'Plat nomor minimal 4 karakter');
  END IF;

  -- Idempotency: retry jaringan mengembalikan hasil asli, token TIDAK dipotong dua kali
  SELECT * INTO v_exist FROM siparkir_bookings WHERE idempotency_key = p_idempotency;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'replay', true, 'booking_code', v_exist.booking_code,
                              'status', v_exist.status, 'expires_at', v_exist.expires_at);
  END IF;

  -- Kunci zona (semua booking zona ini terserialisasi → mustahil oversell)
  PERFORM pg_advisory_xact_lock(hashtext('booking:' || p_zone_name));

  SELECT capacity INTO v_cap FROM siparkir_zone_capacity WHERE zone_name = p_zone_name;
  IF v_cap IS NULL THEN v_cap := 10; END IF;
  IF v_cap = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ZONE_CLOSED', 'message', 'Zona sedang ditutup untuk reservasi');
  END IF;

  -- Overbooking guard: hitung booking aktif yang INTERVALNYA tumpang tindih
  SELECT count(*) INTO v_used
    FROM siparkir_bookings
   WHERE zone_name = p_zone_name
     AND slot_date = p_slot_date
     AND status IN ('BOOKED_15M', 'ARRIVED')
     AND daterange(slot_time::timestamp, (slot_time + make_interval(mins => duration_min))::timestamp, '[)')
      && daterange(p_slot_time::timestamp, (p_slot_time + make_interval(mins => p_duration_min))::timestamp, '[)');

  IF v_used >= v_cap THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ZONE_FULL',
      'message', format('Zona penuh pada jam tersebut (%s/%s slot)', v_used, v_cap));
  END IF;

  -- Token: cek & potong atomik
  SELECT token_balance INTO v_bal FROM siparkir_users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'USER_NOT_FOUND');
  END IF;
  IF v_bal < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INSUFFICIENT_TOKEN', 'message', 'Saldo token kurang (butuh 1 Token)');
  END IF;
  UPDATE siparkir_users SET token_balance = token_balance - 1 WHERE id = p_user_id;

  v_code := 'SP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  v_exp  := v_now + interval '15 minutes';

  INSERT INTO siparkir_bookings
    (user_id, zone_name, vehicle_type, vehicle_plate, slot_date, slot_time, duration_min,
     facilities, booking_code, idempotency_key, status, expires_at, created_at, updated_at)
  VALUES
    (p_user_id, p_zone_name, p_vehicle_type, upper(trim(p_plate)), p_slot_date, p_slot_time,
     p_duration_min, coalesce(p_facilities, '[]'::jsonb), v_code, p_idempotency, 'BOOKED_15M', v_exp, v_now, v_now);

  RETURN jsonb_build_object('ok', true, 'booking_code', v_code, 'expires_at', v_exp, 'status', 'BOOKED_15M');
END $$;

-- 4. RPC: batalkan (hanya dari BOOKED_15M, refund tepat 1x, idempotent)
CREATE OR REPLACE FUNCTION siparkir_cancel_booking(p_booking_id uuid, p_user_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE r siparkir_bookings%ROWTYPE;
BEGIN
  SELECT * INTO r FROM siparkir_bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF r.user_id <> p_user_id THEN RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN'); END IF;
  IF r.status <> 'BOOKED_15M' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_STATE', 'message', 'Reservasi sudah ' || r.status);
  END IF;
  UPDATE siparkir_bookings SET status = 'CANCELLED', refund_given = true, updated_at = now() WHERE id = r.id;
  UPDATE siparkir_users SET token_balance = token_balance + 1 WHERE id = p_user_id;
  RETURN jsonb_build_object('ok', true, 'status', 'CANCELLED', 'refund', 1);
END $$;

-- 5. RPC: lepas reservasi kedaluwarsa + refund tepat 1x (panggil periodik / kapan pun)
CREATE OR REPLACE FUNCTION siparkir_release_expired() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE r record; v_uid text; n integer := 0;
BEGIN
  FOR r IN
    SELECT id, user_id FROM siparkir_bookings
     WHERE status = 'BOOKED_15M' AND expires_at < now() AND refund_given = false
     FOR UPDATE
  LOOP
    UPDATE siparkir_bookings
       SET status = 'EXPIRED', refund_given = true, updated_at = now()
     WHERE id = r.id
     RETURNING user_id INTO v_uid;
    IF v_uid IS NOT NULL THEN
      UPDATE siparkir_users SET token_balance = token_balance + 1 WHERE id = v_uid;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;

-- 6. Demo policy (konsisten dengan tabel lain di project ini)
ALTER TABLE siparkir_zone_capacity ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_demo_siparkir_zone_capacity" ON siparkir_zone_capacity;
CREATE POLICY "allow_all_demo_siparkir_zone_capacity" ON siparkir_zone_capacity FOR ALL USING (true) WITH CHECK (true);
