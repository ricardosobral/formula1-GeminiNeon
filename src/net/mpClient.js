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
const MAX_INTERP_DELAY_MS = 155; // expands automatically only when real Wi-Fi/TCP jitter spikes
const MAX_EXTRAP_MS = 160;
const MAX_BUFFER_SAMPLES = 16;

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

  returnToLobby() {
    this._sendJson({ type: 'return_to_lobby' });
  }

  sendPitEvent(fromComp, toComp, duration) {
    this._sendJson({ type: 'pit_event', fromComp, toComp, duration });
  }

  sendRaceFinish(finishTimeSec, penaltySec) {
    this._sendJson({ type: 'race_finish', finishTimeSec, penaltySec });
  }

  sendCarBatch(records) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !records.length) return;
    const buf = encodeClientBatch(records, ++this._seq);
    this.ws.send(buf);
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

    for (const rec of snap.cars) {
      const simMs = rec.simTimeMs >>> 0;
      let st = this.buffers.get(rec.slotId);
      if (!st) {
        st = {
          samples: [{ simMs, recvMs, rec }],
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

      const prev = st.samples[st.samples.length - 1];
      const dSim = (simMs - prev.simMs) | 0;

      // Reset slot timeline cleanly if sender reloaded or stalled > 2.5 s
      if (dSim > 2500 || dSim < -1000) {
        st.samples = [{ simMs, recvMs, rec }];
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
          prev.rec = { ...prev.rec, hazardGhost: true };
        }
        continue;
      }

      // Track sender's actual frame-driven send interval (e.g. 33.3ms @ 60/120Hz, 47.6ms @ 42 FPS)
      // so lower-FPS laptops never starve the receiver's interpolation buffer!
      st.cadenceMs += (clamp(dSim, 16, 110) - st.cadenceMs) * 0.12;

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

      st.samples.push({ simMs: contSimMs, recvMs, rec });
      if (st.samples.length > MAX_BUFFER_SAMPLES) {
        st.samples.shift();
      }
    }
  }

  /**
   * Sample smooth Cubic Hermite interpolated pose for any remote car slot (`worldX, worldY, worldZ, vx, vz, yaw, ...`).
   * Uses sender-clock timeline + adaptive jitter buffer + signed-velocity damped extrapolation + smooth error decay!
   */
  sampleSlot(slotId, totalTrackLen, nowPerfMs = performance.now(), frameDtSec = null) {
    const st = this.buffers.get(slotId);
    if (!st || st.samples.length === 0) return null;

    const list = st.samples;
    const fdt = frameDtSec !== null
      ? clamp(frameDtSec, 0.001, 0.08)
      : clamp((nowPerfMs - (st.lastSamplePerfMs || nowPerfMs)) / 1000, 0.001, 0.08);
    st.lastSamplePerfMs = nowPerfMs;

    const last = list[list.length - 1];
    const staleMs = Math.max(0, nowPerfMs - last.recvMs);

    // Smoothly slew adaptive playback delay toward (1.35 * cadenceMs + 2.5 * jitterMs) within [46, 155] ms
    // Widens quickly on TCP/Wi-Fi clumps or low-FPS senders; shrinks gently (1.4% clock rate) so speed stays visually uniform!
    const targetDelay = clamp((st.cadenceMs || 33.3) * 1.35 + st.jitterMs * 2.5, MIN_INTERP_DELAY_MS, MAX_INTERP_DELAY_MS);
    const delayDiff = targetDelay - st.delayMs;
    if (delayDiff > 0) {
      st.delayMs += Math.min(delayDiff, 90 * fdt);
    } else {
      st.delayMs += Math.max(delayDiff, -14 * fdt);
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

    let raw;
    let isExtrapolating = false;

    if (list.length === 1 || playSimMs <= list[0].simMs) {
      raw = { ...list[0].rec, staleMs };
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
      raw = {
        ...r,
        worldX: r.worldX + rvx * effDt,
        worldZ: r.worldZ + rvz * effDt,
        s: extrapS,
        raceDist: r.raceDist + signedFwd * effDt,
        yaw: wrapAngle(r.yaw + (r.yawRate || 0) * effDt * 0.65),
        staleMs,
      };
    } else {
      // Find bracketing pair [a, b] containing playSimMs
      let a = list[0];
      let b = list[1];
      for (let i = list.length - 2; i >= 0; i--) {
        if (playSimMs >= list[i].simMs && playSimMs <= list[i + 1].simMs) {
          a = list[i];
          b = list[i + 1];
          break;
        }
      }
      const spanMs = Math.max(1, b.simMs - a.simMs);
      const spanSec = clamp(spanMs / 1000, 0.004, 0.40);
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
        // Blend tangents slightly toward chord on extreme instant impact deceleration (|dv| > 24 m/s) to prevent wall ringing.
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

      raw = {
        ...rb,
        worldX: wx,
        worldY: ra.worldY + (rb.worldY - ra.worldY) * t,
        worldZ: wz,
        vx,
        vz,
        s: lerpTrackS(ra.s, rb.s, t, totalTrackLen),
        lat: ra.lat + (rb.lat - ra.lat) * t,
        speed: ra.speed + (rb.speed - ra.speed) * t,
        yaw,
        yawRate: (ra.yawRate || 0) + ((rb.yawRate || 0) - (ra.yawRate || 0)) * t,
        pitch: (ra.pitch || 0) + ((rb.pitch || 0) - (ra.pitch || 0)) * t,
        roll: (ra.roll || 0) + ((rb.roll || 0) - (ra.roll || 0)) * t,
        steerAngle: ra.steerAngle + (rb.steerAngle - ra.steerAngle) * t,
        rpm: ra.rpm + (rb.rpm - ra.rpm) * t,
        raceDist: ra.raceDist + (rb.raceDist - ra.raceDist) * t,
        spinAngle: lerpAngle(ra.spinAngle, rb.spinAngle, t),
        staleMs,
      };
    }

    // Smoothly absorb any discontinuity when recovering from extrapolation (e.g., after a 110ms Wi-Fi drop!)
    if (st.wasExtrapolating && !isExtrapolating) {
      const predX = st.lastOutX + st.lastOutVx * fdt;
      const predZ = st.lastOutZ + st.lastOutVz * fdt;
      const gapX = predX - raw.worldX;
      const gapZ = predZ - raw.worldZ;
      if (Math.hypot(gapX, gapZ) < 14) {
        st.errX = gapX;
        st.errZ = gapZ;
        st.errYaw = wrapAngle(st.lastOutYaw - raw.yaw);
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

    const outX = raw.worldX + st.errX;
    const outZ = raw.worldZ + st.errZ;
    const outYaw = wrapAngle(raw.yaw + st.errYaw);
    st.lastOutX = outX;
    st.lastOutZ = outZ;
    st.lastOutYaw = outYaw;
    st.lastOutVx = raw.vx || 0;
    st.lastOutVz = raw.vz || 0;

    return {
      ...raw,
      worldX: outX,
      worldZ: outZ,
      yaw: outYaw,
      bufferDelayMs: Math.round(st.delayMs),
      jitterMs: Math.round(st.jitterMs),
    };
  }
}
