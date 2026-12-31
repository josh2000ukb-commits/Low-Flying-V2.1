import * as THREE from './three.module.js';

// Height and analytic slopes in world metres. Long waves displace the mesh,
// while shorter ripples add detail to the lighting close to the camera.
const waves = `
  uniform float waveTime;
  vec3 waveTerm(vec2 p, vec2 direction, float wavelength, float amplitude, float speed) {
    vec2 d = normalize(direction);
    float k = 6.2831853 / wavelength;
    float phase = dot(p, d) * k - waveTime * speed;
    return vec3(amplitude * sin(phase), amplitude * k * cos(phase) * d);
  }
  vec3 swells(vec2 p) {
    return waveTerm(p, vec2(1.0, 0.36), 110.0, 0.42, 0.65)
         + waveTerm(p, vec2(-0.4, 1.0), 71.0, 0.24, 0.82)
         + waveTerm(p, vec2(0.7, -0.8), 48.0, 0.13, 1.02);
  }`;

export function makeWaveMaterial() {
  const time = { value: 0 };
  const material = new THREE.MeshPhysicalMaterial({
    color: 0x1a6479, roughness: 0.13, metalness: 0,
    clearcoat: 0.65, clearcoatRoughness: 0.12,
    transparent: true, opacity: 0.97,
  });
  const reflection = {
    texture: { value: null },
    matrix: { value: new THREE.Matrix4() },
    ready: { value: 0 },
  };
  material.userData.reflection = reflection;
  material.userData.waveTime = time;
  material.onBeforeCompile = shader => {
    shader.uniforms.waveTime = time;
    shader.uniforms.reflectionTexture = reflection.texture;
    shader.uniforms.reflectionMatrix = reflection.matrix;
    shader.uniforms.reflectionReady = reflection.ready;
    shader.vertexShader = waves + '\n varying vec2 waterXZ;\n uniform mat4 reflectionMatrix;\n varying vec4 reflectionCoord;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      waterXZ = (modelMatrix * vec4(position, 1.0)).xz;
      transformed.z += swells(waterXZ).x;
      reflectionCoord = reflectionMatrix * modelMatrix * vec4(transformed, 1.0);
    `);
    shader.fragmentShader = waves + `
      varying vec2 waterXZ;
      varying vec4 reflectionCoord;
      uniform sampler2D reflectionTexture;
      uniform float reflectionReady;
    ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      vec2 slope = swells(waterXZ).yz;
      float nearDetail = 1.0 - smoothstep(65.0, 240.0, distance(cameraPosition.xz, waterXZ));
      float footprint = max(length(dFdx(waterXZ)), length(dFdy(waterXZ)));
      float fineFilter = 1.0 - smoothstep(0.25, 0.85, footprint);
      slope += (1.0 - smoothstep(180.0, 480.0, distance(cameraPosition.xz, waterXZ))) *
        waveTerm(waterXZ, vec2(0.9, -0.25), 18.0, 0.10, 1.35).yz;
      slope += nearDetail * (
        waveTerm(waterXZ, vec2(1.0, 0.3), 7.4, 0.055, 1.7).yz +
        waveTerm(waterXZ, vec2(0.4, 1.0), 3.1, 0.025, 2.1).yz +
        fineFilter * waveTerm(waterXZ, vec2(-0.8, 0.5), 1.4, 0.009, 2.8).yz
      );
      normal = normalize(mat3(viewMatrix) * vec3(-slope.x, 1.0, -slope.y));
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      // Fresnel reflection grows toward the horizon. The wave normal bends
      // the projected scene image, creating moving bands of reflected scenery.
      vec2 reflectionUV = reflectionCoord.xy / max(reflectionCoord.w, 0.0001);
      float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
      float fresnel = 0.04 + 0.96 * pow(1.0 - facing, 3.0);
      vec3 flatViewNormal = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));
      vec2 distortion = (normal.xy - flatViewNormal.xy) * mix(0.06, 0.24, 1.0 - facing);
      vec2 sampleUV = reflectionUV + distortion;
      float edge = smoothstep(0.0, 0.025, sampleUV.x) *
        smoothstep(0.0, 0.025, sampleUV.y) *
        (1.0 - smoothstep(0.975, 1.0, sampleUV.x)) *
        (1.0 - smoothstep(0.975, 1.0, sampleUV.y));
      vec3 reflectedScene = texture2D(reflectionTexture, clamp(sampleUV, 0.001, 0.999)).rgb;
      float reflectivity = mix(0.38, 0.96, fresnel) * edge * reflectionReady;
      outgoingLight = mix(outgoingLight, reflectedScene * vec3(0.88, 0.97, 1.0), reflectivity);
      outgoingLight += reflectedLight.directSpecular * 0.35;
      #include <opaque_fragment>
    `);
  };
  material.customProgramCacheKey = () => 'alpine-reflective-water-v2';
  return material;
}

export function updateWaveWater(material, dt) {
  material.userData.waveTime.value += dt;
}

// Render a mirrored view of the actual valley into a texture. An oblique
// near plane clips submerged geometry out of the reflection.
export function enableWaterReflections(water) {
  const reflection = water.material.userData.reflection;
  const target = new THREE.WebGLRenderTarget(1024, 576, {
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });
  reflection.texture.value = target.texture;
  const mirror = new THREE.PerspectiveCamera();
  const plane = new THREE.Plane();
  const normal = new THREE.Vector3(0, 1, 0);
  const waterPosition = new THREE.Vector3();
  const cameraPosition = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const look = new THREE.Vector3();
  const up = new THREE.Vector3();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const size = new THREE.Vector2();
  const bias = new THREE.Matrix4().set(
    0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5,
    0, 0, 0.5, 0.5, 0, 0, 0, 1
  );
  let lastUpdate = -Infinity;
  water.onBeforeRender = (renderer, scene, camera) => {
    if (!camera.isPerspectiveCamera || camera === mirror) return;
    const now = performance.now();
    // Keep reflections fluid while limiting the cost of the second scene pass.
    if (now - lastUpdate < 1000 / 30) return;
    lastUpdate = now;
    renderer.getDrawingBufferSize(size);
    const width = Math.min(1280, Math.max(1, Math.round(size.x)));
    const height = Math.max(1, Math.round(width * size.y / Math.max(size.x, 1)));
    if (target.width !== width || target.height !== height) target.setSize(width, height);
    water.getWorldPosition(waterPosition);
    camera.getWorldPosition(cameraPosition);
    if (cameraPosition.y <= waterPosition.y) return;
    mirror.copy(camera, false);
    mirror.position.copy(cameraPosition);
    mirror.position.y = 2 * waterPosition.y - cameraPosition.y;
    camera.getWorldDirection(direction);
    direction.reflect(normal);
    look.copy(mirror.position).add(direction);
    up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(normal);
    mirror.up.copy(up);
    mirror.lookAt(look);
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    reflection.matrix.value.copy(bias)
      .multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);

    plane.setFromNormalAndCoplanarPoint(normal, waterPosition)
      .applyMatrix4(mirror.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = mirror.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + p[8]) / p[0],
      (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    p[2] = clip.x;
    p[6] = clip.y;
    p[10] = clip.z + 1 - 0.001;
    p[14] = clip.w;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();

    const previousTarget = renderer.getRenderTarget();
    const previousXR = renderer.xr.enabled;
    const previousShadowUpdate = renderer.shadowMap.autoUpdate;
    water.visible = false;
    try {
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.state.buffers.depth.setMask(true);
      if (!renderer.autoClear) renderer.clear();
      renderer.render(scene, mirror);
      reflection.ready.value = 1;
    } finally {
      water.visible = true;
      renderer.xr.enabled = previousXR;
      renderer.shadowMap.autoUpdate = previousShadowUpdate;
      renderer.setRenderTarget(previousTarget);
    }
  };
  return () => {
    water.onBeforeRender = () => {};
    reflection.ready.value = 0;
    reflection.texture.value = null;
    target.dispose();
  };
}
