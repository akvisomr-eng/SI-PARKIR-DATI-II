import * as THREE from './vendor/three.module.js';
import {
  createParkingLayout, summarizeSlots, makeScenario, EVENT_PROFILES, calculateEventDemand,
  occupySlot, releaseSlot,
  reserveSlot, freeReservation, VEHICLE_PRICES, createCrossAppFlow, cancelCrossAppFlow,
  scanCrossAppFlow, reconcileCrossAppFlow, acknowledgePemdaFlow, completeCrossAppFlow,
  findParkedVehicle, flagVehicleForReview, reviewVehicleFlag,
  serveEntryQueue, serveExitQueue, estimateQueueWait,
} from './simulasi-core.mjs';

const $ = (id) => document.getElementById(id);
const canvas = $('park-canvas');
const wrap = $('canvas-wrap');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#102b38');
scene.fog = new THREE.Fog('#102b38', 34, 76);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
} catch (error) {
  $('webgl-error').hidden = false;
  console.error('WebGL tidak dapat diinisialisasi untuk simulasi 3D.', error);
  throw error;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.4));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.22;

const camera = new THREE.PerspectiveCamera(43, 1, 0.1, 120);
const cameraTarget = new THREE.Vector3(0, 0, 0);
let cameraRadius = 32, cameraTheta = Math.PI / 4, cameraPhi = 0.94;
let drag = null, moved = false;
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const slotMeshes = [];
const slots = createParkingLayout(4, 12);
const vehicleGroups = new Map();
const materials = {};
let selectedSlot = null;
let currentFilter = 'ALL';
let autoTimer = null;
let revenue = 0;
let currentScenarioIndex = 0;
let toastTimer;
let clock = new THREE.Clock();
const price = VEHICLE_PRICES;
const typeNames = { SP: 'Sepeda', R2: 'Motor roda 2', R3: 'Kendaraan roda 3', R4: 'Mobil roda 4' };
let integrationRole = 'user';
let integrationFlow = null;
let integrationEvents = [];
let integrationSeq = 0;
let userTokenBalance = 12;
let padTotal = 0, jukirCommissionTotal = 0, operationsTotal = 0;
const scenarioTabOptions = new Set(['no-phone','find','security','queues','event']);
const requestedScenarioTab = new URLSearchParams(window.location.search).get('scenario');
let scenarioTab = scenarioTabOptions.has(requestedScenarioTab) ? requestedScenarioTab : 'no-phone';
let eventDraft = { ...EVENT_PROFILES.cfd, offline:false, rain:false, gateFailure:false };
let eventConfig = null;
let manualTickets = [];
let manualTicketSeq = 0;
let trackedVehicle = null;
let trackingMessage = '';
let securityReports = [];
let securitySeq = 0;
let entryQueue = [], exitQueue = [];
let entryLanes = 1, exitLanes = 1, queueSeq = 0;
let queueModels = { entry: [], exit: [] };
const vehicleColors = ['#55c7ab', '#6fa8ff', '#f0b455', '#e77d89', '#a18aea', '#e5edf0', '#4ba4a0'];

function mat(color, roughness = 0.76, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.06, ...extra });
}
materials.ground = mat('#263e42');
materials.asphalt = mat('#34474b');
materials.lane = mat('#e8dba8', 0.88);
materials.turf = mat('#397060');
materials.building = mat('#6f8887');
materials.glass = new THREE.MeshStandardMaterial({ color: '#88c7c4', roughness: 0.25, metalness: 0.12, transparent: true, opacity: 0.66 });
materials.dark = mat('#16262c', 0.62);
materials.wheel = mat('#111b20', 0.95);
materials.free = mat('#19795f', 0.6, { transparent: true, opacity: 0.42, side: THREE.DoubleSide });
materials.busy = mat('#9b3847', 0.6, { transparent: true, opacity: 0.48, side: THREE.DoubleSide });
materials.reserved = mat('#ae7a2e', 0.6, { transparent: true, opacity: 0.5, side: THREE.DoubleSide });
materials.focus = mat('#51e0b4', 0.55, { transparent: true, opacity: 0.8, side: THREE.DoubleSide });
materials.flagged = mat('#e6a545', 0.52, { transparent: true, opacity: 0.7, side: THREE.DoubleSide, emissive: '#7b4511', emissiveIntensity: 0.35 });

scene.add(new THREE.HemisphereLight('#d8fff2', '#243642', 2.0));
const sun = new THREE.DirectionalLight('#fff3d4', 3.1);
sun.position.set(-12, 25, 13);
sun.castShadow = true;
sun.shadow.mapSize.set(1536, 1536);
sun.shadow.camera.left = -26; sun.shadow.camera.right = 26; sun.shadow.camera.top = 22; sun.shadow.camera.bottom = -22;
sun.shadow.bias = -0.0005;
scene.add(sun);
const fill = new THREE.DirectionalLight('#83c9ff', 0.8);
fill.position.set(20, 12, -17); scene.add(fill);

function box(parent, size, position, material, cast = true, receive = true, rotationY = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position); mesh.rotation.y = rotationY; mesh.castShadow = cast; mesh.receiveShadow = receive;
  parent.add(mesh); return mesh;
}
function plane(parent, width, depth, x, z, y, material, rotation = 0) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
  mesh.rotation.x = -Math.PI / 2; mesh.rotation.z = rotation; mesh.position.set(x, y, z); mesh.receiveShadow = true; parent.add(mesh); return mesh;
}
function line(parent, x, z, width, depth, color = '#f6f0cf') {
  return box(parent, [width, 0.018, depth], [x, 0.095, z], mat(color, 0.9), false, false);
}

function createTree(x, z, scale = 1) {
  const group = new THREE.Group(); group.position.set(x, 0, z); group.scale.setScalar(scale); scene.add(group);
  box(group, [0.22, 1.3, 0.22], [0, 0.65, 0], mat('#72533c'), false, true);
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.88, 1), mat('#337c63', 0.9));
  crown.position.set(0, 1.72, 0); crown.scale.set(1, 0.9, 1); crown.castShadow = true; group.add(crown);
  const crown2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.58, 1), mat('#4c9b73', 0.9));
  crown2.position.set(0.36, 2.08, 0.08); crown2.castShadow = true; group.add(crown2);
}
function createLamp(x, z) {
  const group = new THREE.Group(); group.position.set(x, 0, z); scene.add(group);
  const metal = mat('#c6d9ce', 0.34, { metalness: 0.48 });
  box(group, [0.12, 3.8, 0.12], [0, 1.9, 0], metal, false);
  box(group, [0.8, 0.1, 0.12], [0.34, 3.72, 0], metal, false);
  const glow = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.26), new THREE.MeshStandardMaterial({ color: '#ffe6a8', emissive: '#ffc85a', emissiveIntensity: 1.5 }));
  glow.position.set(0.68, 3.65, 0); group.add(glow);
}
function createSceneBase() {
  plane(scene, 54, 36, 0, 0, -0.42, materials.ground);
  // Landscape strips and curb perimeter.
  plane(scene, 51, 1.6, 0, -11.8, -0.18, materials.turf);
  plane(scene, 51, 1.6, 0, 11.8, -0.18, materials.turf);
  plane(scene, 1.7, 22.4, -18.7, 0, -0.18, materials.turf);
  plane(scene, 1.7, 22.4, 18.7, 0, -0.18, materials.turf);
  box(scene, [50, 0.28, 0.25], [0, -0.1, -10.9], mat('#9aab9c'), false);
  box(scene, [50, 0.28, 0.25], [0, -0.1, 10.9], mat('#9aab9c'), false);
  // Three internal drive aisles.
  for (const z of [-6.25, 0, 6.25]) {
    plane(scene, 36, 3.5, 0, z, -0.13, materials.asphalt);
    for (let x = -16.8; x <= 16.8; x += 2.8) line(scene, x, z, 1.35, 0.085, '#dfd6b4');
  }
  // Vehicle approach and pedestrian crossing at left entrance.
  plane(scene, 3.7, 11.5, -18.2, 0, -0.12, materials.asphalt);
  for (let z = -5.4; z <= 5.4; z += 1.25) line(scene, -18.2, z, 2.7, 0.18, '#f6f0cf');
  box(scene, [0.12, 0.14, 3.2], [-16.55, 0.14, 0], mat('#f2c56b'), false);
  box(scene, [0.18, 1.85, 0.18], [-16.52, 0.93, -1.5], mat('#f3e7c8'), false);
  const barrier = box(scene, [3.2, 0.12, 0.18], [-15.0, 1.65, -1.5], mat('#e9edf0'), false, false, -0.08);
  for (let x = -16.25; x < -13.5; x += 0.55) box(scene, [0.24, 0.14, 0.2], [x, 1.65, -1.5], mat('#cf5252'), false, false, -0.08);
  // Small attendant booth and EV bays.
  box(scene, [3.2, 2.4, 2.6], [-16.2, 1.1, -8.0], materials.building, true);
  box(scene, [2.4, 0.9, 0.08], [-16.2, 1.5, -6.66], materials.glass, false, false);
  box(scene, [3.45, 0.18, 2.85], [-16.2, 2.35, -8], mat('#e4b968'), false);
  plane(scene, 2.1, 3.25, 15.4, -8.05, 0.09, mat('#175b50', 0.65, { transparent: true, opacity: 0.8 }));
  plane(scene, 2.1, 3.25, 15.4, -4.45, 0.09, mat('#175b50', 0.65, { transparent: true, opacity: 0.8 }));
  box(scene, [0.16, 1.25, 0.18], [17.0, 0.63, -8.0], mat('#b7d0c9'), false);
  box(scene, [0.16, 1.25, 0.18], [17.0, 0.63, -4.45], mat('#b7d0c9'), false);
  createTree(-17.4, 9.5, 0.82); createTree(-12.6, 10.9, 0.7); createTree(13.6, 10.9, 0.75);
  createTree(17.1, 9.4, 0.85); createTree(-17.2, -10.6, 0.65); createTree(17.2, 10.1, 0.72);
  createLamp(-14.4, -6.25); createLamp(14.3, -6.25); createLamp(-14.4, 6.25); createLamp(14.3, 6.25);
  // Raised planting islands separating opposing parking bays.
  for (const x of [-11.25, -3.75, 3.75, 11.25]) {
    plane(scene, 1.12, 1.3, x, -6.25, -0.07, materials.turf);
    plane(scene, 1.12, 1.3, x, 6.25, -0.07, materials.turf);
  }
  void barrier;
}

createSceneBase();

function makeSlot(slot) {
  const { row, x, z: rowZ } = slot;
  const pad = plane(scene, 2.22, 3.28, x, rowZ, 0.065, materials.free.clone());
  pad.userData.slot = slot; slot.pad = pad; slot.padMaterials = { free: pad.material, busy: materials.busy.clone(), reserved: materials.reserved.clone(), focus: materials.focus.clone(), flagged: materials.flagged.clone() }; slotMeshes.push(pad);
  const borderMat = mat('#d5e0d0', 0.8, { transparent: true, opacity: 0.75 });
  const border = new THREE.Group(); scene.add(border); slot.edge = border;
  const zFront = rowZ + 1.62, zBack = rowZ - 1.62;
  for (const edgeX of [x - 1.12, x + 1.12]) box(border, [0.045, 0.018, 3.25], [edgeX, 0.105, rowZ], borderMat, false, false);
  box(border, [2.25, 0.018, 0.045], [x, 0.105, zBack], borderMat, false, false);
  // The aisle-facing end of a bay is left open.
  const cap = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.018, 0.045), borderMat);
  cap.position.set(x, 0.105, zFront); cap.userData.slot = slot; border.add(cap);
  // A small slot marker disc that reads as a curbside sensor.
  const sensor = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.045, 16), mat('#41d4a5', 0.4, { emissive: '#13795f', emissiveIntensity: 0.25 }));
  sensor.position.set(x + 0.82, 0.13, rowZ + (row < 2 ? 1.22 : -1.22)); sensor.userData.slot = slot; scene.add(sensor); slot.sensor = sensor;
}
slots.forEach(makeSlot);

function wheel(group, x, z, radius, width) {
  const wheelMesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 16), materials.wheel);
  wheelMesh.rotation.z = Math.PI / 2; wheelMesh.position.set(x, radius + 0.12, z); wheelMesh.castShadow = true; group.add(wheelMesh);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.38, radius * 0.38, width + 0.015, 12), mat('#9aaeb2', 0.32, { metalness: 0.65 }));
  hub.rotation.z = Math.PI / 2; hub.position.copy(wheelMesh.position); group.add(hub);
}
function carModel(color) {
  const group = new THREE.Group();
  const paint = mat(color, 0.3, { metalness: 0.25 });
  box(group, [1.42, 0.52, 2.42], [0, 0.48, 0], paint, true);
  box(group, [1.13, 0.52, 1.28], [0, 0.91, -0.08], paint, true);
  box(group, [1.04, 0.34, 0.08], [0, 0.98, 0.58], materials.glass, false, false);
  box(group, [1.04, 0.32, 0.08], [0, 0.96, -0.73], materials.glass, false, false);
  for (const wx of [-0.74, 0.74]) for (const wz of [-0.78, 0.78]) wheel(group, wx, wz, 0.33, 0.19);
  for (const hx of [-0.47, 0.47]) {
    box(group, [0.28, 0.1, 0.06], [hx, 0.48, 1.24], mat('#fff0bd', 0.28, { emissive: '#f7cb72', emissiveIntensity: 0.45 }), false, false);
    box(group, [0.25, 0.1, 0.055], [hx, 0.48, -1.24], mat('#ef6871', 0.35, { emissive: '#aa2436', emissiveIntensity: 0.25 }), false, false);
  }
  return group;
}
function motorModel(color, tricycle = false, bicycle = false) {
  const group = new THREE.Group();
  const paint = mat(color, 0.33, { metalness: 0.18 });
  const radius = bicycle ? 0.43 : 0.37;
  const wheelZ = bicycle ? [-0.78, 0.8] : (tricycle ? [-0.7, 0.72] : [-0.72, 0.78]);
  const front = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.075, 8, 18), materials.wheel);
  front.rotation.y = Math.PI / 2; front.position.set(0, radius + 0.12, wheelZ[1]); front.castShadow = true; group.add(front);
  const rear = front.clone(); rear.position.z = wheelZ[0]; group.add(rear);
  if (tricycle) {
    const rear2 = front.clone(); rear2.position.x = 0.43; rear2.position.z = wheelZ[0]; group.add(rear2);
    const rear3 = front.clone(); rear3.position.x = -0.43; rear3.position.z = wheelZ[0]; group.add(rear3);
    box(group, [1.05, 0.66, 1.2], [0, 0.72, -0.22], paint, true);
    box(group, [0.94, 0.48, 0.08], [0, 1.0, 0.39], materials.glass, false, false);
    box(group, [0.18, 0.48, 0.18], [0, 1.29, -0.15], paint, true);
  } else if (bicycle) {
    box(group, [0.11, 0.08, 1.16], [0, 0.62, -0.05], mat('#a8b9b7', 0.35, { metalness: 0.55 }), false);
    box(group, [0.42, 0.1, 0.2], [0, 0.88, 0.0], mat('#d5bb82'), false);
    box(group, [0.62, 0.07, 0.08], [0, 1.14, 0.66], mat('#b4d5d3'), false);
  } else {
    box(group, [0.66, 0.32, 1.0], [0, 0.62, -0.05], paint, true);
    box(group, [0.42, 0.3, 0.46], [0, 0.84, -0.12], materials.glass, false, false);
    box(group, [0.68, 0.16, 0.56], [0, 0.72, -0.61], mat('#263c42'), false);
    box(group, [0.72, 0.11, 0.27], [0, 0.46, -0.86], paint, true);
    box(group, [0.5, 0.1, 0.12], [0, 0.49, 0.82], mat('#fff1ba', 0.32, { emissive: '#ffe5a1', emissiveIntensity: 0.4 }), false, false);
    // handlebar, mirrors, and footboard make a recognizable scooter silhouette.
    box(group, [0.72, 0.06, 0.08], [0, 1.0, 0.8], mat('#c6d6d0', 0.35, { metalness: 0.4 }), false);
    for (const mx of [-0.44, 0.44]) box(group, [0.08, 0.16, 0.08], [mx, 1.13, 0.83], mat('#b9d1cc'), false);
  }
  return group;
}
function createVehicleVisual(slot, vehicle) {
  const color = vehicle.color || vehicleColors[Math.floor(Math.random() * vehicleColors.length)];
  const group = vehicle.type === 'R4' ? carModel(color) : motorModel(color, vehicle.type === 'R3', vehicle.type === 'SP');
  group.position.set(slot.x, 0.08, slot.z);
  // Face toward the aisle for each bay.
  group.rotation.y = slot.row === 0 || slot.row === 2 ? 0 : Math.PI;
  group.traverse(obj => { if (obj.isMesh && obj !== slot.pad) { obj.castShadow = true; obj.receiveShadow = true; } });
  scene.add(group); slot.group = group; vehicleGroups.set(slot.id, group);
  return group;
}
function createVehicle(slot, type, plate, color = vehicleColors[Math.floor(Math.random() * vehicleColors.length)], arrival = new Date()) {
  const vehicle = { type, plate, color, arrival, since: Date.now() };
  if (!occupySlot(slot, vehicle)) return false;
  createVehicleVisual(slot, vehicle);
  return true;
}

function removeVehicleGroup(slot) {
  if (!slot.group) return;
  scene.remove(slot.group);
  slot.group.traverse(obj => { if (obj.geometry) obj.geometry.dispose(); });
  slot.group = null;
  vehicleGroups.delete(slot.id);
}
function clearSecurityMarker(slot) {
  if (!slot.securityMarker) return;
  scene.remove(slot.securityMarker);
  slot.securityMarker.traverse(obj => {
    obj.geometry?.dispose();
    for (const material of (Array.isArray(obj.material) ? obj.material : [obj.material])) material?.dispose();
  });
  slot.securityMarker = null;
}
function setSecurityMarker(slot) {
  clearSecurityMarker(slot);
  const marker = new THREE.Group(); marker.position.set(slot.x, 2.15, slot.z);
  const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), new THREE.MeshStandardMaterial({ color:'#ffc15d', emissive:'#d36d13', emissiveIntensity:1.1, roughness:0.35 }));
  beacon.castShadow = true; marker.add(beacon);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.055, 8, 24), new THREE.MeshStandardMaterial({ color:'#ffd17b', emissive:'#ad5110', emissiveIntensity:0.55 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = -0.32; marker.add(ring);
  marker.userData.floaty = true; marker.userData.phase = slot.index; scene.add(marker); slot.securityMarker = marker;
}
function disposeQueueModel(group) {
  if (!group) return;
  scene.remove(group);
  const sharedMaterials = new Set(Object.values(materials));
  group.traverse(obj => {
    obj.geometry?.dispose();
    for (const material of (Array.isArray(obj.material) ? obj.material : [obj.material])) {
      if (material && !sharedMaterials.has(material)) material.dispose();
    }
  });
}
function refreshQueueModels() {
  for (const direction of ['entry','exit']) {
    queueModels[direction].forEach(disposeQueueModel);
    const queue = direction === 'entry' ? entryQueue : exitQueue;
    queueModels[direction] = queue.slice(0, 4).map((item, index) => {
      const group = item.type === 'R4' ? carModel(vehicleColors[(queueSeq + index) % vehicleColors.length]) : motorModel(vehicleColors[(queueSeq + index) % vehicleColors.length], item.type === 'R3', item.type === 'SP');
      group.position.set(-18.2, 0.08, direction === 'entry' ? -4.0 - index * 2.8 : 3.3 + index * 2.8);
      group.rotation.y = direction === 'entry' ? 0 : Math.PI;
      group.scale.setScalar(direction === 'exit' ? 0.94 : 1);
      group.traverse(obj => { if (obj.isMesh) { obj.castShadow = true; obj.receiveShadow = true; } });
      scene.add(group); return group;
    });
  }
}
function resetScenarioState() {
  manualTickets = []; manualTicketSeq = 0; trackedVehicle = null; trackingMessage = '';
  securityReports = []; securitySeq = 0; entryQueue = []; exitQueue = []; queueSeq = 0;
  entryLanes = 1; exitLanes = 1; eventConfig = null; eventDraft = { ...EVENT_PROFILES.cfd, offline:false, rain:false, gateFailure:false };
  refreshQueueModels();
  slots.forEach(slot => { clearSecurityMarker(slot); slot.securityFlag = null; slot.eventRole = null; });
}

function resetIntegrationState() {
  integrationFlow = null; integrationEvents = []; integrationSeq = 0; userTokenBalance = 12;
  padTotal = 0; jukirCommissionTotal = 0; operationsTotal = 0;
}
function recordRevenueSplit(amount) {
  const total = Number(amount) || 0;
  const pad = Math.round(total * 0.60);
  const jukir = Math.round(total * 0.25);
  const operations = total - pad - jukir;
  padTotal += pad; jukirCommissionTotal += jukir; operationsTotal += operations;
  return { pad, jukir, operations };
}

function seed(scenarioIndex = currentScenarioIndex) {
  resetIntegrationState();
  resetScenarioState();
  currentScenarioIndex = scenarioIndex;
  slots.forEach(slot => { removeVehicleGroup(slot); clearSecurityMarker(slot); slot.securityFlag = null; slot.state = 'free'; slot.vehicle = null; slot.reservation = null; });
  revenue = 0;
  const scenario = makeScenario(slots, scenarioIndex);
  scenario.vehicles.forEach(item => createVehicle(
    slots[item.slotIndex], item.type, item.plate, vehicleColors[item.colorIndex], new Date(item.arrival)
  ));
  scenario.reservations.forEach(item => reserveSlot(slots[item.slotIndex], { code: item.code, label: item.label }));
  revenue = scenario.revenue;
  padTotal = Math.round(revenue * 0.60);
  jukirCommissionTotal = Math.round(revenue * 0.25);
  operationsTotal = revenue - padTotal - jukirCommissionTotal;
  logEvent('Masuk', `Simulasi dimulai · ${scenario.vehicles.length} kendaraan sudah berada di zona.`, 'in');
  logEvent('Reservasi', `${scenario.reservations.length} petak memiliki reservasi aktif.`, 'reserve');
  updateUI();
}

function visibleType(type) { return currentFilter === 'ALL' || currentFilter === type; }
function updateSlotVisual(slot) {
  if (slot.securityFlag?.status === 'reported') slot.pad.material = slot.padMaterials.flagged;
  else if (slot.state === 'occupied') slot.pad.material = slot.padMaterials.busy;
  else if (slot.state === 'reserved') slot.pad.material = slot.padMaterials.reserved;
  else slot.pad.material = (selectedSlot === slot) ? slot.padMaterials.focus : slot.padMaterials.free;
  slot.pad.material.needsUpdate = true;
  slot.sensor.material.color.set(slot.securityFlag?.status === 'reported' ? '#ffb347' : slot.state === 'occupied' ? '#f16d7d' : slot.state === 'reserved' ? '#ffc86b' : '#55e0b5');
  slot.sensor.material.emissive.set(slot.securityFlag?.status === 'reported' ? '#8b4c09' : slot.state === 'occupied' ? '#7b1827' : slot.state === 'reserved' ? '#6a4612' : '#13795f');
  const matches = !slot.vehicle || visibleType(slot.vehicle.type);
  slot.pad.material.opacity = matches ? (slot.state === 'free' ? 0.42 : 0.5) : 0.12;
  if (slot.group) slot.group.visible = matches;
  slot.sensor.visible = matches || slot.state === 'free';
}
function counts() { return summarizeSlots(slots); }
function money(n) { return 'Rp ' + Math.round(n).toLocaleString('id-ID'); }
function updateUI() {
  const c = counts();
  $('stat-total').textContent = c.total;
  $('stat-active').textContent = c.active;
  $('stat-free').textContent = c.free;
  $('stat-revenue').textContent = money(revenue);
  $('occ-count').textContent = `${c.occupied} / ${c.total}`;
  const pct = Math.round(c.occupied / c.total * 100);
  $('occ-pct').textContent = pct;
  $('occ-bar').style.width = `${pct}%`;
  $('occ-sub').textContent = `${c.free} kosong · ${c.reserved} reservasi · ${c.active} kendaraan aktif`;
  $('zone-caption').textContent = $('zone-select').selectedOptions[0].textContent.replace(' · ', ' · ');
  slots.forEach(updateSlotVisual);
  renderIntegration();
  renderScenarios();
}
function logEvent(title, desc, kind = 'in') {
  const row = document.createElement('div'); row.className = 'event';
  const icon = document.createElement('span'); icon.className = `event-icon ${kind === 'out' ? 'out' : ''}`; icon.textContent = kind === 'out' ? '↗' : kind === 'reserve' ? '◷' : '↓';
  const text = document.createElement('span'); text.textContent = `${title} · ${desc}`;
  const time = document.createElement('time'); time.textContent = new Intl.DateTimeFormat('id-ID', { hour:'2-digit', minute:'2-digit' }).format(new Date());
  row.append(icon, text, time); $('activity-list').prepend(row);
  while ($('activity-list').children.length > 12) $('activity-list').lastElementChild.remove();
}
function showToast(text) {
  $('toast').textContent = text; $('toast').classList.add('show'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2500);
}
function addIntegrationEvent(role, description) {
  integrationEvents.unshift({ role, description, time: new Date() });
  integrationEvents = integrationEvents.slice(0, 12);
  renderIntegration();
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
}
function integrationStatus() {
  return ({
    qr_ready: 'QR dibuat · menunggu scan Jukir',
    active: 'Check-In aktif · sesi parkir berjalan',
    admin_verified: 'Sesi direkonsiliasi Admin Lahan',
    pemda_verified: 'Rekap tercatat pada dashboard Pemda',
    completed: 'Check-Out selesai · petak tersedia',
    cancelled: 'QR dibatalkan · petak tersedia',
  })[integrationFlow?.stage] || 'Belum ada transaksi demo';
}
function flowFacts() {
  if (!integrationFlow) return { slot: '—', plate: '—', code: '—', type: '—' };
  return { slot: integrationFlow.slot.id, plate: integrationFlow.plate, code: integrationFlow.sessionCode || integrationFlow.code, type: typeNames[integrationFlow.type] };
}
function rolePanelMarkup() {
  const flow = integrationFlow, facts = flowFacts(), status = escapeHtml(integrationStatus());
  const zoneName = escapeHtml($('zone-select').selectedOptions[0].textContent);
  const countsNow = counts();
  const openSlots = slots.filter(slot => slot.state === 'free');
  const slotOptions = openSlots.map(slot => `<option value="${slot.id}"${slot === selectedSlot ? ' selected' : ''}>${slot.id}</option>`).join('');
  const detail = flow ? `${escapeHtml(facts.plate)} · ${escapeHtml(facts.type)} · Petak ${escapeHtml(facts.slot)} · ${escapeHtml(zoneName)}` : 'Belum ada sesi lintas aplikasi. Mulai dari Aplikasi User untuk membuat QR demo.';
  const qrMarkup = flow && flow.stage === 'qr_ready'
    ? `<div class="role-qr"><div id="integration-qr" aria-label="QR transaksi demo"></div><div><strong>${escapeHtml(flow.code)}</strong><p>QR lokal untuk simulasi check-in. Tidak memuat pembayaran atau data live.</p></div></div>` : '';
  let content = '';
  if (integrationRole === 'user') {
    content = `<h4>📱 Aplikasi User · Reservasi &amp; token</h4><p>Buat QR demo pada petak kosong. Token hanya saldo contoh di browser ini.</p>
      <div class="role-kpis"><div class="role-kpi"><small>Saldo demo</small><strong>${userTokenBalance} token</strong></div><div class="role-kpi"><small>Status transaksi</small><strong>${status}</strong></div><div class="role-kpi"><small>Tarif</small><strong>${flow ? money(flow.fareRp) : 'Saat check-in'}</strong></div></div>
      ${flow ? `<div class="role-detail">${detail} · ${escapeHtml(flow.sessionCode || flow.code)}</div>${qrMarkup}${['completed','cancelled'].includes(flow.stage) ? `<div class="role-action-row"><select id="integration-type" aria-label="Jenis kendaraan"><option value="R2">Motor · 1 token</option><option value="R3">Roda 3 · 2 token</option><option value="R4">Mobil · 3 token</option><option value="SP">Sepeda · gratis</option></select><select id="integration-slot" aria-label="Pilih petak">${slotOptions}</select><button class="primary-btn" type="button" data-integration-action="create">＋ Buat transaksi berikutnya</button></div>` : ''}` : `<div class="role-action-row"><select id="integration-type" aria-label="Jenis kendaraan"><option value="R2">Motor · 1 token</option><option value="R3">Roda 3 · 2 token</option><option value="R4">Mobil · 3 token</option><option value="SP">Sepeda · gratis</option></select><select id="integration-slot" aria-label="Pilih petak">${slotOptions}</select><button class="primary-btn" type="button" data-integration-action="create">＋ Buat QR demo</button></div>`}`;
  } else if (integrationRole === 'jukir') {
    const canCheckIn = flow?.stage === 'qr_ready', canCheckOut = ['active','admin_verified','pemda_verified'].includes(flow?.stage);
    content = `<h4>📷 Aplikasi Jukir · Scan &amp; sesi</h4><p>Simulasikan scan QR yang sama, lalu lakukan check-out untuk melepas petak.</p>
      <div class="role-kpis"><div class="role-kpi"><small>Status sesi</small><strong>${status}</strong></div><div class="role-kpi"><small>Jukir · estimasi</small><strong>${money(flow?.jukirRp || 0)}</strong></div><div class="role-kpi"><small>Token User</small><strong>${flow ? flow.tokenCharged : '—'}</strong></div></div>
      <div class="role-detail">${detail}${flow?.sessionCode ? ` · Sesi ${escapeHtml(flow.sessionCode)}` : ''}</div><div class="role-action-row">${canCheckIn ? '<button class="primary-btn" type="button" data-integration-action="scan">▦ Simulasikan Scan &amp; Check-In</button>' : ''}${canCheckOut ? '<button class="soft-btn" type="button" data-integration-action="checkout">↗ Check-Out</button>' : ''}${!flow ? '<span class="role-detail">Menunggu QR dibuat oleh User App.</span>' : ''}</div>`;
  } else if (integrationRole === 'admin') {
    content = `<h4>🅿 Dashboard Admin Lahan · Rekonsiliasi</h4><p>Pantau okupansi dan pendapatan zona yang sama; validasi sesi demo sebelum rekap Pemda.</p>
      <div class="role-kpis"><div class="role-kpi"><small>Okupansi</small><strong>${countsNow.occupied}/${countsNow.total} · ${Math.round(countsNow.occupied / countsNow.total * 100)}%</strong></div><div class="role-kpi"><small>PAD demo</small><strong>${money(padTotal)}</strong></div><div class="role-kpi"><small>Pendapatan transaksi</small><strong>${money(flow?.fareRp || 0)}</strong></div></div>
      <div class="role-detail">${detail}<br>Status lintas aplikasi: ${status}.<br>Pembagian demo transaksi: PAD ${money(flow?.padRp || 0)} · Jukir ${money(flow?.jukirRp || 0)} · Operasional ${money(flow?.operationsRp || 0)} (asumsi demo 60/25/sisa).</div>
      <div class="role-action-row">${flow?.stage === 'active' ? '<button class="primary-btn" type="button" data-integration-action="reconcile">✓ Rekonsiliasi sesi</button>' : ''}${!flow ? '<span class="role-detail">Belum ada sesi untuk direkonsiliasi.</span>' : ''}</div>`;
  } else {
    content = `<h4>🏛 Super Admin Pemda · Ringkasan &amp; audit</h4><p>Rekap PAD berasal dari transaksi simulasi pada zona terpilih; bukan data penerimaan resmi.</p>
      <div class="role-kpis"><div class="role-kpi"><small>PAD demo terkumpul</small><strong>${money(padTotal)}</strong></div><div class="role-kpi"><small>Komisi jukir</small><strong>${money(jukirCommissionTotal)}</strong></div><div class="role-kpi"><small>Operasional</small><strong>${money(operationsTotal)}</strong></div></div>
      <div class="role-detail">Zona: ${zoneName}<br>${detail}<br>Status audit: ${status}. Tarif dan alokasi 60% PAD / 25% jukir / sisa operasional hanya asumsi demo, bukan kebijakan resmi.</div>
      <div class="role-action-row">${flow?.stage === 'admin_verified' ? '<button class="primary-btn" type="button" data-integration-action="acknowledge">✓ Catat pada rekap demo</button>' : ''}${!flow ? '<span class="role-detail">Ringkasan seed zona ditampilkan; buat transaksi User untuk mencoba jejak audit.</span>' : ''}</div>`;
  }
  return content;
}
function renderIntegration() {
  const panel = $('role-panel');
  if (!panel) return;
  panel.innerHTML = rolePanelMarkup();
  const stepRole = ({ user:'user', jukir:'jukir', admin:'admin', pemda:'pemda' })[integrationRole];
  document.querySelectorAll('[data-role-tab]').forEach(tab => {
    const active = tab.dataset.roleTab === integrationRole;
    tab.classList.toggle('active', active); tab.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('[data-flow-step]').forEach(step => {
    const order = ['user','jukir','admin','pemda'];
    const activeIndex = order.indexOf(stepRole), index = order.indexOf(step.dataset.flowStep);
    step.classList.toggle('active', index === activeIndex);
    step.classList.toggle('done', Boolean(integrationFlow) && index < (integrationFlow.stage === 'qr_ready' ? 1 : integrationFlow.stage === 'active' ? 2 : integrationFlow.stage === 'admin_verified' ? 3 : 4));
  });
  const feed = $('integration-feed');
  if (integrationEvents.length) {
    feed.replaceChildren(...integrationEvents.map(event => {
      const row = document.createElement('div'); row.className = 'feed-row';
      const role = document.createElement('span'); role.className = 'feed-role'; role.textContent = event.role;
      const text = document.createElement('span'); text.textContent = `${event.description} · ${new Intl.DateTimeFormat('id-ID',{hour:'2-digit',minute:'2-digit'}).format(event.time)}`;
      row.append(role, text); return row;
    }));
  } else {
    const empty = document.createElement('div'); empty.className = 'feed-empty';
    empty.textContent = 'Aktivitas lintas-app akan tercatat di sini, mulai dari QR User hingga ringkasan PAD.';
    feed.replaceChildren(empty);
  }
  const qrTarget = $('integration-qr');
  if (qrTarget && flowForQr()) {
    try {
      const qr = window.qrcode(0, 'M'); qr.addData(`SIPARKIR-DEMO|${integrationFlow.code}|${integrationFlow.zone}|${integrationFlow.slot.id}|${integrationFlow.type}|${integrationFlow.plate}`);
      qr.make(); qrTarget.innerHTML = qr.createSvgTag(2, 4, { text: 'QR transaksi simulasi SI-PARKIR' });
    } catch (error) { qrTarget.textContent = 'QR tidak dapat dibuat pada browser ini.'; console.warn('QR lokal gagal dibuat.', error); }
  }
}
function flowForQr() { return integrationFlow?.stage === 'qr_ready'; }
function queueWaitText(count, lanes, secondsPerVehicle = 45) {
  if (!count) return 'tidak ada antrean';
  if (lanes <= 0) return 'menunggu gerbang pulih';
  return `±${estimateQueueWait(count, lanes, secondsPerVehicle)} detik`;
}
function scenarioPanelMarkup() {
  const plates = slots.filter(slot => slot.state === 'occupied').map(slot => escapeHtml(slot.vehicle.plate));
  const ticketRows = manualTickets.slice(-8).reverse().map(ticket => `<div class="scenario-row"><span><strong>${escapeHtml(ticket.code)}</strong> · ${escapeHtml(ticket.plate)} · Petak ${escapeHtml(ticket.slot.id)} · ${ticket.status === 'active' ? 'aktif' : 'selesai'}</span>${ticket.status === 'active' ? `<button type="button" class="primary-btn" data-scenario-action="finish-ticket" data-ticket-id="${escapeHtml(ticket.id)}">Validasi tiket &amp; keluar</button>` : '<span>✓ selesai</span>'}</div>`).join('');
  if (scenarioTab === 'no-phone') {
    return `<h4>Pengunjung lupa ponsel atau tidak memiliki ponsel</h4><p class="scenario-copy">Jalur alternatif berbantuan petugas: catat jenis dan nomor kendaraan, berikan tiket kertas berkode, lalu cocokkan tiket/plat saat keluar. Jangan meminta PIN, OTP, atau akses akun pengguna. Semua tiket berikut hanya data demo.</p>
      <div class="scenario-grid"><div class="scenario-block"><h5>Check-in manual oleh petugas</h5><div class="scenario-controls"><select id="manual-vehicle-type" aria-label="Jenis kendaraan tiket manual"><option value="R2">Motor · Roda 2</option><option value="R3">Kendaraan roda 3</option><option value="R4">Mobil · Roda 4</option><option value="SP">Sepeda</option></select><input id="manual-plate" maxlength="14" autocomplete="off" placeholder="Plat (opsional, contoh S 1234 AB)" aria-label="Nomor plat untuk tiket manual"><button class="primary-btn" type="button" data-scenario-action="issue-manual">＋ Terbitkan tiket &amp; parkir</button></div><div class="scenario-note">Jika plat tidak diisi, nomor demo dibuat otomatis. Petugas tetap harus mengonfirmasi kendaraan dan memberi bukti parkir fisik.</div></div>
      <div class="scenario-block"><h5>Tiket manual aktif / riwayat</h5><div class="scenario-list">${ticketRows || '<div class="feed-empty">Belum ada tiket manual. Coba terbitkan tiket tanpa ponsel.</div>'}</div></div></div>`;
  }
  if (scenarioTab === 'find') {
    const result = trackedVehicle ? `<div class="scenario-result">Kendaraan <strong>${escapeHtml(trackedVehicle.plate)}</strong> ditemukan di <strong>${escapeHtml($('zone-select').selectedOptions[0].textContent)}</strong>, petak <strong>${escapeHtml(trackedVehicle.slot.id)}</strong> · baris ${escapeHtml(trackedVehicle.slot.id.split('-')[0])}. Tampilan 3D diarahkan ke petak tersebut.</div>` : trackingMessage ? `<div class="scenario-note warn">${escapeHtml(trackingMessage)}</div>` : '<div class="scenario-note">Pilih plat dari daftar kendaraan yang sedang parkir, lalu tekan “Cari lokasi”. Tidak ada GPS ponsel yang dibaca.</div>';
    return `<h4>Temukan kendaraan dari aplikasi User</h4><p class="scenario-copy">Simulasi fitur “kendaraan saya”: User mencari berdasarkan plat/tiket yang terhubung ke sesi parkir, lalu aplikasi menunjukkan zona dan petak. Lokasi berasal dari catatan petak/sensor parkir demo, bukan pelacakan GPS atau pelacakan orang.</p><div class="scenario-controls"><input id="track-plate" list="track-plate-options" maxlength="14" autocomplete="off" placeholder="Pilih atau ketik plat kendaraan" aria-label="Plat kendaraan yang dicari"><datalist id="track-plate-options">${plates.map(plate => `<option value="${plate}"></option>`).join('')}</datalist><button class="primary-btn" type="button" data-scenario-action="track">⌖ Cari lokasi kendaraan</button></div>${result}`;
  }
  if (scenarioTab === 'security') {
    const reportRows = securityReports.slice(-6).reverse().map(report => {
      const stateLabel = report.status === 'reported' ? 'Perlu verifikasi' : report.status === 'escalated' ? 'Dirujuk · menunggu tindak lanjut' : report.status === 'vehicle_exited_unverified' ? 'Kendaraan keluar · belum terverifikasi' : report.status === 'followed_up' ? 'Tindak lanjut dicatat' : 'Identitas tervalidasi';
      const actions = report.status === 'reported'
        ? `<button type="button" data-scenario-action="resolve-report" data-case-id="${escapeHtml(report.caseId)}">Identitas tervalidasi</button><button type="button" class="primary-btn" data-scenario-action="escalate-report" data-case-id="${escapeHtml(report.caseId)}">Rujuk ke petugas berwenang</button>`
        : report.status === 'escalated' ? `<button type="button" class="primary-btn" data-scenario-action="close-escalation" data-case-id="${escapeHtml(report.caseId)}">Catat tindak lanjut selesai</button>` : '<span>✓ tercatat</span>';
      return `<div class="scenario-row"><span><strong>${escapeHtml(report.caseId)}</strong> · Plat ${escapeHtml(report.reportedPlate)} · ${escapeHtml(report.reason)} · ${stateLabel}${report.slot ? ` · Petak ${escapeHtml(report.slot.id)}` : ' · Tidak ditemukan di zona demo'}</span>${actions}</div>`;
    }).join('');
    return `<h4>Laporan kendaraan yang dicurigai / dilaporkan hilang</h4><p class="scenario-copy">Buat laporan untuk diuji alur eskalasi. “Mencurigakan” bukan bukti pencurian: cocokkan identitas, dokumen, nomor rangka/mesin oleh petugas berwenang, jaga rekaman akses, dan hubungi pemilik/pihak berwenang sesuai SOP. Jangan menghadang atau menuduh pengemudi hanya berdasarkan kecocokan plat.</p><div class="scenario-grid"><div class="scenario-block"><h5>Catat indikasi (demo)</h5><div class="scenario-controls"><input id="security-plate" list="security-plate-options" maxlength="14" autocomplete="off" placeholder="Plat yang dilaporkan" aria-label="Plat kendaraan yang dilaporkan"><datalist id="security-plate-options">${plates.map(plate => `<option value="${plate}"></option>`).join('')}</datalist><select id="security-reason" aria-label="Alasan laporan"><option>Laporan kehilangan dari pemilik</option><option>Ketidaksesuaian identitas kendaraan</option><option>Verifikasi rutin oleh petugas</option></select><button class="primary-btn" type="button" data-scenario-action="report-security">⚑ Catat laporan lokal</button></div><div class="scenario-note warn">Penanda amber di peta berarti “perlu pemeriksaan”, bukan vonis. Tidak ada notifikasi polisi atau laporan live yang dikirim.</div></div><div class="scenario-block"><h5>Kasus &amp; tindak lanjut</h5><div class="scenario-list">${reportRows || '<div class="feed-empty">Belum ada laporan simulasi.</div>'}</div></div></div>`;
  }
  if (scenarioTab === 'event') {
    const profileOptions = Object.values(EVENT_PROFILES).map(profile => `<option value="${profile.id}"${eventDraft.id === profile.id ? ' selected' : ''}>${escapeHtml(profile.name)}</option>`).join('');
    const serviceSeconds = eventDraft.serviceSeconds * (eventDraft.offline ? 1.5 : 1) * (eventDraft.rain ? 1.35 : 1);
    const demand = calculateEventDemand({ ...eventDraft, serviceSeconds });
    const actualEntryLanes = Math.max(0, eventDraft.entryLanes - (eventDraft.gateFailure ? 1 : 0));
    const usableBays = Math.max(0, 48 - eventDraft.emergencyBays);
    const gateCapacity = actualEntryLanes * demand.serviceCapacity;
    const projectedBacklog = Math.max(0, demand.peakVehicles - Math.min(usableBays, gateCapacity));
    const profile = EVENT_PROFILES[eventDraft.id] || EVENT_PROFILES.cfd;
    const stressText = [eventDraft.offline ? 'Jaringan/QR mati → alihkan ke tiket manual; waktu layanan naik.' : '', eventDraft.rain ? 'Hujan → waktu layanan dan risiko pejalan kaki meningkat.' : '', eventDraft.gateFailure ? 'Satu gerbang tidak berfungsi → kapasitas lajur masuk/keluar berkurang.' : ''].filter(Boolean).join(' ');
    const activeText = eventConfig ? `<div class="scenario-result"><strong>${escapeHtml(eventConfig.name)} sedang aktif pada peta 3D.</strong> ${eventConfig.emergencyBays} petak disisihkan untuk darurat/operasi; lajur aktif ${eventConfig.actualEntryLanes} masuk dan ${eventConfig.actualExitLanes} keluar. Lonjakan simulasi akan mengisi antrean dan tetap menunggu bila lahan penuh.</div>` : '';
    const eventField = (id,label,value,min,max) => `<label class="event-field"><span>${label}</span><input id="${id}" type="number" min="${min}" max="${max}" value="${value}"></label>`;
    const eventFields = `<div class="event-fields"><label class="event-field"><span>Preset event</span><select id="event-profile">${profileOptions}</select></label>${eventField('event-visitors','Pengunjung diperkirakan',eventDraft.visitors,0,5000)}${eventField('event-peak','Datang pada puncak (%)',eventDraft.peakSharePct,0,100)}${eventField('event-vehicle-rate','Kendaraan / 100 orang',eventDraft.vehicleRatePer100,0,100)}${eventField('event-window','Durasi puncak (menit)',eventDraft.peakWindowMinutes,5,180)}${eventField('event-service','Layanan per kendaraan (detik)',eventDraft.serviceSeconds,10,300)}${eventField('event-emergency','Petak darurat/operasi',eventDraft.emergencyBays,1,8)}${eventField('event-entry-lanes','Lajur masuk',eventDraft.entryLanes,1,4)}${eventField('event-exit-lanes','Lajur keluar',eventDraft.exitLanes,1,4)}${eventField('event-motor-share','Kendaraan roda 2 (%)',eventDraft.motorcycleSharePct,0,100)}<label class="event-check"><input id="event-offline" type="checkbox" ${eventDraft.offline ? 'checked' : ''}> QR/jaringan mati</label><label class="event-check"><input id="event-rain" type="checkbox" ${eventDraft.rain ? 'checked' : ''}> Hujan / area licin</label><label class="event-check"><input id="event-gate-failure" type="checkbox" ${eventDraft.gateFailure ? 'checked' : ''}> Satu gerbang gagal</label></div>`;
    return `<h4>Mode perencanaan event · skenario what-if</h4><p class="scenario-copy">Pilih profil Car Free Day, pernikahan, atau bazar/konser; ubah asumsi kedatangan puncak, petak darurat, dan lajur. Ini alat eksplorasi, bukan rekomendasi kapasitas final—angka harus diganti hasil survei venue, rekayasa lalu lintas, dan persetujuan pihak berwenang.</p>
      <div class="scenario-grid"><div class="scenario-block"><h5>Asumsi &amp; skenario terburuk</h5>${eventFields}
      <div class="scenario-note">${escapeHtml(profile.description)} Masukkan nilai venue sendiri; angka profil hanya contoh eksplorasi, bukan data lapangan.</div><div class="scenario-controls" style="margin-top:9px"><button class="primary-btn" type="button" data-scenario-action="apply-event">▶ Terapkan Event Mode</button><button class="soft-btn" type="button" data-scenario-action="event-wave" ${eventConfig ? '' : 'disabled'}>Simulasikan gelombang puncak</button><button class="soft-btn" type="button" data-scenario-action="event-queues">Buka tab antrean</button></div></div>
      <div class="scenario-block"><h5>Proyeksi puncak · angka simulasi</h5><div class="event-projection"><div><small>Perkiraan kendaraan total</small><strong>${demand.totalVehicles}</strong></div><div><small>Datang pada window puncak</small><strong>${demand.peakVehicles}</strong></div><div><small>Petak normal tersedia</small><strong>${usableBays} / 48</strong></div><div><small>Lajur masuk saat ini</small><strong>${actualEntryLanes}</strong></div><div><small>Lajur minimal teoretis</small><strong>${demand.requiredLanes}</strong></div><div><small>Antrean terproyeksi</small><strong class="${projectedBacklog ? 'risk-value' : ''}">${projectedBacklog}</strong></div></div><div class="scenario-note ${projectedBacklog ? 'warn' : ''}">${projectedBacklog ? `Skenario ini melebihi kapasitas gabungan lahan/gerbang: sekitar ${projectedBacklog} kendaraan tertahan. Siapkan area limpahan resmi dan komunikasi kapasitas sebelum hari-H.` : 'Estimasi permintaan puncak berada di bawah kapasitas model. Tetap validasi akses darurat, drop-off, dan arus pejalan kaki.'} Asumsi: ${Math.round(serviceSeconds)} detik/kendaraan/lajur.</div>${stressText ? `<div class="scenario-note warn">${escapeHtml(stressText)}</div>` : ''}${activeText}</div></div>
      <div class="scenario-note warn">Jangan parkir di jalur ambulans/pemadam atau jalur evakuasi. Car Free Day wajib menghormati penutupan jalan dan ruang pejalan kaki; pernikahan perlu area drop-off terpisah. Titik kumpul, kapasitas legal, dan rute darurat harus disahkan pemilik venue/instansi sebelum operasional.</div>`;
  }
  const entryRows = entryQueue.length ? entryQueue.slice(0,6).map((item,index) => `<div class="queue-car">${index + 1}. ${escapeHtml(item.plate)} <span>· ${escapeHtml(item.type)}</span></div>`).join('') : '<span class="feed-empty">Antrean masuk kosong</span>';
  const exitRows = exitQueue.length ? exitQueue.slice(0,6).map((item,index) => `<div class="queue-car">${index + 1}. ${escapeHtml(item.plate)} <span>· ${escapeHtml(item.slot.id)}</span></div>`).join('') : '<span class="feed-empty">Antrean keluar kosong</span>';
  const capacity = counts();
  const fullWarning = capacity.free === 0 ? '<div class="scenario-note warn">Zona penuh: tahan check-in baru, informasikan kapasitas, arahkan pengunjung ke zona alternatif, dan prioritaskan arus keluar.</div>' : capacity.free <= 5 ? '<div class="scenario-note warn">Kapasitas hampir penuh: periksa okupansi dan jangan lepaskan antrean masuk melebihi jumlah petak kosong.</div>' : '<div class="scenario-note">SOP lonjakan: pra-validasi tiket/plat, buka lajur tambahan bila aman, arahkan kendaraan berurutan ke petak kosong, dan hentikan penerimaan bila zona penuh.</div>';
  return `<h4>Penumpukan kendaraan di pintu masuk / keluar</h4><p class="scenario-copy">Tambahkan kendaraan ke antrean virtual yang tampak di lajur gerbang 3D. Satu kali “Layani antrean” mewakili satu pulsa layanan; ubah jumlah lajur demo (0–4) untuk melihat kapasitas pelayanan berubah. Estimasi waktu memakai asumsi simulasi 45 detik per kendaraan per lajur, bukan SLA nyata.</p>
    <div class="queue-columns"><div class="queue-lane"><div class="queue-lane-head"><strong>↘ Pintu masuk</strong><span class="queue-count">${entryQueue.length} menunggu · ${entryLanes} lajur</span></div><div class="queue-list">${entryRows}</div><div class="queue-estimate">Estimasi tunggu demo: ${queueWaitText(entryQueue.length,entryLanes,eventConfig?.serviceSeconds || 45)} · kapasitas kosong ${capacity.free} petak</div><div class="scenario-controls" style="margin-top:8px"><button class="soft-btn" type="button" data-scenario-action="entry-one">+1 kendaraan</button><button class="soft-btn" type="button" data-scenario-action="entry-wave">Lonjakan +5</button><button class="soft-btn" type="button" data-scenario-action="entry-lanes">Lajur: ${entryLanes} → ${entryLanes >= 4 ? 1 : entryLanes + 1}</button><button class="primary-btn" type="button" data-scenario-action="serve-entry" ${entryQueue.length ? '' : 'disabled'}>Layani antrean</button></div></div>
    <div class="queue-lane"><div class="queue-lane-head"><strong>↗ Pintu keluar</strong><span class="queue-count">${exitQueue.length} menunggu · ${exitLanes} lajur</span></div><div class="queue-list">${exitRows}</div><div class="queue-estimate">Estimasi tunggu demo: ${queueWaitText(exitQueue.length,exitLanes,eventConfig?.serviceSeconds || 45)} · ${capacity.active} kendaraan di zona</div><div class="scenario-controls" style="margin-top:8px"><button class="soft-btn" type="button" data-scenario-action="exit-one">+1 kendaraan keluar</button><button class="soft-btn" type="button" data-scenario-action="exit-wave">Lonjakan +3</button><button class="soft-btn" type="button" data-scenario-action="exit-lanes">Lajur: ${exitLanes} → ${exitLanes >= 4 ? 1 : exitLanes + 1}</button><button class="primary-btn" type="button" data-scenario-action="serve-exit" ${exitQueue.length ? '' : 'disabled'}>Layani antrean</button></div></div></div>${fullWarning}<div class="scenario-note">Kendaraan yang belum dilayani tetap menunggu; check-in tidak dipaksakan ke petak terisi. Pada situasi riil, petugas harus mengikuti prosedur keselamatan, akses darurat, dan arahan pengelola.</div>`;
}
function renderScenarios() {
  const panel = $('scenario-panel');
  if (!panel) return;
  panel.innerHTML = scenarioPanelMarkup();
  document.querySelectorAll('[data-scenario-tab]').forEach(tab => {
    const active = tab.dataset.scenarioTab === scenarioTab;
    tab.classList.toggle('active', active); tab.setAttribute('aria-selected', String(active));
  });
}
function setIntegrationRole(role) { integrationRole = role; renderIntegration(); }
function runIntegrationAction(action) {
  if (action === 'create') {
    if (integrationFlow && !['completed','cancelled'].includes(integrationFlow.stage)) { showToast('Selesaikan atau batalkan transaksi demo yang sedang berjalan.'); return; }
    const slotId = $('integration-slot')?.value;
    const slot = slots.find(item => item.id === slotId) || pickFree();
    const type = $('integration-type')?.value || 'R2';
    const code = `QR-${Date.now().toString(36).toUpperCase()}-${String(++integrationSeq).padStart(2,'0')}`;
    const result = createCrossAppFlow(slot, { code, type, plate: plateFor(type), zone: $('zone-select').selectedOptions[0].textContent, now: Date.now() });
    if (!result.ok) { showToast(result.error === 'SLOT_UNAVAILABLE' ? 'Petak tidak kosong; pilih petak lain.' : 'QR demo tidak dapat dibuat.'); renderIntegration(); return; }
    integrationFlow = result.flow; selectedSlot = slot;
    addIntegrationEvent('USER', `QR ${code} dibuat untuk ${integrationFlow.plate} di petak ${slot.id}; saldo ${userTokenBalance} token.`);
    logEvent('QR User', `${code} · petak ${slot.id} menunggu scan Jukir.`, 'reserve');
    showSelection(slot); updateUI(); setIntegrationRole('user'); showToast(`QR demo dibuat · ${slot.id}`);
  } else if (action === 'scan' && integrationFlow) {
    const sessionCode = `SES-${Date.now().toString(36).toUpperCase()}`;
    const result = scanCrossAppFlow(integrationFlow, userTokenBalance, sessionCode);
    if (!result.ok) { showToast(result.error === 'INSUFFICIENT_TOKEN' ? `Saldo kurang · perlu ${result.due} token.` : 'QR tidak dapat diproses pada status ini.'); return; }
    userTokenBalance = result.tokenBalance; revenue += result.fareRp;
    padTotal += result.padRp; jukirCommissionTotal += result.jukirRp; operationsTotal += result.operationsRp;
    createVehicleVisual(integrationFlow.slot, result.vehicle);
    addIntegrationEvent('JUKIR', `QR ${integrationFlow.code} dipindai · Check-In ${sessionCode} · tarif ${money(result.fareRp)}.`);
    logEvent('Check-In Jukir', `${integrationFlow.plate} · sesi ${sessionCode} · ${money(result.fareRp)}`, 'in');
    updateUI(); showToast(`Check-In berhasil · ${sessionCode}`);
  } else if (action === 'reconcile' && integrationFlow) {
    const result = reconcileCrossAppFlow(integrationFlow);
    if (!result.ok) return;
    addIntegrationEvent('ADMIN LAHAN', `Sesi ${integrationFlow.sessionCode} diverifikasi · okupansi ${counts().occupied}/${counts().total} · PAD demo ${money(padTotal)}.`);
    updateUI(); showToast('Sesi direkonsiliasi oleh Admin Lahan.');
  } else if (action === 'acknowledge' && integrationFlow) {
    const result = acknowledgePemdaFlow(integrationFlow);
    if (!result.ok) return;
    addIntegrationEvent('SUPER ADMIN', `Rekap PAD demo ${money(integrationFlow.padRp)} dicatat untuk audit zona ${integrationFlow.zone}.`);
    updateUI(); showToast('Rekap demo Pemda diperbarui.');
  } else if (action === 'checkout' && integrationFlow) {
    const result = completeCrossAppFlow(integrationFlow);
    if (!result.ok) { showToast('Sesi tidak aktif atau sudah Check-Out.'); return; }
    removeVehicleGroup(integrationFlow.slot);
    addIntegrationEvent('JUKIR', `Check-Out ${integrationFlow.sessionCode} selesai; status User, Admin, dan PEMDA ikut diperbarui.`);
    logEvent('Check-Out Jukir', `${integrationFlow.plate} · petak ${integrationFlow.slot.id} kembali kosong.`, 'out');
    selectedSlot = integrationFlow.slot; updateUI(); showSelection(integrationFlow.slot); showToast('Check-Out selesai · semua tampilan tersinkron.');
  }
}
$('role-panel').addEventListener('click', event => { const button = event.target.closest('[data-integration-action]'); if (button) runIntegrationAction(button.dataset.integrationAction); });
document.querySelectorAll('[data-role-tab]').forEach(tab => tab.addEventListener('click', () => setIntegrationRole(tab.dataset.roleTab)));
document.querySelectorAll('[data-flow-step]').forEach(step => step.addEventListener('click', () => setIntegrationRole(step.dataset.flowStep)));
document.querySelectorAll('[data-scenario-tab]').forEach(tab => tab.addEventListener('click', () => {
  scenarioTab = tab.dataset.scenarioTab; renderScenarios();
}));
$('scenario-panel').addEventListener('click', event => {
  const button = event.target.closest('[data-scenario-action]');
  if (button) runScenarioAction(button.dataset.scenarioAction, button.dataset);
});
$('scenario-panel').addEventListener('change', event => {
  if (event.target.id === 'event-profile') {
    const profile = EVENT_PROFILES[event.target.value] || EVENT_PROFILES.cfd;
    eventDraft = { ...profile, offline:false, rain:false, gateFailure:false };
    renderScenarios();
  }
});
function enqueueEntry(count) {
  const types = ['R2','R2','R4','R3','SP'];
  for (let index = 0; index < count; index++) {
    queueSeq++;
    const type = types[Math.floor(Math.random() * types.length)];
    entryQueue.push({ id:`IN-${String(queueSeq).padStart(3,'0')}`, plate:plateFor(type), type, queuedAt:Date.now() });
  }
  refreshQueueModels(); logEvent('Antrean masuk', `${count} kendaraan demo ditambahkan · ${entryQueue.length} menunggu.`, 'reserve');
  renderScenarios();
}
function enqueueExit(count) {
  const queuedSlots = new Set(exitQueue.map(item => item.slot));
  const candidates = slots.filter(slot => slot.state === 'occupied' && !queuedSlots.has(slot));
  const selected = candidates.slice(0, count);
  for (const slot of selected) {
    queueSeq++;
    exitQueue.push({ id:`OUT-${String(queueSeq).padStart(3,'0')}`, plate:slot.vehicle.plate, type:slot.vehicle.type, slot, queuedAt:Date.now() });
  }
  if (selected.length) {
    refreshQueueModels(); logEvent('Antrean keluar', `${selected.length} kendaraan masuk antrean keluar demo.`, 'reserve');
  } else showToast('Tidak ada kendaraan tersedia untuk antrean keluar.');
  renderScenarios();
}
function serveEntryBatch() {
  const result = serveEntryQueue(entryQueue, slots, entryLanes);
  for (const item of result.served) {
    createVehicleVisual(item.slot, item.vehicle); revenue += price[item.vehicle.type]; recordRevenueSplit(price[item.vehicle.type]);
    selectedSlot = item.slot; logEvent('Gerbang masuk', `${item.vehicle.plate} dilayani · petak ${item.slot.id}.`, 'in');
  }
  refreshQueueModels(); updateUI();
  if (result.blocked) showToast('Zona penuh · antrean tetap menunggu, arahkan ke zona alternatif.');
  else if (result.served.length) showToast(`${result.served.length} kendaraan dilayani · ${result.waiting} masih antre.`);
  else showToast('Antrean menunggu hingga ada petak kosong.');
}
function serveExitBatch() {
  const result = serveExitQueue(exitQueue, exitLanes);
  for (const item of result.served) {
    removeVehicleGroup(item.slot); clearSecurityMarker(item.slot);
    const report = securityReports.find(record => record.slot === item.slot && ['reported','escalated'].includes(record.status));
    if (report) report.status = 'vehicle_exited_unverified';
    const ticket = manualTickets.find(record => record.slot === item.slot && record.status === 'active');
    if (ticket) { ticket.status = 'completed'; ticket.closedAt = Date.now(); }
    logEvent('Gerbang keluar', `${item.vehicle.plate} keluar melalui antrean · petak ${item.slot.id} tersedia.`, 'out');
  }
  refreshQueueModels(); updateUI();
  if (result.served.length) showToast(`${result.served.length} kendaraan keluar · ${result.waiting} masih antre.`);
  else showToast('Antrean keluar kosong atau kendaraan sudah tidak aktif.');
}
function readEventDraft() {
  const profile = EVENT_PROFILES[$('event-profile')?.value] || EVENT_PROFILES.cfd;
  const numeric = (id, fallback, min, max) => {
    const raw = $(id)?.value;
    const value = raw === '' || !Number.isFinite(Number(raw)) ? fallback : Number(raw);
    return Math.max(min, Math.min(max, Math.floor(value)));
  };
  return {
    ...profile,
    visitors:numeric('event-visitors', profile.visitors, 0, 5000),
    peakSharePct:numeric('event-peak', profile.peakSharePct, 0, 100),
    vehicleRatePer100:numeric('event-vehicle-rate', profile.vehicleRatePer100, 0, 100),
    peakWindowMinutes:numeric('event-window', profile.peakWindowMinutes, 5, 180),
    serviceSeconds:numeric('event-service', profile.serviceSeconds, 10, 300),
    emergencyBays:numeric('event-emergency', profile.emergencyBays, 1, 8),
    entryLanes:numeric('event-entry-lanes', profile.entryLanes, 1, 4),
    exitLanes:numeric('event-exit-lanes', profile.exitLanes, 1, 4),
    motorcycleSharePct:numeric('event-motor-share', profile.motorcycleSharePct, 0, 100),
    offline:Boolean($('event-offline')?.checked), rain:Boolean($('event-rain')?.checked), gateFailure:Boolean($('event-gate-failure')?.checked),
  };
}
function activateEventMode() {
  const draft = readEventDraft();
  if (!window.confirm(`Aktifkan ${draft.name} dan kosongkan parkir demo saat ini? Data simulasi di halaman akan direset.`)) return;
  stopAuto(); resetIntegrationState(); resetScenarioState();
  slots.forEach(slot => {
    removeVehicleGroup(slot); clearSecurityMarker(slot);
    slot.state = 'free'; slot.vehicle = null; slot.reservation = null; slot.securityFlag = null; slot.eventRole = null;
  });
  selectedSlot = null; revenue = 0; $('activity-list').replaceChildren();
  const serviceSeconds = draft.serviceSeconds * (draft.offline ? 1.5 : 1) * (draft.rain ? 1.35 : 1);
  const actualEntryLanes = Math.max(0, draft.entryLanes - (draft.gateFailure ? 1 : 0));
  const actualExitLanes = Math.max(0, draft.exitLanes - (draft.gateFailure ? 1 : 0));
  const emergencySlots = slots.filter(slot => slot.state === 'free').slice(0, draft.emergencyBays);
  emergencySlots.forEach((slot, index) => {
    if (reserveSlot(slot, { code:`EV-EMG-${String(index + 1).padStart(2,'0')}`, label:'Jalur darurat / operasi event — bukan parkir umum' })) slot.eventRole = 'emergency';
  });
  eventDraft = draft;
  eventConfig = { ...draft, serviceSeconds, emergencyBays:emergencySlots.length, actualEntryLanes, actualExitLanes, active:true };
  entryLanes = actualEntryLanes; exitLanes = actualExitLanes;
  scenarioTab = 'event'; currentFilter = 'ALL';
  logEvent('Event Mode', `${draft.name} aktif · ${emergencySlots.length} petak disisihkan untuk darurat · lajur masuk ${actualEntryLanes}.`, 'reserve');
  logEvent('Rencana kapasitas', `${draft.visitors} pengunjung · puncak ${calculateEventDemand({ ...draft, serviceSeconds }).peakVehicles} kendaraan (perkiraan demo).`, 'in');
  updateUI(); showToast(`${draft.name} aktif · simulasi event siap diuji.`);
}
function enqueueEventPeakWave() {
  if (!eventConfig) { showToast('Terapkan Event Mode terlebih dahulu.'); return; }
  const demand = calculateEventDemand(eventConfig);
  const count = Math.min(500, demand.peakVehicles);
  for (let index = 0; index < count; index++) {
    queueSeq++;
    const type = Math.random() * 100 < eventConfig.motorcycleSharePct ? 'R2' : 'R4';
    entryQueue.push({ id:`EV-IN-${String(queueSeq).padStart(3,'0')}`, plate:plateFor(type), type, queuedAt:Date.now() });
  }
  if (!count) { showToast('Perkiraan kendaraan pada window puncak adalah nol.'); return; }
  refreshQueueModels(); scenarioTab = 'queues';
  logEvent('Gelombang event', `${count} dari ${demand.peakVehicles} kendaraan puncak dimasukkan ke antrean demo${demand.peakVehicles > count ? ' (dibatasi 500 unit).' : '.'}`, 'reserve');
  updateUI(); showToast(`Gelombang puncak ${count} kendaraan dibuat · cek antrean masuk.`);
}
function runScenarioAction(action, data = {}) {
  if (action === 'apply-event') activateEventMode();
  else if (action === 'event-wave') enqueueEventPeakWave();
  else if (action === 'event-queues') { scenarioTab = 'queues'; renderScenarios(); }
  else if (action === 'issue-manual') {
    const slot = pickFree();
    if (!slot) { showToast('Zona penuh · arahkan pengunjung tanpa HP ke zona alternatif.'); return; }
    const type = $('manual-vehicle-type').value;
    const plate = $('manual-plate').value.trim().toUpperCase() || plateFor(type);
    if (findParkedVehicle(slots, plate)) { showToast('Plat tersebut sudah tercatat sedang parkir di zona ini.'); return; }
    if (!createVehicle(slot, type, plate)) { showToast('Petak tidak lagi tersedia.'); return; }
    manualTicketSeq++;
    const ticket = { id:`MAN-${manualTicketSeq}`, code:`TKT-${String(Date.now()).slice(-6)}-${String(manualTicketSeq).padStart(2,'0')}`, plate, type, slot, status:'active', issuedAt:Date.now() };
    manualTickets.push(ticket); revenue += price[type]; recordRevenueSplit(price[type]); selectedSlot = slot;
    logEvent('Tiket manual', `${ticket.code} · ${plate} · petak ${slot.id}.`, 'in');
    updateUI(); showSelection(slot); showToast(`Tiket kertas demo ${ticket.code} diterbitkan.`);
  } else if (action === 'finish-ticket') {
    const ticket = manualTickets.find(item => item.id === data.ticketId && item.status === 'active');
    if (!ticket) { showToast('Tiket tidak aktif atau sudah dipakai.'); return; }
    ticket.status = 'completed'; ticket.closedAt = Date.now();
    logEvent('Validasi tiket', `${ticket.code} cocok dengan ${ticket.plate}; sesi ditutup petugas.`, 'out');
    exitVehicle(ticket.slot);
  } else if (action === 'track') {
    const query = $('track-plate').value;
    const slot = findParkedVehicle(slots, query);
    if (!slot) { trackedVehicle = null; trackingMessage = query.trim().length < 3 ? 'Masukkan minimal tiga karakter plat untuk mencari.' : 'Kendaraan tidak ditemukan pada daftar petak aktif zona ini.'; renderScenarios(); return; }
    trackedVehicle = { plate:slot.vehicle.plate, slot }; trackingMessage = '';
    selectedSlot = slot; cameraTarget.set(slot.x, 0, slot.z); cameraRadius = 25; updateCamera(); updateUI(); showSelection(slot);
    logEvent('Cari kendaraan', `${slot.vehicle.plate} ditemukan · petak ${slot.id}.`, 'in');
  } else if (action === 'report-security') {
    const plate = $('security-plate').value.trim().toUpperCase();
    if (plate.length < 3) { showToast('Masukkan minimal tiga karakter plat untuk mencatat laporan demo.'); return; }
    securitySeq++;
    const slot = findParkedVehicle(slots, plate);
    const report = { caseId:`KASUS-${String(securitySeq).padStart(3,'0')}`, reportedPlate:plate, reason:$('security-reason').value, status:'reported', reportedAt:Date.now(), slot };
    if (slot) {
      const flagged = flagVehicleForReview(slot, report);
      if (!flagged.ok) { showToast('Kendaraan ini sudah memiliki laporan terbuka.'); return; }
      setSecurityMarker(slot); selectedSlot = slot;
    }
    securityReports.push(report);
    logEvent('Laporan keamanan', `${report.caseId} · ${plate} · ${slot ? `ditandai untuk verifikasi di ${slot.id}` : 'tidak ditemukan di zona demo'}.`, 'reserve');
    updateUI(); showToast(slot ? 'Indikasi dicatat · wajib verifikasi petugas.' : 'Laporan dicatat · kendaraan tidak ditemukan di zona ini.');
  } else if (action === 'resolve-report' || action === 'escalate-report' || action === 'close-escalation') {
    const allowedStates = action === 'close-escalation' ? ['escalated'] : ['reported'];
    const report = securityReports.find(item => item.caseId === data.caseId && allowedStates.includes(item.status));
    if (!report) { showToast('Laporan sudah ditindaklanjuti.'); return; }
    if (action === 'escalate-report') {
      report.status = 'escalated'; report.escalatedAt = Date.now();
      logEvent('Eskalasi SOP', `${report.caseId} dirujuk ke petugas berwenang (simulasi; tidak ada kontak live).`, 'reserve');
      updateUI(); showToast('Eskalasi dicatat lokal · ikuti arahan pihak berwenang di kondisi nyata.');
    } else {
      if (report.slot) { reviewVehicleFlag(report.slot); clearSecurityMarker(report.slot); report.slot.securityFlag = null; }
      report.status = action === 'close-escalation' ? 'followed_up' : 'reviewed'; report.reviewedAt = Date.now();
      logEvent('Tindak lanjut laporan', `${report.caseId} ditutup setelah pemeriksaan petugas; aplikasi demo tidak menetapkan status pidana.`, 'out');
      updateUI(); showToast('Hasil tindak lanjut dicatat pada simulasi lokal.');
    }
  } else if (action === 'entry-one') enqueueEntry(1);
  else if (action === 'entry-wave') enqueueEntry(5);
  else if (action === 'entry-lanes') { entryLanes = entryLanes >= 4 ? 1 : entryLanes + 1; renderScenarios(); }
  else if (action === 'serve-entry') serveEntryBatch();
  else if (action === 'exit-one') enqueueExit(1);
  else if (action === 'exit-wave') enqueueExit(3);
  else if (action === 'exit-lanes') { exitLanes = exitLanes >= 4 ? 1 : exitLanes + 1; renderScenarios(); }
  else if (action === 'serve-exit') serveExitBatch();
}
function pickFree(preferred = null) {
  if (preferred && preferred.state === 'free') return preferred;
  const free = slots.filter(s => s.state === 'free');
  return free.length ? free[Math.floor(Math.random() * free.length)] : null;
}
function plateFor(type) {
  const n = Math.floor(1000 + Math.random() * 8999);
  const letters = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  return `${Math.random() < 0.5 ? 'S' : 'W'} ${n} ${letters[Math.floor(Math.random()*letters.length)]}${letters[Math.floor(Math.random()*letters.length)]}`;
}
function enterVehicle(slot, type) {
  const plate = plateFor(type);
  if (!createVehicle(slot, type, plate)) { showToast('Petak tidak lagi tersedia. Pilih petak kosong lain.'); return; }
  revenue += price[type];
  recordRevenueSplit(price[type]);
  logEvent('Masuk', `${typeNames[type]} · ${plate} · petak ${slot.id}`, 'in');
  selectedSlot = slot; updateUI(); showToast(`${typeNames[type]} masuk di petak ${slot.id}`); showSelection(slot);
}
function exitVehicle(slot) {
  const isIntegrationSession = integrationFlow && integrationFlow.slot === slot && ['active','admin_verified','pemda_verified'].includes(integrationFlow.stage);
  const completed = isIntegrationSession ? completeCrossAppFlow(integrationFlow) : null;
  const vehicle = completed?.ok ? completed.vehicle : isIntegrationSession ? null : releaseSlot(slot);
  if (!vehicle) return;
  const plate = vehicle.plate;
  const report = securityReports.find(record => record.slot === slot && ['reported','escalated'].includes(record.status));
  const ticket = manualTickets.find(record => record.slot === slot && record.status === 'active');
  if (report) report.status = 'vehicle_exited_unverified';
  if (ticket) { ticket.status = 'completed'; ticket.closedAt = Date.now(); }
  removeVehicleGroup(slot); clearSecurityMarker(slot);
  if (isIntegrationSession) {
    addIntegrationEvent('JUKIR', `Check-Out ${integrationFlow.sessionCode || integrationFlow.code} selesai; status User, Admin, dan PEMDA ikut diperbarui.`);
  }
  logEvent('Keluar', `${plate} · petak ${slot.id} tersedia kembali`, 'out');
  selectedSlot = slot; updateUI(); showToast(`${plate} keluar · petak ${slot.id} kini kosong`); showSelection(slot);
}
function showSelection(slot) {
  if (!slot) return;
  selectedSlot = slot;
  $('selected-title').textContent = `Petak ${slot.id} · ${slot.eventRole === 'emergency' ? 'DARURAT EVENT' : slot.state === 'occupied' ? 'TERISI' : slot.state === 'reserved' ? 'RESERVASI' : 'KOSONG'}`;
  const actions = $('selected-actions'); actions.replaceChildren(); actions.hidden = false;
  if (slot.state === 'occupied') {
    $('selected-desc').textContent = `${typeNames[slot.vehicle.type]} · ${slot.vehicle.plate} · masuk ${new Intl.DateTimeFormat('id-ID',{hour:'2-digit',minute:'2-digit'}).format(slot.vehicle.arrival)} · tarif simulasi ${money(price[slot.vehicle.type])}.`;
    const out = document.createElement('button'); out.className = 'soft-btn'; out.textContent = '↗ Simulasikan Keluar'; out.addEventListener('click', () => exitVehicle(slot)); actions.append(out);
  } else if (slot.state === 'reserved') {
    $('selected-desc').textContent = `${slot.reservation.code} · ${slot.reservation.label}. Petak ini disisihkan dan bukan kapasitas parkir umum.`;
    if (slot.eventRole !== 'emergency') {
      const cancel = document.createElement('button'); cancel.className = 'soft-btn'; cancel.textContent = 'Batalkan reservasi demo'; cancel.addEventListener('click', () => {
        const isQrReservation = integrationFlow?.slot === slot && integrationFlow.stage === 'qr_ready';
        if (isQrReservation) cancelCrossAppFlow(integrationFlow);
        else freeReservation(slot);
        logEvent('Batal', `Reservasi petak ${slot.id} dilepas.`, 'out');
        if (isQrReservation) addIntegrationEvent('USER', `QR ${integrationFlow.code} dibatalkan; reservasi petak dilepas.`);
        updateUI(); showSelection(slot);
      }); actions.append(cancel);
    } else {
      actions.hidden = true;
    }
  } else {
    $('selected-desc').textContent = `Petak siap digunakan. Simulasikan kendaraan masuk untuk mengubah okupansi dan omzet demo.`;
    const enter = document.createElement('button'); enter.className = 'primary-btn'; enter.textContent = '＋ Simulasikan Masuk'; enter.addEventListener('click', () => openModal(slot)); actions.append(enter);
  }
  slots.forEach(updateSlotVisual);
}

function openModal(slot = null) {
  if (slot && slot.state !== 'free') { showToast('Pilih petak kosong untuk simulasi masuk.'); return; }
  selectedSlot = slot;
  $('modal-backdrop').classList.add('show');
  $('modal-title').textContent = slot ? `Kendaraan masuk · ${slot.id}` : 'Simulasikan kendaraan masuk';
  $('modal-copy').textContent = slot ? `Petak ${slot.id} dipilih. Pilih jenis kendaraan untuk melanjutkan simulasi.` : 'Satu petak kosong akan dipilih secara otomatis.';
  $('vehicle-type').focus();
}
function closeModal() { $('modal-backdrop').classList.remove('show'); }
$('modal-confirm').addEventListener('click', () => {
  const slot = pickFree(selectedSlot);
  if (!slot) { closeModal(); showToast('Zona penuh · tidak ada petak kosong.'); return; }
  const type = $('vehicle-type').value; closeModal(); enterVehicle(slot, type);
});
$('modal-close').addEventListener('click', closeModal); $('modal-cancel').addEventListener('click', closeModal);
$('modal-backdrop').addEventListener('click', e => { if (e.target === $('modal-backdrop')) closeModal(); });
$('add-vehicle').addEventListener('click', () => openModal());
$('home-btn').addEventListener('click', () => { location.href = '../index.html'; });
$('camera-btn').addEventListener('click', resetCamera);
$('reset-btn').addEventListener('click', () => { stopAuto(); selectedSlot = null; $('activity-list').replaceChildren(); seed(currentScenarioIndex); $('selected-title').textContent = 'Belum ada petak dipilih'; $('selected-desc').textContent = 'Simulasi direset. Klik petak kosong atau tambahkan kendaraan dari panel kanan.'; $('selected-actions').replaceChildren(); $('selected-actions').hidden = true; logEvent('Reset', 'Preset zona dimuat ulang.', 'in'); updateUI(); showToast('Simulasi berhasil direset.'); });
$('toggle-auto').addEventListener('click', () => autoTimer ? stopAuto() : startAuto());
$('filters').addEventListener('click', e => { const b = e.target.closest('[data-filter]'); if (!b) return; currentFilter = b.dataset.filter; document.querySelectorAll('.filter').forEach(x => x.classList.toggle('active', x === b)); updateUI(); });
$('zone-select').addEventListener('change', () => {
  const next = $('zone-select').selectedIndex;
  if (next !== currentScenarioIndex) {
    stopAuto(); selectedSlot = null; $('activity-list').replaceChildren(); seed(next);
    logEvent('Zona', `${$('zone-select').selectedOptions[0].textContent} dimuat · ${counts().active} kendaraan demo.`, 'in');
    $('selected-title').textContent = 'Belum ada petak dipilih';
    $('selected-desc').textContent = 'Klik satu petak untuk memeriksa status dan melakukan simulasi.';
    $('selected-actions').replaceChildren(); $('selected-actions').hidden = true;
    showToast('Preset zona simulasi diperbarui.');
  }
  $('zone-caption').textContent = $('zone-select').selectedOptions[0].textContent;
  updateUI();
});
function stopAuto() { clearInterval(autoTimer); autoTimer = null; $('toggle-auto').textContent = '▶ Mulai Otomatis'; $('toggle-auto').classList.remove('primary-btn'); }
function startAuto() {
  if (autoTimer) return;
  $('toggle-auto').textContent = 'Ⅱ Jeda Otomatis'; $('toggle-auto').classList.add('primary-btn');
  autoTimer = setInterval(() => {
    const c = counts();
    if (Math.random() < 0.66 && c.free > 0) {
      const s = pickFree(); const type = ['R2','R2','R4','R3','SP'][Math.floor(Math.random()*5)]; enterVehicle(s, type);
    } else {
      const occupied = slots.filter(s => s.state === 'occupied');
      if (occupied.length) exitVehicle(occupied[Math.floor(Math.random()*occupied.length)]);
      else showToast('Zona penuh reservasi/kosong · arus menunggu.');
    }
  }, 5200);
}

function resetCamera() { cameraRadius = 32; cameraTheta = Math.PI/4; cameraPhi = 0.94; cameraTarget.set(0, 0, 0); }
function updateCamera() {
  cameraPhi = THREE.MathUtils.clamp(cameraPhi, 0.38, 1.38);
  cameraRadius = THREE.MathUtils.clamp(cameraRadius, 19, 49);
  camera.position.set(
    cameraTarget.x + cameraRadius * Math.sin(cameraPhi) * Math.sin(cameraTheta),
    cameraTarget.y + cameraRadius * Math.cos(cameraPhi),
    cameraTarget.z + cameraRadius * Math.sin(cameraPhi) * Math.cos(cameraTheta)
  );
  camera.lookAt(cameraTarget);
}
function resize() {
  const w = wrap.clientWidth, h = wrap.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); updateCamera();
}
new ResizeObserver(resize).observe(wrap); resize();
canvas.addEventListener('pointerdown', e => { drag = { x:e.clientX, y:e.clientY, theta:cameraTheta, phi:cameraPhi, id:e.pointerId }; moved = false; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => { if (!drag || drag.id !== e.pointerId) return; const dx=e.clientX-drag.x,dy=e.clientY-drag.y; if (Math.abs(dx)+Math.abs(dy)>4) moved=true; cameraTheta=drag.theta-dx*0.006; cameraPhi=drag.phi+dy*0.0045; updateCamera(); });
canvas.addEventListener('pointerup', e => { if (drag && !moved) pickSlot(e); drag=null; });
canvas.addEventListener('pointercancel', () => drag=null);
canvas.addEventListener('wheel', e => { e.preventDefault(); cameraRadius += e.deltaY*0.018; updateCamera(); }, { passive:false });
function pickSlot(e) {
  const rect = canvas.getBoundingClientRect(); pointer.x=((e.clientX-rect.left)/rect.width)*2-1; pointer.y=-((e.clientY-rect.top)/rect.height)*2+1;
  raycaster.setFromCamera(pointer,camera);
  const hit = raycaster.intersectObjects(slotMeshes,true).find(x => x.object.userData.slot);
  if (!hit) return;
  const slot = hit.object.userData.slot; showSelection(slot); updateUI();
}

function animate() { requestAnimationFrame(animate); const dt=clock.getDelta(); scene.traverse(obj => { if (obj.userData.floaty) obj.position.y += Math.sin(performance.now()*0.001 + obj.userData.phase)*dt*0.025; }); renderer.render(scene,camera); }

$('zone-caption').textContent = $('zone-select').selectedOptions[0].textContent;
seed(); resetCamera(); updateCamera(); animate();
