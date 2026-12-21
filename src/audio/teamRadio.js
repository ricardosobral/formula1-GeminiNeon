/**
 * Context-aware F1 Race Engineer Team Radio.
 *
 * Synthesizes expressive, acting-directed British pit-wall speech via Gemini 3.8 Flash TTS (/api/radio)
 * and routes the decoded WAV straight through a real WebAudio F1 pit-wall radio DSP chain:
 *   320 Hz HPF -> 3100 Hz LPF -> 1650 Hz nasal presence peak -> soft-clip transmitter overdrive ->
 *   aggressive compressor -> continuous gated carrier static bed + dual-tone PTT squelch chirps.
 *
 * While the engineer is talking, the game audio gently ducks so every syllable cuts cleanly over the engine.
 * Includes an in-memory LRU AudioBuffer cache (48 clips) and gracefully falls back to squelch beep + crisp
 * subtitle card if offline or if GEMINI_API_KEY is not configured (never robotic browser speechSynthesis).
 */

const STORAGE_KEY = 'f1_gn_team_radio_v1';
const CHATTER_KEY = 'f1_gn_team_radio_chatter_v1';
const VALID_MODES = new Set(['on', 'sub', 'off']);
const VALID_CHATTER = new Set(['none', 'min', 'med', 'high']);
// Topics allowed at the "bare minimum" chatter level (essential safety, race-control & finish calls only).
const MIN_TOPICS = new Set(['dmg_wing', 'dmg_floor', 'wear_crit', 'penalty', 'warn', 'final', 'finish', 'test']);
const WHEEL_NAMES = ['Front-left', 'Front-right', 'Rear-left', 'Rear-right'];
const COMPOUND_NAMES = { soft: 'softs', medium: 'mediums', hard: 'hards' };
const CACHE_MAX = 48;

// Spoken surnames so the engineer sounds natural ("Leclerc") instead of spelling "L-E-C".
const DRIVER_NAMES = {
  VER: 'Verstappen', HAM: 'Hamilton', LEC: 'Leclerc', NOR: 'Norris', PIA: 'Piastri',
  RUS: 'Russell', ALO: 'Alonso', SAI: 'Sainz', GAS: 'Gasly', ALB: 'Albon',
  BOR: 'Bortoleto', ANT: 'Antonelli', TSU: 'Tsunoda', OCO: 'Ocon', HUL: 'Hulkenberg',
  STR: 'Stroll', LAW: 'Lawson', BEA: 'Bearman', HAD: 'Hadjar', MAG: 'Magnussen',
  COL: 'Colapinto', DOO: 'Doohan', BOT: 'Bottas', PER: 'Perez',
};

const PRESSURE_LINES = [
  (name, gap) => `Okay mate, ${name} is ${gap} back. Stay calm, cover the inside, smooth on the throttle.`,
  (name, gap) => `Pressure from ${name}, ${gap} behind. Deep breath — eyes forward, hit your apexes.`,
  (name, gap) => `${name}'s closing, ${gap} in your mirrors. Don't overdrive the braking zones, you've got the pace.`,
];

const OVERTAKE_OPENERS = [
  'Nice move!',
  'Great overtake!',
  'Clean pass!',
  'Lovely move, mate!',
  'Brilliant pass!',
];

const SECTOR_LINES = [
  (n, s) => `Purple sector ${n}, ${s}. Great pace, keep it hooked up.`,
  (n, s) => `Fastest sector ${n} of anyone — ${s}. Nice and smooth.`,
  (n, s) => `Purple in sector ${n}, ${s}. Really strong through there.`,
];

const CHASE_LINES = [
  (name, gap) => `You're ${gap} off ${name}. Overtake mode's armed — push on the straight!`,
  (name, gap) => `Right on ${name}'s tail, ${gap} back. Use the battery down the straight.`,
  (name, gap) => `${gap} to ${name} now — good exit here and you can have them.`,
];

const ERS_LINES = [
  'Battery is topped up — feel free to lean on boost down the next straight.',
  'Plenty of energy left in the pack, use some boost to build a cushion.',
  'Full charge on the battery — deploy a bit on the exit when you have clean air.',
];

function buildContextSummary(s, situation, aheadDelta, behindDelta) {
  if (!s) return '';
  const parts = [];
  if (s.trackName) parts.push(`circuit=${s.trackName}`);
  if (s.isRace && s.totalLaps) parts.push(`lap=${s.displayLap}/${s.totalLaps}`);
  if (s.isRace && s.pos) parts.push(`position=P${s.pos}`);
  if (s.ahead) {
    const trend = aheadDelta !== null && Math.abs(aheadDelta) >= 0.25
      ? (aheadDelta < 0 ? `, closing by ${Math.abs(aheadDelta).toFixed(1)}s` : `, falling back ${aheadDelta.toFixed(1)}s`)
      : '';
    parts.push(`ahead=${spokenDriver(s.ahead.code)} ${fmtGap(s.ahead.gap)}${trend}`);
  } else if (s.isRace && s.pos === 1) {
    parts.push('ahead=none (leading)');
  }
  if (s.behind) {
    const trend = behindDelta !== null && Math.abs(behindDelta) >= 0.25
      ? (behindDelta > 0 ? `, pulling away +${behindDelta.toFixed(1)}s` : `, they closed ${Math.abs(behindDelta).toFixed(1)}s`)
      : '';
    parts.push(`behind=${spokenDriver(s.behind.code)} ${fmtGap(s.behind.gap)}${trend}`);
  }
  const life = Math.max(0, Math.round((1 - (s.maxTireWear || 0)) * 100));
  parts.push(`tyres=${COMPOUND_NAMES[s.compound] || 'tyres'} ${life}% life`);
  parts.push(`battery=${Math.round((s.ersEnergy ?? 0) * 100)}%`);
  if (situation) parts.push(`situation=${situation}`);
  return parts.join(', ');
}

function spokenDriver(code) {
  const key = String(code || '').toUpperCase().slice(0, 3);
  return DRIVER_NAMES[key] || key || 'the car ahead';
}

function fmtGap(sec) {
  if (!Number.isFinite(sec) || sec <= 0.08) return 'right on your gearbox';
  if (sec < 1.0) {
    const t = Math.max(1, Math.round(sec * 10));
    return t === 1 ? 'a tenth' : `${t} tenths`;
  }
  const rounded = sec.toFixed(1);
  return rounded === '1.0' ? 'one second' : `${rounded} seconds`;
}

function makeDriveCurve(amount = 3.2, samples = 1024) {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    // Slight asymmetry mimics headset mic & VHF transmitter saturation
    curve[i] = Math.tanh((x + 0.08) * amount) - Math.tanh(0.08 * amount);
  }
  return curve;
}

function base64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export class TeamRadio {
  constructor(getAudioCtx = null, getMasterVolume = null, getIdToken = null, setDucking = null) {
    this._getAudioCtx = getAudioCtx;
    this._getMasterVolume = getMasterVolume;
    this._getIdToken = getIdToken;
    this._setDucking = setDucking;
    this.mode = 'on'; // 'on' | 'sub' | 'off'
    this.chatter = 'med'; // 'none' | 'min' | 'med' | 'high'
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (VALID_MODES.has(saved)) this.mode = saved;
      const savedChatter = localStorage.getItem(CHATTER_KEY);
      if (VALID_CHATTER.has(savedChatter)) this.chatter = savedChatter;
    } catch { /* ignore */ }
    this.muted = false;
    this._el = document.getElementById('hud-radio');
    this._elText = document.getElementById('hud-radio-text');
    this._elTag = document.getElementById('hud-radio-tag');
    this._hideTimer = null;
    this._activeSrc = null;
    this._activeBed = null;
    this._activeAbort = null;
    this._reqSeq = 0;
    this._speaking = false;
    this._lastSpokeAt = -999;
    this._lastByTopic = new Map();
    this._pressureIdx = 0;
    this._overtakeIdx = 0;
    this._sectorIdx = 0;
    this._chaseIdx = 0;
    this._ersIdx = 0;
    this._checkinIdx = 0;
    this._recentLines = [];
    this._cache = new Map(); // key -> AudioBuffer
    this._noiseBuf = null;
    this._chain = null;
    this._warnedUnavailable = false;
    this._latestState = null;
    this.reset();
  }

  setMode(mode) {
    const next = VALID_MODES.has(mode) ? mode : 'on';
    this.mode = next;
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
    if (next === 'off') this.cancel();
    return next;
  }

  setChatter(level) {
    const next = VALID_CHATTER.has(level) ? level : 'med';
    this.chatter = next;
    try { localStorage.setItem(CHATTER_KEY, next); } catch { /* ignore */ }
    if (next === 'none') this.cancel();
    return next;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) this._stopAudio();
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
    this._wearStage = 0;
    this._warnedWing = false;
    this._warnedFloor = false;
    this._warnedFinalLap = false;
    this._warnedTwoToGo = false;
    this._warnedHalfway = false;
    this._warnedStart = false;
    this._wasInPit = false;
    this._raceElapsed = 0;
    this._fullErsTime = 0;
    this._lastCheckinAhead = null;
    this._lastCheckinBehind = null;
    this._lastCheckinAt = -999;
    this._lastCheckinPos = null;
  }

  onPitExit(compound = 'soft') {
    this._wearStage = 0;
    this._warnedWing = false;
    this._warnedFloor = false;
    const c = COMPOUND_NAMES[compound] || 'fresh tyres';
    this.say(`Clean stop, mate — fresh ${c} on. Watch the cold fronts on the out-lap.`, {
      topic: 'pit', cooldown: 10, urgent: true, mood: 'calm',
      isStillValid: (s) => !s || (!s.inPit && (s.maxTireWear || 0) < 0.15 && !s.paused && !s.replay),
    });
  }

  onPenalty(sec, reason) {
    const why = reason === 'collision' ? 'the contact' : 'track limits';
    this.say(`Copy, ${sec} second penalty for ${why}. Forget it, heads down — we can pull the gap.`, {
      topic: 'penalty', cooldown: 6, urgent: true, mood: 'urgent',
      isStillValid: (s) => !s || (s.phase !== 'finished' && !s.paused && !s.replay),
    });
  }

  onWarning(who) {
    const name = who && who !== 'ANOTHER CAR' ? spokenDriver(who) : 'that car';
    this.say(`Careful with ${name}, mate — black and white warning. Next one costs us time.`, {
      topic: 'warn', cooldown: 10, urgent: true, mood: 'urgent',
      isStillValid: (s) => !s || (s.phase !== 'finished' && !s.paused && !s.replay),
    });
  }

  onSector(index, sec, isBest) {
    if (!isBest || !Number.isFinite(sec) || sec <= 0) return;
    const dmgAtQueue = this._latestState?.damageSum || 0;
    const fn = SECTOR_LINES[this._sectorIdx++ % SECTOR_LINES.length];
    this.say(fn(index + 1, sec.toFixed(1)), {
      topic: 'sector', cooldown: 34, mood: 'excited',
      isStillValid: (s) => !s || (!s.paused && !s.replay && s.speedKmh > 55 && !s.spinning && (s.damageSum || 0) <= dmgAtQueue + 0.1),
    });
  }

  onFinish(pos) {
    const p = Math.max(1, Math.round(pos || 1));
    if (p === 1) {
      this.say('GET IN THERE! P1! What a drive mate, you’ve won the Grand Prix!', { topic: 'finish', cooldown: 2, urgent: true, force: true, mood: 'win', maxAgeMs: 9000 });
    } else if (p <= 3) {
      this.say(`Yes! Podium, P${p}! Brilliant drive today, well earned!`, { topic: 'finish', cooldown: 2, urgent: true, force: true, mood: 'excited', maxAgeMs: 9000 });
    } else {
      this.say(`And that's the flag, P${p}. Solid shift out there, bring it home.`, { topic: 'finish', cooldown: 2, urgent: true, force: true, mood: 'calm', maxAgeMs: 9000 });
    }
  }

  async test(onStatus = null) {
    if (this.mode === 'off') this.setMode('on');
    onStatus?.('Keying pit-wall radio…');
    const res = await this.say(
      'Radio check, loud and clear mate. You are P2, Verstappen is 1.2 seconds up the road. Let’s go get him.',
      { topic: 'test', cooldown: 0, urgent: true, force: true, mood: 'excited', returnStatus: true }
    );
    onStatus?.(res?.statusText || 'Ready');
    return res;
  }

  _ensureNoiseBuffer(ctx) {
    if (this._noiseBuf && this._noiseBuf.sampleRate === ctx.sampleRate) return this._noiseBuf;
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    // Lightly pink-tinted noise sounds closer to VHF carrier static than harsh pure white noise
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.950 * b2 + w * 0.048;
      d[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.22) * 1.6));
    }
    this._noiseBuf = buf;
    return buf;
  }

  /** Lazily build the authentic F1 VHF pit-wall radio DSP chain on the shared AudioContext. */
  _ensureRadioChain(ctx) {
    if (this._chain && this._chain.ctx === ctx) return this._chain;
    const input = ctx.createGain();
    input.gain.value = 1.45;

    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 330;
    hpf.Q.value = 0.85;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 3050;
    lpf.Q.value = 0.95;

    const midPeak = ctx.createBiquadFilter();
    midPeak.type = 'peaking';
    midPeak.frequency.value = 1650;
    midPeak.Q.value = 1.35;
    midPeak.gain.value = 6.5;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDriveCurve(2.9);
    shaper.oversample = '2x';

    // Second gentle lowpass after distortion tames harsh upper-harmonic fizz
    const postLpf = ctx.createBiquadFilter();
    postLpf.type = 'lowpass';
    postLpf.frequency.value = 3400;
    postLpf.Q.value = 0.7;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24;
    comp.knee.value = 10;
    comp.ratio.value = 10;
    comp.attack.value = 0.003;
    comp.release.value = 0.085;

    const out = ctx.createGain();
    out.gain.value = 1.0;

    input.connect(hpf)
      .connect(lpf)
      .connect(midPeak)
      .connect(shaper)
      .connect(postLpf)
      .connect(comp)
      .connect(out)
      .connect(ctx.destination);

    this._chain = { ctx, input, out };
    return this._chain;
  }

  _playBeep(kind = 'in') {
    if (this.muted || this.mode === 'off') return;
    const ctx = this._getAudioCtx?.();
    if (!ctx || ctx.state === 'suspended') return;
    const vol = Math.min(1.2, Math.max(0, this._getMasterVolume?.() ?? 0.9)) * 0.13;
    if (vol <= 0.002) return;
    try {
      const t = ctx.currentTime;
      const tone = (freq, start, dur, peak) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(peak, start + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(g).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.01);
      };
      if (kind === 'in') {
        tone(1760, t, 0.044, vol);
        tone(2340, t + 0.050, 0.052, vol * 1.08);
      } else {
        tone(1480, t, 0.042, vol * 0.78);
      }
      // Crisp PTT squelch burst
      const src = ctx.createBufferSource();
      src.buffer = this._ensureNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1550;
      bp.Q.value = 1.5;
      const ng = ctx.createGain();
      const dur = kind === 'in' ? 0.055 : 0.040;
      ng.gain.setValueAtTime(vol * 0.75, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp).connect(ng).connect(ctx.destination);
      src.start(t, Math.random() * 0.5, dur + 0.01);
    } catch { /* ignore */ }
  }

  _stopAudio() {
    this._speaking = false;
    try { this._activeSrc?.stop(); } catch { /* ignore */ }
    try { this._activeBed?.stop(); } catch { /* ignore */ }
    this._activeSrc = null;
    this._activeBed = null;
    this._setDucking?.(false);
  }

  cancel() {
    this._reqSeq++;
    try { this._activeAbort?.abort(); } catch { /* ignore */ }
    this._activeAbort = null;
    this._stopAudio();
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
      this._setDucking?.(false);
      if (withOutBeep) this._playBeep('out');
      this._el?.classList.add('hidden');
    }, ms);
  }

  _cacheGet(key) {
    const hit = this._cache.get(key);
    if (!hit) return null;
    this._cache.delete(key);
    this._cache.set(key, hit);
    return hit;
  }

  _cacheSet(key, buf) {
    if (this._cache.has(key)) this._cache.delete(key);
    this._cache.set(key, buf);
    if (this._cache.size > CACHE_MAX) {
      const oldest = this._cache.keys().next().value;
      this._cache.delete(oldest);
    }
  }

  async _fetchVoiceBuffer(ctx, text, mood, signal, { rewrite = false, context = '' } = {}) {
    const cacheKey = `${mood}|${text.toLowerCase()}`;
    if (!rewrite) {
      const cached = this._cacheGet(cacheKey);
      if (cached) return { buffer: cached, text, source: 'cache' };
    }

    const token = await this._getIdToken?.().catch(() => '');
    const payload = rewrite && context
      ? { text, mood, rewrite: true, context, recent: this._recentLines.slice(-6) }
      : { text, mood };
    const r = await fetch('/api/radio', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
      signal,
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok || !json.audio) {
      const msg = json.message || `HTTP ${r.status}`;
      return { buffer: null, text, error: json.error || 'failed', message: msg };
    }
    const spokenText = (typeof json.text === 'string' && json.text.trim()) ? json.text.trim() : text;
    const ab = base64ToArrayBuffer(json.audio);
    const decoded = await ctx.decodeAudioData(ab.slice(0));
    this._cacheSet(`${mood}|${spokenText.toLowerCase()}`, decoded);
    return { buffer: decoded, text: spokenText, source: json.cached ? 'server-cache' : 'gemini', model: json.model };
  }

  _playBufferThroughRadio(ctx, buffer) {
    const chain = this._ensureRadioChain(ctx);
    const master = Math.min(1.4, Math.max(0.15, this._getMasterVolume?.() ?? 0.9));
    chain.out.gain.setValueAtTime(master * 1.15, ctx.currentTime);

    this._setDucking?.(true);
    this._playBeep('in');

    const startAt = ctx.currentTime + 0.09; // let the open-PTT chirp breathe first
    const dur = buffer.duration;

    // 1. Voice through F1 bandpass + overdrive + compressor chain
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(chain.input);
    this._activeSrc = src;

    // 2. Subtle continuous pit-wall VHF carrier hiss while mic is keyed open
    const bed = ctx.createBufferSource();
    bed.buffer = this._ensureNoiseBuffer(ctx);
    bed.loop = true;
    const bedFilter = ctx.createBiquadFilter();
    bedFilter.type = 'bandpass';
    bedFilter.frequency.value = 1350;
    bedFilter.Q.value = 0.9;
    const bedGain = ctx.createGain();
    bedGain.gain.setValueAtTime(0.0001, startAt);
    bedGain.gain.linearRampToValueAtTime(master * 0.028, startAt + 0.04);
    bedGain.gain.setValueAtTime(master * 0.028, startAt + Math.max(0.05, dur - 0.03));
    bedGain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur + 0.06);
    bed.connect(bedFilter).connect(bedGain).connect(ctx.destination);
    this._activeBed = bed;

    this._speaking = true;
    src.onended = () => {
      if (this._activeSrc !== src) return;
      this._activeSrc = null;
      try { bed.stop(); } catch { /* ignore */ }
      this._activeBed = null;
      this._speaking = false;
      this._setDucking?.(false);
      this._playBeep('out');
      this._scheduleHide(750, false);
    };

    bed.start(startAt);
    src.start(startAt);
    this._scheduleHide(Math.ceil((dur + 1.4) * 1000), true);
  }

  async say(text, { topic = 'general', cooldown = 18, urgent = false, force = false, tag = 'RACE ENGINEER', mood = 'calm', isStillValid = null, maxAgeMs = 5500, rewrite = false, context = '' } = {}) {
    if (!text || this.mode === 'off') return { ok: false, statusText: 'Team radio is off' };
    if (!force && this.chatter === 'none') return { ok: false };
    if (!force && this.chatter === 'min' && !MIN_TOPICS.has(topic)) return { ok: false };
    const queuedAtMs = performance.now();
    const now = queuedAtMs / 1000;
    const isHigh = this.chatter === 'high';
    const isMin = this.chatter === 'min';
    const globalGap = urgent ? (isHigh ? 2.8 : 4.0) : (isHigh ? 7.5 : isMin ? 22.0 : 14.0);
    const effCooldown = isHigh ? cooldown * 0.55 : isMin ? cooldown * 1.35 : cooldown;
    if (!force && now - this._lastSpokeAt < globalGap) return { ok: false };
    if (!force && now - (this._lastByTopic.get(topic) ?? -999) < effCooldown) return { ok: false };
    if (this._speaking && !urgent && !force) return { ok: false };
    if (!force && isStillValid && !isStillValid(this._latestState)) return { ok: false };

    const seq = ++this._reqSeq;
    try { this._activeAbort?.abort(); } catch { /* ignore */ }
    this._activeAbort = null;
    this._stopAudio();

    const commitCooldown = (spoken = text) => {
      const tNow = performance.now() / 1000;
      this._lastSpokeAt = tNow;
      this._lastByTopic.set(topic, tNow);
      if (spoken && topic !== 'test') {
        this._recentLines.push(spoken);
        if (this._recentLines.length > 8) this._recentLines.shift();
      }
    };

    const stillTrueNow = () => {
      if (force) return true;
      if (performance.now() - queuedAtMs > maxAgeMs) return false;
      if (this._latestState && (this._latestState.paused || this._latestState.replay)) return false;
      if (isStillValid && !isStillValid(this._latestState)) return false;
      return true;
    };

    const estMs = Math.max(2800, Math.min(6500, text.length * 56 + 1100));
    const ctx = this._getAudioCtx?.();
    const wantVoice = this.mode === 'on' && !this.muted && Boolean(ctx);

    if (!wantVoice) {
      if (!stillTrueNow()) return { ok: false };
      commitCooldown();
      this._showCard(text, tag);
      this._playBeep('in');
      this._scheduleHide(estMs, true);
      return { ok: true, statusText: this.muted ? 'Audio muted (subtitle shown)' : 'Subtitles only' };
    }

    if (ctx.state === 'suspended') {
      try { await ctx.resume(); } catch { /* ignore */ }
    }

    const ac = new AbortController();
    this._activeAbort = ac;
    this._speaking = true;
    try {
      const res = await this._fetchVoiceBuffer(ctx, text, mood, ac.signal, { rewrite, context });
      if (seq !== this._reqSeq || this.mode === 'off' || this.muted) {
        this._speaking = false;
        return { ok: false };
      }
      // Re-verify AFTER the async TTS fetch completes so we never celebrate a move after a crash.
      // (Note: _fetchVoiceBuffer already cached the WAV for instant reuse later.)
      if (!stillTrueNow()) {
        this._speaking = false;
        return { ok: false, stale: true };
      }
      const finalText = res.text || text;
      if (res.buffer) {
        commitCooldown(finalText);
        this._showCard(finalText, tag);
        this._playBufferThroughRadio(ctx, res.buffer);
        const via = res.source === 'cache' || res.source === 'server-cache' ? 'cached' : 'Gemini 3.8 TTS';
        return { ok: true, statusText: `Playing (${via}) — “${finalText}”` };
      }
      if (!this._warnedUnavailable) {
        this._warnedUnavailable = true;
        console.warn('[TeamRadio] Gemini voice unavailable, showing subtitles only:', res.message);
      }
      this._speaking = false;
      commitCooldown();
      this._showCard(text, tag);
      this._playBeep('in');
      this._scheduleHide(estMs, true);
      const hint = res.error === 'no_key'
        ? 'No GEMINI_API_KEY locally — subtitles shown (works live on Vercel).'
        : `Voice unavailable (${res.message}) — subtitles shown.`;
      return { ok: false, statusText: hint };
    } catch (err) {
      if (seq !== this._reqSeq) return { ok: false };
      this._speaking = false;
      if (err?.name === 'AbortError' || !stillTrueNow()) return { ok: false };
      commitCooldown();
      this._showCard(text, tag);
      this._playBeep('in');
      this._scheduleHide(estMs, true);
      return { ok: false, statusText: 'Radio offline — subtitles shown.' };
    } finally {
      if (this._activeAbort === ac) this._activeAbort = null;
    }
  }

  /** Periodic tick from the main loop (throttled via strict cooldowns). */
  update(dt, s) {
    this._latestState = s || null;
    if (this.mode === 'off' || this.chatter === 'none' || !s?.started || s.paused || s.replay) return;
    if (s.inPit) {
      this._wasInPit = true;
      return;
    }
    if (this._wasInPit) {
      this._wasInPit = false;
      this.onPitExit(s.compound);
      return;
    }

    const dmgNow = s.damageSum || 0;
    const parts = s.damageParts;
    if (parts) {
      if (!this._warnedWing && ((parts.wingL || 0) >= 0.35 || (parts.wingR || 0) >= 0.35)) {
        this._warnedWing = true;
        this.say('Front wing damage mate — expect understeer in the fast stuff. Box to swap it.', {
          topic: 'dmg_wing', cooldown: 20, urgent: true, mood: 'urgent',
          isStillValid: (cur) => !cur || (!cur.inPit && ((cur.damageParts?.wingL || 0) >= 0.35 || (cur.damageParts?.wingR || 0) >= 0.35)),
        });
        return;
      }
      if (!this._warnedFloor && (parts.floor || 0) >= 0.42) {
        this._warnedFloor = true;
        this.say('We’ve got floor damage. Rear grip will drop off, be gentle on the exits.', {
          topic: 'dmg_floor', cooldown: 20, urgent: true, mood: 'urgent',
          isStillValid: (cur) => !cur || (!cur.inPit && (cur.damageParts?.floor || 0) >= 0.42),
        });
        return;
      }
    }

    const wear = s.maxTireWear || 0;
    const comp = COMPOUND_NAMES[s.compound] || 'tyres';
    if (wear >= 0.84 && this._wearStage < 3) {
      this._wearStage = 3;
      this.say('Box, box! Box this lap — tyres are done.', {
        topic: 'wear_crit', cooldown: 15, urgent: true, mood: 'urgent',
        isStillValid: (cur) => !cur || (!cur.inPit && (cur.maxTireWear || 0) >= 0.80 && cur.phase !== 'finished'),
      });
      return;
    } else if (wear >= 0.68 && this._wearStage < 2) {
      this._wearStage = 2;
      const wName = WHEEL_NAMES[s.worstWheelIdx ?? 0] || 'Tyres';
      this.say(`${wName}'s starting to drop off — about thirty percent left. Pit window's open.`, {
        topic: 'wear', cooldown: 20, mood: 'calm',
        isStillValid: (cur) => !cur || (!cur.inPit && (cur.maxTireWear || 0) >= 0.64 && cur.phase !== 'finished'),
      });
      return;
    } else if (wear >= 0.45 && this._wearStage < 1) {
      this._wearStage = 1;
      this.say(`Tyres look good, around fifty-five percent left on these ${comp}.`, {
        topic: 'wear', cooldown: 20, mood: 'calm',
        isStillValid: (cur) => !cur || (!cur.inPit && (cur.maxTireWear || 0) >= 0.40 && cur.phase !== 'finished'),
      });
      return;
    }

    if (!s.isRace || s.phase !== 'racing') return;
    this._raceElapsed += dt;

    if (!this._warnedStart && this._raceElapsed >= 1.8) {
      this._warnedStart = true;
      this._stablePos = s.pos;
      if (s.totalLaps >= 3 && s.speedKmh > 60 && !s.spinning) {
        const startPos = s.pos;
        this.say(`Good launch, mate. Keep it clean into Turn 1 — you're P${startPos}.`, {
          topic: 'start', cooldown: 60, mood: 'pressure',
          isStillValid: (cur) => cur && cur.phase === 'racing' && cur.pos <= startPos + 1 && cur.speedKmh > 65 && !cur.spinning && (cur.damageSum || 0) <= dmgNow + 0.1,
        });
      }
      return;
    }

    if (!this._warnedFinalLap && s.totalLaps >= 2 && s.displayLap >= s.totalLaps) {
      this._warnedFinalLap = true;
      const snapPos = s.pos;
      const tail = s.behind && s.behind.gap < 2.5 ? `${spokenDriver(s.behind.code)}'s ${fmtGap(s.behind.gap)} behind — ` : '';
      this.say(`Last lap! You're P${snapPos}. ${tail}Keep it on the black stuff and bring it home!`, {
        topic: 'final', cooldown: 60, urgent: true, mood: 'excited',
        isStillValid: (cur) => cur && cur.phase === 'racing' && cur.pos === snapPos,
      });
      return;
    }

    if (this._raceElapsed > 5.0 && Number.isFinite(s.pos)) {
      if (this._stablePos == null) {
        this._stablePos = s.pos;
      } else if (s.pos !== this._stablePos) {
        if (this._pendingPos === s.pos) {
          this._pendingPosTime += dt;
          if (this._pendingPosTime >= 1.5) {
            const gained = s.pos < this._stablePos;
            const targetPos = s.pos;
            this._stablePos = targetPos;
            this._pendingPos = null;
            this._pendingPosTime = 0;
            if (gained) {
              const opener = OVERTAKE_OPENERS[this._overtakeIdx++ % OVERTAKE_OPENERS.length];
              const tail = s.ahead ? `Gap to ${spokenDriver(s.ahead.code)} is ${fmtGap(s.ahead.gap)}.` : 'You lead the Grand Prix!';
              this.say(`${opener} That's P${targetPos}. ${tail}`, {
                topic: 'pos', cooldown: 16, mood: 'excited',
                rewrite: true, context: buildContextSummary(s, `just overtook into P${targetPos}`, null, null),
                isStillValid: (cur) => cur && cur.phase === 'racing' && cur.pos <= targetPos && cur.speedKmh > 60 && !cur.spinning && (cur.damageSum || 0) <= dmgNow + 0.1,
              });
              return;
            } else {
              const tail = s.ahead ? `${spokenDriver(s.ahead.code)}'s ${fmtGap(s.ahead.gap)} ahead.` : 'Keep your head down.';
              this.say(`Dropped to P${targetPos}, mate. Stay calm — ${tail}`, {
                topic: 'pos', cooldown: 18, mood: 'pressure',
                rewrite: true, context: buildContextSummary(s, `just lost a place to P${targetPos}`, null, null),
                isStillValid: (cur) => cur && cur.phase === 'racing' && cur.pos >= targetPos,
              });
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

    const holdSec = this.chatter === 'high' ? 2.2 : 3.5;
    if (this._raceElapsed > 10.0 && s.behind && s.behind.gap < 0.65 && s.speedKmh > 60) {
      this._pressureTime += dt;
      if (this._pressureTime >= holdSec) {
        this._pressureTime = 0;
        const code = s.behind.code;
        const fn = PRESSURE_LINES[this._pressureIdx++ % PRESSURE_LINES.length];
        this.say(fn(spokenDriver(code), fmtGap(s.behind.gap)), {
          topic: 'pressure', cooldown: 34, mood: 'pressure',
          rewrite: true, context: buildContextSummary(s, `defending hard from ${spokenDriver(code)} right behind`, null, null),
          isStillValid: (cur) => cur && cur.phase === 'racing' && cur.behind?.code === code && cur.behind.gap < 1.0 && cur.speedKmh > 55 && !cur.spinning,
        });
        return;
      }
    } else {
      this._pressureTime = Math.max(0, this._pressureTime - dt * 1.5);
    }

    if (this._raceElapsed > 12.0 && s.ahead && s.ahead.gap < 0.95 && s.overtakeAvailable && (s.ersEnergy ?? 0) > 0.25 && s.speedKmh > 80) {
      this._chaseTime += dt;
      if (this._chaseTime >= holdSec) {
        this._chaseTime = 0;
        const code = s.ahead.code;
        const fn = CHASE_LINES[this._chaseIdx++ % CHASE_LINES.length];
        this.say(fn(spokenDriver(code), fmtGap(s.ahead.gap)), {
          topic: 'chase', cooldown: 38, mood: 'excited',
          rewrite: true, context: buildContextSummary(s, `chasing ${spokenDriver(code)} within overtake range`, null, null),
          isStillValid: (cur) => cur && cur.phase === 'racing' && cur.ahead?.code === code && cur.ahead.gap < 1.3 && cur.overtakeAvailable && cur.speedKmh > 65 && !cur.spinning,
        });
        return;
      }
    } else {
      this._chaseTime = Math.max(0, this._chaseTime - dt * 1.5);
    }

    // Extra lively callouts when set to "Very Talkative"
    if (this.chatter === 'high') {
      if (!this._warnedTwoToGo && s.totalLaps >= 4 && s.displayLap === s.totalLaps - 1) {
        this._warnedTwoToGo = true;
        const snapPos = s.pos;
        this.say(`Two laps to go mate, currently P${snapPos}. Keep your rhythm.`, {
          topic: 'lapcount', cooldown: 40, mood: 'calm',
          rewrite: true, context: buildContextSummary(s, 'two laps remaining', null, null),
          isStillValid: (cur) => cur && cur.phase === 'racing' && cur.pos === snapPos && !cur.spinning,
        });
        return;
      }
      if (!this._warnedHalfway && s.totalLaps >= 6 && s.displayLap === Math.ceil(s.totalLaps / 2)) {
        this._warnedHalfway = true;
        const snapPos = s.pos;
        this.say(`Halfway home, P${snapPos}. Looking steady out there.`, {
          topic: 'halfway', cooldown: 60, mood: 'calm',
          rewrite: true, context: buildContextSummary(s, 'halfway distance of the race', null, null),
          isStillValid: (cur) => cur && cur.phase === 'racing' && cur.pos === snapPos && !cur.spinning,
        });
        return;
      }
      if ((s.ersEnergy ?? 0) >= 0.92 && s.speedKmh > 120 && !s.spinning) {
        this._fullErsTime += dt;
        if (this._fullErsTime >= 5.0) {
          this._fullErsTime = 0;
          const line = ERS_LINES[this._ersIdx++ % ERS_LINES.length];
          this.say(line, {
            topic: 'ers', cooldown: 75, mood: 'calm',
            rewrite: true, context: buildContextSummary(s, 'battery nearly full, remind driver to deploy boost', null, null),
            isStillValid: (cur) => cur && cur.phase === 'racing' && (cur.ersEnergy ?? 0) >= 0.78 && !cur.spinning,
          });
          return;
        }
      } else {
        this._fullErsTime = Math.max(0, this._fullErsTime - dt * 1.5);
      }
      // Smart, non-repetitive check-in: only fire when gaps/trends actually shifted OR after 55 s of quiet.
      const nowSec = performance.now() / 1000;
      const sinceCheck = nowSec - this._lastCheckinAt;
      if (this._raceElapsed > 20.0 && sinceCheck >= 32 && s.speedKmh > 80 && !s.spinning) {
        const curAhead = s.ahead ? s.ahead.gap : null;
        const curBehind = s.behind ? s.behind.gap : null;
        const aheadDelta = curAhead !== null && this._lastCheckinAhead !== null ? curAhead - this._lastCheckinAhead : null;
        const behindDelta = curBehind !== null && this._lastCheckinBehind !== null ? curBehind - this._lastCheckinBehind : null;
        const shifted = (aheadDelta !== null && Math.abs(aheadDelta) >= 0.6)
          || (behindDelta !== null && Math.abs(behindDelta) >= 0.6)
          || (this._lastCheckinPos !== null && this._lastCheckinPos !== s.pos);
        if (shifted || sinceCheck >= 55) {
          this._lastCheckinAt = nowSec;
          this._lastCheckinAhead = curAhead;
          this._lastCheckinBehind = curBehind;
          this._lastCheckinPos = s.pos;
          const snapPos = s.pos;
          let situation = 'steady race pace check-in';
          let draft;
          const lifePct = Math.max(0, Math.round((1 - (s.maxTireWear || 0)) * 100));
          const modePick = this._checkinIdx++ % 4;
          if (aheadDelta !== null && aheadDelta <= -0.6 && s.ahead) {
            situation = `catching ${spokenDriver(s.ahead.code)} ahead`;
            draft = `You're reeling ${spokenDriver(s.ahead.code)} in — down to ${fmtGap(s.ahead.gap)} now.`;
          } else if (behindDelta !== null && behindDelta >= 0.6 && s.behind && s.pos === 1) {
            situation = `pulling away in the lead from ${spokenDriver(s.behind.code)}`;
            draft = `Gap back to ${spokenDriver(s.behind.code)} is out to ${fmtGap(s.behind.gap)}. Great control up front.`;
          } else if (s.pos === 1 && s.behind) {
            situation = 'leading the race, give calm encouragement';
            draft = modePick % 2 === 0
              ? `P1, ${fmtGap(s.behind.gap)} clear of ${spokenDriver(s.behind.code)}. Just manage the tyres.`
              : `Still leading by ${fmtGap(s.behind.gap)} over ${spokenDriver(s.behind.code)}. Nice and smooth.`;
          } else if (s.ahead && s.ahead.gap > 5 && (!s.behind || s.behind.gap > 5)) {
            situation = 'running in clean air with big gaps both ways';
            draft = `Clean air in P${snapPos}, ${lifePct}% left on the ${COMPOUND_NAMES[s.compound] || 'tyres'}. Focus on consistency.`;
          } else if (s.ahead) {
            situation = 'midfield pacing update';
            draft = modePick % 2 === 0
              ? `Holding P${snapPos}, ${spokenDriver(s.ahead.code)} is ${fmtGap(s.ahead.gap)} up the road.`
              : `${spokenDriver(s.ahead.code)} is ${fmtGap(s.ahead.gap)} ahead in P${snapPos - 1}. Keep chipping away.`;
          } else {
            draft = `Holding P${snapPos}, ${lifePct}% tyre life left. Keep hitting your marks.`;
          }
          this.say(draft, {
            topic: 'checkin', cooldown: 65, mood: 'calm',
            rewrite: true, context: buildContextSummary(s, situation, aheadDelta, behindDelta),
            isStillValid: (cur) => cur && cur.phase === 'racing' && cur.pos === snapPos && cur.speedKmh > 65 && !cur.spinning,
          });
        }
      }
    }
  }
}
