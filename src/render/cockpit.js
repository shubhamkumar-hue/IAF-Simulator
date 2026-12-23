import * as THREE from '../core/three.js';

const std = (c, o) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0.1, side: THREE.DoubleSide, ...o });
/** Cockpit interior in body axes with the pilot's eye at the origin, drawn in its own pass after the world. */
export class Cockpit {
  constructor(pages) {
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(60, 1, 0.02, 10); const s = this.scene;
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2); s.add(this.sun, this.sun.target); this.fill = new THREE.HemisphereLight(0x9fc0e0, 0x20262b, 1.1); s.add(this.fill);
    const black = std(0x171a1c), grey = std(0x34393c), trim = std(0x4a5054, { metalness: 0.4, roughness: 0.5 });
    const box = (w, h, d, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.rotation.set(rx, ry, rz); s.add(b); return b; };
    // glareshield: a swept, crowned hood
    const sh = new THREE.Shape(); sh.moveTo(-0.52, -0.27); sh.bezierCurveTo(-0.46, -0.215, -0.3, -0.178, 0, -0.17); sh.bezierCurveTo(0.3, -0.178, 0.46, -0.215, 0.52, -0.27); sh.lineTo(0.52, -0.285); sh.bezierCurveTo(0.3, -0.225, -0.3, -0.225, -0.52, -0.285);
    const hood = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.46, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.012, bevelSegments: 3, curveSegments: 24 }), std(0x24292b, { roughness: 1 })); hood.position.z = -1.215; s.add(hood);
    box(1.02, 0.5, 0.03, black, 0, -0.5, -0.77, -0.36);
    // three displays driven by live canvases
    this.screens = [['stores', -0.275, -0.425, -0.735, 0.2, 0.22], ['radar', 0, -0.43, -0.752, 0.28, 0], ['defence', 0.275, -0.425, -0.735, 0.2, -0.22]].map(([k, x, y, z, w, ry]) => {
      box(w + 0.035, w + 0.035, 0.022, grey, x, y, z - 0.004, -0.42, ry); const t = new THREE.CanvasTexture(pages.canvas[k]); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, w), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); p.position.set(x, y, z); p.rotation.set(-0.42, ry, 0); p.translateZ(0.0125); s.add(p);
      for (let i = 0; i < 5; i++) for (const e of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.014, 0.006), trim); b.position.set(e * (w / 2 + 0.009), (i - 2) * w * 0.19, 0.002); p.add(b); }
      return t;
    });
    // HUD combiner
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.235, 0.2), new THREE.MeshPhysicalMaterial({ color: 0x9fd8c0, transparent: true, opacity: 0.045, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false })); glass.position.set(0, -0.022, -0.6); glass.rotation.x = -0.22; s.add(glass);
    for (const e of [-1, 1]) box(0.005, 0.21, 0.016, black, e * 0.12, -0.026, -0.6, -0.22, 0, e * -0.02); box(0.25, 0.03, 0.1, black, 0, -0.142, -0.62); box(0.12, 0.05, 0.16, black, 0, -0.17, -0.68);
    // canopy frame and sills
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.016, 10, 64, Math.PI * 1.12), std(0x333f45, { roughness: 0.55, metalness: 0.4 })); bow.position.set(0, -0.06, -0.74); bow.rotation.set(-0.32, 0, -Math.PI * 0.06); bow.scale.set(1.08, 1.16, 1.9); s.add(bow);
    for (const e of [-1, 1]) {
      box(0.07, 0.07, 1.9, std(0x333f45, { roughness: 0.6, metalness: 0.3 }), e * 0.55, -0.27, 0.1, 0.02, e * 0.035); box(0.24, 0.05, 1.1, grey, e * 0.42, -0.46, -0.12); box(0.03, 0.4, 1.7, black, e * 0.55, -0.46, 0);
      for (let i = 0; i < 6; i++) box(0.05, 0.012, 0.045, trim, e * 0.42 + (i % 2 ? 0.045 : -0.045), -0.43, -0.42 + Math.floor(i / 2) * 0.11);
      const mir = box(0.085, 0.045, 0.012, std(0x9fb4c4, { metalness: 1, roughness: 0.06 }), e * 0.3, 0.36, -0.66, 0.25, e * -0.35); mir.name = 'mirror';
    }
    box(1.1, 0.02, 2, std(0x101314), 0, -0.98, 0); box(1.1, 0.7, 0.02, std(0x101314), 0, -0.7, -0.9); box(0.24, 0.4, 0.26, grey, 0, -0.84, -0.62, -0.25); for (let i = 0; i < 8; i++) box(0.036, 0.022, 0.012, trim, -0.075 + (i % 4) * 0.05, -0.69 - Math.floor(i / 4) * 0.045, -0.515, -0.25);
    box(0.03, 0.02, 0.9, black, 0, 0.62, 0.2); box(0.42, 0.75, 0.12, std(0x2a2d2a), 0, -0.2, 0.42);
    // side stick (right) and throttle (left)
    this.stick = new THREE.Group(); this.stick.position.set(0.4, -0.42, -0.2); const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.085, 4, 12), black); grip.position.y = 0.07; this.stick.add(grip); const btn = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 6), std(0xb3341f)); btn.position.set(-0.006, 0.13, 0.014); this.stick.add(btn); s.add(this.stick);
    this.thr = new THREE.Group(); this.thr.position.set(-0.4, -0.41, -0.18); const tg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.05, 0.085), black); tg.position.y = 0.035; this.thr.add(tg); s.add(this.thr);
    // lamps and the gear lever, laid out on the main panel's own plane
    const pnl = new THREE.Group(); pnl.position.set(0, -0.5, -0.77); pnl.rotation.x = -0.36; s.add(pnl);
    const lamp = (x, y, w, h, col) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0x161818, toneMapped: false })); m.position.set(x, y, 0.017); m.userData.on = new THREE.Color(col); m.userData.off = new THREE.Color(0x161818); pnl.add(m); const b = new THREE.Mesh(new THREE.BoxGeometry(w + 0.008, h + 0.008, 0.004), grey); b.position.set(x, y, 0.014); pnl.add(b); return m; };
    this.lamps = { gear: [lamp(-0.455, 0.06, 0.016, 0.016, 0x22ff55), lamp(-0.475, 0.03, 0.016, 0.016, 0x22ff55), lamp(-0.435, 0.03, 0.016, 0.016, 0x22ff55)], transit: lamp(-0.455, 0.1, 0.03, 0.012, 0xff3322),
      caution: lamp(-0.455, 0.2, 0.05, 0.022, 0xffb000), launch: lamp(0.455, 0.2, 0.05, 0.022, 0xff2010), ab: lamp(0.455, 0.15, 0.05, 0.016, 0xff8a1a), lock: lamp(0.455, 0.105, 0.05, 0.016, 0x40e0ff) };
    this.gearLever = new THREE.Group(); this.gearLever.position.set(-0.455, -0.07, 0.02); const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.07, 8), trim); rod.position.y = 0.035; const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 16).rotateZ(Math.PI / 2), std(0xdddddd)); knob.position.y = 0.072; this.gearLever.add(rod, knob); pnl.add(this.gearLever);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.1, 0.004), black); slot.position.set(-0.455, -0.04, 0.016); pnl.add(slot);
    // rudder pedals
    this.pedals = [-1, 1].map(e => { const p = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.02), grey); p.position.set(e * 0.14, -0.86, -0.75); p.rotation.x = -0.6; s.add(p); return p; });
  }
  /** `st`: gear, gearDown, caution, ab, launch (missile inbound), lock. */
  update(head, fov, aspect, sunBody, sunCol, ctl, st = {}, t = 0) {
    this.cam.fov = fov; this.cam.aspect = aspect; this.cam.quaternion.copy(head); this.cam.updateProjectionMatrix(); this.sun.position.copy(sunBody); this.sun.color.setRGB(...sunCol);
    this.stick.rotation.set(ctl.pitch * 0.22, 0, -ctl.roll * 0.22); this.thr.position.z = -0.1 - ctl.throttle * 0.16; for (const t of this.screens) t.needsUpdate = true;
    const L = this.lamps, on = (m, v) => m.material.color.copy(v ? m.userData.on : m.userData.off), blink = Math.floor(t * 4) % 2 === 0;
    for (const m of L.gear) on(m, (st.gear ?? 1) > 0.98); on(L.transit, (st.gear ?? 1) > 0.02 && (st.gear ?? 1) < 0.98); on(L.caution, st.caution && blink); on(L.launch, st.launch && Math.floor(t * 8) % 2 === 0); on(L.ab, (st.ab ?? 0) > 0.3); on(L.lock, st.lock);
    this.gearLever.rotation.x = st.gearDown === false ? -0.55 : 0.45; this.pedals[0].position.z = -0.75 + (ctl.yaw ?? 0) * 0.04; this.pedals[1].position.z = -0.75 - (ctl.yaw ?? 0) * 0.04;
  }
}
