// Habilidades de zona: red que inmoviliza (zone) y bomba de suelo con temporizador (mine).
import { applyHit, isTargetable } from '../combat.js';
import { distToBox } from '../physics.js';

export const zone = {
  start(sim, b, params) {
    const r = params.radius ?? 4;
    for (const t of sim.bodies.values()) {
      if (t === b || !isTargetable(t)) continue;
      const dx = t.x - b.x, dz = t.z - b.z;
      if (Math.hypot(dx, dz) > r + t.ch.radius) continue;
      applyHit(sim, b, t, { damage: params.damage ?? 0, knockback: 0, effect: params.effect, stun: 0.1, interrupt: true });
    }
    sim.spawnArea({ shape: params.shape || 'ring', color: params.color || '#ffffff', x: b.x, y: b.groundY, z: b.z, radius: r, linger: params.linger ?? 1, owner: b.id });
    b.action = { type: 'cast', t: 0, moveFactor: 0 };
    return true;
  },
  update(sim, b, act, dt) {
    act.t += dt;
    return act.t >= 0.35;
  },
};

export const mine = {
  start(sim, b, params) {
    // Si está pegado a un objeto que admite explosivos, la bomba se adhiere a él.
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
    b.action = { type: 'cast', t: 0, moveFactor: 0 };
    return true;
  },
  update(sim, b, act, dt) {
    act.t += dt;
    return act.t >= 0.3;
  },
};
