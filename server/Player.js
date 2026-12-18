// Estado de un jugador conectado desde un teléfono. Solo guarda entradas; no simula.
import { randomBytes } from 'node:crypto';

const BTN = { a: 'A', b: 'B', x: 'X', y: 'Y' };

export class Player {
  constructor(id, name, color) {
    this.id = id;
    this.token = randomBytes(16).toString('hex'); // secreto para reconectar
    this.name = name;
    this.color = color;
    this.characterId = null;
    this.ready = false;
    this.ws = null;
    this.connected = false;
    this.input = { mx: 0, my: 0 };
    this.held = { A: false, B: false, X: false, Y: false };
    this.events = [];   // cambios de botón { btn, t, down } pendientes de procesar
  }

  attach(ws) { this.ws = ws; this.connected = true; }

  detach() {
    this.ws = null;
    this.connected = false;
    this.clearInput();
  }

  clearInput() {
    this.input = { mx: 0, my: 0 };
    this.held = { A: false, B: false, X: false, Y: false };
    this.events = [];
  }

  setInput(i) {
    const t = performance.now() / 1000;
    let mx = clamp(Number(i.mx) || 0), my = clamp(Number(i.my) || 0);
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    this.input = { mx, my };
    for (const [k, B] of Object.entries(BTN)) {
      const down = !!i[k];
      if (down !== this.held[B] && this.events.length < 32) this.events.push({ btn: B, t, down });
      this.held[B] = down;
    }
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  send(msg) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  publicInfo() {
    return {
      id: this.id, name: this.name, color: this.color,
      characterId: this.characterId, ready: this.ready, connected: this.connected, bot: !!this.bot, team: this.team || null,
    };
  }
}

function clamp(v) { return Math.max(-1, Math.min(1, v)); }
