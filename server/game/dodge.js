// Esquiva universal (botón Y): voltereta corta con invulnerabilidad. Distancia y enfriamiento según Movilidad.
// Va hacia donde apunta la rueda; si no se toca, hacia atrás. No cambia hacia dónde mira el personaje.
import { cancelAction } from './combat.js';

export function tryDodge(sim, b) {
  const cfg = sim.cfg.dodge;
  if (b.dodgeCd > 0 || b.gliding) return false;
  if (cfg.groundOnly && !b.onGround) return false;
  if (b.action?.noCancel || b.action?.type === 'dodge') return false;
  const mov = b.ch.stats.movilidad;
  const { mx, my } = b.player.input;
  const m = Math.hypot(mx, my);
  const dir = m > 0.3 ? { x: mx / m, z: -my / m } : { x: -b.face.x, z: -b.face.z };
  if (b.action) cancelAction(sim, b);
  const dur = cfg.duration;
  // Muy lentos (Juggernaut, Coloso): paso corto con enfriamiento largo (config.dodge.slow).
  const slow = cfg.slow && mov <= cfg.slow.maxMovilidad ? cfg.slow : null;
  b.status.dodge = slow ? slow.iframes : cfg.iframes;
  b.dodgeCd = cfg.cooldown(mov) * (slow ? slow.cooldownMul : 1);
  const dist = cfg.distance(mov) * (slow ? slow.distanceMul : 1);
  // Dirección relativa a la cara: el render elige voltereta al frente / atrás / de lado.
  const rel = dir.x * b.face.x + dir.z * b.face.z;
  b.action = { type: 'dodge', t: 0, dir, speed: dist / dur, dur, lockMove: true, keepFace: true, noCancel: true, back: rel < -0.3, slow: !!slow };
  sim.emit({ kind: 'dodgeRoll', target: b.id });
  return true;
}

export const dodgeAction = {
  update(sim, b, act, dt) {
    act.t += dt;
    b.vx = act.dir.x * act.speed;
    b.vz = act.dir.z * act.speed;
    if (act.t >= act.dur) { b.vx *= 0.2; b.vz *= 0.2; return true; }
    return false;
  },
};
