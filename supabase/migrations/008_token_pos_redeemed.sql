-- 008_token_pos_redeemed.sql — KARCIS WALK-IN SEKALI PAKAI (diterapkan 2026-12-07)
-- Karcis WK-… yang dijual di loket (user_id='WALK-IN') ditandai terpakai saat
-- Jukir memverifikasi & check-in. Kolom diisi aplikasi (jukir-scanner), bukan data mentah publik.

ALTER TABLE public.siparkir_token_pos ADD COLUMN IF NOT EXISTS redeemed_at timestamptz;
ALTER TABLE public.siparkir_token_pos ADD COLUMN IF NOT EXISTS redeemed_by  text;
CREATE INDEX IF NOT EXISTS idx_siparkir_token_pos_invoice ON public.siparkir_token_pos (invoice_no);
