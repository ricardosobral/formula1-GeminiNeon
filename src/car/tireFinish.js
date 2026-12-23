import { BufferAttribute, StreamDrawUsage, MathUtils } from 'three';
import { SURFACE } from '../track/trackSpline.js';

const unit = x => MathUtils.clamp(x, 0, 1);
const TAU = Math.PI * 2;

// Player only. Work on the private merged skin, never the shared tyre templates.
// Lathe U runs around the axle, V across the tread. Keep the seam identical.
export class TireFinish {
  constructor(geometry) {
    const { position, uv, skinIndex } = geometry.attributes;
    // Stream rather than Dynamic: Three r172 WebGPU uploads Dynamic buffers
    // even when unchanged, including at detail 0 and while paused.
    this.position = position.setUsage(StreamDrawUsage);
    this.rest = position.array.slice();
    this.color = new BufferAttribute(new Float32Array(position.count * 3).fill(1), 3).setUsage(StreamDrawUsage);
    geometry.setAttribute('color', this.color);
    this.wheels = Array.from({ length: 4 }, () => ({
      rings: [], wear: 0, grit: 0, grain: 0, load: 0, key: -1,
    }));
    for (let j = 0; j < position.count; j++) {
      const i = skinIndex.getX(j) >> 1; // paired steering/spin bones
      const edge = Math.abs(uv.getY(j) - 0.5);
      if (edge > 0.16) continue; // leave bead and decal shells untouched
      const u = uv.getX(j) % 1;
      const rings = this.wheels[i].rings;
      if (rings.at(-1)?.u !== u) {
        rings.push({ u, scar: 0, sin: Math.sin(TAU * u), cos: Math.cos(TAU * u), points: [] });
      }
      const seed = Math.sin(317 * u + 89 * uv.getY(j) + 23 * i) * 43758.5453;
      // The lathe was turned +90° about Z, so low V faces +X.
      const shoulder = edge / 0.15;
      const spread = Math.sign(0.5 - uv.getY(j)) * shoulder * shoulder;
      rings.at(-1).points.push({ j, shoulder, spread, fleck: seed - Math.floor(seed) });
    }
    this.elapsed = 0;
  }

  update(phys, dt, level) {
    this.elapsed += dt;
    const refresh = level !== this.level || this.elapsed >= (level >= 3 ? 0.08 : level >= 2 ? 0.16 : 0.32);
    if (refresh) this.elapsed = 0;
    const speed = Math.abs(phys.speed || 0);
    const travel = speed * dt;
    for (let i = 0; i < 4; i++) {
      const w = phys.wheels[i], s = this.wheels[i];
      const wear = Number.isFinite(w.wear) ? unit(w.wear) :
        Number.isFinite(phys.avgTireWear) ? unit(phys.avgTireWear) : s.wear;
      const fresh = wear < s.wear - 1e-6 || (this.fitted && w.wear === 0);
      if (fresh) {
        s.grit = s.grain = 0;
        for (const ring of s.rings) ring.scar = 0;
        s.key = -1;
      }
      s.wear = wear;
      if (w.surface != null) {
        const loose = w.surface === SURFACE.GRASS || w.surface === SURFACE.GRAVEL;
        s.grit += ((loose ? 1 : 0) - s.grit) * unit(travel / (loose ? 12 : 210));
      }
      if (Number.isFinite(w.slipMag)) {
        const cold = unit((100 - (Number.isFinite(w.temp) ? w.temp : 90)) / 38);
        const scrub = unit(w.slipMag - 0.72) * (0.35 + cold);
        s.grain = unit(s.grain + travel * (scrub / 95 - s.grain / 850));
      }
      // The lowest point of the spun lathe is at U = 1/4 - spin/2π.
      // A stopped tyre scars in one place; partial lock spreads the abrasion.
      if (w.lockup > 0.2 && speed > 8 && dt > 0 && Number.isFinite(w.spinAngle)) {
        const phase = 0.25 - w.spinAngle / TAU;
        for (const ring of s.rings) {
          const d = ring.u - phase;
          const patch = unit(1 - Math.abs(d - Math.round(d)) / 0.055);
          ring.scar = unit(ring.scar + patch * w.lockup * dt * 1.8);
        }
        s.key = -1;
      }
      if (fresh || refresh) this.shade(s, level);
      if (level >= 2 || this.level >= 2) this.compress(s, w, dt, level);
    }
    this.fitted = false;
    this.level = level;
  }

  shade(s, level) {
    // Quantize updates, not wheel motion. A clean cruising lap rarely uploads anything.
    const key = level ? Math.round(s.wear * 64) | (Math.round(s.grain * 32) << 7) |
      (Math.round(s.grit * 32) << 13) : -2;
    if (s.key === key) return;
    s.key = key;
    for (const ring of s.rings) {
      const scuff = ring.scar;
      for (const { j, shoulder, fleck } of ring.points) {
        const dust = s.grit * (0.14 + shoulder * fleck ** 3);
        const grain = (s.grain + s.wear * 0.65) * shoulder * (fleck - 0.28);
        const grey = 1 + grain + (0.42 * s.wear + scuff * 1.4) * (1 - shoulder * 0.7);
        if (level) this.color.setXYZ(j, grey + dust * 2.2, grey + dust * 1.45, grey + dust * 0.72);
        else this.color.setXYZ(j, 1, 1, 1);
      }
    }
    this.color.needsUpdate = true;
  }

  compress(s, w, dt, level) {
    // The existing suspension already lowers the hub with load. Relieve only the
    // bottom few degrees of tread, in bind space, by at most 4 mm. No rim squash.
    const load = level >= 2 && Number.isFinite(w.fz) ? unit((w.fz - 1900) / 6200) : 0;
    s.load = level >= 2 ? s.load + (load - s.load) * unit(dt * 24) : 0;
    if (s.load < 0.01) s.load = 0;
    if (!s.load && !s.loaded) return;
    if (s.loaded && s.angle === w.spinAngle && s.lastLoad === s.load) return;
    s.angle = w.spinAngle;
    s.lastLoad = s.load;
    s.loaded = !!s.load;
    const a = w.spinAngle || 0, sin = Math.sin(a), cos = Math.cos(a);
    for (const ring of s.rings) {
      const bottom = ring.sin * cos + ring.cos * sin;
      if (bottom < 0.957 && !ring.active) continue;
      const lift = s.load * 0.004 * MathUtils.smoothstep(bottom, 0.957, 1);
      ring.active = lift > 0;
      for (const { j, shoulder, spread } of ring.points) {
        // A little of the displaced crown rolls into each shoulder.
        this.position.setX(j, this.rest[3 * j] + lift * spread * 0.85);
        const dy = lift * (1 - shoulder * 0.75);
        this.position.setY(j, this.rest[3 * j + 1] + dy * cos);
        this.position.setZ(j, this.rest[3 * j + 2] - dy * sin);
      }
    }
    this.position.needsUpdate = true;
  }
}
