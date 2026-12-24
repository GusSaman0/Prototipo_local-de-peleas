// Carga data/objects/*.json: tipos de objeto interactivo.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'data', 'objects');
const ASSETS = path.join(ROOT, 'public', 'assets', 'objects');

// Modelo/textura opcionales (solo visuales). Se buscan en public/assets/objects y luego en public/assets/terrain
// (así el cemento del suelo sirve también para muros). Devuelve la URL. Avisa si falta para no descubrirlo en pantalla.
function asset(f, file) {
  if (!file) return null;
  for (const dir of ['objects', 'terrain']) {
    if (existsSync(path.join(ASSETS, '..', dir, file))) return `/assets/${dir}/${file}`;
  }
  throw new Error(`${f}: no existe ${file} en public/assets/objects ni public/assets/terrain`);
}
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
      soloFuertes: !!o.soloFuertes,          // carros: solo lo levantan los de fuerza >= config.interact.fuerzaPesado (Hulk, Venom)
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
      // Visual: modelo de public/assets/objects (pieza de un OBJ + textura), escalado a "dims".
      // GLB (edificios, objetos de calle): trae sus texturas; "etapas" = nodos etapa1..3 de destrucción.
      modelo: o.modelo ? {
        archivo: asset(f, o.modelo.archivo), pieza: o.modelo.pieza || null, textura: asset(f, o.modelo.textura),
        glb: /\.glb$/i.test(o.modelo.archivo), etapas: Number(o.modelo.etapas) || 0, giro: Number(o.modelo.giro) || 0,
      } : null,
      // Visual: textura repetida cada "metros" sobre la caja (cemento, rejas con transparencia).
      textura: o.textura ? { archivo: asset(f, o.textura.archivo), metros: Number(o.textura.metros) || 2, transparente: !!o.textura.transparente } : null,
    });
  }
  return types;
}
