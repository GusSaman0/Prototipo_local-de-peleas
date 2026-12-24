// Proyectiles genéricos: recto (telaraña, pistola), en arco (bomba), escudo que rebota entre enemigos.
// params: speed, range, arc, damage, explodeRadius, effect, shape, color, bounces, bounceRange, returns, tipo
import { stat, isTargetable } from '../combat.js';
import { isEnemy } from '../teams.js';

const BOMB_GRAVITY = 20;

// Enemigo más cercano dentro de un cono frente a b (asistencia de puntería).
export function aimAssist(sim, b, range, cone = 0.8, exclude = null) {
  let best = null;
  for (const t of sim.bodies.values()) {
    if (t === b || !isTargetable(t) || exclude?.has(t.id) || !isEnemy(sim, b, t)) continue;
    const dx = t.x - b.x, dz = t.z - b.z;
    const d = Math.hypot(dx, dz);
    if (d > range || d < 0.01) continue;
    const dot = (dx * b.face.x + dz * b.face.z) / d;
    if (dot < cone) continue;
    const score = d / dot;
    if (!best || score < best.score) best = { score, d, t, dir: { x: dx / d, z: dz / d } };
  }
  return best;
}

export const projectile = {
  start(sim, b, params) {
    if (params.requiresShield && !b.hasShield) return false;
    const range = (params.range ?? 10) * stat(sim, b, 'range');
    const speed = params.speed ?? 18;
    let dir = { ...b.face }, dist = range;
    const best = aimAssist(sim, b, range);
    if (best) { dir = best.dir; dist = Math.max(2, best.d); b.face = { ...dir }; }

    const y0 = b.y + b.ch.height * 0.6;
    const p = {
      owner: b.id, shape: params.shape || 'orb', color: params.color || '#ffffff',
      x: b.x + dir.x * (b.ch.radius + 0.3), y: y0, z: b.z + dir.z * (b.ch.radius + 0.3),
      vx: dir.x * speed, vy: 0, vz: dir.z * speed,
      maxDist: range, traveled: 0, arc: !!params.arc,
      damage: params.damage ?? 0, explodeRadius: params.explodeRadius ?? 0, effect: params.effect || null, categoria: params.categoria, size: params.size,
      knockback: params.knockback ?? 1.5, tipo: params.arc ? 'area' : (params.tipo ?? 'proyectil'), heavy: !!params.heavy,
      bounces: params.bounces ?? 0, bounceRange: params.bounceRange ?? 8, returns: !!params.returns, hitIds: new Set(),
      speed,
    };
    // Recto: baja o sube hacia el pecho del objetivo (de pie). Agacharse lo deja pasar por encima.
    if (!p.arc && best) p.vy = (best.t.y + best.t.ch.height * 0.6 - y0) / (best.d / speed);
    else if (!p.arc && b.y > 0.3) p.vy = -(b.y) / (range / speed);
    if (p.arc) {
      const T = dist / speed;
      p.vy = (0.5 * BOMB_GRAVITY * T * T - (y0 - b.groundY)) / T;
      p.maxDist = Infinity;
    }
    if (params.requiresShield) { b.hasShield = false; p.isShield = true; }
    sim.spawnProjectile(p);
    // Abanico (medias lunas de Moon Knight): copias giradas a los lados.
    const count = params.count ?? 1, spread = params.spread ?? 0.2;
    for (let i = 1; i < count; i++) {
      const k = Math.ceil(i / 2) * (i % 2 ? 1 : -1), a = k * spread;
      const c = Math.cos(a), s = Math.sin(a);
      const vx = p.vx * c - p.vz * s, vz = p.vx * s + p.vz * c;
      sim.spawnProjectile({ ...p, vx, vz, hitIds: new Set(), traveled: 0, a: Math.atan2(vz, vx) });
    }
    b.action = { type: 'cast', t: 0, moveFactor: 0.4 };
    return true;
  },
  update(sim, b, act, dt, params = {}) {
    act.t += dt;
    return act.t >= (params.castTime ?? 0.2);   // castTime: deja ver la animación del disparo (Strange)
  },
  gravity: BOMB_GRAVITY,
};
