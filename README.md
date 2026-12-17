# Interlagos F1 2026 — São Paulo GP Driving Simulator

A 3D Formula 1 driving simulator set at **Autódromo José Carlos Pace (Interlagos)** in São Paulo, Brazil (`4.309 km`, 15 turns, counter-clockwise, ~43 m elevation drop), built with **Three.js**, **Vite**, a **240 Hz 4-wheel combined-slip Pacejka physics engine**, custom **WebAudio V6 Turbo / Classic V10 engine synth**, and an **F1 2026 broadcast HUD**.

> **Working on this project, as a person or an AI?** Start with [AGENTS.md](AGENTS.md): current state, decisions, testing and known traps.

## Highlights
- **Interlagos Circuit (`4.309 km`):** Smooth Catmull-Rom spline with elevation profile, kerbs, runoff/gravel traps, two-sided solid pit-lane wall, illuminated pit complex & `BOX #12` stall, grandstands, overhead sponsor bridges, Guarapiranga lakes, São Paulo skyline, dynamic racing line (`Off / Corners / Full`), and baked `2048×1024` HalfFloat HDR sky (`Sun / Golden / Overcast`).
- **240 Hz Physics & 2026 FIA Regulations:**
  - Combined-slip Pacejka tire model (`C5 Soft / C4 Medium / C3 Hard`) with thermal windows, asymmetric per-wheel wear & Pirelli grip cliff (`Off / 1× / 2×`), progressive 4-wheel slide feel, and `Sim-Fun` / `Pro Sim` handling modes.
  - **Active Aero (`Tab` / `E`):** Dual front + rear movable wing flaps openable on designated straights regardless of gap (`SM`), auto-closing on braking or zone exit, with subtle lower-edge green peripheral glow.
  - **Boost & Overtake Mode (`W`):** 350 kW MGU-K Boost deployment anywhere, plus full Overtake Mode override (`+220 kW` up to `337 km/h`, slower drain) when within `< 1.0 s` of a rival on Lap 2+.
  - **Slipstream Tow & Dirty Air:** Expanding wake cone (`-17%` drag tow, `-11%` front / `-5%` rear downforce loss, wind buffeting audio, live HUD pill).
  - **2D Rigid-Body OBB Collisions:** Equal-mass `798 kg` car-to-car impulses with yaw spin torque, AI spin-out/recovery with tire smoke, and contact sparks.
- **Race Modes & Broadcast Experience:**
  - **Standing-Start Grand Prix** (3–36 laps, `P1–P10` grid selector, 5 red FIA start lights + Launch RPM clutch gauge, post-race cooldown auto-drive), **Track Day**, and **Time Trial**.
  - **4 AI Difficulty Tiers:** `Rookie` (~1:25), `Club` (~1:17), `Pro` (~1:11), and `Legend` (~1:07) matched to player aero/braking envelopes.
  - **Playable Pit Stops (`B`):** Guided `80 km/h` pit speed limiter, `2.4 s` animated service with 4 stereo wheel-gun zips, fresh tire compound swap (`1/2/3`).
  - **Full-Race F1 TV Broadcast Replay (`V`):** Chunked `Float32Array` recorder (up to 60 min / 36 laps) with 14 auto-cutting telephoto trackside towers, Helicopter, Low Kerb, T-Cam & Chase views, timeline scrubber, and `0.25×–4×` speeds.
  - **Official F1 Checkered Flag Board:** 6 summary KPIs, `P1–P10` classification, purple/green/yellow per-lap `S1 / S2 / S3` timing sheet + theoretical best (`OPT`), and race/stewards event log.
  - **Ghost Car (`G`):** Session-scoped Lap 2+ hologram + persisted Personal Best & quantized ghost in `localStorage`.
  - **Blind-Spot Proximity Radar** (`Off / Auto / Always On`), live **`P1–P10` Standings Tower (`T`)**, local yellow flags, fair FIA track-limits stewarding (with slow-wide forgiveness & `4.2 s` contact grace), and live **Steering Sensitivity** (`40%–180%`) + **Audio Mixer**.

## Controls
| Key | Action |
| :--- | :--- |
| `Q` / `↑` | Throttle |
| `A` / `↓` | Brake / Reverse (hold when stopped) |
| `,` `.` / `←` `→` | Steer Left / Right (supports Gamepad too) |
| `Space` | Smart Manual Gear Shift (up / down) |
| `Tab` / `E` | Active Aero Straight Mode (`SM`) |
| `W` | ERS Boost / Overtake Mode |
| `C` | Cycle Camera (`T-CAM`, `COCKPIT`, `CHASE`, `NOSE`, `TRACKSIDE`) |
| `V` | Open / Exit Full-Race F1 TV Replay |
| `B` (`1`/`2`/`3`) | Request Pit Stop / Select Next Tire Compound |
| `G` | Toggle Ghost Car (Lap 2+) |
| `T` | Toggle Live `P1–P10` Standings Tower |
| `L` | Cycle Dynamic Racing Line |
| `H` | Toggle Minimal Broadcast HUD |
| `O` | Open / Close Full Car Setup & Audio Mixer |
| `F` | Toggle Frame / GPU Profiler |
| `R` | Reset Car on Track |
| `M` / `P` / `Esc` | Mute Audio / Quick Pause / Pause Menu |

## Quick Start
```bash
npm install
npm run dev
```
Open `http://127.0.0.1:5173/` in your browser. To build for production:
```bash
npm run build
npm run preview
```

## Project Structure
- `index.html` — HUD, title/pause menu, setup drawer, checkered flag board, and replay dock markup
- `src/main.js` — Main 240 Hz fixed-timestep loop, race/pit/track-limits/OBB collision managers, and replay director
- `src/physics/f1Physics.js` — 4-wheel combined-slip Pacejka physics, 2026 aero/ERS, slipstream wake, and tire wear
- `src/car/carModel.js` — Procedural F1 2026 car model, static draw-call batching, recessed carbon cockpit, IK arms, and ghost hologram
- `src/car/aiAndGhost.js` — 9 physics-matched AI rivals (4 tiers), traffic braking, spin recovery, and ghost recorder/player
- `src/track/trackSpline.js` & `src/track/interlagosData.js` — Interlagos `4.309 km` spline, elevation, kerbs, gravel, and corner data
- `src/scene/interlagosWorld.js` — Spatially batched 3D circuit, pit complex, grandstands, skyline, lakes, trees, and racing line
- `src/scene/skyAndLighting.js` — Baked `2048×1024` HalfFloat HDR Rayleigh/Mie sky dome, PMREM reflections, and follow-cam sun shadows
- `src/scene/textures.js` & `src/scene/vfx.js` — Procedural PBR textures, tire smoke, skidmarks, and contact sparks
- `src/audio/f1Audio.js` — Procedural WebAudio `AudioWorklet` V6 Turbo & Classic V10 engine synth, Doppler rivals, tires, wind, and wheel guns
- `src/ui/hud.js` & `src/style.css` — F1 2026 broadcast telemetry HUD, minimap, G-G diagram, proximity radar, and styling
