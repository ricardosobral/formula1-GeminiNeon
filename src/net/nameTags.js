// Short driver names floating over rival cars (both AI and online players), so you can tell who is in front.
// They fade out with distance and can be toggled on or off with the Driver Names key (default J).
import * as THREE from 'three';

const FULL = 70; // m: up to here a name is fully visible
const GONE = 170; // m: from here on it is not drawn
const SIZE = 0.052; // of the height of the picture, whatever the distance

function drawTag(text, color) {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 72;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(8, 11, 17, 0.78)';
  g.beginPath();
  g.roundRect(4, 4, 184, 64, 8);
  g.fill();
  g.fillStyle = color;
  g.fillRect(4, 4, 12, 64);
  g.fillStyle = '#ffffff';
  g.font = '800 44px "Avenir Next", "Segoe UI", Roboto, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 102, 38);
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
      sprite.scale.set(SIZE * (192 / 72), SIZE, 1);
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
      sprite.material.opacity = Math.min(1, (GONE - d) / (GONE - FULL));
      sprite.position.set(c.worldX, (c.worldY ?? 0) + 1.35, c.worldZ);
      sprite.visible = true;
    }
  }
}
