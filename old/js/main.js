// Game bootstrap and main loop.
// States: 'menu' -> 'flying' <-> 'paused'; 'flying' -> 'crashed' (solid hit
// or water splash-down) -> restart/menu; 'flying' -> 'finished'.

import * as THREE from './three.module.js';
import { MapGenerator } from './map.js';
import { buildPlaneMesh, FlightSim, setPlaneDebugPaint } from './plane.js';
import { ChaseCamera } from './camera.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { ParticleEffects, buildEngineGlow } from './effects.js';
import { autopilotInput } from './autopilot.js';
import { crossedPlane, validateUnderPass, validateFinishPass } from './core/checkpoints.js';
import {
  AIRCRAFT_RADIUS, sweptTerrainHit, sweptSphereHit, sweptBridgeHit,
} from './core/collision.js';
import { clamp } from './core/math.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.getElementById('game-container').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc5e8);
scene.fog = new THREE.Fog(0x9fc5e8, 400, 2200);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 4000);

// Lighting + atmosphere.
const hemi = new THREE.HemisphereLight(0xbfe3ff, 0x3a5f3c, 0.9);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2dd, 1.4);
sun.position.set(400, 500, 200);
scene.add(sun);

// World.
const map = new MapGenerator().build(scene);

// Aircraft + effects.
const planeMesh = buildPlaneMesh();
scene.add(planeMesh);
const glow = buildEngineGlow();
planeMesh.add(glow.mesh);
const effects = new ParticleEffects(scene);

const sim = new FlightSim();
const chase = new ChaseCamera(camera);
const input = new Input();
const ui = new UI();

// Game state.
const game = {
  state: 'menu',
  nextCheckpoint: 0,
  elapsed: 0,
  message: null,
  crashTimer: 0,
  crashReason: null, // 'solid' | 'water'
  debug: false,      // debug mode: green aircraft + live data panel (\ key)
};

const totalCheckpoints = map.bridges.length; // 5

// ---------------------------------------------------------------------------
// Start / reset
// ---------------------------------------------------------------------------
function resetGame() {
  const startT = 0.0;
  const pos = map.pathLine.getPoint(startT);
  const tan = map.pathLine.getTangent(startT);
  // Nudge the aircraft slightly behind the START gate, below the decks.
  pos.addScaledVector(tan, -40);
  pos.y = map.bridges[0].deckY - 10;
  const quat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), tan.clone(), new THREE.Vector3(0, 1, 0))
  );
  // Plane nose is +Z; lookAt orients -Z toward target, so flip.
  quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
  sim.reset(pos, quat);
  planeMesh.visible = true;
  planeMesh.position.copy(sim.position);
  planeMesh.quaternion.copy(sim.quaternion);
  glow.setPower(0);
  effects.clear();
  chase.inited = false;
  game.nextCheckpoint = 0;
  game.elapsed = 0;
  game.message = null;
  game.crashTimer = 0;
  game.crashReason = null;
  game.state = 'flying';
  ui.showScreen('game');
  ui.updateHUD(hudState());
  // Pointer lock needs a user gesture — every reset comes from a click.
  input.requestLock(renderer.domElement);
}

function hudState() {
  return {
    speedKmh: sim.speedKmh,
    throttle: sim.throttle,
    abState: sim.afterburnerState,
    abTimer: sim.abActive ? sim.abTimer : sim.abCooldown,
    nextCheckpoint: game.nextCheckpoint,
    total: totalCheckpoints,
    elapsed: game.elapsed,
    stalled: sim.stalled,
    message: game.message,
  };
}

function showMessage(text) {
  game.message = text;
}

// ---------------------------------------------------------------------------
// Collisions
// ---------------------------------------------------------------------------
// Solid-object crash: explosion, aircraft gone, crash screen after a beat.
function crashSolid(point) {
  game.state = 'crashed';
  game.crashTimer = 2.0;
  game.crashReason = 'solid';
  effects.spawnExplosion(point);
  planeMesh.visible = false;
  glow.setPower(0);
  input.exitLock();
}

// Water impact: splash, sink, then crash screen once submerged.
function splashDown(point) {
  sim.enterWater();
  effects.spawnSplash({ x: point.x, y: map.waterLevel, z: point.z });
  showMessage('Splash down!');
  game.pendingWaterCrash = true;
}

function checkCollisions(prevPos, curPos) {
  // 1. Water: lake surface contact (only over water, never over land).
  if (!sim.sinking && curPos.y <= map.waterLevel + 1.5 &&
      map.heightAt(curPos.x, curPos.z) < map.waterLevel - 2) {
    splashDown(curPos);
    return;
  }
  if (sim.sinking) {
    // Once fully submerged, the aircraft disappears -> crash screen.
    if (sim.position.y < map.waterLevel - sim.cfg.sinkDepth) {
      planeMesh.visible = false;
      glow.setPower(0);
      game.state = 'crashed';
      game.crashTimer = 1.2;
      game.crashReason = 'water';
      input.exitLock();
    }
    return;
  }

  // 2. Terrain (swept so high speed can't tunnel through).
  const terrainHit = sweptTerrainHit(prevPos, curPos, map.heightAt, AIRCRAFT_RADIUS);
  if (terrainHit) { crashSolid(terrainHit); return; }

  // 3. Bridges (swept samples vs local collision boxes).
  const mid = {
    x: (prevPos.x + curPos.x) / 2,
    y: (prevPos.y + curPos.y) / 2,
    z: (prevPos.z + curPos.z) / 2,
  };
  const samples = [prevPos, mid, curPos];
  for (const b of map.bridgeColliders) {
    const hit = sweptBridgeHit(samples, b, AIRCRAFT_RADIUS);
    if (hit) { crashSolid(hit); return; }
  }

  // 4. Trees (swept sphere-vs-sphere).
  const treeHit = sweptSphereHit(prevPos, curPos, map.treeColliders, AIRCRAFT_RADIUS);
  if (treeHit) { crashSolid(treeHit); return; }

  // 5. World bounds: soft clamp + warning (terrain sweep catches most cases).
  const bnd = map.bounds;
  if (sim.position.x < bnd.minX || sim.position.x > bnd.maxX ||
      sim.position.z < bnd.minZ || sim.position.z > bnd.maxZ) {
    sim.position.x = clamp(sim.position.x, bnd.minX, bnd.maxX);
    sim.position.z = clamp(sim.position.z, bnd.minZ, bnd.maxZ);
    showMessage('Edge of the map — turn back!');
  }
}

// ---------------------------------------------------------------------------
// Checkpoint / finish detection (unchanged logic; bridge geometry updated).
// ---------------------------------------------------------------------------
function checkGates(prevPos) {
  const cur = { x: sim.position.x, y: sim.position.y, z: sim.position.z };

  if (game.nextCheckpoint < totalCheckpoints) {
    const cp = map.bridges[game.nextCheckpoint];
    const res = crossedPlane(prevPos, cur, cp.center, cp.normal);
    if (res.crossed) {
      const lateral = map.pathLine.distanceTo(res.point.x, res.point.z);
      const terrainH = map.heightAt(res.point.x, res.point.z);
      if (validateUnderPass(res.point, terrainH, cp.deckY, lateral, cp.halfSpan)) {
        game.nextCheckpoint++;
        showMessage(`Checkpoint cleared — ${game.nextCheckpoint}/${totalCheckpoints}` +
          (game.nextCheckpoint === totalCheckpoints ? '. Head for FINISH!' : ''));
      } else {
        showMessage(`Missed ${cp.label} — fly underneath it, closer to the lake.`);
      }
    }
  } else {
    const fin = map.finish;
    const res = crossedPlane(prevPos, cur, fin.center, fin.normal);
    if (res.crossed) {
      const lateral = map.pathLine.distanceTo(res.point.x, res.point.z);
      if (validateFinishPass(res.point, lateral, fin.halfSpan)) {
        game.state = 'finished';
        input.exitLock();
        ui.setFinishTime(game.elapsed);
        ui.showScreen('finish');
      } else {
        showMessage('Finish gate missed — stay within the valley.');
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Buttons + input callbacks
// ---------------------------------------------------------------------------
ui.el.startBtn.addEventListener('click', resetGame);
ui.el.resumeBtn.addEventListener('click', () => {
  game.state = 'flying';
  ui.showScreen('game');
  input.requestLock(renderer.domElement);
});
ui.el.pauseRestartBtn.addEventListener('click', resetGame);
ui.el.finishRestartBtn.addEventListener('click', resetGame);
ui.el.crashRestartBtn.addEventListener('click', resetGame);
ui.el.crashMenuBtn.addEventListener('click', () => {
  game.state = 'menu';
  planeMesh.visible = false;
  glow.setPower(0);
  effects.clear();
  ui.showScreen('menu');
  input.exitLock();
});

input.onPause = () => {
  if (game.state === 'flying') {
    game.state = 'paused';
    ui.showScreen('pause');
    input.exitLock(); // release the mouse while paused
  } else if (game.state === 'paused') {
    game.state = 'flying';
    ui.showScreen('game');
    input.requestLock(renderer.domElement);
  }
};
input.onRestart = () => {
  if (game.state === 'paused' || game.state === 'finished' || game.state === 'crashed') resetGame();
};
// Debug mode toggle (\ key): aircraft turns green, flight-data panel appears.
input.onDebugToggle = () => {
  game.debug = !game.debug;
  setPlaneDebugPaint(planeMesh, game.debug);
  ui.setDebug(game.debug);
  showMessage(`Debug mode ${game.debug ? 'ON' : 'OFF'}`);
};
// Pointer lock lost mid-flight (e.g. alt-tab, browser Esc) -> auto-pause.
input.onUnlock = () => {
  if (game.state === 'flying') {
    game.state = 'paused';
    ui.showScreen('pause');
  }
};

ui.showScreen('menu');

const clock = new THREE.Clock();

// Dev/test mode: ?autopilot=1 runs the demonstration autopilot instead of
// player input, so the full gameplay loop can be verified in a browser
// without a mouse. Same controller the headless test uses.
const devAutopilot = new URLSearchParams(location.search).has('autopilot');
// ?debug=1 also enables debug mode at startup (same as pressing \).
const urlParams = new URLSearchParams(location.search);
if (urlParams.has('debug')) {
  game.debug = true;
  setPlaneDebugPaint(planeMesh, true);
  ui.setDebug(true);
}

// FPS tracking for the debug panel (updated twice per second).
let fpsFrames = 0;
let fpsTime = 0;
let fps = 0;

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05); // clamp to avoid spiral of death
  fpsFrames++;
  fpsTime += dt;
  if (fpsTime >= 0.5) {
    fps = fpsFrames / fpsTime;
    fpsFrames = 0;
    fpsTime = 0;
  }
  // ONE control snapshot per frame (latches/mouse consumed once).
  const ctl = devAutopilot
    ? autopilotInput(sim, map, game.nextCheckpoint, totalCheckpoints)
    : input.get();

  if (game.state === 'flying') {
    const prevPos = { x: sim.position.x, y: sim.position.y, z: sim.position.z };
    sim.update(dt, ctl);
    const curPos = { x: sim.position.x, y: sim.position.y, z: sim.position.z };
    checkCollisions(prevPos, curPos);
    if (game.state === 'flying') {
      checkGates(prevPos);
      game.elapsed += dt;
      planeMesh.position.copy(sim.position);
      planeMesh.quaternion.copy(sim.quaternion);
      glow.setPower(sim.thrustPower);
      ui.updateHUD(hudState());
      // Debug panel: live flight data while debug mode is on.
      if (game.debug) {
        const p = sim.position;
        const next = game.nextCheckpoint < totalCheckpoints
          ? map.bridges[game.nextCheckpoint] : null;
        const dist = next
          ? Math.hypot(next.center.x - p.x, next.center.z - p.z).toFixed(0)
          : '--';
        ui.updateDebug([
          `DEBUG  FPS: ${fps.toFixed(0)}`,
          `pos:  ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`,
          `speed: ${sim.speedKmh.toFixed(0)} km/h`,
          `bank: ${(sim.bank * 180 / Math.PI).toFixed(1)} deg`,
          `throttle: ${(sim.throttle * 100).toFixed(0)}%  AB: ${sim.afterburnerState}`,
          `state: ${sim.sinking ? 'sinking' : 'flying'}`,
          `checkpoint: ${game.nextCheckpoint}/${totalCheckpoints}  next bridge: ${dist} m`,
        ]);
      }
    }
  } else if (game.state === 'crashed') {
    // Let the explosion/splash play out, then show the crash screen.
    game.crashTimer -= dt;
    if (game.crashTimer <= 0) {
      const title = game.crashReason === 'water' ? 'Splashed Down!' : 'Crashed!';
      const msg = game.crashReason === 'water'
        ? 'The aircraft went into the lake and sank.'
        : 'The aircraft hit a solid object.';
      ui.showCrash(title, msg);
    }
  }

  // Effects animate in every state except the menu.
  if (game.state !== 'menu') effects.update(dt);

  // Camera runs in every non-menu state so it is ready when flying starts.
  if (game.state !== 'menu') {
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(sim.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(sim.quaternion);
    chase.update(sim.position, forward, up, ctl.yaw, sim.abActive, dt);
  }

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
