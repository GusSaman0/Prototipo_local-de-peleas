// Fuerza bruta (Fase 6): embestidas que rompen muros, golpes con derribo, ráfagas y levantar/lanzar jugadores. Todo número sale de params (JSON) o de config.heavy.
import { applyHit, isTargetable, stat } from '../combat.js';
import { isEnemy } from '../teams.js';
import { isSolid, distToBox } from '../physics.js';
import { meleeHit } from './melee.js';

// ¿b puede levantar a t? Clase de peso del objetivo <= lo que b levanta (config.weight).
export function canLift(b, t) {
  return (t.weightClass ?? 2) <= (b.liftClass ?? 2) && !t.boss;
}

// Rompe un objeto aunque no reaccione a habilidades (pilares, postes, compuertas): solo con "rompeBlindados".
export function breakArmored(sim, o) {
  if (o.dead) return false;
  if (!sim.cfg.heavy.breakArmored.types.includes(o.type.id)) return false;
  o.dead = true;
  o.respawnT = sim.cfg.heavy.breakArmored.respawn;
  sim.emit({ kind: 'break', uid: o.uid, type: o.type.id, x: o.x, y: o.y, z: o.z, color: o.type.color, size: Math.max(o.type.w, o.type.h, o.type.d) });
  return true;
}

// Embestida en línea recta. params: castTime, speed, duration, damage, knockback, lift, stun, knockdownChance,
//   forceDown, slam (empujado contra pared = daño extra), carryPlayers (los arrastra), endStun, objectDamage, breakArmored
export const rush = {
  start(sim, b, params) {
    b.action = { type: 'rush', t: 0, lockMove: true, keepFace: true, noCancel: !!params.noCancel, hit: new Set(), dir: { ...b.face }, carried: new Set() };
    return true;
  },
  update(sim, b, act, dt, p) {
    act.t += dt;
    const cast = p.castTime ?? 0.12;
    if (act.t < cast) { b.vx = b.vz = 0; return false; }
    const speed = p.speed ?? 11;
    b.vx = act.dir.x * speed; b.vz = act.dir.z * speed;
    const reach = b.ch.radius + 0.45;
    // Jugadores al frente
    for (const t of sim.bodies.values()) {
      if (t === b || !isTargetable(t) || !isEnemy(sim, b, t) || t.heldBy != null || Math.abs(t.y - b.y) > 1.4) continue;
      const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz) || 0.01;
      if (d - t.ch.radius > reach || (dx * act.dir.x + dz * act.dir.z) / d < 0.2) continue;
      if (p.carryPlayers) {
        if (!act.carried.has(t.id)) {
          act.carried.add(t.id);
          applyHit(sim, b, t, { damage: p.damage ?? 10, knockback: 0, stun: 0.5, tipo: 'golpe', heavy: true, interrupt: true, categoria: 'fisico' });
        }
        // Lo lleva empujando frente a él (conserva su lado para que no se encimen).
        const side = (dx * -act.dir.z + dz * act.dir.x);
        const off = b.ch.radius + t.ch.radius + 0.1;
        t.x = b.x + act.dir.x * off - act.dir.z * side * 0.5;
        t.z = b.z + act.dir.z * off + act.dir.x * side * 0.5;
        t.vx = b.vx; t.vz = b.vz;
        t.status.stun = Math.max(t.status.stun, 0.2);
      } else if (!act.hit.has(t.id)) {
        act.hit.add(t.id);
        applyHit(sim, b, t, {
          damage: p.damage ?? 14, dir: { ...act.dir }, knockback: p.knockback ?? 13, lift: p.lift ?? 4, stun: p.stun,
          knockdownChance: p.knockdownChance ?? 0, forceDown: p.forceDown, slam: p.slam, tipo: 'golpe', heavy: true, interrupt: true, categoria: 'fisico',
        });
      }
    }
    // Objetos al frente: daño fuerte; si no se rompe y no se mueve, la embestida se detiene.
    let blocked = false;
    for (const o of sim.objects.values()) {
      if (o.dead || o.carriedBy || o.type.size === 'small' || o.type.plate) continue;
      if (distToBox(b.x + act.dir.x * 0.3, b.z + act.dir.z * 0.3, o) > b.ch.radius + 0.15) continue;
      if (o.y > b.y + b.ch.height || o.y + o.type.h < b.y + 0.2) continue;
      if (!act.hit.has(o.uid)) {
        act.hit.add(o.uid);
        if (o.type.reactsToAbilities) sim.damageObject(o, p.objectDamage ?? 40, { x: act.dir.x * 18, z: act.dir.z * 18, y: 3 }, true);
        if (p.breakArmored && breakArmored(sim, o)) { sim.emit({ kind: 'smash', target: b.id, uid: o.uid }); continue; }
        if (o.dead) sim.emit({ kind: 'smash', target: b.id, uid: o.uid });
      }
      if (isSolid(o) && !o.type.movable) blocked = true;
    }
    const end = act.t >= cast + (p.duration ?? 0.6) || (blocked && act.t > cast + 0.05);
    if (end) {
      if (p.carryPlayers) for (const id of act.carried) {
        const t = sim.bodies.get(id);
        if (t && !t.ko) applyHit(sim, b, t, { damage: p.endDamage ?? 6, dir: { ...act.dir }, knockback: p.knockback ?? 8, lift: 3, stun: p.endStun ?? 1, tipo: 'golpe', heavy: true, interrupt: true, unavoidable: true });
      }
      if (blocked) { b.vx = -act.dir.x * 3; b.vz = -act.dir.z * 3; } else { b.vx *= 0.3; b.vz *= 0.3; }
      return true;
    }
    return false;
  },
};

// Golpe único con tiempos propios. around:true = alrededor de sí (derribar a los cercanos).
// params: windup, active, recovery, damage | damageMul, knockback, lift, stun, forceDown, downTime, slam, reachMul, arc, radius, shape, color
export const strike = {
  start(sim, b, params) {
    b.action = { type: params.actionType || 'strike', t: 0, hit: new Set(), moveFactor: params.moveFactor ?? 0, keepFace: true };
    return true;
  },
  update(sim, b, act, dt, p) {
    act.t += dt;
    const w = p.windup ?? 0.15, a = p.active ?? 0.1;
    if (act.t >= w && !act.done) {
      const dmg = p.damage ?? stat(sim, b, 'damage') * (p.damageMul ?? 1.5);
      if (p.around) {
        const r = p.radius ?? 2.8;
        for (const t of sim.bodies.values()) {
          if (t === b || !isTargetable(t) || !isEnemy(sim, b, t) || act.hit.has(t.id)) continue;
          const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz) || 1;
          if (d - t.ch.radius > r || Math.abs(t.y - b.y) > 1.5) continue;
          act.hit.add(t.id);
          applyHit(sim, b, t, { damage: dmg, dir: { x: dx / d, z: dz / d }, knockback: p.knockback ?? 7, lift: p.lift ?? 3, stun: p.stun, forceDown: p.forceDown, downTime: p.downTime, knockdownChance: p.knockdownChance ?? 0, slam: p.slam, tipo: p.tipo ?? 'area', heavy: true, interrupt: true, from: { x: b.x, z: b.z } });
        }
        sim.spawnArea({ shape: p.shape || 'shock', color: p.color || '#ffd166', x: b.x, y: b.groundY, z: b.z, radius: r, linger: 0.35, owner: b.id });
        act.done = true;
      } else {
        meleeHit(sim, b, act, { reach: stat(sim, b, 'reach') * (p.reachMul ?? 1.2), arc: p.arc ?? 0.3, damage: dmg, knockback: p.knockback ?? 8, lift: p.lift ?? 3, stun: p.stun, effect: p.effect, forceDown: p.forceDown, downTime: p.downTime, slam: p.slam, tipo: p.tipo ?? 'golpe', heavy: true, interrupt: true });
        if (act.t >= w + a) act.done = true;
      }
    }
    return act.t >= w + a + (p.recovery ?? 0.25);
  },
};

// Ráfaga de golpes (B+B+B de La Mole, katanas de Deadpool). params: hits, every, damageMul, lastKnockback, reachMul
export const flurry = {
  start(sim, b, params) {
    b.action = { type: params.actionType || 'flurry', t: 0, n: 0, moveFactor: params.moveFactor ?? 0.25, keepFace: true };
    return true;
  },
  update(sim, b, act, dt, p) {
    act.t += dt;
    const hits = p.hits ?? 3, every = p.every ?? 0.18;
    while (act.n < hits && act.t >= 0.05 + act.n * every) {
      const last = act.n === hits - 1;
      act.n++;
      meleeHit(sim, b, { hit: new Set() }, {
        reach: stat(sim, b, 'reach') * (p.reachMul ?? 1.1), damage: stat(sim, b, 'damage') * (p.damageMul ?? 0.6),
        knockback: last ? (p.lastKnockback ?? 9) : 1.5, lift: last ? 3 : 0, stun: last ? 0.4 : 0.25, tipo: 'golpe', interrupt: last, heavy: last,
      });
      b.vx += b.face.x * (p.step ?? 1.5); b.vz += b.face.z * (p.step ?? 1.5);
    }
    return act.t >= 0.05 + hits * every + 0.15;
  },
};

// Levantar y lanzar a un jugador (Juggernaut A+B). Si es demasiado pesado, solo lo empuja.
// params: reach, liftTime, damage, knockback, lift, shoveDamage, shoveKnockback
export const throwPlayer = {
  start(sim, b, params) {
    const reach = params.reach ?? 1.6;
    let best = null;
    for (const t of sim.bodies.values()) {
      if (t === b || !isTargetable(t) || !isEnemy(sim, b, t) || t.heldBy != null) continue;
      const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz) || 0.01;
      if (d - t.ch.radius > b.ch.radius + reach || (dx * b.face.x + dz * b.face.z) / d < 0.4) continue;
      if (!best || d < best.d) best = { t, d };
    }
    if (best && !canLift(b, best.t)) {
      applyHit(sim, b, best.t, { damage: params.shoveDamage ?? 8, dir: { ...b.face }, knockback: params.shoveKnockback ?? 9, lift: 2, tipo: 'golpe', interrupt: true });
      sim.emit({ kind: 'tooHeavy', target: b.id, by: best.t.id });
      b.action = { type: 'strike', t: 0, dur: 0.35, moveFactor: 0 };
      return true;
    }
    b.action = { type: 'lift', t: 0, dur: best ? (params.liftTime ?? 0.55) : 0.35, moveFactor: 0, keepFace: true, noCancel: !!best, target: best?.t.id ?? null };
    if (best) { best.t.heldBy = b.id; best.t.vx = best.t.vz = 0; }
    return true;
  },
  update(sim, b, act, dt, p) {
    act.t += dt;
    if (act.t < act.dur) return false;
    const t = act.target != null && sim.bodies.get(act.target);
    if (t && t.heldBy === b.id) {
      t.heldBy = null;
      t.x = b.x + b.face.x * (b.ch.radius + t.ch.radius + 0.2); t.z = b.z + b.face.z * (b.ch.radius + t.ch.radius + 0.2); t.y = b.y + 1.2;
      applyHit(sim, b, t, { damage: p.damage ?? 16, dir: { ...b.face }, knockback: p.knockback ?? 15, lift: p.lift ?? 6, forceDown: true, slam: true, tipo: 'golpe', heavy: true, interrupt: true, unavoidable: true });
      sim.emit({ kind: 'throwBody', target: b.id, by: t.id });
    }
    return true;
  },
  // Si lo interrumpen (no debería: noCancel), suelta al levantado.
  onCancel(sim, b) { const t = b.action?.target != null && sim.bodies.get(b.action.target); if (t && t.heldBy === b.id) t.heldBy = null; },
};

