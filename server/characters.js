// Carga y valida data/characters/*.json (un archivo por personaje).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ABILITIES } from './game/abilities/index.js';
import { canonicalKey, isSequenceKey, keyLabel } from './game/InputBuffer.js';
import { PASSIVES } from './game/passives/index.js';
import { config } from './config.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'characters');
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const STAT_KEYS = ['fuerza', 'velocidad', 'resistencia', 'movilidad', 'alcance'];

// Personajes pendientes ("Próximamente"): solo nombre, notas e icono; no se pueden elegir.
export function loadPending() {
  const f = path.join(DIR, '..', 'pendientes.json');
  if (!existsSync(f)) return [];
  const d = JSON.parse(readFileSync(f, 'utf8'));
  if (d.mostrar === false) return [];
  return (d.pendientes || []).map((p) => {
    const rel = String(p.icono || '').replace(/^\/+/, '');
    return { id: p.id, name: p.name, notas: p.notas || '', icono: rel && existsSync(path.join(PUBLIC, rel)) ? '/' + rel : null, pending: true };
  });
}

export function loadCharacters() {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
  if (!files.length) throw new Error('No hay personajes en data/characters');
  const characters = files.map((f) => validate(JSON.parse(readFileSync(path.join(DIR, f), 'utf8')), f));
  const ids = new Set();
  for (const c of characters) {
    if (ids.has(c.id)) throw new Error(`Personaje duplicado: ${c.id}`);
    ids.add(c.id);
  }
  return { characters, byId: new Map(characters.map((c) => [c.id, c])), pending: loadPending() };
}

function validate(c, file) {
  const fail = (m) => { throw new Error(`${file}: ${m}`); };
  if (!c.id) fail('falta "id"');
  // Fichas de la Fase 7: "hp" grande (1000, 1800), agilidad, distancia y defensa. Se traducen a las de siempre.
  const st = { ...(c.stats || {}) };
  if (st.hp != null) st.vida = Math.round(st.hp / config.v2.hpScale);
  if (st.agilidad != null && st.movilidad == null) st.movilidad = st.agilidad;
  if (st.distancia != null && st.alcance == null) st.alcance = st.distancia;
  const stats = { vida: num(st.vida, 100, 1, 1000) };
  for (const k of STAT_KEYS) stats[k] = num(st[k], 5, 1, 10);
  stats.defensa = num(st.defensa, 5, 1, 10);
  if (st.hp != null) stats.hp = st.hp;
  if (st.agilidad != null) stats.agilidad = st.agilidad;
  if (st.distancia != null) stats.distancia = st.distancia;

  const moves = buildMoves(c.moves, fail);

  // Identidades (Moon Knight -> Mr. Knight): misma ficha, otra tabla de movimientos y otra textura.
  const identities = {};
  for (const [id, d] of Object.entries(c.identidades || {})) {
    const extra = buildMoves(d.movimientos || {}, (m) => fail(`identidad ${id}: ${m}`), false);
    const list = { ...moves };
    for (const k of d.quitar || []) delete list[canonicalKey(k)];
    identities[id] = { id, name: d.name || id, color: d.color || null, textura: d.textura || null, quitar: (d.quitar || []).map(canonicalKey), moves: { ...list, ...extra } };
  }

  // Un combo final no puede contener a otro combo final (se dispararía el corto a mitad del largo).
  for (const table of [moves, ...Object.values(identities).map((i) => i.moves)]) {
    const finals = Object.values(table).filter((m) => m.final && isSequenceKey(m.key));
    for (const a of finals) for (const b of finals) {
      if (a !== b && `+${a.key}+`.includes(`+${b.key}+`)) fail(`el combo final ${a.key} contiene al combo final ${b.key}`);
    }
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
    radius: num(c.radius, 0.45, 0.25, c.npc ? 2.5 : 1.2),   // los jefes (meca) pueden ser enormes
    height: num(c.height, 1.8, 0.8, c.npc ? 7 : 3),
    stats,
    interact: Array.isArray(c.interact) ? c.interact : ['pickup', 'grab'],
    interactDesc: Array.isArray(c.interactDesc) ? c.interactDesc : [],
    interactParams: c.interactParams || {},
    lineColor: c.lineColor || '#f1faee',
    identities,
    carga: c.carga ? { max: num(c.carga.max, config.energy.max, 1, 20), name: c.carga.name || 'Carga' } : null,
    sonidos: sonidos(c.sonidos, file),
    voz: c.voz || '',
    frases: c.frases || {},
    modelo: modelo(c, file),
    icono: icono(c, file),
    pasiva,
    ia: c.ia || null,   // tipo de IA de un NPC (meca)
    espera: c.espera ? { tras: Number(c.espera.tras) || 4, pared: Number(c.espera.pared) || 0.5, asiento: c.espera.asiento || [0.5, 1.3] } : null,   // pose de espera (recargarse/sentarse)
    peso: c.peso || null,          // ligero | medio | pesado | coloso (config.weight)
    levanta: c.levanta || null,    // clase máxima que puede levantar
    moves,
    controles: c.controles === 2 ? 2 : 1,
    jugable: c.jugable !== false,      // false: se ve en la selección pero no se puede elegir
    oculto: !!c.oculto,                // no se muestra (versiones anteriores que solo usan las pruebas)
    npc: !!c.npc,                      // enemigo controlado por el servidor (modo misiones)
    saltosAire: num(c.saltosAire, 0, 0, 3),
  };
}

function buildMoves(raw, fail, requireB = true) {
  const moves = {};
  for (const [rawKey, m] of Object.entries(raw || {})) {
    const key = canonicalKey(rawKey);
    if (!key) fail(`entrada inválida "${rawKey}" (usa A, B, X, Y en secuencia con +, p. ej. "A+B", "mantener B" o "mantener A+B")`);
    if (!ABILITIES[m.ability]) fail(`habilidad desconocida "${m.ability}" en ${rawKey}`);
    const tipo = m.tipo || 'golpe';
    if (!config.attackTypes[tipo]) fail(`tipo "${tipo}" inválido en ${rawKey} (usa ${Object.keys(config.attackTypes).join(', ')})`);
    const label = key.includes('hold:') || key.includes(':') || key.startsWith('spin+') ? keyLabel(key) : key;
    const label2 = m.alMantener && /:move$/.test(key) ? 'Mantener ' + label : label;
    const params = { ...(m.params || {}), tipo, heavy: !!m.fuerte, interrupt: !!m.interrumpe, usaCarga: !!m.usaCarga };
    moves[key] = {
      key, label: label2, atHold: !!m.alMantener, ability: m.ability, name: m.name || m.ability, desc: m.desc || '', tipo, final: !!m.final, params,
      anim: m.anim || null, anims: Array.isArray(m.anims) ? m.anims : null, animSeq: Array.isArray(m.animSeq) ? m.animSeq : null, animPendiente: m.animPendiente || null, sonido: m.sonido || null, usaCarga: !!m.usaCarga,
      cooldown: params.cooldown ?? null,
    };
  }
  if (requireB && !moves.B) fail('falta el movimiento "B"');
  return moves;
}

// Sonidos del personaje: { evento: ["archivo.mp3", ...] } en public/assets/audio/<id>/. Pueden no existir aún.
function sonidos(s, file) {
  if (!s) return {};
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    const list = (Array.isArray(v) ? v : [v]).filter((x) => typeof x === 'string');
    if (list.length) out[k] = list;
  }
  return out;
}

function num(v, def, min, max) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

// Modelo 3D opcional (solo visual). Todos usan la malla base + biblioteca de animaciones; cambian textura, estilo y adornos.
function modelo(c, file) {
  if (!c.modelo) return null;
  const rel = String(c.modelo.archivo || '').replace(/^\/+/, '');
  if (!existsSync(path.join(PUBLIC, rel))) throw new Error(`${file}: no existe public/${rel}`);
  const tex = c.modelo.textura || null;
  for (const t of [tex, ...Object.values(c.identidades || {}).map((d) => d.textura)].filter(Boolean)) {
    if (!existsSync(path.join(PUBLIC, 'assets/characters/textures', t + '.png'))) console.warn(`${file}: falta la textura public/assets/characters/textures/${t}.png`);
  }
  return {
    archivo: '/' + rel, textura: tex, estilo: c.modelo.estilo || 'spi', extras: c.modelo.extras || [], ancho: c.modelo.ancho || null,
    animaciones: c.modelo.animaciones || {}, velocidades: c.modelo.velocidades || {}, biblioteca: c.modelo.biblioteca || null,
  };
}

// Icono redondo del personaje (PNG en public/). Opcional: sin él se usa un círculo de color con la inicial.
function icono(c, file) {
  if (!c.icono) return null;
  const rel = String(c.icono).replace(/^\/+/, '');
  if (!existsSync(path.join(PUBLIC, rel))) throw new Error(`${file}: no existe public/${rel}`);
  return '/' + rel;
}
