// Estado de un jugador conectado desde un teléfono.
import { randomBytes } from 'node:crypto';

const EMPTY_INPUT = Object.freeze({ mx: 0, my: 0, a: false, b: false, x: false, y: false });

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
    this.graceTimer = null;
    this.input = { ...EMPTY_INPUT };
    // Flancos (se "consumen" en la simulación) para no perder toques más cortos que un tick.
    this.pressed = { jump: false, attack: false };
  }

  attach(ws) {
    this.ws = ws;
    this.connected = true;
    clearTimeout(this.graceTimer);
    this.graceTimer = null;
  }

  detach() {
    this.ws = null;
    this.connected = false;
    this.input = { ...EMPTY_INPUT };
  }

  setInput(i) {
    const next = {
      mx: clamp(Number(i.mx) || 0),
      my: clamp(Number(i.my) || 0),
      a: !!i.a, b: !!i.b, x: !!i.x, y: !!i.y,
    };
    if (next.a && !this.input.a) this.pressed.jump = true;
    if (next.b && !this.input.b) this.pressed.attack = true;
    this.input = next;
  }

  consume(key) {
    const v = this.pressed[key];
    this.pressed[key] = false;
    return v;
  }

  send(msg) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  publicInfo() {
    return {
      id: this.id, name: this.name, color: this.color,
      characterId: this.characterId, ready: this.ready, connected: this.connected,
    };
  }
}

function clamp(v) { return Math.max(-1, Math.min(1, v)); }
