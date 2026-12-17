// Efectos visuales básicos (formas y colores): proyectiles, zonas, minas, explosiones y telarañas.
import * as THREE from 'three';

const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, ...extra });

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.proj = new Map();   // uid -> mesh
    this.areas = new Map();  // uid -> { group, kind, parts }
    this.lines = new Map();  // playerId -> mesh
    this.up = new THREE.Vector3(0, 1, 0);
  }

  // ---------- proyectiles ----------
  syncProjectiles(list, prev, alpha) {
    const seen = new Set();
    for (const p of list) {
      seen.add(p.u);
      let m = this.proj.get(p.u);
      if (!m) {
        const geo = p.s === 'bomb' ? new THREE.DodecahedronGeometry(0.3, 0) : p.s === 'web' ? new THREE.OctahedronGeometry(0.28, 0) : new THREE.IcosahedronGeometry(0.25, 0);
        m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: p.c || '#ffffff', flatShading: true, emissive: p.s === 'web' ? '#ffffff' : '#000000', emissiveIntensity: 0.4 }));
        this.scene.add(m);
        this.proj.set(p.u, m);
      }
      const q = prev?.get(p.u);
      m.position.set(lerp(q?.x, p.x, alpha), lerp(q?.y, p.y, alpha), lerp(q?.z, p.z, alpha));
      m.rotation.x += 0.2; m.rotation.y += 0.15;
    }
    for (const [u, m] of this.proj) if (!seen.has(u)) { this.scene.remove(m); dispose(m); this.proj.delete(u); }
  }

  // ---------- zonas ----------
  syncAreas(list, time) {
    const seen = new Set();
    for (const a of list) {
      seen.add(a.u);
      let e = this.areas.get(a.u);
      if (!e) { e = this.makeArea(a); this.scene.add(e.group); this.areas.set(a.u, e); }
      e.group.position.set(a.x, a.y, a.z);
      this.animateArea(e, a, time);
    }
    for (const [u, e] of this.areas) if (!seen.has(u)) { this.scene.remove(e.group); dispose(e.group); this.areas.delete(u); }
  }

  makeArea(a) {
    const g = new THREE.Group();
    const parts = {};
    switch (a.s) {
      case 'webdome': {
        parts.dome = new THREE.Mesh(new THREE.SphereGeometry(a.r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), basic(a.c, { wireframe: true }));
        parts.floor = new THREE.Mesh(new THREE.CircleGeometry(a.r, 24), basic(a.c, { opacity: 0.18 }));
        parts.floor.rotation.x = -Math.PI / 2; parts.floor.position.y = 0.03;
        g.add(parts.dome, parts.floor);
        break;
      }
      case 'smoke': {
        parts.puffs = [];
        for (let i = 0; i < 6; i++) {
          const p = new THREE.Mesh(new THREE.IcosahedronGeometry(a.r * 0.45, 0), new THREE.MeshLambertMaterial({ color: a.c, flatShading: true, transparent: true, opacity: 0.75 }));
          const ang = (i / 6) * Math.PI * 2;
          p.userData.base = new THREE.Vector3(Math.cos(ang) * a.r * 0.5, a.r * 0.35 + (i % 2) * 0.4, Math.sin(ang) * a.r * 0.5);
          parts.puffs.push(p); g.add(p);
        }
        break;
      }
      case 'mine': {
        parts.disk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 0.15, 8), new THREE.MeshLambertMaterial({ color: '#343a40', flatShading: true }));
        parts.disk.position.y = 0.075;
        parts.light = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 4), basic(a.c));
        parts.light.position.y = 0.2;
        parts.ring = new THREE.Mesh(new THREE.RingGeometry(a.r - 0.08, a.r, 32), basic(a.c, { opacity: 0.35, side: THREE.DoubleSide }));
        parts.ring.rotation.x = -Math.PI / 2; parts.ring.position.y = 0.03;
        g.add(parts.disk, parts.light, parts.ring);
        break;
      }
      case 'explosion': {
        parts.ball = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), basic(a.c, { opacity: 0.85 }));
        g.add(parts.ball);
        break;
      }
      default: { // shock / ring
        parts.ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 24), basic(a.c, { opacity: 0.7, side: THREE.DoubleSide }));
        parts.ring.rotation.x = -Math.PI / 2; parts.ring.position.y = 0.05;
        g.add(parts.ring);
      }
    }
    return { group: g, kind: a.s, parts };
  }

  animateArea(e, a, time) {
    const f = Math.min(1, a.f || 0);
    const P = e.parts;
    switch (e.kind) {
      case 'webdome':
        P.dome.material.opacity = 0.9 * (1 - f * 0.7);
        P.dome.rotation.y = time * 0.3;
        break;
      case 'smoke':
        for (const [i, p] of P.puffs.entries()) {
          const s = 0.7 + f * 0.6 + Math.sin(time * 2 + i) * 0.05;
          p.scale.setScalar(s);
          p.position.copy(p.userData.base).multiplyScalar(0.8 + f * 0.4);
          p.material.opacity = 0.75 * (1 - Math.max(0, f - 0.6) / 0.4);
        }
        break;
      case 'mine': {
        const rate = 4 + f * 20;
        P.light.visible = Math.sin(time * rate) > 0;
        P.ring.material.opacity = 0.15 + f * 0.4;
        break;
      }
      case 'explosion':
        P.ball.scale.setScalar(a.r * (0.35 + f * 0.75));
        P.ball.material.opacity = 0.9 * (1 - f);
        break;
      default:
        P.ring.scale.setScalar(a.r * (0.3 + f * 0.9));
        P.ring.material.opacity = 0.8 * (1 - f);
    }
  }

  // ---------- telarañas (línea del jugador al punto) ----------
  syncLine(id, from, to) {
    let m = this.lines.get(id);
    if (!to) { if (m) m.visible = false; return; }
    if (!m) {
      m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 4, 1, true), basic('#f1faee'));
      this.scene.add(m);
      this.lines.set(id, m);
    }
    const a = new THREE.Vector3(from.x, from.y, from.z), b = new THREE.Vector3(to[0], to[1], to[2]);
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 0.01) { m.visible = false; return; }
    m.visible = true;
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.scale.set(1, len, 1);
    m.quaternion.setFromUnitVectors(this.up, dir.normalize());
  }

  removeLine(id) {
    const m = this.lines.get(id);
    if (m) { this.scene.remove(m); dispose(m); this.lines.delete(id); }
  }

  clear() {
    for (const m of this.proj.values()) { this.scene.remove(m); dispose(m); }
    for (const e of this.areas.values()) { this.scene.remove(e.group); dispose(e.group); }
    for (const m of this.lines.values()) { this.scene.remove(m); dispose(m); }
    this.proj.clear(); this.areas.clear(); this.lines.clear();
  }
}

function lerp(a, b, t) { return a === undefined ? b : a + (b - a) * t; }
function dispose(o) { o.traverse?.((x) => { x.geometry?.dispose(); x.material?.dispose(); }); }
