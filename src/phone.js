// Phones and tablets get a lighter version of the picture. Safari on an iPhone closes a page that uses too much memory,
// and at full size this game asks for about 800 MB of pictures alone. On a screen that small the difference is invisible.
import * as THREE from 'three';

const ua = navigator.userAgent;
const forced = new URLSearchParams(window.location.search).get('phone'); // ?phone=1 / ?phone=0 to try either version anywhere

export const IS_PHONE = forced !== null
  ? forced === '1'
  : /iPhone|iPod|iPad|Android/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); // newer iPads call themselves a Mac

const MAX_SIDE = 1024; // no picture on the graphics chip is larger than this
const done = new WeakSet();

/** Halve every large painted picture used under root and give back the memory of the full-size one. */
export function slimTextures(root) {
  if (!IS_PHONE || !root) return;
  const slim = (tex) => {
    const src = tex.source, big = src?.data;
    if (!big || done.has(src)) return;
    done.add(src);
    if (!(big instanceof HTMLCanvasElement) || Math.max(big.width, big.height) < MAX_SIDE) return;
    const small = document.createElement('canvas');
    small.width = Math.max(1, big.width >> 1);
    small.height = Math.max(1, big.height >> 1);
    const ctx = small.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(big, 0, 0, small.width, small.height);
    tex.dispose(); // a different size needs a new texture on the graphics chip
    src.data = small;
    tex.needsUpdate = true;
    big.width = big.height = 0;
  };
  root.traverse((o) => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      for (const v of Object.values(m)) if (v && v.isTexture) slim(v);
      if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u?.value?.isTexture) slim(u.value);
    }
  });
}

/** Lighter renderer settings for phones. */
export function tunePhoneRenderer(renderer) {
  if (!IS_PHONE) return;
  if (renderer.capabilities) renderer.capabilities.maxTextureSize = Math.min(renderer.capabilities.maxTextureSize, MAX_SIDE); // larger pictures are scaled down on upload
  renderer.shadowMap.type = THREE.PCFShadowMap;
}

/** Say what went wrong instead of leaving a black or frozen screen. */
export function showProblem(text) {
  if (document.getElementById('phone-problem')) return;
  const box = document.createElement('div');
  box.id = 'phone-problem';
  box.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:9999;padding:14px;border-radius:8px;background:#2a0b10;border:1px solid #ff5566;color:#fff;font:14px/1.4 -apple-system,sans-serif';
  const msg = document.createElement('div');
  msg.textContent = `The game ran into a problem: ${text}`;
  const btn = document.createElement('button');
  btn.textContent = 'Reload';
  btn.style.cssText = 'margin-top:10px;padding:8px 18px;border-radius:6px;border:0;background:#fff;color:#000;font:inherit;font-weight:700';
  btn.onclick = () => window.location.reload();
  box.append(msg, btn);
  document.body.appendChild(box);
}
