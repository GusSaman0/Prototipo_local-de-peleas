// Carga y valida data/characters/*.json (un archivo por personaje).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ABILITIES } from './game/abilities/index.js';
import { canonicalKey } from './game/InputBuffer.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'characters');
const STAT_KEYS = ['fuerza', 'velocidad', 'resistencia', 'movilidad', 'alcance'];

export function loadCharacters() {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
  if (!files.length) throw new Error('No hay personajes en data/characters');
  const characters = files.map((f) => validate(JSON.parse(readFileSync(path.join(DIR, f), 'utf8')), f));
  const ids = new Set();
  for (const c of characters) {
    if (ids.has(c.id)) throw new Error(`Personaje duplicado: ${c.id}`);
    ids.add(c.id);
  }
  return { characters, byId: new Map(characters.map((c) => [c.id, c])) };
}

function validate(c, file) {
  const fail = (m) => { throw new Error(`${file}: ${m}`); };
  if (!c.id) fail('falta "id"');
  const stats = { vida: num(c.stats?.vida, 100, 1, 1000) };
  for (const k of STAT_KEYS) stats[k] = num(c.stats?.[k], 5, 1, 10);

  const moves = {};
  for (const [rawKey, m] of Object.entries(c.moves || {})) {
    const key = canonicalKey(rawKey);
    if (!key) fail(`entrada inválida "${rawKey}" (usa A, B, X, Y con + para combinar o , para secuencia)`);
    if (!ABILITIES[m.ability]) fail(`habilidad desconocida "${m.ability}" en ${rawKey}`);
    moves[key] = { key, ability: m.ability, name: m.name || m.ability, desc: m.desc || '', params: m.params || {} };
  }
  if (!moves.B) fail('falta el movimiento "B"');

  return {
    id: c.id,
    name: c.name || c.id,
    color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#cccccc',
    shape: 'capsule',
    radius: num(c.radius, 0.45, 0.25, 1.2),
    height: num(c.height, 1.8, 0.8, 3),
    stats,
    interact: Array.isArray(c.interact) ? c.interact : ['pickup', 'grab'],
    interactDesc: Array.isArray(c.interactDesc) ? c.interactDesc : [],
    moves,
  };
}

function num(v, def, min, max) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}
