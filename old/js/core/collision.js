// Pure collision-detection helpers — no DOM/Three.js coupling beyond plain
// numbers (unit-testable in Node). The aircraft is approximated by a sphere
// of AIRCRAFT_RADIUS metres for collision purposes.

export const AIRCRAFT_RADIUS = 6; // ~ wingspan/fuselage envelope (m)

// Sphere (centre + radius) vs axis-aligned box (centre + half-extents),
// all in the SAME coordinate space (e.g. a bridge's local frame).
export function sphereHitsBox(center, radius, box) {
  const dx = Math.max(Math.abs(center.x - box.cx) - box.hx, 0);
  const dy = Math.max(Math.abs(center.y - box.cy) - box.hy, 0);
  const dz = Math.max(Math.abs(center.z - box.cz) - box.hz, 0);
  return dx * dx + dy * dy + dz * dz <= radius * radius;
}

// World point -> bridge local frame. Bridges are rotated about Y by `yaw`
// (local +Z maps to world (sin yaw, 0, cos yaw)), so the inverse rotation is:
export function toBridgeLocal(pos, bridge) {
  const dx = pos.x - bridge.x;
  const dz = pos.z - bridge.z;
  const s = Math.sin(bridge.yaw);
  const c = Math.cos(bridge.yaw);
  return { x: dx * c - dz * s, y: pos.y, z: dx * s + dz * c };
}

// Swept terrain hit: sample along the movement segment (finer than the
// aircraft radius) and report the first sample whose underside dips below
// the terrain surface. This prevents tunnelling at high speed.
export function sweptTerrainHit(prev, cur, heightAt, radius, maxSamples = 48) {
  const dist = Math.hypot(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z);
  const step = Math.max(radius * 0.75, 1);
  const steps = Math.min(maxSamples, Math.max(2, Math.ceil(dist / step)));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = prev.x + (cur.x - prev.x) * t;
    const y = prev.y + (cur.y - prev.y) * t;
    const z = prev.z + (cur.z - prev.z) * t;
    if (y - radius * 0.4 < heightAt(x, z)) return { x, y, z };
  }
  return null;
}

// Swept sphere-vs-spheres (tree canopies etc.). `colliders` entries are
// {x, y, z, r}. A broad-phase bounding box skips far-away trees.
export function sweptSphereHit(prev, cur, colliders, radius, maxSamples = 32) {
  const dist = Math.hypot(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z);
  const steps = Math.min(maxSamples, Math.max(2, Math.ceil(dist / Math.max(radius, 2))));
  const loX = Math.min(prev.x, cur.x) - radius - 30;
  const hiX = Math.max(prev.x, cur.x) + radius + 30;
  const loZ = Math.min(prev.z, cur.z) - radius - 30;
  const hiZ = Math.max(prev.z, cur.z) + radius + 30;
  const near = colliders.filter((c) =>
    c.x >= loX && c.x <= hiX && c.z >= loZ && c.z <= hiZ
  );
  if (near.length === 0) return null;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = prev.x + (cur.x - prev.x) * t;
    const y = prev.y + (cur.y - prev.y) * t;
    const z = prev.z + (cur.z - prev.z) * t;
    for (const c of near) {
      const dx = x - c.x, dy = y - c.y, dz = z - c.z;
      const rr = radius + c.r;
      if (dx * dx + dy * dy + dz * dz <= rr * rr) return { x, y, z };
    }
  }
  return null;
}

// Multi-point sweep against bridge boxes in the bridge's local frame.
// `samples` are world-space points along the movement segment.
export function sweptBridgeHit(samples, bridge, radius) {
  const nearDist = Math.hypot(samples[0].x - bridge.x, samples[0].z - bridge.z);
  if (nearDist > bridge.halfSpan + 60) return null; // broad phase
  for (const s of samples) {
    const local = toBridgeLocal(s, bridge);
    for (const box of bridge.boxes) {
      if (sphereHitsBox(local, radius, box)) return s;
    }
  }
  return null;
}
