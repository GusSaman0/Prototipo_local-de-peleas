// Habilidades de zona genéricas.
// zone: golpe en área inmediato (círculo, cono al frente con offset, o cruz) y opcionalmente una zona que
//       sigue dañando por un tiempo (ticks). Puede escalar con el daño recibido (explosión cinética).
// mine: bomba con temporizador (en el suelo, pegada a un objeto, o marcando un objetivo a distancia).
import { applyHit, isTargetable, recentDamage } from '../combat.js';
import { distToBox } from '../physics.js';
import { aimAssist } from './projectiles.js';

// ¿El punto (px,pz) cae dentro del patrón de la zona?
export function inPattern(a, px, pz, pr = 0) {
  const dx = px - a.x, dz = pz - a.z;
  if (a.pattern === 'cross') {
    const c = Math.cos(a.angle || 0), s = Math.sin(a.angle || 0);
    const lx = dx * c + dz * s, lz = -dx * s + dz * c;
    const w = (a.width ?? 1.2) / 2 + pr, L = a.radius + pr;
    return (Math.abs(lx) <= L && Math.abs(lz) <= w) || (Math.abs(lz) <= L && Math.abs(lx) <= w);
  }
  return Math.hypot(dx, dz) <= a.radius + pr;
}

export const zone = {
  start(sim, b, params) {
    let r = params.radius ?? 4;
    const off = params.offset ?? 0;
    const cx = b.x + b.face.x * off, cz = b.z + b.face.z * off;
    let damage = params.damage ?? 0;
    if (params.scaleWithDamage) {
      const stored = recentDamage(b);
      damage = (params.damage ?? 8) + stored * params.scaleWithDamage;
      r = r * (1 + Math.min(1, stored / 60) * 0.5);
      b.damageLog = [];
    }
    const a = {
      shape: params.shape || 'ring', color: params.color || '#ffffff', x: cx, y: b.groundY, z: cz, radius: r,
      pattern: params.pattern || 'circle', width: params.width, angle: Math.atan2(b.face.z, b.face.x),
      linger: params.linger ?? 0.6, owner: b.id, effect: params.areaEffect,
    };
    const hitOnce = (t) => {
      const dx = t.x - cx, dz = t.z - cz, d = Math.hypot(dx, dz) || 1;
      applyHit(sim, b, t, {
        damage, knockback: params.knockback ?? 0, lift: params.lift ?? 0, dir: { x: dx / d, z: dz / d },
        effect: params.effect, stun: params.stun ?? 0.1, interrupt: true, knockdownChance: params.knockdownChance ?? 0,
        tipo: params.tipo ?? 'area', heavy: params.heavy ?? true, from: { x: cx, z: cz },
      });
    };
    const hits = damage > 0 || (params.knockback ?? 0) > 0 || params.effect || params.stun;
    for (const t of sim.bodies.values()) {
      if (!hits || t === b || !isTargetable(t)) continue;
      if (inPattern(a, t.x, t.z, t.ch.radius)) hitOnce(t);
    }
    if (damage > 0) {
      for (const o of sim.objects.values()) {
        if (o.dead || !o.type.reactsToAbilities) continue;
        if (!inPattern(a, o.x, o.z, Math.max(o.type.w, o.type.d) / 2)) continue;
        const dx = o.x - cx, dz = o.z - cz, d = Math.hypot(dx, dz) || 1;
        sim.damageObject(o, damage, { x: (dx / d) * (params.knockback ?? 0), z: (dz / d) * (params.knockback ?? 0), y: 1 }, true);
      }
    }
    // Zona persistente con daño por ticks (Red Skull).
    if (params.duration) {
      a.linger = params.duration;
      a.tick = params.tickEvery ?? 0.5;
      a.tickDamage = params.tickDamage ?? 4;
      a.tickStun = params.tickStun ?? 0.2;
      a.nextTick = a.tick;
      a.tipo = params.tipo ?? 'area';
    }
    sim.spawnArea(a);
    b.action = { type: 'cast', t: 0, moveFactor: 0, dur: params.castTime ?? 0.35 };
    return true;
  },
  update(sim, b, act, dt) {
    act.t += dt;
    return act.t >= act.dur;
  },
};

export const mine = {
  start(sim, b, params) {
    // Trampa en el suelo (telaraña de Spiderman): dura params.duration, se activa al pisarla.
    if (params.trap) {
      sim.spawnArea({
        shape: 'webtrap', color: params.color || '#f1faee', x: b.x - b.face.x * 0.2, y: b.groundY, z: b.z - b.face.z * 0.2,
        radius: params.radius ?? 1.3, linger: params.duration ?? 4, trap: { root: params.root ?? 1, stun: params.stun ?? 0 }, damage: params.damage ?? 0, owner: b.id,
      });
      b.action = { type: 'cast', t: 0, moveFactor: 0.3, dur: 0.2 };
      return true;
    }
    // Marca a distancia (disparo desde arriba de Red Skull)
    if (params.place === 'target') {
      const range = params.range ?? 7;
      const best = aimAssist(sim, b, range, 0.6);
      const dist = best ? best.d : (params.defaultDistance ?? 4);
      const dir = best ? best.dir : b.face;
      sim.spawnArea({
        shape: 'mark', color: params.color || '#ff006e',
        x: b.x + dir.x * dist, y: 0, z: b.z + dir.z * dist,
        radius: params.radius ?? 1.6, fuse: params.fuse ?? 0.45, damage: params.damage ?? 14, owner: b.id,
        knockdownChance: params.knockdownChance ?? 0.2,
      });
      b.action = { type: 'cast', t: 0, moveFactor: 0.3, dur: 0.25 };
      return true;
    }
    // Pegada a un objeto que admite explosivos, si está al lado.
    let attach = null;
    for (const o of sim.objects.values()) {
      if (o.dead || !o.type.acceptsExplosives) continue;
      if (distToBox(b.x, b.z, o) <= b.ch.radius + 0.9) { attach = o; break; }
    }
    sim.spawnArea({
      shape: 'mine', color: params.color || '#d00000',
      x: attach ? attach.x : b.x, y: attach ? attach.y + attach.type.h : b.groundY, z: attach ? attach.z : b.z,
      radius: params.radius ?? 2.5, fuse: params.fuse ?? 2.5, damage: params.damage ?? 18,
      attachTo: attach?.uid ?? null, owner: b.id,
    });
    b.action = { type: 'cast', t: 0, moveFactor: 0, dur: 0.3 };
    return true;
  },
  update(sim, b, act, dt) {
    act.t += dt;
    return act.t >= act.dur;
  },
};
