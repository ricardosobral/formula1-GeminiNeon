// Fixed conditions shared by the tyre model and renderer. Distances are metres.
export const rainAmount = key => key === 'lightRain' ? 0.32 : key === 'rain' ? 0.64 : key === 'heavyRain' ? 1 : 0;
export const recommendedTyre = key => key === 'heavyRain' ? 'wet' : rainAmount(key) ? 'intermediate' : null;
export const rainTyre = key => key === 'wet' || key === 'intermediate';
function smooth(a,b,value) {
  const t = Math.min(1,Math.max(0,(value-a)/(b-a)));
  return t*t*(3-2*t);
}
export function shelter(s, trackId) {
  if (trackId !== 'monaco') return 0;
  return smooth(1520,1545,s) * (1-smooth(1974,2000,s));
}
export function waterAt(amount, s, offset, trackId) {
  if (!amount) return 0;
  const pool = Math.sin(s*0.071+offset*0.58)*0.65 + Math.sin(s*0.153-offset*0.87)*0.35;
  return (1-shelter(s,trackId)) * Math.min(1, amount*(0.80 + 0.20*smooth(0.4,2.6,Math.abs(offset)) + 0.36*smooth(0.5,0.92,pool) + 0.25*runoffAt(s,offset,trackId)));
}

// Absolute road multiplier, not an additional penalty on the discrete dry
// racing-line flag. Rubber is laid most heavily in two broad tyre paths.
// Match the visual ribbon (±0.83 m) and feather through the old 2.2 m edge.
export function wetRubber(offset, water) {
  const x = Math.abs(offset);
  const lane = 1-smooth(0.90,3.10,x);
  const tyres = 1-smooth(0.09,0.81,Math.abs(x-0.83));
  const film = smooth(0,0.43,water);
  return 1 + 0.03*lane - film*(0.131*lane + 0.059*tyres);
}

// Local minima sampled from the six simulated elevation profiles (lap metres),
// not a claim about drainage at the real venues. Diagonal runoff reaches
// opposite tyres at different times. Keep the GPU expressions in sync.
const hollows = {
  interlagos: [595,1625,2485,3240], imola: [2985,4685],
  silverstone: [665,1080,2245,5560], monza: [3105,3725,4395,4935],
  monaco: [2125,3085], spa: [1065,3135,4705,5395],
};
export function runoffAt(s,offset,trackId) {
  const points = hollows[trackId];
  if (!points) return 0;
  let nearest = Infinity;
  for (let i=0; i<points.length; i++) {
    const d = s - points[i] + (i%2 ? -0.92 : 0.92)*offset;
    nearest = Math.min(nearest,Math.abs(d));
  }
  return 1-smooth(1.5,9,nearest);
}

export function runoffCentres(trackId) {
  return [...(hollows[trackId] || []), -1000,-1000,-1000,-1000].slice(0,4);
}
