// Poderes genéricos de la Fase 5 (los usan Electro, Rogue, Nightcrawler, Moon Knight, Ghost Rider y Tormenta,
// pero cualquier personaje puede elegirlos en su JSON con otros parámetros).
//   flight   vuelo temporal               teleport  teletransporte (opcional: junto al enemigo y patada)
//   beam     rayo recto (cargable)        bolt      rayo del cielo sobre el objetivo elegido
//   barrier  barrera que absorbe daño     drain     robo de vida
//   sprint   carrera rápida               autoEvade esquiva automática con teletransporte
//   blink    combo de teletransportes     vehicle   vehículo que atropella (moto)
//   identity cambio de identidad          leap      salto impulsado / salto hacia el objeto más cercano
//   storm    tormenta que crece y lanza rayos
import { overload } from '../interact.js';
import { applyHit, isTargetable, stat, setStatus, endFlight } from '../combat.js';
import { isEnemy } from '../teams.js';
import { meleeHit } from './melee.js';
import { isSolid } from '../physics.js';

export function stickDir(b) {
  const { mx, my } = b.player.input;
  const len = Math.hypot(mx, my);
  return len > 0.3 ? { x: mx / len, z: -my / len } : null;
}

// Selección de objetivo básica: el rival más cercano en la dirección que apunta la rueda (o hacia donde mira).
export function pickTarget(sim, b, range, cone = 0.5) {
  const dir = stickDir(b) || b.face;
  let best = null;
  for (const t of sim.bodies.values()) {
    if (!isEnemy(sim, b, t) || !isTargetable(t)) continue;
    const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz);
    if (d > range || d < 0.01) continue;
    const dot = (dx * dir.x + dz * dir.z) / d;
    if (dot < cone) continue;
    const score = d * (2 - dot);
    if (!best || score < best.score) best = { t, d, score, dir: { x: dx / d, z: dz / d } };
  }
  return best;
}

const cast = (dur, moveFactor = 0.4, type = 'cast') => ({ type, t: 0, dur, moveFactor });
const doneCast = { update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur; } };

export const flight = {
  movement: true,
  start(sim, b, params) {
    if (b.flight) { endFlight(sim, b); return true; }   // repetir el combo aterriza
    const f = sim.cfg.flight;
    b.flight = { t: 0, dur: params.duration ?? f.duration, height: params.height ?? f.height, speedMul: params.speedMul ?? f.speedMul, whileHeld: params.whileHeld };
    b.vy = f.riseSpeed;
    b.onGround = false;
    sim.dropCarried(b);
    sim.emit({ kind: 'fly', target: b.id });
    b.action = cast(0.15, 1, 'fly');
    return true;
  },
  ...doneCast,
};

export const teleport = {
  movement: true,
  start(sim, b, params) {
    const x0 = b.x, z0 = b.z;
    if (params.toTarget) {
      // behind: aparece a la espalda del rival más cercano (en cualquier dirección) y lo patea (Nightcrawler X cerca).
      const best = pickTarget(sim, b, (params.range ?? 8) * stat(sim, b, 'range'), params.behind ? -1.01 : 0.2);
      if (!best) return false;
      const t = best.t;
      const gap = b.ch.radius + t.ch.radius + 0.25;
      sim.teleport(b, best.dir, params.behind ? best.d + gap : Math.max(0, best.d - gap));
      const fx = t.x - b.x, fz = t.z - b.z, fl = Math.hypot(fx, fz);
      b.face = params.behind && fl > 0.01 ? { x: fx / fl, z: fz / fl } : { ...best.dir };
      b.action = { type: 'teleport', t: 0, dur: 0.45, lockMove: true, hit: new Set(), kick: true };
    } else {
      const dir = stickDir(b) || { ...b.face };
      sim.teleport(b, dir, (params.distance ?? 4) * (params.useMobility ? stat(sim, b, 'mobility') : 1));
      b.action = { type: 'teleport', t: 0, dur: 0.15, lockMove: true };
    }
    b.status.invisible = 0.12;
    sim.emit({ kind: 'teleport', target: b.id, x0, z0, x: b.x, z: b.z });
    sim.spawnArea({ shape: 'puff', color: params.color || '#4a4e69', x: x0, y: b.y, z: z0, radius: 0.9, linger: 0.5, owner: b.id });
    sim.spawnArea({ shape: 'puff', color: params.color || '#4a4e69', x: b.x, y: b.y, z: b.z, radius: 0.9, linger: 0.5, owner: b.id });
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    b.vx *= 0.5; b.vz *= 0.5;
    if (act.kick && act.t >= 0.12 && act.t <= 0.25) {
      meleeHit(sim, b, act, {
        reach: stat(sim, b, 'reach') + 0.3, damage: params.damage ?? 12, knockback: params.knockback ?? 9, lift: 3,
        tipo: params.tipo ?? 'golpe', heavy: true, knockdownChance: params.knockdownChance ?? 0.3, interrupt: true,
      });
    }
    return act.t >= act.dur;
  },
};

// Rayo recto: daña al primer rival en la línea (o a todos con pierce). Con "mantener B" escala con la carga.
export const beam = {
  start(sim, b, params, move, cmd) {
    const c = cmd?.charge ?? 1;
    const dmg = params.minDamage != null ? params.minDamage + ((params.maxDamage ?? params.minDamage) - params.minDamage) * c : (params.damage ?? 10);
    const range = (params.range ?? 10) * stat(sim, b, 'range');
    const best = pickTarget(sim, b, range, 0.85);
    const dir = best ? best.dir : (stickDir(b) || { ...b.face });
    b.face = { ...dir };
    const width = params.width ?? 0.7;
    // Se corta en el primer objeto sólido que tape.
    let len = range;
    for (let s = 0.5; s <= range; s += 0.25) {
      const px = b.x + dir.x * s, pz = b.z + dir.z * s;
      const wall = [...sim.objects.values()].find((o) => isSolid(o) && (o.type.cover || o.type.h > 1.5) && Math.abs(px - o.x) <= o.type.w / 2 && Math.abs(pz - o.z) <= o.type.d / 2);
      if (wall) { len = s; if (wall.type.reactsToAbilities) sim.damageObject(wall, dmg, { x: dir.x * 2, z: dir.z * 2, y: 0 }, true); break; }
    }
    const hits = [];
    for (const t of sim.bodies.values()) {
      if (!isEnemy(sim, b, t) || !isTargetable(t)) continue;
      const dx = t.x - b.x, dz = t.z - b.z;
      const along = dx * dir.x + dz * dir.z;
      if (along < 0 || along > len + t.ch.radius) continue;
      const side = Math.abs(dx * dir.z - dz * dir.x);
      if (side > width / 2 + t.ch.radius || Math.abs(t.y - b.y) > 2) continue;
      hits.push({ t, along });
    }
    hits.sort((p, q) => p.along - q.along);
    const n = params.pierce ? hits.length : Math.min(1, hits.length);
    for (let i = 0; i < n; i++) {
      applyHit(sim, b, hits[i].t, { damage: dmg, dir, knockback: (params.knockback ?? 5) * (0.6 + 0.4 * c), stun: params.stun ?? 0.25, effect: params.effect, tipo: params.tipo ?? 'proyectil', heavy: params.heavy ?? true });
    }
    if (n && !params.pierce) len = Math.min(len, hits[0].along);
    sim.spawnArea({ shape: 'beam', color: params.color || '#ffd60a', x: b.x + dir.x * 0.5, y: b.y + b.ch.height * 0.6, z: b.z + dir.z * 0.5, ex: b.x + dir.x * len, ez: b.z + dir.z * len, radius: width / 2, linger: 0.3, owner: b.id });
    b.action = cast(params.castTime ?? 0.3, 0.1);
    return true;
  },
  ...doneCast,
};

// Rayo del cielo sobre el objetivo elegido (sigue al objetivo hasta caer).
export const bolt = {
  start(sim, b, params) {
    const range = (params.range ?? 12) * stat(sim, b, 'range');
    const best = pickTarget(sim, b, range, 0.3);
    const dir = best ? best.dir : (stickDir(b) || b.face);
    if (best) b.face = { ...dir };
    const d = best ? best.d : (params.defaultDistance ?? 5);
    sim.spawnArea({
      shape: 'bolt', color: params.color || '#e0fbfc', x: b.x + dir.x * d, y: 0, z: b.z + dir.z * d,
      radius: params.radius ?? 1.3, fuse: params.fuse ?? 0.3, follow: best?.t.id ?? null, owner: b.id,
      strike: { damage: params.damage ?? 14, stun: params.stun ?? 0.4, knockback: params.knockback ?? 3, effect: params.effect, tipo: params.tipo ?? 'area' },
    });
    b.action = cast(0.35, 0.2);
    return true;
  },
  ...doneCast,
};

export const barrier = {
  start(sim, b, params) {
    b.status.barrier = params.duration ?? 3;
    b.barrierHp = params.hp ?? 30;
    b.barrierShock = params.shock ?? 0;
    b.barrierColor = params.color || '#ffd60a';
    b.action = cast(params.castTime ?? 0.2, 0.5);
    return true;
  },
  ...doneCast,
};

// Robo de vida: quita N HP al rival de enfrente (ignora resistencias) y se los suma.
export const drain = {
  start(sim, b, params) {
    const reach = b.ch.radius + (params.reach ?? 1.6);
    let best = null;
    for (const t of sim.bodies.values()) {
      if (!isEnemy(sim, b, t) || !isTargetable(t)) continue;
      const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz);
      if (d - t.ch.radius > reach || d < 0.01 || (dx * b.face.x + dz * b.face.z) / d < 0.2) continue;
      if (!best || d < best.d) best = { t, d };
    }
    b.action = { type: 'drain', t: 0, dur: best ? 0.6 : 0.3, lockMove: true, target: best?.t.id ?? null, done: false };
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    const t = act.target && sim.bodies.get(act.target);
    if (t && !t.ko) {
      b.webLine = { x: t.x, y: t.y + t.ch.height * 0.6, z: t.z, t: 0.05, color: params.color || '#c77dff' };
      if (!act.done && act.t >= 0.2) {
        act.done = true;
        applyHit(sim, b, t, { damage: params.amount ?? 10, trueDamage: true, lifesteal: 'all', knockback: 0, stun: 0.4, tipo: params.tipo ?? 'golpe', noEnergy: true });
        sim.emit({ kind: 'drain', target: t.id, by: b.id, n: params.amount ?? 10 });
      }
    }
    return act.t >= act.dur;
  },
};

export const sprint = {
  movement: true,
  start(sim, b, params) {
    b.status.haste = params.duration ?? 3;
    b.hasteMul = params.speedMul ?? 1.6;
    b.action = cast(0.1, 1);
    sim.emit({ kind: 'sprint', target: b.id });
    return true;
  },
  ...doneCast,
};

export const autoEvade = {
  start(sim, b, params) {
    b.status.autoEvade = params.duration ?? 4;
    b.action = cast(0.15, 0.8);
    return true;
  },
  ...doneCast,
};

// Combo de teletransportes: aparece junto a cada rival en rango y lo golpea (invulnerable mientras dura).
export const blink = {
  start(sim, b, params) {
    const range = params.range ?? 8;
    const targets = [...sim.bodies.values()]
      .filter((t) => isEnemy(sim, b, t) && isTargetable(t) && Math.hypot(t.x - b.x, t.z - b.z) <= range)
      .sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z))
      .slice(0, params.maxTargets ?? 4).map((t) => t.id);
    const hitsEach = params.hitsEach ?? 2;
    const order = [];
    for (let k = 0; k < hitsEach; k++) order.push(...targets);
    const step = params.step ?? 0.22;
    b.status.invuln = Math.max(b.status.invuln, step * order.length + 0.3);
    b.action = { type: 'blink', t: 0, lockMove: true, noCancel: true, order, idx: 0, stepT: step, step };
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    act.stepT += dt;
    b.vx = b.vz = 0;
    if (act.idx >= act.order.length) return act.stepT >= 0.25;
    if (act.stepT < act.step) return false;
    act.stepT = 0;
    const t = sim.bodies.get(act.order[act.idx++]);
    if (!t || !isTargetable(t)) return false;
    const x0 = b.x, z0 = b.z;
    const ang = Math.random() * Math.PI * 2;
    const gap = b.ch.radius + t.ch.radius + 0.2;
    b.x = t.x + Math.cos(ang) * gap; b.z = t.z + Math.sin(ang) * gap; b.y = t.y;
    const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz) || 1;
    b.face = { x: dx / d, z: dz / d };
    sim.spawnArea({ shape: 'puff', color: params.color || '#4a4e69', x: x0, y: b.y, z: z0, radius: 0.8, linger: 0.4, owner: b.id });
    sim.emit({ kind: 'teleport', target: b.id, x0, z0, x: b.x, z: b.z });
    applyHit(sim, b, t, { damage: params.damage ?? 7, dir: b.face, knockback: 2, lift: 1, stun: 0.35, tipo: 'golpe' });
    return false;
  },
};

// Vehículo temporal (moto de Ghost Rider): se maneja con la rueda, atropella, quema e inmoviliza.
export const vehicle = {
  movement: true,
  start(sim, b, params) {
    sim.dropCarried(b);
    b.action = { type: 'ride', t: 0, dur: params.duration ?? 6, lockMove: true, noCancel: false, hitT: {}, speed: params.speed ?? 13 };
    sim.emit({ kind: 'vehicle', target: b.id });
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    const dir = stickDir(b);
    if (dir) { // gira suave hacia la rueda
      const k = Math.min(1, dt * (params.turn ?? 5));
      const fx = b.face.x + (dir.x - b.face.x) * k, fz = b.face.z + (dir.z - b.face.z) * k, n = Math.hypot(fx, fz) || 1;
      b.face = { x: fx / n, z: fz / n };
    }
    const sp = act.speed * (dir ? 1 : 0.55);
    b.vx += (b.face.x * sp - b.vx) * Math.min(1, dt * 6);
    b.vz += (b.face.z * sp - b.vz) * Math.min(1, dt * 6);
    for (const t of sim.bodies.values()) {
      if (!isEnemy(sim, b, t) || !isTargetable(t)) continue;
      if (Math.hypot(t.x - b.x, t.z - b.z) > b.ch.radius + t.ch.radius + 0.5 || Math.abs(t.y - b.y) > 1.2) continue;
      if ((act.hitT[t.id] ?? -9) > act.t - (params.rehit ?? 1.2)) continue;
      act.hitT[t.id] = act.t;
      applyHit(sim, b, t, {
        damage: params.damage ?? 12, dir: b.face, knockback: params.knockback ?? 6, lift: 3, stun: 0.3, interrupt: true,
        effect: { burn: params.burn ?? 3, root: params.root ?? 0 }, tipo: 'golpe', heavy: true,
      });
    }
    for (const o of sim.objects.values()) {
      if (o.dead || !o.type.reactsToAbilities || (act.hitT['o' + o.uid] ?? -9) > act.t - 1) continue;
      if (Math.abs(o.x - b.x) > o.type.w / 2 + b.ch.radius + 0.3 || Math.abs(o.z - b.z) > o.type.d / 2 + b.ch.radius + 0.3) continue;
      act.hitT['o' + o.uid] = act.t;
      sim.damageObject(o, params.damage ?? 12, { x: b.face.x * 8, z: b.face.z * 8, y: 2 }, true);
    }
    if (act.t >= act.dur) { b.vx *= 0.3; b.vz *= 0.3; return true; }
    return false;
  },
};

// Cambio de identidad: recarga la tabla de movimientos (y el render cambia la textura).
export const identity = {
  start(sim, b, params) {
    const next = b.identity ? null : (params.to || Object.keys(b.ch.identities || {})[0] || null);
    if (next && !b.ch.identities?.[next]) return false;
    b.identity = next;
    b.moves = next ? b.ch.identities[next].moves : b.ch.moves;
    b.input.setMoves(b.moves);
    b.status.invuln = Math.max(b.status.invuln, 0.4);
    sim.emit({ kind: 'identity', target: b.id, idn: next, name: next ? b.ch.identities[next].name : b.ch.name });
    b.action = cast(0.45, 0, 'swap');
    return true;
  },
  ...doneCast,
};

// Salto impulsado. params.toObject: salta hacia el objeto más cercano y aterriza a su lado.
// Sin rueda salta hacia arriba (upJump); con rueda, hacia delante. params.push: empuja a los de enfrente al saltar.
export const leap = {
  movement: true,
  start(sim, b, params) {
    let vx, vz, vy;
    if (params.toObject) {
      const range = params.range ?? 12;
      let best = null;
      for (const o of sim.objects.values()) {
        if (o.dead || o.carriedBy || o.type.plate || o.type.spawnOnly) continue;
        const d = Math.hypot(o.x - b.x, o.z - b.z);
        if (d > range || d < 1) continue;
        if (params.forwardOnly) { const f = stickDir(b) || b.face; if (((o.x - b.x) * f.x + (o.z - b.z) * f.z) / d < 0.5) continue; }  // solo hacia donde va
        if (!best || d < best.d) best = { o, d };
      }
      if (best) {
        const { o, d } = best;
        const dx = (o.x - b.x) / d, dz = (o.z - b.z) / d;
        const land = Math.max(0, d - Math.max(o.type.w, o.type.d) / 2 - b.ch.radius - 0.3);
        const T = params.time ?? 0.6;
        b.face = { x: dx, z: dz };
        vx = dx * land / T; vz = dz * land / T; vy = (-sim.cfg.physics.gravity) * T / 2;
      }
    }
    if (vx === undefined) {
      const dir = stickDir(b);
      if (dir || params.forwardOnly) {
        const d = dir || b.face;
        b.face = { ...d };
        const f = (params.forward ?? 9) * stat(sim, b, 'mobility');
        vx = d.x * f; vz = d.z * f; vy = params.jump ?? 9;
      } else { vx = 0; vz = 0; vy = params.upJump ?? 15; }
    }
    b.vx = vx; b.vz = vz; b.vy = vy; b.onGround = false;
    if (params.push) {   // Mr. Knight X+A: empuja a los de enfrente al despegar
      const p = params.push;
      for (const t of sim.bodies.values()) {
        if (!isEnemy(sim, b, t) || !isTargetable(t)) continue;
        const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz) || 1;
        if (d - t.ch.radius > (p.range ?? 2.5) || (dx * b.face.x + dz * b.face.z) / d < 0.3) continue;
        applyHit(sim, b, t, { damage: p.damage ?? 6, dir: { x: dx / d, z: dz / d }, knockback: p.knockback ?? 13, lift: 4, interrupt: true, tipo: 'golpe', knockdownChance: p.knockdownChance ?? 0.3 });
      }
      sim.spawnArea({ shape: 'shock', color: params.color || '#f1faee', x: b.x + b.face.x, y: b.y, z: b.z + b.face.z, radius: p.range ?? 2.5, linger: 0.3, owner: b.id });
    }
    b.action = { type: 'leap', t: 0, lockMove: true, vx, vz };
    return true;
  },
  update(sim, b, act, dt) {
    act.t += dt;
    b.vx = act.vx; b.vz = act.vz;
    if (act.t > 0.12 && b.onGround) { b.vx *= 0.2; b.vz *= 0.2; return true; }
    return act.t > 2.5;
  },
};

// Tormenta: zona que crece, ralentiza con viento y lanza rayos a rivales dentro; luego se desvanece.
export const storm = {
  start(sim, b, params) {
    sim.spawnArea({
      shape: 'storm', color: params.color || '#90e0ef', x: b.x, y: 0, z: b.z,
      radius: params.startRadius ?? 2, growTo: params.radius ?? 7, growTime: params.growTime ?? 1.5,
      linger: params.duration ?? 6, owner: b.id, effect: { slowAura: params.slow ?? 0.4 },
      storm: { every: params.strikeEvery ?? 0.6, next: 0.4, damage: params.damage ?? 8, stun: params.stun ?? 0.3 },
    });
    b.action = cast(0.6, 0, 'cast');
    sim.emit({ kind: 'storm', target: b.id });
    return true;
  },
  ...doneCast,
};

// Gambito B+X: carga de energía el objeto más cercano y lo vuelve explosivo (con temporizador).
export const overloadObject = {
  start(sim, b, params) {
    const reach = params.reach ?? 3;
    let best = null;
    for (const o of sim.objects.values()) {
      if (o.dead || o.carriedBy || o.type.plate || o.type.spawnOnly || o.type.size === 'large') continue;
      const d = Math.hypot(o.x - b.x, o.z - b.z) - Math.max(o.type.w, o.type.d) / 2;
      if (d <= reach && (!best || d < best.d)) best = { o, d };
    }
    if (!best) { sim.emit({ kind: 'blocked', target: b.id, why: 'noObject' }); return false; }
    overload(sim, b, best.o, params);
    b.action = { type: 'cast', t: 0, moveFactor: 0.3, dur: 0.25 };
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur; },
};
