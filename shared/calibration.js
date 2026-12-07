// MOTION ARCADE SIM — Interactive Pre-Game Phone Sensor Calibration Wizard + Launch Countdown
// Shared across APEX (Steering Wheel) and AERO (Flight Yoke).

export class SensorCalibrationWizard {
  constructor({ motion, audio, type = 'driving', accent = 'apex', onComplete }) {
    this.motion = motion;
    this.audio = audio;
    this.type = type; // 'driving' | 'flying'
    this.accent = accent; // 'apex' | 'aero'
    this.onComplete = onComplete;

    this.active = false;
    this.autoZeroDone = false;
    this.steadyAccum = 0;
    this.openTime = 0;
    this._raf = null;
    this._lastMs = 0;

    this._buildDOM();
  }

  _buildDOM() {
    const isFlight = this.type === 'flying';

    // Calibration Modal Overlay
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'sim-modal-backdrop cal-backdrop hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', isFlight ? 'Flight Yoke Calibration' : 'Steering Wheel Calibration');

    this.backdrop.innerHTML = `
      <div class="sim-modal cal-modal">
        <div class="modal-header cal-header">
          <div>
            <div class="cal-eyebrow">SENSOR CALIBRATION</div>
            <h2 class="modal-title">${isFlight ? 'CALIBRATE FLIGHT YOKE' : 'CALIBRATE STEERING WHEEL'}</h2>
          </div>
          <span id="cal-status-pill" class="cal-status-pill waiting">CHECKING SENSOR…</span>
        </div>

        <div class="cal-stage">
          <div class="cal-gauge-wrap">
            ${
              isFlight
                ? `
              <div class="cal-horizon-ring" id="cal-horizon-ring">
                <div class="cal-horizon-ball" id="cal-horizon-ball">
                  <div class="cal-horizon-sky"></div>
                  <div class="cal-horizon-line"></div>
                  <div class="cal-horizon-ground"></div>
                </div>
                <div class="cal-horizon-reticle"></div>
              </div>`
                : `
              <div class="cal-wheel-stage">
                <svg id="cal-wheel-svg" class="cal-wheel-svg" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                  <circle cx="60" cy="60" r="48" stroke="#1e293b" stroke-width="14" />
                  <circle cx="60" cy="60" r="48" stroke="#e2e8f0" stroke-width="4" stroke-opacity="0.7" />
                  <path d="M60 6 L60 20" stroke="#ff5a1f" stroke-width="8" stroke-linecap="round" />
                  <path d="M18 60 L44 60 M76 60 L102 60 M60 76 L60 104" stroke="#94a3b8" stroke-width="7" stroke-linecap="round" />
                  <circle cx="60" cy="60" r="14" fill="#0f172a" stroke="#ff6b2b" stroke-width="3" />
                </svg>
                <div class="cal-steer-meter">
                  <span class="cal-meter-tag">LEFT</span>
                  <div class="cal-meter-track">
                    <div class="cal-meter-center"></div>
                    <div id="cal-meter-thumb" class="cal-meter-thumb"></div>
                  </div>
                  <span class="cal-meter-tag">RIGHT</span>
                </div>
              </div>`
            }
          </div>

          <div class="cal-readout-col">
            <p id="cal-instruction" class="cal-instruction">
              Hold your phone sideways in your comfortable ${isFlight ? 'flying' : 'driving'} grip. Hold steady to lock Center (0°), then tilt to test.
            </p>

            <div class="cal-progress-wrap" id="cal-progress-wrap">
              <div class="cal-progress-head">
                <span id="cal-progress-label">HOLD STEADY TO AUTO-ZERO</span>
                <span id="cal-angle-readout" class="tabular">0.0°</span>
              </div>
              <div class="cal-progress-track">
                <div id="cal-progress-fill" class="cal-progress-fill ${this.accent}"></div>
              </div>
            </div>

            <div class="cal-quick-controls">
              <button id="cal-btn-zero" class="toggle-btn cal-zero-btn" type="button">SET CENTER NOW</button>
              <button id="cal-btn-rev-steer" class="toggle-btn" type="button">STEER: NORMAL</button>
              ${
                isFlight
                  ? `<button id="cal-btn-inv-pitch" class="toggle-btn" type="button">PITCH: YOKE</button>`
                  : ''
              }
            </div>

            <div class="cal-sens-row">
              <span class="cal-sens-label">SENSITIVITY</span>
              <input id="cal-sens-range" class="range-input" type="range" min="0.6" max="1.7" step="0.05" value="1.0" />
              <span id="cal-sens-val" class="tabular cal-sens-val">1.0×</span>
            </div>
          </div>
        </div>

        <div class="modal-actions cal-actions">
          <button id="cal-btn-retry-perm" class="secondary-cta hidden" type="button">ENABLE PHONE SENSOR</button>
          <button id="cal-btn-cancel" class="secondary-cta" type="button">BACK</button>
          <button id="cal-btn-go" class="primary-cta ${this.accent}" type="button">
            <span>${isFlight ? 'READY — TAKE OFF' : 'READY — DRIVE NOW'}</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    `;

    // 3-2-1 Launch Countdown Overlay
    this.countdownEl = document.createElement('div');
    this.countdownEl.className = 'cal-countdown hidden';
    this.countdownEl.innerHTML = `
      <div class="cal-countdown-box">
        <div class="cal-countdown-sub">GRIP PHONE STEADY</div>
        <div id="cal-countdown-num" class="cal-countdown-num">3</div>
      </div>
    `;

    const stage = document.getElementById('app') || document.body;
    stage.appendChild(this.backdrop);
    stage.appendChild(this.countdownEl);

    this._bindEvents();
  }

  _bindEvents() {
    this.statusPill = this.backdrop.querySelector('#cal-status-pill');
    this.instructionEl = this.backdrop.querySelector('#cal-instruction');
    this.progressLabel = this.backdrop.querySelector('#cal-progress-label');
    this.angleReadout = this.backdrop.querySelector('#cal-angle-readout');
    this.progressFill = this.backdrop.querySelector('#cal-progress-fill');
    this.wheelSvg = this.backdrop.querySelector('#cal-wheel-svg');
    this.meterThumb = this.backdrop.querySelector('#cal-meter-thumb');
    this.horizonBall = this.backdrop.querySelector('#cal-horizon-ball');

    this.btnZero = this.backdrop.querySelector('#cal-btn-zero');
    this.btnRevSteer = this.backdrop.querySelector('#cal-btn-rev-steer');
    this.btnInvPitch = this.backdrop.querySelector('#cal-btn-inv-pitch');
    this.sensRange = this.backdrop.querySelector('#cal-sens-range');
    this.sensVal = this.backdrop.querySelector('#cal-sens-val');
    this.btnRetryPerm = this.backdrop.querySelector('#cal-btn-retry-perm');
    this.btnCancel = this.backdrop.querySelector('#cal-btn-cancel');
    this.btnGo = this.backdrop.querySelector('#cal-btn-go');

    this.btnZero.addEventListener('click', () => {
      this.audio.click();
      this._lockCenter(true);
    });

    this.btnRevSteer.addEventListener('click', () => {
      this.audio.click();
      this.motion.setInvertSteer(!this.motion.invertSteer);
      this._syncSettingButtons();
    });

    if (this.btnInvPitch) {
      this.btnInvPitch.addEventListener('click', () => {
        this.audio.click();
        this.motion.setInvertPitch(!this.motion.invertPitch);
        this._syncSettingButtons();
      });
    }

    this.sensRange.addEventListener('input', () => {
      this.motion.setSensitivity(parseFloat(this.sensRange.value));
      this._syncSettingButtons();
      // Keep main pause-modal sensitivity input in sync if present
      const other = document.getElementById('input-sens');
      if (other) other.value = String(this.motion.sensitivity);
    });

    this.btnRetryPerm.addEventListener('click', async () => {
      this.audio.click();
      await this.motion.requestPermissionAndStart();
    });

    this.btnCancel.addEventListener('click', () => {
      this.audio.click();
      this.close();
      if (this._onCancel) this._onCancel();
    });

    this.btnGo.addEventListener('click', () => {
      this.audio.click();
      // If user hasn't locked center yet and live sensor is active, capture current angle cleanly
      if (!this.autoZeroDone && this.motion.hasLivePhoneSensor()) {
        this.motion.calibrate();
      }
      this._launchWithCountdown();
    });

    this._syncSettingButtons();
  }

  _syncSettingButtons() {
    this.btnRevSteer.textContent = this.motion.invertSteer ? 'STEER: REVERSED' : 'STEER: NORMAL';
    this.btnRevSteer.classList.toggle('on', this.motion.invertSteer);

    if (this.btnInvPitch) {
      this.btnInvPitch.textContent = this.motion.invertPitch ? 'PITCH: INVERTED' : 'PITCH: YOKE';
      this.btnInvPitch.classList.toggle('on', this.motion.invertPitch);
      const otherInvert = document.getElementById('toggle-invert');
      if (otherInvert) {
        otherInvert.textContent = this.motion.invertPitch ? 'ON' : 'OFF';
        otherInvert.classList.toggle('on', this.motion.invertPitch);
      }
    }

    this.sensRange.value = String(this.motion.sensitivity);
    this.sensVal.textContent = `${this.motion.sensitivity.toFixed(2)}×`;
  }

  _lockCenter(manual = false) {
    const ok = this.motion.calibrate();
    if (ok || manual) {
      this.autoZeroDone = true;
      this.steadyAccum = 1;
      this.progressFill.style.width = '100%';
      this.progressFill.classList.add('locked');
      this.progressLabel.textContent = '✓ CENTER LOCKED — TILT PHONE TO TEST!';
      this.instructionEl.textContent =
        this.type === 'flying'
          ? 'Tilt left/right to roll and pull back/forward to climb & dive. Flip Steer or Pitch below if needed, then Take Off!'
          : 'Turn your phone left & right like a steering wheel to verify direction. Tap Steer: Reversed if mirrored, then Drive!';
      this.audio.ringPass(2, false);
    }
  }

  async open({ onCancel } = {}) {
    this._onCancel = onCancel || null;
    this.active = true;
    this.autoZeroDone = false;
    this.steadyAccum = 0;
    this.openTime = performance.now();
    this._lastMs = this.openTime;

    this.progressFill.style.width = '0%';
    this.progressFill.classList.remove('locked');
    this.progressLabel.textContent = 'HOLD STEADY TO AUTO-ZERO';
    this._syncSettingButtons();
    this.backdrop.classList.remove('hidden');

    // Request permissions right inside user click gesture stack
    await this.motion.requestPermissionAndStart();

    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = requestAnimationFrame((t) => this._tick(t));
  }

  close() {
    this.active = false;
    this.backdrop.classList.add('hidden');
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = null;
    }
  }

  _launchWithCountdown() {
    this.close();
    const numEl = this.countdownEl.querySelector('#cal-countdown-num');
    const subEl = this.countdownEl.querySelector('.cal-countdown-sub');
    this.countdownEl.classList.remove('hidden');

    // Fast 3-2-1 countdown (~1.6s total) so user has both hands settled on phone
    const steps = ['3', '2', '1', 'GO!'];
    let idx = 0;

    const showStep = () => {
      const label = steps[idx];
      numEl.textContent = label;
      numEl.classList.remove('pop');
      void numEl.offsetWidth;
      numEl.classList.add('pop');

      if (label === 'GO!') {
        subEl.textContent = this.type === 'flying' ? 'AFTERBURNERS ENGAGED' : 'FULL THROTTLE';
        this.audio.checkpoint();
        setTimeout(() => {
          this.countdownEl.classList.add('hidden');
          if (this.onComplete) this.onComplete();
        }, 380);
      } else {
        subEl.textContent = this.type === 'flying' ? 'HOLD FLIGHT YOKE LEVEL' : 'HANDS ON STEERING WHEEL';
        this.audio.click();
        idx++;
        setTimeout(showStep, 480);
      }
    };

    showStep();
  }

  _tick(now) {
    if (!this.active) return;
    this._raf = requestAnimationFrame((t) => this._tick(t));
    const dt = Math.min((now - this._lastMs) / 1000, 0.05);
    this._lastMs = now;

    const ctrl = this.motion.update(dt);
    const tel = this.motion.getTelemetry();
    const elapsedSec = (now - this.openTime) / 1000;

    // 1. Update Live Sensor Status Pill
    if (tel.usingSensors) {
      this.statusPill.textContent = `● SENSOR LIVE (${tel.screenAngle}°)`;
      this.statusPill.className = 'cal-status-pill live';
      this.btnRetryPerm.classList.add('hidden');
    } else if (tel.permissionState === 'denied') {
      this.statusPill.textContent = '● SENSOR BLOCKED';
      this.statusPill.className = 'cal-status-pill warn';
      this.btnRetryPerm.classList.remove('hidden');
      this.instructionEl.textContent =
        'Motion sensor access was blocked. Tap "Enable Phone Sensor" (or allow Motion & Orientation in Safari/Chrome settings), or play with Keyboard.';
    } else if (elapsedSec > 1.2) {
      this.statusPill.textContent = '● KEYBOARD / GAMEPAD';
      this.statusPill.className = 'cal-status-pill desktop';
      this.btnRetryPerm.classList.add('hidden');
      if (!this.autoZeroDone) {
        this.progressLabel.textContent = 'DESKTOP MODE — READY';
        this.progressFill.style.width = '100%';
      }
    } else {
      this.statusPill.textContent = '● CONNECTING GYRO…';
      this.statusPill.className = 'cal-status-pill waiting';
    }

    // 2. Auto-Zero Hold-Steady Logic when live phone sensor is active
    if (tel.usingSensors && !this.autoZeroDone) {
      if (tel.steady) {
        this.steadyAccum = Math.min(1, this.steadyAccum + dt / 0.85);
        this.progressLabel.textContent = 'HOLD STEADY… LOCKING CENTER';
      } else {
        this.steadyAccum = Math.max(0, this.steadyAccum - dt * 0.9);
        this.progressLabel.textContent = 'HOLD PHONE STILL FOR 1 SECOND';
      }
      this.progressFill.style.width = `${Math.round(this.steadyAccum * 100)}%`;
      if (this.steadyAccum >= 1) {
        this._lockCenter(false);
      }
    }

    // 3. Update Live Visual Gauge (Driving Wheel vs Flight Artificial Horizon)
    if (this.type === 'driving') {
      const wheelDeg = ctrl.steer * 105;
      if (this.wheelSvg) {
        this.wheelSvg.style.transform = `rotate(${wheelDeg.toFixed(1)}deg)`;
      }
      if (this.meterThumb) {
        const pct = 50 + ctrl.steer * 46;
        this.meterThumb.style.left = `${pct.toFixed(1)}%`;
      }
      const degTxt = tel.usingSensors
        ? `${tel.deltaRollDeg >= 0 ? '+' : ''}${tel.deltaRollDeg.toFixed(1)}°`
        : `${Math.round(ctrl.steer * 100)}%`;
      this.angleReadout.textContent = `STEER ${degTxt}`;
    } else {
      const bankDeg = ctrl.steer * 52;
      const pitchShiftPx = ctrl.pitch * 36;
      if (this.horizonBall) {
        this.horizonBall.style.transform = `rotate(${(-bankDeg).toFixed(1)}deg) translateY(${pitchShiftPx.toFixed(1)}px)`;
      }
      const rTxt = tel.usingSensors ? `${tel.deltaRollDeg >= 0 ? '+' : ''}${tel.deltaRollDeg.toFixed(0)}°` : `${Math.round(ctrl.steer * 100)}%`;
      const pTxt = tel.usingSensors ? `${tel.deltaPitchDeg >= 0 ? '+' : ''}${tel.deltaPitchDeg.toFixed(0)}°` : `${Math.round(ctrl.pitch * 100)}%`;
      this.angleReadout.textContent = `ROLL ${rTxt} · PITCH ${pTxt}`;
    }
  }
}
