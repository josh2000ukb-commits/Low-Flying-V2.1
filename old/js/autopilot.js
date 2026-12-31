// Demonstration autopilot: a simple pilot that holds cruise speed, aims at
// the next checkpoint with path lookahead, brakes into corners and compensates
// bank. Used by the headless end-to-end test and by the in-browser dev mode
// (?autopilot=1) so the whole gameplay loop can be verified without a mouse.

import * as THREE from './three.module.js';
import { clamp } from './core/math.js';
import { FLIGHT_CONFIG } from './plane.js';

const BRIDGE_FRACS = [0.18, 0.34, 0.50, 0.66, 0.82]; // mirror of map config

// Returns { throttleDelta, pitch, yaw, afterburner } for sim.update().
export function autopilotInput(sim, map, nextCheckpoint, total) {
  const cfg = FLIGHT_CONFIG;
  const cruiseSpeed = cfg.trimSpeed + 1;

  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(sim.quaternion);
  const curT = map.pathLine.nearestT(sim.position.x, sim.position.z);
  const targetIdx = Math.min(nextCheckpoint, total - 1);
  const bridgeT = BRIDGE_FRACS[targetIdx];
  const bridgePos = map.bridges[targetIdx].center;
  const distToBridge = sim.position.distanceTo(bridgePos);
  const notPassedYet = curT < bridgeT - 0.005;

  // Aim point: always AHEAD on the path (a passed aim point makes the yaw
  // error wrap to ~pi and the pilot spins). Only home onto the bridge when
  // it is close and not yet passed.
  const pathAim = map.pathLine.getPoint(Math.min(curT + 0.10, 1)).clone();
  const aim = (nextCheckpoint < total && notPassedYet && distToBridge < 150)
    ? bridgePos.clone()
    : pathAim;
  aim.y = nextCheckpoint < total ? map.bridges[targetIdx].deckY - 14 : 34;

  const toTarget = aim.clone().sub(sim.position);
  const yawError = Math.atan2(
    forward.z * toTarget.x - forward.x * toTarget.z,
    forward.x * toTarget.x + forward.z * toTarget.z
  );
  const horizDist = Math.hypot(toTarget.x, toTarget.z);

  // Rate controller: command a climb rate toward the aim altitude, damped
  // by vertical speed — steadier than attitude-error feedback.
  const altErr = aim.y - sim.position.y;
  const climbRateCmd = 2.0 * altErr / Math.max(horizDist, 40) - 0.12 * sim.velocity.y;

  // Speed brake into sharp turns: turning rate is g*tan(bank)/v, so slow
  // down before corners (curvature feedforward) — but never below trim speed,
  // where the aircraft sinks in this model.
  const tNow = map.pathLine.getTangent(curT);
  const tAhead = map.pathLine.getTangent(Math.min(curT + 0.08, 1));
  const hNow = Math.atan2(tNow.x, tNow.z);
  const hAhead = Math.atan2(tAhead.x, tAhead.z);
  let dH = hAhead - hNow;
  if (dH > Math.PI) dH -= 2 * Math.PI;
  if (dH < -Math.PI) dH += 2 * Math.PI;
  const brake = Math.max(
    Math.max(0, Math.abs(yawError) - 0.5) * 2,
    Math.min(Math.abs(dH) * 10, 2.5)
  );
  const targetSpeed = Math.max(cruiseSpeed - brake * 8, cfg.trimSpeed - 2);

  // Bank compensation: banked wings lose vertical lift by cos(bank), so the
  // pilot adds nose-up proportional to bank to hold altitude in turns.
  const bankComp = sim.bank * 0.2;
  const authority = clamp(sim.airspeed / 60, 0.12, 1);
  const pitchRate = clamp(climbRateCmd + bankComp * 0.5, -1, 1);

  return {
    throttleDelta: clamp((targetSpeed - sim.airspeed) * 0.15, -1, 1),
    pitch: clamp(pitchRate / (cfg.maxPitchRate * authority), -1, 1),
    yaw: clamp(yawError * 6, -1, 1),
    afterburner: false,
  };
}
