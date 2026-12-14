import * as THREE from './vendor/three.module.js';
import { createParkingLayout, summarizeSlots, makeScenario, occupySlot, releaseSlot, reserveSlot, freeReservation, VEHICLE_PRICES } from './simulasi-core.mjs';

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
  pad.userData.slot = slot; slot.pad = pad; slot.padMaterials = { free: pad.material, busy: materials.busy.clone(), reserved: materials.reserved.clone(), focus: materials.focus.clone() }; slotMeshes.push(pad);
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
function createVehicle(slot, type, plate, color = vehicleColors[Math.floor(Math.random() * vehicleColors.length)], arrival = new Date()) {
  const vehicle = { type, plate, color, arrival, since: Date.now() };
  if (!occupySlot(slot, vehicle)) return false;
  const isCar = type === 'R4';
  const group = isCar ? carModel(color) : motorModel(color, type === 'R3', type === 'SP');
  group.position.set(slot.x, 0.08, slot.z);
  // Face toward the aisle for each bay.
  group.rotation.y = slot.row === 0 || slot.row === 2 ? 0 : Math.PI;
  group.traverse(obj => { if (obj.isMesh && obj !== slot.pad) { obj.castShadow = true; obj.receiveShadow = true; } });
  scene.add(group);
  slot.group = group;
  vehicleGroups.set(slot.id, group);
  return true;
}

function removeVehicleGroup(slot) {
  if (!slot.group) return;
  scene.remove(slot.group);
  slot.group.traverse(obj => { if (obj.geometry) obj.geometry.dispose(); });
  slot.group = null;
  vehicleGroups.delete(slot.id);
}

function seed(scenarioIndex = currentScenarioIndex) {
  currentScenarioIndex = scenarioIndex;
  slots.forEach(slot => { removeVehicleGroup(slot); slot.state = 'free'; slot.vehicle = null; slot.reservation = null; });
  revenue = 0;
  const scenario = makeScenario(slots, scenarioIndex);
  scenario.vehicles.forEach(item => createVehicle(
    slots[item.slotIndex], item.type, item.plate, vehicleColors[item.colorIndex], new Date(item.arrival)
  ));
  scenario.reservations.forEach(item => reserveSlot(slots[item.slotIndex], { code: item.code, label: item.label }));
  revenue = scenario.revenue;
  logEvent('Masuk', `Simulasi dimulai · ${scenario.vehicles.length} kendaraan sudah berada di zona.`, 'in');
  logEvent('Reservasi', `${scenario.reservations.length} petak memiliki reservasi aktif.`, 'reserve');
  updateUI();
}

function visibleType(type) { return currentFilter === 'ALL' || currentFilter === type; }
function updateSlotVisual(slot) {
  if (slot.state === 'occupied') slot.pad.material = slot.padMaterials.busy;
  else if (slot.state === 'reserved') slot.pad.material = slot.padMaterials.reserved;
  else slot.pad.material = (selectedSlot === slot) ? slot.padMaterials.focus : slot.padMaterials.free;
  slot.pad.material.needsUpdate = true;
  slot.sensor.material.color.set(slot.state === 'occupied' ? '#f16d7d' : slot.state === 'reserved' ? '#ffc86b' : '#55e0b5');
  slot.sensor.material.emissive.set(slot.state === 'occupied' ? '#7b1827' : slot.state === 'reserved' ? '#6a4612' : '#13795f');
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
  logEvent('Masuk', `${typeNames[type]} · ${plate} · petak ${slot.id}`, 'in');
  selectedSlot = slot; updateUI(); showToast(`${typeNames[type]} masuk di petak ${slot.id}`); showSelection(slot);
}
function exitVehicle(slot) {
  const vehicle = releaseSlot(slot);
  if (!vehicle) return;
  const plate = vehicle.plate;
  removeVehicleGroup(slot);
  logEvent('Keluar', `${plate} · petak ${slot.id} tersedia kembali`, 'out');
  selectedSlot = slot; updateUI(); showToast(`${plate} keluar · petak ${slot.id} kini kosong`); showSelection(slot);
}
function showSelection(slot) {
  if (!slot) return;
  selectedSlot = slot;
  $('selected-title').textContent = `Petak ${slot.id} · ${slot.state === 'occupied' ? 'TERISI' : slot.state === 'reserved' ? 'RESERVASI' : 'KOSONG'}`;
  const actions = $('selected-actions'); actions.replaceChildren(); actions.hidden = false;
  if (slot.state === 'occupied') {
    $('selected-desc').textContent = `${typeNames[slot.vehicle.type]} · ${slot.vehicle.plate} · masuk ${new Intl.DateTimeFormat('id-ID',{hour:'2-digit',minute:'2-digit'}).format(slot.vehicle.arrival)} · tarif simulasi ${money(price[slot.vehicle.type])}.`;
    const out = document.createElement('button'); out.className = 'soft-btn'; out.textContent = '↗ Simulasikan Keluar'; out.addEventListener('click', () => exitVehicle(slot)); actions.append(out);
  } else if (slot.state === 'reserved') {
    $('selected-desc').textContent = `${slot.reservation.code} · ${slot.reservation.label}. Petak ini disisihkan; klik “Jalankan Otomatis” untuk melihat arus zona.`;
    const cancel = document.createElement('button'); cancel.className = 'soft-btn'; cancel.textContent = 'Batalkan reservasi demo'; cancel.addEventListener('click', () => { freeReservation(slot); logEvent('Batal', `Reservasi petak ${slot.id} dilepas.`, 'out'); updateUI(); showSelection(slot); }); actions.append(cancel);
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
