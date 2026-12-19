// Movimientos: impulso / embestida (dash), evasión hacia atrás (backstep) y planeador.
import { applyHit, isTargetable, stat } from '../combat.js';
import { isEnemy } from '../teams.js';

function dirFromStick(b) {
  const { mx, my } = b.player.input;
  const len = Math.hypot(mx, my);
  return len > 0.3 ? { x: mx / len, z: -my / len } : { ...b.face };
}

export const dash = {
  start(sim, b, params) {
    let dir = params.useStick ? dirFromStick(b) : { ...b.face };
    if (params.toTarget) {   // Abominación A+X: embiste hacia el rival más cercano (si hay uno en rango)
      let best = null;
      for (const t of sim.bodies.values()) {
        if (t === b || !isTargetable(t) || !isEnemy(sim, b, t)) continue;
        const d = Math.hypot(t.x - b.x, t.z - b.z);
        if (d <= (params.range ?? 9) && (!best || d < best.d)) best = { t, d };
      }
      if (best) dir = { x: (best.t.x - b.x) / (best.d || 1), z: (best.t.z - b.z) / (best.d || 1) };
    }
    b.face = { ...dir };
    const dist = (params.distance ?? 6) * stat(sim, b, 'mobility');
    const dur = params.duration ?? 0.25;
    b.action = { type: params.actionType || 'dash', t: 0, dir, speed: dist / dur, dur, hit: new Set(), lockMove: true };
    if (params.invuln) b.status.invuln = Math.max(b.status.invuln, params.invuln);
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    b.vx = act.dir.x * act.speed;
    b.vz = act.dir.z * act.speed;
    if (params.damage) {
      for (const t of sim.bodies.values()) {
        if (t === b || act.hit.has(t.id) || !isTargetable(t) || !isEnemy(sim, b, t)) continue;
        if (Math.hypot(t.x - b.x, t.z - b.z) > b.ch.radius + t.ch.radius + 0.35 || Math.abs(t.y - b.y) > 1.2) continue;
        act.hit.add(t.id);
        applyHit(sim, b, t, { damage: params.damage, dir: act.dir, knockback: params.knockback ?? 8, lift: 3, interrupt: true, tipo: params.tipo, heavy: params.heavy, effect: params.effect });
      }
    }
    if (act.t >= act.dur) { b.vx *= 0.25; b.vz *= 0.25; return true; }
    return false;
  },
};

export const backstep = {
  start(sim, b, params) {
    const dir = { x: -b.face.x, z: -b.face.z };
    const dist = (params.distance ?? 4) * stat(sim, b, 'mobility');
    const dur = params.duration ?? 0.24;
    b.status.invuln = Math.max(b.status.invuln, params.invuln ?? 0.25);
    if (b.onGround) b.vy = 4;
    if (params.area) sim.spawnArea({ ...params.area, x: b.x, y: b.y, z: b.z, owner: b.id });
    b.action = { type: 'back', t: 0, dir, speed: dist / dur, dur, lockMove: true, keepFace: true };
    return true;
  },
  update(sim, b, act, dt) {
    act.t += dt;
    b.vx = act.dir.x * act.speed;
    b.vz = act.dir.z * act.speed;
    if (act.t >= act.dur) { b.vx *= 0.2; b.vz *= 0.2; return true; }
    return false;
  },
};

export const glider = {
  start(sim, b, params) {
    if (!b.hasGlider) return false;
    const carried = b.carry && sim.objects.get(b.carry);
    if (carried && carried.type.size !== 'small') sim.dropCarried(b);
    b.hasGlider = false;
    b.gliding = true;
    b.action = { type: 'glide', t: 0, dur: params.duration ?? 3, lockMove: true };
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    const targetY = b.groundY + (params.height ?? 2.5);
    b.vy = (targetY - b.y) * 4;
    const dir = dirFromStick(b);
    const { mx, my } = b.player.input;
    const steer = Math.hypot(mx, my) > 0.3;
    if (steer) b.face = { ...dir };
    const speed = (params.speed ?? 10) * (steer ? 1 : 0.5);
    b.vx += (b.face.x * speed - b.vx) * Math.min(1, dt * 4);
    b.vz += (b.face.z * speed - b.vz) * Math.min(1, dt * 4);
    if (act.t >= act.dur) { sim.endGlide(b); return true; }
    return false;
  },
};
