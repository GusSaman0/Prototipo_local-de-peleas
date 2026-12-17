// Golpes cuerpo a cuerpo: golpe (B), barrida (B+Y) y golpe en picada (B+X).
import { applyHit, isTargetable, stat } from '../combat.js';

// Golpea a todo lo que esté frente a b dentro del alcance. Devuelve cuántos golpeó.
export function meleeHit(sim, b, act, { reach, arc = 0.35, damage, knockback, lift = 2, yMin = -0.6, yMax = 1.4, knockdownChance = 0, onlyGrounded = false }) {
  let n = 0;
  for (const t of sim.bodies.values()) {
    if (t === b || act.hit.has(t.id) || !isTargetable(t)) continue;
    if (onlyGrounded && !t.onGround) continue;
    const dy = t.y - b.y;
    if (dy < yMin - t.ch.height || dy > yMax) continue;
    const dx = t.x - b.x, dz = t.z - b.z;
    const d = Math.hypot(dx, dz);
    if (d - t.ch.radius > b.ch.radius + reach) continue;
    if (d > 0.01 && (dx * b.face.x + dz * b.face.z) / d < arc) continue;
    act.hit.add(t.id);
    applyHit(sim, b, t, { damage, dir: b.face, knockback, lift, knockdownChance });
    n++;
  }
  // Objetos frente al golpe (cajas, barriles, piedras...).
  for (const o of sim.objects.values()) {
    if (o.dead || o.carriedBy || act.hit.has(o.uid) || !o.type.reactsToAbilities) continue;
    const dx = o.x - b.x, dz = o.z - b.z;
    const d = Math.hypot(dx, dz) - Math.max(o.type.w, o.type.d) / 2;
    if (d > b.ch.radius + reach) continue;
    const dl = Math.hypot(dx, dz) || 1;
    if ((dx * b.face.x + dz * b.face.z) / dl < arc) continue;
    act.hit.add(o.uid);
    sim.damageObject(o, damage, { x: b.face.x * knockback * 1.5, z: b.face.z * knockback * 1.5, y: 1 });
  }
  return n;
}

export const punch = {
  defaultCooldown: (sim) => sim.cfg.combat.punch.cooldown,
  start(sim, b) {
    b.action = { type: 'punch', t: 0, hit: new Set(), moveFactor: 0.3 };
    return true;
  },
  update(sim, b, act, dt) {
    const p = sim.cfg.combat.punch;
    act.t += dt;
    if (act.t >= p.windup && act.t <= p.windup + p.active) {
      meleeHit(sim, b, act, { reach: stat(sim, b, 'reach'), damage: stat(sim, b, 'damage'), knockback: 5 });
    }
    return act.t >= p.windup + p.active + p.recovery;
  },
};

export const sweep = {
  start(sim, b) {
    if (!b.onGround) return false;
    b.action = { type: 'sweep', t: 0, hit: new Set(), moveFactor: 0 };
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    if (act.t >= 0.08 && act.t <= 0.22) {
      meleeHit(sim, b, act, {
        reach: stat(sim, b, 'reach') + 0.3, arc: 0.1, damage: params.damage ?? 6, knockback: 2, lift: 0,
        yMin: -0.3, yMax: 0.5, knockdownChance: params.knockdownChance ?? 0.5, onlyGrounded: true,
      });
    }
    return act.t >= 0.45;
  },
};

export const diveStrike = {
  start(sim, b, params) {
    b.vy = params.jump ?? 10;
    b.onGround = false;
    const fwd = (params.forward ?? 4) * stat(sim, b, 'mobility');
    b.vx = b.face.x * fwd;
    b.vz = b.face.z * fwd;
    b.action = { type: 'dive', t: 0, hit: new Set(), lockMove: true };
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    if (act.t > 0.25 && b.vy < 0) b.vy = Math.min(b.vy, -18); // cae en picada
    if (act.t > 0.12 && b.onGround) {
      const r = params.radius ?? 1.6;
      sim.spawnArea({ shape: 'shock', color: '#ffffff', x: b.x, y: b.y, z: b.z, radius: r, linger: 0.3, owner: b.id });
      for (const t of sim.bodies.values()) {
        if (t === b || !isTargetable(t)) continue;
        const dx = t.x - b.x, dz = t.z - b.z;
        const d = Math.hypot(dx, dz);
        if (d > r + t.ch.radius || Math.abs(t.y - b.y) > 1.5) continue;
        applyHit(sim, b, t, { damage: params.damage ?? 12, dir: { x: dx / (d || 1), z: dz / (d || 1) }, knockback: 5, lift: 3, knockdownChance: params.knockdown ?? 1 });
      }
      b.vx *= 0.2; b.vz *= 0.2;
      return true;
    }
    return act.t > 2;
  },
};
