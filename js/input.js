// Input: mouse flight controls (pointer lock) + keyboard throttle/afterburner.
//
// Mouse movement steers the aircraft like a flight control column:
//   mouse up   -> pitch up / climb
//   mouse down -> pitch down / descend
//   mouse right/left -> bank and turn left/right (horizontal controls inverted)
// Deltas are accumulated and *consumed* as they are applied to the controls,
// so the pointer never runs out of room (logical re-centring) and the
// aircraft responds smoothly instead of snapping to the cursor.

export const MOUSE_CONFIG = {
  sensitivity: 1 / 220, // control units per pixel of mouse movement
  suppressAfterLock: 0.25, // seconds of ignored input after (re)locking
};

export class Input {
  constructor() {
    this.keys = new Set();
    this.onPause = null;
    this.onRestart = null;
    this.onUnlock = null; // fired when pointer lock is lost mid-flight

    this.abPressed = false; // latched afterburner press (survives short taps)
    this.onDebugToggle = null; // fired when the debug-mode key (\) is pressed

    // Mouse steering accumulators (control units, -1..1 range after clamp).
    this.mPitch = 0;
    this.mYaw = 0;
    this.locked = false;
    this.steeringEnabled = false;
    this.stickPitch = 0;
    this.stickYaw = 0;
    this.suppressUntil = 0; // performance.now() timestamp

    this._mouseHandler = (e) => {
      if (this.steeringEnabled && !this.locked) {
        const axis = value => {
          const magnitude = Math.abs(value);
          return Math.sign(value) * Math.max(0, Math.min(1, (magnitude - 0.08) / 0.65));
        };
        this.stickPitch = -axis((e.clientY / window.innerHeight - 0.5) * 2);
        this.stickYaw = -axis((e.clientX / window.innerWidth - 0.5) * 2);
        return;
      }
      if (!this.locked || performance.now() < this.suppressUntil) return;
      // Mouse up (negative movementY) should pitch UP (positive control).
      this.mPitch += -e.movementY * MOUSE_CONFIG.sensitivity;
      // Horizontal controls inverted: mouse right -> bank left.
      this.mYaw += -e.movementX * MOUSE_CONFIG.sensitivity;
    };
    document.addEventListener('mousemove', this._mouseHandler);
    document.documentElement?.addEventListener('mouseleave', () => {
      if (!this.locked) this.resetMouse();
    });

    document.addEventListener('pointerlockchange', () => {
      const wasLocked = this.locked;
      this.locked = document.pointerLockElement != null;
      if (wasLocked && !this.locked && this.onUnlock) this.onUnlock();
    });

    window.addEventListener('keydown', (e) => {
      if (e.repeat && ['Escape', 'KeyP', 'KeyR', 'Backslash'].includes(e.code)) return;
      this.keys.add(e.code);
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'Space') {
        this.abPressed = true;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.onPause) this.onPause(e.code);
      }
      if (e.code === 'KeyR') {
        if (this.onRestart) this.onRestart();
      }
      if (e.code === 'Backslash') {
        if (this.onDebugToggle) this.onDebugToggle();
      }
      if ((this.locked || this.steeringEnabled) &&
          ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.abPressed = false;
      this.resetMouse();
    });
  }

  // Cursor steering works without requesting browser pointer-lock permission.
  requestLock(element) {
    this.resetMouse();
    this.steeringEnabled = true;
  }

  exitLock() {
    this.steeringEnabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.resetMouse();
  }

  // Logical re-centre: drop all un-applied mouse movement.
  resetMouse() {
    this.mPitch = 0;
    this.mYaw = 0;
    this.stickPitch = 0;
    this.stickYaw = 0;
  }

  resetControls() {
    this.keys.clear();
    this.abPressed = false;
    this.resetMouse();
  }

  // Control snapshot: all values in -1..1 (or boolean).
  get() {
    const k = this.keys;
    const suppressed = performance.now() < this.suppressUntil;

    // Keyboard fallback for pitch/steering.
    let pitch = suppressed ? 0 :
      (k.has('ArrowUp') || k.has('KeyI') ? 1 : 0) -
      (k.has('ArrowDown') || k.has('KeyK') ? 1 : 0);
    // Horizontal controls inverted: A/left steers right, D/right steers left.
    let yaw = suppressed ? 0 :
      (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) -
      (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0);
    if (this.steeringEnabled && !this.locked) {
      pitch += this.stickPitch;
      yaw += this.stickYaw;
    }

    // Mouse steering: clamp the accumulator, apply it, and subtract the
    // applied portion so the control column re-centres logically and the
    // pointer can steer indefinitely.
    if (!suppressed) {
      const mp = Math.max(-1, Math.min(1, this.mPitch));
      const my = Math.max(-1, Math.min(1, this.mYaw));
      pitch += mp;
      yaw += my;
      this.mPitch -= mp;
      this.mYaw -= my;
    }
    pitch = Math.max(-1, Math.min(1, pitch));
    yaw = Math.max(-1, Math.min(1, yaw));

    const throttleDelta = suppressed ? 0 :
      (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const afterburner = this.abPressed ||
      k.has('ShiftLeft') || k.has('ShiftRight') || k.has('Space');
    this.abPressed = false; // consume the latch
    return { throttleDelta, pitch, yaw, afterburner };
  }
}
