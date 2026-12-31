// Aeroplane: visual model + flight physics.
//
// The model is a forgiving "realistic-lite" simulator:
//  - engine thrust depends on throttle (and afterburner),
//  - lift scales with airspeed^2 and collapses near the stall speed,
//  - gravity always acts, so climbing trades speed for altitude and
//    descending trades altitude for speed (energy management),
//  - quadratic drag limits top speed and gives realistic deceleration,
//  - turning requires banking: yaw rate comes from the coordinated-turn
//    relation (g * tan(bank) / airspeed), not from a direct heading change,
//  - control authority scales with airspeed, so low speed feels sluggish,
//  - a gentle trim assist and stall nose-drop keep it playable.
// Convention: the aircraft's nose points along its local +Z axis.

import * as THREE from './three.module.js';
import { clamp, lerp, dampFactor } from './core/math.js';

export const FLIGHT_CONFIG = {
  gravity: 9.81,          // m/s^2
  thrustIdle: 1.6,        // m/s^2 at zero throttle
  thrustMax: 24,          // extra m/s^2 at full throttle
  afterburnerThrust: 16,  // extra m/s^2 while afterburner active
  dragK: 0.0045,          // quadratic drag coefficient (accel = k*v^2); tuned so
                          // ~35% throttle cruises at the lift=weight trim speed
  liftK: 0.0100,          // lift coefficient base (accel = liftK*v^2*liftFactor*aoaCoef)
  stallSpeed: 32,         // m/s — lift collapses below this
  trimSpeed: 44,          // airspeed where lift ~= weight in trimmed flight
  aoaZeroLift: 0.5,       // lift coefficient at zero flow misalignment
  aoaSlope: 2.0,          // lift-coef slope per rad of misalignment up to stall
  aoaStall: 0.35,         // rad (~20°) misalignment where lift peaks
  aoaPostStallDecay: 0.9, // lift-coef decay per rad past stall
  liftCapG: 1.1,          // lift never exceeds this multiple of weight (self-limiting climbs)
  pitchDamp: 0.35,        // pitch-rate damping (kills phugoid oscillation)
  weathervaneRate: 0.12,  // rad/s nose-follows-airflow rate when hands off
  hardMaxSpeed: 160,      // safety clamp (m/s)
  maxPitchRate: 0.9,      // rad/s elevator authority at full speed
  maxBank: 0.7,           // rad (~40°) aileron bank command
  bankRate: 2.5,          // rad/s roll response
  weathervaneCap: 0.5,    // rad/s cap on the weathercock term
  throttleRate: 0.6,      // throttle units per second while holding W/S
  sinkSpeed: 3.5,         // m/s sinking descent after water impact
  sinkDepth: 16,          // metres below water surface before "gone"
  afterburnerDuration: 5.0, // seconds (unchanged)
  afterburnerCooldown: 12.0, // seconds to recharge (unchanged)
};

// ---------------------------------------------------------------------------
// Visual model — a stylised aeroplane facing +Z. (Unchanged geometry.)
// ---------------------------------------------------------------------------
export function buildPlaneMesh() {
  const group = new THREE.Group();

  // PBR aircraft: painted aluminium airframe (metalness), lacquered accents,
  // glass canopy with clearcoat.
  const white = new THREE.MeshStandardMaterial({ color: 0xe8ecef, roughness: 0.35, metalness: 0.25 });
  const red = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.4, metalness: 0.2 });
  const dark = new THREE.MeshPhysicalMaterial({ color: 0x222831, roughness: 0.15, metalness: 0.0, clearcoat: 0.8 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 1.6, 16, 12), white);
  body.rotation.x = Math.PI / 2; // cylinder axis -> Z
  group.add(body);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(2.2, 5, 12), red);
  nose.rotation.x = Math.PI / 2;
  nose.position.z = 10.5;
  group.add(nose);
  const tailCone = new THREE.Mesh(new THREE.ConeGeometry(1.6, 4, 12), white);
  tailCone.rotation.x = -Math.PI / 2;
  tailCone.position.z = -10;
  group.add(tailCone);

  const wingGeo = new THREE.BoxGeometry(15, 0.7, 4.5);
  const wingL = new THREE.Mesh(wingGeo, red);
  wingL.position.set(-8.5, -0.5, -1);
  wingL.rotation.y = 0.35;
  group.add(wingL);
  const wingR = new THREE.Mesh(wingGeo, red);
  wingR.position.set(8.5, -0.5, -1);
  wingR.rotation.y = -0.35;
  group.add(wingR);

  const hStabGeo = new THREE.BoxGeometry(7, 0.5, 2.5);
  const hStabL = new THREE.Mesh(hStabGeo, white);
  hStabL.position.set(-4.2, 1.2, -8.5);
  group.add(hStabL);
  const hStabR = new THREE.Mesh(hStabGeo, white);
  hStabR.position.set(4.2, 1.2, -8.5);
  group.add(hStabR);

  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.6, 5, 3), red);
  fin.position.set(0, 4, -9);
  group.add(fin);

  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.6, 10, 8), dark);
  canopy.scale.set(1, 0.7, 1.6);
  canopy.position.set(0, 1.8, 4);
  group.add(canopy);

  // Remember the airframe paints so debug mode can recolour the whole
  // aircraft (green) and restore it without rebuilding geometry.
  group.userData.paint = [
    { mat: white, color: 0xe8ecef },
    { mat: red, color: 0xc0392b },
    { mat: dark, color: 0x222831 },
  ];

  return group;
}

// Debug paint: recolour the aircraft green while debug mode is on, and
// restore the original paints when it is off.
export function setPlaneDebugPaint(group, on) {
  const paint = group.userData.paint;
  if (!paint) return;
  for (const entry of paint) {
    entry.mat.color.setHex(on ? 0x2ecc40 : entry.color);
  }
}

// ---------------------------------------------------------------------------
// FlightSim
// ---------------------------------------------------------------------------
export class FlightSim {
  constructor(cfg = FLIGHT_CONFIG) {
    this.cfg = cfg;
    this.reset(new THREE.Vector3(), new THREE.Quaternion());
  }

  reset(position, quaternion) {
    this.position = position.clone();
    this.quaternion = quaternion.clone();
    // Start with a cruise-speed velocity along the nose.
    this.velocity = new THREE.Vector3(0, 0, 45).applyQuaternion(quaternion);
    this.throttle = 0.3; // cruise: settles at the trim airspeed hands-off
    this.bank = 0;            // commanded bank angle (rad)
    this.sinking = false;
    this.abActive = false;
    this.abTimer = 0;
    this.abCooldown = 0;
  }

  get airspeed() { return this.velocity.length(); }

  // Lift factor: 1 at/above (stallSpeed * 2.5)-ish, collapses below stallSpeed.
  liftFactor(v) {
    return clamp((v / this.cfg.stallSpeed - 0.6) / 0.4, 0, 1);
  }

  // Lift acceleration for airspeed v and angle of attack alpha (rad, positive
  // when the nose is above the airflow). The aoa factor ramps lift from the
  // zero-lift offset up to 1.35x, so dives lose lift and climbs sustain it —
  // the wing behaves like a real wing.
  liftAccel(v, alpha) {
    const cfg = this.cfg;
    // Wing lift curve: rises from the zero-lift offset (camber), peaks at
    // stall AoA (~20°), then collapses past stall — like a real wing.
    const peak = cfg.aoaZeroLift + cfg.aoaSlope * cfg.aoaStall; // lift at stall misalignment
    let coef = clamp(cfg.aoaZeroLift + cfg.aoaSlope * alpha, 0, peak);
    if (alpha > cfg.aoaStall) {
      coef = Math.max(0.25, peak - (alpha - cfg.aoaStall) * cfg.aoaPostStallDecay);
    }
    // Capped at liftCapG * weight so climbs stay self-limiting.
    return Math.min(cfg.liftK * v * v * this.liftFactor(v) * coef, cfg.gravity * cfg.liftCapG);
  }

  // Engine acceleration (m/s^2) for current throttle/afterburner state.
  thrustAccel() {
    const cfg = this.cfg;
    let a = cfg.thrustIdle + this.throttle * cfg.thrustMax;
    if (this.abActive) a += cfg.afterburnerThrust;
    return a;
  }

  // 0..1 power level for the exhaust glow / HUD.
  get thrustPower() {
    return clamp((this.thrustAccel() - this.cfg.thrustIdle) /
      (this.cfg.thrustMax + this.cfg.afterburnerThrust), 0, 1);
  }

  get stalled() { return this.airspeed < this.cfg.stallSpeed + 3 && !this.sinking; }

  // input: { throttleDelta: -1..1, pitch: -1..1, yaw: -1..1, afterburner: bool }
  update(dt, input) {
    const cfg = this.cfg;

    // --- Afterburner state machine (unchanged timings) ---------------------
    if (input.afterburner && !this.abActive && this.abCooldown <= 0) {
      this.abActive = true;
      this.abTimer = cfg.afterburnerDuration;
    }
    if (this.abActive) {
      this.abTimer -= dt;
      if (this.abTimer <= 0) {
        this.abActive = false;
        this.abTimer = 0;
        this.abCooldown = cfg.afterburnerCooldown;
      }
    } else if (this.abCooldown > 0) {
      this.abCooldown = Math.max(0, this.abCooldown - dt);
    }

    // --- Sinking (water impact) --------------------------------------------
    if (this.sinking) {
      // No thrust, no lift: the aircraft just sinks and bleeds momentum.
      this.velocity.multiplyScalar(Math.pow(0.85, dt * 4));
      this.velocity.y = -cfg.sinkSpeed;
      this.position.addScaledVector(this.velocity, dt);
      // Level the wings out slowly for looks.
      this.bank = lerp(this.bank, 0, dampFactor(1.5, dt));
      return new THREE.Vector3(0, 0, 1).applyQuaternion(this.quaternion);
    }

    // --- Throttle -----------------------------------------------------------
    this.throttle = clamp(this.throttle + input.throttleDelta * cfg.throttleRate * dt, 0, 1);

    const v = this.airspeed;
    const authority = clamp(v / 60, 0.12, 1); // control authority scales with speed

    // --- Attitude: pitch (elevator) ----------------------------------------
    // Nose-up is positive input; rotating about local +X sends +Z toward -Y,
    // so a nose-up command is a negative angle about +X.
    // Frame vectors for this step (also used for angle-of-attack lift).
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.quaternion);
    const velDir = this.velocity.clone().normalize();
    // Flow misalignment (angle-of-attack proxy): how far the nose is from
    // the airflow direction. Positive = nose above the airflow = lift.
    const elevNose = Math.asin(clamp(forward.y, -1, 1));
    const elevVel = Math.asin(clamp(velDir.y, -1, 1));
    const misalign = clamp(elevNose - elevVel, -1.4, 1.4);
    // Lift depends on airspeed AND flow misalignment (real-wing behaviour),
    // capped so climbs remain self-limiting.
    const lift = this.liftAccel(v, misalign);

    let pitchRate = input.pitch * cfg.maxPitchRate * authority;
    // Weathercock stability: hands-off, the nose eases toward the airflow
    // direction (like a real tailfin weathervane). This keeps trimmed flight
    // stable instead of zoom-climbing or diving; the pilot's elevator
    // overrides it freely.
    if (Math.abs(input.pitch) < 0.05) {
      // Nose eases toward the airflow: pitch up when the airflow is above
      // the nose (misalign negative), and vice versa.
      pitchRate += clamp(cfg.weathervaneRate * (elevVel - elevNose),
        -cfg.weathervaneCap, cfg.weathervaneCap);
    }
    // Pitch-rate damping: removes phugoid-style oscillation.
    pitchRate -= cfg.pitchDamp * (this._pitchOmega ?? 0);
    // Stall recovery: below stall speed the nose drops automatically
    // (stronger than weathercock, weaker than full elevator authority).
    if (v < cfg.stallSpeed * 0.9) {
      pitchRate -= Math.min(cfg.stallSpeed * 0.9 - v, 12) * 0.03;
    }
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0), -pitchRate * dt
    );
    this.quaternion.multiply(pitchQ);
    this._pitchOmega = pitchRate; // remembered for the damping term

    // --- Attitude: bank (ailerons) ------------------------------------------
    // Steering commands a bank angle (positive = right bank); roll converges
    // to it and back to level when steering is released (roll stability).
    // Positive bank = right wing down = rotation about the nose axis by -angle.
    const targetBank = input.yaw * cfg.maxBank;
    this.bank = lerp(this.bank, targetBank, dampFactor(cfg.bankRate * authority + 0.4, dt));
    const bankQ = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 0, 1), -(this.bank - (this._appliedBank ?? 0))
    );
    this.quaternion.multiply(bankQ);
    this.quaternion.normalize();
    this._appliedBank = this.bank;

    // --- Attitude: yaw from coordinated turn --------------------------------
    // Turning happens *because* of the bank: yawRate = g * tan(bank) / v.
    const yawRate = cfg.gravity * Math.tan(this.bank) / Math.max(v, 20);
    const yawQ = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0), yawRate * dt
    );
    this.quaternion.premultiply(yawQ); // world-frame rotation
    this.quaternion.normalize();

    // --- Forces --------------------------------------------------------------
    const thrust = this.thrustAccel();
    const dragAccel = cfg.dragK * v * v; // quadratic air resistance

    // Lift acts PERPENDICULAR to the velocity (not along the aircraft's up
    // axis): the component of up orthogonal to velDir. This makes lift do no
    // work on the aircraft — it rotates the flight path instead, exactly as
    // real lift does — so speed follows thrust/drag/energy, not lift.
    const liftDir = up.clone().addScaledVector(velDir, -up.dot(velDir));
    if (liftDir.lengthSq() < 1e-6) liftDir.copy(up);
    else liftDir.normalize();

    this.velocity.addScaledVector(forward, thrust * dt);
    this.velocity.addScaledVector(liftDir, lift * dt);
    this.velocity.y -= cfg.gravity * dt;
    this.velocity.addScaledVector(velDir, -dragAccel * dt);

    // Trimmed-flight tendency: hands-off (no pitch input), vertical speed
    // eases toward zero so the aircraft settles at level flight instead of
    // drifting in climb/sink. Player elevator input overrides freely.
    if (Math.abs(input.pitch) < 0.05) {
      this.velocity.y *= Math.exp(-0.4 * dt);
    }

    // Momentum/inertia: position integrates the velocity vector.
    if (this.velocity.length() > cfg.hardMaxSpeed) {
      this.velocity.setLength(cfg.hardMaxSpeed);
    }
    this.position.addScaledVector(this.velocity, dt);

    return forward;
  }

  // Water impact: switch to sinking mode.
  enterWater() {
    this.sinking = true;
    this.throttle = 0;
    this.abActive = false;
  }

  // Convenience getters for the HUD.
  get speedKmh() { return this.airspeed * 3.6; }
  get afterburnerState() {
    if (this.abActive) return 'active';
    if (this.abCooldown > 0) return 'charging';
    return 'ready';
  }
}
