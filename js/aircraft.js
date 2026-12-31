import * as THREE from './three.module.js';

// Cross sections are [z, half-width, half-height, vertical offset].
function loftBody(sections, sides = 20) {
  const vertices = [], indices = [];
  for (const [z, w, h, y] of sections) {
    for (let j = 0; j < sides; j++) {
      const a = j / sides * Math.PI * 2;
      vertices.push(Math.cos(a) * w, y + Math.sin(a) * h, z);
    }
  }
  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j, b = i * sides + (j + 1) % sides;
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return geo;
}

// Tapered, swept airfoil with a rounded leading edge and thin trailing edge.
function wingSurface(sections) {
  const positions = [], indices = [];
  const profile = [[1, 0], [0.82, 0.65], [0.48, 1], [0.12, 0.65],
    [0, 0], [0.18, -0.35], [0.55, -0.45], [0.85, -0.28]];
  for (const [x, lead, chord, y, thick] of sections) {
    for (const [u, v] of profile) positions.push(x, y + v * thick, lead - (1 - u) * chord);
  }
  const n = profile.length;
  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + (j + 1) % n;
      indices.push(a, a + n, b, b, a + n, b + n);
    }
  }
  for (let j = 1; j < n - 1; j++) {
    const k = (sections.length - 1) * n;
    indices.push(k, k + j, k + j + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

export function buildPlaneMesh() {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xd9e2e4, metalness: 0.48, roughness: 0.32, side: THREE.DoubleSide });
  const accent = new THREE.MeshStandardMaterial({ color: 0xe37838, metalness: 0.3, roughness: 0.38, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: 0x25343d, metalness: 0.65, roughness: 0.32, side: THREE.DoubleSide });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x284e60, metalness: 0.58, roughness: 0.12, clearcoat: 1, side: THREE.DoubleSide });
  const metal = new THREE.MeshStandardMaterial({ color: 0x77858b, metalness: 0.85, roughness: 0.28, side: THREE.DoubleSide });
  function add(geometry, material, parent = group) {
    const mesh = new THREE.Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  }
  add(loftBody([
    [-12, .7, .7, 0], [-10.8, 1.15, 1.05, 0], [-7, 1.6, 1.5, 0],
    [-2, 2, 1.75, 0], [3, 1.85, 1.65, .1], [6.5, 1.35, 1.2, .05],
    [9, .85, .75, 0], [11, .12, .12, 0], [11.2, .01, .01, 0],
  ]), paint);
  add(loftBody([[8.7, .91, .81, 0], [9.2, .83, .73, 0], [11.3, .015, .015, 0]]), accent);
  // Raised canopy and its narrow frame.
  add(loftBody([[-1.8, .55, .24, 1.53], [-.5, 1.12, .8, 1.65],
    [1.4, 1.18, 1.14, 1.65], [3.4, .9, .85, 1.45], [4.8, .2, .18, 1.2]]), glass);
  for (const z of [-.4, 2.8]) {
    const hoop = add(new THREE.TorusGeometry(z < 0 ? 1.05 : .95, .055, 6, 24, Math.PI), metal);
    hoop.position.set(0, 1.65, z);
    hoop.scale.y = z < 0 ? .8 : 1;
  }
  for (const side of [-1, 1]) {
    const wing = add(wingSurface([[1.1, 3, 7, -.45, .8], [5, 1.9, 6.4, -.38, .68],
      [11, -.8, 4.4, -.1, .4], [16, -3.3, 2.1, .22, .18]]), paint);
    wing.scale.x = side;
    const tip = add(wingSurface([[14.6, -2.6, 2.8, .12, .23], [16.15, -3.4, 2, .23, .16]]), accent);
    tip.scale.x = side;
    const tail = add(wingSurface([[.6, -6.4, 4.3, .7, .42], [3.3, -7.8, 3, 1, .25],
      [6.3, -9.5, 1.5, 1.2, .12]]), paint);
    tail.scale.x = side;
    // Wing-root intake pods and recessed dark openings.
    const pod = add(loftBody([[-5.5, .45, .5, 0], [-3.5, .95, .9, 0],
      [.8, 1.03, .95, 0], [2.1, .82, .75, 0]]), paint);
    pod.position.set(side * 2.05, -.55, 0);
    const intake = add(new THREE.CircleGeometry(.78, 20), dark);
    intake.position.set(side * 2.05, -.55, 2.11);
    intake.scale.y = .91;
    const rim = add(new THREE.TorusGeometry(.78, .09, 8, 24), metal);
    rim.position.copy(intake.position);
    rim.scale.y = .91;
    // Navigation lights.
    const light = add(new THREE.SphereGeometry(.22, 10, 8),
      new THREE.MeshBasicMaterial({ color: side < 0 ? 0xff4335 : 0x61ffad }));
    light.position.set(side * 16.05, .24, -3.8);
    // Wing identification bands.
    const band = add(wingSurface([[10.1, -.38, 4.7, -.06, .46], [10.65, -.65, 4.55, -.03, .43]]), accent);
    band.scale.x = side;
  }
  // Swept vertical stabilizer, built from the same airfoil sections.
  const fin = add(wingSurface([[0, -5.6, 5.2, 0, .55], [3, -7.4, 3.5, 0, .38],
    [6, -9.4, 1.8, 0, .16]]), accent);
  fin.rotation.z = Math.PI / 2;
  fin.position.y = .8;
  const nozzle = add(new THREE.CylinderGeometry(.78, .95, 1.1, 20, 1, true), metal);
  nozzle.rotation.x = Math.PI / 2;
  nozzle.position.z = -12.1;
  const exhaust = add(new THREE.CircleGeometry(.73, 20), dark);
  exhaust.rotation.y = Math.PI;
  exhaust.position.z = -12.66;
  group.userData.paint = [paint, accent, dark, glass, metal].map(mat => ({ mat, color: mat.color.getHex() }));
  return group;
}
