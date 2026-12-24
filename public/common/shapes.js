// Modelos low poly de prototipo (personajes = cápsulas, objetos según su JSON) y su animación por estado.
// Lo usan la pantalla principal y la vista previa del teléfono.
import * as THREE from 'three';
import { fitModel, glbModel, tiledBoxGeometry, tiledMaterial } from './models.js';
import { seeThrough, seeThroughObject } from './seethrough.js';
import { loadRig, RigAnimator, fireTexture } from './rigged.js';

const FX = {
  slow: 1, root: 2, down: 4, invuln: 8, dodge: 16, prep: 32, glide: 64, flash: 128, hidden: 256, smoke: 512, stun: 1024,
  guard: 2048, dr: 4096, evade: 8192, counter: 16384, cue: 32768, ready: 65536, noShield: 131072,
  freeze: 1 << 18, burn: 1 << 19, barrier: 1 << 20, fly: 1 << 21, haste: 1 << 22, autoEvade: 1 << 23, invisible: 1 << 24,
  steel: 1 << 25, reflect: 1 << 26, ctl: 1 << 27,
};
export { FX };

const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });

export function createCharacterModel(ch, playerColor = null) {
  const r = ch.radius ?? 0.45, h = ch.height ?? 1.8;
  const group = new THREE.Group();
  const pivot = new THREE.Group();   // gira hacia donde mira (yaw)
  const tilt = new THREE.Group();    // inclinación / caer
  group.add(pivot);
  pivot.add(tilt);

  const bodyMat = lambert(ch.color, { transparent: true });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.1, h - 2 * r), 2, 8), bodyMat);
  body.position.y = h / 2;
  tilt.add(body);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, h * 0.11, r * 1.3), lambert('#1d1d2c'));
  visor.position.set(r * 0.85, h * 0.78, 0);
  tilt.add(visor);

  const fist = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), lambert('#ffffff'));
  fist.visible = false;
  tilt.add(fist);

  const board = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.9), lambert('#2d6a4f'));
  board.position.y = -0.1;
  board.visible = false;
  pivot.add(board);

  const cage = new THREE.Mesh(
    new THREE.CylinderGeometry(r + 0.25, r + 0.25, h + 0.2, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: '#f1faee', wireframe: true }),
  );
  cage.position.y = h / 2;
  cage.visible = false;
  group.add(cage);

  const slowMark = new THREE.Mesh(new THREE.TorusGeometry(r + 0.18, 0.05, 4, 16), new THREE.MeshBasicMaterial({ color: '#a8dadc' }));
  slowMark.rotation.x = Math.PI / 2;
  slowMark.visible = false;
  group.add(slowMark);

  // Fase 3: escudo (guardia / en el brazo), aura de reducción, aviso de sentido arácnido, pasiva lista,
  // carga cinética, aturdimiento.
  const hasShield = (ch.interact || []).includes('plate');
  const shieldMat = lambert('#e63946');
  const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 10), shieldMat);
  shield.rotation.z = Math.PI / 2;
  const star = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 5), lambert('#f1faee'));
  star.rotation.z = Math.PI / 2;
  const shieldG = new THREE.Group();
  shieldG.add(shield, star);
  shieldG.visible = hasShield;
  tilt.add(shieldG);

  const aura = new THREE.Mesh(new THREE.IcosahedronGeometry(Math.max(r + 0.35, h * 0.62), 1), new THREE.MeshBasicMaterial({ color: ch.color, wireframe: true, transparent: true, opacity: 0.5 }));
  aura.position.y = h / 2;
  aura.visible = false;
  group.add(aura);

  const cue = new THREE.Group();   // tres rayitas amarillas sobre la cabeza
  for (let i = -1; i <= 1; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.32, 0.07), new THREE.MeshBasicMaterial({ color: '#ffd60a' }));
    bar.position.set(i * 0.22, Math.abs(i) ? 0.0 : 0.08, 0);
    bar.rotation.z = -i * 0.5;
    cue.add(bar);
  }
  cue.position.y = h + 0.35;
  cue.visible = false;
  group.add(cue);

  const readyMark = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  readyMark.visible = false;
  group.add(readyMark);

  const kinetic = new THREE.Mesh(new THREE.TorusGeometry(r + 0.3, 0.06, 4, 20), new THREE.MeshBasicMaterial({ color: '#9d4edd', transparent: true }));
  kinetic.rotation.x = Math.PI / 2;
  kinetic.visible = false;
  group.add(kinetic);

  const stunMark = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: '#ffd166' }));
    const a = (i / 3) * Math.PI * 2;
    st.position.set(Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4);
    stunMark.add(st);
  }
  stunMark.position.y = h + 0.15;
  stunMark.visible = false;
  group.add(stunMark);

  // Anillo de color del jugador en el suelo: sirve de sombra para leer la altura del salto.
  let ring = null;
  if (playerColor) {
    ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.12, 0.07, 4, 18), new THREE.MeshBasicMaterial({ color: playerColor }));
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
  }

  // Fase 5: hielo, fuego, barrera, esquiva automática, carga (pips), bandera en la espalda y moto.
  const extra = buildStatusFx(ch, r, h, group, pivot);

  const m = { ch, r, h, group, pivot, tilt, body, bodyMat, fist, board, cage, slowMark, ring, shieldG, hasShield, aura, cue, readyMark, kinetic, stunMark, yaw: 0, squash: 1, roll: 0, lean: 0, rig: null, ...extra, idn: null };
  // Modelo riggeado (GLB): reemplaza a la cápsula cuando termina de cargar.
  if (ch.modelo) {
    // Mientras carga no se ve la cápsula (antes salía un cilindro de color); solo aparece si el modelo falla.
    body.visible = visor.visible = false;
    Promise.all([loadRig(ch.modelo.archivo), ch.modelo.biblioteca ? loadRig(ch.modelo.biblioteca) : null]).then(([gltf, lib]) => {
      if (m.disposed) return;
      m.rig = new RigAnimator(gltf, ch.modelo, h, ch, lib);
      shieldG.visible = false; m.hasShield = false;   // el modelo trae su propio escudo (adorno)
      m.rig.root.rotation.y = Math.PI / 2;   // el modelo mira a +Z; el juego usa +X como "al frente"
      m.rig.material.transparent = true;
      tilt.add(m.rig.root);   // dentro de tilt: en la pared se gira el cuerpo completo
      body.visible = visor.visible = false;
    }).catch((e) => { console.warn('No cargó el modelo de', ch.id, e); body.visible = visor.visible = true; });
  }
  return m;
}

// s: { a (ángulo en XZ), st (estado), at (tiempo de la acción), fx (banderas), moving, gy (suelo) , y }
export function poseCharacter(m, s, time, dt = 1 / 60) {
  const fx = s.fx || 0;
  const k = (rate) => Math.min(1, dt * rate);
  m.group.visible = !(fx & FX.hidden);

  // Orientación: dirección (cos a, sin a) en XZ -> rotation.y = -a
  const target = -(s.a || 0);
  let d = target - m.yaw;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  m.yaw += d * k(16);
  m.pivot.rotation.y = m.yaw;

  poseStatusFx(m, s, time, fx);
  if (m.rig) { poseRigged(m, s, time, dt, fx); return; }
  const down = s.st === 'ko' || fx & FX.down;
  m.roll += ((down ? 1 : 0) - m.roll) * k(12);
  const lean = s.st === 'dash' || s.st === 'bombRun' ? -0.45 : s.st === 'back' ? 0.35 : s.st === 'zip' || s.st === 'vault' ? -0.6
    : fx & FX.counter ? 0.25 : fx & FX.guard ? -0.12 : 0;
  m.lean += (lean - m.lean) * k(14);
  m.tilt.rotation.z = m.lean + m.roll * (Math.PI / 2) * 0.95;
  m.tilt.position.set(0, m.roll * m.r, 0);

  const rolling = s.st === 'dodge';
  const squashT = fx & FX.evade ? 0.35 : rolling ? 0.6 : fx & FX.prep ? 0.82 : 1;
  m.squash += (squashT - m.squash) * k(22);
  const bob = !s.moving && s.st === 'idle' ? Math.sin(time * 4) * 0.025 : 0;
  m.tilt.scale.set(1 + (1 - m.squash) * 0.4, m.squash + bob, 1 + (1 - m.squash) * 0.4);
  // Escudo elástico (guardia sin escudo físico): se ensancha como una pared.
  if (fx & FX.guard && !m.hasShield) m.tilt.scale.set(0.6, 1.05, 2.2 + Math.sin(time * 14) * 0.1);
  // Voltereta: gira una vuelta completa alrededor de su centro (al frente, o hacia atrás si rb).
  if (rolling) {
    const th = Math.min(1, (s.at || 0) / 0.3) * Math.PI * 2 * (s.rb ? 1 : -1);
    const c = m.h * 0.5 * m.squash;
    m.tilt.rotation.z = th;
    m.tilt.position.set(c * Math.sin(th), c - c * Math.cos(th), 0);
  }

  m.bodyMat.opacity = s.st === 'ko' ? 0.3 : fx & FX.invisible ? 0.1 : fx & FX.evade ? 0.55 : fx & FX.invuln ? (Math.sin(time * 30) > 0 ? 0.45 : 0.85) : 1;
  // Destello: blanco al recibir golpe; pulso al cargar (más rápido cuanto más cargado); blanco suave en contra.
  const charge = fx & FX.prep && s.ch ? s.ch : 0;
  if (fx & FX.flash) { m.bodyMat.emissive.set('#ffffff'); m.bodyMat.emissiveIntensity = 0.8; }
  else if (charge) { m.bodyMat.emissive.set('#ffffff'); m.bodyMat.emissiveIntensity = charge * (0.35 + 0.35 * Math.sin(time * (8 + charge * 20))); }
  else if (fx & FX.counter) { m.bodyMat.emissive.set('#ffffff'); m.bodyMat.emissiveIntensity = 0.25 + 0.15 * Math.sin(time * 18); }
  else { m.bodyMat.emissive.set('#000000'); m.bodyMat.emissiveIntensity = 0; }

  // Golpes: puño visible extendiéndose al frente.
  const atk = s.st === 'punch' ? Math.sin(Math.min(1, s.at / 0.2) * Math.PI)
    : s.st === 'sweep' ? Math.sin(Math.min(1, s.at / 0.3) * Math.PI) : 0;
  m.fist.visible = atk > 0.05;
  if (m.fist.visible) m.fist.position.set(m.r + 0.15 + atk * 0.7, s.st === 'sweep' ? 0.2 : m.h * 0.6, 0);

  m.board.visible = !!(fx & FX.glide);
  m.cage.visible = !!(fx & FX.root) && !m.rig;   // con modelo, el atrapado hace su animación (tied) en vez del cilindro
  m.slowMark.visible = !!(fx & FX.slow);
  if (m.slowMark.visible) m.slowMark.position.y = m.h * 0.5 + Math.sin(time * 6) * 0.3;
  // Escudo del Capitán: al frente en guardia, en el brazo si lo trae, oculto si lo dejó/lanzó.
  if (m.hasShield) {
    m.shieldG.visible = !(fx & FX.noShield) && s.st !== 'ko';
    if (fx & FX.guard) { m.shieldG.position.set(m.r + 0.22, m.h * 0.58, 0); m.shieldG.scale.setScalar(1.25); }
    else { m.shieldG.position.set(0, m.h * 0.55, m.r + 0.06); m.shieldG.scale.setScalar(0.85); m.shieldG.rotation.y = Math.PI / 2; }
    if (fx & FX.guard) m.shieldG.rotation.y = 0;
  }
  m.aura.visible = !!(fx & FX.dr);
  if (m.aura.visible) { m.aura.rotation.y = time * 1.2; m.aura.material.opacity = 0.35 + 0.15 * Math.sin(time * 6); }
  m.cue.visible = !!(fx & FX.cue);
  if (m.cue.visible) m.cue.position.y = m.h + 0.35 + Math.abs(Math.sin(time * 20)) * 0.08;
  m.readyMark.visible = !!(fx & FX.ready) && s.st !== 'ko';
  if (m.readyMark.visible) { m.readyMark.position.y = m.h + 0.95 + Math.sin(time * 3) * 0.06; m.readyMark.rotation.y = time * 2; m.readyMark.material.color.set(m.ch.color); }
  m.kinetic.visible = (s.kc || 0) > 0.05;
  if (m.kinetic.visible) { m.kinetic.scale.setScalar(0.8 + s.kc * 0.6); m.kinetic.position.y = 0.1 + s.kc * 0.3; m.kinetic.material.opacity = 0.4 + s.kc * 0.6; }
  m.stunMark.visible = !!(fx & FX.stun);
  if (m.stunMark.visible) m.stunMark.rotation.y = time * 6;
  if (m.ring) {
    m.ring.visible = s.st !== 'ko';
    m.ring.position.y = (s.gy ?? 0) - (s.y ?? 0) + 0.04; // siempre en el suelo
  }
}

// ---------- efectos de estado de la Fase 5 (sirven igual para cápsula y modelo) ----------
const mb = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, ...extra });

function buildStatusFx(ch, r, h, group, pivot) {
  const ice = new THREE.Mesh(new THREE.BoxGeometry(r * 2.6, h * 1.1, r * 2.6), new THREE.MeshLambertMaterial({ color: '#a8e6ff', transparent: true, opacity: 0.45, flatShading: true }));
  ice.position.y = h * 0.55; ice.visible = false; group.add(ice);

  // Fuego: sprites con la textura de Pablo (public/assets/fx/fuego.png), mezcla normal (se ve bien en fondo claro y oscuro).
  const fire = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireTexture(), transparent: true, depthWrite: false }));
    const a = (i / 9) * Math.PI * 2;
    f.userData.base = { x: Math.cos(a) * r * 0.75, z: Math.sin(a) * r * 0.75, y: 0.25 + (i % 3) * h * 0.28, s: h * (0.42 + (i % 2) * 0.12) };
    fire.add(f);
  }
  fire.visible = false; group.add(fire);

  const barrier = new THREE.Mesh(new THREE.IcosahedronGeometry(Math.max(r + 0.45, h * 0.68), 1), mb('#ffd60a', { wireframe: true, opacity: 0.7 }));
  barrier.position.y = h / 2; barrier.visible = false; group.add(barrier);

  const evadeMark = new THREE.Mesh(new THREE.TorusGeometry(r + 0.25, 0.04, 4, 20), mb('#7b2cbf', { opacity: 0.8 }));
  evadeMark.rotation.x = Math.PI / 2; evadeMark.visible = false; group.add(evadeMark);

  const pips = new THREE.Group();
  for (let i = 0; i < 5; i++) { const p = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), mb('#ffd60a')); p.visible = false; pips.add(p); }
  pips.position.y = h + 0.2; group.add(pips);

  // Bandera en la espalda (color del equipo dueño de la bandera).
  const flag = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 5), new THREE.MeshLambertMaterial({ color: '#dee2e6' }));
  pole.position.y = 0.8;
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.45), new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide }));
  cloth.position.set(0, 1.35, 0.36); cloth.rotation.y = Math.PI / 2;
  flag.add(pole, cloth);
  flag.position.set(-r - 0.05, h * 0.5, 0);
  flag.visible = false; pivot.add(flag);

  // Moto (Ghost Rider): cuerpo, ruedas y llamas.
  const bike = new THREE.Group();
  const dark = new THREE.MeshLambertMaterial({ color: '#212529', flatShading: true });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.35, 0.35), dark); frame.position.y = 0.55;
  const tank = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.45), new THREE.MeshLambertMaterial({ color: '#6c757d', flatShading: true })); tank.position.set(0.3, 0.8, 0);
  bike.add(frame, tank);
  for (const x of [-0.75, 0.8]) {
    const w = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.12, 6, 12), mb('#ff7b00', { opacity: 0.95 }));
    w.position.set(x, 0.38, 0); bike.add(w);
  }
  bike.visible = false; pivot.add(bike);

  return { ice, fire, barrier, evadeMark, pips, flag, flagCloth: cloth, bike };
}

const TEAM_COLORS = { rojo: '#e63946', azul: '#3a86ff', verde: '#2a9d8f', amarillo: '#ffb703', jefe: '#9d4edd', heroes: '#3a86ff', maquinas: '#ef233c' };

function poseStatusFx(m, s, time, fx) {
  if (!m.ice) return;
  // Modo jefe: corona dorada sobre la cabeza.
  if (s.bs && !m.crown) {
    m.crown = new THREE.Group();
    const gold = lambert('#ffd23f');
    m.crown.add(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.14, 8, 1, true), new THREE.MeshLambertMaterial({ color: '#ffd23f', side: THREE.DoubleSide })));
    for (let i = 0; i < 5; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 4), gold); const a = (i / 5) * Math.PI * 2; c.position.set(Math.cos(a) * 0.25, 0.14, Math.sin(a) * 0.25); m.crown.add(c); }
    m.crown.position.y = m.h + 0.22;
    m.group.add(m.crown);
  }
  if (m.crown) { m.crown.visible = !!s.bs && s.st !== 'ko'; m.crown.rotation.y = time * 0.8; }
  m.ice.visible = !!(fx & FX.freeze);
  m.fire.visible = !!(fx & FX.burn) || s.st === 'fireDash' || s.st === 'ride' || s.fm === 'fuego';
  if (m.fire.visible) m.fire.children.forEach((f, i) => {
    const b = f.userData.base, k = (time * 3 + i * 0.37) % 1;
    f.position.set(b.x, b.y + k * 0.6, b.z);
    f.scale.set(b.s * (1 - k * 0.5), b.s * 1.1 * (1 - k * 0.4), 1);
    f.material.rotation = Math.sin(time * 2 + i) * 0.15;
    f.material.opacity = 0.85 * Math.sin(Math.PI * Math.min(1, k * 1.25 + 0.05));
  });
  m.barrier.visible = !!(fx & FX.barrier);
  if (m.barrier.visible) { m.barrier.rotation.y = time * 2; m.barrier.material.opacity = 0.45 + 0.25 * Math.abs(Math.sin(time * 12)); m.barrier.material.color.set(m.ch.color); }
  m.evadeMark.visible = !!(fx & FX.autoEvade);
  if (m.evadeMark.visible) m.evadeMark.position.y = m.h * 0.5 + Math.sin(time * 5) * m.h * 0.4;
  const n = s.en || 0;
  m.pips.children.forEach((p, i) => { p.visible = i < n && s.st !== 'ko'; const a = time * 3 + (i / 5) * Math.PI * 2; p.position.set(Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45); });
  m.flag.visible = !!s.fl;
  if (s.fl) { m.flagCloth.material.color.set(TEAM_COLORS[s.fl] || '#ffffff'); m.flagCloth.rotation.x = Math.sin(time * 8) * 0.25; }
  m.bike.visible = s.st === 'ride';
  if (m.ring && s.tm) m.ring.material.color.set(TEAM_COLORS[s.tm] || '#ffffff');
  // Cambio de identidad: otro color (cápsula) u otra textura (modelo).
  if (s.idn !== m.idn) {
    m.idn = s.idn || null;
    const idt = m.idn && m.ch.identities?.[m.idn];
    m.bodyMat.color.set(idt?.color || m.ch.color);
    if (m.rig) m.rig.setIdentity?.(idt);
  }
}

// Personaje con modelo: la animación hace el trabajo; aquí solo efectos de estado y marcadores.
function poseRigged(m, s, time, dt, fx) {
  m.tilt.rotation.set(0, 0, 0);
  m.tilt.position.set(0, 0, 0);
  m.tilt.scale.set(1, 1, 1);
  // En la pared: el cuerpo gira 90° (pies contra la pared, cabeza hacia arriba de la pared).
  if (s.st === 'wall') { m.tilt.rotation.z = Math.PI / 2; m.tilt.position.set(m.r, m.r, 0); }
  m.rig.update(s, s.moving, dt, s.speed || 0, { down: !!(fx & FX.down), fly: !!(fx & FX.fly), stun: !!(fx & FX.stun), freeze: !!(fx & FX.freeze), root: !!(fx & FX.root), flash: !!(fx & FX.flash), guard: !!(fx & FX.guard), prep: !!(fx & FX.prep) });
  for (const e of m.rig.extras) if (e.shield) e.obj.visible = !(fx & FX.noShield) && s.st !== 'ko';
  const mat = m.rig.material;
  mat.opacity = s.st === 'ko' ? 0.6 : fx & FX.invisible ? 0.1 : fx & FX.invuln ? (Math.sin(time * 30) > 0 ? 0.45 : 0.9) : 1;
  const charge = fx & FX.prep && s.ch ? s.ch : 0;
  if (fx & FX.flash) { mat.emissive.set('#ffffff'); mat.emissiveIntensity = 0.6; }
  else if (charge) { mat.emissive.set('#ffffff'); mat.emissiveIntensity = charge * (0.3 + 0.3 * Math.sin(time * (8 + charge * 20))); }
  else if (fx & FX.counter) { mat.emissive.set('#ffffff'); mat.emissiveIntensity = 0.2 + 0.1 * Math.sin(time * 18); }
  else if (fx & FX.steel) { mat.emissive.set('#5f86b0'); mat.emissiveIntensity = 0.12 + 0.1 * Math.max(0, Math.sin(time * 6)); }        // Coloso indestructible
  else if (fx & FX.reflect) { mat.emissive.set('#ffb347'); mat.emissiveIntensity = 0.35 + 0.25 * Math.abs(Math.sin(time * 14)); }   // La Mole reflejando
  else if (s.fm === 'fuego') { mat.emissive.set('#ff5a00'); mat.emissiveIntensity = 0.8 + 0.2 * Math.sin(time * 20); }    // Antorcha en llamas
  else if (fx & FX.ctl) { mat.emissive.set('#5b2a9e'); mat.emissiveIntensity = 0.2 + 0.15 * Math.abs(Math.sin(time * 5)); }   // controlado por Venom
  else { mat.emissive.set('#000000'); mat.emissiveIntensity = 0; }
  // Acero: el material se vuelve metálico mientras dure.
  const steel = !!(fx & FX.steel);
  if (m.steelOn !== steel) { m.steelOn = steel; mat.metalness = steel ? 0.3 : 0; mat.roughness = steel ? 0.3 : 0.8; m.baseColor ??= mat.color.clone(); if (steel) mat.color.set('#dfe8f2'); else mat.color.copy(m.baseColor); mat.needsUpdate = true; }
  m.fist.visible = false;
  m.board.visible = !!(fx & FX.glide);
  m.cage.visible = !!(fx & FX.root) && !m.rig;   // con modelo, el atrapado hace su animación (tied) en vez del cilindro
  m.slowMark.visible = !!(fx & FX.slow);
  if (m.slowMark.visible) m.slowMark.position.y = m.h * 0.5 + Math.sin(time * 6) * 0.3;
  m.aura.visible = !!(fx & FX.dr);
  m.cue.visible = !!(fx & FX.cue);
  if (m.cue.visible) m.cue.position.y = m.h + 0.35 + Math.abs(Math.sin(time * 20)) * 0.08;
  m.readyMark.visible = !!(fx & FX.ready) && s.st !== 'ko';
  if (m.readyMark.visible) { m.readyMark.position.y = m.h + 0.95 + Math.sin(time * 3) * 0.06; m.readyMark.rotation.y = time * 2; m.readyMark.material.color.set(m.ch.color); }
  m.stunMark.visible = !!(fx & FX.stun);
  if (m.stunMark.visible) m.stunMark.rotation.y = time * 6;
  if (m.ring) { m.ring.visible = s.st !== 'ko'; m.ring.position.y = (s.gy ?? 0) - (s.y ?? 0) + 0.04; }
}

// ---------- objetos ----------

// Etapa de destrucción que se ve: entero (más de la mitad de vida), dañado, destruido (restos, sin choque).
export function objectStage(m, hpPct, dead) {
  const n = m.glb.stages.length;
  if (!n) return true;
  const i = dead ? (n >= 3 ? 2 : -1) : hpPct > 50 || n < 2 ? 0 : 1;
  if (i !== m.stage) { m.stage = i; m.glb.stages.forEach((st, k) => { st.visible = k === i; }); }
  return i >= 0;
}

export function createObjectModel(type) {
  const { w, h, d } = type;
  const group = new THREE.Group();
  let mat = type.textura ? tiledMaterial(type.textura) : lambert(type.color, { transparent: true });
  let geo;
  if (type.textura && type.shape === 'box') geo = tiledBoxGeometry(w, h, d, type.textura.metros);
  else switch (type.shape) {
    case 'cylinder': geo = new THREE.CylinderGeometry(w / 2, w / 2, h, 8); break;
    case 'gem': geo = new THREE.OctahedronGeometry(1, 0); geo.scale(w / 2, h / 2, d / 2); break;
    case 'sphere': geo = new THREE.IcosahedronGeometry(w / 2, 0); break;
    case 'glider': geo = new THREE.BoxGeometry(w, h, d); break;
    case 'shield': geo = new THREE.CylinderGeometry(w / 2, w / 2, h, 12); break;
    default: geo = new THREE.BoxGeometry(w, h, d);
  }
  geo.translate(0, h / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  if (h >= 1.2) seeThrough(mat);   // solo lo que puede tapar a un personaje
  group.add(mesh);

  const decor = [];   // adornos de la versión plana (se ocultan si hay modelo)
  if (type.gate && type.textura?.transparente) {  // marco de color para que la reja se lea de lejos
    const fm = lambert(type.color);
    const t = 0.18;
    for (const [fw, fh, fx, fy] of [[t, h, -w / 2 + t / 2, h / 2], [t, h, w / 2 - t / 2, h / 2], [w, t, 0, h - t / 2], [w, t, 0, t / 2]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, d + 0.04), fm);
      bar.position.set(fx, fy, 0);
      group.add(bar);
    }
  }
  if (type.heal) {   // cruz
    const am = lambert(type.accent || '#ef233c');
    const a = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, 0.04, w * 0.2), am);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w * 0.2, 0.04, w * 0.7), am);
    a.position.y = b.position.y = h + 0.02;
    group.add(a, b);
  }
  if (type.terminal) {  // pantalla
    const sc = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, h * 0.35, 0.05), new THREE.MeshBasicMaterial({ color: type.accent || '#4cc9f0' }));
    sc.position.set(0, h * 0.7, d / 2 + 0.03);
    group.add(sc);
    decor.push(sc);
  }
  if (type.reactor) {   // reactor: carcasa oscura con núcleo y anillos de energía
    mesh.material = lambert('#343a40');
    const glow = new THREE.MeshBasicMaterial({ color: type.color || '#4cc9f0' });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.28, w * 0.28, h * 0.5, 12), glow);
    core.position.y = h + h * 0.25;
    group.add(core);
    for (const y of [h * 0.3, h * 0.65, h]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(w / 2 + 0.04, 0.07, 4, 20), glow);
      ring.rotation.x = Math.PI / 2; ring.position.y = y;
      group.add(ring);
    }
  }
  if (type.grapple) {   // marca de enganche en la cima
    const g = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.08, 4, 10), new THREE.MeshBasicMaterial({ color: '#f1faee' }));
    g.rotation.x = Math.PI / 2;
    g.position.y = h + 0.05;
    group.add(g);
  }
  if (type.shield) {    // estrella del escudo
    const st = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.18, w * 0.18, h + 0.02, 5), lambert('#f1faee'));
    st.position.y = h / 2;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.34, w * 0.34, h + 0.01, 12), lambert('#1d3557'));
    ring.position.y = h / 2;
    group.add(ring, st);
  }
  let plateGlow = null;
  if (type.plate) {     // marco de la placa
    plateGlow = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, 0.02, d * 0.6), new THREE.MeshBasicMaterial({ color: type.accent || '#90e0ef' }));
    plateGlow.position.y = h + 0.01;
    group.add(plateGlow);
  }
  const cracks = [];
  if (type.stages) {    // grietas que aparecen con el daño (66 % y 33 %)
    const cm = new THREE.MeshBasicMaterial({ color: '#2b2d42' });
    const sets = [
      [[-0.25, 0.55, 0.5], [0.1, 0.35, -0.7], [0.3, 0.7, 0.9]],
      [[0.0, 0.25, 0.3], [-0.35, 0.3, -1.1], [0.2, 0.85, -0.4], [0.38, 0.45, 1.2]],
    ];
    for (const set of sets) {
      const g = new THREE.Group();
      for (const [fx, fy, rot] of set) {
        for (const side of [1, -1]) {
          const c = new THREE.Mesh(new THREE.BoxGeometry(w * 0.28, 0.07, 0.03), cm);
          c.position.set(fx * w, fy * h, side * (d / 2 + 0.016));
          c.rotation.z = rot;
          g.add(c);
        }
      }
      g.visible = false;
      group.add(g);
      cracks.push(g);
    }
  }
  if (type.explosive) { // franja
    const s = new THREE.Mesh(new THREE.CylinderGeometry(w / 2 + 0.02, w / 2 + 0.02, h * 0.15, 8), lambert('#ffd166'));
    s.position.y = h * 0.6;
    group.add(s);
    decor.push(s);
  }
  const m = { type, group, mesh, mat, base: new THREE.Color(type.textura ? '#ffffff' : type.color), cracks, plateGlow };
  // Modelo 3D (OBJ + textura): mientras carga se ve la caja de color; luego se reemplaza.
  if (type.modelo?.glb) {
    for (const extra of decor) extra.visible = false;
    for (const c of cracks) c.visible = false;
    m.cracks = [];
    glbModel(type).then((r) => {
      if (m.disposed) return;
      mesh.visible = false;
      if (h >= 1.2) seeThroughObject(r.group);
      group.add(r.group);
      m.glb = r;
      m.stage = -1;
    }).catch((e) => console.warn('Modelo de objeto no cargó', type.id, e));
  } else if (type.modelo) {
    for (const extra of decor) extra.visible = false;
    fitModel(type).then((r) => {
      if (!r) return;
      mesh.visible = false;
      group.add(r.group);
      m.mat = r.material;
      if (h >= 1.2) seeThrough(r.material);
      m.base = new THREE.Color('#ffffff');
    }).catch((e) => console.warn('Modelo de objeto no cargó', type.id, e));
  }
  return m;
}

export function disposeModel(m) {
  m.disposed = true;
  if (m.glb) m.glb.group.removeFromParent();   // geometrías y materiales del GLB son compartidos: no se liberan
  m.group.traverse((o) => {
    o.geometry?.dispose();
    for (const mt of [].concat(o.material || [])) mt.dispose?.();   // el escudo de Cap usa varios materiales
  });
}
