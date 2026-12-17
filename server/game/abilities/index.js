// Registro de habilidades. El JSON de cada personaje elige cuál usar y con qué parámetros.
// Para una habilidad nueva: crea su { start, update } y regístrala aquí.
import { punch, sweep, diveStrike } from './melee.js';
import { dash, backstep, glider } from './movement.js';
import { projectile } from './projectiles.js';
import { zone, mine } from './areas.js';

export const ABILITIES = { punch, sweep, diveStrike, dash, backstep, glider, projectile, zone, mine };
