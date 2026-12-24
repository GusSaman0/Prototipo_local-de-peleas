// Enemigos del modo misiones (drones y Ultron): cuerpos normales del simulador cuyas entradas genera el servidor,
// como si fueran teléfonos. Tipos: melee (se acerca y golpea), shooter (mantiene distancia y dispara), boss (Ultron).
import { Player } from '../Player.js';
import { isEnemy } from './teams.js';

export function makeNpc(id, ch, kind) {
  const p = new Player(id, ch.name, '#ef233c');
  p.characterId = ch.id;
  p.ready = true;
  p.connected = true;
  p.team = 'maquinas';
  p.npc = { kind, next: 0.6 + Math.random() * 0.8, press: [], strafe: Math.random() < 0.5 ? 1 : -1 };
  return p;
}

const IDLE = { mx: 0, my: 0, a: false, b: false, x: false, y: false };

export function driveNpc(sim, me, dt) {
  const p = me.player, ai = p.npc;
  const input = { ...IDLE };
  if (me.ko || me.out) { p.setInput(input); return; }
  let target = null, best = Infinity;
  for (const b of sim.bodies.values()) {
    if (b === me || b.ko || b.hidden || b.out || !isEnemy(sim, me, b)) continue;
    const d = Math.hypot(b.x - me.x, b.z - me.z);
    if (d < best) { best = d; target = b; }
  }
  ai.next -= dt;
  // Botones programados: [{ btn, t (mantener), wait (antes de apretar) }]
  const cur = ai.press[0];
  if (cur) {
    if (cur.wait > 0) cur.wait -= dt;
    else { input[cur.btn] = true; if ((cur.t -= dt) <= 0) ai.press.shift(); }
  }
  if (!target) { p.setInput(input); return; }
  const dx = target.x - me.x, dz = target.z - me.z, ux = dx / (best || 1), uz = dz / (best || 1);
  const go = (k) => { input.mx = ux * k; input.my = -uz * k; };
  const reach = me.ch.radius + target.ch.radius + 0.9;
  const busy = ai.press.length > 0;
  if (ai.kind === 'shooter') {
    if (best > 9) go(1);
    else if (best < 5) go(-0.8);
    else { input.mx = -uz * ai.strafe * 0.5; input.my = -ux * ai.strafe * 0.5; }
    if (!busy && ai.next <= 0 && best < 11) { go(0.25); ai.press.push({ btn: 'b', t: 0.06, wait: 0 }); ai.next = 1.4 + Math.random() * 0.9; if (Math.random() < 0.3) ai.strafe *= -1; }
  } else if (ai.kind === 'mech') {
    // Meca: avanza lento y alterna pisotón (cerca), misiles sobre los héroes y onda alrededor. Cada ataque avisa en el piso.
    if (best > 5) go(0.8);
    if (!busy && ai.next <= 0) {
      const r = Math.random();
      if (best <= 5.5 && r < 0.55) ai.press.push({ btn: 'b', t: 0.06, wait: 0 });
      else if (best <= 6 && r < 0.85) ai.press.push({ btn: 'x', t: 0.06, wait: 0 }, { btn: 'b', t: 0.06, wait: 0.05 });
      else ai.press.push({ btn: 'y', t: 0.06, wait: 0 });
      ai.next = 2.4 + Math.random() * 1.2;
    }
  } else if (ai.kind === 'boss') {
    if (best > reach) go(1);
    if (!busy && ai.next <= 0) {
      const r = Math.random();
      if (best <= 4 && r < 0.3) { ai.press.push({ btn: 'x', t: 0.06, wait: 0 }); ai.next = 1.2; }
      else if (best <= reach) { go(0.3); ai.press.push({ btn: 'b', t: 0.06, wait: 0 }); ai.next = 0.55 + Math.random() * 0.4; }
      else if (best < 12 && r < 0.55) { ai.press.push({ btn: 'y', t: 0.45, wait: 0 }); ai.next = 2.2; }
      else if (best < 8) { ai.press.push({ btn: 'a', t: 0.06, wait: 0 }, { btn: 'b', t: 0.06, wait: 0.08 }); ai.next = 2.5; }
      else ai.next = 0.4;
    }
  } else {
    if (best > reach) go(1);
    else if (!busy && ai.next <= 0) { go(0.3); ai.press.push({ btn: 'b', t: 0.06, wait: 0 }); ai.next = 0.9 + Math.random() * 0.8; }
  }
  if (busy && ai.press[0]?.btn === 'y') { input.mx *= 0.2; input.my *= 0.2; }
  p.setInput(input);
}
