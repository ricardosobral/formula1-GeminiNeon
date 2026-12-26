import { If, mix, perspectiveDepthToViewZ, smoothstep, textureLoad, vec2, vec3 } from 'three/tsl';

// Companion to wetBounce. QuadMesh UVs here have their origin at the top.
// Uses progressive ray-march with midpoint refinement and grazing-angle Fresnel boost.
export function wetBounce(rgb, p, depth, tap, u) {
  If(u.uRain.greaterThan(0), () => {
    const scale = u.uSceneSize.mul(vec2(1, -1)).div(u.uFocalPixels);
    const ray = vec3(p.sub(0.5).mul(scale), -1).toVar();
    const readZ = at => perspectiveDepthToViewZ(
      textureLoad(depth, at.mul(u.uSceneSize).clamp(vec2(0), u.uSceneSize.sub(1)).floor()),
      u.uClip.x,
      u.uClip.y,
    ).negate();
    const z = readZ(p).toVar();
    const plane = u.uRoadPlane;
    const error = ray.dot(plane.xyz).mul(z).add(plane.w).abs();
    If(z.greaterThan(1.8).and(z.lessThan(62)).and(error.lessThan(0.26)), () => {
      const rayDir = ray.normalize();
      const ndv = rayDir.dot(plane.xyz).abs().clamp();
      const fresnel = ndv.oneMinus().pow3().mul(0.72).add(0.28);
      const bounce = ray.sub(plane.xyz.mul(ray.dot(plane.xyz).mul(2))).toVar();
      const weight = smoothstep(0.05, 0.26, error).oneMinus().mul(smoothstep(28, 62, z).oneMinus());
      const strength = u.uRain.mul(weight).mul(fresnel).mul(0.42).toVar();
      let prevStep = 0;
      for (let i = 0; i < 8; i++) {
        const step = 0.14 * 1.62 ** i;
        const q = ray.add(bounce.mul(step));
        const at = q.xy.div(scale.mul(q.z.negate())).add(0.5);
        const bound = at.sub(0.5).abs();
        If(strength.greaterThan(0).and(bound.x.max(bound.y).lessThan(0.498)), () => {
          const dz = q.z.negate().mul(z).sub(readZ(at));
          If(dz.greaterThan(0).and(dz.lessThan(z.mul(step * 0.65))), () => {
            // One midpoint refinement step reduces banding on rival cars and gantries.
            const midStep = (prevStep + step) * 0.5;
            const qMid = ray.add(bounce.mul(midStep));
            const atMid = qMid.xy.div(scale.mul(qMid.z.negate())).add(0.5);
            const dzMid = qMid.z.negate().mul(z).sub(readZ(atMid));
            const useMid = dzMid.greaterThan(0).and(dzMid.lessThan(z.mul(midStep * 0.72)));
            const hitUV = useMid.select(atMid, at);
            const blur = hitUV.sub(p).mul(0.016);
            const hit = tap(hitUV).mul(0.5).add(tap(hitUV.add(blur)).add(tap(hitUV.sub(blur))).mul(0.25));
            const confidence = smoothstep(0.32, 0.65, dz.div(z.mul(step))).oneMinus();
            rgb.assign(mix(rgb, hit.min(3.0), strength.mul(confidence)));
            strength.assign(0);
          });
        });
        prevStep = step;
      }
    });
  });
}
