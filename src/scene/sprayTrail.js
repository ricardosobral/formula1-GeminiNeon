import { Quaternion, Vector3 } from 'three';

// Keep a short history of the actual chassis path, not the track centreline.
// Sample by time so wake length varies with speed, not the display refresh rate.
const CAPACITY = 48;
export class SprayTrail {
  constructor() {
    this.frames = Array.from({length:CAPACITY}, () => ({pos:new Vector3(), rot:new Quaternion()}));
    this.head = this.count = 0;
    this.pos = new Vector3();
    this.rot = new Quaternion();
  }
  record(root, time, s, offset, lap) {
    const last = this.frames[this.head];
    const dt = time-last.time;
    if (this.count && (dt < 0 || dt > 0.12 || lap !== this.lap ||
        root.position.distanceToSquared(last.pos) > (2+120*dt)**2)) this.count = 0;
    this.lap = lap;
    if (this.count && dt < 1/75) return;
    this.head = (this.head+1)%CAPACITY;
    this.count = Math.min(CAPACITY,this.count+1);
    const f = this.frames[this.head];
    f.pos.copy(root.position);
    f.rot.copy(root.quaternion);
    f.time = time;
    f.s = s;
    f.offset = offset;
  }
  // Interpolate across the finish line and between sampled headings. For the
  // unrecorded part of a paused preview, extend only the oldest known tangent.
  sample(time, speed) {
    let a=0, b=this.count-1;
    while (b-a>1) {
      const mid = (a+b)>>1;
      if (this.frames[(this.head-mid+CAPACITY)%CAPACITY].time > time) a=mid;
      else b=mid;
    }
    const newer = this.frames[(this.head-a+CAPACITY)%CAPACITY];
    const older = this.frames[(this.head-b+CAPACITY)%CAPACITY];
    const t = Math.min(1,Math.max(0,(time-older.time)/(newer.time-older.time || 1)));
    this.rot.slerpQuaternions(older.rot,newer.rot,t);
    this.pos.lerpVectors(older.pos,newer.pos,t);
    this.offset = older.offset + t*(newer.offset-older.offset);
    const ds = newer.s-older.s;
    this.extra = Math.max(0,older.time-time)*speed;
    this.s = older.s + t*(ds-Math.round(ds/this.lap)*this.lap) - this.extra;
    return this;
  }
}
