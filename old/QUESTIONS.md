# QUESTIONS (non-blocking)

Decisions I made without asking, recorded here in case you want them changed:

1. **Missed checkpoints are retryable.** If you fly over or wide of a bridge,
   it simply doesn't register and you can loop back / re-approach. The
   alternative (auto-fail or teleport) felt harsher for a demo.
2. **Stall is modelled but forgiving.** Below ~32 m/s lift collapses and the
   aircraft sinks with an automatic nose-drop recovery; hands-off cruise is
   held stable at the trim airspeed. A harsher stall (wing drop, departure)
   was rejected for playability.
3. **Afterburner key is Shift *or* Space** (Space is also the conventional
   "action" key). Easy to change in js/input.js if you prefer one.
4. **Course length**: ~55 s at cruise speed. Longer/shorter is a config change
   (waypoints/spacing in DEFAULT_MAP_CONFIG).
5. **Restart (R) works from pause, finish and crash screens**, not mid-flight,
   to avoid accidental resets.
6. **Crash ends the flight immediately** (no mid-air recovery), with Restart /
   Main Menu on the crash screen. A "you nearly crashed" warning system could
   be added later.
7. **`?autopilot=1` dev mode ships in the game folder** so the whole course can
   be watched/verified in a browser; remove the flag check in js/main.js if you
   don't want it visible to players.

Nothing here blocks the current deliverable.
