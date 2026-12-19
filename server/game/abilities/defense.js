// Defensas: guardia frontal (mantener), mejora temporal de reducción de daño, aplanarse (esquiva física) y contraataque.

// Guardia frontal.
// - Capitán América A+Y (mantenido): dura mientras siga apretado el último botón de la secuencia.
// - Mr. Fantástico A+Y (escudo elástico): params.duration fija, reflect = devuelve proyectiles, repel = rechaza golpes.
export const guard = {
  start(sim, b, params, move) {
    const btn = move.key.split('+').pop();
    b.guarding = true;
    b.guardFactor = 1 - (params.reduction ?? 0.7);
    b.guardReflect = !!params.reflect;
    b.guardRepel = params.repel ?? 0;
    b.guardDeflect = !!params.deflect;   // corriente de aire de Tormenta: desvía proyectiles
    b.action = { type: params.actionType || (params.reflect ? 'elastic' : 'guard'), t: 0, moveFactor: params.moveFactor ?? 0.25, btn, keepFace: true };
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    const end = params.duration ? act.t >= params.duration
      : (!b.player.held[act.btn] && act.t > (params.minTime ?? 0.25)) || act.t > (params.maxTime ?? 6);
    if (end) { b.guarding = false; b.guardReflect = false; b.guardRepel = 0; b.guardDeflect = false; return true; }
    b.guarding = true;
    return false;
  },
};

// Red Skull A+Y: reduce el daño recibido por un tiempo.
export const buff = {
  start(sim, b, params) {
    b.status.dr = params.duration ?? 4;
    b.drAmount = params.reduction ?? 0.4;
    // brace: se planta (Rogue cruza los brazos) mientras dura.
    b.action = params.brace ? { type: 'brace', t: 0, moveFactor: params.moveFactor ?? 0.2, dur: params.duration ?? 3, keepFace: true } : { type: 'cast', t: 0, moveFactor: 0.5, dur: 0.2 };
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur; },
};

// Mr. Fantástico A+Y: se aplana y esquiva ataques físicos.
export const evade = {
  start(sim, b, params) {
    b.status.evade = params.duration ?? 0.6;
    b.evadeCounter = params.counter || null;   // Wolverine: contraataca si esquiva a alguien cerca
    if (params.counter) b.vy = Math.min(b.vy, 0);   // se queda abajo para poder contraatacar
    b.action = { type: 'flat', t: 0, moveFactor: params.moveFactor ?? 0.6, dur: params.duration ?? 0.6 };
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur; },
};

// Black Panther Y+B: ventana corta en la que un golpe alto/medio se esquiva y se devuelve.
export const counter = {
  start(sim, b, params) {
    b.status.counter = params.window ?? 0.35;
    b.action = { type: 'counter', t: 0, moveFactor: 0, dur: (params.window ?? 0.35) + 0.15 };
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur || b.status.counter <= 0 && act.t > 0.1; },
};
