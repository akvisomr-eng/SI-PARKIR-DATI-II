import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  createParkingLayout, summarizeSlots, makeScenario,
  occupySlot, releaseSlot, reserveSlot, freeReservation,
  VEHICLE_PRICES, SCENARIOS,
} from '../apps/simulasi-3d/simulasi-core.mjs';

const slots = createParkingLayout(4, 12);
assert.equal(slots.length, 48, 'default scene must contain 48 parking bays');
assert.equal(new Set(slots.map(slot => slot.id)).size, 48, 'slot identifiers must be unique');
assert.equal(slots[0].id, 'A-01');
assert.equal(slots[47].id, 'D-12');
assert.deepEqual(summarizeSlots(slots), { active: 0, reserved: 0, free: 48, occupied: 0, total: 48 });

for (let index = 0; index < SCENARIOS.length; index++) {
  const plan = makeScenario(slots, index, 1_800_000_000_000);
  assert.equal(plan.vehicles.length, SCENARIOS[index].occupied);
  assert.equal(plan.reservations.length, SCENARIOS[index].reserved);
  assert.equal(new Set([...plan.vehicles.map(v => v.slotIndex), ...plan.reservations.map(r => r.slotIndex)]).size,
    plan.vehicles.length + plan.reservations.length, 'vehicles and reservations must not share a bay');
  assert.ok(plan.vehicles.every(v => ['SP','R2','R3','R4'].includes(v.type)));
  assert.equal(plan.revenue, plan.vehicles.reduce((sum, vehicle) => sum + VEHICLE_PRICES[vehicle.type], 0));
}

const first = slots[0];
const motor = { type: 'R2', plate: 'S 1234 AB' };
assert.equal(occupySlot(first, motor), true, 'an empty bay accepts a vehicle');
assert.equal(occupySlot(first, motor), false, 'an occupied bay cannot double-book');
assert.deepEqual(summarizeSlots(slots), { active: 1, reserved: 0, free: 47, occupied: 1, total: 48 });
assert.deepEqual(releaseSlot(first), motor);
assert.equal(releaseSlot(first), null, 'a completed exit must not refund/release twice');

const reservation = slots[1];
assert.equal(reserveSlot(reservation, { code: 'RSV-1' }), true);
assert.equal(occupySlot(reservation, motor), false, 'reserved bay rejects a walk-in arrival');
assert.equal(freeReservation(reservation), true);
assert.equal(freeReservation(reservation), false, 'reservation cancellation is one-time');
assert.equal(occupySlot(reservation, motor), true, 'released reservation becomes usable');
assert.deepEqual(summarizeSlots(slots), { active: 1, reserved: 0, free: 47, occupied: 1, total: 48 });

const scenarioRepeat = makeScenario(slots, 2, 1_800_000_000_000);
assert.deepEqual(scenarioRepeat, makeScenario(slots, 2, 1_800_000_000_000), 'scenario presets must be reproducible');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const page = fs.readFileSync(resolve(root, 'apps/simulasi-3d/index.html'), 'utf8');
const appScript = fs.readFileSync(resolve(root, 'apps/simulasi-3d/simulasi.js'), 'utf8');
const portal = fs.readFileSync(resolve(root, 'apps/index.html'), 'utf8');
assert.match(page, /<canvas id="park-canvas"/, 'the simulation page must provide a real WebGL canvas');
assert.match(page, /type="module" src="\.\/simulasi\.js"/, 'the simulation entry must load as a browser module');
assert.match(appScript, /from '\.\/vendor\/three\.module\.js'/, 'the offline Three.js dependency must be local');
assert.doesNotMatch(appScript + page, /SIPARKIR_DB|supabase-client|fetch\(/, 'the local demo must not read or write production data');
assert.match(portal, /href="simulasi-3d\/index\.html"/, 'the portal must link to the 3D simulation');
const pageIds = new Set([...page.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
const usedIds = new Set([...appScript.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]));
const missingIds = [...usedIds].filter(id => !pageIds.has(id));
assert.deepEqual(missingIds, [], 'all fixed UI selectors must exist in the simulation page');
console.log('3D simulation checks passed (48 bays, 3 presets, transitions, local WebGL assets, portal link, UI selectors, no Supabase calls).');
