// AERO — Real-Time 3D WebGL Alpine & Ocean Fighter Jet Flight Simulator
// Powered by Three.js + shared PhoneMotionController + SimAudioEngine + Fighter Glass HUD.

import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.168.0/build/three.module.js';
import { PhoneMotionController } from '../../shared/sensors.js?v=10';
import { SimAudioEngine } from '../../shared/sim-audio.js?v=10';
import { SensorCalibrationWizard } from '../../shared/calibration.js?v=10';

const STORAGE_BEST_KEY = 'aero_high_score';

const TERRAIN_SIZE = 1440;
const TERRAIN_SEG = 72; // 20m cell resolution, ultra fast vertex updates
const TERRAIN_STEP = TERRAIN_SIZE / TERRAIN_SEG;
const WATER_LEVEL = 0;

const CAMERA_MODES = ['CHASE', 'COCKPIT', 'NOSE'];

const SKY_THEMES = [
  {
    name: 'ALPINE DAWN',
    skyTop: 0x1057b8,
    skyBottom: 0x99d9ff,
    fogColor: 0x8dc9f0,
    sunColor: 0xfff7e0,
    hemiSky: 0xbce3ff,
    hemiGround: 0x3b5949,
    oceanColor: 0x0b6b99,
    sunPos: [380, 260, -520],
  },
  {
    name: 'AZURE ARCHIPELAGO',
    skyTop: 0x0973c4,
    skyBottom: 0x8ee7f5,
    fogColor: 0x7fd7e8,
    sunColor: 0xffffff,
    hemiSky: 0xd0f5ff,
    hemiGround: 0x2d6658,
    oceanColor: 0x0882a6,
    sunPos: [-220, 340, -480],
  },
  {
    name: 'GOLDEN CANYON',
    skyTop: 0x2a4585,
    skyBottom: 0xff9b54,
    fogColor: 0xea9862,
    sunColor: 0xffc670,
    hemiSky: 0xffcba4,
    hemiGround: 0x5c3c2e,
    oceanColor: 0x194769,
    sunPos: [-420, 110, -450],
  },
  {
    name: 'STRATOSPHERE DUSK',
    skyTop: 0x060b1c,
    skyBottom: 0x1e3c72,
    fogColor: 0x162b52,
    sunColor: 0x8cc2ff,
    hemiSky: 0x5c85c4,
    hemiGround: 0x172030,
    oceanColor: 0x081a33,
    sunPos: [320, 140, -520],
  },
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Deterministic multi-octave alpine peaks, valleys & coastal ocean fjords
function terrainHeight(x, z) {
  const macro =
    Math.sin(x * 0.0024) * Math.cos(z * 0.0021) * 86 +
    Math.sin((x + z) * 0.0017 + 1.1) * 52;
  const ridge =
    Math.abs(Math.sin(x * 0.0053 + 0.6) * Math.cos(z * 0.0049 - 0.4)) * 68;
  const detail =
    Math.sin(x * 0.015 + z * 0.012) * 14 +
    Math.cos(x * 0.029 - z * 0.025) * 6;
  // Carve dramatic sweeping fjord channels so ocean bays thread between alpine peaks
  const fjord = Math.sin(x * 0.0032 - Math.cos(z * 0.0022) * 1.4) * 44;
  return macro + ridge + detail + fjord - 42;
}

function createSkyTexture(topHex, bottomHex) {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  const top = new THREE.Color(topHex);
  const bot = new THREE.Color(bottomHex);
  const mid = top.clone().lerp(bot, 0.48);
  grad.addColorStop(0, '#' + top.getHexString());
  grad.addColorStop(0.54, '#' + mid.getHexString());
  grad.addColorStop(0.92, '#' + bot.getHexString());
  grad.addColorStop(1, '#' + bot.getHexString());
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Build Detailed 3D Supersonic Fighter Jet
function buildFighterJet() {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xdbe3ec,
    metalness: 0.58,
    roughness: 0.28,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.5,
    roughness: 0.45,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0x06b6d4,
    emissive: 0x0891b2,
    emissiveIntensity: 0.35,
    roughness: 0.3,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0x0b1f33,
    metalness: 0.92,
    roughness: 0.08,
  });
  const nozzleMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.85,
    roughness: 0.25,
  });

  // Main fuselage spine
  const fuselage = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.72, 6.2), bodyMat);
  fuselage.position.set(0, 0, 0.2);
  group.add(fuselage);

  // Sharp aerodynamic nose cone
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.58, 3.1, 10), bodyMat);
  nose.rotation.x = -Math.PI * 0.5;
  nose.position.set(0, -0.02, -4.4);
  group.add(nose);

  // Tinted bubble canopy
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.56, 14, 10), canopyMat);
  canopy.scale.set(0.86, 0.68, 2.7);
  canopy.position.set(0, 0.44, -1.3);
  group.add(canopy);

  // Twin side air intakes
  [-0.78, 0.78].forEach((sx) => {
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.54, 3.4), trimMat);
    intake.position.set(sx, -0.06, 0.6);
    group.add(intake);
  });

  // Swept Delta Main Wings (custom extruded triangle-ish shape)
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, -1.6);
  wingShape.lineTo(4.6, 1.5);
  wingShape.lineTo(4.6, 2.35);
  wingShape.lineTo(0, 2.1);
  wingShape.closePath();

  const wingExtrude = new THREE.ExtrudeGeometry(wingShape, { depth: 0.12, bevelEnabled: false });
  wingExtrude.rotateX(Math.PI * 0.5);

  const rightWing = new THREE.Mesh(wingExtrude, bodyMat);
  rightWing.position.set(0.4, 0.04, 0.2);
  group.add(rightWing);

  const leftWing = rightWing.clone();
  leftWing.scale.x = -1;
  leftWing.position.set(-0.4, 0.04, 0.2);
  group.add(leftWing);

  // Racing cyan wing accent stripes
  [-2.5, 2.5].forEach((sx) => {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 0.42), stripeMat);
    stripe.position.set(sx, 0.02, 1.4);
    group.add(stripe);
  });

  // Wingtip Navigation Lights (Red Port / Green Starboard)
  const portLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xff2b44 })
  );
  portLight.position.set(-5.0, 0.02, 2.1);
  group.add(portLight);

  const stbdLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x22ff88 })
  );
  stbdLight.position.set(5.0, 0.02, 2.1);
  group.add(stbdLight);

  // Canted Twin Vertical Tail Stabilizers
  const finGeo = new THREE.BoxGeometry(0.12, 1.45, 1.7);
  [-0.76, 0.76].forEach((sx) => {
    const fin = new THREE.Mesh(finGeo, trimMat);
    fin.position.set(sx, 0.82, 2.45);
    fin.rotation.z = sx > 0 ? -0.34 : 0.34;
    fin.rotation.x = 0.24;
    group.add(fin);
  });

  // Horizontal rear elevators
  [-1.7, 1.7].forEach((sx) => {
    const elev = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 0.95), bodyMat);
    elev.position.set(sx, -0.02, 2.95);
    group.add(elev);
  });

  // Dual Jet Exhaust Nozzles + Glowing Afterburner Cones
  const abOuterMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const abCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const abCones = [];
  [-0.36, 0.36].forEach((sx) => {
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.7, 12), nozzleMat);
    noz.rotation.x = Math.PI * 0.5;
    noz.position.set(sx, 0, 3.45);
    group.add(noz);

    const coneGroup = new THREE.Group();
    coneGroup.position.set(sx, 0, 3.8);
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.27, 2.6, 12), abOuterMat);
    outer.rotation.x = Math.PI * 0.5;
    outer.position.z = 1.3;
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.6, 10), abCoreMat);
    inner.rotation.x = Math.PI * 0.5;
    inner.position.z = 0.8;
    coneGroup.add(outer, inner);
    group.add(coneGroup);
    abCones.push(coneGroup);
  });

  return { group, abCones, abOuterMat, abCoreMat };
}

// Build Glowing 3D Aerial Course Ring
function buildSkyRing() {
  const g = new THREE.Group();
  const outerMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x06b6d4,
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.5,
  });
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.85,
  });

  const torus = new THREE.Mesh(new THREE.TorusGeometry(19, 0.95, 10, 32), outerMat);
  g.add(torus);

  const bullseyeRing = new THREE.Mesh(new THREE.TorusGeometry(7.8, 0.35, 8, 24), innerMat);
  g.add(bullseyeRing);

  // 4 cardinal accent fins
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 4.2, 1.6), outerMat);
    fin.position.set(Math.cos(a) * 21.2, Math.sin(a) * 21.2, 0);
    fin.rotation.z = a + Math.PI / 2;
    g.add(fin);
  }

  return { mesh: g, outerMat, innerMat };
}

// ==================== MAIN AERO ENGINE ====================
class AeroGame {
  constructor() {
    this.canvas = document.getElementById('gl-canvas');
    this.hudCanvas = document.getElementById('hud-canvas');
    this.hudCtx = this.hudCanvas.getContext('2d');
    this.vignette = document.getElementById('vignette');
    this.calloutStack = document.getElementById('callout-stack');

    this.motion = new PhoneMotionController({ maxRollDeg: 34, maxPitchDeg: 26, deadzone: 0.04 });
    this.audio = new SimAudioEngine();

    this.mode = 'course'; // 'course' | 'free'
    this.state = 'menu'; // 'menu' | 'playing' | 'paused' | 'gameover'
    this.camIndex = 0; // 0 CHASE, 1 COCKPIT, 2 NOSE
    this.bestScore = this._loadInt(STORAGE_BEST_KEY);

    // Jet Flight State
    this.pos = new THREE.Vector3(0, 92, 0);
    this.yaw = 0; // heading rad (0 = -Z)
    this.pitch = 0; // rad (+ = climb, - = dive)
    this.roll = 0; // rad (+ = right wing down)
    this.speed = 92; // m/s (1 m/s ~ 3.9 KTS arcade scale => ~360 KTS cruise)
    this.afterburnerFuel = 100;
    this.gForce = 1.0;

    // Gameplay metrics
    this.score = 0;
    this.ringsCleared = 0;
    this.streak = 1;
    this.timeLeft = 55;
    this.hull = 3;
    this.invulnTimer = 0;
    this.maxSpeedKts = 0;
    this.barrelRolls = 0;
    this.rollAccumulator = 0;
    this.skimCooldown = 0;
    this.warnCooldown = 0;
    this.damageFlash = 0;
    this.inCloud = false;
    this.themeIndex = 0;

    // Terrain grid snap tracking
    this.lastSnapX = NaN;
    this.lastSnapZ = NaN;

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

  _initThree() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(SKY_THEMES[0].fogColor, 0.00145);

    this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.4, 1500);
    this.scene.add(this.camera);

    this.hemiLight = new THREE.HemisphereLight(SKY_THEMES[0].hemiSky, SKY_THEMES[0].hemiGround, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(SKY_THEMES[0].sunColor, 2.0);
    this.sunLight.position.set(...SKY_THEMES[0].sunPos);
    this.scene.add(this.sunLight);
  }

  _initWorld() {
    // Sky dome (follows jet position)
    this.skyMat = new THREE.MeshBasicMaterial({
      map: createSkyTexture(SKY_THEMES[0].skyTop, SKY_THEMES[0].skyBottom),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(1200, 24, 16), this.skyMat);
    this.scene.add(this.skyDome);

    // Sun disc
    this.sunMesh = new THREE.Mesh(
      new THREE.CircleGeometry(52, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff8dc, fog: false })
    );
    this.scene.add(this.sunMesh);

    // Dynamic Infinite Terrain Mesh
    this.terrainGeo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEG, TERRAIN_SEG);
    this.terrainGeo.rotateX(-Math.PI * 0.5);
    const vertCount = this.terrainGeo.attributes.position.count;
    this.terrainGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    });
    this.terrainMesh = new THREE.Mesh(this.terrainGeo, terrainMat);
    this.terrainMesh.frustumCulled = false;
    this.scene.add(this.terrainMesh);

    // Infinite Shimmering Ocean Plane
    this.oceanMat = new THREE.MeshStandardMaterial({
      color: SKY_THEMES[0].oceanColor,
      metalness: 0.72,
      roughness: 0.16,
    });
    this.oceanMesh = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), this.oceanMat);
    this.oceanMesh.rotation.x = -Math.PI * 0.5;
    this.oceanMesh.position.y = WATER_LEVEL;
    this.scene.add(this.oceanMesh);

    // Volumetric Cloud Clusters (recycled around jet)
    this.clouds = [];
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.86,
    });
    for (let i = 0; i < 34; i++) {
      const cGroup = new THREE.Group();
      const puffs = 3 + Math.floor(Math.random() * 3);
      for (let p = 0; p < puffs; p++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(12 + Math.random() * 14, 8, 8), cloudMat);
        s.scale.set(1.75, 0.62, 1.35);
        s.position.set((p - 1.2) * 14, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 12);
        cGroup.add(s);
      }
      cGroup.position.set(
        (Math.random() - 0.5) * 1100,
        92 + Math.random() * 95,
        (Math.random() - 0.5) * 1100
      );
      this.scene.add(cGroup);
      this.clouds.push(cGroup);
    }

    // Fighter Jet
    this.jet = buildFighterJet();
    this.scene.add(this.jet.group);

    // Wingtip Vapor Trails (2 rolling Line geometries)
    this.trailLength = 26;
    this.leftTrailPts = Array.from({ length: this.trailLength }, () => new THREE.Vector3());
    this.rightTrailPts = Array.from({ length: this.trailLength }, () => new THREE.Vector3());
    const trailMat = new THREE.LineBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.55 });
    this.leftTrailGeo = new THREE.BufferGeometry().setFromPoints(this.leftTrailPts);
    this.rightTrailGeo = new THREE.BufferGeometry().setFromPoints(this.rightTrailPts);
    this.leftTrail = new THREE.Line(this.leftTrailGeo, trailMat);
    this.rightTrail = new THREE.Line(this.rightTrailGeo, trailMat);
    this.leftTrail.frustumCulled = false;
    this.rightTrail.frustumCulled = false;
    this.scene.add(this.leftTrail, this.rightTrail);

    // Sky Course Rings Queue (always 4 rings ahead visible)
    this.rings = [];
    this._resetCourseRings();
  }

  _updateTerrain(centerX, centerZ) {
    const snapX = Math.round(centerX / TERRAIN_STEP) * TERRAIN_STEP;
    const snapZ = Math.round(centerZ / TERRAIN_STEP) * TERRAIN_STEP;
    if (snapX === this.lastSnapX && snapZ === this.lastSnapZ) return;

    this.lastSnapX = snapX;
    this.lastSnapZ = snapZ;
    this.terrainMesh.position.set(snapX, 0, snapZ);

    const posAttr = this.terrainGeo.attributes.position;
    const colAttr = this.terrainGeo.attributes.color;
    const c = new THREE.Color();

    for (let i = 0; i < posAttr.count; i++) {
      const lx = posAttr.getX(i);
      const lz = posAttr.getZ(i);
      const wx = lx + snapX;
      const wz = lz + snapZ;
      const h = terrainHeight(wx, wz);
      posAttr.setY(i, h);

      // Realistic altitude-based biome vertex shading
      if (h < -3) {
        c.setRGB(0.05, 0.25, 0.36); // deep seabed
      } else if (h < 3.5) {
        c.setRGB(0.76, 0.69, 0.52); // coastal sand beach
      } else if (h < 28) {
        c.setRGB(0.18, 0.45, 0.24); // lush valley forest
      } else if (h < 56) {
        c.setRGB(0.25, 0.39, 0.23); // upper alpine pine
      } else if (h < 84) {
        c.setRGB(0.45, 0.44, 0.43); // rugged granite ridge
      } else {
        c.setRGB(0.93, 0.96, 0.99); // snow-capped summit
      }
      colAttr.setXYZ(i, c.r, c.g, c.b);
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    this.terrainGeo.computeVertexNormals();
  }

  _resetCourseRings() {
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
    }
    this.rings = [];

    let anchorPos = this.pos.clone();
    let anchorYaw = this.yaw;
    for (let i = 0; i < 4; i++) {
      const next = this._createNextRing(anchorPos, anchorYaw, i === 0);
      this.rings.push(next);
      anchorPos = next.pos.clone();
      anchorYaw = next.heading;
    }
    this._highlightActiveRing();
  }

  _createNextRing(fromPos, fromYaw, isFirst) {
    const built = buildSkyRing();
    const dist = isFirst ? 240 : 250 + Math.random() * 65;
    const turn = isFirst ? 0 : (Math.random() - 0.5) * 0.72;
    const heading = fromYaw + turn;

    const nx = fromPos.x - Math.sin(heading) * dist;
    const nz = fromPos.z - Math.cos(heading) * dist;
    const ground = Math.max(WATER_LEVEL, terrainHeight(nx, nz));
    const ny = Math.max(36, ground + 34 + Math.random() * 52);

    built.mesh.position.set(nx, ny, nz);
    built.mesh.rotation.y = heading;
    this.scene.add(built.mesh);

    return {
      ...built,
      pos: new THREE.Vector3(nx, ny, nz),
      heading,
    };
  }

  _highlightActiveRing() {
    this.rings.forEach((r, idx) => {
      const active = idx === 0;
      r.outerMat.color.setHex(active ? 0x22d3ee : 0x64748b);
      r.outerMat.emissive.setHex(active ? 0x06b6d4 : 0x1e293b);
      r.outerMat.emissiveIntensity = active ? 1.8 : 0.4;
      r.innerMat.opacity = active ? 0.92 : 0.22;
      r.mesh.visible = this.mode === 'course' || this.state === 'menu';
    });
  }

  _applyTheme(idx) {
    const th = SKY_THEMES[idx % SKY_THEMES.length];
    this.scene.fog.color.setHex(th.fogColor);
    this.sunLight.color.setHex(th.sunColor);
    this.sunLight.position.set(...th.sunPos);
    this.hemiLight.color.setHex(th.hemiSky);
    this.hemiLight.groundColor.setHex(th.hemiGround);
    this.oceanMat.color.setHex(th.oceanColor);

    this.skyMat.map.dispose();
    this.skyMat.map = createSkyTexture(th.skyTop, th.skyBottom);
    this.skyMat.needsUpdate = true;

    const zoneEl = document.getElementById('hud-zone');
    if (zoneEl) zoneEl.textContent = th.name;
  }

  _spawnCallout(text, tone = 'cyan') {
    const el = document.createElement('div');
    el.className = `callout-badge ${tone}`;
    el.textContent = text;
    this.calloutStack.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  _bindUI() {
    const modePills = Array.from(document.querySelectorAll('.mode-pill'));
    modePills.forEach((pill) => {
      pill.addEventListener('click', () => {
        this.audio.click();
        modePills.forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        this.mode = pill.dataset.mode === 'free' ? 'free' : 'course';
      });
    });

    this.calibration = new SensorCalibrationWizard({
      motion: this.motion,
      audio: this.audio,
      type: 'flying',
      accent: 'aero',
      onComplete: () => {
        if (this.state === 'paused') {
          this.togglePause(false);
          this._spawnCallout('FLIGHT YOKE CALIBRATED', 'cyan');
        } else {
          this.startRun();
        }
      },
    });

    document.getElementById('btn-start').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.click();
      document.getElementById('screen-start').classList.add('hidden');
      this.calibration.open({
        onCancel: () => {
          document.getElementById('screen-start').classList.remove('hidden');
        },
      });
    });

    const cycleCam = () => {
      this.audio.click();
      this.camIndex = (this.camIndex + 1) % CAMERA_MODES.length;
      this._syncCameraUI();
    };
    document.getElementById('btn-cam').addEventListener('click', cycleCam);
    document.getElementById('btn-modal-cam').addEventListener('click', cycleCam);

    const recenter = () => {
      this.audio.click();
      this.motion.calibrate();
      this._spawnCallout('FLIGHT YOKE ZEROED', 'cyan');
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

    const muteBtn = document.getElementById('btn-mute');
    const syncMute = () => {
      muteBtn.textContent = this.audio.isMuted() ? 'MUTE' : 'SFX';
    };
    muteBtn.addEventListener('click', () => {
      this.audio.toggleMute();
      syncMute();
    });
    syncMute();

    document.getElementById('btn-pause').addEventListener('click', () => this.togglePause(true));
    document.getElementById('btn-resume').addEventListener('click', () => this.togglePause(false));
    document.getElementById('btn-resume-top').addEventListener('click', () => this.togglePause(false));
    document.getElementById('btn-restart').addEventListener('click', () => {
      this.togglePause(false);
      this.startRun();
    });
    document.getElementById('btn-play-again').addEventListener('click', () => this.startRun());

    const sensInput = document.getElementById('input-sens');
    sensInput.value = String(this.motion.sensitivity);
    sensInput.addEventListener('input', () => {
      this.motion.setSensitivity(parseFloat(sensInput.value));
    });

    const invertBtn = document.getElementById('toggle-invert');
    const syncInvert = () => {
      invertBtn.textContent = this.motion.invertPitch ? 'ON' : 'OFF';
      invertBtn.classList.toggle('on', this.motion.invertPitch);
    };
    invertBtn.addEventListener('click', () => {
      this.audio.click();
      this.motion.setInvertPitch(!this.motion.invertPitch);
      syncInvert();
    });
    syncInvert();

    document.getElementById('btn-fullscreen').addEventListener('click', () => {
      this.audio.click();
      this.motion.tryFullscreenLandscape();
    });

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
    bindPedal('btn-boost', 'touchBoost');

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
    this.jet.group.visible = label === 'CHASE';
    this.leftTrail.visible = label === 'CHASE';
    this.rightTrail.visible = label === 'CHASE';
  }

  startRun() {
    this.state = 'playing';
    document.body.dataset.playing = '1';

    this.pos.set(0, 96, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 95;
    this.afterburnerFuel = 100;
    this.gForce = 1.0;

    this.score = 0;
    this.ringsCleared = 0;
    this.streak = 1;
    this.timeLeft = 55;
    this.hull = 3;
    this.invulnTimer = 0;
    this.maxSpeedKts = 0;
    this.barrelRolls = 0;
    this.rollAccumulator = 0;
    this.skimCooldown = 0;
    this.warnCooldown = 0;
    this.damageFlash = 0;
    this.themeIndex = 0;

    this.leftTrailPts.forEach((p) => p.copy(this.pos));
    this.rightTrailPts.forEach((p) => p.copy(this.pos));

    this._applyTheme(0);
    this._resetCourseRings();
    this._syncHullUI();

    document.getElementById('screen-start').classList.add('hidden');
    document.getElementById('modal-pause').classList.add('hidden');
    document.getElementById('modal-gameover').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');

    const isFree = this.mode === 'free';
    document.getElementById('timer-divider').classList.toggle('hidden', isFree);
    document.getElementById('timer-stat').classList.toggle('hidden', isFree);
    document.getElementById('hull-card').classList.toggle('hidden', isFree);

    this.audio.startJetEngine();
    this._spawnCallout(isFree ? 'FREE FLIGHT · SKIES ARE YOURS' : 'FLY THROUGH CYAN SKY RINGS!', 'cyan');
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
    this.audio.updateJetEngine({ paused: true });

    const finalScore = Math.floor(this.score);
    if (finalScore > this.bestScore) {
      this.bestScore = finalScore;
      try {
        localStorage.setItem(STORAGE_BEST_KEY, String(this.bestScore));
      } catch {}
    }

    document.getElementById('over-title').textContent = reason;
    document.getElementById('over-badge').textContent = SKY_THEMES[this.themeIndex % SKY_THEMES.length].name;
    document.getElementById('over-score').textContent = finalScore.toLocaleString();
    document.getElementById('over-best').textContent = this.bestScore.toLocaleString();
    document.getElementById('over-rings').textContent = String(this.ringsCleared);
    document.getElementById('over-extra').textContent = `${Math.round(this.maxSpeedKts)} KTS · ${this.barrelRolls}`;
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

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.hudCanvas.width = Math.floor(w * dpr);
    this.hudCanvas.height = Math.floor(h * dpr);
    this.hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    if (this.state === 'menu') {
      // Cinematic autonomous alpine canyon flyby behind start overlay
      const t = now * 0.00032;
      this.yaw = Math.sin(t) * 0.45;
      this.roll = Math.cos(t) * 0.22;
      this.pitch = Math.sin(t * 1.4) * 0.05;
      this.pos.x -= Math.sin(this.yaw) * 68 * dt;
      this.pos.z -= Math.cos(this.yaw) * 68 * dt;
      const gH = Math.max(WATER_LEVEL, terrainHeight(this.pos.x, this.pos.z));
      this.pos.y = lerp(this.pos.y, Math.max(82, gH + 46), dt * 1.8);

      this._updateWorldAroundJet(dt, false);
      this._updateCamera(dt, false);
      this.hudCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.state === 'paused' || this.state === 'gameover') {
      this.audio.updateJetEngine({ paused: true });
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // Active 3D Flight Dynamics
    const ctrl = this.motion.update(dt);
    const afterburner = ctrl.boost && this.afterburnerFuel > 3 && !ctrl.brake;
    const airbrake = ctrl.brake;

    // Roll control (full 360 aerobatic roll when tilted hard, self-leveling gently near center)
    const rollInput = ctrl.steer;
    if (Math.abs(rollInput) > 0.08) {
      const rollRate = rollInput * 2.45;
      this.roll += rollRate * dt;
      this.rollAccumulator += rollRate * dt;
      // Detect clean 360 deg barrel roll!
      if (Math.abs(this.rollAccumulator) >= Math.PI * 1.92) {
        this.rollAccumulator = 0;
        this.barrelRolls++;
        this.score += 400;
        this.afterburnerFuel = Math.min(100, this.afterburnerFuel + 22);
        this.audio.ringPass(this.streak + 1, false);
        this._spawnCallout('BARREL ROLL! +400', 'gold');
      }
    } else {
      // Gentle wing-level stabilization when phone held level
      const wrapped = ((this.roll + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      this.roll = lerp(wrapped, 0, Math.min(1, dt * 3.4));
      this.rollAccumulator *= Math.max(0, 1 - dt * 1.8);
    }

    // Pitch control (+ = nose up climb, - = nose down dive)
    const pitchRate = ctrl.pitch * 1.38;
    this.pitch = clamp(this.pitch + pitchRate * dt, -1.05, 1.05);
    if (Math.abs(ctrl.pitch) < 0.06) {
      // Subtle pitch damping back toward gentle cruise attitude
      this.pitch = lerp(this.pitch, 0, Math.min(1, dt * 0.9));
    }

    // Coordinated banked turn (real aerodynamic yaw from bank angle!)
    const turnRate = -Math.sin(this.roll) * (airbrake ? 1.55 : 1.18) * (0.75 + 0.35 * Math.cos(this.pitch));
    this.yaw += turnRate * dt;

    // Airspeed, gravity energy exchange & Afterburner
    const gravityAccel = -Math.sin(this.pitch) * 32; // dive accelerates, climb trades energy
    let targetSpeed = 102;
    if (afterburner) {
      targetSpeed = 195;
      this.afterburnerFuel = Math.max(0, this.afterburnerFuel - 25 * dt);
    } else if (airbrake) {
      targetSpeed = 62;
      this.afterburnerFuel = Math.min(100, this.afterburnerFuel + 12 * dt);
    } else {
      this.afterburnerFuel = Math.min(100, this.afterburnerFuel + 7.5 * dt);
    }

    this.speed += ((targetSpeed - this.speed) * 1.85 + gravityAccel) * dt;
    this.speed = clamp(this.speed, 54, 225);

    const kts = this.speed * 3.9;
    if (kts > this.maxSpeedKts) this.maxSpeedKts = kts;

    // G-Load telemetry
    const rawG = 1.0 + Math.abs(pitchRate) * 2.4 + Math.abs(turnRate) * 1.8;
    this.gForce = lerp(this.gForce, clamp(rawG, 0.5, 7.5), Math.min(1, dt * 6));

    // Advance Jet Position in 3D Space
    const forward = new THREE.Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch)
    );
    this.pos.addScaledVector(forward, this.speed * dt);
    this.pos.y = Math.min(310, this.pos.y); // service ceiling

    // Passive distance score
    this.score += this.speed * dt * 0.65;

    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    if (this.skimCooldown > 0) this.skimCooldown -= dt;
    if (this.warnCooldown > 0) this.warnCooldown -= dt;
    if (this.damageFlash > 0) this.damageFlash -= dt;

    // Terrain Clearance, Skim Bonus & Ground Proximity Warning
    const groundY = Math.max(WATER_LEVEL, terrainHeight(this.pos.x, this.pos.z));
    const agl = this.pos.y - groundY; // Altitude above ground/water level

    const pullUpWarn = agl < 24 && this.pitch < -0.12;
    if (pullUpWarn && this.warnCooldown <= 0) {
      this.audio.warningBeep();
      this.warnCooldown = 0.55;
    }

    // Water / Canyon Low-Altitude Skim Bonus!
    if (agl > 5 && agl < 19 && this.speed > 90 && this.skimCooldown <= 0) {
      this.skimCooldown = 2.6;
      this.score += 150;
      this.afterburnerFuel = Math.min(100, this.afterburnerFuel + 10);
      this._spawnCallout(groundY <= WATER_LEVEL + 0.5 ? 'OCEAN SKIM! +150' : 'CANYON SKIM! +150', 'gold');
    }

    // Ground / Mountain Impact Recovery
    if (agl < 4.5) {
      this.pos.y = groundY + 14;
      this.pitch = Math.max(0.28, this.pitch);
      this.roll *= 0.25;
      if (this.invulnTimer <= 0) {
        this.audio.crash();
        this.invulnTimer = 1.6;
        this.damageFlash = 0.5;
        this.streak = 1;
        if (this.mode === 'course') {
          this.hull--;
          this._syncHullUI();
          this._spawnCallout('TERRAIN IMPACT! PULL UP!', 'red');
          if (this.hull <= 0) {
            this._finishRun('AIRFRAME LOST');
            return;
          }
        } else {
          this._spawnCallout('AUTO-PULL UP RECOVERY', 'orange');
        }
      }
    }

    // Sky Ring Course Check
    if (this.mode === 'course' && this.rings.length > 0) {
      const target = this.rings[0];
      const distToRing = this.pos.distanceTo(target.pos);

      if (distToRing < 23.5) {
        const bullseye = distToRing < 11.5;
        this.ringsCleared++;
        this.streak = Math.min(10, this.streak + 1);
        const pts = (bullseye ? 600 : 350) * this.streak;
        this.score += pts;
        this.timeLeft = Math.min(65, this.timeLeft + 7.5);
        this.afterburnerFuel = Math.min(100, this.afterburnerFuel + 32);
        this.audio.ringPass(this.streak, bullseye);
        this._spawnCallout(
          bullseye ? `BULLSEYE ×${this.streak}  +${pts}` : `RING CLEAR ×${this.streak}  +${pts}`,
          bullseye ? 'gold' : 'cyan'
        );

        // Recycle passed ring & spawn new ring at tail of queue
        this.scene.remove(target.mesh);
        this.rings.shift();
        const last = this.rings[this.rings.length - 1];
        this.rings.push(this._createNextRing(last.pos, last.heading, false));
        this._highlightActiveRing();

        // Advance Sky Theme every 6 rings
        if (this.ringsCleared % 6 === 0) {
          this.themeIndex++;
          this._applyTheme(this.themeIndex);
          this.audio.checkpoint();
          this._spawnCallout(`AIRSPACE: ${SKY_THEMES[this.themeIndex % SKY_THEMES.length].name}`, 'gold');
        }
      }

      // Timer countdown
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this._finishRun('FUEL / TIME EXPIRED');
        return;
      }
    }

    // Cloud Pass Detection
    this.inCloud = false;
    for (const c of this.clouds) {
      if (this.pos.distanceToSquared(c.position) < 950) {
        this.inCloud = true;
        break;
      }
    }

    // Update Jet Engine Audio
    this.audio.updateJetEngine({
      speedNorm: clamp((this.speed - 54) / 160, 0, 1),
      afterburner,
      airbrake,
      gForce: this.gForce,
      paused: false,
    });

    this._updateWorldAroundJet(dt, afterburner);
    this._updateCamera(dt, afterburner);
    this._updateHUD(kts, agl, afterburner, pullUpWarn);

    this.renderer.render(this.scene, this.camera);
  }

  _updateWorldAroundJet(dt, afterburner) {
    // Keep sky dome, sun, ocean, and terrain centered around jet
    this.skyDome.position.copy(this.pos);
    const th = SKY_THEMES[this.themeIndex % SKY_THEMES.length];
    this.sunMesh.position.set(
      this.pos.x + th.sunPos[0] * 1.4,
      this.pos.y + th.sunPos[1] * 1.4,
      this.pos.z + th.sunPos[2] * 1.4
    );
    this.sunMesh.lookAt(this.pos);

    this.oceanMesh.position.x = this.pos.x;
    this.oceanMesh.position.z = this.pos.z;
    this._updateTerrain(this.pos.x, this.pos.z);

    // Recycle clouds smoothly into jet's surrounding sky volume
    for (const c of this.clouds) {
      const dx = c.position.x - this.pos.x;
      const dz = c.position.z - this.pos.z;
      if (dx > 600) c.position.x -= 1200;
      else if (dx < -600) c.position.x += 1200;
      if (dz > 600) c.position.z -= 1200;
      else if (dz < -600) c.position.z += 1200;
    }

    // Rotate active rings slowly for kinetic visual life
    this.rings.forEach((r, idx) => {
      r.mesh.rotation.z += dt * (idx === 0 ? 0.75 : 0.3);
    });

    // Position & Orient Fighter Jet (YXZ Euler: yaw -> pitch -> -roll)
    this.jet.group.position.copy(this.pos);
    this.jet.group.rotation.order = 'YXZ';
    this.jet.group.rotation.set(this.pitch, this.yaw, -this.roll);

    // Animate Afterburner Flame Cones
    const flicker = 0.85 + Math.random() * 0.35;
    const scaleZ = afterburner ? 1.85 * flicker : 0.65 * flicker;
    const scaleXY = afterburner ? 1.25 : 0.78;
    this.jet.abCones.forEach((c) => c.scale.set(scaleXY, scaleXY, scaleZ));
    this.jet.abOuterMat.opacity = afterburner ? 0.88 : 0.48;

    // Update Wingtip Vapor Trails
    const leftTip = new THREE.Vector3(-4.95, 0.02, 2.2).applyEuler(this.jet.group.rotation).add(this.pos);
    const rightTip = new THREE.Vector3(4.95, 0.02, 2.2).applyEuler(this.jet.group.rotation).add(this.pos);
    this.leftTrailPts.pop();
    this.leftTrailPts.unshift(leftTip);
    this.rightTrailPts.pop();
    this.rightTrailPts.unshift(rightTip);
    this.leftTrailGeo.setFromPoints(this.leftTrailPts);
    this.rightTrailGeo.setFromPoints(this.rightTrailPts);
  }

  _updateCamera(dt, afterburner) {
    const mode = CAMERA_MODES[this.camIndex];
    const targetFov = (mode === 'COCKPIT' ? 68 : 64) + clamp((this.speed - 80) / 140, 0, 1) * 14 + (afterburner ? 6 : 0);
    this.camera.fov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
    this.camera.updateProjectionMatrix();

    const euler = new THREE.Euler(this.pitch, this.yaw, -this.roll, 'YXZ');

    if (mode === 'CHASE') {
      const offset = new THREE.Vector3(0, 4.4, 15.8 + (afterburner ? 2.4 : 0)).applyEuler(euler);
      const desired = this.pos.clone().add(offset);
      this.camera.position.lerp(desired, Math.min(1, dt * 9.5));

      const lookAhead = new THREE.Vector3(0, 1.0, -34).applyEuler(euler).add(this.pos);
      const upVec = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(this.pitch, this.yaw, -this.roll * 0.55, 'YXZ'));
      this.camera.up.lerp(upVec, Math.min(1, dt * 8));
      this.camera.lookAt(lookAhead);
    } else if (mode === 'COCKPIT') {
      const eye = new THREE.Vector3(0, 1.05, -1.6).applyEuler(euler).add(this.pos);
      const look = new THREE.Vector3(0, 0.85, -45).applyEuler(euler).add(this.pos);
      const upVec = new THREE.Vector3(0, 1, 0).applyEuler(euler);
      this.camera.position.copy(eye);
      this.camera.up.copy(upVec);
      this.camera.lookAt(look);
    } else {
      // NOSE CAM
      const eye = new THREE.Vector3(0, 0.25, -5.8).applyEuler(euler).add(this.pos);
      const look = new THREE.Vector3(0, 0.2, -55).applyEuler(euler).add(this.pos);
      const upVec = new THREE.Vector3(0, 1, 0).applyEuler(euler);
      this.camera.position.copy(eye);
      this.camera.up.copy(upVec);
      this.camera.lookAt(look);
    }
  }

  _updateHUD(kts, agl, afterburner, pullUpWarn) {
    document.getElementById('hud-score').textContent = Math.floor(this.score).toLocaleString();
    document.getElementById('hud-rings').textContent = String(this.ringsCleared);
    document.getElementById('hud-time').textContent = this.timeLeft.toFixed(1);
    document.getElementById('hud-streak').textContent = `×${this.streak}`;
    document.getElementById('hud-speed').textContent = String(Math.round(kts));
    document.getElementById('hud-alt').textContent = `${Math.max(0, Math.round(this.pos.y * 12)).toLocaleString()} FT`;

    document.getElementById('hud-ab-txt').textContent = `${Math.round(this.afterburnerFuel)}%`;
    document.getElementById('bar-ab').style.width = `${Math.round(this.afterburnerFuel)}%`;

    document.getElementById('hud-g-txt').textContent = `${this.gForce.toFixed(1)}G`;
    document.getElementById('bar-g').style.width = `${Math.round(clamp((this.gForce / 6) * 100, 12, 100))}%`;

    const bankDeg = clamp((this.roll * 180) / Math.PI, -180, 180);
    document.getElementById('yoke-svg').style.transform = `rotate(${bankDeg.toFixed(1)}deg)`;

    this.vignette.classList.toggle('damage', this.damageFlash > 0);
    this.vignette.classList.toggle('boost', afterburner && this.damageFlash <= 0);
    this.vignette.classList.toggle('cloud', this.inCloud && this.damageFlash <= 0);

    this._drawFighterGlassHUD(kts, agl, pullUpWarn);
  }

  _drawFighterGlassHUD(kts, agl, pullUpWarn) {
    const ctx = this.hudCtx;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    const isCockpit = CAMERA_MODES[this.camIndex] === 'COCKPIT';
    const cx = w * 0.5;
    const cy = h * 0.5;
    const hudColor = pullUpWarn ? '#ff3b5c' : '#38f8b8';

    // 1. Project Active Next Sky Ring Target Diamond / Off-screen Arrow
    if (this.mode === 'course' && this.rings.length > 0) {
      const target = this.rings[0];
      const distMeters = Math.round(this.pos.distanceTo(target.pos));
      const proj = target.pos.clone().project(this.camera);

      const inFront = proj.z < 1;
      let sx = (proj.x * 0.5 + 0.5) * w;
      let sy = (-proj.y * 0.5 + 0.5) * h;

      if (!inFront) {
        sx = w - sx;
        sy = h - sy;
      }

      const margin = 58;
      const onScreen = inFront && sx > margin && sx < w - margin && sy > margin && sy < h - margin;

      ctx.save();
      ctx.shadowColor = 'rgba(2, 10, 20, 0.92)';
      ctx.shadowBlur = 5;
      ctx.strokeStyle = '#38e8ff';
      ctx.fillStyle = '#38e8ff';
      ctx.lineWidth = 2.4;
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';

      if (onScreen) {
        // Crisp target diamond lock bracket
        const r = 17;
        ctx.beginPath();
        ctx.moveTo(sx, sy - r);
        ctx.lineTo(sx + r, sy);
        ctx.lineTo(sx, sy + r);
        ctx.lineTo(sx - r, sy);
        ctx.closePath();
        ctx.stroke();
        ctx.fillText(`${distMeters}m`, sx, sy + r + 15);
      } else {
        // Edge directional arrow pointing toward off-screen ring
        const angle = Math.atan2(sy - cy, sx - cx);
        const edgeX = clamp(cx + Math.cos(angle) * (w * 0.42), margin, w - margin);
        const edgeY = clamp(cy + Math.sin(angle) * (h * 0.36), margin + 30, h - margin - 40);
        ctx.translate(edgeX, edgeY);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(15, 0);
        ctx.lineTo(-10, -9);
        ctx.lineTo(-5, 0);
        ctx.lineTo(-10, 9);
        ctx.closePath();
        ctx.fill();
        ctx.rotate(-angle);
        ctx.fillText(`RING ${distMeters}m`, 0, 23);
      }
      ctx.restore();
    }

    // 2. Fighter Glass Artificial Horizon & Pitch Ladder (full in Cockpit, subtle reticle in Nose)
    if (isCockpit || CAMERA_MODES[this.camIndex] === 'NOSE') {
      ctx.save();

      if (isCockpit) {
        // Subtle tinted fighter HUD combiner glass panel for guaranteed readability against bright sun/clouds
        ctx.fillStyle = 'rgba(4, 18, 26, 0.18)';
        ctx.strokeStyle = 'rgba(56, 248, 184, 0.24)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(cx - 210, cy - 135, 420, 270, 18);
        ctx.fill();
        ctx.stroke();
      }

      ctx.shadowColor = 'rgba(2, 10, 18, 0.92)';
      ctx.shadowBlur = 4;
      ctx.strokeStyle = hudColor;
      ctx.fillStyle = hudColor;
      ctx.lineWidth = 2.2;
      ctx.font = '700 12px "JetBrains Mono", monospace';

      // Center Flight Path Marker (Waterline)
      ctx.beginPath();
      ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
      ctx.moveTo(cx - 20, cy);
      ctx.lineTo(cx - 6.5, cy);
      ctx.moveTo(cx + 6.5, cy);
      ctx.lineTo(cx + 20, cy);
      ctx.moveTo(cx, cy - 6.5);
      ctx.lineTo(cx, cy - 14);
      ctx.stroke();

      if (isCockpit) {
        // Rotating Pitch Ladder clipped inside central glass combiner
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx - 170, cy - 125, 340, 250);
        ctx.clip();

        ctx.translate(cx, cy);
        ctx.rotate(-this.roll);

        const pxPerDeg = 6.2;
        const pitchDeg = (this.pitch * 180) / Math.PI;
        for (let deg = -40; deg <= 40; deg += 10) {
          const y = (pitchDeg - deg) * pxPerDeg;
          if (Math.abs(y) > 160) continue;
          const halfW = deg === 0 ? 118 : 56;
          ctx.setLineDash(deg < 0 ? [7, 5] : []);
          ctx.beginPath();
          ctx.moveTo(-halfW, y);
          ctx.lineTo(-22, y);
          ctx.moveTo(22, y);
          ctx.lineTo(halfW, y);
          if (deg !== 0) {
            const tick = deg > 0 ? 8 : -8;
            ctx.moveTo(-halfW, y);
            ctx.lineTo(-halfW, y + tick);
            ctx.moveTo(halfW, y);
            ctx.lineTo(halfW, y + tick);
          }
          ctx.stroke();

          if (deg !== 0) {
            ctx.textAlign = 'right';
            ctx.fillText(String(deg), -halfW - 7, y + 4);
            ctx.textAlign = 'left';
            ctx.fillText(String(deg), halfW + 7, y + 4);
          }
        }
        ctx.restore();

        // Top Heading Compass Tape
        const hdgDeg = (((-this.yaw * 180) / Math.PI) % 360 + 360) % 360;
        const tapeY = Math.max(76, h * 0.14);
        ctx.beginPath();
        ctx.moveTo(cx - 115, tapeY);
        ctx.lineTo(cx + 115, tapeY);
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillText(`HDG ${String(Math.round(hdgDeg)).padStart(3, '0')}°`, cx, tapeY - 9);

        // Side Airspeed & AGL Readout Brackets
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(kts)} KTS`, cx - 150, cy + 4);
        ctx.textAlign = 'left';
        ctx.fillText(`AGL ${Math.max(0, Math.round(agl * 3.28))} FT`, cx + 150, cy + 4);
      }
      ctx.restore();
    }

    // 3. Ground Proximity PULL UP Warning
    if (pullUpWarn) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
      ctx.shadowBlur = 8;
      ctx.font = '700 26px "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff3b5c';
      ctx.fillText('▲ PULL UP · LOW ALTITUDE ▲', cx, cy + 92);
      ctx.restore();
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new AeroGame();
});
