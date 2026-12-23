import { rainAmount, waterAt, wetRubber, shelter } from '../track/rain.js';
import { CarDamage } from '../car/damage.js';
import { SURFACE, wrapS, seatOnWheels } from '../track/trackSpline.js';
import { isInPitWallSpan, getPitWallOffset, resolvePitConfig, isInPitWrapSpan } from '../track/pitLanePath.js';
import { isInMonacoOpenChicane, evaluateMonacoChicaneWalls } from '../track/monacoChicane.js';
import { isInMonzaOpenChicane, evaluateMonzaChicaneWalls, isTouchingMonzaSlalomBoard } from '../track/monzaChicane.js';

// Battery used per second (share of a full charge). Overtake brings extra lap energy, so it drains ~28% slower.
export const ERS_DRAIN = { boost: 0.110, overtake: 0.079 };

export const COMPOUNDS = {
  // Real 18-inch low-profile F1 slicks: distinct lap-time hierarchy (Soft fastest, Med ~+0.55s/L, Hard ~+1.05s/L)
  // & stint durability calibrated so Soft->Hard *just* makes 36 clean laps while overspinning favors Med->Hard!
  soft:   { id: 'soft',   label: 'C5 SOFT', peakMu: 2.08, peakAlpha: 0.102, peakKappa: 0.095, falloffE: 0.28, optTemp: 98,  wearRate: 1.00, color: '#ff2e3a' },
  medium: { id: 'medium', label: 'C4 MED',  peakMu: 1.97, peakAlpha: 0.108, peakKappa: 0.102, falloffE: 0.24, optTemp: 94,  wearRate: 0.63, color: '#ffd000' },
  hard:   { id: 'hard',   label: 'C3 HARD', peakMu: 1.87, peakAlpha: 0.115, peakKappa: 0.110, falloffE: 0.20, optTemp: 90,  wearRate: 0.45, color: '#f1f5f9' },
  intermediate: { id: 'intermediate', label: 'INTER', peakMu: 1.74, peakAlpha: 0.118, peakKappa: 0.115, falloffE: 0.22, optTemp: 75, wearRate: 0.82, color: '#22c55e', drainage: 42, minWater: 0.28 },
  wet: { id: 'wet', label: 'WET', peakMu: 1.54, peakAlpha: 0.128, peakKappa: 0.125, falloffE: 0.19, optTemp: 65, wearRate: 0.73, color: '#278aff', drainage: 62, minWater: 0.72 },
};

// 8-speed F1 seamless-shift gearbox tuned for Interlagos (322 km/h base, 342 km/h DRS+ERS)
const GEAR_RATIOS = [0, 3.15, 2.42, 1.94, 1.60, 1.35, 1.16, 1.01, 0.89];
const FINAL_DRIVE = 3.55;
const GEAR_TORQUE = [0, 0.90, 0.94, 0.98, 1.0, 1.0, 1.0, 1.0, 1.0];
const RUB_FRICTION = 0.6; // tyre sidewall dragging along a wall
const LEAN_FRICTION = 0.16; // the same, while only leaning on it

/**
 * How much of the speed driven into a wall is lost along it. A real knock (3 m/s and more in one step) costs the full
 * `hard` share. Leaning on the wall is hundreds of tiny knocks a second, each a few centimetres a second: those cost
 * far less, or steering against a barrier at 1.5 g braked the car at 0.9 g with the throttle wide open.
 */
function scrapeShare(hit, hard) {
  const t = clamp((hit - 0.5) / 2.5, 0, 1);
  return LEAN_FRICTION + (hard - LEAN_FRICTION) * t * t * (3 - 2 * t);
}
const WHEEL_RADIUS = 0.36; // 18-inch F1 wheel outer radius (720mm diameter)
const WHEEL_INERTIA_F = 2.4;
const WHEEL_INERTIA_R = 4.8; // includes reflected gearbox/halfshaft inertia!
const DAMAGE_PULL = 0.08; // how hard a one-sided front wing turns the car, for each unit of air pressure on it

// Exact peak-normalized Pacejka Magic Formula: hits 1.000 at u = 1.0 (NOT 2.17!)
// For C = 1.48, E = 0.28: tan((pi/2)/C) = 1.790 -> x_peak ≈ 2.095!
function magicNormalized(u, C = 1.48, E = 0.28) {
  const B = 2.095;
  const x = B * u;
  return Math.sin(C * Math.atan(x - E * (x - Math.atan(x))));
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function ramp(t) {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
}

// Water pressure rises with speed squared. Grooves raise the onset speed (m/s
// at full depth); worn tread loses drainage. Use ground speed, even under lockup.
function wetGrip(w, surf, compound, water, speed, dt) {
  // A lightly loaded inside wheel rides up first. Keep the influence small:
  // a loaded tyre also grows its footprint, so pressure isn't proportional to Fz.
  const pressure = 1 + 0.10 * clamp(w.fz / 4200 - 1, -1, 1);
  const onset = (compound.drainage || 23) * (1 - 0.16 * w.wear) * pressure;
  const lift = ramp((speed * Math.sqrt(water) - onset) / 36);
  // The wedge builds quickly but takes a few metres to drain after a pool.
  const tau = lift > w.aquaplaning ? 0.018 : 0.095;
  w.aquaplaning += (lift - w.aquaplaning) * (1 - Math.exp(-dt / tau));
  const film = ramp(water / 0.43);
  let grip;
  if (compound.id === 'wet') grip = 1 - 0.09 * water;
  else if (compound.id === 'intermediate') grip = 1 - 0.12 * water - 0.24 * ramp((water - 0.60) / 0.24);
  else grip = 1 - 0.44 * film - 0.28 * water;

  // White edge stripes are centred at
  // 0.953 * half-width (asphalt UV 0.0235); blend across the contact patch.
  const stripe = Math.abs(Math.abs(surf.lat) - 0.953 * surf.sample.hw);
  const paint = surf.surface === SURFACE.KERB ? 1 : 1 - ramp(stripe / 0.30);
  return grip * (1 - 0.32 * paint * film) * (1 - 0.68 * w.aquaplaning);
}

// One dial for how much the body leans under braking, power and cornering (1 = as tuned; 0.65 was tried and felt too little).
const BODY_LEAN = 1.0;
const BODY_PITCH_PIVOT_Z = 0.9;  // metres ahead of the car's centre: the point the body pitches about under load
const BODY_DRAWN_SQUAT = 0.55;   // the car model draws a negative heave at 55% (see F1CarModel.getVisualHeave)

/** 0..1 in, 0..1 out: steep at first, then flattening - like a suspension that stiffens the further it is pushed. */
function risingRate(u, c) {
  const x = clamp(u, 0, 1);
  return (x * (1 + c)) / (1 + c * x);
}

/**
 * How far the sprung body leans on its suspension for a given acceleration (radians).
 * Pitch is nose-up positive: under braking the nose dives (negative), under power the rear squats (positive).
 */
export function bodyPitchForAccel(ax) {
  return BODY_LEAN * (ax >= 0 ? 0.0085 * risingRate(ax / 15, 1.0) : -0.0125 * risingRate(-ax / 46, 1.5));
}

/** Roll is positive when the car's left side rises: the body leans towards the OUTSIDE of the corner. */
export function bodyRollForAccel(ay) {
  return BODY_LEAN * -Math.sign(ay) * 0.0175 * risingRate(Math.abs(ay) / 50, 1.0);
}

export class F1Physics {
  constructor(track) {
    this.track = track;
    this.setWeather('dry');
    this._applyTrackDrive();

    // 2025/2026 Ground-Effect F1 Physical Parameters
    this.mass = 798;        // kg
    this.g = 9.81;
    this.wheelbase = 3.60;  // m
    this.a = 1.68;          // CG to front axle (m) -> ~53.3% rear static weight
    this.b = 1.92;          // CG to rear axle (m)
    this.halfTrackF = 0.83; // m
    this.halfTrackR = 0.82; // m
    this.cgHeight = 0.28;   // m
    this.iz = 1040;         // Centralized carbon F1 monocoque yaw inertia kg*m^2 (zero rally pendulum!)
    this.rho = 1.13;        // São Paulo 780m altitude slightly thinner air (~92% sea-level!)
    this.refArea = 1.42;    // m^2

    // Live tunable car setup (user-validated Interlagos F1 baseline!)
    this.setup = {
      handling: 'simfun',   // 'simfun' | 'pro'
      compound: 'soft',     // key in COMPOUNDS
      frontWingPct: 45,     // 36..52% aero balance (higher = sharper turn-in / more oversteer)
      brakeBiasPct: 58,     // 50..64% front brake torque bias (keeps fronts locking before rears!)
      arbFrontPct: 54,      // 35..65% roll stiffness front share (higher = more stable rear)
      diffLockPct: 60,      // 40..95% on-throttle rear diff lock
      steerSensPct: 100,    // 40..180% steering sensitivity (keyboard ramp/rate & gamepad linearity)
      tcLevel: 1,           // 0 OFF, 1 LOW, 2 MED
      absLevel: 1,          // 0 OFF (Aero-Realistic), 1 LOW (default!)
      gearbox: 'hybrid',    // 'hybrid' (Auto + Space override) | 'manual' (Space only)
      tireWearRate: 1,      // 0 OFF, 1 REAL (~12L Soft cliff), 2 FAST (2x sprint strategy!)
    };

    this.wheels = [
      this._makeWheel('FL',  this.a, -this.halfTrackF, true),
      this._makeWheel('FR',  this.a,  this.halfTrackF, true),
      this._makeWheel('RL', -this.b, -this.halfTrackR, false),
      this._makeWheel('RR', -this.b,  this.halfTrackR, false),
    ];

    this.damage = new CarDamage(); // stays through resetAtS(): only a repair clears it
    this.resetAtS(track.defaultTeleportS ?? 4282); // Start slightly behind Start/Finish line on grid P1!
  }

  /**
   * How the car is set up for this track (`drive` in the track's data file). A track without one drives exactly as
   * before: the original gearbox, drag and brakes.
   */
  _applyTrackDrive() {
    const d = this.track?.def?.drive || {};
    this.gearRatios = d.gears || GEAR_RATIOS;
    this.gearTorque = d.gearTorque || GEAR_TORQUE;
    this.dragMul = d.drag ?? 1;
    this.brakeMul = d.brake ?? 1;
    this.powerMul = d.power ?? 1;
    this.downforceMul = d.downforce ?? 1;
    this.gripMul = d.grip ?? 1; // how much the surface itself holds (tyres on this circuit's asphalt)
  }

  setWeather(key) {
    this.weather = key;
    this.rain = rainAmount(key);
  }

  setTrack(newTrack) {
    this.track = newTrack;
    this._applyTrackDrive();
    this.resetAtS(newTrack.defaultTeleportS ?? 0);
  }

  /** Puts the car flat on the road where it stands (used while the game drives it: pit lane, cool-down lap). */
  sitOnRoad() {
    const seat = this.track.seatCar(this.x, this.z, this.yaw, this.trackS, this._seat || (this._seat = {}));
    this._seatLift = seat.y - this.y;
    this.y = seat.y;
    this.roadPitch = seat.pitch;
    this.roadBank = seat.bank;
    this.roadWarp = seat.warp;
  }

  _makeWheel(name, lx, lz, isFront) {
    return {
      name,
      lx, // longitudinal offset from CG (+ front, - rear)
      lz, // lateral offset from CG (- left, + right)
      isFront,
      omega: 0,
      spinAngle: 0,
      steerAngle: 0,
      fz: 1960,
      fx: 0,
      fy: 0,
      alpha: 0,      // slip angle rad
      kappa: 0,      // longitudinal slip ratio
      slipMag: 0,    // combined normalized slip
      temp: 92,      // °C (starts warmed from tire blankets!)
      wear: 0,       // 0 = brand new (100% life), 1 = completely worn (0% life)
      brakeTemp: 180,// °C (glows > 640°C!)
      lockup: 0,     // 0..1
      wheelspin: 0,  // 0..1
      skidIntensity: 0,
      surface: SURFACE.ASPHALT,
      rumble: 0,
      bumpY: 0,
      worldX: 0,
      worldY: 0,
      worldZ: 0,
    };
  }

  resetAtS(sMeters, initialSpeedKmh = 0, latOffset = -1.6) {
    const sample = this.track.sampleSmoothAtS(sMeters);
    this.x = sample.x + sample.rx * latOffset;
    this.z = sample.z + sample.rz * latOffset;
    this.y = sample.y + sample.ry * latOffset;
    this.yaw = Math.atan2(sample.fx, sample.fz);

    const v = initialSpeedKmh / 3.6;
    this.vx = Math.sin(this.yaw) * v;
    this.vz = Math.cos(this.yaw) * v;
    this.yawRate = 0;

    // Local velocity & acceleration telemetry
    this.vLong = v;
    this.vLat = 0;
    this.speed = v;
    this.speedKmh = initialSpeedKmh;
    this.axBody = 0;
    this.ayBody = 0;
    this.axFilt = 0;
    this.ayFilt = 0;
    this.beta = 0; // chassis sideslip angle (rad)

    // Visual chassis suspension state
    this.pitch = 0;
    this.roll = 0;
    this.heave = 0;
    this._baseHeave = 0; // ride height before the pitch pivot is taken into account (see step 11)
    // The two parts of the body's tilt (see step 11): geometric kerb tilt, and lean under load with its own spring
    this._kerbPitch = 0;
    this._kerbRoll = 0;
    this._loadPitch = 0;
    this._loadPitchVel = 0;
    this._loadRoll = 0;
    this._loadRollVel = 0;
    this.roadPitch = Math.asin(clamp(sample.fy, -0.4, 0.4));
    this.roadBank = sample.bank;
    this.roadWarp = 0;  // twist of the road under the four wheels (see TrackSpline.seatCar); for drawing only
    this._seatLift = 0; // how far the middle of the car sits above the road right below it; for drawing only

    // Powertrain state
    this.gear = initialSpeedKmh > 10 ? this._idealGearForSpeed(v) : 1;
    this.rpm = initialSpeedKmh > 10 ? this._rpmFromWheelSpeed(v / WHEEL_RADIUS, this.gear) : 4400;
    this.turboBoost = 0;
    this.prevTurboBoost = 0;
    this.prevThrottle = 0;
    this.boostLiftTimer = 0;
    this.shiftCooldown = 0;
    this.manualHoldTimer = 0;
    this.upshiftTimer = 0;
    this.fourthHandover = 0;
    this.downshiftTimer = 0;
    this.backfireTimer = 0;
    this.reverseHoldTimer = 0;
    this.limiterCut = false;

    // 2026 FIA Active Aero (Straight / Corner Mode), Boost Mode & Overtake Mode (<1.0s override!)
    this.ersEnergy = 1.0; // 0..1
    this.ersActive = false;
    this.drsAvailable = false;       // Straight Mode zone available (ANY driver, NO <1s gap!)
    this.drsActive = false;          // Straight Mode OPEN (both front & rear wing flaps flat!)
    this.drsRequested = false;
    this.drsRaceAllowed = true;      // Active Aero SM is open to all drivers on designated straights
    this.drsLockReason = '';
    this.overtakeAvailable = false;  // 2026 Overtake Mode armed (<1.0s behind car ahead, Lap 2+ in GP)
    this.overtakeActive = false;     // True while deploying W inside Overtake Mode override!
    this.overtakeLockReason = '';    // 'LAP 1' on GP Lap 1 before Overtake unlocks
    this.ersDeployKw = 0;            // Live extra MGU-K deployment kW for telemetry/tests
    this.launchQualityTimer = 0;
    this.launchGripBonus = 0;
    this.launchMuMod = 0;
    this.launchControlTimer = 0; // Active on standing starts (blocks low-speed 180° flick-spin recovery!)
    this.flickSpinActive = false;
    this.headingAlign = 1.0;     // cos(angle) vs track forward tangent (+1 straight, -1 wrong-way)
    this._flickSpinDir = 0;
    this._flickCatchTimer = 0;
    this.offWheelCount = 0;
    this.slipstream = 0;        // 0..1 smoothed aerodynamic wake intensity
    this.slipstreamTarget = 0;  // 0..1 raw geometric wake behind nearest car ahead
    this.dirtyAir = 0;          // 0..1 cornering front-downforce wash intensity
    this.avgTireWear = 0;
    this.maxTireWear = 0;
    this._cliffWarned = false;

    // Controls
    this.steerInput = 0;
    this.steerAngle = 0; // road-wheel center angle rad
    this._kbSteerHold = 0;
    this._kbSteerVel = 0;
    this.throttle = 0;
    this.brake = 0;

    // Balance telemetry: negative = UNDERSTEER, positive = OVERSTEER
    this.balanceIndex = 0;
    this.frontSlipDeg = 0;
    this.rearSlipDeg = 0;
    this.frontScrubAudio = 0;
    this.rearHowlAudio = 0;
    this.wheelspinAudio = 0;
    this.wheelspinAmount = 0;
    this.rearSpinSlipVel = 0;
    this.rearSpinPan = 0;
    this.tcCut = 0;
    this.lockupAudio = 0;
    this.gravelAudio = 0;
    this.frontLoadPan = 0;
    this.kerbRumbleAudio = 0;
    this.kerbRumbleLeft = 0;
    this.kerbRumbleRight = 0;
    this.kerbRumbleFront = 0;
    this.kerbRumbleRear = 0;
    this.kerbHeightMax = 0;
    this.kerbToothPitch = 0.85;
    this.kerbType = null;
    this.kerbStraddle = 0;
    this.kerbPlankStrike = 0;
    this.kerbPan = 0;
    this.kerbWheelFrac = 0;
    this.sparkIntensity = 0;
    this.downforceKg = 0;
    this.barrierHit = 0;
    this.offTrack = false;
    this.currentSurface = SURFACE.ASPHALT;

    // Track projection & lap timing state
    this.trackS = wrapS(sMeters, this.track.totalLength);
    this.prevTrackS = this.trackS;
    this.trackLat = latOffset;

    for (const w of this.wheels) {
      w.omega = v / WHEEL_RADIUS;
      w.alpha = 0;
      w.kappa = 0;
      w.slipMag = 0;
      w.lockup = 0;
      w.wheelspin = 0;
      w.skidIntensity = 0;
      w.rumble = 0;
      w.bumpY = 0;
      w.rub = 0;
      w.surface = SURFACE.ASPHALT;
      w.aquaplaning = 0;
      w.temp = COMPOUNDS[this.setup.compound]?.drainage ? COMPOUNDS[this.setup.compound].optTemp : 93;
      w.brakeTemp = 200;
    }
    this._updateWheelWorldPositions();
  }

  /** Fit a brand-new set of tires straight out of tire blankets (100% life, 92°C) */
  resetTires(tempC = 92) {
    for (const w of this.wheels) {
      w.wear = 0;
      w.aquaplaning = 0;
      w.temp = tempC;
      w.lockup = 0;
      w.wheelspin = 0;
      w.skidIntensity = 0;
    }
    this.avgTireWear = 0;
    this.maxTireWear = 0;
    this._cliffWarned = false;
  }

  /**
   * Compute aerodynamic slipstream / dirty-air wake intensity (0..1) from rival cars ahead.
   * Expanding wake cone: 4.8 m -> 48 m behind lead car, widening from 1.7 m to 3.1 m half-width!
   */
  updateAeroWake(rivalCars, active = true) {
    if (!active || !rivalCars || !rivalCars.length || this.speed < 18) {
      this.slipstreamTarget = 0;
      return;
    }
    const total = this.track.totalLength;
    let bestWake = 0;
    for (let i = 0; i < rivalCars.length; i++) {
      const c = rivalCars[i];
      if (!c || c.gridHold || c.inPit || c.speed < 14) continue;
      let ds = c.s - this.trackS;
      if (ds < 0) ds += total;
      if (ds < 4.8 || ds > 48.0) continue;

      const spC = this.track.sampleAtS(c.s);
      const cLat = spC.racingLine + (c.avoidOffset || 0);
      const latSep = Math.abs(this.trackLat - cLat);
      const coneHalfW = 1.65 + (ds / 48.0) * 1.45;
      if (latSep > coneHalfW * 1.45) continue;

      // Longitudinal ramp-in & wake decay (peaks ~7..18 m right behind diffuser, tapers cleanly to 48 m)
      const rampIn = clamp((ds - 4.8) / 2.7, 0, 1);
      const tFade = clamp((ds - 15.0) / 33.0, 0, 1);
      const longFade = 1 - tFade * tFade * (3 - 2 * tFade);
      const sigma = coneHalfW * 0.56;
      const latWeight = Math.exp(-0.5 * (latSep / sigma) * (latSep / sigma));
      const leadSpdWeight = clamp((c.speed - 14) / 36, 0, 1);
      const wake = rampIn * longFade * latWeight * leadSpdWeight;
      if (wake > bestWake) bestWake = wake;
    }
    this.slipstreamTarget = clamp(bestWake, 0, 1);
  }

  /** Authentic Pirelli slick grip curve vs wear (0 = fresh, 0.65 = degradation cliff, 1 = carcass) */
  _tireWearGripFactor(wear) {
    const w = clamp(wear || 0, 0, 1);
    if (w < 0.08) {
      // Fresh mold-release scrub-in -> tiny +0.8% peak bite on early laps
      return 1.0 + (w / 0.08) * 0.008;
    }
    if (w < 0.65) {
      // Progressive stint degradation (~-10% grip across main stint life)
      const t = (w - 0.08) / 0.57;
      return 1.008 - t * 0.103;
    }
    // Pirelli thermal cliff past 65% wear (drops noticeably from 0.905 -> 0.720)
    const c = (w - 0.65) / 0.35;
    return 0.905 - (0.065 * c + 0.120 * c * c);
  }

  _idealGearForSpeed(v) {
    for (let g = 1; g <= 8; g++) {
      const rpm = this._rpmFromWheelSpeed(v / WHEEL_RADIUS, g);
      if (rpm < 11800) return g;
    }
    return 8;
  }

  _rpmFromWheelSpeed(omegaAvg, gear) {
    const gr = gear === -1 ? 2.85 : this.gearRatios[clamp(gear, 1, 8)];
    const ratio = gr * FINAL_DRIVE;
    return clamp(Math.abs(omegaAvg) * ratio * (60 / (2 * Math.PI)), 4200, 13400);
  }

  _engineTorque(rpm, throttle) {
    // 1.6L V6 Hybrid Turbo torque curve peaking around 8,800 - 11,800 RPM (~640 kW ICE)
    const n = clamp((rpm - 4000) / 8600, 0, 1);
    const shape = 0.62 + 0.42 * Math.sin(n * Math.PI * 0.88) - 0.14 * Math.max(0, (rpm - 12200) / 1000);
    const maxIceNm = 535;
    const boostMult = 0.72 + 0.28 * this.turboBoost;
    const drive = maxIceNm * shape * boostMult * throttle;
    const engineBrake = (1 - throttle) * (48 + 0.0045 * rpm);
    return drive - engineBrake;
  }

  /**
   * Turn the driver's steering input into the steering-wheel position (steerInput) and the road-wheel angle
   * (steerAngle). Shared by the full simulation step and by the grid hold before the start.
   */
  _conditionSteering(dt, rawSteer, usingGamepad, isPro, vAbs) {
    // Authentic speed-curved F1 steering rack: ~20° at slow hairpin -> ~8.9° @ 120 km/h -> ~4.9° @ 215 km/h -> ~3.1° @ 310 km/h
    const baseLock = clamp(0.35 / (1 + Math.pow(vAbs / 29, 1.55)), 0.052, 0.35);
    // Unlock full physical rack travel when counter-steering out of a slide so snaps up to ~18° are genuinely catchable!
    const counterSteering = rawSteer * this.beta > 0 && Math.abs(this.beta) > 0.06;
    const rackLimit = counterSteering ? Math.max(baseLock, Math.min(0.36, Math.abs(this.beta) + 0.14)) : baseLock;
    // Some tracks need a special rack with more lock for their hairpins. It only adds angle at low speed.
    const slow = clamp((24 - vAbs) / 12, 0, 1);
    const extraLock = (this.track?.def?.drive?.hairpinLock || 0) * slow * slow * (3 - 2 * slow);
    const maxLock = rackLimit * (usingGamepad || isPro ? 1.22 : 1.0) + extraLock;
    const sens = clamp((this.setup.steerSensPct ?? 100) / 100, 0.40, 1.80);
    const reversingSteer = rawSteer * this.steerInput < -0.02;
    if (usingGamepad) {
      // Scale gamepad non-linear center curve & filter rate by Steering Sensitivity (40% = gentle center, 180% = sharper)
      const shaped = Math.sign(rawSteer) * Math.pow(Math.abs(rawSteer), 1 / Math.sqrt(sens));
      const rate = (Math.abs(rawSteer) > 0.02 ? 24 : 26) * clamp(sens, 0.65, 1.45);
      this.steerInput += (shaped - this.steerInput) * Math.min(1, dt * rate);
      this._kbSteerHold = 0;
    } else {
      // Progressive dual-stage keyboard ramp scaled live by Steering Sensitivity slider (40%..180%, default 100%):
      // micro-taps stay smooth & precise, holding ramps to full hairpin lock, and counter-steer stays responsive!
      const pressing = Math.abs(rawSteer) > 0.02;
      if (pressing) {
        this._kbSteerHold = Math.min(1, (this._kbSteerHold || 0) + dt * (reversingSteer ? 7.5 : 4.8) * (0.55 + 0.45 * sens));
      } else {
        this._kbSteerHold = Math.max(0, (this._kbSteerHold || 0) - dt * 5.2 * (0.65 + 0.35 * sens));
      }
      const holdEase = (this._kbSteerHold || 0) * (this._kbSteerHold || 0);
      const speedTrim = clamp(1 - vAbs * 0.0042, 0.62, 1.0);
      const turnRate = (reversingSteer ? 14.8 : (4.8 + holdEase * 6.8)) * speedTrim * sens;
      const returnRate = 9.6 * (0.78 + 0.22 * Math.abs(this.steerInput)) * (0.65 + 0.35 * sens);
      const targetRate = pressing ? turnRate : returnRate;
      const stepDelta = (rawSteer - this.steerInput) * Math.min(1, dt * targetRate);
      // Smooth rate-of-change eliminates infinite initial jerk on key press/release!
      const desiredVel = stepDelta / Math.max(1e-4, dt);
      const velSmooth = 28 * clamp(0.65 + 0.35 * sens, 0.72, 1.45);
      this._kbSteerVel = (this._kbSteerVel || 0) + (desiredVel - (this._kbSteerVel || 0)) * Math.min(1, dt * velSmooth);
      this.steerInput = clamp(this.steerInput + this._kbSteerVel * dt, -1, 1);
      if (!pressing && Math.abs(this.steerInput) < 0.002 && Math.abs(this._kbSteerVel) < 0.02) {
        this.steerInput = 0;
        this._kbSteerVel = 0;
      }
    }

    // Oversteer-ONLY pneumatic trail counter-steer assist (lets tail step out smoothly, recovers crisply when releasing steering!)
    let selfAlign = 0;
    const absBeta = Math.abs(this.beta);
    const releasingWheel = Math.abs(rawSteer) < 0.08;
    const isRearSliding = absBeta > (releasingWheel ? 0.055 : 0.072) && (releasingWheel || this.rearSlipDeg > this.frontSlipDeg + 0.4);
    if (!isPro && !this.flickSpinActive && vAbs > 12 && isRearSliding) {
      const thresh = releasingWheel ? 0.055 : 0.072;
      const excessBeta = Math.sign(this.beta) * (absBeta - thresh);
      const slipAssist = usingGamepad ? 0.24 : (releasingWheel ? 0.72 : 0.60);
      selfAlign = clamp(excessBeta * slipAssist, -0.24, 0.24);
    }
    this.steerAngle = clamp(this.steerInput * maxLock + selfAlign, -0.44 - extraLock, 0.44 + extraLock);
  }

  /** How much more the inside front wheel turns than the outside one. */
  _ackermannSplit() {
    return 0.08 * this.steerAngle * Math.abs(this.steerAngle);
  }

  /**
   * Steering only, with the car held still: used on the grid while the start lights count down, so the front wheels,
   * the steering wheel and the driver's hands answer the controls even though nothing else is simulated yet.
   */
  steerOnly(dt, controls) {
    const rawSteer = clamp(controls.steer || 0, -1, 1);
    this._conditionSteering(dt, rawSteer, Boolean(controls.gamepad), this.setup.handling === 'pro', Math.hypot(this.vx, this.vz));
    const ackermann = this._ackermannSplit();
    for (const w of this.wheels) {
      w.steerAngle = w.isFront ? this.steerAngle + (w.lz < 0 ? -ackermann : ackermann) : 0;
    }
  }

  /**
   * The wheel that takes a wall contact, or null when the bodywork does. (nx, nz) points into the wall and (lx, lz) is
   * the part of the car that went deepest. The wheels stick out furthest, and a wing tip bends a little: if a wheel is
   * within a hand's width of the wall too, the wheel is what rubs.
   */
  _wheelOnWall(fx, fz, rx, rz, nx, nz, lx, lz) {
    const reach = (a, b) => (fx * a + rx * b) * nx + (fz * a + rz * b) * nz;
    const deepest = reach(lx, lz);
    let best = null;
    let bestReach = deepest - 0.12;
    for (const w of this.wheels) {
      const r = reach(w.isFront ? 1.72 : -1.94, Math.sign(w.lz) * (w.isFront ? 1.02 : 1.05));
      if (r > bestReach) {
        bestReach = r;
        best = w;
      }
    }
    return best;
  }

  /**
   * A wheel rubs along a wall: no crash, but the car is upset. The push goes in at that wheel, so a front wheel turns
   * the nose away from the wall and a rear wheel turns it in. The tyre drags on the wall, and loses some of its hold
   * on the road for a moment. A wheel carrying much of the car's weight unsettles it more than a light one.
   */
  _rubWall(w, vOut, nx, nz, tireWall) {
    const bounce = tireWall ? 0.08 : 0.12;
    const hit = vOut * (1 + bounce);
    this.vx -= nx * hit;
    this.vz -= nz * hit;
    const along = Math.hypot(this.vx, this.vz);
    const drag = Math.min(0.12 * along, scrapeShare(hit, RUB_FRICTION) * hit);
    if (along > 0.1) {
      this.vx *= 1 - drag / along;
      this.vz *= 1 - drag / along;
    }
    const side = Math.sign(w.lz); // which side of the car is against the wall
    const kick = side * (w.lx - RUB_FRICTION * Math.sign(this.vLong || 1)) * hit * 0.12 * this.loadOn(w);
    this.yawRate = clamp(this.yawRate * 0.85 + clamp(kick, -0.9, 0.9), -2.6, 2.6);
    this.rubWheel(w, vOut);
    this.barrierHit = vOut > 0.3 ? clamp(vOut / 26, 0.05, 0.32) : 0;
  }

  /** How much of the car this wheel carries compared with the other three: 1 is an even share. */
  loadOn(w) {
    const mean = this.wheels.reduce((sum, o) => sum + o.fz, 0) / 4;
    return clamp(w.fz / Math.max(1, mean), 0.5, 1.6);
  }

  /** A wheel was knocked sideways at `speed` m/s: it holds the road less well for a moment. */
  rubWheel(w, speed) {
    w.rub = Math.max(w.rub || 0, clamp(speed / 5, 0, 1));
  }

  /** Where and how hard the wall was struck, for the dust and pieces and for the damage. */
  _noteWallStrike(speed, lx, lz, nx, nz, kind) {
    if (speed <= 0.4) return;
    const w = this.wallStrike || (this.wallStrike = {});
    if (w.fresh && speed <= w.speed) return;
    w.fresh = true;
    w.speed = speed;
    w.x = this.x + Math.sin(this.yaw) * lx + nx * 0.9;
    w.z = this.z + Math.cos(this.yaw) * lx + nz * 0.9;
    w.ahead = lx;
    w.right = lz;
    w.nx = -nx;
    w.nz = -nz;
    w.kind = kind;
  }

  /** Step physics by fixed substep dt (recommended 1/240s) */
  step(dt, controls) {
    const compound = COMPOUNDS[this.setup.compound] || COMPOUNDS.soft;
    const isPro = this.setup.handling === 'pro';

    // 1. Condition driver controls
    const rawThrottle = clamp(controls.throttle || 0, 0, 1);
    const rawBrake = clamp(controls.brake || 0, 0, 1);
    const rawSteer = clamp(controls.steer || 0, -1, 1); // -1 = LEFT, +1 = RIGHT
    const usingGamepad = Boolean(controls.gamepad);

    // Smooth pedal transients slightly for keyboard playability
    const pedalRate = usingGamepad ? 28 : 14;
    this.throttle += (rawThrottle - this.throttle) * Math.min(1, dt * pedalRate);
    this.brake += (rawBrake - this.brake) * Math.min(1, dt * (usingGamepad ? 30 : 16));

    const vAbs = Math.hypot(this.vx, this.vz);
    this._conditionSteering(dt, rawSteer, usingGamepad, isPro, vAbs);

    // 2. 2026 FIA Active Aero (Straight Mode / Corner Mode) — available to EVERY driver on designated straights (NO <1s gap!)
    const hurt = this.damage.effects;
    this.drsAvailable = this.track.isInDrsZone(this.trackS) && vAbs > 36 && hurt.straightMode;
    if (this.launchQualityTimer > 0) {
      this.launchQualityTimer = Math.max(0, this.launchQualityTimer - dt);
      if (this.launchQualityTimer === 0) {
        this.launchGripBonus = 0;
        this.launchMuMod = 0;
      }
    }
    if (this.launchControlTimer > 0) {
      this.launchControlTimer = vAbs > 28 ? 0 : Math.max(0, this.launchControlTimer - dt);
    }
    if (this._flickCatchTimer > 0) {
      this._flickCatchTimer = Math.max(0, this._flickCatchTimer - dt);
    }
    if (controls.drsToggle) {
      if (this.drsAvailable) this.drsRequested = !this.drsRequested;
    }
    // Safety rule: Active Aero snaps back from Straight Mode -> Corner Mode immediately on braking or leaving SM zone
    if (this.brake > 0.08 || !this.drsAvailable) {
      this.drsRequested = false;
    }
    this.drsActive = this.drsRequested && this.drsAvailable;

    // 2026 Power Unit: Boost Mode (W anywhere) + Overtake Mode (W when <1.0s ahead -> extra +0.5 MJ energy & full 350 kW override!)
    this.ersHeld = Boolean(controls.ers); // the boost key itself, whether or not it deploys (the driver's thumb shows it)
    const wantErs = Boolean(controls.ers) && this.throttle > 0.25 && this.ersEnergy > 0.015;
    this.ersActive = wantErs;
    this.overtakeActive = wantErs && this.overtakeAvailable;
    if (this.ersActive) {
      const drainRate = this.overtakeActive ? ERS_DRAIN.overtake : ERS_DRAIN.boost;
      this.ersEnergy = Math.max(0, this.ersEnergy - dt * drainRate);
    } else if (this.brake > 0.1 && vAbs > 15) {
      const harvestRate = this.overtakeAvailable ? 0.132 : 0.112;
      this.ersEnergy = Math.min(1, this.ersEnergy + dt * harvestRate * this.brake);
    } else {
      this.ersEnergy = Math.min(1, this.ersEnergy + dt * 0.014);
    }

    // 3. Body frame basis vectors (yaw = 0 faces +Z, right is cross(forward, up) = (-cos, 0, sin))
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const fwdX = sinY;
    const fwdZ = cosY;
    // Right vector in Three.js Y-up: cross((sinY, 0, cosY), (0, 1, 0)) = (-cosY, 0, sinY)
    const rgtX = -cosY;
    const rgtZ = sinY;

    // Body-local velocity (vLong > 0 forward, vLat > 0 moving RIGHT)
    this.vLong = this.vx * fwdX + this.vz * fwdZ;
    this.vLat = this.vx * rgtX + this.vz * rgtZ;
    this.speed = Math.hypot(this.vLong, this.vLat);
    this.speedKmh = this.speed * 3.6;
    this.beta = this.speed > 2.5 ? Math.atan2(this.vLat, Math.abs(this.vLong) + 0.5) : 0;

    // 4. Track projection & gravity on slope/banking + vertical crest/dip compression
    const proj = this.track.projectPoint(this.x, this.z, this.trackS);
    this.prevTrackS = this.trackS;
    this.trackS = proj.s;
    this.trackLat = proj.lat;
    const s = proj.sample;

    // Align road slope & banking into car's local frame (for the forces; how the car is drawn on the slope is worked out from its wheels below)
    const alignFwd = fwdX * s.fx + fwdZ * s.fz;
    this.headingAlign = alignFwd;
    const alignRgt = rgtX * s.fx + rgtZ * s.fz;
    const roadSlopeFwd = alignFwd * s.fy + (fwdX * s.rx + fwdZ * s.rz) * s.ry;
    const roadSlopeRgt = alignRgt * s.fy + (rgtX * s.rx + rgtZ * s.rz) * s.ry;
    this.y = proj.groundY + this._seatLift;

    // Vertical crest/dip dynamic g-force (cresting Senna S unloads tires; dipping Mergulho compresses!)
    const verticalCurveAccel = clamp(this.vLong * this.vLong * s.pitchRate * alignFwd, -4.5, 5.5);

    // 5. Ground-effect Aerodynamics + Slipstream Tow / Dirty Air Wake!
    const wakeRate = this.slipstreamTarget > this.slipstream ? 5.2 : 6.8;
    this.slipstream += (this.slipstreamTarget - this.slipstream) * Math.min(1, dt * wakeRate);
    this.dirtyAir = this.slipstream * clamp(Math.abs(this.ayFilt) / 14.0, 0, 1);

    const q = 0.5 * this.rho * this.refArea * this.vLong * Math.abs(this.vLong);
    const clTotal = 4.35 * this.downforceMul;
    const baseFrontShare = this.setup.frontWingPct / 100;
    // Pitching nose down under braking increases front aero share (+2.8%), squatting under throttle reduces it!
    const pitchAeroShift = clamp(-this.axFilt * 0.0014, -0.030, 0.030);
    const frontAeroShare = clamp(baseFrontShare + pitchAeroShift, 0.34, 0.55);

    // 2026 Active Aero Straight Mode flattens BOTH front (-28%) AND rear (-30%) wing flaps to preserve aero balance!
    // Dirty air strips more front-wing downforce (-11%) than rear (-5%) -> authentic cornering understeer in wake!
    const smFrontFactor = this.drsActive ? 0.72 : 1.0;
    const smRearFactor = this.drsActive ? 0.70 : 1.0;
    const rawDfFront = Math.max(0, q * clTotal * frontAeroShare * smFrontFactor * (1 - 0.11 * this.slipstream)) * hurt.frontDf;
    const rawDfRear = Math.max(0, q * clTotal * (1 - frontAeroShare) * smRearFactor * (1 - 0.05 * this.slipstream)) * hurt.rearDf;
    const rawTotalDf = rawDfFront + rawDfRear;

    // Ground-effect center-floor / skid-plank straddling over raised kerbs:
    // Painted (8mm) & low (24-32mm) kerbs clear below dynamic ride height -> zero instability!
    // Tall/extreme kerbs (55-98mm) passing under the middle of the car break Venturi floor seal & unload the rear axle!
    const centerKerbH = typeof this.track.getKerbHeightAt === 'function'
      ? this.track.getKerbHeightAt(proj.s, proj.lat, s.hw, 0.44)
      : 0;
    const plankClearance = clamp(0.042 - rawTotalDf / 1150000, 0.024, 0.042);
    const plankStrikeNow = clamp((centerKerbH - plankClearance) / 0.054, 0, 1);
    const plankRate = plankStrikeNow > (this.kerbPlankStrike || 0) ? 44 : 18;
    this.kerbPlankStrike = (this.kerbPlankStrike || 0) + (plankStrikeNow - (this.kerbPlankStrike || 0)) * Math.min(1, dt * plankRate);
    const isProMode = this.handlingMode === 'pro';
    const dfFront = rawDfFront * (1 - this.kerbPlankStrike * (isProMode ? 0.14 : 0.09));
    const dfRear = rawDfRear * (1 - this.kerbPlankStrike * (isProMode ? 0.34 : 0.22));
    const totalDf = dfFront + dfRear;
    this.downforceKg = totalDf / this.g;

    // 2026 Straight Mode dual-wing low-drag (-34% cd: 0.88 -> 0.58) stacked with slipstream tow (-17%)!
    const baseCd = this.drsActive ? 0.58 : 0.88;
    const cd = baseCd * (1 - 0.17 * this.slipstream);
    const dragForce = q * cd * this.dragMul * hurt.drag;

    // 6. Dynamic 4-Wheel Vertical Load Transfer (plus rear unloading onto the skid plank when straddling tall kerbs!)
    const effectiveG = Math.max(3.5, this.g + verticalCurveAccel);
    const staticFront = this.mass * effectiveG * (this.b / this.wheelbase);
    const staticRear = this.mass * effectiveG * (this.a / this.wheelbase);

    // Longitudinal weight transfer: braking (axFilt < 0) shifts load FORWARD!
    const dFzLong = (this.mass * this.axFilt * this.cgHeight) / this.wheelbase;
    const rearPlankUnload = 1 - this.kerbPlankStrike * (isProMode ? 0.22 : 0.13);
    const fzFrontAxle = Math.max(400, staticFront + dfFront - dFzLong);
    const fzRearAxle = Math.max(340, (staticRear + dfRear + dFzLong) * rearPlankUnload);

    // Lateral weight transfer split by Anti-Roll Bar balance!
    // Positive ayFilt (accelerating RIGHT, i.e., turning RIGHT) loads LEFT outside wheels (-lz)!
    // Wait: centripetal force to RIGHT (+rgt) causes inertial roll to LEFT (-rgt) -> LEFT tire gets MORE load!
    const totalLatTransfer = (this.mass * this.ayFilt * this.cgHeight) / (this.halfTrackF + this.halfTrackR);
    const arbFront = this.setup.arbFrontPct / 100;
    const dFzLatF = totalLatTransfer * arbFront;
    const dFzLatR = totalLatTransfer * (1 - arbFront);

    this.wheels[0].fz = Math.max(180, 0.5 * fzFrontAxle + dFzLatF); // FL (-lz)
    this.wheels[1].fz = Math.max(180, 0.5 * fzFrontAxle - dFzLatF); // FR (+lz)
    this.wheels[2].fz = Math.max(180, 0.5 * fzRearAxle + dFzLatR);  // RL (-lz)
    this.wheels[3].fz = Math.max(180, 0.5 * fzRearAxle - dFzLatR);  // RR (+lz)

    // 7. Gearbox, Turbo Spool, Engine Torque & Traction Control
    this.prevTurboBoost = this.turboBoost;
    this.turboBoost += (this.throttle - this.turboBoost) * Math.min(1, dt * (this.throttle > this.turboBoost ? 5.8 : 4.2));
    // Detect crisp lift-off from high boost -> triggers authentic wastegate flutter!
    if (this.prevThrottle > 0.65 && this.throttle < 0.22 && this.turboBoost > 0.55) {
      this.boostLiftTimer = 0.34;
    }
    this.prevThrottle = this.throttle;
    this.boostLiftTimer = Math.max(0, this.boostLiftTimer - dt);
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    this.manualHoldTimer = Math.max(0, this.manualHoldTimer - dt);
    this.upshiftTimer = Math.max(0, this.upshiftTimer - dt);
    this.downshiftTimer = Math.max(0, this.downshiftTimer - dt);
    this.backfireTimer = Math.max(0, this.backfireTimer - dt);

    // Seamless Brake-to-Reverse (R = gear -1):
    // Hold brake briefly (0.20s) once stopped to engage Reverse; press throttle to brake & snap cleanly back to 1st!
    if (this.gear !== -1) {
      if (this.vLong < 0.45 && rawBrake > 0.14 && rawThrottle < 0.05) {
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer >= 0.20) {
          this.gear = -1;
          this.shiftCooldown = 0.14;
        }
      } else {
        this.reverseHoldTimer = 0;
      }
    } else if (rawThrottle > 0.06 && this.vLong > -0.45) {
      this.gear = 1;
      this.reverseHoldTimer = 0;
      this.shiftCooldown = 0.14;
    }
    const inReverse = this.gear === -1;

    // Use higher of actual rear wheel omega and road-speed omega during lockups so auto-box doesn't dump to 1st at 200 km/h!
    const wRL = this.wheels[2].omega;
    const wRR = this.wheels[3].omega;
    const rearOmegaAvg = 0.5 * (wRL + wRR);
    // Under throttle, bias engine RPM slightly toward the faster-spinning unloaded inside rear tire (limited-slip F1 diff)
    const rearOmegaDrive = !inReverse && this.throttle > 0.2
      ? 0.36 * Math.min(wRL, wRR) + 0.64 * Math.max(wRL, wRR)
      : rearOmegaAvg;
    const shiftOmega = inReverse
      ? Math.max(Math.abs(rearOmegaAvg), Math.abs(this.vLong) / WHEEL_RADIUS)
      : Math.max(rearOmegaAvg, (Math.max(0, this.vLong) / WHEEL_RADIUS) * 0.92);
    const driveOmega = inReverse
      ? shiftOmega
      : Math.max(rearOmegaDrive, (Math.max(0, this.vLong) / WHEEL_RADIUS) * 0.92);
    // Smooth engine rev flare when the rear tires slide sideways on power (hooks right back down as tires regain grip!)
    const slideMag = !inReverse && this.speed > 6
      ? clamp(Math.max((this.rearSlipDeg - 4.8) / 13.0, (Math.abs(this.beta) * 57.2958 - 4.5) / 13.0), 0, 1)
      : 0;
    const spinBoost = !inReverse ? clamp(Math.max(this.wheels[2].wheelspin, this.wheels[3].wheelspin), 0, 1) : 0;
    const powerDrive = clamp((this.throttle - 0.18) / 0.82, 0, 1);
    const targetFlare = powerDrive * Math.max(slideMag * 1180, spinBoost * 820) * (1 - 0.32 * (this.tcCut || 0));
    const flareRate = targetFlare > (this.slideRpmFlare || 0) ? 13.0 : 8.5;
    this.slideRpmFlare = (this.slideRpmFlare || 0) + (targetFlare - (this.slideRpmFlare || 0)) * Math.min(1, dt * flareRate);

    const baseShiftRpm = this._rpmFromWheelSpeed(shiftOmega, this.gear);
    this.rpm = inReverse
      ? clamp(Math.max(this._rpmFromWheelSpeed(shiftOmega, -1), 4400 + Math.abs(this.vLong) * 260 + this.brake * 800), 4200, 10400)
      : clamp(this._rpmFromWheelSpeed(driveOmega, this.gear) + this.slideRpmFlare, 4200, 13400);

    const gearBeforeShift = this.gear;
    // Classic GP2 Spacebar Gear Shift:
    // - Holding brake (A) or coasting below 9,200 RPM with no throttle -> DOWNSHIFT (with over-rev protection!)
    // - Accelerating (Q) or high RPM -> UPSHIFT (great for short-shifting out of Pinheirinho / Juncao!)
    if (!inReverse && controls.shiftDir && this.shiftCooldown <= 0) {
      let dir = controls.shiftDir; // +1 up, -1 down, or 'smart' from Spacebar
      if (dir === 'smart') {
        const wantDown = rawBrake > 0.12 || (rawThrottle < 0.12 && this.rpm < 9200);
        dir = wantDown ? -1 : 1;
      }
      if (dir > 0 && this.gear < 8) {
        this.gear++;
        this.shiftCooldown = 0.11;
        this.manualHoldTimer = 2.4; // holds your manual gear so auto-box doesn't immediately undo short-shifts!
        this.upshiftTimer = 0.055;
      } else if (dir < 0 && this.gear > 1) {
        const nextRpm = this._rpmFromWheelSpeed(shiftOmega, this.gear - 1);
        if (nextRpm < 13350) { // FIA gearbox over-rev protection
          this.gear--;
          this.shiftCooldown = 0.10;
          this.manualHoldTimer = 2.4;
          this.downshiftTimer = 0.095;
          this.backfireTimer = 0.22;
        }
      }
    }

    const isManualBox = this.setup.gearbox === 'manual';
    if (!inReverse && this.shiftCooldown <= 0) {
      if (!isManualBox) {
        // In hybrid mode, hold gear cleanly during a powerslide (use baseShiftRpm so rev flare doesn't prematurely short-shift!)
        const hitRedline = baseShiftRpm > 12880 || this.rpm > 13220;
        const holdingDrift = slideMag > 0.42;
        // With TC already cutting power in third, short-shift before a flare
        // becomes a sideways slide. Respect manual gear overrides and Pro.
        const wetShortShift = this.gear === 3 && this.rain && !isPro && this.setup.tcLevel > 0 &&
          this.manualHoldTimer <= 0 && this.tcCut > 0.12 && this.vLong > 30 && !holdingDrift &&
          this._rpmFromWheelSpeed(this.vLong / WHEEL_RADIUS, 4) > 7200 && shelter(this.trackS, this.track.id) < 0.5;
        if ((((baseShiftRpm > 12350 && !holdingDrift) && this.manualHoldTimer <= 0) || hitRedline || wetShortShift) && this.gear < 8 && this.throttle > 0.4) {
          this.gear++;
          this.shiftCooldown = 0.14;
          this.upshiftTimer = 0.055; // crisp seamless ignition-cut "BRAP!"
        } else if (this.manualHoldTimer <= 0 && this.rpm < 8050 && this.gear > 1 && (this.brake > 0.08 || this.throttle < 0.25)) {
          this.gear--;
          this.shiftCooldown = 0.12;
          this.downshiftTimer = 0.095; // crisp ECU throttle-blip "BARK!"
          this.backfireTimer = 0.22;
        } else if (this.vLong < 14 && this.gear > 1 && this.rpm < 6000) {
          this.gear = Math.max(1, this.gear - 1);
          this.shiftCooldown = 0.12;
          this.downshiftTimer = 0.085;
        }
      } else if (this.vLong < 7 && this.gear > 1 && this.rpm < 4800) {
        // Anti-stall drop to 1st if stopped completely in manual mode
        this.gear = 1;
        this.shiftCooldown = 0.12;
      }
    }
    this.limiterCut = this.rpm > 12820;

    // F1 180° Burnout "Flick-Spin" Recovery:
    // ONLY engages when pointing sideways/wrong-way (> ~52° off track forward), moving very slowly (< 34 km/h),
    // holding high throttle + full steering lock, AND Launch Control is NOT active (standing starts are protected!).
    const prevFlick = this.flickSpinActive;
    const lcLocked = this.launchControlTimer > 0;
    const wantFlickStart =
      !lcLocked && !inReverse && this.gear >= 1 &&
      alignFwd < 0.62 && this.speed < 9.5 &&
      this.throttle > 0.60 && Math.abs(rawSteer) > 0.55;
    const keepFlickGoing =
      prevFlick && !lcLocked && !inReverse && this.gear >= 1 &&
      alignFwd < 0.88 && this.speed < 13.5 &&
      this.throttle > 0.35 && Math.abs(rawSteer) > 0.25;
    this.flickSpinActive = wantFlickStart || keepFlickGoing;
    if (this.flickSpinActive) {
      // +yawRate rotates nose LEFT (when rawSteer < 0); -yawRate rotates nose RIGHT (when rawSteer > 0)
      this._flickSpinDir = -Math.sign(rawSteer);
    } else {
      if (prevFlick && alignFwd >= 0.80) {
        this._flickCatchTimer = 0.45; // brief smooth exit damping so car hooks straight without over-spinning!
      }
      this._flickSpinDir = 0;
    }

    // Option A Balanced Motorsport Traction Control:
    // TC: LOW lets playful controlled rear wheelspin & powerslides (kappa up to 0.215) step out smoothly before feathering!
    // TC: MED catches slip early (0.105); TC: OFF / PRO leaves 100% raw unfiltered launch/exit torque!
    // Temporarily bypassed during an intentional low-speed 180° flick-spin so assists never block recovery!
    let effThrottle = this.throttle;
    let tcCutNow = 0;
    if (!isPro && !this.flickSpinActive && this.setup.tcLevel > 0 && this.throttle > 0.18) {
      const maxRearSlip = Math.max(this.wheels[2].kappa, this.wheels[3].kappa);
      const tcThresh = this.setup.tcLevel === 2 ? 0.105 : 0.172;
      if (maxRearSlip > tcThresh) {
        const maxCut = this.setup.tcLevel === 2 ? 0.80 : 0.69;
        tcCutNow = clamp((maxRearSlip - tcThresh) * (this.setup.tcLevel === 2 ? 6.4 : 4.4), 0, maxCut);
        effThrottle *= 1 - tcCutNow;
      }
    }
    this.tcCut += (tcCutNow - this.tcCut) * Math.min(1, dt * 32);

    const totalGearRatio = (inReverse ? 2.85 : this.gearRatios[clamp(this.gear, 1, 8)]) * FINAL_DRIVE;
    // Snappy authentic F1 low-gear torque map (allows genuine standing-start & hairpin-exit wheelspin!)
    const gearTorqueMap = inReverse ? 0.56 : (this.gearTorque[this.gear] ?? 1.0) * this.powerMul * hurt.power;
    let iceTorque = this._engineTorque(this.rpm, inReverse ? this.brake : effThrottle) * gearTorqueMap;
    if (!inReverse && this.launchQualityTimer > 0 && this.speed < 56) {
      const fade = Math.min(1, this.launchQualityTimer / 0.95);
      iceTorque *= clamp(1 + this.launchGripBonus * 1.35 * fade, 0.28, 1.35);
    }
    // Soft rev limiter at 13,100 RPM forward, ~66 km/h (-18.5 m/s) governor in Reverse!
    if (!inReverse && this.rpm > 13050) iceTorque *= 0.15;
    if (inReverse && this.vLong < -18.5) iceTorque = 0;

    // 2026 FIA 350 kW MGU-K Deployment Curve:
    // - Boost Mode (clean air / defense): +130 kW electrical surge, tapering smoothly above 290 km/h (80.6 m/s) per FIA rule!
    // - Overtake Mode (<1.0s behind rival): overrides the 290 km/h taper with full +220 kW surge up to 337 km/h!
    let ersPowerW = 0;
    if (!inReverse && this.ersActive) {
      const kmh = Math.max(0, this.vLong * 3.6);
      let baseW;
      if (this.overtakeActive) {
        const otTaper = kmh > 337 ? clamp(1 - (kmh - 337) / 22, 0.25, 1.0) : 1.0;
        baseW = 220000 * otTaper;
      } else {
        const boostTaper = kmh > 290 ? clamp(1 - ((kmh - 290) / 55) * 0.75, 0.25, 1.0) : 1.0;
        baseW = 130000 * boostTaper;
      }
      // Off the line a real F1 car is traction-limited, not power-limited: the extra electrical power only
      // starts to count once downforce builds. Fade deployment in between 50 and 130 km/h so a boosted
      // standing start stays inside real-world figures (0-100 in ~2.6-2.9 s, 0-200 in ~4.6-5.4 s).
      const lowSpeedFade = clamp((kmh - 50) / 80, 0.2, 1.0);
      ersPowerW = baseW * gearTorqueMap * lowSpeedFade * (1 - tcCutNow * 0.75);
      if (this.launchQualityTimer > 0 && this.launchGripBonus < -0.10 && this.speed < 36) {
        const bogFade = Math.min(1, this.launchQualityTimer / 0.95);
        ersPowerW *= clamp(1 + this.launchGripBonus * 1.15 * bogFade, 0.32, 1.0);
      }
    }
    if (gearBeforeShift === 3 && this.gear === 4 && this.rain) {
      // A clean shift needs no extra intervention. Let an already flaring
      // engine unload the rear axle longer before restoring drive.
      const excess = rearOmegaAvg * WHEEL_RADIUS / Math.max(1, this.vLong) - 1;
      this.fourthHandover = 0.23 * ramp((excess - 0.09) / 0.17);
    } else {
      this.fourthHandover = this.gear === 4 ? Math.max(0, this.fourthHandover - dt) : 0;
    }
    // Fourth gear only: taper high pedal demand until rear downforce builds.
    // A fixed wet engine map, independent of wheel slip, steering and TC.
    // Leave braking, part throttle, low-gear slides and the tyre model alone.
    if (this.gear === 4 && this.rain && !this.flickSpinActive && (iceTorque > 0 || ersPowerW > 0)) {
      const exposure = 1 - shelter(this.trackS, this.track.id);
      const v = Math.max(0, this.vLong);
      const load = this.mass * this.g * this.a / this.wheelbase + 1.76 * this.downforceMul * v * v;
      const limit = WHEEL_RADIUS * load * (1.43 - 0.22 * this.rain);
      const ratio = totalGearRatio * 0.92;
      const motorSpeed = Math.max(32, Math.abs(rearOmegaAvg));
      const requested = Math.max(0, iceTorque) * ratio + ersPowerW / motorSpeed;
      // The ignition cut unloads the axle during the 3 → 4 handover. Never
      // set wheel speed directly: the contact patch must spin it back down.
      const handover = 1 - 0.88 * ramp(this.fourthHandover / 0.16);
      // Smooth knee above 80% of the map limit so a partial lift remains useful.
      const over = Math.max(0, requested - 0.8 * limit);
      const softened = requested - over * over / Math.max(1, over + 0.2 * limit);
      const share = softened / requested * handover;
      const delivery = 1 - exposure * (1 - share);
      if (iceTorque > 0) iceTorque *= delivery;
      if (ersPowerW > 0) {
        const drain = this.overtakeActive ? ERS_DRAIN.overtake : ERS_DRAIN.boost;
        this.ersEnergy = Math.min(1, this.ersEnergy + dt * drain * (1 - delivery));
        ersPowerW *= delivery;
      }
    }
    this.ersDeployKw = ersPowerW * 0.001;
    const ersTorqueWheel = ersPowerW / Math.max(32, Math.abs(rearOmegaAvg));
    const totalRearDriveTorque = inReverse
      ? -Math.max(0, iceTorque) * totalGearRatio * 0.78
      : iceTorque * totalGearRatio * 0.92 + ersTorqueWheel;

    // Tunable limited-slip differential between RL and RR
    const diffLock = this.setup.diffLockPct / 100;
    const omegaDiff = this.wheels[2].omega - this.wheels[3].omega;
    const lockTorque = omegaDiff * (180 + 780 * diffLock) * (0.35 + 0.65 * (inReverse ? this.brake : effThrottle));

    // Aero-matched F1 carbon-ceramic brake calipers (in Reverse, throttle pedal serves as the service brake!)
    const maxBrakeTotal = 16600 * this.brakeMul; // N*m hydraulic + BBW total across 4 wheels
    const frontBias = this.setup.brakeBiasPct / 100;
    const activeBrakePedal = inReverse ? this.throttle : this.brake;
    const baseBrakeF = 0.5 * maxBrakeTotal * frontBias * activeBrakePedal;
    const baseBrakeR = 0.5 * maxBrakeTotal * (1 - frontBias) * activeBrakePedal;

    // 8. Per-Wheel Combined-Slip Pacejka Forces!
    let sumFx = -dragForce - this.mass * this.g * roadSlopeFwd;
    let sumFy = -this.mass * this.g * roadSlopeRgt;
    let sumMz = q * DAMAGE_PULL * hurt.pull;

    let maxRumble = 0;
    let offCount = 0;
    let frontAlphaSum = 0;
    let rearAlphaSum = 0;
    let frontScrub = 0;
    let rearHowl = 0;
    let maxSpinSlipVel = 0;
    let maxWheelspin = 0;
    let kerbBumpImpulse = 0;
    let leftKerbBump = 0;
    let rightKerbBump = 0;
    let frontKerbBump = 0;
    let rearKerbBump = 0;
    let leftKerbWheels = 0;
    let rightKerbWheels = 0;
    let leftKerbRumbleRaw = 0;
    let rightKerbRumbleRaw = 0;
    let frontKerbRumbleRaw = 0;
    let rearKerbRumbleRaw = 0;
    let kerbHeightPeak = 0;
    let activeKerbToothM = 0.85;
    let activeKerbType = null;

    // Ackermann steering geometry (inside wheel turns slightly tighter)
    const ackermann = this._ackermannSplit();

    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const wx = this.x + fwdX * w.lx + rgtX * w.lz;
      const wz = this.z + fwdZ * w.lx + rgtZ * w.lz;
      const surf = this.track.queryWheelSurface(wx, wz, this.trackS);
      w.surface = surf.surface;
      w.rumble = surf.rumble;
      w.bumpY = surf.bumpY;
      w.kerbHeight = surf.kerbHeight || 0;
      w.kerbType = surf.kerbType || null;
      w.worldX = wx;
      w.worldZ = wz;
      w.groundY = this.track.exactGroundY(wx, wz, surf);
      w.worldY = surf.groundY + surf.bumpY;

      if (surf.rumble > maxRumble) maxRumble = surf.rumble;
      if (surf.surface === SURFACE.GRASS || surf.surface === SURFACE.GRAVEL) offCount++;
      if (surf.surface === SURFACE.KERB || (surf.bumpY > 0.002 && (surf.surface === SURFACE.ASPHALT || surf.surface === SURFACE.RACING_LINE || surf.surface === SURFACE.RUNOFF))) {
        // Track left/right & front/rear kerb contact separately so ONLY the side on the kerb vibrates & lifts!
        const b = Math.max(0, surf.bumpY);
        const r = Math.max(0, surf.rumble || 0);
        if (surf.surface === SURFACE.KERB) {
          kerbBumpImpulse += b * (w.lz < 0 ? -1 : 1);
          if (w.lz < 0) leftKerbWheels++;
          else rightKerbWheels++;
        }
        if (w.lz < 0) {
          leftKerbBump = Math.max(leftKerbBump, b);
          leftKerbRumbleRaw = Math.max(leftKerbRumbleRaw, r);
        } else {
          rightKerbBump = Math.max(rightKerbBump, b);
          rightKerbRumbleRaw = Math.max(rightKerbRumbleRaw, r);
        }
        if (w.isFront) {
          frontKerbBump = Math.max(frontKerbBump, b);
          frontKerbRumbleRaw = Math.max(frontKerbRumbleRaw, r);
        } else {
          rearKerbBump = Math.max(rearKerbBump, b);
          rearKerbRumbleRaw = Math.max(rearKerbRumbleRaw, r);
        }
        const kh = surf.kerbHeight || b;
        if (kh >= kerbHeightPeak) {
          kerbHeightPeak = kh;
          if (surf.kerbToothM) activeKerbToothM = surf.kerbToothM;
          if (surf.kerbType) activeKerbType = surf.kerbType;
        }
      }

      // Steer angle on front tires
      if (w.isFront) {
        w.steerAngle = this.steerAngle + (w.lz < 0 ? -ackermann : ackermann);
      } else {
        w.steerAngle = 0;
      }

      // Contact patch velocity in body frame
      // Positive yawRate turns nose RIGHT (+yaw -> wait: yaw = atan2(fx, fz), increasing yaw turns (+Z -> +X) which is LEFT!)
      // LET'S DOUBLE CHECK YAW SIGN!
      // fwd = (sinY, cosY), rgt = (-cosY, sinY).
      // d(fwd)/dyaw = (cosY, -sinY) = -rgt !!
      // So POSITIVE yawRate rotates nose toward LEFT (-rgt)!
      // Therefore velocity of point (lx, lz) due to yawRate:
      // v_yaw = (-lz * (-yawRate)) along fwd? Let's compute explicitly:
      // P = pos + lx*(sinY, cosY) + lz*(-cosY, sinY)
      // dP/dt = v + yawRate * [ lx*(cosY, -sinY) + lz*(sinY, cosY) ]
      //       = v + yawRate * [ -lx * rgt + lz * fwd ]
      const vPatchLong = this.vLong + this.yawRate * w.lz;
      const vPatchLat = this.vLat - this.yawRate * w.lx;

      // Rotate patch velocity into wheel heading frame (positive steerAngle steers RIGHT -> +rgt!)
      const cs = Math.cos(w.steerAngle);
      const ss = Math.sin(w.steerAngle);
      const vxTire = vPatchLong * cs + vPatchLat * ss;
      const vyTire = -vPatchLong * ss + vPatchLat * cs;

      // Brisk low-profile 18" F1 tire relaxation (instant telepathic turn-in, zero mushy delay!)
      const speedFloor = Math.max(Math.abs(vxTire), 2.8);
      const rawAlpha = Math.atan2(vyTire, speedFloor);
      const relaxRate = Math.min(1, dt * (58 + Math.abs(vxTire) * 2.8));
      w.alpha += (rawAlpha - w.alpha) * relaxRate;

      // Instantaneous longitudinal slip ratio (tighter 1.85 m/s denominator under rear throttle so 0-25 km/h launches register real wheelspin!)
      const vWheel = w.omega * WHEEL_RADIUS;
      const kappaDenom = !w.isFront && this.throttle > 0.15
        ? Math.max(Math.abs(vxTire), 1.85)
        : Math.max(Math.abs(vxTire), 4.5);
      w.kappa = clamp((vWheel - vxTire) / kappaDenom, -1.0, 1.35);

      // Thermal grip factor (peaks near compound.optTemp °C)
      const tempDiff = w.temp - compound.optTemp;
      const tempFactor =
        tempDiff < 0
          ? clamp(1 - Math.pow(tempDiff / 65, 2) * 0.12, 0.86, 1.0)
          : clamp(1 - Math.pow(tempDiff / 45, 2) * 0.11, 0.88, 1.0);

      // Gentle F1 slick load sensitivity so high aero downforce genuinely glues the car to the track!
      const fzNom = 4200;
      const loadSens = Math.pow(Math.max(450, w.fz) / fzNom, -0.062);
      const offset = this.rain ? surf.lat - surf.sample.racingLine : 0;
      const water = this.rain ? waterAt(this.rain, surf.s, offset, this.track.id) : 0;
      const wetness = water > 0 ? ramp(water / 0.75) : 0;
      let roadGrip = surf.grip;
      if (water > 0 && (surf.surface === SURFACE.RACING_LINE || surf.surface === SURFACE.ASPHALT)) {
        // Replace both the discrete dry line and its abrupt last metre of marbles.
        const edge = ramp((Math.abs(surf.lat) - surf.sample.hw + 1.3) / 0.6);
        roadGrip = wetRubber(offset, water) * (1 - 0.04 * edge);
      }
      const axleTuning = w.isFront ? 1.0 : isPro ? 1.055 - 0.035 * wetness : 1.076 - 0.018 * wetness;
      const wearFactor = this._tireWearGripFactor(w.wear);
      const launchBonus = !w.isFront && this.launchQualityTimer > 0 && this.launchMuMod !== 0 && this.speed < 52
        ? clamp(1 + this.launchMuMod * Math.min(1, this.launchQualityTimer / 1.0), 0.52, 1.18)
        : 1.0;
      const flickMuScale = !w.isFront && this.flickSpinActive ? 0.44 : 1.0;
      let mu = compound.peakMu * this.gripMul * roadGrip * tempFactor * wearFactor * loadSens * axleTuning * launchBonus * flickMuScale * (1 - 0.5 * (w.rub || 0)) * hurt.grip[i];
      if (water > 0) mu *= wetGrip(w, surf, compound, water, this.speed, dt);
      else w.aquaplaning = 0;
      if (surf.surface === SURFACE.KERB && (this.throttle > 0 || this.brake > 0)) {
        // Raised teeth interrupt contact under longitudinal load. Relate axle
        // demand (after TC, before differential/ABS) to this tyre's capacity;
        // the wheel integrator and unequal contact forces produce slip and yaw.
        const drive = w.isFront ? 0 : Math.max(0, (inReverse ? -1 : 1) * totalRearDriveTorque * 0.5);
        const demand = Math.max(drive, w.isFront ? baseBrakeF : baseBrakeR);
        const usage = demand / Math.max(100, mu * w.fz * WHEEL_RADIUS);
        const roughness = clamp(5 * w.bumpY + 0.8 * w.rumble, 0, 1);
        mu *= 1 - 0.46 * roughness * ramp((usage - 0.14) / 0.72) * ramp(this.speed / 16);
      }
      if (w.rub) w.rub = w.rub < 0.01 ? 0 : w.rub * Math.exp(-4.5 * dt);

      // Combined normalized slip circle with slightly broader post-peak progressive slip plateau
      const effPeakAlpha = compound.peakAlpha * (isPro ? 1.0 : 1.05) * (1 - 0.10 * (w.wear || 0));
      const uLat = w.alpha / effPeakAlpha;
      const driveSlack = !w.isFront && w.kappa > 0 ? (isPro ? 1.08 : 1.19) : 1.0;
      const uLong = w.kappa / (compound.peakKappa * driveSlack);
      const uCombined = Math.hypot(uLat, uLong);
      w.slipMag = uCombined;

      const fMax = mu * w.fz;
      let fxTire = 0;
      let fyTire = 0;
      if (uCombined > 1e-4) {
        // Gentle post-peak Pacejka falloff keeps cornering sharp while letting over-the-limit slides glide smoothly!
        const shapeC = isPro ? 1.48 : 1.40;
        const falloff = isPro ? compound.falloffE : compound.falloffE * 0.64;
        const mag = magicNormalized(uCombined, shapeC, falloff) * fMax;
        // Scale down low-speed lateral jitter smoothly
        const lowSpeedDamp = clamp(this.speed / 1.4, 0.25, 1);
        fxTire = (uLong / uCombined) * mag;
        fyTire = -(uLat / uCombined) * mag * lowSpeedDamp;
        if (wetness > 0) {
          // Beyond peak combined slip, shed grip progressively. Braking also
          // consumes lateral reserve; easing off recovers steering before lockup.
          const slide = wetness * ramp((uCombined - 1) / 1.6) * (isPro ? 0.095 : 0.05);
          const trail = wetness * ramp(-uLong / 1.2) * (isPro ? 0.13 : 0.075);
          fxTire *= 1 - slide;
          // The fronts wash wide first in standing water. At the driven
          // axle rising wheelspin progressively spends the remaining reserve.
          const balance = w.isFront ? 0.12 : ramp(uLong) * (isPro ? 0.29 : 0.24);
          fyTire *= (1 - slide) * (1 - trail) * (1 - wetness * balance);
        }
      }

      // Rolling resistance (huge in Interlagos gravel traps!)
      const crr = 0.014 * surf.drag;
      const rollResist = -Math.sign(vxTire || 0) * crr * w.fz * clamp(Math.abs(vxTire) / 0.6, 0, 1);
      fxTire += rollResist;

      // Rotate forces back to body frame
      w.fx = fxTire * cs - fyTire * ss;
      w.fy = fxTire * ss + fyTire * cs;
      if (surf.sink) {
        // Grass and sand hold the car back directly. As rolling resistance the tyre's own grip would cancel it out.
        const going = Math.hypot(vPatchLong, vPatchLat);
        const weight = this.mass * 9.81 * 0.25;
        const pull = (weight * (surf.sink.hold + surf.sink.rush * going) * clamp(going / 0.6, 0, 1)) / Math.max(going, 0.05);
        w.fx -= pull * vPatchLong;
        w.fy -= pull * vPatchLat;
      }

      // A bent corner drags, which also pulls the car towards that side
      if (hurt.scrub[i]) w.fx -= hurt.scrub[i] * clamp(vPatchLong / 12, -1, 1);

      sumFx += w.fx;
      sumFy += w.fy;
      // Torque about +Y (positive yawRate turns LEFT, toward -rgt!)
      sumMz += -w.lx * w.fy + w.lz * w.fx;

      // Integrate wheel spin omega with FIA Brake-By-Wire (BBW) & semi-implicit stiffness damping
      let driveT = 0;
      if (!w.isFront) {
        const launchMod = this.speed < 5 ? 0.78 + 0.22 * (this.speed / 5) : 1.0;
        const flickTorqueBoost = this.flickSpinActive ? 1.32 : 1.0;
        driveT = (0.5 * totalRearDriveTorque + (i === 2 ? -lockTorque : lockTorque)) * launchMod * flickTorqueBoost;
      }
      let brakeT = w.isFront ? baseBrakeF : baseBrakeR;
      // Real F1 FIA Brake-By-Wire (BBW): automatically trims rear hydraulic caliper pressure by engine braking
      // so rear total deceleration torque matches brakeBiasPct instead of stacking & insta-locking the rears!
      if (!w.isFront && !inReverse && this.brake > 0.04 && driveT < 0) {
        brakeT = Math.max(0, brakeT + driveT); // driveT is negative under engine braking
      }
      // Optional ABS Low prevents full wheel lockup on low-speed/heavy-turn stops
      if (!isPro && !inReverse && this.setup.absLevel > 0 && w.kappa < -0.105 && this.speed > 6) {
        brakeT *= 0.24;
      }
      const wheelI = w.isFront ? WHEEL_INERTIA_F : WHEEL_INERTIA_R;
      const brakeSign = Math.abs(w.omega) > 0.5 ? Math.sign(w.omega) : Math.sign(vxTire || (inReverse ? -1 : 1));
      const netWheelT = driveT - brakeSign * brakeT - fxTire * WHEEL_RADIUS;
      // Semi-implicit linear tire damping factor keeps omega strictly stable at peak grip (zero numerical overshoot!)
      const linearSlope = (fMax * WHEEL_RADIUS * WHEEL_RADIUS) / (compound.peakKappa * Math.max(Math.abs(vxTire), 5.0));
      const implDenom = 1 + (uCombined < 1.05 ? (linearSlope / wheelI) * dt * 0.45 : 0);
      w.omega += ((netWheelT / wheelI) * dt) / implDenom;
      // Semi-implicit viscous coupling to road speed prevents zero-speed Euler flip-flop
      if (this.throttle < 0.02 && this.brake < 0.02 && Math.abs(vxTire) < 1.5) {
        w.omega *= 0.94;
      }
      if (!inReverse && vxTire >= -0.3 && w.omega < 0) w.omega = 0;
      if (inReverse && vxTire <= 0.3 && w.omega > 0) w.omega = 0;
      if (!w.isFront && this.flickSpinActive) {
        // Real burnout clutch-kick overspin on both rear slicks -> billowing smoke, doughnut rubber & wheelspin audio!
        w.omega = Math.max(w.omega, 46 + this.throttle * 14);
      }
      w.omega = clamp(w.omega, -62, 295);
      w.spinAngle += w.omega * dt;

      // Lockup, wheelspin & skid/smoke telemetry (w.wheelspin engages at kappa > 0.10 so standing-start chirps & TC:LOW puffs read live!)
      w.lockup = this.brake > 0.12 && vxTire > 8 ? clamp((-w.kappa - 0.16) / 0.42, 0, 1) : 0;
      w.wheelspin = !w.isFront && this.throttle > 0.18 ? clamp((w.kappa - 0.10) / 0.38, 0, 1) : 0;
      if (!w.isFront && w.wheelspin > 0) {
        maxWheelspin = Math.max(maxWheelspin, w.wheelspin);
        maxSpinSlipVel = Math.max(maxSpinSlipVel, Math.max(0, vWheel - vxTire));
      }
      const latSlipExcess = clamp((Math.abs(uLat) - 0.84) / 0.66, 0, 1) * clamp(this.speed / 13, 0, 1);
      const latSkidVis = clamp((Math.abs(uLat) - 0.98) / 0.62, 0, 1) * clamp(this.speed / 13, 0, 1);
      w.skidIntensity = clamp(Math.max(w.lockup * 1.15, w.wheelspin * 1.12, latSkidVis * 0.95), 0, 1);

      // Tire & Brake thermal physics (worn rubber & dirty air gently raise running temperature!)
      const frictionPower = (Math.abs(w.alpha) * Math.abs(fyTire) + Math.abs(w.kappa) * Math.abs(fxTire)) * Math.min(Math.max(this.speed, Math.abs(vWheel - vxTire)), 75);
      const spinHeatFlash = !w.isFront ? w.wheelspin * 4.8 : 0;
      let heatIn = (frictionPower * 0.000018 + spinHeatFlash) * (1 + 0.16 * (w.wear || 0));
      const wakeCoolFactor = 1 - 0.11 * this.slipstream;
      // Tread blocks flex and scrub on dry asphalt. Spray carries heat away;
      // deeper grooves need more water to keep the rubber in its window.
      const dryTread = compound.minWater ? clamp(1 - water / compound.minWater, 0, 1) : 0;
      if (compound.minWater) heatIn += Math.min(this.speed / 55, 1.4) * (2 + 4 * dryTread);
      let coolOut = (w.temp - 28) * (0.012 + this.speed * 0.00045) * wakeCoolFactor;
      if (water > 0) coolOut += water * (w.temp - 20) * (0.006 + this.speed * 0.00048);
      w.temp = clamp(w.temp + (heatIn - coolOut) * dt, 35, 138);

      // Active Per-Wheel Tire Wear & Abrasion (0 = 100% fresh, 1 = 0% carcass)
      // Scaled for 36-lap GP strategy: clean driving hits ~65% cliff at ~11-12L (Soft), ~18-20L (Med), ~25-27L (Hard)
      // so Soft->Hard *just* makes 36 laps fastest cleanly, while over-spinning the rears flips optimal to Med->Hard!
      const wearRateSetting = this.setup.tireWearRate ?? 1;
      if (wearRateSetting > 0 && this.speed > 1.5) {
        const surfAbrasion = surf.surface === SURFACE.GRAVEL ? 2.4 : surf.surface === SURFACE.KERB ? 1.55 : surf.surface === SURFACE.GRASS ? 1.35 : 1.0;
        const overheatExcess = Math.max(0, w.temp - (compound.optTemp + 8));
        const overheatMult = 1 + clamp(overheatExcess / 20, 0, 1.45);
        const workWear = frictionPower * 5.20e-8;
        const baseRollWear = 0.000135 * clamp(this.speed / 60, 0, 1.5);
        // Quadratic deadzone: normal crisp corner-exit traction (<=16% wheelspin) adds zero abuse penalty,
        // while genuine over-spinning / sliding / front lockups strongly accelerate rubber wear!
        const spinExcess = !w.isFront ? clamp((w.wheelspin - 0.16) / 0.84, 0, 1) : 0;
        const lockExcess = clamp((w.lockup - 0.12) / 0.88, 0, 1);
        const abuseWear = Math.pow(lockExcess, 1.45) * 0.0038 + Math.pow(spinExcess, 1.45) * 0.0034 + latSlipExcess * 0.0007;
        const dWear = (workWear + baseRollWear + abuseWear) * compound.wearRate * surfAbrasion * overheatMult * wearRateSetting * dt * (1 + 3 * dryTread);
        w.wear = clamp((w.wear || 0) + dWear, 0, 1);
      }

      const effBrakeSpeed = Math.max(Math.abs(w.omega), Math.abs(vxTire) / WHEEL_RADIUS * 0.65);
      const brakeHeat = brakeT * effBrakeSpeed * 0.00063;
      const brakeCool = (w.brakeTemp - 45) * (0.020 + this.speed * 0.00095);
      w.brakeTemp = clamp(w.brakeTemp + (brakeHeat - brakeCool) * dt, 45, 1080);

      if (w.isFront) {
        frontAlphaSum += Math.abs(w.alpha);
        frontScrub = Math.max(frontScrub, w.lockup, latSlipExcess);
      } else {
        rearAlphaSum += Math.abs(w.alpha);
        // Keep Voice 2 (rearHowl) dedicated to lateral oversteer slides so Voice 4 handles longitudinal wheelspin cleanly (zero doubled comb-filtering!)
        rearHowl = Math.max(rearHowl, latSlipExcess);
      }
    }

    // Aggregate tire wear & off-track wheel telemetry across all 4 wheels
    this.offWheelCount = offCount;
    let wearSum = 0, wearMax = 0;
    for (let i = 0; i < 4; i++) {
      const ww = this.wheels[i].wear || 0;
      wearSum += ww;
      if (ww > wearMax) wearMax = ww;
    }
    this.avgTireWear = wearSum * 0.25;
    this.maxTireWear = wearMax;

    // Yaw aerodynamic & pneumatic trail damping (natural progressive damping at high slip, zero artificial snap wall!)
    const driftDamp = 1 + clamp((Math.abs(this.beta) - 0.11) / 0.30, 0, isPro ? 0.25 : 0.75);
    sumMz -= this.yawRate * (420 + this.speed * 18.0) * driftDamp;
    // Front-axle-pivoted 180° burnout flick-spin torque (whips rear around tight inside track width!)
    if (this.flickSpinActive && this._flickSpinDir !== 0) {
      const alignBlend = clamp((0.92 - alignFwd) / 0.28, 0.34, 1.0);
      const targetFlickYaw = this._flickSpinDir * 3.85 * alignBlend;
      sumMz += (targetFlickYaw - this.yawRate) * 5200;
      // Front tire pivot drag prevents plowing nose-first straight into the barrier while spinning the tail
      if (this.vLong > 2.6) {
        sumFx -= (this.vLong - 2.6) * 1850;
      }
    } else if (this._flickCatchTimer > 0 && this.speed < 18) {
      // Smoothly stabilize nose when catching straight out of a 180° flick-spin
      sumMz -= this.yawRate * 1750 * (this._flickCatchTimer / 0.45);
    }
    // Realistic height-scaled kerb yaw tug when clipping with one side
    sumMz += kerbBumpImpulse * this.speed * (isPro ? 16 : 11);

    // Center-floor / skid-plank straddling instability & catchable over-rotation on raised kerbs!
    // Zero on painted (8mm) & low (24-32mm) kerbs; lively rear step-out on tall/extreme crests (68-98mm)
    // when the middle of the car drives across the kerb height!
    const straddleInstability = this.kerbPlankStrike * clamp((this.speed - 7.5) / 22, 0, 1);
    if (straddleInstability > 0.01 && !this.flickSpinActive) {
      const kerbSide = proj.lat < 0 ? -1 : 1; // -1 = left kerb, +1 = right kerb
      // +yawRate rotates nose LEFT (-rgt); -yawRate rotates nose RIGHT (+rgt)
      const turnSign = Math.abs(this.yawRate) > 0.08
        ? Math.sign(this.yawRate)
        : Math.abs(this.steerAngle) > 0.022
          ? -Math.sign(this.steerAngle)
          : -kerbSide;
      const cornerCommit = clamp(
        Math.abs(this.yawRate) * 1.45 + Math.abs(this.steerAngle) * 4.2 + Math.max(0, this.throttle - 0.45) * 0.85,
        0.28,
        1.35
      );
      const sawKick = 0.72 + 0.28 * Math.sin((proj.s / activeKerbToothM) * Math.PI * 2);
      const modeScale = isPro ? 2850 : 1750;
      // Progressive guard above ~15° slip angle so over-rotation stays catchable & exhilarating
      const betaGuard = clamp(1 - Math.max(0, Math.abs(this.beta) - 0.26) / 0.24, 0.15, 1.0);
      sumMz += turnSign * straddleInstability * cornerCommit * sawKick * modeScale * betaGuard;
      // Underside titanium plank friction drag when bottoming hard across a tall kerb
      sumFx -= straddleInstability * this.speed * (isPro ? 42 : 28);
    }

    // 9. Integrate rigid body motion (static hill-hold lock when parked; releases cleanly for forward OR reverse!)
    const wantReverseDrive = inReverse && rawBrake > 0.04 && rawThrottle < 0.05;
    const staticHold =
      !wantReverseDrive &&
      this.speed < 0.36 &&
      rawThrottle < 0.02 &&
      (this.brake > 0.04 || this.speed < 0.16);

    if (staticHold) {
      this.axBody = 0;
      this.ayBody = 0;
      this.vx = 0;
      this.vz = 0;
      this.vLong = 0;
      this.vLat = 0;
      this.speed = 0;
      this.speedKmh = 0;
      this.yawRate = 0;
      this.beta = 0;
      for (let i = 0; i < 4; i++) {
        this.wheels[i].omega = 0;
        this.wheels[i].kappa = 0;
        this.wheels[i].alpha = 0;
        this.wheels[i].lockup = 0;
        this.wheels[i].wheelspin = 0;
      }
    } else {
      this.axBody = sumFx / this.mass;
      this.ayBody = sumFy / this.mass;

      const worldAx = fwdX * this.axBody + rgtX * this.ayBody;
      const worldAz = fwdZ * this.axBody + rgtZ * this.ayBody;

      this.vx += worldAx * dt;
      this.vz += worldAz * dt;

      if (!inReverse && this.speed < 0.65 && rawThrottle < 0.02 && this.brake > 0.06) {
        this.vx *= 0.80;
        this.vz *= 0.80;
        this.yawRate *= 0.80;
      }

      this.x += this.vx * dt;
      this.z += this.vz * dt;
      // Carry the height along with this step's movement, or the car is drawn centimetres low on a fast climb
      const overRoad = (this.vx * s.fx + this.vz * s.fz) * dt;
      this.y += (overRoad * s.fy) / Math.max(0.25, s.fx * s.fx + s.fz * s.fz);

      const yawAccel = sumMz / this.iz;
      this.yawRate += yawAccel * dt;
      this.yawRate = clamp(this.yawRate, -3.4, 3.4);
      this.yaw += this.yawRate * dt;
    }

    // 10. Exact Oriented 9-Point F1 Car-Hull Barrier & Tire-Stack Containment (ZERO nose/wing/tire wall penetration!)
    // Matches smooth concrete inner face (left: hw+12.36m, right: hw+13.36m/21.56m) & red/white tire stacks (hw+11.24m / hw+20.34m)
    const hullPts = [
      [ 2.96,  0.00], // Duckbill nose tip
      [ 2.78, -1.03], [ 2.78,  1.03], // Full 2.02m front wing endplates
      [ 1.72, -1.02], [ 1.72,  1.02], // Front tires outer shoulder
      [ 0.00, -1.03], [ 0.00,  1.03], // Mid-chassis sidepod shoulders (catches tight apex walls!)
      [-1.94, -1.05], [-1.94,  1.05], // Rear tires outer shoulder
      [-2.44, -0.54], [-2.44,  0.54], // Rear wing endplates
    ];
    const hSin = Math.sin(this.yaw);
    const hCos = Math.cos(this.yaw);
    const hFwdX = hSin, hFwdZ = hCos;
    const hRgtX = -hCos, hRgtZ = hSin;

    const postProj = this.track.projectPoint(this.x, this.z, this.trackS);
    const baseSp = postProj.sample;
    let worstPen = 0;
    let hitSide = 0; // -1 = left barrier, +1 = right barrier
    let hitLx = 0;
    let hitLz = 0;
    let hitRx = baseSp.rx;
    let hitRz = baseSp.rz;
    let hitTireWall = false;

    const pitCfg = resolvePitConfig(this.track);
    const pitSide = pitCfg.side ?? -1;
    const isInterlagos = (this.track.theme?.scenery || 'interlagos') === 'interlagos';
    const nearPitSpan = isInPitWrapSpan(postProj.s, pitCfg.wallStartS - 12, pitCfg.exitWallEndS + 12);
    const basePitWallLat = getPitWallOffset(baseSp, postProj.s, pitCfg);
    const onPitSideOfWall = pitSide < 0 ? (postProj.lat < basePitWallLat) : (postProj.lat > basePitWallLat);
    const streetPad = this.track.theme?.streetBarrierPad || 0;
    const totLen = this.track.totalLength;
    const streetPitStart = wrapS(pitCfg.ribbonStartS - 18, totLen);
    const streetPitEnd = wrapS(pitCfg.exitRibbonEndS + 18, totLen);
    const getStreetPitBlend = (sVal) => {
      if (!streetPad || !isInPitWrapSpan(sVal, streetPitStart, streetPitEnd)) return 0;
      const u0 = Math.min(1, wrapS(sVal - streetPitStart, totLen) / 20);
      const u1 = Math.min(1, wrapS(streetPitEnd - sVal, totLen) / 20);
      const t = Math.min(u0, u1);
      return t * t * (3 - 2 * t);
    };

    for (let hi = 0; hi < hullPts.length; hi++) {
      const [lx, lz] = hullPts[hi];
      const px = this.x + hFwdX * lx + hRgtX * lz;
      const pz = this.z + hFwdZ * lx + hRgtZ * lz;
      // Only run exact per-corner projection when near either barrier or pit wall corridor (fast O(1) on track!)
      const approxLat = (px - baseSp.x) * baseSp.rx + (pz - baseSp.z) * baseSp.rz;
      const tightInnerPinch = !isInterlagos && !streetPad && Math.abs(baseSp.curvature) > 0.030;
      const leftSkipBound = (nearPitSpan && pitSide < 0) || streetPad ? -(baseSp.hw + 0.4) : -(baseSp.hw + (tightInnerPinch ? 3.2 : 9.2));
      const rightSkipBound = (nearPitSpan && pitSide > 0) || streetPad ? (baseSp.hw + 0.4) : (baseSp.hw + (tightInnerPinch ? 3.2 : 11.2));
      if (approxLat > leftSkipBound && approxLat < rightSkipBound) continue;

      const cp = this.track.projectPoint(px, pz, postProj.s);
      const chw = cp.sample.hw;
      const hasLeftTire = this.track.hasGravelAt(cp.s, -1, 8.0);
      const hasRightTire = this.track.hasGravelAt(cp.s, 1, 8.0);
      const inPitWallSpan = isInPitWallSpan(cp.s, pitCfg);
      const spBlend = streetPad ? getStreetPitBlend(cp.s) : 0;
      const baseStreetWall = streetPad - 0.14;
      // 0.04m visual paint margin strictly inside inner concrete/tire-stack faces!
      // Extended pit concrete divider wall is solid on BOTH sides for BOTH left (-1) and right (+1) pit circuits!
      let wallMinLat = streetPad
        ? -(chw + baseStreetWall + (pitSide < 0 ? spBlend * (12.30 - baseStreetWall) : 0))
        : -(chw + (hasLeftTire ? (isInterlagos ? 11.18 : 20.28) : 12.30));
      let wallMaxLat = streetPad
        ? chw + baseStreetWall + (pitSide > 0 ? spBlend * (13.30 - baseStreetWall) : 0)
        : chw + (hasRightTire ? 20.28 : 13.30);
      if (!streetPad && !isInterlagos) {
        const leftInK = -cp.sample.curvature;
        const rightInK = cp.sample.curvature;
        if (leftInK > 0.032) {
          wallMinLat = -Math.min(-wallMinLat, Math.max(chw + 4.10, 0.74 / leftInK - 0.30));
        }
        if (rightInK > 0.032) {
          wallMaxLat = Math.min(wallMaxLat, Math.max(chw + 4.10, 0.74 / rightInK - 0.30));
        }
      }
      let leftIsConcretePit = false;
      let rightIsConcretePit = false;
      if (inPitWallSpan) {
        const wallCenter = getPitWallOffset(cp.sample, cp.s, pitCfg);
        if (pitSide < 0) {
          if (!onPitSideOfWall) {
            wallMinLat = wallCenter + 0.28;
            leftIsConcretePit = true;
          } else {
            wallMaxLat = wallCenter - 0.28;
            rightIsConcretePit = true;
          }
        } else {
          if (!onPitSideOfWall) {
            wallMaxLat = wallCenter - 0.28;
            rightIsConcretePit = true;
          } else {
            wallMinLat = wallCenter + 0.28;
            leftIsConcretePit = true;
          }
        }
      }

      // Monaco open Nouvelle Chicane harbor plaza (s = 1974..2204): collide with wide straight outer walls
      // instead of tight snake Armco around the Left-Right-Left kerbs!
      if (isInMonacoOpenChicane(this.track, cp.s)) {
        const ev = evaluateMonacoChicaneWalls(this.track, px, pz, 0.28);
        if (ev) {
          if (ev.penL > worstPen) {
            worstPen = ev.penL;
            hitSide = -1;
            hitLx = lx; hitLz = lz;
            hitRx = ev.nxL;
            hitRz = ev.nzL;
            hitTireWall = false;
          }
          if (ev.penR > worstPen) {
            worstPen = ev.penR;
            hitSide = 1;
            hitLx = lx; hitLz = lz;
            hitRx = -ev.nxR;
            hitRz = -ev.nzR;
            hitTireWall = cp.s >= 2075 && cp.s <= 2188;
          }
          continue;
        }
      }

      // Monza open Variante del Rettifilo (s = 515..765): collide ONLY against the wide straight outer
      // walls so drivers can overrun Turn 1 onto the paved escape road and slalom around the foam boards!
      if (isInMonzaOpenChicane(this.track, cp.s)) {
        const ev = evaluateMonzaChicaneWalls(this.track, px, pz, 0.28);
        if (ev) {
          if (ev.penL > worstPen) {
            worstPen = ev.penL;
            hitSide = -1;
            hitLx = lx; hitLz = lz;
            hitRx = ev.nxL;
            hitRz = ev.nzL;
            hitTireWall = true;
          }
          if (ev.penR > worstPen) {
            worstPen = ev.penR;
            hitSide = 1;
            hitLx = lx; hitLz = lz;
            hitRx = -ev.nxR;
            hitRz = -ev.nzR;
            hitTireWall = false;
          }
          continue;
        }
      }

      if (cp.lat < wallMinLat) {
        const pen = wallMinLat - cp.lat;
        if (pen > worstPen) {
          worstPen = pen;
          hitSide = -1;
          hitLx = lx; hitLz = lz;
          hitRx = cp.sample.rx;
          hitRz = cp.sample.rz;
          hitTireWall = leftIsConcretePit ? false : hasLeftTire;
        }
      } else if (cp.lat > wallMaxLat) {
        const pen = cp.lat - wallMaxLat;
        if (pen > worstPen) {
          worstPen = pen;
          hitSide = 1;
          hitLx = lx; hitLz = lz;
          hitRx = cp.sample.rx;
          hitRz = cp.sample.rz;
          hitTireWall = rightIsConcretePit ? false : hasRightTire;
        }
      }
    }

    this.barrierHit = 0;
    // Soft lightweight polystyrene slalom board brush on Monza T1 straight-on escape road (gentle foam scrub, never a hard brick wall!)
    if (isInMonzaOpenChicane(this.track, postProj.s) && this.speed > 3.5 && isTouchingMonzaSlalomBoard(this.track, this.x, this.z, 0.72)) {
      this.vx *= 0.986;
      this.vz *= 0.986;
      this.barrierHit = Math.max(this.barrierHit, 0.08);
    }
    if (worstPen > 0 && hitSide !== 0) {
      // Push chassis center strictly back out along the exact wall normal so ZERO geometry clips through!
      const pushDir = -hitSide; // +1 pushes right (away from left wall), -1 pushes left (away from right wall)
      this.x += hitRx * pushDir * worstPen;
      this.z += hitRz * pushDir * worstPen;

      const vOut = (this.vx * hitRx + this.vz * hitRz) * hitSide; // > 0 means moving INTO the wall
      const rubbing = this._wheelOnWall(hFwdX, hFwdZ, hRgtX, hRgtZ, hitRx * hitSide, hitRz * hitSide, hitLx, hitLz);
      if (vOut > 0 && rubbing) {
        this._rubWall(rubbing, vOut, hitRx * hitSide, hitRz * hitSide, hitTireWall);
        this._noteWallStrike(vOut, rubbing.lx, rubbing.lz, hitRx * hitSide, hitRz * hitSide, 'tire');
      } else if (vOut > 0) {
        const restitution = hitTireWall ? 0.14 : 0.22;
        this.vx -= hitRx * hitSide * vOut * (1 + restitution);
        this.vz -= hitRz * hitSide * vOut * (1 + restitution);
        // Scraping along the wall slows the car in proportion to how hard it presses into it, never more.
        // (A fixed share taken on each of the 240 steps a second stopped the car dead for the lightest lean.)
        const press = vOut * (1 + restitution);
        const along = Math.hypot(this.vx, this.vz);
        const scrape = Math.min(0.22 * along, scrapeShare(press, hitTireWall ? 0.75 : 0.45) * press);
        if (along > 0.1) {
          this.vx *= 1 - scrape / along;
          this.vz *= 1 - scrape / along;
        }
        // Glancing-impact yaw deflection swings nose/tail smoothly parallel to barrier instead of wedging stuck!
        // Positive yawRate turns nose LEFT (-rgt): hitting RIGHT wall (+1) at nose (lx > 0) deflects nose LEFT (+yawRate)!
        const yawDeflect = hitSide * (hitLx / 2.9) * clamp(vOut * 0.14, 0, 1.45);
        this.yawRate = clamp(this.yawRate * 0.45 + yawDeflect, -2.6, 2.6);
        this.barrierHit = vOut > 0.65 ? clamp(vOut / 13, 0.08, 1) : 0;
        this._noteWallStrike(vOut, hitLx, hitLz, hitRx * hitSide, hitRz * hitSide, Math.abs(hitLx) > 2.2 ? 'wing' : 'body');
      } else {
        // Sliding along the barrier without pressing into it: a light drag (about a quarter of the speed a second)
        this.vx *= 0.9988;
        this.vz *= 0.9988;
        this.yawRate *= 0.86;
      }
      // Refresh chassis elevation after barrier pushback so tires stay flush on the verge!
      const clampedProj = this.track.projectPoint(this.x, this.z, this.trackS);
      this.trackS = clampedProj.s;
      this.trackLat = clampedProj.lat;
      this.y = clampedProj.groundY + this._seatLift;
    }

    // How the car sits on the slope, from the ground under its own four wheels (drawing only). Eased gently well off
    // the track, where the nearest piece of road can change suddenly inside a tight hairpin.
    const ws = this.wheels;
    const seat = seatOnWheels(ws[0].groundY, ws[1].groundY, ws[2].groundY, ws[3].groundY, this._seat || (this._seat = {}));
    const seatK = Math.min(1, dt * (Math.abs(this.trackLat) > s.hw + 1.5 ? 11 : 60));
    this.roadPitch += (seat.pitch - this.roadPitch) * seatK;
    this.roadBank += (seat.bank - this.roadBank) * seatK;
    this.roadWarp += (seat.warp - this.roadWarp) * seatK;
    this._seatLift += (seat.y - proj.groundY - this._seatLift) * seatK;

    // 11. Stiff Ground-Effect F1 Suspension & Load-Transfer Response (< 0.65° roll, zero rally wallow!)
    const filtRate = Math.min(1, dt * 28);
    this.axFilt += (this.axBody - this.axFilt) * filtRate;
    this.ayFilt += (this.ayBody - this.ayFilt) * filtRate;

    // Full 1:1 geometric kerb clearance at ANY speed (including stationary/slow cars & overhanging front wing endplates!)
    // When near either track edge, also sample front-wing tips (lx=+2.72m, lz=±1.00m) so endplates ride strictly above kerbs!
    if (Math.abs(this.trackLat) > s.hw - 1.4 && typeof this.track.getKerbHeightAt === 'function') {
      const fwlX = this.x + fwdX * 2.72 - rgtX * 1.00;
      const fwlZ = this.z + fwdZ * 2.72 - rgtZ * 1.00;
      const fwrX = this.x + fwdX * 2.72 + rgtX * 1.00;
      const fwrZ = this.z + fwdZ * 2.72 + rgtZ * 1.00;
      const pL = this.track.projectPoint(fwlX, fwlZ, this.trackS);
      const pR = this.track.projectPoint(fwrX, fwrZ, this.trackS);
      const wKL = this.track.getKerbHeightAt(pL.s, pL.lat, pL.sample.hw, 0.08);
      const wKR = this.track.getKerbHeightAt(pR.s, pR.lat, pR.sample.hw, 0.08);
      if (wKL > leftKerbBump) leftKerbBump = wKL;
      if (wKR > rightKerbBump) rightKerbBump = wKR;
      const wKF = Math.max(wKL, wKR);
      if (wKF > frontKerbBump) frontKerbBump = wKF;
    }

    const hL = leftKerbBump;
    const hR = rightKerbBump;
    const hF = frontKerbBump;
    const hRr = rearKerbBump;
    const halfTrack = 0.84;
    const maxKerbH = Math.max(hL, hR, hF, hRr);
    const kerbHeave = 0.5 * (hL + hR) + (maxKerbH > 0.005 ? 0.006 : 0);
    const kerbRoll = (hL - hR) / (2 * halfTrack); // +roll lifts +X (LEFT side in car frame), -roll lifts -X (RIGHT side)!
    const kerbPitch = (hF - hRr) / 3.6;           // +pitch lifts +Z (FRONT nose in car frame)!

    // The body rides on its springs. Its tilt has two parts, simply added together:
    //   1. kerb tilt - the exact geometric lift needed so floor and front wing clear a kerb (up to ~3.7 degrees), and
    //   2. lean under load - the nose dives under braking, the rear squats under power, the body rolls towards the
    //      outside of a corner. It is eased off while riding a kerb so it never pushes the floor into one.
    const kerbEase = 1 - clamp(maxKerbH / 0.04, 0, 0.82);

    // Ride height: downforce presses the car down progressively with speed (fastest at first, as the springs stiffen),
    // reaching its full 36 mm near top speed. (It used to reach the full amount by ~85 km/h and then stop.)
    const dfSquat = 0.036 * Math.sqrt(clamp(totalDf / 25000, 0, 1)) * kerbEase;
    const targetHeave = -dfSquat + kerbHeave;
    const heaveRate = targetHeave > this._baseHeave ? 64 : 28;
    this._baseHeave += (targetHeave - this._baseHeave) * Math.min(1, dt * heaveRate);

    // 1. Kerb tilt (same quick-up / slower-down response as before)
    const kerbPitchT = clamp(kerbPitch, -0.045, 0.045);
    const kerbRollT = clamp(kerbRoll, -0.065, 0.065);
    this._kerbPitch += (kerbPitchT - this._kerbPitch) * Math.min(1, dt * (kerbPitchT > this._kerbPitch ? 52 : 26));
    this._kerbRoll += (kerbRollT - this._kerbRoll) * Math.min(1, dt * (Math.abs(kerbRollT) > Math.abs(this._kerbRoll) ? 56 : 28));

    // 2. Lean under load. The body pitches about a point 0.9 m ahead of its centre (BODY_PITCH_PIVOT_Z), so under
    //    braking the front drops a little and the tail rises a lot, and under power the rear squats while the nose
    //    barely lifts - as on the real cars, whose front is the stiffer end.
    //    The front wing sits 46 mm off the road when the car is at rest, and the body is drawn 55% as low as a
    //    negative "heave" says (BODY_DRAWN_SQUAT). The dive is limited to what still leaves the wing 12 mm clear of
    //    the road at the current speed, so it is smaller at top speed (where the car already rides low).
    const drawnBase = this._baseHeave < 0 ? this._baseHeave * BODY_DRAWN_SQUAT : this._baseHeave;
    const noseRoom = 0.034 + Math.min(0, drawnBase);
    const diveMax = clamp(noseRoom / (2.93 - BODY_PITCH_PIVOT_Z), 0.003, 0.0125);
    const loadPitchT = Math.max(-diveMax, bodyPitchForAccel(this.axFilt) * kerbEase);
    const loadRollT = bodyRollForAccel(this.ayFilt) * kerbEase;
    // The body is a mass on springs and dampers: it takes about a tenth of a second to lean, runs slightly past
    // (under 10%) and settles, instead of following the forces rigidly.
    const wP = 22, zP = 0.60, wR = 26, zR = 0.70;
    this._loadPitchVel += (wP * wP * (loadPitchT - this._loadPitch) - 2 * zP * wP * this._loadPitchVel) * dt;
    this._loadPitch += this._loadPitchVel * dt;
    this._loadRollVel += (wR * wR * (loadRollT - this._loadRoll) - 2 * zR * wR * this._loadRollVel) * dt;
    this._loadRoll += this._loadRollVel * dt;

    this.pitch = this._kerbPitch + this._loadPitch;
    this.roll = this._kerbRoll + this._loadRoll;
    // The body is drawn rotating about the car's centre, so pitching about a point further forward means moving the
    // whole body up (dive) or down (squat) by the matching amount. Expressed in "heave" units for the car model.
    const drawnHeave = drawnBase - this._loadPitch * BODY_PITCH_PIVOT_Z;
    this.heave = drawnHeave < 0 ? drawnHeave / BODY_DRAWN_SQUAT : drawnHeave;

    // 12. Understeer / Oversteer Balance Telemetry (stays NEUTRAL during clean gripped cornering <~4.5° slip!)
    this.frontSlipDeg = (frontAlphaSum * 0.5) * (180 / Math.PI);
    this.rearSlipDeg = (rearAlphaSum * 0.5) * (180 / Math.PI);
    const fOver = Math.max(0, this.frontSlipDeg - 4.2);
    const rOver = Math.max(0, this.rearSlipDeg - 3.6);
    const rawWheelspinBias = (this.wheels[2].wheelspin + this.wheels[3].wheelspin) * 3.8;
    const rawLockupBias = (this.wheels[0].lockup + this.wheels[1].lockup) * 4.5;
    const speedGate = clamp((this.speedKmh - 28) / 45, 0, 1);
    const diffDeg = (rOver + rawWheelspinBias) - (fOver + rawLockupBias);
    const targetBalance = clamp((diffDeg / 3.4) * speedGate, -1, 1);
    this.balanceIndex += (targetBalance - this.balanceIndex) * Math.min(1, dt * 16);

    // Audio & VFX channels (wheelspinAudio scales by actual SLIP VELOCITY so 0 km/h standing starts chirp immediately!)
    this.frontScrubAudio += (frontScrub * clamp(this.speed / 12, 0, 1) - this.frontScrubAudio) * Math.min(1, dt * 18);
    this.rearHowlAudio += (rearHowl * clamp(this.speed / 10, 0, 1) - this.rearHowlAudio) * Math.min(1, dt * 18);
    const spinTargetAudio = maxWheelspin * clamp(maxSpinSlipVel / 2.8, 0, 1);
    this.wheelspinAudio += (spinTargetAudio - this.wheelspinAudio) * Math.min(1, dt * 24);
    this.wheelspinAmount += (maxWheelspin - this.wheelspinAmount) * Math.min(1, dt * 22);
    this.rearSpinSlipVel += (maxSpinSlipVel - this.rearSpinSlipVel) * Math.min(1, dt * 20);
    const spinSum = this.wheels[2].wheelspin + this.wheels[3].wheelspin;
    const targetSpinPan = spinSum > 0.02 ? clamp((this.wheels[3].wheelspin - this.wheels[2].wheelspin) / spinSum, -0.55, 0.55) : 0;
    this.rearSpinPan += (targetSpinPan - this.rearSpinPan) * Math.min(1, dt * 16);
    const maxWheelLock = Math.max(this.wheels[0].lockup, this.wheels[1].lockup);
    this.lockupAudio += (maxWheelLock * clamp(this.speed / 14, 0, 1) - this.lockupAudio) * Math.min(1, dt * 22);
    let gravelWheels = 0;
    for (let i = 0; i < 4; i++) {
      if (this.wheels[i].surface === SURFACE.GRAVEL) gravelWheels++;
    }
    this.gravelAudio = (gravelWheels / 4) * clamp(this.speed / 12, 0, 1);
    const fTotal = Math.max(1, this.wheels[0].fz + this.wheels[1].fz);
    this.frontLoadPan = clamp((this.wheels[1].fz - this.wheels[0].fz) / fTotal, -0.65, 0.65);
    const totalKerbW = leftKerbWheels + rightKerbWheels;
    const kerbSpdGain = clamp(this.speed / 14, 0, 1);
    this.kerbWheelFrac = totalKerbW / 4;
    this.kerbRumbleLeft = leftKerbRumbleRaw * kerbSpdGain;
    this.kerbRumbleRight = rightKerbRumbleRaw * kerbSpdGain;
    this.kerbRumbleFront = frontKerbRumbleRaw * kerbSpdGain;
    this.kerbRumbleRear = rearKerbRumbleRaw * kerbSpdGain;
    this.kerbHeightMax = kerbHeightPeak;
    this.kerbToothPitch = activeKerbToothM;
    this.kerbType = activeKerbType;
    const lrSum = leftKerbRumbleRaw + rightKerbRumbleRaw;
    this.kerbPan = lrSum > 0.01
      ? clamp((rightKerbRumbleRaw - leftKerbRumbleRaw) / lrSum, -0.95, 0.95)
      : (totalKerbW > 0 ? clamp((rightKerbWheels - leftKerbWheels) / totalKerbW, -0.95, 0.95) : 0);
    this.kerbRumbleAudio = maxRumble * kerbSpdGain;
    this.kerbStraddle = clamp(Math.max(this.kerbPlankStrike, centerKerbH > 0.025 ? (centerKerbH - 0.025) / 0.065 : 0), 0, 1);
    this.offTrack = offCount >= 3;
    this.currentSurface = this.wheels[0].surface;

    // Titanium floor sparks at high downforce compression (>255 km/h) OR straddling/bottoming a tall raised kerb!
    const highSpeedCompression = this.speedKmh > 255 && (verticalCurveAccel > 0.35 || maxRumble > 0.25 || Math.sin(this.trackS * 0.9) > 0.82);
    const aeroSparks = highSpeedCompression ? clamp((this.speedKmh - 250) / 70, 0.2, 1) : 0;
    const kerbSparks = this.kerbPlankStrike > 0.12 && this.speed > 12 ? clamp(this.kerbPlankStrike * (this.speed / 28), 0.15, 1) : 0;
    this.sparkIntensity = Math.max(aeroSparks, kerbSparks);

    this._updateWheelWorldPositions();
  }

  _updateWheelWorldPositions() {
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const fwdX = sinY, fwdZ = cosY;
    const rgtX = -cosY, rgtZ = sinY;
    for (const w of this.wheels) {
      w.worldX = this.x + fwdX * w.lx + rgtX * w.lz;
      w.worldZ = this.z + fwdZ * w.lx + rgtZ * w.lz;
    }
  }
}
