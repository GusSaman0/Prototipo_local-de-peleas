// Daño, empujes, estados (ralentizar, inmovilizar, derribar), tipos de ataque, defensas, pasivas, explosiones y KO.
import { runPassive } from './passives/index.js';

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

  // 1) Esquivas (la voltereta ya hace al jugador no-objetivo en isTargetable)
  if (t.status.evade > 0 && isPhysical(sim, tipo)) {
    sim.emit({ kind: 'dodge', target: t.id, by: att?.id ?? null });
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

  // 4) Daño
  const resist = stat(sim, t, 'resist');
  let dmg = (hit.damage || 0) * (1 - resist);
  if (t.status.dr > 0) dmg *= 1 - (t.drAmount || 0);
  dmg = hit.damage > 0 ? Math.max(1, Math.round(dmg)) : 0;
  t.hp = Math.max(0, t.hp - dmg);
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
  }
  t.status.stun = Math.max(t.status.stun, hit.stun ?? cb.hitStun);

  const e = hit.effect || {};
  if (e.slow) t.status.slow = Math.max(t.status.slow, e.slow);
  if (e.root) { t.status.root = Math.max(t.status.root, e.root); t.vx = t.vz = 0; }
  const kdChance = (hit.knockdownChance || 0) * (1 - resist);
  if (kdChance > 0 && Math.random() < kdChance) knockDown(sim, t);

  const interrupts = hit.interrupt;
  if (interrupts) { t.input.cancelHold(); if (t.guarding) t.guarding = false; }
  if (t.action && (t.status.root > 0 || t.status.down > 0 || interrupts) && !t.action.noCancel) cancelAction(sim, t);
  sim.emit({ kind: 'hit', target: t.id, by: att?.id ?? null, dmg });

  if (t.hp <= 0) ko(sim, t, att);
  return true;
}

export function knockDown(sim, t) {
  t.status.down = sim.cfg.combat.knockdownTime;
  cancelAction(sim, t);
  sim.dropCarried(t);
}

export function cancelAction(sim, b) {
  if (b.action?.type === 'glide' || b.action?.type === 'bombRun') sim.endGlide(b);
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
  t.status = freshStatus();
  t.damageLog = [];
  if (att && att !== t) att.kos++;
  sim.emit({ kind: 'ko', target: t.id, by: att?.id ?? null });
}

export function freshStatus() {
  return { stun: 0, slow: 0, root: 0, down: 0, invuln: 0, smoke: 0, dr: 0, evade: 0, counter: 0, cue: 0, dodge: 0 };
}

export function tickStatus(sim, b, dt) {
  const s = b.status;
  for (const k of ['stun', 'slow', 'root', 'down', 'invuln', 'dr', 'evade', 'counter', 'cue', 'dodge']) s[k] = Math.max(0, s[k] - dt);
  s.smoke = 0; // las nubes lo vuelven a aplicar cada tick
  const w = sim.cfg.combat.damageLogWindow;
  while (b.damageLog.length && sim.time - b.damageLog[0].t > w) b.damageLog.shift();
}

export function recentDamage(b) {
  return b.damageLog.reduce((a, x) => a + x.dmg, 0);
}

// Daño y empuje en área. Afecta jugadores y objetos que reaccionan a habilidades.
export function explode(sim, x, y, z, radius, damage, owner, opts = {}) {
  sim.spawnArea({ shape: 'explosion', color: opts.color || '#ff9f1c', x, y, z, radius, linger: 0.35, owner: owner?.id ?? null });
  for (const t of sim.bodies.values()) {
    if (!isTargetable(t) || (opts.sparesOwner && t === owner)) continue;
    const dx = t.x - x, dz = t.z - z, dy = (t.y + t.ch.height / 2) - y;
    const d = Math.hypot(dx, dz, dy * 0.5);
    if (d > radius + t.ch.radius) continue;
    const fall = 1 - Math.min(1, d / (radius + t.ch.radius)) * 0.5;
    const n = Math.hypot(dx, dz) || 1;
    applyHit(sim, owner, t, {
      damage: damage * fall, dir: { x: dx / n, z: dz / n }, knockback: opts.knockback ?? 9, lift: 7,
      knockdownChance: opts.knockdownChance ?? 0.35, interrupt: true, tipo: 'area', heavy: true, from: { x, z },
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
