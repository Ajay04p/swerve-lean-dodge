# MOTION ARCADE — Free On-Device Phone Sensor & Camera Games

A zero-build, zero-backend, mobile-first **free motion arcade website** powered by **Three.js 3D WebGL + phone gyroscope/accelerometer controls** (for TV screen-mirroring) AND **100% on-device MediaPipe Pose tracking**, plus procedural Web Audio synthesis.

**Play Free Live:** https://ajay04p.github.io/swerve-lean-dodge/

## Playable Games

### Phone Sensor 3D Sims (TV Screen-Mirroring Ready)
1. **APEX (`games/apex/`)** — *3D Coastal Highway Steering-Wheel Driving Sim (Three.js)*
   - Cast or mirror your phone screen to a TV/monitor (AirPlay, Chromecast, Smart View, HDMI) and hold your phone sideways like a real steering wheel.
   - Features curving & undulating 3D coastal highways, 4 dynamic time-of-day biomes (*Pacific Coast*, *Golden Canyon*, *Sunset Bay*, *Alpine Twilight*), multi-class traffic, Close-Pass & Slipstream Nitro combos, switchable **Chase / 3D Rotating Steering-Wheel Cockpit / Hood** cameras, **Highway Run** & **Free Cruise** modes, and procedural V8/turbo engine audio.
2. **AERO (`games/aero/`)** — *3D Alpine & Ocean Fighter Jet Flight Sim (Three.js)*
   - Grip your phone like a real flight yoke—tilt left/right to roll and carve banked turns, tilt back/forward to climb & dive through infinite procedural snow-capped mountains, canyons, turquoise fjords, and volumetric clouds.
   - Features switchable **Chase / Fighter Cockpit Glass HUD (live Artificial Horizon, Pitch Ladder, Heading Tape, Target Lock Diamond) / Nose** cameras, 360° Barrel Rolls, Low-Altitude Skim bonuses, Mach Afterburners, **Sky Course** & **Free Flight** modes, and procedural turbine/afterburner audio.

### Camera Motion Games (On-Device MediaPipe Pose)
3. **SLASH (`games/slash/`)** — *Real Human Neon Hologram Laser-Blade Slicer*
   - Uses on-device MediaPipe Pose Segmentation (`outputSegmentationMasks: true`) to remove your room background and place your real live body inside a dark 3D neon dojo as a glowing cyber hologram (*Just Dance / Tron* aesthetic), with switchable **Hologram**, **Real Cutout**, and **Camera** visual modes.
   - Dual plasma blades trail your live hands to cleave flying 3D wireframe polyhedra cleanly in half along your exact blade angle, chain Multi-Slice Blitz combos (`2× SLICE!`, `3× BLITZ!`, `4× ULTRA!`), ignite **Golden Core FRENZY 2×**, and avoid pulsing Red Spike Mines.
   - Includes full Touch / Mouse swipe and Keyboard Practice Mode.
4. **SWERVE (`games/swerve/`)** — *3D Lean & Duck Tunnel*
   - Articulated 3D-grounded runner driven by your live lean, shoulder tilt, arms, and crouch.
   - 4 obstacle patterns (Left Wall, Right Wall, Center Pillar, overhead Plasma Laser Low Beam), collectible Gold Rings, Near-Miss (`CLOSE!`) bonuses, 4 dynamic color Zones, Fever Mode, and 3 shields.
5. **STRIKE (`games/strike/`)** — *3D Hand-Punch & Duck Arena*
   - Tracks your live screen-left (Cyan) and screen-right (Volt) hands as glowing energy gauntlets.
   - Punch rushing 3D crystals, chain `PERFECT!` and `DOUBLE SMASH!` combos, shatter Golden Power Cores, and duck underneath red overhead laser sweeps.
   - Includes full Touch / Mouse (tap & swipe) and Keyboard (`←`/`↑`/`→` punch, `↓`/`Space` duck) Practice Mode.

## Shared On-Device Engine

- **Gimbal-Lock-Free Phone Sensors (`shared/sensors.js`):** Uses 3D gravity vector projection across landscape-left, landscape-right, and portrait with automatic iOS/Android axis calibration, iOS 13+ permission prompts, Screen Wake Lock, Fullscreen/Landscape lock helpers, plus Keyboard & Gamepad fallback.
- **100% On-Device Camera Privacy (`shared/tracker.js`):** Runs MediaPipe Pose Landmarker Lite + Segmentation (`@mediapipe/tasks-vision`) locally via WebAssembly (`GPU` → `CPU` automatic fallback). Video never leaves your phone.
- **Procedural Web Audio (`shared/sim-audio.js` & `shared/audio.js`):** Zero-asset real-time V8 engine, fighter jet turbine/afterburner, and arcade VFX audio synthesizers.

## Repository Structure

```
├── index.html          # Motion Arcade Hub landing page
├── hub.css             # Arcade portal styling
├── hub.js              # Ambient 3D backdrop, high-score sync, shared camera toggle
├── shared/
│   ├── sensors.js      # Shared gimbal-lock-free phone gyroscope/accelerometer wheel & yoke engine
│   ├── sim-audio.js    # Procedural Web Audio V8 car engine & fighter jet turbine synthesizer
│   ├── sim-ui.css      # Shared widescreen TV-cast & simulator HUD styles
│   ├── tracker.js      # Shared MediaPipe Pose + Segmentation Hologram + dual-hand tracking engine
│   ├── audio.js        # Shared Web Audio arcade synth & mobile haptics
│   └── arcade.css      # Shared mobile-first HUD, modals, and VFX styles
└── games/
    ├── apex/           # APEX — 3D Coastal Highway Steering-Wheel Driving Sim (Three.js)
    ├── aero/           # AERO — 3D Alpine & Ocean Fighter Jet Flight Sim (Three.js)
    ├── slash/          # SLASH — Real Human Neon Hologram Laser-Blade Slicer
    ├── swerve/         # SWERVE — 3D Lean & Duck Tunnel
    └── strike/         # STRIKE — 3D Hand-Punch & Duck Arena
```

## Local Development

No build step required:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.
