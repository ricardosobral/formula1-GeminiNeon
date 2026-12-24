import { shelter, waterAt } from '../track/rain.js';

const unit = x => Math.min(1, Math.max(0, x || 0));

// Irregular little shell impacts, not another continuous rain noise bed. Local
// PRNG keeps audio setup independent of the race's random number sequence.
function helmetDrops(ctx) {
  const sr = ctx.sampleRate;
  const buffer = ctx.createBuffer(2, sr * 3, sr);
  let seed = 3751;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let side = 0; side < 2; side++) {
    const samples = buffer.getChannelData(side);
    for (let i = 0; i < 115; i++) {
      const start = Math.floor(rand() * (samples.length - sr * 0.025));
      const pitch = (1100 + 2500 * rand()) * 2 * Math.PI / sr;
      const decay = Math.exp(-1 / (sr * (0.001 + rand() * 0.003)));
      let amp = 0.12 + rand() ** 3 * 0.52;
      for (let j = 0; j < sr * 0.024; j++) {
        samples[start + j] += amp * (Math.sin(pitch * j) * 0.62 + rand() - 0.5);
        amp *= decay;
      }
    }
  }
  return buffer;
}

// All sources run continuously; even the kerb edge uses a reusable envelope.
function layer(ctx, buffer, bus, offset, hz, q, spatial = false) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = hz;
  bp.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const pan = spatial && ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  src.connect(bp).connect(gain).connect(pan || bus);
  if (pan) pan.connect(bus);
  src.start(0, offset);
  return { gain: gain.gain, hz: bp.frequency, rate: src.playbackRate, pan: pan?.pan };
}

export class TrackAudio {
  constructor(ctx, mixer, noise, level) {
    this.ctx = ctx;
    this.road = {};
    this.trims = [];
    const trim = bus => {
      const node = ctx.createGain();
      node.gain.value = level;
      node.connect(bus);
      this.trims.push(node.gain);
      return node;
    };
    const wind = trim(mixer.busWind);
    const rivals = trim(mixer.busRivals);
    this.drops = layer(ctx, helmetDrops(ctx), wind, 0, 2350, 0.65);
    this.buffet = layer(ctx, noise, wind, 0.32, 105, 0.86);
    this.hiss = layer(ctx, noise, trim(mixer.busTires), 0.81, 2900, 0.8, true);
    this.edge = layer(ctx, noise, trim(mixer.busKerbs), 1.27, 960, 1.55, true);
    this.pass = mixer.rivalVoices.map((_, i) => layer(ctx, noise, rivals, 1.62 + i * 0.32, 840, 1, true));
    this.spray = layer(ctx, noise, rivals, 0.08, 1950, 0.68, true);
    this.sprayAmount = 0;
    this.sprayPan = 0;
    this.wet = 0;
    this.lastEdge = 0;
  }

  setLevel(value) {
    for (const gain of this.trims) gain.setTargetAtTime(value, this.ctx.currentTime, 0.018);
  }

  update(t, p, ai, mode, attenuation, pan, doppler) {
    const track = p.track ?? ai?.track;
    const s = p.trackS || 0;
    const rain = unit(p.rain ?? ai?.rain);
    const speed = unit(p.speed / 90);
    const tv = mode === 'TRACKSIDE';
    const helmet = mode === 'COCKPIT' ? 1 : mode === 'T-CAM' || mode === 'T-CAM HI' ? 0.55 : 0;
    this.wet = rain * (1 - shelter(s, track?.id));
    this.sprayAmount = this.sprayPan = 0;
    this.drops.gain.setTargetAtTime(helmet * Math.sqrt(this.wet) * (0.16 + speed * 0.15), t, 0.07);
    if (helmet && this.wet) this.drops.rate.setTargetAtTime(0.72 + speed * 0.52 + this.wet * 0.35, t, 0.15);

    let left = 0, right = 0;
    if (this.wet && speed) {
      const road = track?.sampleAtS?.(s, this.road);
      // Replay proxies lack trackLat; recover it from their recorded world pose.
      const lat = p.trackLat ?? (road ? (p.x - road.x) * road.rx + (p.z - road.z) * road.rz : 0);
      const offset = (lat - (road?.racingLine || 0)) || 0;
      left = waterAt(rain, s, offset - 0.83, track?.id);
      right = waterAt(rain, s, offset + 0.83, track?.id);
      this.hiss.hz.setTargetAtTime((1700 + 2250 * speed) * doppler, t, 0.045);
      this.hiss.pan?.setTargetAtTime(tv ? pan : (right - left) * 0.85, t, 0.04);
    }
    this.hiss.gain.setTargetAtTime(0.11 * (left + right) * speed * attenuation, t, 0.04);

    // Turbulent pressure under the existing smooth wind rush, not engine pitch.
    const wake = unit(p.slipstream);
    const gust = 1 + (0.17 + 0.2 * wake) * Math.sin(31 * t + Math.sin(12.3 * t)) + 0.17 * Math.sin(48.6 * t);
    const pressure = speed * speed * (0.041 + 0.079 * wake + 0.035 * unit(p.dirtyAir));
    this.buffet.gain.setTargetAtTime(tv ? 0 : pressure * gust * (helmet ? 1 : 0.45), t, 0.023);
    this.buffet.hz.setTargetAtTime(81 + speed * 82 - wake * 26, t, 0.065);

    // Sharp leading edge only; the existing suspension voice handles each tooth.
    let hit = unit(p.kerbRumbleAudio), side = p.kerbPan || 0;
    if (!hit && !p.track && p.wheels?.length === 4) {
      const l = Math.max(p.wheels[0].bumpY, p.wheels[2].bumpY);
      const r = Math.max(p.wheels[1].bumpY, p.wheels[3].bumpY);
      hit = unit(Math.max(l, r) / 0.055);
      side = l > r ? -0.8 : 0.8;
    }
    if (hit > this.lastEdge + 0.13 && speed > 0.05) {
      this.edge.pan?.setTargetAtTime(tv ? pan : side, t, 0.002);
      this.edge.hz.setTargetAtTime(p.kerbType === 'painted' ? 2100 : 780 + speed * 710, t, 0.002);
      this.edge.gain.setValueAtTime(0.23 * hit * Math.sqrt(speed) * attenuation, t);
      this.edge.gain.setTargetAtTime(0, t, 0.012);
    }
    this.lastEdge = hit;
  }

  // Reuse the engine pool's distance, radial velocity and camera-relative pan.
  rival(t, slot, dist, pan, doppler, speed, relativeSpeed, ahead) {
    const voice = this.pass[slot];
    const pace = unit(speed / 73);
    const proximity = unit(1 - dist / 46);
    const rush = proximity * proximity * pace * unit(relativeSpeed / 32);
    voice.gain.setTargetAtTime(0.16 * rush, t, 0.028);
    if (rush) {
      voice.hz.setTargetAtTime((640 + 810 * pace) * doppler, t, 0.023);
      voice.pan?.setTargetAtTime(pan, t, 0.022);
    }
    const plume = this.wet * pace * proximity * (ahead ? 1 : 0.32);
    this.sprayAmount += plume;
    this.sprayPan += plume * pan;
  }

  finishRivals(t, count) {
    for (let i = count; i < this.pass.length; i++) this.pass[i].gain.setTargetAtTime(0, t, 0.035);
    this.spray.gain.setTargetAtTime(0.21 * unit(this.sprayAmount), t, 0.065);
    if (this.sprayAmount) this.spray.pan?.setTargetAtTime(this.sprayPan / this.sprayAmount, t, 0.06);
  }
}
