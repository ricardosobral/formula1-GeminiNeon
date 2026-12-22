/**
 * Blank-canvas 3D studio preview for the Garage's Livery and Helmet tabs, plus accessible horizontal carousel wiring.
 *
 * Uses the game's existing WebGLRenderer and F1CarModel directly (zero extra WebGL contexts, zero duplicate models,
 * zero track/sky/AI/bloom draw calls while open): temporarily moves the car (or isolated helmet) into a tiny dark
 * studio scene, renders a tight sub-rect, and blits it onto the active tab's 2D canvas in the same animation frame.
 */
import * as THREE from 'three';

const STUDIO_BG = 0x0b0f17;
const CLEAR_BG = 0x070a0f;

const PRESETS = {
  livery: {
    hero:  { yaw: 0.72,            pitch: 0.20, dist: 6.3, fov: 26, target: [0, 0.44, 0.14], spin: true },
    side:  { yaw: Math.PI * 0.5,   pitch: 0.05, dist: 7.4, fov: 24, target: [0, 0.44, 0.14], spin: false },
    front: { yaw: 0,               pitch: 0.13, dist: 5.9, fov: 24, target: [0, 0.44, 0.32], spin: false },
    rear:  { yaw: Math.PI,         pitch: 0.17, dist: 5.9, fov: 24, target: [0, 0.48, -0.32], spin: false },
    top:   { yaw: Math.PI * 0.5,   pitch: 1.36, dist: 7.2, fov: 28, target: [0, 0.35, 0.14], spin: false },
  },
  helmet: {
    hero:  { yaw: 0.58,            pitch: 0.14, dist: 0.84, fov: 28, target: [0, -0.015, 0], spin: true },
    front: { yaw: 0,               pitch: 0.05, dist: 0.80, fov: 28, target: [0, -0.015, 0], spin: false },
    side:  { yaw: Math.PI * 0.5,   pitch: 0.05, dist: 0.86, fov: 28, target: [0, -0.015, 0], spin: false },
    rear:  { yaw: Math.PI,         pitch: 0.12, dist: 0.86, fov: 28, target: [0, -0.015, 0], spin: false },
    top:   { yaw: 0,               pitch: 1.24, dist: 0.84, fov: 28, target: [0, -0.01, 0], spin: false },
  },
};

function makeShadowDiscTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Build a crisp one-shot PMREM studio softbox environment so clearcoat paint shows real F1 launch-shoot reflections (0 extra draw calls). */
function buildStudioEnv(renderer, Generator) {
  try {
    const pmrem = new Generator(renderer);
    if (!renderer.isWebGPURenderer) pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x0c111b);

    const addPanel = (color, intensity, w, h, pos, rot = [0, 0, 0]) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide })
      );
      m.position.set(...pos);
      m.rotation.set(...rot);
      envScene.add(m);
    };
    // Overhead primary automotive softbox strips
    addPanel(0xffffff, 3.6, 2.2, 16, [0, 7.5, 0], [Math.PI * 0.5, 0, 0]);
    addPanel(0xeef6ff, 2.8, 1.4, 15, [-4.2, 6.4, 0], [Math.PI * 0.5, 0.35, 0]);
    addPanel(0xfff5e8, 2.6, 1.4, 15, [4.2, 6.4, 0], [Math.PI * 0.5, -0.35, 0]);
    // Low horizon rim strips (sculpt sidepod & nose contours)
    addPanel(0xc8e0ff, 1.8, 16, 0.9, [0, 1.8, -8.5], [0, 0, 0]);
    addPanel(0xffffff, 1.5, 16, 0.7, [0, 2.2, 8.5], [0, Math.PI, 0]);
    addPanel(0xdbeafe, 1.2, 14, 0.65, [-8.5, 2.0, 0], [0, Math.PI * 0.5, 0]);
    addPanel(0xfef3c7, 1.0, 14, 0.65, [8.5, 2.0, 0], [0, -Math.PI * 0.5, 0]);
    // Dark studio floor card for crisp lower-flank contrast
    addPanel(0x07090e, 0.4, 24, 24, [0, -2.5, 0], [-Math.PI * 0.5, 0, 0]);

    const rt = pmrem.fromScene(envScene, 0.035);
    envScene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    pmrem.dispose();
    return rt.texture;
  } catch {
    return null;
  }
}

export class GarageStudioPreview {
  constructor(renderer, mainScene, carModel, Generator = THREE.PMREMGenerator) {
    this._Generator = Generator;
    this.renderer = renderer;
    this.mainScene = mainScene;
    this.carModel = carModel;
    this.mode = null; // null | 'livery' | 'helmet'
    this._savedCar = null;
    this._savedHelmet = null;
    this._scene = null;
    this._studioEnv = null;
    this._cam = new THREE.PerspectiveCamera(26, 16 / 9, 0.05, 50);
    this._canvases = {};
    this._view = { livery: 'hero', helmet: 'hero' };
    this._orbit = {
      yaw: 0.72, pitch: 0.20, dist: 6.3, fov: 26, target: new THREE.Vector3(0, 0.44, 0.14),
      tYaw: 0.72, tPitch: 0.20, tDist: 6.3, tFov: 26, tTarget: new THREE.Vector3(0, 0.44, 0.14),
      spin: true,
    };
    this._dragging = false;
    this._dragX = 0;
    this._dragY = 0;
    this._idleAfterDrag = 0;
    this._reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    this._clearCol = new THREE.Color(CLEAR_BG);
    this._prevClearCol = new THREE.Color();
    this._prevViewport = new THREE.Vector4();
    this._prevScissor = new THREE.Vector4();
    this._size = new THREE.Vector2();
  }

  /** Wire a preview <canvas> and its angle-preset buttons for 'livery' or 'helmet'. */
  attachCanvas(mode, canvas, viewRow = null) {
    if (!canvas) return;
    this._canvases[mode] = { canvas, ctx: canvas.getContext('2d'), viewRow };

    canvas.addEventListener('pointerdown', (e) => {
      if (this.mode !== mode) return;
      this._dragging = true;
      this._dragX = e.clientX;
      this._dragY = e.clientY;
      this._orbit.spin = false;
      this._idleAfterDrag = 5.0;
      canvas.classList.add('is-dragging');
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this._dragging || this.mode !== mode) return;
      const dx = e.clientX - this._dragX;
      const dy = e.clientY - this._dragY;
      this._dragX = e.clientX;
      this._dragY = e.clientY;
      this._orbit.tYaw -= dx * 0.0085;
      this._orbit.yaw = this._orbit.tYaw;
      this._orbit.tPitch = Math.max(0.02, Math.min(1.42, this._orbit.tPitch + dy * 0.006));
      this._orbit.pitch = this._orbit.tPitch;
      this._idleAfterDrag = 5.0;
    });
    const endDrag = (e) => {
      if (!this._dragging) return;
      this._dragging = false;
      canvas.classList.remove('is-dragging');
      if (e.pointerId != null) {
        try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      }
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    if (viewRow) {
      viewRow.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-view]');
        if (!btn) return;
        this.setView(mode, btn.dataset.view);
      });
    }
  }

  _ensureScene() {
    if (this._scene) return;
    const s = new THREE.Scene();
    s.background = new THREE.Color(STUDIO_BG);

    // Clean 3-point automotive studio lighting: bright highlights without washing out dark liveries
    s.add(new THREE.HemisphereLight(0xdbeafe, 0x0b1020, 0.95));
    const key = new THREE.DirectionalLight(0xffffff, 2.25);
    key.position.set(5, 9, 6);
    s.add(key);
    const fill = new THREE.DirectionalLight(0x93c5fd, 1.10);
    fill.position.set(-7, 5, -4);
    s.add(fill);
    const rim = new THREE.DirectionalLight(0xe0f2fe, 1.25);
    rim.position.set(0, 5, -8);
    s.add(rim);

    // Grounded soft contact shadow under the car or isolated helmet (1 draw call, no shadow-map pass)
    const disc = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: makeShadowDiscTex(), transparent: true, depthWrite: false })
    );
    disc.rotation.x = -Math.PI * 0.5;
    s.add(disc);
    this._shadowDisc = disc;
    this._scene = s;
  }

  isActive() {
    return this.mode === 'livery' || this.mode === 'helmet';
  }

  setView(mode, presetName, snap = false) {
    const bank = PRESETS[mode];
    if (!bank || !bank[presetName]) return;
    this._view[mode] = presetName;
    const row = this._canvases[mode]?.viewRow;
    if (row) {
      row.querySelectorAll('button[data-view]').forEach((b) => {
        const on = b.dataset.view === presetName;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      });
    }
    if (this.mode !== mode) return;
    const p = bank[presetName];
    const o = this._orbit;
    o.tYaw = p.yaw;
    o.tPitch = p.pitch;
    o.tDist = p.dist;
    o.tFov = p.fov;
    o.tTarget.set(p.target[0], p.target[1], p.target[2]);
    o.spin = Boolean(p.spin);
    this._idleAfterDrag = 0;
    if (snap) {
      o.yaw = o.tYaw;
      o.pitch = o.tPitch;
      o.dist = o.tDist;
      o.fov = o.tFov;
      o.target.copy(o.tTarget);
    }
  }

  activate(mode) {
    if (mode !== 'livery' && mode !== 'helmet') {
      this.deactivate();
      return;
    }
    if (this.mode === mode) return;
    this._ensureScene();
    this._restoreSubject();

    this.mode = mode;
    if (!this._studioEnv) this._studioEnv = buildStudioEnv(this.renderer, this._Generator);
    this._scene.environment = this._studioEnv || this.mainScene.environment;
    this._scene.environmentIntensity = mode === 'helmet' ? 1.15 : 1.02;

    const cm = this.carModel;
    if (mode === 'livery') {
      this._savedCar = {
        parent: cm.root.parent,
        pos: cm.root.position.clone(),
        rot: cm.root.rotation.clone(),
        visible: cm.root.visible,
        chY: cm.chassis.position.y,
        chRx: cm.chassis.rotation.x,
        chRz: cm.chassis.rotation.z,
        blurOp: cm.sidewallBlurMat ? cm.sidewallBlurMat.opacity : null,
        wallOp: cm.sidewallMat ? cm.sidewallMat.opacity : null,
        steers: cm.wheelNodes.map((n) => n.steerPivot.rotation.y),
        cambers: cm.wheelNodes.map((n) => n.steerPivot.rotation.z),
        spins: cm.wheelNodes.map((n) => n.spinPivot.rotation.x),
      };
      this._scene.add(cm.root);
      cm.root.visible = true;
      cm.root.position.set(0, 0, 0);
      cm.root.rotation.set(0, 0, 0);
      cm.chassis.position.y = 0.030;
      cm.chassis.rotation.set(0.0085, 0, 0);
      if (cm.sidewallBlurMat) cm.sidewallBlurMat.opacity = 0;
      if (cm.sidewallMat) cm.sidewallMat.opacity = 1;
      for (let i = 0; i < cm.wheelNodes.length; i++) {
        cm.steerWheel(i, 0);
        cm.wheelNodes[i].steerPivot.rotation.z = cm.wheelNodes[i].sideSign * cm.wheelNodes[i].baseCamber;
      }
      if (cm.placeWheels) cm.placeWheels(null);
      this._shadowDisc.position.set(0, 0.002, 0.06);
      this._shadowDisc.scale.set(3.2, 6.2, 1);
    } else if (mode === 'helmet' && cm.helmetGrp) {
      const h = cm.helmetGrp;
      this._savedHelmet = {
        parent: h.parent,
        pos: h.position.clone(),
        rot: h.rotation.clone(),
        scale: h.scale.clone(),
        visible: h.visible,
      };
      this._scene.add(h);
      h.visible = true;
      h.position.set(0, 0, 0);
      h.rotation.set(0, 0, 0);
      h.scale.setScalar(1);
      this._shadowDisc.position.set(0, -0.175, 0);
      this._shadowDisc.scale.set(0.46, 0.46, 1);
    }

    this.setView(mode, this._view[mode] || 'hero', true);
  }

  _restoreSubject() {
    const cm = this.carModel;
    if (this._savedCar) {
      const s = this._savedCar;
      (s.parent || this.mainScene).add(cm.root);
      cm.root.position.copy(s.pos);
      cm.root.rotation.copy(s.rot);
      cm.root.visible = s.visible;
      cm.chassis.position.y = s.chY;
      cm.chassis.rotation.x = s.chRx;
      cm.chassis.rotation.z = s.chRz;
      if (cm.sidewallBlurMat && s.blurOp !== null) cm.sidewallBlurMat.opacity = s.blurOp;
      if (cm.sidewallMat && s.wallOp !== null) cm.sidewallMat.opacity = s.wallOp;
      for (let i = 0; i < cm.wheelNodes.length; i++) {
        cm.wheelNodes[i].steerPivot.rotation.y = s.steers[i];
        cm.wheelNodes[i].steerPivot.rotation.z = s.cambers[i];
        cm.wheelNodes[i].spinPivot.rotation.x = s.spins[i];
      }
      this._savedCar = null;
    }
    if (this._savedHelmet && cm.helmetGrp) {
      const s = this._savedHelmet;
      const h = cm.helmetGrp;
      (s.parent || cm.chassis).add(h);
      h.position.copy(s.pos);
      h.rotation.copy(s.rot);
      h.scale.copy(s.scale);
      h.visible = s.visible;
      this._savedHelmet = null;
    }
  }

  deactivate() {
    if (!this.mode) return;
    this._restoreSubject();
    this.mode = null;
    this._dragging = false;
  }

  render(dt) {
    if (!this.mode) return;
    const entry = this._canvases[this.mode];
    if (!entry) return;
    const { canvas, ctx } = entry;
    const cssW = Math.round(canvas.clientWidth);
    const cssH = Math.round(canvas.clientHeight);
    if (cssW < 16 || cssH < 16) return;

    const r = this.renderer;
    const glW = r.domElement.width;
    const glH = r.domElement.height;
    if (glW < 16 || glH < 16) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.min(1, glW / Math.max(1, cssW * dpr), glH / Math.max(1, cssH * dpr));
    const pw = Math.max(64, Math.round(cssW * dpr * scale));
    const ph = Math.max(64, Math.round(cssH * dpr * scale));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }

    // Smooth camera orbit + gentle idle turntable when reduced motion is not requested
    const o = this._orbit;
    const reduced = Boolean(this._reducedMotion?.matches);
    if (!this._dragging && !reduced) {
      if (this._idleAfterDrag > 0) {
        this._idleAfterDrag -= dt;
      } else if (o.spin) {
        o.tYaw += (this.mode === 'helmet' ? 0.34 : 0.22) * dt;
      }
    }
    const alpha = reduced ? 1 : 1 - Math.exp(-8.5 * Math.min(dt, 0.05));
    o.yaw += (o.tYaw - o.yaw) * alpha;
    o.pitch += (o.tPitch - o.pitch) * alpha;
    o.dist += (o.tDist - o.dist) * alpha;
    o.fov += (o.tFov - o.fov) * alpha;
    o.target.lerp(o.tTarget, alpha);

    const cam = this._cam;
    if (Math.abs(cam.aspect - pw / ph) > 1e-3 || Math.abs(cam.fov - o.fov) > 1e-3) {
      cam.aspect = pw / ph;
      cam.fov = o.fov;
      cam.updateProjectionMatrix();
    }
    const cp = Math.cos(o.pitch);
    const sp = Math.abs(Math.sin(o.pitch));
    const cy = Math.abs(Math.cos(o.yaw));
    const sy = Math.abs(Math.sin(o.yaw));
    const tanV = Math.tan(THREE.MathUtils.degToRad(o.fov * 0.5));
    const tanH = tanV * Math.max(0.25, cam.aspect);
    // Keep the whole car (or helmet) inside narrow/square showroom canvases; use a steady radius while spinning so it does not zoom in/out.
    const [hx, hy, hz, spinR, pad] = this.mode === 'helmet'
      ? [0.16, 0.17, 0.20, 0.21, 1.25]
      : [1.34, 0.70, 3.00, 3.05, 1.16];
    const projX = o.spin ? spinR : (hx * cy + hz * sy);
    const projY = (hx * sy + hz * cy) * sp + hy * Math.abs(cp);
    const fitDist = pad * Math.max(projX / tanH, projY / tanV);
    const dist = Math.max(o.dist, fitDist);
    cam.position.set(
      o.target.x + Math.sin(o.yaw) * cp * dist,
      o.target.y + Math.sin(o.pitch) * dist,
      o.target.z + Math.cos(o.yaw) * cp * dist
    );
    cam.lookAt(o.target);

    // Fallback to main scene environment only if the dedicated studio softbox env could not be built
    if (!this._studioEnv && this._scene.environment !== this.mainScene.environment) {
      this._scene.environment = this.mainScene.environment;
    }

    // Clear main WebGL canvas to blank dark studio color (no track rendered behind Garage!), then render only the studio rect
    const prevAutoClear = r.autoClear;
    const prevScissorTest = r.getScissorTest();
    r.getClearColor(this._prevClearCol);
    const prevClearAlpha = r.getClearAlpha();
    r.getViewport(this._prevViewport);
    r.getScissor(this._prevScissor);
    r.getSize(this._size);
    const pr = r.getPixelRatio();

    r.setRenderTarget(null);
    r.setScissorTest(false);
    r.setViewport(0, 0, this._size.x, this._size.y);
    r.setClearColor(this._clearCol, 1);
    r.clear(true, true, false);

    // Viewport in CSS units (Three.js multiplies by pixelRatio internally)
    const vw = pw / pr;
    const vh = ph / pr;
    r.setScissorTest(true);
    r.setScissor(0, 0, vw, vh);
    r.setViewport(0, 0, vw, vh);
    r.autoClear = true;
    r.render(this._scene, cam);

    // Blit the studio sub-rect into the active 2D preview canvas in the same rAF callback
    ctx.drawImage(r.domElement, 0, r.isWebGPURenderer ? 0 : glH - ph, pw, ph, 0, 0, pw, ph);

    // Clear the small rendered sub-rect back to blank so nothing peeks beneath the Garage shell
    r.setClearColor(this._clearCol, 1);
    r.clear(true, false, false);

    // Restore renderer state cleanly
    r.autoClear = prevAutoClear;
    r.setScissorTest(prevScissorTest);
    r.setScissor(this._prevScissor);
    r.setViewport(this._prevViewport);
    r.setClearColor(this._prevClearCol, prevClearAlpha);
  }
}

/**
 * Wires an accessible horizontal scroll-snap carousel with looping Prev/Next controls,
 * polite live-region announcements, reduced-motion-safe smooth scrolling, and instant selection.
 */
export function bindGarageCarousel({ track, prevBtns = [], nextBtns = [], statusEl = null, onSelect }) {
  if (!track) return { syncToValue: () => {}, step: () => {} };
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const visibleItems = () => Array.from(track.querySelectorAll('.pill:not(.hidden)'));

  const centerItem = (el, instant = false) => {
    if (!el) return;
    const left = el.offsetLeft - (track.clientWidth - el.offsetWidth) * 0.5;
    const clamped = Math.max(0, Math.min(track.scrollWidth - track.clientWidth, left));
    track.scrollTo({ left: clamped, behavior: instant || reduced?.matches ? 'auto' : 'smooth' });
  };

  const announce = (el) => {
    if (!statusEl || !el) return;
    const items = visibleItems();
    const idx = items.indexOf(el);
    if (idx < 0) return;
    const name = el.dataset.name || el.querySelector('strong')?.textContent || el.textContent.trim();
    statusEl.textContent = `${name}, ${idx + 1} of ${items.length}`;
  };

  const step = (dir) => {
    const items = visibleItems();
    if (!items.length) return;
    const curIdx = Math.max(0, items.findIndex((b) => b.classList.contains('active')));
    const nextIdx = (curIdx + dir + items.length) % items.length;
    const target = items[nextIdx];
    if (!target) return;
    onSelect(target.dataset.val);
    centerItem(target, false);
    announce(target);
  };

  for (const btn of prevBtns) btn?.addEventListener('click', () => step(-1));
  for (const btn of nextBtns) btn?.addEventListener('click', () => step(1));

  // Clicking a card in the track centers it and announces selection
  track.addEventListener('click', (e) => {
    const btn = e.target.closest('.pill:not(.hidden)');
    if (!btn || !track.contains(btn)) return;
    centerItem(btn, false);
    announce(btn);
  });

  // Left/Right arrow keys when focus is inside the carousel track step cleanly between items
  track.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(-1);
      track.querySelector('.pill.active')?.focus({ preventScroll: true });
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(1);
      track.querySelector('.pill.active')?.focus({ preventScroll: true });
    }
  });

  return {
    step,
    syncToValue(val, instant = false) {
      const items = visibleItems();
      items.forEach((b, i) => {
        const active = b.dataset.val === val;
        b.setAttribute('aria-current', active ? 'true' : 'false');
        b.setAttribute('aria-label', `${b.dataset.name || b.querySelector('strong')?.textContent || b.textContent.trim()}, ${i + 1} of ${items.length}`);
      });
      const activeEl = items.find((b) => b.dataset.val === val);
      if (activeEl && track.clientWidth > 0) centerItem(activeEl, instant);
    },
  };
}
