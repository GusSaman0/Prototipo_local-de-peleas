// Daño, empujes, estados (ralentizar, inmovilizar, derribar), explosiones y KO.

export function stat(sim, b, name) {
  const k = { damage: 'fuerza', speed: 'velocidad', resist: 'resistencia', jump: 'movilidad', airControl: 'movilidad', mobility: 'movilidad', reach: 'alcance', range: 'alcance', pushPower: 'fuerza' }[name];
  return sim.cfg.stats[name](b.ch.stats[k]);
}

export function isTargetable(b) {
  return !b.ko && !b.hidden && !(b.status.invuln > 0);
}

// hit: { damage, dir:{x,z}, knockback, lift, effect:{slow,root,smokeSlow}, knockdownChance, stun }
export function applyHit(sim, att, t, hit) {
  if (!isTargetable(t)) return false;
  const cb = sim.cfg.combat;
  const resist = stat(sim, t, 'resist');
  const dmg = Math.max(1, Math.round((hit.damage || 0) * (1 - resist)));
  t.hp = Math.max(0, t.hp - dmg);
  t.flash = 0.15;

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

  if (t.action && (t.status.root > 0 || t.status.down > 0 || hit.interrupt)) cancelAction(sim, t);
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
  if (b.action?.type === 'glide') sim.endGlide(b);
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
  if (att && att !== t) att.kos++;
  sim.emit({ kind: 'ko', target: t.id, by: att?.id ?? null });
}

export function freshStatus() {
  return { stun: 0, slow: 0, root: 0, down: 0, invuln: 0, smoke: 0 };
}

export function tickStatus(b, dt) {
  const s = b.status;
  for (const k of ['stun', 'slow', 'root', 'down', 'invuln']) s[k] = Math.max(0, s[k] - dt);
  s.smoke = 0; // las nubes lo vuelven a aplicar cada tick
}

// Daño y empuje en área. Afecta jugadores y objetos que reaccionan a habilidades.
export function explode(sim, x, y, z, radius, damage, owner, opts = {}) {
  sim.spawnArea({ shape: 'explosion', color: '#ff9f1c', x, y, z, radius, linger: 0.35, owner: owner?.id ?? null });
  for (const t of sim.bodies.values()) {
    if (!isTargetable(t)) continue;
    const dx = t.x - x, dz = t.z - z, dy = (t.y + t.ch.height / 2) - y;
    const d = Math.hypot(dx, dz, dy * 0.5);
    if (d > radius + t.ch.radius) continue;
    const fall = 1 - Math.min(1, d / (radius + t.ch.radius)) * 0.5;
    const n = Math.hypot(dx, dz) || 1;
    applyHit(sim, owner, t, {
      damage: damage * fall, dir: { x: dx / n, z: dz / n }, knockback: 9, lift: 7,
      knockdownChance: opts.knockdownChance ?? 0.35, interrupt: true,
    });
  }
  for (const o of sim.objects.values()) {
    if (o.dead || !o.type.reactsToAbilities || o === opts.ignore) continue;
    const dx = o.x - x, dz = o.z - z;
    const d = Math.hypot(dx, dz);
    if (d > radius + Math.max(o.type.w, o.type.d) / 2) continue;
    const n = d || 1;
    sim.damageObject(o, damage, { x: (dx / n) * 14, z: (dz / n) * 14, y: 5 });
  }
}
