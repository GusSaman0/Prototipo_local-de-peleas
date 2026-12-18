// Carga y valida data/characters/*.json (un archivo por personaje).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ABILITIES } from './game/abilities/index.js';
import { canonicalKey, isSequenceKey } from './game/InputBuffer.js';
import { PASSIVES } from './game/passives/index.js';
import { config } from './config.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'characters');
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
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
    if (!key) fail(`entrada inválida "${rawKey}" (usa A, B, X, Y en secuencia con +, p. ej. "A+B", o "mantener B")`);
    if (!ABILITIES[m.ability]) fail(`habilidad desconocida "${m.ability}" en ${rawKey}`);
    const tipo = m.tipo || 'golpe';
    if (!config.attackTypes[tipo]) fail(`tipo "${tipo}" inválido en ${rawKey} (usa ${Object.keys(config.attackTypes).join(', ')})`);
    const label = key.startsWith('hold:') ? `Mantener ${key.slice(5)}` : key;
    const params = { ...(m.params || {}), tipo, heavy: !!m.fuerte, interrupt: !!m.interrumpe };
    moves[key] = { key, label, ability: m.ability, name: m.name || m.ability, desc: m.desc || '', tipo, final: !!m.final, params };
  }
  if (!moves.B) fail('falta el movimiento "B"');

  // Un combo final no puede contener a otro combo final (se dispararía el corto a mitad del largo).
  const finals = Object.values(moves).filter((m) => m.final && isSequenceKey(m.key));
  for (const a of finals) for (const b of finals) {
    if (a !== b && `+${a.key}+`.includes(`+${b.key}+`)) fail(`el combo final ${a.key} contiene al combo final ${b.key}`);
  }

  let pasiva = null;
  if (c.pasiva) {
    if (!PASSIVES[c.pasiva.id]) fail(`pasiva desconocida "${c.pasiva.id}"`);
    pasiva = { id: c.pasiva.id, name: c.pasiva.name || c.pasiva.id, desc: c.pasiva.desc || '', params: c.pasiva.params || {} };
  }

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
    interactParams: c.interactParams || {},
    lineColor: c.lineColor || '#f1faee',
    modelo: modelo(c, file),
    icono: icono(c, file),
    pasiva,
    moves,
  };
}

function num(v, def, min, max) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

// Modelo 3D opcional (solo visual): GLB riggeado en public/ y qué animación usar en cada estado.
function modelo(c, file) {
  if (!c.modelo) return null;
  const rel = String(c.modelo.archivo || '').replace(/^\/+/, '');
  if (!existsSync(path.join(PUBLIC, rel))) throw new Error(`${file}: no existe public/${rel}`);
  return { archivo: '/' + rel, animaciones: c.modelo.animaciones || {}, velocidades: c.modelo.velocidades || {} };
}

// Icono redondo del personaje (PNG en public/). Opcional: sin él se usa un círculo de color con la inicial.
function icono(c, file) {
  if (!c.icono) return null;
  const rel = String(c.icono).replace(/^\/+/, '');
  if (!existsSync(path.join(PUBLIC, rel))) throw new Error(`${file}: no existe public/${rel}`);
  return '/' + rel;
}
