// Objetos interactivos: física, cargar/lanzar, daño, destrucción, reaparición, terminal y compuerta.
import { isSolid, circleBoxPush, groundAt, clampToMap } from './physics.js';
import { applyHit, explode, isTargetable } from './combat.js';

export function createObject(sim, type, x, z, extra = {}) {
  return {
    uid: sim.nextUid(), type, x, y: 0, z, vx: 0, vy: 0, vz: 0,
    hp: type.hp, dead: false, respawnT: 0, home: { x, z },
    carriedBy: null, carryMode: null, thrownBy: null, thrownDamage: 0,
    open: false, tag: extra.tag || null, target: extra.target || null, owner: extra.owner || null,
    moved: false,
  };
}

export function updateObjects(sim, dt) {
  const ph = sim.cfg.physics;
  for (const o of sim.objects.values()) {
    if (o.dead) {
      if (o.respawnT > 0 && (o.respawnT -= dt) <= 0) respawnObject(sim, o);
      continue;
    }
    if (o.carriedBy) { followCarrier(sim, o); continue; }
    if (!o.type.movable && !o.thrownBy && o.vy === 0 && o.y === groundAt(sim, o.x, o.z, 0, o.y, o)) continue;

    // Integración
    const prevX = o.x, prevZ = o.z;
    o.x += o.vx * dt;
    o.z += o.vz * dt;
    o.vy = Math.max(ph.maxFallSpeed, o.vy + ph.gravity * dt);
    o.y += o.vy * dt;

    // Choque con otros sólidos
    if (o.type.size !== 'small') {
      const r = Math.max(o.type.w, o.type.d) / 2;
      for (const s of sim.objects.values()) {
        if (s === o || !isSolid(s) || o.y >= s.y + s.type.h - 0.05 || o.y + o.type.h <= s.y) continue;
        const push = circleBoxPush(o.x, o.z, r * 0.9, s);
        if (!push) continue;
        if (s.type.movable) { s.x -= push.x / 2; s.z -= push.z / 2; o.x += push.x / 2; o.z += push.z / 2; }
        else { o.x += push.x; o.z += push.z; o.vx *= -0.2; o.vz *= -0.2; }
      }
    }
    clampToMap(sim, o, Math.max(o.type.w, o.type.d) / 2);

    // Objeto lanzado: golpea jugadores
    if (o.thrownBy) {
      for (const t of sim.bodies.values()) {
        if (t.id === o.thrownBy || !isTargetable(t)) continue;
        const d = Math.hypot(t.x - o.x, t.z - o.z);
        if (d > t.ch.radius + Math.max(o.type.w, o.type.d) / 2 || o.y > t.y + t.ch.height || o.y + o.type.h < t.y) continue;
        const n = Math.hypot(o.vx, o.vz) || 1;
        applyHit(sim, sim.bodies.get(o.thrownBy), t, { damage: o.thrownDamage, dir: { x: o.vx / n, z: o.vz / n }, knockback: o.thrownKb ?? 7, lift: 3, knockdownChance: o.thrownKb ? 0.7 : o.type.size === 'medium' ? 0.5 : 0.1, slam: o.thrownKb ? true : undefined, interrupt: true });
        o.vx *= 0.2; o.vz *= 0.2;
        o.thrownBy = null;
        sim.damageObject(o, 10, null);
        break;
      }
    }

    // Suelo
    const g = groundAt(sim, o.x, o.z, 0, Math.max(o.y, o.y - o.vy * dt), o);
    if (o.y <= g) {
      if (o.thrownBy && o.vy < -4) sim.damageObject(o, 5, null);
      o.y = g; o.vy = 0;
      o.thrownBy = null;
      const f = Math.max(0, 1 - ph.friction * dt);
      o.vx *= f; o.vz *= f;
      if (Math.abs(o.vx) < 0.02) o.vx = 0;
      if (Math.abs(o.vz) < 0.02) o.vz = 0;
    }
    o.moved = o.x !== prevX || o.z !== prevZ;
  }
}

function followCarrier(sim, o) {
  const b = sim.bodies.get(o.carriedBy);
  if (!b) { o.carriedBy = null; return; }
  if (o.carryMode === 'over') {          // pequeño: sobre la cabeza
    o.x = b.x; o.z = b.z; o.y = b.y + b.ch.height + 0.05;
  } else {                               // mediano: al frente (cargado o arrastrado)
    const off = b.ch.radius + Math.max(o.type.w, o.type.d) / 2 + 0.05;
    o.x = b.x + b.face.x * off;
    o.z = b.z + b.face.z * off;
    o.y = o.carryMode === 'carry' ? b.y + 0.5 : b.groundY;
  }
  o.vx = o.vy = o.vz = 0;
}

export function damageObject(sim, o, dmg, impulse, heavy = false) {
  if (o.dead || !o.type.reactsToAbilities) return;
  // Golpes fuertes hacen más daño a edificios y objetos grandes.
  if (heavy && (o.type.heavyMultiplier || o.type.size === 'large')) dmg *= o.type.heavyMultiplier || sim.cfg.combat.heavyMultiplier;
  if (impulse && o.type.movable && !o.carriedBy) {
    const k = 30 / Math.max(10, o.type.weight);
    o.vx += impulse.x * k;
    o.vz += impulse.z * k;
    o.vy += (impulse.y || 0) * k * 0.5;
  }
  if (o.type.hp > 0 && dmg > 0) {
    o.hp -= dmg;
    if (o.hp <= 0) destroyObject(sim, o);
  }
}

export function destroyObject(sim, o) {
  if (o.carriedBy) sim.dropCarried(sim.bodies.get(o.carriedBy));
  o.dead = true;
  o.respawnT = o.type.respawn || 0;
  sim.emit({ kind: 'break', uid: o.uid, type: o.type.id, x: o.x, y: o.y, z: o.z, color: o.type.color, size: Math.max(o.type.w, o.type.h, o.type.d) });
  if (o.type.explosive) {
    sim.queue(() => explode(sim, o.x, o.y + o.type.h / 2, o.z, o.type.explosive.radius, o.type.explosive.damage, null, { ignore: o }));
  }
  if (o.type.glider && o.owner) {
    const owner = sim.bodies.get(o.owner);
    sim.objects.delete(o.uid);
    sim.timers.push({ t: o.type.respawn || 20, fn: () => { const b = sim.bodies.get(o.owner); if (b) b.hasGlider = true; } });
    if (owner) sim.emit({ kind: 'gliderLost', target: owner.id });
  }
}

function respawnObject(sim, o) {
  if (o.type.spawnOnly) { sim.objects.delete(o.uid); return; }
  Object.assign(o, { dead: false, hp: o.type.hp, x: o.home.x, z: o.home.z, y: 0, vx: 0, vy: 0, vz: 0, thrownBy: null });
}

export function toggleGates(sim, tag) {
  for (const o of sim.objects.values()) if (o.type.gate && o.tag === tag) o.open = !o.open;
}

// Placas de presión: activas mientras haya encima un objeto pesado o el escudo del Capitán.
// Sus compuertas (tag = target) quedan abiertas mientras alguna placa esté activa.
export function updatePlates(sim) {
  const minW = sim.cfg.interact.plateWeight;
  const plates = [...sim.objects.values()].filter((o) => o.type.plate && !o.dead);
  if (!plates.length) return;
  const byTarget = new Map();
  for (const pl of plates) {
    let active = false;
    for (const o of sim.objects.values()) {
      if (o === pl || o.dead || o.carriedBy) continue;
      if (!(o.type.shield || o.type.weight >= minW) || o.type.size === 'large') continue;
      if (Math.abs(o.x - pl.x) <= pl.type.w / 2 + 0.2 && Math.abs(o.z - pl.z) <= pl.type.d / 2 + 0.2 && o.y <= pl.y + 1) { active = true; break; }
    }
    pl.active = active;
    if (pl.target) byTarget.set(pl.target, (byTarget.get(pl.target) || false) || active);
  }
  for (const o of sim.objects.values()) {
    if (o.type.gate && byTarget.has(o.tag) && !(o.forcedUntil > sim.time)) o.open = byTarget.get(o.tag);
  }
}
