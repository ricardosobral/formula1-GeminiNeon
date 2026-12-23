import { If, mix, perspectiveDepthToViewZ, smoothstep, textureLoad, vec2, vec3 } from 'three/tsl';

// Companion to wetBounce. QuadMesh UVs here have their origin at the top.
export function wetBounce(rgb, p, depth, tap, u) {
  If(u.uRain.greaterThan(0), () => {
    const scale = u.uSceneSize.mul(vec2(1,-1)).div(u.uFocalPixels);
    const ray = vec3(p.sub(0.5).mul(scale),-1).toVar();
    const readZ = at => perspectiveDepthToViewZ(textureLoad(depth,at.mul(u.uSceneSize).floor()),u.uClip.x,u.uClip.y).negate();
    const z = readZ(p).toVar();
    const plane = u.uRoadPlane;
    const error = ray.dot(plane.xyz).mul(z).add(plane.w).abs();
    If(z.greaterThan(2).and(z.lessThan(46)).and(error.lessThan(0.24)), () => {
      const bounce = ray.sub(plane.xyz.mul(ray.dot(plane.xyz).mul(2))).toVar();
      const weight = smoothstep(0.05,0.24,error).oneMinus().mul(smoothstep(24,46,z).oneMinus());
      const strength = u.uRain.mul(weight).mul(0.25).toVar();
      for (let i=0; i<5; i++) {
        const step = 0.24 * 1.92 ** i;
        const q = ray.add(bounce.mul(step));
        const at = q.xy.div(scale.mul(q.z.negate())).add(0.5);
        const bound = at.sub(0.5).abs();
        If(strength.greaterThan(0).and(bound.x.max(bound.y).lessThan(0.499)), () => {
          const dz = q.z.negate().mul(z).sub(readZ(at));
          If(dz.greaterThan(0).and(dz.lessThan(z.mul(step*0.68))), () => {
            const blur = at.sub(p).mul(0.022);
            const hit = tap(at).mul(0.5).add(tap(at.add(blur)).add(tap(at.sub(blur))).mul(0.25));
            const confidence = smoothstep(0.35,0.68,dz.div(z.mul(step))).oneMinus();
            rgb.assign(mix(rgb,hit.min(2.5),strength.mul(confidence)));
            strength.assign(0);
          });
        });
      }
    });
  });
}
