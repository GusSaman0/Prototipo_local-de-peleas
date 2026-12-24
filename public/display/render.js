// Escena Three.js 3D vista a ~45°: mapa, objetos y jugadores interpolados entre estados del servidor.
import * as THREE from 'three';
import { createCharacterModel, poseCharacter, createObjectModel, disposeModel, objectStage, FX } from '/common/shapes.js';
import { updateSeeThrough, seeThroughObject } from '/common/seethrough.js';
import { loadRig } from '/common/rigged.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Nameplates } from './nameplates.js';
import { FollowCamera } from './camera.js';
import { Effects } from './effects.js';
import { groundMaterial, tiledBoxGeometry, tiledMaterial, glbModel, glbScene } from '/common/models.js';

// Retraso de interpolación ADAPTATIVO: parte de ~2 estados (70 ms) y crece si los estados llegan con jitter
// (WiFi saturado o en ahorro de energía), para que la imagen no se congele y brinque. Baja solo si la red mejora.
const DELAY_MIN = 55, DELAY_MAX = 180;
// Resolución dinámica: si la PC no alcanza ~45 fps, baja la densidad de píxeles (y la sube cuando sobra).
const PR_MIN = 0.6, PR_STEP = 0.15;

export class Renderer {
  constructor(canvas, platesEl) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.prMax = Math.min(1.5, window.devicePixelRatio || 1);
    this.pr = this.prMax;
    this.renderer.setPixelRatio(this.pr);
    this.perf = { ema: 16, slow: 0, fast: 0, last: performance.now() };
    this.delay = 70;
    this.late = [];
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#14151f');
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
    this.follow = new FollowCamera(this.camera);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#3a3f58', 2.1));
    const sun = new THREE.DirectionalLight('#ffffff', 1.5);
    sun.position.set(-6, 12, 8);
    this.scene.add(sun);

    this.effects = new Effects(this.scene);
    this.map = null;
    this.mapGroup = null;
    this.types = new Map();
    this.charById = new Map();
    this.infoById = new Map();
    this.models = new Map();     // playerId -> modelo
    this.objModels = new Map();  // uid -> modelo de objeto
    this.plates = new Nameplates(platesEl);
    this.buf = [];
    this.offset = null;
    this.lastPos = new Map();
    this.clock = new THREE.Clock();
    this.active = false;
    this.tmp = new THREE.Vector3();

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

  buildMatch({ map, objectTypes, teams, npcs }) {
    this.clearMatch();
    for (const c of npcs || []) this.charById.set(c.id, c);   // drones y Ultron (misiones)
    this.teams = teams || null;
    this.map = map;
    this.types = new Map(objectTypes.map((t) => [t.id, t]));
    const g = new THREE.Group();
    const lam = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });

    const ground = new THREE.Mesh(new THREE.BoxGeometry(map.width, 1, map.depth), lam('#2b2e42'));
    ground.position.y = -0.5;
    g.add(ground);
    if (map.suelo) {
      // Suelo con texturas: base + zonas (carretera, cemento…) en capas, cada una repetida cada "metros".
      const S = map.suelo;
      const base = new THREE.Mesh(new THREE.PlaneGeometry(map.width, map.depth), groundMaterial(S.base, map.width, map.depth, S.metros));
      base.rotation.x = -Math.PI / 2;
      base.position.y = 0.001;
      g.add(base);
      S.zonas.forEach((z, i) => {
        const w = Math.min(z.w, map.width), d = Math.min(z.d, map.depth);
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), groundMaterial(z.tipo, w, d, S.metros, i + 1));
        m.rotation.x = -Math.PI / 2;
        m.position.set(z.x, 0.002 + i * 0.0005, z.z);
        g.add(m);
      });
    } else {
      const grid = new THREE.GridHelper(Math.max(map.width, map.depth), Math.max(map.width, map.depth) / 2, '#3a3f58', '#33374d');
      grid.position.y = 0.01;
      grid.scale.set(map.width / Math.max(map.width, map.depth), 1, map.depth / Math.max(map.width, map.depth));
      g.add(grid);
    }
    const wallMat = map.suelo ? tiledMaterial({ archivo: '/assets/terrain/cemento.jpg', metros: 3 }) : lam('#1f2130');
    const t = 0.5, h = 0.8;
    for (const [w, d, x, z] of [
      [map.width + t * 2, t, 0, -map.depth / 2 - t / 2], [map.width + t * 2, t, 0, map.depth / 2 + t / 2],
      [t, map.depth, -map.width / 2 - t / 2, 0], [t, map.depth, map.width / 2 + t / 2, 0],
    ]) {
      const m = new THREE.Mesh(map.suelo ? tiledBoxGeometry(w, h, d, 3) : new THREE.BoxGeometry(w, h, d), wallMat);
      m.position.set(x, h / 2, z);
      g.add(m);
    }
    this.scene.add(g);
    this.mapGroup = g;
    this.active = true;
    if (map.suelo && map.suelo.calles !== false) this.buildRoads(map);
  }

  // Calles con los módulos del paquete de Pablo sobre las zonas "carretera": cruces donde se juntan dos calles
  // y rectas en medio (con paso peatonal junto a cada cruce). Planas, encima de la textura, sin colisión.
  async buildRoads(map) {
    const roads = map.suelo.zonas.filter((z) => z.tipo === 'carretera');
    if (!roads.length) return;
    let src; try { src = await glbScene('/assets/objects/calle/calles.glb'); } catch { return; }
    if (this.map !== map) return;
    const piece = {}; src.traverse((o) => { if (o.isMesh) piece[o.name] = o; });
    if (!piece.recta || !piece.cruce) return;
    const g = new THREE.Group(); g.name = 'calles';
    const mat = piece.recta.material.clone(); Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -12 });
    // pieza (1 de ancho en x, "largo" en z) -> rectángulo (cx, cz) de ancho W y largo L; horiz = la calle va a lo largo de x
    const put = (name, cx, cz, W, L, horiz, flip) => {
      const m = new THREE.Mesh(piece[name].geometry, mat);
      const len = name === 'recta' || name === 'paso' ? 1.5 : 1;
      m.scale.set(W, 1, L / len);
      m.rotation.y = (horiz ? Math.PI / 2 : 0) + (flip ? Math.PI : 0);
      m.position.set(cx, 0.006, cz);
      m.updateMatrix(); parts.push(m.geometry.clone().applyMatrix4(m.matrix));
    };
    const parts = [];
    const hw = map.width / 2, hd = map.depth / 2;
    for (const r of roads) {
      const horiz = r.w >= r.d, W = Math.min(horiz ? r.d : r.w, horiz ? map.depth : map.width);
      const c0 = horiz ? r.x : r.z, along = horiz ? r.w : r.d, lim = horiz ? hw : hd;
      const a0 = Math.max(-lim, c0 - along / 2), a1 = Math.min(lim, c0 + along / 2);
      // Cruces con las calles perpendiculares.
      const cross = roads.filter((o) => o !== r && (o.w >= o.d) !== horiz).map((o) => {
        const oc = horiz ? o.x : o.z, ow = horiz ? o.w : o.d, oa = horiz ? o.z : o.x, ol = horiz ? o.d : o.w;
        const me = horiz ? r.z : r.x;
        return Math.abs(oa - me) <= ol / 2 && oc >= a0 && oc <= a1 ? { c: oc, half: ow / 2 } : null;
      }).filter(Boolean).sort((p, q) => p.c - q.c);
      const me = horiz ? r.z : r.x;
      if (horiz) for (const c of cross) put('cruce', c.c, me, W, c.half * 2, true);   // cada cruce una vez (desde la horizontal)
      // Tramos entre cruces.
      let s = a0;
      const cuts = [...cross.map((c) => [c.c - c.half, c.c + c.half]), [a1, a1]];
      for (const [e, next] of cuts) {
        const len = e - s;
        if (len > 0.3) {
          const n = Math.max(1, Math.round(len / (1.5 * W))), seg = len / n;
          for (let i = 0; i < n; i++) {
            const mid = s + seg * (i + 0.5);
            const nearEnd = i === n - 1 && e < a1, nearStart = i === 0 && s > a0;
            const name = (nearEnd || nearStart) && piece.paso ? 'paso' : 'recta';
            // El paso peatonal del módulo está en su extremo -z: se gira para que quede junto al cruce.
            const flip = horiz ? nearStart : nearEnd;
            put(name, horiz ? mid : me, horiz ? me : mid, W, seg, horiz, flip);
          }
        }
        s = next;
      }
    }
    // Todo en una sola malla: una llamada de dibujo para todas las calles.
    const merged = mergeGeometries(parts.map((q) => { for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q; }));
    parts.forEach((q) => q.dispose());
    if (merged) g.add(new THREE.Mesh(merged, mat));
    this.scene.add(g);
    this.roadGroup = g;
  }

  clearMatch() {
    if (this.mapGroup) { this.scene.remove(this.mapGroup); disposeModel({ group: this.mapGroup }); this.mapGroup = null; }
    if (this.roadGroup) { this.scene.remove(this.roadGroup); this.roadGroup.children[0]?.geometry.dispose(); this.roadGroup = null; }
    for (const m of this.models.values()) { this.scene.remove(m.group); disposeModel(m); }
    for (const m of this.objModels.values()) { this.scene.remove(m.group); disposeModel(m); }
    this.models.clear();
    this.objModels.clear();
    this.effects.clear();
    this.plates.clear();
    for (const e of this.flags?.values() || []) { this.scene.remove(e.g, e.base); disposeModel({ group: e.g }); e.base.geometry.dispose(); }
    this.flags = new Map();
    this.buf = [];
    this.offset = null;
    this.follow.ready = false;
    this.active = false;
  }

  pushSnapshot(s) {
    const now = performance.now();
    const d = now - s.st;
    if (this.offset === null || d < this.offset || d - this.offset > 250) this.offset = d;
    else this.offset += (d - this.offset) * 0.02;
    // Jitter: qué tan tarde llegó este estado respecto al más puntual; el retraso cubre el 95 % de los casos.
    this.late.push(d - this.offset);
    if (this.late.length > 90) this.late.shift();
    if (this.late.length >= 15) {
      const q = [...this.late].sort((x, y) => x - y)[Math.floor(this.late.length * 0.95)];
      const want = Math.max(DELAY_MIN, Math.min(DELAY_MAX, 40 + q));
      this.delay += (want - this.delay) * (want > this.delay ? 0.3 : 0.02);   // sube rápido, baja despacio
    }
    this.buf.push(s);
    if (this.buf.length > 40) this.buf.shift();
  }

  // Estado interpolado a "ahora - retraso".
  sample() {
    if (!this.buf.length) return null;
    const target = performance.now() - this.offset - this.delay;
    let a = this.buf[0], b = null;
    for (let i = this.buf.length - 1; i >= 0; i--) {
      if (this.buf[i].st <= target) { a = this.buf[i]; b = this.buf[i + 1] || null; break; }
    }
    if (!b) return { cur: a, prev: null, alpha: 0 };
    const alpha = Math.min(1, (target - a.st) / Math.max(1, b.st - a.st));
    return { cur: b, prev: a, alpha };
  }

  loop() {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    if (!this.active) return;
    this.adaptResolution();
    const time = this.clock.elapsedTime;
    const smp = this.sample();
    const points = [];
    const see = [];   // personajes que deben verse a través de los objetos (héroes primero)

    if (smp) {
      const { cur, prev, alpha } = smp;
      const prevP = prev && new Map(prev.p.map((x) => [x.id, x]));
      const prevO = prev && new Map(prev.o.map((x) => [x.u, x]));
      const prevJ = prev && new Map(prev.j.map((x) => [x.u, x]));
      const { width: w, height: h } = this.canvas.getBoundingClientRect();

      // Jugadores
      const seen = new Set();
      for (const s of cur.p) {
        const ch = this.charById.get(s.c);
        const info = this.infoById.get(s.id);
        if (!ch) continue;
        seen.add(s.id);
        let m = this.models.get(s.id);
        if (!m) {
          m = createCharacterModel(ch, info?.color || (ch.npc ? '#ef233c' : '#ffffff'));
          this.scene.add(m.group);
          this.models.set(s.id, m);
          if (info) this.plates.sync(s.id, info);
        }
        const p = prevP?.get(s.id);
        const x = lerp(p?.x, s.x, alpha), y = lerp(p?.y, s.y, alpha), z = lerp(p?.z, s.z, alpha);
        const last = this.lastPos.get(s.id);
        const step = last ? Math.hypot(x - last.x, z - last.z) : 0;
        // Con la palanca suelta no corre aunque la posición interpolada todavía avance un poco.
        const moving = s.st === 'wall' ? !!s.in : s.in ? step > 0.0005 : (s.in === undefined && !m.ch?.controles && step > 0.003);
        const speed = dt > 0 ? step / dt : 0;
        this.lastPos.set(s.id, { x, z });
        m.group.position.set(x, y, z);
        poseCharacter(m, { ...s, y, moving, speed }, time, dt);
        const sc = s.bs || 1;                       // modo jefe: el jefe es más grande
        if (m.group.scale.x !== sc) m.group.scale.setScalar(sc);
        m.group.visible = !s.out;                   // héroe sin vidas: fuera de la partida

        const hidden = s.fx & FX.hidden;
        this.effects.syncLine(s.id, { x, y: y + ch.height * 0.65, z }, hidden ? null : s.ln, s.lc || ch.lineColor);
        if (!hidden && !(ch.npc && !s.bs)) points.push({ x, y, z });   // la cámara sigue a los héroes (y al jefe), no a cada dron
        if (!hidden && !s.out && s.st !== 'ko') see[ch.npc ? 'push' : 'unshift']({ x, y, z, h: ch.height * sc });
        this.tmp.set(x, y + ch.height * sc + 0.55, z);
        this.plates.update(s.id, this.tmp, this.camera, w, h, s.hp, s.mhp, s.st === 'ko', !hidden && !s.out && (info?.connected ?? true));
      }
      for (const [id, m] of this.models) {
        if (!seen.has(id)) { this.scene.remove(m.group); disposeModel(m); this.models.delete(id); this.plates.remove(id); this.effects.removeLine(id); }
      }

      // Objetos
      const seenO = new Set();
      for (const o of cur.o) {
        const type = this.types.get(o.t);
        if (!type) continue;
        seenO.add(o.u);
        let m = this.objModels.get(o.u);
        if (!m) { m = createObjectModel(type); this.scene.add(m.group); this.objModels.set(o.u, m); }
        const q = prevO?.get(o.u);
        const dead = o.s & 1, open = o.s & 2;
        const sink = open ? -(type.h - 0.15) : 0;
        m.group.position.set(lerp(q?.x, o.x, alpha), lerp(q?.y, o.y, alpha) + sink, lerp(q?.z, o.z, alpha));
        if (m.glb) m.group.visible = objectStage(m, o.h, dead);   // modelo con etapas: el daño se ve en el modelo
        else {
          m.group.visible = !dead;
          m.mat.opacity = open ? 0.5 : 1;
          m.mat.color.copy(m.base).multiplyScalar(0.55 + 0.45 * (o.h / 100)); // se oscurece con el daño
        }
        if (m.cracks.length) { m.cracks[0].visible = o.h < 66; m.cracks[1].visible = o.h < 33; }
        if (m.plateGlow) { const on = o.s & 8; m.plateGlow.material.color.set(on ? '#ffd60a' : type.accent || '#90e0ef'); m.mesh.position.y = on ? -type.h * 0.6 : 0; }
      }
      for (const [u, m] of this.objModels) if (!seenO.has(u)) { this.scene.remove(m.group); disposeModel(m); this.objModels.delete(u); }

      this.syncFlags(cur.m?.fl, time);
      this.effects.syncProjectiles(cur.j, prevJ, alpha);
      this.effects.syncAreas(cur.ar, time);
    }

    this.effects.update(dt);
    this.follow.update(points, this.map, dt);
    updateSeeThrough(this.camera, this.renderer, see);
    this.renderer.render(this.scene, this.camera);
  }

  // Captura la bandera: base (aro) y bandera de cada equipo. La que lleva un jugador se dibuja en su espalda.
  syncFlags(list, time) {
    if (!list) return;
    if (!this.flags) this.flags = new Map();
    for (const f of list) {
      let e = this.flags.get(f.t);
      const color = this.teamColor(f.t);
      if (!e) {
        const g = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), new THREE.MeshLambertMaterial({ color: '#dee2e6' }));
        pole.position.y = 1.3;
        const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.75), new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
        cloth.position.set(0.62, 2.2, 0);
        g.add(pole, cloth);
        const base = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.1, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
        base.rotation.x = -Math.PI / 2;
        base.position.set(f.hx, 0.03, f.hz);
        this.scene.add(g, base);
        e = { g, cloth, base };
        this.flags.set(f.t, e);
      }
      e.g.visible = !f.c;   // portada: la dibuja el modelo del jugador
      e.g.position.set(f.x, f.y, f.z);
      e.cloth.rotation.y = Math.sin(time * 3) * 0.3;
      e.base.material.opacity = f.d ? 0.25 + 0.25 * Math.abs(Math.sin(time * 4)) : 0.6;
    }
  }

  teamColor(id) { return this.teams?.find((t) => t.id === id)?.color || '#ffffff'; }

  // Eventos de la simulación que solo son visuales (escombros, chispas).
  onEvent(e) {
    if (!this.active) return;
    if (e.kind === 'break' && e.x !== undefined) this.effects.debris(e);
    else if ((e.kind === 'counter' || e.kind === 'block' || e.kind === 'dodge' || e.kind === 'passive' || e.kind === 'identity' || e.kind === 'autoEvade' || e.kind === 'barrier') && e.target) {
      const m = this.models.get(e.target);
      if (m) this.effects.spark(m.group.position, m.h, e.kind);
    }
  }

  // Mide el tiempo entre cuadros y ajusta la resolución interna.
  adaptResolution() {
    const p = this.perf, now = performance.now(), ft = Math.min(100, now - p.last);
    p.last = now;
    if (document.hidden) return;
    p.ema += (ft - p.ema) * 0.05;
    p.slow = p.ema > 22 ? p.slow + 1 : 0;
    p.fast = p.ema < 13 ? p.fast + 1 : 0;
    let pr = this.pr;
    if (p.slow > 90 && pr > PR_MIN) { pr = Math.max(PR_MIN, pr - PR_STEP); p.slow = 0; }
    else if (p.fast > 600 && pr < this.prMax) { pr = Math.min(this.prMax, pr + PR_STEP); p.fast = 0; }
    if (pr !== this.pr) { this.pr = pr; this.renderer.setPixelRatio(pr); this.resize(); }
  }

  // Compila los shaders de los modelos antes de la partida (evita el tirón del primer cuadro de cada personaje).
  // Personajes y modelos de objetos (edificios, calle): se descargan, compilan y suben a la GPU en el lobby.
  async prewarm(urls, objectUrls = []) {
    const scene = new THREE.Scene();
    scene.add(...this.scene.children.filter((o) => o.isLight).map((l) => l.clone()));
    for (const u of urls) {
      try { const g = await loadRig(u); scene.add(SkeletonUtils.clone(g.scene)); } catch { /* el modelo avisa al cargar */ }
    }
    for (const u of objectUrls) {
      try { const r = await glbModel({ modelo: { archivo: u }, h: 0 }); seeThroughObject(r.group); r.group.traverse((o) => { o.visible = true; }); scene.add(r.group); } catch { /* avisa al cargar */ }
    }
    try { await this.renderer.compileAsync(scene, this.camera); } catch { this.renderer.compile(scene, this.camera); }
    // Sube las texturas a la GPU desde ya.
    scene.traverse((o) => { for (const mt of [].concat(o.material || [])) for (const k of ['map', 'normalMap', 'emissiveMap']) if (mt[k]) this.renderer.initTexture(mt[k]); });
  }

  // Estado para el panel de diagnóstico (tecla D).
  stats() { return { fps: Math.round(1000 / this.perf.ema), delay: Math.round(this.delay), jitter: Math.round(this.late.length ? Math.max(...this.late) : 0), pr: this.pr.toFixed(2) }; }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}

function lerp(a, b, t) { return a === undefined ? b : a + (b - a) * t; }
