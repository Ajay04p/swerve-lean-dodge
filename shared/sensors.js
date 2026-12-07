// MOTION ARCADE — Shared Phone Gyroscope / Accelerometer Steering Wheel & Flight Yoke Engine
// Gimbal-lock-free 3D gravity vector projection across landscape-left, landscape-right, and portrait.
// Features rolling-buffer calibration, stability detection, orientation-change handling,
// reverse-steer / invert-pitch persistence, Wake Lock, and Keyboard/Gamepad fallback.

const STORAGE_PREFIX = 'motion_sim_';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

export function getScreenAngle() {
  if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') {
    return ((window.screen.orientation.angle % 360) + 360) % 360;
  }
  if (typeof window.orientation === 'number') {
    return ((window.orientation % 360) + 360) % 360;
  }
  return window.innerWidth > window.innerHeight ? 90 : 0;
}

export function isMobileDevice() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && window.innerWidth <= 1180);
}

export class PhoneMotionController {
  constructor(options = {}) {
    this.maxRollDeg = options.maxRollDeg ?? 34;
    this.maxPitchDeg = options.maxPitchDeg ?? 26;
    this.deadzone = options.deadzone ?? 0.04;
    this.sensitivity = this._loadFloat('sensitivity', options.sensitivity ?? 1.0);
    this.invertSteer = this._loadBool('invert_steer', options.invertSteer ?? false);
    this.invertPitch = this._loadBool('invert_pitch', options.invertPitch ?? false);

    this.sensorActive = false;
    this.hasMotionSamples = false;
    this.hasOrientationSamples = false;
    this.sampleCount = 0;
    this.lastSampleTime = 0;
    this.permissionState = 'prompt'; // 'prompt' | 'granted' | 'denied' | 'unsupported'

    // Raw downward gravity vector in device space
    this._rawDeviceG = { x: 0, y: -9.81, z: 0 };
    this._gravitySign = 1;
    this._gravitySignLocked = false;

    // Rolling ring buffer of recent screen-space angles for jitter-free calibration & stillness detection
    this._recentSamples = [];
    this._maxRecentSamples = 18;

    // Neutral calibration angles (radians)
    this.neutralRollRad = 0;
    this.neutralPitchRad = 0.72;
    this.calibrated = false;
    this._pendingAutoCalibrate = false;

    // Raw & smoothed normalized outputs [-1, 1]
    this.rawRollRad = 0;
    this.rawPitchRad = 0.72;
    this.steer = 0; // -1 left .. +1 right
    this.pitch = 0; // -1 nose down .. +1 nose up
    this.wheelAngleDeg = 0;

    // Keyboard / virtual override state
    this.keys = new Set();
    this.touchBrake = false;
    this.touchGas = false;
    this.touchBoost = false;
    this.touchSteerTarget = null;

    this._wakeLock = null;
    this._boundMotion = this._onDeviceMotion.bind(this);
    this._boundOrientation = this._onDeviceOrientation.bind(this);
    this._boundKeyDown = this._onKeyDown.bind(this);
    this._boundKeyUp = this._onKeyUp.bind(this);
    this._boundVisibility = this._onVisibilityChange.bind(this);
    this._boundOrientationChange = this._onScreenOrientationChange.bind(this);

    window.addEventListener('keydown', this._boundKeyDown);
    window.addEventListener('keyup', this._boundKeyUp);
    document.addEventListener('visibilitychange', this._boundVisibility);
    window.addEventListener('orientationchange', this._boundOrientationChange);
    if (window.screen && window.screen.orientation && window.screen.orientation.addEventListener) {
      window.screen.orientation.addEventListener('change', this._boundOrientationChange);
    }
  }

  _loadFloat(key, fallback) {
    try {
      const v = parseFloat(localStorage.getItem(STORAGE_PREFIX + key));
      return Number.isFinite(v) ? v : fallback;
    } catch {
      return fallback;
    }
  }

  _loadBool(key, fallback) {
    try {
      const v = localStorage.getItem(STORAGE_PREFIX + key);
      if (v === null) return fallback;
      return v === '1';
    } catch {
      return fallback;
    }
  }

  setSensitivity(val) {
    this.sensitivity = clamp(Number(val) || 1.0, 0.55, 1.8);
    try {
      localStorage.setItem(STORAGE_PREFIX + 'sensitivity', String(this.sensitivity));
    } catch {}
  }

  setInvertSteer(invert) {
    this.invertSteer = Boolean(invert);
    try {
      localStorage.setItem(STORAGE_PREFIX + 'invert_steer', this.invertSteer ? '1' : '0');
    } catch {}
  }

  setInvertPitch(invert) {
    this.invertPitch = Boolean(invert);
    try {
      localStorage.setItem(STORAGE_PREFIX + 'invert_pitch', this.invertPitch ? '1' : '0');
    } catch {}
  }

  async requestPermissionAndStart() {
    let granted = false;

    try {
      const needMotionPerm =
        typeof DeviceMotionEvent !== 'undefined' &&
        typeof DeviceMotionEvent.requestPermission === 'function';
      const needOrientPerm =
        typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function';

      if (needMotionPerm || needOrientPerm) {
        let motionRes = 'granted';
        let orientRes = 'granted';
        if (needMotionPerm) {
          motionRes = await DeviceMotionEvent.requestPermission();
        }
        if (needOrientPerm) {
          orientRes = await DeviceOrientationEvent.requestPermission();
        }
        granted = motionRes === 'granted' || orientRes === 'granted';
        this.permissionState = granted ? 'granted' : 'denied';
      } else if (typeof DeviceMotionEvent !== 'undefined' || typeof DeviceOrientationEvent !== 'undefined') {
        granted = true;
        this.permissionState = 'granted';
      } else {
        this.permissionState = 'unsupported';
      }
    } catch {
      this.permissionState = 'denied';
      granted = false;
    }

    if (granted) {
      this.startSensors();
    }

    await this.requestWakeLock();
    return granted;
  }

  startSensors() {
    if (this.sensorActive) return;
    window.addEventListener('devicemotion', this._boundMotion, { passive: true });
    window.addEventListener('deviceorientation', this._boundOrientation, { passive: true });
    this.sensorActive = true;
  }

  stopSensors() {
    if (!this.sensorActive) return;
    window.removeEventListener('devicemotion', this._boundMotion);
    window.removeEventListener('deviceorientation', this._boundOrientation);
    this.sensorActive = false;
  }

  async requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !this._wakeLock) {
        this._wakeLock = await navigator.wakeLock.request('screen');
        this._wakeLock.addEventListener('release', () => {
          this._wakeLock = null;
        });
      }
    } catch {
      // Wake lock optional
    }
  }

  async tryFullscreenLandscape() {
    try {
      const el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) {
        await el.requestFullscreen();
      }
    } catch {}
    try {
      if (window.screen && window.screen.orientation && window.screen.orientation.lock) {
        await window.screen.orientation.lock('landscape');
      }
    } catch {}
  }

  _onScreenOrientationChange() {
    // Re-evaluate gravity sign & clear old samples when phone rotates between portrait/landscape
    this._gravitySignLocked = false;
    this._recentSamples.length = 0;
    this._pendingAutoCalibrate = true;
  }

  _onVisibilityChange() {
    if (document.visibilityState === 'visible' && this.sensorActive) {
      this.requestWakeLock();
    }
  }

  _onDeviceMotion(e) {
    const a = e.accelerationIncludingGravity;
    if (!a || (a.x === null && a.y === null && a.z === null)) return;
    const x = Number(a.x) || 0;
    const y = Number(a.y) || 0;
    const z = Number(a.z) || 0;
    if (Math.hypot(x, y, z) < 1.5) return;

    this._rawDeviceG.x = x;
    this._rawDeviceG.y = y;
    this._rawDeviceG.z = z;
    this.hasMotionSamples = true;
    this.sampleCount++;
    this.lastSampleTime = performance.now();
    this._updateAnglesFromDeviceG(true);
  }

  _onDeviceOrientation(e) {
    if (e.beta === null || e.gamma === null) return;
    this.hasOrientationSamples = true;
    if (this.hasMotionSamples) return;

    const betaRad = degToRad(e.beta);
    const gammaRad = degToRad(e.gamma);
    this._rawDeviceG.x = Math.sin(gammaRad) * Math.cos(betaRad) * 9.81;
    this._rawDeviceG.y = -Math.sin(betaRad) * 9.81;
    this._rawDeviceG.z = -Math.cos(gammaRad) * Math.cos(betaRad) * 9.81;
    this._gravitySign = 1;
    this._gravitySignLocked = true;
    this.sampleCount++;
    this.lastSampleTime = performance.now();
    this._updateAnglesFromDeviceG(false);
  }

  _toScreenCoords(dx, dy, dz) {
    const angle = getScreenAngle();
    if (angle === 90) {
      // Landscape-left (earpiece on left, USB on right)
      return { sx: -dy, sy: dx, sz: dz };
    }
    if (angle === 270) {
      // Landscape-right (earpiece on right, USB on left)
      return { sx: dy, sy: -dx, sz: dz };
    }
    if (angle === 180) {
      return { sx: -dx, sy: -dy, sz: dz };
    }
    return { sx: dx, sy: dy, sz: dz };
  }

  _updateAnglesFromDeviceG(autoDetectSign) {
    const { sx, sy, sz } = this._toScreenCoords(
      this._rawDeviceG.x,
      this._rawDeviceG.y,
      this._rawDeviceG.z
    );

    if (autoDetectSign && !this._gravitySignLocked) {
      // When facing user (vertical to flat), real downward gravity has sy <= 0 and sz <= 0
      this._gravitySign = sy + sz > 0 ? -1 : 1;
      this._gravitySignLocked = true;
    }

    const gx = sx * this._gravitySign;
    const gy = sy * this._gravitySign;
    const gz = sz * this._gravitySign;

    // Roll angle (steering wheel rotation): + when turning clockwise (right edge dips down)
    const rollDenom = Math.max(0.25, Math.hypot(gy, gz));
    this.rawRollRad = Math.atan2(gx, rollDenom);

    // Pitch angle (flight yoke): + when pulling top of phone toward you, - when pushing away
    this.rawPitchRad = Math.atan2(-gz, Math.max(0.05, -gy));

    // Store in rolling buffer for jitter-free averaged calibration & stillness detection
    this._recentSamples.push({ roll: this.rawRollRad, pitch: this.rawPitchRad });
    if (this._recentSamples.length > this._maxRecentSamples) {
      this._recentSamples.shift();
    }

    // Complete deferred auto-calibration once we have a few clean live samples
    if (this._pendingAutoCalibrate && this._recentSamples.length >= 6) {
      this._pendingAutoCalibrate = false;
      this.calibrate();
    }
  }

  isSteady() {
    if (this._recentSamples.length < 8) return false;
    let minR = Infinity;
    let maxR = -Infinity;
    let minP = Infinity;
    let maxP = -Infinity;
    for (const s of this._recentSamples) {
      if (s.roll < minR) minR = s.roll;
      if (s.roll > maxR) maxR = s.roll;
      if (s.pitch < minP) minP = s.pitch;
      if (s.pitch > maxP) maxP = s.pitch;
    }
    // Held within ~3.8 degrees of motion across recent samples
    return (maxR - minR) < 0.068 && (maxP - minP) < 0.068;
  }

  calibrate() {
    if (!this.hasLivePhoneSensor()) {
      // No sensor data yet — defer calibration automatically to the first arriving batch of live samples
      this._pendingAutoCalibrate = true;
      return false;
    }

    if (this.hasMotionSamples) {
      this._gravitySignLocked = false;
      this._updateAnglesFromDeviceG(true);
    }

    if (this._recentSamples.length >= 3) {
      let sumR = 0;
      let sumP = 0;
      for (const s of this._recentSamples) {
        sumR += s.roll;
        sumP += s.pitch;
      }
      this.neutralRollRad = sumR / this._recentSamples.length;
      this.neutralPitchRad = sumP / this._recentSamples.length;
    } else {
      this.neutralRollRad = this.rawRollRad;
      this.neutralPitchRad = this.rawPitchRad;
    }

    this.calibrated = true;
    this._pendingAutoCalibrate = false;
    return true;
  }

  getTelemetry() {
    const deltaRollDeg = ((this.rawRollRad - this.neutralRollRad) * 180) / Math.PI;
    const deltaPitchDeg = ((this.rawPitchRad - this.neutralPitchRad) * 180) / Math.PI;
    return {
      usingSensors: this.hasLivePhoneSensor(),
      source: this.hasMotionSamples ? 'motion' : this.hasOrientationSamples ? 'orientation' : 'none',
      permissionState: this.permissionState,
      calibrated: this.calibrated,
      steady: this.isSteady(),
      screenAngle: getScreenAngle(),
      deltaRollDeg: this.invertSteer ? -deltaRollDeg : deltaRollDeg,
      deltaPitchDeg: this.invertPitch ? -deltaPitchDeg : deltaPitchDeg,
      steer: this.steer,
      pitch: this.pitch,
    };
  }

  _onKeyDown(e) {
    const k = e.key.toLowerCase();
    this.keys.add(k);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
      if (document.body.dataset.playing === '1') {
        e.preventDefault();
      }
    }
  }

  _onKeyUp(e) {
    this.keys.delete(e.key.toLowerCase());
  }

  isKeyDown(key) {
    return this.keys.has(key.toLowerCase());
  }

  hasLivePhoneSensor() {
    return (
      this.sensorActive &&
      (this.hasMotionSamples || this.hasOrientationSamples) &&
      performance.now() - this.lastSampleTime < 2500
    );
  }

  update(dt) {
    const alpha = 1 - Math.exp(-Math.max(0.001, dt) / 0.055);
    let targetSteer = 0;
    let targetPitch = 0;

    // 1. Live phone motion sensor
    if (this.hasLivePhoneSensor()) {
      const deltaRollDeg = ((this.rawRollRad - this.neutralRollRad) * 180) / Math.PI;
      const deltaPitchDeg = ((this.rawPitchRad - this.neutralPitchRad) * 180) / Math.PI;

      let normRoll = (deltaRollDeg / this.maxRollDeg) * this.sensitivity;
      let normPitch = (deltaPitchDeg / this.maxPitchDeg) * this.sensitivity;

      if (Math.abs(normRoll) < this.deadzone) {
        normRoll = 0;
      } else {
        normRoll = Math.sign(normRoll) * ((Math.abs(normRoll) - this.deadzone) / (1 - this.deadzone));
      }

      if (Math.abs(normPitch) < this.deadzone) {
        normPitch = 0;
      } else {
        normPitch = Math.sign(normPitch) * ((Math.abs(normPitch) - this.deadzone) / (1 - this.deadzone));
      }

      targetSteer = Math.sign(normRoll) * Math.pow(clamp(Math.abs(normRoll), 0, 1), 1.15);
      targetPitch = Math.sign(normPitch) * Math.pow(clamp(Math.abs(normPitch), 0, 1), 1.12);

      if (this.invertSteer) {
        targetSteer = -targetSteer;
      }
    }

    // 2. Gamepad API support
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad) continue;
      if (Math.abs(pad.axes[0] || 0) > 0.08) targetSteer = clamp(pad.axes[0], -1, 1);
      if (Math.abs(pad.axes[1] || 0) > 0.08) targetPitch = clamp(pad.axes[1], -1, 1);
      break;
    }

    // 3. Keyboard overrides
    const left = this.keys.has('arrowleft') || this.keys.has('a');
    const right = this.keys.has('arrowright') || this.keys.has('d');
    const up = this.keys.has('arrowup') || this.keys.has('w');
    const down = this.keys.has('arrowdown') || this.keys.has('s');

    if (left && !right) targetSteer = -1;
    else if (right && !left) targetSteer = 1;

    if (up && !down) targetPitch = -1;
    else if (down && !up) targetPitch = 1;

    if (this.touchSteerTarget !== null) {
      targetSteer = clamp(this.touchSteerTarget, -1, 1);
    }

    if (this.invertPitch) {
      targetPitch = -targetPitch;
    }

    this.steer += (clamp(targetSteer, -1, 1) - this.steer) * alpha;
    this.pitch += (clamp(targetPitch, -1, 1) - this.pitch) * alpha;
    this.wheelAngleDeg = this.steer * 105;

    return {
      steer: this.steer,
      pitch: this.pitch,
      gas: this.touchGas || this.keys.has('arrowup') || this.keys.has('w'),
      brake: this.touchBrake || this.keys.has('arrowdown') || this.keys.has('s'),
      boost: this.touchBoost || this.keys.has(' ') || this.keys.has('shift'),
      wheelAngleDeg: this.wheelAngleDeg,
      usingSensors: this.hasLivePhoneSensor(),
    };
  }

  destroy() {
    this.stopSensors();
    window.removeEventListener('keydown', this._boundKeyDown);
    window.removeEventListener('keyup', this._boundKeyUp);
    document.removeEventListener('visibilitychange', this._boundVisibility);
    window.removeEventListener('orientationchange', this._boundOrientationChange);
    if (window.screen && window.screen.orientation && window.screen.orientation.removeEventListener) {
      window.screen.orientation.removeEventListener('change', this._boundOrientationChange);
    }
    if (this._wakeLock) {
      this._wakeLock.release().catch(() => {});
      this._wakeLock = null;
    }
  }
}
