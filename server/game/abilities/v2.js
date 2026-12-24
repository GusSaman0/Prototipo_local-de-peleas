// Habilidades de la Fase 7 (Spiderman, Hulk y Nightcrawler con controles 2). Todo número sale de params (JSON).
import { applyHit, isTargetable, stat, cancelAction } from '../combat.js';
import { isEnemy } from '../teams.js';
import { meleeHit } from './melee.js';
import { aimAssist } from './projectiles.js';
import { dash } from './movement.js';
import { interact } from '../interact.js';
import { isSolid, circleBoxPush, groundAt } from '../physics.js';

// Enemigo más cercano frente a b dentro de reach (desde el borde del cuerpo).
function frontTarget(sim, b, reach, cone = 0.4) {
  let best = null;
  for (const t of sim.bodies.values()) {
    if (t === b || !isTargetable(t) || !isEnemy(sim, b, t)) continue;
    const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz);
    if (d < 0.01 || d - t.ch.radius > b.ch.radius + reach) continue;
    if ((dx * b.face.x + dz * b.face.z) / d < cone) continue;
    if (!best || d < best.d) best = { t, d };
  }
  return best?.t || null;
}

function around(sim, b, x, z, r, hit) {
  for (const t of sim.bodies.values()) {
    if (t === b || !isTargetable(t) || !isEnemy(sim, b, t)) continue;
    const dx = t.x - x, dz = t.z - z, d = Math.hypot(dx, dz) || 1;
    if (d - t.ch.radius > r || Math.abs(t.y - b.y) > 1.6) continue;
    applyHit(sim, b, t, { dir: { x: dx / d, z: dz / d }, from: { x, z }, ...hit });
  }
}

const inMap = (sim, x, z, m = 1.2) => ({ x: Math.max(-sim.map.width / 2 + m, Math.min(sim.map.width / 2 - m, x)), z: Math.max(-sim.map.depth / 2 + m, Math.min(sim.map.depth / 2 - m, z)) });
const puff = (sim, b, x, z, color) => sim.spawnArea({ shape: 'puff', color: color || '#4a4e69', x, y: b.y, z, radius: 0.9, linger: 0.5, owner: b.id });

// Se teletransporta al frente, golpea alrededor y regresa a donde estaba (Hulk Y+B, Nightcrawler B+X).
// params: distance, damage, knockback, radius, hitAt, returnAt, color
export const blinkStrike = {
  start(sim, b, params) {
    const x0 = b.x, z0 = b.z;
    sim.teleport(b, { ...b.face }, params.distance ?? 4.5);
    puff(sim, b, x0, z0, params.color); puff(sim, b, b.x, b.z, params.color);
    b.status.invisible = 0.1;
    b.action = { type: 'blinkStrike', t: 0, lockMove: true, keepFace: true, noCancel: true, x0, z0, hitDone: false, back: false };
    sim.emit({ kind: 'teleport', target: b.id, x0, z0, x: b.x, z: b.z });
    return true;
  },
  update(sim, b, act, dt, p) {
    act.t += dt;
    b.vx = b.vz = 0;
    if (!act.hitDone && act.t >= (p.hitAt ?? 0.12)) {
      act.hitDone = true;
      const r = p.radius ?? 1.8;
      around(sim, b, b.x, b.z, r, { damage: p.damage ?? 14, knockback: p.knockback ?? 9, lift: 3, stun: p.stun ?? 0.3, tipo: 'golpe', heavy: true, interrupt: true });
      sim.spawnArea({ shape: 'shock', color: p.color || '#ffffff', x: b.x, y: b.groundY, z: b.z, radius: r, linger: 0.3, owner: b.id });
    }
    if (!act.back && act.t >= (p.returnAt ?? 0.5)) {
      act.back = true;
      const x1 = b.x, z1 = b.z;
      const dx = act.x0 - b.x, dz = act.z0 - b.z, d = Math.hypot(dx, dz);
      if (d > 0.05) sim.teleport(b, { x: dx / d, z: dz / d }, d);
      puff(sim, b, x1, z1, p.color); puff(sim, b, b.x, b.z, p.color);
      sim.emit({ kind: 'teleport', target: b.id, x0: x1, z0: z1, x: b.x, z: b.z });
    }
    return act.t >= (p.returnAt ?? 0.5) + 0.15;
  },
};

// Agarra al de enfrente, se teletransporta con él a otro lado, lo golpea y lo deja ahí (Nightcrawler mantener Y›X).
// params: reach, distance, ticks, damage, knockback, duration, color
export const teleGrab = {
  start(sim, b, params) {
    const t = frontTarget(sim, b, params.reach ?? 1.8);
    b.action = { type: 'teleGrab', t: 0, lockMove: true, keepFace: true, noCancel: !!t, target: t?.id ?? null, ticks: 0, jumped: false, dur: t ? (params.duration ?? 1.4) : 0.35 };
    if (t) { t.status.root = Math.max(t.status.root, b.action.dur + 0.1); t.vx = t.vz = 0; }
    return true;
  },
  update(sim, b, act, dt, p) {
    act.t += dt;
    const t = act.target != null && sim.bodies.get(act.target);
    if (!t || t.ko) return act.t >= Math.min(act.dur, 0.35);
    if (!act.jumped && act.t >= 0.25) {
      act.jumped = true;
      const ang = Math.random() * Math.PI * 2, dist = p.distance ?? 6;
      const x0 = b.x, z0 = b.z;
      const dest = inMap(sim, b.x + Math.cos(ang) * dist, b.z + Math.sin(ang) * dist);
      b.x = dest.x; b.z = dest.z;
      puff(sim, b, x0, z0, p.color); puff(sim, b, b.x, b.z, p.color);
      sim.emit({ kind: 'teleport', target: b.id, x0, z0, x: b.x, z: b.z });
    }
    const off = b.ch.radius + t.ch.radius + 0.15;
    t.x = b.x + b.face.x * off; t.z = b.z + b.face.z * off; t.y = b.y; t.vx = t.vz = t.vy = 0;
    const ticks = p.ticks ?? 3;
    const due = act.jumped ? Math.floor(((act.t - 0.25) / (act.dur - 0.25)) * ticks) + 1 : 0;
    while (act.ticks < Math.min(ticks, due)) { act.ticks++; applyHit(sim, b, t, { damage: (p.damage ?? 18) / ticks, knockback: 0, stun: 0.3, tipo: 'golpe' }); }
    if (act.t >= act.dur) {
      t.status.root = 0;
      applyHit(sim, b, t, { damage: 0, dir: { ...b.face }, knockback: p.knockback ?? 10, lift: 3, knockdownChance: 1, tipo: 'golpe', interrupt: true, unavoidable: true });
      return true;
    }
    return false;
  },
};

// Lanza al rival al cielo, salta tras él y lo remata en el aire (Spiderman Y›A).
// params: reach, launch, damage, finishDamage, jump, finishAt, knockback
export const skyLaunch = {
  start(sim, b, params) {
    const t = frontTarget(sim, b, params.reach ?? 1.4);
    b.action = { type: 'skyLaunch', t: 0, moveFactor: 0, keepFace: true, noCancel: !!t, target: t?.id ?? null, jumped: false, done: false, dur: t ? 1.1 : 0.4 };
    if (t) {
      applyHit(sim, b, t, { damage: params.damage ?? 8, dir: { ...b.face }, knockback: 0.5, lift: params.launch ?? 14, stun: 1, tipo: 'golpe', interrupt: true });
      t.vx = t.vz = 0;
    }
    return true;
  },
  update(sim, b, act, dt, p) {
    act.t += dt;
    const t = act.target != null && sim.bodies.get(act.target);
    if (t && !act.jumped && act.t >= 0.2) { act.jumped = true; b.vy = p.jump ?? 13; b.onGround = false; }
    if (t && act.jumped && !act.done) {
      // Lo sigue en el aire.
      const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz);
      if (d > 0.9) { b.vx = (dx / d) * 6; b.vz = (dz / d) * 6; }
      if (act.t >= (p.finishAt ?? 0.6)) {
        act.done = true;
        if (!t.ko && Math.hypot(t.x - b.x, t.z - b.z) < 3) {
          applyHit(sim, b, t, { damage: p.finishDamage ?? 16, dir: { ...b.face }, knockback: p.knockback ?? 8, lift: -8, forceDown: true, tipo: 'golpe', heavy: true, interrupt: true, unavoidable: true });
          t.vy = -16;
        }
      }
    }
    return act.t >= act.dur && (b.onGround || act.t > 2);
  },
};

// Columpio con telaraña: mientras se mantenga A avanza rápido en arco (Spiderman A›A›mantener A).
// params: speed, maxTime, height
export const swing = {
  start(sim, b, params) {
    b.action = { type: 'swing', t: 0, lockMove: true, keepFace: false, btn: 'A', y0: b.y };
    b.onGround = false;
    return true;
  },
  update(sim, b, act, dt, p) {
    act.t += dt;
    if (act.type === 'wall') return wallCrawl(sim, b, act, dt, p);
    const mag = Math.hypot(b.player.input.mx, b.player.input.my);
    if (mag > 0.3) b.face = { x: b.player.input.mx / mag, z: -b.player.input.my / mag };
    const sp = p.speed ?? 11;
    b.vx = b.face.x * sp; b.vz = b.face.z * sp;
    // Arco: sube y baja cada 1.2 s sin tocar el piso.
    const phase = (act.t % 1.2) / 1.2;
    const target = b.groundY + (p.height ?? 2.2) * (0.55 + 0.45 * Math.cos(phase * Math.PI * 2));
    b.vy = (target - b.y) * 8;
    b.webLine = { x: b.x + b.face.x * 3, y: b.y + 7, z: b.z + b.face.z * 3, t: 0.05 };
    // Chocó con una pared fija y alta: se pega y camina sobre ella.
    const o = b.bumpObj;
    if (p.paredes !== false && o && !o.type.movable && o.type.h >= 1.5 && b.y < o.y + o.type.h - 0.3) {
      act.type = 'wall'; act.wall = o.uid; act.n = { ...b.bumpN }; act.aUp = !b.player.held.A; act.loose = 0; act.wt = 0;
      b.webLine = null; b.face = { x: -act.n.x, z: -act.n.z };
      sim.emit({ kind: 'wall', target: b.id });
      return false;
    }
    // Dura lo que se mantenga A (maxTime opcional).
    const end = (!b.player.held.A && act.t > 0.2) || act.t >= (p.maxTime ?? Infinity);
    if (end) { b.vy = 3; b.webLine = null; }
    return end;
  },
};

// En la pared: la palanca hacia la pared sube, alejándose baja, de lado camina a lo largo. A salta lejos de la pared.
// Arriba del todo se para encima; abajo vuelve al piso; si deja de tocar la pared, cae.
function wallCrawl(sim, b, act, dt, p) {
  const o = sim.objects.get(act.wall), n = act.n;
  act.wt += dt;
  if (!o || o.dead) return true;
  const { mx, my } = b.player.input;
  const sx = mx, sz = -my, along = sx * n.x + sz * n.z;
  const climb = -along * (p.wallSpeed ?? 4);
  const tx = (sx - along * n.x) * (p.wallSpeed ?? 4), tz = (sz - along * n.z) * (p.wallSpeed ?? 4);
  b.face = { x: -n.x, z: -n.z };
  b.vx = tx - n.x * 2; b.vz = tz - n.z * 2;             // empuja contra la pared para no despegarse
  b.vy = climb - sim.cfg.physics.gravity * dt;          // sin gravedad (moveBody la suma después)
  if (!b.player.held.A) act.aUp = true;
  else if (act.aUp) {                                   // A otra vez: salta lejos de la pared
    b.vx = n.x * 8; b.vz = n.z * 8; b.vy = 8; b.onGround = false;
    return true;
  }
  const top = o.y + o.type.h;
  if (b.y >= top - 0.15 && climb > 0) {                 // llegó arriba: se para encima
    b.y = top; b.vy = 0; b.x -= n.x * (b.ch.radius + 0.5); b.z -= n.z * (b.ch.radius + 0.5); b.vx = b.vz = 0;
    return true;
  }
  if (b.y <= b.groundY + 0.02 && climb < 0 && act.wt > 0.2) return true;   // bajó al piso
  act.loose = b.bump ? 0 : act.loose + dt;
  return act.loose > 0.12;                              // dejó de tocar la pared (orilla): cae
}

// Ráfaga de proyectiles hacia el enemigo más cercano al frente (Spiderman B›X: telarañas).
// params: count, every, damage, speed, range, effect, color, shape
export const burst = {
  start(sim, b) {
    b.action = { type: 'burst', t: 0, n: 0, moveFactor: 0.2, keepFace: true };
    return true;
  },
  update(sim, b, act, dt, p) {
    act.t += dt;
    const every = p.every ?? 0.12, count = p.count ?? 5;
    while (act.n < count && act.t >= act.n * every + 0.05) {
      act.n++;
      const range = (p.range ?? 10) * stat(sim, b, 'range');
      const best = aimAssist(sim, b, range);
      const dir = best ? best.dir : { ...b.face };
      if (best) b.face = { ...dir };
      const speed = p.speed ?? 20, spread = (act.n - (count + 1) / 2) * 0.04;
      const dx = dir.x - dir.z * spread, dz = dir.z + dir.x * spread, dl = Math.hypot(dx, dz);
      sim.spawnProjectile({
        owner: b.id, shape: p.shape || 'web', color: p.color || '#ffffff',
        x: b.x + dir.x * (b.ch.radius + 0.3), y: b.y + b.ch.height * 0.6, z: b.z + dir.z * (b.ch.radius + 0.3),
        vx: (dx / dl) * speed, vy: 0, vz: (dz / dl) * speed, maxDist: range, traveled: 0,
        damage: p.damage ?? 3, knockback: 1, effect: act.n === count ? (p.effect || null) : null, tipo: 'proyectil', hitIds: new Set(),
      });
    }
    return act.n >= count && act.t >= count * every + 0.15;
  },
};

// Golpe al frente con empujón fuerte (Hulk X›B, Spiderman B›Y, Nightcrawler X›A). Usa meleeHit con su propio tiempo.
// params: windup, damage, knockback, lift, reachMul, knockdownChance
export const shove = {
  start(sim, b) { b.action = { type: 'shove', t: 0, hit: new Set(), moveFactor: 0, keepFace: true }; return true; },
  update(sim, b, act, dt, p) {
    act.t += dt;
    const w = p.windup ?? 0.15;
    if (act.t >= w && act.t <= w + 0.12) {
      meleeHit(sim, b, act, { reach: stat(sim, b, 'reach') * (p.reachMul ?? 1.3), arc: 0.2, damage: p.damage ?? 8, knockback: p.knockback ?? 16, lift: p.lift ?? 3, knockdownChance: p.knockdownChance ?? 0.4, tipo: 'golpe', heavy: true, interrupt: true });
    }
    return act.t >= w + 0.12 + (p.recovery ?? 0.3);
  },
};


// Furia breve (Hulk Y›B): más fuerza y velocidad por unos segundos.
// params: duration, damageMul, speedMul, color
export const rage = {
  start(sim, b, p) {
    b.status.rage = p.duration ?? 5;
    b.rageMul = p.damageMul ?? 1.3;
    b.status.haste = Math.max(b.status.haste, p.duration ?? 5);
    b.hasteMul = p.speedMul ?? 1.35;
    sim.spawnArea({ shape: 'shock', color: p.color || '#52b788', x: b.x, y: b.y, z: b.z, radius: 1.8, linger: 0.4, owner: b.id });
    sim.emit({ kind: 'rage', target: b.id });
    b.action = { type: 'cast', t: 0, dur: 0.35, moveFactor: 0.3 };
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur; },
};

// Wolverine Y: con un rival derribado cerca lo ataca en el piso y recupera como vida el daño que hace;
// si no, interactúa con un objeto cercano (tomarlo); si no hay nada, hace un dash.
// La animación sale de "anims" del movimiento: 0/1 = ataque al piso (alterna), 2 = dash. params: reach, damage, hits, heal, distance, duration
export const clawDrain = {
  start(sim, b, p) {
    let best = null;
    for (const t of sim.bodies.values()) {
      if (t === b || t.ko || t.hidden || !(t.status.down > 0) || !isEnemy(sim, b, t)) continue;
      const d = Math.hypot(t.x - b.x, t.z - b.z) - t.ch.radius;
      if (d <= (p.reach ?? 2.4) && Math.abs(t.y - b.y) < 1 && (!best || d < best.d)) best = { t, d };
    }
    if (best) {
      const t = best.t, d = Math.hypot(t.x - b.x, t.z - b.z) || 1;
      b.face = { x: (t.x - b.x) / d, z: (t.z - b.z) / d };
      b.drainN = ((b.drainN ?? -1) + 1) % 2;
      b.action = { type: 'clawDrain', t: 0, target: t.id, hits: 0, moveFactor: 0, keepFace: true, noCancel: true, ciFixed: b.drainN, dur: 1.1 };
      return true;
    }
    if (interact(sim, b)) return false;   // tomó/usó un objeto: sin dash ni enfriamiento
    dash.start(sim, b, { distance: p.distance ?? 5, duration: p.duration ?? 0.3 });
    b.action.drainDash = true; b.action.ciFixed = 2;
    return true;
  },
  update(sim, b, act, dt, p) {
    if (act.drainDash) return dash.update(sim, b, act, dt, {});
    act.t += dt;
    b.vx = b.vz = 0;
    const t = sim.bodies.get(act.target);
    const n = p.hits ?? 2;
    const due = Math.floor(Math.min(act.t, 0.9) / (0.9 / n));   // golpes repartidos en 0.9 s
    while (t && act.hits < Math.min(due, n)) {
      act.hits++;
      if (t.ko || Math.hypot(t.x - b.x, t.z - b.z) > (p.reach ?? 2.4) + t.ch.radius + 0.5) break;
      t.status.down = Math.max(t.status.down, 0.35);   // sigue en el piso mientras lo ataca
      const before = t.hp;
      applyHit(sim, b, t, { damage: p.damage ?? 9, dir: { ...b.face }, knockback: 0, lift: 0, tipo: 'golpe', unavoidable: true });
      const dealt = Math.max(0, before - t.hp);
      if (dealt > 0) {
        const heal = Math.min(b.maxHp - b.hp, dealt * (p.heal ?? 1));
        b.hp += heal;
        if (heal > 0) sim.emit({ kind: 'heal', target: b.id, amount: Math.round(heal) });
      }
    }
    return act.t >= act.dur;
  },
};

// Wolverine mantener Y: se suelta de un agarre o de una atadura. Lo dispara la simulación (breakFree);
// usado a mano sin estar atrapado no hace nada.
export const escape = {
  start(sim, b) {
    if (!b.escaping) return false;
    b.escaping = false;
    b.action = { type: 'escape', t: 0, moveFactor: 0, keepFace: true, noCancel: true };
    b.status.invuln = Math.max(b.status.invuln, 0.6);
    sim.spawnArea({ shape: 'shock', color: '#f4a261', x: b.x, y: b.groundY ?? b.y, z: b.z, radius: 1.2, linger: 0.3, owner: b.id });
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= 0.85; },
};

// Venom Y›X›A›B: toma el control del rival de enfrente por unos segundos. El jugador de Venom lo mueve y ataca con él
// (Simulation pasa sus entradas al cuerpo controlado); Venom queda quieto y si lo golpean o lo derriban, lo suelta.
// No funciona con aliados ni con el jefe. params: reach, duration
export const possess = {
  start(sim, b, p) {
    let best = null;
    for (const t of sim.bodies.values()) {
      if (t === b || t.ko || t.hidden || t.boss || t.player.npc?.kind === 'boss' || t.controlledBy != null || t.possessing != null || !isEnemy(sim, b, t)) continue;
      const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz) || 0.01;
      if (d - t.ch.radius > (p.reach ?? 2.6) || (dx * b.face.x + dz * b.face.z) / d < 0.3 || Math.abs(t.y - b.y) > 1.5) continue;
      if (!best || d < best.d) best = { t, d };
    }
    const release = (sim, b) => {
      const t = b.action?.target != null ? sim.bodies.get(b.action.target) : null;
      b.possessing = null;
      if (t && t.controlledBy === b.id) {
        t.controlledBy = null; t.input.reset();
        if (!t.ko) { cancelAction(sim, t); t.vx = t.vz = 0; }
        sim.emit({ kind: 'possessEnd', target: t.id, by: b.id });
      }
    };
    if (!best) { b.action = { type: 'possess', t: 0, dur: 0.6, moveFactor: 0, keepFace: true, target: null }; return true; }
    const t = best.t;
    b.face = { x: (t.x - b.x) / best.d, z: (t.z - b.z) / best.d };
    cancelAction(sim, t); sim.dropCarried?.(t); t.input.reset();
    t.controlledBy = b.id; b.possessing = t.id;
    b.action = { type: 'possess', t: 0, dur: p.duration ?? 6, moveFactor: 0, keepFace: true, target: t.id, onCancel: release, release, hp0: b.hp };
    sim.emit({ kind: 'possess', target: t.id, by: b.id, dur: p.duration ?? 6 });
    return true;
  },
  update(sim, b, act, dt) {
    act.t += dt;
    b.vx = b.vz = 0;
    const t = act.target != null && sim.bodies.get(act.target);
    const hurt = act.hp0 != null && b.hp < act.hp0;   // cualquier golpe a Venom rompe el control
    const done = act.t >= act.dur || hurt || (act.target != null && (!t || t.ko || t.hidden || t.controlledBy !== b.id));
    if (t && !done) b.webLine = { x: t.x, y: t.y + t.ch.height * 0.6, z: t.z, t: 0.05, color: '#1b1b2f' };   // zarcillo del simbionte
    if (done && act.release) act.release(sim, b);
    return done;
  },
};

// Strange mantener Y: abre un portal junto a él; la salida es un punto al azar del mapa en suelo libre.
// Lo cruza cualquiera (rival o aliado) y se cierra solo. Se dibujan los dos extremos. params: duration, radius, minDist
export const portal = {
  start(sim, b, p) {
    const r = p.radius ?? 1.1, x = b.x + b.face.x * 1.8, z = b.z + b.face.z * 1.8;
    const hw = sim.map.width / 2 - 1.5, hd = sim.map.depth / 2 - 1.5;
    let ex = null, ez = null;
    for (let i = 0; i < 80 && ex == null; i++) {
      const cx = (Math.random() * 2 - 1) * hw, cz = (Math.random() * 2 - 1) * hd;
      if (Math.hypot(cx - x, cz - z) < (p.minDist ?? 8)) continue;
      let free = true;
      for (const o of sim.objects.values()) if (isSolid(o) && circleBoxPush(cx, cz, r + 0.4, o)) { free = false; break; }
      if (free && (groundAt(sim, cx, cz, 0.5, 50) ?? 0) < 0.3) { ex = cx; ez = cz; }
    }
    if (ex == null) { ex = -x; ez = -z; }
    const dur = p.duration ?? 5, color = p.color || '#ff9f1c';
    const link = { cd: new Map(), ex, ez };
    sim.spawnArea({ shape: 'portal', color, x, y: 0, z, radius: r, linger: dur, owner: b.id, portal: link, ex, ez });
    sim.spawnArea({ shape: 'portal', color, x: ex, y: 0, z: ez, radius: r, linger: dur, owner: b.id, portal: { cd: link.cd, ex: x, ez: z }, ex: x, ez: z });
    sim.emit({ kind: 'portalOpen', by: b.id });
    b.action = { type: 'cast', t: 0, dur: p.castTime ?? 1, moveFactor: 0 };
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur; },
};

// Meca de Ultron: ataques lentos de área con aviso en el piso (aro que se cierra y explota al terminar la cuenta).
// pattern: 'front' (delante de él), 'self' (alrededor), 'targets' (sobre los héroes, hasta count). params: radius, fuse, damage, count, ahead
export const telegraph = {
  start(sim, b, p) {
    const pts = [], r = p.radius ?? 3;
    if (p.pattern === 'self') pts.push({ x: b.x, z: b.z });
    else if (p.pattern === 'targets') {
      const ts = [...sim.bodies.values()].filter((t) => isEnemy(sim, b, t) && isTargetable(t) && Math.hypot(t.x - b.x, t.z - b.z) < (p.range ?? 18))
        .sort(() => Math.random() - 0.5).slice(0, p.count ?? 4);
      for (const t of ts) pts.push({ x: t.x + t.vx * 0.3, z: t.z + t.vz * 0.3 });
      if (!pts.length) return false;
    } else pts.push({ x: b.x + b.face.x * (p.ahead ?? b.ch.radius + r * 0.7), z: b.z + b.face.z * (p.ahead ?? b.ch.radius + r * 0.7) });
    const fuse = p.fuse ?? 1.3;
    for (const q of pts) sim.spawnArea({ shape: 'mark', color: p.color || '#ff006e', x: q.x, y: 0, z: q.z, radius: r, fuse, damage: p.damage ?? 18, owner: b.id, onlyEnemies: true, knockdownChance: p.knockdownChance ?? 0.5, knockback: p.knockback ?? 10 });
    sim.emit({ kind: 'telegraph', by: b.id, n: pts.length });
    b.action = { type: 'cast', t: 0, dur: fuse + (p.recovery ?? 0.4), moveFactor: 0, keepFace: true };
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; b.vx = b.vz = 0; return act.t >= act.dur; },
};

export const V2_ABILITIES = { blinkStrike, teleGrab, skyLaunch, swing, burst, shove, rage, clawDrain, escape, possess, portal, telegraph };
