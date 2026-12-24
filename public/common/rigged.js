// Personajes con modelo (GLB riggeado) con sus propias animaciones dentro del GLB.
//   "modelo": {
//     "textura": "<id>"              -> /assets/characters/textures/<id>.png (UV compartido)
//     "estilo": "spi" | "cap" | "bp" | "mrf"   -> juego de animaciones base (quieto, correr, salto)
//     "animaciones": { "<estado>": "<clip>" }, "velocidades": { "<clip>": factor }   (opcional, ganan sobre lo de abajo)
//     "extras": [ { "tipo": "escudo"|"capa"|"cola"|"baston"|"flamas", "color": "#hex", "solo": "<identidad>", "sin": "<identidad>" } ]
//   }
// Cada movimiento puede traer "anim": "spi/golpe", "cap/lanzar", "bp/voltereta", "mrf/empuje"… (clip de la biblioteca).
// Si falta, se usa la animación registrada para el tipo de acción y, si tampoco hay, "golpe".
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const cache = new Map();
const texCache = new Map();
const ONCE = new Set(['ko', 'down', 'dodge', 'back', 'punch', 'sweep', 'dive', 'air', 'cast', 'fly', 'ride', 'hurt', 'move']);
export const TEXTURES = '/assets/characters/textures/';
// Biblioteca de animaciones opcional ("modelo.biblioteca": GLB con clips para reajustar a este esqueleto).
export const LIBRARY = null;
const retargeted = new Map();   // url del modelo -> clips con la cadera escalada a ese esqueleto

// Clips de la biblioteca para un modelo con malla propia (Juggernaut, Gambito): mismos nombres de hueso,
// solo cambia la altura de la cadera. Si el esqueleto tiene otra postura de reposo (Biped de Abominación,
// userData.retarget), cada rotación se pasa a sus ejes: q' = (Rt_padre⁻¹·Rs_padre) · q · (Rs⁻¹·Rt), con R = rotación
// mundial de reposo de cada hueso. Las animaciones propias del GLB se agregan tal cual.
function restWorld(scene) {
  scene.updateMatrixWorld(true);
  const inv = scene.matrixWorld.clone().invert(), out = {};
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3();
  scene.traverse((o) => {
    if (!o.isBone) return;
    const q = new THREE.Quaternion(); m.multiplyMatrices(inv, o.matrixWorld).decompose(p, q, s);
    const pq = new THREE.Quaternion(), pm = new THREE.Matrix4(); if (o.parent) { pm.multiplyMatrices(inv, o.parent.matrixWorld); pm.decompose(p, pq, s); }
    const wp = new THREE.Vector3().setFromMatrixPosition(m.multiplyMatrices(inv, o.matrixWorld));
    out[o.name] = { w: q, pw: pq, pm, wp };
  });
  return out;
}
function clipsFor(url, model, lib) {
  if (url === LIBRARY || !lib) return model.animations;
  if (retargeted.has(url)) return retargeted.get(url);
  const hips = (root) => { let h = null; root.traverse((o) => { if (!h && o.isBone && /Hips$/.test(o.name)) h = o; }); return h; };
  const hm = hips(model.scene), hl = hips(lib.scene);
  const k = hm && hl && hl.position.y ? hm.position.y / hl.position.y : 1;
  const name = hm ? hm.name : 'mixamorigHips';
  let rt = false; model.scene.traverse((o) => { if (o.userData?.retarget) rt = true; });
  const S = rt && restWorld(lib.scene), T = rt && restWorld(model.scene);
  const a = new THREE.Quaternion(), b = new THREE.Quaternion(), q = new THREE.Quaternion(), v = new THREE.Vector3();
  const out = lib.animations.map((c) => {
    const n = c.clone();
    n.tracks = n.tracks.filter((t) => {
      const [bone, prop] = t.name.split('.');
      if (rt) {
        const s = S[bone], tg = T[bone];
        if (!s || !tg) return false;   // huesos que el modelo no tiene
        a.copy(tg.pw).invert().multiply(s.pw);           // Rt_padre⁻¹·Rs_padre
        if (prop === 'quaternion') {
          b.copy(s.w).invert().multiply(tg.w);           // Rs⁻¹·Rt
          for (let i = 0; i < t.values.length; i += 4) {
            q.fromArray(t.values, i); q.premultiply(a).multiply(b).toArray(t.values, i);
          }
        } else if (prop === 'position' && /Hips$/.test(bone)) {
          // En el espacio de cada modelo (sirve aunque la cadera tenga escala o ejes girados, p. ej. el meca de 3ds Max):
          // posición de la biblioteca -> mundo de la biblioteca -> escala por altura de cadera -> espacio del padre del modelo.
          const kw = s.wp.y ? tg.wp.y / s.wp.y : 1, inv = tg.pm.clone().invert();
          for (let i = 0; i < t.values.length; i += 3) { v.fromArray(t.values, i).applyMatrix4(s.pm).multiplyScalar(kw).applyMatrix4(inv).toArray(t.values, i); }
          t.name = name + '.position';
        } else return false;
        return true;
      }
      if (t.name.endsWith('Hips.position')) { t.name = name + '.position'; for (let i = 0; i < t.values.length; i++) t.values[i] *= k; }
      return true;
    });
    return n;
  });
  out.push(...model.animations);
  retargeted.set(url, out);
  return out;
}

// Clip de la biblioteca a partir del nombre corto del JSON ("cap/lanzar" -> "cap_lanzar", "spi/golpe" -> "golpe").
export const clipName = (a) => (!a ? null : a.startsWith('spi/') ? a.slice(4) : a.replace('/', '_'));

// Estados -> clip por defecto. Los de estilo (quieto/correr/salto) cambian según "estilo".
const DEFAULTS = {
  ko: 'ko', down: 'caida', dodge: 'bp_voltereta', back: 'bp_voltereta', punch: 'golpe', sweep: 'barrida', dive: 'picada',
  zip: 'columpio', cast: 'disparo', dash: 'bp_impulso', hurt: 'cap_recibir', fly: 'cap_salto', ride: 'cap_agachado',
  guard: 'cap_guardia', elastic: 'mrf_empuje', brace: 'cap_guardia', counter: 'cap_guardia', grab: 'disparo', drain: 'mrf_empuje',
  leap: 'bp_saltoAtaque', teleport: 'bp_voltereta', blink: 'bp_giro', charge: 'bp_impulso', glide: 'cap_agachado',
  bombRun: 'correr', dance: 'cap_combo', flat: 'caida', move: 'golpe',
  rush: 'jug_embestida', strike: 'cont_directo', flurry: 'cont_rafaga', lift: 'jug_lanzar', reflect: 'cont_guardia', fuse: 'cont_mareado',
  held: 'cont_aturdido', carryBody: 'cap_quieto', slowDodge: 'cont_esquivaAtras',
};
const STYLES = {
  spi: { idle: 'quieto', run: 'correr', air: 'salto' },
  cap: { idle: 'cap_quieto', run: 'cap_correr', air: 'cap_salto' },
  bp: { idle: 'bp_quieto', run: 'bp_correr', air: 'bp_salto' },
  mrf: { idle: 'mrf_quieto', run: 'correr', air: 'salto' },
};
// Velocidad de cada clip (las animaciones de Mixamo duran más que las acciones del juego).
const SPEEDS = {
  golpe: 2.4, barrida: 2.5, picada: 1.6, caida: 2, salto: 1.2, disparo: 2, columpio: 1.4, ko: 1.6, guardia: 1.5,
  bp_voltereta: 3.6, cap_recibir: 2.2, cap_salto: 1.1, cap_ko: 1.3, bp_salto: 1.6,
};
const ACTION_TIME = 0.7;
const RECENTER = new Set(['held', 'tied', 'spun', 'down', 'ko', 'hurt']);   // duración típica de una acción: los clips de movimientos se ajustan a ella

// Textura de fuego de Pablo (llamas del cuerpo y de la cabeza).
let fireTex = null;
export function fireTexture() {
  if (!fireTex) { fireTex = new THREE.TextureLoader().load('/assets/fx/fuego.png'); fireTex.colorSpace = THREE.SRGBColorSpace; }
  return fireTex;
}

export function loadRig(url) {
  if (!cache.has(url)) cache.set(url, new GLTFLoader().loadAsync(url));
  return cache.get(url);
}

function loadTexture(id) {
  if (!id) return null;
  if (!texCache.has(id)) {
    const t = new THREE.TextureLoader().load(TEXTURES + id + '.png', undefined, undefined, () => console.warn('Falta la textura', id));
    t.colorSpace = THREE.SRGBColorSpace;   // pintada con el UV del OBJ (flipY normal)
    texCache.set(id, t);
  }
  return texCache.get(id);
}

export class RigAnimator {
  constructor(gltf, modelo, height, ch = null, lib = null) {
    this.modelo = modelo;
    this.ch = ch;
    this.root = SkeletonUtils.clone(gltf.scene);
    const box = new THREE.Box3().setFromObject(this.root);
    this.unit = box.max.y - box.min.y;   // altura del modelo en sus unidades (para medir los adornos)
    const s = height / Math.max(0.01, this.unit);
    this.root.scale.setScalar(s);
    this.root.position.y = -box.min.y * s;
    this.baseY = this.root.position.y; this.baseScale = this.root.scale.y;
    if (modelo.ancho) { this.root.scale.x *= modelo.ancho; this.root.scale.z *= modelo.ancho; }   // Hulk/Abominación más corpulentos
    this.bones = {};
    this.root.traverse((o) => {
      if (o.isBone) this.bones[o.name.replace('mixamorig', '')] = o;
      if (o.isMesh) { o.frustumCulled = false; o.material = o.material.clone(); this.material = o.material; }
    });
    this.baseMap = this.material.map;
    if (modelo.textura) this.setTexture(modelo.textura);
    for (const idt of Object.values(ch?.identities || {})) loadTexture(idt.textura);   // precarga
    this.mixer = new THREE.AnimationMixer(this.root);
    this.clips = new Map(clipsFor(modelo.archivo, gltf, lib).map((c) => [c.name, c]));
    // "clip@t": el clip recortado hasta t segundos (p. ej. una caída cuyo último cuadro vuelve a estar de pie).
    for (const v of Object.values(modelo.animaciones || {}).flat()) {
      const m = typeof v === 'string' && v.match(/^(.+)@([\d.]+)$/);
      if (m && this.clips.has(m[1]) && !this.clips.has(v)) { const c = this.clips.get(m[1]).clone(); c.name = v; c.trim(0, +m[2]); c.duration = +m[2]; this.clips.set(v, c); }
    }
    this.anims = { ...DEFAULTS, ...(STYLES[modelo.estilo] || STYLES.spi), ...(modelo.animaciones || {}) };
    this.moves = ch?.moves || {};
    this.current = null;
    this.state = null;
    this.lastAt = 0;
    this.extras = buildExtras(this, modelo.extras || []);
    this.setIdentity(null);
  }

  setTexture(id) {
    const t = id ? loadTexture(id) : this.baseMap;
    if (t && this.material.map !== t) { this.material.map = t; this.material.needsUpdate = true; }
  }

  // Cambio de identidad (Moon Knight -> Mr. Knight): otra textura, otra tabla de movimientos, otros adornos.
  setIdentity(idt) {
    this.identity = idt?.id || null;
    this.setTexture(idt?.textura || this.modelo.textura);
    this.moves = idt?.moves || this.ch?.moves || {};
    for (const e of this.extras) e.obj.visible = e.solo ? e.solo === this.identity : e.sin ? e.sin !== this.identity : true;
  }

  // s: snapshot del jugador; fx: banderas (FX de shapes.js, se pasan ya decodificadas en flags).
  update(s, moving, dt, speed = 0, flags = {}) {
    if (this.ch?.controles === 2) return this.updateV2(s, moving, dt, speed, flags);
    let state, clip;
    const st = s.st;
    if (st === 'ko') state = 'ko';
    else if (flags.down) state = 'down';
    else if (st === 'ride') state = 'ride';
    else if (st === 'select') state = this.clips.has(this.anims.select) ? 'select' : 'idle';   // pose de selección (teléfono)
    else if (st === 'dodge' && s.rs) state = 'slowDodge';   // pesados: paso corto en vez de voltereta
    else if (st && st !== 'idle' && st !== 'air') {
      const anim = s.mv && this.moves[s.mv]?.anim;
      if (anim && this.clips.has(clipName(anim))) { state = 'mv:' + s.mv; clip = clipName(anim); }
      else state = st;
    } else if (flags.fly) state = 'fly';
    else if (flags.stun) state = 'hurt';
    else if (st === 'air') state = 'air';
    else state = moving ? 'run' : 'idle';
    if (!clip) clip = this.anims[state] || (state === 'ko' || state === 'down' ? null : ACTION(state) ? this.anims.move : null) || this.anims.idle;
    // Misma acción repetida (el tiempo de acción vuelve a empezar): se reinicia el clip.
    const restarted = (s.at ?? 0) + 0.02 < this.lastAt && state.startsWith('mv:');
    this.lastAt = s.at ?? 0;
    if (state !== this.state || clip !== this.clipNow || restarted) this.play(state, clip);
    if (this.current && state === 'run') this.current.timeScale = this.speedOf(clip) * Math.max(0.6, Math.min(1.6, speed / 6));
    if (this.extras.flames) this.extras.flames.tick(dt);
    for (const e of this.extras) if (e.cape) hangCape(e.obj, this.root);
    if (!flags.freeze) this.mixer.update(dt);   // congelado: la pose se queda quieta
  }

  // ---------- personajes de la Fase 7 (controles 2, animaciones propias por nombre) ----------
  // modelo.animaciones: lean, sit, sitLoop (espera), idle, idleLong, run, walk, stop, jump, doubleJump, guard, guardHit, hurt, spun, tied, held, down,
  // ko, select, ready, start. Movimientos: "anim", "anims" (cadena de B) o "animSeq" [inicio, bucle, final].
  updateV2(s, moving, dt, speed, flags) {
    const A = this.anims, st = s.st;
    const has = (n) => n && this.clips.has(n);
    const t = this.v2 ||= { idleT: 0, runT: 0, stopT: -1, prev: null, tail: null, hitT: 0, sitT: 0 };
    let key, clip, once = false, sitOff = 0;
    if (flags.flash) t.hitT = 0.35; else t.hitT = Math.max(0, t.hitT - dt);
    // Final de una habilidad con [inicio, bucle, final]: el final se ve al terminar la acción.
    if (t.prevMove && (!s.mv || s.mv !== t.prevMove.key) && t.prevMove.end && has(clipName(t.prevMove.end))) t.tail = { clip: clipName(t.prevMove.end), left: Math.min(0.9, this.clips.get(clipName(t.prevMove.end)).duration) };
    const mv = st && !['idle', 'air', 'guard', 'ko', 'held', 'select', 'ready', 'start', 'wall'].includes(st) && s.mv ? this.moves[s.mv] : null;
    t.prevMove = mv ? { key: s.mv, end: mv.animSeq?.[2] } : null;
    if (mv || st === 'ko' || st === 'held') t.tail = null;
    if (st === 'ko') { key = 'ko'; clip = A.ko; once = true; }
    else if (st === 'select' || st === 'ready' || st === 'start') {
      key = st; once = st !== 'select';
      clip = st === 'ready' && has(A.ready) && (s.at ?? 0) < this.clips.get(A.ready).duration ? A.ready : st === 'start' ? A.start : A.select;
      if (clip === A.select) { key = 'select'; once = false; }
    }
    else if (st === 'held') { key = 'held'; clip = A.held; }
    else if (st === 'wall') { key = 'wall'; clip = has(A.wall) ? A.wall : A.walk || A.run; }   // caminando sobre la pared
    else if (flags.down) { key = 'down'; clip = A.down; once = true; }
    else if (st === 'guard') { key = t.hitT > 0 ? 'guardHit' : 'guard'; clip = t.hitT > 0 && has(A.guardHit) ? A.guardHit : A.guard; once = true; }
    else if (mv) {
      const seq = mv.animSeq;
      if (mv.anims?.length) clip = clipName(mv.anims[(s.ci ?? 0) % mv.anims.length]);
      else if (seq) {
        const c0 = clipName(seq[0]), d0 = has(c0) ? this.clips.get(c0).duration / this.speedOf(c0) : 0;
        if ((s.at ?? 0) < d0 || !seq[1]) clip = c0;
        else if (seq[1].includes('|')) {   // bucle alternado "a|b" (columpio de Spiderman: power_15 y power_16)
          const parts = seq[1].split('|').map(clipName), dl = has(parts[0]) ? this.clips.get(parts[0]).duration : 0.8;
          clip = parts[Math.floor(((s.at ?? 0) - d0) / dl) % parts.length];
        } else clip = clipName(seq[1]);
        once = clip === c0 || seq[1]?.includes('|');
      } else clip = clipName(mv.anim);
      if (!has(clip)) clip = A.move || A.idle;
      key = 'mv:' + s.mv + ':' + clip + ':' + (s.ci ?? '');
      if (mv.anims?.length || !seq) once = true;
    }
    else if (s.sp && has(A.spun)) { key = 'spun'; clip = A.spun; }
    else if (flags.root && has(A.tied)) { key = 'tied'; clip = A.tied; }
    else if ((flags.stun || t.hitT > 0) && has(A.hurt)) { key = 'hurt'; clip = (s.spun && has(A.spun)) ? A.spun : A.hurt; once = true; }
    else if (flags.fly && has(A.fly)) { key = moving && has(A.flyMove) ? 'flyMove' : 'fly'; clip = key === 'flyMove' ? A.flyMove : A.fly; }   // vuelo (Strange)
    else if (st === 'air' || (s.y ?? 0) - (s.gy ?? 0) > 0.25) {
      key = s.dj ? 'dj' : 'air'; clip = s.dj && has(A.doubleJump) ? A.doubleJump : A.jump || A.air; once = true;
    }
    else if (flags.prep && has(A.charge)) { key = 'charge'; clip = A.charge; }
    else if (t.tail) { key = 'tail:' + t.tail.clip; clip = t.tail.clip; once = true; t.tail.left -= dt; if (t.tail.left <= 0) t.tail = null; }
    else if (moving) { key = s.wk ? 'walk' : 'run'; clip = s.wk && has(A.walk) ? A.walk : A.run; }
    else if (s.es === 1 && has(A.lean)) { key = 'lean'; clip = A.lean; }   // espera: recargado en la pared
    else if (s.es === 2 && has(A.sit)) {   // espera: se sube y se sienta (inicio y luego bucle)
      const d = this.clips.get(A.sit).duration / this.speedOf(A.sit);
      if (t.sitT < d || !has(A.sitLoop)) { key = 'sit'; clip = A.sit; once = true; } else { key = 'sitLoop'; clip = A.sitLoop; }
      // La animación se sienta a ~1.9 m (escala del personaje): se baja o sube a la altura del objeto, poco a poco mientras sube.
      const seatAt = (this.modelo.alturaAsiento ?? 1.9) * (this.root.scale.y / this.baseScale);
      sitOff = ((s.eh ?? seatAt) - seatAt) * Math.min(1, t.sitT / Math.max(0.1, d));
    }
    else if (Array.isArray(A.esperaAzar) && t.idleT >= (this.modelo.esperaTras ?? 6) && has(A.esperaAzar[0])) {
      // Espera (Strange): una de las poses al azar, elegida cada vez que se queda quieto.
      t.pick ??= A.esperaAzar[Math.floor(Math.random() * A.esperaAzar.length)];
      key = 'bored:' + t.pick; clip = has(t.pick) ? t.pick : A.esperaAzar[0];
    }
    else if (Array.isArray(A.bored) && t.idleT >= (this.modelo.esperaTras ?? 6) && has(A.bored[0])) {
      // Espera (Venom): las poses de aburrido en orden; luego repite desde la segunda.
      const seq = A.bored.filter(has), ds = seq.map((c) => this.clips.get(c).duration);
      let tt = t.idleT - (this.modelo.esperaTras ?? 6), i = 0;
      while (tt >= ds[i]) { tt -= ds[i]; i++; if (i >= seq.length) i = Math.min(1, seq.length - 1); }
      key = 'bored' + i; clip = seq[i]; once = true;
    }
    else { key = 'idle'; clip = A.idle; }   // sin frenón ni pose de espera larga: al soltar, idle de inmediato
    t.sitT = s.es === 2 ? (t.sitT || 0) + dt : 0;
    this.root.position.y = this.baseY + sitOff;   // (recenter puede subirlo después)
    // Relojes: tiempo corriendo (para el frenón) y tiempo quieto (para la pose de espera larga).
    t.runT = key === 'run' ? t.runT + dt : key === 'stop' ? 0 : key === 'walk' ? 0 : t.runT * (key === 'idle' ? 0 : 1);
    if (t.stopT > 0) t.stopT -= dt;
    t.idleT = key === 'idle' || key === 'idleLong' || key.startsWith('bored') ? t.idleT + dt : 0;
    if (!t.idleT) t.pick = null;
    if (!has(clip)) clip = A.idle;
    const restarted = (s.at ?? 0) + 0.02 < this.lastAt && key.startsWith('mv:');
    this.lastAt = s.at ?? 0;
    if (key !== this.state || clip !== this.clipNow || restarted) this.playV2(key, clip, once);
    if (this.current && key === 'run') this.current.timeScale = Math.max(0.7, Math.min(1.5, speed / 6));
    if (this.current && key === 'wall') this.current.timeScale = moving ? 1 : 0;
    if (this.extras.flames) this.extras.flames.tick(dt);
    if (!flags.freeze) this.mixer.update(dt);
    // Animaciones de víctima (agarrado, atado, derribado…) traen el cuerpo desplazado o bajo el piso
    // (son de pareja con el atacante): se centran sobre el aro y se suben si algo queda bajo el piso.
    this.root.position.x = 0; this.root.position.z = 0;
    if (RECENTER.has(key)) this.recenter();
  }

  recenter() {
    const hips = this.bones.Hips, par = this.root.parent;
    if (!hips || !par) return;
    this.root.updateMatrixWorld(true);
    const v = this.tmpV ||= new THREE.Vector3();
    par.worldToLocal(hips.getWorldPosition(v));
    this.root.position.x -= v.x; this.root.position.z -= v.z;
    this.root.updateMatrixWorld(true);
    let minY = Infinity;
    for (const b of Object.values(this.bones)) { par.worldToLocal(b.getWorldPosition(v)); if (v.y < minY) minY = v.y; }
    if (Number.isFinite(minY)) this.root.position.y -= minY;   // lo más bajo del cuerpo queda en el piso (ni hundido ni flotando)
  }

  playV2(key, name, once) {
    this.state = key; this.clipNow = name;
    const clip = this.clips.get(name);
    if (!clip) return;
    const next = this.mixer.clipAction(clip);
    next.reset();
    next.timeScale = this.modelo.velocidades?.[name] ?? 1;
    if (once) { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; } else next.setLoop(THREE.LoopRepeat, Infinity);
    next.enabled = true; next.setEffectiveWeight(1); next.play();
    if (this.current && this.current !== next) this.current.crossFadeTo(next, key.startsWith('mv:') || key === 'idle' ? 0.06 : 0.12, false);
    this.current = next;
  }

  speedOf(name, action = false) {
    const v = this.modelo.velocidades?.[name] ?? SPEEDS[name];
    if (v) return v;
    const c = this.clips.get(name);
    return action && c ? Math.max(1, c.duration / ACTION_TIME) : 1;
  }

  play(state, name) {
    this.state = state;
    this.clipNow = name;
    const clip = this.clips.get(name);
    if (!clip) return;
    const once = ONCE.has(state) || state.startsWith('mv:') || ACTION(state);
    const next = this.mixer.clipAction(clip);
    next.reset();
    next.timeScale = this.speedOf(name, once && state !== 'ko' && state !== 'down');
    if (once) { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; } else next.setLoop(THREE.LoopRepeat, Infinity);
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    if (this.current && this.current !== next) this.current.crossFadeTo(next, once ? 0.06 : 0.15, false);
    this.current = next;
  }
}

// La capa cuelga hacia abajo (mundo) y mira hacia donde mira el personaje, aunque el torso se incline.
const _q = new THREE.Quaternion(), _p = new THREE.Quaternion();
function hangCape(cape, root) {
  root.getWorldQuaternion(_q);
  cape.parent.getWorldQuaternion(_p);
  cape.quaternion.copy(_p.invert().multiply(_q));
}

// Acciones del servidor (todo lo que no es un estado de movimiento).
const ACTION = (st) => !['idle', 'run', 'air', 'ko', 'down', 'fly', 'hurt', 'select'].includes(st);

// ---------- adornos de pocos polígonos pegados a los huesos ----------
// Medidas en fracciones de la altura del modelo (u). Ejes de hueso Mixamo: +Y a lo largo del hueso, +Z al frente.
function buildExtras(rig, list) {
  const out = [];
  const u = rig.unit;
  const mat = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide, ...extra });
  for (const e of list) {
    let obj = null, bone = null;
    if (e.tipo === 'escudo') {
      bone = rig.bones.LeftForeArm;
      const tex = new THREE.TextureLoader().load('/assets/characters/textures/escudo.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const geo = new THREE.CylinderGeometry(u * 0.13, u * 0.13, u * 0.012, 16);
      obj = new THREE.Mesh(geo, [mat('#b0b8c8'), new THREE.MeshLambertMaterial({ map: tex }), mat('#8a1f2b')]);
      obj.rotation.z = Math.PI / 2;               // de frente hacia afuera del antebrazo
      obj.position.set(u * 0.04, u * 0.08, 0);
      obj.userData.shield = true;
    } else if (e.tipo === 'capa' || e.tipo === 'gabardina') {
      bone = rig.bones.Spine2;
      const coat = e.tipo === 'gabardina';
      const w0 = u * (coat ? 0.11 : 0.09), w1 = u * (coat ? 0.19 : 0.15), len = u * (e.largo ?? (coat ? 0.68 : 0.6));
      const g = new THREE.BufferGeometry();
      // tira con 3 pliegues: hombros (arriba) -> abajo, ligeramente separada de la espalda
      const rows = 4, cols = 4, pos = [], idx = [];
      for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
        const t = r / rows, w = w0 + (w1 - w0) * t, x = (c / cols - 0.5) * 2 * w;
        const fold = (c % 2 ? 1 : -1) * u * 0.012 * t;
        pos.push(x, u * 0.08 - t * len, -u * 0.08 - t * u * 0.08 + fold);
      }
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, f = d + 1;
        idx.push(a, d, b, b, d, f);
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      obj = new THREE.Mesh(g, mat(e.color || '#f2f2ee'));
      obj.userData.cape = true;
    } else if (e.tipo === 'cola') {
      bone = rig.bones.Hips;
      const pts = [[0, 0, -0.06], [0, -0.08, -0.16], [0, -0.2, -0.24], [0.02, -0.3, -0.3], [0.03, -0.32, -0.4], [0.02, -0.25, -0.46]]
        .map(([x, y, z]) => new THREE.Vector3(x * u, y * u, z * u));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, u * 0.012, 5), mat(e.color || '#22337a'));
      const tip = new THREE.Mesh(new THREE.ConeGeometry(u * 0.035, u * 0.07, 3), mat(e.color || '#22337a'));
      tip.position.copy(pts[pts.length - 1]); tip.rotation.x = -0.8;
      obj = new THREE.Group(); obj.add(tube, tip);
    } else if (e.tipo === 'baston') {
      obj = new THREE.Group();
      for (const side of e.uno ? ['Right'] : ['Left', 'Right']) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(u * 0.012, u * 0.012, u * (e.uno ? 0.5 : 0.26), 6), mat(e.color || '#d8d8d2'));
        b.rotation.x = Math.PI / 2; b.position.set(0, u * 0.03, u * 0.03);
        rig.bones[side + 'Hand']?.add(b);
        out.push({ obj: b, solo: e.solo, sin: e.sin });
      }
      continue;
    } else if (e.tipo === 'garras') {   // Wolverine: 3 garras por mano
      for (const side of ['Left', 'Right']) {
        const g = new THREE.Group();
        for (let i = -1; i <= 1; i++) {
          const c = new THREE.Mesh(new THREE.BoxGeometry(u * 0.006, u * 0.11, u * 0.012), new THREE.MeshLambertMaterial({ color: '#d9dde3', emissive: '#555b66' }));
          c.position.set(i * u * 0.014, u * 0.1, u * 0.01);
          g.add(c);
        }
        rig.bones[side + 'Hand']?.add(g);
        out.push({ obj: g, solo: e.solo, sin: e.sin });
      }
      continue;
    } else if (e.tipo === 'pinchos') {   // Abominación: pinchos en la espalda
      bone = rig.bones.Spine1;
      obj = new THREE.Group();
      for (let i = 0; i < 5; i++) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(u * 0.014, u * 0.05, 4), mat(e.color || '#c9b458'));
        c.position.set(0, u * (0.13 - i * 0.045), -u * 0.075); c.rotation.x = -1.2;
        obj.add(c);
      }
    } else if (e.tipo === 'flamas') {
      bone = rig.bones.Head;
      obj = new THREE.Group();
      // Cabeza en llamas: sprites con la textura de fuego de Pablo.
      const cones = [];
      for (let i = 0; i < 4; i++) {
        const c = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireTexture(), transparent: true, depthWrite: false }));
        const a = (i / 4) * Math.PI * 2;
        c.position.set(Math.cos(a) * u * 0.02, u * 0.08, Math.sin(a) * u * 0.02);
        c.userData.s = u * (0.2 + (i % 2) * 0.05);
        obj.add(c); cones.push(c);
      }
      let t = 0;
      out.flames = { tick: (dt) => { t += dt; cones.forEach((c, i) => { const k = 0.85 + 0.25 * Math.abs(Math.sin(t * 7 + i * 1.7)); c.scale.set(c.userData.s, c.userData.s * k * 1.15, 1); c.material.rotation = Math.sin(t * 3 + i) * 0.2; }); } };
    }
    if (!obj || !bone) continue;
    bone.add(obj);
    out.push({ obj, solo: e.solo, sin: e.sin, shield: !!obj.userData.shield, cape: !!obj.userData.cape });
  }
  return out;
}
