// Collision-system tests (Node, headless).
// Run: node tests/collision.test.mjs

import assert from 'node:assert';
import {
  AIRCRAFT_RADIUS, sphereHitsBox, toBridgeLocal,
  sweptTerrainHit, sweptSphereHit, sweptBridgeHit,
} from '../js/core/collision.js';
import { DEFAULT_MAP_CONFIG, PathLine, makeHeightFunction, buildBridgeForTest } from '../js/map.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; }
}

console.log('sphere vs box');
test('inside box hits', () => {
  const box = { cx: 0, cy: 0, cz: 0, hx: 10, hy: 5, hz: 10 };
  assert.ok(sphereHitsBox({ x: 2, y: 1, z: 3 }, 6, box));
});
test('outside box misses', () => {
  const box = { cx: 0, cy: 0, cz: 0, hx: 10, hy: 5, hz: 10 };
  assert.ok(!sphereHitsBox({ x: 30, y: 0, z: 0 }, 6, box));
  assert.ok(!sphereHitsBox({ x: 0, y: 40, z: 0 }, 6, box));
});
test('grazing the corner hits', () => {
  const box = { cx: 0, cy: 0, cz: 0, hx: 10, hy: 5, hz: 10 };
  assert.ok(sphereHitsBox({ x: 13, y: 6, z: 12 }, 6, box)); // corner overlap
  assert.ok(!sphereHitsBox({ x: 20, y: 10, z: 20 }, 6, box));
});

console.log('bridge local frame');
test('toBridgeLocal inverts the bridge yaw', () => {
  const yaw = 0.7;
  const bridge = { x: 100, z: -50, yaw };
  // A point 10 m along the bridge's local +Z (flight direction):
  const world = { x: 100 + Math.sin(yaw) * 10, y: 20, z: -50 + Math.cos(yaw) * 10 };
  const local = toBridgeLocal(world, bridge);
  assert.ok(Math.abs(local.x) < 1e-6 && Math.abs(local.z - 10) < 1e-6, 'round trip');
});

console.log('swept terrain');
test('misses when flying above terrain', () => {
  const h = () => 0;
  assert.strictEqual(sweptTerrainHit({ x: 0, y: 50, z: 0 }, { x: 100, y: 50, z: 0 }, h, 6), null);
});
test('hits when dipping below terrain', () => {
  const h = () => 10; // terrain at 10 m, aircraft underside below it
  const hit = sweptTerrainHit({ x: 0, y: 5, z: 0 }, { x: 100, y: 5, z: 0 }, h, 6);
  assert.ok(hit, 'should hit');
  assert.ok(hit.x >= 0 && hit.x <= 100);
});
test('no tunnelling at high speed (swept sampling)', () => {
  // A 300 m jump that straddles the surface: naive point tests would miss it.
  const h = () => 100;
  const hit = sweptTerrainHit({ x: 0, y: 300, z: 0 }, { x: 0, y: -200, z: 0 }, h, 6);
  assert.ok(hit, 'high-speed pass-through must be caught');
  assert.ok(hit.y <= 300 && hit.y >= -200);
});
test('real valley terrain: cruise altitude is safe', () => {
  const path = new PathLine(DEFAULT_MAP_CONFIG.waypoints);
  const h = makeHeightFunction(path, DEFAULT_MAP_CONFIG);
  const hit = sweptTerrainHit({ x: 0, y: 60, z: 0 }, { x: 300, y: 60, z: 90 }, h, 6);
  assert.strictEqual(hit, null, 'cruise over the valley must not hit');
});

console.log('swept spheres (trees)');
test('tree canopy hit', () => {
  const trees = [{ x: 100, y: 30, z: 100, r: 8 }];
  const hit = sweptSphereHit({ x: 0, y: 30, z: 100 }, { x: 200, y: 30, z: 100 }, trees, 6);
  assert.ok(hit, 'should hit the canopy');
});
test('tree miss when passing above', () => {
  const trees = [{ x: 100, y: 30, z: 100, r: 8 }];
  const hit = sweptSphereHit({ x: 0, y: 80, z: 100 }, { x: 200, y: 80, z: 100 }, trees, 6);
  assert.strictEqual(hit, null);
});
test('broad phase keeps distant trees out of the way', () => {
  const trees = [{ x: 5000, y: 30, z: 5000, r: 8 }];
  const hit = sweptSphereHit({ x: 0, y: 30, z: 0 }, { x: 10, y: 30, z: 0 }, trees, 6);
  assert.strictEqual(hit, null);
});

console.log('swept bridge boxes');
const path = new PathLine(DEFAULT_MAP_CONFIG.waypoints);
const heightAt = makeHeightFunction(path, DEFAULT_MAP_CONFIG);
const t = DEFAULT_MAP_CONFIG.bridgeFractions[0];
const built = buildBridgeForTest(path, t, DEFAULT_MAP_CONFIG, heightAt);
const bridge = built.collider;
const centre = path.getPoint(t);

test('flying under the deck at the centreline does NOT hit', () => {
  const y = DEFAULT_MAP_CONFIG.deckY - 12; // 20 m under a 48 m deck
  const hit = sweptBridgeHit(
    [{ x: centre.x, y, z: centre.z - 20 }, { x: centre.x, y, z: centre.z + 20 }],
    bridge, AIRCRAFT_RADIUS
  );
  assert.strictEqual(hit, null, 'under-deck pass must be clear');
});
test('flying into the deck DOES hit', () => {
  const hit = sweptBridgeHit(
    [{ x: centre.x, y: DEFAULT_MAP_CONFIG.deckY - 2, z: centre.z - 20 },
     { x: centre.x, y: DEFAULT_MAP_CONFIG.deckY - 2, z: centre.z + 20 }],
    bridge, AIRCRAFT_RADIUS
  );
  assert.ok(hit, 'deck strike must register');
});
test('far-from-bridge samples are skipped (broad phase)', () => {
  const hit = sweptBridgeHit(
    [{ x: centre.x + 5000, y: 30, z: centre.z }, { x: centre.x + 5000, y: 30, z: centre.z + 5 }],
    bridge, AIRCRAFT_RADIUS
  );
  assert.strictEqual(hit, null);
});
test('tower strike near the bank registers', () => {
  const side = { x: centre.x + Math.sin(bridge.yaw) * 0, z: centre.z }; // local +X is across
  // Tower sits at local x = ±(halfSpan-14); world offset across the river:
  const across = { x: Math.cos(bridge.yaw), z: -Math.sin(bridge.yaw) }; // local +X in world
  const tx = centre.x + across.x * (bridge.halfSpan - 14);
  const tz = centre.z + across.z * (bridge.halfSpan - 14);
  const hit = sweptBridgeHit(
    [{ x: tx, y: 20, z: tz }, { x: tx, y: 20, z: tz + 2 }],
    bridge, AIRCRAFT_RADIUS
  );
  assert.ok(hit, 'tower strike must register');
});

console.log(`\n${passed} collision tests passed${process.exitCode ? ' (with failures)' : ''}`);
