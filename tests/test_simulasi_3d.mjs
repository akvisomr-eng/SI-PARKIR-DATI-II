import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  createParkingLayout, summarizeSlots, makeScenario, EVENT_PROFILES, calculateEventDemand,
  occupySlot, releaseSlot, reserveSlot, freeReservation,
  createCrossAppFlow, cancelCrossAppFlow, scanCrossAppFlow, reconcileCrossAppFlow,
  acknowledgePemdaFlow, completeCrossAppFlow, findParkedVehicle, flagVehicleForReview,
  reviewVehicleFlag, serveEntryQueue, serveExitQueue, estimateQueueWait,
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

// One simulated transaction is shared by User, Jukir, site admin, and Pemda views.
const flowSlot = slots[2];
const created = createCrossAppFlow(flowSlot, {
  code: 'QR-DEMO-001', type: 'R4', plate: 'S 4321 CD', zone: 'Zona A', userId: 'USR-DEMO-001', now: 1_800_000_000_000,
});
assert.equal(created.ok, true);
assert.equal(flowSlot.state, 'reserved', 'creating a User QR reserves its selected bay');
assert.equal(created.flow.stage, 'qr_ready');
const lowBalance = scanCrossAppFlow(created.flow, 2, 'SES-LOW', 1_800_000_000_001);
assert.deepEqual(lowBalance, { ok: false, error: 'INSUFFICIENT_TOKEN', due: 3 });
assert.equal(flowSlot.state, 'reserved', 'failed check-in leaves the User reservation intact');
const checkIn = scanCrossAppFlow(created.flow, 12, 'SES-DEMO-001', 1_800_000_000_002);
assert.equal(checkIn.ok, true);
assert.equal(checkIn.tokenBalance, 9, 'R4 check-in deducts three demo tokens once');
assert.equal(created.flow.stage, 'active');
assert.equal(flowSlot.state, 'occupied', 'Jukir check-in updates the shared parking bay');
assert.equal(checkIn.fareRp, 6000);
assert.equal(checkIn.padRp, 3600);
assert.equal(checkIn.jukirRp, 1500);
assert.equal(checkIn.operationsRp, 900);
assert.equal(checkIn.padRp + checkIn.jukirRp + checkIn.operationsRp, checkIn.fareRp, 'demo allocation must reconcile exactly');
assert.equal(reconcileCrossAppFlow(created.flow, 1_800_000_000_003).ok, true);
assert.equal(created.flow.stage, 'admin_verified');
assert.equal(acknowledgePemdaFlow(created.flow, 1_800_000_000_004).ok, true);
assert.equal(created.flow.stage, 'pemda_verified');
const checkOut = completeCrossAppFlow(created.flow, 1_800_000_000_005);
assert.equal(checkOut.ok, true);
assert.equal(created.flow.stage, 'completed');
assert.equal(flowSlot.state, 'free', 'Jukir check-out releases the shared bay');
assert.equal(completeCrossAppFlow(created.flow).ok, false, 'check-out cannot be applied twice');
assert.equal(reconcileCrossAppFlow(created.flow).ok, false, 'completed transaction cannot be reconciled again');
const cancelled = createCrossAppFlow(slots[3], { code: 'QR-CANCEL-001', type: 'R2', plate: 'S 3456 EF', zone: 'Zona A' });
assert.equal(cancelled.ok, true);
assert.equal(cancelCrossAppFlow(cancelled.flow).ok, true, 'User can cancel an unscanned QR reservation');
assert.equal(cancelled.flow.stage, 'cancelled');
assert.equal(slots[3].state, 'free', 'cancelled QR releases its shared bay');
assert.equal(cancelCrossAppFlow(cancelled.flow).ok, false, 'QR cancellation cannot be repeated');

// Find-my-vehicle and safety reports are location-by-bay simulations, not GPS or criminal findings.
const parked = slots.find(slot => slot.state === 'occupied');
assert.ok(parked);
assert.equal(findParkedVehicle(slots, parked.vehicle.plate.replaceAll(' ', '').toLowerCase()), parked);
assert.equal(findParkedVehicle(slots, parked.vehicle.plate.slice(0, 4)), null, 'partial plates do not identify or flag a vehicle');
assert.equal(findParkedVehicle(slots, 'xy'), null, 'short plate queries are rejected');
const flag = flagVehicleForReview(parked, { caseId:'KASUS-TEST-1', reportedPlate:parked.vehicle.plate, reason:'Laporan demo' }, 100);
assert.equal(flag.ok, true);
assert.equal(parked.securityFlag.status, 'reported');
assert.equal(flagVehicleForReview(parked, { caseId:'KASUS-TEST-2' }).error, 'ALREADY_REPORTED');
assert.equal(reviewVehicleFlag(parked, 200).ok, true);
assert.equal(parked.securityFlag.status, 'reviewed');

// Entry/exist queue service respects active lanes and never pushes arrivals into a full zone.
const queueSlots = createParkingLayout(1, 3);
assert.equal(reserveSlot(queueSlots[2], { code:'RSV-Q' }), true);
const arrivals = [
  { id:'IN-1', type:'R2', plate:'S 1001 AA' },
  { id:'IN-2', type:'R4', plate:'S 1002 AB' },
  { id:'IN-3', type:'R3', plate:'S 1003 AC' },
];
const entryService = serveEntryQueue(arrivals, queueSlots, 2, 1_800_000_000_100);
assert.equal(entryService.served.length, 2, 'two open entry lanes serve two vehicles per pulse');
assert.equal(entryService.waiting, 1);
assert.equal(entryService.blocked, true, 'remaining arrivals wait when no empty bays remain');
const exits = entryService.served.map(item => ({ slot:item.slot }));
const exitService = serveExitQueue(exits, 1);
assert.equal(exitService.served.length, 1, 'exit service observes its lane capacity');
assert.equal(exitService.waiting, 1);
assert.equal(estimateQueueWait(5, 2), 135);
assert.equal(estimateQueueWait(2, 0), Number.POSITIVE_INFINITY, 'closed gate lanes keep the queue waiting');
assert.ok(EVENT_PROFILES.cfd && EVENT_PROFILES.wedding && EVENT_PROFILES.bazaar);
const cfdDemand = calculateEventDemand(EVENT_PROFILES.cfd);
assert.equal(cfdDemand.totalVehicles, 360);
assert.equal(cfdDemand.peakVehicles, 126);
assert.equal(cfdDemand.requiredLanes, 7, 'peak capacity estimate includes service time and arrival window');
const weddingStress = calculateEventDemand({ ...EVENT_PROFILES.wedding, serviceSeconds:90 });
assert.ok(weddingStress.requiredLanes > calculateEventDemand(EVENT_PROFILES.wedding).requiredLanes);

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const page = fs.readFileSync(resolve(root, 'apps/simulasi-3d/index.html'), 'utf8');
const appScript = fs.readFileSync(resolve(root, 'apps/simulasi-3d/simulasi.js'), 'utf8');
const portal = fs.readFileSync(resolve(root, 'apps/index.html'), 'utf8');
const eventPortal = fs.readFileSync(resolve(root, 'apps/penyelenggara-event/index.html'), 'utf8');
assert.match(page, /<canvas id="park-canvas"/, 'the simulation page must provide a real WebGL canvas');
assert.match(page, /type="module" src="\.\/simulasi\.js"/, 'the simulation entry must load as a browser module');
assert.match(page, /data-role-tab="user"[\s\S]*data-role-tab="jukir"[\s\S]*data-role-tab="admin"[\s\S]*data-role-tab="pemda"/, 'the integration demo must expose all four app perspectives');
assert.match(page, /qrcode-generator\.js/, 'the demo QR generator must be served locally');
assert.match(page, /data-scenario-tab="no-phone"[\s\S]*data-scenario-tab="find"[\s\S]*data-scenario-tab="security"[\s\S]*data-scenario-tab="queues"/, 'the page must expose all four operational scenario exercises');
assert.match(page, /data-scenario-tab="event"/, 'the simulator must offer a dedicated event planning mode');
assert.match(page, /href="#scenario-lab"/, 'the scenario exercises must be easy to jump to from the introduction');
assert.match(eventPortal, /simulasi-3d\/index\.html\?scenario=event#scenario-lab/, 'event organizers can jump directly from the event app into event planning simulation');
assert.match(appScript, /from '\.\/vendor\/three\.module\.js'/, 'the offline Three.js dependency must be local');
assert.match(appScript, /createCrossAppFlow[\s\S]*scanCrossAppFlow[\s\S]*reconcileCrossAppFlow[\s\S]*acknowledgePemdaFlow[\s\S]*completeCrossAppFlow/, 'the app must wire the complete cross-role transaction lifecycle');
assert.doesNotMatch(appScript + page, /SIPARKIR_DB|supabase-client|fetch\(/, 'the local demo must not read or write production data');
assert.match(portal, /href="simulasi-3d\/index\.html"/, 'the portal must link to the 3D simulation');
const pageIds = new Set([...page.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
const usedIds = new Set([...appScript.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]));
const dynamicIds = new Set(['integration-qr', 'integration-slot', 'integration-type', 'manual-vehicle-type', 'manual-plate', 'track-plate', 'track-plate-options', 'security-plate', 'security-plate-options', 'security-reason', 'event-profile', 'event-visitors', 'event-peak', 'event-vehicle-rate', 'event-window', 'event-service', 'event-emergency', 'event-entry-lanes', 'event-exit-lanes', 'event-motor-share', 'event-offline', 'event-rain', 'event-gate-failure']);
const templateGeneratedIds = new Set(['event-visitors', 'event-peak', 'event-vehicle-rate', 'event-window', 'event-service', 'event-emergency', 'event-entry-lanes', 'event-exit-lanes', 'event-motor-share']);
const missingIds = [...usedIds].filter(id => !pageIds.has(id) && !dynamicIds.has(id));
assert.deepEqual(missingIds, [], 'all fixed UI selectors must exist in the simulation page');
for (const id of dynamicIds) {
  if (templateGeneratedIds.has(id)) assert.ok(appScript.includes(`'${id}'`), `template-generated scenario control ${id} must be rendered`);
  else assert.match(appScript, new RegExp(`id="${id}"`), `dynamic integration control ${id} must be rendered`);
}
console.log('3D simulation checks passed (48 bays, 3 presets, transitions, local WebGL assets, portal link, UI selectors, no Supabase calls).');
