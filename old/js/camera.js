// Smooth third-person chase camera.
// Follows behind/above the aircraft, looks ahead along the flight direction,
// eases through banks and turns, and widens FOV under afterburner.

import * as THREE from './three.module.js';
import { clamp, lerp, dampFactor } from './core/math.js';

export const CAMERA_CONFIG = {
  distance: 42,        // metres behind the aircraft
  height: 13,          // metres above
  lookAhead: 75,       // metres ahead of the aircraft for the look target
  lookUp: 6,
  posRate: 3.4,        // position smoothing rate
  lookRate: 5.5,       // look-target smoothing rate
  turnOffset: 9,       // lateral drift during turns (metres)
  fovNormal: 60,
  fovAfterburner: 72,
  fovRate: 2.5,
};

export class ChaseCamera {
  constructor(camera, cfg = CAMERA_CONFIG) {
    this.camera = camera;
    this.cfg = cfg;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.smoothTurn = 0; // smoothed steering input for the dynamic offset
    this.inited = false;
  }

  // planePos/planeForward/planeUp: THREE.Vector3s.
  // turnInput: smoothed steering value (-1..1). abActive: afterburner flag.
  update(planePos, planeForward, planeUp, turnInput, abActive, dt) {
    const cfg = this.cfg;

    // Lateral offset that eases in during turns so the camera "leans" with
    // the aircraft while keeping it in view.
    this.smoothTurn = lerp(this.smoothTurn, turnInput, dampFactor(4, dt));

    const right = new THREE.Vector3()
      .crossVectors(planeForward, new THREE.Vector3(0, 1, 0))
      .normalize();
    if (right.lengthSq() < 0.5) right.set(1, 0, 0); // degenerate fallback

    const desired = this.pos.clone(); // scratch; replaced below on first frame
    const target = new THREE.Vector3()
      .copy(planePos)
      .addScaledVector(planeForward, -cfg.distance)
      .add(new THREE.Vector3(0, cfg.height, 0))
      .addScaledVector(right, this.smoothTurn * cfg.turnOffset);

    const lookTarget = new THREE.Vector3()
      .copy(planePos)
      .addScaledVector(planeForward, cfg.lookAhead)
      .add(new THREE.Vector3(0, cfg.lookUp, 0));

    if (!this.inited) {
      this.pos.copy(target);
      this.look.copy(lookTarget);
      this.inited = true;
    } else {
      this.pos.lerp(target, dampFactor(cfg.posRate, dt));
      this.look.lerp(lookTarget, dampFactor(cfg.lookRate, dt));
    }

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);

    // FOV widens under afterburner for a sense of speed.
    const targetFov = abActive ? cfg.fovAfterburner : cfg.fovNormal;
    const newFov = lerp(this.camera.fov, targetFov, dampFactor(cfg.fovRate, dt));
    if (Math.abs(newFov - this.camera.fov) > 0.01) {
      this.camera.fov = newFov;
      this.camera.updateProjectionMatrix();
    }
  }
}
