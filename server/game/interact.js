// Botón X (interactuar): resuelve la acción según lo que tengas cerca y lo que tu personaje sabe hacer
// (lista "interact" de su JSON). Primero lo cercano, luego lo de distancia.
//   Cerca:  soltar lo cargado > levantar derribado (lift) > botiquín > pequeño (pickup) > planeador propio
//           > escudo en placa (plate) > terminal > sobrecargar (overload) > mediano (grab) > trepar (climb)
//   Lejos:  telaraña (web) / brazo largo (stretch) / salto a poste o pared (vault)
import { distToBox } from './physics.js';
import { stat } from './combat.js';
import { createObject, toggleGates } from './objects.js';
import { isEnemy } from './teams.js';
import { canLift } from './abilities/heavy.js';

// Devuelve true si hizo algo (Wolverine: si no, Y es un dash).
export function interact(sim, b) {
  const cfg = sim.cfg.interact;
  if (b.carry) { sim.dropCarried(b, true); return true; }
  if (b.carryBody) { sim.releaseBody(b); return true; }
  const can = new Set(b.ch.interact);

  // Levantar a un jugador derribado cercano.
  if (can.has('lift')) {
    for (const t of sim.bodies.values()) {
      if (t === b || t.hidden || t.ko || !(t.status.down > 0)) continue;
      if (Math.hypot(t.x - b.x, t.z - b.z) <= b.ch.radius + t.ch.radius + cfg.range) {
        t.status.down = 0; t.status.invuln = Math.max(t.status.invuln, 0.5);
        sim.emit({ kind: 'lift', target: t.id, by: b.id });
        return true;
      }
    }
  }

  // Fuerza bruta: levantar a un jugador cercano (aliado o rival) si su peso lo permite. B lo lanza, X lo suelta.
  if (can.has('lanzarJugadores')) {
    let pick = null;
    for (const t of sim.bodies.values()) {
      if (t === b || t.hidden || t.ko || t.heldBy != null || t.status.invuln > 0 || t.status.dodge > 0 || !canLift(b, t)) continue;
      const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz) || 0.01;
      if (d > b.ch.radius + t.ch.radius + cfg.range || (dx * b.face.x + dz * b.face.z) / d < 0.2) continue;
      if (!pick || d < pick.d) pick = { t, d };
    }
    if (pick) {
      const t = pick.t;
      b.carryBody = { id: t.id, t: 0, ally: !isEnemy(sim, b, t) };
      t.heldBy = b.id;
      cancelOf(sim, t);
      sim.emit({ kind: 'liftBody', target: b.id, by: t.id });
      return true;
    }
  }

  // Nightcrawler: se teletransporta a la cima de un poste (círculo blanco) cercano hacia donde mira.
  if (can.has('teleSubir') && teleClimb(sim, b)) return true;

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
    if (t.heal) prio = 9;
    else if (t.pickup && can.has('pickup')) prio = 8;
    else if (t.glider && o.owner === b.id) prio = 7;
    else if (t.plate && can.has('plate') && b.hasShield) prio = 6;
    else if (t.terminal && can.has('terminal')) prio = 5;
    else if (t.gate && can.has('fuerzaBruta')) prio = 5;
    else if (t.size === 'medium' && t.reactsToAbilities && can.has('overload')) prio = 4;
    else if (t.grab && can.has('grab') && (!t.soloFuertes || b.ch.stats.fuerza >= (cfg.fuerzaPesado ?? 9))) prio = 3;
    else if ((t.size === 'medium' || t.size === 'large') && !t.gate && !t.plate && can.has('climb') && t.h <= 5) prio = 2;
    if (!prio) continue;
    const score = prio * 10 - d;
    if (!best || score > best.score) best = { o, score, prio };
  }

  if (best) {
    const o = best.o, t = o.type;
    if (best.prio === 9) {
      b.hp = Math.min(b.maxHp, b.hp + t.heal);
      o.dead = true; o.respawnT = t.respawn || 0;
      sim.emit({ kind: 'heal', target: b.id, amount: t.heal });
    } else if (best.prio === 8) carry(b, o, 'over');
    else if (best.prio === 7) { sim.objects.delete(o.uid); b.hasGlider = true; }
    else if (best.prio === 6) placeShield(sim, b, o);
    else if (best.prio === 5 && t.gate) { o.open = !o.open; o.forcedUntil = sim.time + (b.ch.interactParams.forceTime ?? 10); sim.emit({ kind: 'force', uid: o.uid, by: b.id }); }   // compuerta a la fuerza
    else if (best.prio === 5) { toggleGates(sim, o.target); sim.emit({ kind: 'terminal', uid: o.uid, by: b.id }); }
    else if (best.prio === 4) overload(sim, b, o);
    else if (best.prio === 3) carry(b, o, t.soloFuertes || b.ch.interactParams.levantaPesado || stat(sim, b, 'pushPower') >= t.weight ? 'carry' : 'drag');
    else if (best.prio === 2) climb(sim, b, o);
    return true;
  }

  if (can.has('web')) { ranged(sim, b, { range: cfg.webRange, color: b.ch.lineColor, pullObjects: true, rescue: true, pullEnemies: b.ch.controles === 2 }); return true; }
  if (can.has('stretch')) { ranged(sim, b, { range: cfg.stretchRange, color: b.ch.lineColor, pullObjects: true, rescue: true, liftOnRescue: true }); return true; }
  if (can.has('vault')) { vault(sim, b); return true; }
  return false;   // no hubo nada con qué interactuar
}

function carry(b, o, mode) {
  o.carriedBy = b.id;
  o.carryMode = mode;
  o.thrownBy = null;
  b.carry = o.uid;
}

// Capitán: deja su escudo sobre una placa de presión por unos segundos.
function placeShield(sim, b, plate) {
  const type = sim.types.get('escudo');
  if (!type) return;
  const s = createObject(sim, type, plate.x, plate.z, { owner: b.id });
  s.y = plate.y + plate.type.h;
  sim.objects.set(s.uid, s);
  b.hasShield = false;
  sim.timers.push({ t: sim.cfg.interact.shieldOnPlate, fn: () => { sim.objects.delete(s.uid); const c = sim.bodies.get(b.id); if (c) c.hasShield = true; } });
  sim.emit({ kind: 'plate', uid: plate.uid, by: b.id });
}

// Red Skull: convierte un objeto mediano en explosivo con temporizador.
export function overload(sim, b, o, params = null) {
  const p = params || b.ch.interactParams.overload || {};
  sim.spawnArea({ shape: 'mine', color: p.color || '#ff006e', x: o.x, y: o.y + o.type.h, z: o.z, radius: p.radius ?? 2.6, fuse: p.fuse ?? 2, damage: p.damage ?? 16, attachTo: o.uid, owner: b.id, destroyAttached: true });
  sim.emit({ kind: 'overload', uid: o.uid, by: b.id });
}

// Black Panther: sube de un salto encima de una caja o pilar cercano.
function climb(sim, b, o) {
  const top = o.y + o.type.h;
  const need = Math.max(0, top - b.y) + 0.6;
  b.vy = Math.sqrt(2 * -sim.cfg.physics.gravity * need);
  const T = (2 * b.vy) / -sim.cfg.physics.gravity * 0.6;
  b.vx = (o.x - b.x) / Math.max(0.3, T);
  b.vz = (o.z - b.z) / Math.max(0.3, T);
  b.onGround = false;
  b.action = { type: 'vault', t: 0, lockMove: true, dur: T };
}

// Black Panther: salta hacia un poste o pared y se impulsa desde él.
function vault(sim, b) {
  const range = sim.cfg.interact.vaultRange;
  let best = null;
  for (const o of sim.objects.values()) {
    if (o.dead || !(o.type.vault)) continue;
    const d = distToBox(b.x, b.z, o);
    if (d > range) continue;
    const dx = o.x - b.x, dz = o.z - b.z, dl = Math.hypot(dx, dz) || 1;
    const dot = (dx * b.face.x + dz * b.face.z) / dl;
    if (dot < 0.5) continue;
    if (!best || d / dot < best.s) best = { o, s: d / dot };
  }
  if (!best) return;
  b.action = { type: 'vault', t: 0, lockMove: true, target: best.o.uid, phase: 'go', dur: 1 };
  b.vy = 5;
  b.onGround = false;
}

export const vaultAction = {
  update(sim, b, act, dt) {
    act.t += dt;
    if (!act.target) return act.t >= act.dur;
    const o = sim.objects.get(act.target);
    if (!o || o.dead) return true;
    if (act.phase === 'go') {
      const d = distToBox(b.x, b.z, o);
      const dx = o.x - b.x, dz = o.z - b.z, dl = Math.hypot(dx, dz) || 1;
      if (d <= b.ch.radius + 0.25 || act.t > 0.6) {
        // Rebote: hacia donde apunta el joystick, o alejándose del objeto.
        const { mx, my } = b.player.input;
        const m = Math.hypot(mx, my);
        const dir = m > 0.3 ? { x: mx / m, z: -my / m } : { x: -dx / dl, z: -dz / dl };
        const sp = 13 * stat(sim, b, 'mobility');
        b.vx = dir.x * sp; b.vz = dir.z * sp; b.vy = 9;
        b.face = { ...dir };
        act.phase = 'bounce';
        act.t = 0;
        sim.emit({ kind: 'vault', target: b.id });
        return false;
      }
      b.vx = (dx / dl) * 14; b.vz = (dz / dl) * 14;
      return false;
    }
    return act.t >= 0.35;
  },
};

// Telaraña / brazo largo: engancharse a un poste o pilar, atraer un objeto o jalar a un jugador derribado.
function ranged(sim, b, opts) {
  const cfg = sim.cfg.interact;
  let best = null;
  // Spiderman: en el aire prefiere los enganches (círculos blancos); en el piso, acercar objetos o rivales.
  const air = !b.onGround;
  const pref = (kind) => (kind === 'grapple' ? (air ? 0.4 : 3) : air ? 2 : 1);
  const consider = (kind, ref, px, pz, dist) => {
    if (dist > opts.range) return;
    const dx = px - b.x, dz = pz - b.z;
    const dl = Math.hypot(dx, dz) || 1;
    const dot = (dx * b.face.x + dz * b.face.z) / dl;
    if (dot < cfg.webCone) return;
    const score = (dist / dot) * pref(kind);
    if (!best || score < best.score) best = { kind, ref, score };
  };
  for (const o of sim.objects.values()) {
    if (o.dead || o.carriedBy) continue;
    if (o.type.grapple) consider('grapple', o, o.x, o.z, distToBox(b.x, b.z, o));
    else if (opts.pullObjects && o.type.movable && o.type.reactsToAbilities) consider('pull', o, o.x, o.z, Math.hypot(o.x - b.x, o.z - b.z));
  }
  if (opts.rescue) {
    for (const t of sim.bodies.values()) {
      if (t === b || t.hidden || t.ko || !(t.status.down > 0)) continue;
      consider('rescue', t, t.x, t.z, Math.hypot(t.x - b.x, t.z - b.z));
    }
  }
  if (opts.pullEnemies) {
    for (const t of sim.bodies.values()) {
      if (t === b || t.hidden || t.ko || t.out || t.status.down > 0 || !isEnemy(sim, b, t) || t.status.invuln > 0) continue;
      const d = Math.hypot(t.x - b.x, t.z - b.z);
      if (d > 1.6) consider('enemy', t, t.x, t.z, d);
    }
  }
  if (!best) return;

  const r = best.ref;
  if (best.kind === 'grapple') {
    const thin = r.type.w < 1 && r.type.d < 1; // poste: se columpia y sale disparado
    let tx, tz, ty;
    if (thin) { tx = r.x; tz = r.z; ty = Math.min(r.y + r.type.h, b.y + 3); }
    else {
      const hw = Math.max(0, r.type.w / 2 - b.ch.radius - 0.15), hd = Math.max(0, r.type.d / 2 - b.ch.radius - 0.15);
      tx = Math.max(r.x - hw, Math.min(b.x, r.x + hw)); tz = Math.max(r.z - hd, Math.min(b.z, r.z + hd)); ty = r.y + r.type.h;
    }
    // En un poste sale disparado hacia donde apunte el joystick (o en diagonal si no lo mueves).
    const { mx, my } = b.player.input;
    const m = Math.hypot(mx, my);
    const c = Math.cos(1), s = Math.sin(1);
    const dir = m > 0.3 ? { x: mx / m, z: -my / m } : { x: b.face.x * c - b.face.z * s, z: b.face.x * s + b.face.z * c };
    b.action = { type: 'zip', t: 0, lockMove: true, target: { x: tx, y: ty, z: tz }, fling: thin, dir };
    b.webLine = { x: tx, y: ty, z: tz, t: 0.6 };
  } else if (best.kind === 'pull') {
    const dx = b.x - r.x, dz = b.z - r.z;
    const d = Math.hypot(dx, dz) || 1;
    const speed = 14 * Math.min(1.5, 30 / Math.max(10, r.type.weight));
    r.vx = (dx / d) * speed; r.vz = (dz / d) * speed; r.vy = 4;
    b.webLine = { x: r.x, y: r.y + r.type.h / 2, z: r.z, t: 0.3 };
    if (r.type.pickup && !b.carry) carry(b, r, 'over');
  } else if (best.kind === 'enemy') {   // jala al rival hacia él (queda aturdido un instante)
    const dx = b.x - r.x, dz = b.z - r.z;
    const d = Math.hypot(dx, dz) || 1;
    const sp = Math.min(13, (d - b.ch.radius - r.ch.radius - 0.4) * 3.2);
    r.vx = (dx / d) * sp; r.vz = (dz / d) * sp; r.vy = 3;
    r.status.stun = Math.max(r.status.stun, 0.5);
    b.webLine = { x: r.x, y: r.y + 1, z: r.z, t: 0.3 };
    sim.emit({ kind: 'webPull', target: r.id, by: b.id });
  } else {
    const dx = b.x - r.x, dz = b.z - r.z;
    const d = Math.hypot(dx, dz) || 1;
    r.vx = (dx / d) * 11; r.vz = (dz / d) * 11; r.vy = 3;
    if (opts.liftOnRescue) r.status.down = 0;
    b.webLine = { x: r.x, y: r.y + 1, z: r.z, t: 0.3 };
    sim.emit({ kind: 'rescue', target: r.id, by: b.id });
  }
}

// Enganche: vuela hacia el punto. En un pilar termina parado encima; en un poste se columpia y sale disparado.
export const zipAction = {
  update(sim, b, act, dt) {
    act.t += dt;
    const { x, y, z } = act.target;
    const dx = x - b.x, dy = y + 0.2 - b.y, dz = z - b.z;
    const d = Math.hypot(dx, dy, dz);
    const flat = Math.hypot(dx, dz);
    b.webLine = { x, y, z, t: 0.05 };
    if ((act.fling && flat < b.ch.radius + 0.5) || d < 0.6 || act.t > 1.2) {
      if (act.fling) {
        const sp = 14;
        b.vx = act.dir.x * sp; b.vz = act.dir.z * sp; b.vy = 8;
      } else {
        b.vx = (dx / (d || 1)) * 3; b.vz = (dz / (d || 1)) * 3; b.vy = 6;
      }
      return true;
    }
    const speed = 20;
    b.vx = (dx / d) * speed; b.vy = (dy / d) * speed + 2; b.vz = (dz / d) * speed;
    return false;
  },
};

function cancelOf(sim, t) {
  if (t.action?.onCancel) t.action.onCancel(sim, t);
  t.action = null; t.guarding = false;
  if (t.flight) { t.flight = null; sim.emit({ kind: 'land', target: t.id }); }
  sim.dropCarried(t);
  t.input.cancelHold?.();
}

// Teletransporte a la cima de un objeto con marca de enganche (círculo blanco): el más cercano hacia donde mira
// (o hacia la palanca), hasta teleSubirRange metros.
function teleClimb(sim, b) {
  const range = b.ch.interactParams.teleSubirRange ?? sim.cfg.interact.teleClimbRange ?? 8;
  const dir = (() => { const { mx, my } = b.player?.input || {}; const m = Math.hypot(mx || 0, my || 0); return m > 0.3 ? { x: mx / m, z: -my / m } : b.face; })();
  let best = null;
  for (const o of sim.objects.values()) {
    if (o.dead || o.carriedBy || !o.type.grapple) continue;
    const top = o.y + o.type.h;
    if (b.y >= top - 0.3 && Math.hypot(o.x - b.x, o.z - b.z) < 1) continue;   // ya está arriba de este
    const dx = o.x - b.x, dz = o.z - b.z, d = Math.hypot(dx, dz) || 0.01;
    if (d > range) continue;
    const dot = (dx * dir.x + dz * dir.z) / d;
    if (dot < 0.3 && d > 2) continue;
    const score = d * (2 - dot);
    if (!best || score < best.score) best = { o, score, top };
  }
  if (!best) return false;
  const x0 = b.x, z0 = b.z, y0 = b.y, o = best.o;
  if (b.flag && sim.cfg.ctf.teleportDropsFlag) sim.mode?.dropFrom?.(b);
  b.x = o.x; b.z = o.z; b.y = best.top; b.vx = b.vz = 0; b.vy = 0;
  b.status.invisible = 0.12;
  b.action = { type: 'teleport', t: 0, dur: 0.2, lockMove: true };
  const color = b.ch.color || '#3a0ca3';
  sim.spawnArea({ shape: 'puff', color, x: x0, y: y0, z: z0, radius: 0.9, linger: 0.5, owner: b.id });
  sim.spawnArea({ shape: 'puff', color, x: b.x, y: b.y, z: b.z, radius: 0.9, linger: 0.5, owner: b.id });
  sim.emit({ kind: 'teleport', target: b.id, x0, z0, x: b.x, z: b.z });
  return true;
}
