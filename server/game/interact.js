// Botón X (interactuar): resuelve la acción según lo que tengas cerca y el personaje.
// Prioridad: soltar lo cargado > botiquín > objeto pequeño > planeador propio > terminal > objeto mediano > telaraña a distancia.
import { distToBox } from './physics.js';
import { stat } from './combat.js';
import { toggleGates } from './objects.js';

export function interact(sim, b) {
  const cfg = sim.cfg.interact;
  if (b.carry) { sim.dropCarried(b, true); return; }
  const can = new Set(b.ch.interact);

  // Candidatos cercanos, de frente (o muy pegados).
  let best = null;
  for (const o of sim.objects.values()) {
    if (o.dead || o.carriedBy) continue;
    const d = distToBox(b.x, b.z, o) - b.ch.radius;
    if (d > cfg.range) continue;
    const dx = o.x - b.x, dz = o.z - b.z;
    const dl = Math.hypot(dx, dz) || 1;
    const facing = (dx * b.face.x + dz * b.face.z) / dl;
    if (facing < 0.1 && d > 0.3) continue;
    const t = o.type;
    let prio = 0;
    if (t.heal) prio = 6;
    else if (t.pickup && can.has('pickup')) prio = 5;
    else if (t.glider && o.owner === b.id) prio = 4;
    else if (t.terminal && can.has('terminal')) prio = 3;
    else if (t.grab && can.has('grab')) prio = 2;
    if (!prio) continue;
    const score = prio * 10 - d;
    if (!best || score > best.score) best = { o, score };
  }

  if (best) {
    const o = best.o, t = o.type;
    if (t.heal) {
      b.hp = Math.min(b.maxHp, b.hp + t.heal);
      o.dead = true; o.respawnT = t.respawn || 0;
      sim.emit({ kind: 'heal', target: b.id, amount: t.heal });
    } else if (t.pickup) {
      carry(b, o, 'over');
    } else if (t.glider) {
      sim.objects.delete(o.uid);
      b.hasGlider = true;
    } else if (t.terminal) {
      toggleGates(sim, o.target);
      sim.emit({ kind: 'terminal', uid: o.uid, by: b.id });
    } else if (t.grab) {
      const strong = stat(sim, b, 'pushPower') >= t.weight;
      carry(b, o, strong ? 'carry' : 'drag');
    }
    return;
  }

  if (can.has('web')) web(sim, b);
}

function carry(b, o, mode) {
  o.carriedBy = b.id;
  o.carryMode = mode;
  o.thrownBy = null;
  b.carry = o.uid;
}

// Telaraña a distancia: engancharse a un pilar, atraer un objeto o jalar a un jugador derribado.
function web(sim, b) {
  const cfg = sim.cfg.interact;
  let best = null;
  const consider = (kind, ref, px, pz, dist) => {
    if (dist > cfg.webRange) return;
    const dx = px - b.x, dz = pz - b.z;
    const dl = Math.hypot(dx, dz) || 1;
    const dot = (dx * b.face.x + dz * b.face.z) / dl;
    if (dot < cfg.webCone) return;
    const score = dist / dot;
    if (!best || score < best.score) best = { kind, ref, score };
  };
  for (const o of sim.objects.values()) {
    if (o.dead || o.carriedBy) continue;
    if (o.type.grapple) consider('grapple', o, o.x, o.z, distToBox(b.x, b.z, o));
    else if (o.type.movable && o.type.reactsToAbilities) consider('pull', o, o.x, o.z, Math.hypot(o.x - b.x, o.z - b.z));
  }
  for (const t of sim.bodies.values()) {
    if (t === b || t.hidden || t.ko || !(t.status.down > 0)) continue;
    consider('rescue', t, t.x, t.z, Math.hypot(t.x - b.x, t.z - b.z));
  }
  if (!best) return;

  const r = best.ref;
  if (best.kind === 'grapple') {
    // Punto del pilar más cercano a Spiderman, a la altura de su cima.
    // Punto de llegada un poco hacia adentro de la cima para quedar parado encima.
    const hw = Math.max(0, r.type.w / 2 - b.ch.radius - 0.15), hd = Math.max(0, r.type.d / 2 - b.ch.radius - 0.15);
    const tx = Math.max(r.x - hw, Math.min(b.x, r.x + hw));
    const tz = Math.max(r.z - hd, Math.min(b.z, r.z + hd));
    b.action = { type: 'zip', t: 0, lockMove: true, target: { x: tx, y: r.y + r.type.h, z: tz }, line: true };
    b.webLine = { x: tx, y: r.y + r.type.h, z: tz, t: 0.6 };
  } else if (best.kind === 'pull') {
    const dx = b.x - r.x, dz = b.z - r.z;
    const d = Math.hypot(dx, dz) || 1;
    const speed = 14 * Math.min(1.5, 30 / Math.max(10, r.type.weight));
    r.vx = (dx / d) * speed; r.vz = (dz / d) * speed; r.vy = 4;
    b.webLine = { x: r.x, y: r.y + r.type.h / 2, z: r.z, t: 0.3 };
    if (r.type.pickup && !b.carry) carry(b, r, 'over');
  } else {
    const dx = b.x - r.x, dz = b.z - r.z;
    const d = Math.hypot(dx, dz) || 1;
    r.vx = (dx / d) * 11; r.vz = (dz / d) * 11; r.vy = 3;
    b.webLine = { x: r.x, y: r.y + 1, z: r.z, t: 0.3 };
    sim.emit({ kind: 'rescue', target: r.id, by: b.id });
  }
}

// Movimiento de enganche (zip): vuela hacia el punto del pilar y termina parado arriba.
export const zipAction = {
  update(sim, b, act, dt) {
    act.t += dt;
    const { x, y, z } = act.target;
    const dx = x - b.x, dy = y + 0.2 - b.y, dz = z - b.z;
    const d = Math.hypot(dx, dy, dz);
    const speed = 20;
    b.webLine = { x, y, z, t: 0.05 };
    if (d < 0.6 || act.t > 1.2) {
      b.vx = (dx / (d || 1)) * 3; b.vz = (dz / (d || 1)) * 3; b.vy = 6;
      return true;
    }
    b.vx = (dx / d) * speed; b.vy = (dy / d) * speed + 2; b.vz = (dz / d) * speed;
    return false;
  },
};
