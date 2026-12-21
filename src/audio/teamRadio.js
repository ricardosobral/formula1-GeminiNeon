/**
 * Context-aware F1 Race Engineer Team Radio.
 *
 * Uses the browser's Web Speech API (choosing a crisp British/English voice when available) paired with
 * procedural WebAudio F1 radio squelch beeps and an F1 TV broadcast-style subtitle card (#hud-radio).
 * Zero API calls, zero latency, and strict cooldowns so callouts stay helpful and never spam.
 */

const STORAGE_KEY = 'f1_gn_team_radio_v1';
const VALID_MODES = new Set(['on', 'sub', 'off']);
const WHEEL_NAMES = ['Front-left', 'Front-right', 'Rear-left', 'Rear-right'];
const COMPOUND_NAMES = { soft: 'soft', medium: 'medium', hard: 'hard' };

const PRESSURE_LINES = [
  (code, gap) => `${code} is ${gap} behind in your mirrors. Stay calm, defend the inside, smooth on the throttle.`,
  (code, gap) => `Pressure from ${code}, ${gap} back. Keep your eyes ahead and hit your apexes.`,
  (code, gap) => `${code} closing, ${gap} behind. Don't overdrive the braking zones — you've got the pace.`,
];

function fmtGap(sec) {
  if (!Number.isFinite(sec) || sec <= 0.05) return 'right on your gearbox';
  if (sec < 1.0) return `${Math.max(1, Math.round(sec * 10))} tenths`;
  return `${sec.toFixed(1)} seconds`;
}

function pickVoice() {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;
  const preferred = [
    /Google UK English Male/i,
    /\bDaniel\b.*en[-_]GB/i,
    /\bDaniel\b/i,
    /\bArthur\b/i,
    /\bOliver\b/i,
    /\bRyan\b.*en/i,
    /en[-_]GB/i,
    /Google US English/i,
    /\bAlex\b|\bAaron\b|\bTom\b/i,
    /^en/i,
  ];
  for (const re of preferred) {
    const match = voices.find((v) => re.test(`${v.name} ${v.lang}`));
    if (match) return match;
  }
  return voices[0];
}

export class TeamRadio {
  constructor(getAudioCtx = null, getMasterVolume = null) {
    this._getAudioCtx = getAudioCtx;
    this._getMasterVolume = getMasterVolume;
    this.mode = 'on'; // 'on' | 'sub' | 'off'
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (VALID_MODES.has(saved)) this.mode = saved;
    } catch { /* ignore */ }
    this.muted = false;
    this._voice = null;
    this._el = document.getElementById('hud-radio');
    this._elText = document.getElementById('hud-radio-text');
    this._elTag = document.getElementById('hud-radio-tag');
    this._hideTimer = null;
    this._speaking = false;
    this._lastSpokeAt = -999;
    this._lastByTopic = new Map();
    this._pressureIdx = 0;

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      this._voice = pickVoice();
      window.speechSynthesis.onvoiceschanged = () => { this._voice = pickVoice(); };
    }
    this.reset();
  }

  setMode(mode) {
    const next = VALID_MODES.has(mode) ? mode : 'on';
    this.mode = next;
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
    if (next === 'off') this.cancel();
    return next;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) this._stopSpeech();
  }

  reset() {
    this.cancel();
    this._lastSpokeAt = -999;
    this._lastByTopic.clear();
    this._stablePos = null;
    this._pendingPos = null;
    this._pendingPosTime = 0;
    this._pressureTime = 0;
    this._chaseTime = 0;
    this._wearStage = 0; // 0 none, 1=55%, 2=32%, 3=16%
    this._warnedWing = false;
    this._warnedFloor = false;
    this._warnedFinalLap = false;
    this._warnedStart = false;
    this._wasInPit = false;
    this._raceElapsed = 0;
  }

  onPitExit(compound = 'soft') {
    this._wearStage = 0;
    this._warnedWing = false;
    this._warnedFloor = false;
    const c = COMPOUND_NAMES[compound] || compound || 'fresh';
    this.say(`Clean stop, fresh ${c}s fitted. Watch the cold tyres on the out-lap.`, { topic: 'pit', cooldown: 10, urgent: true });
  }

  onPenalty(sec, reason) {
    const why = reason === 'collision' ? 'the collision' : 'track limits';
    this.say(`Copy, ${sec} second penalty for ${why}. Heads down, we can pull the gap.`, { topic: 'penalty', cooldown: 6, urgent: true });
  }

  onWarning(who) {
    const name = who && who !== 'ANOTHER CAR' ? who : 'the car ahead';
    this.say(`Careful with ${name} — that's a warning from the stewards. Next one costs time.`, { topic: 'warn', cooldown: 10, urgent: true });
  }

  onSector(index, sec, isBest) {
    if (!isBest || !Number.isFinite(sec) || sec <= 0) return;
    this.say(`Purple sector ${index + 1}, ${sec.toFixed(1)} seconds. Great pace!`, { topic: 'sector', cooldown: 32 });
  }

  onFinish(pos) {
    const p = Math.max(1, Math.round(pos || 1));
    let line;
    if (p === 1) line = 'Get in there! P1! What a drive!';
    else if (p <= 3) line = `Podium! P${p}! Fantastic job today!`;
    else line = `Chequered flag, P${p}. Solid race, well driven.`;
    this.say(line, { topic: 'finish', cooldown: 2, urgent: true, force: true });
  }

  test() {
    const prev = this.mode;
    if (prev === 'off') this.setMode('on');
    this.say('Radio check — loud and clear. P2, gap ahead is 1.2 seconds. Keep pushing!', { topic: 'test', cooldown: 0, urgent: true, force: true });
  }

  _playBeep(kind = 'in') {
    if (this.muted || this.mode === 'off') return;
    const ctx = this._getAudioCtx?.();
    if (!ctx || ctx.state === 'suspended') return;
    const vol = Math.min(1, Math.max(0, this._getMasterVolume?.() ?? 0.9)) * 0.11;
    if (vol <= 0.002) return;
    try {
      const t = ctx.currentTime;
      const tone = (freq, start, dur, gainPeak) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(gainPeak, start + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(g).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.01);
      };
      if (kind === 'in') {
        tone(1760, t, 0.045, vol);
        tone(2340, t + 0.052, 0.055, vol * 1.05);
      } else {
        tone(1480, t, 0.042, vol * 0.72);
      }
      // Subtle bandpassed squelch click
      const len = Math.floor(ctx.sampleRate * (kind === 'in' ? 0.036 : 0.024));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1450;
      bp.Q.value = 1.6;
      const ng = ctx.createGain();
      ng.gain.value = vol * 0.48;
      src.connect(bp).connect(ng).connect(ctx.destination);
      src.start(t);
    } catch { /* ignore */ }
  }

  _stopSpeech() {
    this._speaking = false;
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
  }

  cancel() {
    this._stopSpeech();
    if (this._hideTimer) { clearTimeout(this._hideTimer); this._hideTimer = null; }
    this._el?.classList.add('hidden');
  }

  _showCard(text, tag = 'RACE ENGINEER') {
    if (!this._el || !this._elText) return;
    if (this._elTag) this._elTag.textContent = tag;
    this._elText.textContent = `“${text}”`;
    this._el.classList.remove('hidden');
  }

  _scheduleHide(ms, withOutBeep = true) {
    if (this._hideTimer) clearTimeout(this._hideTimer);
    this._hideTimer = setTimeout(() => {
      this._hideTimer = null;
      this._speaking = false;
      if (withOutBeep) this._playBeep('out');
      this._el?.classList.add('hidden');
    }, ms);
  }

  say(text, { topic = 'general', cooldown = 18, urgent = false, force = false, tag = 'RACE ENGINEER' } = {}) {
    if (!text || this.mode === 'off') return false;
    const now = performance.now() / 1000;
    const globalGap = urgent ? 3.5 : 13.0;
    if (!force && now - this._lastSpokeAt < globalGap) return false;
    if (!force && now - (this._lastByTopic.get(topic) ?? -999) < cooldown) return false;
    if (this._speaking && !urgent && !force) return false;

    this._lastSpokeAt = now;
    this._lastByTopic.set(topic, now);
    this._stopSpeech();
    this._showCard(text, tag);
    this._playBeep('in');

    const estMs = Math.max(2800, Math.min(6500, text.length * 56 + 1100));
    const canSpeak = this.mode === 'on' && !this.muted && typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    if (canSpeak) {
      try {
        const u = new SpeechSynthesisUtterance(text);
        const voice = this._voice || pickVoice();
        if (voice) { this._voice = voice; u.voice = voice; u.lang = voice.lang; }
        else { u.lang = 'en-GB'; }
        u.rate = 1.06;
        u.pitch = 0.90;
        u.volume = Math.min(1, Math.max(0.15, (this._getMasterVolume?.() ?? 0.9) * 0.92));
        this._speaking = true;
        u.onend = () => {
          this._speaking = false;
          this._playBeep('out');
          this._scheduleHide(850, false);
        };
        u.onerror = () => {
          this._speaking = false;
          this._scheduleHide(1800, false);
        };
        // Safety fallback in case a browser skips onend
        this._scheduleHide(estMs + 1800, true);
        window.speechSynthesis.speak(u);
        return true;
      } catch { /* fall through to subtitle-only timer */ }
    }
    this._scheduleHide(estMs, true);
    return true;
  }

  /** Periodic tick from the main loop (safe to call every frame; throttled internally). */
  update(dt, s) {
    if (this.mode === 'off' || !s?.started || s.paused || s.replay) return;
    if (s.inPit) {
      this._wasInPit = true;
      return;
    }
    if (this._wasInPit) {
      this._wasInPit = false;
      this.onPitExit(s.compound);
      return;
    }

    // Track damage warnings in any active driving mode
    const parts = s.damageParts;
    if (parts) {
      if (!this._warnedWing && ((parts.wingL || 0) >= 0.35 || (parts.wingR || 0) >= 0.35)) {
        this._warnedWing = true;
        this.say('Front wing damage — watch for understeer in the fast corners. Box to repair.', { topic: 'dmg_wing', cooldown: 20, urgent: true });
        return;
      }
      if (!this._warnedFloor && (parts.floor || 0) >= 0.42) {
        this._warnedFloor = true;
        this.say('Floor damage detected. Rear grip will be lower, manage the exits.', { topic: 'dmg_floor', cooldown: 20, urgent: true });
        return;
      }
    }

    // Tyre wear milestones
    const wear = s.maxTireWear || 0;
    const comp = COMPOUND_NAMES[s.compound] || s.compound || 'tyre';
    if (wear >= 0.84 && this._wearStage < 3) {
      this._wearStage = 3;
      this.say('Box this lap, box this lap. Tyres are nearly done.', { topic: 'wear', cooldown: 15, urgent: true });
      return;
    } else if (wear >= 0.68 && this._wearStage < 2) {
      this._wearStage = 2;
      const wName = WHEEL_NAMES[s.worstWheelIdx ?? 0] || 'Tyres';
      this.say(`${wName} is starting to wear — around thirty percent left. Box window is opening.`, { topic: 'wear', cooldown: 20 });
      return;
    } else if (wear >= 0.45 && this._wearStage < 1) {
      this._wearStage = 1;
      this.say(`Tyres looking solid, about fifty-five percent life on these ${comp}s.`, { topic: 'wear', cooldown: 20 });
      return;
    }

    if (!s.isRace || s.phase !== 'racing') return;
    this._raceElapsed += dt;

    // Brief lights-out encouragement
    if (!this._warnedStart && this._raceElapsed >= 1.6) {
      this._warnedStart = true;
      this._stablePos = s.pos;
      if (s.totalLaps >= 3) {
        this.say(`Clean start. Keep it tidy into Turn 1 — you're P${s.pos}.`, { topic: 'start', cooldown: 60 });
      }
      return;
    }

    // Final lap
    if (!this._warnedFinalLap && s.totalLaps >= 2 && s.displayLap >= s.totalLaps) {
      this._warnedFinalLap = true;
      const tail = s.behind && s.behind.gap < 2.5 ? `${s.behind.code} is ${fmtGap(s.behind.gap)} behind — ` : '';
      this.say(`Final lap! You're P${s.pos}. ${tail}Keep it clean and bring it home!`, { topic: 'final', cooldown: 60, urgent: true });
      return;
    }

    // Position change (debounced 1.5s so side-by-side flicker doesn't spam)
    if (this._raceElapsed > 5.0 && Number.isFinite(s.pos)) {
      if (this._stablePos == null) {
        this._stablePos = s.pos;
      } else if (s.pos !== this._stablePos) {
        if (this._pendingPos === s.pos) {
          this._pendingPosTime += dt;
          if (this._pendingPosTime >= 1.5) {
            const gained = s.pos < this._stablePos;
            this._stablePos = s.pos;
            this._pendingPos = null;
            this._pendingPosTime = 0;
            if (gained) {
              const tail = s.ahead ? `Gap to ${s.ahead.code} ahead is ${fmtGap(s.ahead.gap)}.` : 'You lead the race!';
              this.say(`Great move! That's P${s.pos}. ${tail}`, { topic: 'pos', cooldown: 15 });
              return;
            } else {
              const tail = s.ahead ? `${s.ahead.code} is ${fmtGap(s.ahead.gap)} ahead.` : 'Keep pushing.';
              this.say(`Lost a place, now P${s.pos}. Stay calm — ${tail}`, { topic: 'pos', cooldown: 18 });
              return;
            }
          }
        } else {
          this._pendingPos = s.pos;
          this._pendingPosTime = 0;
        }
      } else {
        this._pendingPos = null;
        this._pendingPosTime = 0;
      }
    }

    // Under pressure from rival behind
    if (this._raceElapsed > 10.0 && s.behind && s.behind.gap < 0.65 && s.speedKmh > 60) {
      this._pressureTime += dt;
      if (this._pressureTime >= 3.5) {
        this._pressureTime = 0;
        const fn = PRESSURE_LINES[this._pressureIdx++ % PRESSURE_LINES.length];
        this.say(fn(s.behind.code, fmtGap(s.behind.gap)), { topic: 'pressure', cooldown: 28 });
        return;
      }
    } else {
      this._pressureTime = Math.max(0, this._pressureTime - dt * 1.5);
    }

    // Chasing rival in overtake range
    if (this._raceElapsed > 12.0 && s.ahead && s.ahead.gap < 0.95 && s.overtakeAvailable && (s.ersEnergy ?? 0) > 0.25 && s.speedKmh > 80) {
      this._chaseTime += dt;
      if (this._chaseTime >= 3.5) {
        this._chaseTime = 0;
        this.say(`You're ${fmtGap(s.ahead.gap)} behind ${s.ahead.code}. Overtake mode is ready on the straight — push now.`, { topic: 'chase', cooldown: 30 });
      }
    } else {
      this._chaseTime = Math.max(0, this._chaseTime - dt * 1.5);
    }
  }
}
