/**
 * Formula 1 GeminiNeon — Google Cloud Run WebSocket Multiplayer Client
 *
 * Manages:
 * - Automatic WebSocket URL discovery (VITE_MP_SERVER_URL -> ?mp= -> localStorage override -> ws://127.0.0.1:8080 on localhost)
 * - NTP-style RTT/2 clock sync for sub-10ms synchronized 5-red-lights launches
 * - Firebase Auth Google ID token authentication
 * - Buffered (s, lat) track-relative spline interpolation (~80 ms render delay) for ultra-smooth 320 km/h cornering!
 */

import { encodeClientBatch, decodeWorldSnapshot } from './mpProtocol.js';

const STORAGE_URL_KEY = 'f1_mp_server_url_v1';
const MIN_INTERP_DELAY_MS = 46;  // ~1.38x the 33.3ms send interval on clean Wi-Fi/LAN
const MAX_INTERP_DELAY_MS = 185; // accommodates adaptive 7.5Hz distant AI & Wi-Fi jitter spikes
const MAX_EXTRAP_MS = 160;
const MAX_BUFFER_SAMPLES = 16;   // power-of-two ring mask (& 15) for O(1) zero-alloc enqueue
const BUFFER_MASK = MAX_BUFFER_SAMPLES - 1;
const MAX_UPLINK_BUFFERED_BYTES = 4096; // drop stale telemetry frame if TCP uplink is stalled

function copyCarFields(dst, src) {
  dst.slotId = src.slotId;
  dst.drsActive = src.drsActive;
  dst.ersActive = src.ersActive;
  dst.braking = src.braking;
  dst.flickSpinActive = src.flickSpinActive;
  dst.inPit = src.inPit;
  dst.finished = src.finished;
  dst.hazardGhost = src.hazardGhost;
  dst.isAI = src.isAI;
  dst.gear = src.gear;
  dst.pitPhase = src.pitPhase;
  dst.compound = src.compound;
  dst.rpm = src.rpm;
  dst.s = src.s;
  dst.lat = src.lat;
  dst.speed = src.speed;
  dst.yaw = src.yaw;
  dst.yawRate = src.yawRate;
  dst.steerAngle = src.steerAngle;
  dst.tireWear = src.tireWear;
  dst.brakeTemp = src.brakeTemp;
  dst.pitTimer = src.pitTimer;
  dst.raceDist = src.raceDist;
  dst.worldX = src.worldX;
  dst.worldY = src.worldY;
  dst.worldZ = src.worldZ;
  dst.vx = src.vx;
  dst.vz = src.vz;
  dst.simTimeMs = src.simTimeMs;
  dst.spinAngle = src.spinAngle;
  dst.pitch = src.pitch;
  dst.roll = src.roll;
  return dst;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a) {
  let d = a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function resolveDefaultMpServerUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('mp');
    if (q && /^wss?:\/\//i.test(q.trim())) {
      return q.trim();
    }
    const saved = localStorage.getItem(STORAGE_URL_KEY);
    if (saved && /^wss?:\/\//i.test(saved.trim())) {
      return saved.trim();
    }
  } catch {
    // ignore storage/URL errors
  }
  const envUrl = (import.meta.env?.VITE_MP_SERVER_URL || '').trim();
  if (envUrl && /^wss?:\/\//i.test(envUrl)) return envUrl;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return 'ws://127.0.0.1:8080';
    }
  }
  return '';
}

export function saveCustomMpServerUrl(url) {
  try {
    const clean = (url || '').trim();
    if (!clean) localStorage.removeItem(STORAGE_URL_KEY);
    else if (/^wss?:\/\//i.test(clean)) localStorage.setItem(STORAGE_URL_KEY, clean);
  } catch {
    // ignore
  }
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function lerpTrackS(s0, s1, t, totalLen) {
  let d = s1 - s0;
  if (d < -totalLen * 0.5) d += totalLen;
  if (d > totalLen * 0.5) d -= totalLen;
  let res = s0 + d * t;
  while (res < 0) res += totalLen;
  while (res >= totalLen) res -= totalLen;
  return res;
}

export class MultiplayerClient {
  constructor() {
    this.ws = null;
    this.url = resolveDefaultMpServerUrl();
    this.status = 'disconnected'; // 'disconnected' | 'connecting' | 'connected' | 'error'
    this.lastError = '';
    this.clientId = null;
    this.verified = false;
    this.directory = null;
    this.room = null;
    this.rttMs = 0;
    this.bestRttMs = Infinity;
    this.serverOffsetMs = 0; // estimated (serverNowMs - Date.now())
    this._seq = 0;
    this._pingTimer = null;
    this._burstTimers = [];
    this._listeners = new Set();

    // Per-slot sender-timestamped interpolation ring & PLL clock state
    this.buffers = new Map();
    this.lastSnapshotRecvMs = 0;
    this.roomFlags = 0;
  }

  onEvent(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit(evt) {
    for (const fn of this._listeners) {
      try { fn(evt); } catch (e) { console.error('[MP] listener error:', e); }
    }
  }

  get serverNowMs() {
    return Date.now() + this.serverOffsetMs;
  }

  get myPlayer() {
    if (!this.room || !this.clientId) return null;
    return this.room.players?.find((p) => p.id === this.clientId) || null;
  }

  get isHost() {
    return Boolean(this.room && this.clientId && this.room.hostId === this.clientId);
  }

  get isInActiveRace() {
    return Boolean(
      this.status === 'connected' &&
      this.room &&
      (this.room.status === 'lights' || this.room.status === 'racing' || this.room.status === 'finished')
    );
  }

  connect(customUrl, driver = null, idToken = null) {
    const target = (customUrl ?? this.url ?? '').trim();
    if (!target) {
      this.status = 'error';
      this.lastError = 'No Google Cloud Run WebSocket URL configured yet. Deploy server/ with ./deploy-gcp.sh or enter a wss:// URL.';
      this._emit({ type: 'status', status: this.status, error: this.lastError });
      return false;
    }
    this.disconnect(true);
    this.url = target;
    this.status = 'connecting';
    this.lastError = '';
    this._emit({ type: 'status', status: this.status });

    let ws;
    try {
      ws = new WebSocket(target);
      ws.binaryType = 'arraybuffer';
    } catch (err) {
      this.status = 'error';
      this.lastError = err?.message || 'Invalid WebSocket URL';
      this._emit({ type: 'status', status: this.status, error: this.lastError });
      return false;
    }

    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.status = 'connected';
      this.lastError = '';
      this.bestRttMs = Infinity;
      const sendPing = () => {
        if (this.ws === ws && ws.readyState === WebSocket.OPEN) {
          this._sendJson({ type: 'ping', clientSentMs: Date.now(), lastRttMs: this.rttMs });
        }
      };
      sendPing();
      // Fast 3-ping NTP lock burst so side-by-side laptops converge <2ms before 5 red lights!
      this._burstTimers.forEach((t) => clearTimeout(t));
      this._burstTimers = [
        setTimeout(sendPing, 300),
        setTimeout(sendPing, 650),
      ];
      if (driver || idToken) {
        this._sendJson({ type: 'auth', driver, idToken });
      }
      clearInterval(this._pingTimer);
      this._pingTimer = setInterval(sendPing, 2000);
      this._emit({ type: 'status', status: 'connected' });
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      if (ev.data instanceof ArrayBuffer) {
        const snap = decodeWorldSnapshot(ev.data);
        if (!snap) return;
        this.ingestSnapshot(snap, performance.now());
        return;
      }

      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'pong': {
          const now = Date.now();
          const rtt = Math.max(0, now - (msg.clientSentMs || now));
          this.rttMs = this.rttMs > 0 ? this.rttMs * 0.7 + rtt * 0.3 : rtt;
          const estOffset = (msg.serverNowMs || now) - (now - rtt * 0.5);
          // Favor lowest-RTT samples (least symmetric queuing skew) for crisp lights-out alignment!
          if (rtt <= this.bestRttMs + 6 || this.serverOffsetMs === 0) {
            this.bestRttMs = Math.min(this.bestRttMs, rtt);
            this.serverOffsetMs = this.serverOffsetMs !== 0
              ? this.serverOffsetMs * 0.5 + estOffset * 0.5
              : estOffset;
          } else {
            this.bestRttMs = this.bestRttMs * 0.96 + rtt * 0.04;
            this.serverOffsetMs = this.serverOffsetMs * 0.90 + estOffset * 0.10;
          }
          this._emit({ type: 'ping', rttMs: Math.round(this.rttMs) });
          break;
        }
        case 'welcome':
          this.clientId = msg.clientId;
          this.directory = msg.directory || null;
          if (msg.serverNowMs && this.serverOffsetMs === 0) {
            this.serverOffsetMs = msg.serverNowMs - Date.now();
          }
          this._emit(msg);
          break;
        case 'auth_ok':
          this.verified = Boolean(msg.verified);
          this._emit(msg);
          break;
        case 'lobby_list':
          this.directory = msg;
          this._emit(msg);
          break;
        case 'room_joined':
        case 'room_state':
          this.room = msg.room;
          this._emit(msg);
          break;
        case 'room_left':
          this.room = null;
          this.buffers.clear();
          if (msg.directory) this.directory = msg.directory;
          this._emit(msg);
          break;
        case 'chat_msg':
          if (this.room && msg.entry) {
            this.room.chat = [...(this.room.chat || []), msg.entry].slice(-30);
          }
          this._emit(msg);
          break;
        case 'quali_start':
        case 'quali_update':
        case 'quali_end':
          this.room = msg.room;
          this._emit(msg);
          break;
        case 'race_start':
          this.room = msg.room;
          this.buffers.clear();
          this._emit(msg);
          break;
        case 'lights_out':
          if (this.room) this.room.status = 'racing';
          this._emit(msg);
          break;
        case 'pit_toast':
          this._emit(msg);
          break;
        case 'race_results_update':
          if (this.room) {
            this.room.results = msg.results;
            if (msg.allFinished) this.room.status = 'finished';
          }
          this._emit(msg);
          break;
        case 'error':
          if (msg.directory) this.directory = msg.directory;
          this._emit(msg);
          break;
        default:
          this._emit(msg);
          break;
      }
    };

    ws.onerror = () => {
      if (this.ws !== ws) return;
      this.lastError = `Unable to connect to ${target}. Start local server (cd server && npm start) or check Cloud Run URL.`;
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      clearInterval(this._pingTimer);
      this._pingTimer = null;
      this._burstTimers.forEach((t) => clearTimeout(t));
      this._burstTimers = [];
      this.ws = null;
      const hadError = Boolean(this.lastError);
      this.status = hadError ? 'error' : 'disconnected';
      this.room = null;
      this.buffers.clear();
      this._emit({ type: 'status', status: this.status, error: this.lastError });
    };
    return true;
  }

  disconnect(silent = false) {
    clearInterval(this._pingTimer);
    this._pingTimer = null;
    this._burstTimers.forEach((t) => clearTimeout(t));
    this._burstTimers = [];
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try { old.close(); } catch { /* ignore */ }
    }
    this.status = 'disconnected';
    this.room = null;
    this.buffers.clear();
    if (!silent) this._emit({ type: 'status', status: 'disconnected' });
  }

  _sendJson(obj) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  authenticate(driver, idToken = null) {
    this._sendJson({ type: 'auth', driver, idToken });
  }

  refreshLobbies() {
    this._sendJson({ type: 'list_lobbies' });
  }

  createRoom(config, driver) {
    this._sendJson({ type: 'create_room', config, driver });
  }

  joinRoomById(roomId, driver) {
    this._sendJson({ type: 'join_room', roomId, driver });
  }

  joinRoomByCode(code, driver) {
    this._sendJson({ type: 'join_room', code, driver });
  }

  leaveRoom() {
    this._sendJson({ type: 'leave_room' });
  }

  updateConfig(patch) {
    this._sendJson({ type: 'update_config', config: patch });
  }

  updateDriver(patch) {
    this._sendJson({ type: 'update_driver', driver: patch });
  }

  setReady(ready, compound) {
    this._sendJson({ type: 'set_ready', ready, compound });
  }

  sendChat(text) {
    this._sendJson({ type: 'chat', text });
  }

  startRace() {
    this._sendJson({ type: 'start_race' });
  }

  /** Our flying lap in seconds, or null without a valid time. */
  sendQualiLap(lapSec) {
    this._sendJson({ type: 'quali_lap', lapSec });
  }

  /** Host only: the lap times of the nine AI cars. */
  sendQualiAiTimes(times) {
    this._sendJson({ type: 'quali_ai', times });
  }

  returnToLobby() {
    this._sendJson({ type: 'return_to_lobby' });
  }

  sendPitEvent(fromComp, toComp, duration) {
    this._sendJson({ type: 'pit_event', fromComp, toComp, duration });
  }

  sendRaceFinish(finishTimeSec, penaltySec, bestLapSec = null) {
    const payload = { type: 'race_finish', finishTimeSec, penaltySec };
    if (Number.isFinite(bestLapSec) && bestLapSec > 0) {
      payload.bestLapSec = bestLapSec;
    }
    this._sendJson(payload);
  }

  /** We got `sec` seconds added: 'collision' (with the car in `withSlotId`) or 'limits'. */
  sendPenalty(sec, reason, withSlotId = null) {
    this._sendJson({ type: 'penalty', sec, reason, withSlotId });
  }

  sendCarHit(hit) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !hit) return;
    this._sendJson({ type: 'car_hit', ...hit });
  }

  /** `parts`: how hurt each part of the car is, 0 to 100, in the order of DAMAGE_PARTS (car/damage.js). */
  sendCarDamage(slotId, parts) {
    this._sendJson({ type: 'car_damage', slotId, parts });
  }

  sendCarBatch(records) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !records.length) return;
    // Prevent TCP bufferbloat queueing stale positions during momentary Wi-Fi drops
    if (this.ws.bufferedAmount > MAX_UPLINK_BUFFERED_BYTES) return;
    const view = encodeClientBatch(records, ++this._seq, true);
    this.ws.send(view);
  }

  /**
   * Ingest a decoded binary world snapshot using each car's monotonic sender timestamp (`simTimeMs`).
   * Deduplicates identical/out-of-order samples and tracks an asymmetric lower-envelope PLL clock
   * offset + RFC 3550 inter-arrival jitter so TCP/Wi-Fi packet clumping NEVER creates freezes or lunges!
   */
  ingestSnapshot(snap, recvMs = performance.now()) {
    if (!snap || !snap.cars) return;
    this.lastSnapshotRecvMs = recvMs;
    this.roomFlags = snap.roomFlags;

    for (let ri = 0; ri < snap.cars.length; ri++) {
      const rec = snap.cars[ri];
      const simMs = rec.simTimeMs >>> 0;
      let st = this.buffers.get(rec.slotId);
      if (!st) {
        const ring = new Array(MAX_BUFFER_SAMPLES);
        for (let k = 0; k < MAX_BUFFER_SAMPLES; k++) {
          ring[k] = { simMs: 0, recvMs: 0, rec: null };
        }
        ring[0].simMs = simMs;
        ring[0].recvMs = recvMs;
        ring[0].rec = rec;
        st = {
          ring,
          head: 0,
          len: 1,
          outRec: copyCarFields({}, rec),
          clockOffsetMs: recvMs - simMs, // estimated (localPerfMs - senderSimMs) at minimum transit
          prevTransit: recvMs - simMs,
          cadenceMs: 33.3,
          jitterMs: 6,
          delayMs: 56,
          highTransitStreak: 0,
          lastPlaySimMs: null,
          lastSamplePerfMs: recvMs,
          wasExtrapolating: false,
          lastOutX: rec.worldX,
          lastOutZ: rec.worldZ,
          lastOutYaw: rec.yaw,
          lastOutVx: rec.vx || 0,
          lastOutVz: rec.vz || 0,
          errX: 0,
          errZ: 0,
          errYaw: 0,
        };
        this.buffers.set(rec.slotId, st);
        continue;
      }

      const prev = st.ring[(st.head + st.len - 1) & BUFFER_MASK];
      const dSim = (simMs - prev.simMs) | 0;

      // Reset slot timeline cleanly if sender reloaded or stalled > 2.5 s
      if (dSim > 2500 || dSim < -1000) {
        st.head = 0;
        st.len = 1;
        st.ring[0].simMs = simMs;
        st.ring[0].recvMs = recvMs;
        st.ring[0].rec = rec;
        st.clockOffsetMs = recvMs - simMs;
        st.prevTransit = recvMs - simMs;
        st.jitterMs = 8;
        st.delayMs = 58;
        st.highTransitStreak = 0;
        st.lastPlaySimMs = null;
        st.wasExtrapolating = false;
        st.errX = 0;
        st.errZ = 0;
        st.errYaw = 0;
        continue;
      }

      // Drop duplicate or out-of-order frames completely (zero frozen ticks!)
      if (dSim <= 0) {
        // Still allow hazardGhost flag upgrade on a live watchdog pulse
        if (rec.hazardGhost && !prev.rec.hazardGhost) {
          prev.rec.hazardGhost = true;
        }
        continue;
      }

      // Track sender's actual send interval (33.3ms @ 30Hz, 66ms @ 15Hz mid AI, 133ms @ 7.5Hz far AI)
      // Ramp faster downward when an AI bot enters close range so delay tightens immediately!
      const clampedCad = clamp(dSim, 16, 150);
      const cadRate = clampedCad < st.cadenceMs ? 0.24 : 0.12;
      st.cadenceMs += (clampedCad - st.cadenceMs) * cadRate;

      // Unwrap monotonic continuous sender timeline relative to existing samples
      const contSimMs = prev.simMs + dSim;
      const transit = recvMs - contSimMs;
      const dTransit = Math.abs(transit - st.prevTransit);
      st.prevTransit = transit;
      st.jitterMs += (Math.min(120, dTransit) - st.jitterMs) * 0.14;

      // Asymmetric lower-envelope PLL:
      // - Negative delta (faster than baseline) tracks true minimum one-way delay smoothly
      // - Positive delta (TCP/Wi-Fi queuing spike) barely moves baseline so clumped bursts never warp time!
      const errOffset = transit - st.clockOffsetMs;
      if (errOffset < 0) {
        st.clockOffsetMs += Math.max(-3.0, errOffset * 0.14);
        st.highTransitStreak = 0;
      } else if (errOffset > 280) {
        st.highTransitStreak++;
        if (st.highTransitStreak >= 4) {
          st.clockOffsetMs = transit;
          st.highTransitStreak = 0;
        }
      } else {
        st.clockOffsetMs += Math.min(2.5, errOffset * 0.015);
        st.highTransitStreak = 0;
      }

      // O(1) zero-allocation circular ring append
      let writeIdx;
      if (st.len < MAX_BUFFER_SAMPLES) {
        writeIdx = (st.head + st.len) & BUFFER_MASK;
        st.len++;
      } else {
        writeIdx = st.head;
        st.head = (st.head + 1) & BUFFER_MASK;
      }
      const slotObj = st.ring[writeIdx];
      slotObj.simMs = contSimMs;
      slotObj.recvMs = recvMs;
      slotObj.rec = rec;
    }
  }

  /**
   * Sample smooth Cubic Hermite interpolated pose for any remote car slot (`worldX, worldY, worldZ, vx, vz, yaw, ...`).
   * Reuses a per-slot output object (zero GC pressure at 60-240 FPS across 10 cars!).
   */
  sampleSlot(slotId, totalTrackLen, nowPerfMs = performance.now(), frameDtSec = null) {
    const st = this.buffers.get(slotId);
    if (!st || st.len === 0) return null;

    const ring = st.ring;
    const head = st.head;
    const len = st.len;
    const fdt = frameDtSec !== null
      ? clamp(frameDtSec, 0.001, 0.08)
      : clamp((nowPerfMs - (st.lastSamplePerfMs || nowPerfMs)) / 1000, 0.001, 0.08);
    st.lastSamplePerfMs = nowPerfMs;

    const first = ring[head];
    const last = ring[(head + len - 1) & BUFFER_MASK];
    const staleMs = Math.max(0, nowPerfMs - last.recvMs);

    // Smoothly slew adaptive playback delay toward (1.35 * cadenceMs + 2.5 * jitterMs)
    // Widens quickly on TCP/Wi-Fi clumps or adaptive distant AI; shrinks gently so speed stays visually uniform!
    const targetDelay = clamp((st.cadenceMs || 33.3) * 1.35 + st.jitterMs * 2.5, MIN_INTERP_DELAY_MS, MAX_INTERP_DELAY_MS);
    const delayDiff = targetDelay - st.delayMs;
    if (delayDiff > 0) {
      st.delayMs += Math.min(delayDiff, 95 * fdt);
    } else {
      st.delayMs += Math.max(delayDiff, -20 * fdt);
    }

    let playSimMs = nowPerfMs - st.clockOffsetMs - st.delayMs;
    // Never step playback clock backward — prevents micro-reversals when PLL refines clockOffsetMs
    if (st.lastPlaySimMs !== null) {
      const maxJumpForward = fdt * 1000 * 2.5 + 120;
      if (playSimMs < st.lastPlaySimMs) {
        playSimMs = st.lastPlaySimMs;
      } else if (playSimMs > st.lastPlaySimMs + maxJumpForward) {
        playSimMs = st.lastPlaySimMs + fdt * 1000 * 1.15;
      }
    }
    st.lastPlaySimMs = playSimMs;

    const out = st.outRec;
    let isExtrapolating = false;

    if (len === 1 || playSimMs <= first.simMs) {
      copyCarFields(out, first.rec);
      out.staleMs = staleMs;
    } else if (playSimMs >= last.simMs) {
      // Velocity-damped extrapolation using TRUE signed world velocity (vx, vz) — accurate in reverse, drifts & spins!
      isExtrapolating = true;
      const dtSec = Math.min(MAX_EXTRAP_MS, playSimMs - last.simMs) / 1000;
      const effDt = (1 - Math.exp(-3.2 * dtSec)) / 3.2;
      const r = last.rec;
      const rvx = r.vx || 0;
      const rvz = r.vz || 0;
      const signedFwd = rvx * Math.sin(r.yaw) + rvz * Math.cos(r.yaw);
      const extrapS = ((r.s + signedFwd * effDt) % totalTrackLen + totalTrackLen) % totalTrackLen;
      copyCarFields(out, r);
      out.worldX = r.worldX + rvx * effDt;
      out.worldZ = r.worldZ + rvz * effDt;
      out.s = extrapS;
      out.raceDist = r.raceDist + signedFwd * effDt;
      out.yaw = wrapAngle(r.yaw + (r.yawRate || 0) * effDt * 0.65);
      out.staleMs = staleMs;
    } else {
      // Find bracketing pair [a, b] containing playSimMs
      let a = first;
      let b = ring[(head + 1) & BUFFER_MASK];
      for (let i = len - 2; i >= 0; i--) {
        const s0 = ring[(head + i) & BUFFER_MASK];
        const s1 = ring[(head + i + 1) & BUFFER_MASK];
        if (playSimMs >= s0.simMs && playSimMs <= s1.simMs) {
          a = s0;
          b = s1;
          break;
        }
      }
      const spanMs = Math.max(1, b.simMs - a.simMs);
      const spanSec = clamp(spanMs / 1000, 0.004, 0.45);
      const t = clamp((playSimMs - a.simMs) / spanMs, 0, 1);
      const ra = a.rec;
      const rb = b.rec;

      const dxAB = rb.worldX - ra.worldX;
      const dzAB = rb.worldZ - ra.worldZ;
      const distAB = Math.hypot(dxAB, dzAB);

      let wx, wz, vx, vz, yaw;
      if (distAB > 25) {
        // Explicit teleport / 'R' track reset — jump cleanly without dragging across scenery!
        wx = rb.worldX;
        wz = rb.worldZ;
        vx = rb.vx || 0;
        vz = rb.vz || 0;
        yaw = rb.yaw;
        st.errX = 0;
        st.errZ = 0;
        st.errYaw = 0;
      } else {
        // Cubic Hermite spline on (worldX, worldZ) using exact signed world velocities (vx, vz)!
        const dvImpact = Math.hypot((rb.vx || 0) - (ra.vx || 0), (rb.vz || 0) - (ra.vz || 0));
        const hermiteW = dvImpact > 24 ? clamp(1 - (dvImpact - 24) / 36, 0.2, 1.0) : 1.0;
        const chordVx = dxAB / spanSec;
        const chordVz = dzAB / spanSec;
        const m0x = ((ra.vx || 0) * hermiteW + chordVx * (1 - hermiteW)) * spanSec;
        const m1x = ((rb.vx || 0) * hermiteW + chordVx * (1 - hermiteW)) * spanSec;
        const m0z = ((ra.vz || 0) * hermiteW + chordVz * (1 - hermiteW)) * spanSec;
        const m1z = ((rb.vz || 0) * hermiteW + chordVz * (1 - hermiteW)) * spanSec;

        const t2 = t * t;
        const t3 = t2 * t;
        const h00 = 2 * t3 - 3 * t2 + 1;
        const h10 = t3 - 2 * t2 + t;
        const h01 = -2 * t3 + 3 * t2;
        const h11 = t3 - t2;

        wx = h00 * ra.worldX + h10 * m0x + h01 * rb.worldX + h11 * m1x;
        wz = h00 * ra.worldZ + h10 * m0z + h01 * rb.worldZ + h11 * m1z;
        vx = (ra.vx || 0) + ((rb.vx || 0) - (ra.vx || 0)) * t;
        vz = (ra.vz || 0) + ((rb.vz || 0) - (ra.vz || 0)) * t;

        // Cubic Hermite yaw using unwrapped delta + yawRate tangents
        const dYaw = wrapAngle(rb.yaw - ra.yaw);
        if (Math.abs(dYaw) < 1.2) {
          const r0 = (ra.yawRate || 0) * spanSec;
          const r1 = (rb.yawRate || 0) * spanSec;
          yaw = wrapAngle(ra.yaw + h10 * r0 + h01 * dYaw + h11 * r1);
        } else {
          yaw = lerpAngle(ra.yaw, rb.yaw, t);
        }
      }

      copyCarFields(out, rb);
      out.worldX = wx;
      out.worldY = ra.worldY + (rb.worldY - ra.worldY) * t;
      out.worldZ = wz;
      out.vx = vx;
      out.vz = vz;
      out.s = lerpTrackS(ra.s, rb.s, t, totalTrackLen);
      out.lat = ra.lat + (rb.lat - ra.lat) * t;
      out.speed = ra.speed + (rb.speed - ra.speed) * t;
      out.yaw = yaw;
      out.yawRate = (ra.yawRate || 0) + ((rb.yawRate || 0) - (ra.yawRate || 0)) * t;
      out.pitch = (ra.pitch || 0) + ((rb.pitch || 0) - (ra.pitch || 0)) * t;
      out.roll = (ra.roll || 0) + ((rb.roll || 0) - (ra.roll || 0)) * t;
      out.steerAngle = ra.steerAngle + (rb.steerAngle - ra.steerAngle) * t;
      out.rpm = ra.rpm + (rb.rpm - ra.rpm) * t;
      out.raceDist = ra.raceDist + (rb.raceDist - ra.raceDist) * t;
      out.spinAngle = lerpAngle(ra.spinAngle, rb.spinAngle, t);
      out.staleMs = staleMs;
    }

    // Smoothly absorb any discontinuity when recovering from extrapolation (e.g., after a 110ms Wi-Fi drop!)
    if (st.wasExtrapolating && !isExtrapolating) {
      const predX = st.lastOutX + st.lastOutVx * fdt;
      const predZ = st.lastOutZ + st.lastOutVz * fdt;
      const gapX = predX - out.worldX;
      const gapZ = predZ - out.worldZ;
      if (Math.hypot(gapX, gapZ) < 14) {
        st.errX = gapX;
        st.errZ = gapZ;
        st.errYaw = wrapAngle(st.lastOutYaw - out.yaw);
      }
    }
    st.wasExtrapolating = isExtrapolating;

    // Exponentially decay residual correction (~65 ms time constant -> buttery smooth catch-up, zero snaps!)
    const decay = Math.exp(-15 * fdt);
    st.errX *= decay;
    st.errZ *= decay;
    st.errYaw *= decay;
    if (Math.abs(st.errX) < 1e-4) st.errX = 0;
    if (Math.abs(st.errZ) < 1e-4) st.errZ = 0;
    if (Math.abs(st.errYaw) < 1e-4) st.errYaw = 0;

    const outX = out.worldX + st.errX;
    const outZ = out.worldZ + st.errZ;
    const outYaw = wrapAngle(out.yaw + st.errYaw);
    st.lastOutX = outX;
    st.lastOutZ = outZ;
    st.lastOutYaw = outYaw;
    st.lastOutVx = out.vx || 0;
    st.lastOutVz = out.vz || 0;

    out.worldX = outX;
    out.worldZ = outZ;
    out.yaw = outYaw;
    out.bufferDelayMs = Math.round(st.delayMs);
    out.jitterMs = Math.round(st.jitterMs);
    return out;
  }
}
