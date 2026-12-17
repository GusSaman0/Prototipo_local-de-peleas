// Carga data/maps/<id>.json y valida que los objetos colocados existan.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'maps');

export function loadMap(id, objectTypes) {
  const m = JSON.parse(readFileSync(path.join(DIR, `${id}.json`), 'utf8'));
  for (const o of m.objects || []) {
    if (!objectTypes.has(o.type)) throw new Error(`Mapa ${id}: tipo de objeto desconocido "${o.type}"`);
  }
  return {
    id: m.id || id,
    name: m.name || id,
    width: Number(m.width) || 40,
    depth: Number(m.depth) || 28,
    spawns: (m.spawns || [[0, 0]]).map(([x, z]) => ({ x, z })),
    objects: m.objects || [],
  };
}
