// APEX — Real-Time 3D WebGL Coastal Highway Steering-Wheel Driving Simulator
// Powered by Three.js + shared PhoneMotionController + SimAudioEngine.

import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.168.0/build/three.module.js';
import { PhoneMotionController } from '../../shared/sensors.js?v=10';
import { SimAudioEngine } from '../../shared/sim-audio.js?v=10';
import { SensorCalibrationWizard } from '../../shared/calibration.js?v=10';

const STORAGE_BEST_KEY = 'apex_high_score';
const STORAGE_AUTOGAS_KEY = 'apex_autogas';

const ROAD_HALF_WIDTH = 8.6;
const LANES = [-5.4, -1.8, 1.8, 5.4];
const ROAD_SEGMENTS = 128;
const SEG_LEN = 3.0; // 384m forward draw distance
const CHECKPOINT_INTERVAL = 1200; // meters

const BIOMES = [
  {
    name: 'PACIFIC COAST',
    skyTop: 0x1a6ed8,
    skyBottom: 0x9cd8ff,
    fogColor: 0x8bc9f2,
    sunColor: 0xfff6dc,
    ambientColor: 0x8bb4d9,
    oceanColor: 0x0b6796,
    cliffColor: 0x8c6d53,
    sunPos: [140, 120, -280],
    headlights: 0.0,
  },
  {
    name: 'GOLDEN CANYON',
    skyTop: 0x2d4a8a,
    skyBottom: 0xffa654,
    fogColor: 0xf4a261,
    sunColor: 0xffc878,
    ambientColor: 0xd48e66,
    oceanColor: 0x1c4a6b,
    cliffColor: 0x9e4b30,
    sunPos: [-90, 52, -310],
    headlights: 0.35,
  },
  {
    name: 'SUNSET BAY',
    skyTop: 0x161b40,
    skyBottom: 0xf25f5c,
    fogColor: 0x9b3e5a,
    sunColor: 0xff7043,
    ambientColor: 0x6f4a73,
    oceanColor: 0x13203d,
    cliffColor: 0x4f3241,
    sunPos: [-120, 22, -320],
    headlights: 0.78,
  },
  {
    name: 'ALPINE TWILIGHT',
    skyTop: 0x070d1f,
    skyBottom: 0x1c3663,
    fogColor: 0x122240,
    sunColor: 0x7cb8ff,
    ambientColor: 0x354d75,
    oceanColor: 0x091529,
    cliffColor: 0x253042,
    sunPos: [80, 65, -300],
    headlights: 1.0,
  },
];

const CAMERA_MODES = ['CHASE', 'COCKPIT', 'HOOD'];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Smooth parametric coastal highway curve & hills
function roadCurveX(dist) {
  return (
    Math.sin(dist * 0.0042) * 34 +
    Math.sin(dist * 0.0115 + 1.2) * 14 +
    Math.cos(dist * 0.0021) * 22
  );
}

function roadSlopeX(dist) {
  return (
    Math.cos(dist * 0.0042) * 34 * 0.0042 +
    Math.cos(dist * 0.0115 + 1.2) * 14 * 0.0115 -
    Math.sin(dist * 0.0021) * 22 * 0.0021
  );
}

function roadCurvature(dist) {
  return (
    -Math.sin(dist * 0.0042) * 34 * 0.0042 * 0.0042 -
    Math.sin(dist * 0.0115 + 1.2) * 14 * 0.0115 * 0.0115 -
    Math.cos(dist * 0.0021) * 22 * 0.0021 * 0.0021
  );
}

function roadElevY(dist) {
  return Math.sin(dist * 0.0055) * 6.5 + Math.cos(dist * 0.013) * 2.4;
}

function roadSlopeY(dist) {
  return Math.cos(dist * 0.0055) * 6.5 * 0.0055 - Math.sin(dist * 0.013) * 2.4 * 0.013;
}

// Procedural high-detail highway asphalt texture
function createRoadTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Deep asphalt base
  ctx.fillStyle = '#262b33';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle aggregate grain
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const shade = 30 + Math.floor(Math.random() * 26);
    ctx.fillStyle = `rgb(${shade},${shade + 3},${shade + 7})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle tire wear tracks along 4 lanes
  ctx.fillStyle = 'rgba(15, 18, 22, 0.22)';
  [92, 198, 314, 420].forEach((lx) => {
    ctx.fillRect(lx - 26, 0, 14, 512);
    ctx.fillRect(lx + 12, 0, 14, 512);
  });

  // Shoulder rumble strips (red & white edge curbs)
  for (let y = 0; y < 512; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? '#d93829' : '#e8edf2';
    ctx.fillRect(0, y, 16, 64);
    ctx.fillRect(496, y, 16, 64);
  }

  // Solid edge lines
  ctx.fillStyle = '#f4b41a';
  ctx.fillRect(24, 0, 7, 512);
  ctx.fillStyle = '#edf2f7';
  ctx.fillRect(481, 0, 7, 512);

  // Center double yellow / expressway divider
  ctx.fillStyle = '#f5b82e';
  ctx.fillRect(250, 0, 4, 512);
  ctx.fillRect(258, 0, 4, 512);

  // Dashed lane lines
  ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  for (let y = 16; y < 512; y += 128) {
    ctx.fillRect(138, y, 5, 64);
    ctx.fillRect(369, y, 5, 64);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createSkyTexture(topHex, bottomHex) {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  const top = new THREE.Color(topHex);
  const bot = new THREE.Color(bottomHex);
  const mid = top.clone().lerp(bot, 0.52);
  grad.addColorStop(0, '#' + top.getHexString());
  grad.addColorStop(0.55, '#' + mid.getHexString());
  grad.addColorStop(0.95, '#' + bot.getHexString());
  grad.addColorStop(1, '#' + bot.getHexString());
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Build Detailed 3D Player GT Supercar
function buildPlayerSupercar() {
  const group = new THREE.Group();

  const paintMat = new THREE.MeshStandardMaterial({
    color: 0xe83b1c,
    metalness: 0.62,
    roughness: 0.22,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x161a20,
    metalness: 0.3,
    roughness: 0.65,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1524,
    metalness: 0.9,
    roughness: 0.08,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xd0d8e2,
    metalness: 0.85,
    roughness: 0.2,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xff1e2d,
    emissive: 0xff1220,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xddf4ff,
    emissiveIntensity: 2.0,
  });

  // Lower chassis body
  const lower = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.54, 4.55), paintMat);
  lower.position.set(0, 0.48, 0);
  lower.castShadow = true;
  group.add(lower);

  // Sloped front hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.26, 1.55), paintMat);
  hood.position.set(0, 0.72, -1.25);
  hood.rotation.x = 0.12;
  group.add(hood);

  // Front carbon splitter
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.45), darkMat);
  splitter.position.set(0, 0.24, -2.18);
  group.add(splitter);

  // Sculpted cabin greenhouse
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.48, 2.05), glassMat);
  cabin.position.set(0, 0.96, 0.12);
  group.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.1, 1.32), paintMat);
  roof.position.set(0, 1.21, 0.18);
  group.add(roof);

  // Rear haunches / fenders
  [-0.86, 0.86].forEach((sx) => {
    const fender = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 1.7), paintMat);
    fender.position.set(sx, 0.76, 1.15);
    group.add(fender);

    // Side mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.18), paintMat);
    mirror.position.set(sx * 1.12, 0.9, -0.45);
    group.add(mirror);
  });

  // GT Carbon Rear Wing
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.08, 0.38), darkMat);
  wingBlade.position.set(0, 1.18, 2.04);
  wingBlade.rotation.x = 0.08;
  group.add(wingBlade);
  [-0.64, 0.64].forEach((sx) => {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.38, 0.22), darkMat);
    strut.position.set(sx, 0.96, 2.02);
    group.add(strut);
  });

  // Rear diffuser
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 0.35), darkMat);
  diffuser.position.set(0, 0.3, 2.2);
  group.add(diffuser);

  // Full-width LED taillight strip
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.12, 0.08), tailMat);
  tailBar.position.set(0, 0.68, 2.28);
  group.add(tailBar);

  // Front LED headlights
  [-0.74, 0.74].forEach((sx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.08), headMat);
    hl.position.set(sx, 0.58, -2.28);
    group.add(hl);
  });

  // Dual Nitro Exhaust Flames
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flames = [];
  [-0.42, 0.42].forEach((sx) => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.24, 10), alloyMat);
    pipe.rotation.x = Math.PI * 0.5;
    pipe.position.set(sx, 0.32, 2.34);
    group.add(pipe);

    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.25, 10), flameMat);
    cone.rotation.x = Math.PI * 0.5;
    cone.position.set(sx, 0.32, 3.0);
    group.add(cone);
    flames.push(cone);
  });

  // 4 Wheels (front pair inside steer pivots)
  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 16);
  tireGeo.rotateZ(Math.PI * 0.5);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.32, 10);
  rimGeo.rotateZ(Math.PI * 0.5);

  const frontPivots = [];
  const wheelMeshes = [];
  const wheelCoords = [
    [-0.98, 0.36, -1.36, true],
    [0.98, 0.36, -1.36, true],
    [-0.98, 0.36, 1.38, false],
    [0.98, 0.36, 1.38, false],
  ];

  wheelCoords.forEach(([x, y, z, isFront]) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const wheel = new THREE.Group();
    wheel.add(new THREE.Mesh(tireGeo, darkMat));
    wheel.add(new THREE.Mesh(rimGeo, alloyMat));
    pivot.add(wheel);
    group.add(pivot);
    wheelMeshes.push(wheel);
    if (isFront) frontPivots.push(pivot);
  });

  // Ground shadow blob
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.5, 5.1),
    new THREE.MeshBasicMaterial({ color: 0x040609, transparent: true, opacity: 0.48, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI * 0.5;
  shadow.position.y = 0.03;
  group.add(shadow);

  // Night Headlight Spot cones (simple bright projected light pools on asphalt)
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beamGeo = new THREE.PlaneGeometry(5.6, 28);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.rotation.x = -Math.PI * 0.5;
  beam.position.set(0, 0.06, -16);
  group.add(beam);

  return { group, tailMat, flameMat, flames, frontPivots, wheelMeshes, beamMat };
}

// Build 3D Interior Cockpit & Live Rotating Steering Wheel (for Cockpit Cam)
function buildCockpitInterior() {
  const root = new THREE.Group();

  const dashMat = new THREE.MeshStandardMaterial({ color: 0x11161f, roughness: 0.72, metalness: 0.25 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x293242, roughness: 0.38, metalness: 0.65 });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x1b2029, roughness: 0.85, metalness: 0.1 });
  const redStripeMat = new THREE.MeshStandardMaterial({
    color: 0xff4520,
    emissive: 0x991b1b,
    emissiveIntensity: 0.5,
  });
  const hoodPaint = new THREE.MeshStandardMaterial({ color: 0xe83b1c, metalness: 0.62, roughness: 0.22 });

  // Visible sculpted front hood outside windshield
  const extHood = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.18, 1.8), hoodPaint);
  extHood.position.set(0, -0.58, -1.65);
  extHood.rotation.x = 0.08;
  root.add(extHood);

  // Dashboard top cowl
  const dash = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.42, 0.75), dashMat);
  dash.position.set(0, -0.56, -0.78);
  root.add(dash);

  // Digital gauge hood binnacle
  const binnacle = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.18, 0.26), trimMat);
  binnacle.position.set(0, -0.32, -0.76);
  root.add(binnacle);

  // Glowing digital RPM strip on dashboard
  const rpmGlowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const rpmStrip = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.045), rpmGlowMat);
  rpmStrip.position.set(0, -0.31, -0.62);
  root.add(rpmStrip);

  // A-pillars framing the windshield
  [-0.86, 0.86].forEach((sx) => {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, 0.1), dashMat);
    pillar.position.set(sx, 0.05, -0.78);
    pillar.rotation.z = sx > 0 ? 0.24 : -0.24;
    pillar.rotation.x = -0.32;
    root.add(pillar);
  });

  // Top roof windshield header bar + rearview mirror
  const roofHeader = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.12, 0.24), dashMat);
  roofHeader.position.set(0, 0.48, -0.62);
  root.add(roofHeader);

  const mirrorStem = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.03), trimMat);
  mirrorStem.position.set(0, 0.4, -0.64);
  root.add(mirrorStem);

  const mirrorHousing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.075, 0.04), dashMat);
  mirrorHousing.position.set(0, 0.34, -0.64);
  root.add(mirrorHousing);

  const mirrorGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.25, 0.055),
    new THREE.MeshBasicMaterial({ color: 0x3b6e9c })
  );
  mirrorGlass.position.set(0, 0.34, -0.618);
  root.add(mirrorGlass);

  // Rotating 3D Racing Steering Wheel
  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(0, -0.34, -0.52);
  wheelPivot.rotation.x = -0.24;

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.022, 12, 32), gripMat);
  wheelPivot.add(rim);

  // Top 12-o'clock centering stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.05, 0.05), redStripeMat);
  stripe.position.set(0, 0.185, 0);
  wheelPivot.add(stripe);

  // 3 metallic spokes
  const spokeL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.032, 0.02), trimMat);
  spokeL.position.set(-0.085, -0.01, 0);
  wheelPivot.add(spokeL);

  const spokeR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.032, 0.02), trimMat);
  spokeR.position.set(0.085, -0.01, 0);
  wheelPivot.add(spokeR);

  const spokeB = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.16, 0.02), trimMat);
  spokeB.position.set(0, -0.09, 0);
  wheelPivot.add(spokeB);

  // Center hub cap
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.035, 16), dashMat);
  hub.rotation.x = Math.PI * 0.5;
  wheelPivot.add(hub);

  const badge = new THREE.Mesh(new THREE.CircleGeometry(0.022, 12), redStripeMat);
  badge.position.z = 0.019;
  wheelPivot.add(badge);

  root.add(wheelPivot);
  root.visible = false;
  return { root, wheelPivot, rpmGlowMat };
}

// Build Traffic Vehicle (sedan, suv, sport, truck)
const TRAFFIC_COLORS = [0xdce4ee, 0x2563eb, 0x334155, 0xf59e0b, 0x10b981, 0x94a3b8, 0xb91c1c, 0xf8fafc];

function buildTrafficVehicle(type) {
  const g = new THREE.Group();
  const color = TRAFFIC_COLORS[Math.floor(Math.random() * TRAFFIC_COLORS.length)];
  const bodyMat = new THREE.MeshStandardMaterial({ color, metalness: 0.45, roughness: 0.35 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x151922, roughness: 0.75 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f1a2c, metalness: 0.8, roughness: 0.15 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff2233, emissive: 0xff1122, emissiveIntensity: 1.5 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xfff3c4, emissiveIntensity: 1.4 });

  let width = 1.92;
  let length = 4.4;

  if (type === 'truck') {
    width = 2.3;
    length = 7.2;
    const cargo = new THREE.Mesh(
      new THREE.BoxGeometry(2.28, 2.35, 5.2),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 })
    );
    cargo.position.set(0, 1.65, 0.8);
    g.add(cargo);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.16, 1.75, 1.9), bodyMat);
    cab.position.set(0, 1.3, -2.5);
    g.add(cab);
    const wind = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.72, 0.1), glassMat);
    wind.position.set(0, 1.65, -3.46);
    g.add(wind);
  } else if (type === 'suv') {
    width = 2.02;
    length = 4.75;
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.82, 4.7), bodyMat);
    base.position.set(0, 0.68, 0);
    g.add(base);
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.68, 2.9), glassMat);
    top.position.set(0, 1.38, 0.22);
    g.add(top);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.08, 2.55), bodyMat);
    roof.position.set(0, 1.73, 0.25);
    g.add(roof);
  } else {
    // Sedan / coupe
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.64, 4.38), bodyMat);
    base.position.set(0, 0.56, 0);
    g.add(base);
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.52, 2.15), glassMat);
    top.position.set(0, 1.1, 0.12);
    g.add(top);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 1.6), bodyMat);
    roof.position.set(0, 1.37, 0.14);
    g.add(roof);
  }

  // Taillights & headlights
  [-width * 0.36, width * 0.36].forEach((sx) => {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.08), tailMat);
    tl.position.set(sx, 0.68, length * 0.5);
    g.add(tl);
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.15, 0.08), headMat);
    hl.position.set(sx, 0.65, -length * 0.5);
    g.add(hl);
  });

  // Wheels
  const wGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 12);
  wGeo.rotateZ(Math.PI * 0.5);
  [
    [-width * 0.48, 0.34, -length * 0.3],
    [width * 0.48, 0.34, -length * 0.3],
    [-width * 0.48, 0.34, length * 0.3],
    [width * 0.48, 0.34, length * 0.3],
  ].forEach(([wx, wy, wz]) => {
    const w = new THREE.Mesh(wGeo, darkMat);
    w.position.set(wx, wy, wz);
    g.add(w);
  });

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 1.2, length * 1.08),
    new THREE.MeshBasicMaterial({ color: 0x05070a, transparent: true, opacity: 0.42, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI * 0.5;
  shadow.position.y = 0.03;
  g.add(shadow);

  return { mesh: g, width, length };
}

// Build Roadside Tree (Cypress / Coastal Pine)
function buildTree() {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.32, 2.8, 7),
    new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.9 })
  );
  trunk.position.y = 1.4;
  g.add(trunk);

  const foliageMat = new THREE.MeshStandardMaterial({
    color: Math.random() > 0.4 ? 0x1f6e43 : 0x2c7a4b,
    roughness: 0.85,
  });
  const cone1 = new THREE.Mesh(new THREE.ConeGeometry(1.9, 4.6, 8), foliageMat);
  cone1.position.y = 4.6;
  g.add(cone1);
  const cone2 = new THREE.Mesh(new THREE.ConeGeometry(1.4, 3.4, 8), foliageMat);
  cone2.position.y = 6.7;
  g.add(cone2);
  return g;
}

// Build Highway Lamp Post
function buildLampPost() {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x7c8a99, metalness: 0.7, roughness: 0.35 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 7.6, 8), metal);
  pole.position.y = 3.8;
  g.add(pole);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 0.12), metal);
  arm.position.set(-1.1, 7.5, 0);
  g.add(arm);
  const bulb = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.1, 0.28),
    new THREE.MeshBasicMaterial({ color: 0xffe4a0 })
  );
  bulb.position.set(-2.1, 7.42, 0);
  g.add(bulb);
  return g;
}

// Build Checkpoint Overhead Gantry Arch
function buildCheckpointArch() {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.75, roughness: 0.3 });
  const glow = new THREE.MeshBasicMaterial({ color: 0xff9b3d });
  [-ROAD_HALF_WIDTH - 1.1, ROAD_HALF_WIDTH + 1.1].forEach((sx) => {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.7, 9.2, 0.7), steel);
    col.position.set(sx, 4.6, 0);
    g.add(col);
  });
  const beam = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF_WIDTH * 2 + 2.8, 1.3, 0.9), steel);
  beam.position.set(0, 8.8, 0);
  g.add(beam);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF_WIDTH * 2 + 1.4, 0.34, 1.0), glow);
  strip.position.set(0, 8.8, 0);
  g.add(strip);
  return g;
}

// ==================== MAIN APEX ENGINE ====================
class ApexGame {
  constructor() {
    this.canvas = document.getElementById('gl-canvas');
    this.vignette = document.getElementById('vignette');
    this.calloutStack = document.getElementById('callout-stack');

    this.motion = new PhoneMotionController({ maxRollDeg: 34, deadzone: 0.035 });
    this.audio = new SimAudioEngine();

    this.mode = 'arcade'; // 'arcade' | 'free'
    this.state = 'menu'; // 'menu' | 'playing' | 'paused' | 'gameover'
    this.camIndex = 0; // 0 CHASE, 1 COCKPIT, 2 HOOD
    this.autoGas = this._loadBool(STORAGE_AUTOGAS_KEY, true);
    this.bestScore = this._loadInt(STORAGE_BEST_KEY);

    // Player physics state
    this.dist = 0;
    this.laneX = 1.8;
    this.lateralVel = 0;
    this.speed = 36; // m/s (~130 km/h cruise in menu)
    this.maxSpeed = 78; // 280 km/h
    this.boostSpeed = 96; // 345 km/h
    this.gear = 1;
    this.rpm = 0.25;
    this.nitro = 100;
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.closePasses = 0;
    this.topSpeedKmh = 0;
    this.timeLeft = 48;
    this.hull = 4;
    this.invulnTimer = 0;
    this.nextCheckpoint = CHECKPOINT_INTERVAL;
    this.biomeIndex = 0;
    this.biomeBlend = 0;
    this.shakeTime = 0;
    this.shakeStrength = 0;
    this.damageFlash = 0;

    this._initThree();
    this._initWorld();
    this._bindUI();
    this._resize();
    window.addEventListener('resize', () => this._resize());

    this.lastTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _loadInt(k) {
    try {
      return Math.max(0, parseInt(localStorage.getItem(k) || '0', 10) || 0);
    } catch {
      return 0;
    }
  }

  _loadBool(k, fallback) {
    try {
      const v = localStorage.getItem(k);
      return v === null ? fallback : v === '1';
    } catch {
      return fallback;
    }
  }

  _initThree() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(BIOMES[0].fogColor, 0.0028);

    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.15, 700);
    this.scene.add(this.camera);

    // Lighting
    this.hemiLight = new THREE.HemisphereLight(0xcfe8ff, 0x4b5563, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff6dc, 2.1);
    this.sunLight.position.set(...BIOMES[0].sunPos);
    this.scene.add(this.sunLight);
  }

  _initWorld() {
    // Sky dome
    this.skyMat = new THREE.MeshBasicMaterial({
      map: createSkyTexture(BIOMES[0].skyTop, BIOMES[0].skyBottom),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(520, 24, 16), this.skyMat);
    this.scene.add(this.skyDome);

    // Sun disc
    this.sunMesh = new THREE.Mesh(
      new THREE.CircleGeometry(24, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff4d1, fog: false })
    );
    this.sunMesh.position.set(...BIOMES[0].sunPos);
    this.sunMesh.lookAt(0, 0, 0);
    this.scene.add(this.sunMesh);

    // Volumetric cloud puffs in distance
    this.clouds = [];
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      fog: false,
    });
    for (let i = 0; i < 18; i++) {
      const cGroup = new THREE.Group();
      const puffs = 3 + Math.floor(Math.random() * 3);
      for (let p = 0; p < puffs; p++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(7 + Math.random() * 8, 8, 8), cloudMat);
        s.scale.set(1.8, 0.65, 1.1);
        s.position.set((p - 1.2) * 9, Math.random() * 3, (Math.random() - 0.5) * 6);
        cGroup.add(s);
      }
      cGroup.position.set((Math.random() - 0.5) * 380, 56 + Math.random() * 44, -140 - Math.random() * 260);
      this.scene.add(cGroup);
      this.clouds.push(cGroup);
    }

    // Dynamic Curved Road Ribbon Mesh
    this.roadTexture = createRoadTexture();
    const vertCount = (ROAD_SEGMENTS + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices = [];

    for (let i = 0; i <= ROAD_SEGMENTS; i++) {
      // Upward surface normals for crisp sun & hemisphere lighting on asphalt + lane markings
      normals[i * 6 + 0] = 0;
      normals[i * 6 + 1] = 1;
      normals[i * 6 + 2] = 0;
      normals[i * 6 + 3] = 0;
      normals[i * 6 + 4] = 1;
      normals[i * 6 + 5] = 0;

      uvs[i * 4 + 0] = 0;
      uvs[i * 4 + 1] = i * 0.25;
      uvs[i * 4 + 2] = 1;
      uvs[i * 4 + 3] = i * 0.25;
      if (i < ROAD_SEGMENTS) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    this.roadGeo = new THREE.BufferGeometry();
    this.roadGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.roadGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    this.roadGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.roadGeo.setIndex(indices);

    const roadMat = new THREE.MeshStandardMaterial({
      map: this.roadTexture,
      roughness: 0.72,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    this.roadMesh = new THREE.Mesh(this.roadGeo, roadMat);
    this.roadMesh.frustumCulled = false;
    this.scene.add(this.roadMesh);

    // Left & Right Metallic Guardrails (dynamic ribbons)
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xdbe4ee,
      metalness: 0.65,
      roughness: 0.32,
      side: THREE.DoubleSide,
    });
    this.leftRailGeo = this._createRibbonGeo(1, 0.25, 0);
    this.rightRailGeo = this._createRibbonGeo(-1, 0.25, 0);
    this.leftRail = new THREE.Mesh(this.leftRailGeo, railMat);
    this.rightRail = new THREE.Mesh(this.rightRailGeo, railMat);
    this.leftRail.frustumCulled = false;
    this.rightRail.frustumCulled = false;
    this.scene.add(this.leftRail, this.rightRail);

    // Coastal Cliff Embankment on Right + Sandy Shoulder on Left
    this.cliffMat = new THREE.MeshStandardMaterial({
      color: BIOMES[0].cliffColor,
      roughness: 0.92,
      flatShading: true,
    });
    this.cliffGeo = this._createRibbonGeo();
    this.cliffMesh = new THREE.Mesh(this.cliffGeo, this.cliffMat);
    this.cliffMesh.frustumCulled = false;
    this.scene.add(this.cliffMesh);

    // Shimmering Ocean on Left
    this.oceanMat = new THREE.MeshStandardMaterial({
      color: BIOMES[0].oceanColor,
      metalness: 0.65,
      roughness: 0.18,
    });
    this.oceanMesh = new THREE.Mesh(new THREE.PlaneGeometry(520, 620), this.oceanMat);
    this.oceanMesh.rotation.x = -Math.PI * 0.5;
    this.oceanMesh.position.set(-220, -10.5, -180);
    this.scene.add(this.oceanMesh);

    // Recycled Roadside Props (Trees, Lamps, Coastal Rocks)
    this.props = [];
    for (let i = 0; i < 48; i++) {
      const worldZ = i * 8.2;
      const isLamp = i % 4 === 0;
      const side = i % 3 === 0 ? -1 : 1; // mostly right cliff side, some left coastal palms/lamps
      const mesh = isLamp ? buildLampPost() : buildTree();
      if (isLamp && side === -1) mesh.rotation.y = Math.PI;
      const lateral = side === 1 ? ROAD_HALF_WIDTH + 2.4 + (isLamp ? 0 : Math.random() * 8) : -ROAD_HALF_WIDTH - 2.2;
      this.scene.add(mesh);
      this.props.push({ mesh, worldZ, lateral, isLamp });
    }

    // Checkpoint Arch
    this.archMesh = buildCheckpointArch();
    this.scene.add(this.archMesh);

    // Player Supercar + Cockpit
    this.car = buildPlayerSupercar();
    this.scene.add(this.car.group);

    this.cockpit = buildCockpitInterior();
    this.camera.add(this.cockpit.root);

    // Drift Smoke Particle Pool
    this.smokeParticles = [];
    const smokeGeo = new THREE.SphereGeometry(0.28, 6, 6);
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(
        smokeGeo,
        new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0 })
      );
      m.visible = false;
      this.scene.add(m);
      this.smokeParticles.push({ mesh: m, life: 0, vx: 0, vy: 0, vz: 0 });
    }
    this.smokeIdx = 0;

    // Traffic Pool
    this.traffic = [];
    this._resetTraffic();
  }

  _createRibbonGeo(nx = 0, ny = 1, nz = 0) {
    const vertCount = (ROAD_SEGMENTS + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const len = Math.hypot(nx, ny, nz) || 1;
    const nnx = nx / len;
    const nny = ny / len;
    const nnz = nz / len;
    for (let i = 0; i < vertCount; i++) {
      normals[i * 3 + 0] = nnx;
      normals[i * 3 + 1] = nny;
      normals[i * 3 + 2] = nnz;
    }
    const indices = [];
    for (let i = 0; i < ROAD_SEGMENTS; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setIndex(indices);
    return geo;
  }

  _resetTraffic() {
    for (const t of this.traffic) {
      this.scene.remove(t.mesh);
    }
    this.traffic = [];
    const types = ['sedan', 'sedan', 'suv', 'truck'];
    for (let i = 0; i < 12; i++) {
      const type = types[i % types.length];
      const built = buildTrafficVehicle(type);
      const laneIdx = i % LANES.length;
      const worldZ = this.dist + 75 + i * 32 + Math.random() * 14;
      const speed = 22 + laneIdx * 4.5 + Math.random() * 6;
      this.scene.add(built.mesh);
      this.traffic.push({
        ...built,
        laneIdx,
        laneX: LANES[laneIdx],
        worldZ,
        speed,
        passed: false,
      });
    }
  }

  _roadRelativePoint(worldZ) {
    const localZ = worldZ - this.dist;
    const baseX = roadCurveX(this.dist);
    const slopeX = roadSlopeX(this.dist);
    const baseY = roadElevY(this.dist);
    const slopeY = roadSlopeY(this.dist);

    const dx = roadCurveX(worldZ) - baseX - slopeX * localZ;
    const dy = roadElevY(worldZ) - baseY - slopeY * localZ;
    return { x: dx, y: dy, z: -localZ };
  }

  _updateRoadGeometry() {
    const roadPos = this.roadGeo.attributes.position.array;
    const lRailPos = this.leftRailGeo.attributes.position.array;
    const rRailPos = this.rightRailGeo.attributes.position.array;
    const cliffPos = this.cliffGeo.attributes.position.array;

    const baseX = roadCurveX(this.dist);
    const slopeX = roadSlopeX(this.dist);
    const baseY = roadElevY(this.dist);
    const slopeY = roadSlopeY(this.dist);

    for (let i = 0; i <= ROAD_SEGMENTS; i++) {
      const localZ = (i - 4) * SEG_LEN; // start slightly behind car
      const worldZ = this.dist + localZ;
      const cx = roadCurveX(worldZ) - baseX - slopeX * localZ;
      const cy = roadElevY(worldZ) - baseY - slopeY * localZ;
      const vz = -localZ;

      const idx = i * 6;
      // Road surface
      roadPos[idx + 0] = cx - ROAD_HALF_WIDTH;
      roadPos[idx + 1] = cy;
      roadPos[idx + 2] = vz;
      roadPos[idx + 3] = cx + ROAD_HALF_WIDTH;
      roadPos[idx + 4] = cy;
      roadPos[idx + 5] = vz;

      // Left guardrail
      lRailPos[idx + 0] = cx - ROAD_HALF_WIDTH - 0.35;
      lRailPos[idx + 1] = cy + 0.15;
      lRailPos[idx + 2] = vz;
      lRailPos[idx + 3] = cx - ROAD_HALF_WIDTH - 0.35;
      lRailPos[idx + 4] = cy + 0.95;
      lRailPos[idx + 5] = vz;

      // Right guardrail
      rRailPos[idx + 0] = cx + ROAD_HALF_WIDTH + 0.35;
      rRailPos[idx + 1] = cy + 0.95;
      rRailPos[idx + 2] = vz;
      rRailPos[idx + 3] = cx + ROAD_HALF_WIDTH + 0.35;
      rRailPos[idx + 4] = cy + 0.15;
      rRailPos[idx + 5] = vz;

      // Right coastal cliff rise
      const cliffH = 16 + Math.sin(worldZ * 0.045) * 6 + Math.cos(worldZ * 0.09) * 3;
      cliffPos[idx + 0] = cx + ROAD_HALF_WIDTH + 0.8;
      cliffPos[idx + 1] = cy - 0.3;
      cliffPos[idx + 2] = vz;
      cliffPos[idx + 3] = cx + ROAD_HALF_WIDTH + 30;
      cliffPos[idx + 4] = cy + cliffH;
      cliffPos[idx + 5] = vz;
    }

    this.roadGeo.attributes.position.needsUpdate = true;
    this.leftRailGeo.attributes.position.needsUpdate = true;
    this.rightRailGeo.attributes.position.needsUpdate = true;
    this.cliffGeo.attributes.position.needsUpdate = true;
    this.cliffGeo.computeVertexNormals();

    // Scroll asphalt UV smoothly
    this.roadTexture.offset.y = -(this.dist / (SEG_LEN * 4)) % 1;
  }

  _applyBiome(idx) {
    const b = BIOMES[idx % BIOMES.length];
    this.scene.fog.color.setHex(b.fogColor);
    this.sunLight.color.setHex(b.sunColor);
    this.sunLight.position.set(...b.sunPos);
    this.sunMesh.position.set(...b.sunPos);
    this.sunMesh.lookAt(0, 0, 0);
    this.hemiLight.color.setHex(b.ambientColor);
    this.oceanMat.color.setHex(b.oceanColor);
    this.cliffMat.color.setHex(b.cliffColor);
    this.car.beamMat.opacity = b.headlights * 0.28;

    this.skyMat.map.dispose();
    this.skyMat.map = createSkyTexture(b.skyTop, b.skyBottom);
    this.skyMat.needsUpdate = true;

    const zoneEl = document.getElementById('hud-zone');
    if (zoneEl) zoneEl.textContent = b.name;
  }

  _spawnCallout(text, tone = 'gold') {
    const el = document.createElement('div');
    el.className = `callout-badge ${tone}`;
    el.textContent = text;
    this.calloutStack.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  _emitSmoke(x, z) {
    const p = this.smokeParticles[this.smokeIdx];
    this.smokeIdx = (this.smokeIdx + 1) % this.smokeParticles.length;
    p.mesh.visible = true;
    p.mesh.position.set(x, 0.22, z);
    p.mesh.scale.setScalar(0.7);
    p.life = 0.45;
    p.vx = (Math.random() - 0.5) * 1.6;
    p.vy = 1.2 + Math.random() * 0.8;
    p.vz = 14 + Math.random() * 6;
  }

  _bindUI() {
    const startBtn = document.getElementById('btn-start');
    const modePills = Array.from(document.querySelectorAll('.mode-pill'));
    modePills.forEach((pill) => {
      pill.addEventListener('click', () => {
        this.audio.click();
        modePills.forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        this.mode = pill.dataset.mode === 'free' ? 'free' : 'arcade';
      });
    });

    this.calibration = new SensorCalibrationWizard({
      motion: this.motion,
      audio: this.audio,
      type: 'driving',
      accent: 'apex',
      onComplete: () => {
        if (this.state === 'paused') {
          this.togglePause(false);
          this._spawnCallout('WHEEL CALIBRATED', 'cyan');
        } else {
          this.startRun();
        }
      },
    });

    startBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.click();
      document.getElementById('screen-start').classList.add('hidden');
      this.calibration.open({
        onCancel: () => {
          document.getElementById('screen-start').classList.remove('hidden');
        },
      });
    });

    // Camera switcher
    const cycleCam = () => {
      this.audio.click();
      this.camIndex = (this.camIndex + 1) % CAMERA_MODES.length;
      this._syncCameraUI();
    };
    document.getElementById('btn-cam').addEventListener('click', cycleCam);
    document.getElementById('btn-modal-cam').addEventListener('click', cycleCam);

    // Quick mid-drive HUD zero + Full Calibration Wizard from Pause Modal
    const recenter = () => {
      this.audio.click();
      this.motion.calibrate();
      this._spawnCallout('WHEEL ZEROED', 'cyan');
    };
    document.getElementById('btn-recenter').addEventListener('click', recenter);
    document.getElementById('btn-modal-recenter').addEventListener('click', () => {
      this.audio.click();
      document.getElementById('modal-pause').classList.add('hidden');
      this.calibration.open({
        onCancel: () => {
          document.getElementById('modal-pause').classList.remove('hidden');
        },
      });
    });

    // Mute
    const muteBtn = document.getElementById('btn-mute');
    const syncMute = () => {
      muteBtn.textContent = this.audio.isMuted() ? 'MUTE' : 'SFX';
    };
    muteBtn.addEventListener('click', () => {
      this.audio.toggleMute();
      syncMute();
    });
    syncMute();

    // Pause / Settings
    document.getElementById('btn-pause').addEventListener('click', () => this.togglePause(true));
    document.getElementById('btn-resume').addEventListener('click', () => this.togglePause(false));
    document.getElementById('btn-resume-top').addEventListener('click', () => this.togglePause(false));
    document.getElementById('btn-restart').addEventListener('click', () => {
      this.togglePause(false);
      this.startRun();
    });
    document.getElementById('btn-play-again').addEventListener('click', () => this.startRun());

    // Sensitivity slider
    const sensInput = document.getElementById('input-sens');
    sensInput.value = String(this.motion.sensitivity);
    sensInput.addEventListener('input', () => {
      this.motion.setSensitivity(parseFloat(sensInput.value));
    });

    // Auto-Gas toggle
    const autoGasBtn = document.getElementById('toggle-autogas');
    const syncAutoGas = () => {
      autoGasBtn.textContent = this.autoGas ? 'ON' : 'OFF';
      autoGasBtn.classList.toggle('on', this.autoGas);
      document.getElementById('btn-gas').classList.toggle('hidden', this.autoGas);
    };
    autoGasBtn.addEventListener('click', () => {
      this.audio.click();
      this.autoGas = !this.autoGas;
      try {
        localStorage.setItem(STORAGE_AUTOGAS_KEY, this.autoGas ? '1' : '0');
      } catch {}
      syncAutoGas();
    });
    syncAutoGas();

    // Fullscreen / landscape
    document.getElementById('btn-fullscreen').addEventListener('click', () => {
      this.audio.click();
      this.motion.tryFullscreenLandscape();
    });

    // Multi-touch Thumb Pedals (Brake / Gas / Nitro)
    const bindPedal = (id, prop) => {
      const el = document.getElementById(id);
      const down = (e) => {
        e.preventDefault();
        this.motion[prop] = true;
        el.classList.add('pressed');
      };
      const up = (e) => {
        e.preventDefault();
        this.motion[prop] = false;
        el.classList.remove('pressed');
      };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
    };
    bindPedal('btn-brake', 'touchBrake');
    bindPedal('btn-gas', 'touchGas');
    bindPedal('btn-boost', 'touchBoost');

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (this.state !== 'playing' && this.state !== 'paused') return;
      const k = e.key.toLowerCase();
      if (k === 'c') cycleCam();
      if (k === 'r') recenter();
      if (k === 'p' || k === 'escape') this.togglePause(this.state === 'playing');
      if (k === 'm') {
        this.audio.toggleMute();
        syncMute();
      }
    });

    this._syncCameraUI();
  }

  _syncCameraUI() {
    const label = CAMERA_MODES[this.camIndex];
    document.getElementById('btn-cam').textContent = `CAM: ${label}`;
    document.getElementById('btn-modal-cam').textContent = label;
    this.car.group.visible = label === 'CHASE';
    this.cockpit.root.visible = label === 'COCKPIT';
  }

  startRun() {
    this.state = 'playing';
    document.body.dataset.playing = '1';
    this.dist = 0;
    this.laneX = 1.8;
    this.lateralVel = 0;
    this.speed = 24;
    this.gear = 1;
    this.rpm = 0.25;
    this.nitro = 100;
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.closePasses = 0;
    this.topSpeedKmh = 0;
    this.timeLeft = 48;
    this.hull = 4;
    this.invulnTimer = 0;
    this.nextCheckpoint = CHECKPOINT_INTERVAL;
    this.biomeIndex = 0;
    this.damageFlash = 0;

    this._applyBiome(0);
    this._resetTraffic();
    this._syncHullUI();

    document.getElementById('screen-start').classList.add('hidden');
    document.getElementById('modal-pause').classList.add('hidden');
    document.getElementById('modal-gameover').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');

    const isFree = this.mode === 'free';
    document.getElementById('timer-divider').classList.toggle('hidden', isFree);
    document.getElementById('timer-stat').classList.toggle('hidden', isFree);
    document.getElementById('hull-card').classList.toggle('hidden', isFree);

    this.audio.startCarEngine();
    this._spawnCallout(isFree ? 'FREE CRUISE · ENJOY THE DRIVE' : 'GO! PASS TRAFFIC FOR NITRO', 'orange');
  }

  togglePause(pause) {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    this.state = pause ? 'paused' : 'playing';
    document.body.dataset.playing = pause ? '0' : '1';
    document.getElementById('modal-pause').classList.toggle('hidden', !pause);
    this.audio.click();
  }

  _finishRun(reason) {
    this.state = 'gameover';
    document.body.dataset.playing = '0';
    this.audio.updateCarEngine({ paused: true });

    const finalScore = Math.floor(this.score);
    if (finalScore > this.bestScore) {
      this.bestScore = finalScore;
      try {
        localStorage.setItem(STORAGE_BEST_KEY, String(this.bestScore));
      } catch {}
    }

    document.getElementById('over-title').textContent = reason;
    document.getElementById('over-badge').textContent = `${BIOMES[this.biomeIndex % BIOMES.length].name}`;
    document.getElementById('over-score').textContent = finalScore.toLocaleString();
    document.getElementById('over-best').textContent = this.bestScore.toLocaleString();
    document.getElementById('over-dist').textContent = `${(this.dist / 1000).toFixed(2)} km`;
    document.getElementById('over-extra').textContent = `${Math.round(this.topSpeedKmh)} km/h · ${this.closePasses}`;
    document.getElementById('modal-gameover').classList.remove('hidden');
  }

  _syncHullUI() {
    const pips = Array.from(document.querySelectorAll('#shield-pips .pip'));
    pips.forEach((pip, idx) => {
      pip.classList.toggle('active', idx < this.hull);
      pip.classList.toggle('warn', this.hull === 2);
      pip.classList.toggle('crit', this.hull === 1);
    });
  }

  _resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    if (this.state === 'menu') {
      // Live scenic highway cruise behind start screen
      this.dist += 34 * dt;
      this.laneX = Math.sin(now * 0.0007) * 3.2;
      this._updateSceneObjects(dt, 0, false, false);
      this._updateCamera(dt, 0, false);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.state === 'paused' || this.state === 'gameover') {
      this.audio.updateCarEngine({ paused: true });
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // Active Driving Physics
    const ctrl = this.motion.update(dt);
    const gasActive = this.autoGas ? !ctrl.brake : ctrl.gas;
    const nitroActive = ctrl.boost && this.nitro > 4 && !ctrl.brake;

    // Acceleration, braking & Nitro
    const targetMax = nitroActive ? this.boostSpeed : this.maxSpeed;
    if (nitroActive) {
      this.speed = Math.min(targetMax, this.speed + 36 * dt);
      this.nitro = Math.max(0, this.nitro - 28 * dt);
    } else if (ctrl.brake) {
      this.speed = Math.max(12, this.speed - 44 * dt);
      this.nitro = Math.min(100, this.nitro + 6 * dt);
    } else if (gasActive) {
      const accel = this.speed < 45 ? 20 : 11.5;
      this.speed = Math.min(this.maxSpeed, this.speed + accel * dt);
      this.nitro = Math.min(100, this.nitro + 4.5 * dt);
    } else {
      this.speed = Math.max(14, this.speed - 12 * dt);
    }

    // Road curvature centrifugal force + Steering wheel handling
    const curv = roadCurvature(this.dist);
    const centrifugal = -curv * this.speed * this.speed * 0.24;
    const steerPower = 15.5 * (0.55 + (this.speed / this.maxSpeed) * 0.55);
    const targetLatVel = ctrl.steer * steerPower + centrifugal;
    const grip = ctrl.brake ? 5.5 : 10.5;
    this.lateralVel += (targetLatVel - this.lateralVel) * Math.min(1, grip * dt);
    this.laneX += this.lateralVel * dt;

    // Guardrail bounce
    const maxLat = ROAD_HALF_WIDTH - 1.25;
    if (Math.abs(this.laneX) > maxLat) {
      this.laneX = Math.sign(this.laneX) * maxLat;
      this.lateralVel *= -0.35;
      this.speed = Math.max(20, this.speed * 0.94);
      this.shakeTime = 0.14;
      this.shakeStrength = 0.14;
    }

    // Advance along highway
    this.dist += this.speed * dt;
    const kmh = this.speed * 3.6;
    if (kmh > this.topSpeedKmh) this.topSpeedKmh = kmh;

    // 6-Speed Automatic Transmission & RPM
    const prevGear = this.gear;
    const speedFrac = clamp(this.speed / this.boostSpeed, 0, 1);
    this.gear = clamp(Math.floor(speedFrac * 6) + 1, 1, 6);
    if (this.gear !== prevGear && this.gear > prevGear) {
      this.audio.gearShift();
    }
    const gearMin = (this.gear - 1) / 6;
    const gearSpan = 1 / 6;
    this.rpm = clamp(0.24 + ((speedFrac - gearMin) / gearSpan) * 0.72, 0.2, 0.99);

    // Drift detection (hard cornering / braking turn)
    const driftAmt = clamp((Math.abs(ctrl.steer) * (this.speed / 65)) * (ctrl.brake ? 1.5 : 0.75), 0, 1);
    if (driftAmt > 0.42 && Math.random() < 0.55) {
      this._emitSmoke(this.laneX - 0.85, 1.5);
      this._emitSmoke(this.laneX + 0.85, 1.5);
    }

    // Score & Combo decay
    this.score += this.speed * dt * 1.4 * this.combo;
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }

    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    if (this.damageFlash > 0) this.damageFlash -= dt;

    // Checkpoints & Biome progression
    if (this.dist >= this.nextCheckpoint) {
      this.nextCheckpoint += CHECKPOINT_INTERVAL;
      this.biomeIndex++;
      this._applyBiome(this.biomeIndex);
      this.audio.checkpoint();
      this.score += 1000;
      if (this.mode === 'arcade') {
        this.timeLeft = Math.min(60, this.timeLeft + 22);
        this._spawnCallout(`CHECKPOINT! +22s · ${BIOMES[this.biomeIndex % BIOMES.length].name}`, 'gold');
      } else {
        this._spawnCallout(`SECTOR: ${BIOMES[this.biomeIndex % BIOMES.length].name}`, 'gold');
      }
    }

    // Timer check (Highway Run mode)
    if (this.mode === 'arcade') {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this._finishRun('TIME UP — GREAT RUN');
        return;
      }
    }

    // Traffic simulation, slipstream, close pass, and collision
    let slipstreaming = false;
    for (const t of this.traffic) {
      t.worldZ += t.speed * dt;
      const relZ = t.worldZ - this.dist;

      // Recycle passed traffic ahead
      if (relZ < -26) {
        let maxZ = this.dist + 220;
        for (const o of this.traffic) {
          if (o.worldZ > maxZ) maxZ = o.worldZ;
        }
        t.worldZ = Math.max(this.dist + 240, maxZ + 22 + Math.random() * 26);
        t.laneIdx = Math.floor(Math.random() * LANES.length);
        t.laneX = LANES[t.laneIdx];
        t.speed = 21 + t.laneIdx * 4.5 + Math.random() * 7;
        t.passed = false;
      }

      const latDist = Math.abs(this.laneX - t.laneX);

      // Slipstream draft charging
      if (relZ > 5 && relZ < 24 && latDist < 1.7 && this.speed > t.speed + 4) {
        slipstreaming = true;
      }

      // Close Pass detection
      if (!t.passed && relZ < 0 && relZ > -8 && latDist < 3.45 && latDist >= (t.width * 0.5 + 0.92)) {
        t.passed = true;
        if (kmh > 95) {
          this.closePasses++;
          this.combo = Math.min(8, this.combo + 1);
          this.comboTimer = 4.2;
          const pts = 250 * this.combo;
          this.score += pts;
          this.nitro = Math.min(100, this.nitro + 18);
          this.audio.nearMiss(this.combo);
          this._spawnCallout(`CLOSE PASS ×${this.combo}  +${pts}`, 'cyan');
        }
      }

      // Collision detection
      const hitZ = t.length * 0.48 + 2.05;
      const hitX = t.width * 0.48 + 0.92;
      if (Math.abs(relZ) < hitZ && latDist < hitX && this.invulnTimer <= 0) {
        this.audio.crash();
        this.invulnTimer = 1.4;
        this.damageFlash = 0.45;
        this.shakeTime = 0.35;
        this.shakeStrength = 0.45;
        this.combo = 1;
        this.comboTimer = 0;
        this.speed = Math.max(18, this.speed * 0.52);
        // Push away cleanly from traffic lane
        this.laneX += this.laneX >= t.laneX ? 1.8 : -1.8;
        this.laneX = clamp(this.laneX, -maxLat, maxLat);

        if (this.mode === 'arcade') {
          this.hull--;
          this._syncHullUI();
          this._spawnCallout('IMPACT! HULL DAMAGED', 'red');
          if (this.hull <= 0) {
            this._finishRun('CAR WRECKED');
            return;
          }
        } else {
          this._spawnCallout('SCRAPE!', 'orange');
        }
      }
    }

    if (slipstreaming) {
      this.nitro = Math.min(100, this.nitro + 16 * dt);
    }

    // Update Audio & Visuals
    this.audio.updateCarEngine({
      rpmNorm: this.rpm,
      speedNorm: speedFrac,
      driftAmount: driftAmt,
      nitro: nitroActive,
      paused: false,
    });

    this._updateSceneObjects(dt, ctrl.steer, ctrl.brake, nitroActive);
    this._updateCamera(dt, ctrl.steer, nitroActive);
    this._updateHUD(kmh, ctrl.wheelAngleDeg, nitroActive);

    this.renderer.render(this.scene, this.camera);
  }

  _updateSceneObjects(dt, steer, braking, nitroActive) {
    this._updateRoadGeometry();

    // Update Player Car
    const carPt = this._roadRelativePoint(this.dist);
    this.car.group.position.set(carPt.x + this.laneX, carPt.y, 0);
    this.car.group.rotation.y = -steer * 0.16;
    this.car.group.rotation.z = -steer * 0.055; // realistic suspension body roll

    // Spin & steer wheels
    this.car.wheelMeshes.forEach((w) => {
      w.rotation.x -= this.speed * dt * 2.6;
    });
    this.car.frontPivots.forEach((p) => {
      p.rotation.y = -steer * 0.38;
    });

    // Brake light & Nitro exhaust flare
    this.car.tailMat.emissiveIntensity = braking ? 3.8 : 1.3;
    this.car.flameMat.opacity = nitroActive ? 0.72 + Math.random() * 0.28 : 0;
    const flameLen = nitroActive ? 0.9 + Math.random() * 0.45 : 0.1;
    this.car.flames.forEach((f) => f.scale.set(1, flameLen, 1));

    // Flicker car during invulnerability
    if (this.invulnTimer > 0 && CAMERA_MODES[this.camIndex] === 'CHASE') {
      this.car.group.visible = Math.floor(this.invulnTimer * 16) % 2 === 0;
    } else {
      this.car.group.visible = CAMERA_MODES[this.camIndex] === 'CHASE';
    }

    // Cockpit 3D steering wheel rotation synced 1:1 to phone steer
    this.cockpit.wheelPivot.rotation.z = -steer * 1.45;
    this.cockpit.rpmGlowMat.color.setHex(
      nitroActive ? 0x38bdf8 : this.rpm > 0.85 ? 0xf43f5e : 0x34d399
    );

    // Update Traffic positions along curved road
    for (const t of this.traffic) {
      const pt = this._roadRelativePoint(t.worldZ);
      const ptAhead = this._roadRelativePoint(t.worldZ + 4);
      t.mesh.position.set(pt.x + t.laneX, pt.y, pt.z);
      t.mesh.rotation.y = Math.atan2(pt.x - ptAhead.x, ptAhead.z - pt.z);
    }

    // Update Roadside Props
    for (const p of this.props) {
      if (p.worldZ < this.dist - 16) {
        p.worldZ += 48 * 8.2;
      }
      const pt = this._roadRelativePoint(p.worldZ);
      p.mesh.position.set(pt.x + p.lateral, pt.y, pt.z);
    }

    // Update Checkpoint Arch
    const archRel = this.nextCheckpoint - this.dist;
    this.archMesh.visible = archRel < 360 && archRel > -15;
    if (this.archMesh.visible) {
      const pt = this._roadRelativePoint(this.nextCheckpoint);
      this.archMesh.position.set(pt.x, pt.y, pt.z);
    }

    // Drift smoke particles
    for (const s of this.smokeParticles) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.scale.addScalar(dt * 2.2);
      s.mesh.material.opacity = s.life * 0.9;
    }

    // Gentle cloud drift
    for (const c of this.clouds) {
      c.position.x += dt * 0.8;
      if (c.position.x > 220) c.position.x = -220;
    }
  }

  _updateCamera(dt, steer, nitroActive) {
    const mode = CAMERA_MODES[this.camIndex];
    const targetFov = (mode === 'COCKPIT' ? 68 : 62) + (this.speed / this.boostSpeed) * 14 + (nitroActive ? 7 : 0);
    this.camera.fov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
    this.camera.updateProjectionMatrix();

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      shakeX = (Math.random() - 0.5) * this.shakeStrength;
      shakeY = (Math.random() - 0.5) * this.shakeStrength;
    }

    const lookPt = this._roadRelativePoint(this.dist + 48);

    if (mode === 'CHASE') {
      const targetX = this.laneX * 0.88 - steer * 0.55;
      this.camera.position.x = lerp(this.camera.position.x, targetX, Math.min(1, dt * 9)) + shakeX;
      this.camera.position.y = lerp(this.camera.position.y, 2.75, Math.min(1, dt * 9)) + shakeY;
      this.camera.position.z = lerp(this.camera.position.z, 6.2 + (nitroActive ? 0.65 : 0), Math.min(1, dt * 6));
      this.camera.lookAt(lookPt.x * 0.42 + this.laneX * 0.65, lookPt.y * 0.35 + 1.1, -36);
      this.camera.rotation.z = lerp(this.camera.rotation.z, -steer * 0.035, Math.min(1, dt * 7));
    } else if (mode === 'COCKPIT') {
      this.camera.position.set(this.laneX + shakeX * 0.4, 1.24 + shakeY * 0.4, 0.32);
      this.camera.lookAt(lookPt.x * 0.45 + this.laneX, lookPt.y * 0.45 + 1.15, -42);
      this.camera.rotation.z = -steer * 0.025;
    } else {
      // HOOD CAM
      this.camera.position.set(this.laneX + shakeX * 0.4, 1.02 + shakeY * 0.4, -1.65);
      this.camera.lookAt(lookPt.x * 0.45 + this.laneX, lookPt.y * 0.45 + 0.95, -46);
      this.camera.rotation.z = -steer * 0.03;
    }
  }

  _updateHUD(kmh, wheelAngleDeg, nitroActive) {
    document.getElementById('hud-score').textContent = Math.floor(this.score).toLocaleString();
    document.getElementById('hud-dist').textContent = `${(this.dist / 1000).toFixed(1)} km`;
    document.getElementById('hud-time').textContent = this.timeLeft.toFixed(1);
    document.getElementById('hud-combo').textContent = `×${this.combo}`;
    document.getElementById('hud-speed').textContent = String(Math.round(kmh));
    document.getElementById('hud-gear').textContent = String(this.gear);

    const rpmK = (1.1 + this.rpm * 7.4).toFixed(1);
    document.getElementById('hud-rpm-txt').textContent = `${rpmK}K`;
    document.getElementById('bar-rpm').style.width = `${Math.round(this.rpm * 100)}%`;

    document.getElementById('hud-nitro-txt').textContent = `${Math.round(this.nitro)}%`;
    document.getElementById('bar-nitro').style.width = `${Math.round(this.nitro)}%`;

    document.getElementById('wheel-svg').style.transform = `rotate(${wheelAngleDeg.toFixed(1)}deg)`;

    this.vignette.classList.toggle('damage', this.damageFlash > 0);
    this.vignette.classList.toggle('boost', nitroActive && this.damageFlash <= 0);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new ApexGame();
});
