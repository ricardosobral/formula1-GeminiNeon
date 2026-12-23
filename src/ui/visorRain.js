import { DataTexture, LinearFilter } from 'three';

// Screen-space lens water only. Keep the stage's HTML instruments sharp and dry.
const LIMIT = [44, 80, 126, 176];
const MAX_WIDTH = [768, 1024, 640, 768];

function beadSprite() {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const c = sprite.getContext('2d');
  // Leave the scene visible through the middle; shade the rim and catch the sky twice.
  const rim = c.createRadialGradient(32, 30, 4, 32, 32, 32);
  rim.addColorStop(0, 'rgba(190,224,255,0.02)');
  rim.addColorStop(0.55, 'rgba(25,48,65,0.12)');
  rim.addColorStop(0.76, 'rgba(6,15,25,0.62)');
  rim.addColorStop(0.87, 'rgba(185,220,245,0.25)');
  rim.addColorStop(1, 'rgba(185,220,245,0)');
  c.fillStyle = rim;
  c.fillRect(0, 0, 64, 64);
  for (const [x, y, radius, alpha] of [[22, 16, 10, 1], [38, 48, 16, 0.75]]) {
    const light = c.createRadialGradient(x, y, 1, x, y, radius);
    light.addColorStop(0, `rgba(255,255,255,${alpha})`);
    light.addColorStop(1, 'rgba(209,237,255,0)');
    c.fillStyle = light;
    c.fillRect(0, 0, 64, 64);
  }
  return sprite;
}

function reset(drop, initial) {
  drop.x = Math.random();
  drop.y = Math.random();
  drop.size = Math.random() ** 2;
  drop.life = 2 + Math.random() * 5;
  drop.age = initial ? Math.random() * drop.life : 0;
  drop.skew = Math.random() * 0.42 - 0.21;
  drop.shine = 0.36 + Math.random() * 0.64;
  drop.slip = (0.15 + Math.random() ** 2) * (0.4 + drop.size);
}

// Rasterize only the tiny footprint of each drop. RG is a coverage-weighted
// normal, B a pair of sky glints, A coverage. Zero remains neutral at the
// boundary under bilinear filtering. Coordinates and normals point down in Y.
function stamp({ data, width, height }, x, y, r, opacity, d, dx, dy) {
  const speed = Math.hypot(dx, dy);
  const ux = speed > 0.01 ? dx / speed : 0, uy = speed > 0.01 ? dy / speed : 1;
  const tail = d.size > 0.22 ? Math.min(6, speed * 0.058 / r) : 0;
  const x0 = Math.max(0, Math.floor(x - r * (1.5 + Math.max(0, ux * tail))));
  const x1 = Math.min(width, Math.ceil(x + r * (1.5 - Math.min(0, ux * tail))));
  const y0 = Math.max(0, Math.floor(y - r * (1.5 + Math.max(0, uy * tail))));
  const y1 = Math.min(height, Math.ceil(y + r * (1.5 - Math.min(0, uy * tail))));
  for (let j = y0; j < y1; j++) {
    for (let i = x0; i < x1; i++) {
      const a = (i + 0.5 - x) / r, b = (j + 0.5 - y) / r;
      const along = a * ux + b * uy;
      const wake = Math.max(0, -along - 0.45) / (0.55 + tail);
      if (wake > 1 || along > 1.15) continue;
      // Narrow and curve the trailing meniscus without stretching the leading rim.
      const across = (b * ux - a * uy + d.skew * along) * (1 + wake * tail * 0.9);
      const z = along < -0.45 ? -0.45 - wake * 0.55 : along;
      const rr = across * across + z * z;
      if (rr >= 1) continue;
      const alpha = 255 * opacity * Math.min(1, (1 - rr) * 4) * (1 - wake * 0.48);
      const k = 4 * (j * width + i);
      if (alpha < data[k + 3]) continue;
      const nx = z * ux - across * uy, ny = z * uy + across * ux;
      const sky = Math.max(0, 1 - 6 * ((nx + 0.32 + d.skew) ** 2 + (ny + 0.53) ** 2));
      const arc = Math.max(0, 1 - 5 * Math.abs(rr - 0.53)) * Math.max(0, ny);
      data[k] = alpha * (0.5 + 0.5 * nx);
      data[k + 1] = alpha * (0.5 + 0.5 * ny);
      data[k + 2] = alpha * d.shine * (sky * sky + 0.52 * arc);
      data[k + 3] = alpha;
    }
  }
}

export class VisorRain {
  constructor() {
    this.drops = [];
    this.elapsed = 0;
  }

  update(game, dt, amount) {
    const { tLens, uLens } = game.gradePass.uniforms;
    const detail = game.graphics.detail;
    const refract = detail >= 2;
    if (!refract) uLens.value.set(0, 0);
    // CAMERA_MODES 0..2: T-Cam, T-Cam HI, cockpit.
    if (!(amount > 0) || !game.started || game.menuOpen || game._garageOpen || game._mpActive ||
        game.customCamera || game.replay?.active || game.camIndex > 2 || document.hidden) {
      uLens.value.set(0, 0);
      this.active = false;
      if (this.canvas && !this.canvas.hidden) this.canvas.hidden = true;
      return;
    }
    if (!refract && !this.canvas) {
      const canvas = this.canvas = document.createElement('canvas');
      canvas.hidden = true;
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
      game.canvas.after(canvas);
      this.ctx = canvas.getContext('2d');
      this.bead = beadSprite();
    }

    const { canvas, ctx, drops } = this;
    const scale = Math.min(1, MAX_WIDTH[detail] / Math.max(game.viewportW, game.viewportH));
    const w = Math.max(1, Math.round(game.viewportW * scale)), h = Math.max(1, Math.round(game.viewportH * scale));
    const motion = game._reducedMotion?.matches ? 0 : game.graphics.motion;
    const count = Math.round(LIMIT[detail] * amount * (motion ? 1 : 0.55));
    const moving = motion > 0 && !game.paused;
    if (moving) this.elapsed += Math.min(dt, 0.1);
    const interval = 1 / (detail === 3 ? 60 : 30);
    if (this.active && this.detail === detail && this.w === w && this.h === h && this.count === count &&
        this.motion === motion && (!moving || this.elapsed + 0.0001 < interval)) return;
    const step = moving ? this.elapsed * motion : 0;
    this.elapsed = 0;
    this.count = count;
    this.motion = motion;
    this.active = true;
    this.detail = detail;
    this.w = w;
    this.h = h;
    if (refract) {
      if (canvas && !canvas.hidden) canvas.hidden = true;
      if (this.map?.image.width !== w || this.map.image.height !== h) {
        this.map?.dispose();
        this.map = new DataTexture(new Uint8Array(w * h * 4), w, h);
        this.map.minFilter = this.map.magFilter = LinearFilter;
      }
      tLens.value = this.map;
      const shift = count ? Math.min(w, h) * 0.036 : 0;
      uLens.value.set(shift / w, shift / h);
      this.map.image.data.fill(0);
      this.map.needsUpdate = true;
    } else {
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      if (canvas.hidden) canvas.hidden = false;
      ctx.clearRect(0, 0, w, h);
    }

    const wind = Math.min(1, game.physics.speed / 85) ** 2;
    const unit = Math.max(refract ? 0.38 : 0.65, Math.min(h, w) / 720);
    for (let i = 0; i < count; i++) {
      if (!drops[i]) reset(drops[i] = {}, true);
      const d = drops[i];
      // Small beads cling; larger ones run down at rest and shear outward at speed.
      const vx = (d.x - 0.5) * wind * d.slip;
      const vy = ((d.y - 0.58) * wind + 0.036 * (1 - wind)) * d.slip;
      d.x += vx * step;
      d.y += vy * step;
      d.age += step;
      if (d.age >= d.life || d.x < -0.03 || d.x > 1.03 || d.y < -0.04 || d.y > 1.04) {
        reset(d, false);
        continue;
      }
      const edge = Math.min(1, Math.abs(d.x - 0.5) * 3.6 + Math.abs(d.y - 0.5) * 4);
      const r = unit * (2.1 + 6.8 * d.size) * (0.46 + 0.54 * edge);
      const alpha = (0.12 + 0.72 * edge) * Math.min(1, d.age * 8, (d.life - d.age) * 3);
      const x = d.x * w, y = d.y * h;
      const dx = vx * w * motion, dy = vy * h * motion;
      if (refract) {
        stamp(this.map.image, x, y, r * (1.28 + d.skew), alpha, d, dx, dy);
        continue;
      }
      const speed = Math.sqrt(dx * dx + dy * dy);
      if (speed > 40 && d.size > 0.28) {
        const length = Math.min(8 * r, speed * 0.055);
        ctx.setTransform(dx / speed, dy / speed, -dy / speed, dx / speed, x, y);
        ctx.globalAlpha = alpha * 0.42;
        ctx.drawImage(this.bead, -length, -r * 0.52, length + r, r * 1.04);
        ctx.resetTransform();
      }
      ctx.globalAlpha = alpha;
      ctx.drawImage(this.bead, x - r, y - r, 2 * r, 2.15 * r);
    }
  }
}
