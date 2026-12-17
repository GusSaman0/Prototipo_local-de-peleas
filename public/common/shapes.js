// Modelos low poly de prototipo a partir de los datos del JSON, y su animación por estado.
// Lo usan la pantalla principal y la vista previa del teléfono.
import * as THREE from 'three';

function bodyGeometry(shape, w, h) {
  let g;
  switch (shape) {
    case 'box': g = new THREE.BoxGeometry(w, h, w * 0.8); break;
    case 'cone': g = new THREE.ConeGeometry(w * 0.55, h, 6); break;
    case 'cylinder': g = new THREE.CylinderGeometry(w / 2, w / 2, h, 6); break;
    case 'gem': g = new THREE.OctahedronGeometry(1, 0); g.scale(w / 2, h / 2, w / 2); break;
    default: g = new THREE.CapsuleGeometry(w / 2, Math.max(0.1, h - w), 2, 7);
  }
  g.translate(0, h / 2, 0);
  return g;
}

// Medio ancho del cuerpo a la altura relativa t (0 = pies, 1 = cabeza), para pegar el visor.
function halfWidthAt(shape, w, t) {
  if (shape === 'cone') return w * 0.55 * (1 - t);
  if (shape === 'gem') return (w / 2) * (1 - Math.abs(t - 0.5) * 2);
  return w / 2;
}

export function createCharacterModel(ch, playerColor = null) {
  const { width: w, height: h, shape } = ch;
  const group = new THREE.Group();
  const pivot = new THREE.Group(); // gira según la dirección
  group.add(pivot);

  const bodyMat = new THREE.MeshLambertMaterial({ color: ch.color, flatShading: true, transparent: true });
  const body = new THREE.Mesh(bodyGeometry(shape, w, h), bodyMat);
  pivot.add(body);

  const vy = 0.7;
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, h * 0.1, w * 0.55),
    new THREE.MeshLambertMaterial({ color: '#1d1d2c', flatShading: true }),
  );
  visor.position.set(halfWidthAt(shape, w, vy) * 0.9 + 0.06, h * vy, 0);
  body.add(visor);

  const fist = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.32, 0.32),
    new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }),
  );
  fist.position.set(w / 2, h * 0.55, 0);
  fist.visible = false;
  pivot.add(fist);

  const shield = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, h * 0.85, w * 1.3),
    new THREE.MeshBasicMaterial({ color: playerColor || '#ffffff', transparent: true, opacity: 0.55 }),
  );
  shield.position.set(w / 2 + 0.2, h * 0.45, 0);
  shield.visible = false;
  pivot.add(shield);

  let ring = null;
  if (playerColor) {
    ring = new THREE.Mesh(
      new THREE.TorusGeometry(w * 0.75, 0.07, 4, 14),
      new THREE.MeshBasicMaterial({ color: playerColor }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.04;
    group.add(ring);
  }

  return { ch, group, pivot, body, bodyMat, fist, shield, ring, face: 1, rotY: -0.4, crouch: 1 };
}

// s: { f, cr, bl, at, ko, fl, moving }  time en segundos.
export function poseCharacter(m, s, time, dt = 1 / 60) {
  const { ch } = m;
  // Gira suave hacia donde mira, ligeramente hacia la cámara para que se lea el visor.
  const targetY = s.f >= 0 ? -0.4 : Math.PI + 0.4;
  m.rotY += (targetY - m.rotY) * Math.min(1, dt * 18);
  m.pivot.rotation.y = m.rotY;

  const crouchTarget = s.ko ? 0.15 : s.cr ? 0.6 : 1;
  m.crouch += (crouchTarget - m.crouch) * Math.min(1, dt * 20);
  const bob = !s.ko && !s.moving && !s.cr ? Math.sin(time * 4) * 0.03 : 0;
  m.pivot.scale.set(1 + (1 - m.crouch) * 0.25, m.crouch + bob, 1);

  m.bodyMat.opacity = s.ko ? 0.35 : 1;
  m.bodyMat.emissive.set(s.fl ? '#ffffff' : '#000000');
  m.bodyMat.emissiveIntensity = s.fl ? 0.7 : 0;

  const atk = s.at || 0;
  m.fist.visible = atk > 0 && !s.ko;
  if (m.fist.visible) {
    const ext = Math.sin(Math.min(1, atk * 1.6) * Math.PI) * 1.0;
    m.fist.position.set(ch.width / 2 + ext, ch.height * 0.55, 0);
  }
  m.shield.visible = !!s.bl && !s.ko;
  if (m.ring) m.ring.visible = !s.ko;
}

export function disposeModel(m) {
  m.group.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
}
