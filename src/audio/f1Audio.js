import { TrackAudio } from './trackAudio.js';

// Sample-Accurate 48 kHz Physical-Modeling AudioWorklet Formula 1 Power-Unit & Chassis Foley DSP Engine
// Replaces simple additive sine waves with:
//   - Sharp asymmetric Rosenberg-style cylinder blowdown pressure shocks + stochastic per-cycle timing/pressure jitter
//   - Throttle-coupled self-phase-modulated (Bessel J_n) rich combustion harmonics (up to 18th+ order, zero MIDI organ sound!)
//   - Unequal-length 3-into-1 / 5-into-1 primary exhaust header delay lines -> authentic phase-cancellation "rip & tear"
//   - Firing-rate ring-modulated supersonic exhaust gas turbulence + pneumatic valvetrain / mechanical chatter
//   - Damped titanium collector waveguide + asymmetric N-wave exhaust steepening saturation
//   - Realistic noisy compressor air-whoosh turbocharger + shaft-modulated straight-cut gearbox mesh + MGU-K whine
// Supports two selectable acoustic profiles:
//   - 'v6':  Modern 1.6L 90° V6 Turbo Hybrid (Honda RBPT / Ferrari-style gnarly baritone rasp, hollow cylinder-cut overrun, turbo flutter, MGU-K)
//   - 'v10': Classic 3.0L Naturally Aspirated V10 Scream (Interlagos early-2000s singing brassy trumpet wail!)

export const ENGINE_WORKLET_SOURCE = /* js */ `
class F1EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 4400, minValue: 2000, maxValue: 20000, automationRate: 'k-rate' },
      { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'brake', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'speed', defaultValue: 0, minValue: 0, maxValue: 110, automationRate: 'k-rate' },
      { name: 'gear', defaultValue: 1, minValue: 1, maxValue: 8, automationRate: 'k-rate' },
      { name: 'turbo', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'ers', defaultValue: 0, minValue: 0, maxValue: 1.5, automationRate: 'k-rate' },
      { name: 'upshift', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'downshift', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'backfire', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'boostLift', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'limiter', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'tcCut', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'v10Mode', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'pitch', defaultValue: 1, minValue: 0.3, maxValue: 1.5, automationRate: 'k-rate' }, // engine note
      { name: 'whine', defaultValue: 1, minValue: 0.3, maxValue: 1.5, automationRate: 'k-rate' }, // gearbox, turbo, electric motor
    ];
  }

  constructor() {
    super();
    this.crankPhase = 0; // [0..1) = one full 720-degree 4-stroke cycle (2 crank revolutions)
    this.prevCylIdx = -1;
    this.cycleCount = 0;
    this.seed = 0x9e3779b9;

    // 10 independent cylinder blowdown pressure slots (6 active in V6, 10 in V10)
    this.cylAge = new Float32Array(10).fill(1.0);     // normalized phase [0..1+] since exhaust valve opening
    this.cylAmp = new Float32Array(10);               // peak combustion pressure of this firing
    this.cylDur = new Float32Array(10).fill(0.004);   // blowdown pulse width in seconds
    this.cylCut = new Uint8Array(10);                 // 1 = cold scavenge/overrun air puff (hollow RBPT rattle!)
    this.cylBankGain = new Float32Array(10);
    // Unequal primary header runner delays (in seconds @ ~540 m/s hot exhaust sound speed!)
    this.cylHeaderDelaySec = new Float32Array([
      0.00094, 0.00108, 0.00121, 0.00099, 0.00116,
      0.00129, 0.00103, 0.00114, 0.00125, 0.00097,
    ]);
    for (let i = 0; i < 10; i++) {
      this.cylBankGain[i] = i % 2 === 0 ? 1.05 : 0.94;
    }

    // Per-sample smooth parameter followers + tiny stochastic RPM flame-front flutter
    this.sRpm = 4400;
    this.sThr = 0;
    this.sTurbo = 0;
    this.sErs = 0;
    this.rpmWander = 0;

    // Mechanical phases (gearbox, turbo blade-pass, wastegate flutter, MGU-K, limiter)
    this.gearPhase = 0;
    this.gearShaftPhase = 0;
    this.turboPhase = 0;
    this.flutterPhase = 0;
    this.mgukPhase = 0;
    this.mgukSubPhase = 0;
    this.limiterPhase = 0;
    this.tcPhase = 0;

    // Multi-band state-variable / 1-pole filters for chaotic exhaust turbulence & mechanical grit
    this.turbLp1 = 0;
    this.turbLp2 = 0;
    this.turbHpPrev = 0;
    this.mechLp = 0;
    this.mechPrev = 0;
    this.turboNoiseLp = 0;
    this.turboNoisePrev = 0;
    this.turboBp1 = 0;
    this.turboBp2 = 0;

    // Pop / backfire & seamless-upshift shock states
    this.popEnv = 0;
    this.popLp = 0;
    this.popPhase = 0;
    this.popCooldown = 0;
    this.shiftThumpEnv = 0;
    this.prevUpshift = 0;

    // Physical unequal primary header + titanium collector waveguide delay lines (with LP damping!)
    const maxDelay = 1024;
    this.hdrBufL = new Float32Array(maxDelay);
    this.hdrBufR = new Float32Array(maxDelay);
    this.pipeBufL = new Float32Array(maxDelay);
    this.pipeBufR = new Float32Array(maxDelay);
    this.pipeLpL = 0;
    this.pipeLpR = 0;
    this.bufIdx = 0;
    this.bufMask = maxDelay - 1; // power-of-2 bitmask = fast wrap!

    // Dynamic onboard-mic warmth & 18 Hz DC blocker
    this.warmLpL = 0;
    this.warmLpR = 0;
    this.dcL = 0;
    this.dcR = 0;
  }

  rand() {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return (this.seed / 4294967296) * 2 - 1;
  }

  process(_inputs, outputs, parameters) {
    const out = outputs[0];
    if (!out || !out.length) return true;
    const outL = out[0];
    const outR = out[1] || outL;

    const targetRpm = parameters.rpm[0];
    const targetThr = parameters.throttle[0];
    const brake = parameters.brake[0];
    const speed = parameters.speed[0];
    const gear = Math.round(parameters.gear[0]);
    const targetTurbo = parameters.turbo[0];
    const ers = parameters.ers[0];
    const upshift = parameters.upshift[0];
    const downshift = parameters.downshift[0];
    const backfire = parameters.backfire[0];
    const boostLift = parameters.boostLift[0];
    const limiter = parameters.limiter[0];
    const tcCut = parameters.tcCut[0];
    const isV10 = parameters.v10Mode[0] > 0.5;
    const pitch = parameters.pitch[0];
    const whine = parameters.whine[0];

    const nCyl = isV10 ? 10 : 6;
    const effTargetRpm = isV10 ? 4800 + (targetRpm - 4200) * 1.48 : targetRpm;
    const blipRpm = downshift > 0.08 ? effTargetRpm * (1 + downshift * 0.095) : effTargetRpm;

    if (upshift > 0.5 && this.prevUpshift <= 0.5) {
      this.shiftThumpEnv = 1.0;
    }
    this.prevUpshift = upshift;

    const sr = sampleRate;
    const invSr = 1 / sr;
    const mask = this.bufMask;

    // Unequal collector & tailpipe standing-wave delays (hot titanium acoustic velocity ~560 m/s)
    const pipeDelayL = Math.max(16, Math.min(mask - 2, Math.round((sr / pitch) * (isV10 ? 0.00108 : 0.00162))));
    const pipeDelayR = Math.max(16, Math.min(mask - 2, Math.round((sr / pitch) * (isV10 ? 0.00124 : 0.00189))));
    const hdrTap1 = Math.max(10, Math.min(mask - 2, Math.round((sr / pitch) * (isV10 ? 0.00052 : 0.00074))));
    const hdrTap2 = Math.max(10, Math.min(mask - 2, Math.round((sr / pitch) * (isV10 ? 0.00083 : 0.00119))));
    const hdrTap3 = Math.max(10, Math.min(mask - 2, Math.round((sr / pitch) * (isV10 ? 0.00112 : 0.00153))));

    for (let i = 0; i < outL.length; i++) {
      // Smooth RPM / load followers + tiny organic flame-front micro-wander (clean & musical, zero broken jitter!)
      this.sRpm += (blipRpm - this.sRpm) * 0.0052;
      this.sThr += (targetThr - this.sThr) * 0.0038;
      this.sTurbo += (targetTurbo - this.sTurbo) * 0.0022;
      const nRaw = this.rand();
      this.rpmWander += (nRaw * 0.0014 - this.rpmWander) * 0.012;

      const rpmNorm = Math.max(0, Math.min(1, (this.sRpm - 4000) / (isV10 ? 14200 : 8800)));
      const load = Math.max(this.sThr, downshift * 0.62);
      if (this.popCooldown > 0) this.popCooldown -= invSr;

      // Tight high-strung F1 pit-lane cam-overlap idle purr below 5,400 RPM
      const idleAmt = Math.max(0, 1 - (this.sRpm - 4200) / 1200);
      const lope = 1.0 + idleAmt * (Math.sin(this.crankPhase * 6.2831853) * 0.0085 + Math.sin(this.crankPhase * 12.56637) * 0.0035);

      const cycleHz = (this.sRpm * pitch * lope * (1.0 + this.rpmWander)) / 120;
      const fireHz = cycleHz * nCyl;

      this.crankPhase += cycleHz * invSr;
      if (this.crankPhase >= 1.0) {
        this.crankPhase -= 1.0;
        this.cycleCount++;
      }

      // Hard spark-cut rev limiter (~28 Hz) + selective-cylinder F1 Traction-Control ignition retard (~36-46 Hz purr!)
      this.limiterPhase += 28.0 * invSr;
      if (this.limiterPhase >= 1.0) this.limiterPhase -= 1.0;
      const revCut = limiter > 0.5 && this.limiterPhase < 0.46;
      this.tcPhase += (36.0 + tcCut * 10.0) * invSr;
      if (this.tcPhase >= 1.0) this.tcPhase -= 1.0;
      const tcRetardPulse = tcCut > 0.08 && this.tcPhase < Math.min(0.42, tcCut * 0.52);
      const shiftCut = upshift > 0.32;

      // Trigger individual cylinder blowdown shocks cleanly (deterministic overrun bank rhythm — zero random misfires!)
      const jitteredPos = (this.crankPhase * nCyl) % nCyl;
      const cylIdx = Math.floor(jitteredPos);
      if (cylIdx !== this.prevCylIdx) {
        this.prevCylIdx = cylIdx;

        // Smooth [0..1] overrun blend when off-throttle above idle
        const overrunBlend = Math.max(0, 1 - load / 0.14) * Math.max(0, Math.min(1, (this.sRpm - 5000) / 1400));
        const hardCut = revCut; // seamless-shift upshift uses a gentle torque dip instead of a harsh blackout!

        // Base firing period scales blowdown pulse duration naturally with RPM
        const firePeriod = 1 / Math.max(60, fireHz);
        const timingVar = 0.965 + (this.rand() * 0.5 + 0.5) * 0.07;
        this.cylAge[cylIdx] = 0;
        this.cylDur[cylIdx] = firePeriod * (isV10 ? 1.55 : 1.72) * timingVar;

        if (!hardCut) {
          // Subtle natural cycle-to-cycle variance (±5.5%) keeps it alive without sounding broken!
          const pressJitter = 0.945 + (this.rand() * 0.5 + 0.5) * 0.11;
          const orderWeight = !isV10
            ? (cylIdx === 0 || cylIdx === 3 ? 1.14 : 0.96)
            : (cylIdx === 0 || cylIdx === 5 ? 1.08 : 0.98);
          // Smooth, ECU-locked periodic half-order bank-alternating overrun growl (NO chaotic dropouts!)
          const overrunAtten = !isV10 && ((cylIdx & 1) === 1) ? (1.0 - overrunBlend * 0.58) : 1.0;
          // Authentic selective-cylinder TC ignition retard (tight raspy purr instead of harsh 100% engine cutout!)
          const tcAtten = tcRetardPulse && ((cylIdx & 1) === 1) ? (1.0 - Math.min(0.64, tcCut * 0.78)) : 1.0;
          // Seamless F1 gearbox upshift: smooth ~32% momentary retard dip (no jarring cutout!)
          const shiftAtten = shiftCut ? 0.68 : 1.0;
          this.cylAmp[cylIdx] = (0.20 + 0.80 * load) * pressJitter * orderWeight * overrunAtten * tcAtten * shiftAtten;
          this.cylCut[cylIdx] = 0;
        } else {
          this.cylAmp[cylIdx] = 0.07;
          this.cylCut[cylIdx] = 1;
        }

        // Subtle, warm downshift exhaust burble (trimmed down so downshifts never pop loudly!)
        if (backfire > 0.12 && this.sThr < 0.08 && this.popCooldown <= 0 && (this.rand() * 0.5 + 0.5) > 0.68) {
          this.popEnv = Math.min(0.48, this.popEnv + 0.24 + (this.rand() * 0.5 + 0.5) * 0.14);
          this.popCooldown = 0.12 + (this.rand() * 0.5 + 0.5) * 0.12;
        }
      }

      // 1. Sum Physical Asymmetric Cylinder Blowdown Pressure Shocks (Rosenberg / N-wave valve-opening profile!)
      let bankL = 0;
      let bankR = 0;
      let totalPress = 0;
      let scavengeHollow = 0;

      for (let c = 0; c < nCyl; c++) {
        const amp = this.cylAmp[c];
        if (amp < 0.002) continue;
        const age = this.cylAge[c] + invSr / this.cylDur[c];
        this.cylAge[c] = age;
        if (age >= 1.65) {
          this.cylAmp[c] = 0;
          continue;
        }

        let pulse;
        if (this.cylCut[c] === 0) {
          // Steep supersonic valve-opening rise (~10% of pulse) -> exponential gas blowdown -> negative suction trough!
          const rise = 1.0 - Math.exp(-age * (isV10 ? 18.0 : 15.5));
          const tail = Math.exp(-age * (isV10 ? 4.4 : 3.9));
          const suction = -0.34 * Math.sin(Math.min(1.5, age) * 4.18879) * Math.exp(-age * 2.2);
          // Soft rounded header excitation transient on valve crack (zero harsh sharpness!)
          const crack = Math.sin(age * (isV10 ? 18.0 : 13.5)) * Math.exp(-age * 11.5) * (0.025 + 0.085 * load);
          pulse = (rise * tail * 1.48 + suction + crack) * amp;
        } else {
          // Hollow low-mid overrun pumping pulse (dull thumpy compression braking rattle)
          const env = Math.sin(Math.min(1.0, age) * 3.1415926) * Math.exp(-age * 2.6);
          pulse = (env * 0.85 - 0.30 * Math.sin(age * 9.4) * env) * amp;
          scavengeHollow += env * amp;
        }

        const g = this.cylBankGain[c];
        if ((c & 1) === 0) bankL += pulse * g;
        else bankR += pulse * g;
        totalPress += Math.abs(pulse);
      }

      // 2. Load-Coupled Self-Phase-Modulated (Bessel J_n) Combustion Harmonic Core!
      // Instead of 3 sterile sine waves, sin(φ + β·sin(φ)) generates 15-22+ natural brassy F1 exhaust orders!
      const fPhi = this.crankPhase * nCyl * 6.2831853;
      const cPhi = this.crankPhase * 6.2831853;
      const modIdx = revCut
        ? 0.30
        : (isV10 ? (0.50 + load * 1.06 + rpmNorm * 0.24) : (0.42 + load * 0.90 + rpmNorm * 0.20)) * (shiftCut ? 0.72 : 1.0);

      // Asymmetric FM wave-steepening: rich harmonic trumpet edge that opens snarling under throttle!
      const fmMain = Math.sin(fPhi + modIdx * Math.sin(fPhi + 0.35 * Math.sin(fPhi)));
      // Sub-firing crank-order growl (0.5x firing = 1.5x crank & 2.25x crank on V6; 0.5x & 1.5x on V10!)
      const subOrder = isV10
        ? (0.36 * Math.sin(cPhi * 5.0 + 0.9 * load * Math.sin(cPhi * 5.0)) + 0.22 * Math.sin(cPhi * 2.5))
        : (0.46 * Math.sin(cPhi * 3.0 + 1.1 * load * Math.sin(cPhi * 1.5))
          + 0.30 * Math.sin(cPhi * 1.5)
          + 0.26 * Math.sin(cPhi * 4.5 + 0.65 * Math.sin(fPhi)));

      // Slight continuous chaos phase-smear prevents locked organ buzz
      const coreGain = (revCut ? 0.08 : (0.14 + 0.42 * load) * (shiftCut ? 0.72 : 1.0)) * (0.65 + 0.55 * rpmNorm);
      const besselCore = (fmMain * 0.66 + subOrder * 0.52) * coreGain;

      // 3. Firing-Rate Ring-Modulated Supersonic Exhaust Gas Turbulence + Pneumatic Valvetrain Grit!
      // Warmer lowpass bandwidth keeps full-bodied exhaust texture without harsh upper fizz!
      this.turbLp1 += (nRaw - this.turbLp1) * (0.14 + rpmNorm * 0.16);
      this.turbLp2 += (this.turbLp1 - this.turbLp2) * (0.24 + rpmNorm * 0.16);
      const turbBand = this.turbLp2 - this.turbHpPrev * 0.68;
      this.turbHpPrev = this.turbLp2;

      // Soft upper mechanical airbox texture (greatly tamed to eliminate ear fatigue!)
      const nMech = this.rand();
      this.mechLp += (nMech - this.mechLp) * (0.34 + rpmNorm * 0.18);
      const mechHp = this.mechLp - this.mechPrev * 0.84;
      this.mechPrev = this.mechLp;

      const pressGate = Math.min(2.0, 0.14 + totalPress * 0.66);
      const gasRoar = turbBand * pressGate * (0.045 + 0.30 * load);
      const mechRasp = mechHp * (0.008 + 0.028 * rpmNorm) * (0.14 + 0.86 * load);

      // 4. Subtle Seamless-Shift Ignition-Retard Breath (eliminates heavy kick-drum thump on gear changes!)
      let shiftThump = 0;
      if (this.shiftThumpEnv > 0.002) {
        this.shiftThumpEnv *= Math.exp(-125 * invSr);
        const snap = Math.tanh((turbBand * 1.45 + Math.sin(this.shiftThumpEnv * 18.0) * 0.18) * 1.15);
        shiftThump = snap * this.shiftThumpEnv * 0.14;
      }

      // 5. Subtle Muted Downshift Exhaust Burble (soft warm roll-off, no sharp pops!)
      let popSig = 0;
      if (this.popEnv > 0.003) {
        this.popEnv *= Math.exp(-105 * invSr);
        this.popLp += (nRaw - this.popLp) * 0.18;
        this.popPhase += (115 + this.popEnv * 110) * invSr;
        const burst = Math.tanh((this.popLp * 2.1 + Math.sin(this.popPhase * 6.2831853) * 0.22) * 1.35);
        popSig = burst * this.popEnv * 0.21;
      }

      // 6. Unequal 3-into-1 / 5-into-1 Primary Header Multi-Tap Interference ("Rip & Tear" timbre!)
      const inL = bankL * 0.68 + bankR * 0.22 + besselCore + gasRoar + mechRasp + shiftThump + popSig;
      const inR = bankR * 0.68 + bankL * 0.22 + besselCore + gasRoar + mechRasp + shiftThump + popSig;
      this.hdrBufL[this.bufIdx] = inL;
      this.hdrBufR[this.bufIdx] = inR;

      const hL = inL * 0.54
        + this.hdrBufL[(this.bufIdx - hdrTap1) & mask] * 0.28
        - this.hdrBufL[(this.bufIdx - hdrTap2) & mask] * 0.21
        + this.hdrBufL[(this.bufIdx - hdrTap3) & mask] * 0.16;
      const hR = inR * 0.54
        + this.hdrBufR[(this.bufIdx - hdrTap2) & mask] * 0.28
        - this.hdrBufR[(this.bufIdx - hdrTap3) & mask] * 0.21
        + this.hdrBufR[(this.bufIdx - hdrTap1) & mask] * 0.16;

      // 7. Two-Stage Warm Asymmetric Exhaust Saturation (smooth & rounded, zero brittle digital buzz!)
      const drive = 1.04 + load * (isV10 ? 1.15 : 1.26);
      const asym = 0.03 + load * 0.08;
      const drvL = Math.tanh(hL * drive + asym * hL * Math.abs(hL) + (asym * 0.35) * hL * hL) / Math.tanh(drive * 0.78);
      const drvR = Math.tanh(hR * drive + asym * hR * Math.abs(hR) + (asym * 0.35) * hR * hR) / Math.tanh(drive * 0.78);

      const tapPipeL = this.pipeBufL[(this.bufIdx - pipeDelayL) & mask];
      const tapPipeR = this.pipeBufR[(this.bufIdx - pipeDelayR) & mask];
      // Lowpass damping inside the titanium pipe feedback loop prevents harsh digital comb buzz!
      this.pipeLpL += (tapPipeL - this.pipeLpL) * (isV10 ? 0.52 : 0.40);
      this.pipeLpR += (tapPipeR - this.pipeLpR) * (isV10 ? 0.52 : 0.40);
      const fbAmt = isV10 ? 0.34 : 0.30;
      const combL = drvL + this.pipeLpL * fbAmt;
      const combR = drvR + this.pipeLpR * fbAmt;
      this.pipeBufL[this.bufIdx] = Math.max(-2.5, Math.min(2.5, combL));
      this.pipeBufR[this.bufIdx] = Math.max(-2.5, Math.min(2.5, combR));
      this.bufIdx = (this.bufIdx + 1) & mask;

      // 8. Realistic Straight-Cut Sequential Gearbox Mesh (gritty shaft-modulated tooth harmonics, NOT pure sine!)
      const gearToothMult = 1.0 + (8 - gear) * 0.06;
      const transHz = (340 + speed * 27.5 * gearToothMult) * whine;
      this.gearPhase += transHz * invSr;
      this.gearShaftPhase += (18 + speed * 1.45) * invSr;
      if (this.gearPhase >= 1) this.gearPhase -= 1;
      if (this.gearShaftPhase >= 1) this.gearShaftPhase -= 1;
      const gp = this.gearPhase * 6.2831853;
      const shaftAm = 0.76 + 0.24 * Math.sin(this.gearShaftPhase * 6.2831853);
      const gearMesh = (Math.sin(gp + 0.45 * Math.sin(gp)) * 0.74 + Math.sin(gp * 2.0) * 0.14 + mechHp * 0.12) * shaftAm;
      const transLoad = Math.min(1, speed / 20) * (0.009 + 0.019 * Math.max(this.sThr, brake * 0.72));
      const transSig = gearMesh * transLoad;

      // 9. Realistic Turbulent Air-Whoosh Turbocharger + Lift-Off Wastegate Flutter ("stutututu", NOT sine whistle!)
      let turboSig = 0;
      if (!isV10 && (this.sTurbo > 0.02 || boostLift > 0.02)) {
        const tHz = (2500 + this.sTurbo * 3400 + rpmNorm * 850) * whine;
        this.turboPhase += tHz * invSr;
        if (this.turboPhase >= 1) this.turboPhase -= 1;
        // Resonant narrowband filtered compressor air hiss
        const fCut = Math.min(0.85, (2.0 * Math.sin(3.1415926 * Math.min(0.42, tHz * invSr))));
        this.turboBp1 += fCut * (nRaw - this.turboBp2 - this.turboBp1 * 0.16);
        this.turboBp2 += fCut * this.turboBp1;

        let flutter = 1.0;
        if (boostLift > 0.02) {
          this.flutterPhase += 18.5 * invSr;
          if (this.flutterPhase >= 1) this.flutterPhase -= 1;
          const chop = Math.pow(Math.max(0, Math.sin(this.flutterPhase * 6.2831853)), 2.2);
          flutter = 0.20 + 2.2 * chop * boostLift;
        }
        const airWhoosh = this.turboBp1 * 0.78 + Math.sin(this.turboPhase * 6.2831853) * 0.22;
        turboSig = airWhoosh * (0.014 * this.sTurbo + 0.028 * boostLift) * flutter;
      }

      // 10. 2026-spec MGU-K Hybrid Electric Turbine Whir (smooth attack/release + rich inverter harmonics!)
      const ersRate = ers > this.sErs ? 0.0016 : 0.00048;
      this.sErs += (ers - this.sErs) * ersRate;
      let mgukSig = 0;
      let mgukAir = 0;
      const autoDeploy = !isV10 && this.sThr > 0.74 && speed > 28 ? (this.sThr - 0.74) * 1.7 : 0;
      const regen = !isV10 && brake > 0.15 && speed > 14 ? 0.65 * brake : 0;
      const passiveAct = Math.max(autoDeploy, regen);
      if (this.sErs > 0.004 || passiveAct > 0.01) {
        const otPitchBoost = Math.max(0, this.sErs - 1.0) * 260;
        const mHz = (690 + speed * 25.0 + otPitchBoost) * whine;
        this.mgukPhase += mHz * invSr;
        this.mgukSubPhase += (mHz * 0.5) * invSr;
        if (this.mgukPhase >= 1) this.mgukPhase -= 1;
        if (this.mgukSubPhase >= 1) this.mgukSubPhase -= 1;
        const mp = this.mgukPhase * 6.2831853;
        const spSub = this.mgukSubPhase * 6.2831853;
        const whirWave =
          Math.sin(mp + 0.48 * Math.sin(mp * 2.0)) * 0.66 +
          Math.sin(spSub) * 0.28 +
          Math.sin(mp * 3.0) * 0.14;
        const passiveAmp = passiveAct * 0.030;
        const deployAmp = this.sErs * (isV10 ? 0.062 : 0.092);
        // Split active ERS deploy between pre-saturation body (glues with engine) & clean upper shimmer
        // so the electric whir stays unmistakably audible even at 12,000 RPM full-throttle exhaust roar!
        mgukSig = whirWave * Math.max(passiveAmp, deployAmp * 0.58);
        mgukAir = whirWave * (deployAmp * 0.46);
      }

      // Final onboard broadcast-microphone soft-knee saturation + subtle warm HF shelf + 18 Hz DC blocker
      const sumL = (combL * 0.72 + transSig + turboSig + mgukSig);
      const sumR = (combR * 0.72 + transSig + turboSig + mgukSig);
      const satL = Math.tanh(sumL * 1.28);
      const satR = Math.tanh(sumR * 1.28);
      // Warm analog broadcast onboard-mic capsule lowpass roll-off (~2.5 kHz removes sharp/piercing fatigue!)
      this.warmLpL += (satL - this.warmLpL) * 0.25;
      this.warmLpR += (satR - this.warmLpR) * 0.25;
      this.dcL += (this.warmLpL - this.dcL) * 0.0024;
      this.dcR += (this.warmLpR - this.dcR) * 0.0024;
      const finalL = Math.max(-0.92, Math.min(0.92, (this.warmLpL - this.dcL) * 0.78 + mgukAir));
      const finalR = Math.max(-0.92, Math.min(0.92, (this.warmLpR - this.dcR) * 0.78 + mgukAir));
      outL[i] = Number.isFinite(finalL) ? finalL : 0;
      outR[i] = Number.isFinite(finalR) ? finalR : 0;
    }

    return true;
  }
}

registerProcessor('f1-engine-processor', F1EngineProcessor);
`;

function createNoiseBuffer(ctx, seconds = 2.5) {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(1, Math.floor(sr * seconds), sr);
  const data = buf.getChannelData(0);
  // Pink-tinted broadband noise (far warmer and less fatiguing than raw white noise!)
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < data.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + w * 0.029;
    b1 = 0.985 * b1 + w * 0.032;
    b2 = 0.950 * b2 + w * 0.048;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.22) * 1.8));
  }
  return buf;
}

/** Synthesize a physical 34ms stereo F1 Carbon-Monocoque / Airbox / Inconel Exhaust-Cavity Impulse Response!
 *  Just like a real guitar cabinet IR removes buzzy "synth/MIDI" character, convolving the raw combustion pulses
 *  with 20+ structural tub, airbox plenum, and titanium tailpipe modal resonances + micro-reflections creates
 *  unmistakable physical FIA onboard microphone presence! */
function createEngineBodyImpulse(ctx) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 0.034);
  const buf = ctx.createBuffer(2, len, sr);
  // Real multi-modal acoustic resonances: [freqHz, amplitude, decayRateSec^-1, stereoDetune]
  const modes = [
    [86,   0.38, 120,  1.00], // carbon tub longitudinal bass boom
    [138,  0.46, 155,  1.02], // floor/diffuser low chest punch
    [205,  0.42, 185,  0.98], // monocoque firewall resonance
    [315,  0.50, 230,  1.03], // airbox overhead plenum primary
    [470,  0.48, 270,  0.97], // intake trumpet Helmholtz mode
    [685,  0.44, 310,  1.02], // carbon engine-cover shell mode
    [940,  0.52, 360,  0.98], // 3-into-1 primary header merge
    [1210, 0.56, 410,  1.03], // Inconel collector brassy bark
    [1490, 0.52, 460,  0.97], // titanium tailpipe horn peak
    [1860, 0.30, 560,  1.04], // softened upper exhaust warmth
    [2340, 0.20, 660,  0.96], // rear-wing / diffuser reflection shimmer
    [2980, 0.13, 780,  1.03], // gentle upper valve-train presence
    [3820, 0.08, 940,  0.97], // subtle high exhaust air-edge
    [5150, 0.035, 1180, 1.02], // damped microphone grill roll-off
  ];

  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    // Crisp direct dry acoustic wavefront + tight early asphalt / rear-wing / halo micro-taps
    d[0] = 0.62;
    const taps = [
      [0.00055,  0.24],
      [0.00125, -0.19],
      [0.00230,  0.17],
      [0.00390, -0.13],
      [0.00640,  0.10],
      [0.01020, -0.07],
    ];
    for (const [sec, gain] of taps) {
      const idx = Math.min(len - 1, Math.floor(sr * (sec + ch * 0.00018)));
      d[idx] += gain;
    }

    let seed = ch === 0 ? 0x13579bdf : 0x2468ace1;
    const rng = () => {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      return ((seed >>> 0) / 4294967296) * 2 - 1;
    };

    for (let i = 1; i < len; i++) {
      const t = i / sr;
      let s = 0;
      for (let m = 0; m < modes.length; m++) {
        const [hz, amp, dec, det] = modes[m];
        const f = ch === 0 ? hz : hz * det;
        s += Math.sin(6.2831853 * f * t + m * 1.13 + ch * 0.4) * amp * Math.exp(-dec * t);
      }
      // Micro-diffuse carbon-cavity texture tail
      s += rng() * 0.075 * Math.exp(-260 * t);
      // Gentle cosine fade-out on final 4ms
      const fade = i > len - Math.floor(sr * 0.004) ? (len - i) / Math.floor(sr * 0.004) : 1;
      d[i] += s * 0.052 * fade;
    }

    // RMS-normalize IR so convolution gain matches raw signal predictably
    let energy = 0;
    for (let i = 0; i < len; i++) energy += d[i] * d[i];
    const norm = 1.0 / Math.max(0.25, Math.sqrt(energy));
    for (let i = 0; i < len; i++) d[i] *= norm;
  }
  return buf;
}

/** Synthesize a crisp 115ms open-air circuit / grandstand early-reflection stereo impulse response */
function createCircuitImpulse(ctx) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 0.115);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, 2.8);
      // Distinct early reflections (asphalt bounce ~4ms, pit wall ~14ms, grandstand ~38ms)
      let tap = (Math.random() * 2 - 1) * env * 0.22;
      if (i === Math.floor(sr * (0.004 + ch * 0.0005))) tap += 0.55;
      if (i === Math.floor(sr * (0.015 + ch * 0.0018))) tap += 0.36;
      if (i === Math.floor(sr * (0.038 - ch * 0.0022))) tap += 0.24;
      d[i] = tap;
    }
  }
  return buf;
}

/** Enclosed concrete tunnel impulse response (0.46 s tail with tight wall flutter for Monaco's Tunnel Louis II). */
function createTunnelImpulse(ctx) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 0.46);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, 1.9);
      let tap = (Math.random() * 2 - 1) * env * 0.34;
      if (i === Math.floor(sr * (0.011 + ch * 0.0014))) tap += 0.62;
      if (i === Math.floor(sr * (0.023 - ch * 0.0019))) tap += 0.48;
      if (i === Math.floor(sr * (0.041 + ch * 0.0021))) tap += 0.34;
      if (i === Math.floor(sr * (0.068 - ch * 0.0025))) tap += 0.22;
      d[i] = tap;
    }
  }
  return buf;
}

export const DEFAULT_AUDIO_MIX = {
  master: 0.90,
  engine: 0.60,
  tires: 0.85,
  kerbs: 0.95,
  rivals: 0.55,
  wind: 0.70,
};

const AUDIO_MIX_STORAGE_KEY = 'interlagos_audio_mix_v2';
const ENGINE_SOUND_KEY = 'f1_gn_engine_sound_v1';

/**
 * The engine sounds to choose from. `pitch` lowers or raises the engine's note and `whine` the gearbox, turbo and
 * electric motor; `warm` is where the treble starts to fade and `exhaust` the note the exhaust rings at (Hz).
 */
export const ENGINE_SOUNDS = {
  deep: { name: 'DEEP V6', short: 'DEEP', v10: false, pitch: 0.6, whine: 0.5, warm: 1900, exhaust: 520, q: 1.1, body: 0.74 },
  v6: { name: 'V6 TURBO HYBRID', short: 'V6', v10: false, pitch: 1, whine: 1, warm: 2600, exhaust: 790, q: 1.22, body: 0.58 },
  v10: { name: 'CLASSIC V10', short: 'V10', v10: true, pitch: 1, whine: 1, warm: 3550, exhaust: 1120, q: 1.55, body: 0.58 },
};

const gearTops = [0, 108, 148, 186, 224, 260, 294, 326, 360];

export class F1Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ready = false;
    this.initializing = false;
    this.profile = 'deep'; // a key of ENGINE_SOUNDS
    try {
      const picked = localStorage.getItem(ENGINE_SOUND_KEY);
      if (ENGINE_SOUNDS[picked]) this.profile = picked;
    } catch (_e) {
      // ignore storage errors
    }

    // Per-channel user mixer levels (persisted to localStorage!)
    this.volumes = { ...DEFAULT_AUDIO_MIX };
    try {
      const saved = typeof localStorage !== 'undefined' && localStorage.getItem(AUDIO_MIX_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        for (const k of Object.keys(DEFAULT_AUDIO_MIX)) {
          if (typeof parsed[k] === 'number' && Number.isFinite(parsed[k])) {
            this.volumes[k] = Math.max(0, Math.min(1.5, parsed[k]));
          }
        }
      }
    } catch (_e) {
      // ignore storage errors
    }

    // Event timers for distance-spaced kerb thuds, gravel stones, barrier hits & DRS activation beep
    this.kerbDistAccum = 0;
    this.gravelAccum = 0;
    this.barrierCooldown = 0;
    this.drsBeepCooldown = 0;
    this.prevTrackS = null;
    this.prevSpeed = 0;
    this.rivalVoices = [];
    this.trackAudioLevel = 0.7;
    this.trackAudio = null;
  }

  setTrackAudioLevel(value) {
    const level = Number(value);
    if (Number.isFinite(level)) {
      this.trackAudioLevel = Math.min(1, Math.max(0, level));
      this.trackAudio?.setLevel(this.trackAudioLevel);
    }
    return this.trackAudioLevel;
  }

  getVolumes() {
    return { ...this.volumes };
  }

  setVolume(channel, value) {
    if (!(channel in DEFAULT_AUDIO_MIX)) return;
    const v = Math.max(0, Math.min(1.5, Number(value) || 0));
    this.volumes[channel] = v;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(AUDIO_MIX_STORAGE_KEY, JSON.stringify(this.volumes));
      }
    } catch (_e) {
      // ignore storage errors
    }
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (channel === 'master' && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.44 * v, t, 0.025);
    } else if (channel === 'engine' && this.busEngine) {
      this.busEngine.gain.setTargetAtTime(v, t, 0.025);
    } else if (channel === 'tires' && this.busTires) {
      this.busTires.gain.setTargetAtTime(v, t, 0.025);
    } else if (channel === 'kerbs' && this.busKerbs) {
      this.busKerbs.gain.setTargetAtTime(v, t, 0.025);
    } else if (channel === 'rivals' && this.busRivals) {
      this.busRivals.gain.setTargetAtTime(v, t, 0.025);
    } else if (channel === 'wind' && this.busWind) {
      this.busWind.gain.setTargetAtTime(v, t, 0.025);
    }
  }

  resetVolumes() {
    for (const [k, v] of Object.entries(DEFAULT_AUDIO_MIX)) {
      this.setVolume(k, v);
    }
    return this.getVolumes();
  }

  setProfile(profileKey) {
    this.profile = ENGINE_SOUNDS[profileKey] ? profileKey : 'deep';
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    const snd = ENGINE_SOUNDS[this.profile];
    this._sendEngineSound(t);
    // Retune warm exhaust collector formant (wider, non-piercing Q!)
    if (this.fExhaust) {
      this.fExhaust.frequency.setTargetAtTime(snd.exhaust, t, 0.06);
      this.fExhaust.Q.setTargetAtTime(snd.q, t, 0.06);
    }
    if (this.engineWarmLp) {
      this.engineWarmLp.frequency.setTargetAtTime(snd.warm, t, 0.06);
    }
    if (this.gBody) this.gBody.gain.setTargetAtTime(snd.body, t, 0.06);
  }

  /** Remember the chosen engine sound on this device. */
  saveProfile() {
    try {
      localStorage.setItem(ENGINE_SOUND_KEY, this.profile);
    } catch (_e) {
      // ignore storage errors
    }
  }

  _sendEngineSound(t) {
    if (!this.workletNode) return;
    const snd = ENGINE_SOUNDS[this.profile];
    const p = this.workletNode.parameters;
    p.get('v10Mode').setValueAtTime(snd.v10 ? 1 : 0, t);
    p.get('pitch').setValueAtTime(snd.pitch, t);
    p.get('whine').setValueAtTime(snd.whine, t);
  }

  async init() {
    if (this.ready) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    if (this.initializing) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.initializing = true;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Master mastering bus + dedicated user-adjustable mixer sub-buses (Engine, Tires, Kerbs, Rivals, Wind)
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.44 * this.volumes.master;

    this.busEngine = ctx.createGain();
    this.busEngine.gain.value = this.volumes.engine;
    // Dedicated warm lowpass + camera-relative trackside distance gain & stereo flyby panner on player engine bus
    this.engineWarmLp = ctx.createBiquadFilter();
    this.engineWarmLp.type = 'lowpass';
    this.engineWarmLp.frequency.value = ENGINE_SOUNDS[this.profile].warm;
    this.engineWarmLp.Q.value = 0.55;
    this.engineCamGain = ctx.createGain();
    this.engineCamGain.gain.value = 1.0;
    this.engineCamPanner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (this.engineCamPanner) {
      this.busEngine.connect(this.engineWarmLp).connect(this.engineCamGain).connect(this.engineCamPanner).connect(this.master);
    } else {
      this.busEngine.connect(this.engineWarmLp).connect(this.engineCamGain).connect(this.master);
    }

    this.busTires = ctx.createGain();
    this.busTires.gain.value = this.volumes.tires;
    this.busTires.connect(this.master);

    this.busKerbs = ctx.createGain();
    this.busKerbs.gain.value = this.volumes.kerbs;
    this.busKerbs.connect(this.master);

    this.busRivals = ctx.createGain();
    this.busRivals.gain.value = this.volumes.rivals;
    this.busRivals.connect(this.master);

    this.busWind = ctx.createGain();
    this.busWind.gain.value = this.volumes.wind;
    this.busWind.connect(this.master);

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -8;
    this.limiter.knee.value = 12;
    this.limiter.ratio.value = 6;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.09;

    this.masterCeiling = ctx.createBiquadFilter();
    this.masterCeiling.type = 'lowpass';
    this.masterCeiling.frequency.value = 9600;

    this.master.connect(this.masterCeiling);
    this.radioDuck = ctx.createGain();
    this.radioDuck.gain.value = 1.0;
    this.masterCeiling.connect(this.radioDuck);
    this.radioDuck.connect(this.limiter);
    this.limiter.connect(ctx.destination);

    // Stereo open-air circuit / pit-wall early reflection send
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.16;
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = createCircuitImpulse(ctx);
    this.reverbSend.connect(this.convolver).connect(this.master);

    // Enclosed tunnel acoustic send (ramped smoothly inside Monaco's Tunnel Louis II)
    this.tunnelSend = ctx.createGain();
    this.tunnelSend.gain.value = 0;
    this.tunnelConvolver = ctx.createConvolver();
    this.tunnelConvolver.buffer = createTunnelImpulse(ctx);
    this.tunnelSend.connect(this.tunnelConvolver).connect(this.master);
    this.tunnelFactor = 0;

    // 4-Band Parallel Acoustic Formant Cavity Filter Bank (Monocoque + Airbox + Inconel Exhaust + Sizzle)
    this.engIn = ctx.createGain();
    this.engIn.gain.value = 0.92;

    // 1) Monocoque / Floor Low Chest Thump (warm deep body!)
    this.fBody = ctx.createBiquadFilter();
    this.fBody.type = 'lowpass';
    this.fBody.frequency.value = 245;
    this.gBody = ctx.createGain();
    this.gBody.gain.value = ENGINE_SOUNDS[this.profile].body;
    this.engIn.connect(this.fBody).connect(this.gBody).connect(this.busEngine);

    // 2) Overhead Carbon Airbox Intake Bark (broad smooth Q!)
    this.fAirbox = ctx.createBiquadFilter();
    this.fAirbox.type = 'bandpass';
    this.fAirbox.frequency.value = 430;
    this.fAirbox.Q.value = 1.65;
    this.gAirbox = ctx.createGain();
    this.gAirbox.gain.value = 0.56;
    this.engIn.connect(this.fAirbox).connect(this.gAirbox).connect(this.busEngine);

    // 3) Warm Exhaust Collector Formant (broad, rounded Q -> smooth non-piercing tone!)
    this.fExhaust = ctx.createBiquadFilter();
    this.fExhaust.type = 'bandpass';
    this.fExhaust.frequency.value = ENGINE_SOUNDS[this.profile].exhaust;
    this.fExhaust.Q.value = ENGINE_SOUNDS[this.profile].q;
    this.gExhaust = ctx.createGain();
    this.gExhaust.gain.value = 0.42;
    this.engIn.connect(this.fExhaust).connect(this.gExhaust);
    this.gExhaust.connect(this.busEngine);
    (this.engineCamGain || this.engineWarmLp).connect(this.reverbSend);
    (this.engineCamGain || this.engineWarmLp).connect(this.tunnelSend);

    // 4) Soft Upper Tailpipe Air Presence (gently rolled back from 0.11 -> 0.045 for warm smoothness!)
    this.fSizzle = ctx.createBiquadFilter();
    this.fSizzle.type = 'bandpass';
    this.fSizzle.frequency.value = 2050;
    this.fSizzle.Q.value = 1.05;
    this.gSizzle = ctx.createGain();
    this.gSizzle.gain.value = 0.045;
    this.engIn.connect(this.fSizzle).connect(this.gSizzle);
    this.gSizzle.connect(this.busEngine);

    // Physical 34ms F1 Carbon-Monocoque / Airbox / Inconel Exhaust-Cavity Impulse Response Convolver!
    this.bodyConvolver = ctx.createConvolver();
    this.bodyConvolver.normalize = false;
    this.bodyConvolver.buffer = createEngineBodyImpulse(ctx);
    this.gBodyIR = ctx.createGain();
    this.gBodyIR.gain.value = 0.72;
    this.engIn.connect(this.bodyConvolver).connect(this.gBodyIR);
    this.gBodyIR.connect(this.busEngine);

    // Subtle analog onboard-mic direct punch blend
    this.gDry = ctx.createGain();
    this.gDry.gain.value = 0.11;
    this.engIn.connect(this.gDry).connect(this.busEngine);

    // Load Sample-Accurate AudioWorkletProcessor via inline Blob URL (zero path issues!)
    this.workletNode = null;
    try {
      if (ctx.audioWorklet) {
        const blob = new Blob([ENGINE_WORKLET_SOURCE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        await ctx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        this.workletNode = new AudioWorkletNode(ctx, 'f1-engine-processor', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        this._sendEngineSound(ctx.currentTime);
        this.workletNode.connect(this.engIn);
      }
    } catch (_err) {
      this.workletNode = null;
    }

    // Fallback PeriodicWave rich combustion-order synth (only if AudioWorklet unavailable)
    if (!this.workletNode) {
      this._initPeriodicFallback(ctx);
    }

    // Shared warm pink-tinted noise buffer for tire foley & aerodynamic wind
    const noiseBuf = createNoiseBuffer(ctx, 2.5);
    this.noiseBuf = noiseBuf;

    // --- TIRE VOICE 1: Front Understeer Slip-Stick Scrub (stereo-panned by front weight transfer!) ---
    const usSrc = ctx.createBufferSource();
    usSrc.buffer = noiseBuf;
    usSrc.loop = true;
    this.usFilter = ctx.createBiquadFilter();
    this.usFilter.type = 'bandpass';
    this.usFilter.frequency.value = 310;
    this.usFilter.Q.value = 2.6;

    // 26 Hz carcass slip-stick amplitude shudder (makes understeer feel tactile & grainy!)
    this.usLfo = ctx.createOscillator();
    this.usLfo.frequency.value = 26;
    this.usLfoGain = ctx.createGain();
    this.usLfoGain.gain.value = 0.28;
    this.usMod = ctx.createGain();
    this.usMod.gain.value = 0.78;
    this.usLfo.connect(this.usLfoGain).connect(this.usMod.gain);
    this.usLfo.start();

    this.gUndersteer = ctx.createGain();
    this.gUndersteer.gain.value = 0;
    this.usPanner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    usSrc.connect(this.usFilter).connect(this.usMod).connect(this.gUndersteer);
    if (this.usPanner) this.gUndersteer.connect(this.usPanner).connect(this.busTires);
    else this.gUndersteer.connect(this.busTires);
    usSrc.start();

    // --- TIRE VOICE 2: Rear Oversteer Dual-Formant Slick Howl ---
    const osSrc = ctx.createBufferSource();
    osSrc.buffer = noiseBuf;
    osSrc.loop = true;
    this.osFilter1 = ctx.createBiquadFilter();
    this.osFilter1.type = 'bandpass';
    this.osFilter1.frequency.value = 690;
    this.osFilter1.Q.value = 5.2;
    this.osFilter2 = ctx.createBiquadFilter();
    this.osFilter2.type = 'bandpass';
    this.osFilter2.frequency.value = 1240;
    this.osFilter2.Q.value = 6.4;
    this.gOversteer = ctx.createGain();
    this.gOversteer.gain.value = 0;
    osSrc.connect(this.osFilter1).connect(this.gOversteer);
    osSrc.connect(this.osFilter2).connect(this.gOversteer);
    this.gOversteer.connect(this.busTires);
    osSrc.start(0, 0.53);

    // --- TIRE VOICE 3: Sharp Front Brake Lock-Up Flat-Spot Screech ---
    const lkSrc = ctx.createBufferSource();
    lkSrc.buffer = noiseBuf;
    lkSrc.loop = true;
    this.lkFilter = ctx.createBiquadFilter();
    this.lkFilter.type = 'bandpass';
    this.lkFilter.frequency.value = 1580;
    this.lkFilter.Q.value = 8.5;
    this.gLockup = ctx.createGain();
    this.gLockup.gain.value = 0;
    lkSrc.connect(this.lkFilter).connect(this.gLockup).connect(this.busTires);
    lkSrc.start(0, 1.17);

    // --- TIRE VOICE 4: Physical 4-Layer 415mm F1 Rear Slick Wheelspin Synth ---
    // (1) Gritty coarse-asphalt rubber tear  (2) Warm elastic carcass dual-formant howl (soft-saturated)
    // (3) Breakaway-only traction-peak chirp (4) Subtle low-speed axle-tramp body rumble (zero helicopter LFO!)
    const wsCurve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 127.5) - 1;
      wsCurve[i] = Math.tanh(x * 1.9);
    }

    // Layer A: Broad coarse-asphalt rubber scrub / tear (gives real weight & tarmac grit!)
    const wsScrubSrc = ctx.createBufferSource();
    wsScrubSrc.buffer = noiseBuf;
    wsScrubSrc.loop = true;
    this.wsScrubBp = ctx.createBiquadFilter();
    this.wsScrubBp.type = 'bandpass';
    this.wsScrubBp.frequency.value = 340;
    this.wsScrubBp.Q.value = 0.85;
    this.gWsScrub = ctx.createGain();
    this.gWsScrub.gain.value = 0;

    // Layer B: Dual-formant warm elastic slick shear groan (tracks real slip velocity, softly saturated!)
    const wsHowlSrc = ctx.createBufferSource();
    wsHowlSrc.buffer = noiseBuf;
    wsHowlSrc.loop = true;
    this.wsFilter1 = ctx.createBiquadFilter();
    this.wsFilter1.type = 'bandpass';
    this.wsFilter1.frequency.value = 560;
    this.wsFilter1.Q.value = 4.6;
    this.wsFilter2 = ctx.createBiquadFilter();
    this.wsFilter2.type = 'bandpass';
    this.wsFilter2.frequency.value = 840;
    this.wsFilter2.Q.value = 5.2;
    const wsShaper = ctx.createWaveShaper();
    wsShaper.curve = wsCurve;
    this.gWsHowl = ctx.createGain();
    this.gWsHowl.gain.value = 0;

    // Layer C: Brief breakaway rubber bark/chirp (peaks near initial traction breakaway, softens during hot sustained smoke!)
    const wsChirpSrc = ctx.createBufferSource();
    wsChirpSrc.buffer = noiseBuf;
    wsChirpSrc.loop = true;
    this.wsChirpBp = ctx.createBiquadFilter();
    this.wsChirpBp.type = 'bandpass';
    this.wsChirpBp.frequency.value = 1080;
    this.wsChirpBp.Q.value = 4.2;
    this.gWsChirp = ctx.createGain();
    this.gWsChirp.gain.value = 0;

    // Layer D: Low-speed rear tire carcass / axle-tramp sub-rumble (68-92 Hz)
    const wsThumpSrc = ctx.createBufferSource();
    wsThumpSrc.buffer = noiseBuf;
    wsThumpSrc.loop = true;
    this.wsThumpBp = ctx.createBiquadFilter();
    this.wsThumpBp.type = 'bandpass';
    this.wsThumpBp.frequency.value = 76;
    this.wsThumpBp.Q.value = 1.8;
    this.gWsThump = ctx.createGain();
    this.gWsThump.gain.value = 0;

    // Warm master lowpass ceiling on wheelspin bus (eliminates shrill street-tire fizz!)
    this.wsWarmLp = ctx.createBiquadFilter();
    this.wsWarmLp.type = 'lowpass';
    this.wsWarmLp.frequency.value = 2250;
    this.wsWarmLp.Q.value = 0.65;

    this.gWheelspin = ctx.createGain();
    this.gWheelspin.gain.value = 0;
    this.wsPanner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;

    wsScrubSrc.connect(this.wsScrubBp).connect(this.gWsScrub).connect(this.wsWarmLp);
    wsHowlSrc.connect(this.wsFilter1).connect(wsShaper);
    wsHowlSrc.connect(this.wsFilter2).connect(wsShaper);
    wsShaper.connect(this.gWsHowl).connect(this.wsWarmLp);
    wsChirpSrc.connect(this.wsChirpBp).connect(this.gWsChirp).connect(this.wsWarmLp);
    wsThumpSrc.connect(this.wsThumpBp).connect(this.gWsThump).connect(this.wsWarmLp);
    this.wsWarmLp.connect(this.gWheelspin);
    if (this.wsPanner) this.gWheelspin.connect(this.wsPanner).connect(this.busTires);
    else this.gWheelspin.connect(this.busTires);
    this.busTires.connect(this.reverbSend);

    // Distinct phase-decorrelated start offsets eliminate hollow comb-filtering!
    wsScrubSrc.start(0, 1.69);
    wsHowlSrc.start(0, 0.29);
    wsChirpSrc.start(0, 2.07);
    wsThumpSrc.start(0, 0.91);

    // --- AERO WIND RUSH (cockpit visor buffet + high-speed downforce hiss) ---
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    this.windBp = ctx.createBiquadFilter();
    this.windBp.type = 'bandpass';
    this.windBp.frequency.value = 520;
    this.windBp.Q.value = 0.7;
    this.gWind = ctx.createGain();
    this.gWind.gain.value = 0;
    windSrc.connect(this.windBp).connect(this.gWind).connect(this.busWind);
    windSrc.start(0, 1.41);

    // --- 3-VOICE SPATIALIZED STEREO DOPPLER AI RIVAL ENGINE POOL ---
    this._initRivalVoices(ctx, noiseBuf);
    this.nearest = this.rivalVoices.map(() => ({ idx: -1, dx: 0, dz: 0, dSq: Infinity }));
    this.trackAudio = new TrackAudio(ctx, this, noiseBuf, this.trackAudioLevel);

    this.ready = true;
    this.initializing = false;
  }

  /** Create 3 warm, deep, natural stereo Doppler rival F1 car voices (rounded low-mid roll-off, zero kazoo buzz!) */
  _initRivalVoices(ctx, noiseBuf) {
    // Smooth warm combustion harmonic roll-off (strong 1st-4th orders, gently tapered upper harmonics -> zero mosquito buzz!)
    const real = new Float32Array(11);
    const imag = new Float32Array(11);
    const weights = [0, 1.0, 0.58, 0.30, 0.15, 0.075, 0.036, 0.018, 0.009, 0.004, 0.002];
    for (let k = 1; k <= 10; k++) imag[k] = weights[k];
    const exhaustWave = ctx.createPeriodicWave(real, imag);

    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 127.5) - 1;
      curve[i] = Math.tanh(x * 1.25 + 0.06 * x * x);
    }

    this.rivalVoices = [];
    for (let v = 0; v < 3; v++) {
      const osc1 = ctx.createOscillator();
      osc1.setPeriodicWave(exhaustWave);
      osc1.frequency.value = 220 + v * 11;

      const osc2 = ctx.createOscillator();
      osc2.setPeriodicWave(exhaustWave);
      osc2.frequency.value = 110 + v * 5.5;

      const gOsc2 = ctx.createGain();
      gOsc2.gain.value = 0.62; // rich low baritone crank growl!

      // Warm aerodynamic slipstream + muffled exhaust air-whoosh layer for authentic pass-by realism
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = noiseBuf;
      nSrc.loop = true;
      const nBp = ctx.createBiquadFilter();
      nBp.type = 'bandpass';
      nBp.frequency.value = 440;
      nBp.Q.value = 0.9;
      const gNoise = ctx.createGain();
      gNoise.gain.value = 0.34;

      const shaper = ctx.createWaveShaper();
      shaper.curve = curve;

      // Warm low-mid chest resonance + smooth atmospheric air-absorption lowpass!
      const formant = ctx.createBiquadFilter();
      formant.type = 'peaking';
      formant.frequency.value = 420;
      formant.Q.value = 1.05;
      formant.gain.value = 3.2;

      const distLp = ctx.createBiquadFilter();
      distLp.type = 'lowpass';
      distLp.frequency.value = 960;
      distLp.Q.value = 0.6;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;

      osc1.connect(shaper);
      osc2.connect(gOsc2).connect(shaper);
      nSrc.connect(nBp).connect(gNoise).connect(shaper);
      shaper.connect(formant).connect(distLp).connect(gain);
      if (panner) gain.connect(panner).connect(this.busRivals);
      else gain.connect(this.busRivals);

      osc1.start();
      osc2.start();
      nSrc.start(0, v * 0.6);

      this.rivalVoices.push({ osc1, osc2, nBp, formant, distLp, gain, panner });
    }
    this.busRivals.connect(this.reverbSend);
  }

  _initPeriodicFallback(ctx) {
    // Rich asymmetric combustion Fourier series (16 harmonic orders!)
    const real = new Float32Array(17);
    const imag = new Float32Array(17);
    const weights = [0, 0.9, 0.72, 0.58, 0.44, 0.35, 0.28, 0.22, 0.17, 0.13, 0.1, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02];
    for (let k = 1; k <= 16; k++) imag[k] = weights[k];
    const wave = ctx.createPeriodicWave(real, imag);
    this.fbOsc1 = ctx.createOscillator();
    this.fbOsc1.setPeriodicWave(wave);
    this.fbOsc2 = ctx.createOscillator();
    this.fbOsc2.setPeriodicWave(wave);
    this.fbGain = ctx.createGain();
    this.fbGain.gain.value = 0.36;
    this.fbOsc1.connect(this.fbGain);
    this.fbOsc2.connect(this.fbGain);
    this.fbGain.connect(this.engIn);
    this.fbOsc1.start();
    this.fbOsc2.start();
  }

  /** Trigger a height-aware, hard-stereo-panned suspension thud when crossing a kerb tooth (+ plank scrape on tall straddles!) */
  _triggerKerbThud(intensity, speed, pan = 0, kerbHeight = 0.052, kerbType = 'standard', plankStrike = 0) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const hNorm = Math.max(0.15, Math.min(1.6, kerbHeight / 0.056));
    const isPainted = kerbType === 'painted';
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = isPainted ? 'sine' : 'triangle';
    // Painted lines produce a crisp lighter high-pitched paint zip; tall/extreme kerbs boom deeper through the carbon tub!
    const baseHz = isPainted
      ? 112 + Math.min(58, speed * 0.65)
      : Math.max(38, (64 - (hNorm - 0.8) * 14) + Math.min(34, speed * 0.40));
    const dur = isPainted ? 0.036 : (0.052 + hNorm * 0.018);
    osc.frequency.setValueAtTime(baseHz * (isPainted ? 1.25 : 1.52), t);
    osc.frequency.exponentialRampToValueAtTime(baseHz * 0.60, t + dur * 0.82);
    g.gain.setValueAtTime(0.001, t);
    const peakGain = isPainted
      ? Math.min(0.11, intensity * 0.16)
      : Math.min(0.38, intensity * (0.20 + hNorm * 0.11));
    g.gain.linearRampToValueAtTime(peakGain, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    let dest = this.busKerbs || this.master;
    if (typeof ctx.createStereoPanner === 'function') {
      const pNode = ctx.createStereoPanner();
      // Hard left/right stereo separation (up to ±0.88) so left-wheel vs right-wheel kerb strikes are immediately palpable!
      pNode.pan.setValueAtTime(Math.max(-0.92, Math.min(0.92, pan * 0.92)), t);
      pNode.connect(dest);
      dest = pNode;
    }
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.006);

    // Metallic titanium skid-plank scrape / bottoming clack when the middle of the car straddles a tall kerb!
    if (plankStrike > 0.18 && this.noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1350 + Math.random() * 900;
      bp.Q.value = 2.4;
      const pg = ctx.createGain();
      const pAmp = Math.min(0.18, plankStrike * 0.14);
      pg.gain.setValueAtTime(pAmp, t);
      pg.gain.exponentialRampToValueAtTime(0.001, t + 0.042);
      src.connect(bp).connect(pg).connect(this.busKerbs || this.master);
      src.start(t, Math.random() * 1.6, 0.05);
    }
  }

  /** Trigger a crisp short carbon-floor pebble impact tick inside gravel traps */
  _triggerGravelStone(intensity) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2100 + Math.random() * 2600;
    bp.Q.value = 3.5;
    const g = ctx.createGain();
    const amp = (0.04 + Math.random() * 0.09) * intensity;
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.018 + Math.random() * 0.014);
    src.connect(bp).connect(g).connect(this.busKerbs || this.master);
    src.start(t, Math.random() * 1.8, 0.04);
  }

  /** 3-tier contact audio: soft carbon/sidewall brush (<0.18), firm thump (0.18..0.44), heavy carbon crunch + debris snap (>=0.44) */
  _triggerBarrierHit(mag) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const k = Math.max(0.04, Math.min(1.0, mag));
    if (k < 0.18) {
      // Tier 1: Subtle glancing carbon-weave / Pirelli sidewall brush chirp (no loud crash thud!)
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1250 + Math.random() * 900;
      bp.Q.value = 2.4;
      const g = ctx.createGain();
      const amp = 0.045 + k * 0.36;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      src.connect(bp).connect(g).connect(this.busKerbs || this.master);
      src.start(t, Math.random() * 1.4, 0.10);
      return;
    }

    // Tier 2/3: Carbon-chassis low thump
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(108 + k * 28, t);
    osc.frequency.exponentialRampToValueAtTime(30, t + 0.15 + k * 0.06);
    g.gain.setValueAtTime(Math.min(0.46, k * 0.44), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18 + k * 0.08);
    osc.connect(g).connect(this.busKerbs || this.master);
    osc.start(t);
    osc.stop(t + 0.28);

    // Tier 3: Crisp shattering carbon-fiber crackle burst on firm/heavy hits!
    if (k >= 0.34) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400 + k * 1100, t);
      bp.frequency.exponentialRampToValueAtTime(920, t + 0.16);
      bp.Q.value = 1.4;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(Math.min(0.32, (k - 0.24) * 0.42), t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.14 + k * 0.11);
      src.connect(bp).connect(ng).connect(this.busKerbs || this.master);
      src.start(t, Math.random() * 1.4, 0.28);
    }
  }

  /** Subtle authentic F1 cockpit earpiece telemetry beep when crossing a DRS activation line */
  _triggerDrsBeep() {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1720, t);
    osc.frequency.exponentialRampToValueAtTime(1820, t + 0.012);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.095, t + 0.004);
    g.gain.setValueAtTime(0.095, t + 0.036);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.084);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.090);
  }

  /** Authentic FIA standing-start countdown tones (440 Hz red-light beep -> 880 Hz LIGHTS OUT GO tone!) */
  triggerStartLightTone(isGo = false) {
    if (!this.ready || !this.ctx || !this.master) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    const baseHz = isGo ? 880 : 440;
    const dur = isGo ? 0.22 : 0.13;
    osc.frequency.setValueAtTime(baseHz, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(isGo ? 0.19 : 0.15, t + 0.006);
    g.gain.setValueAtTime(isGo ? 0.19 : 0.15, t + dur * 0.65);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  setRadioDucking(active) {
    if (!this.radioDuck || !this.ctx) return;
    this.radioDuck.gain.setTargetAtTime(active ? 0.56 : 1.0, this.ctx.currentTime, active ? 0.08 : 0.18);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.44 * this.volumes.master, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  /** Authentic high-RPM pneumatic F1 pit-stop wheel gun burst ("ZZZZIP-CLACK!") */
  triggerWheelGun(pan = 0) {
    if (!this.ready || !this.ctx || !this.master || this.muted) return;
    if (this.ctx.state === 'suspended') return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(3400, now + 0.085);
    osc.frequency.setValueAtTime(2950, now + 0.16);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.25);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, now);
    bp.Q.value = 3.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.015);
    gain.gain.setValueAtTime(0.15, now + 0.17);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);

    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));

    osc.connect(bp);
    bp.connect(gain);
    gain.connect(panner);
    panner.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  /** Pause/resume WebAudio cleanly when opening or closing the pause menu without altering user's mute state */
  setPaused(isPaused) {
    if (!this.ready || !this.ctx) return;
    if (isPaused) {
      if (this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  update(phys, camMode = 'T-CAM', dt = 0.016, aiManager = null, camListener = null, replay = null) {
    if (!this.ready || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const snd = ENGINE_SOUNDS[this.profile];

    // Camera-aware acoustic perspective mixing!
    const isChase = camMode === 'CHASE';
    const isTrackside = camMode === 'TRACKSIDE';
    const isOnboard = camMode === 'T-CAM' || camMode === 'T-CAM HI' || camMode === 'COCKPIT';

    // Physical trackside broadcast microphone acoustics (distance rolloff, Doppler shift, stereo L->R pan, air absorption!)
    let playerDoppler = 1.0;
    let playerDistAtten = 1.0;
    let playerPan = 0.0;
    const baseWarmHz = snd.warm;
    let warmCutoffHz = baseWarmHz;
    let reverbWet = isTrackside ? 0.42 : isChase ? 0.24 : 0.12;
    const useCamMic = Boolean(isTrackside && camListener && Number.isFinite(camListener.x) && Number.isFinite(camListener.z));

    if (useCamMic) {
      const dx = (phys.x || 0) - camListener.x;
      const dy = (phys.y || 0) - (camListener.y || 0);
      const dz = (phys.z || 0) - camListener.z;
      const dist = Math.hypot(dx, dy, dz);
      const invD = 1 / Math.max(2.0, dist);
      const dirX = dx * invD;
      const dirZ = dz * invD;
      const pVx = Number.isFinite(phys.vx) ? phys.vx : Math.sin(phys.yaw || 0) * (phys.speed || 0);
      const pVz = Number.isFinite(phys.vz) ? phys.vz : Math.cos(phys.yaw || 0) * (phys.speed || 0);
      const cVx = Number.isFinite(camListener.vx) ? camListener.vx : 0;
      const cVz = Number.isFinite(camListener.vz) ? camListener.vz : 0;
      // vRel < 0 when car approaches the TV camera (+pitch!), > 0 after passing (-pitch!)
      const vRel = (pVx - cVx) * dirX + (pVz - cVz) * dirZ;
      const rawDop = 343 / Math.max(205, 343 + vRel * 0.86);
      playerDoppler = Number.isFinite(rawDop) ? Math.max(0.76, Math.min(1.28, rawDop)) : 1.0;

      // Inverse-distance open-air pressure rolloff (~1.05x right beside lens -> ~0.26x @ 75m -> ~0.07x @ 200m)
      const farFade = Math.max(0.03, Math.min(1, (360 - dist) / 140));
      playerDistAtten = Math.min(1.12, (1.14 / (1 + Math.pow(dist / 24.0, 1.32))) * farFade);

      // Stereo left->right flyby sweep projected onto camera's horizontal screen-right vector
      const rgtX = camListener.rgtX ?? 0;
      const rgtZ = camListener.rgtZ ?? 0;
      const panAmt = Math.max(0.28, 1 - dist / 280);
      playerPan = Math.max(-0.90, Math.min(0.90, (dirX * rgtX + dirZ * rgtZ) * panAmt));

      // Atmospheric high-frequency air absorption: crisp roar close to mic, warm distant valley rumble far away
      warmCutoffHz = Math.max(620, baseWarmHz / (1 + dist / 48.0));
      // Deeper open-air Interlagos bowl reverb tail when the car is further down the straight
      reverbWet = Math.min(0.68, 0.34 + (dist / 190) * 0.32);
    }

    if (this.engineCamGain) {
      this.engineCamGain.gain.setTargetAtTime(playerDistAtten, t, 0.025);
    }
    if (this.engineCamPanner) {
      this.engineCamPanner.pan.setTargetAtTime(playerPan, t, 0.025);
    }
    if (this.engineWarmLp) {
      this.engineWarmLp.frequency.setTargetAtTime(warmCutoffHz, t, 0.035);
    }

    // Throttle-coupled carbon airbox intake (strong onboard right behind driver head; softer on external trackside mic!)
    const airboxOpen = 0.28 + phys.throttle * 0.88 + (phys.downshiftTimer > 0 ? 0.45 : 0);
    this.gAirbox.gain.setTargetAtTime(airboxOpen * (isOnboard ? 0.78 : isChase ? 0.46 : 0.22), t, 0.025);
    this.fAirbox.frequency.setTargetAtTime((440 + phys.throttle * 210 + (phys.rpm / 13000) * 160) * Math.sqrt(snd.pitch), t, 0.03);

    // Exhaust warm mid-bark & spatial ambience (external TV mics capture rich tailpipe roar + stadium reflections!)
    this.gExhaust.gain.setTargetAtTime(isTrackside ? 0.72 : isChase ? 0.58 : 0.42, t, 0.04);
    this.reverbSend.gain.setTargetAtTime(reverbWet, t, 0.05);
    if (this.tunnelSend) {
      const tun = Math.max(0, Math.min(1, this.tunnelFactor || 0));
      this.tunnelSend.gain.setTargetAtTime(tun * 0.68, t, 0.09);
    }
    this.masterCeiling.frequency.setTargetAtTime(isTrackside ? 5200 : 8800, t, 0.06);

    // Feed sample-accurate AudioWorklet parameters (apply real Doppler pitch shift on external trackside TV cameras!)
    const audioThrottle = phys.gear === -1 ? Math.max(phys.throttle, phys.brake * 0.65) : phys.throttle;
    const heardRpm = Math.max(2000, Math.min(19800, (phys.rpm || 4200) * playerDoppler));
    if (this.workletNode) {
      const p = this.workletNode.parameters;
      p.get('rpm').setValueAtTime(heardRpm, t);
      p.get('throttle').setValueAtTime(audioThrottle, t);
      p.get('brake').setValueAtTime(phys.gear === -1 ? phys.throttle : phys.brake, t);
      p.get('speed').setValueAtTime(phys.speed, t);
      p.get('gear').setValueAtTime(Math.max(1, phys.gear), t);
      p.get('turbo').setValueAtTime(phys.turboBoost, t);
      p.get('ers').setValueAtTime(phys.ersActive ? (phys.overtakeActive ? 1.35 : 1.0) : 0, t);
      p.get('upshift').setValueAtTime(phys.upshiftTimer > 0 ? 1 : 0, t);
      p.get('downshift').setValueAtTime(phys.downshiftTimer > 0 ? phys.downshiftTimer / 0.095 : 0, t);
      p.get('backfire').setValueAtTime(phys.backfireTimer > 0 ? 1 : 0, t);
      p.get('boostLift').setValueAtTime(phys.boostLiftTimer > 0 ? phys.boostLiftTimer / 0.34 : 0, t);
      p.get('limiter').setValueAtTime(phys.limiterCut ? 1 : 0, t);
      p.get('tcCut').setValueAtTime(phys.tcCut || 0, t);
    } else if (this.fbOsc1) {
      const fireHz = (heardRpm / 60) * (snd.v10 ? 5.0 * 1.38 : 3.0) * snd.pitch;
      this.fbOsc1.frequency.setTargetAtTime(fireHz, t, 0.015);
      this.fbOsc2.frequency.setTargetAtTime(fireHz * 0.502, t, 0.015);
      this.fbGain.gain.setTargetAtTime(0.18 + phys.throttle * 0.28, t, 0.02);
    }

    // --- Differentiated Physical Tire Voices ---
    // 1) Front Understeer Scrub (low-mid slip-stick rubber shudder panned toward outside front tire!)
    const usAmt = phys.frontScrubAudio;
    this.usFilter.frequency.setTargetAtTime(255 + usAmt * 165, t, 0.03);
    this.usLfo.frequency.setTargetAtTime(20 + usAmt * 16, t, 0.04);
    this.gUndersteer.gain.setTargetAtTime(Math.min(0.42, usAmt * 0.44), t, 0.025);
    if (this.usPanner) {
      this.usPanner.pan.setTargetAtTime(phys.frontLoadPan || 0, t, 0.04);
    }

    // 2) Rear Oversteer Dual-Formant Slick Howl (subtle pitch wobble tracks slip fluctuations!)
    const osAmt = phys.rearHowlAudio;
    const wobble = Math.sin(t * 19.3) * 28 * osAmt;
    this.osFilter1.frequency.setTargetAtTime(590 + osAmt * 220 + wobble, t, 0.025);
    this.osFilter2.frequency.setTargetAtTime(1120 + osAmt * 280 - wobble * 0.7, t, 0.025);
    this.gOversteer.gain.setTargetAtTime(Math.min(0.28, osAmt * 0.30), t, 0.025);

    // 3) Front Brake Lock-Up Flat-Spot Screech
    const lkAmt = phys.lockupAudio || 0;
    this.lkFilter.frequency.setTargetAtTime(1420 + lkAmt * 380, t, 0.02);
    this.gLockup.gain.setTargetAtTime(Math.min(0.22, lkAmt * 0.24), t, 0.02);

    // 4) 4-Layer 415mm F1 Rear Slick Wheelspin (coarse tarmac tear + warm elastic slick howl + breakaway chirp + low-speed tramp rumble!)
    if (this.gWheelspin) {
      const wsAmt = Math.max(0, Math.min(1, phys.wheelspinAudio || 0));
      const slipVel = Math.max(0, phys.rearSpinSlipVel || 0);
      // Smooth saturating response so pitch keeps rising naturally from subtle 3 m/s chirps up to 50+ m/s full burnouts!
      const svNorm = slipVel / (slipVel + 7.5);
      // Organic aperiodic asphalt grain micro-variation (sum of incommensurate ratios — zero mechanical siren or helicopter LFO!)
      const grain = Math.sin(t * 7.31) * 0.45 + Math.sin(t * 13.73) * 0.32 + Math.sin(t * 23.17) * 0.23;
      const biteBell = Math.sin(Math.min(1, wsAmt * 1.45) * Math.PI); // peaks at initial breakaway, softens in sustained hot smoke
      const lowSpdMask = Math.max(0, 1 - (phys.speed || 0) / 24);

      // Layer A: Meaty tarmac rubber scrub / tear (270 -> 540 Hz)
      this.wsScrubBp.frequency.setTargetAtTime(270 + svNorm * 265 + grain * 18, t, 0.025);
      this.gWsScrub.gain.setTargetAtTime((0.46 + svNorm * 0.34) * (0.92 + grain * 0.08), t, 0.025);

      // Layer B: Dual-formant warm elastic slick shear groan (tracks real slip velocity!)
      const f1 = 485 + svNorm * 285 + grain * 14;
      const f2 = f1 * 1.48 - grain * 10;
      this.wsFilter1.frequency.setTargetAtTime(f1, t, 0.025);
      this.wsFilter2.frequency.setTargetAtTime(f2, t, 0.025);
      this.gWsHowl.gain.setTargetAtTime(0.18 + svNorm * 0.32, t, 0.03);

      // Layer C: Crisp initial rubber bark / chirp right around peak slip ratio
      this.wsChirpBp.frequency.setTargetAtTime(920 + svNorm * 340 + grain * 24, t, 0.02);
      this.gWsChirp.gain.setTargetAtTime(biteBell * 0.24, t, 0.02);

      // Layer D: Tactile low-speed rear carcass / axle-tramp body rumble (68-90 Hz)
      this.wsThumpBp.frequency.setTargetAtTime(68 + svNorm * 22, t, 0.03);
      const trampFlutter = 0.84 + Math.sin(t * 14.2 + Math.sin(t * 5.7)) * 0.16;
      this.gWsThump.gain.setTargetAtTime(lowSpdMask * 0.38 * trampFlutter, t, 0.025);

      // Smooth warm envelope & subtle L/R rear differential slip stereo pan
      this.wsWarmLp.frequency.setTargetAtTime(1650 + biteBell * 650 + svNorm * 350, t, 0.03);
      const masterWs = Math.pow(wsAmt, 0.85) * 0.42;
      this.gWheelspin.gain.setTargetAtTime(Math.min(0.44, masterWs), t, 0.022);
      if (this.wsPanner) {
        this.wsPanner.pan.setTargetAtTime(phys.rearSpinPan || 0, t, 0.04);
      }
    }

    // --- Aerodynamic Visor Wind Rush (muted to faint outdoor breeze on stationary trackside TV microphones!) ---
    const vNorm = Math.min(1, phys.speed / 94);
    const slip = Math.max(0, Math.min(1, phys.slipstream || 0));
    const wakeFlutter = 1 + Math.sin(t * 26.5 + Math.sin(t * 10.8) * 1.4) * 0.20 * slip;
    const windBase = isTrackside ? 0.010 : vNorm * vNorm * (isOnboard ? 0.22 : 0.14);
    this.gWind.gain.setTargetAtTime(windBase * (isTrackside ? 1 : (1 - 0.24 * slip) * wakeFlutter), t, 0.04);
    this.windBp.frequency.setTargetAtTime(isTrackside ? 280 : Math.max(210, 340 + vNorm * 820 - slip * 155), t, 0.045);

    // --- Distance-Spaced Kerb Thuds scaled by each kerb's real tooth pitch, height & stereo L/R side! ---
    if (!isTrackside && phys.kerbRumbleAudio > 0.07 && phys.speed > 4) {
      const toothM = phys.kerbToothPitch || 0.85;
      this.kerbDistAccum += phys.speed * dt;
      if (this.kerbDistAccum >= toothM) {
        this.kerbDistAccum %= toothM;
        this._triggerKerbThud(
          phys.kerbRumbleAudio,
          phys.speed,
          phys.kerbPan || 0,
          phys.kerbHeightMax || 0.052,
          phys.kerbType || 'standard',
          phys.kerbPlankStrike || 0
        );
      }
    } else {
      this.kerbDistAccum = 0.6; // instant thud on first kerb touch!
    }

    // --- Gravel Trap Carbon-Floor Stone Patter ---
    if ((phys.gravelAudio || 0) > 0.05) {
      this.gravelAccum += dt * (18 + phys.speed * 1.4);
      while (this.gravelAccum >= 1) {
        this.gravelAccum -= 1;
        this._triggerGravelStone(phys.gravelAudio);
      }
    }

    // --- 3-Tier Impact / Carbon Scrape Audio ---
    this.barrierCooldown = Math.max(0, this.barrierCooldown - dt);
    if (phys.barrierHit > 0.045 && this.barrierCooldown <= 0) {
      this._triggerBarrierHit(phys.barrierHit);
      this.barrierCooldown = phys.barrierHit < 0.18 ? 0.14 : 0.19;
    }

    // --- Subtle F1 Earpiece Beep (driver onboard helmet only — suppressed on external TV trackside mics!) ---
    this.drsBeepCooldown = Math.max(0, this.drsBeepCooldown - dt);
    const curS = phys.trackS;
    if (Number.isFinite(curS)) {
      if (!isTrackside && this.prevTrackS !== null && this.drsBeepCooldown <= 0 && (phys.vLong ?? phys.speed ?? 0) > 2.0) {
        const ds = curS - this.prevTrackS;
        if (ds > 0 && ds < 80) {
          const drsZones = phys.track?.drsZones;
          for (let i = 0; i < (drsZones?.length ?? 0); i++) {
            const dz = drsZones[i];
            if (!dz || dz.start <= 0) continue;
            if (this.prevTrackS < dz.start && curS >= dz.start) {
              this._triggerDrsBeep();
              this.drsBeepCooldown = 1.5;
              break;
            }
          }
        }
      }
      this.prevTrackS = curS;
    }

    // --- 3-Voice Spatialized Stereo Doppler AI Rival Car Engine Pass-Bys (heard from TV camera when trackside!) ---
    this.trackAudio.update(t, phys, aiManager, camMode, playerDistAtten, playerPan, playerDoppler);
    this._updateRivals(t, phys, aiManager, snd, useCamMic ? camListener : null, replay);
  }

  _updateRivals(t, phys, aiManager, snd, camListener = null, replay = null) {
    const isV10 = snd.v10;
    if (!this.rivalVoices.length) return;
    if (!aiManager || !aiManager.visible || !aiManager.cars || !aiManager.cars.length || this.volumes.rivals <= 0.001) {
      this.trackAudio.finishRivals(t, 0);
      for (let i = 0; i < this.rivalVoices.length; i++) this.rivalVoices[i].gain.gain.setTargetAtTime(0, t, 0.05);
      return;
    }

    const maxRange = camListener ? 340 : 280;
    const maxRangeSq = maxRange * maxRange;
    const listenX = camListener ? camListener.x : (phys.x || 0);
    const listenZ = camListener ? camListener.z : (phys.z || 0);
    const listenVx = camListener ? (Number.isFinite(camListener.vx) ? camListener.vx : 0) : (Number.isFinite(phys.vx) ? phys.vx : 0);
    const listenVz = camListener ? (Number.isFinite(camListener.vz) ? camListener.vz : 0) : (Number.isFinite(phys.vz) ? phys.vz : 0);
    const isReplay = Boolean(replay || camListener?.isReplay);
    // Following a rival? The player becomes an opponent in the vacated slot.
    const focusIdx = replay?.activeFocusPhys === phys && replay.proxyPhys !== phys ? replay.targetIdx : -1;
    const player = replay?.proxyPhys;

    let lRgtX, lRgtZ;
    if (camListener) {
      lRgtX = camListener.rgtX ?? 0;
      lRgtZ = camListener.rgtZ ?? 0;
    } else {
      const sinY = Math.sin(phys.yaw || 0);
      const cosY = Math.cos(phys.yaw || 0);
      // Listener right vector in Three.js Y-up: cross((sinY, 0, cosY), (0, 1, 0)) = (-cosY, 0, sinY)
      lRgtX = -cosY;
      lRgtZ = sinY;
    }

    // Insertion into three reusable slots avoids sorting/allocating the whole grid.
    const near = this.nearest;
    let count = 0;
    for (let i = 0; i < aiManager.cars.length; i++) {
      const c = aiManager.cars[i];
      const root = c.model?.root;
      const swap = i === focusIdx;
      if (swap ? !player : root?.visible === false) continue;
      const dx = (swap ? player.x : isReplay ? root?.position.x : c.worldX) - listenX;
      const dz = (swap ? player.z : isReplay ? root?.position.z : c.worldZ) - listenZ;
      const dSq = dx * dx + dz * dz;
      if (!(dSq < maxRangeSq)) continue;
      let slot = count;
      while (slot > 0 && near[slot - 1].dSq > dSq) slot--;
      if (slot === near.length) continue;
      const end = Math.min(count, near.length - 1);
      const item = near[end];
      for (let j = end; j > slot; j--) near[j] = near[j - 1];
      near[slot] = item;
      item.idx = i;
      item.dx = dx;
      item.dz = dz;
      item.dSq = dSq;
      if (count < near.length) count++;
    }
    for (let v = 0; v < this.rivalVoices.length; v++) {
      const rv = this.rivalVoices[v];
      if (v >= count) {
        rv.gain.gain.setTargetAtTime(0, t, 0.06);
        continue;
      }
      const { dx, dz, dSq, idx } = near[v];
      const car = aiManager.cars[idx];
      const dist = Math.sqrt(dSq);
      const invD = 1 / Math.max(1.5, dist);
      const dirX = dx * invD;
      const dirZ = dz * invD;

      // Realistic Doppler shift relative to active listener (TV camera tower vs driver's seat!)
      const rYaw = idx === focusIdx ? player.yaw : isReplay ? car.model.root.rotation.y : (car.yaw ?? 0);
      const rSpd = idx === focusIdx ? player.speed : isReplay ? (car._replaySpeed ?? car.speed ?? 0) : (car.speed ?? 0);
      const rVx = Math.sin(rYaw) * rSpd;
      const rVz = Math.cos(rYaw) * rSpd;
      const vRel = (rVx - listenVx) * dirX + (rVz - listenVz) * dirZ; // + receding, - approaching
      const rawDop = 343 / Math.max(205, 343 + vRel * (camListener ? 0.85 : 0.72));
      const doppler = Number.isFinite(rawDop) ? Math.max(0.76, Math.min(1.28, rawDop)) : 1.0;

      // Warm realistic external F1 pitch (subtly lower & warmer than onboard cockpit mic!)
      const spdKmh = rSpd * 3.6;
      let g = 1;
      while (g < 8 && spdKmh > gearTops[g]) g++;
      const gLo = gearTops[g - 1] * 0.72;
      const gFrac = Math.max(0, Math.min(1, (spdKmh - gLo) / Math.max(30, gearTops[g] - gLo)));
      const baseRpm = (isV10 ? 9600 + gFrac * 5400 : 6800 + gFrac * 3900) * (0.97 + (idx % 4) * 0.02);
      const fireHz = (baseRpm / 120) * (isV10 ? 10 : 6) * doppler * snd.pitch;

      // Natural open-air acoustic pressure rolloff (boosted slightly on TV mics so rival flybys roar past!)
      const edgeFade = Math.max(0, Math.min(1, (maxRange - dist) / 85));
      const baseGain = camListener ? 0.24 : 0.17;
      const amp = (1 / (1 + Math.pow(dist / 26.0, 1.28))) * edgeFade * baseGain;
      const panScale = Math.max(0.30, 1 - dist / 280);
      const pan = Math.max(-0.90, Math.min(0.90, (dirX * lRgtX + dirZ * lRgtZ) * panScale));
      // Total relative speed keeps the air displacement audible at closest
      // approach, where radial Doppler crosses unity.
      const relativeSpeed = Math.hypot(rVx - listenVx, rVz - listenVz);
      this.trackAudio.rival(t, v, dist, pan, doppler, rSpd, relativeSpeed,
        Boolean(camListener) || dx * lRgtZ - dz * lRgtX > 0);
      const airCutoff = Math.max(420, (isV10 ? 1750 : 1280) / (1 + dist / 58));

      rv.osc1.frequency.setTargetAtTime(Math.max(70, Math.min(2200, fireHz)), t, 0.04);
      rv.osc2.frequency.setTargetAtTime(Math.max(35, Math.min(1100, fireHz * 0.502)), t, 0.04);
      rv.nBp.frequency.setTargetAtTime(Math.max(260, Math.min(820, 320 + rSpd * 5.2)), t, 0.05);
      rv.formant.frequency.setTargetAtTime((isV10 ? 580 : 410) * Math.sqrt(snd.pitch), t, 0.06);
      rv.distLp.frequency.setTargetAtTime(airCutoff, t, 0.05);
      rv.gain.gain.setTargetAtTime(amp, t, 0.045);
      if (rv.panner) rv.panner.pan.setTargetAtTime(pan, t, 0.04);
    }
    this.trackAudio.finishRivals(t, count);
  }
}
