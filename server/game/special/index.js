// Lógica propia de los personajes de la Fase 6 (una carpeta por personaje). Se registra junto a las habilidades/pasivas genéricas.
import { immunity } from './juggernaut.js';
import { steelBody, ironSkin } from './coloso.js';
import { reflect } from './la-mole.js';
import { fireForm, rain } from './antorcha.js';
import { regeneration, placeBomb, selfDestruct, screenCover } from './deadpool.js';

export const SPECIAL_ABILITIES = { ironSkin, reflect, rain, placeBomb, selfDestruct, screenCover };
export const SPECIAL_PASSIVES = { inmunidad: immunity, cuerpoDeAcero: steelBody, formaFuego: fireForm, regeneracion: regeneration };
