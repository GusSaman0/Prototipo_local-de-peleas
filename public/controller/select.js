// Menú del jugador: lista de personajes, vista previa 3D animada, stats, habilidades y botón Listo.
import * as THREE from 'three';
import { createCharacterModel, poseCharacter, disposeModel } from '/common/shapes.js';

const $ = (id) => document.getElementById(id);
const STAT_MAX = { maxHp: 150, strength: 15, speed: 10, jump: 15 };
const STAT_LABEL = { maxHp: 'Vida', strength: 'Fuerza', speed: 'Velocidad', jump: 'Salto' };

export class CharacterSelect {
  constructor({ onSelect, onReady }) {
    this.onSelect = onSelect;
    this.onReady = onReady;
    this.characters = [];
    this.selectedId = null;
    this.ready = false;
    this.inMatch = false;
    this.model = null;

    $('readyBtn').addEventListener('click', () => {
      if (!this.selectedId) return;
      this.onReady(this.inMatch ? true : !this.ready);
    });

    // Vista previa 3D
    this.canvas = $('previewCanvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1f2130');
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#3a3f58', 2.2));
    const sun = new THREE.DirectionalLight('#ffffff', 1.4);
    sun.position.set(-3, 6, 6);
    this.scene.add(sun);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.15, 8), new THREE.MeshLambertMaterial({ color: '#2a2d40', flatShading: true }));
    floor.position.y = -0.075;
    this.scene.add(floor);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    this.camera.position.set(0, 1.6, 6);
    this.camera.lookAt(0, 0.95, 0);
    this.clock = new THREE.Clock();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  setCharacters(list) {
    this.characters = list;
    $('charList').innerHTML = list.map((c) => `
      <button class="cbtn" data-id="${c.id}">
        <span class="circle" style="background:${c.color}">${c.name[0]}</span>${c.name}
      </button>`).join('');
    for (const b of $('charList').querySelectorAll('.cbtn')) {
      b.addEventListener('click', () => { if (!this.ready) this.onSelect(b.dataset.id); });
    }
  }

  setMe(me, { inMatch }) {
    this.inMatch = inMatch;
    this.ready = me.ready;
    const tag = $('youTag');
    tag.textContent = me.name;
    tag.style.background = me.color;
    if (me.characterId !== this.selectedId) this.show(me.characterId);

    for (const b of $('charList').querySelectorAll('.cbtn')) {
      b.classList.toggle('sel', b.dataset.id === me.characterId);
      b.disabled = me.ready;
    }
    const btn = $('readyBtn');
    btn.disabled = !me.characterId;
    btn.classList.toggle('on', me.ready);
    btn.textContent = inMatch ? 'Entrar' : me.ready ? 'Listo ✓' : 'Listo';
  }

  show(id) {
    this.selectedId = id;
    const c = this.characters.find((x) => x.id === id);
    if (this.model) { this.scene.remove(this.model.group); disposeModel(this.model); this.model = null; }
    if (!c) return;

    this.model = createCharacterModel(c);
    this.scene.add(this.model.group);
    const s = Math.min(1, 1.9 / c.height);
    this.model.group.scale.setScalar(s);

    $('cName').textContent = c.name;
    $('cName').style.color = c.color;
    $('cStats').innerHTML = Object.keys(STAT_LABEL).map((k) => `
      <span>${STAT_LABEL[k]}</span>
      <div class="bar"><i style="width:${Math.min(100, (c.stats[k] / STAT_MAX[k]) * 100)}%;background:${c.color}"></i></div>
      <span>${c.stats[k]}</span>`).join('');
    $('cAbilities').innerHTML = c.abilities.map((a) => `<li><b>${a.name}</b> <small>${a.desc || ''}</small></li>`).join('') || '<li><small>—</small></li>';
    $('cCombos').innerHTML = c.combos.map((a) => `<li><b>${a.name}</b> <small>${a.input || ''}</small></li>`).join('') || '<li><small>—</small></li>';
  }

  loop() {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    if (!this.model || !this.canvas.offsetParent) return; // solo dibuja si está visible

    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }

    // Demo en bucle: mira a un lado, golpea, cambia de lado.
    const t = this.clock.elapsedTime;
    const cycle = t % 4;
    const face = Math.floor(t / 4) % 2 === 0 ? 1 : -1;
    const at = cycle > 1.5 && cycle < 1.85 ? (cycle - 1.5) / 0.35 : 0;
    const cr = cycle > 2.6 && cycle < 3.1;
    poseCharacter(this.model, { f: face, at, cr, moving: false }, t, dt);
    this.model.group.position.y = cycle > 3.3 ? Math.sin(((cycle - 3.3) / 0.7) * Math.PI) * 0.5 : 0;
    this.renderer.render(this.scene, this.camera);
  }
}
