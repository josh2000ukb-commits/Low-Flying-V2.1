# STATUS

## Current state: COMPLETE — playable demonstration delivered (v3: + snow-capped mountains, PBR materials)

All development stages finished and tested (see TESTS.md).

| Stage | Status | Notes |
|---|---|---|
| 1. Architecture & technology selection | Done | Three.js + vanilla HTML/CSS/JS ES modules. See DECISIONS.md |
| 2. Project setup & basic 3D rendering | Done | WebGL renderer, scene, lights, fog, canvas |
| 3. Environment & demonstration map | Done (v3) | Config-driven generator: meandering valley path, terrain heightfield with **taller mountains (peaks ~460 m) and snow-capped peaks** (height-based vertex colours), lake, trees, clouds |
| 4. Aeroplane model & flight physics | Done (v2) | Force-based model: thrust/drag/gravity/lift with angle-of-attack stall curve, bank-driven coordinated turns, energy management, stall recovery, trim/weathervane stability |
| 5. Controls, throttle, afterburner | Done (v4) | **Mouse steering** (pointer lock, re-centring, sensitivity, start/resume suppression, **horizontal controls inverted** — mouse right banks left, A/← steers right) + W/S throttle + Shift/Space afterburner (5 s burst, 12 s recharge, HUD state + timer, engine glow) + **debug mode** (`\` key or `?debug=1`: green aircraft + live data panel — FPS, position, speed, bank, throttle, AB, checkpoint progress) |
| 6. Bridge checkpoint system | Done (v2) | 5 bridges spanning bank-to-bank at deckY=48 with colliders; signed-plane crossing + under-deck validation; backwards/over-deck passes rejected |
| 7. Gameplay progression & finish | Done | Sequential checkpoints, finish gate, completion screen with time |
| 8. GUI & menus | Done | Main menu, HUD (speed/throttle/AB/stall/checkpoints/time), pause menu, restart, finish screen, **crash screens** (solid / water) with Restart + Main Menu |
| 9. Collisions & effects | Done (v2) | Swept terrain/bridge/tree collision (no tunnelling at speed), water sinking + splash, explosion particles + flash, crash screens |
| 10. Launcher | Done (v3) | `start.bat`: replaces previous instance (only this game's server), no-cache server (`server.py`) so the browser never serves stale files, **prints "V1.0 has loaded." after verifying the badge in the served files**, waits for readiness, opens browser, clean shutdown with console |
| 11. Testing, optimisation, bug fixing | Done (v2) | 56 headless tests across 5 suites + end-to-end autopilot + live browser runs (see TESTS.md) |
| 12. Scenery & PBR materials (v3) | Done | Snow line + rock/grass blending on terrain, procedural albedo grain map, PBR pass over terrain/water/bridges/aircraft (tuned metalness/roughness, clearcoat water + canopy) |

## How to run

**Recommended:** double-click / run `start.bat` in the `low-flying-game` folder.
It stops any previous instance of the game server (only that one), starts a
fresh Python HTTP server, waits until it responds, and opens the game in your
default browser. Closing the launcher window stops the server.

Manual alternative (ES modules require HTTP serving):

```
cd low-flying-game
python -m http.server 8765
```

Then open http://127.0.0.1:8765/index.html

Dev mode: append `?autopilot=1` to the URL to watch the demonstration
autopilot fly the whole course (used for browser verification).

## Known limitations (acceptable for a demonstration)

- Mouse steering could not be exercised in the automated preview browser
  (its embedded stage rejects pointer lock); the mouse math is covered by
  headless unit tests and the keyboard fallback was exercised live.
- Water splash particles share the verified explosion particle path but were
  not visually confirmed in a live browser session.
- No touch/gamepad support.
