import * as THREE from '../core/three.js';
import { DEG, clamp, lag } from '../core/math.js';

export const VIEWS = [
  { key: 'cockpit', name: 'HUD / HMD' }, { key: 'mfd', name: 'MFDs' }, { key: 'chase', name: 'Chase' }, { key: 'wing', name: 'Wingtip' },
  { key: 'weapon', name: 'Weapon' }, { key: 'pod', name: 'Targeting pod' }, { key: 'flyby', name: 'Fly-by' }, { key: 'map', name: 'Tactical map' },
];
const v = new THREE.Vector3(), u = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(), m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);

export class CameraRig {
  constructor(hf) { this.hf = hf; this.cam = new THREE.PerspectiveCamera(60, 1, 1.5, 230000); this.mode = 'cockpit'; this.yaw = 0; this.pitch = 0; this.dist = 24; this.lookHeld = false; this.sm = new THREE.Quaternion(); this.fovUser = 62; this.zoomPod = 1; this.shake = 0; this.pod = { yaw: 0, pitch: -6 }; this.fly = new THREE.Vector3(); this.flyT = -99; this.snap = true; }
  set(mode) { if (this.mode === mode) return; this.mode = mode; this.yaw = this.pitch = 0; this.snap = true; this.flyT = -99; }
  drag(dx, dy) {
    if (this.mode === 'pod') { const k = 0.05 / this.zoomPod; this.pod.yaw = clamp(this.pod.yaw + dx * k, -150, 150); this.pod.pitch = clamp(this.pod.pitch - dy * k, -90, 20); this.pod.manual = true; return; }
    const lim = this.mode === 'cockpit' || this.mode === 'mfd' ? [150, 75] : [1e9, 85]; this.yaw = clamp(this.yaw - dx * 0.22, -lim[0], lim[0]); this.pitch = clamp(this.pitch - dy * 0.22, -lim[1], lim[1]);
  }
  zoom(d) { if (this.mode === 'pod') this.zoomPod = clamp(this.zoomPod * (d < 0 ? 1.3 : 0.77), 0.4, 6); else if (this.mode === 'cockpit') this.fovUser = clamp(this.fovUser + d * 0.03, 28, 85); else this.dist = clamp(this.dist * (1 + d * 0.001), 13, 160); }
  /** view.player = {pos, quat, vel, g, eye}; target = position the pod or padlock should hold. */
  update(dt, view, target, aspect) {
    const p = view.player, c = this.cam; let fov = 55, near = 1.5; c.aspect = aspect;
    if (this.mode === 'cockpit' || this.mode === 'mfd' || this.mode === 'map') {
      if (!this.lookHeld && !this.stick) { this.yaw = lag(this.yaw, 0, 0.18, dt); this.pitch = lag(this.pitch, 0, 0.18, dt); }
      if (this.padlock && target) { v.copy(target).sub(p.pos).applyQuaternion(q.copy(p.quat).conjugate()).normalize(); this.yaw = lag(this.yaw, Math.atan2(-v.x, -v.z) / DEG, 0.12, dt); this.pitch = lag(this.pitch, Math.asin(clamp(v.y, -1, 1)) / DEG, 0.12, dt); }
      const gsag = clamp((p.g - 1) * 0.006, -0.03, 0.05);
      c.position.copy(v.set(0, p.eye[1] - gsag, p.eye[2]).applyQuaternion(p.quat)).add(p.pos);
      const mfd = this.mode === 'mfd'; e.set((this.pitch + (mfd ? -30 : 0)) * DEG, this.yaw * DEG, 0, 'YXZ'); this.head = (this.head ?? new THREE.Quaternion()).setFromEuler(e); c.quaternion.copy(p.quat).multiply(this.head);
      fov = mfd ? 33 : this.fovUser; if (aspect < 1) fov = Math.min(92, fov * 1.35);
    } else if (this.mode === 'chase') {
      if (this.snap) this.sm.copy(p.quat); this.sm.slerp(p.quat, 1 - Math.exp(-dt * 5.5));
      e.set((this.pitch - 6) * DEG, this.yaw * DEG, 0, 'YXZ'); q.copy(this.sm).multiply(u_q.setFromEuler(e));
      v.set(0, 0, this.dist).applyQuaternion(q); c.position.copy(p.pos).add(v).add(u.set(0, 2.6, 0).applyQuaternion(this.sm)); c.quaternion.copy(q);
    } else if (this.mode === 'wing') {
      c.position.copy(v.set(p.span * 1.25, 0.9, p.tail).applyQuaternion(p.quat)).add(p.pos); e.set((this.pitch - 3) * DEG, (this.yaw + 24) * DEG, 0, 'YXZ'); c.quaternion.copy(p.quat).multiply(u_q.setFromEuler(e)); fov = 62;
    } else if (this.mode === 'weapon') {
      const ms = view.missiles.filter(x => x.own); let w = ms.find(x => x.id === this.ride) ?? ms.at(-1);
      if (w) { this.ride = w.id; v.copy(w.vel).normalize(); c.position.copy(w.pos).addScaledVector(v, -7).add(u.set(-v.z * 2.6, 1.5, v.x * 2.6)); c.up.copy(up); m.lookAt(c.position, u.copy(w.pos).addScaledVector(v, 60), up); c.quaternion.setFromRotationMatrix(m); this.rideEnd = 1.2; this.has = true; }
      else if ((this.rideEnd = (this.rideEnd ?? 0) - dt) <= 0) { this.has = false; c.position.copy(v.set(-2.2, -1.5, -3.4).applyQuaternion(p.quat)).add(p.pos); m.lookAt(v.set(-2.2, -1.5, -3.4), u.set(0.6, -0.8, 4), up); c.quaternion.copy(p.quat).multiply(q.setFromRotationMatrix(m)); fov = 70; near = 0.6; }
    } else if (this.mode === 'pod') {
      c.position.copy(v.set(0.8, -1.7, -2.6).applyQuaternion(p.quat)).add(p.pos);
      if (target && !this.pod.manual) { m.lookAt(c.position, target, up); c.quaternion.setFromRotationMatrix(m); }
      else { const h = Math.atan2(-(u.set(0, 0, -1).applyQuaternion(p.quat)).x, -u.z); e.set(this.pod.pitch * DEG, h - this.pod.yaw * DEG, 0, 'YXZ'); c.quaternion.setFromEuler(e); }
      fov = clamp(target && !this.pod.manual ? (target.y < view.player.pos.y - 800 ? 26000 : 2600) / c.position.distanceTo(target) : 6, 0.05, 12) / this.zoomPod;        // ground targets get a wider field for context near = 8;
    } else if (this.mode === 'scene' && this.scenePos) {
      c.position.copy(this.scenePos); m.lookAt(c.position, this.sceneLook, up); c.quaternion.setFromRotationMatrix(m); fov = 64; near = 0.2;
    } else if (this.mode === 'flyby') {
      if (view.t - this.flyT > 7 || view.t < this.flyT || this.fly.distanceTo(p.pos) > 2600) { this.flyT = view.t; const V = Math.max(p.vel.length(), 1), lead = clamp(V * 2.4, 40, 700); this.fly.copy(p.pos).addScaledVector(p.vel, lead / V).add(u.set(22 + V * 0.05, V > 20 ? 4 : 5, 26)); const g = this.hf.height(this.fly.x, this.fly.z) + 2.2; if (this.fly.y < g) this.fly.y = g; }
      c.position.copy(this.fly); m.lookAt(c.position, p.pos, up); c.quaternion.setFromRotationMatrix(m); fov = clamp(1700 / Math.max(c.position.distanceTo(p.pos), 25), 6, 55);
    }
    if (this.mode !== 'pod' && this.mode !== 'map') { const g = this.hf.height(c.position.x, c.position.z) + 1.2; if (c.position.y < g) c.position.y = g; }
    if (this.shake > 0.001 && this.mode !== 'pod') { const s = this.shake * 0.006; c.quaternion.multiply(q.setFromEuler(e.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s))); }
    this.snap = false; c.fov = fov; c.near = near; c.updateProjectionMatrix(); c.updateMatrixWorld(); return c;
  }
}
const u_q = new THREE.Quaternion();
