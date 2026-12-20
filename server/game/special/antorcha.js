import { stat } from '../combat.js';

// La Antorcha Humana: forma HUMANA en el piso y FUEGO al volar (A+A). Al cambiar avisa (pantalla y su teléfono:
// "¡Flamas, a mí!"). Lo que cambia en fuego viene del JSON (pasiva.params): damageMul, burn (s de quemadura), speedMul.
export const fireForm = {
  init(sim, b) { b.form = null; },
  onTick(sim, b, dt, params) {
    const f = b.flight ? 'fuego' : null;
    if (f !== b.form) {
      b.form = f;
      sim.emit({ kind: 'form', target: b.id, form: f || 'humana' });
    }
  },
  modifyOutgoing(sim, b, hit, params) {
    if (b.form !== 'fuego' || hit.dot) return hit;
    const effect = { ...(hit.effect || {}) };
    if (params?.burn) effect.burn = Math.max(effect.burn || 0, params.burn);
    return { ...hit, damage: (hit.damage || 0) * (params?.damageMul ?? 1.25), effect, categoria: 'fuego' };
  },
  speedMul(sim, b, v, params) { return b.form === 'fuego' ? (params?.speedMul ?? 1) : 1; },
};

// Lluvia de proyectiles sobre un área al frente (Antorcha X+A+X).
// params: distance, radius, drops, duration, damage, explodeRadius, effect, color, height
export const rain = {
  start(sim, b, params) {
    const dist = (params.distance ?? 6) * stat(sim, b, 'range');
    b.action = { type: 'cast', t: 0, dur: params.castTime ?? 0.35, moveFactor: 0.3 };
    const cx = b.x + b.face.x * dist, cz = b.z + b.face.z * dist;
    const drops = params.drops ?? 10, dur = params.duration ?? 1.5, r = params.radius ?? 3;
    sim.spawnArea({ shape: 'mark', color: params.color || '#ff7b00', x: cx, y: 0, z: cz, radius: r, linger: dur + 0.3, owner: b.id, visualOnly: true });
    for (let i = 0; i < drops; i++) {
      sim.timers.push({ t: (i / drops) * dur + 0.2, fn: () => {
        if (!sim.bodies.has(b.id)) return;
        const ang = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * r;
        sim.spawnProjectile({
          owner: b.id, shape: 'orb', color: params.color || '#ff7b00', size: 0.3,
          x: cx + Math.cos(ang) * rr, y: params.height ?? 8, z: cz + Math.sin(ang) * rr, vx: 0, vy: -(params.fallSpeed ?? 16), vz: 0,
          maxDist: 99, traveled: 0, damage: params.damage ?? 7, knockback: 3, explodeRadius: params.explodeRadius ?? 1.1,
          effect: params.effect, sparesOwner: true, tipo: 'area', categoria: params.categoria ?? 'fuego', hitIds: new Set(),
        });
      } });
    }
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur; },
};
