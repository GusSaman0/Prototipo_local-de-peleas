// Menú del jugador: personajes, vista previa 3D animada, stats, habilidades (con su botón) y Listo.
import * as THREE from 'three';
import { createCharacterModel, poseCharacter, disposeModel } from '/common/shapes.js';

const $ = (id) => document.getElementById(id);
const STATS = [
  ['vida', 'Vida', 150], ['fuerza', 'Fuerza', 10], ['velocidad', 'Velocidad', 10],
  ['resistencia', 'Resistencia', 10], ['movilidad', 'Movilidad', 10], ['alcance', 'Alcance', 10],
];
// Fichas de la Fase 7 (controles 2).
const STATS_V2 = [
  ['hp', 'Vida', 2000], ['fuerza', 'Fuerza', 10], ['velocidad', 'Velocidad', 10], ['resistencia', 'Resistencia', 10],
  ['agilidad', 'Agilidad', 10], ['distancia', 'Ataque a distancia', 10], ['defensa', 'Defensa', 10],
];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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
    this.camera.position.set(0, 2.6, 5.6);
    this.camera.lookAt(0, 0.9, 0);
    this.clock = new THREE.Clock();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  setCharacters(list, pending = []) {
    this.characters = list;
    // Los no jugables se ven (gris, "No jugable") pero no se pueden elegir.
    $('charList').innerHTML = list.map((c) => c.jugable === false ? `
      <button class="cbtn pending" disabled>
        <span class="circle" style="background:#2a2d40">${c.icono ? `<img src="${c.icono}" alt="">` : esc(c.name[0])}</span>${esc(c.name)}<small>No jugable</small>
      </button>` : `
      <button class="cbtn" data-id="${c.id}">
        <span class="circle" style="background:${c.color}">${c.icono ? `<img src="${c.icono}" alt="">` : esc(c.name[0])}</span>${esc(c.name)}
      </button>`).join('')
      // Pendientes: se ven pero no se pueden elegir.
      + pending.map((c) => `
      <button class="cbtn pending" disabled title="${esc(c.notas || '')}">
        <span class="circle" style="background:#2a2d40">${c.icono ? `<img src="${c.icono}" alt="">` : esc(c.name[0])}</span>${esc(c.name)}<small>Próximamente</small>
      </button>`).join('');
    for (const b of $('charList').querySelectorAll('.cbtn:not(.pending)')) {
      b.addEventListener('click', () => { if (!this.ready) this.onSelect(b.dataset.id); });
    }
  }

  character(id) { return this.characters.find((x) => x.id === id); }

  setMe(me, { inMatch }) {
    this.inMatch = inMatch;
    this.ready = me.ready;
    $('youTag').textContent = me.name;
    $('youTag').style.background = me.color;
    if (me.characterId !== this.selectedId) this.show(me.characterId);
    for (const b of $('charList').querySelectorAll('.cbtn:not(.pending)')) {
      b.classList.toggle('sel', b.dataset.id === me.characterId);
      if (b.dataset.id === me.characterId && me.characterId !== this.scrolledTo) { this.scrolledTo = me.characterId; b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }
      b.disabled = me.ready;
    }
    const btn = $('readyBtn');
    btn.disabled = !me.characterId;
    btn.classList.toggle('on', me.ready);
    btn.textContent = inMatch ? 'Entrar' : me.ready ? 'Listo ✓' : 'Listo';
  }

  show(id) {
    this.selectedId = id;
    this.leaving = null; this.readyAt = null;
    const c = this.character(id);
    if (this.model) { this.scene.remove(this.model.group); disposeModel(this.model); this.model = null; }
    if (!c) return;
    this.model = createCharacterModel(c);
    this.scene.add(this.model.group);

    $('cName').textContent = c.name;
    $('cName').style.color = c.color;
    $('cStats').innerHTML = (c.controles === 2 ? STATS_V2 : STATS).map(([k, label, max]) => `
      <span>${label}</span>
      <div class="bar"><i style="width:${Math.min(100, (c.stats[k] / max) * 100)}%;background:${c.color}"></i></div>
      <span>${c.stats[k]}${max === 10 ? '/10' : ''}</span>`).join('');
    const tipo = { golpe: 'golpe', proyectil: 'proyectil', area: 'área' };
    const row = (m) => `<li${m.final ? ' class="final"' : ''}><kbd>${esc(m.label.replaceAll('+', ' › '))}</kbd><b>${esc(m.name)}</b> <em class="tipo t-${m.tipo}">${tipo[m.tipo] || m.tipo}</em>${m.cooldown ? ` <em class="cd">${m.cooldown} s</em>` : ''} <small>${esc(m.desc)}</small></li>`;
    let html = Object.values(c.moves).map(row).join('');
    // Identidades (Moon Knight -> Mr. Knight): lo que cambia.
    for (const idt of Object.values(c.identities || {})) {
      const changed = Object.values(idt.moves).filter((m) => !c.moves[m.key] || c.moves[m.key].name !== m.name);
      html += `<li class="ident"><b>Como ${esc(idt.name)}</b>${idt.quitar?.length ? ` <small>(sin ${esc(idt.quitar.join(', ').replaceAll('+', '›'))})</small>` : ''}</li>` + changed.map(row).join('');
    }
    $('cMoves').innerHTML = html;
    $('cPassive').innerHTML = c.pasiva ? `<b>${esc(c.pasiva.name)}</b> <small>${esc(c.pasiva.desc || '')}</small>` : '<small>Sin pasiva</small>';
    $('cInteract').innerHTML = (c.interactDesc || []).map((t) => `<li><small>${esc(t)}</small></li>`).join('');
  }

  // Inicio de partida: animación de despedida (menu_goodbye) mientras el teléfono cambia al control.
  goodbye() { this.leaving = this.clock.elapsedTime; }

  // Resumen corto de combinaciones para el control en partida.
  hint(id) {
    const c = this.character(id);
    if (!c) return '';
    return Object.values(c.moves).filter((m) => m.key !== 'B').map((m) => `${m.label.replaceAll('+', '›')} ${m.name}`).join(' · ');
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

    // Demo en bucle: gira, golpea, esquiva, salta.
    const t = this.clock.elapsedTime;
    // Si el personaje trae su animación de selección ("Character choice" de Pablo), se muestra esa en bucle.
    if (this.model.rig?.clips.has(this.model.rig.anims.select)) {
      // Al dar "Listo" hace su animación de elección (menu_action) y vuelve a la de espera.
      if (this.ready && this.readyAt == null) this.readyAt = t;
      if (!this.ready) this.readyAt = null;
      const st = this.leaving != null ? 'start' : this.readyAt != null ? 'ready' : 'select';
      const at = st === 'start' ? t - this.leaving : st === 'ready' ? t - this.readyAt : 0;
      poseCharacter(this.model, { a: Math.PI / 2 + Math.sin(t * 0.4) * 0.35, st, at, fx: 0, y: 0, gy: 0, moving: false }, t, dt);
      this.model.group.position.y = 0;
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const cycle = t % 4;
    const st = cycle > 1.5 && cycle < 1.8 ? 'punch' : cycle > 2.4 && cycle < 2.7 ? 'dodge' : 'idle';
    const rollT = cycle > 2.4 && cycle < 2.7 ? cycle - 2.4 : -1;
    const fx = 0;
    const jump = cycle > 3.2 ? Math.sin(((cycle - 3.2) / 0.8) * Math.PI) * 0.6 : 0;
    poseCharacter(this.model, { a: t * 0.8, st, at: st === 'dodge' ? rollT : cycle - 1.5, fx, y: jump, gy: 0, moving: false }, t, dt);
    this.model.group.position.y = jump;
    this.renderer.render(this.scene, this.camera);
  }
}
