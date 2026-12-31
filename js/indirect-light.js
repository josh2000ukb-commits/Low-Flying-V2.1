import * as THREE from './three.module.js';
import { SUN_DIRECTION } from './atmosphere.js';

// Bake terrain-dependent sky visibility and reflected ground colour into a
// world-space probe texture. The shader blends probes with height above ground.
export function addIndirectLighting(scene, map) {
  const n = 64, data = new Uint8Array(n * n * 4);
  const bounds = map.bounds;
  const x0 = bounds.minX, z0 = bounds.minZ;
  const sx = bounds.maxX - x0, sz = bounds.maxZ - z0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) / n * sx, z = z0 + (j + 0.5) / n * sz;
    const h = map.heightAt(x, z);
    let obstruction = 0, sunBlocked = 0;
    for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const rise = map.heightAt(x + dx * 65, z + dz * 65) - h;
      obstruction += Math.max(0, Math.min(1, rise / 90));
    }
    for (const distance of [60, 140, 280, 500]) {
      const terrain = map.heightAt(x + SUN_DIRECTION.x * distance, z + SUN_DIRECTION.z * distance);
      if (terrain > h + 12 + SUN_DIRECTION.y * distance) sunBlocked = 1;
    }
    const sky = 1 - obstruction * 0.13;
    const ground = h < map.waterLevel ? [0.12, 0.32, 0.39]
      : h > 240 ? [0.65, 0.69, 0.72]
      : h > 130 ? [0.40, 0.34, 0.28] : [0.24, 0.38, 0.20];
    const k = (j * n + i) * 4;
    for (let c = 0; c < 3; c++) {
      const warm = [0.22, 0.13, 0.065][c] * (1 - sunBlocked);
      data[k + c] = Math.min(255, Math.round(255 * (ground[c] * sky * 0.7 + warm)));
    }
    data[k + 3] = Math.round(255 * Math.max(0, Math.min(1, (h + 20) / 520)));
  }
  const probes = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  probes.magFilter = probes.minFilter = THREE.LinearFilter;
  probes.needsUpdate = true;
  const region = new THREE.Vector4(x0, z0, 1 / sx, 1 / sz);
  const seen = new Set();
  scene.traverse(object => {
    if (!object.isMesh || !object.material || Array.isArray(object.material)) return;
    const material = object.material;
    if (!material.isMeshStandardMaterial || material.transparent || seen.has(material)) return;
    seen.add(material);
    const previousCompile = material.onBeforeCompile;
    const previousKey = material.customProgramCacheKey.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      previousCompile.call(material, shader, renderer);
      shader.uniforms.indirectProbes = { value: probes };
      shader.uniforms.probeRegion = { value: region };
      shader.vertexShader = 'varying vec3 probeWorld;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
        vec4 probePosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          probePosition = instanceMatrix * probePosition;
        #endif
        probeWorld = (modelMatrix * probePosition).xyz;
        #include <project_vertex>
      `);
      shader.fragmentShader = `
        varying vec3 probeWorld;
        uniform sampler2D indirectProbes;
        uniform vec4 probeRegion;
      ` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec2 probeUV = clamp((probeWorld.xz - probeRegion.xy) * probeRegion.zw, 0.0, 1.0);
        vec4 probe = texture2D(indirectProbes, probeUV);
        float groundHeight = probe.a * 520.0 - 20.0;
        float nearGround = exp(-max(probeWorld.y - groundHeight, 0.0) / 180.0);
        vec3 worldNormal = inverseTransformDirection(normal, viewMatrix);
        float bounce = mix(0.45, 1.0, nearGround) * (0.7 - 0.3 * worldNormal.y);
        outgoingLight += diffuseColor.rgb * probe.rgb * bounce;
        #include <opaque_fragment>
      `);
    };
    material.customProgramCacheKey = () => previousKey() + '-terrain-gi-v1';
    material.needsUpdate = true;
  });
  return probes;
}
