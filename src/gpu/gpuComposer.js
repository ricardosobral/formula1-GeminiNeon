import { wetBounce } from './wetReflections.js';
import { DataTexture, DepthTexture, HalfFloatType, LinearFilter, PostProcessing, RenderTarget, Vector2, Vector4 } from 'three/webgpu';
import { Fn, If, cos, exp, float, mix, perspectiveDepthToViewZ, renderOutput, screenCoordinate, sin, smoothstep, texture, textureLoad, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import BloomNode from 'three/addons/tsl/display/BloomNode.js';

// r172 resizes bloom from the native drawing buffer on each update. Use the
// game's smaller bloom budget instead, and skip all blur draws when disabled.
class BroadcastBloom extends BloomNode {
  enabled = true;
  resolution = new Vector2();

  setSize() {
    super.setSize(this.resolution.x, this.resolution.y);
  }

  updateBefore(frame) {
    if (this.enabled) super.updateBefore(frame);
  }
}

// Dual-scale interleaved-noise horizon ambient occlusion without a normal buffer.
// Paired depth differences cancel linear slope on grazing asphalt, grounding
// tyres, wings, halo struts, kerbs, and trackside barriers cleanly.
function contactShade(rgb, p, depth, u) {
  const size = u.uSceneSize;
  const pixel = p.mul(size).floor();
  const read = pos => textureLoad(depth, pos.clamp(vec2(0), size.sub(1)));
  const centre = read(pixel).toVar();
  const z = perspectiveDepthToViewZ(centre, u.uClip.x, u.uClip.y).negate().toVar();
  If(z.lessThan(48), () => {
    // Interleaved gradient noise rotates the sampling ring per pixel to avoid banding.
    const angle = screenCoordinate.dot(vec2(0.06711056, 0.00583715)).fract()
      .mul(52.9829189).fract().mul(6.2831853);
    const ca = cos(angle), sa = sin(angle);
    const rot = dir => vec2(dir.x.mul(ca).sub(dir.y.mul(sa)), dir.x.mul(sa).add(dir.y.mul(ca)));

    // Ring 1: tight micro-contact (cockpit crevices, fingers/wheel, tyre contact patch)
    const rNear = z.mul(0.013).min(0.09);
    const pxNear = rNear.mul(u.uFocalPixels).div(z).clamp(1.2, 13);
    const scaleNear = z.mul(z).div(u.uClip.x).div(rNear).toVar();
    const pairNear = dir => {
      const offset = rot(dir).mul(pxNear).round();
      const a = centre.sub(read(pixel.add(offset))).mul(scaleNear);
      const b = centre.sub(read(pixel.sub(offset))).mul(scaleNear);
      const local = smoothstep(1.2, 3.0, a.abs().max(b.abs())).oneMinus();
      return smoothstep(0.06, 0.70, a.add(b)).mul(local);
    };
    const occNear = pairNear(vec2(1, 0))
      .add(pairNear(vec2(0.5, 0.866)))
      .add(pairNear(vec2(-0.5, 0.866))).toVar();

    // Ring 2 (Quality / Ultra): macro ground-contact & underfloor bounce occlusion
    const occMacro = float(0).toVar();
    If(u.uDetail.greaterThan(1.5), () => {
      const rFar = z.mul(0.042).min(0.36);
      const pxFar = rFar.mul(u.uFocalPixels).div(z).clamp(3, 28);
      const scaleFar = z.mul(z).div(u.uClip.x).div(rFar).toVar();
      const pairFar = dir => {
        const offset = rot(dir).mul(pxFar).round();
        const a = centre.sub(read(pixel.add(offset))).mul(scaleFar);
        const b = centre.sub(read(pixel.sub(offset))).mul(scaleFar);
        const local = smoothstep(1.4, 3.6, a.abs().max(b.abs())).oneMinus();
        return smoothstep(0.09, 0.82, a.add(b)).mul(local);
      };
      occMacro.assign(
        pairFar(vec2(0.866, 0.5))
          .add(pairFar(vec2(0, 1)))
          .add(pairFar(vec2(-0.866, 0.5))),
      );
    });

    const fade = smoothstep(22, 48, z).oneMinus();
    const shade = occNear.mul(0.088).add(occMacro.mul(0.058)).mul(fade).min(0.46);
    rgb.mulAssign(shade.oneMinus());
  });
}

// Depth-aware atmospheric aerial perspective + sun-aligned volumetric god rays.
function atmosphereAndRays(rgb, p, depth, u) {
  const size = u.uSceneSize;
  const pixel = p.mul(size).clamp(vec2(0), size.sub(1)).floor();
  const z = perspectiveDepthToViewZ(textureLoad(depth, pixel), u.uClip.x, u.uClip.y).negate().toVar();
  // Subtle sunlit aerial depth separation on distant grandstands, hills & forests (never foreground)
  If(z.greaterThan(70).and(z.lessThan(900)), () => {
    const sunUV = vec2(u.uSunScreen.x, u.uSunScreen.y.oneMinus());
    const sunAlign = smoothstep(0.95, 0.0, p.sub(sunUV).mul(vec2(1.77, 1)).length());
    const hazeAmt = smoothstep(70, 360, z).mul(0.11).mul(u.uRain.mul(0.45).add(1));
    const scatterCol = mix(vec3(0.46, 0.62, 0.86), vec3(1.0, 0.88, 0.68), sunAlign.mul(0.75).mul(u.uSunVis.clamp(0.15, 1)));
    rgb.assign(mix(rgb, scatterCol.mul(rgb.dot(vec3(0.21, 0.72, 0.07)).max(0.32)), hazeAmt));
  });

  // Depth-masked crepuscular sun shafts streaming past halo, fences, and trees
  If(u.uSunVis.greaterThan(0.025).and(u.uDetail.greaterThan(1.5)), () => {
    const sunUV = vec2(u.uSunScreen.x, u.uSunScreen.y.oneMinus());
    const toSun = sunUV.sub(p);
    const dist = toSun.mul(vec2(1.77, 1)).length();
    If(dist.lessThan(0.82), () => {
      const jitter = screenCoordinate.dot(vec2(0.06711056, 0.00583715)).fract()
        .mul(52.9829189).fract();
      const shafts = float(0).toVar();
      for (let i = 0; i < 6; i++) {
        const t = jitter.add(i).div(6).mul(0.62);
        const sp = p.add(toSun.mul(t));
        const sPx = sp.mul(size).clamp(vec2(0), size.sub(1)).floor();
        const sz = perspectiveDepthToViewZ(textureLoad(depth, sPx), u.uClip.x, u.uClip.y).negate();
        const isSky = smoothstep(140, 260, sz);
        shafts.addAssign(isSky.mul(1 - i * 0.11));
      }
      const falloff = exp(dist.mul(-2.8)).mul(u.uSunVis).mul(0.036);
      rgb.addAssign(vec3(1.0, 0.86, 0.62).mul(shafts.div(6)).mul(falloff));
    });
  });
}

// Match BroadcastGradeShader: cross-filter the source, reserving extra
// bilinear samples along the edge for Quality and Ultra only.
function resolveDetail(c, p, tap, u) {
  const px = vec2(1).div(u.uSceneSize);
  const dx = vec2(px.x, 0), dy = vec2(0, px.y);
  const l = tap(p.sub(dx)).toVar(), r = tap(p.add(dx)).toVar();
  const t = tap(p.sub(dy)).toVar(), b = tap(p.add(dy)).toVar();
  const luma = color => color.dot(vec3(0.2126, 0.7152, 0.0722)).toVar();
  const yl = luma(l), yr = luma(r), yt = luma(t), yb = luma(b), y = luma(c);
  const hi = y.max(yl.max(yr)).max(yt.max(yb)).toVar();
  const lo = y.min(yl.min(yr)).min(yt.min(yb)).toVar();
  const edge = smoothstep(0.16, 0.52, hi.sub(lo).div(hi.add(0.055))).toVar();
  const delta = l.add(r).add(t).add(b).mul(0.25).sub(c).toVar();
  const limit = c.mul(0.12).add(0.006);
  const sharp = c.sub(delta.clamp(limit.negate(), limit).mul(u.uDetail.mul(0.035).add(0.10)));
  const aa = c.add(delta.mul(0.32)).toVar();
  If(u.uDetail.greaterThan(1.5).and(edge.greaterThan(0)), () => {
    const tangent = vec2(yt.sub(yb), yr.sub(yl));
    const span = tangent.x.abs().max(tangent.y.abs()).toVar();
    const dir = px.mul(tangent).div(span.max(0.001)).toVar();
    const pair = radius => tap(p.add(dir.mul(radius))).add(tap(p.sub(dir.mul(radius)))).mul(0.5);
    const along = pair(0.65).toVar();
    If(u.uDetail.greaterThan(2.5), () => {
      along.assign(mix(along, pair(1.4), 0.28));
    });
    aa.assign(mix(aa, along, smoothstep(0, hi.sub(lo), span).mul(0.46)));
  });
  c.assign(mix(sharp, aa.min(c.mul(1.5).add(0.14)), edge).max(0));
}

function grade(sceneColor, glow, depth, u) {
  return Fn(() => {
    const p = uv(); // QuadMesh UVs start at the top left, unlike the projected sun.
    const d = p.sub(0.5);
    const r2 = d.dot(d);
    const rgb = sceneColor.rgb.clamp(0, 48).toVar();
    // Explicit mip 0 keeps derivatives out of non-uniform WGSL branches.
    const tap = pos => sceneColor.sample(pos).level(0).rgb.clamp(0, 48);
    If(u.uFast.lessThan(0.5).and(u.uDetail.greaterThan(0.5)), () => {
      resolveDetail(rgb, p, tap, u);
      const mask = smoothstep(0.29, 0.74, r2.sqrt()).mul(u.uSpeedNorm);
      If(mask.greaterThan(0.002), () => {
        const step = d.mul(mask).mul(0.0115);
        const trail = t => tap(p.sub(step.mul(t)));
        rgb.assign(rgb.mul(0.40).add(trail(0.55).mul(0.27)).add(trail(1.15).mul(0.20))
          .add(trail(1.85).mul(0.13)));
      });
      If(u.uWake.w.greaterThan(0), () => {
        const delta = p.sub(vec2(u.uWake.x, u.uWake.y.oneMinus())).mul(u.uSceneSize).mul(u.uWake.z)
          .div(vec2(0.32,-0.24).mul(u.uFocalPixels));
        const r = delta.dot(delta);
        If(r.lessThan(1), () => {
          const dep = textureLoad(depth, p.mul(u.uSceneSize).floor());
          const z = perspectiveDepthToViewZ(dep,u.uClip.x,u.uClip.y).negate();
          const offset = delta.y.mul(12).sub(u.uTime.mul(17)).add(delta.x.mul(4)).sin();
          const weight = u.uWake.w.mul(r.oneMinus()).mul(smoothstep(-0.4,0,z.sub(u.uWake.z)));
          rgb.assign(mix(rgb,tap(p.add(vec2(offset.div(u.uSceneSize.x),0))),weight));
        });
      });
      wetBounce(rgb, p, depth, tap, u);
      contactShade(rgb, p, depth, u);
      atmosphereAndRays(rgb, p, depth, u);
      // Ultra-subtle broadcast lens edge dispersion (zero in center, <0.7px at corners)
      If(u.uDetail.greaterThan(1.5).and(r2.greaterThan(0.08)), () => {
        const caShift = d.mul(r2.sub(0.08).max(0)).mul(0.0022);
        const rEdge = tap(p.add(caShift)).r;
        const bEdge = tap(p.sub(caShift)).b;
        rgb.assign(vec3(mix(rgb.r, rEdge, 0.55), rgb.g, mix(rgb.b, bEdge, 0.55)));
      });
    });
    If(u.uBloomOn.greaterThan(0), () => {
      const bloom = glow.sample(p).level(0);
      rgb.addAssign(bloom.rgb.mul(bloom.a));
    });

    // Top-left UVs for both the normal field and the scene in WebGPU.
    If(u.uLens.x.greaterThan(0), () => {
      const bead = u.tLens.sample(p).level(0).toVar();
      If(bead.a.greaterThan(0.01), () => {
        const n = bead.rg.mul(2).sub(bead.a).toVar();
        const bent = tap(p.sub(n.mul(u.uLens)));
        const shade = n.dot(n).mul(-0.52).add(0.94);
        rgb.assign(mix(rgb, bent.mul(shade), bead.a).add(vec3(0.86,0.95,1).mul(bead.b)));
      });
    });

    // Resolve the optical taps in HDR, then pay for ACES and sRGB only once.
    const c = renderOutput(vec4(rgb, 1)).rgb.clamp().toVar();
    If(u.uSunVis.greaterThan(0.005), () => {
      const delta = vec2(p.x, p.y.oneMinus()).sub(u.uSunScreen);
      const dist = delta.mul(vec2(1.77, 1)).length();
      const halo = exp(dist.mul(-2.4)).mul(0.075).add(exp(dist.mul(-7)).mul(0.065));
      const streak = exp(delta.abs().dot(vec2(-2.2, -32))).mul(0.032);
      c.addAssign(vec3(1, 0.87, 0.66).mul(halo.add(streak)).mul(u.uSunVis));
    });
    If(u.uTunnel.greaterThan(0.005), () => {
      c.mulAssign(u.uTunnel.mul(0.14).add(1));
      c.addAssign(vec3(0.012, 0.008, 0.002).mul(u.uTunnel));
    });
    If(u.uTunnelExit.greaterThan(0.005), () => {
      c.addAssign(vec3(1, 0.95, 0.84).mul(u.uTunnelExit.mul(0.24)).mul(r2.mul(0.35).oneMinus()));
    });
    const luma = c.dot(vec3(0.2126, 0.7152, 0.0722)).toVar();
    const tint = mix(vec3(-0.004, -0.001, 0.006), vec3(0.01, 0.004, -0.005), smoothstep(0.18, 0.85, luma));
    const vibrant = mix(vec3(luma), c.add(tint), 1.06);
    const contrast = mix(vibrant, smoothstep(0, 1, vibrant), 0.14);
    const grain = screenCoordinate.dot(vec2(0.06711056, 0.00583715)).fract()
      .mul(52.9829189).fract().sub(0.5).mul(0.004);
    return vec4(contrast.mul(r2.mul(0.19).oneMinus()).add(grain).clamp(), 1);
  })();
}

export function createGpuComposer(renderer, scene, camera) {
  // PassNode follows the canvas DPR every frame. A separate target allows
  // Auto to resize only the scene, and gives compileAsync the exact same RT.
  const size = renderer.getSize(new Vector2());
  let ratio = renderer.getPixelRatio();
  const depth = new DepthTexture(1, 1);
  depth.isRenderTargetTexture = true;
  const target = new RenderTarget(1, 1, { type: HalfFloatType, depthTexture: depth });
  const resize = () => target.setSize(Math.max(1, Math.floor(size.x * ratio)), Math.max(1, Math.floor(size.y * ratio)));
  resize();
  const sceneColor = texture(target.texture);
  const bloom = new BroadcastBloom(vec4(sceneColor.rgb.clamp(0, 48), 1), 0.16, 0.26, 1.32);
  // A valid binding is required even when the lens branch is inactive.
  const dryLens = new DataTexture(new Uint8Array(4), 1, 1);
  dryLens.minFilter = dryLens.magFilter = LinearFilter;
  dryLens.needsUpdate = true;
  const uniforms = {
    tLens: texture(dryLens), uLens: uniform(new Vector2(0, 0)),
    uBloomOn: uniform(1), uFast: uniform(0, 'float'), uSpeedNorm: uniform(0),
    uRain: uniform(0), uRoadPlane: uniform(new Vector4()),
    uWake: uniform(new Vector4()),
    uDetail: uniform(1, 'float'), uQuality: uniform(0, 'float'), uSceneSize: uniform(new Vector2()),
    uClip: uniform(new Vector2(camera.near, camera.far)), uFocalPixels: uniform(1),
    uSunScreen: uniform(new Vector2(0.5, 0.5)), uSunVis: uniform(0),
    uTunnel: uniform(0), uTunnelExit: uniform(0), uTime: uniform(0),
  };
  const bloomPass = {
    get enabled() { return bloom.enabled; },
    set enabled(value) {
      bloom.enabled = value;
      uniforms.uBloomOn.value = value ? 1 : 0;
    },
    setSize(w, h) { bloom.resolution.set(Math.max(1, w), Math.max(1, h)); },
  };
  bloomPass.setSize(Math.floor(size.x / 2), Math.floor(size.y / 2));
  const post = new PostProcessing(renderer, grade(sceneColor, bloom.getTextureNode(), depth, uniforms));
  post.outputColorTransform = false;
  const composer = {
    renderTarget1: target,
    setSize(w, h) { size.set(w, h); resize(); },
    setPixelRatio(value) { ratio = value; resize(); },
    render() {
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      try { renderer.render(scene, camera); }
      finally { renderer.setRenderTarget(previous); }
      uniforms.uSceneSize.value.set(target.width, target.height);
      if (uniforms.uDetail.value > 0.5 || uniforms.uQuality.value) {
        uniforms.uClip.value.set(camera.near, camera.far);
        uniforms.uFocalPixels.value = target.height * camera.projectionMatrix.elements[5] * 0.5;
      }
      post.render();
    },
    dispose() {
      target.dispose();
      bloom.dispose();
      if (uniforms.tLens.value !== dryLens) uniforms.tLens.value.dispose();
      dryLens.dispose();
    },
  };
  return { composer, gradePass: { uniforms }, bloomPass };
}
