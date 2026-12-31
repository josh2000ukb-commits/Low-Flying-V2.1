import * as THREE from './three.module.js';

export const SUN_DIRECTION = new THREE.Vector3(0.88, 0.24, 0.40).normalize();
export const HORIZON_COLOR = 0xe7c6a6;

export function makeSky(scene) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      zenith: { value: new THREE.Color(0x477da8) },
      horizon: { value: new THREE.Color(HORIZON_COLOR) },
      sunDirection: { value: SUN_DIRECTION },
    },
    vertexShader: `
      varying vec3 direction;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        direction = world.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      uniform vec3 zenith;
      uniform vec3 horizon;
      uniform vec3 sunDirection;
      varying vec3 direction;
      void main() {
        vec3 d = normalize(direction);
        float mu = clamp(dot(d, sunDirection), -1.0, 1.0);
        float airMass = 1.0 / max(d.y + 0.12, 0.12);
        float rayleigh = 0.75 * (1.0 + mu * mu);
        float g = 0.76;
        float mie = (1.0 - g * g) /
          pow(max(1.0 + g * g - 2.0 * g * mu, 0.01), 1.5);
        float elevation = smoothstep(-0.04, 0.78, d.y);
        vec3 col = mix(horizon, zenith, elevation);
        vec3 extinction = exp(-vec3(0.045, 0.085, 0.16) * airMass);
        col *= mix(vec3(1.0), extinction, 0.55);
        col += vec3(0.18, 0.30, 0.48) * rayleigh * elevation * 0.16;
        col += vec3(1.0, 0.53, 0.20) * mie * 0.055;
        float disk = smoothstep(0.99965, 0.99985, mu);
        col += vec3(1.0, 0.68, 0.33) * disk * 4.0;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3200, 32, 16), material);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);
  return sky;
}

// Periodic, procedural water normals. No external textures are needed.
export function makeWaterNormals() {
  const size = 128, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2;
    const dx = .13 * Math.cos(5 * u + 2 * v) + .07 * Math.cos(11 * u - 4 * v) + .04 * Math.cos(19 * u + 9 * v);
    const dy = .06 * Math.cos(5 * u + 2 * v) - .05 * Math.cos(11 * u - 4 * v) + .04 * Math.cos(19 * u + 9 * v);
    const n = new THREE.Vector3(-dx, -dy, 1).normalize(), i = (y * size + x) * 4;
    data[i] = (n.x * .5 + .5) * 255;
    data[i + 1] = (n.y * .5 + .5) * 255;
    data[i + 2] = (n.z * .5 + .5) * 255;
    data[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(48, 48);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipMapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
