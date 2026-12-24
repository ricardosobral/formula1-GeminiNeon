# Project memory for AI assistants

Read this before changing anything. It holds what the code does not tell you: where the project stands, what the owner
has decided, how to test, and which mistakes have already been made. `README.md` describes the features, `CREDITS.md` the
sources. Last updated **2026-12-22**.

**Keep it current:** when you finish a piece of work, correct what has changed here. Never put keys, e-mail addresses or
other personal details in it.

## Where things stand

F1 GeminiNeon is a browser Formula 1 game: Three.js r172, Vite 6, plain JavaScript modules, no framework. Nearly
everything (cars, circuits, textures, sounds) is generated in code; the one model file is the Senna helmet.

- **Live game:** https://formula1-gemini-neon.vercel.app, deployed from `main`. The owner shares this link with friends.
- **Live multiplayer server:** Google Cloud Run, running `server/` as of `abc8584`.
- **Circuits:** Interlagos, Imola, Silverstone, Monza, Monaco, Spa-Francorchamps.
- **Sessions:** just drive around, time trial, race, full weekend (qualifying, then race), and online rooms.

Most recent work, newest first:

**Race modes and analysis (2026-12-24)** — Championship, corner practice, Lap Lab, replay highlights and track ambience live in `src/race`, `src/ui`, and `src/audio` with lifecycle calls in `main.js`. Run `npm run test:race-features`. Keep championship results tied to the current lap-record array; never post offline season results to cloud. Practice bypasses timing, ghost, pit, replay and radio calls. Lap Lab reads ordered distance samples and splits stored bests by handling, circuit and wet conditions. Replay highlight detection depends on the existing 28 + 14 per rival stride. No vehicle-physics changes; keep the fourth-gear rollback intact.

**Frame pacing & raised hand (local)** — WebGPU r172: keep left and right glove morph counts distinct (2 wrist poses left, boost + 2 wrist poses right) and separate materials so animation textures stay associated with the correct hand. Inspect from T-Cam as well as cockpit. Quality now backs off to 80% scale with lighter effects during sustained slowdowns; Auto and Performance also scale the final drawing buffer, leaving HTML sharp. A steady ~30 FPS despite reduced load shows a diagnostic in F; this is not proof of an external cap. Camera layer 4 selects Spa forest detail on both renderers and grass on WebGPU. No changes to driving behaviour.

**Wrist motion & environment (2026-12-22, local)** — Glove heel morphs follow the steering angle; wrist anchor and cuff use the same weights. Right-hand morph 0 remains the boost thumb. Sleeve roll blends from the elbow; keep the contact vertices fixed. `npm run check` includes `tools/ai/driver-arm-test.mjs`. Compare paused cockpit poses using `?track=spa&shot=look&s=1000&v=60&steer=1&hud=0` or `steer=-1`. Both renderers now use the shared procedural spruce atlas and tree roots follow the rendered terrain triangles. Broadleaf crowns and cloud depth vary, with denser distant haze. WebGPU retains tree sway.

**Cockpit & WebGPU detail (2026-12-22, local)** — `src/car/steeringWheel.js` owns the player instrument face. Coordinates are millimetres facing the driver, rotated by π around Y inside the existing steering pivot. Preserve finger openings and BOOST_BUTTON. The steering plate in carModel.js is a mirrored cubic profile with a shallow lower sweep under the three selectors and rounded heels, not a straight polygonal cutout. 15 instanced lights, batched hardware, 20 Hz LCD with immediate gear changes, three setup pointers. Both renderers use the new wheel. WebGPU adds track-specific rubber and Spa spruce atlas/wind; Quality adds depth contacts and layer 4 verge grass away from paved areas. Removed staggered local paint probes after reports of reflection glitches. `_applyPaintCoat` scales roughness, specular, metalness and clearcoat uniformly on creation and livery changes. Use stable weather lighting and subdued highlights. Single-skin charcoal gloves use arched metacarpals, a padded thumb, individually curled fingers and a mirrored stitched fabric map; preserve the wrist anchor and boost morph. Tested Spa preset transitions, both locks, boost, and WebGL Imola cockpit. Real phones, long races and multiplayer not verified.

**Renderer selection** — Auto prefers WebGPU and recovers to WebGL; Garage → Graphics saves this device's preference. URL overrides remain for testing. `src/ui/frameAdvice.js` watches active driving only. `src/ui/rendererChoice.js` lazy-loads via main; `src/gpu/renderer.js` checks the native backend on a detached canvas before installing TSL materials. Never register these hooks for WebGL or the separate Design Studio. The F profiler displays the actual backend; `?profile=1` readback probe is WebGL only. Use `shadowUpdates` for shadow refresh, not WebGL-only flags. Keep the desktop WebGPU shadow attachment fixed at 2048 for all presets (live resizing triggered a fallback); phones use 1536. Native desktop Spa grid, Garage and T-Cam checked; short single run p50 8.4 ms both, p99 24.9 WebGPU vs 17.5 WebGL. Repeat warm comparisons, mobile and full races before switching defaults. Other circuits, pit stops and replays still need WebGPU validation.

**Graphics pass (2026-12-22, local)** — Garage → Graphics (6), device-local Auto (60/90/120 FPS targets), Performance (80% 3D scale, simpler mirrors, no bloom/speed blur), Quality (full scale, full mirrors). `src/ui/graphics.js` controls composer resolution, not physics or DOM. Main camera layers 1/2/3 include fine track detail, foliage and rival fittings; the mirror filters them. F reports rolling 30 s active-driving p50/p95/p99, reciprocal p99 for 1% low, and total draws including mirror frames. `npm run check` includes `tools/ai/graphics-test.mjs`. Shared road, verge, crowd, fence and lighting changes; light-space sun snap, tyre wear sheen, T-Cam helmet LOD, two instanced spruce tiers and new Spa landmark details. All six rendered locally; repeat at fullscreen and on real mobile hardware before claiming sustained performance. No handling changes.

00. **Visual polish, Team Radio, fictional studio logos & medium upgrades** (2026-12-21):
    - Smaller broadcast driver name tags (`src/net/nameTags.js`, `SIZE 0.029`, subtle distance shrink, hugs car closer).
    - Zero-draw-call car visual realism: dedicated one-shot PMREM studio softbox environment in `src/ui/garagePreview.js`,
      slightly brighter `RoomEnvironment` in `carStudio.js`, baked sculptural ambient occlusion & dual-tone panel seams in
      `getLiveryBodyTexture` (`src/car/carModel.js`), richer carbon-fibre twill clearcoat & scrubbed-rubber tyre roughness,
      and richer gloss/satin sheen in `FINISHES` (still `metalness: 0`).
    - 12 original fictional motorsport sponsor lockups added to Design Studio (`SPONSORS` in `customDesign.js` / `SPONSOR_ART`
      in `teamDecals.js`: Solaris Cola, Veloce Oil, Kronos, Vortex Energy, Stratos Air, Aether Tech, Kinetik, Orbital Pay,
      Zentex, CorsaZero, MagnaBank, Nordic Tel), plus `script` style and `hex`/`wave`/`flame` emblems; `api/designer.js`
      steers brand requests toward original fictional sponsors (no near-identical knockoff spellings) and skips Google Search
      for simple paint/colour tweaks.
    - Context-aware **Team Radio** race engineer (`src/audio/teamRadio.js`, `api/radio.js`, `#hud-radio` broadcast card,
      Garage Audio toggle `Voice & Text / Subtitles Only / Off`, chatter frequency `No Talk / Bare Minimum / Medium / Very Talkative`
      synced via `settings.radioChatter`, + `Test Radio` button, synced via `settings.teamRadio`):
      uses **Gemini 3.8 Flash TTS** (`gemini-3.8-flash-tts`, fallback `gemini-3.8-flash-lite-tts`, voice `Alnilam`, acting
      directions via `speech_metadata.style` on `/v1beta/interactions`) with optional fast **Gemini 3.5 Flash-Lite** line
      rewriting (`rewrite: true`, last 6 spoken lines + live telemetry & gap trends passed in, 2.4 s timeout with fallback)
      for conversational callouts so regular updates never sound repetitive. Audio is routed through a WebAudio pit-wall radio DSP chain
      (330–3050 Hz bandpass, 1650 Hz peak, soft-clip overdrive, compressor, gated VHF static bed, dual-tone squelch chirps,
      and smooth engine ducking via `F1Audio.setRadioDucking`). Falls back to beep + subtitle if offline or unconfigured
      (no robotic browser `speechSynthesis`). Cached on server (64 clips) and client (48 decoded `AudioBuffer`s).
    - Monaco Tunnel Louis II acoustics (`createTunnelImpulse` + `tunnelSend` in `src/audio/f1Audio.js`, ramped `s = 1520..2000`).
    - Spa forest capped at 3,200 instances on `IS_PHONE` (down from 6,600) with wider green palette & subtle lean/scale jitter.
    - Compacted `#mp-overlay` at `max-height: 760px`, removed redundant `#ds-close-x` in Design Studio, added Safari/Firefox
      auto-pause fallback on unexpected fullscreen exit, split `three`/`firebase` vendor chunks in `vite.config.js`, and added
      `npm run check`.

0. **Spa-Francorchamps added** (2026-12-21): road from OpenStreetMap (7,004 m), heights of road and land from
   EU-DEM (the first circuit with surveyed ground, `terrain` in its `TRACK_DEF`), start line, corner speeds, sectors,
   kerbs and run-off after an F1 26 lap (1:43.666), its own scenery (`src/scene/spaScenery.js`: spruce forest as one
   instanced mesh, landmarks in one mesh). See "Spa" under Open items and under Circuits in the traps.
1. Cockpit edge redone as a thin plate on a tighter opening with hand cut-outs;
   mirror glass visible, slim mirror stays; Silverstone's kerbs raised one step; the driver's hands rebuilt as one
   glove mesh in the driver's colour.
   Then (2026-12-18): the opening cut cleanly out of the body with a slim bead as its edge; hands redesigned again,
   black, fingers through an opening in the wheel; mirror arms rebuilt as matching curved blades rooted in the body.
   Then the glove remade as one smooth skin that lies against the wheel instead of passing into it.
   Then thicker mirror supports, and the glove's cuff moved onto the forearm so it stays inside the cockpit.
   Then the cockpit edge opened beside the wheel (no waist), and the wheel turns 64 degrees on screen.
   Then the hands reshaped after the owner's photo (fist, thumb over the top, straight wrist).
   Then the steering wheel moved 2 cm further forward, and the hands made smoother with a slimmer heel.
   Then a slimmer cuff at the wrist, and the cockpit opening 1 cm wider each side.
   Then (all published together): the right thumb presses a boost button while boost is held; arms with a real
   elbow, 25% thicker, on wide shoulders; seating after cutaway pictures; smooth suit; fingers stop on the front of
   the grip; the driver's body rebuilt as one skin with new belts; roll-hoop intake with a flat lower edge, a
   smooth rim and dark full-height bars.
   Then: T camera and nose cameras as small black wings; slot above the air intake closed.
   Then (2026-12-19): rear crash structure rounded and tapered; five liveries repainted for the reshaped body
   (brasil, aston, alpine, williams, haas) and the silver car's smeared stars fixed; race setup panel rebuilt as a
   short table that fits without scrolling; Garage restyled like the home screen; a click when changing tabs.
   Published with it: the bright hairline under the cockpit's edge removed, and the design studio (own car
   design, click the car to paint it, Team designer chat). The Team designer needs `GEMINI_API_KEY` set in Vercel by the
   owner; it has never been run against the real API.
   Then (2026-12-19): Garage Livery redesigned as a blank-canvas 3D showroom carousel with a promoted Design Studio card
   and a dedicated Helmet tab; Design Studio restyled to match Home/Garage with top-left Back + save/ignore prompt,
   flat top-level camera view buttons, larger auto-growing Team Designer textbox, and a 12-slot named design library;
   rear crash structure inside-out triangle winding and bezel gap fixed; Garage darkens/pauses the previous screen and
   sizes cleanly up to 1440×860 with outer padding and a 2×2 Car & Tires tuning grid; Home Team/Helmet quick-select
   rows show all saved custom liveries and independent custom helmets (`custom:<id>`) inside horizontal swatch strips
   with back/forward arrows; Just drive / Race / Full weekend setup panels drop duplicate car settings (keeping
   Sim-Fun / Pro Sim) for larger, roomier controls; Controls modal redesigned with a one-hand accessibility banner
   (Arrows right-hand with R-Shift boost & / aero, WASD left-hand) and a live interactive QWERTY + Arrow keyboard map;
   Online Multiplayer overlay (`#mp-overlay`) redesigned in the flat near-black / red-line / yellow-CTA Home & Garage
   language, mounted on `document.body`, with compact 2-column race setup and restyled waiting room.
   Then (2026-12-19): floating 3-letter driver name tags enabled for AI cars as well as online players
   (`src/net/nameTags.js`); redundant Garage "Race & Track" tab removed (Garage is now 5 tabs `1–5`; solo Penalties
   moved to Assists & Keys); synchronous `<head>` stage/`--ui-scale` pre-computation in `index.html` and deferred
   framed reveal in `car-studio.html` / `carStudio.js` / `designStudio.js` eliminating startup & studio resize jumps;
   Lap 2 "Overtake Mode Enabled" toast removed; Fullscreen `Esc` locked via `navigator.keyboard.lock(['Escape'])` in
   `src/ui/fullscreen.js` (Chrome/Edge/Brave); two-stage **Team Designer → Nano Banana** custom decal artwork pipeline
   (`api/designer.js` `mode: 'art'`, `gemini-nano-banana-3` with automatic fallbacks) sending an expanded panel brief
   + live 3D car screenshot (`captureCarShot`), visible Nano Banana step cards in chat with previews & Retry/Remove,
   client-side transparent/chroma-key cutout & WebP compression (`prepareDecalImage`), and rendering onto the existing
   decal sheet across 7 panels (`DECAL_PLACES` including engine cover & nose cone) with zero extra draw calls.
   Then (`284f066`): after live testing showed Nano Banana 3 & Nano Banana 2 working for crests/logos while blocking
   copyrighted character prompts silently, removed raw `userPrompt` from `buildNanoBananaPrompt`, instructed the Team
   Designer to write purely visual original descriptions without trademarked names in `artRequests`, surfaced
   `candidates[0].finishReason` / `finishMessage` / `tried` diagnostics directly on Nano Banana error cards, and added
   a 50 s server deadline inside Vercel's 60 s limit.
2. The cockpit's black edge made level, the T camera lowered and tilted down so the
   helmet shows, drawn pictures on the weather buttons.
3. Bridge and gantry legs moved behind the barriers on every circuit; leaning on a barrier no longer brakes the car hard;
   the cockpit opening reshaped after onboard pictures (edge just ahead of the wheel, black inside); penalties start with a warning,
   and a corner cut that gains over 2 s costs 5 s at once; Silverstone's rivals made faster.
4. Silverstone redone after an onboard lap (F1 26, 1:27.1): road from OpenStreetMap, start line moved 150 m, its own
   car setup, painted run-offs, new stands, gantries and landmarks.
5. Pit stops re-animated (jointed crew, the car's own wheels), and shown in the replay; then the crew's helmets, overalls
   and equipment redone after a video of a real stop.
6. Time penalties for causing a crash (softened twice, now a setting: off, low, high); smooth circuit switching in the menu; weather per circuit.
7. Race weekend with qualifying, alone and online; driver names above cars online; wing damage that can be felt.
8. Car damage (none, low, high; none is the default); fastest-laps board; experience (lap counter); new home screen.
9. Monaco and Monza on their real roads, with their own car setup; Monaco's town rebuilt.
10. Cars reshaped after the 2026 Red Bull RB22; new liveries; phone version with touch controls.

### Open items

- **Spa** follows a video of the F1 26 game, not a real onboard, and was checked by still pictures and the Node test
  driver only: nobody has driven a lap, raced the rivals, made a pit stop or watched a replay there. Rivals' lap times
  are worked out from their speed table (Legend about 102.5 s), not measured in a race. The car is flat through
  Raidillon and Blanchimont at over 300 km/h where the video shows 272 and about 285. Online: the server and the room menus offer Spa since 2026-12-21;
  a room on Spa was opened on the server, but no online race has been driven there.
  Not tried on a phone (the forest now uses 3,200 trees on phones, 6,600 on desktop, in two batches).
- **Design studio:** the two-stage **Team Designer → Nano Banana** pipeline was run live on Vercel with the owner's
  `GEMINI_API_KEY`: **Nano Banana 3** (`gemini-nano-banana-3`) and **Nano Banana 2** (`gemini-3.1-flash-image-preview`)
  both generated and applied decals cleanly onto the car (nose cone crest & sidepod logo). Character prompts containing
  trademarked names were blocked silently before `284f066`; the prompt-hygiene + refusal-reason diagnostics fix in
  `284f066` is deployed live and ready for re-test by the owner. Still not tested: driving a saved Nano Banana car on
  track, on a phone, picture upload end-to-end, live window resize inside the studio, the team mate seen on track (only
  its state was checked). (Engine-cover race number ink for custom designs now samples the actual painted body canvas in
  `getLiveryBodyTexture` so dark tails on pale bases get light ink.)
- **Fullscreen `Esc` lock:** `navigator.keyboard.lock(['Escape'])` could not be tested in headless windows (they reject
  fullscreen); needs manual verification in Chrome/Edge. Safari and Firefox ignore Keyboard Lock, so `src/main.js` now
  auto-pauses on unexpected `fullscreenchange` exit while actively driving when `navigator.keyboard.lock` is unavailable.
- **Multiplayer redesign:** live Cloud Run connection (`GCP CLOUD RUN LIVE`) and waiting-room/setup layout were verified
  visually, but a full 2-player online race with the new `#mp-overlay` has not been driven end-to-end.
- **Firestore rules** were deployed to `formula1-gemini-neon-rs` on 2026-12-21 (enabling other drivers' lap counts on the
  board). Posting a time while signed in has still not been tested.
- **Not tried by hand:** the warning before the first penalty, the 2 s corner-cut rule, the softer barrier contact, the
  new cockpit on a phone, AI name tags across a full race, and Lap 1 → Lap 2 without the Overtake toast. Bridges were
  checked by their numbers and two pictures, not by driving every circuit.
- **Penalties have not been tried by real people online.** The limits may need adjusting.
  Computer-driven cars are never penalised, and there are no collision penalties outside races.
- **Imola and Interlagos** have not been matched to real map data and onboard video. The owner said references for
  them would come later.
- **Silverstone** follows a video of the F1 26 game, not a real onboard. A test lap matches its time (about 87.5 s
  against 87.1 s), but the car is quicker than the video through Copse, Maggotts and Becketts and slower in the slow
  corners. Not tried: online, a phone, wet weather, the replay.
- **iPhone:** the game was reported unusable on one; memory was the likely cause and has been cut. There is no record of
  a confirmed cause, and no test on a real phone by an AI.
- Circuit switching still has hitches, mostly about 30 ms, now and then up to about 100 ms.

## Rules from the owner

- **A push to `main` is a public release.** Push only when the owner asks. The same goes for the multiplayer server and the
  Firestore rules, each separately: approval for one is not approval for another, or for next time.
- **Never use Sketchfab files, meshes or textures, or logo files.** Reference models are looked at, then rebuilt in code.
  Lettering and emblems are drawn in code.
- OpenStreetMap must stay credited in `CREDITS.md` and in the menu's line for Monaco, Monza, Silverstone and Spa.
- Explain results in plain language, and say what was not tested.

Preferences the owner has expressed:

- Touching wheels is racing, not a crash, and racing incidents get no penalty. Effects must match the size of the hit; debris from small contacts stays small.
- Subtle effects: boost and active aero are light trails, the tyre display is a slim overlay.
- Spun cars should drive their way out, not turn round by themselves.
- Grass and sand are slippery.
- Steering lock at low speed in Monaco was tuned over several rounds. Do not change it casually.
- Circuits are judged by eye against onboard video. Frame rate matters.
- Touch controls: left thumb accelerates and brakes, right thumb steers.
- The helmet is real size (27 cm wide; measured). When it looked too small from the T camera, the cause was the camera:
  see `baseFwd`, `baseUp`, `basePitch` in `src/main.js`. Do not scale the helmet up to fix a camera view.

## Run, build, deploy

```bash
npm install
npm run dev        # http://localhost:5173 (fixed port)
npm run build
```

- **Game:** pushing `main` deploys it on Vercel in about 20 seconds. Check the commit's `Vercel` status, then load the page.
- **Multiplayer locally:** `cd server && npm install && npm start` (port 8080; `PORT` changes it). On localhost the game
  connects to it by itself; `?mp=ws://127.0.0.1:8099` picks another.
- **Multiplayer server:** project `formula1-gemini-neon-rs`, region `europe-west1`, service `f1-gemini-neon-mp`. Always pass
  `--project`, the machine's default may differ. `deploy-gcp.sh` failed in December 2026 on an unknown `sandboxes` field.
  What worked: `gcloud builds submit ./server --tag <image>:<commit>`, then `gcloud run services replace` with the
  service's current settings and the new image. Keep the instance limit at 1: rooms live in memory. First check `/health`
  for people online, since a new version ends running races. The revision before the current one is `00007-xtj` (image `74a8a6a`).
- Deploy the server before the game when the messages between them change, and let each cope with an older other side.

## Where to find things

| Area | Files |
| :--- | :--- |
| Main loop, race, pits, contacts, results, replay, cameras | `src/main.js` (very large; search rather than read) |
| Car physics, 240 steps a second | `src/physics/f1Physics.js` |
| Rivals and ghost car | `src/car/aiAndGhost.js` |
| Driver | `src/car/driverBody.js` (body, belts), `driverHand.js` (hands), `_updateDriverArms` in `carModel.js` (arms) |
| Car model and liveries | `src/car/carModel.js`, `fia2026BodyV2.js` (body sections), `refShapeParts.js` (wings, fin), `teamDecals.js` |
| Damage | `src/car/damage.js` (rules), `damageDirector.js` (game side), `src/scene/crashDebris.js` (strength of a hit, debris) |
| Penalties | `src/race/stewards.js`, `_givePenalty` and `_judgeContact` in `src/main.js` |
| Pit stop | `src/scene/pitCrewRig.js` (crew, wheels, jacks), `_stepPitSequence` in `src/main.js`, `src/track/pitLanePath.js` (way in and out) |
| Qualifying | `src/race/qualifying.js` |
| Circuits | `src/track/trackRegistry.js` (list), `*Data.js`, `trackSpline.js` (road and racing line), `circuitWeather.js`, `barrierLine.js` (where the barriers stand) |
| Scenery | `src/scene/interlagosWorld.js` (builds **every** circuit), `*Scenery.js` (`silverstoneScenery.js`: landmarks in one mesh), `monacoCity.js` |
| Online | `src/net/mpClient.js`, `mpOverlay.js` (rooms), `mpProtocol.js`, `nameTags.js` (AI + online 3-letter tags); `server/index.js`, `server/protocol.js` |
| Display and menu | `src/ui/hud.js`, `mainMenu.js`, `garagePreview.js` (blank-canvas Livery & Helmet showrooms), `keyboardLayout.js` (visual Controls map & one-hand presets), `fullscreen.js`, `fastestLaps.js`, `crossfade.js`, `src/style.css`, `index.html` |
| Own car design | `src/car/customDesign.js` (recipe, checks, painter), `designStudio.js` (studio panel, in `car-studio.html?designer=1`), `api/designer.js` (Team designer), `_initDesignStudio` and `_useCustomDesign` in `src/main.js` |
| Phones | `src/phone.js`, `src/input/touchControls.js` |
| Sign-in and saved data | `src/services/profileStore.js`, `firebase.js`, `firestore.rules` |

## How the newest parts work

**Switching circuit** (`selectTrack`). The road, world and scenery builders are generators: they `yield` so that the work is
spread over frames while the old circuit stays on screen. Then textures and shaders are prepared, everything is swapped in
one step, and a still picture of the old view fades out (`crossfade.js`). A newer choice drops an unfinished build. On
phones the old circuit is removed first, because there is no memory for two. New building code needs `yield`s in long loops.

**Weather.** Each circuit has a default in `trackRegistry.js`. A player's own choice is kept per circuit in the browser and
deliberately not synced through the account. A room's weather applies only to that race.

**Penalties.** A setting, `PENALTY_LEVELS` in `src/race/stewards.js`: off, low (the default) or high. Alone it is the
player's choice (Garage → Assists & Keys); online it is the room's, and a server that does not send one means low. The owner
found the rules too strict twice ("racing incidents should not count"), so do not tighten low. By closing speed, low / high:
+10 s from 24 / 15 m/s; +5 s from 15 / 9 m/s; from 9 / 5 m/s +5 s only if the other car then spins or leaves the road; +5 s for
shedding 15 / 9 m/s by pushing the car ahead (using it as a brake). A speed difference along the road counts against the car
behind, sideways movement against whoever moved across; 85% / 75% of the closing must be one driver's doing. Hitting a spinning
or nearly stopped car, or whatever you hit within 2.5 s of being hit yourself, is excused. Off also drops the +5 s for track
limits (the warnings stay). The first crash of a race that would cost 5 s is only a warning (`Stewards.warned`, shown by
`_warnCollision`); a crash worth 10 s is punished at once. Leaving the road: judged on rejoin (no premature instant
trigger) — only counts when the off-track stretch is faster than a fair legal reference line by more than
`TRACK_LIMIT_GAIN_MIN` (`0.10 s`, pace factor capped at `1.05` on `low`/`off`, `1.12` on `high`; running wide and losing
time gives no warning or lap deletion). Three warnings, then +5 s each. Besides that, any cut that gained more than 2 s
(`CUT_GAIN_LIMIT` in `src/main.js`) costs 5 s on the spot (without double-counting a warning). Measured: 2.4 s straight
on at Monza's first chicane at 220 km/h and across Monaco's harbour chicane; a slow pass through Monza's escape road
gains nothing. Every off-track call that counts (i.e. > 0.10 s gained) also deletes the lap time (`_deleteLapTime`): no
personal best, no place on the board; a call in the last 250 m takes the next lap too. Each player's game judges only
its own driver; the server counts the seconds and tells the others.

**Pit stop.** Everything in `pitCrewRig.js` follows one clock: below 0 the car rolls in, 0 to 2.4 s it stands, then it leaves.
The times there and the gun sounds belong together. Carried wheels are copies made by `carModel.takeWheel`, and change places
with the car's wheels exactly at the hub. Repairs stop the clock at 1.0 s, so keep that a moment when everyone stands still.
The whole crew is one skeleton with two meshes (cloth, glossy) and one picture, `CrewPicture`, which is repainted in the colours
of the car (`crewColours`). `PLACE` says which part of the picture a body part uses. The helmet's shape is `helmetPoint`. Only the player's own stop is animated; the replay redraws it from `replay.pitLog`.

**Sector and lap read-out** (`hud.showSplit`, `#hud-split`). Plain text at the top, no box: after sectors 1 and 2 the sector
time against the player's best; at the line the lap time, its three sectors (best ones purple) and the difference to the best
lap. In a race it adds the gaps to the cars ahead and behind, taken from the same numbers as the position panel. It replaced
the lap toasts. The first crossing after a standing start says "LAP 1 STARTED".

**Menus' look.** The home screen sets it, and the owner likes it: flat near-black panels, square corners, a red top
line, white italic titles, dim labels, choices as plain words with the chosen one white and underlined in red, and
yellow (`#ffc928`, the home GARAGE button) for the main button or the chosen option. No green glow, no rounded
neon pills, no emoji in tabs. The race setup panel (`.gm-setup`, rows `label + .pill-row`, teams and helmets as
colour chips with the name beside them) must fit WITHOUT scrolling at 1280x720 and on a phone held sideways:
measure `.gm-setup-grid` (`scrollHeight` against `clientHeight`) after adding a row. The Garage's look is one
block at the end of `style.css` ("GARAGE, in the home screen's language") laid over the older rules.
Choosing an option must not move anything: the chosen word keeps its weight and width (never bold on active),
and a rival level and its lap time are one word under one underline ("Club~1:15"). The owner asked for both.
Changing tab clicks (`src/ui/uiSound.js`): any `.g-tab`, `.pm-tab`, `.gm-board-tab` or `[role="tab"]`; a new kind
of tab needs adding to `TABS` there. It follows the master volume.
The Garage has six tabs (`1–6`: Car & Tires, Assists & Keys, Livery, Helmet, Audio, Graphics; the redundant Race & Track tab was
removed locally, moving solo Penalties into Assists & Keys). Opening Garage pauses and darkens the underlying screen
(home orbit, race, or replay), mounts `#setup-drawer` on `document.body` so it sizes cleanly with outer padding (up to
1440×860) and a 2×2 Car & Tires tuning grid, and skips background rendering while open. On the Livery and Helmet tabs
(`src/ui/garagePreview.js`), the main loop renders only the live 3D car or isolated helmet onto a blank dark studio
canvas with horizontal scroll-snap carousels and a promoted Design Studio card; `carModel.root` and `helmetGrp` are
restored seamlessly on exit or tab change. Home & Race Setup Team/Helmet quick-select rows use horizontal swatch strips
with `‹`/`›` arrows and include all saved custom liveries and independent custom helmets (`custom:<id>`). The session
setup panels (Just drive / Race / Full weekend) omit duplicate car settings (keeping Sim-Fun / Pro Sim) for roomier
controls. The Controls modal (`src/ui/keyboardLayout.js`) includes a One-Hand Friendly accessibility banner (`Arrows`
right-hand with `R-Shift` boost & `/` aero; `WASD` left-hand) and a live interactive QWERTY + Arrow keyboard diagram.
Online Multiplayer (`#mp-overlay`) shares the exact same flat near-black / red-line / yellow-CTA design language and is
also mounted on `document.body`.

**Startup sizing (zero resize jump).** In `index.html`, a synchronous inline `<head>` script pre-computes `--stage-w`,
`--stage-h`, and `--ui-scale` before `style.css` loads, matching `_computeStageSize()` and `resize()` in `src/main.js`
(including phone/touch detection) so menus paint at their final scale from Frame 1. Similarly, `car-studio.html`
synchronously marks `html.is-designer`, paints `#0b0f17`, hides dev `#hud`/`#label`, and keeps the canvas and studio UI
hidden until `designStudio.js` mounts, frames the car, receives `f1-designer-init`, and sets `html.designer-ready`;
`carStudio.js` defers its first render in designer mode and routes window resize synchronously through `frameCar()`.

**Driver name tags** (`src/net/nameTags.js`). Floating 3-letter broadcast tags appear above both AI rivals and online
players (toggled with `J` / `Driver Names` in `src/input/keyBindings.js`).

**Full screen** (`src/ui/fullscreen.js`). Any button with class `fs-toggle` switches it (home screen dock, pause
menu), and Alt+Enter; F is taken by the frame counter. Hidden where the browser cannot do it (iPhone Safari).
When entering full screen, it calls `navigator.keyboard?.lock?.(['Escape'])` (unlocked on exit) so Chrome/Edge/Brave
users can tap `Esc` once to open/close menus without leaving full screen (holding `Esc` or pressing `Alt+Enter` still
exits); `src/main.js` clears `'Escape'` from `this.keys` on `fullscreenchange` so held-Esc exits never leave the key
stuck. The switch itself was never seen working by an AI: the test windows refuse or lack full screen.

**Weather buttons** (`src/ui/weatherArt.js`). Each has a small drawn scene above its name (SVG made in code, no
emoji, no picture files): race setup, Garage and the online room. Change a button's name with `setWeatherPillName`,
not `textContent`, or the picture is lost. A new weather needs a scene in `SCENES`.

**Own car design** (Garage, livery tab: DESIGN STUDIO). A design is a small recipe (`customDesign.js`):
base colour, finish (gloss, satin, matte: no metallic or mirror, the owner's rule), wing colour, number, up to six
layers from a fixed list of shapes and patterns, and a helmet. It is the livery `custom`: `setCustomDesign` puts it
in `LIVERIES.custom` and `HELMET_DESIGNS.custom` and throws the old pictures away, and the team painter draws its
layers (`paintDesignLayers`). So it uses the same textures and materials as any livery: no extra draw calls
(measured, 60 frames a second either way), and there is no way to put free words, logos or pictures on a car (sponsors: below). New
looks are new layer types there, never free drawing. `optimiseDesign` runs before saving (drops unseen layers,
keeps six, enlarges patterns that would shimmer, fixes an unreadable helmet) and the studio tells the player what
it changed. Players can name and save up to 12 designs (`MAX_SAVED_DESIGNS` in `customDesign.js`), kept in
`localStorage` (`f1_gn_custom_designs_v1` plus `f1_gn_custom_design_v1` for the active design) and synced in
`settings.customDesigns` / `settings.activeDesignId` / `settings.customDesign`; all saved designs appear at the
front of the Garage Livery carousel (`custom:<id>`). The Design Studio (`designStudio.js`) matches the flat
near-black / red-line / yellow-CTA look with a top-left `← Back` button (prompting Save vs Ignore on unsaved
changes via native `<dialog>`), top-level flat camera view buttons, inline design naming, an auto-growing Team
Designer prompt box with styled dark scrollbars, and a `Saved` tab for switching/renaming/duplicating/deleting.
Sponsors (the owner asked for them, in the Paint shop and from the Team designer): a design may put one mark
from a FIXED list (`SPONSORS` in `customDesign.js`, drawn by `SPONSOR_ART` in `teamDecals.js`, all marks the game
already drew on team cars) on each of four places (`SPONSOR_PLACES`: sidepod, lower engine cover, cockpit side,
shoulder). They go on the car's existing decal sheet, so no extra draw calls. Still no free text: a new sponsor
is a new entry in both lists. Clicks on the clear decal patches pass through to the paint unless a sponsor is there.
Made-up sponsors ("marks", `cleanMark`, `marksOf`; drawn by `drawMark` in `teamDecals.js`): the owner asked the
Team designer for a Batman car "sponsored by Gotham City and Gotham PD" and was refused, and wanted it to create
them. A mark is a name (16 characters: letters, digits, & . ' -), an optional small second line, one of six
lettering styles, colours, an emblem from a fixed list of plain shapes (`EMBLEMS`: shield, badge, star, skyline...)
and an optional plate. The Team designer makes them and may search the web (Gemini's `googleSearch` tool,
`DESIGNER_SEARCH=off` stops it) to learn a theme's colours and style; the player can also type one in the sponsor
card. Pictures and logos from the web are NOT put on cars (the owner's own rule on logo files, and copyright):
a new look is a new emblem shape or lettering style drawn in code. A fifth place was added, the fin.
Hovering the car shows a label naming what a click would paint; the paint card is see-through with an X.
In the studio the player CLICKS THE CAR to paint it (`pickAt` in `designStudio.js`): the helmet, the wings, or the
body, where the paint under the click is read from the body's own picture and matched to the base or a layer
(`paintAt`), and a card of round paints opens beside the click (shape, size and finish as chips). The owner asked
for this instead of dropdowns ("feels very corporate, this is a game"): no `<select>` in the studio.
The studio is the car studio page in a frame over the game (the game stops drawing meanwhile); they talk by
`postMessage` (list at the top of `designStudio.js`). The Team designer (`api/designer.js`, a Vercel function; in
development Vite serves the same code) runs a two-stage pipeline using `GEMINI_API_KEY` (plain HTTPS to `generateContent`,
no library, sign-in checked with Firebase):
1. Stage 1 (`gemini-3.8-flash` unless `DESIGNER_MODEL` says otherwise; 30 chat turns/day in memory) returns the paint
   recipe JSON (`optimiseDesign`), plus optional `artRequests` (0–3 items) and `clearDecals`.
2. Stage 2 (`mode: 'art'`; `gemini-nano-banana-3` with automatic fallback to `gemini-3.1-flash-image-preview`,
   `gemini-3-pro-image-preview`, `gemini-2.5-flash-image`; overridable via `DESIGNER_IMAGE_MODEL`; 90 decals/day in
   memory; 50 s internal deadline inside Vercel's 60 s `maxDuration`) receives a live 3/4 car screenshot
   (`captureCarShot` in `carStudio.js`) plus an expanded panel-aware brief (`buildNanoBananaPrompt`: target panel
   size/aspect, underlying paint hex, die-cut rules, and the Team Designer's purely visual brief — deliberately omitting
   the raw `userPrompt` so trademarked words do not trip Google's image copyright filter). Shown as live **NANO BANANA**
   step cards in the chat with preview thumbnails, model badge, Retry/Remove buttons, and explicit refusal/error
   diagnostics (`explainNoImage` reads `candidates[0].finishReason`, `finishMessage`, and `promptFeedback.blockReason`,
   stopping after at most 2 blocked models). Client-side `prepareDecalImage` preserves native alpha or performs edge +
   enclosed-hole chroma-key cutout & spill cleanup, trims padding, compresses to compact WebP/PNG (`design.decals` in
   `customDesign.js`, up to 5 panels across `DECAL_PLACES`: `pod`, `cover`, `rear`, `cockpit`, `shoulder`, `fin`,
   `nose`), and paints straight onto the existing `2048×896` decal sheet in `teamDecals.js` (zero extra draw calls;
   `packDesignLibrary` keeps Firestore sync under 420 KB while `localStorage` keeps full decals).
Without a key or sign-in the Paint shop tab still works. Alone, rival number 3 (`TEAM_MATE`) wears the design too.
Online, others see the nearest team livery (`_sharedLivery`): designs are not sent to other players yet, and the
multiplayer server only knows team liveries.

**Team artwork** (`SHEETS` in `src/car/teamDecals.js`). A livery with a whole sheet has lettering on every panel
(`teamSheetOf`). A partial one, such as the papaya car (`mcl`: only the Gemini mark on the engine cover, which is silver for
it), keeps the plain race number on the panels it does not paint.

**Fastest-laps board.** Public. Each driver shows as the three-letter code plus the first word of `driverName`
(`firstNameOf` in `src/ui/fastestLaps.js`); the owner asked for first names. Never show the rest of the name.

**Reset settings** (Garage, bottom bar; `_resetAllSettings`). Puts everything back to `DEFAULT_SETTINGS` in `src/main.js`, here and
in the account. Add new settings there. Lap times, history, driver and the car's look stay; not available in an online race.

**Online in general.** Each game drives its own car. The host also drives the computer cars. A hit is sent to the owner of the
car that was struck, which then applies it. Qualifying runs on the server's clock, and the race starts 15 s after the last lap.

**Track positions.** `s` is metres along the lap. `track.sampleSmoothAtS(s)` gives the position, forward (`fx`, `fz`), right
(`rx`, `rz`) and half width (`hw`). A car's forward direction is `(sin yaw, cos yaw)`.

**Circuit options** in `TRACK_DEF`: `drive` (gears, drag, brakes, power, downforce, traction, `grip` for the tyres, for player
and rivals; `rivalGrip` scales only the rivals' cornering), `racingLine`, `pavedVerge`. A run-off zone in `gravel` with
`paint: '#colour'` is painted asphalt: drawn in that colour (all of them in one mesh) and driven like asphalt.
`track.hasGravelAt` is true for both kinds (it moves the barriers back); `track.runoffZoneAt` returns the zone.
`terrain` (Spa only so far): a square grid of surveyed heights, `{ x0, z0, step, n, heights }`, rows running south.
`sampleTerrainElevation` then uses it for the land, eased into the road's height within 32 to 115 m of the road.

## Testing

There is no test suite. Useful tools in `tools/ai/`:

| Tool | What it does |
| :--- | :--- |
| `stewards-test.mjs` | Who is at fault in made-up crashes |
| `server-test.mjs` | Two simulated drivers go through a room on the local server |
| `drive-lap.mjs <circuit> <pace>` | Drives laps on the real physics in Node. Pace 0.85 in Monaco gives about 75 to 76 s, on the road |
| `track-fingerprint.mjs` | A checksum per circuit, to prove that a rewrite changed no road |
| `webview-test.swift` | macOS only: runs the game in Safari's engine, runs JavaScript at given seconds, saves pictures |

```bash
swiftc tools/ai/webview-test.swift -o /tmp/webview-test
/tmp/webview-test "http://localhost:5173/?phone=0" 1280 720 /tmp/shot "9:return document.title" "12:return 1"
```

- It calls itself an iPhone, so without `?phone=0` you see phone quality. Add a spare last step: it can quit before the
  final one, and its pictures lag about one step behind.
- To reach the game object from a test, add `window.__G = this; // TEMPDEBUG` in the constructor in `src/main.js`, and
  **remove it before committing**. `window.__INTERLAGOS__` is always there (cameras, weather, pause, start-up times).
- Address options: `?track=monaco`, `?phone=0` or `1`, `?touch=1`, `?profile=1` (frame times), `?mp=ws://…`, `?join=CODE`,
  `?shot=…` for still scenes such as `grid_start`, `cockpit`, `pit_box_service`, `crash_debris`, `body_rest`, `race_finish`
  (search `shot ===` in `src/main.js`). Two work on any circuit: `?track=spa&shot=look&s=1000&cam=COCKPIT&v=280` (from
  the car at lap position `s`; `&hud=0` hides the display) and `&shot=above&s=1100&h=150&back=340` (from the air).
- `car-studio.html` shows a car on its own.
- For online work, run two windows against a local server.

## Traps already met

**Frame rate**
- Draw calls cost time; triangles hardly do (measured on an M5 MacBook, weaker machines were not measured).
- The frame drops the owner saw came from the on-screen display, not the 3D picture. Use `setText` and `setClass` in `hud.js`,
  which write only changes, and no blurs or filter shadows on moving parts.
- Measure the live loop with `requestAnimationFrame` intervals. `gl.finish()` does not wait in Chrome, reading a pixel every
  frame distorts the result, and GPU timer queries are unusable on Apple chips.
- Load on the machine makes timings swing two to three times. Alternate old and new rather than measuring them minutes
  apart, and close other copies of the game.

**Cars**
- Wheels are skinned to bones. Hide one with `carModel.setWheelVisible(i, on)`, not `spinPivot.visible`.
- Compile shaders with the composer's `renderTarget1` bound, or they are compiled again on the first frame.
- A car touches a barrier 240 times a second. Anything taken off its speed "per touch" must be in proportion to how hard it
  presses (`scrapeShare` in `f1Physics.js`), never a fixed share: that stopped the car dead. Leaning costs 16% of the push,
  a knock of 3 m/s or more the full share. Test by steering into a Monaco barrier with the gears settled first.
- The cockpit opening follows onboard pictures the owner sent (T camera: Ferrari, Red Bull, Mercedes). One outline,
  `COCKPIT_OUTLINE_HALF` in `fia2026BodyV2.js`: a narrow front wall a few centimetres ahead of the steering wheel
  (`COCKPIT_FRONT_Z`), then a nearly straight side 22 to 23 cm from the centre back to the shoulders (widened
  by 1 cm a side at the owner's wish). It used to
  curve 3 cm inwards behind the hands (a waist); at full lock the upper forearm came up through the deck inside that
  curve, and the owner asked for the curve to be opened. Do not narrow it again without checking full lock.
- The opening is CUT out of the body along that outline (`cutCockpitOpening`: panels inside go, crossing ones are
  trimmed), so the deck keeps its own shape, paint and lettering right up to a clean edge. Do not go back to pushing
  the deck down inside the opening: the body's panels are up to 3 cm long, the edge came out ragged, and every cover
  for it was rejected by the owner (a rolled lip 4.5 cm wide on a raised collar: "looks awful"; a flat plate 6 cm
  wide: "not great"; also a black rim, and a black edge that "goes up and down").
- The edge is a slim rolled bead in the car's colour, 1.5 cm wide and 3 mm proud (`conformingRim` in
  `fia2026Geometry.js`). The inside is `buildCockpitLining`: a wall straight down from the outline and a floor, one
  mesh, unlit black (lit or glossy, the wall in front of the wheel mirrored the sky as a pale panel).
  Check from T-CAM and COCKPIT on a bright car (papaya or Faenza White), not a dark one.
- The bead's inner face ends in a sharp lower edge in front of the lining. It is shaded as part of the flat face
  (`conformingRim`, the loop that copies normal 5 to 6): shaded as a rounded corner it mirrored sky and sun as a
  bright hairline across the cockpit above the steering wheel ("annoying line"). Raising the lining does not help.
- The driver's hands (`src/car/driverHand.js`) are ONE continuous skin a hand, always black (the owner's choice).
  The hand is described as a solid (rounded bones for fingers, knuckles, palm and thumb that melt into one another),
  the wheel's grip and plate are carved out of it with 1 mm to spare, and a skin is drawn over the rest (`skinOf`),
  once a page, about 0.1 s. So it has no separate parts and cannot pass into the wheel. Keep it that way: hands
  assembled from separate shapes were rejected three times ("really bad", "awful", then "chunky", "the parts are all
  separate", "going into the steering wheel"), and the first smooth one was still "far from great". If the grip, the
  plate or the opening beside the grip (`WHEEL_FINGER_HOLE`) change in `carModel.js`, change `wheelDistance` to match.
- The hand's pose follows a photo the owner sent of a driver's hands on a wheel: a compact fist round the grip
  (knuckles at the grip's outer side, `KNUCKLE`), the thumb hooked over the top with its tip on the wheel's face, a
  thick wrist close behind the fist with a band round it, and the forearm nearly in line. For that the arm's two
  bones are given in the seating note below. A long flat hand
  with the wrist far below it was "far from great". Keep the surface soft: strong knuckles and a full heel of the
  hand were "very muscly" and "sticking out too much" underneath.
- The driver's BODY (`src/car/driverBody.js`) is one smooth skin made like the hands: neck, shoulders, chest, hips
  and thighs as rounded bones that melt together, skinned once and shared by every car. Its normals come from the
  solid's slope (from the triangles they showed contour rings). It replaced a lofted slab with two balls for
  shoulders, which the owner found "really bad" and asked to be started from scratch. Belts and the carbon yoke are
  ribbons laid on the body's own surface (`buildStrapsGeometry`, positions as [along the spine 0..1, sideways]).
- The roll-hoop air intake: its lower edge is nearly flat (`Tf`, `C1f` in `SECTIONS`; it used to dome up 6 cm),
  its rim is drawn as a smooth curve (`smoothOutline`), the fin gets a quarter of each section's points (`SHARE`),
  and the two bars inside are near-black and run from floor to roof. The owner asked for all four.
- The driver sits as in cutaway pictures of real cars the owner sent: shoulders under the chin
  (x 0.204, y 0.505, z 0.172), upper arm (0.235 m) down and forward to an elbow LOW in the tub, forearm (0.275 m)
  rising to the wheel, thighs rising from the hips towards the knees under the wheel. The arm is a straight upper
  arm, a short rounded bend and a straight forearm (`_updateDriverArms`); it used to be one curve with no elbow
  ("it's like the driver has no elbows"). The lining's floor is at y 0.30 and the elbows are held above 0.355.
  If the arm's lengths, the shoulder or the wheel move, measure the forearm's direction at the wrist again and put
  it in `FOREARM` in `driverHand.js`, or the wrist kinks.
- The suit is SMOOTH: plain weave only. Crease bands, quilt seams, a green panel, pleats at the elbow and broad
  folds in the bump map made rings round the arms and chest like a corrugated hose ("far from ideal").
- The driver's build was set by the owner: arms 25% thicker than first drawn (`evalRadius`; the wrist end kept its
  size) and wide shoulders (at x 0.204, `SHOULDER` in `driverBody.js`). They reach just under the opening's edge;
  wider still and they go into the lining's wall.
- The fingers stop on the FAR side of the grip (`FINGER_END`, about 205 degrees), as on pictures the owner sent
  taken from in front of the wheel. They used to go on to 290 degrees, through the wheel's opening and back
  towards the driver, and the fingertips showed beside the buttons ("the fingers don't go all around the wheel").
- Boost and the right thumb: while the boost key is held (`physics.ersHeld`, set even when no energy is left), the
  driver's right thumb moves onto a purple boost button on the wheel's face and the button goes in and lights up.
  The movement is a morph target on the hand's mesh (`BOOST_BUTTON` and the end of `buildDriverHandGeometry`): only
  the thumb's skin moves. In the car's frame +x is the driver's LEFT, so the right hand is side -1.
- The glove's CUFF belongs to the arm, not the hand: it is the last three rings of the sleeve mesh, drawn in the
  glove's material (`CUFF_RINGS`, `evalRadius` in `_updateDriverArms`), and the hand ends in a rounded wrist that
  turns inside it. A cuff fixed to the hand turns with the wheel and swung out through the bodywork on tight turns.
  The cuff narrows to the wrist's own size: wider, it stood open as a bulge before the hand ("not natural").
  The wheel turns 1.12 rad on screen at full lock (`SW_SHOWN_LOCK`; the owner asked for more than 0.88 and 0.98;
  it is only what the wheel shows, not how the car steers). The upper hand and forearm then rise above the
  cockpit's edge, inside the opening. Check both locks from straight above, the T camera and outside.
  To judge the hand's shape, hide the body and paint the glove pale for a moment: black on black shows nothing.
- The cockpit lining's wall leans 5 cm outwards on its way down (`LINING_FLARE`), and the elbows are held within
  0.205 m of the centre, so the whole sleeve is inside the lining. With a wall straight down from the edge the
  arms went into it and the black hid most of them ("the black area overshadows it").
- The cockpit lining's wall must reach the bead all the way round. Behind the driver's head the body rises towards
  the air intake; with a lower height limit than the bead's, the wall stopped 10 cm short there and one could see
  out through the back of the car (the body has no inside faces). Look into the opening from the front and above.
- Liveries are painted in [u, y] on the body's picture (`getLiveryBodyTexture`). The fin and the top of the engine
  cover get only a narrow strip of it: small repeated shapes there (stars, dots, scales) smear into upright bars.
  Use plain colour or a gradient on the fin (u above about 0.2) and keep patterns on the flanks. Check every
  livery after reshaping the body: a contact sheet from `car-studio.html` (`__CAR_STUDIO__.captureDataUrl`).
  Brasil, aston, alpine, williams and haas have their own layouts now (designs `brasil`, `amr`, `a526`, `fw48`,
  `vf26`), drawn after written descriptions of the 2026 cars: colour blocks and lines, no new lettering.
- The rear crash structure is one rounded, tapering skin (`crashStructureGeometry`), after a picture the owner
  sent; it was a square box ("a bit squared"). Keep its triangle winding outward and the rear bezel sealed so it never
  renders transparent from behind.
- Mirror arms (`addArm` in `carModel.js`): blades swept along a curve, built point by point for each side, with
  their feet measured from the body mesh and sunk into it. They used to be boxes turned towards their far end: the
  turn differed left and right, and one started 5 cm above the body ("goes nowhere", "not the same on each side").
  Check from straight ahead, where both sides show at once.
  They are sturdy blades, 4 to 6 cm deep and 1.3 to 1.6 cm thick: at 7 mm the owner found them "super thin, not
  realistic". The outer one's foot stops inside the sidepod's rolled edge; deeper, it shows inside the air intake.
- Cameras are always plain black (`camBlackMat`), whatever the livery, and shaped like a short piece of WING cut
  off flat at the ends (`cameraWingGeometry`): the T camera is one across the car on a streamlined stalk, the nose
  cameras are short full ones (15 cm deep, 6 cm thick, 9 cm out of the nose's side, a plump teardrop at the flat
  end, after a technical drawing the owner sent) at y 0.45, 10 cm below its deck (lowered twice at the owner's wish). Both follow pictures of
  real cars the owner sent. Rounded bars and pods were rejected ("these look like pills"), as were flat boxes.
  Their flat ends must face outwards: wound the other way they were invisible from outside and the housings
  looked hollow ("transparent from one side or the other"). Look at each camera from both sides of the car.
- `cutCockpitOpening` cuts by plan position, so it must ignore everything above 0.95 m: the top of the roll-hoop
  intake stands over the opening's rear edge, and panels there were cut away, leaving a slot above the rim.
- Mirrors: the glass and its bezel must stand behind the housing's rear face (they once sat inside it, so the side
  the driver sees was plain paint), and both stays are slim: a deep blade read as a plate from the T camera.

**Circuits**
- Legs of bridges and gantries stand behind the barriers: take their place from `legsBehindBarriers` in
  `src/track/barrierLine.js`, which repeats the wall distances of the car's own barrier contact. The owner: no pillars on
  the track side of a barrier, on any circuit. The start gantry's pit-side leg stands on the pit wall.
- `track.sampleTerrainElevation` walks the whole lap on every call. Never call it thousands of times; use a grid.
- Moving a road means remapping every `s` value: kerbs, stands, boards, cameras, pits, shots.
- After adding scenery, check that nothing blocks the road, or the view from `track.tvCameras`. Use a building's real foot
  for clearance: in Monaco, towers on a lower street can reach through an upper one.
- Rivals move sideways only by steering (`avoidOffset` in `aiAndGhost.js`), and the nose follows that movement. Never set
  `avoidOffset` in one step: at the start that made every car jump sideways. A slow car ahead counts as blocking only if it
  would be reached within 1.6 s, otherwise the whole grid dodges the row in front.
  For the first 48 m a rival holds its grid lane (`inGridLane`) and points straight down the road. Its heading must not
  come from the racing line there: that turned every nose by up to 4° at lights-out. A flick like that only shows when
  heading and position are logged every frame.
- A clear road does not prove that a corner can be driven. Run `drive-lap.mjs`.
- Rivals corner by their own formula, which allows far more grip than the player's car has. Jagged road data used to
  hide that. On a smooth road check their lap times in a real race (`raceDist` over time) and set `drive.rivalGrip`.
- Silverstone's kerbs were set a step lower than every other circuit's (six were flat paint 9 mm high) and the
  owner saw them as "just road". Now 2.4 cm on exits, 4 to 6 cm at fast apexes, up to 7.6 cm in slow corners; the
  game's test driver still laps cleanly over them. Their heights are not measured from the real circuit.
- Silverstone's rivals (`rivalGrip` 0.67): flying laps in a race are 84 to 91 s on Legend, 90 to 97 s on Pro, 96 to 103 s on Club;
  Rookie was not measured. At 0.60 Legend only did 87.5 to 95 s and the owner was "substantially faster". Interlagos, which the
  owner finds right, has Legend at 66 to 71 s against the owner's best lap of about 70.8 s: the leaders should be a few
  seconds quicker than a good player.
- `drive-lap.mjs` assumes the standard car's grip. With a `drive` setup that changes grip it brakes too late or too
  early; in Silverstone it runs wide at Club although the game's own test driver does not.
- Spa: how it was made. The OpenStreetMap ways were chained in lap order, splined, smoothed (4 m), set to 7,004 m
  and cut into 1000 samples; heights came from EU-DEM along the road and on an 80 m grid, base 355 m. The survey
  shows trees, buildings and holes as ground, so five places were corrected by eye (see the head of `spaData.js`).
  The video's speed read every 2 s and added up gives the distance at each frame; that placed the start line
  (about 400 m before La Source's apex) and the sector points. The real pit lane leaves round the inside of La
  Source; the game's runs along one straight, so it rejoins before the braking for La Source.
- A stand set beside a chicane or hairpin can reach over the road that comes back past it (Spa's chicane stand
  did, and the owner saw it). After adding stands, measure each against EVERY part of the road, not only its own.
- The Node test driver's lap at pace 0.9 is about 8% over the reference lap on Silverstone and Monza (94.3 s and
  86.3 s against 87.1 s and 79.9 s). Spa's setup was chosen to give the same (111 to 112 s against 103.7 s). Above
  pace 0.97 it crashes at Les Combes; that is the driver, not the road.
- Rivals' lap times can be worked out without a browser: make `Object.create(AIRivalManager.prototype)`, give it
  `track` and `lineCurv = _computeRacingLineCurvature()`, and add up `_computeRealisticSpeedProfile` (Node needs
  stand-ins for `window`, `document` and `localStorage` to import `aiAndGhost.js`). Silverstone's Legend comes out at
  86.1 s where races gave 84 to 91 s.
- To match another circuit to reality, follow Monaco and Monza: road line from OpenStreetMap, speeds and gears from an
  onboard video, then kerbs, walls and scenery. Check that a video really shows the circuit it is said to.

**UI & overlays**
- `#game-stage` uses `transform: translateZ(0)`, which makes it a containing block for `position: fixed` descendants.
  Full-viewport modals and frames (`#setup-drawer`, `#mp-overlay`, Design Studio `<iframe>`) must be mounted directly
  on `document.body` so they are never clipped to the 16:9 stage.
- Horizontal scroll strips (`.strip-track`, `.g-carousel-track`) need `position: relative` so `el.offsetLeft` measures
  relative to the track when auto-centering the active chip/card.
- Keep the inline `<head>` pre-scale script in `index.html` strictly in sync with `_computeStageSize()` and `uiScale` in
  `src/main.js` so menus never flash at `1.0` scale and jump after boot.
- In Design Studio (`designStudio.js` / `carStudio.js`), always call `setView(name, { silent: true })`, then
  `frameCar()`, then `renderNow()` — an unsilenced `setView()` clears view offset/zoom and flashes an un-framed car.

**Phones**
- Keep memory low: about 300 MB, down from 800. New large canvas textures must go through `slimTextures`.

**Server**
- It must accept messages from older games, and it checks and limits every value a game sends.
