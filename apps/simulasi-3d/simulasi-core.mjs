export const VEHICLE_TYPES = Object.freeze(['SP', 'R2', 'R3', 'R4']);
export const VEHICLE_PRICES = Object.freeze({ SP: 0, R2: 2000, R3: 4000, R4: 6000 });
export const EVENT_PROFILES = Object.freeze({
  cfd: Object.freeze({ id:'cfd', name:'Car Free Day', visitors:1500, peakSharePct:35, vehicleRatePer100:24, peakWindowMinutes:15, emergencyBays:2, entryLanes:2, exitLanes:2, motorcycleSharePct:84, serviceSeconds:45, description:'Kedatangan bertahap; prioritaskan parkir perimeter, jalur pejalan kaki, dan larangan parkir di koridor CFD.' }),
  wedding: Object.freeze({ id:'wedding', name:'Pernikahan', visitors:450, peakSharePct:65, vehicleRatePer100:34, peakWindowMinutes:20, emergencyBays:2, entryLanes:1, exitLanes:1, motorcycleSharePct:58, serviceSeconds:45, description:'Kedatangan terkonsentrasi sebelum acara dan penjemputan setelah acara; pisahkan drop-off dari parkir inap.' }),
  bazaar: Object.freeze({ id:'bazaar', name:'Bazar / konser', visitors:1000, peakSharePct:45, vehicleRatePer100:28, peakWindowMinutes:20, emergencyBays:3, entryLanes:2, exitLanes:2, motorcycleSharePct:76, serviceSeconds:45, description:'Gelombang pengunjung dan kepulangan serentak; siapkan area limpahan dan petugas arus keluar.' }),
});

export function calculateEventDemand({ visitors = 0, peakSharePct = 0, vehicleRatePer100 = 0, peakWindowMinutes = 15, serviceSeconds = 45 } = {}) {
  const guests = Math.max(0, Math.min(100_000, Math.floor(Number(visitors) || 0)));
  const peakShare = Math.max(0, Math.min(100, Number(peakSharePct) || 0));
  const vehicleRate = Math.max(0, Math.min(100, Number(vehicleRatePer100) || 0));
  const windowMinutes = Math.max(1, Math.min(360, Math.floor(Number(peakWindowMinutes) || 15)));
  const service = Math.max(5, Math.min(600, Number(serviceSeconds) || 45));
  const totalVehicles = Math.round(guests * vehicleRate / 100);
  const peakVehicles = Math.ceil(totalVehicles * peakShare / 100);
  const serviceCapacity = Math.floor(windowMinutes * 60 / service);
  const requiredLanes = peakVehicles === 0 ? 0 : Math.ceil(peakVehicles / Math.max(1, serviceCapacity));
  return { visitors: guests, totalVehicles, peakVehicles, peakWindowMinutes:windowMinutes, serviceSeconds:service, serviceCapacity, requiredLanes };
}

export const SCENARIOS = Object.freeze([
  Object.freeze({ name: 'Zona A · Alun-Alun Kota', occupied: 27, reserved: 4 }),
  Object.freeze({ name: 'Zona B · RSUD Dati II', occupied: 35, reserved: 3 }),
  Object.freeze({ name: 'Zona C · Pasar Pagi', occupied: 42, reserved: 3 }),
]);

export function createParkingLayout(rows = 4, columns = 12) {
  const rowPositions = [-8.05, -4.45, 4.45, 8.05];
  return Array.from({ length: rows * columns }, (_, index) => {
    const row = Math.floor(index / columns);
    const col = index % columns;
    return {
      index,
      id: `${String.fromCharCode(65 + row)}-${String(col + 1).padStart(2, '0')}`,
      row,
      col,
      x: -13.75 + col * 2.5,
      z: rowPositions[row] ?? (-8 + row * 4),
      state: 'free',
      vehicle: null,
      reservation: null,
      group: null,
      pad: null,
      edge: null,
      sensor: null,
      securityFlag: null,
      securityMarker: null,
      eventRole: null,
    };
  });
}

export function summarizeSlots(slots) {
  const active = slots.filter(slot => slot.state === 'occupied').length;
  const reserved = slots.filter(slot => slot.state === 'reserved').length;
  return { active, reserved, free: slots.length - active - reserved, occupied: active + reserved, total: slots.length };
}

export function makeScenario(slots, scenarioIndex = 0, now = Date.now()) {
  if (!Array.isArray(slots) || slots.length === 0) throw new TypeError('Daftar petak parkir wajib tersedia.');
  const scenario = SCENARIOS[((scenarioIndex % SCENARIOS.length) + SCENARIOS.length) % SCENARIOS.length];
  const start = ((scenarioIndex * 7) % slots.length + slots.length) % slots.length;
  const step = 5; // coprime with 48, so every petak is visited once before repeating.
  const order = Array.from({ length: slots.length }, (_, n) => (start + n * step) % slots.length);
  const types = ['R2','R2','R4','R2','R3','R2','R4','SP'];
  const vehicles = order.slice(0, Math.min(scenario.occupied, slots.length)).map((slotIndex, i) => {
    const type = types[(i + scenarioIndex * 3) % types.length];
    const plateNumber = String(1200 + (i * 37) % 8800).padStart(4, '0');
    const letters = String.fromCharCode(65 + ((i + scenarioIndex * 4) % 26))
      + String.fromCharCode(65 + ((i * 3 + scenarioIndex) % 26));
    return {
      slotIndex,
      type,
      plate: `${scenarioIndex === 1 ? 'M' : scenarioIndex === 2 ? 'N' : 'S'} ${plateNumber} ${letters}`,
      colorIndex: (i + scenarioIndex) % 7,
      arrival: now - ((i % 8) + 1) * 11 * 60_000,
    };
  });
  const reservations = order.slice(vehicles.length, vehicles.length + Math.min(scenario.reserved, slots.length - vehicles.length))
    .map((slotIndex, i) => ({ slotIndex, code: `RSV-${scenarioIndex + 1}${String(230 + i)}`, label: i % 2 ? 'Booking 15 menit' : 'Reservasi warga' }));
  const revenue = vehicles.reduce((sum, vehicle) => sum + VEHICLE_PRICES[vehicle.type], 0);
  return { scenario, vehicles, reservations, revenue };
}

export function occupySlot(slot, vehicle) {
  if (!slot || slot.state !== 'free' || !vehicle || !VEHICLE_TYPES.includes(vehicle.type)) return false;
  slot.state = 'occupied';
  slot.vehicle = { ...vehicle };
  slot.reservation = null;
  return true;
}

export function releaseSlot(slot) {
  if (!slot || slot.state !== 'occupied') return null;
  const vehicle = slot.vehicle;
  slot.state = 'free';
  slot.vehicle = null;
  slot.reservation = null;
  slot.securityFlag = null;
  slot.eventRole = null;
  return vehicle;
}

export function normalizePlate(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function findParkedVehicle(slots, query) {
  const normalizedQuery = normalizePlate(query);
  if (normalizedQuery.length < 3) return null;
  return slots.find(slot => slot.state === 'occupied'
    && normalizePlate(slot.vehicle?.plate) === normalizedQuery) ?? null;
}

export function flagVehicleForReview(slot, report, now = Date.now()) {
  if (!slot || slot.state !== 'occupied' || !report?.caseId) return { ok: false, error: 'VEHICLE_NOT_PARKED' };
  if (slot.securityFlag?.status === 'reported') return { ok: false, error: 'ALREADY_REPORTED' };
  slot.securityFlag = { caseId: report.caseId, reportedPlate: report.reportedPlate, reason: report.reason, status: 'reported', reportedAt: now };
  return { ok: true, flag: slot.securityFlag };
}

export function reviewVehicleFlag(slot, now = Date.now()) {
  if (!slot?.securityFlag || slot.securityFlag.status !== 'reported') return { ok: false, error: 'NO_OPEN_REPORT' };
  slot.securityFlag.status = 'reviewed'; slot.securityFlag.reviewedAt = now;
  return { ok: true, flag: slot.securityFlag };
}

export function serveEntryQueue(queue, slots, lanes = 1, now = Date.now()) {
  const capacity = Math.max(0, Math.floor(Number(lanes) || 0));
  const served = [];
  while (served.length < capacity && queue.length) {
    const slot = slots.find(item => item.state === 'free');
    if (!slot) break;
    const next = queue[0];
    if (!next || !VEHICLE_TYPES.includes(next.type) || !next.plate) break;
    const vehicle = { type: next.type, plate: next.plate, arrival: new Date(now), since: now };
    if (!occupySlot(slot, vehicle)) break;
    queue.shift(); served.push({ slot, vehicle: slot.vehicle, queueItem: next });
  }
  return { served, waiting: queue.length, blocked: queue.length > 0 && !slots.some(item => item.state === 'free') };
}

export function serveExitQueue(queue, lanes = 1) {
  const capacity = Math.max(0, Math.floor(Number(lanes) || 0));
  const served = [];
  while (served.length < capacity && queue.length) {
    const next = queue.shift();
    const vehicle = releaseSlot(next?.slot);
    if (vehicle) served.push({ slot: next.slot, vehicle, queueItem: next });
  }
  return { served, waiting: queue.length };
}

export function estimateQueueWait(queueLength, lanes = 1, secondsPerVehicle = 45) {
  const count = Math.max(0, Math.floor(Number(queueLength) || 0));
  if (count === 0) return 0;
  const laneCount = Math.max(0, Math.floor(Number(lanes) || 0));
  if (laneCount === 0) return Number.POSITIVE_INFINITY;
  return Math.ceil(count / laneCount) * Math.max(1, Number(secondsPerVehicle) || 45);
}

export function reserveSlot(slot, reservation) {
  if (!slot || slot.state !== 'free' || !reservation) return false;
  slot.state = 'reserved';
  slot.reservation = { ...reservation };
  slot.vehicle = null;
  return true;
}

export function freeReservation(slot) {
  if (!slot || slot.state !== 'reserved') return false;
  slot.state = 'free';
  slot.reservation = null;
  slot.eventRole = null;
  return true;
}

export function createCrossAppFlow(slot, { code, type, plate, zone, userId = 'USR-DEMO-001', now = Date.now() } = {}) {
  if (!slot || !VEHICLE_TYPES.includes(type) || !plate || !code) return { ok: false, error: 'BAD_FLOW' };
  const reservation = { code, label: 'QR User App · menunggu scan Jukir' };
  if (!reserveSlot(slot, reservation)) return { ok: false, error: 'SLOT_UNAVAILABLE' };
  return { ok: true, flow: {
    code, type, plate, zone, userId, slot,
    stage: 'qr_ready', createdAt: now, tokenCharged: 0,
    fareRp: 0, padRp: 0, jukirRp: 0, operationsRp: 0,
    sessionCode: null, checkedInAt: null, adminVerifiedAt: null,
    pemdaAcknowledgedAt: null, checkedOutAt: null,
  } };
}

export function cancelCrossAppFlow(flow, now = Date.now()) {
  if (!flow || flow.stage !== 'qr_ready') return { ok: false, error: 'BAD_STATE' };
  if (!freeReservation(flow.slot)) return { ok: false, error: 'RESERVATION_LOST' };
  flow.stage = 'cancelled'; flow.cancelledAt = now;
  return { ok: true, flow };
}

export function scanCrossAppFlow(flow, tokenBalance, sessionCode, now = Date.now()) {
  if (!flow || flow.stage !== 'qr_ready' || !flow.slot) return { ok: false, error: 'BAD_STATE' };
  const due = flow.type === 'SP' ? 0 : ({ R2: 1, R3: 2, R4: 3 })[flow.type];
  if (!Number.isInteger(due)) return { ok: false, error: 'BAD_VEHICLE' };
  if (Number(tokenBalance) < due) return { ok: false, error: 'INSUFFICIENT_TOKEN', due };
  if (flow.slot.state !== 'reserved' || flow.slot.reservation?.code !== flow.code) return { ok: false, error: 'RESERVATION_LOST' };
  freeReservation(flow.slot);
  const vehicle = { type: flow.type, plate: flow.plate, arrival: new Date(now), since: now };
  if (!occupySlot(flow.slot, vehicle)) {
    reserveSlot(flow.slot, { code: flow.code, label: 'QR User App · menunggu scan Jukir' });
    return { ok: false, error: 'SLOT_UNAVAILABLE' };
  }
  const fareRp = VEHICLE_PRICES[flow.type];
  const padRp = Math.round(fareRp * 0.60);
  const jukirRp = Math.round(fareRp * 0.25);
  const operationsRp = fareRp - padRp - jukirRp;
  flow.stage = 'active'; flow.sessionCode = sessionCode; flow.checkedInAt = now;
  flow.tokenCharged = due; flow.fareRp = fareRp; flow.padRp = padRp;
  flow.jukirRp = jukirRp; flow.operationsRp = operationsRp;
  return { ok: true, tokenBalance: Number(tokenBalance) - due, vehicle, fareRp, padRp, jukirRp, operationsRp };
}

export function reconcileCrossAppFlow(flow, now = Date.now()) {
  if (!flow || flow.stage !== 'active') return { ok: false, error: 'BAD_STATE' };
  flow.stage = 'admin_verified'; flow.adminVerifiedAt = now;
  return { ok: true, flow };
}

export function acknowledgePemdaFlow(flow, now = Date.now()) {
  if (!flow || flow.stage !== 'admin_verified') return { ok: false, error: 'BAD_STATE' };
  flow.stage = 'pemda_verified'; flow.pemdaAcknowledgedAt = now;
  return { ok: true, flow };
}

export function completeCrossAppFlow(flow, now = Date.now()) {
  if (!flow || !['active','admin_verified','pemda_verified'].includes(flow.stage)) return { ok: false, error: 'BAD_STATE' };
  const vehicle = releaseSlot(flow.slot);
  if (!vehicle) return { ok: false, error: 'SESSION_NOT_ACTIVE' };
  flow.stage = 'completed'; flow.checkedOutAt = now;
  return { ok: true, vehicle, flow };
}
