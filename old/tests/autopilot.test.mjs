// End-to-end gameplay test: an autopilot flies the demonstration map using the
// real game modules (map, flight sim, checkpoint math, collision math)
// headlessly. Verifies: 5 bridge checkpoints register in order (under the
// decks), FINISH triggers, the flight is crash-free, and over-deck /
// backwards passes are rejected.
// Run: node tests/autopilot.test.mjs

import assert from 'node:assert';
import * as THREE from '../js/three.module.js';
import { MapGenerator } from '../js/map.js';
import { FlightSim, FLIGHT_CONFIG } from '../js/plane.js';
import { crossedPlane, validateUnderPass, validateFinishPass } from '../js/core/checkpoints.js';
import {
  AIRCRAFT_RADIUS, sweptTerrainHit, sweptSphereHit, sweptBridgeHit, toBridgeLocal,
} from '../js/core/collision.js';
import { clamp } from '../js/core/math.js';

const fakeScene = { add: () => {} };
const map = new MapGenerator().build(fakeScene);
const cfgMap = map; // alias for clarity

const total = map.bridges.length;
assert.strictEqual(total, 5, 'map must have exactly 5 bridge checkpoints');

const sim = new FlightSim();

// Start pose (mirrors main.js resetGame).
const startPos = map.pathLine.getPoint(0.0);
const startTan = map.pathLine.getTangent(0.0);
startPos.addScaledVector(startTan, -40);
startPos.y = map.bridges[0].deckY - 14; // matches main.js resetGame
const startQuat = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().lookAt(new THREE.Vector3(), startTan.clone(), new THREE.Vector3(0, 1, 0))
);
startQuat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
sim.reset(startPos, startQuat);

let nextCheckpoint = 0;
const events = [];
let crashed = null;

// The pilot controller lives in js/autopilot.js and is shared with the
// in-browser dev mode (?autopilot=1), so this test exercises the same
// code the game runs.
import { autopilotInput } from '../js/autopilot.js';


function checkGates(prevPos) {
  const cur = { x: sim.position.x, y: sim.position.y, z: sim.position.z };
  if (nextCheckpoint < total) {
    const cp = map.bridges[nextCheckpoint];
    const res = crossedPlane(prevPos, cur, cp.center, cp.normal);
    if (res.crossed) {
      const lateral = map.pathLine.distanceTo(res.point.x, res.point.z);
      const terrainH = map.heightAt(res.point.x, res.point.z);
      if (validateUnderPass(res.point, terrainH, cp.deckY, lateral, cp.halfSpan)) {
        events.push(`checkpoint ${nextCheckpoint + 1} registered at y=${res.point.y.toFixed(1)} lateral=${lateral.toFixed(0)}`);
        nextCheckpoint++;
      } else {
        events.push(`REJECTED ${cp.label}: y=${res.point.y.toFixed(1)} deck=${cp.deckY} lateral=${lateral.toFixed(1)}`);
      }
    }
  } else {
    const res = crossedPlane(prevPos, cur, map.finish.center, map.finish.normal);
    if (res.crossed) {
      const lateral = map.pathLine.distanceTo(res.point.x, res.point.z);
      if (validateFinishPass(res.point, lateral, map.finish.halfSpan)) {
        events.push('FINISH reached');
        return true;
      }
      events.push('FINISH rejected');
    }
  }
  return false;
}

function checkCollisions(prevPos, curPos) {
  if (crashed) return;
  // Water: lake surface over water.
  if (!sim.sinking && curPos.y <= map.waterLevel + 1.5 &&
      map.heightAt(curPos.x, curPos.z) < map.waterLevel - 2) {
    sim.enterWater();
    events.push('WATER CONTACT');
    return;
  }
  if (sim.sinking) return;
  const th = sweptTerrainHit(prevPos, curPos, map.heightAt, AIRCRAFT_RADIUS);
  if (th) { crashed = `terrain at (${th.x.toFixed(0)}, ${th.y.toFixed(0)}, ${th.z.toFixed(0)})`; return; }
  const mid = { x: (prevPos.x + curPos.x) / 2, y: (prevPos.y + curPos.y) / 2, z: (prevPos.z + curPos.z) / 2 };
  const samples = [prevPos, mid, curPos];
  map.bridgeColliders.forEach((b, i) => {
    const hit = sweptBridgeHit(samples, b, AIRCRAFT_RADIUS);
    if (hit) {
      const local = toBridgeLocal(hit, b);
      crashed = `bridge#${i + 1} local=(${local.x.toFixed(0)}, ${local.y.toFixed(0)}, ${local.z.toFixed(0)})`;
    }
  });
  if (crashed) return;
  const treeHit = sweptSphereHit(prevPos, curPos, map.treeColliders, AIRCRAFT_RADIUS);
  if (treeHit) { crashed = `tree at (${treeHit.x.toFixed(0)}, ${treeHit.y.toFixed(0)}, ${treeHit.z.toFixed(0)})`; }
}

// --- Main simulated flight -------------------------------------------------
const dt = 1 / 60;
let finished = false;
let steps = 0;
const maxSteps = 60 * 300;
while (!finished && steps < maxSteps) {
  const prevPos = { x: sim.position.x, y: sim.position.y, z: sim.position.z };
  sim.update(dt, autopilotInput(sim, map, nextCheckpoint, total));
  const curPos = { x: sim.position.x, y: sim.position.y, z: sim.position.z };
  checkCollisions(prevPos, curPos);
  if (!crashed && !sim.sinking) finished = checkGates(prevPos);
  steps++;
  if (crashed || sim.sinking) break;
}

console.log(`Autopilot flight: ${steps} steps (${(steps / 60).toFixed(1)} s), end speed ${sim.speedKmh.toFixed(0)} km/h`);
console.log('Events:');
for (const e of events) console.log('  ' + e);
if (crashed) console.log('  CRASHED: ' + crashed);

// --- Assertions -------------------------------------------------------------
assert.strictEqual(nextCheckpoint, 5, 'all 5 checkpoints must register');
assert.ok(finished, 'autopilot must reach the finish');
assert.strictEqual(crashed, null, 'autopilot must not crash');
assert.ok(!events.some((e) => e.startsWith('REJECTED')), 'no rejected passes expected');

// --- Anti-skip checks -------------------------------------------------------
// 1. Flying OVER a bridge deck must not register.
{
  const cp = map.bridges[0];
  const below = { x: cp.center.x - cp.normal.x * 30, y: cp.deckY - 15, z: cp.center.z - cp.normal.z * 30 };
  const above = { x: cp.center.x + cp.normal.x * 30, y: cp.deckY + 25, z: cp.center.z + cp.normal.z * 30 };
  const res = crossedPlane(below, above, cp.center, cp.normal);
  assert.ok(res.crossed, 'segment does cross the gate plane');
  assert.ok(!validateUnderPass(res.point, map.heightAt(res.point.x, res.point.z), cp.deckY,
    map.pathLine.distanceTo(res.point.x, res.point.z), cp.halfSpan),
    'flying over the deck must NOT register');
  // And it must not crash into the deck either (25 m above a 48 m deck):
  assert.strictEqual(sweptBridgeHit(
    [{ x: cp.center.x + cp.normal.x * 30, y: cp.deckY + 25, z: cp.center.z + cp.normal.z * 30 }],
    map.bridgeColliders[0], AIRCRAFT_RADIUS), null,
    'above-deck flight must stay clear of bridge boxes');
}
// 2. Backwards flight must not register.
{
  const cp = map.bridges[0];
  const res = crossedPlane(
    { x: cp.center.x + cp.normal.x * 30, y: cp.deckY - 15, z: cp.center.z + cp.normal.z * 30 },
    { x: cp.center.x - cp.normal.x * 30, y: cp.deckY - 15, z: cp.center.z - cp.normal.z * 30 },
    cp.center, cp.normal
  );
  assert.ok(!res.crossed, 'flying backwards through a bridge must NOT register');
}

// 3. Terrain: tall mountains with snow-capped peaks (vertex colours).
{
  const pos = map.terrain.geometry.attributes.position;
  const col = map.terrain.geometry.attributes.color;
  assert.ok(col, 'terrain must carry vertex colours');
  let maxI = 0, maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > maxY) { maxY = y; maxI = i; }
  }
  assert.ok(maxY > 350, `peaks must be tall (got ${maxY.toFixed(0)} m)`);
  const r = col.getX(maxI), g = col.getY(maxI), b = col.getZ(maxI);
  assert.ok(r > 0.85 && g > 0.85 && b > 0.85, 'highest peak must be snow-white');
  // Valley floor stays green (no snow there).
  const mid = map.pathLine.getPoint(0.5);
  const vi = findVertexNear(map.terrain, mid.x, mid.z);
  assert.ok(vi >= 0 && col.getZ(vi) < 0.7, 'valley floor must not be snow');
}
function findVertexNear(terrain, wx, wz) {
  const pos = terrain.geometry.attributes.position;
  let best = -1, bestD = Infinity;
  for (let i = 0; i < pos.count; i++) {
    const d = Math.hypot(pos.getX(i) + terrain.position.x - wx, pos.getZ(i) + terrain.position.z - wz);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

console.log('\nAll autopilot + anti-skip assertions passed.');
