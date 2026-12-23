import { DepthTexture, HalfFloatType, PostProcessing, RenderTarget, Vector2 } from 'three/webgpu';
import { Fn, If, exp, mix, perspectiveDepthToViewZ, renderOutput, screenCoordinate, smoothstep, texture, textureLoad, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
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

// Three opposite pairs approximate local occlusion without a normal buffer.
// Device depth is affine on a plane: paired differences cancel even on a
// grazing road. Convert differences to approximate metres at the centre only.
function contactShade(rgb, p, depth, u) {
  const size = u.uSceneSize;
  const pixel = p.mul(size).floor();
  const read = pos => textureLoad(depth, pos.clamp(vec2(0), size.sub(1)));
  const centre = read(pixel).toVar();
  const z = perspectiveDepthToViewZ(centre, u.uClip.x, u.uClip.y).negate().toVar();
  If(z.lessThan(32), () => {
    // Bound near-camera reach (hands/halo) and far reach (track furniture).
    const radius = z.mul(0.014).min(0.085);
    const pixels = radius.mul(u.uFocalPixels).div(z).clamp(1, 12);
    const scale = z.mul(z).div(u.uClip.x).div(radius).toVar();
    const pair = dir => {
      const offset = dir.mul(pixels).round();
      const a = centre.sub(read(pixel.add(offset))).mul(scale);
      const b = centre.sub(read(pixel.sub(offset))).mul(scale);
      // Reject silhouettes, sky and large depth breaks on either side.
      const local = smoothstep(1.25, 3, a.abs().max(b.abs())).oneMinus();
      return smoothstep(0.08, 0.75, a.add(b)).mul(local);
    };
    const occlusion = pair(vec2(0, 1)).add(pair(vec2(0.866, 0.5))).add(pair(vec2(0.866, -0.5)));
    const fade = smoothstep(14, 32, z).oneMinus();
    rgb.mulAssign(occlusion.mul(fade).mul(0.045).oneMinus());
  });
}

function grade(sceneColor, glow, depth, u) {
  return Fn(() => {
    const p = uv(); // QuadMesh UVs start at the top left, unlike the projected sun.
    const d = p.sub(0.5);
    const r2 = d.dot(d);
    const rgb = sceneColor.rgb.clamp(0, 48).toVar();
    // Explicit mip 0 keeps derivatives out of non-uniform WGSL branches.
    const tap = pos => sceneColor.sample(pos).level(0).rgb.clamp(0, 48);
    If(u.uFast.lessThan(0.5), () => {
      const edge = d.mul(r2).mul(u.uSpeedNorm.mul(0.00045).add(0.00072));
      rgb.assign(vec3(tap(p.add(edge)).r, rgb.g, tap(p.sub(edge)).b));
      const mask = smoothstep(0.29, 0.74, r2.sqrt()).mul(u.uSpeedNorm);
      If(mask.greaterThan(0.002), () => {
        const step = d.mul(mask).mul(0.0115);
        const trail = t => tap(p.sub(step.mul(t)));
        rgb.assign(rgb.mul(0.34).add(trail(0.45).mul(0.24)).add(trail(0.9).mul(0.18))
          .add(trail(1.4).mul(0.14)).add(trail(1.95).mul(0.10)));
      });
    });
    If(u.uQuality.greaterThan(0.5), () => contactShade(rgb, p, depth, u));
    If(u.uBloomOn.greaterThan(0), () => {
      const bloom = glow.sample(p).level(0);
      rgb.addAssign(bloom.rgb.mul(bloom.a));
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
    const grain = screenCoordinate.add(u.uTime.fract().mul(37)).dot(vec2(12.9898, 78.233))
      .sin().mul(43758.5453).fract().sub(0.5).mul(0.0042);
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
  const uniforms = {
    uBloomOn: uniform(1), uFast: uniform(0, 'float'), uSpeedNorm: uniform(0),
    uQuality: uniform(0, 'float'), uSceneSize: uniform(new Vector2()),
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
      if (uniforms.uQuality.value) {
        uniforms.uSceneSize.value.set(target.width, target.height);
        uniforms.uClip.value.set(camera.near, camera.far);
        uniforms.uFocalPixels.value = target.height * camera.projectionMatrix.elements[5] * 0.5;
      }
      post.render();
    },
    dispose() { target.dispose(); bloom.dispose(); },
  };
  return { composer, gradePass: { uniforms }, bloomPass };
}
