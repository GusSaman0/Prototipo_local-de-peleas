// Audio en el TELÉFONO: cada teléfono reproduce los sonidos de su personaje (esfuerzo, habilidades, daño,
// muerte, frases) y los genéricos de lo que le pasa (impactos, explosiones, bandera). La pantalla no suena.
// Web Audio API con volumen general, de efectos y de voces, y silenciar. Si un archivo no existe, se avisa una
// vez en consola y el juego sigue sin ese sonido. Nunca repite el mismo clip dos veces seguidas.
import { Synth } from './synth.js';

const KEY = 'fight:audio';
const MANIFEST = '/assets/audio/audio_manifest.json';

export class PhoneAudio {
  constructor() {
    this.settings = { master: 0.9, sfx: 0.9, voice: 1, muted: false, synth: true, ...load() };
    this.ctx = null;
    this.buffers = new Map();   // url -> AudioBuffer | null (no existe) | Promise
    this.warned = new Set();
    this.last = new Map();      // "char:evento" -> último url
    this.manifest = null;
    this.voices = new Set(['esfuerzo', 'dano', 'muerte', 'frase', 'risa', 'final']);
    this.phraseT = -1e9;
    this.hurtT = 0;
    this.cfg = { phraseCooldown: 25, phraseChance: 0.35, effortChance: 0.6, hurtGap: 0.4 };
    // iOS/Android solo dejan sonar después de un toque: se crea/reanuda el contexto en el primer gesto.
    const unlock = () => { this.ensure(); this.ctx?.resume?.(); };
    document.addEventListener('pointerdown', unlock, { passive: true });
    document.addEventListener('keydown', unlock);
  }

  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.sfx = this.ctx.createGain();
    this.voice = this.ctx.createGain();
    this.sfx.connect(this.master); this.voice.connect(this.master); this.master.connect(this.ctx.destination);
    this.apply();
    this.synth = new Synth(this.ctx);
    return this.ctx;
  }

  set(k, v) { this.settings[k] = v; save(this.settings); this.apply(); }
  apply() {
    if (!this.ctx) return;
    const s = this.settings;
    this.master.gain.value = s.muted ? 0 : s.master;
    this.sfx.gain.value = s.sfx;
    this.voice.gain.value = s.voice;
  }

  async loadManifest() {
    if (this.manifest) return this.manifest;
    try { const r = await fetch(MANIFEST, { cache: 'no-store' }); this.manifest = r.ok ? await r.json() : { personajes: {}, genericos: {} }; }
    catch { this.manifest = { personajes: {}, genericos: {} }; }
    if (this.manifest.voces) this.voices = new Set(this.manifest.voces);
    return this.manifest;
  }

  // Precarga: los genéricos al entrar a la sala y los del personaje al elegirlo.
  async preload(charId = null) {
    const m = await this.loadManifest();
    const lists = charId ? Object.values(m.personajes?.[charId]?.eventos || {}) : Object.values(m.genericos || {});
    for (const list of lists) for (const s of list) this.fetchBuffer(s.ruta, s.existe);
  }

  fetchBuffer(url, exists = true) {
    if (this.buffers.has(url)) return this.buffers.get(url);
    if (!exists) { this.miss(url); this.buffers.set(url, null); return null; }
    const ctx = this.ensure();
    const p = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((ab) => new Promise((ok, ko) => ctx.decodeAudioData(ab, ok, ko)))
      .then((buf) => { this.buffers.set(url, buf); return buf; })
      .catch(() => { this.miss(url); this.buffers.set(url, null); return null; });
    this.buffers.set(url, p);
    return p;
  }

  miss(url) { if (!this.warned.has(url)) { this.warned.add(url); console.warn('[audio] falta', url, '(el juego sigue sin este sonido)'); } }

  // Reproduce un evento de un personaje (o de 'generic'). Elige un clip al azar distinto del anterior.
  play(owner, event) {
    if (this.settings.muted) return false;
    const m = this.manifest;
    if (!m) return false;
    const list = owner === 'generic' ? m.genericos?.[event] : m.personajes?.[owner]?.eventos?.[event];
    if (!list?.length) return false;
    const out = () => (owner !== 'generic' && this.voices.has(event) ? this.voice : this.sfx);
    const key = owner + ':' + event;
    const prev = this.last.get(key);
    const pool = list.length > 1 ? list.filter((s) => s.ruta !== prev) : list;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    this.last.set(key, pick.ruta);
    let buf = this.buffers.get(pick.ruta);
    if (buf === undefined) buf = this.fetchBuffer(pick.ruta, pick.existe);
    const ctx = this.ensure();
    if (!ctx) return false;
    // Sin archivo (o aún cargando): sonido sintetizado para que el juego siempre suene.
    if (!buf || buf instanceof Promise) return this.settings.synth !== false && this.synth.play(owner, event, out());
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(out());
    src.start();
    return true;
  }

  has(owner, event) { return !!this.manifest?.personajes?.[owner]?.eventos?.[event]?.length; }

  phrase(charId, force = false) {
    const now = performance.now() / 1000;
    if (now - this.phraseT < this.cfg.phraseCooldown) return;
    if (!force && Math.random() > this.cfg.phraseChance) return;
    if (this.play(charId, 'frase')) this.phraseT = now;
  }

  // Evento del servidor sobre MI personaje (o provocado por mí).
  onEvent(e, myId, charId) {
    if (!charId) return;
    const mine = e.target === myId, byMe = e.by === myId;
    const now = performance.now() / 1000;
    switch (e.kind) {
      case 'move':
        if (!mine) return;
        if (e.final) { this.play(charId, e.sonido && e.sonido !== 'final' ? e.sonido : 'final') || this.play(charId, 'habilidad'); this.phrase(charId); }
        else if (e.sonido) { this.play(charId, e.sonido) || this.play(charId, 'habilidad'); this.phrase(charId); }
        else if (e.mk === 'B' || /^B(\+B)*$/.test(e.mk || '')) { if (Math.random() < this.cfg.effortChance) this.play(charId, 'esfuerzo'); }
        else { this.play(charId, 'habilidad') || this.play(charId, 'esfuerzo'); this.phrase(charId); }
        break;
      case 'jump': if (mine && Math.random() < 0.5) this.play(charId, 'esfuerzo'); break;
      case 'dodgeRoll': if (mine) { this.play(charId, 'esfuerzo'); this.play('generic', 'voltereta'); } break;
      case 'hit':
        if (mine && now - this.hurtT > this.cfg.hurtGap) { this.hurtT = now; this.play(charId, 'dano'); this.play('generic', 'impacto'); }
        else if (byMe && !mine) this.play('generic', 'impacto');
        break;
      case 'ko':
        if (mine) { this.play(charId, 'muerte'); this.play('generic', 'ko'); }
        else if (byMe) this.phrase(charId, true);
        break;
      case 'boom': if (byMe) { this.play(charId, 'explosion') || this.play('generic', 'explosion'); } break;
      case 'teleport': if (mine) this.play('generic', 'teletransporte'); break;
      case 'thunder': if (byMe) this.play(charId, 'trueno') || this.play('generic', 'trueno'); break;
      case 'vehicle': if (mine) this.play(charId, 'motor'); break;
      case 'fly': if (mine) this.play(charId, 'viento'); break;
      case 'status':
        if (mine && e.s === 'freeze') this.play('generic', 'congelar');
        if (mine && e.s === 'burn') this.play('generic', 'fuego');
        break;
      case 'flag': if (e.what === 'take' || e.what === 'capture') this.play('generic', e.what === 'take' ? 'bandera_tomada' : 'bandera_captura'); break;
      case 'win': this.play('generic', 'victoria'); break;
      // Fase 6
      case 'form': if (mine && e.form === 'fuego') this.play(charId, 'flamas') || this.play(charId, 'habilidad'); break;
      case 'slam': if (mine || byMe) this.play('generic', 'impacto_fuerte'); break;
      case 'smash': if (mine) this.play('generic', 'romper'); break;
      case 'reflect': if (mine || byMe) this.play('generic', 'reflejo'); break;
      case 'steel': if (mine) this.play(charId, 'acero') || this.play('generic', 'metal'); break;
      case 'fuse': if (mine) this.play(charId, 'mecha') || this.play('generic', 'mecha'); break;
      case 'screenCover': if (mine) this.play(charId, 'pantalla') || this.play(charId, 'risa'); break;
      case 'liftBody': case 'throwBody': if (mine) this.play(charId, 'esfuerzo'); break;
    }
  }
}

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
function save(s) { localStorage.setItem(KEY, JSON.stringify(s)); }
