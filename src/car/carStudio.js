import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { F1CarModel, LIVERIES, LIVERY_DESIGNS, HELMET_DESIGNS, setLiveryDesignPreview, getBodySideMap, setCustomDesign } from './carModel.js';
import { createTrackTextures } from '../scene/textures.js';

const _isDesigner = new URLSearchParams(window.location.search).get('designer') === '1';
const BG_HEX = _isDesigner ? 0x0b0f17 : 0x011947; // Dark Garage studio backdrop in Designer mode; FIA navy for reference shots
if (_isDesigner) {
  document.documentElement.style.background = '#0b0f17';
  document.body.style.background = '#0b0f17';
}

// 10 camera presets carefully matched to the 10 FIA 2026 reference images!
// Car orientation in F1CarModel: +Z = forward (nose), -Z = rear (rear wing), +X = car LEFT, -X = car RIGHT, +Y = up.
// Note: In side view (aaf642c6.jpg), nose points LEFT -> camera sits on car's LEFT (+X) looking toward -X!
// Wait: if camera is at +X looking at 0 with up=+Y, then right on screen = cross(forward(-X), up(+Y)) = -Z (rear)!
// So +Z (nose) is on the LEFT of screen and -Z (rear) is on the RIGHT! Matches aaf642c6.jpg, a7c81eff.jpg, 1ff1b64f.jpg, 162b0131.jpg!
const VIEW_PRESETS = {
  // 1. media_1796004079297_aaf642c6.jpg — Pure Side Profile (car fills ~82% of 16:9 frame width!)
  side: {
    label: '02 SIDE PROFILE (ref: aaf642c6)',
    ortho: false,
    fov: 18,
    pos: [14.2, 0.56, 0.14],
    target: [0, 0.50, 0.14],
  },
  // 2. media_1796004079343_162b0131.jpg — Pure Top Planform (car fills ~82% of 16:9 frame width!)
  top: {
    label: '08 TOP VIEW (ref: 162b0131)',
    ortho: true,
    orthoHalfH: 1.92,
    pos: [0.0, 14.0, 0.14],
    target: [0, 0.35, 0.14],
    up: [-1, 0, 0],
  },
  // 3. media_1796004079327_ee9668ad.jpg — Pure Front Low-Level View (telephoto focal length matching Ref 3!)
  front: {
    label: '03 FRONT VIEW (ref: ee9668ad)',
    ortho: false,
    fov: 16,
    pos: [0, 0.56, 8.6],
    target: [0, 0.52, 0.35],
  },
  // 4. media_1796004079353_ef067827.jpg — Front Slightly Elevated View (telephoto focal length matching Ref 7!)
  front_hi: {
    label: '07 FRONT ELEVATED (ref: ef067827)',
    ortho: false,
    fov: 18,
    pos: [0, 1.85, 8.2],
    target: [0, 0.42, 0.45],
  },
  // 5. media_1796004079356_1ff1b64f.jpg — Slightly Elevated Side Profile (nose left)
  side_hi: {
    label: '10 SIDE SLIGHTLY ELEVATED (ref: 1ff1b64f)',
    ortho: false,
    fov: 20,
    pos: [11.8, 2.85, 0.22],
    target: [0, 0.45, 0.14],
  },
  // 6. media_1796004079302_a7c81eff.jpg — High Side / Top-Left 3/4 (nose left)
  top_side_34: {
    label: '01 HIGH SIDE VIEW (ref: a7c81eff)',
    ortho: false,
    fov: 22,
    pos: [9.0, 5.6, 0.35],
    target: [0, 0.38, 0.14],
  },
  // 7. media_1796004079359_59e4e79d.jpg — Front-Top 3/4 Nose/Wing/Cockpit Close-up
  front_closeup: {
    label: '04 FRONT CLOSEUP (ref: 59e4e79d)',
    ortho: false,
    fov: 28,
    pos: [2.55, 2.55, 4.35],
    target: [0.02, 0.32, 1.48],
  },
  // 8. media_1796004079351_3a200ef4.jpg — Low Hero Front-Left 3/4 (nose left)
  low_front_34: {
    label: '05 LOW FRONT-LEFT 3/4 (ref: 3a200ef4)',
    ortho: false,
    fov: 26,
    pos: [5.4, 1.05, 5.1],
    target: [0, 0.42, 0.18],
  },
  // 9. media_1796004079356_ad437cff.jpg — High Rear-Right 3/4 (nose right, rear left)
  rear_34: {
    label: '06 REAR-RIGHT 3/4 (ref: ad437cff)',
    ortho: false,
    fov: 25,
    pos: [-5.6, 3.1, -4.9],
    target: [0, 0.38, -0.10],
  },
  // 10. media_1796004079352_9468cdde.jpg — High Front-Right 3/4 (nose right)
  front_right_34: {
    label: '09 HIGH FRONT-RIGHT 3/4 (ref: 9468cdde)',
    ortho: false,
    fov: 26,
    pos: [-4.9, 2.45, 5.2],
    target: [0, 0.40, 0.20],
  },
  // 11. Dedicated close-up inspecting Airbox Intake, Sculpted Helmet & Recessed Steering Wheel/Column!
  // Straight from behind, and a rear-wing close-up (for checking the wing against the rear tyres)
  rear: {
    label: '11 REAR VIEW',
    ortho: false,
    fov: 16,
    pos: [0, 0.80, -10.5],
    target: [0, 0.55, -1.6],
  },
  rear_wing_front: {
    label: '12b REAR WING FROM THE FRONT, ABOVE',
    ortho: false,
    fov: 24,
    pos: [0.5, 1.75, 0.2],
    target: [0, 0.92, -2.4],
  },
  rear_wing: {
    label: '12 REAR WING CLOSE-UP',
    ortho: false,
    fov: 30,
    pos: [1.9, 1.45, -4.3],
    target: [0.25, 0.62, -2.25],
  },
  // Close-ups of the roll-hoop air intake where it meets the engine cover, and of the halo's rear mounts
  airbox: {
    label: '13 AIRBOX / HALO REAR MOUNT CLOSE-UP',
    ortho: false,
    fov: 30,
    pos: [0.95, 1.12, 0.45],
    target: [0.12, 0.84, -0.40],
  },
  airbox_front: {
    label: '13b AIRBOX MOUTH FROM THE FRONT, CLOSE',
    ortho: false,
    fov: 30,
    pos: [-0.38, 1.22, 0.52],
    target: [0.0, 0.88, -0.32],
  },
  airbox_rear: {
    label: '14 AIRBOX FROM BEHIND',
    ortho: false,
    fov: 30,
    pos: [1.05, 1.35, -1.35],
    target: [0.08, 0.82, -0.30],
  },
  halo_rear: {
    label: '15 HALO JOIN FROM BEHIND',
    ortho: false, fov: 30,
    pos: [-0.62, 1.06, 0.02],
    target: [0.02, 0.90, 0.68],
  },
  halo_front: {
    label: '16 HALO JOIN FROM FRONT',
    ortho: false, fov: 30,
    pos: [0.62, 1.22, 1.55],
    target: [0, 0.88, 0.68],
  },
  halo_top: {
    label: '17 HALO JOIN FROM ABOVE',
    ortho: false, fov: 30,
    pos: [0.0, 1.95, 0.80],
    target: [0, 0.88, 0.70],
  },
  halo_under: {
    label: '18 HALO JOIN FROM BELOW',
    ortho: false, fov: 34,
    pos: [0.30, 0.82, 1.02],
    target: [0, 0.90, 0.66],
  },
  driver_eye: {
    label: '19 DRIVER EYE (COCKPIT RIM CENTRE)',
    ortho: false, fov: 60,
    pos: [0.0, 0.86, 0.30],
    target: [0, 0.62, 0.95],
  },
  rim_front: {
    label: '20 COCKPIT RIM FRONT CLOSE',
    ortho: false, fov: 24,
    pos: [0.0, 1.75, 0.95],
    target: [0, 0.66, 0.80],
  },
  deck_mouth: {
    label: '21 DECK IN FRONT OF AIR INTAKE',
    ortho: false, fov: 26,
    pos: [0.38, 1.30, 0.55],
    target: [0, 0.74, -0.24],
  },
  fw_endplate: {
    label: '22 FRONT WING ENDPLATE',
    ortho: false, fov: 24,
    pos: [2.3, 0.55, 2.9],
    target: [0.78, 0.18, 2.35],
  },
  pod_side: {
    label: '23 SIDEPOD SHOULDER FROM THE SIDE',
    ortho: false, fov: 26,
    pos: [2.1, 0.80, 0.75],
    target: [0.62, 0.48, 0.12],
  },
  pod_top: {
    label: '24 SIDEPOD SHOULDER FROM ABOVE',
    ortho: false, fov: 26,
    pos: [1.25, 2.1, 0.55],
    target: [0.55, 0.50, 0.15],
  },
  helmet_close: {
    label: 'HELMET',
    ortho: false,
    fov: 20,
    pos: [0.78, 1.02, 1.02],
    target: [0, 0.70, 0.02],
  },
  cockpit_34: {
    label: 'COCKPIT / AIRBOX / HELMET / WHEEL CLOSEUP',
    ortho: false,
    fov: 26,
    pos: [1.35, 1.25, 1.72],
    target: [0, 0.72, 0.10],
  },
};

const params = new URLSearchParams(window.location.search);
// Free camera for close inspection: ?cam=x,y,z&look=x,y,z[&fov=40][&nohelmet=1] (metres, car coordinates)
const camParam = (params.get('cam') || '').split(',').map(Number);
const lookParam = (params.get('look') || '').split(',').map(Number);
if (camParam.length === 3 && lookParam.length === 3 && [...camParam, ...lookParam].every(Number.isFinite)) {
  VIEW_PRESETS.custom = {
    label: 'CUSTOM CAMERA', ortho: false, exact: true,
    fov: Number(params.get('fov')) || 40, pos: camParam, target: lookParam,
  };
}
const initView = VIEW_PRESETS.custom ? 'custom' : (params.get('view') || 'side');
const initLivery = params.get('livery') || (LIVERIES.fia2026 ? 'fia2026' : 'cobalt');
const initDesign = params.get('design') || '';
setLiveryDesignPreview(initDesign); // must be chosen before the car paints itself
const initCompound = params.get('compound') || 'medium';
const hideHud = params.get('hud') === '0';
const showDriverInit = params.get('driver') === '1';

const wrap = document.getElementById('canvas-wrap');
const hud = document.getElementById('hud');
const labelEl = document.getElementById('label');
if (hideHud) {
  hud.classList.add('hidden');
  labelEl.style.display = 'none';
}

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(BG_HEX);

// Crisp automotive studio lighting matching FIA 2026 press renders (controlled envMap so curved flanks stay rich navy!)
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.040).texture;
scene.environmentIntensity = 0.82;

const hemi = new THREE.HemisphereLight(0xdbeafe, 0x041236, 0.88);
scene.add(hemi);

const keyLight = new THREE.DirectionalLight(0xffffff, 2.25);
keyLight.position.set(6, 12, 7);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 1;
keyLight.shadow.camera.far = 30;
const d = 4.2;
keyLight.shadow.camera.left = -d;
keyLight.shadow.camera.right = d;
keyLight.shadow.camera.top = d;
keyLight.shadow.camera.bottom = -d;
keyLight.shadow.bias = -0.0004;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0x93c5fd, 1.15);
fillLight.position.set(-8, 7, -4);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xe0f2fe, 1.25);
rimLight.position.set(0, 6, -9);
scene.add(rimLight);

// Seamless deep-navy studio floor catching subtle soft shadows (2mm below tire tangent so zero bottom clipping!)
const floorMat = new THREE.ShadowMaterial({ opacity: 0.55 });
const studioFloor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), floorMat);
studioFloor.rotation.x = -Math.PI * 0.5;
studioFloor.position.y = -0.002;
studioFloor.receiveShadow = true;
scene.add(studioFloor);

const textures = createTrackTextures(8);
const car = new F1CarModel(textures.carbonMap, {
  livery: initLivery,
  carbonNormal: textures.carbonNormal,
  flakeNormal: textures.flakeNormal,
  carAoMap: textures.carAoMap,
  isAI: params.get('ai') === '1', // ?ai=1 shows the car as the game builds the other cars on the grid (lighter model)
});
car.setCompound(initCompound);
if (params.get('lite') === '1') car.forceDetail = 'lite'; // with ?ai=1: show the light model used for distant rivals
else if (params.get('ai') === '1') car.forceDetail = 'full';
scene.add(car.root);

let showDriver = showDriverInit;
function applyDriverVisibility() {
  if (car.helmetGrp) car.helmetGrp.visible = showDriver;
  for (const a of car.driverArms || []) {
    if (a.armMesh) a.armMesh.visible = showDriver;
  }
  for (const g of car.driverGloves || []) {
    g.visible = showDriver;
  }
  if (car.driverVisGroup) car.driverVisGroup.visible = showDriver;
}
applyDriverVisibility();

let drsActive = false;
function applyDrs() {
  if (car.drsFlap) car.drsFlap.rotation.x = drsActive ? -0.46 : 0;
  car.setFrontFlaps(drsActive);
}

const perspCam = new THREE.PerspectiveCamera(24, window.innerWidth / window.innerHeight, 0.1, 100);
const orthoCam = new THREE.OrthographicCamera(-3.5, 3.5, 2, -2, 0.1, 100);
let activeCam = perspCam;

const controls = new OrbitControls(perspCam, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

let currentView = initView;

function configureCamForPreset(preset, aspect) {
  if (preset.ortho) {
    // Ensure full 5.65m car length (+margin -> halfW >= 3.25m) ALWAYS fits horizontally regardless of cell aspect!
    const hh = Math.max(preset.orthoHalfH || 2.1, 3.25 / Math.max(0.45, aspect));
    const hw = hh * aspect;
    orthoCam.left = -hw;
    orthoCam.right = hw;
    orthoCam.top = hh;
    orthoCam.bottom = -hh;
    orthoCam.up.set(...(preset.up || [0, 1, 0]));
    orthoCam.position.set(...preset.pos);
    orthoCam.lookAt(...preset.target);
    orthoCam.updateProjectionMatrix();
    return orthoCam;
  }
  // Automatically back camera slightly in narrower/portrait grid cells so full car NEVER clips!
  const aspectScale = preset.exact ? 1.0 : aspect < 1.55 ? 1.58 / Math.max(0.55, aspect) : 1.0;
  const tx = preset.target[0], ty = preset.target[1], tz = preset.target[2];
  const dx = preset.pos[0] - tx, dy = preset.pos[1] - ty, dz = preset.pos[2] - tz;
  perspCam.fov = preset.fov || 24;
  perspCam.aspect = aspect;
  perspCam.up.set(...(preset.up || [0, 1, 0]));
  perspCam.position.set(tx + dx * aspectScale, ty + dy * aspectScale, tz + dz * aspectScale);
  perspCam.lookAt(tx, ty, tz);
  perspCam.updateProjectionMatrix();
  controls.target.set(tx, ty, tz);
  controls.update();
  return perspCam;
}

const GRID6_KEYS = ['side', 'top', 'front', 'top_side_34', 'rear_34', 'front_right_34'];
const SHEET1_KEYS = ['side', 'top', 'front', 'front_hi'];
const SHEET2_KEYS = ['top_side_34', 'front_closeup', 'low_front_34', 'rear_34'];
const SHEET3_KEYS = ['front_right_34', 'side_hi', 'cockpit_34', 'front'];
const GRID10_KEYS = [
  'top_side_34', 'side', 'front', 'front_closeup', 'low_front_34',
  'rear_34', 'front_hi', 'top', 'front_right_34', 'side_hi',
];

function setView(name, { silent = false } = {}) {
  currentView = name;
  document.querySelectorAll('#hud button[data-view]').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === name);
  });
  if (name === 'grid6' || name === 'grid10' || name === 'sheet1' || name === 'sheet2' || name === 'sheet3') {
    labelEl.textContent = name.toUpperCase();
    if (!silent) renderNow();
    return;
  }
  const p = VIEW_PRESETS[name] || VIEW_PRESETS.side;
  activeCam = configureCamForPreset(p, window.innerWidth / window.innerHeight);
  labelEl.textContent = p.label;
  if (!silent) renderNow();
}

function renderMultiGrid(keys, cols, rows, overrideW = null, overrideH = null) {
  const W = overrideW || window.innerWidth;
  const H = overrideH || window.innerHeight;
  const cw = Math.floor(W / cols);
  const ch = Math.floor(H / rows);
  renderer.setScissorTest(true);
  renderer.setViewport(0, 0, W, H);
  renderer.setScissor(0, 0, W, H);
  renderer.clear();

  keys.forEach((k, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = col * cw;
    const y = H - (row + 1) * ch;
    const cam = configureCamForPreset(VIEW_PRESETS[k], cw / ch);
    renderer.setViewport(x, y, cw, ch);
    renderer.setScissor(x, y, cw, ch);
    renderer.render(scene, cam);
  });
  renderer.setScissorTest(false);
}

function renderNow(overrideW = null, overrideH = null) {
  const W = overrideW || window.innerWidth;
  const H = overrideH || window.innerHeight;
  if (currentView === 'grid6') {
    renderMultiGrid(GRID6_KEYS, 3, 2, W, H);
  } else if (currentView === 'grid10') {
    renderMultiGrid(GRID10_KEYS, 5, 2, W, H);
  } else if (currentView === 'sheet1') {
    renderMultiGrid(SHEET1_KEYS, 2, 2, W, H);
  } else if (currentView === 'sheet2') {
    renderMultiGrid(SHEET2_KEYS, 2, 2, W, H);
  } else if (currentView === 'sheet3') {
    renderMultiGrid(SHEET3_KEYS, 2, 2, W, H);
  } else {
    const p = VIEW_PRESETS[currentView] || VIEW_PRESETS.side;
    if (overrideW && overrideH) activeCam = configureCamForPreset(p, W / H);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    renderer.render(scene, activeCam);
  }
}

// Populate UI controls
const selLiv = document.getElementById('sel-livery');
for (const [k, v] of Object.entries(LIVERIES)) {
  const opt = document.createElement('option');
  opt.value = k;
  opt.textContent = v.name;
  if (k === initLivery) opt.selected = true;
  selLiv.appendChild(opt);
}
selLiv.addEventListener('change', () => {
  car.setLivery(selLiv.value);
  renderNow();
});
// Helmet picker
const selHelmet = document.getElementById('sel-helmet');
if (selHelmet) {
  const initHelmet = params.get('helmet') || '';
  const team = document.createElement('option');
  team.value = '';
  team.textContent = 'Helmet: team default';
  selHelmet.appendChild(team);
  for (const [k, d] of Object.entries(HELMET_DESIGNS)) {
    const opt = document.createElement('option');
    opt.value = k;
    opt.textContent = 'Helmet: ' + d.name;
    if (k === initHelmet) opt.selected = true;
    selHelmet.appendChild(opt);
  }
  if (initHelmet) car.setHelmet(initHelmet);
  selHelmet.addEventListener('change', () => {
    car.setHelmet(selHelmet.value || null);
    renderNow();
  });
}
// Paint layout picker: shows the chosen team colours in each of the candidate layouts
const selDesign = document.getElementById('sel-design');
if (selDesign) {
  const own = document.createElement('option');
  own.value = '';
  own.textContent = "Layout: livery's own";
  selDesign.appendChild(own);
  for (const [k, label] of Object.entries(LIVERY_DESIGNS)) {
    const opt = document.createElement('option');
    opt.value = k;
    opt.textContent = 'Layout: ' + label;
    if (k === initDesign) opt.selected = true;
    selDesign.appendChild(opt);
  }
  selDesign.addEventListener('change', () => {
    setLiveryDesignPreview(selDesign.value);
    car.setLivery(selLiv.value);
    renderNow();
  });
}
document.getElementById('btn-drs').addEventListener('click', (e) => {
  drsActive = !drsActive;
  e.target.classList.toggle('active', drsActive);
  applyDrs();
  renderNow();
});
document.getElementById('btn-driver').addEventListener('click', (e) => {
  showDriver = !showDriver;
  e.target.classList.toggle('active', showDriver);
  applyDriverVisibility();
  renderNow();
});
document.querySelectorAll('#hud button[data-view]').forEach((b) => {
  b.addEventListener('click', () => setView(b.dataset.view));
});

const boundsEl = document.getElementById('bounds-info');
function updateBoundsReadout() {
  car.root.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(car.root);
  const sz = b.getSize(new THREE.Vector3());
  if (boundsEl) {
    boundsEl.textContent = `L=${sz.z.toFixed(2)}m W=${sz.x.toFixed(2)}m H=${sz.y.toFixed(2)}m Z=[${b.min.z.toFixed(2)}..${b.max.z.toFixed(2)}] Y=[${b.min.y.toFixed(2)}..${b.max.y.toFixed(2)}]`;
  }
}
updateBoundsReadout();

const packTag = params.get('tag') || 'v6';
const btnSaveOne = document.getElementById('btn-save-one');
if (btnSaveOne) {
  btnSaveOne.addEventListener('click', () => {
    // Export at crisp 1920x1080 16:9 HD so every 2x2 sheet quadrant is an exact 960x540 16:9 frame matching Refs 1-10!
    const prevPR = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    renderer.setSize(1920, 1080, false);
    renderNow(1920, 1080);
    const url = renderer.domElement.toDataURL('image/png');
    renderer.setPixelRatio(prevPR);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    setView(currentView);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${packTag}_${currentView}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    btnSaveOne.textContent = `Saved ${a.download}`;
  });
}

let _onDesignerResize = null;
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (_onDesignerResize) {
    setView(currentView, { silent: true });
    _onDesignerResize();
  } else {
    setView(currentView);
  }
});

// Expose programmatic API for automated multi-angle capture & verification!
window.__CAR_STUDIO__ = {
  car, // the model itself, for inspecting parts and draw calls from the console
  // where a point seen from the side of the car (z along it, h above the ground) lies on the body texture: { u, v }
  sideToTexture: (z, h) => getBodySideMap()(z, h),
  setView,
  setLivery: (k) => { car.setLivery(k); selLiv.value = k; renderNow(); },
  // for the Garage's small pictures (src/ui/liveryPreviews.js)
  setHelmet: (k) => { car.setHelmet(k || null); renderNow(); },
  setCustomDesign: (d) => { setCustomDesign(d); car.refreshCustomDesign?.(); },
  setBackground: (hex) => { scene.background = new THREE.Color(hex); },
  /** A small JPEG of a view, w by h, cut from the middle of the picture. */
  capturePreview: (viewName, w, h) => {
    setView(viewName);
    renderNow();
    const src = renderer.domElement, c = document.createElement('canvas');
    c.width = w; c.height = h;
    const k = Math.max(w / src.width, h / src.height), sw = w / k, sh = h / k;
    c.getContext('2d').drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.82);
  },
  setCompound: (c) => { car.setCompound(c); renderNow(); },
  setDriver: (v) => { showDriver = Boolean(v); applyDriverVisibility(); renderNow(); },
  setDrs: (v) => { drsActive = Boolean(v); applyDrs(); renderNow(); },
  views: Object.keys(VIEW_PRESETS),
  captureDataUrl: (viewName) => {
    setView(viewName);
    renderNow();
    return renderer.domElement.toDataURL('image/png');
  },
  downloadView: (viewName, filename) => {
    setView(viewName);
    renderNow();
    const url = renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || `f1_${viewName}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return a.download;
  },
  getBounds: () => {
    car.root.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(car.root);
    return {
      min: b.min.toArray(),
      max: b.max.toArray(),
      size: b.getSize(new THREE.Vector3()).toArray(),
    };
  },
};

if (params.get('nohelmet') === '1' && car.helmetGrp) car.helmetGrp.visible = false;

function animate() {
  requestAnimationFrame(animate);
  if (!['grid6', 'grid10', 'sheet1', 'sheet2', 'sheet3'].includes(currentView) && activeCam === perspCam) {
    controls.update();
    renderer.render(scene, activeCam);
  }
}

// Non-destructive 3/4 car reference screenshot for Nano Banana (never alters the user's active camera or view offset)
function captureCarShot(w = 768, h = 432) {
  try {
    const preset = VIEW_PRESETS.front_right_34;
    const shotCam = new THREE.PerspectiveCamera(preset.fov || 30, w / h, 0.05, 100);
    shotCam.position.set(...preset.pos);
    shotCam.lookAt(...preset.target);
    shotCam.updateProjectionMatrix();
    const prevPR = renderer.getPixelRatio();
    const prevW = window.innerWidth, prevH = window.innerHeight;
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    renderer.render(scene, shotCam);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(renderer.domElement, 0, 0, w, h);
    const url = c.toDataURL('image/jpeg', 0.82);
    renderer.setPixelRatio(prevPR);
    renderer.setSize(prevW, prevH, false);
    renderNow();
    return url;
  } catch {
    return null;
  }
}

// The Garage's design studio: defer the first visible render until designStudio.js mounts & frames the car beside the panel
if (_isDesigner) {
  import('./designStudio.js').then((m) => {
    m.startDesigner({
      car,
      setView,
      renderNow,
      setDriver: (v) => { showDriver = Boolean(v); applyDriverVisibility(); },
      camera: () => activeCam,
      dom: renderer.domElement,
      part: params.get('part') === 'helmet' ? 'helmet' : 'car',
      onResize: (fn) => { _onDesignerResize = fn; },
      captureCarShot,
      preview: (view, w, h) => window.__CAR_STUDIO__.capturePreview(view, w, h),
    });
    animate();
  });
} else {
  setView(initView);
  animate();
}
