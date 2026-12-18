// Registro de habilidades genéricas. El JSON de cada personaje elige cuál usar en cada entrada y con qué parámetros.
// Para una habilidad nueva: crea su { start(sim, b, params, move, cmd), update(sim, b, act, dt, params) } y regístrala aquí.
import { punch, sweep, diveStrike } from './melee.js';
import { dash, backstep, glider } from './movement.js';
import { projectile } from './projectiles.js';
import { zone, mine } from './areas.js';
import { charge } from './charge.js';
import { guard, buff, evade, counter } from './defense.js';
import { grab } from './control.js';
import { bombRun, dance } from './ultimates.js';

export const ABILITIES = {
  punch, sweep, diveStrike, dash, backstep, glider, projectile, zone, mine,
  charge, guard, buff, evade, counter, grab, bombRun, dance,
};
