// SOAR — Photorealistic 3D Bald Eagle Over Ultra-HD Real Satellite + Real 3D World Buildings & Terrain
// Streams Zoom 16 (1024x1024) Esri satellite imagery + AWS Terrarium 3D DEM + Free OpenFreeMap 3D Buildings
// + Optional Google Photorealistic 3D Tiles, under a Physical Rayleigh/Mie Sky & GLSL Volumetric Cloud Dome.

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { VectorTile } from 'https://esm.sh/@mapbox/vector-tile@2.0.3';
import Pbf from 'https://esm.sh/pbf@4.0.1';
import { PhoneMotionController } from '../../shared/sensors.js?v=13';
import { SimAudioEngine } from '../../shared/sim-audio.js?v=13';
import { SensorCalibrationWizard } from '../../shared/calibration.js?v=13';

const STORAGE_BEST_KEY = 'soar_high_score';
const STORAGE_GKEY = 'soar_google_3dtiles_key';

// Zoom 14 terrain grid (~1.95 km/tile) upgraded with 4x4 Zoom 16 (1024x1024 ~1.9m/px!) satellite + Real 3D OSM Buildings!
const TILE_ZOOM = 14;
const TILE_GRID_RADIUS = 2; // 5x5 = 25 tiles (~10 km x 10 km)
const TILE_SEGMENTS = 32;
const ELEV_EXAGGERATION = 1.12;

const CAMERA_MODES = ['CHASE', 'EAGLE POV', 'SCENIC'];

const LIGHTING_PRESETS = [
  {
    name: 'GOLDEN',
    elevationDeg: 18,
    azimuthDeg: 68, // cross-lighting from the side sculpts 3D skyscrapers & canyons instead of blowing out the front sky!
    turbidity: 2.4,
    rayleigh: 2.1,
    mieCoefficient: 0.0022,
    mieDirectionalG: 0.76,
    sunColor: 0xffe2b0,
    sunIntensity: 3.1,
    hemiSky: 0x8cc4f5,
    hemiGround: 0x6e5b49,
    hemiIntensity: 1.15,
    fogColor: 0x8fb8de,
    fogDensity: 0.00014,
    cloudSun: 0xfff5e4,
    cloudShadow: 0x5c7696,
    exposure: 0.62,
  },
  {
    name: 'DAY',
    elevationDeg: 46,
    azimuthDeg: 85,
    turbidity: 1.6,
    rayleigh: 1.5,
    mieCoefficient: 0.0018,
    mieDirectionalG: 0.72,
    sunColor: 0xfffaf0,
    sunIntensity: 3.2,
    hemiSky: 0x9fd0ff,
    hemiGround: 0x63635c,
    hemiIntensity: 1.2,
    fogColor: 0x9ac6eb,
    fogDensity: 0.00012,
    cloudSun: 0xffffff,
    cloudShadow: 0x6a86a8,
    exposure: 0.58,
  },
  {
    name: 'SUNSET',
    elevationDeg: 6.5,
    azimuthDeg: 58,
    turbidity: 5.5,
    rayleigh: 3.2,
    mieCoefficient: 0.0045,
    mieDirectionalG: 0.82,
    sunColor: 0xff9d5c,
    sunIntensity: 2.9,
    hemiSky: 0xc98a78,
    hemiGround: 0x4f3830,
    hemiIntensity: 1.1,
    fogColor: 0xb38b7d,
    fogDensity: 0.00017,
    cloudSun: 0xffc699,
    cloudShadow: 0x484d6b,
    exposure: 0.68,
  },
];

// Iconic 3D Cities (with real 3D skyscrapers & buildings!) + Natural Wonders
const LANDMARKS = [
  { id: 'sf', name: 'SAN FRANCISCO, USA', short: 'SAN FRANCISCO', lat: 37.7897, lon: -122.4014, startAgl: 260, heading: 0.55 },
  { id: 'nyc', name: 'MANHATTAN, NEW YORK', short: 'MANHATTAN', lat: 40.7128, lon: -74.006, startAgl: 310, heading: -0.35 },
  { id: 'paris', name: 'PARIS, FRANCE', short: 'PARIS', lat: 48.8584, lon: 2.2945, startAgl: 240, heading: 0.75 },
  { id: 'grand-canyon', name: 'GRAND CANYON, USA', short: 'GRAND CANYON', lat: 36.0998, lon: -112.1125, startAgl: 420, heading: 0.45 },
  { id: 'yosemite', name: 'YOSEMITE VALLEY, USA', short: 'YOSEMITE', lat: 37.7459, lon: -119.5332, startAgl: 390, heading: -0.9 },
  { id: 'alps', name: 'MATTERHORN, SWISS ALPS', short: 'SWISS ALPS', lat: 45.9763, lon: 7.6586, startAgl: 360, heading: 0.3 },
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

function loadCorsImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Image load failed: ${url}`));
    img.src = url;
  });
}

// ==================== REALISTIC ARCHITECTURAL BUILDING FACADE TEXTURE ====================
function createBuildingFacadeTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');

  // Architectural limestone / concrete base
  ctx.fillStyle = '#c8cdd4';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle horizontal floor slab spandrel bands + sunlit reflective architectural window grid
  const rows = 8;
  const cols = 8;
  const cellW = 256 / cols;
  const cellH = 256 / rows;

  for (let r = 0; r < rows; r++) {
    // Floor slab ledge line
    ctx.fillStyle = 'rgba(70, 82, 98, 0.25)';
    ctx.fillRect(0, r * cellH, 256, 4);

    for (let col = 0; col < cols; col++) {
      const wx = col * cellW + 4;
      const wy = r * cellH + 7;
      const ww = cellW - 8;
      const wh = cellH - 11;

      // Natural subtle glass variation (sky reflections + occasional warm interior light)
      const v = Math.sin(r * 13.7 + col * 7.3) * 0.5 + 0.5;
      if (v > 0.82) {
        ctx.fillStyle = '#dce6ef';
      } else if (v > 0.45) {
        ctx.fillStyle = '#5c728a';
      } else {
        ctx.fillStyle = '#43576e';
      }
      ctx.fillRect(wx, wy, ww, wh);

      // Crisp mullion highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fillRect(wx, wy, ww, 3);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ==================== VOLUMETRIC GLSL ATMOSPHERIC CLOUD DOME SHADER ====================
// Replaces fake billboard sticker clouds with seamless, physically-lit multi-octave FBM sky clouds!
function createVolumetricCloudDome() {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.24, -0.88).normalize() },
    uSunColor: { value: new THREE.Color(0xfff2dc) },
    uShadowColor: { value: new THREE.Color(0x798ca6) },
  };

  const vertexShader = /* glsl */ `
    varying vec3 vWorldDir;
    void main() {
      vWorldDir = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uShadowColor;
    varying vec3 vWorldDir;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash(i);
      float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0));
      float d = hash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float amp = 0.52;
      mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
      for (int i = 0; i < 5; i++) {
        v += amp * noise(p);
        p = rot * p * 2.04 + vec2(11.3, 7.1);
        amp *= 0.5;
      }
      return v;
    }

    float cloudDensity(vec2 uv) {
      // Gentle domain warping creates natural billowy cumulus lobes & wispy feathered edges
      vec2 warp = vec2(fbm(uv * 0.65 + vec2(2.1, 4.7)), fbm(uv * 0.65 + vec2(8.3, 1.9)));
      float base = fbm(uv + warp * 0.58);
      float detail = fbm(uv * 2.6 - warp * 0.32);
      float d = base * 0.78 + detail * 0.22;
      return smoothstep(0.42, 0.72, d);
    }

    void main() {
      vec3 dir = normalize(vWorldDir);
      if (dir.y <= 0.015) discard;

      // Spherical cloud-deck perspective projection (naturally compresses clouds toward the horizon!)
      vec2 uv = dir.xz / (dir.y + 0.19) * 0.78;
      vec2 wind = vec2(uTime * 0.009, uTime * 0.004);
      vec2 sampleUV = uv + wind;

      float dens = cloudDensity(sampleUV);
      if (dens < 0.005) discard;

      // Directional self-shadowing sample toward live sun position
      vec2 sunShift = normalize(uSunDir.xz + vec2(0.0001)) * 0.12;
      float densTowardSun = cloudDensity(sampleUV + sunShift);
      float lit = clamp(0.62 + (dens - densTowardSun) * 1.85, 0.14, 1.0);

      // Physical Mie forward-scattering silver lining near sun
      float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
      float silverLining = pow(sunDot, 10.0) * (1.0 - dens * 0.5) * 0.55;

      vec3 col = mix(uShadowColor, uSunColor, lit) + uSunColor * silverLining;

      // Smooth fade into distant horizon atmospheric haze
      float horizonFade = smoothstep(0.02, 0.22, dir.y);
      float alpha = dens * horizonFade * 0.92;

      gl_FragColor = vec4(col, alpha);
    }
  `;

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(14000, 36, 20), mat);
  mesh.renderOrder = 1;
  return { mesh, uniforms };
}

// ==================== ULTRA-HD REAL SATELLITE + 3D ELEVATION + FREE 3D WORLD BUILDINGS ====================
class RealEarthTerrainManager {
  constructor(scene, maxAnisotropy = 8) {
    this.scene = scene;
    this.maxAnisotropy = maxAnisotropy;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.originLat = LANDMARKS[0].lat;
    this.originLon = LANDMARKS[0].lon;
    this.originTile = latLonToTileFloat(this.originLat, this.originLon, TILE_ZOOM);
    this.metersPerTile = this._calcMetersPerTile(this.originLat);

    this.tiles = new Map();
    this.visible = true;
    this._demCanvas = document.createElement('canvas');
    this._demCanvas.width = 256;
    this._demCanvas.height = 256;
    this._demCtx = this._demCanvas.getContext('2d', { willReadFrequently: true });
    this._lastCenterKey = '';

    // Shared photorealistic architectural facade material for free 3D OSM buildings
    this.buildingMat = new THREE.MeshStandardMaterial({
      map: createBuildingFacadeTexture(),
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.18,
    });

    // Fetch live OpenFreeMap planet vector-tile URL template once (100% free, zero API key!)
    this.osmTileTemplate = null;
    this._osmInitPromise = this._initOpenFreeMap();
  }

  async _initOpenFreeMap() {
    try {
      const res = await fetch('https://tiles.openfreemap.org/planet');
      const json = await res.json();
      if (json && Array.isArray(json.tiles) && json.tiles[0]) {
        this.osmTileTemplate = json.tiles[0];
        // Trigger 3D building load for any already-spawned inner tiles
        for (const tile of this.tiles.values()) {
          if (tile.wantBuildings && !tile.loadingBuildings && !tile.disposed) {
            this._loadTile3DBuildings(tile);
          }
        }
      }
    } catch {
      // Non-fatal; terrain + HD satellite still render cleanly
    }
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
      this._disposeTile(tile);
    }
    this.tiles.clear();
  }

  _disposeTile(tile) {
    tile.disposed = true;
    this.group.remove(tile.mesh);
    tile.mesh.geometry.dispose();
    if (tile.mesh.material.map) tile.mesh.material.map.dispose();
    tile.mesh.material.dispose();
    if (tile.buildingsMesh) {
      this.group.remove(tile.buildingsMesh);
      tile.buildingsMesh.geometry.dispose();
      tile.buildingsMesh = null;
    }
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

    const coords = [];
    for (let dy = -TILE_GRID_RADIUS; dy <= TILE_GRID_RADIUS; dy++) {
      for (let dx = -TILE_GRID_RADIUS; dx <= TILE_GRID_RADIUS; dx++) {
        coords.push({ dx, dy, dist2: dx * dx + dy * dy });
      }
    }
    coords.sort((a, b) => a.dist2 - b.dist2);

    for (const { dx, dy, dist2 } of coords) {
      const tx = ((curTx + dx) % maxTile + maxTile) % maxTile;
      const ty = clamp(curTy + dy, 0, maxTile - 1);
      const key = `${tx}_${ty}`;
      needed.add(key);
      const isInner = dist2 <= 2; // Center 3x3 ring gets Ultra-HD 1024px Z16 satellite + Real 3D Buildings!
      if (!this.tiles.has(key)) {
        this._spawnTile(tx, ty, key, isInner);
      } else {
        // Upgrade an existing outer tile to Ultra-HD + 3D buildings as the eagle flies closer!
        const existing = this.tiles.get(key);
        if (isInner && !existing.upgradedHD) {
          existing.upgradedHD = true;
          this._upgradeSatelliteToZ16(existing);
        }
        if (isInner && !existing.wantBuildings) {
          existing.wantBuildings = true;
          this._loadTile3DBuildings(existing);
        }
      }
    }

    for (const [key, tile] of this.tiles.entries()) {
      if (!needed.has(key)) {
        this._disposeTile(tile);
        this.tiles.delete(key);
      }
    }
  }

  _spawnTile(tx, ty, key, isInner) {
    const size = this.metersPerTile;
    const meshSegs = TILE_SEGMENTS + 2; // 1-ring perimeter skirt eliminates hairline seams
    const stride = meshSegs + 1;
    const geo = new THREE.PlaneGeometry(size, size, meshSegs, meshSegs);
    geo.rotateX(-Math.PI * 0.5);

    const posAttr = geo.attributes.position;
    const uvAttr = geo.attributes.uv;
    for (let r = 0; r <= meshSegs; r++) {
      const cr = clamp(r - 1, 0, TILE_SEGMENTS);
      const fz = cr / TILE_SEGMENTS;
      const isSkirtR = r === 0 || r === meshSegs;
      for (let c = 0; c <= meshSegs; c++) {
        const cc = clamp(c - 1, 0, TILE_SEGMENTS);
        const fx = cc / TILE_SEGMENTS;
        const isSkirt = isSkirtR || c === 0 || c === meshSegs;
        const idx = r * stride + c;
        posAttr.setXYZ(idx, (fx - 0.5) * size, isSkirt ? -220 : 0, (fz - 0.5) * size);
        uvAttr.setXY(idx, fx, 1 - fz);
      }
    }
    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;

    const mat = new THREE.MeshStandardMaterial({
      color: 0x5c6158,
      roughness: 0.92,
      metalness: 0.02,
    });
    const mesh = new THREE.Mesh(geo, mat);

    const worldX = (tx + 0.5 - this.originTile.tx) * size;
    const worldZ = (ty + 0.5 - this.originTile.ty) * size;
    mesh.position.set(worldX, 0, worldZ);
    this.group.add(mesh);

    const tile = {
      tx,
      ty,
      key,
      worldX,
      worldZ,
      size,
      mesh,
      heights: new Float32Array((TILE_SEGMENTS + 1) * (TILE_SEGMENTS + 1)),
      loadedDem: false,
      upgradedHD: isInner,
      wantBuildings: isInner,
      loadingBuildings: false,
      rawBuildings: null,
      buildingsMesh: null,
      disposed: false,
    };
    this.tiles.set(key, tile);

    this._loadTileDEM(tile);
    this._loadTileSatelliteProgressive(tile, isInner);
    if (isInner) {
      this._loadTile3DBuildings(tile);
    }
  }

  _sampleTileLocalHeight(tile, fx, fz) {
    if (!tile.loadedDem) return 0;
    const gx = clamp(fx, 0, 0.9999) * TILE_SEGMENTS;
    const gz = clamp(fz, 0, 0.9999) * TILE_SEGMENTS;
    const c0 = Math.floor(gx);
    const r0 = Math.floor(gz);
    const c1 = Math.min(TILE_SEGMENTS, c0 + 1);
    const r1 = Math.min(TILE_SEGMENTS, r0 + 1);
    const ux = gx - c0;
    const uz = gz - r0;
    const stride = TILE_SEGMENTS + 1;
    const h00 = tile.heights[r0 * stride + c0];
    const h10 = tile.heights[r0 * stride + c1];
    const h01 = tile.heights[r1 * stride + c0];
    const h11 = tile.heights[r1 * stride + c1];
    return h00 + (h10 - h00) * ux + ((h01 + (h11 - h01) * ux) - (h00 + (h10 - h00) * ux)) * uz;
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
          const rawMeters = data[pIdx] * 256 + data[pIdx + 1] + data[pIdx + 2] / 256 - 32768;
          tile.heights[r * hStride + c] = Math.max(0, rawMeters) * ELEV_EXAGGERATION;
        }
      }

      const posAttr = tile.mesh.geometry.attributes.position;
      const normAttr = tile.mesh.geometry.attributes.normal;
      const meshSegs = TILE_SEGMENTS + 2;
      const mStride = meshSegs + 1;
      const cellSize = tile.size / TILE_SEGMENTS;
      for (let r = 0; r <= meshSegs; r++) {
        const cr = clamp(r - 1, 0, TILE_SEGMENTS);
        const isSkirtR = r === 0 || r === meshSegs;
        for (let c = 0; c <= meshSegs; c++) {
          const cc = clamp(c - 1, 0, TILE_SEGMENTS);
          const isSkirt = isSkirtR || c === 0 || c === meshSegs;
          const elev = tile.heights[cr * hStride + cc];
          const vIdx = r * mStride + c;
          posAttr.setY(vIdx, isSkirt ? elev - 85 : elev);

          // Compute smooth slope normal purely from the top elevation grid (never polluted by vertical skirt!)
          const hL = tile.heights[cr * hStride + Math.max(0, cc - 1)];
          const hR = tile.heights[cr * hStride + Math.min(TILE_SEGMENTS, cc + 1)];
          const hU = tile.heights[Math.max(0, cr - 1) * hStride + cc];
          const hD = tile.heights[Math.min(TILE_SEGMENTS, cr + 1) * hStride + cc];
          const nx = (hL - hR) / (2 * cellSize);
          const nz = (hU - hD) / (2 * cellSize);
          const invLen = 1 / Math.hypot(nx, 1, nz);
          normAttr.setXYZ(vIdx, nx * invLen, invLen, nz * invLen);
        }
      }

      posAttr.needsUpdate = true;
      normAttr.needsUpdate = true;
      tile.loadedDem = true;

      // If 3D buildings already decoded before DEM arrived, re-seat them flush on exact hill heights!
      if (tile.rawBuildings) {
        this._buildTile3DBuildingsMesh(tile);
      }
    } catch {}
  }

  async _loadTileSatelliteProgressive(tile, isInner) {
    // 1. Fast instant Z=14 base satellite preview (<200ms) so there's zero blank tiles
    try {
      const previewImg = await loadCorsImage(
        `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${TILE_ZOOM}/${tile.ty}/${tile.tx}`
      );
      if (tile.disposed) return;
      if (!tile.hasZ16) {
        const tex = new THREE.CanvasTexture(previewImg);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(8, this.maxAnisotropy);
        tile.mesh.material.color.setHex(0xffffff);
        tile.mesh.material.map = tex;
        tile.mesh.material.needsUpdate = true;
      }
    } catch {}

    // 2. For inner tiles directly around the eagle, upgrade to crisp 4x4 Zoom 16 (1024x1024 ~1.9m/px!)
    if (isInner) {
      await this._upgradeSatelliteToZ16(tile);
    }
  }

  async _upgradeSatelliteToZ16(tile) {
    const satZoom = TILE_ZOOM + 2; // Zoom 16!
    const baseX = tile.tx * 4;
    const baseY = tile.ty * 4;
    const jobs = [];
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        jobs.push({
          dx,
          dy,
          url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${satZoom}/${baseY + dy}/${baseX + dx}`,
        });
      }
    }

    try {
      const results = await Promise.all(
        jobs.map((j) => loadCorsImage(j.url).then((img) => ({ ...j, img })).catch(() => null))
      );
      if (tile.disposed) return;

      const valid = results.filter(Boolean);
      if (valid.length < 12) return; // keep Z14 if Z16 missing in remote ocean/pole

      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 1024;
      const ctx = canvas.getContext('2d');
      for (const item of valid) {
        ctx.drawImage(item.img, item.dx * 256, item.dy * 256, 256, 256);
      }

      const oldMap = tile.mesh.material.map;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(16, this.maxAnisotropy);
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;

      tile.hasZ16 = true;
      tile.mesh.material.color.setHex(0xffffff);
      tile.mesh.material.map = tex;
      tile.mesh.material.needsUpdate = true;
      if (oldMap) oldMap.dispose();
    } catch {}
  }

  async _loadTile3DBuildings(tile) {
    if (tile.loadingBuildings || tile.disposed) return;
    if (!this.osmTileTemplate) return;
    tile.loadingBuildings = true;

    const url = this.osmTileTemplate
      .replace('{z}', String(TILE_ZOOM))
      .replace('{x}', String(tile.tx))
      .replace('{y}', String(tile.ty));

    try {
      const res = await fetch(url);
      if (!res.ok) return;
      const buf = await res.arrayBuffer();
      if (tile.disposed) return;

      const vt = new VectorTile(new Pbf(buf));
      const bLayer = vt.layers.building;
      if (!bLayer || bLayer.length === 0) return;

      const parsed = [];
      const limit = Math.min(bLayer.length, 1600);
      for (let i = 0; i < limit; i++) {
        const feat = bLayer.feature(i);
        if (feat.type !== 3 || feat.properties.hide_3d) continue;
        const rings = feat.loadGeometry();
        if (!rings || !rings[0] || rings[0].length < 4) continue;

        const extent = feat.extent || 4096;
        const height = clamp(Number(feat.properties.render_height) || 10, 4, 600);
        const minHeight = clamp(Number(feat.properties.render_min_height) || 0, 0, height - 2);
        const rawRing = rings[0];

        // Deduplicate closing vertex & compute signed area to ensure consistent outward normals
        const pts = [];
        let cx = 0;
        let cz = 0;
        for (let j = 0; j < rawRing.length - 1; j++) {
          const fx = rawRing[j].x / extent;
          const fz = rawRing[j].y / extent;
          pts.push([fx, fz]);
          cx += fx;
          cz += fz;
        }
        if (pts.length < 3) continue;
        cx /= pts.length;
        cz /= pts.length;

        // Signed area in (fx, fz) screen space
        let area = 0;
        for (let j = 0; j < pts.length; j++) {
          const [x0, z0] = pts[j];
          const [x1, z1] = pts[(j + 1) % pts.length];
          area += x0 * z1 - x1 * z0;
        }
        if (Math.abs(area) < 1e-7) continue;
        if (area < 0) pts.reverse();

        parsed.push({
          pts,
          cx,
          cz,
          height,
          minHeight,
          colour: feat.properties.colour || null,
        });
      }

      if (parsed.length === 0 || tile.disposed) return;
      tile.rawBuildings = parsed;
      this._buildTile3DBuildingsMesh(tile);
    } catch {
      // Non-fatal on tiles with no buildings
    }
  }

  _buildTile3DBuildingsMesh(tile) {
    if (tile.disposed || !tile.rawBuildings) return;
    if (tile.buildingsMesh) {
      this.group.remove(tile.buildingsMesh);
      tile.buildingsMesh.geometry.dispose();
      tile.buildingsMesh = null;
    }

    const positions = [];
    const normals = [];
    const uvs = [];
    const colors = [];
    const size = tile.size;
    const tmpCol = new THREE.Color();
    const roofCol = new THREE.Color();

    for (const b of tile.rawBuildings) {
      const groundY = this._sampleTileLocalHeight(tile, b.cx, b.cz);
      const y0 = groundY + b.minHeight - 5.0; // extend foundation below slope so hillside buildings never float
      const y1 = groundY + b.height;

      // Realistic urban facade tinting by height or real OSM building colour
      if (b.colour && /^#[0-9a-fA-F]{6}$/.test(b.colour)) {
        tmpCol.set(b.colour);
      } else if (b.height > 85) {
        // Tall skyscrapers: modern architectural steel-glass blue/silver
        tmpCol.setHSL(0.58 + (b.cx * 0.04), 0.22, 0.72);
      } else if (b.height > 28) {
        // Mid-rise urban towers: warm concrete, limestone, slate
        tmpCol.setHSL(0.08 + ((b.cx + b.cz) % 0.08), 0.14, 0.78);
      } else {
        // Neighborhood buildings & houses: natural warm stone/stucco/sandstone
        tmpCol.setHSL(0.07 + ((b.cz * 3) % 0.06), 0.18, 0.74);
      }
      roofCol.copy(tmpCol).multiplyScalar(0.82);

      const n = b.pts.length;
      const v2d = [];

      // 1. Extruded Vertical Walls
      for (let i = 0; i < n; i++) {
        const [fx0, fz0] = b.pts[i];
        const [fx1, fz1] = b.pts[(i + 1) % n];
        const x0 = (fx0 - 0.5) * size;
        const z0 = (fz0 - 0.5) * size;
        const x1 = (fx1 - 0.5) * size;
        const z1 = (fz1 - 0.5) * size;
        v2d.push(new THREE.Vector2(x0, z0));

        const dx = x1 - x0;
        const dz = z1 - z0;
        const len = Math.hypot(dx, dz) || 1;
        const nx = dz / len;
        const nz = -dx / len;
        const uSpan = len / 22;
        const vSpan = (y1 - y0) / 18;

        // Triangle 1: (0,y0) -> (1,y0) -> (1,y1)
        positions.push(x0, y0, z0, x1, y0, z1, x1, y1, z1);
        normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz);
        uvs.push(0, 0, uSpan, 0, uSpan, vSpan);
        colors.push(
          tmpCol.r, tmpCol.g, tmpCol.b,
          tmpCol.r, tmpCol.g, tmpCol.b,
          tmpCol.r, tmpCol.g, tmpCol.b
        );

        // Triangle 2: (0,y0) -> (1,y1) -> (0,y1)
        positions.push(x0, y0, z0, x1, y1, z1, x0, y1, z0);
        normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz);
        uvs.push(0, 0, uSpan, vSpan, 0, vSpan);
        colors.push(
          tmpCol.r, tmpCol.g, tmpCol.b,
          tmpCol.r, tmpCol.g, tmpCol.b,
          tmpCol.r, tmpCol.g, tmpCol.b
        );
      }

      // 2. Triangulated Flat Roof Cap (handles complex concave skyscrapers!)
      const tris = THREE.ShapeUtils.triangulateShape(v2d, []);
      for (let t = 0; t < tris.length; t++) {
        const [ia, ib, ic] = tris[t];
        const pa = v2d[ia];
        const pb = v2d[ib];
        const pc = v2d[ic];
        // Upward-facing roof winding
        positions.push(pa.x, y1, pa.y, pc.x, y1, pc.y, pb.x, y1, pb.y);
        normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
        uvs.push(0.05, 0.05, 0.05, 0.05, 0.05, 0.05);
        colors.push(
          roofCol.r, roofCol.g, roofCol.b,
          roofCol.r, roofCol.g, roofCol.b,
          roofCol.r, roofCol.g, roofCol.b
        );
      }
    }

    if (positions.length === 0) return;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

    const mesh = new THREE.Mesh(geo, this.buildingMat);
    mesh.position.set(tile.worldX, 0, tile.worldZ);
    this.group.add(mesh);
    tile.buildingsMesh = mesh;
  }

  getElevationAt(wx, wz) {
    const txFloat = this.originTile.tx + wx / this.metersPerTile;
    const tyFloat = this.originTile.ty + wz / this.metersPerTile;
    const tx = Math.floor(txFloat);
    const ty = Math.floor(tyFloat);
    const tile = this.tiles.get(`${tx}_${ty}`);
    if (!tile || !tile.loadedDem) return null;
    return this._sampleTileLocalHeight(tile, txFloat - tx, tyFloat - ty);
  }
}

// ==================== GOOGLE MAPS PHOTOREALISTIC 3D TILES ENGINE ====================
// Powered by NASA-AMMOS 3d-tiles-renderer v0.4.9 + GoogleCloudAuthPlugin + Draco GLTF decoding.
class Google3DTilesManager {
  constructor(scene, camera, renderer) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.tilesRenderer = null;
    this.wrapper = new THREE.Group();
    this.scene.add(this.wrapper);
    this.active = false;
    this.originLat = 0;
    this.originLon = 0;
    this._raycaster = new THREE.Raycaster();
    this._downVec = new THREE.Vector3(0, -1, 0);
    this._lastRayMs = 0;
    this._cachedGroundY = null;
    this._attributions = [];
    this._lastAttrMs = 0;
  }

  async enable(apiKey, lat, lon) {
    this.disable();
    const trimmed = (apiKey || '').trim();
    if (!trimmed) return { ok: false, message: 'Paste a Google Maps Map Tiles API key to enable real 3D Google Maps.' };

    // 1. Pre-flight check against Google's root tileset so we report clear actionable diagnostics immediately
    try {
      const probe = await fetch(
        `https://tile.googleapis.com/v1/3dtiles/root.json?key=${encodeURIComponent(trimmed)}`
      );
      if (!probe.ok) {
        let detail = `HTTP ${probe.status}`;
        try {
          const errJson = await probe.json();
          if (errJson && errJson.error && errJson.error.message) {
            detail = errJson.error.message;
          }
        } catch {}
        return {
          ok: false,
          message: `Google Map Tiles API error: ${detail}`,
        };
      }
    } catch {
      return {
        ok: false,
        message: 'Network blocked reaching tile.googleapis.com — check connection or key restrictions.',
      };
    }

    // 2. Load official 3d-tiles-renderer v0.4.9 + GoogleCloudAuthPlugin (handles session + key on every child tile!)
    try {
      const [
        { TilesRenderer },
        { GoogleCloudAuthPlugin, GLTFExtensionsPlugin, TilesFadePlugin, UnloadTilesPlugin },
        { DRACOLoader },
      ] = await Promise.all([
        import('https://esm.sh/3d-tiles-renderer@0.4.9?external=three'),
        import('https://esm.sh/3d-tiles-renderer@0.4.9/plugins?external=three'),
        import('three/addons/loaders/DRACOLoader.js'),
      ]);

      const tr = new TilesRenderer('https://tile.googleapis.com/v1/3dtiles/root.json');
      tr.registerPlugin(
        new GoogleCloudAuthPlugin({
          apiToken: trimmed,
          autoRefreshToken: true,
          useRecommendedSettings: true,
        })
      );

      const dracoLoader = new DRACOLoader();
      dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
      tr.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader }));
      tr.registerPlugin(new TilesFadePlugin({ fadeDuration: 220 }));
      tr.registerPlugin(new UnloadTilesPlugin());

      tr.errorTarget = 8; // High photogrammetry sharpness for skyscrapers, bridges, trees & canyons
      tr.maxDepth = 22;
      tr.setCamera(this.camera);
      tr.setResolutionFromRenderer(this.camera, this.renderer);

      this.originLat = lat;
      this.originLon = lon;
      this._alignToLatLon(tr.group, lat, lon, 0);

      this.wrapper.add(tr.group);
      this.tilesRenderer = tr;
      this.active = true;
      this._cachedGroundY = null;
      return { ok: true, message: 'Google Photorealistic 3D Maps connected! Streaming real 3D world…' };
    } catch (err) {
      this.disable();
      return {
        ok: false,
        message: `3D Tiles loader error: ${err && err.message ? err.message : 'Check console'}`,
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

    const ox = (N + heightMeters) * cosLat * cosLon;
    const oy = (N + heightMeters) * cosLat * sinLon;
    const oz = (N * (1 - e2) + heightMeters) * sinLat;

    // Local tangent ENU frame: +X = East, +Y = Up, +Z = South (-Z = North)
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
    this.originLat = lat;
    this.originLon = lon;
    this._cachedGroundY = null;
    if (!this.active || !this.tilesRenderer) return;
    this._alignToLatLon(this.tilesRenderer.group, lat, lon, 0);
  }

  // Real downward raycast onto loaded Google 3D photogrammetry roofs, bridges & canyons (throttled for 60 FPS)
  sampleGroundY(wx, wz, fromY) {
    if (!this.active || !this.tilesRenderer) return null;
    const now = performance.now();
    if (now - this._lastRayMs < 180) return this._cachedGroundY;
    this._lastRayMs = now;

    this._raycaster.set(new THREE.Vector3(wx, Math.max(fromY + 1200, 5000), wz), this._downVec);
    this._raycaster.far = 9000;
    const hits = this._raycaster.intersectObject(this.tilesRenderer.group, true);
    if (hits && hits.length > 0) {
      this._cachedGroundY = hits[0].point.y;
    }
    return this._cachedGroundY;
  }

  getAttributionText() {
    if (!this.active || !this.tilesRenderer) return '';
    const now = performance.now();
    if (now - this._lastAttrMs > 1200) {
      this._lastAttrMs = now;
      this._attributions.length = 0;
      try {
        this.tilesRenderer.getAttributions(this._attributions);
      } catch {}
    }
    const texts = this._attributions
      .map((a) => (a && a.value ? String(a.value).trim() : ''))
      .filter(Boolean);
    return texts.length > 0 ? `Google · ${texts.join(' · ')}` : 'Google Photorealistic 3D Tiles';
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
    this._cachedGroundY = null;
  }
}

// ==================== PHOTOREALISTIC VERTEX-SKINNED 3D BALD EAGLE ====================
function buildPhotorealisticEagle() {
  const root = new THREE.Group();
  const loader = new THREE.TextureLoader();

  const wingTex = loader.load('./assets/eagle_wing.png?v=13');
  wingTex.colorSpace = THREE.SRGBColorSpace;
  wingTex.anisotropy = 8;

  const tailTex = loader.load('./assets/eagle_tail.png?v=13');
  tailTex.colorSpace = THREE.SRGBColorSpace;
  tailTex.anisotropy = 8;

  const bodyTex = loader.load('./assets/eagle_plumage.jpg?v=13');
  bodyTex.colorSpace = THREE.SRGBColorSpace;
  bodyTex.wrapS = THREE.RepeatWrapping;
  bodyTex.wrapT = THREE.RepeatWrapping;
  bodyTex.repeat.set(2, 2);

  const headTex = loader.load('./assets/eagle_head.jpg?v=13');
  headTex.colorSpace = THREE.SRGBColorSpace;
  headTex.wrapS = THREE.RepeatWrapping;
  headTex.wrapT = THREE.RepeatWrapping;
  headTex.repeat.set(1.5, 1.5);

  const bodyMat = new THREE.MeshStandardMaterial({
    map: bodyTex,
    bumpMap: bodyTex,
    bumpScale: 0.045,
    roughness: 0.76,
    metalness: 0.04,
  });

  const headMat = new THREE.MeshStandardMaterial({
    map: headTex,
    bumpMap: headTex,
    bumpScale: 0.03,
    roughness: 0.72,
    metalness: 0.02,
  });

  const beakMat = new THREE.MeshStandardMaterial({ color: 0xeeb324, roughness: 0.28, metalness: 0.08 });
  const beakTipMat = new THREE.MeshStandardMaterial({ color: 0xc98b12, roughness: 0.26, metalness: 0.1 });
  const eyeIrisMat = new THREE.MeshStandardMaterial({ color: 0xf4c430, roughness: 0.15, metalness: 0.25 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.05, metalness: 0.7 });

  const wingMat = new THREE.MeshStandardMaterial({
    map: wingTex,
    bumpMap: wingTex,
    bumpScale: 0.04,
    alphaTest: 0.34,
    transparent: false,
    side: THREE.DoubleSide,
    roughness: 0.74,
    metalness: 0.04,
  });

  const tailMat = new THREE.MeshStandardMaterial({
    map: tailTex,
    bumpMap: tailTex,
    bumpScale: 0.03,
    alphaTest: 0.34,
    transparent: false,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.02,
  });

  // 1. Organically Lofted Anatomical Torso
  const torsoProfile = [
    new THREE.Vector2(0.02, -1.65),
    new THREE.Vector2(0.28, -1.35),
    new THREE.Vector2(0.46, -0.82),
    new THREE.Vector2(0.62, -0.15),
    new THREE.Vector2(0.66, 0.42),
    new THREE.Vector2(0.56, 0.92),
    new THREE.Vector2(0.42, 1.28),
    new THREE.Vector2(0.05, 1.38),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 24);
  torsoGeo.rotateX(-Math.PI * 0.5);
  torsoGeo.scale(1.04, 0.84, 1.0);
  root.add(new THREE.Mesh(torsoGeo, bodyMat));

  const shoulderGeo = new THREE.SphereGeometry(0.62, 16, 12);
  shoulderGeo.scale(1.42, 0.62, 1.35);
  const shoulderMesh = new THREE.Mesh(shoulderGeo, bodyMat);
  shoulderMesh.position.set(0, 0.14, -0.25);
  root.add(shoulderMesh);

  [-0.22, 0.22].forEach((sx) => {
    const thigh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), bodyMat);
    thigh.scale.set(0.85, 0.8, 1.45);
    thigh.position.set(sx, -0.32, 0.72);
    root.add(thigh);
    const tarsus = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.42, 8), beakMat);
    tarsus.rotation.x = Math.PI * 0.46;
    tarsus.position.set(sx, -0.38, 1.06);
    root.add(tarsus);
  });

  // 2. Sculpted Snow-White Head & Curved Hooked Raptor Beak
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.14, -1.16);

  const neckProfile = [
    new THREE.Vector2(0.46, 0.0),
    new THREE.Vector2(0.42, 0.26),
    new THREE.Vector2(0.35, 0.55),
    new THREE.Vector2(0.34, 0.86),
    new THREE.Vector2(0.24, 1.08),
    new THREE.Vector2(0.04, 1.18),
  ];
  const headGeo = new THREE.LatheGeometry(neckProfile, 22);
  headGeo.rotateX(-Math.PI * 0.5);
  headGeo.scale(0.92, 0.9, 1.0);
  const headMesh = new THREE.Mesh(headGeo, headMat);
  headMesh.position.set(0, 0.04, 0.08);
  headGroup.add(headMesh);

  const beakCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.06, -0.92),
    new THREE.Vector3(0, 0.08, -1.24),
    new THREE.Vector3(0, 0.01, -1.48),
    new THREE.Vector3(0, -0.13, -1.56),
  ]);
  const beakRadii = [0.155, 0.125, 0.068, 0.012];
  const beakSegs = 14;
  const beakGeo = new THREE.TubeGeometry(beakCurve, beakSegs, 1, 10, false);
  const bPos = beakGeo.attributes.position;
  for (let i = 0; i <= beakSegs; i++) {
    const t = i / beakSegs;
    const center = beakCurve.getPointAt(t);
    const rIdx = t * (beakRadii.length - 1);
    const i0 = Math.floor(rIdx);
    const i1 = Math.min(beakRadii.length - 1, i0 + 1);
    const r = lerp(beakRadii[i0], beakRadii[i1], rIdx - i0);
    for (let j = 0; j <= 10; j++) {
      const idx = i * 11 + j;
      const vx = bPos.getX(idx) - center.x;
      const vy = bPos.getY(idx) - center.y;
      const vz = bPos.getZ(idx) - center.z;
      bPos.setXYZ(idx, center.x + vx * r * 0.82, center.y + vy * r * 1.12, center.z + vz * r);
    }
  }
  beakGeo.computeVertexNormals();
  headGroup.add(new THREE.Mesh(beakGeo, beakMat));

  const lowerMandible = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.34, 8), beakTipMat);
  lowerMandible.rotation.x = -Math.PI * 0.54;
  lowerMandible.position.set(0, -0.02, -1.16);
  headGroup.add(lowerMandible);

  [-0.21, 0.21].forEach((sx) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 10), eyeIrisMat);
    eye.position.set(sx, 0.14, -0.78);
    headGroup.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), pupilMat);
    pupil.position.set(sx * 1.12, 0.14, -0.81);
    headGroup.add(pupil);
    const brow = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), headMat);
    brow.scale.set(1.1, 0.45, 2.2);
    brow.position.set(sx * 1.02, 0.21, -0.78);
    headGroup.add(brow);
  });

  root.add(headGroup);

  // 3. Continuous Vertex-Skinned Photorealistic Feathered Wings
  const WING_COLS = 18;
  const WING_ROWS = 5;
  const WING_SPAN = 5.45;
  const WING_CHORD = 2.26;

  function createFeatheredWingMesh(side) {
    const geo = new THREE.PlaneGeometry(WING_SPAN, WING_CHORD, WING_COLS, WING_ROWS);
    geo.rotateX(-Math.PI * 0.5);

    const posAttr = geo.attributes.position;
    const uvAttr = geo.attributes.uv;
    const baseData = [];

    for (let r = 0; r <= WING_ROWS; r++) {
      const vChord = r / WING_ROWS;
      for (let c = 0; c <= WING_COLS; c++) {
        const uSpan = c / WING_COLS;
        const idx = r * (WING_COLS + 1) + c;
        const camber = Math.sin(vChord * Math.PI) * 0.24 * (1 - uSpan * 0.65);
        const baseX = side * (0.28 + uSpan * WING_SPAN);
        const baseZ = -0.95 + vChord * WING_CHORD + Math.pow(uSpan, 1.55) * 0.32;
        posAttr.setXYZ(idx, baseX, camber, baseZ);
        uvAttr.setXY(idx, uSpan, 1 - vChord);
        baseData.push({ idx, uSpan, vChord, camber, baseX, baseZ });
      }
    }
    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, wingMat);
    mesh.position.set(0, 0.16, 0.05);
    root.add(mesh);
    return { mesh, geo, baseData, side };
  }

  const rightWing = createFeatheredWingMesh(1);
  const leftWing = createFeatheredWingMesh(-1);

  // 4. Curved Photorealistic Snow-White Tail Fan
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, 0.02, 1.32);
  const tailGeo = new THREE.PlaneGeometry(2.55, 1.92, 14, 8);
  tailGeo.rotateX(-Math.PI * 0.5);
  const tPos = tailGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i) + 0.96;
    const archY = -Math.pow(x / 1.5, 2) * 0.12;
    tPos.setXYZ(i, x, archY, z);
  }
  tPos.needsUpdate = true;
  tailGeo.computeVertexNormals();
  tailGroup.add(new THREE.Mesh(tailGeo, tailMat));
  root.add(tailGroup);

  function updateWings(wingPhase, flapStrength, diveTuck, flareAmt, bankSteer, timeSec) {
    const breeze = Math.sin(timeSec * 2.4) * 0.05;

    [rightWing, leftWing].forEach(({ geo, baseData, side }) => {
      const pos = geo.attributes.position;
      const bankFlex = -side * bankSteer * 0.14;

      for (let i = 0; i < baseData.length; i++) {
        const { idx, uSpan, vChord, camber, baseZ } = baseData[i];
        const wave = Math.sin(wingPhase - uSpan * 1.45) * flapStrength;
        const flapY = wave * (0.25 + Math.pow(uSpan, 1.25) * 2.45);
        const spanForeshorten = 1 - Math.abs(wave) * 0.13 * uSpan - diveTuck * 0.28 * Math.pow(uSpan, 1.15);

        const soaringArch = Math.sin(uSpan * Math.PI) * 0.28 * (1 - flapStrength * 0.6) * (1 - diveTuck);
        const primaryTipCurl = Math.pow(Math.max(0, (uSpan - 0.62) / 0.38), 1.8) * 0.72 * (1 - diveTuck * 0.85);
        const dihedralY = uSpan * (0.14 + breeze + bankFlex + flareAmt * 0.45) - diveTuck * uSpan * 0.42;

        const twist = (vChord - 0.3) * (
          Math.cos(wingPhase - uSpan * 1.1) * flapStrength * 0.38 * uSpan +
          flareAmt * 0.72 * (0.35 + uSpan * 0.65)
        );
        const sweepBackZ = Math.pow(uSpan, 1.35) * (diveTuck * 2.55 - flareAmt * 0.45);

        const x = side * (0.28 + uSpan * WING_SPAN * spanForeshorten);
        const y = camber + flapY + soaringArch + primaryTipCurl + dihedralY - twist;
        const z = baseZ + sweepBackZ;
        pos.setXYZ(idx, x, y, z);
      }

      pos.needsUpdate = true;
      geo.computeVertexNormals();
    });
  }

  root.scale.setScalar(1.18);
  return { root, headGroup, tailGroup, updateWings };
}

function buildThermalColumn() {
  const g = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const pts = [];
    const baseAngle = (i / 4) * Math.PI * 2;
    for (let s = 0; s <= 18; s++) {
      const t = s / 18;
      const a = baseAngle + t * Math.PI * 2.4;
      const r = 18 + t * 22;
      pts.push(new THREE.Vector3(Math.cos(a) * r, t * 280, Math.sin(a) * r));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: 0xfff8e6, transparent: true, opacity: 0.2, depthWrite: false });
    g.add(new THREE.Line(geo, mat));
  }
  return { mesh: g };
}

function buildCourseRing() {
  const g = new THREE.Group();
  const outerMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 1.3,
    roughness: 0.25,
    metalness: 0.45,
  });
  const innerMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 });
  g.add(new THREE.Mesh(new THREE.TorusGeometry(28, 1.15, 10, 32), outerMat));
  g.add(new THREE.Mesh(new THREE.TorusGeometry(13, 0.42, 8, 24), innerMat));
  return { mesh: g, outerMat, innerMat };
}

// ==================== MAIN SOAR PHOTOREALISTIC EAGLE ENGINE ====================
class SoarGame {
  constructor() {
    this.canvas = document.getElementById('gl-canvas');
    this.hudCanvas = document.getElementById('hud-canvas');
    this.hudCtx = this.hudCanvas.getContext('2d');
    this.vignette = document.getElementById('vignette');
    this.calloutStack = document.getElementById('callout-stack');

    this.motion = new PhoneMotionController({ maxRollDeg: 34, maxPitchDeg: 26, deadzone: 0.04 });
    this.audio = new SimAudioEngine();

    this.mode = 'free';
    this.state = 'menu';
    this.camIndex = 0;
    this.lightingIndex = 0;
    this.bestScore = this._loadInt(STORAGE_BEST_KEY);
    this.currentLandmark = LANDMARKS[0]; // Starts over San Francisco (Real 3D Skyscrapers + Bay + Hills!)
    this.googleApiKey = this._loadStr(STORAGE_GKEY, '');

    this.pos = new THREE.Vector3(0, 310, 0);
    this.yaw = LANDMARKS[0].heading;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 42;
    this.stamina = 100;
    this.wingPhase = 0;
    this.flapStrength = 0;
    this.lastFlapStroke = -1;
    this.inThermal = false;
    this.thermalCooldown = 0;

    this.score = 0;
    this.ringsCleared = 0;
    this.streak = 1;
    this.needsInitialElevationSnap = true;

    this._initThree();
    this._initWorld();
    this._applyLighting(0);
    this._bindUI();
    this._resize();
    window.addEventListener('resize', () => this._resize());

    document.getElementById('hud-place').textContent = this.currentLandmark.name;
    document.getElementById('hud-gps').textContent = formatGps(this.currentLandmark.lat, this.currentLandmark.lon);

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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xc8d8e6, 0.00014);

    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.4, 22000);
    this.scene.add(this.camera);

    // Physical Rayleigh + Mie Atmospheric Scattering Sky
    this.sky = new Sky();
    this.sky.scale.setScalar(20000);
    this.scene.add(this.sky);

    // Seamless GLSL Volumetric FBM Atmospheric Cloud Dome (zero fake sticker sprites!)
    this.cloudDome = createVolumetricCloudDome();
    this.scene.add(this.cloudDome.mesh);

    this.hemiLight = new THREE.HemisphereLight(0xaad2f5, 0x7a6550, 1.38);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe6bd, 2.75);
    this.scene.add(this.sunLight);
  }

  _applyLighting(idx) {
    this.lightingIndex = idx % LIGHTING_PRESETS.length;
    const p = LIGHTING_PRESETS[this.lightingIndex];

    const phi = THREE.MathUtils.degToRad(90 - p.elevationDeg);
    const theta = THREE.MathUtils.degToRad(p.azimuthDeg);
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);

    const uniforms = this.sky.material.uniforms;
    uniforms['turbidity'].value = p.turbidity;
    uniforms['rayleigh'].value = p.rayleigh;
    uniforms['mieCoefficient'].value = p.mieCoefficient;
    uniforms['mieDirectionalG'].value = p.mieDirectionalG;
    uniforms['sunPosition'].value.copy(sunDir);

    this.cloudDome.uniforms.uSunDir.value.copy(sunDir);
    this.cloudDome.uniforms.uSunColor.value.setHex(p.cloudSun);
    this.cloudDome.uniforms.uShadowColor.value.setHex(p.cloudShadow);

    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.sunLight.position.copy(sunDir).multiplyScalar(3000);

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    this.scene.fog.color.setHex(p.fogColor);
    this.scene.fog.density = p.fogDensity;
    this.renderer.toneMappingExposure = p.exposure;

    const timeBtn = document.getElementById('btn-time');
    if (timeBtn) timeBtn.textContent = `SUN: ${p.name}`;
  }

  _initWorld() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.terrain = new RealEarthTerrainManager(this.scene, maxAniso);
    this.terrain.setOrigin(this.currentLandmark.lat, this.currentLandmark.lon);

    this.googleTiles = new Google3DTilesManager(this.scene, this.camera, this.renderer);

    this.eagle = buildPhotorealisticEagle();
    this.scene.add(this.eagle.root);

    this.thermals = [];
    for (let i = 0; i < 8; i++) {
      const th = buildThermalColumn();
      this.scene.add(th.mesh);
      this.thermals.push({ ...th, x: 0, z: 0, baseY: 0 });
    }
    this._scatterThermalsAround(0, 0);

    this.rings = [];
    this._resetCourseRings();
  }

  _scatterThermalsAround(cx, cz) {
    for (let i = 0; i < this.thermals.length; i++) {
      const angle = (i / this.thermals.length) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 340 + Math.random() * 1350;
      const tx = cx + Math.cos(angle) * dist;
      const tz = cz + Math.sin(angle) * dist;
      const gH = this.terrain.getElevationAt(tx, tz) ?? Math.max(0, this.pos.y - 220);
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
    const ground = this.terrain.getElevationAt(nx, nz) ?? Math.max(0, fromPos.y - 190);
    const ny = Math.max(ground + 115, fromPos.y + (Math.random() - 0.5) * 60);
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
      r.outerMat.emissiveIntensity = idx === 0 ? 1.6 : 0.3;
      r.innerMat.opacity = idx === 0 ? 0.85 : 0.18;
    });
  }

  teleportToLocation({ name, short, lat, lon, startAgl = 260, heading = 0 }) {
    this.currentLandmark = { name, short: short || name, lat, lon, startAgl, heading };
    this.terrain.setOrigin(lat, lon);
    if (this.googleTiles.active) {
      this.googleTiles.recenter(lat, lon);
    }

    this.pos.set(0, startAgl + 60, 0);
    this.yaw = heading;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 42;
    this.needsInitialElevationSnap = true;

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
        statusEl.textContent = `No place found for "${q}" — try a city, canyon, or landmark.`;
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
    const statusEls = [
      document.getElementById('google-key-status'),
      document.getElementById('start-gkey-status'),
    ].filter(Boolean);
    const setStatus = (msg) => statusEls.forEach((el) => { el.textContent = msg; });

    const trimmed = (key || '').trim();
    if (!trimmed) {
      this._disableGoogle3DTiles();
      return;
    }
    if (!silent) setStatus('Verifying key & connecting to Google Photorealistic 3D Maps…');
    const result = await this.googleTiles.enable(trimmed, this.currentLandmark.lat, this.currentLandmark.lon);
    if (result.ok) {
      this.googleApiKey = trimmed;
      try {
        localStorage.setItem(STORAGE_GKEY, trimmed);
      } catch {}
      ['input-google-key', 'start-gkey-input'].forEach((id) => {
        const inp = document.getElementById(id);
        if (inp) inp.value = trimmed;
      });
      this.terrain.setVisible(false);
      this.needsInitialElevationSnap = true;
      this._syncEnginePills(true);
      setStatus('✓ Google Photorealistic 3D Maps LIVE — real 3D cities, bridges, trees & terrain!');
      if (!silent) this._spawnCallout('GOOGLE 3D MAPS LIVE!', 'cyan');
    } else {
      this.terrain.setVisible(true);
      this._syncEnginePills(false);
      if (!silent) setStatus(result.message);
    }
  }

  _disableGoogle3DTiles() {
    this.googleTiles.disable();
    this.googleApiKey = '';
    try {
      localStorage.removeItem(STORAGE_GKEY);
    } catch {}
    ['input-google-key', 'start-gkey-input'].forEach((id) => {
      const inp = document.getElementById(id);
      if (inp) inp.value = '';
    });
    this.terrain.setVisible(true);
    this._syncEnginePills(false);
    ['google-key-status', 'start-gkey-status'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = 'Using Free 3D Satellite preview. Paste a Google Map Tiles API key for real Google Earth 3D!';
    });
  }

  _syncEnginePills(isGoogle) {
    const hudPill = document.getElementById('hud-engine-pill');
    const modalPill = document.getElementById('modal-engine-pill');
    [hudPill, modalPill].forEach((el) => {
      if (!el) return;
      el.textContent = isGoogle ? 'GOOGLE 3D MAPS' : 'FREE 3D PREVIEW';
      el.classList.toggle('google', isGoogle);
    });
    const attrBar = document.getElementById('google-attribution');
    if (attrBar) attrBar.classList.toggle('hidden', !isGoogle);
    const startCard = document.getElementById('start-gmaps-card');
    if (startCard) startCard.classList.toggle('connected', isGoogle);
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

    const bindSearch = (formId, inputId, statusId) => {
      document.getElementById(formId).addEventListener('submit', (e) => {
        e.preventDefault();
        this.audio.click();
        this._searchPlace(document.getElementById(inputId).value, document.getElementById(statusId));
      });
    };
    bindSearch('start-search-form', 'start-search-input', 'start-search-status');
    bindSearch('modal-search-form', 'modal-search-input', 'modal-search-status');

    const startGForm = document.getElementById('start-gkey-form');
    if (startGForm) {
      startGForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.audio.click();
        this._activateGoogle3DTiles(document.getElementById('start-gkey-input').value, false);
      });
    }

    document.getElementById('btn-save-gkey').addEventListener('click', () => {
      this.audio.click();
      this._activateGoogle3DTiles(document.getElementById('input-google-key').value, false);
    });
    document.getElementById('btn-clear-gkey').addEventListener('click', () => {
      this.audio.click();
      this._disableGoogle3DTiles();
    });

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

    const cycleCam = () => {
      this.audio.click();
      this.camIndex = (this.camIndex + 1) % CAMERA_MODES.length;
      this._syncCameraUI();
    };
    document.getElementById('btn-cam').addEventListener('click', cycleCam);
    document.getElementById('btn-modal-cam').addEventListener('click', cycleCam);

    const cycleSun = () => {
      this.audio.click();
      this._applyLighting(this.lightingIndex + 1);
      this._spawnCallout(`LIGHTING: ${LIGHTING_PRESETS[this.lightingIndex].name}`, 'gold');
    };
    document.getElementById('btn-time').addEventListener('click', cycleSun);

    document.getElementById('btn-cry').addEventListener('click', () => {
      this.audio.eagleCry();
      this._spawnCallout('EAGLE CRY!', 'gold');
    });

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
      if (k === 't') cycleSun();
      if (k === 'r') recenter();
      if (k === 'e') this.audio.eagleCry();
      if (k === 'p' || k === 'escape') this.togglePause(this.state === 'playing');
      if (k === 'm') {
        this.audio.toggleMute();
        syncMute();
      }
    });

    this._syncCameraUI();
    this._syncEnginePills(false);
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

  _animateEagle(dt, flapping, diving, flaring, bankInput, nowSec) {
    const targetFlap = flapping ? 1.0 : 0.0;
    this.flapStrength = lerp(this.flapStrength, targetFlap, Math.min(1, dt * 5.5));

    if (this.flapStrength > 0.05) {
      this.wingPhase += dt * (flapping ? 7.2 : 4.8);
      const curStroke = Math.floor((this.wingPhase + 0.5) / (Math.PI * 2));
      if (flapping && curStroke !== this.lastFlapStroke && this.state === 'playing') {
        this.lastFlapStroke = curStroke;
        this.audio.wingFlap();
      }
    }

    const flareVal = flaring ? 1.0 : 0.0;
    this.eagle.updateWings(this.wingPhase, this.flapStrength, diving, flareVal, bankInput, nowSec);

    this.eagle.headGroup.rotation.y = lerp(this.eagle.headGroup.rotation.y, -bankInput * 0.34, Math.min(1, dt * 7));
    this.eagle.headGroup.rotation.x = lerp(this.eagle.headGroup.rotation.x, -this.pitch * 0.22, Math.min(1, dt * 7));

    const tailSpreadX = lerp(this.eagle.tailGroup.scale.x, flaring ? 1.32 : 1.0 - diving * 0.32, Math.min(1, dt * 7));
    this.eagle.tailGroup.scale.set(tailSpreadX, 1, 1);
    this.eagle.tailGroup.rotation.x = lerp(
      this.eagle.tailGroup.rotation.x,
      flaring ? -0.44 : this.pitch * 0.24,
      Math.min(1, dt * 7)
    );
    this.eagle.tailGroup.rotation.z = lerp(this.eagle.tailGroup.rotation.z, -bankInput * 0.22, Math.min(1, dt * 7));

    const bob = Math.sin(this.wingPhase) * this.flapStrength * 0.42;
    this.eagle.root.position.copy(this.pos);
    this.eagle.root.position.y -= bob;
    this.eagle.root.rotation.order = 'YXZ';
    this.eagle.root.rotation.set(this.pitch, this.yaw, -this.roll);
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    const nowSec = now * 0.001;

    const googleGroundY = this.googleTiles.active
      ? this.googleTiles.sampleGroundY(this.pos.x, this.pos.z, this.pos.y)
      : null;
    const demGroundY = this.terrain.getElevationAt(this.pos.x, this.pos.z);
    const groundAtEagle = googleGroundY !== null ? googleGroundY : demGroundY;

    if (this.googleTiles.active) {
      const attrEl = document.getElementById('google-attribution');
      if (attrEl) attrEl.textContent = this.googleTiles.getAttributionText();
    }

    if (this.needsInitialElevationSnap && groundAtEagle !== null) {
      this.pos.y = groundAtEagle + this.currentLandmark.startAgl;
      this._scatterThermalsAround(this.pos.x, this.pos.z);
      this._resetCourseRings();
      this.needsInitialElevationSnap = false;
    }

    if (this.state === 'menu') {
      const t = now * 0.00025;
      this.yaw = this.currentLandmark.heading + Math.sin(t) * 0.55;
      this.roll = -Math.cos(t) * 0.28;
      this.pitch = Math.sin(t * 1.2) * 0.035;
      this.pos.x -= Math.sin(this.yaw) * 32 * dt;
      this.pos.z -= Math.cos(this.yaw) * 32 * dt;
      if (groundAtEagle !== null) {
        this.pos.y = lerp(this.pos.y, groundAtEagle + this.currentLandmark.startAgl, dt * 1.4);
      }
      this._updateWorld(dt, nowSec);
      this._animateEagle(dt, Math.sin(t * 2.2) > 0.72, 0, false, this.roll, nowSec);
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

    const ctrl = this.motion.update(dt);
    const flaring = ctrl.brake;
    const wantFlap = ctrl.boost && this.stamina > 3 && !flaring;

    const targetRoll = ctrl.steer * 1.15;
    this.roll = lerp(this.roll, targetRoll, Math.min(1, dt * 4.6));

    const pitchRate = ctrl.pitch * 1.12;
    this.pitch = clamp(this.pitch + pitchRate * dt, -0.92, 0.82);
    if (Math.abs(ctrl.pitch) < 0.06) {
      this.pitch = lerp(this.pitch, -0.018, Math.min(1, dt * 0.9));
    }

    const turnRate = -Math.sin(this.roll) * (flaring ? 1.32 : 0.94);
    this.yaw += turnRate * dt;

    const diving = clamp((-this.pitch - 0.12) / 0.65, 0, 1);
    const gravityAccel = -Math.sin(this.pitch) * 36;
    let targetSpeed = 42;
    let verticalBoost = 0;

    if (wantFlap) {
      targetSpeed = 60;
      verticalBoost = 13.5;
      this.stamina = Math.max(0, this.stamina - 18 * dt);
    } else if (flaring) {
      targetSpeed = 23;
      this.stamina = Math.min(100, this.stamina + 14 * dt);
    } else {
      this.stamina = Math.min(100, this.stamina + (9 + diving * 16) * dt);
    }

    this.speed += ((targetSpeed - this.speed) * 1.65 + gravityAccel) * dt;
    this.speed = clamp(this.speed, 21, 94);

    this.inThermal = false;
    if (this.thermalCooldown > 0) this.thermalCooldown -= dt;
    for (const th of this.thermals) {
      const dx = this.pos.x - th.x;
      const dz = this.pos.z - th.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 3200 && this.pos.y > th.baseY && this.pos.y < th.baseY + 380) {
        this.inThermal = true;
        verticalBoost += 22;
        this.stamina = Math.min(100, this.stamina + 35 * dt);
        this.score += 65 * dt;
        if (this.thermalCooldown <= 0) {
          this.thermalCooldown = 4.5;
          this.audio.eagleCry();
          this._spawnCallout('THERMAL UPDRAFT ↑', 'gold');
        }
      }
      if (d2 > 2200 * 2200) {
        const a = this.yaw + (Math.random() - 0.5) * 1.8;
        const r = 700 + Math.random() * 1050;
        th.x = this.pos.x - Math.sin(a) * r;
        th.z = this.pos.z - Math.cos(a) * r;
        const gh = this.terrain.getElevationAt(th.x, th.z) ?? Math.max(0, this.pos.y - 210);
        th.baseY = gh;
        th.mesh.position.set(th.x, gh + 10, th.z);
      }
    }

    const forward = new THREE.Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch)
    );
    this.pos.addScaledVector(forward, this.speed * dt);
    this.pos.y += verticalBoost * dt;

    const groundY = groundAtEagle ?? 0;
    const minSafeY = groundY + 24;
    if (this.pos.y < minSafeY) {
      this.pos.y = lerp(this.pos.y, minSafeY + 6, Math.min(1, dt * 8));
      this.pitch = Math.max(0.14, this.pitch);
    }
    const agl = Math.max(0, this.pos.y - groundY);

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

    const autoFlap = this.speed < 34 && this.pitch > 0.12 && !flaring;
    const flapping = wantFlap || autoFlap;

    this.audio.updateEagleWind({
      speedNorm: clamp((this.speed - 21) / 72, 0, 1),
      inThermal: this.inThermal,
      paused: false,
    });

    this._updateWorld(dt, nowSec);
    this._animateEagle(dt, flapping, diving, flaring, ctrl.steer, nowSec);
    this._updateCamera(dt, diving > 0.45);
    this._updateHUD(agl, flapping, diving, flaring);

    this.renderer.render(this.scene, this.camera);
  }

  _updateWorld(dt, nowSec) {
    this.terrain.updateAround(this.pos.x, this.pos.z);
    this.googleTiles.update();
    this.sky.position.copy(this.pos);
    this.cloudDome.mesh.position.copy(this.pos);
    this.cloudDome.uniforms.uTime.value = nowSec;

    for (const th of this.thermals) {
      th.mesh.rotation.y += dt * 0.55;
    }

    this.rings.forEach((r, idx) => {
      r.mesh.rotation.z += dt * (idx === 0 ? 0.55 : 0.22);
    });
  }

  _updateCamera(dt, fastDive) {
    const mode = CAMERA_MODES[this.camIndex];
    const targetFov = (mode === 'SCENIC' ? 62 : 56) + clamp((this.speed - 36) / 60, 0, 1) * 14 + (fastDive ? 5 : 0);
    this.camera.fov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 5));
    this.camera.updateProjectionMatrix();

    const euler = new THREE.Euler(this.pitch, this.yaw, -this.roll * 0.4, 'YXZ');

    if (mode === 'CHASE') {
      const offset = new THREE.Vector3(0, 5.8, 13.4 + (fastDive ? 2.2 : 0)).applyEuler(euler);
      const desired = this.pos.clone().add(offset);
      this.camera.position.lerp(desired, Math.min(1, dt * 8.5));
      const look = new THREE.Vector3(0, -1.6, -34).applyEuler(euler).add(this.pos);
      this.camera.up.lerp(new THREE.Vector3(0, 1, 0), Math.min(1, dt * 7));
      this.camera.lookAt(look);
    } else if (mode === 'EAGLE POV') {
      const fullEuler = new THREE.Euler(this.pitch, this.yaw, -this.roll * 0.7, 'YXZ');
      const eye = new THREE.Vector3(0, 0.8, -1.4).applyEuler(fullEuler).add(this.pos);
      const look = new THREE.Vector3(0, 0.15, -60).applyEuler(fullEuler).add(this.pos);
      const upVec = new THREE.Vector3(0, 1, 0).applyEuler(fullEuler);
      this.camera.position.copy(eye);
      this.camera.up.copy(upVec);
      this.camera.lookAt(look);
    } else {
      const offset = new THREE.Vector3(0, 9.5, 24.5).applyEuler(euler);
      const desired = this.pos.clone().add(offset);
      this.camera.position.lerp(desired, Math.min(1, dt * 6));
      const look = new THREE.Vector3(0, -1.2, -55).applyEuler(euler).add(this.pos);
      this.camera.up.lerp(new THREE.Vector3(0, 1, 0), Math.min(1, dt * 6));
      this.camera.lookAt(look);
    }
  }

  _updateHUD(agl, flapping, diving, flaring) {
    const gps = this.terrain.worldToLatLon(this.pos.x, this.pos.z);
    document.getElementById('hud-gps').textContent = formatGps(gps.lat, gps.lon);
    document.getElementById('hud-score').textContent = Math.floor(this.score).toLocaleString();
    document.getElementById('hud-rings').textContent = String(this.ringsCleared);

    document.getElementById('hud-speed').textContent = String(Math.round(this.speed * 3.6));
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
