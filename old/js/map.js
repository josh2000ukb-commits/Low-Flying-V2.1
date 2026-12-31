// Map generation: valley path, terrain heightfield, lake, five bridge
// checkpoints, start/finish gates, vegetation and clouds.
//
// The layout is driven by a config object (waypoints, seed, widths, heights)
// so future procedural maps only need different configs — no code changes.

import * as THREE from './three.module.js';
import { clamp, smoothstep, fbm2D, mulberry32 } from './core/math.js';

// ---------------------------------------------------------------------------
// PathLine: arc-length-parameterised polyline through the valley waypoints.
// ---------------------------------------------------------------------------
export class PathLine {
  constructor(points) {
    // points: [[x, z], ...] in map coordinates
    this.points = points.map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.lengths = [0];
    for (let i = 1; i < this.points.length; i++) {
      this.lengths.push(this.lengths[i - 1] + this.points[i].distanceTo(this.points[i - 1]));
    }
    this.total = this.lengths[this.lengths.length - 1];
  }

  getPoint(t) {
    const target = clamp(t, 0, 1) * this.total;
    let i = 1;
    while (i < this.lengths.length && this.lengths[i] < target) i++;
    const a = this.points[i - 1];
    const b = this.points[i];
    const segLen = this.lengths[i] - this.lengths[i - 1] || 1;
    const f = (target - this.lengths[i - 1]) / segLen;
    return a.clone().lerp(b, f);
  }

  getTangent(t) {
    const p1 = this.getPoint(clamp(t - 0.01, 0, 1));
    const p2 = this.getPoint(clamp(t + 0.01, 0, 1));
    return p2.sub(p1).normalize();
  }

  // Nearest point on the polyline, as a global t in 0..1.
  nearestT(x, z) {
    let best = Infinity;
    let bestT = 0;
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1];
      const b = this.points[i];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const len2 = abx * abx + abz * abz || 1;
      let f = ((x - a.x) * abx + (z - a.z) * abz) / len2;
      f = clamp(f, 0, 1);
      const px = a.x + abx * f;
      const pz = a.z + abz * f;
      const d = Math.hypot(x - px, z - pz);
      if (d < best) {
        best = d;
        bestT = (this.lengths[i - 1] + f * (this.lengths[i] - this.lengths[i - 1])) / this.total;
      }
    }
    return bestT;
  }

  // Shortest distance from (x, z) to the polyline.
  distanceTo(x, z) {
    let best = Infinity;
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1];
      const b = this.points[i];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const len2 = abx * abx + abz * abz || 1;
      let t = ((x - a.x) * abx + (z - a.z) * abz) / len2;
      t = clamp(t, 0, 1);
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < best) best = d;
    }
    return best;
  }
}

// ---------------------------------------------------------------------------
// Default configuration for the demonstration map.
// ---------------------------------------------------------------------------
export const DEFAULT_MAP_CONFIG = {
  seed: 20261227,
  // Meandering valley centreline (x, z metres). Curvature kept gentle
  // (max ~40° per bend) so the course is flyable with bank-limited turns.
  waypoints: [
    [0, 0], [260, 90], [520, 30], [780, 140], [1040, 80],
    [1300, 200], [1560, 150], [1820, 260], [2080, 240], [2340, 400],
  ],
  lakeHalfWidth: 90,     // half-width of the carved valley / lake corridor
  waterLevel: 14,        // y of the water surface
  deckY: 48,             // absolute height of bridge decks (clearance above water)
  bridgeHalfSpan: 300,   // deck half-span: reaches bank-to-bank in all ridge cases
  archR: 40,             // bridge arch radius
  valleyCarveNear: 130,  // distance from path where valley walls start rising
  valleyCarveFar: 520,   // distance where full mountain terrain is reached
  mountainBase: 120,
  mountainRange: 340,    // peak height above mountainBase (peaks ~460 m)
  snowLine: 220,         // height where snow begins on the peaks
  snowBlend: 120,        // height over which snow reaches full white
  bridgeFractions: [0.18, 0.34, 0.50, 0.66, 0.82],
  finishFraction: 0.97,
  startFraction: 0.02,
  treeCount: 280,
  cloudCount: 10,
};

// ---------------------------------------------------------------------------
// Terrain height field. Pure function of (x, z) given config + path.
// ---------------------------------------------------------------------------
export function makeHeightFunction(pathLine, cfg) {
  const floorH = -12; // valley floor (below water)
  return function heightAt(x, z) {
    const d = pathLine.distanceTo(x, z);
    const t = smoothstep(cfg.valleyCarveNear, cfg.valleyCarveFar, d);
    // Mountain ridge height: base + fbm noise, biased toward peaks.
    const n = fbm2D(x * 0.004, z * 0.004, cfg.seed, 4);
    const ridge = cfg.mountainBase + Math.pow(n, 1.4) * cfg.mountainRange;
    // Gentle undulation inside the valley floor.
    const floorNoise = (fbm2D(x * 0.01, z * 0.01, cfg.seed + 7, 3) - 0.5) * 8;
    return floorH + floorNoise * (1 - t) + (ridge - floorH) * t;
  };
}

// ---------------------------------------------------------------------------
// Bridge construction. Local frame: +Z along flight direction, deck across X.
// ---------------------------------------------------------------------------
function buildBridge(pathLine, t, cfg, heightAt) {
  const p = pathLine.getPoint(t);
  const tan = pathLine.getTangent(t);
  const halfSpan = cfg.bridgeHalfSpan;
  const span = halfSpan * 2;
  const deckY = cfg.deckY;
  const towerBase = -30; // towers start below the valley floor: no gaps to banks

  const group = new THREE.Group();
  const yaw = Math.atan2(tan.x, tan.z); // local +Z faces flight direction
  group.position.set(p.x, 0, p.z);
  group.rotation.y = yaw;

  // PBR bridge materials: brushed steel members, matte timber deck/towers.
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.35, metalness: 0.85 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x7c4a2d, roughness: 0.75, metalness: 0.0 });

  // Deck across the whole river, bank to bank.
  const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 4, 24), wood);
  deck.position.y = deckY;
  group.add(deck);

  // Railings.
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(span, 2, 1.5), steel);
    rail.position.set(0, deckY + 3, side * 11);
    group.add(rail);
  }

  // Towers on both shores, anchored from below the valley floor up past the deck.
  const towerTop = deckY + 26;
  const towerH = towerTop - towerBase;
  for (const side of [-1, 1]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(16, towerH, 20), wood);
    tower.position.set(side * (halfSpan - 14), towerBase + towerH / 2, 0);
    group.add(tower);
  }

  // Two arches tucked under the deck (apex touching deck underside).
  const archR = cfg.archR;
  const archCy = deckY - archR + 2;
  for (const side of [-1, 1]) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(archR, 2.5, 8, 28, Math.PI), steel);
    arch.position.set(side * halfSpan * 0.5, archCy, 0);
    group.add(arch);
  }

  // Piers from deck down to the valley floor.
  const pierH = deckY - 2 - towerBase;
  for (const fx of [-0.14, 0.14]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(8, pierH, 10), wood);
    pier.position.set(fx * halfSpan * 2, towerBase + pierH / 2, 0);
    group.add(pier);
  }

  // Collision boxes in the bridge's LOCAL frame (centre + half-extents).
  const boxes = [
    { cx: 0, cy: deckY, cz: 0, hx: span / 2, hy: 2.5, hz: 12 },                       // deck
    { cx: -(halfSpan - 14), cy: towerBase + towerH / 2, cz: 0, hx: 8, hy: towerH / 2, hz: 10 },
    { cx: (halfSpan - 14), cy: towerBase + towerH / 2, cz: 0, hx: 8, hy: towerH / 2, hz: 10 },
    { cx: -halfSpan * 0.5, cy: archCy + archR / 2, cz: 0, hx: archR, hy: archR / 2 + 2, hz: 3.5 },
    { cx: halfSpan * 0.5, cy: archCy + archR / 2, cz: 0, hx: archR, hy: archR / 2 + 2, hz: 3.5 },
    { cx: -0.14 * span, cy: towerBase + pierH / 2, cz: 0, hx: 4, hy: pierH / 2, hz: 5 },
    { cx: 0.14 * span, cy: towerBase + pierH / 2, cz: 0, hx: 4, hy: pierH / 2, hz: 5 },
  ];

  return {
    group,
    // Checkpoint metadata used by the game logic.
    checkpoint: {
      label: null, // filled in by caller
      center: new THREE.Vector3(p.x, deckY, p.z),
      normal: tan.clone(),
      deckY,
      halfSpan, // full deck span: passes count anywhere under the deck
    },
    // Collision metadata (world position + orientation + local boxes).
    collider: { x: p.x, z: p.z, yaw, halfSpan, boxes },
    // Terrain height under the bridge centre (for validation).
    terrainAtCentre: heightAt(p.x, p.z),
  };
}

// ---------------------------------------------------------------------------
// Procedural terrain albedo grain (subtle variation multiplied by vertex
// colours). Headless-safe: returns null without a document.
// ---------------------------------------------------------------------------
function makeTerrainTexture(cfg) {
  if (typeof document === 'undefined') return null;
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S; canvas.height = S;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const n = fbm2D(x * 0.05, y * 0.05, cfg.seed + 31, 3);
      const v = Math.round(200 + n * 55); // 200..255 grayscale grain
      const i = (y * S + x) * 4;
      img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Gate construction (start / finish): two poles + banner with canvas text.
// ---------------------------------------------------------------------------
function makeBannerTexture(text) {
  if (typeof document === 'undefined') return null; // headless (Node tests)
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1c2733';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#f4f6f8';
  ctx.font = 'bold 84px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildGate(pathLine, t, cfg, label, bannerColor) {
  const p = pathLine.getPoint(t);
  const tan = pathLine.getTangent(t);
  const half = cfg.lakeHalfWidth + 34;

  const group = new THREE.Group();
  group.position.set(p.x, 0, p.z);
  group.rotation.y = Math.atan2(tan.x, tan.z);

  const poleMat = new THREE.MeshStandardMaterial({ color: bannerColor, roughness: 0.6, metalness: 0.1 });
  for (const side of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.BoxGeometry(5, 52, 5), poleMat);
    pole.position.set(side * half, 14, 0);
    group.add(pole);
  }
  const bannerMat = new THREE.MeshStandardMaterial({ color: bannerColor });
  const tex = makeBannerTexture(label);
  if (tex) bannerMat.map = tex;
  const banner = new THREE.Mesh(new THREE.BoxGeometry(half * 2, 14, 2), bannerMat);
  banner.position.y = 40;
  group.add(banner);

  return {
    group,
    gate: {
      label,
      center: new THREE.Vector3(p.x, 0, p.z),
      normal: tan.clone(),
      halfSpan: cfg.lakeHalfWidth + 60,
    },
  };
}

// ---------------------------------------------------------------------------
// Vegetation + clouds.
// ---------------------------------------------------------------------------
function buildTrees(scene, pathLine, cfg, heightAt) {
  const rng = mulberry32(cfg.seed + 99);
  const trunkGeo = new THREE.CylinderGeometry(1.2, 1.8, 10, 6);
  const canopyGeo = new THREE.ConeGeometry(7, 22, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5d3a22, roughness: 1 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2e6b34, roughness: 1 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, cfg.treeCount);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, cfg.treeCount);
  const colliders = [];

  // Map extents from the path bounding box.
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of cfg.waypoints) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const pad = 500;
  minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const pos = new THREE.Vector3();
  let placed = 0;
  let attempts = 0;
  while (placed < cfg.treeCount && attempts < cfg.treeCount * 12) {
    attempts++;
    const x = minX + rng() * (maxX - minX);
    const z = minZ + rng() * (maxZ - minZ);
    const d = pathLine.distanceTo(x, z);
    const h = heightAt(x, z);
    // Trees only on valley slopes: above water, not too close to the path,
    // and below the high peaks.
    if (d < 150 || d > 620 || h < cfg.waterLevel + 6 || h > cfg.snowLine) continue;
    const scale = 0.7 + rng() * 0.8;
    pos.set(x, h, z);
    s.set(scale, scale, scale);
    m.compose(pos, q, s);
    trunks.setMatrixAt(placed, m);
    pos.y += 16 * scale;
    m.compose(pos, q, s);
    canopies.setMatrixAt(placed, m);
    // Collision proxy: sphere around the canopy.
    colliders.push({ x, y: h + 14 * scale, z, r: 7 * scale + 2 });
    placed++;
  }
  trunks.count = placed;
  canopies.count = placed;
  scene.add(trunks, canopies);
  return colliders;
}

function buildClouds(scene, cfg) {
  const rng = mulberry32(cfg.seed + 777);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, fog: true });
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of cfg.waypoints) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const pad = 600;
  for (let i = 0; i < cfg.cloudCount; i++) {
    const cloud = new THREE.Group();
    const blobs = 3 + Math.floor(rng() * 3);
    for (let b = 0; b < blobs; b++) {
      const blob = new THREE.Mesh(new THREE.SphereGeometry(18 + rng() * 22, 10, 8), mat);
      blob.position.set((rng() - 0.5) * 60, (rng() - 0.5) * 10, (rng() - 0.5) * 40);
      blob.scale.y = 0.45;
      cloud.add(blob);
    }
    cloud.position.set(
      minX - pad + rng() * (maxX - minX + pad * 2),
      340 + rng() * 140, // above most peaks so snow-capped tops stay visible
      minZ - pad + rng() * (maxZ - minZ + pad * 2)
    );
    scene.add(cloud);
  }
}

// Test helper: build one bridge without a scene (for headless tests).
export { buildBridge as buildBridgeForTest };

// ---------------------------------------------------------------------------
// MapGenerator: builds the whole scene from a config.
// ---------------------------------------------------------------------------
export class MapGenerator {
  constructor(cfg = DEFAULT_MAP_CONFIG) {
    this.cfg = cfg;
    this.pathLine = new PathLine(cfg.waypoints);
    this.heightAt = makeHeightFunction(this.pathLine, cfg);
  }

  build(scene) {
    const cfg = this.cfg;

    // Terrain extents from path bounding box.
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of cfg.waypoints) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const pad = 450;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const size = Math.max(maxX - minX, maxZ - minZ) + pad * 2;

    // Terrain heightfield, with height-based vertex colours:
    // grass in the valley, rock on the slopes, snow above the snow line.
    const terrainGeo = new THREE.PlaneGeometry(size, size, 150, 150);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    const grass = new THREE.Color(0x5d8a54);
    const rock = new THREE.Color(0x7d7a70);
    const snow = new THREE.Color(0xf2f6f9);
    const tmp = new THREE.Color();
    const colors = new Float32Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i) + cx;
      const z = posAttr.getZ(i) + cz;
      const h = this.heightAt(x, z);
      posAttr.setY(i, h);
      const rockT = smoothstep(cfg.snowLine - 100, cfg.snowLine - 20, h);
      const snowT = smoothstep(cfg.snowLine, cfg.snowLine + cfg.snowBlend, h);
      tmp.copy(grass).lerp(rock, rockT).lerp(snow, snowT);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();
    // PBR terrain: vertex-colour albedo + subtle procedural grain map.
    const terrain = new THREE.Mesh(
      terrainGeo,
      new THREE.MeshStandardMaterial({
        color: 0xffffff, vertexColors: true,
        map: makeTerrainTexture(cfg),
        roughness: 0.85, metalness: 0.0,
      })
    );
    terrain.position.set(cx, 0, cz);
    scene.add(terrain);

    // Lake: water plane at water level; only visible where terrain dips below.
    // PBR water: dielectric with a wet clearcoat sheen.
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshPhysicalMaterial({
        color: 0x2a6d9e, roughness: 0.15, metalness: 0.0,
        clearcoat: 0.35, clearcoatRoughness: 0.25,
        transparent: true, opacity: 0.92,
      })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(cx, cfg.waterLevel, cz);
    scene.add(water);

    // Bridges (checkpoints 1..5) + their collision metadata.
    const bridges = [];
    const bridgeColliders = [];
    cfg.bridgeFractions.forEach((t, i) => {
      const bridge = buildBridge(this.pathLine, t, cfg, this.heightAt);
      bridge.checkpoint.label = `Bridge ${i + 1}`;
      scene.add(bridge.group);
      bridges.push(bridge.checkpoint);
      bridgeColliders.push(bridge.collider);
    });

    // Start + finish gates.
    const start = buildGate(this.pathLine, cfg.startFraction, cfg, 'START', 0x2e7d32);
    const finish = buildGate(this.pathLine, cfg.finishFraction, cfg, 'FINISH', 0xc62828);
    scene.add(start.group, finish.group);

    const treeColliders = buildTrees(scene, this.pathLine, cfg, this.heightAt);
    buildClouds(scene, cfg);

    return {
      terrain,
      water,
      waterLevel: cfg.waterLevel,
      bridges,
      bridgeColliders,
      treeColliders,
      finish: finish.gate,
      start: start.gate,
      heightAt: this.heightAt,
      pathLine: this.pathLine,
      bounds: { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad },
    };
  }
}
