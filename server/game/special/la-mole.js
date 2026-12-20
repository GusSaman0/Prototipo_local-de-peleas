// La Mole: reflejo (Y+B). El daño devuelto lo resuelve combat.js mientras dure status.reflect.
// La Mole Y+B: se planta y devuelve todo el daño que reciba durante la ventana (config.reflect).
export const reflect = {
  start(sim, b, params) {
    const w = params.window ?? sim.cfg.reflect.window;
    b.status.reflect = w;
    b.reflectMul = params.damageMul ?? sim.cfg.reflect.damageMul;
    b.action = { type: 'reflect', t: 0, dur: w, moveFactor: params.moveFactor ?? sim.cfg.reflect.moveFactor, keepFace: true, lockMove: true };
    b.vx = b.vz = 0;
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur; },
};

