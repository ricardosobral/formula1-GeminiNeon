import { waterAt, wetRubber, shelter } from './rain.js';

// Compute at weather changes, not per frame. Compare the two tyre paths, not
// the centre of the chassis, and favour the existing line at high speed.
export function wetGuide(track, samples, speeds, amount) {
  const n = samples.length, step = track.totalLength/n;
  const offsets = new Float32Array(n), grip = new Float32Array(n).fill(1);
  if (!amount) return { offsets, grip };
  const score = (s, shift, speed) => {
    let sum = 0;
    for (const tyre of [-0.83,0.83]) {
      const x = shift+tyre;
      const water = waterAt(amount,s,x,track.id);
      const pressure = Math.max(0,speed*Math.sqrt(water)-(amount>0.8 ? 62 : 42));
      sum += wetRubber(x,water) - 0.12*water - 0.005*pressure;
    }
    return sum*0.5;
  };
  for (let i=0; i<n; i++) {
    const sp = samples[i], speed = speeds[i], s=i*step;
    let best = score(s,0,speed);
    for (const shift of [-2.6,-2,-1.3,1.3,2,2.6]) {
      const lateral = sp.racingLine+shift;
      if (Math.abs(lateral) > sp.hw-1.55) continue;
      // Pay for a longer detour and for moving closer to a painted edge.
      const cost = Math.abs(shift)*(0.011 + 0.047*(speed/90)**2) +
        Math.max(0,Math.abs(lateral)-Math.abs(sp.racingLine))*0.013;
      const value = score(s,shift,speed)-cost;
      if (value > best) { best = value; offsets[i] = shift; }
    }
  }
  // Smooth periodically over a turn-in distance; suppress left-right hunting
  // from small isolated pools and discontinuities across the start line.
  const radius = Math.ceil(20/step), scratch = new Float32Array(n);
  for (let pass=0;pass<3;pass++) {
    for (let i=0;i<n;i++) {
      let sum=0;
      for (let k=-radius;k<=radius;k++) sum+=offsets[(i+k+n)%n];
      scratch[i] = sum/(2*radius+1);
    }
    offsets.set(scratch);
  }
  for (let i=0;i<n;i++) {
    const sp=samples[i], s=i*step;
    const limit = Math.max(0,sp.hw-1.4);
    const wet = 1-shelter(s,track.id);
    const side = Math.sign(offsets[i]);
    const room = Math.max(0,limit-side*sp.racingLine);
    offsets[i] = side*Math.min(room,Math.abs(offsets[i]))*wet;
    const available = score(s,offsets[i],speeds[i]);
    grip[i] = Math.sqrt(Math.max(0.67,Math.min(1,available)));
  }
  return { offsets, grip };
}
