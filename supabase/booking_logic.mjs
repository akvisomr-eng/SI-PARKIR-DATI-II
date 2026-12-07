/**
 * SI PARKIR DATI II — kembaran murni (pure logic) dari RPC siparkir_book_slot / cancel / release.
 * Dipakai HANYA untuk unit test & simulasi; sumber kebenaran produksi tetap migrasi SQL.
 * Interval waktu: menit sejak epoch (half-open [start, end)).
 */
export const ST = { BOOKED: 'BOOKED_15M', ARRIVED: 'ARRIVED', COMPLETED: 'COMPLETED', NO_SHOW: 'NO_SHOW', CANCELLED: 'CANCELLED', EXPIRED: 'EXPIRED' };

export function overlap(aStart, aDur, bStart, bDur) {
  const aEnd = aStart + aDur, bEnd = bStart + bDur;
  return aStart < bEnd && bStart < aEnd; // half-open → touching edges tidak dianggap tumpang tindih
}

/** Model store sederhana dengan semantik yang sama dengan RPC (single-threaded JS). */
export function createStore(zoneCapacity = {}) {
  return {
    users: {},       // id -> { token_balance }
    bookings: [],    // { id, user_id, zone_name, slot_date, slot_start, duration_min, status, idempotency_key, refund_given, expires_at, assigned_slot }
    zoneCapacity: { ...zoneCapacity },
    lock: Promise.resolve(), // mutex global untuk simulasi advisory lock
    seq: 0,
  };
}

export async function bookSlot(store, { user_id, zone_name, vehicle_type, plate, slot_date, slot_start, duration_min, facilities, idempotency_key, now }) {
  // mutex per zona (meniru pg_advisory_xact_lock)
  const release = await acquire(store, zone_name);
  try {
    if (!plate || plate.trim().length < 4) return { ok: false, error: 'BAD_PLATE' };
    // idempotency replay
    const replay = store.bookings.find(b => b.idempotency_key === idempotency_key);
    if (replay) return { ok: true, replay: true, booking_code: replay.booking_code, status: replay.status };
    const cap = store.zoneCapacity[zone_name] ?? 10;
    if (cap === 0) return { ok: false, error: 'ZONE_CLOSED' };
    const used = store.bookings.filter(b =>
      b.zone_name === zone_name && b.slot_date === slot_date &&
      (b.status === ST.BOOKED || b.status === ST.ARRIVED) &&
      overlap(slot_start, duration_min, b.slot_start, b.duration_min)
    ).length;
    if (used >= cap) return { ok: false, error: 'ZONE_FULL', used, capacity: cap };
    const u = store.users[user_id];
    if (!u) return { ok: false, error: 'USER_NOT_FOUND' };
    if (u.token_balance < 1) return { ok: false, error: 'INSUFFICIENT_TOKEN' };
    u.token_balance -= 1;
    store.seq += 1;
    const code = 'SP-' + String(100000 + (store.seq * 7919) % 900000);
    const b = { id: 'bk-' + store.seq, user_id, zone_name, vehicle_type, vehicle_plate: plate.trim().toUpperCase(),
      slot_date, slot_start, duration_min, facilities: facilities || [], booking_code: code,
      idempotency_key, status: ST.BOOKED, refund_given: false, expires_at: now + 15 * 60_000, assigned_slot: null };
    store.bookings.push(b);
    return { ok: true, booking_code: code, status: b.status, expires_at: b.expires_at };
  } finally { release(); }
}

export async function cancelBooking(store, bookingId, userId, now) {
  const b = store.bookings.find(x => x.id === bookingId);
  if (!b) return { ok: false, error: 'NOT_FOUND' };
  if (b.user_id !== userId) return { ok: false, error: 'FORBIDDEN' };
  if (b.status !== ST.BOOKED) return { ok: false, error: 'BAD_STATE' };
  b.status = ST.CANCELLED;
  if (!b.refund_given) { b.refund_given = true; store.users[userId].token_balance += 1; }
  return { ok: true, status: ST.CANCELLED, refund: 1 };
}

/** Peta transisi LEGAL satu arah (sumber kebenaran). */
const LEGAL = {
  [ST.BOOKED]:   [ST.ARRIVED, ST.CANCELLED, ST.EXPIRED, ST.NO_SHOW],
  [ST.ARRIVED]:  [ST.COMPLETED],
  [ST.COMPLETED]: [],
  [ST.CANCELLED]: [],
  [ST.EXPIRED]:  [],
  [ST.NO_SHOW]:  [],
};
export async function transition(store, bookingId, fromStates, toState, { now } = {}) {
  const b = store.bookings.find(x => x.id === bookingId);
  if (!b) return { ok: false, error: 'NOT_FOUND' };
  if (!(LEGAL[b.status] || []).includes(toState)) {
    return { ok: false, error: 'ILLEGAL_TRANSITION', actual: b.status, to: toState };
  }
  if (fromStates && !fromStates.includes(b.status)) return { ok: false, error: 'BAD_STATE', actual: b.status };
  b.status = toState;
  if ((toState === ST.NO_SHOW || toState === ST.EXPIRED) && !b.refund_given) {
    b.refund_given = true; store.users[b.user_id].token_balance += 1;
  }
  return { ok: true, status: toState };
}

export function releaseExpired(store, now) {
  let n = 0;
  for (const b of store.bookings) {
    if (b.status === ST.BOOKED && b.expires_at < now && !b.refund_given) {
      b.status = ST.EXPIRED; b.refund_given = true; store.users[b.user_id].token_balance += 1; n += 1;
    }
  }
  return n;
}

async function acquire(store, zone) {
  // antre per zona — meniru advisory xact lock
  let release;
  const prev = store.lock;
  store.lock = new Promise(res => { release = res; });
  await prev;
  return release;
}
