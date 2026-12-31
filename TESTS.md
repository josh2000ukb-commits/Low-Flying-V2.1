# TESTS

Run from the `low-flying-game` folder:

```
node tests/logic.test.mjs      # math + checkpoint + map geometry   (19 tests)
node tests/physics.test.mjs    # flight model behaviour             (17 tests)
node tests/collision.test.mjs  # collision systems                  (15 tests)
node tests/mouse.test.mjs      # mouse steering + pointer lock      (5 tests)
node tests/autopilot.test.mjs  # end-to-end course flight           (assertions)
```

Live browser checks: `start.bat` (or `python -m http.server 8765`) then
http://127.0.0.1:8765/index.html — and `?autopilot=1` for the demo pilot.

## 1. Unit tests — tests/logic.test.mjs — 19/19 PASSED

- **math.js**: clamp bounds; smoothstep endpoints/midpoint; mulberry32
  determinism + range; value-noise determinism/range/locality; fbm range;
  dampFactor bounds and dt-growth.
- **checkpoints.js**: crossing detected only in flight direction; no
  crossing when moving away or staying on one side; crossing point
  interpolated correctly; validateUnderPass accepts under-deck passes and
  rejects deck-grazing, over-deck, below-terrain and out-of-span cases;
  validateFinishPass altitude band + span.
- **map.js**: path length positive; endpoints match; unit tangents;
  distanceTo zero on path; valley floor submerged along the whole path;
  mountains rise well above water off-path; every bridge deck ≥12 m above
  water and sits over the lake; terrain deterministic for the same seed.

## 2. Flight physics — tests/physics.test.mjs — 17/17 PASSED

- **Thrust & drag**: full throttle accelerates toward the thrust/drag
  equilibrium without diving; cutting throttle bleeds speed; top speed
  bounded by the hard clamp.
- **Afterburner**: adds real thrust (faster acceleration); 5 s duration then
  12 s recharge; cannot re-trigger during cooldown; re-arms after cooldown.
- **Energy management**: holding nose-up climbs and *loses* speed; nose-down
  descends and *gains* speed; idle-throttle climb cannot be sustained.
- **Lift & stall**: lift below weight at low speed; lift ≈ weight at trim
  speed; lift collapses in steep dives (negative AoA); nose-level zero
  throttle sinks; stall nose-drop recovery engages.
- **Banking & turns**: steering banks the aircraft and yaw follows the bank;
  releasing steering levels out (directional stability); control authority
  drops at low speed.
- **Water**: enterWater sinks the aircraft steadily and cuts thrust.

## 3. Collisions — tests/collision.test.mjs — 15/15 PASSED

- Sphere-vs-box (inside/outside/corner), bridge local-frame round trip.
- Swept terrain: misses above, hits below, **no tunnelling on a 300 m
  straddling jump**, cruise over the valley safe.
- Swept spheres (trees): canopy hit, miss above, distant trees skipped.
- Swept bridge boxes: under-deck centreline pass clear, deck strike hits,
  far samples skipped, tower strike near the bank hits.

## 4. Mouse controls — tests/mouse.test.mjs — 5/5 PASSED

- All four mouse directions map correctly (up=pitch up, down=pitch down,
  right=bank right, left=bank left).
- Applied mouse motion is consumed so the column re-centres indefinitely.
- Sensitivity scales pixel movement into control units.
- Input suppressed for 250 ms after (re)locking, then resumes.
- Keyboard fallback works alongside the mouse.

## 5. End-to-end autopilot — tests/autopilot.test.mjs — PASSED

Full course flight with the real modules and the shared pilot controller
(js/autopilot.js, same code the in-browser dev mode uses):

- All **5 checkpoints registered in order**, each under the deck
  (y≈32–35 vs deck 48), lateral offsets 0–9 m.
- **FINISH reached** (~55 s course at cruise speed), crash-free.
- Anti-skip: over-deck crossing rejected; backwards crossing never crosses.
- Terrain scenery (v3): highest terrain vertex > 350 m and snow-white via
  vertex colours; valley floor stays green.

## 6. Live browser checks — PASSED

- Menu renders with the mouse-controls instructions; Start Flight begins the
  flight; HUD shows speed/throttle/afterburner/checkpoint dots/time.
- Hands-off cruise is stable at trim speed (161 km/h) — no drift into the
  decks or the lake over 60 s.
- Un-steered flight into terrain produces **Crashed!** screen with Restart /
  Main Menu buttons (collision → explosion → crash-screen pipeline works
  live); Restart resets the game.
- `?autopilot=1` run reached **"Course Complete! Time: 0:55.66"** — the full
  gameplay loop (5 bridges under the decks → finish screen) verified in a
  real browser.
- Visual audit: chase camera shows aircraft from behind/above with wings,
  fuselage and tail; new full-span bridges with arches render correctly.
- Launcher (`start.bat`) tested twice: second run stopped the previous game
  server (verified by PID), left an unrelated Python server on another port
  untouched, and waited for readiness before opening the browser.

## Bugs found and fixed during testing

1. **Afterburner missed on short key taps** — latched on keydown (js/input.js).
2. **Pitch inverted** — rotation about +X sends +Z toward −Y; sign fixed.
3. **Bridge arches far too large** — replaced with two 40 m arches per deck.
4. **Start altitude too high** — grazed bridge decks on the first checkpoint;
   start now deckY − 14 m with trimmed physics holding altitude.
5. **Effects particle leak** — `maxLife` shorthand referenced an undefined
   variable, aborting the frame loop on the first splash/explosion; fixed.
6. **Hands-off climb/sink drift** — neutral equilibrium in climb rate let the
   aircraft drift into decks over a course; fixed with lift calibrated to
   weight at trim speed plus a hands-off level-out tendency.
7. **Autopilot spin** — aiming at a passed point wrapped yaw error to ~π;
   aim is now always ahead on the path.
8. **Demo map kinks** — 66–71° corners were unflyable for bank-limited
   turns; waypoints smoothed to ≤40° bends (also better for human players).

## Coverage note

Mouse pointer lock itself cannot be engaged in the automated preview browser
(embedded stages reject it); the mouse math is unit-tested and the keyboard
fallback was exercised live. Water splash particles were not visually
confirmed live (they share the verified explosion particle code path).
