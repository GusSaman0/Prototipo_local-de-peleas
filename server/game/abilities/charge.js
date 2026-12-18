// "Mantener B": ataque cargado. El daño y el empuje escalan con la carga (0..1).
// params: mode 'melee' | 'shot', minDamage, maxDamage, knockback, reachMul, recoil, speed, range, pierce, color, tipo, heavy
import { meleeHit } from './melee.js';
import { stat } from '../combat.js';

export const charge = {
  start(sim, b, params, move, cmd) {
    const c = cmd?.charge ?? 1;
    const dmg = (params.minDamage ?? 10) + ((params.maxDamage ?? 22) - (params.minDamage ?? 10)) * c;
    if (params.mode === 'shot') {
      const dir = { ...b.face };
      sim.spawnProjectile({
        owner: b.id, shape: 'orb', color: params.color || '#ff006e', size: 0.35 + 0.25 * c,
        x: b.x + dir.x * (b.ch.radius + 0.3), y: b.y + b.ch.height * 0.6, z: b.z + dir.z * (b.ch.radius + 0.3),
        vx: dir.x * (params.speed ?? 22), vy: 0, vz: dir.z * (params.speed ?? 22),
        maxDist: (params.range ?? 12) * stat(sim, b, 'range'), traveled: 0,
        damage: dmg, knockback: (params.knockback ?? 6) * (0.6 + 0.4 * c), pierce: params.pierce ?? 1,
        tipo: params.tipo ?? 'proyectil', heavy: params.heavy ?? true, hitIds: new Set(),
      });
      b.action = { type: 'cast', t: 0, moveFactor: 0.2, dur: 0.25 };
    } else {
      b.action = { type: 'charge', t: 0, hit: new Set(), moveFactor: 0, dmg, c };
    }
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    if (act.type === 'cast') return act.t >= act.dur;
    if (act.t >= 0.06 && act.t <= 0.2) {
      const n = meleeHit(sim, b, act, {
        reach: stat(sim, b, 'reach') * (params.reachMul ?? 1.2), damage: act.dmg,
        knockback: (params.knockback ?? 12) * (0.6 + 0.4 * act.c), lift: 4, knockdownChance: params.knockdownChance ?? 0.3 * act.c,
        tipo: params.tipo ?? 'golpe', heavy: true,
      });
      if (n && params.recoil && !act.recoiled) { act.recoiled = true; b.vx -= b.face.x * params.recoil; b.vz -= b.face.z * params.recoil; }
    }
    return act.t >= 0.45;
  },
};
