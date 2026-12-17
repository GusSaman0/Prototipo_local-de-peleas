// Carga y valida data/characters.json. Si un campo falta, aplica un valor por defecto.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'characters.json');
const SHAPES = new Set(['capsule', 'box', 'cone', 'cylinder', 'gem']);
const DEFAULT_STATS = { maxHp: 100, strength: 10, speed: 7, jump: 13 };

export function loadCharacters() {
  const raw = JSON.parse(readFileSync(FILE, 'utf8'));
  const list = Array.isArray(raw) ? raw : raw.characters;
  if (!Array.isArray(list) || list.length === 0) throw new Error('characters.json no tiene personajes');

  const seen = new Set();
  const characters = list.map((c, i) => {
    if (!c.id || typeof c.id !== 'string') throw new Error(`Personaje #${i} sin "id"`);
    if (seen.has(c.id)) throw new Error(`Personaje duplicado: ${c.id}`);
    seen.add(c.id);
    return {
      id: c.id,
      name: c.name || c.id,
      color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#cccccc',
      shape: SHAPES.has(c.shape) ? c.shape : 'capsule',
      width: num(c.width, 0.8, 0.4, 2),
      height: num(c.height, 1.8, 0.8, 3),
      stats: {
        maxHp: num(c.stats?.maxHp, DEFAULT_STATS.maxHp, 1, 1000),
        strength: num(c.stats?.strength, DEFAULT_STATS.strength, 1, 100),
        speed: num(c.stats?.speed, DEFAULT_STATS.speed, 1, 30),
        jump: num(c.stats?.jump, DEFAULT_STATS.jump, 1, 40),
      },
      abilities: Array.isArray(c.abilities) ? c.abilities : [],
      combos: Array.isArray(c.combos) ? c.combos : [],
    };
  });
  return { characters, byId: new Map(characters.map((c) => [c.id, c])) };
}

function num(v, def, min, max) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}
