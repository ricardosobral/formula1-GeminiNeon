import { resetWetDriver, stepWetDriver } from './wetRacecraft.js';
import { rainAmount, recommendedTyre, waterAt, wetRubber } from '../track/rain.js';
import { CarDamage } from './damage.js';
import { F1CarModel } from './carModel.js';
import { wrapS, SOFT_GROUND } from '../track/trackSpline.js';
import { isInMonzaOpenChicane } from '../track/monzaChicane.js';
import {
  PIT_LIMIT_MPS,
  MANDATORY_PIT_MIN_LAPS,
  resolvePitConfig,
  isInPitWallSpan,
  getPitWallOffset,
  getPitEntryTarget,
  getPitExitTarget,
} from '../track/pitLanePath.js';

// Authentic Pirelli compound pace & wear calibration for AI rivals (matches player 36L/18L strategy!)
const AI_COMPOUND_PACE = {
  soft:   1.0075, // ~-0.55 s/lap faster than Medium, ~-1.08 s/lap faster than Hard
  medium: 1.0000,
  hard:   0.9922,
};
const AI_COMPOUND_CLIFF_LAPS = {
  soft:   11.6, // ~11.6 laps to 65% Pirelli cliff (scaled by active track length!)
  medium: 18.8, // ~18.8 laps to 65% Pirelli cliff
  hard:   26.2, // ~26.2 laps to 65% Pirelli cliff
};

// Varied authentic 1-stop 2-compound strategies across the 9 AI cars (undercutters, overcutters & late chargers!)
const AI_STRATEGIES_36L = [
  { start: 'soft',   next: 'hard',   pitLap: 11, dur: 2.35 }, // VER — aggressive Soft->Hard undercut
  { start: 'soft',   next: 'hard',   pitLap: 12, dur: 2.45 }, // LEC — Soft->Hard optimal
  { start: 'medium', next: 'hard',   pitLap: 17, dur: 2.50 }, // NOR — safe Medium->Hard
  { start: 'medium', next: 'hard',   pitLap: 18, dur: 2.55 }, // LAW — Medium->Hard overcut
  { start: 'hard',   next: 'soft',   pitLap: 25, dur: 2.65 }, // ALO — alternate Hard->Soft late charge
  { start: 'hard',   next: 'medium', pitLap: 22, dur: 2.75 }, // GAS — long first stint Hard->Med
  { start: 'hard',   next: 'soft',   pitLap: 26, dur: 2.80 }, // ALB — late Soft sprint
  { start: 'soft',   next: 'hard',   pitLap: 10, dur: 2.90 }, // MAG — early undercut Soft->Hard
  { start: 'medium', next: 'hard',   pitLap: 16, dur: 2.60 }, // BOR — balanced Medium->Hard
];
const AI_STRATEGIES_18L = [
  { start: 'soft',   next: 'medium', pitLap: 8,  dur: 2.35 }, // VER
  { start: 'soft',   next: 'medium', pitLap: 9,  dur: 2.45 }, // LEC
  { start: 'medium', next: 'soft',   pitLap: 10, dur: 2.50 }, // NOR
  { start: 'medium', next: 'soft',   pitLap: 11, dur: 2.55 }, // LAW
  { start: 'soft',   next: 'hard',   pitLap: 8,  dur: 2.65 }, // ALO
  { start: 'medium', next: 'hard',   pitLap: 9,  dur: 2.75 }, // GAS
  { start: 'hard',   next: 'soft',   pitLap: 12, dur: 2.80 }, // ALB
  { start: 'soft',   next: 'medium', pitLap: 7,  dur: 2.90 }, // MAG
  { start: 'medium', next: 'soft',   pitLap: 10, dur: 2.60 }, // BOR
];

function aiWearSpeedMult(wear) {
  const w = Math.max(0, Math.min(1, wear || 0));
  if (w < 0.65) return 1.0 - w * 0.015;
  return 0.99025 - (w - 0.65) * 0.075;
}

// Exact shared Interlagos physical envelope matching player's F1Physics car
const AI_MASS = 798;              // kg
const AI_TURN_RADIUS = 7.5;       // m, tightest circle on full lock
const AI_G = 9.81;                // m/s²
const AI_RHO = 1.13;              // kg/m³ (São Paulo 780 m altitude)
const AI_CLA = 4.35 * 1.42;       // 6.177 m² ground-effect downforce area
const AI_CDA = 0.88 * 1.42;       // 1.2496 m² base drag area
const AI_CDA_DRS = 0.62 * 1.42;   // 0.8804 m² DRS-open drag area
const AI_CRR = 0.014;             // rolling resistance coefficient
const AI_BASE_MU = 1.98;          // C4 Medium baseline lateral grip

// Per-difficulty physical tuning: true equal-machinery parity with player's ~515-536 kW rear-wheel ICE curve
// (plus Kamm combined-slip corner-exit friction circle!), separating pace via corner commitment, braking margin,
// and standing-start execution (reaction delay, clutch bite, slick launch traction & race-start MGU-K surge)!
export const AI_DIFFICULTY = {
  rookie: {
    name: 'Rookie', label: 'Rookie (~1:22)', desc: 'Accessible GP pace',
    mult: 1.0, wetSkill: 0.12, muScale: 0.68, brakeScale: 0.94, powerW: 495000, vCap: 90.0, ersUse: 0.55,
    launchDelayMin: 0.16, launchDelaySpread: 0.18, launchSpoolStart: 0.58, launchSpoolTime: 0.46,
    launchTractionG: 1.15, launchErsW: 98000, launchSpreadMin: 0.94, launchSpreadGain: 1.00,
  },
  club: {
    name: 'Club', label: 'Club (~1:15)', desc: 'Real F1 race pace',
    mult: 1.0, wetSkill: 0.43, muScale: 0.86, brakeScale: 1.00, powerW: 518000, vCap: 92.5, ersUse: 0.75,
    launchDelayMin: 0.10, launchDelaySpread: 0.12, launchSpoolStart: 0.68, launchSpoolTime: 0.36,
    launchTractionG: 1.24, launchErsW: 145000, launchSpreadMin: 0.96, launchSpreadGain: 0.78,
  },
  pro: {
    name: 'Pro', label: 'Pro (~1:11)', desc: 'Front-row qualifying pace',
    mult: 1.0, wetSkill: 0.74, muScale: 1.00, brakeScale: 1.02, powerW: 538000, vCap: 94.5, ersUse: 0.90,
    launchDelayMin: 0.05, launchDelaySpread: 0.08, launchSpoolStart: 0.78, launchSpoolTime: 0.26,
    launchTractionG: 1.32, launchErsW: 190000, launchSpreadMin: 0.98, launchSpreadGain: 0.52,
  },
  legend: {
    name: 'Legend', label: 'Legend (~1:07)', desc: 'Elite Q3 pole & full ERS attack',
    mult: 1.0, wetSkill: 1.00, muScale: 1.16, brakeScale: 1.10, powerW: 592000, vCap: 98.5, ersUse: 1.00,
    launchDelayMin: 0.02, launchDelaySpread: 0.05, launchSpoolStart: 0.85, launchSpoolTime: 0.19,
    launchTractionG: 1.40, launchErsW: 240000, launchSpreadMin: 0.99, launchSpreadGain: 0.36,
  },
};

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Realistic physics-constrained AI F1 rivals following the minimum-curvature racing line */
export class AIRivalManager {
  constructor(scene, track, carbonMap, extraOpts = {}) {
    this.track = track;
    this.scene = scene;
    this.visible = true;
    this.rain = 0;
    this.rainCompound = null;
    this.difficulty = 'club'; // balanced competitive default (~1:16-1:19 Interlagos laps!)

    // 9 diverse F1 rival cars (10-car field with player!) with broadcast 3-letter codes & team names
    const specs = [
      { code: 'VER', team: 'Cobalt Racing',   livery: 'cobalt',   s: 36,   relPace: 1.025, compound: 'soft',   dotColor: '#3b82f6' },
      { code: 'LEC', team: 'Scuderia Rosso',  livery: 'crimson',  s: 88,   relPace: 1.015, compound: 'soft',   dotColor: '#ef4444' },
      { code: 'NOR', team: 'Papaya GP',       livery: 'papaya',   s: 155,  relPace: 1.005, compound: 'medium', dotColor: '#ff7700' },
      { code: 'LAW', team: 'Faenza Bulls',    livery: 'bulls',    s: 520,  relPace: 0.998, compound: 'medium', dotColor: '#60a5fa' },
      { code: 'ALO', team: 'Aston Verde',     livery: 'aston',    s: 1080, relPace: 0.988, compound: 'medium', dotColor: '#14b8a6' },
      { code: 'GAS', team: 'Alpine Bleu',     livery: 'alpine',   s: 1690, relPace: 0.978, compound: 'hard',   dotColor: '#f472b6' },
      { code: 'ALB', team: 'Grove Racing',    livery: 'williams', s: 2310, relPace: 0.968, compound: 'hard',   dotColor: '#38bdf8' },
      { code: 'MAG', team: 'Apex Haas',       livery: 'haas',     s: 3040, relPace: 0.956, compound: 'soft',   dotColor: '#f8fafc' },
      { code: 'BOR', team: 'Titan Lava',      livery: 'sauber',   s: 3880, relPace: 0.945, compound: 'medium', dotColor: '#f43f5e' },
    ];
    this.defaultSpecs = specs;

    // Precompute racing-line curvature & per-difficulty physics-matched speed profiles
    // so every difficulty preserves authentic F1 braking boards & straight-line aero/power behavior!
    this.lineCurv = this._computeRacingLineCurvature();
    this._rebuildSpeedTables();

    const initPitCfg = resolvePitConfig(track);
    const initBoxes = initPitCfg.aiBoxS || [4184, 4202, 4220, 4238, 4282, 4300, 14, 34, 54];
    this.cars = specs.map((sp, idx) => {
      const model = new F1CarModel(carbonMap, { livery: sp.livery, isAI: true, ...extraOpts });
      model.setCompound(sp.compound);
      scene.add(model.root);
      const startS = wrapS((sp.s / 4306.03) * track.totalLength, track.totalLength);
      const startIdx = Math.floor((startS / track.totalLength) * track.count) % track.count;
      return {
        model,
        code: sp.code,
        team: sp.team,
        compound: sp.compound,
        s: startS,
        speed: this.speedTable[startIdx] * sp.relPace,
        relPace: sp.relPace,
        dotColor: sp.dotColor,
        avoidOffset: 0,
        avoidVel: 0,
        // Staggered garage bay & pit-stop strategy telemetry
        pitBoxS: initBoxes[idx % initBoxes.length],
        pitPhase: 'none', // 'none' | 'entry' | 'service' | 'exit'
        inPit: false,
        pitLat: 0,
        pitServiceTimer: 0,
        pitServiceDur: 2.55,
        pitStops: 0,
        tireWear: 0,
        usedCompounds: [sp.compound],
        plannedPitLap: null,
        plannedNextCompound: null,
        // Rigid-body contact spin, drive-out & F1 180° burnout flick-spin recovery state
        spinAngle: 0,
        spinVel: 0,
        latKnockVel: 0,
        contactThrottleHold: 0,
        recoveryPhase: 'none', // 'none' | 'skid' | 'pause' | 'turn' | 'rollout'
        recoveryTimer: 0,
        flickSpinActive: false,
        hadContactSinceLaunch: false,
        lastPassDir: 0,
        stuckTimer: 0,
        drsOpen: false,
        pathYaw: null,
        yaw: null,
        pitch: 0,
        roll: 0,
        spin: 0,
        rearSpin: 0,
        steerVisual: 0,
        worldX: 0,
        worldY: 0,
        worldZ: 0,
        // Standing-start Grand Prix race telemetry
        gridSlot: 0,
        gridLat: 0,
        gridHold: false,
        launchDelay: 0,
        launchElapsed: 99,
        startRaceDist: -999,
        raceDist: sp.s,
        finished: false,
        finishTime: 0,
        bestLap: 0,
        damage: new CarDamage(),
        repairTime: 0,
      };
    });
    this.onWallHit = null; // (car, speed, ahead, right): a rival was knocked into a barrier
    this.raceTargetDist = Infinity;
    this.raceClock = 0;
    this.raceTotalLaps = 5;
    this.onPitEvent = null;
  }

  /** Static session weather. Never change a network driver's chosen tyres. */
  setWeather(key) {
    const amount = rainAmount(key);
    if (amount === this.rain) return;
    this.rain = amount;
    this.rainCompound = recommendedTyre(key);
    this._rebuildSpeedTables();
    this.cars.forEach((c, i) => {
      if (c.netControlled || c.isRemote) return;
      resetWetDriver(c, i);
      this._fitStartingTyres(c, i);
    });
  }

  _fitStartingTyres(c, i) {
    const strategy = this.raceTotalLaps >= 28 ? AI_STRATEGIES_36L : AI_STRATEGIES_18L;
    const scheduled = Number.isFinite(this.raceTargetDist) && this.raceTotalLaps >= MANDATORY_PIT_MIN_LAPS;
    const stint = scheduled ? strategy[i % strategy.length] : null;
    c.compound = this.rainCompound || stint?.start || this.defaultSpecs[i]?.compound || 'medium';
    c.model.setCompound(c.compound);
    c.usedCompounds = [c.compound];
    c.plannedNextCompound = stint ? this.rainCompound || stint.next : null;
    return stint;
  }

  _rebuildSpeedTables() {
    this.speedTables = {};
    for (const key of Object.keys(AI_DIFFICULTY)) {
      this.speedTables[key] = this._computeRealisticSpeedProfile(AI_DIFFICULTY[key]);
    }
    this.speedTable = this.speedTables[this.difficulty] || this.speedTables.club;
  }

  /** Arrange all 9 AI cars into authentic staggered F1 starting grid boxes around the player's grid slot (0=P1 .. 9=P10) */
  /** `order` (after qualifying): for each grid box, which of our cars stands there. */
  setupStandingGrid(playerSlot = 4, totalLaps = 5, order = null) {
    const total = this.track.totalLength;
    const clampedPlayer = Math.max(0, Math.min(9, Math.round(playerSlot)));
    this.raceTotalLaps = totalLaps;
    this.raceTargetDist = totalLaps * total;
    this.raceClock = 0;
    this.setVisible(true);

    const refLaps = totalLaps >= 28 ? 36 : 18;

    let aiIdx = 0;
    for (let slot = 0; slot < 10 && aiIdx < this.cars.length; slot++) {
      if (slot === clampedPlayer) continue;
      const carIdx = order ? order[slot] : aiIdx;
      const c = this.cars[carIdx];
      resetWetDriver(c, carIdx);
      aiIdx++;
      const backDist = 14 + slot * 8.0; // exact match with painted staggered white grid boxes!
      const gs = wrapS(total - backDist, total);
      const sp = this.track.sampleSmoothAtS(gs);
      const gridLat = slot % 2 === 0 ? -2.2 : 2.2;

      // Retain the scheduled stop in rain, fitting a fresh set of the same tread.
      c.pitPhase = 'none';
      c.inPit = false;
      c.pitLat = 0;
      c.pitServiceTimer = 0;
      c.pitStops = 0;
      c.tireWear = 0;
      const st = this._fitStartingTyres(c, carIdx);
      if (st) {
        c.pitServiceDur = st.dur;
        const scaledLap = Math.round(st.pitLap * (totalLaps / refLaps));
        c.plannedPitLap = Math.max(2, Math.min(totalLaps - 2, scaledLap));
      } else {
        c.plannedPitLap = null;
        c.pitServiceDur = 2.55;
      }

      c.gridSlot = slot;
      c.gridLat = gridLat; c.latNow = gridLat;
      c.s = gs;
      c.speed = 0;
      c.gridHold = true;
      // Difficulty-scaled natural human reaction-time spread off the lights!
      const diffCfg = AI_DIFFICULTY[this.difficulty] || AI_DIFFICULTY.club;
      c.launchReactionSeed = ((slot * 37 + aiIdx * 13) % 10) / 9;
      c.launchDelay = diffCfg.launchDelayMin + c.launchReactionSeed * diffCfg.launchDelaySpread;
      c.launchElapsed = 0;
      c.startRaceDist = -backDist;
      c.raceDist = -backDist;
      c.finished = false;
      c.finishTime = 0;
      c.avoidOffset = gridLat - sp.racingLine;
      c.avoidVel = 0;
      c.spinAngle = 0;
      c.spinVel = 0;
      c.latKnockVel = 0;
      c.contactThrottleHold = 0;
      c.recoveryPhase = 'none';
      c.recoveryTimer = 0;
      c.flickSpinActive = false;
      c.hadContactSinceLaunch = false;
      c.lastPassDir = 0;
      c.stuckTimer = 0;
      c.drsOpen = false;
      c.ersEnergy = 1;
      c.ersActive = false;
      c.overtakeActive = false;
      c.ersBonusV = 0;
      c.overtakeLatch = 0;
      c.rearSpin = c.spin;
      c._prevSkid = null;
      c.steerVisual = 0;

      const x = sp.x + sp.rx * gridLat;
      const y = sp.y + sp.ry * gridLat;
      const z = sp.z + sp.rz * gridLat;
      c.worldX = x;
      c.worldY = y;
      c.worldZ = z;
      c.pathYaw = Math.atan2(sp.fx, sp.fz);
      c.yaw = c.pathYaw;
      c.pitch = -Math.asin(sp.fy);
      c.roll = -sp.bank;
      c.model.root.position.set(x, y, z);
      c.model.root.rotation.order = 'YXZ';
      c.model.root.rotation.y = c.yaw;
      c.model.root.rotation.x = c.pitch;
      c.model.root.rotation.z = c.roll;
      if (c.model.drsFlap) c.model.drsFlap.rotation.x = 0;
      c.model.setFrontFlaps(false);
      if (c.model.sidewallBlurMat) {
        c.model.sidewallBlurMat.opacity = 0;
        c.model.sidewallMat.opacity = 1;
      }
      c.brakeTemp = 180;
      for (let w = 0; w < 4; w++) {
        if (w < 2) c.model.steerWheel(w, 0);
        c.model.brakeDiscMats[w].emissiveIntensity = 0;
      }
      c.model.rainLightMat.emissiveIntensity = 1.4;
    }
  }

  /** Rebuild racing-line curvature, speed profiles & staggered pit stalls when switching circuits! */
  setTrack(newTrack) {
    this.track = newTrack;
    this.lineCurv = this._computeRacingLineCurvature();
    this._rebuildSpeedTables();
    const pitCfg = resolvePitConfig(newTrack);
    const boxes = pitCfg.aiBoxS || [0];
    this.cars.forEach((c, idx) => {
      c.pitBoxS = boxes[idx % boxes.length];
    });
    this.setupRollingPack();
  }

  /** How far across rivals may go. A car that is out of control or finding its way back may use the run-off as well. */
  _getTrackWallBounds(sp, s, car = null) {
    const total = this.track.totalLength;
    const pitCfg = resolvePitConfig(this.track);
    const pitSide = pitCfg.side ?? -1;
    const streetPad = this.track.theme?.streetBarrierPad || 0;
    const astray = car && car.recoveryPhase && car.recoveryPhase !== 'none';
    const outerPad = streetPad > 0 ? Math.max(0.55, streetPad - 1.05) : astray ? 6.8 : 2.8;
    let leftWall = -(sp.hw + outerPad);
    let rightWall = sp.hw + outerPad;

    // Smoothly taper into and out of the concrete pit divider wall over 24 m so an
    // off-track car sliding across wallStartS or exitWallEndS glides instead of jumping.
    const taperLen = 24.0;
    let pitWeight = 0;
    if (isInPitWallSpan(s, pitCfg)) {
      pitWeight = 1;
    } else {
      let dBefore = pitCfg.wallStartS - s;
      if (dBefore > total * 0.5) dBefore -= total;
      if (dBefore < -total * 0.5) dBefore += total;
      if (dBefore > 0 && dBefore < taperLen) {
        pitWeight = 1 - smoothstep(0, taperLen, dBefore);
      } else {
        let dAfter = s - pitCfg.exitWallEndS;
        if (dAfter > total * 0.5) dAfter -= total;
        if (dAfter < -total * 0.5) dAfter += total;
        if (dAfter > 0 && dAfter < taperLen) {
          pitWeight = 1 - smoothstep(0, taperLen, dAfter);
        }
      }
    }
    if (pitWeight > 0) {
      const wOff = getPitWallOffset(sp, s, pitCfg);
      if (pitSide < 0) {
        const pitBound = wOff + 1.26;
        leftWall = leftWall + (pitBound - leftWall) * pitWeight;
      } else {
        const pitBound = wOff - 1.26;
        rightWall = rightWall + (pitBound - rightWall) * pitWeight;
      }
    }
    return [leftWall, rightWall];
  }

  /** Sign-proof local arc-length ratio |dp/ds| at lateral offset `lat` on tight corners/hairpins. */
  _getArcLengthScale(s, lat) {
    const spB = this.track.sampleSmoothAtS(s - 0.5);
    const spA = this.track.sampleSmoothAtS(s + 0.5);
    const dx = (spA.x + spA.rx * lat) - (spB.x + spB.rx * lat);
    const dz = (spA.z + spA.rz * lat) - (spB.z + spB.rz * lat);
    return Math.max(0.4, Math.min(2.2, Math.hypot(dx, dz)));
  }

  /** Spread AI rivals back into rolling Track Day lapping positions */
  setupRollingPack() {
    const total = this.track.totalLength;
    this.raceTargetDist = Infinity;
    this.raceClock = 0;
    this.cars.forEach((c, i) => {
      const spSpec = this.defaultSpecs[i];
      resetWetDriver(c, i);
      c.s = wrapS((spSpec.s / 4306.03) * total, total);
      const startIdx = Math.floor((c.s / total) * this.track.count) % this.track.count;
      c.speed = this.speedTable[startIdx] * c.relPace;
      c.gridHold = false;
      c.launchDelay = 0;
      c.launchElapsed = 99;
      c.startRaceDist = -999;
      c.raceDist = c.s;
      c.finished = false;
      c.finishTime = 0;
      c.avoidOffset = 0;
      c.avoidVel = 0;
      c.spinAngle = 0;
      c.spinVel = 0;
      c.latKnockVel = 0;
      c.contactThrottleHold = 0;
      c.recoveryPhase = 'none';
      c.recoveryTimer = 0;
      c.flickSpinActive = false;
      c.hadContactSinceLaunch = false;
      c.lastPassDir = 0;
      c.stuckTimer = 0;
      c.drsOpen = false;
      c.ersEnergy = 1;
      c.ersActive = false;
      c.overtakeActive = false;
      c.ersBonusV = 0;
      c.overtakeLatch = 0;
      c.rearSpin = c.spin;
      c._prevSkid = null;
      c.pathYaw = null;
      c.yaw = null;
      c.pitPhase = 'none';
      c.inPit = false;
      c.pitLat = 0;
      c.pitServiceTimer = 0;
      c.pitStops = 0;
      c.tireWear = 0;
      c.plannedPitLap = null;
      this._fitStartingTyres(c, i);
    });
  }

  /** Step a single pitting AI car along the authentic Interlagos pit entry -> staggered garage box -> long Senna S / Curva do Sol exit! */
  _stepCarPit(c, dt, total) {
    const prevS = c.s;
    const prevLat = c.pitLat;
    let speedRate = 12.0;

    if (c.pitPhase === 'entry') {
      const tgt = getPitEntryTarget(this.track, c.s, c.pitBoxS);
      speedRate = tgt.targetSpeed < c.speed ? 17.5 : 8.5;
      c.speed += Math.sign(tgt.targetSpeed - c.speed) * Math.min(Math.abs(tgt.targetSpeed - c.speed), speedRate * dt);
      const ds = Math.max(0, c.speed * dt);
      c.s = wrapS(c.s + ds, total);
      c.raceDist += ds;
      c.pitLat += (tgt.lat - c.pitLat) * Math.min(1, dt * 5.2);

      // Check race finish even while rolling down pit lane across S/F line
      if (!c.finished && Number.isFinite(this.raceTargetDist) && c.raceDist >= this.raceTargetDist) {
        c.finished = true;
        c.finishTime = Math.max(0.1, this.raceClock);
      }

      if (tgt.distToBox <= 0.18 || (c.speed < 0.45 && tgt.distToBox < 2.2)) {
        if (tgt.distToBox <= 0.18) {
          c.s = c.pitBoxS;
          c.pitLat = tgt.lat;
        }
        c.speed = 0;
        c.pitPhase = 'service';
        c.pitServiceTimer = 0;
        c.repairTime = c.damage.any ? c.damage.repairTime() : 0;
      }
    } else if (c.pitPhase === 'service') {
      c.speed = 0;
      c.pitServiceTimer += dt;
      if (c.pitServiceTimer >= (c.pitServiceDur || 2.55) + (c.repairTime || 0)) {
        const stopTime = (c.pitServiceDur || 2.55) + (c.repairTime || 0);
        if (c.repairTime) c.damage.repair();
        c.repairTime = 0;
        const prevComp = c.compound || 'soft';
        const nextComp = this.rainCompound || c.plannedNextCompound || (prevComp === 'soft' ? 'hard' : 'medium');
        c.compound = nextComp;
        c.model.setCompound(nextComp);
        c.tireWear = 0;
        c.pitStops = (c.pitStops || 0) + 1;
        if (!Array.isArray(c.usedCompounds)) c.usedCompounds = [prevComp];
        c.usedCompounds.push(nextComp);
        c.pitPhase = 'exit';
        c.pitServiceTimer = 0;
        if (typeof this.onPitEvent === 'function') {
          const lapNum = Math.max(1, Math.floor(Math.max(0, c.raceDist) / total) + 1);
          this.onPitEvent({
            car: c,
            code: c.code,
            fromComp: prevComp,
            toComp: nextComp,
            duration: stopTime,
            lap: lapNum,
          });
        }
      }
    } else if (c.pitPhase === 'exit') {
      const tgt = getPitExitTarget(this.track, c.s, c.pitBoxS);
      speedRate = tgt.underLimiter ? 14.5 : (tgt.targetSpeed > c.speed ? 11.8 : 14.0);
      if (tgt.targetSpeed > c.speed) speedRate *= this._rainGrip(c.s, c.avoidOffset);
      c.speed += Math.sign(tgt.targetSpeed - c.speed) * Math.min(Math.abs(tgt.targetSpeed - c.speed), speedRate * dt);
      const ds = Math.max(0, c.speed * dt);
      c.s = wrapS(c.s + ds, total);
      c.raceDist += ds;
      c.pitLat += (tgt.lat - c.pitLat) * Math.min(1, dt * (tgt.segment === 'merge' ? 3.8 : 4.8));

      if (!c.finished && Number.isFinite(this.raceTargetDist) && c.raceDist >= this.raceTargetDist) {
        c.finished = true;
        c.finishTime = Math.max(0.1, this.raceClock);
      }

      if (tgt.rejoinReady) {
        const spOut = this.track.sampleSmoothAtS(c.s);
        c.avoidOffset = c.pitLat - spOut.racingLine;
        c.avoidVel = 0;
        c.pitPhase = 'none';
        c.inPit = false;
      }
    }

    // Smooth path-tangent yaw & wheel rotation inside pit corridor
    const sp = this.track.sampleSmoothAtS(c.s);
    const x = sp.x + sp.rx * c.pitLat;
    const y = sp.y + sp.ry * c.pitLat;
    const z = sp.z + sp.rz * c.pitLat;

    const dsMove = Math.max(0.001, Math.abs(c.speed * dt));
    const dLatDs = c.speed > 1.2 ? Math.max(-0.26, Math.min(0.26, (c.pitLat - prevLat) / dsMove)) : 0;
    const halfSpan = 2.2;
    const spB = this.track.sampleSmoothAtS(c.s - halfSpan);
    const spA = this.track.sampleSmoothAtS(c.s + halfSpan);
    const bx = spB.x + spB.rx * (c.pitLat - dLatDs * halfSpan);
    const bz = spB.z + spB.rz * (c.pitLat - dLatDs * halfSpan);
    const ax = spA.x + spA.rx * (c.pitLat + dLatDs * halfSpan);
    const az = spA.z + spA.rz * (c.pitLat + dLatDs * halfSpan);
    const targetYaw = Math.atan2(ax - bx, az - bz);

    if (c.yaw === null) {
      c.pathYaw = targetYaw;
      c.yaw = targetYaw;
    } else if (c.speed > 0.35) {
      let dy = targetYaw - c.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      c.yaw += dy * (1 - Math.exp(-12 * dt));
      c.pathYaw = c.yaw;
    }
    c.kerbLift = 0;

    c.worldX = x;
    c.worldY = y;
    c.worldZ = z;
    c.avoidOffset = c.pitLat - sp.racingLine;
    c.spin += (c.speed / 0.36) * dt;
    c.rearSpin = c.spin;
    c.drsOpen = false;
    c.brakingVisual = false;
    c.pitRainLight = c.pitPhase === 'service' ? 2.6 : (c.speed <= PIT_LIMIT_MPS + 1 ? 1.8 : 0.2);
    c.steerTarget = Math.max(-0.34, Math.min(0.34, dLatDs * 1.4));
    c.brakeTemp = Math.max(45, (c.brakeTemp ?? 180) - ((c.brakeTemp ?? 180) - 45) * 0.08 * dt);
    void prevS;
  }

  /** Restore default single-player AI roster codes, teams, liveries & visibility after leaving multiplayer */
  restoreDefaultSpecs() {
    this.cars.forEach((c, i) => {
      const sp = this.defaultSpecs[i];
      if (!sp) return;
      c.hidden = false;
      c.netControlled = false;
      c.isRemote = false;
      c.remoteId = null;
      c.hazardGhost = false;
      c.handlingTag = null;
      c.code = sp.code;
      c.team = sp.team;
      c.dotColor = sp.dotColor;
      c.livery = sp.livery;
      c.model.root.visible = true;
      c.model.setLivery(sp.livery);
      c.compound = this.rainCompound || sp.compound;
      c.model.setCompound(c.compound);
    });
  }

  /** Release standing-start clutch hold on all 9 AI cars when the 5 red FIA lights go out! */
  releaseGrid() {
    this.raceClock = 0;
    const diffCfg = AI_DIFFICULTY[this.difficulty] || AI_DIFFICULTY.club;
    for (const c of this.cars) {
      if (c.hidden) continue;
      c.gridHold = false;
      const seed = c.launchReactionSeed ?? 0.5;
      c.launchDelay = diffCfg.launchDelayMin + seed * diffCfg.launchDelaySpread;
      c.launchElapsed = 0;
    }
  }

  /** Downforce area for this track's wing setting (m²) */
  _clA() {
    return AI_CLA * (this.track.def?.drive?.downforce ?? 1);
  }

  _computeRacingLineCurvature() {
    const n = this.track.count;
    const linePts = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = this.track.points[i];
      const r = this.track.rights[i];
      const off = this.track.racingLineOffset[i];
      linePts[i] = [p.x + r.x * off, p.z + r.z * off];
    }
    const curv = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = linePts[(i - 1 + n) % n];
      const b = linePts[i];
      const c = linePts[(i + 1) % n];
      const v1x = b[0] - a[0], v1z = b[1] - a[1];
      const v2x = c[0] - b[0], v2z = c[1] - b[1];
      const l1 = Math.hypot(v1x, v1z) || 1;
      const l2 = Math.hypot(v2x, v2z) || 1;
      const cross = (v1x * v2z - v1z * v2x) / (l1 * l2);
      curv[i] = cross / (0.5 * (l1 + l2));
    }
    return curv;
  }

  /** Kamm combined-slip tire friction circle: lateral cornering G consumes available longitudinal exit grip! */
  _calcCornerLongAvail(v, absCurv, muLat, bank = 0) {
    if (absCurv < 0.0005 || v < 6) return 1.0;
    const q = 0.5 * AI_RHO * v * v;
    const bankBonus = 1 + Math.abs(bank) * 0.65;
    const maxLatA = (muLat * bankBonus * (AI_MASS * AI_G + q * this._clA())) / AI_MASS;
    const latA = v * v * absCurv;
    const latFrac = Math.min(0.95, latA / Math.max(1.0, maxLatA));
    return Math.max(0.30, Math.sqrt(1 - latFrac * latFrac));
  }

  /** Exact player-matched longitudinal net acceleration (power / traction / aero drag / slipstream / rolling / hill slope) */
  _calcNetAccel(v, slope, drsOpen, powerW, tractionCapG = 1.26, slipstream = 0) {
    const vEff = Math.max(10.5, v);
    const q = 0.5 * AI_RHO * v * v;
    const d = this.track.def?.drive; // same per-track car setup as the player's (see F1Physics._applyTrackDrive)
    const fDrive = Math.min((powerW * (d?.power ?? 1)) / vEff, AI_MASS * AI_G * tractionCapG * (d?.traction ?? 1));
    const cdEff = (drsOpen ? AI_CDA_DRS : AI_CDA) * (d?.drag ?? 1) * (1 - 0.15 * slipstream);
    const fDrag = q * cdEff;
    const fRoll = AI_CRR * (AI_MASS * AI_G + q * this._clA());
    const fGrade = AI_MASS * AI_G * slope;
    return Math.max(0.05, (fDrive - fDrag - fRoll - fGrade) / AI_MASS);
  }

  /** Exact player-matched aero-assisted carbon-ceramic braking deceleration (300->80 km/h in ~75.5 m @ scale=1.0) */
  _calcBrakeDecel(v, slope, brakeScale = 1.0) {
    const trackBrake = this.track.def?.drive?.brake ?? 1;
    const brakeG = Math.min(5.08, 2.22 + (v * v) * 0.00090) * brakeScale * trackBrake;
    return Math.max(15.0 * trackBrake, brakeG * AI_G + AI_G * slope);
  }

  // The dry-line centre is not the only path through a wet corner. Estimate
  // how much of the cleaner surface a driver can exploit, then use actual
  // wheel-path grip in live traffic. Keep wet tread cost under a dry roof.
  _rainGrip(s, offset, film, cfg = AI_DIFFICULTY[this.difficulty]) {
    if (!this.rain) return 1;
    const wet = this.rainCompound === 'wet';
    const water = film ?? waterAt(this.rain, s, offset, this.track.id);
    const skill = cfg.wetSkill;
    const tread = wet ? 1.54 / AI_BASE_MU : 1.74 / AI_BASE_MU;
    const drainage = wet ? 0.09 : 0.12;
    const filmLoss = water * drainage + (wet ? 0 : 0.10 * smoothstep(0.60,0.88,water));
    const rubber = wetRubber(offset,water);
    const line = rubber + (1 - rubber) * skill * 0.50;
    // Less experienced drivers leave a safety margin in standing water.
    return tread * line * (1 - filmLoss) * (1 - water * (1-skill) * 0.085);
  }

  _tractionGrip(grip, speed, cfg) {
    if (!this.rain) return 1;
    // The old constant wet traction cap held the car back even at 250 km/h.
    // Restore a fraction of the driven axle's aero load, still capped by power.
    const aero = 0.5 * AI_RHO * this._clA() * speed * speed / (AI_MASS * AI_G);
    // Water limits how much of that load the tyre can use. Retain a
    // real penalty through fast puddles, especially on intermediates.
    const use = (0.16 + 0.24 * cfg.wetSkill) * (1 - 0.48 * this.rain);
    return Math.min(1, grip * (1 + aero * use));
  }

  _computeRealisticSpeedProfile(cfg = AI_DIFFICULTY.club) {
    const n = this.track.count;
    const stepLen = this.track.totalLength / n;
    const vTable = new Float64Array(n);

    // 1. Speed-dependent aero lateral grip limit (same Cl*A = 6.18 m² ground-effect curve as player!)
    const grip = new Float64Array(n);
    const baseMu = AI_BASE_MU * cfg.muScale * (this.track.def?.drive?.grip ?? 1) * (this.track.def?.drive?.rivalGrip ?? 1);

    for (let i = 0; i < n; i++) {
      grip[i] = this._rainGrip(this.track.sValues[i], 0, undefined, cfg);
      const muLat = baseMu * grip[i];
      const absK = Math.max(0.00035, Math.abs(this.lineCurv[i]));
      // Solve m * v^2 * k = mu * (m*g + 0.5*rho*clA*v^2)
      const denom = AI_MASS * absK - 0.5 * muLat * AI_RHO * this._clA();
      let cornerV = denom > 0.05 ? Math.sqrt((muLat * AI_MASS * AI_G) / denom) : cfg.vCap;
      const bankBonus = 1 + Math.abs(this.track.points[i].bank) * 0.65;
      cornerV *= bankBonus;
      // Floor of ~41 km/h (was 70): lets the AI slow properly for genuine hairpins such as Monaco's Grand Hotel
      vTable[i] = Math.min(cfg.vCap, Math.max(11.5, cornerV));
    }

    // 2. Forward power-, Kamm friction-circle-, aero-drag-, rolling-, DRS-, AND hill-slope-limited acceleration pass
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < n; i++) {
        const nextI = (i + 1) % n;
        const v = Math.max(11, vTable[i]);
        const slope = this.track.tangents[i].y;
        const drsOpen = this.track.isInDrsZone(this.track.sValues[i]) && v > 54;
        const longAvail = this._calcCornerLongAvail(v, Math.abs(this.lineCurv[i]), baseMu * grip[i], this.track.points[i].bank);
        const exitPowerW = cfg.powerW * (0.78 + 0.22 * longAvail);
        const aMax = this._calcNetAccel(v, slope, drsOpen, exitPowerW, 1.26 * longAvail * this._tractionGrip(grip[i],v,cfg));
        const vNextMax = Math.sqrt(v * v + 2 * aMax * stepLen);
        if (vTable[nextI] > vNextMax) vTable[nextI] = vNextMax;
      }
    }

    // 3. Backward aero-dependent braking pass matched to player's F1Physics stopping curve (~3.1G -> ~5.2G!)
    for (let pass = 0; pass < 3; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const nextV = vTable[(i + 1) % n];
        const slope = this.track.tangents[i].y;
        const decel = this._calcBrakeDecel(nextV, slope, cfg.brakeScale) * grip[i];
        const maxEntry = Math.sqrt(nextV * nextV + 2 * decel * stepLen);
        if (vTable[i] > maxEntry) vTable[i] = maxEntry;
      }
    }

    return vTable;
  }

  setDifficulty(diffKey) {
    if (AI_DIFFICULTY[diffKey]) {
      this.difficulty = diffKey;
      this.speedTable = this.speedTables[diffKey];
    }
  }

  estimateLapTimeSec(diffKey = this.difficulty) {
    const tbl = this.speedTables[diffKey] || this.speedTable;
    const stepLen = this.track.totalLength / this.track.count;
    let totalT = 0;
    for (let i = 0; i < this.track.count; i++) {
      totalT += stepLen / Math.max(10, tbl[i]);
    }
    return totalT;
  }

  setVisible(flag) {
    this.visible = flag;
    for (const c of this.cars) c.model.root.visible = flag;
  }

  /** World-space linear velocity (vx, vz) of an AI rival including lateral steering & knockback slide */
  getCarWorldVelocity(c) {
    const sp = this.track.sampleSmoothAtS(c.s);
    const latV = (c.avoidVel || 0) + (c.latKnockVel || 0);
    if (c.recoveryPhase === 'turn') {
      const v = c.turnV || 0; // driving itself round: it goes where its nose or tail points
      return { vx: Math.sin(c.yaw ?? 0) * v + sp.rx * latV, vz: Math.cos(c.yaw ?? 0) * v + sp.rz * latV };
    }
    return {
      vx: sp.fx * c.speed + sp.rx * latV,
      vz: sp.fz * c.speed + sp.rz * latV,
    };
  }

  /** The grass or sand under a car, or null on anything paved. */
  _softGroundAt(s, lat, hw) {
    const over = Math.abs(lat) - hw;
    if (over <= (this.track.def?.pavedVerge ?? 4.2) || this.track.theme?.streetBarrierPad) return null;
    if (isInMonzaOpenChicane(this.track, s)) return null;
    const zone = this.track.runoffZoneAt(s, lat < 0 ? -1 : 1, over);
    if (zone && zone.paint) return null; // painted asphalt run-off
    return zone ? SOFT_GROUND.GRAVEL : SOFT_GROUND.GRASS;
  }

  /** Is anyone about to come past at speed? */
  _trafficComing(c, playerPhys, playerInPit, playerFwdSpeed) {
    const total = this.track.totalLength;
    const near = (s, v) => {
      let behind = c.s - s;
      if (behind < -total * 0.5) behind += total;
      if (behind > total * 0.5) behind -= total;
      return v > 12 && behind > -4 && behind < v * 2.2 + 8;
    };
    if (playerPhys && !playerInPit && near(playerPhys.trackS, playerFwdSpeed)) return true;
    return this.cars.some((o) => o !== c && !o.hidden && !o.inPit && near(o.s, o.speed));
  }

  /** Is another car within reach of the end this one is driving towards (dir 1 = nose, -1 = tail)? */
  _carInTheWay(c, dir, room, playerPhys) {
    const fx = Math.sin(c.yaw ?? 0) * dir;
    const fz = Math.cos(c.yaw ?? 0) * dir;
    const hit = (x, z) => {
      const dx = x - c.worldX;
      const dz = z - c.worldZ;
      const ahead = dx * fx + dz * fz;
      return ahead > 1.5 && ahead < 5.4 + room && Math.abs(dz * fx - dx * fz) < 2.3;
    };
    if (playerPhys && hit(playerPhys.x, playerPhys.z)) return true;
    return this.cars.some((o) => o !== c && !o.hidden && !o.inPit && hit(o.worldX, o.worldZ));
  }

  /**
   * Apply equal-mass 2D rigid-body collision impulse (jx, jz) at lever arm (rX, rZ)
   * plus immediate wall-clamped positional separation (sepX, sepZ) kept strictly in sync
   * between (s, avoidOffset) and (worldX, worldY, worldZ) across every 240 Hz substep!
   * Returns { appliedX, appliedZ } so the solver can transfer unabsorbed wall-pinned remainder.
   */
  applyContactImpulse(c, jx, jz, rX, rZ, sepX, sepZ, impactSpeed = 0) {
    const total = this.track.totalLength;
    const sp = this.track.sampleSmoothAtS(c.s);
    const prevX = c.worldX;
    const prevZ = c.worldZ;

    if (impactSpeed > 0.05 || Math.abs(jx) + Math.abs(jz) > 1.0 || sepX * sepX + sepZ * sepZ > 1e-4) {
      c.hadContactSinceLaunch = true;
    }

    // 1. Linear momentum change projected into track-local forward & lateral axes (m = 798 kg)
    const dvx = jx / AI_MASS;
    const dvz = jz / AI_MASS;
    const dvFwd = dvx * sp.fx + dvz * sp.fz;
    const dvRgt = dvx * sp.rx + dvz * sp.rz;
    c.speed = Math.max(0, Math.min(102, c.speed + dvFwd));
    c.latKnockVel = Math.max(-18, Math.min(18, (c.latKnockVel || 0) + dvRgt));

    // 2. Angular momentum change: Y-up torque tau = (r x J).y = rZ * jx - rX * jz (Iz = 1040 kg·m²)
    const tauY = rZ * jx - rX * jz;
    const dOmega = tauY / 1040;
    c.spinVel = Math.max(-6.4, Math.min(6.4, (c.spinVel || 0) + dOmega));
    // Only reset into 'skid' on an actual rotational/hard impact — zero-impulse separation brushes
    // must never abort an active pause/reverse/flick recovery!
    if ((Math.abs(dOmega) > 0.25 || impactSpeed > 0.8) &&
        (Math.abs(c.spinVel) > 0.68 || Math.abs(c.spinAngle || 0) > 0.16)) {
      c.recoveryPhase = 'skid';
      c.flickSpinActive = false;
      c.recoveryTimer = 0;
    }

    // 3. Human reaction throttle lift so the AI never keeps bulldozing straight into a car it just tapped!
    if (impactSpeed > 0.6 || dvFwd < -0.8) {
      const hold = Math.min(1.05, 0.24 + Math.max(impactSpeed, -dvFwd) * 0.048);
      c.contactThrottleHold = Math.max(c.contactThrottleHold || 0, hold);
    }

    // 4. Immediate positional separation in track & world space (curvature-scaled, new-s racingLine & wall-clamped!)
    const curLat = sp.racingLine + c.avoidOffset;
    const sepFwd = sepX * sp.fx + sepZ * sp.fz;
    const sepRgt = sepX * sp.rx + sepZ * sp.rz;
    const arcScale = Math.abs(sepFwd) > 1e-5 ? this._getArcLengthScale(c.s, curLat) : 1.0;
    const ds = sepFwd / arcScale;
    c.s = wrapS(c.s + ds, total);
    c.raceDist += ds;

    const spNew = this.track.sampleSmoothAtS(c.s);
    const [minLatBound, maxLatBound] = this._getTrackWallBounds(spNew, c.s, c);
    const nextLat = Math.max(minLatBound, Math.min(maxLatBound, curLat + sepRgt));
    c.avoidOffset = nextLat - spNew.racingLine;

    // Recompute exact world coordinates immediately so worldX/Z NEVER desync past barriers!
    const kerbLift = this.track.getKerbHeightAt(c.s, nextLat, spNew.hw, 0.90);
    c.worldX = spNew.x + spNew.rx * nextLat;
    c.worldY = spNew.y + spNew.ry * nextLat + kerbLift;
    c.kerbLift = kerbLift;
    c.worldZ = spNew.z + spNew.rz * nextLat;
    return {
      appliedX: c.worldX - prevX,
      appliedZ: c.worldZ - prevZ,
    };
  }

  /** Tells the game which part of a rival met the barrier on side `side` (+1 right), and how fast. */
  _knockedIntoWall(c, sp, side) {
    const speed = Math.abs(c.latKnockVel || 0);
    if (speed < 2 || !this.onWallHit) return;
    const yaw = c.yaw ?? Math.atan2(sp.fx, sp.fz);
    const wx = sp.rx * side;
    const wz = sp.rz * side;
    const ahead = Math.sin(yaw) * wx + Math.cos(yaw) * wz; // how far the nose points at the wall
    const right = -Math.cos(yaw) * wx + Math.sin(yaw) * wz;
    this.onWallHit(c, speed, ahead * 2.6, right * 0.9, wx, wz);
  }

  /** Would a stop for repairs win back more time than it costs before the end? */
  _worthRepairing(c, total) {
    if (!c.damage.any) return false;
    const e = c.damage.effects;
    const lapsLeft = Number.isFinite(this.raceTargetDist) ? (this.raceTargetDist - c.raceDist) / total - 1 : 4;
    const lapTime = total / 62;
    const lostPerLap = lapTime * ((1 - e.cornerPace) * 0.9 + (1 - e.power) * 0.2);
    return lostPerLap * lapsLeft > 19 + c.damage.repairTime();
  }

  /** Step all local AI kinematics, strategy & recovery at fixed substep `dt` (no Three.js material/DOM work). */
  stepPhysics(dt, timeSec, playerPhys = null) {
    if (!this.visible) return;
    const n = this.track.count;
    const total = this.track.totalLength;
    const diffCfg = AI_DIFFICULTY[this.difficulty] || AI_DIFFICULTY.club;
    const tbl = this.speedTables[this.difficulty] || this.speedTable;
    if (this.cars.some((c) => !c.gridHold)) {
      this.raceClock += dt;
    }

    // Pre-project player velocity along track forward for accurate closing-speed braking awareness
    let playerFwdSpeed = 0;
    if (playerPhys) {
      const pSp = this.track.sampleAtS(playerPhys.trackS);
      playerFwdSpeed = Math.max(0, playerPhys.vx * pSp.fx + playerPhys.vz * pSp.fz);
    }

    const pitCfgNow = resolvePitConfig(this.track);
    const entryStart = pitCfgNow.entryStartS;
    const playerInPit = Boolean(playerPhys && playerPhys.currentSurface === 'PIT LANE');
    const wrapPi = (ang) => {
      while (ang > Math.PI) ang -= Math.PI * 2;
      while (ang < -Math.PI) ang += Math.PI * 2;
      return ang;
    };

    for (const c of this.cars) {
      if (c.hidden || c.netControlled) continue;
      // Hold AI stationary in its staggered white grid box while the 5 red FIA starting lights are counting down!
      if (c.gridHold) {
        continue;
      }

      c.launchElapsed += dt;
      c.contactThrottleHold = Math.max(0, (c.contactThrottleHold || 0) - dt);

      // Trigger planned strategic AI pit stop when approaching pit entry mouth!
      const spPre = this.track.sampleSmoothAtS(c.s);
      if (
        c.pitPhase === 'none' &&
        !c.finished &&
        c.s >= entryStart &&
        c.s <= entryStart + 75 &&
        Math.abs(c.spinAngle || 0) < 0.08
      ) {
        const aiLap = Math.floor(Math.max(0, c.raceDist) / total) + 1;
        const planned = c.plannedPitLap !== null && c.pitStops === 0 && aiLap >= c.plannedPitLap;
        if (planned || this._worthRepairing(c, total)) {
          if (c.wetDriver) c.wetDriver.remaining = 0;
          c.pitPhase = 'entry';
          c.inPit = true;
          c.pitLat = spPre.racingLine + c.avoidOffset;
          c.spinAngle = 0;
          c.spinVel = 0;
          c.recoveryPhase = 'none';
          c.flickSpinActive = false;
        }
      }
      if (c.pitPhase && c.pitPhase !== 'none') {
        this._stepCarPit(c, dt, total);
        continue;
      }
      c.pitRainLight = null;

      // Smooth interpolated target speed from physics-matched per-difficulty speed table
      // scaled by authentic Pirelli compound speed offset & stint tire-wear degradation!
      const fIdx = (c.s / total) * n;
      const i0 = Math.floor(fIdx) % n;
      const i1 = (i0 + 1) % n;
      const frac = fIdx - Math.floor(fIdx);
      const baseV = tbl[i0] * (1 - frac) + tbl[i1] * frac;
      const isBrakingSlope = tbl[i1] < tbl[i0] - 0.12;
      const compPace = Number.isFinite(this.raceTargetDist)
        ? (AI_COMPOUND_PACE[c.compound] || 1.0) * aiWearSpeedMult(c.tireWear)
        : 1.0;
      const effRel = c.relPace * compPace;
      const paceFactor = isBrakingSlope ? (0.55 + 0.45 * effRel) : effRel;
      let targetV = c.finished ? Math.min(34, baseV * 0.52) : baseV * paceFactor;
      const hurt = c.damage.effects;
      if (hurt.worst > 0) {
        // Damage costs a rival speed where grip counts: in the corners and on the way into them, not flat out
        const cornering = isBrakingSlope ? 1 : Math.max(0, Math.min(1, (diffCfg.vCap * 0.98 - baseV) / (diffCfg.vCap * 0.3)));
        targetV *= 1 - (1 - hurt.cornerPace) * cornering;
      }

      const myLatPre = spPre.racingLine + c.avoidOffset;
      const baseBrakeDecel = this._calcBrakeDecel(c.speed, spPre.fy, diffCfg.brakeScale * 0.96);

      // Forward-looking kinematic braking, slipstream tow & traffic awareness (checks player AND AI up to 56 m!)
      // Eliminates constant rear-ending AND lets AI cars draft you/each other down Reta Oposta & Subida dos Boxes!
      let followBraking = false;
      let aiSlipstream = 0;
      let blockedBySlowObstacle = false;
      let nearestSlowClearGap = Infinity;
      let nearestSlowLat = 0;
      const slowObstacles = [];
      // Nearest car ahead / behind along the lap (for 2026 Overtake Mode eligibility and defensive Boost)
      let ersGapAhead = Infinity;
      let ersGapBehind = Infinity;
      let alongside = false;
      const applyFollowLimit = (aheadS, aheadLat, aheadSpeed) => {
        let dsAhead = aheadS - c.s;
        if (dsAhead < 0) dsAhead += total;
        if (dsAhead <= 0.4) alongside = true;
        if (dsAhead > 0.4 && dsAhead < 120 && dsAhead < ersGapAhead) ersGapAhead = dsAhead;
        if (dsAhead > total - 120 && total - dsAhead < ersGapBehind) ersGapBehind = total - dsAhead;
        if (dsAhead <= 0.4 || dsAhead >= 56) return;
        const latGap = Math.abs(myLatPre - aheadLat);
        if (aheadSpeed < 9.5 && dsAhead < 32) {
          slowObstacles.push({ ds: dsAhead, lat: aheadLat, speed: aheadSpeed });
        }
        // Compute slipstream tow inside 6..46 m wake cone (even while starting to pull out!)
        if (dsAhead >= 6.0 && dsAhead <= 46.0 && aheadSpeed > 22 && latGap < 2.65) {
          const longW = 1 - smoothstep(15, 46, dsAhead);
          const latW = 1 - smoothstep(0.9, 2.65, latGap);
          const w = longW * latW * Math.min(1, (aheadSpeed - 18) / 36);
          if (w > aiSlipstream) aiSlipstream = w;
        }
        const crawlingPastWreck = aheadSpeed < 4.5 && c.speed < 12;
        const passMargin = crawlingPastWreck ? 2.55 : 2.95;
        const innerMargin = crawlingPastWreck ? 1.78 : 1.90;
        if (latGap >= passMargin) return; // clearly alongside in adjacent lane — free to overtake!
        const overlap = 1 - smoothstep(innerMargin, passMargin, latGap);
        const clearGap = dsAhead - 5.35; // 4.96 m car length + 0.39 m nose-to-diffuser margin
        // A slow car only blocks us if we would reach it within 1.6 s, or sit right behind it. Off the grid the whole column
        // ahead is slow and pulling away at our own pace: that is no reason to leave the lane.
        if (aheadSpeed < 9.5 && dsAhead < 32 && (clearGap < 4 || (c.speed - aheadSpeed) * 1.6 > clearGap)) {
          blockedBySlowObstacle = true;
          if (clearGap < nearestSlowClearGap) {
            nearestSlowClearGap = clearGap;
            nearestSlowLat = aheadLat;
          }
        }
        const noseSteerRight = -Math.sin(c.spinAngle || 0);
        const steeringAwayFromWreck = aheadSpeed < 4.5 && (
          (c.recoveryPhase === 'rollout' && Math.abs(noseSteerRight) > 0.14 &&
            (latGap < 0.35 || noseSteerRight * (myLatPre - aheadLat) >= 0)) ||
          (Math.abs(c.avoidVel || 0) > 0.35 && (c.avoidVel || 0) * (myLatPre - aheadLat) > 0)
        );
        const safeGap = 2.0 + Math.min(11.5, c.speed * 0.14);
        let vFollow;
        if (clearGap > safeGap) {
          vFollow = Math.sqrt(Math.max(0, aheadSpeed * aheadSpeed + 2 * baseBrakeDecel * (clearGap - safeGap)));
        } else if (clearGap > 0.35) {
          vFollow = Math.max(0, aheadSpeed * (0.74 + 0.26 * (clearGap / safeGap)));
          // Keep a gentle 1st-gear bypass crawl speed while steering around a stopped obstacle instead of freezing at 0!
          if (aheadSpeed < 9.5 && (clearGap > 0.85 || steeringAwayFromWreck)) {
            const crawlFloor = steeringAwayFromWreck
              ? 6.8
              : 6.2 * Math.min(1, (clearGap - 0.85) / 2.2);
            if (crawlFloor > vFollow) vFollow = crawlFloor;
          }
        } else if (steeringAwayFromWreck && (latGap > 0.75 || Math.abs(noseSteerRight) > 0.30)) {
          vFollow = 5.4;
        } else {
          // Right behind gearbox — check up firmly instead of bulldozing forward!
          vFollow = Math.max(0, aheadSpeed - 4.8);
        }
        const blendedCap = vFollow * overlap + targetV * (1 - overlap);
        if (blendedCap < targetV) {
          targetV = blendedCap;
          if (targetV < c.speed - 0.6) followBraking = true;
        }
      };

      if (playerPhys && !playerInPit) {
        applyFollowLimit(playerPhys.trackS, playerPhys.trackLat, playerFwdSpeed);
      }
      for (const other of this.cars) {
        if (other === c || other.inPit || other.hidden) continue;
        const oSp = this.track.sampleSmoothAtS(other.s);
        applyFollowLimit(other.s, oSp.racingLine + other.avoidOffset, other.speed);
      }
      // Subtle extra top-speed ceiling when pulling cleanly in a slipstream tow on a straight (not braking!)
      if (!followBraking && !isBrakingSlope && aiSlipstream > 0.08 && !c.finished) {
        targetV += aiSlipstream * 3.4;
      }

      const drsOpenNow = !followBraking && hurt.straightMode && c.contactThrottleHold <= 0 &&
        Math.abs(c.spinAngle || 0) < 0.15 &&
        this.track.isInDrsZone(c.s) && c.speed > 54 && targetV >= c.speed - 0.5;
      const prevSpeed = c.speed;

      // After a crash: slide to a stop, gather, drive round to face the right way, drive off. Once the slide is over a
      // car only ever turns by rolling on its wheels.
      const [leftWallPre, rightWallPre] = this._getTrackWallBounds(spPre, c.s, c);
      const chooseTurnDir = (angle, curLatNow) => {
        // Facing almost straight back, swing the nose across the road rather than at the nearest barrier
        if (Math.abs(angle) > 2.45) return curLatNow >= 0 ? -1 : 1; // + turns the nose left
        return angle >= 0 ? -1 : 1;
      };
      // Which way the drawn nose points along and across the road, so the car goes where it is seen to point
      const noseOnRoad = () => {
        const yaw = c.yaw ?? Math.atan2(spPre.fx, spPre.fz) + c.spinAngle;
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        return [fx * spPre.fx + fz * spPre.fz, fx * spPre.rx + fz * spPre.rz];
      };
      const startTurn = (dir, gear = 1, back = 4.2) => {
        c.recoveryPhase = 'turn';
        c.turnDir = dir;
        c.turnGear = gear;
        c.turnBack = back;
        c.turnV = 0;
        c.turnLock = 0;
        c.turnMoved = 0;
        c.turnWait = 0;
        c.turnStuck = 0;
      };

      c.spinAngle = wrapPi(c.spinAngle || 0);
      let recoveryMovedManually = false;
      let recoverySteerTarget = null;

      if ((!c.recoveryPhase || c.recoveryPhase === 'none') &&
          (Math.abs(c.spinAngle) > 0.16 || Math.abs(c.spinVel || 0) > 0.68)) {
        c.recoveryPhase = 'skid';
        c.recoveryTimer = 0;
      }

      // Advance world-space track lateral `curLat` across a change in `c.s`, keeping it clamped inside barriers
      // and re-referenced against `spAfter.racingLine` so racingLine slopes never cause lateral jumps!
      const applyManualWorldMove = (stepAlong, stepRight) => {
        const curLat = spPre.racingLine + c.avoidOffset;
        const arcScale = Math.abs(stepAlong) > 1e-5 ? this._getArcLengthScale(c.s, curLat) : 1.0;
        const ds = stepAlong / arcScale;
        c.s = wrapS(c.s + ds, total);
        c.raceDist += ds;
        const spAfter = this.track.sampleSmoothAtS(c.s);
        const [minW, maxW] = this._getTrackWallBounds(spAfter, c.s, c);
        const nextLat = Math.max(minW, Math.min(maxW, curLat + stepRight));
        c.avoidOffset = nextLat - spAfter.racingLine;
        return nextLat;
      };

      const phase = c.recoveryPhase || 'none';
      const slipSin = phase === 'turn' || phase === 'pause' ? 0 : Math.abs(Math.sin(c.spinAngle)); // sideways sliding, not parking

      if (phase === 'skid') {
        // 1) Pure impact momentum spin & scrub — NO invisible centering spring twisting the car while stopped!
        c.spinAngle = wrapPi(c.spinAngle + (c.spinVel || 0) * dt);
        // Tyres dragged round on the spot stop a car quickly: it must not keep turning once it has stopped moving
        c.spinVel = (c.spinVel || 0) * Math.exp(-(2.15 + 6 * Math.max(0, 1 - c.speed / 10)) * dt);
        const absAng = Math.abs(c.spinAngle);
        const absW = Math.abs(c.spinVel);
        if (absAng < 0.64 && c.speed > 5.0 && absW < 1.15) {
          // Small enough angle while rolling -> driver catches slide & rolls straight out!
          c.recoveryPhase = 'rollout';
          c.recoveryTimer = 0;
        } else if (c.speed < 7.0 && absW < 0.62 && Math.abs(c.latKnockVel || 0) < 2) {
          c.recoveryPhase = 'pause';
          c.recoveryTimer = 0.6 + (c.gridSlot % 4) * 0.15; // the driver gathers their wits and finds a gear
          c.waited = 0;
        }
      } else if (phase === 'pause') {
        // 2) The car sits still while the driver finds a gear, and lets fast traffic by before pulling across the road
        c.recoveryTimer -= dt;
        c.waited = (c.waited || 0) + dt;
        c.spinVel = (c.spinVel || 0) * Math.exp(-8.5 * dt);
        c.spinAngle = wrapPi(c.spinAngle + c.spinVel * dt);
        c.speed = Math.max(0, c.speed - 22.0 * dt);
        recoveryMovedManually = true;
        c.spin += (c.speed / 0.36) * dt;
        c.rearSpin = c.spin;
        if (c.recoveryTimer <= 0) {
          if (Math.abs(c.spinAngle) < 0.54) {
            c.recoveryPhase = 'rollout';
            c.recoveryTimer = 0;
          } else if (c.waited < 4 && this._trafficComing(c, playerPhys, playerInPit, playerFwdSpeed)) {
            c.recoveryTimer = 0.25;
          } else {
            startTurn(chooseTurnDir(c.spinAngle, spPre.racingLine + c.avoidOffset));
          }
        }
      } else if (phase === 'turn') {
        // 3) Drive round to face the right way, as a driver would: full lock, and the car only turns as fast as its
        //    wheels carry it round. Where there is no room it stops, backs up on the opposite lock and goes again.
        const curLat = spPre.racingLine + c.avoidOffset;
        const [noseAlong, noseRight] = noseOnRoad();
        const gear = c.turnGear;
        const stopDist = (c.turnV * c.turnV) / 16 + 0.5;
        // The end of the car that leads, and whether a wall or another car is in its way
        const leadLat = curLat + noseRight * gear * (gear > 0 ? 2.95 : 2.5);
        const toWall = noseRight * gear * stopDist;
        // The barriers stand further out than rivals ever drive, except in a street and along the pit wall
        const spare = (bound) => (!this.track.theme?.streetBarrierPad && Math.abs(bound) > spPre.hw + 2.7 ? 2.9 : 0.75);
        const blocked = leadLat + toWall > rightWallPre + spare(rightWallPre) ||
          leadLat + toWall < leftWallPre - spare(leftWallPre) ||
          ((c.turnStuck || 0) < 2.5 && this._carInTheWay(c, gear, stopDist, playerPhys));
        const enoughBack = gear < 0 && c.turnMoved > c.turnBack;
        const backLimit = gear < 0 && c.turnMoved > 7;
        if (c.turnWait > 0) {
          c.turnWait -= dt;
          c.turnV = 0;
        } else if (blocked || enoughBack || backLimit) {
          c.turnV -= Math.sign(c.turnV) * Math.min(Math.abs(c.turnV), 9 * dt);
          if (Math.abs(c.turnV) < 0.05) {
            c.turnStuck = c.turnMoved < 0.4 ? (c.turnStuck || 0) + dt + 0.35 : 0;
            c.turnV = 0;
            c.turnGear = -gear;
            c.turnMoved = 0;
            c.turnBack = 4.2;
            c.turnWait = 0.35; // changing between first and reverse takes a moment
          }
        } else {
          const soft = this._softGroundAt(c.s, curLat, spPre.hw);
          const topV = gear > 0 ? (soft ? 5.2 : 7.4) : 3.6;
          c.turnV += Math.max(-9 * dt, Math.min((soft ? 2.2 : 4.4) * dt, topV - Math.abs(c.turnV))) * gear;
        }
        // The wheel takes time to wind from lock to lock; the same way round needs opposite lock in reverse
        const wantLock = -c.turnDir * c.turnGear;
        c.turnLock += Math.max(-3.2 * dt, Math.min(3.2 * dt, wantLock - c.turnLock));
        c.spinVel = -(c.turnV / AI_TURN_RADIUS) * c.turnLock;
        c.spinAngle = wrapPi(c.spinAngle + c.spinVel * dt);
        applyManualWorldMove(noseAlong * c.turnV * dt, noseRight * c.turnV * dt);
        c.turnMoved += Math.abs(c.turnV) * dt;
        c.avoidVel = 0;
        c.speed = Math.max(0, c.turnV * noseAlong);
        c.spin += (c.turnV / 0.36) * dt;
        // Pulling away hard in first with the wheel turned lights up the rear tyres a little
        c.rearSpin = (c.rearSpin ?? c.spin) + ((c.turnV * (gear > 0 ? 1.25 : 1)) / 0.36) * dt;
        recoverySteerTarget = c.turnLock * 0.42;
        recoveryMovedManually = true;

        const facing = Math.abs(c.spinAngle);
        if (gear > 0 && c.turnV > 1.5 && facing < 0.5) {
          c.recoveryPhase = 'rollout';
          c.recoveryTimer = 0;
          c.speed = c.turnV;
        } else if (gear < 0 && c.turnWait <= 0 && enoughBack && facing < 0.5 && Math.abs(c.turnV) < 0.3) {
          c.recoveryPhase = 'rollout';
          c.recoveryTimer = 0;
          c.speed = 0.5;
        }
      } else if (phase === 'rollout') {
        // 5) Drive forward out of recovery position: yaw straightening is strictly proportional to rolling speed!
        const curLatNow = spPre.racingLine + c.avoidOffset;
        if (Math.abs(c.spinAngle) >= 0.72) {
          // Knocked sideways again: at speed it is a slide, at a crawl the driver turns the car round
          if (c.speed > 9) c.recoveryPhase = 'skid';
          else startTurn(chooseTurnDir(c.spinAngle, curLatNow));
        } else {
          // Steer back towards the road first when off it, then straighten up. The nose can only come round as fast
          // as the car rolls.
          const edge = Math.max(spPre.hw - 1.4, Math.abs(spPre.racingLine) + 0.3);
          const offBy = curLatNow > edge ? curLatNow - edge : curLatNow < -edge ? curLatNow + edge : 0;
          const aimMax = Math.max(0.05, 0.42 - c.speed * 0.013);
          const aim = Math.max(-aimMax, Math.min(aimMax, offBy * 0.12));
          const maxW = Math.min(2.2, c.speed / AI_TURN_RADIUS);
          const targetW = Math.max(-maxW, Math.min(maxW, (aim - c.spinAngle) * 3.4));
          c.spinVel = (c.spinVel || 0) + (targetW - (c.spinVel || 0)) * Math.min(1, dt * 9);
          c.spinAngle = wrapPi(c.spinAngle + c.spinVel * dt);
          recoverySteerTarget = c.speed > 14 && Math.abs(c.spinAngle) > 0.1
            ? Math.max(-0.42, Math.min(0.42, c.spinAngle * 0.65)) // catching the slide
            : Math.max(-0.42, Math.min(0.42, (-c.spinVel / Math.max(2, c.speed)) * 3.4));
          if (offBy === 0 && Math.abs(c.spinAngle) < 0.025 && Math.abs(c.spinVel) < 0.06) {
            c.spinAngle = 0;
            c.spinVel = 0;
            c.recoveryPhase = 'none';
          }
        }
      } else if (Math.abs(c.spinAngle) > 1e-4 || Math.abs(c.spinVel || 0) > 1e-4) {
        // Tiny residual wiggle damps only while rolling forward
        const rollAuth = Math.min(1.0, Math.max(0.0, c.speed / 10.0));
        c.spinVel = ((c.spinVel || 0) - c.spinAngle * 7.5 * rollAuth * dt) * Math.exp(-(2.5 + 3.5 * rollAuth) * dt);
        c.spinAngle = wrapPi(c.spinAngle + c.spinVel * dt);
        if (Math.abs(c.spinAngle) < 0.008 && Math.abs(c.spinVel) < 0.025) {
          c.spinAngle = 0;
          c.spinVel = 0;
        }
      }

      // Physical pileup unstick watchdog: if wedged < 3.0 m/s for >= 1.55 s (e.g. nose-to-tail Turn 1 jam),
      // execute a brief realistic reverse maneuver angled toward the widest open track lane so packs never deadlock!
      if (!c.finished && c.launchElapsed >= 2.2 && !recoveryMovedManually && c.speed < 3.0) {
        c.stuckTimer = (c.stuckTimer || 0) + dt;
        if (c.stuckTimer >= 1.15) {
          c.stuckTimer = 0;
          const curLatNow = spPre.racingLine + c.avoidOffset;
          const openRight = (rightWallPre - 1.2) - curLatNow;
          const openLeft = curLatNow - (leftWallPre + 1.2);
          // Count nearby slow obstacles on each side so we back out toward the genuinely open lane
          let penR = 0, penL = 0;
          for (const ob of slowObstacles) {
            if (ob.lat >= curLatNow - 0.3) penR += 3.2;
            else penL += 3.2;
          }
          const wantRight = (openRight - penR) >= (openLeft - penL);
          const noseBlocked = blockedBySlowObstacle && nearestSlowClearGap < 2.2;
          const noseTipLat = curLatNow + (-Math.sin(c.spinAngle)) * 2.60;
          const wallPinned = noseTipLat > rightWallPre - 1.25 || noseTipLat < leftWallPre + 1.25;
          if (Math.abs(c.spinAngle) >= 0.45 && !noseBlocked && !wallPinned) {
            startTurn(chooseTurnDir(c.spinAngle, curLatNow));
          } else {
            // Back out with the nose swinging to the open side (+ turns it left)
            startTurn(wantRight ? -1 : 1, -1, 3);
            c.lastPassDir = wantRight ? 1 : -1;
          }
        }
      } else {
        c.stuckTimer = 0;
      }

      const curvNow = this.lineCurv[i0] * (1 - frac) + this.lineCurv[i1] * frac;
      const wet = this.rain && c.wetDriver && !c.isRemote && !c.finished && c.raceDist - c.startRaceDist > 225 &&
        c.recoveryPhase === 'none' && c.contactThrottleHold <= 0 &&
        Math.abs(c.spinAngle) < 0.06 && Math.abs(c.latKnockVel) < 0.12
        ? stepWetDriver(c, this.track, this.rain, spPre, dt, curvNow, isBrakingSlope, aiSlipstream, alongside ? 0 : ersGapAhead, ersGapBehind, this.difficulty)
        : null;
      if (!wet && c.wetDriver?.remaining) c.wetDriver.remaining = 0;
      if (recoveryMovedManually) {
        // Position, raceDist, spin & rearSpin already integrated along actual nose/rear vector above!
      } else if (c.launchElapsed < c.launchDelay) {
        c.speed = 0;
      } else {
        // Authentic F1Physics longitudinal acceleration scaled by AI difficulty off the grid
        // (reaction delay, dual-paddle clutch bite spool, slick launch traction & race-start MGU-K surge!)
        const launchT = c.launchElapsed - c.launchDelay;
        const spoolT = diffCfg.launchSpoolTime ?? 0.44;
        const spool0 = diffCfg.launchSpoolStart ?? 0.60;
        const clutchSpool = launchT < spoolT ? (spool0 + (1 - spool0) * smoothstep(0, spoolT, launchT)) : 1.0;
        const spreadMin = diffCfg.launchSpreadMin ?? 0.94;
        const spreadGain = diffCfg.launchSpreadGain ?? 1.00;
        const startSpread = launchT < 3.0 ? (spreadMin + (c.relPace - 0.945) * spreadGain) : 1.0;
        const launchErsFade = (launchT > 0.65 && launchT < 7.8 && c.speed > 18)
          ? smoothstep(0.65, 1.35, launchT) * (1 - smoothstep(6.2, 7.8, launchT))
          : 0;
        const grip = this._rainGrip(c.s, c.avoidOffset, wet?.water);
        if (wet) {
          const water = wet.water;
          if (!followBraking) targetV *= 1 - water * (0.014 * (0.55 - wet.skill) + 0.02 * aiSlipstream);
        }
        const curvAbsNow = Math.abs(curvNow);
        const longAvail = this._calcCornerLongAvail(c.speed, curvAbsNow, AI_BASE_MU * diffCfg.muScale * (this.track.def?.drive?.grip ?? 1) * (this.track.def?.drive?.rivalGrip ?? 1) * grip, spPre.bank);
        const exitThrottleRamp = 0.78 + 0.22 * longAvail;
        let driverPowerW =
          diffCfg.powerW * (0.96 + (c.relPace - 0.945) * 0.9) * exitThrottleRamp +
          (diffCfg.launchErsW || 0) * launchErsFade;

        // --- 2026 ERS for AI drivers, same rules as the player ---
        // Boost: usable anywhere while the battery has charge (+130 kW, tapering above 290 km/h).
        // Overtake Mode: only within 1.0 s of the car ahead (+220 kW held up to 337 km/h, slower battery drain).
        const kmhNow = c.speed * 3.6;
        const vRef = Math.max(20, c.speed);
        const gapSecAhead = ersGapAhead / vRef;
        const gapSecBehind = ersGapBehind / vRef;
        c.overtakeLatch = gapSecAhead <= 1.0 ? 2.5 : Math.max(0, (c.overtakeLatch || 0) - dt);
        const overtakeOk = c.overtakeLatch > 0;
        // No deployment if the car will be braking within ~3 s (keeps corner entry speeds on the speed table)
        const lookSamples = Math.max(1, Math.round((c.speed * 3.0) / (total / n)));
        let minAheadV = Infinity;
        for (let k = 1; k <= lookSamples; k++) minAheadV = Math.min(minAheadV, tbl[(i0 + k) % n]);
        const brakingSoon = isBrakingSlope || minAheadV * paceFactor < c.speed * 0.97;
        const onPower = targetV > c.speed - 0.3 && longAvail > 0.9 && !followBraking &&
          c.contactThrottleHold <= 0 && launchT > 8 && !c.finished && Math.abs(c.spinAngle || 0) < 0.1;
        const energy = c.ersEnergy ?? 1;
        // Keep a reserve unless attacking (within 1 s ahead) or defending (a car within 1.2 s behind)
        const reserve = overtakeOk ? 0.03 : gapSecBehind < 1.2 ? 0.10 : 0.40;
        const deploy = onPower && !brakingSoon && kmhNow > 110 && energy > (c.ersActive ? 0.02 : reserve);
        const ersSkill = diffCfg.ersUse ?? 1.0;
        if (deploy) {
          let ersW;
          if (overtakeOk) {
            ersW = 220000 * (kmhNow > 337 ? Math.max(0.25, 1 - (kmhNow - 337) / 22) : 1.0);
          } else {
            ersW = 130000 * (kmhNow > 290 ? Math.max(0.25, 1 - ((kmhNow - 290) / 55) * 0.75) : 1.0);
          }
          driverPowerW += ersW * ersSkill;
          c.ersEnergy = Math.max(0, energy - dt * (overtakeOk ? 0.079 : 0.110));
        } else if (targetV < c.speed - 1.5 && c.speed > 15) {
          c.ersEnergy = Math.min(1, energy + dt * 0.112); // harvesting under braking
        } else {
          c.ersEnergy = Math.min(1, energy + dt * 0.014);
        }
        c.ersActive = deploy;
        c.overtakeActive = deploy && overtakeOk;
        // Extra straight-line speed over the table while deploying; bleeds away before the next braking zone
        const bonusGoal = deploy ? (overtakeOk ? 4.5 : 2.5) * ersSkill : 0;
        const bonusNow = c.ersBonusV || 0;
        c.ersBonusV = bonusNow + Math.max(-1.6 * dt, Math.min(1.2 * dt, bonusGoal - bonusNow));
        if (!isBrakingSlope && !followBraking && c.ersBonusV > 0.01) {
          // never more than ~4 km/h beyond this difficulty's top-speed ceiling
          targetV = Math.min(targetV + c.ersBonusV, Math.max(targetV, diffCfg.vCap + 1.1));
        }
        if (wet?.loss) targetV *= 1 - wet.loss;
        const launchG = diffCfg.launchTractionG ?? 1.18;
        const baseTractionG = launchT < 4.0
          ? launchG + (1.26 - launchG) * smoothstep(2.6, 4.0, launchT)
          : 1.26;
        const tractionCapG = baseTractionG * clutchSpool * startSpread * longAvail * this._tractionGrip(grip,c.speed,diffCfg);
        let maxAccel = this._calcNetAccel(c.speed, spPre.fy, drsOpenNow, driverPowerW, tractionCapG, aiSlipstream);
        if (wet?.loss && maxAccel > 0) maxAccel *= 1 - 5 * wet.loss;
        const inRollout = c.recoveryPhase === 'rollout' && Math.abs(c.spinAngle) < 0.72;
        if (c.contactThrottleHold > 0 || (!inRollout && slipSin > 0.24)) {
          // Lift throttle while recovering from contact or skidding sideways — NEVER block 1st-gear 'rollout' drive-out!
          maxAccel = 0;
        } else if (inRollout) {
          maxAccel *= 0.65 + 0.35 * Math.max(0, Math.cos(c.spinAngle));
        }
        maxAccel *= 1 - (1 - hurt.power) * 1.15; // less power at the same drag
        // Full emergency braking headroom when avoiding a slower car right ahead
        const brakeMult = followBraking ? 1.14 : 1.04;
        const maxBrake = this._calcBrakeDecel(c.speed, spPre.fy, diffCfg.brakeScale * brakeMult) * hurt.brakePace * grip;
        // Grass and sand hold rivals back just as they do the player
        const soft = this._softGroundAt(c.s, myLatPre, spPre.hw);
        if (soft) {
          maxAccel *= soft.grip;
          c.speed = Math.max(Math.min(c.speed, 4), c.speed - 9.81 * (soft.hold + soft.rush * c.speed) * dt);
        }
        const rate = targetV > c.speed ? maxAccel : maxBrake * (soft ? 0.45 : 1);
        c.speed += Math.sign(targetV - c.speed) * Math.min(Math.abs(targetV - c.speed), rate * dt);

        // Sideways tire scrub dramatically decelerates a skidding car (skipped during controlled 'rollout' where wheels roll along nose!)
        if (!inRollout && slipSin > 0.08) {
          const scrubDecel = slipSin * (12.0 + c.speed * 0.22);
          c.speed = Math.max(0, c.speed - scrubDecel * dt);
        }
        // In a hard sideways/backwards skid, driver hits the brakes to scrub speed cleanly before recovering!
        if (c.recoveryPhase === 'skid' && Math.abs(c.spinAngle) > 0.70) {
          c.speed = Math.max(0, c.speed - 17.5 * dt);
        }
      }
      const decelNow = (prevSpeed - c.speed) / Math.max(1e-4, dt);
      c.decelNow = decelNow;

      const prevDist = c.raceDist;
      if (!recoveryMovedManually) {
        // During rollout (angled nose), drive along the actual nose direction instead of sliding crabwise!
        const [driveCos, driveSin] = c.recoveryPhase === 'rollout' ? noseOnRoad() : [1, 0];
        const stepAlong = c.speed * driveCos * dt;
        if (driveSin !== 0 || c.recoveryPhase === 'skid') {
          applyManualWorldMove(stepAlong, c.speed * driveSin * dt);
        } else {
          c.s = wrapS(c.s + stepAlong, total);
          c.raceDist += stepAlong;
        }
        const stepDist = c.raceDist - prevDist;
        if (Number.isFinite(this.raceTargetDist) && !c.finished && stepDist > 0) {
          const cliffLaps = AI_COMPOUND_CLIFF_LAPS[c.compound] || AI_COMPOUND_CLIFF_LAPS.medium;
          const wRate = 0.65 / (cliffLaps * Math.max(1000, total));
          c.tireWear = Math.min(1, (c.tireWear || 0) + stepDist * wRate);
        }
        if (!c.finished && Number.isFinite(this.raceTargetDist) && c.raceDist >= this.raceTargetDist && stepDist > 1e-5) {
          const overFrac = Math.max(0, Math.min(1, (this.raceTargetDist - prevDist) / stepDist));
          c.finished = true;
          c.finishTime = Math.max(0.1, this.raceClock - dt * (1 - overFrac));
        }
        c.spin += (c.speed / 0.36) * dt;
        c.rearSpin = c.spin;
      }

      // Hold each car straight inside its staggered white grid lane off the line, then gently ease onto the
      // Turn 1 racing line between 48 m and 225 m — except unlock early dodge after 22 m if a car directly
      // ahead stalled/bogged so cars behind pass cleanly instead of braking behind their gearbox!
      const spNow = this.track.sampleSmoothAtS(c.s);
      const distSinceLaunch = c.raceDist - c.startRaceDist;
      let closingOnSlowPlayer = false;
      if (playerPhys && c.launchElapsed >= 1.25 && c.speed >= 12) {
        let dsPl = playerPhys.trackS - c.s;
        if (dsPl < 0) dsPl += total;
        if (dsPl > 0.5 && dsPl < 22 && c.speed > playerFwdSpeed + 4.0 &&
            Math.abs((spNow.racingLine + c.avoidOffset) - playerPhys.trackLat) < 2.95) {
          closingOnSlowPlayer = true;
        }
      }
      const gridBlend = distSinceLaunch < 225 ? (1 - smoothstep(48, 225, distSinceLaunch)) : 0;
      const earlyBypass = closingOnSlowPlayer || (blockedBySlowObstacle && c.launchElapsed >= 1.25);
      const avoidStart = earlyBypass ? 16 : 48;
      const avoidEnd = earlyBypass ? 56 : 145;
      const avoidAuthority = earlyBypass
        ? Math.max(0.85, distSinceLaunch < avoidEnd ? smoothstep(avoidStart, avoidEnd, distSinceLaunch) : 1.0)
        : (distSinceLaunch < avoidEnd ? smoothstep(avoidStart, avoidEnd, distSinceLaunch) : 1.0);
      let desiredAvoid = (c.gridLat - spNow.racingLine) * gridBlend;
      const safeEdge = Math.max(2.0, spNow.hw - 1.45);
      const isDisturbed = Math.abs(c.latKnockVel || 0) > 0.12 || Math.abs(c.spinAngle || 0) > 0.06 || c.contactThrottleHold > 0;
      // Allow low-speed lateral bypass steering whenever blocked by a slow/stopped wreck (instead of locking out below 18 m/s!)
      const canShiftLaterally = avoidAuthority > 0.01 && (earlyBypass || (c.launchElapsed >= 2.2 && c.speed >= 18));

      // Score right vs left open corridor factoring in ALL nearby slow/stopped obstacles ahead
      const pickClearPassDir = (refLat, myLatNow, stickThresh) => {
        const roomRight = safeEdge - refLat;
        const roomLeft = refLat - (-safeEdge);
        let crowdR = 0, crowdL = 0;
        for (const ob of slowObstacles) {
          if (Math.abs(ob.lat - refLat) < 0.35) continue;
          if (ob.lat > refLat) crowdR += 2.6;
          else crowdL += 2.6;
        }
        const scoreR = roomRight - crowdR;
        const scoreL = roomLeft - crowdL;
        const sep = myLatNow - refLat;
        if (Math.abs(sep) > stickThresh) {
          const curDir = Math.sign(sep);
          if ((curDir > 0 ? roomRight : roomLeft) > 2.35) return curDir;
        }
        if (c.lastPassDir && (c.lastPassDir > 0 ? roomRight > 2.45 && scoreR >= scoreL - 1.5 : roomLeft > 2.45 && scoreL >= scoreR - 1.5)) {
          return c.lastPassDir;
        }
        return scoreR >= scoreL ? 1 : -1;
      };

      // Early slipstream & passing awareness (starts moving smoothly out from 44 m back instead of 10 m!)
      let passingActive = false;
      if (playerPhys && !playerInPit && canShiftLaterally) {
        let dsAhead = playerPhys.trackS - c.s; // positive = player is AHEAD of AI
        if (dsAhead > total * 0.5) dsAhead -= total;
        if (dsAhead < -total * 0.5) dsAhead += total;
        if (dsAhead > -11 && dsAhead < 44) {
          const closing = dsAhead > 0 ? (playerFwdSpeed < 9.5 || c.speed > playerFwdSpeed - 2.0 || dsAhead < 18) : true;
          const myLatP = spNow.racingLine + c.avoidOffset;
          const sepLat = myLatP - playerPhys.trackLat;
          if (closing && Math.abs(sepLat) < 3.15) {
            const prox = dsAhead >= 0
              ? (1 - smoothstep(10, 44, dsAhead))
              : Math.max(0, 1 + dsAhead / 11);
            const passDir = pickClearPassDir(playerPhys.trackLat, myLatP, 0.72);
            c.lastPassDir = passDir;
            passingActive = true;
            const targetLat = Math.max(-safeEdge, Math.min(safeEdge, playerPhys.trackLat + passDir * 3.15));
            const dodgeAvoid = (targetLat - spNow.racingLine) * Math.min(1, prox * 1.15);
            desiredAvoid = desiredAvoid * (1 - avoidAuthority) + dodgeAvoid * avoidAuthority;
          }
        }
      }

      // Clean AI-to-AI passing (begins pulling out smoothly from 40 m back, including ANY stopped/crashed rival!)
      if (canShiftLaterally) {
        const myLat = spNow.racingLine + c.avoidOffset;
        for (const other of this.cars) {
          if (other === c || other.inPit || other.hidden) continue;
          let dsAhead = other.s - c.s; // positive = other car is AHEAD of c
          if (dsAhead > total * 0.5) dsAhead -= total;
          if (dsAhead < -total * 0.5) dsAhead += total;
          const faster = other.speed < 9.5 || c.speed > other.speed + 0.5 || (c.speed > other.speed - 0.8 && c.relPace > other.relPace);
          if (dsAhead > -8 && dsAhead < 40 && faster) {
            const oSp = this.track.sampleSmoothAtS(other.s);
            const otherLat = oSp.racingLine + other.avoidOffset;
            if (Math.abs(otherLat - myLat) >= 2.95) continue; // already clear in adjacent lane!
            const blend = dsAhead > 0
              ? (1 - smoothstep(10, 40, dsAhead))
              : Math.max(0, 1 + dsAhead / 8);
            const passDir = pickClearPassDir(otherLat, myLat, 0.75);
            const targetLat = Math.max(-safeEdge, Math.min(safeEdge, otherLat + passDir * 3.05));
            const passOffset = (targetLat - spNow.racingLine) * Math.min(1, blend * 1.15) * avoidAuthority;
            if (Math.abs(passOffset) > Math.abs(desiredAvoid)) {
              desiredAvoid = passOffset;
              c.lastPassDir = passDir;
              passingActive = true;
            }
          }
        }
      }
      if (!passingActive) {
        c.lastPassDir = 0;
        if (wet && !blockedBySlowObstacle) desiredAvoid = wet.offset;
      }
      void nearestSlowLat;

      // Keep target line inside asphalt safeEdge (never teleporting off-track cars back inside!)
      const desiredWorldLat = Math.max(-safeEdge, Math.min(safeEdge, spNow.racingLine + desiredAvoid));
      desiredAvoid = desiredWorldLat - spNow.racingLine;

      // Speed-scaled critically-damped lateral steering with physical slip-angle velocity cap
      // (strictly 0 when stopped so cars never crab-walk, yet allows full 1st-gear lock around Turn 1 wrecks!)
      const offsetBefore = c.avoidOffset;
      let inGridLane = false; // driving straight down its grid lane: the nose points along the road, not the racing line
      if (recoveryMovedManually) {
        // Position & lateral path already driven directly by reverse/burnout-flick physics above
        c.avoidVel = 0;
      } else if (distSinceLaunch <= avoidStart && !isDisturbed && !c.hadContactSinceLaunch && !blockedBySlowObstacle) {
        // Keep exact grid lane world-lateral offset smoothly pinned as spline racingLine varies
        // (steered there, never jumped: a car that had started to move over comes back as fast as it could steer)
        const latWas = c.latNow ?? c.gridLat; // across the road, measured from its middle
        const toLane = c.gridLat - latWas;
        const reach = Math.max(c.speed * 0.085 * dt, 1e-4);
        inGridLane = Math.abs(toLane) <= reach;
        c.avoidOffset = latWas + Math.max(-reach, Math.min(reach, toLane)) - spNow.racingLine;
        c.avoidVel = 0;
      } else {
        const curLatCheck = spNow.racingLine + c.avoidOffset;
        const offTrackNow = Math.abs(curLatCheck) > spNow.hw - 1.25;
        let speedLatFactor = Math.max(0, Math.min(1, (c.speed - 4) / 30));
        // Gentle low-speed rejoin steering when stranded off-track & rolling forward so cars smoothly drive back onto asphalt
        if (offTrackNow && c.speed > 1.2 && c.recoveryPhase !== 'skid') {
          speedLatFactor = Math.max(speedLatFactor, 0.30 * Math.min(1, c.speed / 6.0));
        }
        // Full 1st-gear Ackermann steering lock while rolling slowly around a stopped crash obstacle!
        if (blockedBySlowObstacle && c.speed > 0.7 && c.recoveryPhase !== 'skid') {
          speedLatFactor = Math.max(speedLatFactor, 0.58 * Math.min(1, c.speed / 4.5));
        }
        // Weaken line-return spring while sliding sideways so post-crash slides play out naturally
        const recoverFactor = Math.max(0.22, 1 - slipSin * 0.85);
        const kSpring = 3.6 * speedLatFactor * speedLatFactor * recoverFactor;
        const cDamp = 2.0 * Math.sqrt(Math.max(0.25, kSpring));
        const aLat = (desiredAvoid - c.avoidOffset) * kSpring - c.avoidVel * cDamp;
        c.avoidVel += aLat * dt;
        const maxLatVel = Math.max(
          c.speed * 0.085,
          offTrackNow ? c.speed * 0.14 : 0,
          blockedBySlowObstacle ? Math.min(4.4, c.speed * 0.38) : 0
        );
        if (c.avoidVel > maxLatVel) c.avoidVel = maxLatVel;
        else if (c.avoidVel < -maxLatVel) c.avoidVel = -maxLatVel;
        c.avoidOffset += c.avoidVel * dt;
      }

      const steeredSideways = dt > 0 ? (c.avoidOffset - offsetBefore) / dt : 0;

      // Integrate lateral contact knockback / slide momentum damped by tire scrub, bounded inside barriers
      if (Math.abs(c.latKnockVel || 0) > 1e-4) {
        c.avoidOffset += c.latKnockVel * dt;
        const parked = c.recoveryPhase === 'pause' || c.recoveryPhase === 'turn'; // tyres no longer sliding: they bite
        c.latKnockVel *= Math.exp(-(parked ? 11 : 3.4) * dt);
        const [leftWallLat, rightWallLat] = this._getTrackWallBounds(spNow, c.s, c);
        const curLat = spNow.racingLine + c.avoidOffset;
        if (curLat > rightWallLat) {
          c.avoidOffset = rightWallLat - spNow.racingLine;
          this._knockedIntoWall(c, spNow, 1);
          c.latKnockVel = -Math.abs(c.latKnockVel) * 0.22;
        } else if (curLat < leftWallLat) {
          c.avoidOffset = leftWallLat - spNow.racingLine;
          this._knockedIntoWall(c, spNow, -1);
          c.latKnockVel = Math.abs(c.latKnockVel) * 0.22;
        }
        if (Math.abs(c.latKnockVel) < 0.03) c.latKnockVel = 0;
      }
      // The nose points where the car is really going: every sideways metre it steers shows as steering angle,
      // so it never slides across the road while facing straight ahead. (A knock is a slide and turns nothing.)
      const dAvoidDs = c.speed > 1.5 ? Math.max(-0.4, Math.min(0.4, steeredSideways / c.speed)) : 0;

      // C1-continuous cubic Catmull-Rom position & symmetric centered tangent -> continuous barrier clamp ONLY
      // (NO discontinuous isDisturbed boolean step clamp — eliminates 4.05 m off-track teleport/flicker!)
      const halfSpan = 2.6;
      const sp = spNow;
      const spBack = this.track.sampleSmoothAtS(c.s - halfSpan);
      const spAhead = this.track.sampleSmoothAtS(c.s + halfSpan);
      const [leftBound, rightBound] = this._getTrackWallBounds(sp, c.s, c);
      const [leftBoundB, rightBoundB] = this._getTrackWallBounds(spBack, wrapS(c.s - halfSpan, total), c);
      const [leftBoundA, rightBoundA] = this._getTrackWallBounds(spAhead, wrapS(c.s + halfSpan, total), c);
      const lat = Math.max(leftBound, Math.min(rightBound, sp.racingLine + c.avoidOffset));
      c.avoidOffset = lat - sp.racingLine;
      c.latNow = lat;
      const latB = Math.max(leftBoundB, Math.min(rightBoundB, inGridLane ? lat : spBack.racingLine + c.avoidOffset - dAvoidDs * halfSpan));
      const latA = Math.max(leftBoundA, Math.min(rightBoundA, inGridLane ? lat : spAhead.racingLine + c.avoidOffset + dAvoidDs * halfSpan));

      const kerbLift = this.track.getKerbHeightAt(c.s, lat, sp.hw, 0.90);
      c.kerbLift = kerbLift;
      const x = sp.x + sp.rx * lat;
      const y = sp.y + sp.ry * lat + kerbLift;
      const z = sp.z + sp.rz * lat;
      c.worldX = x;
      c.worldY = y;
      c.worldZ = z;

      const bx = spBack.x + spBack.rx * latB;
      const bz = spBack.z + spBack.rz * latB;
      const ax = spAhead.x + spAhead.rx * latA;
      const az = spAhead.z + spAhead.rz * latA;
      const pathYaw = Math.atan2(ax - bx, az - bz);

      // Smooth tangent pathYaw independently of spinAngle so c.yaw is 100% continuous across every spin threshold!
      if (c.yaw === null || c.pathYaw === null) {
        c.pathYaw = pathYaw;
        c.yaw = pathYaw + (c.spinAngle || 0);
      } else {
        const dyPath = wrapPi(pathYaw - c.pathYaw);
        const angAlpha = c.speed > 0.5 ? 1 - Math.exp(-16 * dt) : 0; // a standing car cannot turn its nose
        c.pathYaw = wrapPi(c.pathYaw + dyPath * angAlpha);
        c.yaw = c.pathYaw + (c.spinAngle || 0);
      }

      c.steerTarget = recoverySteerTarget !== null
        ? recoverySteerTarget
        : Math.abs(c.spinAngle || 0) > 0.08
          ? Math.max(-0.42, Math.min(0.42, -c.spinAngle * 0.65))
          : Math.max(-0.34, Math.min(0.34, curvNow * 4.4));
      if (wet?.yaw || wet?.counterSteer) {
        c.yaw += wet.yaw;
        c.steerTarget = Math.max(-0.36, Math.min(0.36, c.steerTarget + wet.counterSteer));
      }
      c.drsOpen = drsOpenNow;
      c.brakingVisual = decelNow > 10.5 || targetV < c.speed - 1.8 || slipSin > 0.22;
      const heavyDecel = Math.max(0, decelNow - 9.0);
      const aiHeat = heavyDecel * c.speed * 0.16;
      const aiCool = ((c.brakeTemp ?? 180) - 45) * (0.020 + c.speed * 0.00095);
      c.brakeTemp = Math.max(45, Math.min(1080, (c.brakeTemp ?? 180) + (aiHeat - aiCool) * dt));
    }
    void timeSec;
  }

  /** Sync Three.js car meshes, wheels, flaps & glowing brakes ONCE per rendered frame using final post-contact pose. */
  syncVisuals(dt, timeSec) {
    if (!this.visible) return;
    const steerAlpha = Math.min(1, dt * 12);
    for (const c of this.cars) {
      if (c.hidden || c.netControlled) continue;
      if (c.gridHold) {
        c.model.rainLightMat.emissiveIntensity = Math.sin(timeSec * 12 + c.gridSlot) > 0 ? 2.4 : 0.6;
        continue;
      }

      // Stand the car on the ground under its own four wheels (a steep, tight corner slopes differently at each one)
      const seat = this.track.seatCar(c.worldX, c.worldZ, c.yaw ?? 0, c.s, this._seat || (this._seat = {}));
      c.worldY = seat.y + (c.kerbLift || 0);
      c.pitch = -seat.pitch;
      c.roll = -seat.bank;
      c.model.placeWheels(seat.warp);
      c.model.root.position.set(c.worldX, c.worldY, c.worldZ);
      c.model.root.rotation.order = 'YXZ';
      c.model.root.rotation.y = c.yaw ?? 0;
      c.model.root.rotation.x = c.pitch ?? 0;
      c.model.root.rotation.z = c.roll ?? 0;

      // Crossfade sharp Pirelli sidewall lettering -> smooth high-speed blur ring on rivals too!
      if (c.model.sidewallBlurMat) {
        const blurFrac = Math.max(0, Math.min(1, (c.speed - 10) / 22));
        c.model.sidewallBlurMat.opacity = blurFrac;
        c.model.sidewallMat.opacity = 1.0 - blurFrac * 0.88;
      }

      // Visually turn front wheels into reverse/burnout flick lock, counter-steer a skid, or follow racing line!
      const targetSteer = c.steerTarget ?? 0;
      c.steerVisual = (c.steerVisual || 0) + (targetSteer - (c.steerVisual || 0)) * steerAlpha;

      const drsOpen = Boolean(c.drsOpen);
      if (c.model.drsFlap) {
        c.model.drsFlap.rotation.x = drsOpen ? -0.46 : 0;
      }
      c.model.setFrontFlaps(drsOpen);
      const inPitVis = c.pitPhase && c.pitPhase !== 'none';
      for (let w = 0; w < 4; w++) {
        c.model.wheelNodes[w].spinPivot.rotation.x = w < 2 ? c.spin : (c.rearSpin ?? c.spin);
        if (w < 2) c.model.steerWheel(w, c.steerVisual);
        if (w > 0 && c.model.sharedBrakeDisc) continue; // one disc material for the four wheels: the front sets it
        if (inPitVis) {
          c.model.brakeDiscMats[w].emissiveIntensity = 0;
        } else {
          const wTemp = w < 2 ? (c.brakeTemp ?? 180) : 45 + ((c.brakeTemp ?? 180) - 45) * 0.78;
          const glow = Math.max(0, Math.min(1, (wTemp - 640) / 420));
          c.model.brakeDiscMats[w].emissiveIntensity = Math.pow(glow, 2.3) * 4.4;
          c.model.brakeDiscMats[w].emissive.setHSL(0.012 + glow * 0.060, 1.0, 0.36 + glow * 0.24);
        }
      }
      if (c.pitRainLight !== null && c.pitRainLight !== undefined) {
        c.model.rainLightMat.emissiveIntensity = c.pitRainLight;
      } else {
        c.model.rainLightMat.emissiveIntensity = this.rain
          ? (Math.sin(timeSec*18 + (c.gridSlot || 0)) > 0 ? 5 : 1.6)
          : c.brakingVisual && Math.sin(timeSec * 22) > 0 ? 3.2 : 0.7;
      }
    }
  }

  update(dt, timeSec, playerPhys = null) {
    this.stepPhysics(dt, timeSec, playerPhys);
    this.syncVisuals(dt, timeSec);
  }
}

/** Records player's lap and plays back a translucent hologram of their Best Lap! */
export class GhostCar {
  constructor(scene, carbonMap) {
    this.model = new F1CarModel(carbonMap, { ghost: true });
    this.model.root.visible = false;
    scene.add(this.model.root);

    this.recording = [];
    this.bestFrames = null;
    this.sessionBestFrames = null;
    this.sampleAccum = 0;
  }

  /** Clear active recording and current-race ghost so a new race starts clean with no stale ghost */
  resetSession() {
    this.recording = [];
    this.sessionBestFrames = null;
    this.sampleAccum = 0;
    this.model.root.visible = false;
  }

  hide() {
    this.model.root.visible = false;
  }

  recordFrame(dt, lapTime, phys) {
    this.sampleAccum += dt;
    if (this.sampleAccum < 0.08) return; // 12.5 Hz smooth interpolation
    this.sampleAccum = 0;
    if (this.recording.length < 3600) {
      this.recording.push({
        t: lapTime,
        x: phys.x,
        y: phys.y,
        z: phys.z,
        yaw: phys.yaw,
        rp: phys.roadPitch,
        rb: phys.roadBank,
      });
    }
  }

  commitLap(isNewAllTimeBest, isNewSessionBest = isNewAllTimeBest) {
    if (this.recording.length > 20) {
      if (isNewAllTimeBest) this.bestFrames = this.recording;
      if (isNewSessionBest) this.sessionBestFrames = this.recording;
    }
    this.recording = [];
    this.sampleAccum = 0;
  }

  /** Export quantized compact flat array for localStorage (~28-40 KB per Interlagos lap) */
  exportBestFrames() {
    if (!this.bestFrames || this.bestFrames.length < 20) return null;
    const out = [];
    for (let i = 0; i < this.bestFrames.length; i++) {
      const f = this.bestFrames[i];
      out.push([
        Math.round(f.t * 100) / 100,
        Math.round(f.x * 100) / 100,
        Math.round(f.y * 100) / 100,
        Math.round(f.z * 100) / 100,
        Math.round(f.yaw * 1000) / 1000,
        Math.round(f.rp * 1000) / 1000,
        Math.round(f.rb * 1000) / 1000,
      ]);
    }
    return out;
  }

  /** Restore persisted ghost lap frames from localStorage */
  importBestFrames(arr) {
    if (!Array.isArray(arr) || arr.length < 20) {
      this.bestFrames = null;
      return;
    }
    this.bestFrames = arr.map((r) => ({
      t: Number(r[0]) || 0,
      x: Number(r[1]) || 0,
      y: Number(r[2]) || 0,
      z: Number(r[3]) || 0,
      yaw: Number(r[4]) || 0,
      rp: Number(r[5]) || 0,
      rb: Number(r[6]) || 0,
    }));
  }

  updatePlayback(lapTime, useSessionOnly = false) {
    const frames = useSessionOnly ? this.sessionBestFrames : (this.bestFrames || this.sessionBestFrames);
    if (!frames || frames.length < 2) {
      this.model.root.visible = false;
      return;
    }
    this.model.root.visible = true;
    let i = Math.min(frames.length - 2, Math.floor(lapTime / 0.08));
    while (i > 0 && frames[i].t > lapTime) i--;
    while (i < frames.length - 2 && frames[i + 1].t < lapTime) i++;
    const a = frames[i];
    const b = frames[i + 1];
    const f = Math.max(0, Math.min(1, (lapTime - a.t) / Math.max(1e-4, b.t - a.t)));
    this.model.root.position.set(
      a.x + (b.x - a.x) * f,
      a.y + (b.y - a.y) * f + 0.02,
      a.z + (b.z - a.z) * f
    );
    this.model.root.rotation.order = 'YXZ';
    let dy = b.yaw - a.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.model.root.rotation.y = a.yaw + dy * f;
    this.model.root.rotation.x = -(a.rp + (b.rp - a.rp) * f);
    this.model.root.rotation.z = -(a.rb + (b.rb - a.rb) * f);
  }
}
