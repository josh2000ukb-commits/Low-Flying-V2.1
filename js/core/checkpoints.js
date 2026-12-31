// Pure checkpoint-crossing math — no DOM or Three.js dependencies (unit-testable in Node).
// Points are plain objects {x, y, z}; normals are unit vectors {x, y, z}.

// Distance from the gate centre along its horizontal crossbar.
export function gateLateralOffset(point, gate) {
  return Math.abs((point.x - gate.center.x) * gate.normal.z -
    (point.z - gate.center.z) * gate.normal.x);
}

// Signed-crossing test.
// Returns { crossed, point } where `crossed` is true when the segment
// prev -> cur moves from the negative side of the gate plane (through p0
// with unit normal n) to the positive side, i.e. the aircraft flew
// *through* the gate in the intended direction. `point` is where the
// segment intersected the plane.
export function crossedPlane(prev, cur, p0, n) {
  const sPrev = (prev.x - p0.x) * n.x + (prev.y - p0.y) * n.y + (prev.z - p0.z) * n.z;
  const sCur = (cur.x - p0.x) * n.x + (cur.y - p0.y) * n.y + (cur.z - p0.z) * n.z;
  if (sPrev < 0 && sCur >= 0) {
    const t = sPrev / (sPrev - sCur); // 0..1 along the segment
    return {
      crossed: true,
      point: {
        x: prev.x + (cur.x - prev.x) * t,
        y: prev.y + (cur.y - prev.y) * t,
        z: prev.z + (cur.z - prev.z) * t,
      },
    };
  }
  return { crossed: false, point: null };
}

// A bridge checkpoint only counts when the aircraft passes UNDER the deck:
//  - below the deck (with a small margin so grazing the deck doesn't count),
//  - above the terrain surface,
//  - within the lateral span of the bridge over the lake.
export function validateUnderPass(point, terrainHeight, deckY, lateralOffset, halfSpan) {
  const margin = 4;
  return (
    point.y < deckY - margin &&
    point.y > terrainHeight - 0.5 &&
    lateralOffset <= halfSpan
  );
}

// The finish gate accepts a pass anywhere in a sensible flight band
// (no deck to pass under), within the lateral span.
export function validateFinishPass(point, lateralOffset, halfSpan) {
  return point.y > 2 && point.y < 200 && lateralOffset <= halfSpan;
}
