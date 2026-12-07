// SOAR — Real 3D Articulated Bald Eagle Flying Over Real Earth Satellite + 3D Elevation Data
// Optional Google Maps Photorealistic 3D Tiles upgrade via user-supplied local API key.
// Powered by Three.js + shared PhoneMotionController + SensorCalibrationWizard + SimAudioEngine.

import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.168.0/build/three.module.js';
import { PhoneMotionController } from '../../shared/sensors.js?v=11';
import { SimAudioEngine } from '../../shared/sim-audio.js?v=11';
import { SensorCalibrationWizard } from '../../shared/calibration.js?v=11';

const STORAGE_BEST_KEY = 'soar_high_score';
const STORAGE_GKEY = 'soar_google_3dtiles_key';

const TILE_ZOOM = 13;
const TILE_GRID_RADIUS = 2; // 5x5 = 25 streaming real-world tiles (~19km x 19km visible!)
const TILE_SEGMENTS = 32; // 33x33 elevation grid per tile
const ELEV_EXAGGERATION = 1.15;

const CAMERA_MODES = ['CHASE', 'EAGLE POV', 'SCENIC'];

const LANDMARKS = [
  { id: 'grand-canyon', name: 'GRAND CANYON, USA', short: 'GRAND CANYON', lat: 36.0998, lon: -112.1125, startAgl: 260, heading: 0.45 },
  { id: 'yosemite', name: 'YOSEMITE VALLEY, USA', short: 'YOSEMITE', lat: 37.7459, lon: -119.5332, startAgl: 280, heading: -0.9 },
  { id: 'alps', name: 'MATTERHORN, SWISS ALPS', short: 'SWISS ALPS', lat: 45.9763, lon: 7.6586, startAgl: 290, heading: 0.3 },
  { id: 'sf', name: 'GOLDEN GATE, SAN FRANCISCO', short: 'SAN FRANCISCO', lat: 37.8199, lon: -122.4783, startAgl: 240, heading: 2.8 },
  { id: 'fuji', name: 'MOUNT FUJI, JAPAN', short: 'MOUNT FUJI', lat: 35.3606, lon: 138.7274, startAgl: 300, heading: 0.6 },
  { id: 'rio', name: 'SUGARLOAF, RIO DE JANEIRO', short: 'RIO DE JANEIRO', lat: -22.9519, lon: -43.2105, startAgl: 250, heading: 1.1 },
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// ==================== WEB MERCATOR EARTH PROJECTION ====================
function latLonToTileFloat(lat, lon, zoom) {
  const n = Math.pow(2, zoom);
  const clampedLat = clamp(lat, -85.05, 85.05);
  const latRad = (clampedLat * Math.PI) / 180;
  const tx = ((lon + 180) / 360) * n;
  const ty = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { tx, ty };
}

function tileFloatToLatLon(tx, ty, zoom) {
  const n = Math.pow(2, zoom);
  const lon = (tx / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n)));
  const lat = (latRad * 180) / Math.PI;
  return { lat, lon };
}

function formatGps(lat, lon) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(3)}°${ns} · ${Math.abs(lon).toFixed(3)}°${ew}`;
}

function createSkyTexture() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#0e4c9c');
  grad.addColorStop(0.38, '#3b8ee0');
  grad.addColorStop(0.76, '#9bd6ff');
  grad.addColorStop(0.95, '#e8f4fc');
  grad.addColorStop(1.0, '#d9e8f2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function loadCorsImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Image load failed: ${url}`));
    img.src = url;
  });
}

// ==================== REAL-WORLD SATELLITE + 3D ELEVATION DEM STREAMER ====================
class RealEarthTerrainManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.originLat = LANDMARKS[0].lat;
    this.originLon = LANDMARKS[0].lon;
    this.originTile = latLonToTileFloat(this.originLat, this.originLon, TILE_ZOOM);
    this.metersPerTile = this._calcMetersPerTile(this.originLat);

    this.tiles = new Map(); // key "tx_ty" -> { tx, ty, mesh, heights, loadedDem, loadedSat, disposed }
    this.visible = true;
    this._demCanvas = document.createElement('canvas');
    this._demCanvas.width = 256;
    this._demCanvas.height = 256;
    this._demCtx = this._demCanvas.getContext('2d', { willReadFrequently: true });
    this._lastCenterKey = '';
  }

  _calcMetersPerTile(lat) {
    const n = Math.pow(2, TILE_ZOOM);
    return (40075016.686 * Math.cos((lat * Math.PI) / 180)) / n;
  }

  setVisible(vis) {
    this.visible = vis;
    this.group.visible = vis;
  }

  setOrigin(lat, lon) {
    this.clearAll();
    this.originLat = lat;
    this.originLon = lon;
    this.originTile = latLonToTileFloat(lat, lon, TILE_ZOOM);
    this.metersPerTile = this._calcMetersPerTile(lat);
    this._lastCenterKey = '';
    this.updateAround(0, 0);
  }

  clearAll() {
    for (const tile of this.tiles.values()) {
      tile.disposed = true;
      this.group.remove(tile.mesh);
      tile.mesh.geometry.dispose();
      if (tile.mesh.material.map) tile.mesh.material.map.dispose();
      tile.mesh.material.dispose();
    }
    this.tiles.clear();
  }

  worldToLatLon(wx, wz) {
    const tx = this.originTile.tx + wx / this.metersPerTile;
    const ty = this.originTile.ty + wz / this.metersPerTile;
    return tileFloatToLatLon(tx, ty, TILE_ZOOM);
  }

  updateAround(wx, wz) {
    const curTx = Math.floor(this.originTile.tx + wx / this.metersPerTile);
    const curTy = Math.floor(this.originTile.ty + wz / this.metersPerTile);
    const centerKey = `${curTx}_${curTy}`;
    if (centerKey === this._lastCenterKey && this.tiles.size > 0) return;
    this._lastCenterKey = centerKey;

    const needed = new Set();
    const maxTile = Math.pow(2, TILE_ZOOM);

    for (let dy = -TILE_GRID_RADIUS; dy <= TILE_GRID_RADIUS; dy++) {
      for (let dx = -TILE_GRID_RADIUS; dx <= TILE_GRID_RADIUS; dx++) {
        const tx = ((curTx + dx) % maxTile + maxTile) % maxTile;
        const ty = clamp(curTy + dy, 0, maxTile - 1);
        const key = `${tx}_${ty}`;
        needed.add(key);
        if (!this.tiles.has(key)) {
          this._spawnTile(tx, ty, key);
        }
      }
    }

    // Evict far-away tiles to keep GPU memory low on phones
    for (const [key, tile] of this.tiles.entries()) {
      if (!needed.has(key)) {
        tile.disposed = true;
        this.group.remove(tile.mesh);
        tile.mesh.geometry.dispose();
        if (tile.mesh.material.map) tile.mesh.material.map.dispose();
        tile.mesh.material.dispose();
        this.tiles.delete(key);
      }
    }
  }

  _spawnTile(tx, ty, key) {
    const size = this.metersPerTile;
    // Use TILE_SEGMENTS + 2 so the outermost 1-ring forms a seamless vertical skirt hiding tile-edge cracks on steep cliffs
    const meshSegs = TILE_SEGMENTS + 2;
    const stride = meshSegs + 1;
    const geo = new THREE.PlaneGeometry(size, size, meshSegs, meshSegs);
    geo.rotateX(-Math.PI * 0.5);

    const posAttr = geo.attributes.position;
    const uvAttr = geo.attributes.uv;
    for (let r = 0; r <= meshSegs; r++) {
      const clampedR = clamp(r - 1, 0, TILE_SEGMENTS);
      const fz = clampedR / TILE_SEGMENTS;
      const isSkirtR = r === 0 || r === meshSegs;
      for (let c = 0; c <= meshSegs; c++) {
        const clampedC = clamp(c - 1, 0, TILE_SEGMENTS);
        const fx = clampedC / TILE_SEGMENTS;
        const isSkirt = isSkirtR || c === 0 || c === meshSegs;
        const idx = r * stride + c;
        posAttr.setXYZ(idx, (fx - 0.5) * size, isSkirt ? -180 : 0, (fz - 0.5) * size);
        uvAttr.setXY(idx, fx, 1 - fz);
      }
    }
    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;

    const mat = new THREE.MeshStandardMaterial({
      color: 0x7b8876,
      roughness: 0.92,
      metalness: 0.02,
    });
    const mesh = new THREE.Mesh(geo, mat);

    // Center of tile (tx + 0.5, ty + 0.5) in world meters relative to originTile
    const worldX = (tx + 0.5 - this.originTile.tx) * size;
    const worldZ = (ty + 0.5 - this.originTile.ty) * size;
    mesh.position.set(worldX, 0, worldZ);
    this.group.add(mesh);

    const tile = {
      tx,
      ty,
      key,
      mesh,
      heights: new Float32Array((TILE_SEGMENTS + 1) * (TILE_SEGMENTS + 1)),
      loadedDem: false,
      loadedSat: false,
      disposed: false,
    };
    this.tiles.set(key, tile);

    this._loadTileDEM(tile);
    this._loadTileSatellite(tile);
  }

  async _loadTileDEM(tile) {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${TILE_ZOOM}/${tile.tx}/${tile.ty}.png`;
    try {
      const img = await loadCorsImage(url);
      if (tile.disposed) return;

      this._demCtx.clearRect(0, 0, 256, 256);
      this._demCtx.drawImage(img, 0, 0, 256, 256);
      const data = this._demCtx.getImageData(0, 0, 256, 256).data;

      const hStride = TILE_SEGMENTS + 1;
      for (let r = 0; r <= TILE_SEGMENTS; r++) {
        const py = Math.min(255, Math.round((r / TILE_SEGMENTS) * 255));
        for (let c = 0; c <= TILE_SEGMENTS; c++) {
          const px = Math.min(255, Math.round((c / TILE_SEGMENTS) * 255));
          const pIdx = (py * 256 + px) * 4;
          const R = data[pIdx];
          const G = data[pIdx + 1];
          const B = data[pIdx + 2];
          // Mapzen Terrarium formula: meters = (R * 256 + G + B / 256) - 32768
          const rawMeters = R * 256 + G + B / 256 - 32768;
          tile.heights[r * hStride + c] = Math.max(0, rawMeters) * ELEV_EXAGGERATION;
        }
      }

      const posAttr = tile.mesh.geometry.attributes.position;
      const meshSegs = TILE_SEGMENTS + 2;
      const mStride = meshSegs + 1;
      for (let r = 0; r <= meshSegs; r++) {
        const cr = clamp(r - 1, 0, TILE_SEGMENTS);
        const isSkirtR = r === 0 || r === meshSegs;
        for (let c = 0; c <= meshSegs; c++) {
          const cc = clamp(c - 1, 0, TILE_SEGMENTS);
          const isSkirt = isSkirtR || c === 0 || c === meshSegs;
          const elev = tile.heights[cr * hStride + cc];
          posAttr.setY(r * mStride + c, isSkirt ? elev - 180 : elev);
        }
      }

      posAttr.needsUpdate = true;
      tile.mesh.geometry.computeVertexNormals();
      tile.loadedDem = true;
    } catch {
      // Keep flat fallback gracefully on network hiccup
    }
  }

  async _loadTileSatellite(tile) {
    // Stitch 2x2 Zoom (TILE_ZOOM + 1) Esri World Imagery tiles onto a crisp 512x512 aerial texture!
    const satZoom = TILE_ZOOM + 1;
    const baseX = tile.tx * 2;
    const baseY = tile.ty * 2;
    const subCoords = [
      [0, 0, baseX, baseY],
      [256, 0, baseX + 1, baseY],
      [0, 256, baseX, baseY + 1],
      [256, 256, baseX + 1, baseY + 1],
    ];

    try {
      const imgs = await Promise.all(
        subCoords.map(([, , sx, sy]) =>
          loadCorsImage(
            `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${satZoom}/${sy}/${sx}`
          )
        )
      );
      if (tile.disposed) return;

      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');
      imgs.forEach((img, idx) => {
        ctx.drawImage(img, subCoords[idx][0], subCoords[idx][1], 256, 256);
      });

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;

      tile.mesh.material.color.setHex(0xffffff);
      tile.mesh.material.map = tex;
      tile.mesh.material.needsUpdate = true;
      tile.loadedSat = true;
    } catch {
      // Fallback to single Z=13 satellite tile if Z=14 fails
      try {
        const img = await loadCorsImage(
          `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${TILE_ZOOM}/${tile.ty}/${tile.tx}`
        );
        if (tile.disposed) return;
        const tex = new THREE.CanvasTexture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tile.mesh.material.color.setHex(0xffffff);
        tile.mesh.material.map = tex;
        tile.mesh.material.needsUpdate = true;
        tile.loadedSat = true;
      } catch {}
    }
  }

  // Exact O(1) bilinear elevation lookup in world meters
  getElevationAt(wx, wz) {
    const txFloat = this.originTile.tx + wx / this.metersPerTile;
    const tyFloat = this.originTile.ty + wz / this.metersPerTile;
    const tx = Math.floor(txFloat);
    const ty = Math.floor(tyFloat);
    const tile = this.tiles.get(`${tx}_${ty}`);
    if (!tile || !tile.loadedDem) return null;

    const fx = clamp(txFloat - tx, 0, 0.9999) * TILE_SEGMENTS;
    const fy = clamp(tyFloat - ty, 0, 0.9999) * TILE_SEGMENTS;
    const c0 = Math.floor(fx);
    const r0 = Math.floor(fy);
    const c1 = Math.min(TILE_SEGMENTS, c0 + 1);
    const r1 = Math.min(TILE_SEGMENTS, r0 + 1);
    const ux = fx - c0;
    const uy = fy - r0;

    const stride = TILE_SEGMENTS + 1;
    const h00 = tile.heights[r0 * stride + c0];
    const h10 = tile.heights[r0 * stride + c1];
    const h01 = tile.heights[r1 * stride + c0];
    const h11 = tile.heights[r1 * stride + c1];

    const hTop = h00 + (h10 - h00) * ux;
    const hBot = h01 + (h11 - h01) * ux;
    return hTop + (hBot - hTop) * uy;
  }
}

// ==================== OPTIONAL GOOGLE PHOTOREALISTIC 3D TILES LAYER ====================
class Google3DTilesManager {
  constructor(scene, camera, renderer) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.tilesRenderer = null;
    this.wrapper = new THREE.Group();
    this.scene.add(this.wrapper);
    this.active = false;
    this.apiKey = '';
  }

  async enable(apiKey, lat, lon) {
    this.disable();
    const trimmed = (apiKey || '').trim();
    if (!trimmed) return { ok: false, message: 'No API key provided.' };

    try {
      const [{ TilesRenderer }, { GLTFLoader }, { DRACOLoader }] = await Promise.all([
        import('https://esm.sh/3d-tiles-renderer@0.3.37?deps=three@0.168.0'),
        import('https://cdn.jsdelivr.net/npm/three@0.168.0/examples/jsm/loaders/GLTFLoader.js'),
        import('https://cdn.jsdelivr.net/npm/three@0.168.0/examples/jsm/loaders/DRACOLoader.js'),
      ]);

      const url = `https://tile.googleapis.com/v1/3dtiles/root.json?key=${encodeURIComponent(trimmed)}`;
      const tr = new TilesRenderer(url);
      tr.fetchOptions.mode = 'cors';
      tr.errorTarget = 10;

      const draco = new DRACOLoader();
      draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.168.0/examples/jsm/libs/draco/gltf/');
      const gltf = new GLTFLoader(tr.manager);
      gltf.setDRACOLoader(draco);
      tr.manager.addHandler(/\.(gltf|glb)$/g, gltf);

      tr.setCamera(this.camera);
      tr.setResolutionFromRenderer(this.camera, this.renderer);

      // Align WGS84 Earth-Centered Earth-Fixed (ECEF) globe to local East-North-Up (ENU) frame
      this._alignToLatLon(tr.group, lat, lon, 0);

      this.wrapper.add(tr.group);
      this.tilesRenderer = tr;
      this.apiKey = trimmed;
      this.active = true;
      return { ok: true, message: 'Google Photorealistic 3D Tiles active!' };
    } catch (err) {
      this.disable();
      return {
        ok: false,
        message: 'Could not initialize Google 3D Tiles — check API key & Map Tiles API.',
      };
    }
  }

  _alignToLatLon(group, latDeg, lonDeg, heightMeters = 0) {
    const a = 6378137.0;
    const f = 1 / 298.257223563;
    const e2 = 2 * f - f * f;
    const lat = (latDeg * Math.PI) / 180;
    const lon = (lonDeg * Math.PI) / 180;
    const sinLat = Math.sin(lat);
    const cosLat = Math.cos(lat);
    const sinLon = Math.sin(lon);
    const cosLon = Math.cos(lon);
    const N = a / Math.sqrt(1 - e2 * sinLat * sinLat);

    // ECEF position of origin
    const ox = (N + heightMeters) * cosLat * cosLon;
    const oy = (N + heightMeters) * cosLat * sinLon;
    const oz = (N * (1 - e2) + heightMeters) * sinLat;

    // Local tangent basis vectors in ECEF:
    // East (+X), Up (+Y), South (+Z so North = -Z matching Three.js!)
    const east = new THREE.Vector3(-sinLon, cosLon, 0);
    const up = new THREE.Vector3(cosLat * cosLon, cosLat * sinLon, sinLat);
    const south = new THREE.Vector3(sinLat * cosLon, sinLat * sinLon, -cosLat);

    const rot = new THREE.Matrix4().makeBasis(east, up, south).transpose();
    const trans = new THREE.Matrix4().makeTranslation(-ox, -oy, -oz);
    const mat = new THREE.Matrix4().multiplyMatrices(rot, trans);

    group.matrixAutoUpdate = false;
    group.matrix.copy(mat);
    group.matrixWorldNeedsUpdate = true;
  }

  recenter(lat, lon) {
    if (!this.active || !this.tilesRenderer) return;
    this._alignToLatLon(this.tilesRenderer.group, lat, lon, 0);
  }

  update() {
    if (!this.active || !this.tilesRenderer) return;
    this.tilesRenderer.setResolutionFromRenderer(this.camera, this.renderer);
    this.camera.updateMatrixWorld();
    this.tilesRenderer.update();
  }

  disable() {
    if (this.tilesRenderer) {
      this.wrapper.remove(this.tilesRenderer.group);
      try {
        this.tilesRenderer.dispose();
      } catch {}
      this.tilesRenderer = null;
    }
    this.active = false;
  }
}

// ==================== ANATOMICAL 3D ARTICULATED BALD EAGLE ====================
function buildArticulatedEagle() {
  const root = new THREE.Group();

  const darkFeatherMat = new THREE.MeshStandardMaterial({
    color: 0x3b2616,
    roughness: 0.84,
    metalness: 0.04,
  });
  const warmCovertMat = new THREE.MeshStandardMaterial({
    color: 0x5c3b22,
    roughness: 0.82,
    metalness: 0.05,
  });
  const tipFeatherMat = new THREE.MeshStandardMaterial({
    color: 0x22160d,
    roughness: 0.88,
  });
  const whiteFeatherMat = new THREE.MeshStandardMaterial({
    color: 0xf4f2eb,
    roughness: 0.78,
    metalness: 0.02,
  });
  const goldBeakMat = new THREE.MeshStandardMaterial({
    color: 0xf5b82e,
    roughness: 0.35,
    metalness: 0.12,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x0b0b0c,
    roughness: 0.15,
    metalness: 0.5,
  });

  // 1. Sculpted Streamlined Torso
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.68, 16, 12), darkFeatherMat);
  torso.scale.set(0.95, 0.78, 2.35);
  root.add(torso);

  // Chest keel plumage
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.54, 12, 10), warmCovertMat);
  chest.scale.set(0.92, 0.72, 1.5);
  chest.position.set(0, -0.14, -0.58);
  root.add(chest);

  // 2. Articulated Snow-White Head & Neck Mantle (looks slightly into banks!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.18, -1.35);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 0.75, 12), whiteFeatherMat);
  neck.rotation.x = Math.PI * 0.42;
  neck.position.set(0, 0.04, -0.12);
  headGroup.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 12), whiteFeatherMat);
  head.scale.set(0.9, 0.88, 1.24);
  head.position.set(0, 0.16, -0.54);
  headGroup.add(head);

  // Fierce golden hooked raptor beak (upper + curved tip + lower mandible)
  const beakBase = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.54, 8), goldBeakMat);
  beakBase.rotation.x = -Math.PI * 0.5;
  beakBase.position.set(0, 0.12, -1.04);
  headGroup.add(beakBase);

  const beakHook = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.24, 7), goldBeakMat);
  beakHook.rotation.x = -Math.PI * 0.82;
  beakHook.position.set(0, 0.03, -1.27);
  headGroup.add(beakHook);

  // Keen eyes + brow ridge
  [-0.22, 0.22].forEach((sx) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), eyeMat);
    eye.position.set(sx, 0.22, -0.72);
    headGroup.add(eye);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.18), whiteFeatherMat);
    brow.position.set(sx * 1.05, 0.28, -0.72);
    brow.rotation.z = sx > 0 ? -0.25 : 0.25;
    headGroup.add(brow);
  });

  root.add(headGroup);

  // 3. Tucked Golden Talons
  [-0.22, 0.22].forEach((sx) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.52, 6), goldBeakMat);
    leg.rotation.x = Math.PI * 0.42;
    leg.position.set(sx, -0.34, 0.85);
    root.add(leg);
  });

  // 4. Articulated 7-Blade White Tail Fan
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, 0.02, 1.38);
  const tailBlades = [];
  for (let i = -3; i <= 3; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 1.55), whiteFeatherMat);
    blade.position.set(i * 0.14, 0, 0.72);
    blade.rotation.y = -i * 0.13;
    tailGroup.add(blade);
    tailBlades.push({ blade, idx: i });
  }
  root.add(tailGroup);

  // 5. Build 2-Joint Articulated Feathered Wings (Inner Arm + Outer Hand + 6 Splayed Primary Feathers)
  function buildWing(side) {
    // side = -1 (left), +1 (right)
    const innerPivot = new THREE.Group();
    innerPivot.position.set(side * 0.46, 0.14, -0.35);

    // Inner wing airfoil (shoulder to wrist)
    const innerShape = new THREE.Shape();
    innerShape.moveTo(0, -0.72);
    innerShape.lineTo(2.45, -0.58);
    innerShape.lineTo(2.45, 0.88);
    innerShape.lineTo(0, 1.08);
    innerShape.closePath();
    const innerGeo = new THREE.ExtrudeGeometry(innerShape, { depth: 0.1, bevelEnabled: false });
    innerGeo.rotateX(Math.PI * 0.5);
    if (side < 0) innerGeo.scale(-1, 1, 1);
    const innerMesh = new THREE.Mesh(innerGeo, darkFeatherMat);
    innerMesh.position.y = 0.05;
    innerPivot.add(innerMesh);

    // Lighter shoulder covert plumage ridge
    const covert = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.13, 0.58), warmCovertMat);
    covert.position.set(side * 1.18, 0.04, -0.32);
    innerPivot.add(covert);

    // Outer wing wrist pivot
    const outerPivot = new THREE.Group();
    outerPivot.position.set(side * 2.4, 0, -0.05);

    const outerShape = new THREE.Shape();
    outerShape.moveTo(0, -0.52);
    outerShape.lineTo(2.1, -0.18);
    outerShape.lineTo(1.9, 0.72);
    outerShape.lineTo(0, 0.88);
    outerShape.closePath();
    const outerGeo = new THREE.ExtrudeGeometry(outerShape, { depth: 0.07, bevelEnabled: false });
    outerGeo.rotateX(Math.PI * 0.5);
    if (side < 0) outerGeo.scale(-1, 1, 1);
    const outerMesh = new THREE.Mesh(outerGeo, darkFeatherMat);
    outerMesh.position.y = 0.03;
    outerPivot.add(outerMesh);

    // 6 Individual Splayed Primary Wingtip Flight Feathers (iconic eagle silhouette!)
    const primaries = [];
    for (let f = 0; f < 6; f++) {
      const len = 1.25 - f * 0.09;
      const feather = new THREE.Mesh(new THREE.BoxGeometry(len, 0.032, 0.15), tipFeatherMat);
      const fanAngle = -0.34 + f * 0.15;
      feather.position.set(
        side * (1.85 + Math.cos(fanAngle) * len * 0.48),
        0.04 + (5 - f) * 0.035, // natural upward wingtip lift curve
        -0.28 + f * 0.19
      );
      feather.rotation.y = side * -fanAngle;
      feather.rotation.z = side * (0.14 - f * 0.015);
      outerPivot.add(feather);
      primaries.push(feather);
    }

    innerPivot.add(outerPivot);
    root.add(innerPivot);
    return { innerPivot, outerPivot, primaries };
  }

  const leftWing = buildWing(-1);
  const rightWing = buildWing(1);

  // Scale eagle slightly up for heroic TV visibility over real mile-deep canyons (wingspan ~11m)
  root.scale.setScalar(1.22);

  return { root, headGroup, tailGroup, tailBlades, leftWing, rightWing };
}

// Build Golden-Cyan Sky Ring for Landmark Course
function buildCourseRing() {
  const g = new THREE.Group();
  const outerMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 1.5,
    roughness: 0.25,
    metalness: 0.5,
  });
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.78,
  });
  g.add(new THREE.Mesh(new THREE.TorusGeometry(28, 1.35, 10, 32), outerMat));
  g.add(new THREE.Mesh(new THREE.TorusGeometry(13, 0.5, 8, 24), innerMat));
  return { mesh: g, outerMat, innerMat };
}

// Build Rising Golden Thermal Updraft Column
function buildThermalColumn() {
  const g = new THREE.Group();
  const rings = [];
  const mat = new THREE.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (let i = 0; i < 6; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(24 + i * 3, 0.75, 6, 24), mat);
    r.rotation.x = Math.PI * 0.5;
    r.position.y = i * 42;
    g.add(r);
    rings.push(r);
  }
  return { mesh: g, rings };
}

// ==================== MAIN SOAR EAGLE ENGINE ====================
class SoarGame {
  constructor() {
    this.canvas = document.getElementById('gl-canvas');
    this.hudCanvas = document.getElementById('hud-canvas');
    this.hudCtx = this.hudCanvas.getContext('2d');
    this.vignette = document.getElementById('vignette');
    this.calloutStack = document.getElementById('callout-stack');

    this.motion = new PhoneMotionController({ maxRollDeg: 34, maxPitchDeg: 26, deadzone: 0.04 });
    this.audio = new SimAudioEngine();

    this.mode = 'free'; // 'free' | 'course'
    this.state = 'menu'; // 'menu' | 'playing' | 'paused'
    this.camIndex = 0; // 0 CHASE, 1 EAGLE POV, 2 SCENIC
    this.bestScore = this._loadInt(STORAGE_BEST_KEY);
    this.currentLandmark = LANDMARKS[0];
    this.googleApiKey = this._loadStr(STORAGE_GKEY, '');

    // Eagle 3D Flight State
    this.pos = new THREE.Vector3(0, 1950, 0);
    this.yaw = LANDMARKS[0].heading;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 46; // m/s (~165 km/h exhilarating real-canyon soaring)
    this.stamina = 100;
    this.wingPhase = 0;
    this.flapStrength = 0;
    this.lastFlapStroke = -1;
    this.inThermal = false;
    this.thermalCooldown = 0;

    // Score & Rings
    this.score = 0;
    this.ringsCleared = 0;
    this.streak = 1;
    this.needsInitialElevationSnap = true;

    this._initThree();
    this._initWorld();
    this._bindUI();
    this._resize();
    window.addEventListener('resize', () => this._resize());

    // Automatically re-enable saved Google 3D Maps API key if user previously set one
    if (this.googleApiKey) {
      document.getElementById('input-google-key').value = this.googleApiKey;
      this._activateGoogle3DTiles(this.googleApiKey, true);
    }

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

  _loadStr(k, fallback) {
    try {
      return localStorage.getItem(k) || fallback;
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
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x9bd0f2, 0.00013);

    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 16000);
    this.scene.add(this.camera);

    this.hemiLight = new THREE.HemisphereLight(0xd8eeff, 0x6b5a45, 1.15);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff6e0, 2.0);
    this.sunLight.position.set(1600, 2400, -1800);
    this.scene.add(this.sunLight);
  }

  _initWorld() {
    // Sky dome
    this.skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(12000, 24, 16),
      new THREE.MeshBasicMaterial({ map: createSkyTexture(), side: THREE.BackSide, depthWrite: false, fog: false })
    );
    this.scene.add(this.skyDome);

    // Sun disc
    this.sunMesh = new THREE.Mesh(
      new THREE.CircleGeometry(340, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff7dc, fog: false })
    );
    this.scene.add(this.sunMesh);

    // Real-World Satellite + 3D DEM Terrain Streamer
    this.terrain = new RealEarthTerrainManager(this.scene);
    this.terrain.setOrigin(this.currentLandmark.lat, this.currentLandmark.lon);

    // Optional Google Photorealistic 3D Tiles Layer
    this.googleTiles = new Google3DTilesManager(this.scene, this.camera, this.renderer);

    // High-Altitude Fluffy Clouds
    this.clouds = [];
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.96,
      transparent: true,
      opacity: 0.82,
    });
    for (let i = 0; i < 24; i++) {
      const cGroup = new THREE.Group();
      for (let p = 0; p < 3; p++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(48 + Math.random() * 55, 8, 8), cloudMat);
        s.scale.set(1.9, 0.5, 1.35);
        s.position.set((p - 1) * 60, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 40);
        cGroup.add(s);
      }
      cGroup.position.set((Math.random() - 0.5) * 5200, 2400 + Math.random() * 900, (Math.random() - 0.5) * 5200);
      this.scene.add(cGroup);
      this.clouds.push(cGroup);
    }

    // Articulated 3D Bald Eagle
    this.eagle = buildArticulatedEagle();
    this.scene.add(this.eagle.root);

    // Subtle Wingtip Wind Vortex Ribbons
    this.trailLen = 22;
    this.leftTrailPts = Array.from({ length: this.trailLen }, () => new THREE.Vector3());
    this.rightTrailPts = Array.from({ length: this.trailLen }, () => new THREE.Vector3());
    const trailMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.38 });
    this.leftTrailGeo = new THREE.BufferGeometry().setFromPoints(this.leftTrailPts);
    this.rightTrailGeo = new THREE.BufferGeometry().setFromPoints(this.rightTrailPts);
    this.leftTrail = new THREE.Line(this.leftTrailGeo, trailMat);
    this.rightTrail = new THREE.Line(this.rightTrailGeo, trailMat);
    this.leftTrail.frustumCulled = false;
    this.rightTrail.frustumCulled = false;
    this.scene.add(this.leftTrail, this.rightTrail);

    // Rising Golden Thermal Updraft Columns
    this.thermals = [];
    for (let i = 0; i < 10; i++) {
      const th = buildThermalColumn();
      this.scene.add(th.mesh);
      this.thermals.push({ ...th, x: 0, z: 0, baseY: 0 });
    }
    this._scatterThermalsAround(0, 0);

    // Sky Course Rings
    this.rings = [];
    this._resetCourseRings();
  }

  _scatterThermalsAround(cx, cz) {
    for (let i = 0; i < this.thermals.length; i++) {
      const angle = (i / this.thermals.length) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 360 + Math.random() * 1450;
      const tx = cx + Math.cos(angle) * dist;
      const tz = cz + Math.sin(angle) * dist;
      const gH = this.terrain.getElevationAt(tx, tz) ?? Math.max(0, this.pos.y - 260);
      const th = this.thermals[i];
      th.x = tx;
      th.z = tz;
      th.baseY = gH;
      th.mesh.position.set(tx, gH + 10, tz);
    }
  }

  _resetCourseRings() {
    for (const r of this.rings) this.scene.remove(r.mesh);
    this.rings = [];
    let anchorPos = this.pos.clone();
    let anchorYaw = this.yaw;
    for (let i = 0; i < 4; i++) {
      const next = this._createNextRing(anchorPos, anchorYaw, i === 0);
      this.rings.push(next);
      anchorPos = next.pos.clone();
      anchorYaw = next.heading;
    }
    this._syncRingVisibility();
  }

  _createNextRing(fromPos, fromYaw, isFirst) {
    const built = buildCourseRing();
    const dist = isFirst ? 340 : 380 + Math.random() * 120;
    const turn = isFirst ? 0 : (Math.random() - 0.5) * 0.65;
    const heading = fromYaw + turn;
    const nx = fromPos.x - Math.sin(heading) * dist;
    const nz = fromPos.z - Math.cos(heading) * dist;
    const ground = this.terrain.getElevationAt(nx, nz) ?? Math.max(0, fromPos.y - 220);
    const ny = Math.max(ground + 95, fromPos.y + (Math.random() - 0.5) * 65);
    built.mesh.position.set(nx, ny, nz);
    built.mesh.rotation.y = heading;
    this.scene.add(built.mesh);
    return { ...built, pos: new THREE.Vector3(nx, ny, nz), heading };
  }

  _syncRingVisibility() {
    this.rings.forEach((r, idx) => {
      r.mesh.visible = this.mode === 'course';
      r.outerMat.color.setHex(idx === 0 ? 0xfbbf24 : 0x64748b);
      r.outerMat.emissive.setHex(idx === 0 ? 0xd97706 : 0x1e293b);
      r.outerMat.emissiveIntensity = idx === 0 ? 1.8 : 0.35;
      r.innerMat.opacity = idx === 0 ? 0.88 : 0.2;
    });
  }

  teleportToLocation({ name, short, lat, lon, startAgl = 260, heading = 0 }) {
    this.currentLandmark = { name, short: short || name, lat, lon, startAgl, heading };
    this.terrain.setOrigin(lat, lon);
    if (this.googleTiles.active) {
      this.googleTiles.recenter(lat, lon);
    }

    this.pos.set(0, 600, 0);
    this.yaw = heading;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 46;
    this.needsInitialElevationSnap = true;

    this.leftTrailPts.forEach((p) => p.copy(this.pos));
    this.rightTrailPts.forEach((p) => p.copy(this.pos));

    document.getElementById('hud-place').textContent = name.toUpperCase();
    document.getElementById('hud-gps').textContent = formatGps(lat, lon);
    this._syncLandmarkChips();
    this._scatterThermalsAround(0, 0);
    this._resetCourseRings();

    if (this.state === 'playing') {
      this.audio.eagleCry();
      this._spawnCallout(`SOARING OVER ${this.currentLandmark.short}`, 'gold');
    }
  }

  async _searchPlace(query, statusEl) {
    const q = (query || '').trim();
    if (!q) return;
    statusEl.textContent = `Searching real Earth coordinates for "${q}"…`;
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      const list = await res.json();
      if (!Array.isArray(list) || list.length === 0) {
        statusEl.textContent = `No place found for "${q}" — try a city, canyon, or landmark name.`;
        return;
      }
      const hit = list[0];
      const lat = parseFloat(hit.lat);
      const lon = parseFloat(hit.lon);
      const shortName = (hit.display_name || q).split(',').slice(0, 2).join(', ');
      statusEl.textContent = `Found: ${shortName} (${formatGps(lat, lon)})`;
      this.teleportToLocation({ name: shortName, short: shortName, lat, lon, startAgl: 260, heading: 0 });
    } catch {
      statusEl.textContent = 'Search unavailable right now — pick a landmark preset above!';
    }
  }

  async _activateGoogle3DTiles(key, silent = false) {
    const statusEl = document.getElementById('google-key-status');
    const trimmed = (key || '').trim();
    if (!trimmed) {
      this._disableGoogle3DTiles();
      return;
    }
    if (!silent) statusEl.textContent = 'Connecting to Google Photorealistic 3D Tiles…';
    const result = await this.googleTiles.enable(trimmed, this.currentLandmark.lat, this.currentLandmark.lon);
    if (result.ok) {
      this.googleApiKey = trimmed;
      try {
        localStorage.setItem(STORAGE_GKEY, trimmed);
      } catch {}
      this.terrain.setVisible(false);
      this._syncEnginePills(true);
      statusEl.textContent = 'Google Photorealistic 3D Tiles active! Real 3D buildings & terrain streaming.';
    } else {
      this.terrain.setVisible(true);
      this._syncEnginePills(false);
      if (!silent) statusEl.textContent = result.message;
    }
  }

  _disableGoogle3DTiles() {
    this.googleTiles.disable();
    this.googleApiKey = '';
    try {
      localStorage.removeItem(STORAGE_GKEY);
    } catch {}
    document.getElementById('input-google-key').value = '';
    this.terrain.setVisible(true);
    this._syncEnginePills(false);
    document.getElementById('google-key-status').textContent = 'Using 100% Free Real-World Satellite + 3D Elevation Terrain.';
  }

  _syncEnginePills(isGoogle) {
    const hudPill = document.getElementById('hud-engine-pill');
    const modalPill = document.getElementById('modal-engine-pill');
    [hudPill, modalPill].forEach((el) => {
      if (!el) return;
      el.textContent = isGoogle ? 'GOOGLE 3D MAPS' : 'REAL SATELLITE 3D';
      el.classList.toggle('google', isGoogle);
    });
  }

  _syncLandmarkChips() {
    document.querySelectorAll('.landmark-chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.landmark === this.currentLandmark.id);
    });
  }

  _spawnCallout(text, tone = 'gold') {
    const el = document.createElement('div');
    el.className = `callout-badge ${tone}`;
    el.textContent = text;
    this.calloutStack.appendChild(el);
    setTimeout(() => el.remove(), 1250);
  }

  _bindUI() {
    // Populate Landmark chips on Start screen and Map modal
    const renderChips = (containerId) => {
      const wrap = document.getElementById(containerId);
      wrap.innerHTML = '';
      LANDMARKS.forEach((lm) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'landmark-chip' + (lm.id === this.currentLandmark.id ? ' active' : '');
        btn.dataset.landmark = lm.id;
        btn.textContent = lm.short;
        btn.addEventListener('click', () => {
          this.audio.click();
          this.teleportToLocation(lm);
        });
        wrap.appendChild(btn);
      });
    };
    renderChips('start-landmarks');
    renderChips('modal-landmarks');

    // Search forms (Start + Map modal)
    const bindSearch = (formId, inputId, statusId) => {
      document.getElementById(formId).addEventListener('submit', (e) => {
        e.preventDefault();
        this.audio.click();
        this._searchPlace(document.getElementById(inputId).value, document.getElementById(statusId));
      });
    };
    bindSearch('start-search-form', 'start-search-input', 'start-search-status');
    bindSearch('modal-search-form', 'modal-search-input', 'modal-search-status');

    // Google 3D Tiles API key controls
    document.getElementById('btn-save-gkey').addEventListener('click', () => {
      this.audio.click();
      this._activateGoogle3DTiles(document.getElementById('input-google-key').value, false);
    });
    document.getElementById('btn-clear-gkey').addEventListener('click', () => {
      this.audio.click();
      this._disableGoogle3DTiles();
    });

    // Mode toggle pills
    const modePills = Array.from(document.querySelectorAll('.mode-pill'));
    const syncModeUI = () => {
      modePills.forEach((p) => p.classList.toggle('active', p.dataset.mode === this.mode));
      document.getElementById('btn-modal-mode').textContent = this.mode === 'course' ? 'RING COURSE' : 'FREE SOAR';
      const showCourse = this.mode === 'course';
      ['course-div-1', 'course-score-stat', 'course-div-2', 'course-ring-stat'].forEach((id) => {
        document.getElementById(id).classList.toggle('hidden', !showCourse);
      });
      this._syncRingVisibility();
    };
    modePills.forEach((pill) => {
      pill.addEventListener('click', () => {
        this.audio.click();
        this.mode = pill.dataset.mode === 'course' ? 'course' : 'free';
        syncModeUI();
      });
    });
    document.getElementById('btn-modal-mode').addEventListener('click', () => {
      this.audio.click();
      this.mode = this.mode === 'course' ? 'free' : 'course';
      if (this.mode === 'course') this._resetCourseRings();
      syncModeUI();
    });
    syncModeUI();

    // Shared Interactive Sensor Calibration Wizard!
    this.calibration = new SensorCalibrationWizard({
      motion: this.motion,
      audio: this.audio,
      type: 'flying',
      accent: 'soar',
      onComplete: () => {
        if (this.state === 'paused') {
          this.togglePause(false);
          this._spawnCallout('WINGS CALIBRATED', 'gold');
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

    // Camera switcher
    const cycleCam = () => {
      this.audio.click();
      this.camIndex = (this.camIndex + 1) % CAMERA_MODES.length;
      this._syncCameraUI();
    };
    document.getElementById('btn-cam').addEventListener('click', cycleCam);
    document.getElementById('btn-modal-cam').addEventListener('click', cycleCam);

    // Eagle Cry button
    document.getElementById('btn-cry').addEventListener('click', () => {
      this.audio.eagleCry();
      this._spawnCallout('EAGLE CRY!', 'gold');
    });

    // Quick Zero & Full Calibration modal
    const recenter = () => {
      this.audio.click();
      this.motion.calibrate();
      this._spawnCallout('WINGS ZEROED', 'cyan');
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

    // Pause / World Map modal
    document.getElementById('btn-pause').addEventListener('click', () => this.togglePause(true));
    document.getElementById('btn-resume').addEventListener('click', () => this.togglePause(false));
    document.getElementById('btn-resume-top').addEventListener('click', () => this.togglePause(false));

    // Sensitivity & Invert Pitch
    const sensInput = document.getElementById('input-sens');
    sensInput.value = String(this.motion.sensitivity);
    sensInput.addEventListener('input', () => this.motion.setSensitivity(parseFloat(sensInput.value)));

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

    // Thumb Controls (FLARE / FLAP)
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
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
      if (this.state !== 'playing' && this.state !== 'paused') return;
      const k = e.key.toLowerCase();
      if (k === 'c') cycleCam();
      if (k === 'r') recenter();
      if (k === 'e') this.audio.eagleCry();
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
    this.eagle.headGroup.visible = label !== 'EAGLE POV';
  }

  startRun() {
    this.state = 'playing';
    document.body.dataset.playing = '1';
    this.stamina = 100;
    this.score = 0;
    this.ringsCleared = 0;
    this.streak = 1;

    document.getElementById('screen-start').classList.add('hidden');
    document.getElementById('modal-pause').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');

    if (this.mode === 'course') this._resetCourseRings();
    this.audio.startEagleWind();
    this.audio.eagleCry();
    this._spawnCallout(`SOARING OVER ${this.currentLandmark.short}`, 'gold');
  }

  togglePause(pause) {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    this.state = pause ? 'paused' : 'playing';
    document.body.dataset.playing = pause ? '0' : '1';
    document.getElementById('modal-pause').classList.toggle('hidden', !pause);
    this.audio.click();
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

  _saveBest() {
    const pts = Math.floor(this.score);
    if (pts > this.bestScore) {
      this.bestScore = pts;
      try {
        localStorage.setItem(STORAGE_BEST_KEY, String(this.bestScore));
      } catch {}
    }
  }

  _animateEagle(dt, flapping, diving, flaring, bankInput) {
    // Wingbeat phase
    const targetFlap = flapping ? 1.0 : 0.0;
    this.flapStrength = lerp(this.flapStrength, targetFlap, Math.min(1, dt * 6));

    if (this.flapStrength > 0.08) {
      const prevPhase = this.wingPhase;
      this.wingPhase += dt * (flapping ? 7.8 : 5.2);
      // Trigger soft wingbeat air-whoosh right on the power downstroke
      const curStroke = Math.floor((this.wingPhase + 0.4) / (Math.PI * 2));
      if (flapping && curStroke !== this.lastFlapStroke && this.state === 'playing') {
        this.lastFlapStroke = curStroke;
        this.audio.wingFlap();
      }
      void prevPhase;
    }

    const flapSin = Math.sin(this.wingPhase) * this.flapStrength;
    const wristLag = Math.sin(this.wingPhase - 0.85) * this.flapStrength;

    // Natural soaring dihedral + subtle breeze flex + high-speed tuck dive + airbrake flare
    const tuck = clamp(diving, 0, 1);
    const glideFlex = Math.sin(performance.now() * 0.0022) * 0.04;
    const innerZ = 0.08 + glideFlex + flapSin * 0.62 - tuck * 0.14;
    const outerZ = 0.05 + wristLag * 0.58 - tuck * 0.22;
    const sweepBack = tuck * 0.62 - (flaring ? 0.16 : 0);
    const wingPitch = flaring ? 0.42 : -tuck * 0.12 + flapSin * 0.16;

    // Apply symmetrically to left & right wings
    this.eagle.leftWing.innerPivot.rotation.set(wingPitch, sweepBack, -innerZ);
    this.eagle.leftWing.outerPivot.rotation.set(0, sweepBack * 0.45, -outerZ);

    this.eagle.rightWing.innerPivot.rotation.set(wingPitch, -sweepBack, innerZ);
    this.eagle.rightWing.outerPivot.rotation.set(0, -sweepBack * 0.45, outerZ);

    // Eagle head gazes naturally into turns!
    this.eagle.headGroup.rotation.y = lerp(this.eagle.headGroup.rotation.y, -bankInput * 0.35, Math.min(1, dt * 7));
    this.eagle.headGroup.rotation.x = lerp(this.eagle.headGroup.rotation.x, -this.pitch * 0.25, Math.min(1, dt * 7));

    // Tail fan spreads wide during flaring/braking & tilts slightly during climb/dive
    const spread = flaring ? 1.55 : 1.0 - tuck * 0.38;
    this.eagle.tailGroup.rotation.x = flaring ? -0.45 : this.pitch * 0.25;
    this.eagle.tailBlades.forEach(({ blade, idx }) => {
      blade.rotation.y = -idx * 0.13 * spread;
      blade.position.x = idx * 0.14 * spread;
    });

    // Subtle organic body lift bob when flapping
    this.eagle.root.position.copy(this.pos);
    this.eagle.root.position.y -= flapSin * 0.45;
    this.eagle.root.rotation.order = 'YXZ';
    this.eagle.root.rotation.set(this.pitch, this.yaw, -this.roll);
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    // Snap eagle altitude cleanly above real Terrarium DEM as soon as the center tile finishes loading!
    const groundAtEagle = this.terrain.getElevationAt(this.pos.x, this.pos.z);
    if (this.needsInitialElevationSnap && groundAtEagle !== null) {
      this.pos.y = groundAtEagle + this.currentLandmark.startAgl;
      this.leftTrailPts.forEach((p) => p.copy(this.pos));
      this.rightTrailPts.forEach((p) => p.copy(this.pos));
      this._scatterThermalsAround(this.pos.x, this.pos.z);
      this._resetCourseRings();
      this.needsInitialElevationSnap = false;
    }

    if (this.state === 'menu') {
      // Majestic autonomous soaring circle over the selected Real-World Landmark behind Start screen
      const t = now * 0.00028;
      this.yaw = this.currentLandmark.heading + Math.sin(t) * 0.55;
      this.roll = -Math.cos(t) * 0.28;
      this.pitch = Math.sin(t * 1.3) * 0.04;
      this.pos.x -= Math.sin(this.yaw) * 34 * dt;
      this.pos.z -= Math.cos(this.yaw) * 34 * dt;
      if (groundAtEagle !== null) {
        this.pos.y = lerp(this.pos.y, groundAtEagle + this.currentLandmark.startAgl, dt * 1.4);
      }
      this._updateWorld(dt);
      this._animateEagle(dt, Math.sin(t * 2.5) > 0.65, 0, false, this.roll);
      this._updateCamera(dt, false);
      this.hudCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.state === 'paused') {
      this.audio.updateEagleWind({ paused: true });
      this.googleTiles.update();
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // ==================== ACTIVE EAGLE SOARING PHYSICS ====================
    const ctrl = this.motion.update(dt);
    const flaring = ctrl.brake;
    const wantFlap = ctrl.boost && this.stamina > 3 && !flaring;

    // Graceful eagle banking (roll clamped to realistic +-72 deg so it feels natural & cinematic!)
    const targetRoll = ctrl.steer * 1.18;
    this.roll = lerp(this.roll, targetRoll, Math.min(1, dt * 4.8));

    // Pitch control (+ = climb, - = dive)
    const pitchRate = ctrl.pitch * 1.15;
    this.pitch = clamp(this.pitch + pitchRate * dt, -0.95, 0.85);
    if (Math.abs(ctrl.pitch) < 0.06) {
      this.pitch = lerp(this.pitch, -0.02, Math.min(1, dt * 0.95)); // natural subtle glide slope
    }

    // Banked soaring turn rate
    const turnRate = -Math.sin(this.roll) * (flaring ? 1.35 : 0.96);
    this.yaw += turnRate * dt;

    // Gravity dive speed vs climb energy vs powerful wing flaps
    const diving = clamp((-this.pitch - 0.12) / 0.65, 0, 1);
    const gravityAccel = -Math.sin(this.pitch) * 36;
    let targetSpeed = 44; // ~158 km/h sweeping real-canyon cruise
    let verticalBoost = 0;

    if (wantFlap) {
      targetSpeed = 62;
      verticalBoost = 13.5;
      this.stamina = Math.max(0, this.stamina - 18 * dt);
    } else if (flaring) {
      targetSpeed = 24;
      this.stamina = Math.min(100, this.stamina + 14 * dt);
    } else {
      // Gliding & diving recharge wing stamina effortlessly!
      this.stamina = Math.min(100, this.stamina + (9 + diving * 16) * dt);
    }

    this.speed += ((targetSpeed - this.speed) * 1.65 + gravityAccel) * dt;
    this.speed = clamp(this.speed, 22, 96);

    // Check Rising Golden Thermal Updraft Columns!
    this.inThermal = false;
    if (this.thermalCooldown > 0) this.thermalCooldown -= dt;
    for (const th of this.thermals) {
      const dx = this.pos.x - th.x;
      const dz = this.pos.z - th.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 3400 && this.pos.y > th.baseY && this.pos.y < th.baseY + 380) {
        this.inThermal = true;
        verticalBoost += 22;
        this.stamina = Math.min(100, this.stamina + 35 * dt);
        this.score += 65 * dt;
        if (this.thermalCooldown <= 0) {
          this.thermalCooldown = 4.5;
          this.audio.eagleCry();
          this._spawnCallout('RISING THERMAL UPDRAFT!', 'gold');
        }
      }
      // Recycle distant thermals ahead of the eagle
      if (d2 > 2600 * 2600) {
        const a = this.yaw + (Math.random() - 0.5) * 1.8;
        const r = 750 + Math.random() * 1100;
        th.x = this.pos.x - Math.sin(a) * r;
        th.z = this.pos.z - Math.cos(a) * r;
        const gh = this.terrain.getElevationAt(th.x, th.z) ?? Math.max(0, this.pos.y - 240);
        th.baseY = gh;
        th.mesh.position.set(th.x, gh + 10, th.z);
      }
    }

    // Advance Eagle 3D position
    const forward = new THREE.Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch)
    );
    this.pos.addScaledVector(forward, this.speed * dt);
    this.pos.y += verticalBoost * dt;

    // Gentle real-terrain floor cushion (eagle swoops smoothly above real cliffs & rivers!)
    const groundY = groundAtEagle ?? 0;
    const minSafeY = groundY + 18;
    if (this.pos.y < minSafeY) {
      this.pos.y = lerp(this.pos.y, minSafeY + 6, Math.min(1, dt * 8));
      this.pitch = Math.max(0.14, this.pitch);
    }
    const agl = Math.max(0, this.pos.y - groundY);

    // Landmark Ring Course check
    if (this.mode === 'course' && this.rings.length > 0) {
      const target = this.rings[0];
      const d = this.pos.distanceTo(target.pos);
      if (d < 34) {
        const bullseye = d < 16;
        this.ringsCleared++;
        this.streak = Math.min(10, this.streak + 1);
        const pts = (bullseye ? 500 : 300) * this.streak;
        this.score += pts;
        this.stamina = 100;
        this.audio.ringPass(this.streak, bullseye);
        this._spawnCallout(
          bullseye ? `PERFECT SWOOP ×${this.streak} +${pts}` : `RING CLEAR ×${this.streak} +${pts}`,
          bullseye ? 'gold' : 'cyan'
        );
        this._saveBest();

        this.scene.remove(target.mesh);
        this.rings.shift();
        const last = this.rings[this.rings.length - 1];
        this.rings.push(this._createNextRing(last.pos, last.heading, false));
        this._syncRingVisibility();
      }
    } else {
      this.score += this.speed * dt * 0.2;
      if (Math.random() < 0.02) this._saveBest();
    }

    // Auto-flap subtly when flying slow & climbing
    const autoFlap = this.speed < 34 && this.pitch > 0.12 && !flaring;
    const flapping = wantFlap || autoFlap;

    // Update Nature Wind Audio
    this.audio.updateEagleWind({
      speedNorm: clamp((this.speed - 22) / 72, 0, 1),
      inThermal: this.inThermal,
      paused: false,
    });

    this._updateWorld(dt);
    this._animateEagle(dt, flapping, diving, flaring, ctrl.steer);
    this._updateCamera(dt, diving > 0.45);
    this._updateHUD(agl, flapping, diving, flaring);

    this.renderer.render(this.scene, this.camera);
  }

  _updateWorld(dt) {
    // Stream real-world Earth satellite + 3D elevation tiles continuously around eagle!
    this.terrain.updateAround(this.pos.x, this.pos.z);
    this.googleTiles.update();

    this.skyDome.position.copy(this.pos);
    this.sunMesh.position.set(this.pos.x + 3200, this.pos.y + 4200, this.pos.z - 4600);
    this.sunMesh.lookAt(this.pos);

    // Recycle clouds smoothly around eagle's current altitude & coordinates
    for (const c of this.clouds) {
      if (c.position.x - this.pos.x > 2600) c.position.x -= 5200;
      else if (c.position.x - this.pos.x < -2600) c.position.x += 5200;
      if (c.position.z - this.pos.z > 2600) c.position.z -= 5200;
      else if (c.position.z - this.pos.z < -2600) c.position.z += 5200;
    }

    // Animate rising golden thermal rings
    for (const th of this.thermals) {
      th.rings.forEach((r, i) => {
        r.position.y = ((r.position.y + dt * 42) % 252);
        r.rotation.z += dt * (0.8 + i * 0.12);
      });
    }

    // Rotate active rings gently
    this.rings.forEach((r, idx) => {
      r.mesh.rotation.z += dt * (idx === 0 ? 0.6 : 0.25);
    });

    // Update subtle wingtip wind trails
    const tipL = new THREE.Vector3(-5.2, 0.2, 0.2).applyEuler(this.eagle.root.rotation).add(this.pos);
    const tipR = new THREE.Vector3(5.2, 0.2, 0.2).applyEuler(this.eagle.root.rotation).add(this.pos);
    this.leftTrailPts.pop();
    this.leftTrailPts.unshift(tipL);
    this.rightTrailPts.pop();
    this.rightTrailPts.unshift(tipR);
    this.leftTrailGeo.setFromPoints(this.leftTrailPts);
    this.rightTrailGeo.setFromPoints(this.rightTrailPts);
  }

  _updateCamera(dt, fastDive) {
    const mode = CAMERA_MODES[this.camIndex];
    const targetFov = (mode === 'SCENIC' ? 66 : 60) + clamp((this.speed - 36) / 60, 0, 1) * 14 + (fastDive ? 5 : 0);
    this.camera.fov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 5));
    this.camera.updateProjectionMatrix();

    const euler = new THREE.Euler(this.pitch, this.yaw, -this.roll * 0.45, 'YXZ');

    if (mode === 'CHASE') {
      const offset = new THREE.Vector3(0, 5.2, 16.5 + (fastDive ? 2.5 : 0)).applyEuler(euler);
      const desired = this.pos.clone().add(offset);
      this.camera.position.lerp(desired, Math.min(1, dt * 8));
      const look = new THREE.Vector3(0, 0.6, -45).applyEuler(euler).add(this.pos);
      this.camera.up.lerp(new THREE.Vector3(0, 1, 0), Math.min(1, dt * 7));
      this.camera.lookAt(look);
    } else if (mode === 'EAGLE POV') {
      const fullEuler = new THREE.Euler(this.pitch, this.yaw, -this.roll * 0.72, 'YXZ');
      const eye = new THREE.Vector3(0, 0.9, -1.5).applyEuler(fullEuler).add(this.pos);
      const look = new THREE.Vector3(0, 0.2, -60).applyEuler(fullEuler).add(this.pos);
      const upVec = new THREE.Vector3(0, 1, 0).applyEuler(fullEuler);
      this.camera.position.copy(eye);
      this.camera.up.copy(upVec);
      this.camera.lookAt(look);
    } else {
      // WIDE SCENIC PANORAMA CAM (National Geographic view over real Earth!)
      const offset = new THREE.Vector3(0, 11.5, 29).applyEuler(euler);
      const desired = this.pos.clone().add(offset);
      this.camera.position.lerp(desired, Math.min(1, dt * 6));
      const look = new THREE.Vector3(0, -1.5, -55).applyEuler(euler).add(this.pos);
      this.camera.up.lerp(new THREE.Vector3(0, 1, 0), Math.min(1, dt * 6));
      this.camera.lookAt(look);
    }
  }

  _updateHUD(agl, flapping, diving, flaring) {
    const gps = this.terrain.worldToLatLon(this.pos.x, this.pos.z);
    document.getElementById('hud-gps').textContent = formatGps(gps.lat, gps.lon);
    document.getElementById('hud-score').textContent = Math.floor(this.score).toLocaleString();
    document.getElementById('hud-rings').textContent = String(this.ringsCleared);

    const kmh = Math.round(this.speed * 3.6);
    document.getElementById('hud-speed').textContent = String(kmh);
    document.getElementById('hud-alt').textContent = `${Math.round(agl * 3.28).toLocaleString()} FT`;

    document.getElementById('hud-stamina-txt').textContent = `${Math.round(this.stamina)}%`;
    document.getElementById('bar-stamina').style.width = `${Math.round(this.stamina)}%`;

    let flightLabel = 'GLIDING';
    if (this.inThermal) flightLabel = 'THERMAL ↑';
    else if (flapping) flightLabel = 'FLAPPING';
    else if (diving > 0.45) flightLabel = 'STOOP DIVE';
    else if (flaring) flightLabel = 'FLARING';
    document.getElementById('hud-flight-state').textContent = flightLabel;

    const bankDeg = clamp((this.roll * 180) / Math.PI, -80, 80);
    document.getElementById('eagle-bank-svg').style.transform = `rotate(${bankDeg.toFixed(1)}deg)`;

    this.vignette.classList.toggle('boost', diving > 0.55 || this.inThermal);

    this._drawWaypointsHUD();
  }

  _drawWaypointsHUD() {
    const ctx = this.hudCtx;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    if (this.mode !== 'course' || this.rings.length === 0) return;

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

    const margin = 60;
    const onScreen = inFront && sx > margin && sx < w - margin && sy > margin && sy < h - margin;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 6;
    ctx.strokeStyle = '#fbbf24';
    ctx.fillStyle = '#fde68a';
    ctx.lineWidth = 2.4;
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';

    if (onScreen) {
      const r = 16;
      ctx.beginPath();
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx + r, sy);
      ctx.lineTo(sx, sy + r);
      ctx.lineTo(sx - r, sy);
      ctx.closePath();
      ctx.stroke();
      ctx.fillText(`${distMeters}m`, sx, sy + r + 15);
    } else {
      const cx = w * 0.5;
      const cy = h * 0.5;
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
}

window.addEventListener('DOMContentLoaded', () => {
  new SoarGame();
});
