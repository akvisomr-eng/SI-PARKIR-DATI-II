import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync(new URL('../supabase/migrations/005_rls_lockdown.sql', import.meta.url), 'utf8');
const scanner = fs.readFileSync(new URL('../apps/jukir-scanner/index.html', import.meta.url), 'utf8');
const walkinMigration = fs.readFileSync(new URL('../supabase/migrations/010_walkin_atomic_ticket_redeem.sql', import.meta.url), 'utf8');

assert.match(migration, /ALTER TABLE public\.%I ENABLE ROW LEVEL SECURITY/,
  '005 must enable RLS on every SIPARKIR table, not merely add policies');
for (const table of ['siparkir_coa','siparkir_journal','siparkir_journal_lines','siparkir_staff','siparkir_treasury_log','siparkir_baznas_disbursements','siparkir_research']) {
  assert.ok(migration.includes(`'${table}'`), `005 must restore accounting access for ${table}`);
}
for (const policy of ['ev_read','ev_insert','ev_update','ev_delete','evt_read','evt_insert','evt_update','evt_delete','evl_read','evl_insert','evl_delete']) {
  assert.match(migration, new RegExp(`CREATE POLICY ${policy}\\b`), `005 must restore event tenant policy ${policy}`);
}
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.siparkir_redeem_walkin\(p_invoice_no text, p_redeemed_by text\)/,
  'walk-in ticket must be atomically claimed through RPC');
assert.match(migration, /AND redeemed_at IS NULL[\s\S]*?RETURNING \* INTO v_ticket/,
  'walk-in RPC must only claim an unused ticket');
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.siparkir_redeem_walkin\(text, text\) TO authenticated/,
  'authenticated jukir clients need execute permission for ticket redemption');
assert.match(walkinMigration, /CREATE OR REPLACE FUNCTION public\.siparkir_redeem_walkin/,
  'the standalone additive migration must deploy atomic ticket redemption independently');
assert.match(walkinMigration, /DUPLICATE_INVOICE/,
  'the RPC must reject ambiguous duplicate invoice numbers instead of claiming multiple rows');
assert.match(walkinMigration, /REVOKE ALL ON FUNCTION public\.siparkir_redeem_walkin\(text, text\) FROM PUBLIC, anon/,
  'walk-in redemption must not be executable by anonymous clients');
assert.match(scanner, /SIPARKIR_DB\.rpc\("siparkir_redeem_walkin"/,
  'scanner must redeem walk-in tickets through the atomic RPC');
assert.match(scanner, /Karcis SUDAH DIPAKAI! Check-in ditolak[\s\S]*?return;/,
  'scanner must stop check-in for a previously redeemed ticket');

console.log('RLS migration checks passed (table coverage, accounting/event policy restore, atomic walk-in redemption).');
