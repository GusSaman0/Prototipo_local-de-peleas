// Carga data/maps/<id>.json y valida que los objetos colocados existan.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'data', 'maps');
const TERRAIN = path.join(ROOT, 'public', 'assets', 'terrain');

export function loadMap(id, objectTypes) {
  const m = JSON.parse(readFileSync(path.join(DIR, `${id}.json`), 'utf8'));
  for (const o of m.objects || []) {
    if (!objectTypes.has(o.type)) throw new Error(`Mapa ${id}: tipo de objeto desconocido "${o.type}"`);
  }
  // Suelo: textura base + zonas rectangulares (carretera, cemento…). Cada tipo es public/assets/terrain/<tipo>.jpg
  let suelo = null;
  if (m.suelo) {
    const tipos = [m.suelo.base, ...(m.suelo.zonas || []).map((z) => z.tipo)];
    for (const t of tipos) if (!existsSync(path.join(TERRAIN, `${t}.jpg`))) throw new Error(`Mapa ${id}: no existe public/assets/terrain/${t}.jpg`);
    suelo = {
      base: m.suelo.base, metros: Number(m.suelo.metros) || 4,
      zonas: (m.suelo.zonas || []).map((z) => ({ tipo: z.tipo, x: Number(z.x) || 0, z: Number(z.z) || 0, w: Number(z.w) || 1, d: Number(z.d) || 1 })),
    };
  }
  return {
    suelo,
    id: m.id || id,
    name: m.name || id,
    width: Number(m.width) || 40,
    depth: Number(m.depth) || 28,
    spawns: (m.spawns || [[0, 0]]).map(([x, z]) => ({ x, z })),
    objects: m.objects || [],
    npcSpawns: (m.npcSpawns || []).map(([x, z]) => ({ x, z })),
    bossSpawn: m.bossSpawn ? { x: m.bossSpawn[0], z: m.bossSpawn[1] } : null,
  };
}
