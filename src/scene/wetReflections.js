import { Vector3, Quaternion } from 'three';
import { shelter } from '../track/rain.js';
const up = new Vector3(), inverse = new Quaternion(), sample = {};

// Camera-space local road plane. A height test prevents the reflection from
// leaking onto the car; fade back to the environment on crests and bank changes.
export function wetPlane(game, u) {
  u.uRain.value = 0;
  if (!game._rainAmount || game.graphics.detail < 2 || !game.started || game.customCamera || game.camIndex === 5) return;
  const p = game.physics, cam = game.camera;
  const road = game.track.sampleAtS(p.trackS, sample);
  up.set(road.ux,road.uy,road.uz).normalize();
  const h = (cam.position.x-road.x)*up.x + (cam.position.y-road.y)*up.y + (cam.position.z-road.z)*up.z;
  if (h < 0.24 || h > 5) return;
  up.applyQuaternion(inverse.copy(cam.quaternion).invert());
  u.uRoadPlane.value.set(up.x,up.y,up.z,h);
  u.uRain.value = game._rainAmount*(1-shelter(p.trackS,game.trackId));
}

// Five short screen-space probes, only for nearby road pixels. Always use
// the original HDR surface as fallback; no stale offscreen or previous frames.
export const wetShader = /* glsl */ `
  uniform vec4 uRoadPlane;
  uniform float uRain;
  float wetZ(vec2 uv) {
    float d = textureLod(tSceneDepth,uv,0.0).r;
    return uDepthCamera.x*uDepthCamera.y / (uDepthCamera.y - d*(uDepthCamera.y-uDepthCamera.x));
  }
  vec3 wetBounce(vec3 base, vec2 uv) {
    vec2 scale = vec2(textureSize(tDiffuse,0))/uDepthCamera.z;
    vec3 ray = vec3((uv-0.5)*scale,-1.0);
    float z = wetZ(uv);
    float error = abs(dot(ray,uRoadPlane.xyz)*z + uRoadPlane.w);
    if (z<2.0 || z>46.0 || error>0.24) return base;
    vec3 bounce = reflect(ray,uRoadPlane.xyz);
    float weight = (1.0-smoothstep(0.05,0.24,error))*(1.0-smoothstep(24.0,46.0,z));
    float stepZ = 0.24;
    for(int i=0; i<5; ++i) {
      vec3 q = ray + bounce*stepZ;
      vec2 at = 0.5 + q.xy/(-q.z*scale);
      if (any(greaterThan(abs(at-0.5),vec2(0.499)))) break;
      float dz = -q.z*z - wetZ(at);
      if(dz>0.0 && dz < stepZ*z*0.68) {
        // Blur along the reflection, not across the road. Blend the coarse
        // ray steps out at the hit boundary instead of cutting a sharp stripe.
        vec2 blur = (at-uv)*0.022;
        vec3 hit = textureLod(tDiffuse,at,0.0).rgb*0.5
                 + (textureLod(tDiffuse,at+blur,0.0).rgb + textureLod(tDiffuse,at-blur,0.0).rgb)*0.25;
        float confidence = 1.0-smoothstep(0.35,0.68,dz/(stepZ*z));
        return mix(base,min(hit,vec3(2.5)),0.25*uRain*weight*confidence);
      }
      stepZ *= 1.92;
    }
    return base;
  }
`;
