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
const INTERP_BUFFER_MS = 82;
const MAX_EXTRAP_MS = 140;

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
    this.serverOffsetMs = 0; // estimated (serverNowMs - Date.now())
    this._seq = 0;
    this._pingTimer = null;
    this._listeners = new Set();

    // Per-slot interpolation snapshot ring: slotId -> [{ recvMs, rec }, ...]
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
      this._sendJson({ type: 'ping', clientSentMs: Date.now(), lastRttMs: this.rttMs });
      if (driver || idToken) {
        this._sendJson({ type: 'auth', driver, idToken });
      }
      clearInterval(this._pingTimer);
      this._pingTimer = setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this._sendJson({ type: 'ping', clientSentMs: Date.now(), lastRttMs: this.rttMs });
        }
      }, 2000);
      this._emit({ type: 'status', status: 'connected' });
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      if (ev.data instanceof ArrayBuffer) {
        const snap = decodeWorldSnapshot(ev.data);
        if (!snap) return;
        const recvMs = performance.now();
        this.lastSnapshotRecvMs = recvMs;
        this.roomFlags = snap.roomFlags;
        for (const rec of snap.cars) {
          let list = this.buffers.get(rec.slotId);
          if (!list) {
            list = [];
            this.buffers.set(rec.slotId, list);
          }
          list.push({ recvMs, rec });
          if (list.length > 10) list.shift();
        }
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
          this.serverOffsetMs = this.serverOffsetMs !== 0
            ? this.serverOffsetMs * 0.75 + estOffset * 0.25
            : estOffset;
          this._emit({ type: 'ping', rttMs: Math.round(this.rttMs) });
          break;
        }
        case 'welcome':
          this.clientId = msg.clientId;
          this.directory = msg.directory || null;
          if (msg.serverNowMs) this.serverOffsetMs = msg.serverNowMs - Date.now();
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
   * Sample smooth track-relative (s, lat) interpolated pose for any remote car slot!
   * Avoids straight-line corner cutting at 320 km/h and smoothly extrapolates up to 140 ms on packet loss.
   */
  sampleSlot(slotId, totalTrackLen, nowPerfMs = performance.now()) {
    const list = this.buffers.get(slotId);
    if (!list || list.length === 0) return null;

    const renderMs = nowPerfMs - INTERP_BUFFER_MS;
    if (list.length === 1 || renderMs <= list[0].recvMs) {
      return { ...list[0].rec, staleMs: Math.max(0, nowPerfMs - list[list.length - 1].recvMs) };
    }

    const last = list[list.length - 1];
    if (renderMs >= last.recvMs) {
      const dtSec = Math.min(MAX_EXTRAP_MS, renderMs - last.recvMs) / 1000;
      const r = last.rec;
      const extrapS = ((r.s + r.speed * dtSec) % totalTrackLen + totalTrackLen) % totalTrackLen;
      return {
        ...r,
        s: extrapS,
        raceDist: r.raceDist + r.speed * dtSec,
        yaw: r.yaw + r.yawRate * dtSec * 0.5,
        staleMs: Math.max(0, nowPerfMs - last.recvMs),
      };
    }

    for (let i = list.length - 2; i >= 0; i--) {
      const a = list[i];
      const b = list[i + 1];
      if (renderMs >= a.recvMs && renderMs <= b.recvMs) {
        const span = Math.max(1, b.recvMs - a.recvMs);
        const t = (renderMs - a.recvMs) / span;
        const ra = a.rec;
        const rb = b.rec;
        return {
          ...rb,
          s: lerpTrackS(ra.s, rb.s, t, totalTrackLen),
          lat: ra.lat + (rb.lat - ra.lat) * t,
          speed: ra.speed + (rb.speed - ra.speed) * t,
          yaw: lerpAngle(ra.yaw, rb.yaw, t),
          yawRate: ra.yawRate + (rb.yawRate - ra.yawRate) * t,
          steerAngle: ra.steerAngle + (rb.steerAngle - ra.steerAngle) * t,
          rpm: ra.rpm + (rb.rpm - ra.rpm) * t,
          raceDist: ra.raceDist + (rb.raceDist - ra.raceDist) * t,
          worldY: ra.worldY + (rb.worldY - ra.worldY) * t,
          spinAngle: lerpAngle(ra.spinAngle, rb.spinAngle, t),
          staleMs: Math.max(0, nowPerfMs - last.recvMs),
        };
      }
    }

    return { ...last.rec, staleMs: Math.max(0, nowPerfMs - last.recvMs) };
  }
}
