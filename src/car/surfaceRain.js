import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, Vector2 } from 'three';

// One small, repeating water film. Red = dark meniscus, green = sky catch,
// blue = lower reflection, alpha = coverage. Local metres, not screen pixels.
const SIZE = 256, MASK = SIZE - 1;
const rates = [12, 20, 30, 40];
const clamp = n => Math.max(0, Math.min(1, n));
export class SurfaceRain {
  constructor(gpuMaterial) {
    this.gpuMaterial = gpuMaterial;
    this.strength = new Vector2();
    this.map = new DataTexture(new Uint8Array(SIZE * SIZE * 4), SIZE, SIZE);
    this.map.wrapS = this.map.wrapT = RepeatWrapping;
    this.map.magFilter = LinearFilter;
    this.map.minFilter = LinearMipmapLinearFilter;
    this.map.generateMipmaps = true;
    this.map.needsUpdate = true;
    this.time = this.elapsed = 0;
    this.seed = 991;
    this.drops = [];
  }
  rand() {
    this.seed = (Math.imul(this.seed,1664525)+1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  spawn(d, initial) {
    d.x = this.rand()*SIZE;
    d.y = this.rand()*SIZE;
    d.radius = 0.85 + 2.95*this.rand()**2;
    d.release = 0.09 + this.rand()*0.62;
    d.life = 2 + this.rand()*6;
    d.age = initial ? d.life*this.rand() : 0;
  }
  update(dt, amount, speed, sideways, detail, reduced = false) {
    if (!amount) {
      this.strength.set(0,0);
      this.elapsed = 0;
      return;
    }
    const wind = reduced ? 0 : clamp(speed / 83);
    this.elapsed += Math.min(0.1, Math.max(0,dt));
    const count = Math.round((detail === 0 ? 165 : 265)*amount);
    if (this.strength.x && this.count === count && (reduced === this.reduced) &&
        (reduced || this.elapsed < 1/rates[detail]-0.0001)) return;
    const step = reduced ? 0 : this.elapsed;
    this.elapsed = 0;
    this.time += step;
    this.count = count;
    this.reduced = reduced;
    this.strength.set(0.73+0.27*amount, wind);
    const cross = Math.max(-0.35, Math.min(0.35, sideways / Math.max(14,speed)));
    const pixels = this.map.image.data;
    pixels.fill(0);
    for (let i=0; i<count; i++) {
      let d = this.drops[i];
      if (!d) { d = this.drops[i] = {}; this.spawn(d,true); }
      // Surface tension pins fine beads. Larger ones shed and replenish faster.
      const flow = clamp((wind * wind * (0.42+d.radius*0.33) - d.release)*1.85);
      d.age += step*(1+4*flow);
      if (d.age > d.life) { this.spawn(d,false); continue; }
      const drift = flow * (65+125*wind);
      const slope = cross + 0.085*Math.sin(i*4.3 + this.time*2.2);
      d.x = (d.x + step*drift*slope + SIZE)%SIZE;
      d.y = (d.y - step*drift + SIZE)%SIZE; // +Z points towards the nose
      const r = d.radius*(1-0.29*flow);
      const tail = r*flow*4.5;
      const fade = Math.min(1,d.age*5,(d.life-d.age)*4);
      for (let y=Math.floor(d.y-r); y<=d.y+r+tail; y++) {
        const v = (y-d.y)/(r+(y>d.y ? tail : 0));
        const cx = d.x - slope*Math.max(0,y-d.y)*flow;
        for (let x=Math.floor(cx-r); x<=cx+r; x++) {
          const u = (x-cx)/r*(1+Math.max(v,0)*flow*1.7);
          const rr = u*u+v*v;
          if (rr>=1) continue;
          const k = 4*((y&MASK)*SIZE+(x&MASK));
          const a = 255*fade*clamp((1-rr)*4);
          if (a < pixels[k+3]) continue;
          pixels[k] = a*(0.30+0.68*rr);
          pixels[k+1] = a*clamp(1-3.8*((u+0.26)**2+(v-0.39)**2))**2;
          pixels[k+2] = a*clamp(1-4*Math.abs(rr-0.51))*Math.max(0,-v);
          pixels[k+3] = a;
        }
      }
    }
    this.map.needsUpdate = true;
  }

  coat(source, helmet = false) {
    if (this.gpuMaterial) return this.gpuMaterial(source,this,helmet);
    const compile = source.onBeforeCompile;
    const key = source.customProgramCacheKey();
    source.customProgramCacheKey = () => `${key}:surface-rain:${helmet}`;
    source.onBeforeCompile = (shader, renderer) => {
      compile.call(source, shader, renderer);
      shader.uniforms.beadMap = {value:this.map};
      shader.uniforms.beadStrength = {value:this.strength};
      shader.vertexShader = `varying vec3 beadPos, beadNormal;\n` + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        beadPos = position * ${helmet ? '3.65' : '2.45'};
        beadNormal = normal;
      `);
      shader.fragmentShader = `uniform sampler2D beadMap; uniform vec2 beadStrength;
        varying vec3 beadPos, beadNormal;\n` + shader.fragmentShader.replace('#include <opaque_fragment>', `
        if (beadStrength.x > 0.0) {
          vec3 w = abs(normalize(beadNormal));
          w *= w; w *= w; w /= max(dot(w,vec3(1.0)),0.001);
          vec4 bead = texture2D(beadMap,beadPos.xz)*w.y
            + texture2D(beadMap,beadPos.yz+vec2(0.33,0.58))*w.x
            + texture2D(beadMap,beadPos.xy+vec2(0.63,0.19))*w.z;
          float coverage = beadStrength.x * (1.0-smoothstep(2.0,6.5,vViewPosition.z))
            * smoothstep(-0.4,0.2,beadNormal.y);
          float rim = 1.0-clamp(dot(normal,normalize(vViewPosition)),0.0,1.0);
          outgoingLight *= 1.0-coverage*bead.r*0.76;
          float glint = ${helmet ? '1.0' : '0.32 + 0.48*smoothstep(0.02,0.48,dot(outgoingLight,vec3(0.21,0.72,0.07)))'};
          outgoingLight += vec3(0.77,0.89,1.0)*coverage*glint*(bead.g*(0.85+rim)+bead.b*0.48);
        }
        #include <opaque_fragment>`);
    };
    return source;
  }
}
