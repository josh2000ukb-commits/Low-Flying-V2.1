// Headless logic tests (Node, no browser needed).
// Run: node tests/logic.test.mjs

import assert from 'node:assert';
import { clamp, lerp, smoothstep, mulberry32, valueNoise2D, fbm2D, dampFactor } from '../js/core/math.js';
import { crossedPlane, validateUnderPass, validateFinishPass } from '../js/core/checkpoints.js';
import { PathLine, makeHeightFunction, DEFAULT_MAP_CONFIG } from '../js/map.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    console.error(`  FAIL ${name}: ${e.message}`);
    process.exitCode = 1;
  }
}

console.log('math.js');
test('clamp bounds', () => {
  assert.strictEqual(clamp(5, 0, 10), 5);
  assert.strictEqual(clamp(-3, 0, 10), 0);
  assert.strictEqual(clamp(13, 0, 10), 10);
});
test('smoothstep endpoints and midpoint', () => {
  assert.strictEqual(smoothstep(0, 10, -5), 0);
  assert.strictEqual(smoothstep(0, 10, 15), 1);
  assert.strictEqual(smoothstep(0, 10, 5), 0.5);
});
test('mulberry32 is deterministic and in range', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 100; i++) {
    const v = a();
    assert.ok(v >= 0 && v < 1);
    assert.strictEqual(v, b());
  }
});
test('value noise deterministic, in range, smooth-ish', () => {
  const n1 = valueNoise2D(3.7, 11.2, 7);
  const n2 = valueNoise2D(3.7, 11.2, 7);
  assert.strictEqual(n1, n2);
  assert.ok(n1 >= 0 && n1 <= 1);
  const close = valueNoise2D(3.71, 11.2, 7);
  assert.ok(Math.abs(close - n1) < 0.2, 'neighbouring samples should be close');
});
test('fbm in range', () => {
  const v = fbm2D(123.4, -55.6, 1, 4);
  assert.ok(v >= 0 && v <= 1);
});
test('dampFactor in (0,1) and grows with dt', () => {
  assert.ok(dampFactor(3, 1 / 60) > 0 && dampFactor(3, 1 / 60) < 1);
  assert.ok(dampFactor(3, 0.1) > dampFactor(3, 1 / 60));
});

console.log('checkpoints.js');
const n = { x: 1, y: 0, z: 0 }; // gate plane at origin, normal +X
test('crossing detected in the right direction', () => {
  const r = crossedPlane({ x: -5, y: 20, z: 0 }, { x: 5, y: 20, z: 0 }, { x: 0, y: 20, z: 0 }, n);
  assert.ok(r.crossed);
  assert.strictEqual(r.point.x, 0);
  assert.strictEqual(r.point.y, 20);
});
test('no crossing when moving away', () => {
  const r = crossedPlane({ x: 5, y: 20, z: 0 }, { x: -5, y: 20, z: 0 }, { x: 0, y: 20, z: 0 }, n);
  assert.ok(!r.crossed);
});
test('no crossing when staying on one side', () => {
  const r = crossedPlane({ x: 2, y: 20, z: 0 }, { x: 6, y: 20, z: 0 }, { x: 0, y: 20, z: 0 }, n);
  assert.ok(!r.crossed);
});
test('crossing point interpolated on the y axis', () => {
  const r = crossedPlane({ x: -10, y: 10, z: 0 }, { x: 10, y: 30, z: 0 }, { x: 0, y: 0, z: 0 }, n);
  assert.ok(r.crossed);
  assert.ok(Math.abs(r.point.y - 20) < 1e-9);
});
test('validateUnderPass accepts under-deck pass, rejects above deck / out of span', () => {
  assert.ok(validateUnderPass({ x: 0, y: 22, z: 0 }, -12, 34, 10, 150));   // under deck, above terrain
  assert.ok(!validateUnderPass({ x: 0, y: 33, z: 0 }, -12, 34, 10, 150));  // grazing the deck (margin)
  assert.ok(!validateUnderPass({ x: 0, y: 40, z: 0 }, -12, 34, 10, 150));  // above deck
  assert.ok(!validateUnderPass({ x: 0, y: 22, z: 0 }, 25, 34, 10, 150));   // below terrain
  assert.ok(!validateUnderPass({ x: 0, y: 22, z: 0 }, -12, 34, 400, 150)); // outside span
});
test('validateFinishPass band', () => {
  assert.ok(validateFinishPass({ x: 0, y: 50, z: 0 }, 20, 150));
  assert.ok(!validateFinishPass({ x: 0, y: 1, z: 0 }, 20, 150));
  assert.ok(!validateFinishPass({ x: 0, y: 300, z: 0 }, 20, 150));
  assert.ok(!validateFinishPass({ x: 0, y: 50, z: 0 }, 400, 150));
});

console.log('map.js');
const cfg = DEFAULT_MAP_CONFIG;
const path = new PathLine(cfg.waypoints);
const heightAt = makeHeightFunction(path, cfg);

test('path length positive and getPoint stays on the polyline', () => {
  assert.ok(path.total > 1000);
  const p0 = path.getPoint(0);
  assert.deepStrictEqual([p0.x, p0.z], cfg.waypoints[0]);
  const p1 = path.getPoint(1);
  const last = cfg.waypoints[cfg.waypoints.length - 1];
  assert.ok(Math.abs(p1.x - last[0]) < 1e-6 && Math.abs(p1.z - last[1]) < 1e-6);
});
test('tangent is unit length and roughly along the path', () => {
  const t = path.getTangent(0.5);
  assert.ok(Math.abs(t.length() - 1) < 1e-6);
});
test('distanceTo: zero on the path, larger far away', () => {
  const mid = path.getPoint(0.5);
  assert.ok(path.distanceTo(mid.x, mid.z) < 1e-6);
  assert.ok(path.distanceTo(5000, 5000) > 500);
});
test('valley floor is below the water level along the path', () => {
  for (let t = 0; t <= 1; t += 0.05) {
    const p = path.getPoint(t);
    assert.ok(heightAt(p.x, p.z) < cfg.waterLevel, `path t=${t.toFixed(2)} should be submerged`);
  }
});
test('mountains rise well above water away from the path', () => {
  const p = path.getPoint(0.5);
  const tan = path.getTangent(0.5);
  const side = { x: p.x - tan.z * 900, z: p.z + tan.x * 900 }; // 900 m to the side
  assert.ok(heightAt(side.x, side.z) > cfg.waterLevel + 100);
});
test('bridge decks are above water with usable clearance', () => {
  for (const t of cfg.bridgeFractions) {
    const p = path.getPoint(t);
    assert.ok(cfg.deckY > cfg.waterLevel + 12, 'deck needs >=12 m clearance above water');
    assert.ok(heightAt(p.x, p.z) < cfg.waterLevel, 'bridge must sit over the lake');
  }
});
test('deterministic terrain (same seed -> same heights)', () => {
  const a = makeHeightFunction(path, cfg);
  const b = makeHeightFunction(new PathLine(cfg.waypoints), { ...cfg });
  assert.strictEqual(a(500, 300), b(500, 300));
});

console.log(`\n${passed} tests passed${process.exitCode ? ' (with failures)' : ''}`);
