import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../js/three.module.js';
import { FlightSim, FLIGHT_CONFIG } from '../js/plane.js';
import { sweptSphereHit, sweptBridgeSegmentHit } from '../js/core/collision.js';

const neutral = { throttleDelta: 0, pitch: 0, yaw: 0, afterburner: false };

test('reset clears previous flight attitude and engine state', () => {
  const sim = new FlightSim();
  for (let i = 0; i < 60; i++) sim.update(1 / 60, { ...neutral, pitch: 1, yaw: 1, afterburner: true });
  sim.reset(new THREE.Vector3(0, 100, 0), new THREE.Quaternion());
  const fresh = new FlightSim();
  fresh.reset(new THREE.Vector3(0, 100, 0), new THREE.Quaternion());
  sim.update(1 / 60, neutral);
  fresh.update(1 / 60, neutral);
  assert.ok(sim.quaternion.angleTo(fresh.quaternion) < 1e-7);
  assert.ok(sim.velocity.distanceTo(fresh.velocity) < 1e-9);
  assert.equal(sim.afterburnerState, 'ready');
});

test('water impact prevents afterburner reactivation', () => {
  const sim = new FlightSim();
  sim.enterWater();
  sim.update(1 / 60, { ...neutral, afterburner: true, throttleDelta: 1 });
  assert.equal(sim.abActive, false);
  assert.equal(sim.throttle, 0);
  assert.equal(sim.afterburnerState, 'ready');
});

test('sphere sweep detects grazing and initial overlap between samples', () => {
  const a = { x: 0, y: 0, z: 0 }, b = { x: 100, y: 0, z: 0 };
  const hit = sweptSphereHit(a, b, [{ x: 23, y: 1, z: 0, r: 1 }], 0);
  assert.ok(hit && Math.abs(hit.x - 23) < 1e-6);
  assert.deepEqual(sweptSphereHit(a, a, [{ ...a, r: 1 }], 0), a);
});

test('bridge sweep detects a narrow obstacle between sample points', () => {
  const bridge = { x: 0, z: 0, yaw: 0,
    boxes: [{ cx: 0, cy: 0, cz: 23, hx: 1, hy: 1, hz: 0.1 }] };
  assert.ok(sweptBridgeSegmentHit({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 100 }, bridge, 0.5));
  assert.equal(sweptBridgeSegmentHit({ x: 5, y: 0, z: 0 }, { x: 5, y: 0, z: 100 }, bridge, 0.5), null);
});
