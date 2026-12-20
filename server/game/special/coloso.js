// Coloso: su final (piel de acero, ironSkin) y el empuje contra obstáculos (slam) son genéricos en abilities/heavy.js
// y combat.js. Aquí solo queda lo propio: mientras es de acero empuja más fuerte lo que toca.
export const steelBody = {
  modifyOutgoing(sim, b, hit, params) {
    if (!(b.status.steel > 0)) return hit;
    return { ...hit, damage: (hit.damage || 0) * (params?.steelDamageMul ?? 1.2), knockback: (hit.knockback ?? 6) * (params?.steelKnockbackMul ?? 1.3) };
  },
};

// Coloso final: piel de acero. Indestructible unos segundos (sin daño, empuje ni aturdimiento) y cambio visual.
export const ironSkin = {
  start(sim, b, params) {
    b.status.steel = params.duration ?? 5;
    b.action = { type: 'cast', t: 0, dur: params.castTime ?? 0.4, moveFactor: 0 };
    sim.emit({ kind: 'steel', target: b.id, d: b.status.steel });
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur; },
};

