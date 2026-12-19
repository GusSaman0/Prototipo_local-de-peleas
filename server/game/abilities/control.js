// Control: agarre que inmoviliza y comprime (Mr. Fantástico A+B).
import { applyHit, isTargetable } from '../combat.js';
import { isEnemy } from '../teams.js';

export const grab = {
  start(sim, b, params) {
    const reach = params.reach ?? 3.5;
    let best = null;
    for (const t of sim.bodies.values()) {
      if (t === b || !isTargetable(t) || !isEnemy(sim, b, t)) continue;
      const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz);
      if (d - t.ch.radius > b.ch.radius + reach || d < 0.01) continue;
      const dot = (dx * b.face.x + dz * b.face.z) / d;
      if (dot < 0.5) continue;
      if (!best || d < best.d) best = { t, d };
    }
    const carry = !!(params.carry && best);
    b.action = { type: 'grab', t: 0, lockMove: !carry, moveFactor: carry ? (params.carry.moveFactor ?? 0.7) : 0, noCancel: !!best, target: best?.t.id ?? null, ticks: 0, dur: best ? (params.duration ?? 1.5) : 0.35 };
    if (best && params.hold !== false) {   // hold:false = solo jala (no inmoviliza)
      const t = best.t;
      t.status.root = Math.max(t.status.root, b.action.dur);
      t.vx = t.vz = 0;
    }
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    const t = act.target && sim.bodies.get(act.target);
    if (t && !t.ko) {
      // Cadena de Ghost Rider: además jala al atrapado hacia él.
      if (params.pull) {
        const dx = b.x - t.x, dz = b.z - t.z, d = Math.hypot(dx, dz);
        const min = b.ch.radius + t.ch.radius + 0.3;
        if (d > min) { const k = Math.min(d - min, params.pull * dt); t.x += (dx / d) * k; t.z += (dz / d) * k; }
      }
      // Wolverine A+B: lo lleva cargando frente a él y al final lo avienta.
      if (params.carry) {
        const off = b.ch.radius + t.ch.radius + 0.15;
        t.x = b.x + b.face.x * off; t.z = b.z + b.face.z * off; t.y = b.y + 0.3; t.vx = t.vz = t.vy = 0;
        if (act.t + dt >= act.dur && !act.thrown) {
          act.thrown = true;
          applyHit(sim, b, t, { damage: params.carry.throwDamage ?? 6, dir: { ...b.face }, knockback: params.carry.throwKnockback ?? 14, lift: 5, interrupt: true, tipo: 'golpe', knockdownChance: params.carry.knockdownChance ?? 0.5 });
        }
      }
      if (params.line !== false) b.webLine = { x: t.x, y: t.y + t.ch.height * 0.5, z: t.z, t: 0.05, color: params.line };
      const ticks = params.ticks ?? 4;
      const due = Math.floor((act.t / act.dur) * ticks);
      while (act.ticks < Math.min(ticks, due + 1) && act.t > 0.1) {
        act.ticks++;
        applyHit(sim, b, t, { damage: (params.damage ?? 16) / ticks, knockback: 0, stun: 0.3, tipo: params.tipo ?? 'golpe' });
      }
    }
    return act.t >= act.dur;
  },
};
