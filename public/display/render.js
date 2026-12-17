// Escena Three.js 2.5D: arena vista de lado, personajes interpolados entre estados del servidor.
import * as THREE from 'three';
import { createCharacterModel, poseCharacter, disposeModel } from '/common/shapes.js';
import { Nameplates } from './nameplates.js';

const INTERP_DELAY_MS = 90; // ~3 estados a 30 Hz: suaviza jitter de WiFi
const FOV = 30;

export class Renderer {
  constructor(canvas, platesEl) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#14151f');
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 500);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#3a3f58', 2.2));
    const sun = new THREE.DirectionalLight('#ffffff', 1.4);
    sun.position.set(-4, 10, 8);
    this.scene.add(sun);

    this.arena = null;
    this.arenaGroup = null;
    this.charById = new Map();
    this.infoById = new Map();   // datos de lobby (nombre, color, conectado)
    this.models = new Map();     // id -> modelo 3D
    this.plates = new Nameplates(platesEl);
    this.buf = [];               // estados recibidos
    this.offset = null;          // reloj local - reloj del servidor
    this.lastX = new Map();
    this.clock = new THREE.Clock();
    this.active = false;

    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  setCharacters(list) { this.charById = new Map(list.map((c) => [c.id, c])); }

  setPlayers(players) {
    this.infoById = new Map(players.map((p) => [p.id, p]));
    for (const p of players) if (this.models.has(p.id)) this.plates.sync(p.id, p);
  }

  buildArena(arena) {
    this.clearMatch();
    this.arena = arena;
    const g = new THREE.Group();
    const mat = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });

    const ground = new THREE.Mesh(new THREE.BoxGeometry(arena.width, 1.2, 6), mat('#3a3f58'));
    ground.position.set(0, arena.groundY - 0.6, 0);
    g.add(ground);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(arena.width, 0.08, 6.02), mat('#4f5577'));
    lip.position.set(0, arena.groundY - 0.04, 0);
    g.add(lip);

    for (const p of arena.platforms) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(p.w, 0.35, 3), mat('#565d84'));
      m.position.set(p.x, p.y - 0.175, 0);
      g.add(m);
    }
    for (const x of [arena.minX, arena.maxX]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 12, 6), mat('#262838'));
      wall.position.set(x + Math.sign(x) * 0.15, 6, 0);
      g.add(wall);
    }
    const back = new THREE.Mesh(new THREE.PlaneGeometry(arena.width + 40, 40), mat('#1b1c29'));
    back.position.set(0, 10, -4);
    g.add(back);

    this.scene.add(g);
    this.arenaGroup = g;
    this.active = true;
    this.fitCamera();
  }

  clearMatch() {
    if (this.arenaGroup) {
      this.scene.remove(this.arenaGroup);
      this.arenaGroup.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      this.arenaGroup = null;
    }
    for (const m of this.models.values()) { this.scene.remove(m.group); disposeModel(m); }
    this.models.clear();
    this.plates.clear();
    this.buf = [];
    this.offset = null;
    this.active = false;
  }

  pushSnapshot(s) {
    const now = performance.now();
    const d = now - s.st;
    // Estima el desfase de relojes; si salta mucho (p. ej. tras una pausa) lo reinicia.
    if (this.offset === null || d < this.offset || d - this.offset > 250) this.offset = d;
    else this.offset += (d - this.offset) * 0.02;
    this.buf.push(s);
    if (this.buf.length > 40) this.buf.shift();
  }

  latest() { return this.buf[this.buf.length - 1]; }

  // Devuelve el estado interpolado a "ahora - retraso".
  sample() {
    if (this.buf.length === 0) return null;
    const target = performance.now() - this.offset - INTERP_DELAY_MS;
    let a = this.buf[0], b = null;
    for (let i = this.buf.length - 1; i >= 0; i--) {
      if (this.buf[i].st <= target) { a = this.buf[i]; b = this.buf[i + 1] || null; break; }
    }
    if (!b) return { players: a.p, alpha: 0, prev: null };
    const alpha = Math.min(1, (target - a.st) / Math.max(1, b.st - a.st));
    return { players: b.p, prev: new Map(a.p.map((p) => [p.id, p])), alpha };
  }

  loop() {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    if (!this.active) return;
    const time = this.clock.elapsedTime;
    const sample = this.sample();
    const seen = new Set();

    if (sample) {
      const { width: w, height: h } = this.canvas.getBoundingClientRect();
      for (const s of sample.players) {
        const ch = this.charById.get(s.c);
        const info = this.infoById.get(s.id);
        if (!ch) continue;
        seen.add(s.id);
        let m = this.models.get(s.id);
        if (!m) {
          m = createCharacterModel(ch, info?.color || '#ffffff');
          this.scene.add(m.group);
          this.models.set(s.id, m);
          if (info) this.plates.sync(s.id, info);
        }
        const p = sample.prev?.get(s.id);
        const x = p ? p.x + (s.x - p.x) * sample.alpha : s.x;
        const y = p ? p.y + (s.y - p.y) * sample.alpha : s.y;
        const moving = Math.abs(x - (this.lastX.get(s.id) ?? x)) > 0.002;
        this.lastX.set(s.id, x);
        m.group.position.set(x, y, 0);
        poseCharacter(m, { ...s, moving }, time, dt);
        const headY = y + ch.height * (s.cr ? 0.6 : 1) + 0.45;
        this.plates.update(s.id, new THREE.Vector3(x, headY, 0), this.camera, w, h, s.hp, s.mhp, s.ko, info?.connected ?? true);
      }
    }
    for (const [id, m] of this.models) {
      if (!seen.has(id)) { this.scene.remove(m.group); disposeModel(m); this.models.delete(id); this.plates.remove(id); }
    }
    this.renderer.render(this.scene, this.camera);
  }

  // Cámara fija que encuadra el mapa completo.
  fitCamera() {
    if (!this.arena) return;
    const aspect = this.camera.aspect;
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const halfW = this.arena.width / 2 + 1.5;
    const halfH = 5.5;
    const dist = Math.max(halfW / (t * aspect), halfH / t);
    this.camera.position.set(0, 5, dist);
    this.camera.lookAt(0, 3.6, 0);
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fitCamera();
  }
}
