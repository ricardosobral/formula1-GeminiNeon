import { MathUtils } from 'three';

const shot = typeof location !== 'undefined' && new URLSearchParams(location.search).has('shot');
const states = new WeakMap();
const { clamp, smoothstep } = MathUtils;

// Run once after the base camera has been positioned and aimed. Keep only
// filtered loads and gaze, never a transform from the previous frame.
export function updateCockpitMotion(game, mode, dt, intensity = 1) {
  const p = game.physics;
  let state = states.get(game);
  if (mode !== 'COCKPIT' || shot || !game.started || game.paused || game.customCamera ||
      game.replay?.active || game._wasLookBack || !(intensity > 0) || !(dt > 0) ||
      !(p.vLong > 2) || game.race?.inPitLane || (game.pit?.phase && game.pit.phase !== 'none')) {
    if (state) state.ax = state.ay = state.gaze = 0;
    return;
  }
  if (!state) {
    state = { ax: 0, ay: 0, gaze: 0, here: {}, ahead: {} };
    states.set(game, state);
  }
  const step = Math.min(dt, 0.08);
  const gain = Math.min(1, intensity) * smoothstep(p.vLong, 2, 15);
  const load = 1 - Math.exp(-10 * step);
  state.ax += (clamp((p.axFilt ?? 0) / 49, -1, 1) - state.ax) * load;
  state.ay += (clamp((p.ayFilt ?? 0) / 49, -1, 1) - state.ay) * load;

  // Tangent change, not bearing from the car: no tug towards the centre
  // when running parallel to the track edge. Ignore slides and wrong-way driving.
  let gaze = 0;
  if (p.vLong > 8 && Math.abs(p.beta) < 0.22) {
    const here = game.track.sampleAtS(p.trackS, state.here);
    const aligned = here.fx * Math.sin(p.yaw) + here.fz * Math.cos(p.yaw);
    if (aligned > 0.9 && Math.abs(p.trackLat) <= here.hw) {
      const ahead = game.track.sampleAtS(p.trackS + clamp(p.vLong * 0.58, 12, 44), state.ahead);
      const bend = ahead.fx * here.fz - ahead.fz * here.fx;
      gaze = clamp(bend * 0.085, -0.021, 0.021) * smoothstep(aligned, 0.9, 0.99);
    }
  }
  state.gaze += (gaze - state.gaze) * (1 - Math.exp(-5.5 * step));

  // The base camera already supplies lateral translation and kerb impacts.
  // Local +Z points back towards the seat; braking dips the chin forward.
  const camera = game.camera;
  const tremor = gain * smoothstep(p.vLong, 12, 85) * Math.sin(game.shakePhase ?? 0);
  camera.translateZ(0.009 * state.ax * gain);
  camera.translateY(0.00055 * tremor);
  camera.rotateY(state.gaze * gain);
  camera.rotateX(0.009 * state.ax * gain + 0.00028 * tremor);
  camera.rotateZ(0.008 * state.ay * gain);
}
