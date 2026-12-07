// MOTION ARCADE — Shared Phone Gyroscope / Accelerometer Steering Wheel & Flight Yoke Engine
// Gimbal-lock-free 3D gravity vector projection across landscape-left, landscape-right, and portrait.
// Supports iOS 13+ permission prompts, Android sensors, Wake Lock, Fullscreen/Landscape helpers,
// and seamless Keyboard / Touch / Gamepad fallback.

const STORAGE_PREFIX = 'motion_sim_';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

function getScreenAngle() {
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
    this.maxRollDeg = options.maxRollDeg ?? 36;
    this.maxPitchDeg = options.maxPitchDeg ?? 28;
    this.deadzone = options.deadzone ?? 0.04;
    this.sensitivity = this._loadFloat('sensitivity', options.sensitivity ?? 1.0);
    this.invertPitch = this._loadBool('invert_pitch', options.invertPitch ?? false);

    this.sensorActive = false;
    this.hasMotionSamples = false;
    this.hasOrientationSamples = false;
    this.permissionState = 'prompt'; // 'prompt' | 'granted' | 'denied' | 'unsupported'

    // Raw downward gravity vector in screen space (sx: right, sy: up, sz: out of screen)
    this._rawDeviceG = { x: 0, y: -9.81, z: 0 };
    this._gravitySign = 1;
    this._gravitySignLocked = false;

    // Neutral calibration angles (radians)
    this.neutralRollRad = 0;
    this.neutralPitchRad = 0.72; // ~41 deg natural hold
    this.calibrated = false;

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
    this.touchSteerTarget = null; // optional drag steer on desktop/fallback

    this._wakeLock = null;
    this._boundMotion = this._onDeviceMotion.bind(this);
    this._boundOrientation = this._onDeviceOrientation.bind(this);
    this._boundKeyDown = this._onKeyDown.bind(this);
    this._boundKeyUp = this._onKeyUp.bind(this);
    this._boundVisibility = this._onVisibilityChange.bind(this);

    window.addEventListener('keydown', this._boundKeyDown);
    window.addEventListener('keyup', this._boundKeyUp);
    document.addEventListener('visibilitychange', this._boundVisibility);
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
    } catch (err) {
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
    } catch {
      // iOS Safari doesn't support full document fullscreen
    }
    try {
      if (window.screen && window.screen.orientation && window.screen.orientation.lock) {
        await window.screen.orientation.lock('landscape');
      }
    } catch {
      // Orientation lock optional
    }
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
    this._updateAnglesFromDeviceG(true);
  }

  _onDeviceOrientation(e) {
    if (e.beta === null || e.gamma === null) return;
    this.hasOrientationSamples = true;
    // Prefer accelerationIncludingGravity when available because it never gimbal-locks near 90 deg
    if (this.hasMotionSamples) return;

    const betaRad = degToRad(e.beta);
    const gammaRad = degToRad(e.gamma);
    // W3C standardized downward gravity vector in device frame
    this._rawDeviceG.x = Math.sin(gammaRad) * Math.cos(betaRad) * 9.81;
    this._rawDeviceG.y = -Math.sin(betaRad) * 9.81;
    this._rawDeviceG.z = -Math.cos(gammaRad) * Math.cos(betaRad) * 9.81;
    this._gravitySign = 1;
    this._gravitySignLocked = true;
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
    // Portrait
    return { sx: dx, sy: dy, sz: dz };
  }

  _updateAnglesFromDeviceG(autoDetectSign) {
    const { sx, sy, sz } = this._toScreenCoords(
      this._rawDeviceG.x,
      this._rawDeviceG.y,
      this._rawDeviceG.z
    );

    if (autoDetectSign && !this._gravitySignLocked) {
      // When holding phone facing you (vertical to flat), real gravity points down (-sy) and into back (-sz)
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
  }

  calibrate() {
    // Re-evaluate gravity sign using current comfortable facing-user hold
    if (this.hasMotionSamples) {
      this._gravitySignLocked = false;
      this._updateAnglesFromDeviceG(true);
    }
    this.neutralRollRad = this.rawRollRad;
    this.neutralPitchRad = this.rawPitchRad;
    this.calibrated = true;
  }

  _onKeyDown(e) {
    const k = e.key.toLowerCase();
    this.keys.add(k);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
      // Only prevent scroll during active play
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
    return this.sensorActive && (this.hasMotionSamples || this.hasOrientationSamples);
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

      // Mild non-linear response curve for crisp center precision & sharp full lock
      targetSteer = Math.sign(normRoll) * Math.pow(clamp(Math.abs(normRoll), 0, 1), 1.15);
      targetPitch = Math.sign(normPitch) * Math.pow(clamp(Math.abs(normPitch), 0, 1), 1.12);
    }

    // 2. Gamepad API support (Bonus: works with Bluetooth steering wheels / controllers too!)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad) continue;
      if (Math.abs(pad.axes[0] || 0) > 0.08) targetSteer = clamp(pad.axes[0], -1, 1);
      if (Math.abs(pad.axes[1] || 0) > 0.08) targetPitch = clamp(pad.axes[1], -1, 1);
      break;
    }

    // 3. Keyboard overrides (always work on desktop/laptop)
    const left = this.keys.has('arrowleft') || this.keys.has('a');
    const right = this.keys.has('arrowright') || this.keys.has('d');
    const up = this.keys.has('arrowup') || this.keys.has('w');
    const down = this.keys.has('arrowdown') || this.keys.has('s');

    if (left && !right) targetSteer = -1;
    else if (right && !left) targetSteer = 1;

    if (up && !down) targetPitch = -1; // W / Up = nose down (or gas in driving)
    else if (down && !up) targetPitch = 1; // S / Down = pull up (or brake in driving)

    // Optional pointer/touch steer override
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
    if (this._wakeLock) {
      this._wakeLock.release().catch(() => {});
      this._wakeLock = null;
    }
  }
}
