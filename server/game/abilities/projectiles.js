// Proyectiles: telaraña (recta, aplica efecto) y bomba (parabólica, explota en área).
import { stat, isTargetable } from '../combat.js';

const BOMB_GRAVITY = 20;

export const projectile = {
  start(sim, b, params) {
    const range = (params.range ?? 10) * stat(sim, b, 'range');
    const speed = params.speed ?? 18;

    // Asistencia de puntería: el enemigo más cercano dentro de un cono frente a ti.
    let dir = { ...b.face }, dist = range;
    let best = null;
    for (const t of sim.bodies.values()) {
      if (t === b || !isTargetable(t)) continue;
      const dx = t.x - b.x, dz = t.z - b.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.01) continue;
      const dot = (dx * b.face.x + dz * b.face.z) / d;
      if (dot < 0.8) continue;
      const score = d / dot;
      if (!best || score < best.score) best = { score, d, dir: { x: dx / d, z: dz / d } };
    }
    if (best) { dir = best.dir; dist = Math.max(2, best.d); b.face = { ...dir }; }

    const y0 = b.y + b.ch.height * 0.6;
    const p = {
      owner: b.id, shape: params.shape || 'orb', color: params.color || '#ffffff',
      x: b.x + dir.x * (b.ch.radius + 0.3), y: y0, z: b.z + dir.z * (b.ch.radius + 0.3),
      vx: dir.x * speed, vy: 0, vz: dir.z * speed,
      maxDist: range, traveled: 0, arc: !!params.arc,
      damage: params.damage ?? 0, explodeRadius: params.explodeRadius ?? 0, effect: params.effect || null,
    };
    if (p.arc) {
      const T = dist / speed;
      p.vy = (0.5 * BOMB_GRAVITY * T * T - (y0 - b.groundY)) / T;
      p.maxDist = Infinity;
    }
    sim.spawnProjectile(p);
    b.action = { type: 'cast', t: 0, moveFactor: 0.4 };
    return true;
  },
  update(sim, b, act, dt) {
    act.t += dt;
    return act.t >= 0.2;
  },
  gravity: BOMB_GRAVITY,
};
