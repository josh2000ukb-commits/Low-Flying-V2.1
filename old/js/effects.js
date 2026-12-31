// Visual effects: explosion particles (fire + smoke + flash), water splash
// particles, and the engine/afterburner exhaust glow.

import * as THREE from './three.module.js';

const FIRE_COLORS = [0xffd27a, 0xff8a3d, 0xff5722, 0xffe0b2];
const SMOKE_COLOR = 0x4a4a4a;
const SPLASH_COLOR = 0x9fd8ff;

export class ParticleEffects {
  constructor(scene) {
    this.scene = scene;
    this.items = []; // { mesh, vel, life, maxLife, kind }
  }

  _addParticle(pos, vel, color, size, life, kind, additive) {
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 1,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: true,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 8, 6), mat);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.items.push({ mesh, vel, life, maxLife: life, kind });
  }

  // Aircraft explosion: fire burst, smoke plume, quick flash.
  spawnExplosion(pos) {
    const p = new THREE.Vector3(pos.x, pos.y, pos.z);
    // Flash.
    this._addParticle(p, new THREE.Vector3(), 0xfff3d0, 10, 0.25, 'flash', true);
    // Fire particles: outward burst with gravity.
    for (let i = 0; i < 34; i++) {
      const dir = new THREE.Vector3(
        Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5
      ).normalize().multiplyScalar(8 + Math.random() * 22);
      this._addParticle(
        p, dir,
        FIRE_COLORS[i % FIRE_COLORS.length],
        1.2 + Math.random() * 2.2,
        0.5 + Math.random() * 0.7, 'fire', true
      );
    }
    // Smoke: slower, rising, growing.
    for (let i = 0; i < 14; i++) {
      const dir = new THREE.Vector3(
        (Math.random() - 0.5) * 6, 4 + Math.random() * 6, (Math.random() - 0.5) * 6
      );
      this._addParticle(
        p, dir, SMOKE_COLOR,
        3 + Math.random() * 3,
        1.6 + Math.random() * 1.2, 'smoke', false
      );
    }
  }

  // Water entry splash: fan of droplets thrown up and out.
  spawnSplash(pos) {
    const p = new THREE.Vector3(pos.x, pos.y, pos.z);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 6 + Math.random() * 14;
      const dir = new THREE.Vector3(
        Math.cos(a) * speed * 0.6,
        6 + Math.random() * 10,
        Math.sin(a) * speed * 0.6
      );
      this._addParticle(
        p, dir, SPLASH_COLOR,
        0.8 + Math.random() * 1.4,
        0.7 + Math.random() * 0.6, 'splash', false
      );
    }
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      if (it.life <= 0) {
        this.scene.remove(it.mesh);
        it.mesh.geometry.dispose();
        it.mesh.material.dispose();
        this.items.splice(i, 1);
        continue;
      }
      const f = it.life / it.maxLife; // 1 -> 0
      it.mesh.position.addScaledVector(it.vel, dt);
      if (it.kind === 'fire') {
        it.vel.y -= 9.8 * dt * 0.4;
        it.mesh.material.opacity = f;
        it.mesh.scale.setScalar(0.6 + f * 0.8);
      } else if (it.kind === 'smoke') {
        it.vel.multiplyScalar(Math.pow(0.6, dt));
        it.mesh.material.opacity = 0.5 * f;
        it.mesh.scale.setScalar(1 + (1 - f) * 1.6);
      } else if (it.kind === 'splash') {
        it.vel.y -= 9.8 * dt;
        it.mesh.material.opacity = f;
      } else { // flash
        it.mesh.scale.setScalar(1 + (1 - f) * 3);
        it.mesh.material.opacity = f;
      }
    }
  }

  clear() {
    for (const it of this.items) {
      this.scene.remove(it.mesh);
      it.mesh.geometry.dispose();
      it.mesh.material.dispose();
    }
    this.items.length = 0;
  }
}

// Engine exhaust glow attached to the aircraft tail. `setPower(0..1)`
// scales brightness/size; afterburner pushes it to the top of the range.
export function buildEngineGlow() {
  const mat = new THREE.MeshBasicMaterial({
    color: 0xff7a1c, transparent: true, opacity: 0.0,
    blending: THREE.AdditiveBlending, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(1.6, 6, 10), mat);
  mesh.rotation.x = Math.PI / 2; // point backwards along -Z
  mesh.position.set(0, 0, -11.5);
  const glow = {
    mesh,
    setPower(p) {
      const t = Math.max(0, Math.min(1, p));
      mat.opacity = 0.08 + t * 0.75;
      mat.color.setHSL(0.06 - t * 0.03, 1, 0.5 + t * 0.2);
      mesh.scale.set(0.6 + t * 1.6, 0.6 + t * 1.6, 0.5 + t * 1.8);
    },
  };
  return glow;
}
