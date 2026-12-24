# F1 GeminiNeon — 2026 Formula 1 Driving Simulator

A 3D browser Formula 1 driving simulator built with **Three.js**, **Vite**, a **240 Hz 4-wheel combined-slip Pacejka physics engine**, custom **WebAudio V6 Turbo / Classic V10 engine synth**, an **F1 2026 broadcast HUD**, **custom livery & helmet Design Studio**, and **real-time Online Multiplayer**.

> **Live game:** https://formula1-gemini-neon.vercel.app
>
> **Working on this project, as a person or an AI?** Start with [AGENTS.md](AGENTS.md) for current state, owner decisions, architecture notes, testing tools, and known traps. Sources and attributions live in [CREDITS.md](CREDITS.md).

## Highlights

- **6 Iconic Circuits:** **Interlagos** (São Paulo), **Imola**, **Silverstone**, **Monza**, **Monaco**, and **Spa-Francorchamps** — smooth Catmull-Rom splines (with Monaco, Monza, Silverstone, and Spa derived from OpenStreetMap data; Spa's hills from surveyed heights), elevation profiles, kerbs, painted & gravel run-offs, animated pit complexes, dynamic racing line (`Off / Corners / Full`), and per-circuit weather (`Sun / Golden / Overcast / Light Rain / Rain / Heavy Rain`) with baked `2048×1024` HalfFloat HDR skies.
- **240 Hz Physics & 2026 FIA Regulations:**
  - Combined-slip Pacejka tire model (`C5 Soft / C4 Medium / C3 Hard / Intermediate / Full Wet`) with thermal windows, asymmetric per-wheel wear & grip cliff (`Off / 1× / 2×`), progressive 4-wheel slide feel, and **`Sim-Fun`** / **`Pro Sim`** handling modes.
  - **Active Aero (`Tab` / `/`):** Dual front + rear movable wing flaps openable on designated straights regardless of gap, auto-closing on braking or zone exit.
  - **Boost & Overtake Mode (`W` / `R-Shift`):** 350 kW MGU-K Boost deployment anywhere, plus full Overtake Mode override (`+220 kW` up to `337 km/h`, slower drain) when within `< 1.0 s` of a rival on Lap 2+.
  - **Slipstream Tow & Dirty Air:** Expanding wake cone with drag reduction, front/rear downforce loss, and wind buffeting audio.
  - **Damage & Stewarding:** Configurable car damage (`None / Low / High`) with wing damage that affects handling, contact debris, and time-penalty stewarding (`Off / Low / High`) with first-incident warnings and track-limits / corner-cut checks.
- **Game Modes & Online Multiplayer:**
  - **Just drive around**, **Time Trial**, **Standing-Start Race** (3–36 laps, `P1–P10` grid selector, 5 red FIA start lights + Launch RPM gauge), **Full Weekend** (qualifying + race), and **Online Multiplayer** rooms (Google Cloud Run 30 Hz binary WebSockets with public/private lobbies, qualifying, adaptive AI fill, paddock chat, and podiums).
  - **4 AI Difficulty Tiers:** `Rookie`, `Club`, `Pro`, and `Legend`, with floating 3-letter driver name tags (`J`) for both AI and online rivals.
  - **Animated Pit Stops (`B`):** Guided `80 km/h` pit limiter, jointed pit crew animation matching your car's team colours, 4 stereo wheel-gun zips, fresh tire compound swap (`1/2/3` for slicks, `4/5` for offline rain tyres), and wing repairs.
  - **Full-Race F1 TV Broadcast Replay (`V`):** Up to 60 min / 36 laps with trackside telephoto cameras, Helicopter, Low Kerb, T-Cam & Chase views, timeline scrubber, pit stop playback, and `0.25×–4×` speeds.
  - **Leaderboards & Cloud Sync:** Public Fastest-Laps board, experience lap counter, session/personal-best ghost car (`G`), and optional Firebase Google sign-in to sync settings, custom designs, and race history.
- **Garage & Design Studio:**
  - Blank-canvas 3D **Livery** and **Helmet** showroom carousels plus a 2×2 **Car & Tires** tuning panel with live balance diagram.
  - Interactive **Design Studio** (`car-studio.html?designer=1`): click directly on the 3D car or helmet to paint panels, pick finishes (`Gloss / Satin / Matte`), apply team or custom sponsor marks, chat with the **Team Designer** (Gemini API), and save up to **12 named custom designs** synced to Home quick-select strips.
- **Accessibility & Controls:**
  - **One-Hand Friendly** keyboard presets (`Arrows` right-hand with `R-Shift` boost & `/` aero; `WASD` left-hand), classic `Q/A + O/P` and `Q/A + ,/.`, fully custom remapping, and a live interactive visual keyboard layout in the Controls modal.
  - **Gamepad** auto-detection and **Phone / Tablet Touch Controls** (left thumb throttle/brake, right thumb steering, double-tap boost/aero).

## Race, practise and review

- **Championship** on Home starts a six-round, device-local season. Choose laps and AI strength, then race Interlagos through Spa. Finish to bank points; leaving a round unfinished lets you retry it. Results use the same penalty-adjusted order as the regular race. The championship does not post to multiplayer or cloud standings.
- **Corner practice** on Home uses the selected circuit and car. Start from a rolling approach, cross the timing gate 110 m before the corner, then compare entry, apex and exit speeds. Retry or select another corner. Practice bests are separate from race records.
- **Lap Lab** in the Escape menu or results compares recorded speed, gear, throttle and braking by distance. Drag the trace to inspect a section. It keeps the last and best valid reference on this device, separated by circuit, handling and wet conditions. Partial traces work before your first complete lap.
- **Highlights** in Replay selects up to ten clips from the recording, with a jump list and camera cuts. You can seek, skip, switch cameras or return to full playback. No video is uploaded.
- **Garage → Audio → Track ambience** adjusts spray, tyre hiss, wind buffeting, kerb impacts and passing cars. The slider is saved on this device.

Run `npm run test:race-features` to check these systems in isolation.

## Wet racing (offline)

Choose **Race setup → Weather**. Light Rain and Rain suggest green intermediates; Heavy Rain suggests blue full wets. You can override the suggestion. In the pits press **B**, then **4** for intermediates or **5** for full wets. Rain races waive the dry two-compound requirement. Weather is fixed for the session. Online rooms keep the existing dry-weather protocol.

The wet assist looks for a less rubbered line without steering into deep water. Compare braking on the usual tyre paths and slightly wider on clean asphalt. Ease off the brake as you turn, and unwind steering before accelerating. Standing water lifts lightly loaded wheels first. The road dries under cover in Monaco. AI rivals can lose time correcting slides or missing their apex; incidents are not guaranteed.

`npm run check` covers wet and dry grip, weather presets, racing guidance, spray geometry and driver behaviour. `npm run test:wet-field` runs 24 five-lap fields with nine simulated rivals per race, without the renderer or player contact solver.

## Renderer and frame rate

Auto tries WebGPU first on supported browsers and falls back to WebGL. **Garage → Graphics → Renderer** saves Auto, WebGPU or WebGL on this device and reloads the game. Explicit `?renderer=webgl` or `?renderer=webgpu` overrides the preference for testing; `?profile=1` defaults to WebGL for the readback benchmark. Press **F** for the actual backend and frame times. After sustained low FPS the game offers a lower preset without interrupting driving. **Keep** dismisses the offer for this page visit. Lite renders at 65% scale with reduced effects. The separate Design Studio uses WebGL in both modes. WebGPU Quality adds near-road grass where appropriate and contact shading. Paint uses soft, weather-based reflections. Both renderers include live wheel speed, gear, brake bias, energy and shift lights.

## Default Controls

Multiple presets are available in **Controls** (including one-hand `Arrows` and `WASD` layouts). Default bindings:

| Key | Action |
| :--- | :--- |
| `Q` / `↑` | Throttle |
| `A` / `↓` | Brake / Reverse (hold when stopped) |
| `O` `P` / `,` `.` / `←` `→` | Steer Left / Right (supports Gamepad & Touch) |
| `Space` | Smart Manual Gear Shift (up / down) |
| `Tab` / `/` / `E` | Active Aero Straight Mode |
| `W` / `R-Shift` | ERS Boost / Overtake Mode |
| `C` | Cycle Camera (`T-CAM`, `COCKPIT`, `CHASE`, `NOSE`, `TRACKSIDE`) |
| `V` | Open / Exit Full-Race F1 TV Replay |
| `B` (`1`/`2`/`3`) | Request Pit Stop / Select Next Tire Compound |
| `G` | Toggle Ghost Car (Lap 2+) |
| `T` | Toggle Live `P1–P10` Standings Tower |
| `J` | Toggle Driver Name Tags (AI & Online) |
| `L` | Cycle Dynamic Racing Line |
| `H` | Toggle Minimal Broadcast HUD |
| `Y` | Cycle Tire Display (`Slim / Full / Off`) |
| `U` | Open / Close Garage |
| `F` | Toggle Frame / GPU Profiler |
| `R` | Reset Car on Track |
| `M` / `K` / `Esc` | Mute Audio / Quick Pause / Pause Menu |
| `Alt + Enter` | Toggle Full Screen |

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

Optional local multiplayer server (auto-connected on localhost):

```bash
cd server && npm install && npm start
```

Optional Team Designer AI chat requires `GEMINI_API_KEY` set in the environment (or Vercel project settings); the click-to-paint **Paint Shop** works without an API key.

## Project Structure

- `index.html` & `src/style.css` — Main menu, HUD, Garage, Controls, Multiplayer overlay, checkered flag board, and replay dock
- `src/main.js` — Main 240 Hz fixed-timestep loop, race/qualifying/pit/stewards/OBB collision managers, and replay director
- `src/physics/f1Physics.js` — 4-wheel combined-slip Pacejka physics, 2026 Active Aero/ERS, slipstream wake, and tire wear
- `src/car/` — Procedural 2026 F1 car (`carModel.js`, `fia2026BodyV2.js`, `refShapeParts.js`), driver body/hands (`driverBody.js`, `driverHand.js`), liveries & decals (`teamDecals.js`), damage (`damage.js`, `damageDirector.js`), AI & ghost (`aiAndGhost.js`), and Design Studio (`customDesign.js`, `carStudio.js`, `designStudio.js`)
- `car-studio.html` & `api/designer.js` — Standalone/embedded 3D Design Studio page and Vercel Gemini Team Designer function
- `src/track/` — Circuit registry (`trackRegistry.js`), spline & racing line (`trackSpline.js`), circuit datasets (`interlagosData.js`, `imolaData.js`, `silverstoneData.js`, `monzaData.js`, `monacoData.js`, `spaData.js`), weather (`circuitWeather.js`), barriers (`barrierLine.js`), and pit paths (`pitLanePath.js`)
- `src/scene/` — Shared world builder (`interlagosWorld.js`), circuit scenery (`*Scenery.js`, `monacoCity.js`), animated pit crew (`pitCrewRig.js`), crash debris (`crashDebris.js`), sky/lighting (`skyAndLighting.js`), textures, and VFX
- `src/race/` — Steward penalties (`stewards.js`) and qualifying (`qualifying.js`)
- `src/net/` & `server/` — Multiplayer WebSocket client/protocol/overlay (`mpClient.js`, `mpProtocol.js`, `mpOverlay.js`), AI + online name tags (`nameTags.js`), and Node.js Cloud Run room server
- `src/ui/` — Broadcast HUD (`hud.js`), main menu (`mainMenu.js`), Garage 3D showroom (`garagePreview.js`), visual keyboard map (`keyboardLayout.js`), fastest-laps board (`fastestLaps.js`), fullscreen (`fullscreen.js`), weather SVGs (`weatherArt.js`), and tab audio (`uiSound.js`)
- `src/input/` & `src/phone.js` — Keybindings (`keyBindings.js`), touch controls (`touchControls.js`), and mobile memory tuning
- `src/audio/f1Audio.js` — Procedural WebAudio `AudioWorklet` V6 Turbo & Classic V10 engine synth, Doppler rivals, tires, wind, and wheel guns
- `src/services/` & `firestore.rules` — Firebase Auth & Firestore profile/leaderboard sync
