// Daño, empujes, estados (ralentizar, inmovilizar, derribar), tipos de ataque, defensas, pasivas, explosiones y KO.
import { runPassive } from './passives/index.js';
import { sameTeam } from './teams.js';

export function stat(sim, b, name) {
  const k = { damage: 'fuerza', speed: 'velocidad', resist: 'resistencia', jump: 'movilidad', airControl: 'movilidad', mobility: 'movilidad', reach: 'alcance', range: 'alcance', pushPower: 'fuerza' }[name];
  return sim.cfg.stats[name](b.ch.stats[k]);
}

export function isTargetable(b) {
  return !b.ko && !b.hidden && !(b.status.invuln > 0) && !(b.status.dodge > 0);
}

const isPhysical = (sim, tipo) => !!sim.cfg.attackTypes[tipo]?.physical;

// hit: { damage, dir:{x,z}, knockback, lift, effect:{slow,root}, knockdownChance, stun, interrupt,
//        tipo: golpe|proyectil|area, heavy, from:{x,z}, basic }
export function applyHit(sim, att, t, hitIn) {
  if (!isTargetable(t)) return false;
  const cb = sim.cfg.combat;
  let hit = { tipo: 'golpe', ...hitIn };
  const tipo = hit.tipo;
  // Fuego amigo desactivado en modos por equipos.
  if (att && att !== t && sameTeam(sim, att, t) && !sim.cfg.teams.friendlyFire) return false;

  // Inmunidad por categoría de daño (Juggernaut: psíquico).
  if (hit.categoria && t.immune?.has(hit.categoria)) { sim.emit({ kind: 'immune', target: t.id, by: att?.id ?? null, cat: hit.categoria }); return false; }
  // Reflejo (La Mole Y+B): no recibe nada y quien le pegó recibe el golpe.
  if (t.status.reflect > 0 && att && att !== t && !hit.isCounter && !hit.dot) {
    const d = dirTo(t, att);
    sim.emit({ kind: 'reflect', target: t.id, by: att.id });
    applyHit(sim, t, att, { damage: (hit.damage || 0) * (t.reflectMul ?? 1), dir: d, knockback: Math.max(6, hit.knockback ?? cb.knockback), lift: 2, tipo: tipo, isCounter: true, interrupt: true, unavoidable: true });
    return false;
  }
  // Nightcrawler A+Y: al detectar un ataque cercano desaparece y reaparece a un lado (consume la esquiva).
  if (t.status.autoEvade > 0 && att && att !== t && !hit.unavoidable) {
    t.status.autoEvade = 0;
    autoEvadeTeleport(sim, t, att);
    return false;
  }
  // 1) Esquivas (la voltereta ya hace al jugador no-objetivo en isTargetable)
  if (t.status.evade > 0 && isPhysical(sim, tipo)) {
    sim.emit({ kind: 'dodge', target: t.id, by: att?.id ?? null });
    const ec = t.evadeCounter;
    if (ec && att && att !== t && !hit.isCounter && Math.hypot(att.x - t.x, att.z - t.z) <= (ec.range ?? 2.5)) {
      t.status.evade = 0;
      const dx = att.x - t.x, dz = att.z - t.z, d = Math.hypot(dx, dz) || 1;
      t.face = { x: dx / d, z: dz / d };
      sim.emit({ kind: 'counter', target: t.id, by: att.id });
      applyHit(sim, t, att, { damage: ec.damage ?? 12, dir: t.face, knockback: ec.knockback ?? 9, lift: 3, tipo: 'golpe', isCounter: true, interrupt: true });
    }
    return false;
  }
  if (t.status.counter > 0 && att && att !== t && isPhysical(sim, tipo) && !hit.isCounter) {
    t.status.counter = 0;
    t.status.invuln = Math.max(t.status.invuln, 0.2);
    const dx = att.x - t.x, dz = att.z - t.z, d = Math.hypot(dx, dz) || 1;
    t.face = { x: dx / d, z: dz / d };
    sim.emit({ kind: 'counter', target: t.id, by: att.id });
    applyHit(sim, t, att, { damage: stat(sim, t, 'damage') * 2, dir: t.face, knockback: 8, lift: 3, tipo: 'golpe', isCounter: true, interrupt: true });
    return false;
  }

  // 2) Pasivas (quien ataca y quien recibe)
  if (att) hit = runPassive(sim, att, 'modifyOutgoing', hit);
  hit = runPassive(sim, t, 'modifyIncoming', hit);
  // Modo jefe: el jefe pega más fuerte y casi no se deja mover ni aturdir.
  if (att?.boss && att !== t) hit = { ...hit, damage: (hit.damage || 0) * sim.cfg.boss.damageMul };
  // Furia (Hulk Y›B): pega más fuerte mientras dure.
  if (att && att !== t && att.status.rage > 0) hit = { ...hit, damage: (hit.damage || 0) * (att.rageMul || 1.3) };
  if (t.boss) hit = bossIncoming(sim.cfg.boss, hit, cb.knockback);
  // Piel de acero (Coloso final): indestructible, no se mueve ni se aturde.
  if (t.status.steel > 0) {
    sim.emit({ kind: 'block', target: t.id, by: att?.id ?? null });
    hit = { ...hit, damage: 0, knockback: 0, lift: 0, stun: 0, effect: null, knockdownChance: 0, forceDown: false, slam: false };
  }

  // 3) Guardia frontal
  if (t.guarding) {
    const from = hit.from || (att ? { x: att.x, z: att.z } : null);
    if (from) {
      const dx = from.x - t.x, dz = from.z - t.z, d = Math.hypot(dx, dz) || 1;
      if ((dx * t.face.x + dz * t.face.z) / d > 0.2) {
        hit = { ...hit, damage: hit.damage * (t.guardFactor ?? 0.3), knockback: (hit.knockback ?? cb.knockback) * 0.3, knockdownChance: 0, effect: null, lift: 0 };
        sim.emit({ kind: 'block', target: t.id, by: att?.id ?? null });
        // Escudo elástico: rechaza al que golpea cuerpo a cuerpo.
        if (t.guardRepel && att && att !== t && isPhysical(sim, tipo) && !hit.isCounter) {
          const rx = att.x - t.x, rz = att.z - t.z, rd = Math.hypot(rx, rz) || 1;
          att.vx = (rx / rd) * t.guardRepel; att.vz = (rz / rd) * t.guardRepel; att.vy = Math.max(att.vy, 3);
          att.status.stun = Math.max(att.status.stun, 0.3);
          if (att.action && !att.action.noCancel) cancelAction(sim, att);
        }
      }
    }
  }

  // 4) Daño (la carga de quien ataca lo potencia; la barrera de quien recibe lo absorbe primero)
  const resist = hit.trueDamage ? 0 : stat(sim, t, 'resist');
  let dmg = (hit.damage || 0) * (1 - resist);
  if (t.status.dr > 0 && !hit.trueDamage) dmg *= 1 - (t.drAmount || 0);
  dmg = hit.damage > 0 ? Math.max(1, Math.round(dmg)) : 0;
  if (t.status.steel > 0) dmg = 0;
  if (dmg > 0 && t.status.barrier > 0 && t.barrierHp > 0) {
    const absorbed = Math.min(t.barrierHp, dmg);
    t.barrierHp -= absorbed;
    dmg -= absorbed;
    if (t.barrierHp <= 0) t.status.barrier = 0;
    sim.emit({ kind: 'barrier', target: t.id, by: att?.id ?? null });
    // Barrera eléctrica: quien la golpea cuerpo a cuerpo recibe una descarga.
    if (t.barrierShock && att && att !== t && isPhysical(sim, tipo) && !hit.isCounter) {
      applyHit(sim, t, att, { damage: t.barrierShock, knockback: 4, dir: dirTo(t, att), stun: 0.35, tipo: 'area', isCounter: true, noEnergy: true });
    }
    if (dmg <= 0) { t.flash = 0.1; return true; }
  }
  t.hp = Math.max(0, t.hp - dmg);
  if (att && att !== t && dmg > 0) {
    if (hit.lifesteal) { att.hp = Math.min(att.maxHp, att.hp + (hit.lifesteal === 'all' ? dmg : dmg * hit.lifesteal)); sim.emit({ kind: 'heal', target: att.id }); }
    if (att.energy && !hit.noEnergy) gainEnergy(sim, att, sim.cfg.energy.perHit);
  }
  t.flash = 0.15;
  if (dmg > 0) {
    t.damageLog.push({ t: sim.time, dmg });
    runPassive(sim, t, 'onDamaged', dmg);
  }

  // 5) Empuje y estados
  const kb = (hit.knockback ?? cb.knockback) * (1 - resist * 0.5);
  if (hit.dir && kb > 0 && !(t.status.root > 0)) {
    t.vx = hit.dir.x * kb;
    t.vz = hit.dir.z * kb;
    if (hit.lift) t.vy = Math.max(t.vy, hit.lift);
    // Empujado contra una pared u objeto: daño extra al chocar (config.heavy.slam).
    if (hit.slam) { const sl = sim.cfg.heavy.slam; t.slam = { t: sl.window, by: att?.id ?? null, damage: hit.slam.damage ?? sl.damage, stun: hit.slam.stun ?? sl.stun }; }
  }
  if (!(t.status.steel > 0)) t.status.stun = Math.max(t.status.stun, hit.stun ?? cb.hitStun * (t.boss ? sim.cfg.boss.stunTaken : 1));

  const e = hit.effect || {};
  if (e.slow) setStatus(sim, t, 'slow', e.slow);
  if (e.root) { setStatus(sim, t, 'root', e.root); t.vx = t.vz = 0; }
  if (e.freeze) { setStatus(sim, t, 'freeze', e.freeze); t.vx = t.vz = 0; }
  if (e.burn) { setStatus(sim, t, 'burn', e.burn); t.burnBy = att?.id ?? null; }
  const kdChance = (hit.knockdownChance || 0) * (1 - resist);
  if (hit.forceDown && !(t.status.steel > 0)) knockDown(sim, t, (hit.downTime ?? sim.cfg.heavy.downTime) * (t.boss ? sim.cfg.boss.knockdownTaken * 2 : 1));
  else if (kdChance > 0 && Math.random() < kdChance) knockDown(sim, t);

  const interrupts = hit.interrupt;
  if (interrupts) { t.input.cancelHold(); if (t.guarding) t.guarding = false; }
  if (t.action && (t.status.freeze > 0 || t.status.down > 0 || interrupts) && !t.action.noCancel) cancelAction(sim, t);
  if (t.action && t.status.root > 0 && t.action.lockMove && !t.action.noCancel) cancelAction(sim, t);
  sim.emit({ kind: 'hit', target: t.id, by: att?.id ?? null, dmg });

  if (t.hp <= 0 && !runPassive(sim, t, 'onLethal', false)) ko(sim, t, att);
  return true;
}

function bossIncoming(bc, hit, baseKb) {
  const e = hit.effect ? { ...hit.effect } : null;
  if (e) for (const k of ['freeze', 'root']) if (e[k]) e[k] *= bc.freezeTaken;
  return {
    ...hit, effect: e,
    knockback: (hit.knockback ?? baseKb) * bc.knockbackTaken, lift: (hit.lift || 0) * bc.knockbackTaken,
    stun: hit.stun != null ? hit.stun * bc.stunTaken : undefined, knockdownChance: (hit.knockdownChance || 0) * bc.knockdownTaken,
  };
}

export function knockDown(sim, t, time = null) {
  t.status.down = Math.max(t.status.down, time ?? sim.cfg.combat.knockdownTime);
  sim.releaseBody?.(t);
  if (t.flight) endFlight(sim, t);
  sim.mode?.onKnockdown?.(sim, t);
  cancelAction(sim, t);
  sim.dropCarried(t);
}

export function cancelAction(sim, b) {
  if (b.action?.type === 'glide' || b.action?.type === 'bombRun') sim.endGlide(b);
  if (b.action?.onCancel) b.action.onCancel(sim, b);
  b.guarding = false;
  b.guardRepel = 0;
  b.guardReflect = false;
  b.action = null;
}

export function ko(sim, t, att) {
  t.ko = true;
  t.respawnT = sim.cfg.combat.respawnTime;
  t.deaths++;
  t.vx = t.vz = 0;
  cancelAction(sim, t);
  sim.dropCarried(t);
  sim.releaseBody?.(t);
  t.slam = null;
  t.status = freshStatus();
  t.damageLog = [];
  t.flight = null;
  if (t.energy) t.energy.v = 0;
  if (att && att !== t) att.kos++;
  sim.emit({ kind: 'ko', target: t.id, by: att?.id ?? null });
  sim.mode?.onKo?.(sim, t, att);
}

const TIMED = ['rage', 'stun', 'slow', 'root', 'down', 'invuln', 'dr', 'evade', 'counter', 'cue', 'dodge', 'freeze', 'burn', 'haste', 'barrier', 'autoEvade', 'invisible', 'steel', 'reflect'];

export function freshStatus() {
  const s = { smoke: 0 };
  for (const k of TIMED) s[k] = 0;
  return s;
}

// Aplica un estado alterado y avisa al teléfono del afectado (hielo, fuego, raíces, lento).
export function setStatus(sim, t, key, dur) {
  const before = t.status[key];
  t.status[key] = Math.max(t.status[key], dur);
  if (['freeze', 'burn', 'root', 'slow'].includes(key) && t.status[key] > before + 0.05) sim.emit({ kind: 'status', target: t.id, s: key, d: Math.round(t.status[key] * 10) / 10 });
  if ((key === 'freeze' || key === 'root') && t.flight && sim.cfg.status[key].endsFlight) endFlight(sim, t);
}

export function endFlight(sim, b) {
  if (!b.flight) return;
  b.flight = null;
  sim.emit({ kind: 'land', target: b.id });
}

export function gainEnergy(sim, b, n) {
  if (!b.energy) return;
  b.energy.v = Math.min(b.energy.max, b.energy.v + n);
  b.energy.idle = 0;
}

// Consume toda la carga y devuelve el multiplicador de daño (1 si no había).
export function useEnergy(sim, b) {
  if (!b.energy || b.energy.v < 1) return 1;
  const n = Math.floor(b.energy.v);
  b.energy.v = 0;
  sim.emit({ kind: 'energy', target: b.id, n });
  return 1 + n * sim.cfg.energy.damagePerStack;
}

function dirTo(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
  return { x: dx / d, z: dz / d };
}

function autoEvadeTeleport(sim, t, att) {
  // Reaparece de lado respecto al atacante, a ~3.5 m, sin atravesar paredes.
  const d = dirTo(att, t);
  const side = Math.random() < 0.5 ? 1 : -1;
  const dir = { x: d.x * 0.5 - d.z * side, z: d.z * 0.5 + d.x * side };
  const n = Math.hypot(dir.x, dir.z) || 1;
  sim.teleport(t, { x: dir.x / n, z: dir.z / n }, 3.5);
  t.status.invuln = Math.max(t.status.invuln, 0.3);
  sim.emit({ kind: 'autoEvade', target: t.id, by: att.id });
}

export function tickStatus(sim, b, dt) {
  const s = b.status;
  for (const k of TIMED) s[k] = Math.max(0, s[k] - dt);
  if (s.barrier <= 0) b.barrierHp = 0;
  // En llamas: daño por ticks (cuenta como de quien lo quemó).
  if (s.burn > 0) {
    b.burnTick = (b.burnTick ?? 0) + dt;
    const cfgB = sim.cfg.status.burn;
    if (b.burnTick >= cfgB.tick) {
      b.burnTick -= cfgB.tick;
      const att = b.burnBy != null ? sim.bodies.get(b.burnBy) : null;
      applyHit(sim, att, b, { damage: cfgB.damagePerTick, knockback: 0, stun: 0, tipo: 'area', noEnergy: true, trueDamage: true, unavoidable: true, dot: true });
    }
  } else b.burnTick = 0;
  if (b.energy) {
    b.energy.idle += dt;
    if (b.energy.idle > sim.cfg.energy.decayAfter) b.energy.v = Math.max(0, b.energy.v - sim.cfg.energy.decayPerSec * dt);
  }
  s.smoke = 0; // las nubes lo vuelven a aplicar cada tick
  const w = sim.cfg.combat.damageLogWindow;
  while (b.damageLog.length && sim.time - b.damageLog[0].t > w) b.damageLog.shift();
}

export function recentDamage(b) {
  return b.damageLog.reduce((a, x) => a + x.dmg, 0);
}

// Daño y empuje en área. Afecta jugadores y objetos que reaccionan a habilidades.
export function explode(sim, x, y, z, radius, damage, owner, opts = {}) {
  sim.emit({ kind: 'boom', by: owner?.id ?? null, x, z });
  sim.spawnArea({ shape: 'explosion', color: opts.color || '#ff9f1c', x, y, z, radius, linger: 0.35, owner: owner?.id ?? null });
  for (const t of sim.bodies.values()) {
    if (!isTargetable(t) || (opts.sparesOwner && t === owner)) continue;
    if (opts.onlyEnemies && owner && (t === owner || sameTeam(sim, owner, t))) continue;   // ataques del meca: no daña a las máquinas
    const dx = t.x - x, dz = t.z - z, dy = (t.y + t.ch.height / 2) - y;
    const d = Math.hypot(dx, dz, dy * 0.5);
    if (d > radius + t.ch.radius) continue;
    const fall = 1 - Math.min(1, d / (radius + t.ch.radius)) * 0.5;
    const n = Math.hypot(dx, dz) || 1;
    applyHit(sim, owner, t, {
      damage: damage * fall, dir: { x: dx / n, z: dz / n }, knockback: opts.knockback ?? 9, lift: 7,
      knockdownChance: opts.knockdownChance ?? 0.35, interrupt: true, tipo: 'area', heavy: true, from: { x, z },
      effect: opts.effect, categoria: opts.categoria ?? 'explosivo',
    });
  }
  for (const o of sim.objects.values()) {
    if (o.dead || !o.type.reactsToAbilities || o === opts.ignore) continue;
    const dx = o.x - x, dz = o.z - z;
    const d = Math.hypot(dx, dz);
    if (d > radius + Math.max(o.type.w, o.type.d) / 2) continue;
    const n = d || 1;
    sim.damageObject(o, damage, { x: (dx / n) * 14, z: (dz / n) * 14, y: 5 }, true);
  }
}
