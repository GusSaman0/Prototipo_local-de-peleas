// Modelos low poly de prototipo (personajes = cápsulas, objetos según su JSON) y su animación por estado.
// Lo usan la pantalla principal y la vista previa del teléfono.
import * as THREE from 'three';

const FX = { slow: 1, root: 2, down: 4, invuln: 8, crouch: 16, prep: 32, glide: 64, flash: 128, hidden: 256, smoke: 512, stun: 1024 };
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

  // Anillo de color del jugador en el suelo: sirve de sombra para leer la altura del salto.
  let ring = null;
  if (playerColor) {
    ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.12, 0.07, 4, 18), new THREE.MeshBasicMaterial({ color: playerColor }));
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
  }

  return { ch, r, h, group, pivot, tilt, body, bodyMat, fist, board, cage, slowMark, ring, yaw: 0, squash: 1, roll: 0, lean: 0 };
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

  const down = s.st === 'ko' || fx & FX.down;
  m.roll += ((down ? 1 : 0) - m.roll) * k(12);
  const lean = s.st === 'dash' ? -0.45 : s.st === 'back' ? 0.35 : s.st === 'zip' ? -0.6 : 0;
  m.lean += (lean - m.lean) * k(14);
  m.tilt.rotation.z = m.lean + m.roll * (Math.PI / 2) * 0.95;
  m.tilt.position.y = m.roll * m.r;

  const squashT = fx & FX.crouch ? 0.6 : fx & FX.prep ? 0.82 : 1;
  m.squash += (squashT - m.squash) * k(22);
  const bob = !s.moving && s.st === 'idle' ? Math.sin(time * 4) * 0.025 : 0;
  m.tilt.scale.set(1 + (1 - m.squash) * 0.4, m.squash + bob, 1 + (1 - m.squash) * 0.4);

  m.bodyMat.opacity = s.st === 'ko' ? 0.3 : fx & FX.invuln ? (Math.sin(time * 30) > 0 ? 0.45 : 0.85) : 1;
  m.bodyMat.emissive.set(fx & FX.flash ? '#ffffff' : '#000000');
  m.bodyMat.emissiveIntensity = fx & FX.flash ? 0.8 : 0;

  // Golpes: puño visible extendiéndose al frente.
  const atk = s.st === 'punch' ? Math.sin(Math.min(1, s.at / 0.2) * Math.PI)
    : s.st === 'sweep' ? Math.sin(Math.min(1, s.at / 0.3) * Math.PI) : 0;
  m.fist.visible = atk > 0.05;
  if (m.fist.visible) m.fist.position.set(m.r + 0.15 + atk * 0.7, s.st === 'sweep' ? 0.2 : m.h * 0.6, 0);

  m.board.visible = !!(fx & FX.glide);
  m.cage.visible = !!(fx & FX.root);
  m.slowMark.visible = !!(fx & FX.slow);
  if (m.slowMark.visible) m.slowMark.position.y = m.h * 0.5 + Math.sin(time * 6) * 0.3;
  if (m.ring) {
    m.ring.visible = s.st !== 'ko';
    m.ring.position.y = (s.gy ?? 0) - (s.y ?? 0) + 0.04; // siempre en el suelo
  }
}

// ---------- objetos ----------

export function createObjectModel(type) {
  const { w, h, d } = type;
  const group = new THREE.Group();
  const mat = lambert(type.color, { transparent: true });
  let geo;
  switch (type.shape) {
    case 'cylinder': geo = new THREE.CylinderGeometry(w / 2, w / 2, h, 8); break;
    case 'gem': geo = new THREE.OctahedronGeometry(1, 0); geo.scale(w / 2, h / 2, d / 2); break;
    case 'sphere': geo = new THREE.IcosahedronGeometry(w / 2, 0); break;
    case 'glider': geo = new THREE.BoxGeometry(w, h, d); break;
    default: geo = new THREE.BoxGeometry(w, h, d);
  }
  geo.translate(0, h / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  group.add(mesh);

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
  }
  if (type.grapple) {   // marca de enganche en la cima
    const g = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.08, 4, 10), new THREE.MeshBasicMaterial({ color: '#f1faee' }));
    g.rotation.x = Math.PI / 2;
    g.position.y = h + 0.05;
    group.add(g);
  }
  if (type.explosive) { // franja
    const s = new THREE.Mesh(new THREE.CylinderGeometry(w / 2 + 0.02, w / 2 + 0.02, h * 0.15, 8), lambert('#ffd166'));
    s.position.y = h * 0.6;
    group.add(s);
  }
  return { type, group, mesh, mat, base: new THREE.Color(type.color) };
}

export function disposeModel(m) {
  m.group.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
}
