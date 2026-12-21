// Short driver names floating over rival cars (both AI and online players), so you can tell who is in front.
// They fade out with distance and can be toggled on or off with the Driver Names key (default J).
import * as THREE from 'three';

const FULL = 65; // m: up to here a name is fully visible
const GONE = 165; // m: from here on it is not drawn
const SIZE = 0.029; // base fraction of viewport height (compact broadcast tag)

function drawTag(text, color) {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 56;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(7, 10, 16, 0.80)';
  g.beginPath();
  g.roundRect(2, 2, 156, 52, 4);
  g.fill();
  g.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = color;
  g.fillRect(2, 2, 10, 52);
  g.fillStyle = '#f8fafc';
  g.font = '800 32px "Avenir Next", "Segoe UI", Roboto, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 86, 29);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class NameTags {
  constructor(scene) {
    this.scene = scene;
    this.on = true;
    this._tags = new Map(); // car -> { sprite, key }
  }

  _tagFor(car) {
    const key = `${car.code}|${car.dotColor}`;
    let tag = this._tags.get(car);
    if (tag?.key === key) return tag.sprite;
    if (!tag) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false, sizeAttenuation: false }));
      sprite.scale.set(SIZE * (160 / 56), SIZE, 1);
      sprite.center.set(0.5, 0);
      sprite.renderOrder = 20;
      this.scene.add(sprite);
      tag = { sprite };
      this._tags.set(car, tag);
    }
    tag.key = key;
    tag.sprite.material.map?.dispose();
    tag.sprite.material.map = drawTag(String(car.code || 'DRV').slice(0, 3), car.dotColor || '#ffffff');
    tag.sprite.material.needsUpdate = true;
    return tag.sprite;
  }

  update(cars, camera, show) {
    for (const { sprite } of this._tags.values()) sprite.visible = false;
    if (!show || !this.on) return;
    for (const c of cars) {
      if (c.hidden || c.model?.root?.visible === false) continue;
      const d = Math.hypot(c.worldX - camera.position.x, c.worldZ - camera.position.z);
      if (d > GONE) continue;
      const sprite = this._tagFor(c);
      const shrink = 1 - 0.18 * Math.max(0, Math.min(1, (d - 18) / (GONE - 18)));
      const h = SIZE * shrink;
      sprite.scale.set(h * (160 / 56), h, 1);
      sprite.material.opacity = Math.min(1, (GONE - d) / (GONE - FULL));
      sprite.position.set(c.worldX, (c.worldY ?? 0) + 1.16, c.worldZ);
      sprite.visible = true;
    }
  }
}
