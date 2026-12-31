# DECISIONS

## Technology stack

- **Three.js (r160, vendored locally as `js/three.module.js`)** — the standard
  browser 3D engine; WebGL, well-suited to terrain/mesh rendering. Vendored
  (not a CDN link) so the game runs offline with no build step.
- **Vanilla HTML/CSS/JS with ES modules** — required for the interface; no
  framework needed for this scale. No bundler, no dependencies beyond Three.js.
- **Served over HTTP** — ES module imports don't work from `file://`, so the
  project must be served (any static server; `python -m http.server` works).

## Architecture

```
index.html            shell + overlay markup
css/style.css         UI styling
js/three.module.js    vendored engine
js/core/math.js       pure math: noise, seeded RNG, smoothing helpers
js/core/checkpoints.js pure crossing/validation math (gate plane crossing)
js/map.js             PathLine (arc-length polyline), terrain height field,
                     MapGenerator (terrain, lake, 5 bridges, start/finish
                     gates, trees, clouds) — all driven by DEFAULT_MAP_CONFIG
js/core/collision.js  pure collision math: sphere-vs-box, swept terrain /
                     sphere / bridge sampling (no tunnelling at speed)
js/effects.js         explosion particles + flash, water splash, engine glow
js/plane.js           plane mesh + FlightSim: force-based flight model
                     (thrust/drag/gravity/lift+stall, bank-driven turns,
                     afterburner state machine, trim/weathervane stability)
js/autopilot.js       demonstration pilot (shared by tests and ?autopilot=1)
js/camera.js          ChaseCamera: smooth exponential follow-behind/above,
                     look-ahead target, turn lean, afterburner FOV widen
js/input.js           mouse steering (pointer lock, re-centring, suppression)
                     + keyboard fallback + latched afterburner + pause hooks
js/ui.js              DOM overlay manager (menu/HUD/pause/finish/crash)
js/main.js            bootstrap, game-state machine, main loop, gate checking,
                     collision/sinking orchestration, crash screens
start.bat             launcher: replaces previous instance, waits ready,
                     opens browser, clean shutdown with the console
tests/                Node-runnable logic/physics/collision/mouse/autopilot tests
```

## Key decisions

1. **Map is config-driven, not hardcoded.** Everything (waypoints, seed, lake
   width, deck height, bridge fractions, mountain heights, tree/cloud counts)
   lives in `DEFAULT_MAP_CONFIG`. A future procedural map = a new config with
   different waypoints/seed; lake shape, mountain positions/heights, bridge
   locations and path curvature all change from config alone.

2. **Valley via distance-to-path height field.** Terrain height rises with
   distance from the flight-path polyline (smoothstep carve), so the lake
   corridor and mountain walls follow any path shape automatically. Noise
   (seeded fbm) gives irregular peaks. This keeps generation unpredictable
   without a heavy terrain framework.

3. **Checkpoint detection = signed plane crossing.** Each bridge defines a
   gate plane (centre at deck, normal = path tangent). A checkpoint registers
   only when the aircraft's movement segment crosses that plane in the flight
   direction AND the crossing point is below the deck (4 m margin), above
   terrain, and within the bridge's lateral span. This makes skipping
   (flying over, flying backwards, or drifting wide) impossible by design.
   The same math serves the finish gate.

4. **Force-based flight model, tuned forgiving (v2).** Velocity is a vector
   integrated from thrust (along the nose), lift (perpendicular to velocity,
   scaled by airspeed² and an angle-of-attack curve that peaks near stall and
   collapses past it, capped at 1.1 g so climbs stay self-limiting), gravity
   and quadratic drag. Climbing therefore trades speed for altitude and
   diving trades altitude for speed (energy management). Turns are
   *coordinated*: steering commands a bank, and yaw rate follows
   g·tan(bank)/airspeed — no direct heading changes. Stability comes from a
   weak weathercock (nose eases toward the airflow when hands off), pitch-rate
   damping, and a gentle hands-off level-out tendency; stall triggers an
   automatic nose-drop. liftK is calibrated so lift equals weight at the trim
   airspeed (~44 m/s), which makes hands-off cruise stable.

5. **Afterburner is a state machine** (ready → active 5 s → charging 12 s)
   inside FlightSim, with the press latched on keydown so very short taps
   still trigger it. HUD shows state + countdown.

6. **Chase camera is decoupled from the aircraft** (smoothed chase, per the
   requirement): position and look-target each ease exponentially toward
   their targets, drift laterally during turns, and FOV widens under
   afterburner. No cockpit view implemented.

7. **HUD stays out of the way:** translucent corner panels, pointer-events
   disabled, transient centre-bottom messages that fade.

8. **Pure logic isolated for testing.** Crossing/validation math, collision
   math, noise and path geometry have no DOM coupling, so they run under Node.
   `js/input.js` and `js/autopilot.js` are also testable (input via small DOM
   stubs), and the autopilot controller is shared between the headless test
   and the in-browser `?autopilot=1` dev mode — one source of truth.

9. **Mouse steering with pointer lock (v2).** Mouse deltas accumulate into a
   control column; each frame the applied portion is *consumed*, so the column
   re-centres logically and the pointer never runs out of travel. Sensitivity
   maps pixels to control units; a 250 ms suppression window after (re)locking
   prevents jumps on start/resume; pause releases the lock and losing the lock
   mid-flight auto-pauses. Keyboard arrows/A-D remain as a fallback.

10. **Collisions are swept and fatal (v2).** The aircraft is a collision
    sphere; terrain, bridge boxes and tree canopies are tested along the whole
    movement segment (sub-stepped), so high speed cannot tunnel through. Solid
    hits spawn an explosion (fire + smoke + flash) and end the flight with a
    crash screen; lake contact switches the sim to sinking (thrust/lift cut,
    steady descent) with a splash, then a crash screen once submerged.

11. **Bridges span bank-to-bank (v2).** Deck half-span 300 m reaches the
    valley walls in every ridge case; towers extend below the valley floor so
    there are no gaps; deck raised to 48 m giving a 32 m opening above water.
    Checkpoint validation uses the deck/span values from the same config.

12. **Launcher replaces instances safely (v2).** `start.bat` only terminates
    Python `http.server` processes *listening on our port* (checked by name +
    command line), so unrelated servers and browsers are untouched; it polls
    until the server answers before opening the browser; the server is attached
    to the launcher console so closing the window shuts it down cleanly.

13. **Snow and PBR scenery (v3).** Mountains raised (base 120 m, range
    340 m → peaks ~460 m) and terrain coloured per-vertex by height: grass
    in the valley, rock on the slopes, white above the snow line — no shader
    work, stays headless-testable. Materials are a proper PBR set: terrain
    vertex-colour albedo + small procedural canvas grain map (roughness
    0.85, metalness 0); water is a MeshPhysicalMaterial dielectric with a
    clearcoat sheen; bridges use metal steel (metalness 0.85) vs matte
    timber; the aircraft airframe is painted metal with a clearcoat glass
    canopy. Trees stay below the snow line; clouds raised so snow-capped
    tops remain visible.

13. **Demo map curvature smoothed (v2).** Waypoint bends kept ≤~40° so
    bank-limited turns can follow the course at cruise speed — better for both
    the test pilot and human players.
