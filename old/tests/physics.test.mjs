// Flight-physics tests (Node, headless).
// Run: node tests/physics.test.mjs

import assert from 'node:assert';
import * as THREE from '../js/three.module.js';
import { FlightSim, FLIGHT_CONFIG } from '../js/plane.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; }
}

const cfg = FLIGHT_CONFIG;

function newSim() {
  // FlightSim's constructor takes only an optional config; pose is set via reset().
  const sim = new FlightSim();
  sim.reset(new THREE.Vector3(0, 100, 0), new THREE.Quaternion()); // nose along +Z, level
  return sim;
}

function run(sim, input, seconds) {
  const dt = 1 / 60;
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) sim.update(dt, input);
}

const IDLE = { throttleDelta: 0, pitch: 0, yaw: 0, afterburner: false };

console.log('thrust & drag');
test('full throttle accelerates toward the thrust/drag equilibrium', () => {
  const sim = newSim();
  sim.throttle = 1;
  const v0 = sim.airspeed;
  run(sim, { ...IDLE, throttleDelta: 0 }, 12);
  assert.ok(sim.airspeed > v0 + 10, 'speed should build');
  const vEq = Math.sqrt((cfg.thrustIdle + cfg.thrustMax) / cfg.dragK);
  assert.ok(sim.airspeed <= vEq + 1, 'must not exceed equilibrium');
  assert.ok(sim.position.y > 60, 'full-throttle level flight must not dive into the ground');
});
test('cutting throttle decelerates (drag)', () => {
  const sim = newSim();
  sim.throttle = 1;
  run(sim, IDLE, 12); // build speed
  const vHigh = sim.airspeed;
  sim.throttle = 0;
  run(sim, IDLE, 8);
  assert.ok(sim.airspeed < vHigh - 5, 'speed should bleed off');
});
test('top speed is bounded', () => {
  const sim = newSim();
  sim.throttle = 1;
  sim.abActive = true; sim.abTimer = 999;
  run(sim, IDLE, 30);
  assert.ok(sim.airspeed <= cfg.hardMaxSpeed, 'hard clamp respected');
});

console.log('afterburner');
test('afterburner adds real thrust (faster accel)', () => {
  const a = newSim(); a.throttle = 0.5;
  const b = newSim(); b.throttle = 0.5; b.abActive = true; b.abTimer = 999;
  run(a, IDLE, 3); run(b, IDLE, 3);
  assert.ok(b.airspeed > a.airspeed + 5, 'AB must accelerate harder');
});
test('afterburner lasts 5 s then recharges for 12 s', () => {
  const sim = newSim(); sim.throttle = 0.5;
  // trigger via input latch
  run(sim, { ...IDLE, afterburner: true }, 0.1);
  assert.ok(sim.abActive, 'engaged');
  run(sim, IDLE, 5.2);
  assert.ok(!sim.abActive && sim.abCooldown > 10, 'expired with cooldown running');
  run(sim, { ...IDLE, afterburner: true }, 0.1);
  assert.ok(!sim.abActive, 'cannot re-trigger during cooldown');
  run(sim, IDLE, cfg.afterburnerCooldown + 0.2);
  run(sim, { ...IDLE, afterburner: true }, 0.1);
  assert.ok(sim.abActive, 'ready again after cooldown');
});

console.log('energy management');
test('climbing consumes speed', () => {
  const sim = newSim();
  sim.throttle = 0.3; // below full: engine cannot power a hard climb
  run(sim, IDLE, 4); // settle near trim
  const vBefore = sim.airspeed;
  run(sim, { ...IDLE, pitch: 1 }, 3); // hold nose up
  assert.ok(sim.position.y > 102, 'should be climbing');
  assert.ok(sim.airspeed < vBefore + 2, 'climb must not add speed');
});
test('descending gains speed (gravity)', () => {
  const sim = newSim();
  sim.throttle = 0.3;
  run(sim, IDLE, 4);
  const vBefore = sim.airspeed;
  run(sim, { ...IDLE, pitch: -1 }, 3); // nose down
  assert.ok(sim.position.y < 95, 'should be descending');
  assert.ok(sim.airspeed > vBefore, 'descent trades altitude for speed');
});
test('cannot climb indefinitely at idle throttle', () => {
  const sim = newSim();
  sim.throttle = 0;
  run(sim, { ...IDLE, pitch: 1 }, 10);
  // With no engine power, a sustained climb must bleed speed and sink out.
  assert.ok(sim.airspeed < cfg.stallSpeed + 6 || sim.position.y < 60,
    'idle-throttle climb cannot sustain');
});

console.log('lift & stall');
test('lift below weight at low speed (stall)', () => {
  const sim = newSim();
  const lift = sim.liftAccel(20, 0); // 20 m/s, below stall speed, level airflow
  assert.ok(lift < cfg.gravity, 'lift must be less than weight when slow');
});
test('lift near weight at trim speed', () => {
  const sim = newSim();
  const lift = sim.liftAccel(cfg.trimSpeed, 0);
  assert.ok(Math.abs(lift - cfg.gravity) < 0.5, 'trim-speed lift ≈ weight');
});
test('lift collapses in a steep dive (negative AoA)', () => {
  const sim = newSim();
  const lift = sim.liftAccel(60, -0.4); // nose far below the airflow
  assert.ok(lift < cfg.gravity * 0.3, 'diving wing must lose most of its lift');
});
test('slow aircraft sinks when held nose-level at zero throttle', () => {
  const sim = newSim();
  sim.throttle = 0;
  sim.velocity.set(0, 0, 18); // deep stall
  const y0 = sim.position.y;
  run(sim, IDLE, 3);
  assert.ok(sim.position.y < y0 - 3, 'must drop out of the sky');
});
test('stall nose-drop recovery kicks in', () => {
  const sim = newSim();
  sim.throttle = 0.4;
  sim.velocity.set(0, 0, 15);
  const f0 = new THREE.Vector3(0, 0, 1).applyQuaternion(sim.quaternion);
  run(sim, IDLE, 2);
  const f1 = new THREE.Vector3(0, 0, 1).applyQuaternion(sim.quaternion);
  assert.ok(f1.y < f0.y - 0.05, 'nose should drop during stall');
});

console.log('banking & turns');
test('steering banks the aircraft and yaw follows the bank', () => {
  const sim = newSim();
  sim.throttle = 0.3;
  run(sim, IDLE, 4);
  const h0 = Math.atan2(new THREE.Vector3(0,0,1).applyQuaternion(sim.quaternion).x,
                        new THREE.Vector3(0,0,1).applyQuaternion(sim.quaternion).z);
  run(sim, { ...IDLE, yaw: 1 }, 2);
  assert.ok(Math.abs(sim.bank) > 0.3, 'should be banked');
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(sim.quaternion);
  const h1 = Math.atan2(f.x, f.z);
  assert.ok(Math.abs(h1 - h0) > 0.2, 'heading should change via the bank');
});
test('releasing steering levels out (directional stability)', () => {
  const sim = newSim();
  sim.throttle = 0.3;
  run(sim, IDLE, 4);
  run(sim, { ...IDLE, yaw: 1 }, 2);
  run(sim, IDLE, 3);
  assert.ok(Math.abs(sim.bank) < 0.1, 'bank should return to ~0');
});
test('control authority drops at low speed', () => {
  const fast = newSim(); fast.throttle = 0.3; run(fast, IDLE, 4);
  const slow = newSim(); slow.velocity.set(0, 0, 12);
  const fy0 = new THREE.Vector3(0,0,1).applyQuaternion(fast.quaternion).y;
  const sy0 = new THREE.Vector3(0,0,1).applyQuaternion(slow.quaternion).y;
  run(fast, { ...IDLE, pitch: 1 }, 1);
  run(slow, { ...IDLE, pitch: 1 }, 1);
  const fastPitch = new THREE.Vector3(0,0,1).applyQuaternion(fast.quaternion).y - fy0;
  const slowPitch = new THREE.Vector3(0,0,1).applyQuaternion(slow.quaternion).y - sy0;
  assert.ok(fastPitch > slowPitch * 1.5, 'fast aircraft should pitch much faster');
});

console.log('water sinking');
test('enterWater sinks the aircraft and kills thrust/lift', () => {
  const sim = newSim();
  sim.throttle = 1;
  sim.enterWater();
  const y0 = sim.position.y;
  run(sim, { throttleDelta: 1, pitch: 1, yaw: 1, afterburner: true }, 3);
  assert.ok(sim.position.y < y0 - 8, 'should sink steadily');
  assert.strictEqual(sim.throttle, 0, 'throttle cut on impact');
});

console.log(`\n${passed} physics tests passed${process.exitCode ? ' (with failures)' : ''}`);
