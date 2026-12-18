// Carga data/objects/*.json: tipos de objeto interactivo.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'objects');
const SIZES = new Set(['small', 'medium', 'large']);

export function loadObjectTypes() {
  const types = new Map();
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.json'))) {
    const o = JSON.parse(readFileSync(path.join(DIR, f), 'utf8'));
    if (!o.id) throw new Error(`${f}: falta "id"`);
    if (!SIZES.has(o.size)) throw new Error(`${f}: "size" debe ser small, medium o large`);
    const [w, h, d] = Array.isArray(o.dims) ? o.dims.map(Number) : [1, 1, 1];
    types.set(o.id, {
      id: o.id, name: o.name || o.id, size: o.size,
      shape: o.shape || 'box', color: o.color || '#cccccc', accent: o.accent || null,
      w, h, d,
      weight: Number(o.weight) || 10,
      hp: Number(o.hp) || 0,                 // 0 = indestructible
      movable: !!o.movable,
      pickup: !!o.pickup,                    // pequeño que se carga
      grab: !!o.grab,                        // mediano que se carga o arrastra
      heal: Number(o.heal) || 0,
      respawn: Number(o.respawn) || 0,
      throwDamage: Number(o.throwDamage) || 0,
      cover: !!o.cover,                      // bloquea proyectiles
      grapple: !!o.grapple,
      terminal: !!o.terminal,
      gate: !!o.gate,
      glider: !!o.glider,
      explosive: o.explosive || null,        // explota al destruirse
      acceptsExplosives: !!o.acceptsExplosives,
      reactsToAbilities: o.reactsToAbilities !== false,
      spawnOnly: !!o.spawnOnly,
      vault: !!o.vault,                      // Black Panther se impulsa desde aquí
      plate: !!o.plate,                      // placa de presión
      shield: !!o.shield,                    // escudo del Capitán (activa placas)
      heavyMultiplier: Number(o.heavyMultiplier) || 0,
      stages: !!o.stages,                    // muestra daño progresivo
    });
  }
  return types;
}
