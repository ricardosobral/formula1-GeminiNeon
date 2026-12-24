// Layout written by Game._recordReplayFrame: 28 player fields, then 14 per rival.
// Keep this module importable by the Node replay tests (CSS imported by main).
const ANGLES = {
  overtake: ['heli', 'tv'], battle: ['chase', 'heli'], brake: ['tcam', 'low'],
  speed: ['low', 'tcam'], slide: ['tv', 'chase'], pit: ['tv', 'heli'],
};

export function findHighlights(rp, length) {
  if (!rp || rp.count < 12 || !rp.chunks?.[0] || !(length > 0)) return [];
  const { stride, chunks, count } = rp;
  const origin = chunks[0][0];
  const rivals = Array.from({ length: (stride - 28) / 14 }, () => ({ since: null }));
  const buckets = new Map();
  function offer(kind, time, score, label) {
    // Keep memory bounded even during a long bumper-to-bumper race.
    const key = `${kind}:${Math.floor(time / 7)}`;
    if (!buckets.has(key) || buckets.get(key).score < score) {
      buckets.set(key, { kind, time, score, label });
    }
  }

  let prevX, prevZ, prevTime, prevSpeed, slideStart, brakeStart, brakeSpeed;
  let peak = 0, peakTime = 0, time = 0, remaining = count;
  for (const buf of chunks) {
    const limit = Math.min(remaining * stride, buf.length);
    for (let b = 0; b < limit; b += stride) {
      time = buf[b] - origin;
      const x = buf[b + 1], z = buf[b + 3], yaw = buf[b + 4];
      const s = buf[b + 10], speed = buf[b + 11]; // km/h; rivals use m/s
      if (speed > peak) { peak = speed; peakTime = time; }
      const dt = time - prevTime;
      const dx = x - prevX, dz = z - prevZ;
      const distance = Math.sqrt(dx * dx + dz * dz);
      const continuous = dt > 0 && dt < 0.35 && distance < 2 + dt * 130;
      if (!continuous) brakeStart = undefined;
      if (continuous && buf[b + 15] >= 0.65) {
        if (brakeStart == null) { brakeStart = prevTime; brakeSpeed = prevSpeed; }
        const loss = brakeSpeed - speed;
        if (loss >= 55 && time - brakeStart >= 0.3 && loss / (time - brakeStart) > 42) {
          offer('brake', (brakeStart + time) / 2, 40 + loss / 10, `Heavy braking · −${Math.round(loss)} km/h`);
        }
      } else brakeStart = undefined;

      // Compare measured motion with the car's forward axis, not steering input.
      const lateral = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw));
      if (continuous && speed > 55 && distance > 0.1 && lateral > 0.18 * distance) {
        slideStart ??= prevTime;
        if (time - slideStart >= 0.2) offer('slide', time, 70 + 15 * lateral / distance, 'Slide');
      } else slideStart = undefined;

      for (let i = 0; i < rivals.length; i++) {
        const o = b + 28 + 14 * i, r = rivals[i];
        const raw = buf[o + 10] - s;
        const gap = raw - Math.round(raw / length) * length;
        const rx = buf[o] - x, rz = buf[o + 2] - z;
        if (!continuous || speed < 60 || buf[o + 9] < 12 || (buf[o + 13] & 12) ||
            Math.abs(gap) > 18 || rx * rx + rz * rz > 400) {
          r.since = null;
          continue;
        }
        if (r.since == null || Math.abs(gap - r.last) > dt * 65 + 1) {
          r.since = time;
          r.ahead = false;
        }
        r.last = gap;
        if (gap > 2) r.ahead = true;
        if (gap < -2 && r.ahead) {
          if (time - r.since >= 0.25) offer('overtake', time, 100 + speed / 100, 'Overtake');
          r.ahead = false;
        } else if (time - r.since >= 1.2 && Math.abs(gap) < 10) {
          offer('battle', time, 55 + speed / 30 - Math.abs(gap), 'Close battle');
        }
      }
      prevX = x; prevZ = z; prevSpeed = speed; prevTime = time;
    }
    remaining -= limit / stride;
    if (!remaining) break;
  }
  if (!(time > 0)) return [];
  if (peak > 1) offer('speed', peakTime, 68, `Top speed · ${Math.round(peak)} km/h`);
  for (const stop of rp.pitLog || []) {
    const at = stop.at - origin;
    if (stop.phase === 'service' && at >= 0 && at <= time) offer('pit', at, 60, 'Pit stop');
  }

  // Take the strongest example of each type before filling remaining slots.
  const ranked = [...buckets.values()].sort((a, b) => b.score - a.score);
  const clips = [], kinds = new Set();
  for (const unique of [true, false]) {
    for (const event of ranked) {
      if (unique && kinds.has(event.kind)) continue;
      if (clips.some(c => Math.abs(c.time - event.time) < 7)) continue;
      clips.push({ ...event, start: Math.max(0, event.time - 4), end: Math.min(time, event.time + 3) });
      kinds.add(event.kind);
      if (clips.length === 10) break;
    }
    if (clips.length === 10) break;
  }
  return clips.sort((a, b) => a.time - b.time);
}

export class Highlights {
  constructor(game) {
    this.game = game;
    const stage = game.stageEl;
    const dock = stage.querySelector('#replay-overlay .rp-dock');
    const bar = this.bar = document.createElement('div');
    bar.className = 'rp-highlights hidden';
    bar.innerHTML = `<button type="button">▶ HIGHLIGHTS</button>
      <select aria-label="Play from highlight"></select>
      <button type="button" class="hidden">SKIP ▸</button>`;
    dock.append(bar);
    this.markers = document.createElement('div');
    this.markers.className = 'rp-highlight-marks hidden';
    this.markers.setAttribute('aria-hidden', 'true');
    dock.querySelector('.rp-scrub-wrap').append(this.markers);
    this.select = bar.querySelector('select');
    [this.toggle, this.skip] = bar.querySelectorAll('button');
    this.toggle.addEventListener('click', () => this.saved ? this.stop() : this.play(0));
    this.skip.addEventListener('click', () => this.play(this.index + 1));
    this.select.addEventListener('change', () => {
      this.play(this.select.selectedIndex - 1);
      this.select.blur();
    });
    bar.addEventListener('click', e => {
      // Pointer users expect Space to pause rather than activate the last button.
      if (e.detail && e.target.tagName === 'BUTTON') e.target.blur();
    });
    bar.addEventListener('keydown', e => {
      if (e.code === 'Space' || e.code === 'Enter') e.stopPropagation();
    });
    dock.querySelector('#rp-scrub').addEventListener('input', () => this.stop());
    stage.querySelector('#btn-res-highlights')?.addEventListener('click', () => {
      if (game._mpActive || game.replay.active) return;
      game.enterReplay({ fromResults: true });
      if (!game.replay.active) return;
      if (this.clips.length) this.play(0);
      else game.hud.showToast('NO HIGHLIGHTS — FULL REPLAY', 2);
    });
  }

  enter() {
    this.exit();
    const { replay, track, _mpActive } = this.game;
    if (!replay.active || (_mpActive && !replay.fromMpPodium && !replay.fromMpLobby)) return;
    this.clips = findHighlights(replay, track.totalLength);
    if (!this.clips.length) return;
    const duration = this.game._getReplayDuration();
    const prompt = new Option(`${this.clips.length} moment${this.clips.length === 1 ? '' : 's'} · Jump to…`);
    prompt.disabled = true;
    this.select.replaceChildren(prompt);
    for (const [i, clip] of this.clips.entries()) {
      const stamp = this.game._formatReplayClock(clip.time);
      this.select.add(new Option(`${i + 1} / ${this.clips.length}   ${clip.label}   ${stamp}`));
      const mark = document.createElement('i');
      mark.style.left = `${100 * clip.time / duration}%`;
      this.markers.append(mark);
    }
    this.select.selectedIndex = 0;
    this.bar.classList.remove('hidden');
    this.markers.classList.remove('hidden');
  }

  play(index) {
    const g = this.game, rp = g.replay, clip = this.clips[index];
    if (!rp.active || !clip) return this.stop();
    this.saved ??= { camera: rp.camMode, target: rp.targetIdx };
    this.index = index;
    this.cut = false;
    if (rp.targetIdx !== -1) g._setReplayTarget(-1);
    this.camera = ANGLES[clip.kind][0];
    g._setReplayCamera(this.camera);
    g._seekReplayTo(clip.start);
    if (!rp.playing) g._toggleReplayPlay();
    this.last = rp.cursorSec;
    this.toggle.textContent = '↩ FULL REPLAY';
    this.select.selectedIndex = index + 1;
    this.skip.classList.remove('hidden');
    this.skip.textContent = index + 1 === this.clips.length ? 'END ■' : 'SKIP ▸';
    for (const [i, mark] of Array.from(this.markers.children).entries()) mark.classList.toggle('current', i === index);
  }

  update(dt) {
    if (!this.saved) return;
    const g = this.game, rp = g.replay;
    if (!rp.active) return this.exit();
    // _stepReplay wraps to zero; any other jump is the user's seek. Never
    // take back a manually selected camera, driver or timeline position.
    const next = this.last + (rp.playing ? dt * rp.speed : 0);
    const wrapped = next >= g._getReplayDuration();
    if (Math.abs(rp.cursorSec - (wrapped ? 0 : next)) > 0.001 || rp.camMode !== this.camera || rp.targetIdx !== -1) {
      return this.stop();
    }
    this.last = rp.cursorSec;
    if (!rp.playing) return;
    const clip = this.clips[this.index];
    if (wrapped || this.last >= clip.end) {
      if (this.index + 1 < this.clips.length) return this.play(this.index + 1);
      g._toggleReplayPlay();
      g._seekReplayTo(clip.end);
      return this.stop();
    }
    if (!this.cut && this.last >= Math.max(clip.start + 1.5, clip.time - 0.6) && clip.end - this.last > 1) {
      this.cut = true;
      this.camera = ANGLES[clip.kind][1];
      g._setReplayCamera(this.camera);
    }
  }

  stop() {
    if (!this.saved) return;
    const saved = this.saved, g = this.game, rp = g.replay;
    this.saved = null;
    if (rp.active && rp.targetIdx === -1 && saved.target !== -1) g._setReplayTarget(saved.target);
    if (rp.active && rp.camMode === this.camera) g._setReplayCamera(saved.camera);
    this.toggle.textContent = '▶ HIGHLIGHTS';
    this.select.selectedIndex = 0;
    if (document.activeElement === this.skip) this.toggle.focus();
    this.skip.classList.add('hidden');
    this.markers.querySelector('.current')?.classList.remove('current');
  }

  exit() {
    this.stop();
    this.clips = [];
    this.bar.classList.add('hidden');
    this.markers.classList.add('hidden');
    this.markers.replaceChildren();
  }
}
