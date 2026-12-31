import * as THREE from './three.module.js';

// Camera reprojection uses the scene depth to estimate screen-space motion.
export class FlightPostProcessing {
  constructor(renderer) {
    this.renderer = renderer;
    const hdr = renderer.extensions.has('EXT_color_buffer_float');
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
    });
    this.target.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.previous = new THREE.Matrix4();
    this.current = new THREE.Matrix4();
    this.valid = false;
    this.size = new THREE.Vector2();
    this.uniforms = {
      sceneColor: { value: this.target.texture },
      sceneDepth: { value: this.target.depthTexture },
      inverseVP: { value: new THREE.Matrix4() },
      previousVP: { value: this.previous },
      blur: { value: 0 },
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, depthTest: false, depthWrite: false,
      vertexShader: `
        varying vec2 uvScreen;
        void main() {
          uvScreen = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D sceneColor;
        uniform sampler2D sceneDepth;
        uniform mat4 inverseVP;
        uniform mat4 previousVP;
        uniform float blur;
        varying vec2 uvScreen;
        void main() {
          float depth = texture2D(sceneDepth, uvScreen).x;
          vec4 world = inverseVP * vec4(uvScreen * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
          world /= world.w;
          vec4 oldClip = previousVP * world;
          vec2 oldUV = oldClip.xy / max(oldClip.w, 0.0001) * 0.5 + 0.5;
          vec2 velocity = (uvScreen - oldUV) * blur;
          float speed = length(velocity);
          velocity *= min(1.0, 0.025 / max(speed, 0.00001));
          if (oldClip.w <= 0.0) velocity = vec2(0.0);
          vec3 color = vec3(0.0);
          float weight = 0.0;
          for (int i = 0; i < 9; i++) {
            float t = float(i) / 8.0 - 0.5;
            vec2 uv = clamp(uvScreen + velocity * t, 0.001, 0.999);
            float w = 1.0 - abs(t) * 0.8;
            // Reject samples across strong depth discontinuities.
            float sampleDepth = texture2D(sceneDepth, uv).x;
            w *= 1.0 - smoothstep(0.00015, 0.0015, abs(sampleDepth - depth));
            color += texture2D(sceneColor, uv).rgb * w;
            weight += w;
          }
          color /= max(weight, 0.001);
          // Warm highlights, cool shadows and a gentle contrast curve.
          float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
          color *= mix(vec3(0.94, 0.99, 1.06), vec3(1.06, 1.01, 0.94),
            smoothstep(0.08, 1.3, luma));
          color = mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 1.08);
          color = max(color, vec3(0.0));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.screen = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    this.screen.add(quad);
    this.screenCamera = new THREE.Camera();
  }

  render(scene, camera, moving) {
    const renderer = this.renderer;
    renderer.getDrawingBufferSize(this.size);
    if (this.target.width !== this.size.x || this.target.height !== this.size.y) {
      this.target.setSize(this.size.x, this.size.y);
      this.valid = false;
    }
    camera.updateMatrixWorld();
    this.current.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.uniforms.inverseVP.value.copy(this.current).invert();
    const delta = this.valid ? Math.max(...this.current.elements.map((v, i) =>
      Math.abs(v - this.previous.elements[i]))) : Infinity;
    this.uniforms.blur.value = moving && this.valid && delta < 1 ? 0.65 : 0;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.screen, this.screenCamera);
    this.previous.copy(this.current);
    this.valid = moving;
  }
}
