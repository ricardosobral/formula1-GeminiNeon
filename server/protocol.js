/**
 * Shared 48-byte v2 binary telemetry codec for Formula 1 GeminiNeon Multiplayer.
 * Carries full 6-DOF pose (worldX, worldY, worldZ, yaw, pitch, roll), signed world
 * velocity (vx, vz), monotonic sender timestamp (simTimeMs), and track spline (s, lat, raceDist)
 * for smooth Cubic Hermite interpolation & zero-duplicate immediate relay.
 * 10 cars @ 30 Hz = (10 + 9 * 48) * 30 = 13.3 KB/s (~106 kbps); 2 humans = ~14 kbps!
 */

export const PROTOCOL_VERSION = 2;
export const MSG_CAR_STATE_BATCH = 0x11; // Client -> Server (v2)
export const MSG_WORLD_SNAPSHOT = 0x12;  // Server -> Clients (v2)
export const CAR_RECORD_BYTES = 48;
export const CLIENT_HEADER_BYTES = 4;
export const SERVER_HEADER_BYTES = 10;

export const FLAG_DRS = 1 << 0;
export const FLAG_ERS = 1 << 1;
export const FLAG_BRAKING = 1 << 2;
export const FLAG_FLICK_SPIN = 1 << 3;
export const FLAG_IN_PIT = 1 << 4;
export const FLAG_FINISHED = 1 << 5;
export const FLAG_HAZARD_GHOST = 1 << 6; // wrong-way / stopped / spun / high-ping auto-ghost
export const FLAG_IS_AI = 1 << 7;

export const COMPOUNDS = ['soft', 'medium', 'hard'];
export const PIT_PHASES = ['none', 'entry', 'service', 'exit'];

const COMPOUND_TO_IDX = { soft: 0, medium: 1, hard: 2 };
const PIT_PHASE_TO_IDX = { none: 0, entry: 1, service: 2, exit: 3 };

// Reusable scratch encode buffers (server ws.send copies/frames synchronously per frame)
const MAX_BATCH_CARS = 20;
const _clientScratch = new Uint8Array(CLIENT_HEADER_BYTES + MAX_BATCH_CARS * CAR_RECORD_BYTES);
const _clientScratchDv = new DataView(_clientScratch.buffer);
const _serverScratch = new Uint8Array(SERVER_HEADER_BYTES + MAX_BATCH_CARS * CAR_RECORD_BYTES);
const _serverScratchDv = new DataView(_serverScratch.buffer);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a) {
  let r = Number.isFinite(a) ? a : 0;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function writeCarRecord(dv, off, c) {
  dv.setUint8(off + 0, clamp(Math.round(c.slotId || 0), 0, 19));

  let flags = 0;
  if (c.drsActive) flags |= FLAG_DRS;
  if (c.ersActive) flags |= FLAG_ERS;
  if (c.braking) flags |= FLAG_BRAKING;
  if (c.flickSpinActive) flags |= FLAG_FLICK_SPIN;
  if (c.inPit) flags |= FLAG_IN_PIT;
  if (c.finished) flags |= FLAG_FINISHED;
  if (c.hazardGhost) flags |= FLAG_HAZARD_GHOST;
  if (c.isAI) flags |= FLAG_IS_AI;
  dv.setUint8(off + 1, flags);

  const gearNib = clamp(Math.round((c.gear ?? 1) + 1), 0, 15);
  const compIdx = COMPOUND_TO_IDX[c.compound] ?? 0;
  const pitIdx = PIT_PHASE_TO_IDX[c.pitPhase] ?? 0;
  dv.setUint8(off + 2, (gearNib << 4) | (pitIdx << 2) | compIdx);

  const rpmNorm = clamp(((c.rpm ?? 4200) - 3500) / 11500, 0, 1);
  dv.setUint8(off + 3, Math.round(rpmNorm * 255));

  dv.setFloat32(off + 4, Number.isFinite(c.s) ? c.s : 0, true);
  dv.setInt16(off + 8, clamp(Math.round((c.lat || 0) * 256), -32767, 32767), true);
  dv.setUint16(off + 10, clamp(Math.round(Math.max(0, c.speed || 0) * 256), 0, 65535), true);
  dv.setInt16(off + 12, clamp(Math.round((wrapAngle(c.yaw) / Math.PI) * 32767), -32767, 32767), true);
  dv.setInt16(off + 14, clamp(Math.round((c.yawRate || 0) * 2048), -32767, 32767), true);
  dv.setInt8(off + 16, clamp(Math.round((c.steerAngle || 0) * 127), -127, 127));
  dv.setUint8(off + 17, clamp(Math.round((c.tireWear || 0) * 255), 0, 255));
  dv.setUint8(off + 18, clamp(Math.round(((c.brakeTemp ?? 180) - 100) / 1100 * 255), 0, 255));
  dv.setUint8(off + 19, clamp(Math.round((c.pitTimer || 0) * 40), 0, 255));
  dv.setFloat32(off + 20, Number.isFinite(c.raceDist) ? c.raceDist : 0, true);
  dv.setFloat32(off + 24, Number.isFinite(c.worldX) ? c.worldX : 0, true);
  dv.setFloat32(off + 28, Number.isFinite(c.worldY) ? c.worldY : 0, true);
  dv.setFloat32(off + 32, Number.isFinite(c.worldZ) ? c.worldZ : 0, true);
  dv.setInt16(off + 36, clamp(Math.round((c.vx || 0) * 128), -32767, 32767), true);
  dv.setInt16(off + 38, clamp(Math.round((c.vz || 0) * 128), -32767, 32767), true);
  dv.setUint32(off + 40, (Math.round(c.simTimeMs || 0) >>> 0), true);
  dv.setInt16(off + 44, clamp(Math.round((wrapAngle(c.spinAngle) / Math.PI) * 32767), -32767, 32767), true);
  dv.setInt8(off + 46, clamp(Math.round((c.pitch || 0) * 127), -127, 127));
  dv.setInt8(off + 47, clamp(Math.round((c.roll || 0) * 127), -127, 127));
}

export function readCarRecord(dv, off) {
  const slotId = dv.getUint8(off + 0);
  const flags = dv.getUint8(off + 1);
  const gc = dv.getUint8(off + 2);
  const gear = (gc >> 4) - 1;
  const pitPhase = PIT_PHASES[(gc >> 2) & 0x03] || 'none';
  const compound = COMPOUNDS[gc & 0x03] || 'soft';
  const rpm = 3500 + (dv.getUint8(off + 3) / 255) * 11500;
  const s = dv.getFloat32(off + 4, true);
  const lat = dv.getInt16(off + 8, true) / 256;
  const speed = dv.getUint16(off + 10, true) / 256;
  const yaw = (dv.getInt16(off + 12, true) / 32767) * Math.PI;
  const yawRate = dv.getInt16(off + 14, true) / 2048;
  const steerAngle = dv.getInt8(off + 16) / 127;
  const tireWear = dv.getUint8(off + 17) / 255;
  const brakeTemp = 100 + (dv.getUint8(off + 18) / 255) * 1100;
  const pitTimer = dv.getUint8(off + 19) / 40;
  const raceDist = dv.getFloat32(off + 20, true);
  const worldX = dv.getFloat32(off + 24, true);
  const worldY = dv.getFloat32(off + 28, true);
  const worldZ = dv.getFloat32(off + 32, true);
  const vx = dv.getInt16(off + 36, true) / 128;
  const vz = dv.getInt16(off + 38, true) / 128;
  const simTimeMs = dv.getUint32(off + 40, true);
  const spinAngle = (dv.getInt16(off + 44, true) / 32767) * Math.PI;
  const pitch = dv.getInt8(off + 46) / 127;
  const roll = dv.getInt8(off + 47) / 127;
  return {
    slotId,
    drsActive: Boolean(flags & FLAG_DRS),
    ersActive: Boolean(flags & FLAG_ERS),
    braking: Boolean(flags & FLAG_BRAKING),
    flickSpinActive: Boolean(flags & FLAG_FLICK_SPIN),
    inPit: Boolean(flags & FLAG_IN_PIT),
    finished: Boolean(flags & FLAG_FINISHED),
    hazardGhost: Boolean(flags & FLAG_HAZARD_GHOST),
    isAI: Boolean(flags & FLAG_IS_AI),
    gear,
    pitPhase,
    compound,
    rpm,
    s,
    lat,
    speed,
    yaw,
    yawRate,
    steerAngle,
    tireWear,
    brakeTemp,
    pitTimer,
    raceDist,
    worldX,
    worldY,
    worldZ,
    vx,
    vz,
    simTimeMs,
    spinAngle,
    pitch,
    roll,
  };
}

export function encodeClientBatch(cars, seq = 0, reuseScratch = false) {
  const count = Math.min(MAX_BATCH_CARS, cars.length);
  const byteLen = CLIENT_HEADER_BYTES + count * CAR_RECORD_BYTES;
  if (reuseScratch) {
    _clientScratchDv.setUint8(0, MSG_CAR_STATE_BATCH);
    _clientScratchDv.setUint8(1, count);
    _clientScratchDv.setUint16(2, seq & 0xffff, true);
    for (let i = 0; i < count; i++) {
      writeCarRecord(_clientScratchDv, CLIENT_HEADER_BYTES + i * CAR_RECORD_BYTES, cars[i]);
    }
    return _clientScratch.subarray(0, byteLen);
  }
  const buf = new ArrayBuffer(byteLen);
  const dv = new DataView(buf);
  dv.setUint8(0, MSG_CAR_STATE_BATCH);
  dv.setUint8(1, count);
  dv.setUint16(2, seq & 0xffff, true);
  for (let i = 0; i < count; i++) {
    writeCarRecord(dv, CLIENT_HEADER_BYTES + i * CAR_RECORD_BYTES, cars[i]);
  }
  return buf;
}

export function decodeClientBatch(arrayBuffer, byteOffset = 0, byteLength = arrayBuffer.byteLength) {
  if (byteLength < CLIENT_HEADER_BYTES) return null;
  const dv = new DataView(arrayBuffer, byteOffset, byteLength);
  if (dv.getUint8(0) !== MSG_CAR_STATE_BATCH) return null;
  const count = dv.getUint8(1);
  if (byteLength !== CLIENT_HEADER_BYTES + count * CAR_RECORD_BYTES) return null;
  const seq = dv.getUint16(2, true);
  const cars = new Array(count);
  for (let i = 0; i < count; i++) {
    cars[i] = readCarRecord(dv, CLIENT_HEADER_BYTES + i * CAR_RECORD_BYTES);
  }
  return { seq, cars };
}

export function encodeWorldSnapshot(cars, serverSeq = 0, raceClockMs = 0, roomFlags = 0, reuseScratch = false) {
  const count = Math.min(MAX_BATCH_CARS, cars.length);
  const byteLen = SERVER_HEADER_BYTES + count * CAR_RECORD_BYTES;
  if (reuseScratch) {
    _serverScratchDv.setUint8(0, MSG_WORLD_SNAPSHOT);
    _serverScratchDv.setUint8(1, count);
    _serverScratchDv.setUint16(2, serverSeq & 0xffff, true);
    _serverScratchDv.setUint32(4, Math.max(0, Math.round(raceClockMs)) >>> 0, true);
    _serverScratchDv.setUint16(8, roomFlags & 0xffff, true);
    for (let i = 0; i < count; i++) {
      writeCarRecord(_serverScratchDv, SERVER_HEADER_BYTES + i * CAR_RECORD_BYTES, cars[i]);
    }
    return _serverScratch.subarray(0, byteLen);
  }
  const buf = new ArrayBuffer(byteLen);
  const dv = new DataView(buf);
  dv.setUint8(0, MSG_WORLD_SNAPSHOT);
  dv.setUint8(1, count);
  dv.setUint16(2, serverSeq & 0xffff, true);
  dv.setUint32(4, Math.max(0, Math.round(raceClockMs)) >>> 0, true);
  dv.setUint16(8, roomFlags & 0xffff, true);
  for (let i = 0; i < count; i++) {
    writeCarRecord(dv, SERVER_HEADER_BYTES + i * CAR_RECORD_BYTES, cars[i]);
  }
  return buf;
}

export function decodeWorldSnapshot(arrayBuffer, byteOffset = 0, byteLength = arrayBuffer.byteLength) {
  if (byteLength < SERVER_HEADER_BYTES) return null;
  const dv = new DataView(arrayBuffer, byteOffset, byteLength);
  if (dv.getUint8(0) !== MSG_WORLD_SNAPSHOT) return null;
  const count = dv.getUint8(1);
  if (byteLength !== SERVER_HEADER_BYTES + count * CAR_RECORD_BYTES) return null;
  const serverSeq = dv.getUint16(2, true);
  const raceClockMs = dv.getUint32(4, true);
  const roomFlags = dv.getUint16(8, true);
  const cars = new Array(count);
  for (let i = 0; i < count; i++) {
    cars[i] = readCarRecord(dv, SERVER_HEADER_BYTES + i * CAR_RECORD_BYTES);
  }
  return { serverSeq, raceClockMs, roomFlags, cars };
}
