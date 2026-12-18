// Muñeco de práctica: un jugador falso controlado por el servidor para probar con un solo teléfono.
// "quieto": no hace nada (saco de golpes). "ataca": camina hacia el rival más cercano, golpea y a veces esquiva.
import { Player } from '../Player.js';

export const DUMMY_ID = 'bot';
export const DUMMY_BEHAVIORS = ['quieto', 'ataca'];

export function createDummy(characterId, behavior) {
  const p = new Player(DUMMY_ID, 'Muñeco', '#adb5bd');
  p.characterId = characterId;
  p.ready = true;
  p.connected = true;      // sin ws: send() no hace nada
  p.bot = { behavior: DUMMY_BEHAVIORS.includes(behavior) ? behavior : 'quieto', next: 0, press: null };
  return p;
}

// Se llama una vez por tick antes de simular. Genera entradas como si fueran de un teléfono.
export function driveDummy(sim, p, dt) {
  const ai = p.bot;
  const me = sim.bodies.get(p.id);
  if (!me || ai.behavior === 'quieto') return;
  const input = { mx: 0, my: 0, a: false, b: false, x: false, y: false };
  if (me.ko) { p.setInput(input); return; }

  let target = null, best = Infinity;
  for (const b of sim.bodies.values()) {
    if (b === me || b.ko || b.hidden) continue;
    const d = Math.hypot(b.x - me.x, b.z - me.z);
    if (d < best) { best = d; target = b; }
  }
  ai.next -= dt;
  if (ai.press) { ai.press.t -= dt; if (ai.press.t > 0) input[ai.press.btn] = true; else ai.press = null; }

  if (target) {
    const dx = target.x - me.x, dz = target.z - me.z;
    const reach = me.ch.radius + target.ch.radius + 0.9;
    if (best > reach) { input.mx = dx / best; input.my = -dz / best; }
    else if (!ai.press && ai.next <= 0) {
      // Si el rival está atacando, a veces esquiva; si no, golpea.
      const threat = target.action && target.action.type !== 'dodge';
      const btn = threat && Math.random() < 0.35 ? 'y' : 'b';
      if (btn === 'b') { input.mx = (dx / best) * 0.3; input.my = (-dz / best) * 0.3; } // mirar al rival
      ai.press = { btn, t: 0.06 };
      input[btn] = true;
      ai.next = 0.6 + Math.random() * 0.6;
    }
  }
  p.setInput(input);
}
