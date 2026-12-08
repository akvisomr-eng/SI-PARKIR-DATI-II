-- 006_akuntansi_staff_treasury.sql — Modul Akuntansi RKUD + SDM Detil + Treasury/BAZNAS/Riset. Additive & aman.
-- 0) Helper role (idempotent; dibuat juga di 005 — aman bila salah satu belum jalan)
CREATE OR REPLACE FUNCTION public.siparkir_role() RETURNS text
LANGUAGE sql STABLE AS $$ SELECT coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') $$;

-- 1) BAGAN AKUN (COA) Pemda — konteks Permendagri, fokus retribusi parkir & RKUD
CREATE TABLE IF NOT EXISTS siparkir_coa (
  code text PRIMARY KEY,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('ASET','KEWAJIBAN','EKUITAS','PENDAPATAN','BELANJA')),
  sort_order int DEFAULT 0,
  created_at timestamptz DEFAULT now()
);
INSERT INTO siparkir_coa (code, name, type, sort_order) VALUES
 ('1-100','Kas di Bendahara Penerimaan (RKUD)','ASET',1),
 ('1-110','Kas Bendahara Pengeluaran','ASET',2),
 ('1-120','Piutang Retribusi Parkir','ASET',3),
 ('1-130','Persediaan Kartu Token Parkir','ASET',4),
 ('2-100','Kewajiban Jasa/Komisi Jukir','KEWAJIBAN',10),
 ('2-110','Kewajiban BPJS Ketenagakerjaan','KEWAJIBAN',11),
 ('3-100','Ekuitas RKUD / Saldo Anggaran Lebih','EKUITAS',20),
 ('4-111','Pendapatan Retribusi Jasa Parkir','PENDAPATAN',30),
 ('4-112','Pendapatan Top-Up Token Parkir','PENDAPATAN',31),
 ('4-121','Pendapatan DAK / DBH dari Pemerintah Pusat','PENDAPATAN',32),
 ('4-130','Pendapatan Denda / Sanksi Parkir','PENDAPATAN',33),
 ('4-140','Pendapatan Sewa Lahan & Fasilitas Parkir','PENDAPATAN',34),
 ('5-111','Beban Gaji Pokok Jukir','BELANJA',40),
 ('5-112','Beban Komisi Jukir','BELANJA',41),
 ('5-113','Beban BPJS Ketenagakerjaan Jukir','BELANJA',42),
 ('5-121','Beban Pemeliharaan Aset (EDC/CMS/Kamera)','BELANJA',43),
 ('5-122','Beban ATK & Cetak (Kartu/Slip/Faktur)','BELANJA',44),
 ('5-131','Beban Subsidi Warga (DAK/APBD/CSR)','BELANJA',45),
 ('5-141','Beban Penganggaran Insidentil (Kegiatan PAD)','BELANJA',46)
ON CONFLICT (code) DO NOTHING;

-- 2) JURNAL UMUM (double entry, seimbang debit=kredit per jurnal)
CREATE TABLE IF NOT EXISTS siparkir_journal (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_no  text UNIQUE NOT NULL,
  journal_date date NOT NULL DEFAULT CURRENT_DATE,
  description text NOT NULL,
  source      text DEFAULT 'MANUAL',
  created_by  text,
  created_at  timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS siparkir_journal_lines (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id   uuid NOT NULL REFERENCES siparkir_journal(id) ON DELETE CASCADE,
  account_code text NOT NULL REFERENCES siparkir_coa(code),
  line_no      int NOT NULL DEFAULT 1,
  debit        numeric(16,0) NOT NULL DEFAULT 0,
  credit       numeric(16,0) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS journal_lines_journal_idx ON siparkir_journal_lines(journal_id);
CREATE INDEX IF NOT EXISTS journal_lines_account_idx ON siparkir_journal_lines(account_code);

-- 3) SDM DETAIL (wajib untuk payroll detil & barcode ID)
CREATE TABLE IF NOT EXISTS siparkir_staff (
  employee_id  text PRIMARY KEY,
  nik          text,
  full_name    text NOT NULL,
  position     text NOT NULL DEFAULT 'JUKIR' CHECK (position IN ('JUKIR','KOORDINATOR','STAFF_DISHUB','ADMIN_LAHAN')),
  golongan     text,
  zone_name    text,
  bank_account text,
  bpjs_tk      text,
  phone        text,
  address      text,
  tmt          date,
  status       text NOT NULL DEFAULT 'AKTIF',
  created_at   timestamptz DEFAULT now()
);
INSERT INTO siparkir_staff (employee_id, nik, full_name, position, golongan, zone_name, bank_account, bpjs_tk, phone, status)
VALUES ('JK-042','3273011204890001','Ahmad Yani','JUKIR','II/a','Zona A — Alun-Alun Kota','00011223344','TK-0001234567','0812-3456-7890','AKTIF'),
       ('JK-019','3273015505900002','Siti Rahma','KOORDINATOR','III/a','Zona B — Pasar Utama','00055667788','TK-0007654321','0813-9876-5432','AKTIF')
ON CONFLICT (employee_id) DO NOTHING;

-- 4) Treasury & Kuota Lahan
CREATE TABLE IF NOT EXISTS siparkir_treasury_log (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  op            text NOT NULL CHECK (op IN ('MINT','BURN','ALOKASI','TARIK')),
  zone_name     text,
  amount        int NOT NULL DEFAULT 0,
  reason        text,
  doc_no        text,
  created_by    text,
  created_at    timestamptz DEFAULT now()
);

-- 5) BAZNAS / Ekonomi Sirkular — penyaluran terverifikasi
CREATE TABLE IF NOT EXISTS siparkir_baznas_disbursements (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program        text NOT NULL,
  recipient_name text NOT NULL,
  nik            text,
  amount_rp      bigint NOT NULL DEFAULT 0,
  token_delta    int NOT NULL DEFAULT 0,
  doc_no         text,
  status         text NOT NULL DEFAULT 'TERSALUR',
  created_at     timestamptz DEFAULT now()
);

-- 6) Riset Pemda (Bappeda) — bahan simulator APBD
CREATE TABLE IF NOT EXISTS siparkir_research (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title          text NOT NULL,
  year           int,
  respondents    int,
  location       text,
  finding        text,
  recommendation text,
  created_at     timestamptz DEFAULT now()
);

-- 7) RLS — baca & tulis hanya admin/superadmin (data internal: NIK pegawai, jurnal RKUD, BA BAZNAS). anon tanpa akses; jukir/user-app tanpa akses.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['siparkir_coa','siparkir_journal','siparkir_journal_lines','siparkir_staff','siparkir_treasury_log','siparkir_baznas_disbursements','siparkir_research'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS auth_read_%s ON public.%I', t, t);
    EXECUTE format('CREATE POLICY admin_read_%s ON public.%I FOR SELECT TO authenticated USING (public.siparkir_role() IN (''admin'',''superadmin''))', t, t);
    EXECUTE format('DROP POLICY IF EXISTS admin_write_%s ON public.%I', t, t);
    EXECUTE format('CREATE POLICY admin_write_%s ON public.%I FOR INSERT TO authenticated WITH CHECK (public.siparkir_role() IN (''admin'',''superadmin''))', t, t);
    EXECUTE format('DROP POLICY IF EXISTS admin_update_%s ON public.%I', t, t);
    EXECUTE format('CREATE POLICY admin_update_%s ON public.%I FOR UPDATE TO authenticated USING (public.siparkir_role() IN (''admin'',''superadmin'')) WITH CHECK (public.siparkir_role() IN (''admin'',''superadmin''))', t, t);
    EXECUTE format('DROP POLICY IF EXISTS admin_delete_%s ON public.%I', t, t);
    EXECUTE format('CREATE POLICY admin_delete_%s ON public.%I FOR DELETE TO authenticated USING (public.siparkir_role() IN (''admin'',''superadmin''))', t, t);
  END LOOP;
END $$;
-- Catatan: anon TIDAK punya akses apa pun ke tabel-tabel ini (deny-all untuk anon).
