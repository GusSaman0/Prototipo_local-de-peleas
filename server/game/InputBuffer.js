// Traduce botones crudos a comandos: toque, combinación (dos botones juntos o uno mantenido)
// y secuencias con ventana de tiempo (p. ej. B,B,Y,A,B).
//
// Reglas (Fase 2):
// - Cada pulsación espera `chordWindow` s. Si llega otro botón distinto en ese tiempo -> combinación.
//   Si no, se resuelve sola: A = saltar, B = golpe, X = interactuar, Y = nada (agacharse es mantener Y).
// - Mantener A o B y tocar otro botón también combina.
// - Las secuencias se revisan primero en cada pulsación; si se completan, ganan.

const ORDER = 'ABXY';

export function canonicalKey(raw) {
  const s = String(raw).toUpperCase().replace(/\s+/g, '');
  if (s.includes(',')) {
    const parts = s.split(',');
    return parts.length >= 2 && parts.every((p) => p.length === 1 && ORDER.includes(p)) ? parts.join(',') : null;
  }
  const parts = [...new Set(s.split('+'))];
  if (parts.length < 1 || parts.length > 2 || !parts.every((p) => p.length === 1 && ORDER.includes(p))) return null;
  return parts.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).join('+');
}

export class InputBuffer {
  constructor(cfg, moves) {
    this.cfg = cfg;
    this.moves = moves;
    this.sequences = Object.keys(moves).filter((k) => k.includes(','))
      .map((k) => ({ key: k, btns: k.split(',') }))
      .sort((a, b) => b.btns.length - a.btns.length);
    this.seq = [];
    this.pending = null;
    this.consumed = new Set();   // botones usados en combinación mientras siguen presionados
  }

  // events: [{ btn, t }] pulsaciones nuevas en orden. held: { A, B, X, Y }.
  update(now, events, held) {
    const cmds = [];
    const { chordWindow: win, seqGap, seqTotal } = this.cfg;

    for (const ev of events) {
      // 1) Secuencias
      this.seq.push(ev);
      while (this.seq.length && ev.t - this.seq[0].t > seqTotal) this.seq.shift();
      const seqHit = this.sequences.find(({ btns }) => {
        if (this.seq.length < btns.length) return false;
        const tail = this.seq.slice(-btns.length);
        return tail.every((e, i) => e.btn === btns[i] && (i === 0 || e.t - tail[i - 1].t <= seqGap));
      });
      if (seqHit) {
        cmds.push({ type: 'move', key: seqHit.key });
        this.seq = [];
        this.pending = null;
        this.consumed.add(ev.btn);
        continue;
      }

      // 2) Combinación con la pulsación pendiente
      if (this.pending && this.pending.btn !== ev.btn && ev.t - this.pending.t <= win) {
        const key = canonicalKey(`${this.pending.btn}+${ev.btn}`);
        if (this.moves[key]) {
          cmds.push({ type: 'move', key });
          this.consumed.add(this.pending.btn).add(ev.btn);
          this.pending = null;
          continue;
        }
      }

      // 3) Combinación con A o B mantenido (modificador)
      const mod = ['A', 'B'].find((m) => m !== ev.btn && held[m] && this.pending?.btn !== m && this.moves[canonicalKey(`${m}+${ev.btn}`)]);
      if (mod) {
        if (this.pending) { pushSingle(cmds, this.pending.btn); this.pending = null; }
        cmds.push({ type: 'move', key: canonicalKey(`${mod}+${ev.btn}`) });
        this.consumed.add(ev.btn);
        continue;
      }

      // 4) Queda pendiente
      if (this.pending) pushSingle(cmds, this.pending.btn);
      this.pending = ev;
    }

    if (this.pending && now - this.pending.t > win) {
      pushSingle(cmds, this.pending.btn);
      this.pending = null;
    }

    for (const b of [...this.consumed]) if (!held[b]) this.consumed.delete(b);

    return {
      cmds,
      crouch: !!held.Y && !this.consumed.has('Y') && this.pending?.btn !== 'Y',
      prep: this.pending?.btn === 'A',
    };
  }

  reset() { this.seq = []; this.pending = null; this.consumed.clear(); }
}

function pushSingle(cmds, btn) {
  if (btn === 'A') cmds.push({ type: 'jump' });
  else if (btn === 'B') cmds.push({ type: 'move', key: 'B' });
  else if (btn === 'X') cmds.push({ type: 'interact' });
}
