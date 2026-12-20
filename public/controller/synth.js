// Sonidos sintetizados en el teléfono (Web Audio, sin archivos). Se usan cuando falta el archivo de audio:
// así el juego siempre suena. No son voces reales ni copias de películas: son tonos y ruido filtrado.
// Cuando Pablo ponga sus archivos en public/assets/audio/, esos tienen prioridad.

// Tono de "voz" por personaje (Hz): define el gruñido de esfuerzo, daño y muerte. null = sin voz.
const PITCH = {
  juggernaut: 62, coloso: 78, 'la-mole': 70, 'antorcha-humana': 150, deadpool: 175,
  hulk: 68, abominacion: 74, 'ghost-rider': 82, wolverine: 92, 'red-skull': 98, 'black-panther': 96,
  'capitan-america': 118, 'mr-fantastico': 124, spiderman: 140, 'duende-verde': 158, electro: 172,
  nightcrawler: 150, gambito: 128, rogue: 225, tormenta: 210, 'moon-knight': null,
};

export class Synth {
  constructor(ctx) {
    this.ctx = ctx;
    this.noiseBuf = null;
  }

  noise() {
    if (this.noiseBuf) return this.noiseBuf;
    const len = this.ctx.sampleRate * 2;
    const b = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return (this.noiseBuf = b);
  }

  // ---------- piezas ----------
  env(g, t, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  tone(out, { type = 'sine', f0, f1 = f0, dur = 0.2, vol = 0.3, at = 0, a = 0.005 }) {
    const c = this.ctx, t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    this.env(g, t, a, vol, dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  hiss(out, { dur = 0.2, vol = 0.3, at = 0, a = 0.005, filter = 'lowpass', f0 = 2000, f1 = f0, q = 1 }) {
    const c = this.ctx, t = c.currentTime + at;
    const s = c.createBufferSource(); s.buffer = this.noise(); s.loop = true;
    const fl = c.createBiquadFilter(); fl.type = filter; fl.Q.value = q;
    fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain(); this.env(g, t, a, vol, dur);
    s.connect(fl).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  // Gruñido: diente de sierra con formante (filtro pasa banda) y caída de tono.
  grunt(out, { f, dur = 0.18, vol = 0.35, at = 0, drop = 0.8, formant = 700 }) {
    const c = this.ctx, t = c.currentTime + at;
    const o = c.createOscillator(), fl = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f * 1.08, t); o.frequency.exponentialRampToValueAtTime(f * drop, t + dur);
    fl.type = 'bandpass'; fl.Q.value = 4; fl.frequency.value = formant;
    this.env(g, t, 0.015, vol, dur);
    o.connect(fl).connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
    this.hiss(out, { dur: dur * 0.7, vol: vol * 0.25, at, filter: 'bandpass', f0: formant * 1.6, q: 2 });
  }

  // ---------- eventos ----------
  // owner: id del personaje o 'generic'. Devuelve false si no sabe sonar ese evento.
  play(owner, event, out) {
    const P = PITCH[owner] ?? 130;
    const voice = owner !== 'generic';
    const fem = P > 190;
    switch (event) {
      // genéricos
      case 'impacto': this.tone(out, { f0: 160, f1: 55, dur: 0.12, vol: 0.5 }); this.hiss(out, { dur: 0.07, vol: 0.35, f0: 3000, f1: 600 }); return true;
      case 'impacto_fuerte': this.tone(out, { f0: 120, f1: 40, dur: 0.25, vol: 0.6 }); this.hiss(out, { dur: 0.18, vol: 0.45, f0: 2500, f1: 300 }); return true;
      case 'explosion': this.tone(out, { f0: 90, f1: 30, dur: 0.6, vol: 0.7 }); this.hiss(out, { dur: 0.7, vol: 0.6, f0: 4000, f1: 150, a: 0.01 }); return true;
      case 'trueno': this.hiss(out, { dur: 0.08, vol: 0.6, filter: 'highpass', f0: 3000 }); this.hiss(out, { dur: 1.2, vol: 0.55, f0: 900, f1: 80, at: 0.05, a: 0.05 }); this.tone(out, { f0: 60, f1: 35, dur: 1, vol: 0.4, at: 0.05 }); return true;
      case 'congelar': for (let i = 0; i < 5; i++) this.tone(out, { f0: 1800 + i * 420, f1: 2600 + i * 300, dur: 0.25, vol: 0.08, at: i * 0.04 }); this.hiss(out, { dur: 0.4, vol: 0.15, filter: 'highpass', f0: 5000 }); return true;
      case 'fuego': for (let i = 0; i < 6; i++) this.hiss(out, { dur: 0.05, vol: 0.25, filter: 'bandpass', f0: 1500 + Math.random() * 2500, q: 3, at: Math.random() * 0.4 }); this.hiss(out, { dur: 0.5, vol: 0.2, f0: 800, a: 0.05 }); return true;
      case 'teletransporte': this.hiss(out, { dur: 0.12, vol: 0.5, f0: 300, f1: 2500 }); this.tone(out, { f0: 200, f1: 900, dur: 0.15, vol: 0.2 }); this.hiss(out, { dur: 0.25, vol: 0.25, f0: 1200, f1: 200, at: 0.1 }); return true;
      case 'voltereta': this.hiss(out, { dur: 0.28, vol: 0.3, filter: 'bandpass', f0: 400, f1: 1800, q: 1.5, a: 0.06 }); return true;
      case 'ko': this.tone(out, { type: 'triangle', f0: 520, f1: 90, dur: 0.7, vol: 0.3 }); return true;
      case 'bandera_tomada': [523, 659, 784].forEach((f, i) => this.tone(out, { type: 'triangle', f0: f, dur: 0.14, vol: 0.25, at: i * 0.08 })); return true;
      case 'bandera_captura': [523, 659, 784, 1047].forEach((f, i) => this.tone(out, { type: 'square', f0: f, dur: 0.2, vol: 0.12, at: i * 0.1 })); return true;
      case 'victoria': [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(out, { type: 'square', f0: f, dur: i === 4 ? 0.6 : 0.16, vol: 0.12, at: i * 0.12 })); return true;
      // voz (gruñidos sintéticos, no palabras)
      case 'esfuerzo': if (!PITCH[owner] && voice) return false; this.grunt(out, { f: P * (0.95 + Math.random() * 0.1), dur: 0.14 + Math.random() * 0.06, formant: fem ? 1000 : 650 }); return true;
      case 'dano': if (!PITCH[owner] && voice) return false; this.grunt(out, { f: P * 1.25, dur: 0.16, drop: 0.7, formant: fem ? 1100 : 750, vol: 0.4 }); return true;
      case 'muerte': if (!PITCH[owner] && voice) return false; this.grunt(out, { f: P * 1.15, dur: 0.75, drop: 0.45, formant: fem ? 900 : 600, vol: 0.4 }); return true;
      case 'risa': if (!PITCH[owner]) return false; for (let i = 0; i < 5; i++) this.grunt(out, { f: P * (1.3 - i * 0.05), dur: 0.09, at: i * 0.13, formant: 900, vol: 0.3 }); return true;
      case 'rugido': this.grunt(out, { f: Math.min(P, 90), dur: 0.9, drop: 0.7, formant: 450, vol: 0.5 }); this.hiss(out, { dur: 0.9, vol: 0.25, f0: 700, a: 0.08 }); return true;
      case 'frase': return false;   // las frases necesitan el archivo de voz de Pablo
      // habilidades
      case 'habilidad': this.hiss(out, { dur: 0.22, vol: 0.3, filter: 'bandpass', f0: 500, f1: 2500, q: 1.2, a: 0.03 }); this.tone(out, { type: 'triangle', f0: P * 3, f1: P * 6, dur: 0.18, vol: 0.12 }); return true;
      case 'final': this.hiss(out, { dur: 0.5, vol: 0.35, filter: 'bandpass', f0: 300, f1: 3000, a: 0.15 }); this.tone(out, { f0: 80, f1: 35, dur: 0.7, vol: 0.6, at: 0.4 }); this.hiss(out, { dur: 0.6, vol: 0.4, f0: 3000, f1: 200, at: 0.4 }); return true;
      case 'telarana': this.hiss(out, { dur: 0.12, vol: 0.4, filter: 'bandpass', f0: 4000, f1: 1200, q: 3 }); this.tone(out, { f0: 1800, f1: 600, dur: 0.1, vol: 0.1 }); return true;
      case 'goma': { const o = this.tone(out, { f0: 180, f1: 520, dur: 0.35, vol: 0.3 }); const l = this.ctx.createOscillator(), lg = this.ctx.createGain(); l.frequency.value = 18; lg.gain.value = 40; l.connect(lg).connect(o.frequency); l.start(); l.stop(this.ctx.currentTime + 0.4); return true; }
      case 'garras': this.tone(out, { type: 'square', f0: 3200, f1: 2600, dur: 0.12, vol: 0.08 }); this.hiss(out, { dur: 0.1, vol: 0.35, filter: 'highpass', f0: 4000 }); return true;
      case 'carta': this.hiss(out, { dur: 0.06, vol: 0.35, filter: 'highpass', f0: 3000 }); this.tone(out, { type: 'triangle', f0: 900, f1: 1400, dur: 0.15, vol: 0.12, at: 0.03 }); return true;
      case 'electricidad': for (let i = 0; i < 4; i++) this.tone(out, { type: 'square', f0: 90 + Math.random() * 220, f1: 60 + Math.random() * 400, dur: 0.07, vol: 0.12, at: i * 0.05 }); this.hiss(out, { dur: 0.25, vol: 0.2, filter: 'highpass', f0: 3500 }); return true;
      case 'viento': this.hiss(out, { dur: 1, vol: 0.3, filter: 'bandpass', f0: 300, f1: 900, q: 0.8, a: 0.3 }); return true;
      case 'romper': this.tone(out, { f0: 140, f1: 45, dur: 0.4, vol: 0.55 }); for (let i = 0; i < 6; i++) this.hiss(out, { dur: 0.08, vol: 0.3, filter: 'bandpass', f0: 600 + Math.random() * 1800, q: 2, at: 0.05 + Math.random() * 0.35 }); return true;
      case 'reflejo': this.tone(out, { type: 'triangle', f0: 400, f1: 1400, dur: 0.18, vol: 0.18 }); this.tone(out, { type: 'triangle', f0: 1400, f1: 500, dur: 0.18, vol: 0.14, at: 0.12 }); return true;
      case 'metal': case 'acero': [220, 331, 497].forEach((f, i) => this.tone(out, { type: 'triangle', f0: f, f1: f * 0.98, dur: 0.9, vol: 0.12, at: i * 0.02 })); return true;
      case 'mecha': case 'pantalla': this.hiss(out, { dur: 0.6, vol: 0.25, filter: 'highpass', f0: 3000, a: 0.02 }); return true;
      case 'flamas': this.hiss(out, { dur: 0.9, vol: 0.4, f0: 400, f1: 2400, a: 0.1 }); this.tone(out, { f0: 90, f1: 140, dur: 0.8, vol: 0.25 }); return true;
      case 'motor': { const o = this.tone(out, { type: 'sawtooth', f0: 55, f1: 75, dur: 1.4, vol: 0.25, a: 0.05 }); const l = this.ctx.createOscillator(), lg = this.ctx.createGain(); l.frequency.value = 22; lg.gain.value = 12; l.connect(lg).connect(o.frequency); l.start(); l.stop(this.ctx.currentTime + 1.5); return true; }
      default: return this.play(owner, 'habilidad', out);   // cualquier otro evento propio: sonido de habilidad
    }
  }
}
