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
import { rush, strike, flurry, throwPlayer } from './heavy.js';
import { SPECIAL_ABILITIES } from '../special/index.js';
import { V2_ABILITIES } from './v2.js';
import { flight, teleport, beam, bolt, barrier, drain, sprint, autoEvade, blink, vehicle, identity, leap, storm, overloadObject } from './powers.js';

export const ABILITIES = {
  punch, sweep, diveStrike, dash, backstep, glider, projectile, zone, mine,
  charge, guard, buff, evade, counter, grab, bombRun, dance,
  flight, teleport, beam, bolt, barrier, drain, sprint, autoEvade, blink, vehicle, identity, leap, storm, overloadObject,
  rush, strike, flurry, throwPlayer, ...SPECIAL_ABILITIES, ...V2_ABILITIES,
};

// Habilidades de desplazamiento: no se pueden usar portando la bandera.
export const MOVEMENT_ABILITIES = new Set(['dash', 'backstep', 'glider', 'flight', 'teleport', 'sprint', 'vehicle', 'leap', 'bombRun', 'rush', 'blinkStrike', 'teleGrab', 'swing']);
