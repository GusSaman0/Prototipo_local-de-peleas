// Buffer de entradas por jugador. Modelo "inmediato + remate":
// - Cada botón hace su acción simple al instante (A salta, B golpe, X interactuar, Y esquiva).
// - Y no esquiva si continúa un combo ya empezado que todavía no termina (p. ej. la Y de B›B›Y›A›B).
// - Las pulsaciones se guardan en orden. Si las últimas forman una secuencia del personaje ("A+B" = A y luego B,
//   con <= seqGap s entre cada una), sale esa habilidad EN LUGAR de la acción simple del último botón.
// - Se busca primero la secuencia más larga. Si la que salió puede seguir creciendo hacia un combo más largo,
//   el buffer se conserva; si no, se vacía. También se vacía por tiempo.
// - "mantener B": en personajes que lo tienen, el golpe sale al soltar (< holdThreshold) y si no, sale cargado.

const BTNS = 'ABXY';

// "A+B", "A,B", "b + b + y" -> "A+B" ; "mantener B" -> "hold:B" ; "B" -> "B"
export function canonicalKey(raw) {
  const s = String(raw).trim().toUpperCase();
  const hold = s.match(/^(MANTENER|HOLD)[\s:]*([ABXY])$/);
  if (hold) return `hold:${hold[2]}`;
  // "mantener A y luego B" / "mantener A+B": se mantiene A y se pulsa B (Moon Knight).
  const holdThen = s.match(/^(MANTENER|HOLD)[\s:]*([ABXY])\s*(\+|Y LUEGO|LUEGO|,)\s*([ABXY])$/);
  if (holdThen) return `hold:${holdThen[2]}+${holdThen[4]}`;
  const parts = s.replace(/\s+/g, '').split(/[+,]/);
  if (!parts.length || !parts.every((p) => p.length === 1 && BTNS.includes(p))) return null;
  return parts.join('+');
}

export function isSequenceKey(key) { return !key.startsWith('hold:') && key.includes('+'); }

export class InputBuffer {
  constructor(cfg, moves) {
    this.cfg = cfg;
    this.setMoves(moves);
  }

  // Se llama al crear el jugador y al cambiar de identidad (Moon Knight recarga su tabla de movimientos).
  setMoves(moves) {
    this.down = {};               // botón -> t en que se apretó (para "mantener A y luego B")
    this.holdThen = Object.keys(moves).filter((k) => /^hold:[ABXY]\+[ABXY]$/.test(k)).map((k) => ({ key: k, hold: k[5], then: k[7] }));
    this.sequences = Object.keys(moves).filter(isSequenceKey)
      .map((k) => ({ key: k, btns: k.split('+') }))
      .sort((a, b) => b.btns.length - a.btns.length);
    this.holdKeys = new Set(Object.keys(moves).filter((k) => /^hold:[ABXY]$/.test(k)).map((k) => k.slice(5)));
    this.seq = [];
    this.consumed = new Set();    // botones cuyo "soltar" ya no debe hacer nada (usados en una secuencia)
    this.holding = null;          // { btn, t } carga en curso
  }

  // events: [{ btn, t, down }] en orden. held: { A, B, X, Y }.
  update(now, events, held) {
    const cmds = [];
    for (const ev of events) {
      if (ev.down) { this.onDown(ev, cmds); this.down[ev.btn] = ev.t; }
      else { this.down[ev.btn] = null; this.onUp(ev, cmds); }
    }
    // Carga máxima: se suelta sola.
    if (this.holding && now - this.holding.t >= this.cfg.holdMax) {
      cmds.push({ type: 'move', key: `hold:${this.holding.btn}`, charge: 1 });
      this.consumed.add(this.holding.btn);
      this.holding = null;
    }
    if (this.seq.length && now - this.seq[this.seq.length - 1].t > this.cfg.seqGap) this.seq = [];
    return {
      cmds,
      charging: this.holding && now - this.holding.t >= this.cfg.holdThreshold
        ? Math.min(1, (now - this.holding.t - this.cfg.holdThreshold) / (this.cfg.holdMax - this.cfg.holdThreshold)) : 0,
    };
  }

  onDown(ev, cmds) {
    const { seqGap, maxBuffer } = this.cfg;
    if (this.seq.length && ev.t - this.seq[this.seq.length - 1].t > seqGap) this.seq = [];
    this.seq.push(ev);
    if (this.seq.length > maxBuffer) this.seq.shift();

    // Si había una carga en curso y llega otra pulsación, la carga se resuelve como golpe simple.
    if (this.holding && this.holding.btn !== ev.btn) this.releaseHold(ev.t, cmds);

    // "Mantener A y luego B": tiene prioridad sobre la secuencia A+B si A lleva apretado >= holdThreshold.
    const ht = this.holdThen.find((h) => h.then === ev.btn && this.down[h.hold] != null && ev.t - this.down[h.hold] >= this.cfg.holdThreshold);
    if (ht) {
      cmds.push({ type: 'move', key: ht.key });
      this.consumed.add(ev.btn);
      this.seq = [];
      return;
    }

    const hit = this.sequences.find(({ btns }) => this.endsWith(btns) && !(this.cfg.longerComboWins && this.insideLongerCombo(btns.length)));
    if (hit) {
      cmds.push({ type: 'move', key: hit.key });
      this.consumed.add(ev.btn);
      if (this.holding?.btn === ev.btn) this.holding = null;
      if (!this.canGrow()) this.seq = [];
      return;
    }

    // A, X e Y no hacen su acción simple si continúan un combo ya empezado (2+ botones).
    if ((this.cfg.suppressSimpleInCombo || ['Y']).includes(ev.btn) && this.continuesCombo()) return;
    switch (ev.btn) {
      case 'A':
        cmds.push({ type: 'jump' });
        if (this.holdKeys.has('A')) { if (this.holding) this.releaseHold(ev.t, cmds); this.holding = { btn: 'A', t: ev.t }; }
        break;
      case 'X': cmds.push({ type: 'interact' }); break;
      case 'B':
        if (this.holdKeys.has('B')) {
          if (this.holding) this.releaseHold(ev.t, cmds);
          this.holding = { btn: 'B', t: ev.t };
        } else {
          cmds.push({ type: 'move', key: 'B' });
        }
        break;
      case 'Y': cmds.push({ type: 'dodge' }); break;
      default: break;
    }
  }

  onUp(ev, cmds) {
    if (this.consumed.has(ev.btn)) { this.consumed.delete(ev.btn); return; }
    if (this.holding?.btn === ev.btn) this.releaseHold(ev.t, cmds);
  }

  releaseHold(t, cmds) {
    const h = this.holding;
    this.holding = null;
    const dur = t - h.t;
    if (dur < this.cfg.holdThreshold) { if (h.btn !== 'A') cmds.push({ type: 'move', key: h.btn }); }   // A corto ya saltó
    else cmds.push({ type: 'move', key: `hold:${h.btn}`, charge: Math.min(1, (dur - this.cfg.holdThreshold) / (this.cfg.holdMax - this.cfg.holdThreshold)) });
  }

  // Interrumpe una carga (p. ej. al recibir un golpe bajo).
  cancelHold() { if (this.holding) { this.consumed.add(this.holding.btn); this.holding = null; } }

  endsWith(btns) {
    if (this.seq.length < btns.length) return false;
    const tail = this.seq.slice(-btns.length);
    return tail.every((e, i) => e.btn === btns[i]);
  }

  // ¿Algún final del buffer es el inicio de una secuencia más larga?
  canGrow() {
    for (const { btns } of this.sequences) {
      for (let n = 1; n < btns.length && n <= this.seq.length; n++) {
        if (this.seq.slice(-n).every((e, i) => e.btn === btns[i])) return true;
      }
    }
    return false;
  }

  // ¿Hay un final del buffer MÁS LARGO que n que sea inicio (estricto) de un combo más largo? Entonces el combo
  // corto de largo n que también coincide no sale: las pulsaciones son parte del combo largo.
  insideLongerCombo(n) {
    for (const { btns } of this.sequences) {
      if (btns.length <= n + 1) continue;
      for (let k = n + 1; k < btns.length && k <= this.seq.length; k++) {
        if (this.seq.slice(-k).every((e, i) => e.btn === btns[i])) return true;
      }
    }
    return false;
  }

  // ¿Los últimos n >= 2 botones del buffer son el inicio de alguna secuencia más larga?
  continuesCombo() {
    for (const { btns } of this.sequences) {
      for (let n = 2; n < btns.length && n <= this.seq.length; n++) {
        if (this.seq.slice(-n).every((e, i) => e.btn === btns[i])) return true;
      }
    }
    return false;
  }

  reset() { this.seq = []; this.consumed.clear(); this.holding = null; this.down = {}; }
}
