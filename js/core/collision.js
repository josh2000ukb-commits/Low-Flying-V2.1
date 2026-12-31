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
  const dx = cur.x - prev.x, dy = cur.y - prev.y, dz = cur.z - prev.z;
  const len2 = dx * dx + dy * dy + dz * dz;
  let first = Infinity;
  for (const c of colliders) {
    const ox = prev.x - c.x, oy = prev.y - c.y, oz = prev.z - c.z;
    const q = ox * ox + oy * oy + oz * oz - (radius + c.r) ** 2;
    if (q <= 0) { first = 0; break; }
    if (!len2) continue;
    const b = ox * dx + oy * dy + oz * dz;
    const discriminant = b * b - len2 * q;
    if (b >= 0 || discriminant < 0) continue;
    const t = (-b - Math.sqrt(discriminant)) / len2;
    if (t >= 0 && t <= 1) first = Math.min(first, t);
  }
  return first === Infinity ? null : {
    x: prev.x + dx * first, y: prev.y + dy * first, z: prev.z + dz * first,
  };
}

// Multi-point sweep against bridge boxes in the bridge's local frame.
// `samples` are world-space points along the movement segment.
export function sweptBridgeHit(samples, bridge, radius) {
  for (const s of samples) {
    const local = toBridgeLocal(s, bridge);
    for (const box of bridge.boxes) {
      if (sphereHitsBox(local, radius, box)) return s;
    }
  }
  return null;
}

// Sweep a sphere along a segment against the bridge's boxes. Distance to
// an axis-aligned box is convex along the segment, so find its minimum.
export function sweptBridgeSegmentHit(prev, cur, bridge, radius) {
  const a = toBridgeLocal(prev, bridge), b = toBridgeLocal(cur, bridge);
  const point = t => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  });
  for (const box of bridge.boxes) {
    if (Math.max(a.x, b.x) < box.cx - box.hx - radius ||
        Math.min(a.x, b.x) > box.cx + box.hx + radius ||
        Math.max(a.y, b.y) < box.cy - box.hy - radius ||
        Math.min(a.y, b.y) > box.cy + box.hy + radius ||
        Math.max(a.z, b.z) < box.cz - box.hz - radius ||
        Math.min(a.z, b.z) > box.cz + box.hz + radius) continue;
    const distance2 = t => {
      const p = point(t);
      return Math.max(Math.abs(p.x - box.cx) - box.hx, 0) ** 2 +
        Math.max(Math.abs(p.y - box.cy) - box.hy, 0) ** 2 +
        Math.max(Math.abs(p.z - box.cz) - box.hz, 0) ** 2;
    };
    let lo = 0, hi = 1;
    for (let i = 0; i < 40; i++) {
      const l = (2 * lo + hi) / 3, r = (lo + 2 * hi) / 3;
      if (distance2(l) < distance2(r)) hi = r;
      else lo = l;
    }
    const t = (lo + hi) / 2;
    if (Math.min(distance2(0), distance2(1), distance2(t)) <= radius * radius) {
      return { x: prev.x + (cur.x - prev.x) * t,
        y: prev.y + (cur.y - prev.y) * t, z: prev.z + (cur.z - prev.z) * t };
    }
  }
  return null;
}
