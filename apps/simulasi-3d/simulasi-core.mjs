export const VEHICLE_TYPES = Object.freeze(['SP', 'R2', 'R3', 'R4']);
export const VEHICLE_PRICES = Object.freeze({ SP: 0, R2: 2000, R3: 4000, R4: 6000 });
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
  return vehicle;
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
  return true;
}
