// Mouse input tests (Node, with minimal DOM stubs).
// Run: node tests/mouse.test.mjs

import assert from 'node:assert';

// --- DOM stubs installed before importing input.js -------------------------
const listeners = {};
global.window = {
  addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
};
global.document = {
  addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
  pointerLockElement: null,
};
let nowMs = 0;
global.performance = { now: () => nowMs };

const { Input, MOUSE_CONFIG } = await import('../js/input.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; }
}

function fire(type, ev) {
  ev.preventDefault ??= () => {};
  for (const fn of listeners[type] ?? []) fn(ev);
}

console.log('mouse steering');
test('all four mouse directions map to the right controls', () => {
  const input = new Input();
  input.locked = true;
  nowMs = 10_000;
  // Mouse up = negative movementY -> positive pitch (climb).
  fire('mousemove', { movementX: 0, movementY: -100 });
  let ctl = input.get();
  assert.ok(ctl.pitch > 0.2, 'mouse up should pitch up');
  assert.strictEqual(ctl.yaw, 0);
  // Mouse down = positive movementY -> negative pitch (descend).
  const input2 = new Input();
  input2.locked = true;
  nowMs = 10_000;
  fire('mousemove', { movementX: 0, movementY: 100 });
  ctl = input2.get();
  assert.ok(ctl.pitch < -0.2, 'mouse down should pitch down');
  assert.strictEqual(ctl.yaw, 0);
  // Horizontal controls are inverted: mouse right -> bank left.
  const input3 = new Input();
  input3.locked = true;
  nowMs = 10_000;
  fire('mousemove', { movementX: 100, movementY: 0 });
  const ctl2 = input3.get();
  assert.ok(ctl2.yaw < -0.2, 'mouse right should bank left (inverted)');
  assert.strictEqual(ctl2.pitch, 0);
  // Mouse left -> bank right (inverted).
  const input4 = new Input();
  input4.locked = true;
  nowMs = 10_000;
  fire('mousemove', { movementX: -100, movementY: 0 });
  const ctl3 = input4.get();
  assert.ok(ctl3.yaw > 0.2, 'mouse left should bank right (inverted)');
  assert.strictEqual(ctl3.pitch, 0);
});
test('accumulation re-centres: applied mouse motion is consumed', () => {
  const input = new Input();
  input.locked = true;
  nowMs = 10_000; // past any suppression window
  fire('mousemove', { movementX: 220, movementY: 0 }); // ~1.0 control units (inverted -> -1)
  const first = input.get();
  assert.ok(Math.abs(first.yaw) - 1 < 0.2 && Math.abs(first.yaw) <= 1, 'first frame should saturate yaw');
  const second = input.get(); // same accumulated motion already consumed
  assert.ok(Math.abs(second.yaw) < 0.05, 'applied motion must not repeat');
});
test('sensitivity scales movement into control units', () => {
  const input = new Input();
  input.locked = true;
  nowMs = 10_000;
  fire('mousemove', { movementX: Math.round(1 / MOUSE_CONFIG.sensitivity), movementY: 0 });
  const ctl = input.get();
  assert.ok(Math.abs(Math.abs(ctl.yaw) - 1) < 0.05, 'full-scale movement gives full control');
});
test('input suppressed briefly after (re)locking', () => {
  const input = new Input();
  const fakeEl = { requestPointerLock() { document.pointerLockElement = {}; } };
  nowMs = 10_000;
  input.requestLock(fakeEl); // sets suppressUntil = now + 250ms
  input.locked = true; // stub pointer-lock succeeded
  fire('mousemove', { movementX: 200, movementY: -200 });
  const suppressed = input.get();
  assert.strictEqual(suppressed.pitch, 0);
  assert.strictEqual(suppressed.yaw, 0);
  nowMs += 400; // past the suppression window
  const released = input.get();
  assert.ok(Math.abs(released.yaw) > 0.3, 'control resumes after suppression');
});
test('keyboard fallback still works alongside mouse', () => {
  const input = new Input();
  nowMs = 10_000;
  fire('keydown', { code: 'KeyA' }); // inverted: A steers right
  fire('keydown', { code: 'ArrowUp' });
  const ctl = input.get();
  assert.ok(ctl.yaw > 0.5, 'A steers right (inverted)');
  assert.ok(ctl.pitch > 0.5, 'ArrowUp pitches up');
});

console.log(`\n${passed} mouse tests passed${process.exitCode ? ' (with failures)' : ''}`);
