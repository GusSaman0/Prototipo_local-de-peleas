// Golpes cuerpo a cuerpo genéricos: golpe (B y remates), barrida (derriba e interrumpe) y golpe en picada / al piso.
import { applyHit, isTargetable, stat } from '../combat.js';
import { isEnemy } from '../teams.js';

// Golpea a todo lo que esté frente a b dentro del alcance. Devuelve cuántos jugadores golpeó.
export function meleeHit(sim, b, act, o) {
  const { reach, arc = 0.35, damage, knockback, lift = 2, yMin = -0.6, yMax = 1.4, knockdownChance = 0, onlyGrounded = false,
    tipo = 'golpe', heavy = false, basic = false, effect = null, stun, interrupt = false, forceDown, downTime, slam } = o;
  let n = 0;
  for (const t of sim.bodies.values()) {
    if (t === b || act.hit.has(t.id) || !isTargetable(t) || !isEnemy(sim, b, t)) continue;
    if (onlyGrounded && !t.onGround) continue;
    const dy = t.y - b.y;
    if (dy < yMin - t.ch.height || dy > yMax) continue;
    const dx = t.x - b.x, dz = t.z - b.z;
    const d = Math.hypot(dx, dz);
    if (d - t.ch.radius > b.ch.radius + reach) continue;
    if (d > 0.01 && (dx * b.face.x + dz * b.face.z) / d < arc) continue;
    act.hit.add(t.id);
    if (applyHit(sim, b, t, { damage, dir: b.face, knockback, lift, knockdownChance, tipo, heavy, basic, effect, stun, interrupt, forceDown, downTime, slam })) n++;
  }
  // Objetos y edificios frente al golpe.
  for (const ob of sim.objects.values()) {
    if (ob.dead || ob.carriedBy || act.hit.has(ob.uid) || !ob.type.reactsToAbilities) continue;
    const dx = ob.x - b.x, dz = ob.z - b.z;
    const hw = ob.type.w / 2, hd = ob.type.d / 2;
    const ex = Math.max(0, Math.abs(dx) - hw), ez = Math.max(0, Math.abs(dz) - hd);
    if (Math.hypot(ex, ez) > b.ch.radius + reach) continue;
    const dl = Math.hypot(dx, dz) || 1;
    if ((dx * b.face.x + dz * b.face.z) / dl < arc - 0.3 && Math.hypot(ex, ez) > 0.3) continue;
    act.hit.add(ob.uid);
    sim.damageObject(ob, damage, { x: b.face.x * knockback * 1.5, z: b.face.z * knockback * 1.5, y: 1 }, heavy);
  }
  return n;
}

// Golpe genérico. params: damageMul, damage, knockback, reachMul, lift, knockdownChance, recoil, tipo, heavy, effect
export const punch = {
  defaultCooldown: (sim) => sim.cfg.combat.punch.cooldown,
  start(sim, b, params) {
    b.action = { type: 'punch', t: 0, hit: new Set(), moveFactor: 0.3 };
    // Cadena / látigo visible (Ghost Rider): línea hasta la punta del golpe.
    if (params.line) {
      const reach = b.ch.radius + stat(sim, b, 'reach') * (params.reachMul ?? 1);
      b.webLine = { x: b.x + b.face.x * reach, y: b.y + b.ch.height * 0.55, z: b.z + b.face.z * reach, t: 0.2, color: params.line };
    }
    return true;
  },
  update(sim, b, act, dt, params) {
    const p = sim.cfg.combat.punch;
    act.t += dt;
    const reach = stat(sim, b, 'reach') * (params.reachMul ?? 1);
    if (act.t >= p.windup && act.t <= p.windup + p.active) {
      const n = meleeHit(sim, b, act, {
        reach, damage: params.damage ?? stat(sim, b, 'damage') * (params.damageMul ?? 1),
        knockback: params.knockback ?? 5, lift: params.lift ?? 2, knockdownChance: params.knockdownChance ?? 0,
        tipo: params.tipo, heavy: params.heavy, basic: !params.heavy && !params.damageMul, effect: params.effect, interrupt: params.interrupt,
      });
      if (n && params.recoil && !act.recoiled) { act.recoiled = true; b.vx -= b.face.x * params.recoil; b.vz -= b.face.z * params.recoil; }
    }
    return act.t >= p.windup + p.active + p.recovery + (params.extraRecovery ?? 0);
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
        reach: stat(sim, b, 'reach') + 0.3 + (params.reachAdd ?? 0), arc: params.arc ?? 0.1, damage: params.damage ?? 6, knockback: 2, lift: 0,
        yMin: -0.3, yMax: 0.5, knockdownChance: params.knockdownChance ?? 0.5, onlyGrounded: true,
        tipo: params.tipo ?? 'golpe', heavy: params.heavy, stun: params.stun, interrupt: params.interrupt ?? true,
      });
    }
    return act.t >= 0.45;
  },
};

// Salta y cae golpeando el piso (Spiderman B+X, Black Panther A+X).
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
      sim.spawnArea({ shape: 'shock', color: params.color || '#ffffff', x: b.x, y: b.y, z: b.z, radius: r, linger: 0.3, owner: b.id });
      for (const t of sim.bodies.values()) {
        if (t === b || !isTargetable(t)) continue;
        const dx = t.x - b.x, dz = t.z - b.z;
        const d = Math.hypot(dx, dz);
        if (d > r + t.ch.radius || Math.abs(t.y - b.y) > 1.5) continue;
        applyHit(sim, b, t, {
          damage: params.damage ?? 12, dir: { x: dx / (d || 1), z: dz / (d || 1) }, knockback: params.knockback ?? 5, lift: 3,
          knockdownChance: params.knockdown ?? 1, tipo: params.tipo ?? 'area', heavy: true, from: { x: b.x, z: b.z },
          stun: params.stun, effect: params.effect, interrupt: params.stun ? true : undefined,
        });
      }
      for (const o of sim.objects.values()) {
        if (o.dead || !o.type.reactsToAbilities) continue;
        if (Math.hypot(o.x - b.x, o.z - b.z) > r + Math.max(o.type.w, o.type.d) / 2) continue;
        sim.damageObject(o, params.damage ?? 12, { x: (o.x - b.x) * 4, z: (o.z - b.z) * 4, y: 3 }, true);
      }
      b.vx *= 0.2; b.vz *= 0.2;
      return true;
    }
    return act.t > 2;
  },
};
