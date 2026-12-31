import * as THREE from './three.module.js';
import { mulberry32 } from './core/math.js';
import { SUN_DIRECTION } from './atmosphere.js';

// Ray-marched, bounded cloud volumes. Each box contains a noisy ellipsoid.
const vertexShader = `
  varying vec3 localPosition;
  varying vec3 worldPosition;
  void main() {
    localPosition = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    worldPosition = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const fragmentShader = `
  uniform vec3 cameraLocal;
  uniform vec3 sunLocal;
  uniform vec3 sunDirection;
  uniform float cloudTime;
  uniform float seed;
  varying vec3 localPosition;
  varying vec3 worldPosition;

  float hash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float density(vec3 p) {
    float shape = 1.0 - dot(p, p);
    if (shape <= 0.0) return 0.0;
    vec3 q = p * vec3(3.5, 2.8, 3.5) + vec3(seed + cloudTime * 0.012, 0.0, seed * 0.31);
    float n = noise3(q) * 0.60 + noise3(q * 2.03 + 9.1) * 0.28
      + noise3(q * 4.11 + 17.3) * 0.12;
    // Broad, soft falloff gives the low banks a mist-like appearance.
    return smoothstep(0.0, 0.85, shape - (1.0 - n) * 0.45) * 0.38;
  }
  void main() {
    vec3 ray = normalize(localPosition - cameraLocal);
    vec3 invRay = 1.0 / (ray + vec3(0.0000001));
    vec3 t0 = (-vec3(1.0) - cameraLocal) * invRay;
    vec3 t1 = ( vec3(1.0) - cameraLocal) * invRay;
    vec3 nearT = min(t0, t1), farT = max(t0, t1);
    float enter = max(max(nearT.x, nearT.y), nearT.z);
    float exitT = min(min(farT.x, farT.y), farT.z);
    enter = max(enter, 0.0);
    if (exitT <= enter) discard;
    float stepSize = (exitT - enter) / 32.0;
    vec3 p = cameraLocal + ray * (enter + stepSize * 0.5);
    vec3 sum = vec3(0.0);
    float alpha = 0.0;
    float forward = pow(max(dot(normalize(worldPosition - cameraPosition), sunDirection), 0.0), 8.0);
    for (int i = 0; i < 32; i++) {
      float d = density(p);
      if (d > 0.005) {
        float shade = exp(-2.4 * density(p + sunLocal * 0.18)
                            -1.3 * density(p + sunLocal * 0.38));
        vec3 light = mix(vec3(0.29, 0.34, 0.42), vec3(1.0, 0.76, 0.49), shade);
        light += vec3(1.0, 0.72, 0.42) * forward * shade * 0.35;
        float a = 1.0 - exp(-d * stepSize * 1.35);
        sum += (1.0 - alpha) * a * light;
        alpha += (1.0 - alpha) * a;
        if (alpha > 0.985) break;
      }
      p += ray * stepSize;
    }
    float haze = 1.0 - smoothstep(1100.0, 2600.0, distance(worldPosition, cameraPosition));
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(sum / max(alpha, 0.001), alpha * mix(0.25, 1.0, haze));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function buildVolumetricClouds(scene, cfg) {
  const rng = mulberry32(cfg.seed + 777);
  const time = { value: 0 };
  const geometry = new THREE.BoxGeometry(2, 2, 2);
  const inverse = new THREE.Matrix4();
  const cameraWorld = new THREE.Vector3();
  const xs = cfg.waypoints.map(p => p[0]), zs = cfg.waypoints.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minZ = Math.min(...zs), maxZ = Math.max(...zs);
  for (let i = 0; i < cfg.cloudCount; i++) {
    const uniforms = {
      cameraLocal: { value: new THREE.Vector3() },
      sunLocal: { value: new THREE.Vector3() },
      sunDirection: { value: SUN_DIRECTION },
      cloudTime: time, seed: { value: rng() * 100 },
    };
    const material = new THREE.ShaderMaterial({
      uniforms, vertexShader, fragmentShader, transparent: true,
      side: THREE.BackSide, depthWrite: false,
    });
    const cloud = new THREE.Mesh(geometry, material);
    if (i < Math.ceil(cfg.cloudCount * 0.8) && cfg.waypoints.length > 1) {
      // Frequent banks cross the flight path at roughly aircraft altitude.
      const t = (i + 0.5) / Math.ceil(cfg.cloudCount * 0.8) * (cfg.waypoints.length - 1);
      const k = Math.min(Math.floor(t), cfg.waypoints.length - 2), f = t - k;
      const a = cfg.waypoints[k], b = cfg.waypoints[k + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const length = Math.hypot(dx, dz) || 1;
      const offset = i % 3 === 0 ? (rng() - 0.5) * 20 : (rng() - 0.5) * 105;
      cloud.position.set(a[0] + dx * f - dz / length * offset,
        Math.max(cfg.waterLevel + 35, cfg.deckY + 8 + rng() * 30),
        a[1] + dz * f + dx / length * offset);
      cloud.scale.set(48 + rng() * 42, 17 + rng() * 17, 42 + rng() * 42);
    } else {
      cloud.position.set(minX - 250 + rng() * (maxX - minX + 500),
        140 + rng() * 100, minZ - 420 + rng() * (maxZ - minZ + 840));
      cloud.scale.set(75 + rng() * 95, 22 + rng() * 32, 65 + rng() * 85);
    }
    cloud.onBeforeRender = (renderer, scene, camera) => {
      inverse.copy(cloud.matrixWorld).invert();
      camera.getWorldPosition(cameraWorld);
      uniforms.cameraLocal.value.copy(cameraWorld).applyMatrix4(inverse);
      uniforms.sunLocal.value.copy(SUN_DIRECTION).transformDirection(inverse);
      material.uniformsNeedUpdate = true;
    };
    scene.add(cloud);
  }
  return dt => { time.value += dt; };
}
