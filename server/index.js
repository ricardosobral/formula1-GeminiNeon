/**
 * Formula 1 GeminiNeon — 100% Google Cloud Run Authoritative Multiplayer Server
 *
 * Features:
 * - Native Cloud Run WebSockets (25 Hz packed 28-byte binary snapshots = ~58 kbps for 10 cars!)
 * - Firebase Auth Google ID Token verification via Google's official JWKS X.509 certificates (zero key files!)
 * - Public & Private Lobbies (private rooms get 6-char invite codes + ?join=CODE links)
 * - Smart Low-Population Queue Consolidation Rule:
 *     When an open public lobby with free seats already exists AND total public online racers
 *     is below MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY (default: 10), creating a second public race is
 *     blocked so players automatically converge into the active race instead of splitting queues!
 *     (Private friend rooms remain creatable at any time.)
 * - Optional qualifying: one flying lap each at the same time, then lights out 15 s after the last one
 * - Lobby options: Track (interlagos | imola), Laps (3/5/10/18/36), Weather, AI Grid Padding (ON/OFF + difficulty),
 *   Collisions (soft | ghost, damage: off | low | high), Handling Parity (open | simfun | pro)
 * - Synchronized RTT/2 clock, authoritative 5-red-lights timestamp, host-synced AI fill bots & automatic host migration!
 */

import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import {
  PROTOCOL_VERSION,
  MSG_CAR_STATE_BATCH,
  decodeClientBatch,
  encodeWorldSnapshot,
} from './protocol.js';

const PORT = Number(process.env.PORT || 8080);
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'formula1-gemini-neon-rs';
const MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY = Math.max(
  2,
  Number(process.env.MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY || 10)
);
const MAX_GRID_SIZE = 10;
const SNAPSHOT_HZ = 30;
const STALE_GHOST_MS = 320;
const HIGH_PING_GHOST_MS = 280;
const MAX_WS_BACKPRESSURE_BYTES = 32 * 1024;
const PODIUM_RETURN_DELAY_MS = 6400;     // 6.0s podium countdown + 0.4s grace
const QUALI_LEAD_MS = 8000;              // time to load the circuit and roll towards the line, the same for everyone
const QUALI_AFTER_FIRST_MS = 45_000;     // the others get this long once the first driver has set a time
const QUALI_MAX_MS = 210_000;            // a driver who never reaches the line does not hold up the rest
const QUALI_TO_LIGHTS_OUT_MS = 15_000;   // from the last flying lap to lights out
const AI_CARS = 9;
const FIRST_FINISHER_GRACE_MS = 25_000;  // finish race cleanly if last racer is way behind / AFK
const CAR_HIT_PAIR_COOLDOWN_MS = 55;
const MAX_LEGAL_SPEED_MPS = 114; // ~410 km/h anti-cheat sanity ceiling
const ALLOWED_TRACKS = new Set(['interlagos', 'imola', 'silverstone', 'monza', 'monaco', 'spa']);
const ALLOWED_LAPS = new Set([3, 5, 10, 18, 36]);
const ALLOWED_WEATHER = new Set(['afternoon', 'golden', 'overcast']);
const ALLOWED_AI_DIFF = new Set(['rookie', 'club', 'pro', 'legend']);
const ALLOWED_DAMAGE = new Set(['off', 'low', 'high']);
const ALLOWED_PENALTIES = new Set(['off', 'low', 'high']); // PENALTY_LEVELS in src/race/stewards.js
const CAR_PARTS = ['wing', 'tire', 'body'];
const DAMAGE_PART_COUNT = 9; // DAMAGE_PARTS in src/car/damage.js
const ALLOWED_COLLISIONS = new Set(['realistic', 'soft', 'ghost']);
const ALLOWED_PARITY = new Set(['open', 'simfun', 'pro']);
const ALLOWED_COMPOUNDS = new Set(['soft', 'medium', 'hard']);
const ALLOWED_LIVERIES = new Set([
  'brasil', 'crimson', 'papaya', 'silver', 'cobalt',
  'aston', 'alpine', 'williams', 'haas', 'sauber',
]);

// --- Google / Firebase Auth RS256 ID Token Verification (zero service account secret needed!) ---
let _certCache = { certs: null, expiresAt: 0 };

async function getGoogleCerts() {
  const now = Date.now();
  if (_certCache.certs && now < _certCache.expiresAt) return _certCache.certs;
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) throw new Error(`Cert fetch failed: ${res.status}`);
  const cc = res.headers.get('cache-control') || '';
  const m = /max-age=(\d+)/i.exec(cc);
  const maxAgeMs = m ? Number(m[1]) * 1000 : 3600_000;
  const certs = await res.json();
  _certCache = { certs, expiresAt: now + Math.max(60_000, maxAgeMs) };
  return certs;
}

function b64UrlDecode(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

async function verifyFirebaseIdToken(token) {
  if (typeof token !== 'string' || token.split('.').length !== 3) return null;
  try {
    const [hdrB64, payB64, sigB64] = token.split('.');
    const header = JSON.parse(b64UrlDecode(hdrB64).toString('utf8'));
    if (header.alg !== 'RS256' || !header.kid) return null;
    const payload = JSON.parse(b64UrlDecode(payB64).toString('utf8'));
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) return null;
    if (typeof payload.sub !== 'string' || !payload.sub) return null;
    const certs = await getGoogleCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${hdrB64}.${payB64}`);
    verifier.end();
    const ok = verifier.verify(certPem, b64UrlDecode(sigB64));
    if (!ok) return null;
    return {
      uid: payload.sub,
      name: typeof payload.name === 'string' ? payload.name.slice(0, 40) : null,
      picture: typeof payload.picture === 'string' ? payload.picture.slice(0, 300) : null,
    };
  } catch {
    return null;
  }
}

// --- Helpers & Sanitization ---
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function genInviteCode() {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
  }
  return out;
}

function genId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function cleanText(raw, maxLen, fallback = '') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizePhotoUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 360) return null;
  if (!/^https:\/\/[^\s<>"'`]+$/i.test(trimmed)) return null;
  return trimmed;
}

function getRoomFlags(room) {
  const coll = room?.config?.collisions;
  return (coll === 'ghost' ? 1 : 0) | (coll === 'realistic' ? 2 : 0);
}

function sendBinarySnapshot(ws, nodeBuf) {
  if (ws && ws.readyState === WebSocket.OPEN && ws.bufferedAmount <= MAX_WS_BACKPRESSURE_BYTES) {
    ws.send(nodeBuf, { binary: true });
  }
}

function sanitizeDriver(raw = {}, verifiedUser = null) {
  const name = cleanText(raw.name || verifiedUser?.name, 28, 'Guest Driver');
  const codeRaw = String(raw.code || name.replace(/[^a-zA-Z0-9]/g, '') || 'DRV')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 3)
    .padEnd(3, 'X');
  const num = Math.max(1, Math.min(99, Math.round(Number(raw.number) || 12)));
  const teamName = cleanText(raw.teamName, 28, 'Brasil GP');
  const livery = ALLOWED_LIVERIES.has(raw.livery) ? raw.livery : 'brasil';
  const handling = raw.handling === 'pro' ? 'pro' : 'simfun';
  const compound = ALLOWED_COMPOUNDS.has(raw.compound) ? raw.compound : 'soft';
  const photoURL = sanitizePhotoUrl(verifiedUser?.picture || raw.photoURL || null);
  return {
    name,
    code: codeRaw,
    number: num,
    teamName,
    livery,
    handling,
    compound,
    photoURL,
    verified: Boolean(verifiedUser),
    uid: verifiedUser?.uid || null,
  };
}

function sanitizeConfig(raw = {}, prev = null) {
  const base = prev || {
    name: 'São Paulo GP — Open Race',
    visibility: 'public',
    trackId: 'interlagos',
    laps: 5,
    weather: 'golden',
    aiFill: true,
    aiDifficulty: 'club',
    collisions: 'soft',
    damage: 'off',
    penalties: 'low',
    qualifying: false,
    handlingParity: 'open',
  };
  const visibility = raw.visibility === 'private' ? 'private' : raw.visibility === 'public' ? 'public' : base.visibility;
  const trackId = ALLOWED_TRACKS.has(raw.trackId) ? raw.trackId : base.trackId;
  const lapsNum = Number(raw.laps);
  const laps = ALLOWED_LAPS.has(lapsNum) ? lapsNum : base.laps;
  const weather = ALLOWED_WEATHER.has(raw.weather) ? raw.weather : base.weather;
  const aiFill = typeof raw.aiFill === 'boolean' ? raw.aiFill : base.aiFill;
  const aiDifficulty = ALLOWED_AI_DIFF.has(raw.aiDifficulty) ? raw.aiDifficulty : base.aiDifficulty;
  const collisions = ALLOWED_COLLISIONS.has(raw.collisions) ? raw.collisions : base.collisions;
  const damage = ALLOWED_DAMAGE.has(raw.damage) ? raw.damage : base.damage;
  const penalties = ALLOWED_PENALTIES.has(raw.penalties) ? raw.penalties : base.penalties || 'low';
  const qualifying = typeof raw.qualifying === 'boolean' ? raw.qualifying : Boolean(base.qualifying);
  const handlingParity = ALLOWED_PARITY.has(raw.handlingParity) ? raw.handlingParity : base.handlingParity;
  const defaultName =
    trackId === 'monaco'
      ? 'Monaco GP — Open Race'
      : trackId === 'monza'
      ? 'Italian GP — Open Race'
      : trackId === 'silverstone'
      ? 'British GP — Open Race'
      : trackId === 'imola'
      ? 'Imola GP — Open Race'
      : trackId === 'spa'
      ? 'Belgian GP — Open Race'
      : 'São Paulo GP — Open Race';
  const name = cleanText(raw.name, 40, base.name || defaultName);
  return {
    name,
    visibility,
    trackId,
    laps,
    weather,
    aiFill,
    aiDifficulty,
    collisions,
    damage,
    penalties,
    qualifying,
    handlingParity,
  };
}

// --- In-Memory Room & Connection Registry ---
const rooms = new Map();       // roomId -> Room
const roomsByCode = new Map(); // inviteCode -> Room
const clients = new Map();     // clientId -> Client

function sendJson(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function getPublicDirectoryStats() {
  const publicRooms = [];
  let publicOnlineCount = 0;
  let totalOnlineCount = clients.size;
  let openPublicLobbies = [];

  for (const room of rooms.values()) {
    if (room.config.visibility !== 'public') continue;
    const humans = room.players.size;
    publicOnlineCount += humans;
    const summary = serializeRoomSummary(room);
    publicRooms.push(summary);
    if (room.status === 'lobby' && humans < MAX_GRID_SIZE) {
      openPublicLobbies.push(summary);
    }
  }

  publicRooms.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'lobby' ? -1 : 1;
    return b.humanCount - a.humanCount;
  });

  const canCreatePublic =
    openPublicLobbies.length === 0 || publicOnlineCount >= MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY;

  return {
    serverTimeMs: Date.now(),
    totalOnlineCount,
    publicOnlineCount,
    minOnlineForExtraPublic: MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY,
    canCreatePublic,
    suggestedRoomId: openPublicLobbies[0]?.id || null,
    createPublicReason: canCreatePublic
      ? null
      : `Join the open race below — creating extra public lobbies unlocks at ${MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY}+ online racers (${publicOnlineCount}/${MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY}). Private friend rooms are always open.`,
    rooms: publicRooms,
  };
}

function serializeRoomSummary(room) {
  const host = room.players.get(room.hostId);
  return {
    id: room.id,
    name: room.config.name,
    visibility: room.config.visibility,
    status: room.status,
    trackId: room.config.trackId,
    laps: room.config.laps,
    weather: room.config.weather,
    aiFill: room.config.aiFill,
    aiDifficulty: room.config.aiDifficulty,
    collisions: room.config.collisions,
    damage: room.config.damage,
    penalties: room.config.penalties,
    qualifying: room.config.qualifying,
    handlingParity: room.config.handlingParity,
    humanCount: room.players.size,
    maxPlayers: MAX_GRID_SIZE,
    hostCode: host?.driver.code || 'HST',
    hostName: host?.driver.name || 'Host',
    createdAt: room.createdAt,
  };
}

function serializeRoomDetail(room) {
  const players = [];
  for (const p of room.players.values()) {
    players.push({
      id: p.id,
      slotId: p.slotId,
      isHost: p.id === room.hostId,
      ready: p.ready,
      pingMs: Math.round(p.pingMs || 0),
      driver: p.driver,
      finished: p.finished,
      finishTimeSec: p.finishTimeSec,
      bestLapSec: p.bestLapSec,
      penaltySec: p.penaltySec,
      pitStops: p.pitStops,
      stints: p.stints,
    });
  }
  players.sort((a, b) => a.slotId - b.slotId);

  return {
    id: room.id,
    code: room.code,
    status: room.status,
    hostId: room.hostId,
    config: room.config,
    maxPlayers: MAX_GRID_SIZE,
    players,
    chat: room.chat.slice(-24),
    raceMeta: room.raceMeta,
    results: room.results,
    quali: room.quali
      ? { goEpochMs: room.quali.goEpochMs, lightsOutEpochMs: room.quali.lightsOutEpochMs, rows: qualifyingOrder(room) }
      : null,
  };
}

/**
 * Everyone in the order they will start: lap times first, then whoever has none. Each row is either a driver in the
 * room or one of the nine AI cars (`ai`: which one), so every computer puts the same car on the same grid box.
 */
function qualifyingOrder(room) {
  const rows = [...room.players.values()].map((p) => ({
    id: p.id, code: p.driver.code, livery: p.driver.livery, lapSec: p.qualiSec, done: p.qualiDone,
  }));
  if (room.config.aiFill) {
    for (let ai = room.players.size - 1; ai < AI_CARS; ai++) {
      rows.push({ ai, lapSec: room.quali?.aiTimes?.[ai] ?? null, done: true });
    }
  }
  const timed = rows.filter((r) => r.lapSec).sort((a, b) => a.lapSec - b.lapSec);
  return [...timed, ...rows.filter((r) => !r.lapSec && r.ai !== undefined), ...rows.filter((r) => !r.lapSec && r.ai === undefined)];
}

function broadcastRoomJson(room, msg, excludeId = null) {
  const str = JSON.stringify(msg);
  for (const p of room.players.values()) {
    if (excludeId && p.id === excludeId) continue;
    if (p.ws.readyState === WebSocket.OPEN) p.ws.send(str);
  }
}

let _dirBroadcastTimer = null;
function scheduleDirectoryBroadcast() {
  if (_dirBroadcastTimer) return;
  _dirBroadcastTimer = setTimeout(() => {
    _dirBroadcastTimer = null;
    const payload = JSON.stringify({ type: 'lobby_list', ...getPublicDirectoryStats() });
    for (const c of clients.values()) {
      if (!c.roomId && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(payload);
      }
    }
  }, 120);
}

function assignFreeSlot(room) {
  const taken = new Set();
  for (const p of room.players.values()) taken.add(p.slotId);
  for (let s = 0; s < MAX_GRID_SIZE; s++) {
    if (!taken.has(s)) return s;
  }
  return -1;
}

function createRoom(hostClient, rawConfig) {
  const config = sanitizeConfig(rawConfig);
  if (config.visibility === 'public') {
    const stats = getPublicDirectoryStats();
    if (!stats.canCreatePublic) {
      return {
        error: {
          code: 'JOIN_EXISTING_PUBLIC',
          message: stats.createPublicReason,
          suggestedRoomId: stats.suggestedRoomId,
        },
      };
    }
  }

  let code = genInviteCode();
  while (roomsByCode.has(code)) code = genInviteCode();

  const room = {
    id: genId('room'),
    code,
    status: 'lobby', // 'lobby' | 'quali' | 'grid' | 'lights' | 'racing' | 'finished'
    hostId: hostClient.id,
    config,
    createdAt: Date.now(),
    players: new Map(),
    carStates: new Map(), // slotId -> latest decoded car record
    hitCooldowns: new Map(), // "src:dst" -> last ms
    chat: [],
    serverSeq: 0,
    raceMeta: null,
    results: null,
    quali: null, // while qualifying: { goEpochMs, lightsOutEpochMs, aiTimes, firstDone }
    qualiTimer: null,
    autoLobbyTimer: null,
    finishGraceTimer: null,
  };

  rooms.set(room.id, room);
  roomsByCode.set(room.code, room);
  addClientToRoom(hostClient, room);
  room.chat.push({
    ts: Date.now(),
    system: true,
    text: `${hostClient.driver.code} opened the ${config.visibility.toUpperCase()} paddock.`,
  });
  scheduleDirectoryBroadcast();
  return { room };
}

function clearRoomTimers(room) {
  if (!room) return;
  clearTimeout(room.qualiTimer);
  room.qualiTimer = null;
  if (room.autoLobbyTimer) {
    clearTimeout(room.autoLobbyTimer);
    room.autoLobbyTimer = null;
  }
  if (room.finishGraceTimer) {
    clearTimeout(room.finishGraceTimer);
    room.finishGraceTimer = null;
  }
}

function finalizeRoomAndScheduleLobby(room) {
  if (!room || room.status === 'lobby') return;
  if (room.finishGraceTimer) {
    clearTimeout(room.finishGraceTimer);
    room.finishGraceTimer = null;
  }
  const now = Date.now();
  room.status = 'finished';
  room.results = buildOfficialResults(room);
  const podiumEndsAtMs = now + PODIUM_RETURN_DELAY_MS;
  if (room.autoLobbyTimer) clearTimeout(room.autoLobbyTimer);
  room.autoLobbyTimer = setTimeout(() => {
    room.autoLobbyTimer = null;
    if (rooms.has(room.id) && room.status === 'finished') {
      returnRoomToLobby(room);
    }
  }, PODIUM_RETURN_DELAY_MS);
  scheduleDirectoryBroadcast();
  broadcastRoomJson(room, {
    type: 'race_results_update',
    allFinished: true,
    podiumEndsAtMs,
    results: room.results,
  });
}

function addClientToRoom(client, room) {
  if (client.roomId && client.roomId !== room.id) {
    removeClientFromCurrentRoom(client);
  }
  const slotId = assignFreeSlot(room);
  if (slotId < 0) return false;

  client.roomId = room.id;
  client.slotId = slotId;
  client.ready = false;
  client.finished = false;
  client.finishTimeSec = null;
  client.bestLapSec = null;
  client.penaltySec = 0;
  client.pitStops = 0;
  client.stints = [client.driver.compound || 'soft'];
  client.lastStateAt = 0;
  client.qualiSec = null;
  client.qualiDone = false;

  // Enforce handling parity immediately when locked
  if (room.config.handlingParity === 'simfun') client.driver.handling = 'simfun';
  if (room.config.handlingParity === 'pro') client.driver.handling = 'pro';

  room.players.set(client.id, client);
  return true;
}

function removeClientFromCurrentRoom(client) {
  if (!client.roomId) return;
  const room = rooms.get(client.roomId);
  client.roomId = null;
  if (!room) return;

  const leavingCode = client.driver?.code || 'DRV';
  room.players.delete(client.id);
  room.carStates.delete(client.slotId);

  if (room.players.size === 0) {
    clearRoomTimers(room);
    rooms.delete(room.id);
    roomsByCode.delete(room.code);
    scheduleDirectoryBroadcast();
    return;
  }

  // Automatic Host Migration if host disconnected!
  if (room.hostId === client.id) {
    const nextHost = room.players.values().next().value;
    room.hostId = nextHost.id;
    room.chat.push({
      ts: Date.now(),
      system: true,
      text: `${leavingCode} left — ${nextHost.driver.code} is now Race Host (AI sync migrated).`,
    });
  } else {
    room.chat.push({
      ts: Date.now(),
      system: true,
      text: `${leavingCode} left the paddock.`,
    });
  }

  broadcastRoomJson(room, { type: 'room_state', room: serializeRoomDetail(room) });
  if (room.status === 'quali') checkQualifyingDone(room);
  // If everyone still in the room has already crossed the finish line, finalize & schedule auto-return!
  if (room.status === 'racing' && room.players.size > 0 && Array.from(room.players.values()).every((p) => p.finished)) {
    finalizeRoomAndScheduleLobby(room);
  }
  scheduleDirectoryBroadcast();
}

const lightsHoldSec = () => Number((0.75 + crypto.randomInt(0, 1400) / 1000).toFixed(3));

/** One flying lap each, at the same time, for the order on the grid. */
function startQualifying(room) {
  if (room.status !== 'lobby') return;
  clearRoomTimers(room);
  const now = Date.now();
  room.status = 'quali';
  room.carStates.clear();
  room.results = null;
  room.raceMeta = null;
  room.quali = { goEpochMs: now + QUALI_LEAD_MS, lightsOutEpochMs: null, aiTimes: null, firstDone: false };
  for (const p of room.players.values()) {
    p.qualiSec = null;
    p.qualiDone = false;
  }
  room.qualiTimer = setTimeout(() => endQualifying(room), QUALI_LEAD_MS + QUALI_MAX_MS);
  broadcastRoomJson(room, { type: 'quali_start', serverNowMs: now, room: serializeRoomDetail(room) });
  scheduleDirectoryBroadcast();
}

function checkQualifyingDone(room) {
  const all = [...room.players.values()];
  if (all.every((p) => p.qualiDone)) {
    endQualifying(room);
    return;
  }
  if (!room.quali.firstDone && all.some((p) => p.qualiSec)) {
    room.quali.firstDone = true;
    clearTimeout(room.qualiTimer);
    room.qualiTimer = setTimeout(() => endQualifying(room), QUALI_AFTER_FIRST_MS);
  }
  broadcastRoomJson(room, { type: 'quali_update', room: serializeRoomDetail(room) });
}

/** Lights out comes 15 s after the last lap, start lights included, so the cars go to the grid about half way there. */
function endQualifying(room) {
  if (!rooms.has(room.id) || room.status !== 'quali') return;
  clearRoomTimers(room);
  room.status = 'grid';
  for (const p of room.players.values()) p.qualiDone = true;
  const lightsOutEpochMs = Date.now() + QUALI_TO_LIGHTS_OUT_MS;
  const holdDurationSec = lightsHoldSec();
  room.quali.lightsOutEpochMs = lightsOutEpochMs;
  const toGridMs = QUALI_TO_LIGHTS_OUT_MS - 1300 - 5000 - Math.round(holdDurationSec * 1000);
  room.qualiTimer = setTimeout(() => {
    if (rooms.has(room.id) && room.status === 'grid') startRoomRace(room, { lightsOutEpochMs, holdDurationSec });
  }, toGridMs);
  broadcastRoomJson(room, { type: 'quali_end', room: serializeRoomDetail(room) });
}

/** `planned`: the start that follows qualifying, whose time was already announced. */
function startRoomRace(room, planned = null) {
  if (room.status !== (planned ? 'grid' : 'lobby')) return;
  clearRoomTimers(room);
  const now = Date.now();
  const holdDurationSec = planned?.holdDurationSec ?? lightsHoldSec();
  const lightsOutEpochMs = planned?.lightsOutEpochMs ?? now + 1300 + 5000 + Math.round(holdDurationSec * 1000);
  const lightsStartEpochMs = lightsOutEpochMs - 5000 - Math.round(holdDurationSec * 1000);
  const order = planned ? qualifyingOrder(room) : null;

  room.status = 'lights';
  room.carStates.clear();
  room.hitCooldowns.clear();
  room.results = null;

  // Re-pack slotIds cleanly 0..humanCount-1 so grid boxes are neat from P1 down!
  const list = Array.from(room.players.values()).sort((a, b) => a.slotId - b.slotId);
  list.forEach((p, idx) => {
    p.slotId = order ? order.findIndex((r) => r.id === p.id) : idx; // after qualifying, people and AI cars are mixed
    p.finished = false;
    p.finishTimeSec = null;
    p.bestLapSec = null;
    p.penaltySec = 0;
    p.pitStops = 0;
    p.stints = [p.driver.compound || 'soft'];
    if (room.config.handlingParity === 'simfun') p.driver.handling = 'simfun';
    if (room.config.handlingParity === 'pro') p.driver.handling = 'pro';
  });

  room.raceMeta = {
    startedAtMs: now,
    lightsStartEpochMs,
    lightsOutEpochMs,
    holdDurationSec,
    mandatoryPit: room.config.laps >= 18,
    gridCount: room.config.aiFill ? MAX_GRID_SIZE : room.players.size,
    aiGrid: order ? order.map((r) => r.ai ?? null) : null, // which AI car stands on each grid box
  };
  room.quali = null;

  broadcastRoomJson(room, {
    type: 'race_start',
    serverNowMs: now,
    room: serializeRoomDetail(room),
  });
  scheduleDirectoryBroadcast();
}

function returnRoomToLobby(room) {
  clearRoomTimers(room);
  room.status = 'lobby';
  room.carStates.clear();
  room.hitCooldowns.clear();
  room.raceMeta = null;
  room.results = null;
  room.quali = null;
  for (const p of room.players.values()) {
    p.ready = false;
    p.finished = false;
    p.finishTimeSec = null;
    p.bestLapSec = null;
    p.penaltySec = 0;
    p.pitStops = 0;
  }
  room.chat.push({
    ts: Date.now(),
    system: true,
    text: 'Returned to paddock — change track, setup or ready up for the next Grand Prix!',
  });
  broadcastRoomJson(room, { type: 'room_state', room: serializeRoomDetail(room) });
  scheduleDirectoryBroadcast();
}

function buildOfficialResults(room) {
  const rows = [];
  for (const p of room.players.values()) {
    const st = room.carStates.get(p.slotId);
    const totalSec = p.finished && Number.isFinite(p.finishTimeSec)
      ? p.finishTimeSec + (p.penaltySec || 0)
      : null;
    rows.push({
      id: p.id,
      slotId: p.slotId,
      isAI: false,
      code: p.driver.code,
      name: p.driver.name,
      photoURL: p.driver.photoURL || null,
      team: `${p.driver.teamName} #${p.driver.number}`,
      livery: p.driver.livery,
      handling: p.driver.handling,
      verified: p.driver.verified,
      compound: st?.compound || p.driver.compound || 'soft',
      pitStops: p.pitStops || 0,
      penaltySec: p.penaltySec || 0,
      bestLapSec: Number.isFinite(p.bestLapSec) ? p.bestLapSec : null,
      finished: p.finished,
      finishTimeSec: p.finishTimeSec,
      totalSec,
      raceDist: st?.raceDist || 0,
    });
  }
  rows.sort((a, b) => {
    if (a.finished && b.finished) return (a.totalSec ?? 1e9) - (b.totalSec ?? 1e9);
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.raceDist - a.raceDist;
  });
  return rows;
}

// --- Authoritative Lights-Out & Stale-Car Ghost Watchdog (20 Hz, zero duplicate position rebroadcasts!) ---
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.status === 'lights' && room.raceMeta && now >= room.raceMeta.lightsOutEpochMs) {
      room.status = 'racing';
      broadcastRoomJson(room, { type: 'lights_out', serverNowMs: now });
    }
    if (room.status !== 'lights' && room.status !== 'racing' && room.status !== 'finished') continue;
    if (room.carStates.size === 0 || room.players.size === 0) continue;

    // Only notify peers when a human car transitions INTO stale/high-ping auto-ghost (never duplicate frozen ticks!)
    const ghostTransitions = [];
    for (const p of room.players.values()) {
      const rec = room.carStates.get(p.slotId);
      if (!rec || rec.isAI || rec.hazardGhost || !p.lastStateAt) continue;
      if ((now - p.lastStateAt) > STALE_GHOST_MS || (p.pingMs || 0) > HIGH_PING_GHOST_MS) {
        const flagged = { ...rec, hazardGhost: true, simTimeMs: ((rec.simTimeMs || 0) + 1) >>> 0 };
        room.carStates.set(p.slotId, flagged);
        ghostTransitions.push(flagged);
      }
    }
    if (ghostTransitions.length > 0) {
      const raceClockMs = room.raceMeta ? Math.max(0, now - room.raceMeta.lightsOutEpochMs) : 0;
      const roomFlags = getRoomFlags(room);
      const nodeBuf = Buffer.from(encodeWorldSnapshot(ghostTransitions, ++room.serverSeq, raceClockMs, roomFlags, true));
      for (const p of room.players.values()) {
        sendBinarySnapshot(p.ws, nodeBuf);
      }
    }
  }
}, 50);

// --- HTTP + WebSocket Server (Cloud Run listens on process.env.PORT = 8080) ---
const httpServer = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = (req.url || '/').split('?')[0];
  if (url === '/health' || url === '/') {
    const stats = getPublicDirectoryStats();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'f1-gemini-neon-multiplayer',
        platform: 'Google Cloud Run',
        firebaseProject: FIREBASE_PROJECT_ID,
        activeRooms: rooms.size,
        onlinePlayers: stats.totalOnlineCount,
        publicOnlinePlayers: stats.publicOnlineCount,
        minOnlineForExtraPublic: MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY,
        snapshotHz: SNAPSHOT_HZ,
        protocolVersion: PROTOCOL_VERSION,
        relayMode: 'immediate',
        uptimeSec: Math.round(process.uptime()),
      })
    );
    return;
  }

  if (url === '/api/lobbies') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getPublicDirectoryStats()));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

const wss = new WebSocketServer({
  server: httpServer,
  maxPayload: 16 * 1024,
  perMessageDeflate: false, // Binary 48-byte telemetry frames are incompressible; skip zlib CPU & queuing delay
});

wss.on('connection', (ws, req) => {
  // Disable TCP Nagle coalescing so small 48-byte telemetry snapshots transmit immediately (<1ms) instead of clumping!
  try {
    req?.socket?.setNoDelay?.(true);
    ws._socket?.setNoDelay?.(true);
  } catch { /* ignore */ }
  const client = {
    id: genId('drv'),
    ws,
    roomId: null,
    slotId: 0,
    ready: false,
    pingMs: 0,
    verifiedUser: null,
    driver: sanitizeDriver({}),
    finished: false,
    finishTimeSec: null,
    bestLapSec: null,
    penaltySec: 0,
    pitStops: 0,
    stints: ['soft'],
    lastStateAt: 0,
    lastPingAt: Date.now(),
  };
  clients.set(client.id, client);

  sendJson(ws, {
    type: 'welcome',
    clientId: client.id,
    protocolVersion: PROTOCOL_VERSION,
    serverNowMs: Date.now(),
    directory: getPublicDirectoryStats(),
  });
  scheduleDirectoryBroadcast();

  ws.on('message', async (data, isBinary) => {
    if (isBinary) {
      if (!client.roomId) return;
      const room = rooms.get(client.roomId);
      if (!room || (room.status !== 'lights' && room.status !== 'racing' && room.status !== 'finished')) return;

      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (buf.length < 4 || buf.readUInt8(0) !== MSG_CAR_STATE_BATCH) return;
      const decoded = decodeClientBatch(buf.buffer, buf.byteOffset, buf.byteLength);
      if (!decoded) return;

      const now = Date.now();
      const isHost = room.hostId === client.id;
      const relayCars = [];
      const humanSlots = new Set([...room.players.values()].map((p) => p.slotId));
      for (const rec of decoded.cars) {
        // Anti-cheat sanity clamp on speed & world velocity
        if (!Number.isFinite(rec.speed) || rec.speed > MAX_LEGAL_SPEED_MPS) {
          rec.speed = Math.min(MAX_LEGAL_SPEED_MPS, Math.max(0, rec.speed || 0));
        }
        const vMag = Math.hypot(rec.vx || 0, rec.vz || 0);
        if (vMag > MAX_LEGAL_SPEED_MPS && vMag > 1e-4) {
          const sc = MAX_LEGAL_SPEED_MPS / vMag;
          rec.vx *= sc;
          rec.vz *= sc;
        }
        if (rec.isAI) {
          // Only current authoritative Room Host may publish AI-fill bot states!
          if (!isHost || !room.config.aiFill) continue;
          if (humanSlots.has(rec.slotId) || rec.slotId >= MAX_GRID_SIZE) continue;
          const prev = room.carStates.get(rec.slotId);
          if (prev) {
            const dMs = (rec.simTimeMs - prev.simTimeMs) | 0;
            if (dMs <= 0 && dMs > -2500) continue; // reject duplicate/out-of-order sample
          }
          room.carStates.set(rec.slotId, rec);
          relayCars.push(rec);
        } else {
          // Humans may only publish their own assigned slotId!
          rec.slotId = client.slotId;
          const prev = room.carStates.get(client.slotId);
          if (prev) {
            const dMs = (rec.simTimeMs - prev.simTimeMs) | 0;
            if (dMs <= 0 && dMs > -2500) continue; // reject duplicate/out-of-order sample
          }
          if ((client.pingMs || 0) > HIGH_PING_GHOST_MS) {
            rec.hazardGhost = true;
          }
          client.lastStateAt = now;
          room.carStates.set(client.slotId, rec);
          relayCars.push(rec);
        }
      }

      // Immediately relay fresh records to all OTHER players (eliminates 0..40ms server hold queue,
      // duplicate frozen ticks, client/server beat frequency & wasted self-echoes!)
      if (relayCars.length > 0 && room.players.size > 1) {
        const raceClockMs = room.raceMeta ? Math.max(0, now - room.raceMeta.lightsOutEpochMs) : 0;
        const roomFlags = getRoomFlags(room);
        const nodeBuf = Buffer.from(encodeWorldSnapshot(relayCars, ++room.serverSeq, raceClockMs, roomFlags, true));
        for (const p of room.players.values()) {
          if (p.id === client.id) continue;
          sendBinarySnapshot(p.ws, nodeBuf);
        }
      }
      return;
    }

    let msg;
    try {
      msg = JSON.parse(data.toString('utf8'));
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'ping': {
        const clientSentMs = Number(msg.clientSentMs) || 0;
        if (typeof msg.lastRttMs === 'number' && Number.isFinite(msg.lastRttMs)) {
          client.pingMs = Math.max(0, Math.min(2000, msg.lastRttMs));
        }
        client.lastPingAt = Date.now();
        sendJson(ws, { type: 'pong', clientSentMs, serverNowMs: Date.now() });
        break;
      }

      case 'auth': {
        let verified = null;
        if (msg.idToken) {
          verified = await verifyFirebaseIdToken(msg.idToken);
        }
        client.verifiedUser = verified;
        client.driver = sanitizeDriver(msg.driver, verified);
        if (client.roomId) {
          const room = rooms.get(client.roomId);
          if (room) {
            if (room.config.handlingParity === 'simfun') client.driver.handling = 'simfun';
            if (room.config.handlingParity === 'pro') client.driver.handling = 'pro';
            broadcastRoomJson(room, { type: 'room_state', room: serializeRoomDetail(room) });
          }
        }
        sendJson(ws, {
          type: 'auth_ok',
          clientId: client.id,
          verified: Boolean(verified),
          driver: client.driver,
        });
        break;
      }

      case 'list_lobbies': {
        sendJson(ws, { type: 'lobby_list', ...getPublicDirectoryStats() });
        break;
      }

      case 'create_room': {
        if (msg.driver) client.driver = sanitizeDriver(msg.driver, client.verifiedUser);
        const res = createRoom(client, msg.config || {});
        if (res.error) {
          sendJson(ws, {
            type: 'error',
            code: res.error.code,
            message: res.error.message,
            suggestedRoomId: res.error.suggestedRoomId || null,
            directory: getPublicDirectoryStats(),
          });
          return;
        }
        sendJson(ws, { type: 'room_joined', room: serializeRoomDetail(res.room), clientId: client.id });
        break;
      }

      case 'join_room': {
        if (msg.driver) client.driver = sanitizeDriver(msg.driver, client.verifiedUser);
        let room = null;
        if (msg.roomId) {
          room = rooms.get(String(msg.roomId));
        } else if (msg.code) {
          const codeKey = String(msg.code).toUpperCase().replace(/[^A-Z0-9]/g, '');
          room = roomsByCode.get(codeKey);
        }
        if (!room) {
          sendJson(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Lobby not found or already closed.' });
          return;
        }
        if (room.status !== 'lobby') {
          sendJson(ws, { type: 'error', code: 'RACE_IN_PROGRESS', message: 'This race has already started. Join another open lobby or wait for return to paddock.' });
          return;
        }
        if (room.players.size >= MAX_GRID_SIZE) {
          sendJson(ws, { type: 'error', code: 'ROOM_FULL', message: 'Grid is full (10/10 human racers).' });
          return;
        }
        addClientToRoom(client, room);
        room.chat.push({
          ts: Date.now(),
          system: true,
          text: `${client.driver.code} (${client.driver.name}) joined the paddock.`,
        });
        sendJson(ws, { type: 'room_joined', room: serializeRoomDetail(room), clientId: client.id });
        broadcastRoomJson(room, { type: 'room_state', room: serializeRoomDetail(room) }, client.id);
        scheduleDirectoryBroadcast();
        break;
      }

      case 'leave_room': {
        removeClientFromCurrentRoom(client);
        sendJson(ws, { type: 'room_left', directory: getPublicDirectoryStats() });
        break;
      }

      case 'update_config': {
        const room = rooms.get(client.roomId);
        if (!room || room.hostId !== client.id || room.status !== 'lobby') return;
        const prevVis = room.config.visibility;
        room.config = sanitizeConfig(msg.config || {}, room.config);
        // Prevent bypassing the low-population public queue guard by creating private then flipping public!
        if (prevVis === 'private' && room.config.visibility === 'public') {
          const stats = getPublicDirectoryStats();
          if (!stats.canCreatePublic) {
            room.config.visibility = 'private';
            sendJson(ws, {
              type: 'error',
              code: 'JOIN_EXISTING_PUBLIC',
              message: stats.createPublicReason,
            });
          }
        }
        // Apply handling parity lock to all members if changed
        for (const p of room.players.values()) {
          if (room.config.handlingParity === 'simfun') p.driver.handling = 'simfun';
          else if (room.config.handlingParity === 'pro') p.driver.handling = 'pro';
          p.ready = false; // Require fresh ready-up after settings change
        }
        broadcastRoomJson(room, { type: 'room_state', room: serializeRoomDetail(room) });
        scheduleDirectoryBroadcast();
        break;
      }

      case 'update_driver': {
        client.driver = sanitizeDriver({ ...client.driver, ...(msg.driver || {}) }, client.verifiedUser);
        const room = rooms.get(client.roomId);
        if (room) {
          if (room.config.handlingParity === 'simfun') client.driver.handling = 'simfun';
          else if (room.config.handlingParity === 'pro') client.driver.handling = 'pro';
          broadcastRoomJson(room, { type: 'room_state', room: serializeRoomDetail(room) });
        }
        break;
      }

      case 'set_ready': {
        const room = rooms.get(client.roomId);
        if (!room || room.status !== 'lobby') return;
        client.ready = Boolean(msg.ready);
        if (msg.compound && ALLOWED_COMPOUNDS.has(msg.compound)) {
          client.driver.compound = msg.compound;
        }
        broadcastRoomJson(room, { type: 'room_state', room: serializeRoomDetail(room) });
        break;
      }

      case 'chat': {
        const room = rooms.get(client.roomId);
        if (!room) return;
        const text = cleanText(msg.text, 140, '');
        if (!text) return;
        const entry = {
          ts: Date.now(),
          system: false,
          code: client.driver.code,
          name: client.driver.name,
          text,
        };
        room.chat.push(entry);
        if (room.chat.length > 40) room.chat.shift();
        broadcastRoomJson(room, { type: 'chat_msg', entry });
        break;
      }

      case 'start_race': {
        const room = rooms.get(client.roomId);
        if (!room || room.hostId !== client.id || room.status !== 'lobby') return;
        if (room.config.qualifying) startQualifying(room);
        else startRoomRace(room);
        break;
      }

      case 'quali_ai': {
        // The AI cars do not drive a lap: the host works out their times from their pace, once
        const room = rooms.get(client.roomId);
        if (!room || room.status !== 'quali' || room.hostId !== client.id || room.quali.aiTimes) return;
        const times = Array.isArray(msg.times) ? msg.times.map(Number) : [];
        if (times.length !== AI_CARS || !times.every((v) => v > 38 && v < 600)) return;
        room.quali.aiTimes = times;
        break;
      }

      case 'quali_lap': {
        const room = rooms.get(client.roomId);
        if (!room || room.status !== 'quali' || client.qualiDone) return;
        const lapSec = Number(msg.lapSec);
        const elapsedSec = (Date.now() - room.quali.goEpochMs) / 1000;
        client.qualiSec = lapSec > 38 && lapSec < 600 && lapSec <= elapsedSec + 3 ? Number(lapSec.toFixed(3)) : null;
        client.qualiDone = true;
        checkQualifyingDone(room);
        break;
      }

      case 'pit_event': {
        const room = rooms.get(client.roomId);
        if (!room || room.status !== 'racing') return;
        const fromComp = ALLOWED_COMPOUNDS.has(msg.fromComp) ? msg.fromComp : 'soft';
        const toComp = ALLOWED_COMPOUNDS.has(msg.toComp) ? msg.toComp : 'hard';
        const duration = Math.max(1.5, Math.min(30, Number(msg.duration) || 2.4));
        client.pitStops = (client.pitStops || 0) + 1;
        client.driver.compound = toComp;
        if (!client.stints.includes(toComp)) client.stints.push(toComp);
        broadcastRoomJson(
          room,
          {
            type: 'pit_toast',
            slotId: client.slotId,
            code: client.driver.code,
            fromComp,
            toComp,
            duration: Number(duration.toFixed(1)),
          },
          client.id
        );
        break;
      }

      case 'car_hit': {
        const room = rooms.get(client.roomId);
        if (!room || room.status !== 'racing' || room.config.collisions === 'ghost') return;
        const targetSlot = Math.round(Number(msg.targetSlotId));
        if (!Number.isInteger(targetSlot) || targetSlot < 0 || targetSlot >= MAX_GRID_SIZE || targetSlot === client.slotId) {
          return;
        }
        const now = Date.now();
        const pairKey = `${client.slotId}:${targetSlot}`;
        const prevHitAt = room.hitCooldowns.get(pairKey) || 0;
        if (now - prevHitAt < CAR_HIT_PAIR_COOLDOWN_MS) return;

        // Proximity sanity validation prevents remote across-the-map punting exploits
        const srcRec = room.carStates.get(client.slotId);
        const dstRec = room.carStates.get(targetSlot);
        if (srcRec && dstRec) {
          const d2 = (srcRec.worldX - dstRec.worldX) ** 2 + (srcRec.worldZ - dstRec.worldZ) ** 2;
          if (d2 > 13 * 13) return;
        }

        const isRealistic = room.config.collisions === 'realistic';
        const maxDv = isRealistic ? 18.5 : 4.2;
        const maxYaw = isRealistic ? 4.8 : 1.8;
        const maxSep = isRealistic ? 0.48 : 0.24;

        let dvx = Number.isFinite(msg.dvx) ? Number(msg.dvx) : 0;
        let dvz = Number.isFinite(msg.dvz) ? Number(msg.dvz) : 0;
        const dvMag = Math.hypot(dvx, dvz);
        if (dvMag > maxDv && dvMag > 1e-4) {
          const sc = maxDv / dvMag;
          dvx *= sc;
          dvz *= sc;
        }
        let sepX = Number.isFinite(msg.sepX) ? Number(msg.sepX) : 0;
        let sepZ = Number.isFinite(msg.sepZ) ? Number(msg.sepZ) : 0;
        const sepMag = Math.hypot(sepX, sepZ);
        if (sepMag > maxSep && sepMag > 1e-4) {
          const sc = maxSep / sepMag;
          sepX *= sc;
          sepZ *= sc;
        }
        const dYawRate = Math.max(-maxYaw, Math.min(maxYaw, Number.isFinite(msg.dYawRate) ? Number(msg.dYawRate) : 0));
        const impactSpeed = Math.max(0, Math.min(45, Number.isFinite(msg.impactSpeed) ? Number(msg.impactSpeed) : dvMag));
        if (dvMag < 0.12 && Math.abs(dYawRate) < 0.05 && sepMag < 0.01) return;

        room.hitCooldowns.set(pairKey, now);

        // Deliver directly to target human player, OR to room host if target is an AI-fill bot!
        let recipient = null;
        for (const p of room.players.values()) {
          if (p.slotId === targetSlot) {
            recipient = p;
            break;
          }
        }
        const targetIsAI = !recipient;
        if (targetIsAI) {
          if (!room.config.aiFill || client.id === room.hostId) return;
          recipient = room.players.get(room.hostId);
        }
        if (recipient && recipient.id !== client.id) {
          sendJson(recipient.ws, {
            type: 'car_hit',
            fromSlotId: client.slotId,
            targetSlotId: targetSlot,
            targetIsAI,
            mode: room.config.collisions,
            dvx: Number(dvx.toFixed(3)),
            dvz: Number(dvz.toFixed(3)),
            dYawRate: Number(dYawRate.toFixed(3)),
            sepX: Number(sepX.toFixed(3)),
            sepZ: Number(sepZ.toFixed(3)),
            impactSpeed: Number(impactSpeed.toFixed(2)),
            cpX: Number.isFinite(msg.cpX) ? Number(msg.cpX) : null,
            cpZ: Number.isFinite(msg.cpZ) ? Number(msg.cpZ) : null,
            closing: Number.isFinite(msg.closing) ? Math.max(0, Math.min(90, Number(msg.closing))) : impactSpeed,
            kind: CAR_PARTS.includes(msg.kind) ? msg.kind : 'body',
            against: CAR_PARTS.includes(msg.against) ? msg.against : 'body',
          });
        }
        break;
      }

      case 'car_damage': {
        // Everyone reports the car they drive; the host also reports the AI cars
        const room = rooms.get(client.roomId);
        if (!room || room.status !== 'racing' || room.config.damage === 'off') return;
        const slotId = Number(msg.slotId);
        if (!Number.isInteger(slotId) || slotId < 0 || slotId >= MAX_GRID_SIZE) return;
        if (slotId !== client.slotId) {
          const human = [...room.players.values()].some((p) => p.slotId === slotId);
          if (human || !room.config.aiFill || client.id !== room.hostId) return;
        }
        if (!Array.isArray(msg.parts) || msg.parts.length !== DAMAGE_PART_COUNT) return;
        const parts = msg.parts.map((v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0))));
        broadcastRoomJson(room, { type: 'car_damage', slotId, parts }, client.id);
        break;
      }

      case 'penalty': {
        // Each player's game judges its own driver; here it is counted, and everybody else is told
        const room = rooms.get(client.roomId);
        if (!room || room.status !== 'racing' || client.finished || room.config.penalties === 'off') return;
        const sec = Number(msg.sec);
        if (sec !== 5 && sec !== 10) return;
        client.penaltySec = Math.min(300, (client.penaltySec || 0) + sec);
        const withSlotId = Number.isInteger(msg.withSlotId) && msg.withSlotId >= 0 && msg.withSlotId < MAX_GRID_SIZE ? msg.withSlotId : null;
        broadcastRoomJson(room, {
          type: 'penalty',
          slotId: client.slotId,
          code: client.driver.code,
          sec,
          totalSec: client.penaltySec,
          reason: msg.reason === 'collision' ? 'collision' : 'limits',
          withSlotId,
        }, client.id);
        break;
      }

      case 'race_finish': {
        const room = rooms.get(client.roomId);
        if (!room || (room.status !== 'racing' && room.status !== 'finished')) return;
        if (client.finished) return;
        const now = Date.now();
        const serverElapsedSec = room.raceMeta ? Math.max(1, (now - room.raceMeta.lightsOutEpochMs) / 1000) : 60;
        const clientTime = Number(msg.finishTimeSec);
        // Trust client timing within ±2.5s of server race clock to keep millisecond photo-finishes fair
        client.finishTimeSec =
          Number.isFinite(clientTime) && Math.abs(clientTime - serverElapsedSec) <= 2.5
            ? clientTime
            : serverElapsedSec;
        const bestLap = Number(msg.bestLapSec);
        client.bestLapSec = Number.isFinite(bestLap) && bestLap >= 25 && bestLap < 600 ? bestLap : null;
        let pen = Math.max(0, Math.min(300, Math.round(Number(msg.penaltySec) || 0)), client.penaltySec || 0);
        if (room.config.laps >= 18) {
          const uniq = new Set(client.stints).size;
          if ((client.pitStops || 0) < 1 || uniq < 2) {
            pen = Math.max(pen, 30);
          }
        }
        client.penaltySec = pen;
        client.finished = true;

        room.results = buildOfficialResults(room);
        const allFinished = Array.from(room.players.values()).every((p) => p.finished);
        if (allFinished) {
          finalizeRoomAndScheduleLobby(room);
        } else {
          // Arm checkered-flag grace timer so an AFK / way-behind driver never stalls the lobby forever
          if (!room.finishGraceTimer) {
            room.finishGraceTimer = setTimeout(() => {
              room.finishGraceTimer = null;
              if (rooms.has(room.id) && room.status === 'racing') {
                finalizeRoomAndScheduleLobby(room);
              }
            }, FIRST_FINISHER_GRACE_MS);
          }
          broadcastRoomJson(room, {
            type: 'race_results_update',
            allFinished: false,
            results: room.results,
          });
        }
        break;
      }

      case 'return_to_lobby': {
        const room = rooms.get(client.roomId);
        if (!room || room.status === 'lobby') return;
        if (room.hostId !== client.id && room.status !== 'finished') return;
        returnRoomToLobby(room);
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => {
    removeClientFromCurrentRoom(client);
    clients.delete(client.id);
    scheduleDirectoryBroadcast();
  });

  ws.on('error', () => {
    removeClientFromCurrentRoom(client);
    clients.delete(client.id);
  });
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[F1-MP] Google Cloud Run WebSocket server listening on :${PORT} | project=${FIREBASE_PROJECT_ID} | extraPublicThreshold=${MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY} | ${SNAPSHOT_HZ}Hz binary`
  );
});
