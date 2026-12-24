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
  // Controles 2: el mismo botón cambia según el contexto ("X en movimiento" = con la palanca, "X cerca" = rival cerca).
  const ctx = s.match(/^(?:MANTENER\s+)?([ABXY])\s+(EN MOVIMIENTO|MOVIENDO|CORRIENDO|CERCA)$/);
  if (ctx) return `${ctx[1]}:${ctx[2] === 'CERCA' ? 'near' : 'move'}`;
  const hold = s.match(/^(MANTENER|HOLD)[\s:]*([ABXY])$/);
  if (hold) return `hold:${hold[2]}`;
  // "mantener A y luego B" / "mantener A+B": se mantiene A y se pulsa B (Moon Knight).
  const holdThen = s.match(/^(MANTENER|HOLD)[\s:]*([ABXY])\s*(\+|Y LUEGO|LUEGO|,)\s*([ABXY])$/);
  if (holdThen) return `hold:${holdThen[2]}+${holdThen[4]}`;
  // Controles 2 (Fase 7): "mantener B+girar" (mantener y dar vueltas a la palanca) y "A+mantener B" (secuencia que
  // termina manteniendo el último botón).
  // "girar+B": dar vueltas a la palanca y luego apretar B (Nightcrawler).
  const spinThen = s.match(/^(GIRAR|VUELTAS|SPIN)(\s+PALANCA)?\s*\+\s*([ABXY])$/);
  if (spinThen) return `spin+${spinThen[3]}`;
  const spin = s.match(/^(MANTENER|HOLD)[\s:]*([ABXY])\s*\+\s*(GIRAR|VUELTAS|SPIN)/);
  if (spin) return `hold:${spin[2]}+spin`;
  const seqHold = s.match(/^([ABXY](?:\s*\+\s*[ABXY])*)\s*\+\s*(MANTENER|HOLD)[\s:]*([ABXY])$/);
  if (seqHold) return `${seqHold[1].replace(/\s+/g, '')}+hold:${seqHold[3]}`;
  const parts = s.replace(/\s+/g, '').split(/[+,]/);
  if (!parts.length || !parts.every((p) => p.length === 1 && BTNS.includes(p))) return null;
  return parts.join('+');
}

export function isSequenceKey(key) { return !key.includes('hold:') && !key.startsWith('spin+') && key.includes('+'); }
// Etiqueta legible: "A+hold:B" -> "A › Mantener B", "hold:B+spin" -> "Mantener B y girar palanca".
export function keyLabel(key) {
  return key.replace(/^spin\+([ABXY])$/, 'Girar palanca › $1').replace(/^([ABXY]):move$/, '$1 en movimiento').replace(/^([ABXY]):near$/, '$1 cerca de un rival').replace(/hold:([ABXY])\+spin/, 'Mantener $1 y girar palanca').replace(/hold:([ABXY])\+([ABXY])/, 'Mantener $1›$2').replace(/hold:([ABXY])/, 'Mantener $1').replace(/\+(?=[A-Z])/g, ' › ');
}

export class InputBuffer {
  // scheme 2 (controles de la Fase 7): A salta, B ataca, X guardia (mantener), Y acción; "mantener" en cualquier botón.
  constructor(cfg, moves, scheme = 1) {
    this.cfg = cfg;
    this.v2 = scheme === 2;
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
    this.moves = moves;
    if (this.v2) {
      // Botones con algo "mantenido" (carga, mantener+otro, mantener+girar): al apretarlos se espera a ver si se mantienen.
      for (const k of Object.keys(moves)) { const m = k.match(/^hold:([ABXY])/); if (m) this.holdKeys.add(m[1]); }
      this.holdKeys.add('Y');   // Y siempre se "mantiene": mantenida con la palanca = caminar; la acción simple sale al soltar
      this.holdThen = this.holdThen.filter((h) => h.then !== 's');
      this.spinKeys = new Set(Object.keys(moves).filter((k) => /^hold:[ABXY]\+spin$/.test(k)).map((k) => k[5]));
      // "A+hold:B": prefijo de secuencia + botón mantenido.
      this.seqHolds = Object.keys(moves).map((k) => k.match(/^((?:[ABXY]\+)+)hold:([ABXY])$/)).filter(Boolean)
        .map((m) => ({ key: m[0], prefix: m[1].slice(0, -1).split('+'), btn: m[2] })).sort((a, b) => b.prefix.length - a.prefix.length);
      // Mantener sin más combinaciones sale en cuanto se cumple el tiempo (agarre); con combinaciones, al soltar.
      this.holdAtThreshold = new Set([...this.holdKeys].filter((btn) => moves[`hold:${btn}`] && (moves[`hold:${btn}`].atHold || !Object.keys(moves).some((k) => k.startsWith(`hold:${btn}+`))) && moves[`hold:${btn}`].ability !== 'charge'));
      this.spinThen = new Set(Object.keys(moves).filter((k) => /^spin\+[ABXY]$/.test(k)).map((k) => k[5]));
    }
    this.pending = null;          // { key, btn, t, fallback } secuencia que termina manteniendo un botón
    this.spinAcc = 0; this.spinLast = null;
    this.free = { acc: 0, last: null, t: 0 };   // vueltas de la palanca sin botón ("girar+B")
    this.walking = false;
    this.seq = [];
    this.consumed = new Set();    // botones cuyo "soltar" ya no debe hacer nada (usados en una secuencia)
    this.holding = null;          // { btn, t } carga en curso
  }

  // events: [{ btn, t, down }] en orden. held: { A, B, X, Y }.
  update(now, events, held, stick = null) {
    const cmds = [];
    if (this.v2 && this.spinThen?.size) this.trackSpin(now, stick);
    this.stickMoving = !!stick && Math.hypot(stick.mx, stick.my) > 0.3;
    this.nowT = now;
    for (const ev of events) {
      if (ev.down) { this.onDown(ev, cmds); this.down[ev.btn] = ev.t; }
      else { this.down[ev.btn] = null; this.onUp(ev, cmds); }
    }
    if (this.v2) this.updateV2(now, held, stick, cmds);
    // Carga máxima: se suelta sola.
    if (this.holding && now - this.holding.t >= this.cfg.holdMax && !(this.v2 && this.holding.btn !== 'B')) {
      cmds.push({ type: 'move', key: `hold:${this.holding.btn}`, charge: 1 });
      this.consumed.add(this.holding.btn);
      this.holding = null;
    }
    if (this.seq.length && now - this.seq[this.seq.length - 1].t > this.cfg.seqGap) this.seq = [];
    return {
      cmds,
      charging: this.holding && (!this.v2 || this.holding.btn === 'B') && now - this.holding.t >= this.cfg.holdThreshold
        ? Math.min(1, (now - this.holding.t - this.cfg.holdThreshold) / (this.cfg.holdMax - this.cfg.holdThreshold)) : 0,
    };
  }

  onDown(ev, cmds) {
    if (this.v2) return this.onDownV2(ev, cmds);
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
    if (this.v2 && this.pending?.btn === ev.btn) { this.pending = null; return; }   // soltó antes: ya salió la versión corta
    if (this.consumed.has(ev.btn)) { this.consumed.delete(ev.btn); return; }
    if (this.holding?.btn === ev.btn) this.releaseHold(ev.t, cmds);
  }

  releaseHold(t, cmds) {
    const h = this.holding;
    this.holding = null;
    const dur = t - h.t;
    if (this.v2) {
      if (h.walked && dur < this.cfg.holdThreshold && this.moves['Y:move']) return void cmds.push({ type: 'move', key: 'Y:move' });   // toque de Y moviéndose (Venom: sprint)
      if (h.walked) return;                                    // Y mantenido para caminar
      if (dur < this.cfg.holdThreshold) return h.btn === 'B' ? undefined : this.simpleV2(h.btn, cmds, true);
      if (this.moves[`hold:${h.btn}`]) cmds.push({ type: 'move', key: `hold:${h.btn}`, charge: Math.min(1, (dur - this.cfg.holdThreshold) / (this.cfg.holdMax - this.cfg.holdThreshold)) });
      return;
    }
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

  // ---------- controles 2 ----------
  // Suma el giro de la palanca; se olvida si la palanca se suelta o pasan 1.2 s sin completar la vuelta.
  trackSpin(now, stick) {
    const f = this.free;
    if (!stick || Math.hypot(stick.mx, stick.my) < 0.5) { if (now - f.t > 0.5) { f.acc = 0; f.last = null; } return; }
    const ang = Math.atan2(stick.my, stick.mx);
    if (f.last != null) { let d = ang - f.last; d = Math.atan2(Math.sin(d), Math.cos(d)); f.acc = f.acc && Math.sign(d) !== Math.sign(f.acc) && Math.abs(d) > 0.2 ? d : f.acc + d; }
    f.last = ang; f.t = now;
  }

  onDownV2(ev, cmds) {
    // 0) Girar la palanca y luego el botón: sale solo si la vuelta está completa (y reciente).
    if (this.spinThen?.has(ev.btn) && Math.abs(this.free.acc) >= (this.cfg.spinTurn ?? 1.6 * Math.PI) && ev.t - this.free.t < 0.6) {
      cmds.push({ type: 'move', key: `spin+${ev.btn}` });
      this.free.acc = 0; this.free.last = null; this.seq = []; this.consumed.add(ev.btn);
      return;
    }
    const { seqGap, maxBuffer, holdThreshold } = this.cfg;
    if (this.seq.length && ev.t - this.seq[this.seq.length - 1].t > seqGap) this.seq = [];
    this.seq.push(ev);
    if (this.seq.length > maxBuffer) this.seq.shift();
    // 1) "Mantener A y luego B" (primero: si no, la carga en curso se soltaría como golpe simple).
    const ht = this.holdThen.find((h) => h.then === ev.btn && this.down[h.hold] != null && ev.t - this.down[h.hold] >= holdThreshold);
    if (ht) { cmds.push({ type: 'move', key: ht.key }); this.consumed.add(ev.btn); this.consumed.add(ht.hold); if (this.holding?.btn === ht.hold) this.holding = null; this.seq = []; return; }
    const hit = this.sequences.find(({ btns }) => this.endsWith(btns) && !(this.cfg.longerComboWins && this.insideLongerCombo(btns.length)));
    // 2) Otra pulsación durante un "mantener" corto: se descarta (si forma secuencia) o sale la acción simple.
    if (this.holding && this.holding.btn !== ev.btn) {
      const h = this.holding;
      if (hit || this.seqHolds.some((q) => q.btn === ev.btn && this.prefixMatches(q.prefix))) { this.holding = null; this.consumed.add(h.btn); }
      else this.releaseHold(ev.t, cmds);
      if (!this.down[h.btn]) this.consumed.delete(h.btn);
    }
    // 3) Secuencia que termina manteniendo este botón ("A+hold:B"): se decide al cumplir el tiempo o al soltar.
    const sh = this.seqHolds.find((q) => q.btn === ev.btn && this.prefixMatches(q.prefix));
    if (sh) {
      // Sale ya la versión corta (secuencia o acción simple); si se mantiene, la versión "mantener" la reemplaza.
      this.pending = { key: sh.key, btn: ev.btn, t: ev.t, early: true };
      if (hit) cmds.push({ type: 'move', key: hit.key }); else this.simpleV2(ev.btn, cmds, false);
      return;
    }
    // 4) Secuencia completa.
    if (hit) {
      cmds.push({ type: 'move', key: hit.key });
      this.consumed.add(ev.btn);
      if (!this.canGrow()) this.seq = [];
      return;
    }
    if (['A', 'X', 'Y'].includes(ev.btn) && this.continuesCombo()) return;
    // 5) Acción simple (o empezar a mantener).
    if (this.holdKeys.has(ev.btn)) {
      if (ev.btn === 'A') cmds.push({ type: 'jump' });
      if (ev.btn === 'X') cmds.push({ type: 'guard', moving: this.stickMoving });
      // B golpea al instante (sin esperar a soltar); si se mantiene, al soltar sale el cargado.
      if (ev.btn === 'B') cmds.push({ type: 'move', key: 'B' });
      this.holding = { btn: ev.btn, t: ev.t };
      this.spinAcc = 0; this.spinLast = null;
      return;
    }
    this.simpleV2(ev.btn, cmds, false);
  }

  // Acción simple de cada botón. late = sale al soltar un "mantener" corto (A y X ya actuaron al apretar).
  simpleV2(btn, cmds, late) {
    if (btn === 'A') { if (!late) cmds.push({ type: 'jump' }); return; }
    if (btn === 'X') {
      if (late) return;
      // "mantener X en movimiento" (impulso de Spiderman): sale al cumplir el tiempo con X apretada y moviéndose.
      if (this.moves['X:move']?.atHold && this.stickMoving) { this.xMoveHold = { t: this.nowT ?? 0 }; cmds.push({ type: 'guard', moving: true, onlyWall: true }); return; }
      cmds.push({ type: 'guard', moving: this.stickMoving });
      return;
    }
    if (btn === 'B') { cmds.push({ type: 'move', key: 'B' }); return; }
    if (btn === 'Y' && this.moves['Y:move'] && this.stickMoving) { cmds.push({ type: 'move', key: 'Y:move' }); return; }   // Venom: sprint
    if (btn === 'Y') cmds.push(this.moves.Y ? { type: 'move', key: 'Y' } : { type: 'interact' });
  }

  prefixMatches(prefix) {
    // El último elemento del buffer es la pulsación actual; el prefijo va justo antes.
    if (this.seq.length < prefix.length + 1) return false;
    const tail = this.seq.slice(-(prefix.length + 1), -1);
    return tail.every((e, i) => e.btn === prefix[i]);
  }

  updateV2(now, held, stick, cmds) {
    const th = this.cfg.holdThreshold;
    if (this.xMoveHold) {
      if (!held?.X) this.xMoveHold = null;
      else if (now - this.xMoveHold.t >= th) { this.xMoveHold = null; cmds.push({ type: 'move', key: 'X:move' }); }
    }
    const moving = stick && Math.hypot(stick.mx, stick.my) > 0.3;
    if (this.pending && now - this.pending.t >= th) {
      const p = this.pending; this.pending = null;
      cmds.push({ type: 'move', key: p.key, charge: 1 });
      this.consumed.add(p.btn);
      this.seq = [];
    }
    const h = this.holding;
    this.walking = false;
    if (!h) return;
    // Y mantenido moviendo la palanca = caminar (no sale "mantener Y").
    if (h.btn === 'Y' && moving) { h.walked = true; this.walking = true; }
    // Mantener + girar la palanca: suma el ángulo recorrido; una vuelta casi completa lo dispara.
    if (this.spinKeys.has(h.btn) && stick && Math.hypot(stick.mx, stick.my) > 0.5) {
      const ang = Math.atan2(stick.my, stick.mx);
      if (this.spinLast != null) { let d = ang - this.spinLast; d = Math.atan2(Math.sin(d), Math.cos(d)); this.spinAcc += d; }
      this.spinLast = ang;
      if (Math.abs(this.spinAcc) >= (this.cfg.spinTurn ?? 1.6 * Math.PI)) {
        cmds.push({ type: 'move', key: `hold:${h.btn}+spin` });
        this.consumed.add(h.btn); this.holding = null; this.seq = [];
        return;
      }
    }
    if (!h.walked && this.holdAtThreshold.has(h.btn) && now - h.t >= th && !(h.btn === 'Y' && moving)) {
      cmds.push({ type: 'move', key: `hold:${h.btn}`, charge: 1 });
      this.consumed.add(h.btn); this.holding = null;
    }
  }

  reset() { this.seq = []; this.consumed.clear(); this.holding = null; this.down = {}; this.pending = null; this.walking = false; this.free = { acc: 0, last: null, t: 0 }; this.xMoveHold = null; }
}
