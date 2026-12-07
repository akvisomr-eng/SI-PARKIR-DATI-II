import assert from 'node:assert/strict';
import { ST, createStore, bookSlot, cancelBooking, transition, releaseExpired, overlap } from '../supabase/booking_logic.mjs';

const NOW = new Date('2026-12-08T08:00:00+07:00').getTime();
const DATE = '2026-12-08';
const t = (h, m = 0) => NOW - (NOW % 60000) + ((h * 60 + m) * 60000) - ((new Date('2026-12-08T00:00:00+07:00')).getTime() % 86400000 === 0 ? 0 : 0); // helper menit absolut base
// lebih sederhana: menit dari tengah malam zona waktu lokal test
const M = (h, m = 0) => h * 60 + m;
const USER = 'USR-001';

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ✔', name); }
  catch (e) { fail++; console.error('  ✘', name, '—', e.message); }
}

const rig = (cap = { 'Zona A': 2 }) => {
  const s = createStore(cap);
  s.users[USER] = { token_balance: 5 };
  return s;
};
const book = (s, over) => bookSlot(s, Object.assign({
  user_id: USER, zone_name: 'Zona A', vehicle_type: 'R2', plate: 'B 1234 ABC',
  slot_date: DATE, slot_start: M(9), duration_min: 60, facilities: ['DEKAT_LIFT'],
  idempotency_key: crypto.randomUUID(), now: NOW,
}, over));

console.log('\n[A] Aturan Transaksi Atomik');
await test('A1 booking sukses: token terpotong 1 & kode SP-', async () => {
  const s = rig(); const r = await book(s);
  assert.equal(r.ok, true); assert.match(r.booking_code, /^SP-\d{6}$/); assert.equal(s.users[USER].token_balance, 4);
});
await test('A2 retry jaringan dengan idempotency_key sama → hasil asli, token TIDAK terpotong 2x', async () => {
  const s = rig(); const key = crypto.randomUUID();
  const r1 = await book(s, { idempotency_key: key });
  const r2 = await book(s, { idempotency_key: key });
  assert.equal(r2.replay, true); assert.equal(r2.booking_code, r1.booking_code); assert.equal(s.users[USER].token_balance, 4);
});
await test('A3 token kurang → ditolak, token tidak berubah', async () => {
  const s = rig(); s.users[USER].token_balance = 0;
  const r = await book(s);
  assert.equal(r.error, 'INSUFFICIENT_TOKEN'); assert.equal(s.users[USER].token_balance, 0);
});
await test('A4 user tidak ada → USER_NOT_FOUND', async () => {
  const s = rig(); const r = await book(s, { user_id: 'GHOST' });
  assert.equal(r.error, 'USER_NOT_FOUND');
});
await test('A5 plat < 4 karakter → BAD_PLATE', async () => {
  const s = rig(); const r = await book(s, { plate: 'B1' });
  assert.equal(r.error, 'BAD_PLATE');
});
await test('A6 Zona ditutup (capacity=0) → ZONE_CLOSED', async () => {
  const s = rig({ 'Zona A': 0 }); const r = await book(s);
  assert.equal(r.error, 'ZONE_CLOSED');
});

console.log('\n[B] Skenario Tabrakan (Collision)');
await test('B1 dua booking kapasitas 1, jam sama → yang kedua ZONE_FULL', async () => {
  const s = rig({ 'Zona A': 1 });
  const r1 = await book(s); const r2 = await book(s);
  assert.equal(r1.ok, true); assert.equal(r2.error, 'ZONE_FULL');
});
await test('B2 tumpang tindih parsial (09:00–10:00 vs 09:30–10:30) → ditolak', async () => {
  const s = rig({ 'Zona A': 1 });
  await book(s, { slot_start: M(9), duration_min: 60 });
  const r = await book(s, { slot_start: M(9, 30), duration_min: 60 });
  assert.equal(r.error, 'ZONE_FULL');
});
await test('B3 batas pas [start,end) — 10:00 setelah 09:00–10:00 → BOLEH', async () => {
  const s = rig({ 'Zona A': 1 });
  await book(s, { slot_start: M(9), duration_min: 60 });
  const r = await book(s, { slot_start: M(10), duration_min: 60 });
  assert.equal(r.ok, true);
});
await test('B4 kapasitas 2 → dua booking sama jam diterima, ketiga ditolak', async () => {
  const s = rig({ 'Zona A': 2 });
  assert.equal((await book(s)).ok, true);
  assert.equal((await book(s)).ok, true);
  assert.equal((await book(s)).error, 'ZONE_FULL');
});
await test('B5 booking tanggal berbeda tidak saling mengganggu', async () => {
  const s = rig({ 'Zona A': 1 });
  await book(s, { slot_date: '2026-12-08' });
  const r = await book(s, { slot_date: '2026-12-09' });
  assert.equal(r.ok, true);
});
await test('B6 booking yang sudah CANCELLED tidak memakan kapasitas', async () => {
  const s = rig({ 'Zona A': 1 });
  const r1 = await book(s);
  await cancelBooking(s, s.bookings[0].id, USER, NOW);
  const r2 = await book(s);
  assert.equal(r2.ok, true);
});
await test('B7 RAYUUU tabrakan 20 request paralel ke kapasitas 1 → tepat 1 sukses', async () => {
  const s = rig({ 'Zona A': 1 });
  const results = await Promise.all(Array.from({ length: 20 }, () => book(s)));
  const okCount = results.filter(r => r.ok).length;
  assert.equal(okCount, 1); assert.equal(s.users[USER].token_balance, 4);
});
await test('B8 overlap(): sentuhan tepi = false, selisih 1 mnt = true', async () => {
  assert.equal(overlap(M(9), 60, M(10), 60), false);
  assert.equal(overlap(M(9), 60, M(9, 59), 60), true);
});

console.log('\n[C] State Machine & Anti Double-Spend Token');
await test('C1 cancel BOOKED → CANCELLED + refund 1x', async () => {
  const s = rig(); await book(s); const id = s.bookings[0].id;
  const r = await cancelBooking(s, id, USER, NOW);
  assert.equal(r.refund, 1); assert.equal(s.users[USER].token_balance, 5);
});
await test('C2 cancel dua kali → gagal BAD_STATE, refund TIDAK dobel', async () => {
  const s = rig(); await book(s); const id = s.bookings[0].id;
  await cancelBooking(s, id, USER, NOW);
  const r = await cancelBooking(s, id, USER, NOW);
  assert.equal(r.error, 'BAD_STATE'); assert.equal(s.users[USER].token_balance, 5);
});
await test('C3 check-in (ARRIVED) → cancel ditolak', async () => {
  const s = rig(); await book(s); const id = s.bookings[0].id;
  await transition(s, id, [ST.BOOKED], ST.ARRIVED, { now: NOW });
  const r = await cancelBooking(s, id, USER, NOW);
  assert.equal(r.error, 'BAD_STATE');
});
await test('C4 lifecycle lengkap BOOKED→ARRIVED→COMPLETED', async () => {
  const s = rig(); await book(s); const id = s.bookings[0].id;
  await transition(s, id, [ST.BOOKED], ST.ARRIVED, { now: NOW });
  const r = await transition(s, id, [ST.ARRIVED], ST.COMPLETED, { now: NOW });
  assert.equal(r.ok, true);
});
await test('C5 transisi liar COMPLETED→BOOKED ditolak', async () => {
  const s = rig(); await book(s); const id = s.bookings[0].id;
  await transition(s, id, [ST.BOOKED], ST.ARRIVED, { now: NOW });
  await transition(s, id, [ST.ARRIVED], ST.COMPLETED, { now: NOW });
  const r = await transition(s, id, [ST.COMPLETED], ST.BOOKED, { now: NOW });
  assert.equal(r.ok, false); assert.equal(r.error, 'ILLEGAL_TRANSITION');
});
await test('C6 releaseExpired: booking kedaluwarsa → EXPIRED + refund 1x; sweep ulang refund 0', async () => {
  const s = rig(); await book(s); const id = s.bookings[0].id;
  const later = NOW + 16 * 60_000;
  assert.equal(releaseExpired(s, later), 1);
  assert.equal(releaseExpired(s, later), 0);
  assert.equal(s.users[USER].token_balance, 5);
});
await test('C7 NO_SHOW → refund 1x, tidak dobel saat sweep', async () => {
  const s = rig(); await book(s); const id = s.bookings[0].id;
  await transition(s, id, [ST.BOOKED], ST.NO_SHOW, { now: NOW });
  assert.equal(releaseExpired(s, NOW + 99 * 60_000), 0);
  assert.equal(s.users[USER].token_balance, 5);
});
await test('C8 cancel oleh user lain → FORBIDDEN', async () => {
  const s = rig(); await book(s); const id = s.bookings[0].id;
  s.users['USR-002'] = { token_balance: 1 };
  const r = await cancelBooking(s, id, 'USR-002', NOW);
  assert.equal(r.error, 'FORBIDDEN');
});

console.log('\n[D] Skenario Kapasitas & Multi-Zona');
await test('D1 penuh di Zona A tidak menular ke Zona B', async () => {
  const s = rig({ 'Zona A': 1, 'Zona B': 1 });
  await book(s, { zone_name: 'Zona A' });
  const r = await book(s, { zone_name: 'Zona B' });
  assert.equal(r.ok, true);
});
await test('D2 booking ber-durasi 4 jam mengunci slot sepanjang window', async () => {
  const s = rig({ 'Zona A': 1 });
  await book(s, { slot_start: M(9), duration_min: 240 });
  const r = await book(s, { slot_start: M(11), duration_min: 60 });
  assert.equal(r.error, 'ZONE_FULL');
});

console.log(`\n================ RESULT: ${pass} LULUS, ${fail} GAGAL ================\n`);
process.exit(fail === 0 ? 0 : 1);
