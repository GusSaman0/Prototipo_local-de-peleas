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
    this.bits = [];          // escombros y chispas con vida corta
  }

  // ---------- proyectiles ----------
  syncProjectiles(list, prev, alpha) {
    const seen = new Set();
    for (const p of list) {
      seen.add(p.u);
      let m = this.proj.get(p.u);
      if (!m) {
        const sz = p.z0 || 0.25;
        const geo = p.s === 'bomb' ? new THREE.DodecahedronGeometry(0.3, 0) : p.s === 'web' ? new THREE.OctahedronGeometry(0.28, 0)
          : p.s === 'shield' ? new THREE.CylinderGeometry(0.42, 0.42, 0.1, 12) : new THREE.IcosahedronGeometry(sz, 0);
        m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: p.c || '#ffffff', flatShading: true, emissive: p.s === 'web' ? '#ffffff' : '#000000', emissiveIntensity: 0.4 }));
        m.userData.spinFlat = p.s === 'shield';
        this.scene.add(m);
        this.proj.set(p.u, m);
      }
      const q = prev?.get(p.u);
      m.position.set(lerp(q?.x, p.x, alpha), lerp(q?.y, p.y, alpha), lerp(q?.z, p.z, alpha));
      if (m.userData.spinFlat) m.rotation.y += 0.5; else { m.rotation.x += 0.2; m.rotation.y += 0.15; }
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
      case 'cross': {   // cruz elástica: dos barras de ancho w y largo 2r, giradas según an
        parts.bars = new THREE.Group();
        const w = a.w || 1.2;
        for (const rot of [0, Math.PI / 2]) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(a.r * 2, 0.12, w), basic(a.c, { opacity: 0.7 }));
          bar.rotation.y = rot;
          bar.position.y = 0.08;
          parts.bars.add(bar);
        }
        parts.bars.rotation.y = -(a.an || 0);
        g.add(parts.bars);
        break;
      }
      case 'electric': { // tormenta: disco + rayos que parpadean
        parts.floor = new THREE.Mesh(new THREE.CircleGeometry(a.r, 24), basic(a.c, { opacity: 0.18 }));
        parts.floor.rotation.x = -Math.PI / 2; parts.floor.position.y = 0.03;
        parts.edge = new THREE.Mesh(new THREE.RingGeometry(a.r - 0.1, a.r, 32), basic(a.c, { opacity: 0.8, side: THREE.DoubleSide }));
        parts.edge.rotation.x = -Math.PI / 2; parts.edge.position.y = 0.04;
        parts.bolts = [];
        for (let i = 0; i < 6; i++) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.6, 0.06), basic('#ffffff'));
          parts.bolts.push(b); g.add(b);
        }
        g.add(parts.floor, parts.edge);
        break;
      }
      case 'webtrap': {  // red en el suelo: radios + anillos
        const mat = basic(a.c, { opacity: 0.85 });
        parts.web = new THREE.Group();
        for (let i = 0; i < 8; i++) {
          const s = new THREE.Mesh(new THREE.BoxGeometry(a.r * 2, 0.02, 0.05), mat);
          s.rotation.y = (i / 8) * Math.PI;
          parts.web.add(s);
        }
        for (const k of [0.35, 0.7, 1]) {
          const ring = new THREE.Mesh(new THREE.RingGeometry(a.r * k - 0.04, a.r * k, 8), basic(a.c, { opacity: 0.85, side: THREE.DoubleSide }));
          ring.rotation.x = -Math.PI / 2;
          parts.web.add(ring);
        }
        parts.web.position.y = 0.04;
        g.add(parts.web);
        break;
      }
      case 'mark': {     // marca a distancia (bomba sobre un objetivo): aro que se cierra
        parts.ring = new THREE.Mesh(new THREE.RingGeometry(a.r - 0.12, a.r, 32), basic(a.c, { opacity: 0.7, side: THREE.DoubleSide }));
        parts.ring.rotation.x = -Math.PI / 2; parts.ring.position.y = 0.05;
        parts.inner = new THREE.Mesh(new THREE.CircleGeometry(a.r, 32), basic(a.c, { opacity: 0.15 }));
        parts.inner.rotation.x = -Math.PI / 2; parts.inner.position.y = 0.04;
        parts.pin = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 4), basic(a.c));
        parts.pin.rotation.x = Math.PI; parts.pin.position.y = 2.6;
        g.add(parts.ring, parts.inner, parts.pin);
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
      case 'cross':
        P.bars.scale.set(0.4 + Math.min(1, f * 3) * 0.6, 1, 0.4 + Math.min(1, f * 3) * 0.6);
        for (const b of P.bars.children) b.material.opacity = 0.75 * (1 - f);
        break;
      case 'electric':
        P.edge.rotation.z = time * 2;
        P.floor.material.opacity = 0.12 + 0.1 * Math.abs(Math.sin(time * 15));
        for (const b of P.bolts) {
          if (Math.random() < 0.3) {
            const ang = Math.random() * Math.PI * 2, d = Math.random() * a.r * 0.9;
            b.position.set(Math.cos(ang) * d, 0.8, Math.sin(ang) * d);
            b.rotation.set((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8);
          }
          b.visible = Math.random() < 0.6;
        }
        break;
      case 'webtrap':
        for (const c of P.web.children) c.material.opacity = f > 0.8 ? 0.85 * (1 - (f - 0.8) / 0.2) : 0.85;
        break;
      case 'mark':
        P.ring.scale.setScalar(1.6 - f * 0.6);
        P.inner.material.opacity = 0.1 + f * 0.35;
        P.pin.position.y = 2.6 + Math.sin(time * 8) * 0.15;
        P.pin.visible = Math.sin(time * (4 + f * 20)) > -0.3;
        break;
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
  syncLine(id, from, to, color = '#f1faee') {
    let m = this.lines.get(id);
    if (!to) { if (m) m.visible = false; return; }
    if (!m) {
      const thick = color !== '#f1faee' ? 0.09 : 0.035; // brazo elástico más grueso que la telaraña
      m = new THREE.Mesh(new THREE.CylinderGeometry(thick, thick, 1, 5, 1, true), basic(color));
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

  // ---------- escombros y chispas ----------
  debris(e) {
    const big = e.size >= 3;
    const n = big ? 16 : 6;
    const mat = new THREE.MeshLambertMaterial({ color: e.color || '#8d99ae', flatShading: true });
    for (let i = 0; i < n; i++) {
      const s = (big ? 0.45 : 0.18) * (0.6 + Math.random() * 0.8);
      const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), mat);
      m.position.set(e.x + (Math.random() - 0.5) * 2, (e.y || 0) + 0.5 + Math.random() * 1.5, e.z + (Math.random() - 0.5) * 1);
      this.scene.add(m);
      const a = Math.random() * Math.PI * 2;
      this.bits.push({ m, life: 1.2 + Math.random() * 0.5, v: new THREE.Vector3(Math.cos(a) * 4, 4 + Math.random() * 4, Math.sin(a) * 4), spin: Math.random() * 8 });
    }
  }

  spark(pos, h, kind) {
    const color = { counter: '#ffffff', block: '#a8dadc', dodge: '#ffd60a', passive: '#ffd60a' }[kind] || '#ffffff';
    const m = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 16), basic(color, { side: THREE.DoubleSide }));
    m.position.set(pos.x, pos.y + h * 0.6, pos.z);
    m.rotation.x = -Math.PI / 2;
    this.scene.add(m);
    this.bits.push({ m, life: 0.35, grow: 6 });
  }

  update(dt) {
    for (const b of this.bits) {
      b.life -= dt;
      if (b.v) {
        b.v.y -= 22 * dt;
        b.m.position.addScaledVector(b.v, dt);
        if (b.m.position.y < 0.1) { b.m.position.y = 0.1; b.v.multiplyScalar(0.5); b.v.y = Math.abs(b.v.y) * 0.4; }
        b.m.rotation.x += b.spin * dt;
      } else if (b.grow) {
        b.m.scale.multiplyScalar(1 + b.grow * dt);
        b.m.material.opacity = Math.max(0, b.life / 0.35);
      }
      if (b.life <= 0) { this.scene.remove(b.m); b.m.geometry.dispose(); if (!b.v) b.m.material.dispose(); }
    }
    this.bits = this.bits.filter((b) => b.life > 0);
  }

  clear() {
    for (const b of this.bits) this.scene.remove(b.m);
    this.bits = [];
    for (const m of this.proj.values()) { this.scene.remove(m); dispose(m); }
    for (const e of this.areas.values()) { this.scene.remove(e.group); dispose(e.group); }
    for (const m of this.lines.values()) { this.scene.remove(m); dispose(m); }
    this.proj.clear(); this.areas.clear(); this.lines.clear();
  }
}

function lerp(a, b, t) { return a === undefined ? b : a + (b - a) * t; }
function dispose(o) { o.traverse?.((x) => { x.geometry?.dispose(); x.material?.dispose(); }); }
