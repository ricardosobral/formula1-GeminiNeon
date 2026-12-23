import { DepthTexture, Vector3 } from 'three';

// The grade is the terminal pass, and bloom never swaps buffers. Keep just one
// scene depth attachment. Allocate it lazily for Quality / Ultra on WebGL2.
export function setupSceneDepth(composer, grade, camera) {
  grade.needsSwap = false;
  const u = grade.uniforms;
  u.tSceneDepth = {value:null};
  u.uDepthCamera = {value:new Vector3()};
  const render = grade.render;
  grade.render = function(renderer, write, read, ...rest) {
    u.tSceneDepth.value = read.depthTexture;
    u.uDepthCamera.value.set(camera.near, camera.far, read.height * camera.projectionMatrix.elements[5] * 0.5);
    render.call(this, renderer, write, read, ...rest);
  };
}

export function enableSceneDepth(composer) {
  const rt = composer.readBuffer;
  if (rt.depthTexture) return;
  rt.dispose();
  rt.depthTexture = new DepthTexture(rt.width,rt.height);
}

// Paired depth curvature rejects flat road even at grazing angles. Discard
// silhouettes instead of projecting black outlines from wings onto the sky.
export const contactShader = /* glsl */ `
  uniform sampler2D tSceneDepth;
  uniform vec3 uDepthCamera;
  float sampleDepth(ivec2 p, ivec2 size) {
    return texelFetch(tSceneDepth, clamp(p,ivec2(0),size-1),0).r;
  }
  float contactPair(ivec2 p, ivec2 size, ivec2 d, float centre, float scale) {
    vec2 dz = (centre - vec2(sampleDepth(p+d,size),sampleDepth(p-d,size))) * scale;
    return smoothstep(0.09,0.78,dz.x+dz.y) * (1.0-smoothstep(1.25,3.0,max(abs(dz.x),abs(dz.y))));
  }
  float contactLight(vec2 coord) {
    ivec2 size = textureSize(tSceneDepth,0);
    ivec2 p = ivec2(coord * vec2(size));
    float depth = sampleDepth(p,size);
    float n = uDepthCamera.x, f = uDepthCamera.y;
    float z = n*f / (f - depth*(f-n));
    if (z >= 32.0) return 1.0;
    float radius = min(0.085,z*0.014);
    float span = clamp(radius*uDepthCamera.z/z,1.0,12.0);
    float scale = z*z/(n*radius);
    ivec2 d = ivec2(round(vec2(0.866,0.5)*span));
    float occ = contactPair(p,size,ivec2(0,int(round(span))),depth,scale)
              + contactPair(p,size,d,depth,scale) + contactPair(p,size,ivec2(d.x,-d.y),depth,scale);
    return 1.0 - 0.032 * occ * (1.0-smoothstep(14.0,32.0,z));
  }
`;
