// UI layer: main menu, HUD, pause menu, finish screen, crash screen.
// The HUD is deliberately light (corner panels) so it never blocks the view.

export class UI {
  constructor() {
    this.el = {
      menu: document.getElementById('menu'),
      hud: document.getElementById('hud'),
      pause: document.getElementById('pause'),
      finish: document.getElementById('finish'),
      crash: document.getElementById('crash'),
      startBtn: document.getElementById('start-btn'),
      resumeBtn: document.getElementById('resume-btn'),
      pauseRestartBtn: document.getElementById('pause-restart-btn'),
      finishRestartBtn: document.getElementById('finish-restart-btn'),
      crashRestartBtn: document.getElementById('crash-restart-btn'),
      crashMenuBtn: document.getElementById('crash-menu-btn'),
      crashTitle: document.getElementById('crash-title'),
      crashMessage: document.getElementById('crash-message'),
      speed: document.getElementById('hud-speed'),
      throttleFill: document.getElementById('hud-throttle-fill'),
      throttlePct: document.getElementById('hud-throttle-pct'),
      abState: document.getElementById('hud-ab-state'),
      abTimer: document.getElementById('hud-ab-timer'),
      stall: document.getElementById('hud-stall'),
      checkpointLabel: document.getElementById('hud-checkpoint'),
      checkpointDots: document.getElementById('hud-dots'),
      time: document.getElementById('hud-time'),
      message: document.getElementById('hud-message'),
      finishTime: document.getElementById('finish-time'),
      debugPanel: document.getElementById('debug-panel'),
    };
    this.messageTimer = 0;
    this.lastMessage = null;
    this.debugOn = false;

    // Build checkpoint dots once.
    this.el.checkpointDots.innerHTML = '';
    this.dots = [];
    for (let i = 0; i < 5; i++) {
      const dot = document.createElement('span');
      dot.className = 'dot';
      this.el.checkpointDots.appendChild(dot);
      this.dots.push(dot);
    }
  }

  // screen: 'menu' | 'game' | 'pause' | 'finish' | 'crash'
  showScreen(screen) {
    this.el.menu.style.display = screen === 'menu' ? 'flex' : 'none';
    this.el.hud.style.display = screen === 'game' || screen === 'pause' ? 'block' : 'none';
    this.el.pause.style.display = screen === 'pause' ? 'flex' : 'none';
    this.el.finish.style.display = screen === 'finish' ? 'flex' : 'none';
    this.el.crash.style.display = screen === 'crash' ? 'flex' : 'none';
    // Debug panel only shows while actively flying (and only if enabled).
    this.el.debugPanel.style.display =
      screen === 'game' && this.debugOn ? 'block' : 'none';
  }

  // Toggle the debug panel (key: \). Returns the new state.
  setDebug(on) {
    this.debugOn = on;
    // Immediate feedback even before the first flight fills in real data.
    if (on && !this.el.debugPanel.textContent) {
      this.el.debugPanel.textContent =
        'DEBUG MODE ON\n(flight data appears once flying)';
    }
    this.el.debugPanel.style.display = on ? 'block' : 'none';
    return on;
  }

  // Fill the debug panel with live flight data (array of lines).
  updateDebug(lines) {
    this.el.debugPanel.textContent = lines.join('\n');
  }

  // Crash screen content (solid-object crash or water splash-down).
  showCrash(title, message) {
    this.el.crashTitle.textContent = title;
    this.el.crashMessage.textContent = message;
    this.showScreen('crash');
  }

  // state: { speedKmh, throttle, abState, abTimer, nextCheckpoint, total,
  //          elapsed, stalled, message? }
  updateHUD(state) {
    this.el.speed.textContent = `${Math.round(state.speedKmh)} km/h`;
    const pct = Math.round(state.throttle * 100);
    this.el.throttleFill.style.width = `${pct}%`;
    this.el.throttlePct.textContent = `${pct}%`;

    const ab = state.abState;
    this.el.abState.textContent =
      ab === 'active' ? 'AFTERBURNER' : ab === 'charging' ? 'CHARGING' : 'READY';
    this.el.abState.className = 'ab-' + ab;
    this.el.abTimer.textContent =
      ab === 'active' ? `${state.abTimer.toFixed(1)}s left`
      : ab === 'charging' ? `${state.abTimer.toFixed(1)}s`
      : 'Shift / Space';

    this.el.checkpointLabel.textContent =
      state.nextCheckpoint >= state.total
        ? 'Head for FINISH!'
        : `Checkpoint ${state.nextCheckpoint + 1} of ${state.total} — pass under ${['1st', '2nd', '3rd', '4th', '5th'][state.nextCheckpoint]} bridge`;
    this.dots.forEach((dot, i) => {
      dot.className = i < state.nextCheckpoint ? 'dot done' : 'dot';
    });

    const t = state.elapsed;
    const mm = Math.floor(t / 60);
    const ss = (t % 60).toFixed(1).padStart(4, '0');
    this.el.time.textContent = `${mm}:${ss}`;

    // Stall warning: flash while airspeed is near/below stall speed.
    this.el.stall.style.display = state.stalled ? 'block' : 'none';

    // Transient HUD messages: show on change, fade after 3 s.
    if (state.message && state.message !== this.lastMessage) {
      this.lastMessage = state.message;
      this.el.message.textContent = state.message;
      this.el.message.style.opacity = '1';
      this.messageTimer = 3;
    } else if (this.messageTimer > 0) {
      this.messageTimer -= 1 / 60; // approximated per frame
      if (this.messageTimer <= 0) {
        this.el.message.style.opacity = '0';
        this.lastMessage = null;
      }
    }
  }

  setFinishTime(elapsed) {
    const mm = Math.floor(elapsed / 60);
    const ss = (elapsed % 60).toFixed(2).padStart(5, '0');
    this.el.finishTime.textContent = `Time: ${mm}:${ss}`;
  }
}
