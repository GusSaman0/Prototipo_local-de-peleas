// Lista de sonidos esperados (audio_manifest.json). Se regenera al arrancar el servidor a partir de los "sonidos"
// de cada personaje + los genéricos. Los archivos los pone el usuario: si faltan, el juego sigue sin sonido.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'audio');

// Eventos que van al bus de voces (el resto es efectos).
export const VOICE_EVENTS = ['esfuerzo', 'dano', 'muerte', 'frase', 'risa', 'final'];

export const GENERIC_SOUNDS = {
  impacto: ['hit_01.mp3', 'hit_02.mp3', 'hit_03.mp3'],
  impacto_fuerte: ['hit_heavy_01.mp3'],
  explosion: ['explosion_01.mp3', 'explosion_02.mp3'],
  trueno: ['thunder_01.mp3'],
  congelar: ['freeze_01.mp3'],
  fuego: ['fire_01.mp3'],
  teletransporte: ['teleport_01.mp3'],
  voltereta: ['roll_01.mp3'],
  ko: ['ko_01.mp3'],
  bandera_tomada: ['flag_take_01.mp3'],
  bandera_captura: ['flag_capture_01.mp3'],
  victoria: ['victory_01.mp3'],
  romper: ['break_01.mp3'],
  reflejo: ['reflect_01.mp3'],
  metal: ['metal_01.mp3'],
  mecha: ['fuse_01.mp3'],
};

export function buildAudioManifest(characters) {
  const out = { info: 'Sonidos esperados. Coloca tus archivos con estos nombres en public/assets/audio/<carpeta>/. Si falta uno, el juego sigue sin ese sonido.', generado: new Date().toISOString(), voces: VOICE_EVENTS, personajes: {}, genericos: {}, faltan: 0, total: 0 };
  const entry = (folder, file, texto) => {
    const ruta = `/assets/audio/${folder}/${file}`;
    const existe = existsSync(path.join(AUDIO, folder, file));
    out.total++; if (!existe) out.faltan++;
    return texto ? { archivo: file, ruta, existe, texto } : { archivo: file, ruta, existe };
  };
  mkdirSync(path.join(AUDIO, 'generic'), { recursive: true });
  for (const [ev, files] of Object.entries(GENERIC_SOUNDS)) out.genericos[ev] = files.map((f) => entry('generic', f));
  for (const c of characters) {
    mkdirSync(path.join(AUDIO, c.id), { recursive: true });
    const eventos = {};
    for (const [ev, files] of Object.entries(c.sonidos || {})) eventos[ev] = files.map((f) => entry(c.id, f, c.frases?.[f]));
    out.personajes[c.id] = { nombre: c.name, voz: c.voz || '', eventos };
  }
  writeFileSync(path.join(AUDIO, 'audio_manifest.json'), JSON.stringify(out, null, 2) + '\n');
  return out;
}
