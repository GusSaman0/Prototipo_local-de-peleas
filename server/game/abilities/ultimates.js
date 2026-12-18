// Combos finales con lógica propia (genéricos y configurables por JSON).
import { applyHit, isTargetable } from '../combat.js';
import { isEnemy } from '../teams.js';
import { zone } from './areas.js';

// Duende Verde A+A+X+B+B: vuela en línea recta con el planeador y suelta bombas a lo largo del recorrido.
export const bombRun = {
  start(sim, b, params) {
    if (!b.gliding) {
      if (!b.hasGlider) return false;
      b.hasGlider = false;
      b.gliding = true;
    }
    const dist = params.distance ?? 10, speed = params.speed ?? 12;
    b.action = { type: 'bombRun', t: 0, lockMove: true, noCancel: false, dir: { ...b.face }, dur: dist / speed, speed, dropped: 0, every: dist / (params.bombs ?? 5) / speed };
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    b.vy = (b.groundY + (params.height ?? 3) - b.y) * 5;
    b.vx = act.dir.x * act.speed;
    b.vz = act.dir.z * act.speed;
    while (act.dropped < (params.bombs ?? 5) && act.t >= act.dropped * act.every) {
      act.dropped++;
      sim.spawnArea({ shape: 'mine', color: params.color || '#2d6a4f', x: b.x, y: 0, z: b.z, radius: params.radius ?? 2, fuse: params.fuse ?? 0.6, damage: params.damage ?? 12, owner: b.id });
    }
    if (act.t >= act.dur) { sim.endGlide(b); return true; }
    return false;
  },
};

// Black Panther X+X+B+B+Y "Danza del rey": salta en zigzag entre hasta N enemigos cercanos y remata con una onda.
export const dance = {
  start(sim, b, params) {
    const range = params.range ?? 8;
    const targets = [...sim.bodies.values()]
      .filter((t) => t !== b && isTargetable(t) && isEnemy(sim, b, t) && Math.hypot(t.x - b.x, t.z - b.z) <= range)
      .sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z))
      .slice(0, params.maxTargets ?? 3)
      .map((t) => t.id);
    b.status.invuln = Math.max(b.status.invuln, 0.2 * targets.length + 0.4);
    b.action = { type: 'dance', t: 0, lockMove: true, noCancel: true, targets, idx: 0, stepT: 0 };
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    act.stepT += dt;
    const step = params.step ?? 0.2;
    const id = act.targets[act.idx];
    const t = id && sim.bodies.get(id);
    if (t && act.idx < act.targets.length) {
      const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz) || 1;
      b.face = { x: dx / d, z: dz / d };
      const k = Math.min(1, act.stepT / step);
      b.vx = (dx / step) * (1 - k) * 1.2; b.vz = (dz / step) * (1 - k) * 1.2; b.vy = 2;
      if (act.stepT >= step) {
        if (isTargetable(t)) applyHit(sim, b, t, { damage: params.damage ?? 10, dir: b.face, knockback: 3, lift: 2, tipo: 'golpe', stun: 0.4 });
        act.idx++;
        act.stepT = 0;
      }
      return false;
    }
    act.idx = act.targets.length;
    // Remate: onda cinética
    zone.start(sim, b, { radius: params.burstRadius ?? 3, damage: params.burstDamage ?? 10, knockback: 10, lift: 5, shape: 'shock', color: params.color || '#9d4edd', tipo: 'area' });
    b.vx = b.vz = 0;
    b.action = { type: 'cast', t: 0, dur: 0.3, moveFactor: 0 };
    return false;
  },
};
