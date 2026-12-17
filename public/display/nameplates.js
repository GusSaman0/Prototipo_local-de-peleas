// Nombre + vida sobre la cabeza de cada jugador (DOM sobre el canvas, nítido a cualquier tamaño).
import * as THREE from 'three';
import { esc } from './ui.js';

export class Nameplates {
  constructor(container) {
    this.container = container;
    this.items = new Map(); // id -> { el, hpEl, name, color }
    this.v = new THREE.Vector3();
  }

  sync(id, info) {
    let it = this.items.get(id);
    if (!it) {
      const el = document.createElement('div');
      el.className = 'plate';
      el.innerHTML = '<div class="n"></div><div class="hp"><i></i></div>';
      this.container.appendChild(el);
      it = { el, nEl: el.querySelector('.n'), hpEl: el.querySelector('.hp i') };
      this.items.set(id, it);
    }
    if (it.name !== info.name) { it.nEl.innerHTML = esc(info.name); it.name = info.name; }
    if (it.color !== info.color) { it.nEl.style.background = info.color; it.color = info.color; }
    return it;
  }

  update(id, worldPos, camera, w, h, hp, maxHp, ko, connected) {
    const it = this.items.get(id);
    if (!it) return;
    this.v.copy(worldPos).project(camera);
    const x = (this.v.x * 0.5 + 0.5) * w;
    const y = (-this.v.y * 0.5 + 0.5) * h;
    it.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    it.el.style.display = connected ? '' : 'none';
    it.el.classList.toggle('ko', !!ko);
    const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
    it.hpEl.style.width = pct + '%';
    it.hpEl.style.background = pct > 50 ? '#06d6a0' : pct > 25 ? '#ffd166' : '#ef476f';
  }

  remove(id) {
    this.items.get(id)?.el.remove();
    this.items.delete(id);
  }

  clear() { for (const id of [...this.items.keys()]) this.remove(id); }
}
