// MOTION ARCADE — Procedural Web Audio Simulator Engine (Car V8/Turbo + Fighter Jet Turbine)
// Zero external audio files, instant iOS Safari unlock, shares mute preference with Motion Arcade.

const STORAGE_MUTE_KEY = 'swerve_muted';

export class SimAudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = this._loadMuted();
    this.noiseBuffer = null;

    // Continuous Car Engine nodes
    this.carRunning = false;
    this.carNodes = null;

    // Continuous Jet Engine nodes
    this.jetRunning = false;
    this.jetNodes = null;
  }

  _loadMuted() {
    try {
      return localStorage.getItem(STORAGE_MUTE_KEY) === '1';
    } catch {
      return false;
    }
  }

  isMuted() {
    return this.muted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    try {
      localStorage.setItem(STORAGE_MUTE_KEY, this.muted ? '1' : '0');
    } catch {}
    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, now, 0.03);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.unlock();
      this.click();
    }
    return this.muted;
  }

  vibrate(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch {}
  }

  unlock() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      this.master.connect(this.ctx.destination);
      this._createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  _createNoiseBuffer() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  // ==================== CAR ENGINE (APEX) ====================

  startCarEngine() {
    if (!this.unlock() || this.carRunning) return;
    const ctx = this.ctx;

    const engGain = ctx.createGain();
    engGain.gain.value = 0.001;

    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 260;
    engFilter.Q.value = 2.4;

    // Dual harmonic oscillators for rich V8/sport exhaust growl
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 55;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 110;

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.value = 27.5;

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.55;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.75;

    osc1.connect(engFilter);
    osc2.connect(osc2Gain).connect(engFilter);
    subOsc.connect(subGain).connect(engFilter);
    engFilter.connect(engGain).connect(this.master);

    // Tire screech noise chain
    const screechSrc = ctx.createBufferSource();
    screechSrc.buffer = this.noiseBuffer;
    screechSrc.loop = true;
    const screechFilter = ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 1350;
    screechFilter.Q.value = 6.5;
    const screechGain = ctx.createGain();
    screechGain.gain.value = 0.0001;
    screechSrc.connect(screechFilter).connect(screechGain).connect(this.master);

    // Wind / turbo rush chain
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 480;
    windFilter.Q.value = 0.9;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.0001;
    windSrc.connect(windFilter).connect(windGain).connect(this.master);

    osc1.start();
    osc2.start();
    subOsc.start();
    screechSrc.start();
    windSrc.start();

    this.carNodes = {
      engGain,
      engFilter,
      osc1,
      osc2,
      subOsc,
      screechGain,
      screechFilter,
      screechSrc,
      windGain,
      windFilter,
      windSrc,
    };
    this.carRunning = true;
  }

  updateCarEngine({ rpmNorm = 0.2, speedNorm = 0, driftAmount = 0, nitro = false, paused = false }) {
    if (!this.carRunning || !this.carNodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const n = this.carNodes;

    if (paused) {
      n.engGain.gain.setTargetAtTime(0.0001, now, 0.06);
      n.screechGain.gain.setTargetAtTime(0.0001, now, 0.05);
      n.windGain.gain.setTargetAtTime(0.0001, now, 0.06);
      return;
    }

    const baseFreq = 46 + rpmNorm * 138 + (nitro ? 24 : 0);
    n.osc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
    n.osc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.04);
    n.subOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);

    n.engFilter.frequency.setTargetAtTime(190 + rpmNorm * 820 + (nitro ? 550 : 0), now, 0.05);
    n.engGain.gain.setTargetAtTime(0.11 + rpmNorm * 0.1 + (nitro ? 0.07 : 0), now, 0.05);

    const screechVol = Math.min(0.13, Math.max(0, driftAmount - 0.18) * 0.19);
    n.screechGain.gain.setTargetAtTime(screechVol, now, 0.04);
    n.screechFilter.frequency.setTargetAtTime(1150 + driftAmount * 520, now, 0.05);

    const windVol = Math.min(0.12, speedNorm * speedNorm * 0.09 + (nitro ? 0.06 : 0));
    n.windGain.gain.setTargetAtTime(windVol, now, 0.08);
    n.windFilter.frequency.setTargetAtTime(340 + speedNorm * 900 + (nitro ? 600 : 0), now, 0.08);
  }

  stopCarEngine() {
    if (!this.carRunning || !this.carNodes) return;
    try {
      this.carNodes.osc1.stop();
      this.carNodes.osc2.stop();
      this.carNodes.subOsc.stop();
      this.carNodes.screechSrc.stop();
      this.carNodes.windSrc.stop();
    } catch {}
    this.carNodes = null;
    this.carRunning = false;
  }

  // ==================== JET ENGINE (AERO) ====================

  startJetEngine() {
    if (!this.unlock() || this.jetRunning) return;
    const ctx = this.ctx;

    // Turbine whine
    const turbineOsc = ctx.createOscillator();
    turbineOsc.type = 'sine';
    turbineOsc.frequency.value = 340;

    const turbineOsc2 = ctx.createOscillator();
    turbineOsc2.type = 'triangle';
    turbineOsc2.frequency.value = 170;

    const turbineGain = ctx.createGain();
    turbineGain.gain.value = 0.001;

    turbineOsc.connect(turbineGain);
    turbineOsc2.connect(turbineGain);
    turbineGain.connect(this.master);

    // Broadband jet exhaust roar
    const jetSrc = ctx.createBufferSource();
    jetSrc.buffer = this.noiseBuffer;
    jetSrc.loop = true;

    const jetFilter = ctx.createBiquadFilter();
    jetFilter.type = 'lowpass';
    jetFilter.frequency.value = 500;
    jetFilter.Q.value = 1.2;

    const jetGain = ctx.createGain();
    jetGain.gain.value = 0.001;

    jetSrc.connect(jetFilter).connect(jetGain).connect(this.master);

    // Afterburner low rumble
    const abOsc = ctx.createOscillator();
    abOsc.type = 'sawtooth';
    abOsc.frequency.value = 54;
    const abFilter = ctx.createBiquadFilter();
    abFilter.type = 'lowpass';
    abFilter.frequency.value = 160;
    const abGain = ctx.createGain();
    abGain.gain.value = 0.0001;

    abOsc.connect(abFilter).connect(abGain).connect(this.master);

    turbineOsc.start();
    turbineOsc2.start();
    jetSrc.start();
    abOsc.start();

    this.jetNodes = {
      turbineOsc,
      turbineOsc2,
      turbineGain,
      jetSrc,
      jetFilter,
      jetGain,
      abOsc,
      abFilter,
      abGain,
    };
    this.jetRunning = true;
  }

  updateJetEngine({ speedNorm = 0.4, afterburner = false, airbrake = false, gForce = 1, paused = false }) {
    if (!this.jetRunning || !this.jetNodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const n = this.jetNodes;

    if (paused) {
      n.turbineGain.gain.setTargetAtTime(0.0001, now, 0.06);
      n.jetGain.gain.setTargetAtTime(0.0001, now, 0.06);
      n.abGain.gain.setTargetAtTime(0.0001, now, 0.06);
      return;
    }

    const whineFreq = 260 + speedNorm * 420 + (afterburner ? 160 : 0) - (airbrake ? 70 : 0);
    n.turbineOsc.frequency.setTargetAtTime(whineFreq, now, 0.07);
    n.turbineOsc2.frequency.setTargetAtTime(whineFreq * 0.5, now, 0.07);
    n.turbineGain.gain.setTargetAtTime(0.032 + speedNorm * 0.025, now, 0.06);

    const gBoost = Math.min(0.08, Math.max(0, Math.abs(gForce) - 1.3) * 0.025);
    n.jetFilter.frequency.setTargetAtTime(340 + speedNorm * 850 + (afterburner ? 950 : 0), now, 0.06);
    n.jetGain.gain.setTargetAtTime(0.09 + speedNorm * 0.08 + (afterburner ? 0.11 : 0) + gBoost, now, 0.06);

    n.abGain.gain.setTargetAtTime(afterburner ? 0.11 : 0.0001, now, 0.05);
    n.abOsc.frequency.setTargetAtTime(52 + speedNorm * 24, now, 0.06);
  }

  stopJetEngine() {
    if (!this.jetRunning || !this.jetNodes) return;
    try {
      this.jetNodes.turbineOsc.stop();
      this.jetNodes.turbineOsc2.stop();
      this.jetNodes.jetSrc.stop();
      this.jetNodes.abOsc.stop();
    } catch {}
    this.jetNodes = null;
    this.jetRunning = false;
  }

  // ==================== ONE-SHOT SFX ====================

  click() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.05);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  gearShift() {
    if (this.muted || !this.unlock() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 320;
    filt.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(filt).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + 0.1);
  }

  nearMiss(combo = 1) {
    if (this.muted || !this.unlock() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Doppler pass whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(1400, now);
    filt.frequency.exponentialRampToValueAtTime(240, now + 0.24);
    filt.Q.value = 1.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    src.connect(filt).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + 0.27);

    // Crisp combo ping
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    const pitch = 520 * Math.pow(1.07, Math.min(combo, 10));
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.4, now + 0.12);
    og.gain.setValueAtTime(0.16, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(og).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.16);
    this.vibrate(18);
  }

  ringPass(streak = 1, bullseye = false) {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;
    const root = 440 * Math.pow(1.06, Math.min(streak, 12));
    const notes = bullseye ? [root, root * 1.25, root * 1.5, root * 2] : [root, root * 1.25, root * 1.5];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.045;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.15, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.24);
    });
    this.vibrate(bullseye ? [20, 20, 30] : 22);
  }

  checkpoint() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + i * 0.06;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.32);
    });
    this.vibrate([24, 30, 40]);
  }

  crash() {
    if (this.muted || !this.unlock() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(950, now);
    filt.frequency.exponentialRampToValueAtTime(90, now + 0.42);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(filt).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + 0.46);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.35);
    og.gain.setValueAtTime(0.28, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(og).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.4);
    this.vibrate([60, 40, 80]);
  }

  warningBeep() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(880, now);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  // ==================== EAGLE NATURE WIND & CRY (SOAR) ====================

  startEagleWind() {
    if (!this.unlock() || this.eagleRunning || !this.noiseBuffer) return;
    const ctx = this.ctx;

    // High-altitude alpine rushing wind
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 1.1;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.001;
    windSrc.connect(windFilter).connect(windGain).connect(this.master);

    // Warm harmonic thermal updraft hum
    const thermalOsc = ctx.createOscillator();
    thermalOsc.type = 'sine';
    thermalOsc.frequency.value = 220;
    const thermalOsc2 = ctx.createOscillator();
    thermalOsc2.type = 'triangle';
    thermalOsc2.frequency.value = 330;
    const thermalGain = ctx.createGain();
    thermalGain.gain.value = 0.0001;
    thermalOsc.connect(thermalGain);
    thermalOsc2.connect(thermalGain);
    thermalGain.connect(this.master);

    windSrc.start();
    thermalOsc.start();
    thermalOsc2.start();

    this.eagleNodes = { windSrc, windFilter, windGain, thermalOsc, thermalOsc2, thermalGain };
    this.eagleRunning = true;
  }

  updateEagleWind({ speedNorm = 0.35, inThermal = false, paused = false }) {
    if (!this.eagleRunning || !this.eagleNodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const n = this.eagleNodes;

    if (paused) {
      n.windGain.gain.setTargetAtTime(0.0001, now, 0.07);
      n.thermalGain.gain.setTargetAtTime(0.0001, now, 0.07);
      return;
    }

    const windVol = 0.03 + speedNorm * speedNorm * 0.17;
    n.windGain.gain.setTargetAtTime(windVol, now, 0.08);
    n.windFilter.frequency.setTargetAtTime(260 + speedNorm * 1150, now, 0.08);
    n.windFilter.Q.setTargetAtTime(0.9 + speedNorm * 1.4, now, 0.08);

    n.thermalGain.gain.setTargetAtTime(inThermal ? 0.065 : 0.0001, now, 0.1);
    n.thermalOsc.frequency.setTargetAtTime(inThermal ? 246 : 210, now, 0.12);
    n.thermalOsc2.frequency.setTargetAtTime(inThermal ? 369 : 315, now, 0.12);
  }

  stopEagleWind() {
    if (!this.eagleRunning || !this.eagleNodes) return;
    try {
      this.eagleNodes.windSrc.stop();
      this.eagleNodes.thermalOsc.stop();
      this.eagleNodes.thermalOsc2.stop();
    } catch {}
    this.eagleNodes = null;
    this.eagleRunning = false;
  }

  wingFlap() {
    if (this.muted || !this.unlock() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Soft feathered air-whoosh downstroke
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(420, now);
    filt.frequency.exponentialRampToValueAtTime(110, now + 0.24);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.005, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    src.connect(filt).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + 0.28);
    this.vibrate(10);
  }

  eagleCry() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;
    // Iconic soaring hawk/eagle high descending screech with slight vibrato & rasp
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const filt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(2750, now);
    osc.frequency.exponentialRampToValueAtTime(3250, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(1680, now + 0.72);

    osc2.frequency.setValueAtTime(1375, now);
    osc2.frequency.exponentialRampToValueAtTime(1625, now + 0.12);
    osc2.frequency.exponentialRampToValueAtTime(840, now + 0.72);

    lfo.frequency.value = 26;
    lfoGain.gain.value = 55;
    lfo.connect(lfoGain).connect(osc.frequency);

    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(2600, now);
    filt.frequency.exponentialRampToValueAtTime(1600, now + 0.72);
    filt.Q.value = 3.2;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.07);
    g.gain.setValueAtTime(0.14, now + 0.35);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.76);

    osc.connect(filt);
    osc2.connect(filt);
    filt.connect(g).connect(this.master);

    osc.start(now);
    osc2.start(now);
    lfo.start(now);
    osc.stop(now + 0.78);
    osc2.stop(now + 0.78);
    lfo.stop(now + 0.78);
  }
}
