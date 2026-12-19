// Pasivas sencillas (aprobadas en la Fase 3).

// Duende Verde: con poca vida, más rápido y más fuerte.
export const unstableSerum = {
  active(b, p) { return b.hp / b.maxHp < (p?.threshold ?? 0.35); },
  speedMul(sim, b, v, p) { return this.active(b, p) ? 1 + (p?.bonus ?? 0.2) : 1; },
  modifyOutgoing(sim, b, hit, p) { return this.active(b, p) ? { ...hit, damage: (hit.damage || 0) * (1 + (p?.bonus ?? 0.2)) } : hit; },
  onTick(sim, b, dt, p) { b.passive.ready = this.active(b, p); },
};

// Capitán América: ignora un derribo cada X segundos.
export const unbreakable = {
  init(sim, b) { b.passive.cd = 0; },
  onTick(sim, b, dt) { b.passive.cd = Math.max(0, b.passive.cd - dt); b.passive.ready = b.passive.cd <= 0; },
  modifyIncoming(sim, b, hit, p) {
    if (!(hit.knockdownChance > 0) || b.passive.cd > 0) return hit;
    b.passive.cd = p?.cooldown ?? 12;
    sim.emit({ kind: 'passive', target: b.id, name: 'Inquebrantable' });
    return { ...hit, knockdownChance: 0 };
  },
};

// Red Skull: regenera si pasa un tiempo sin recibir daño.
export const hydraRecovery = {
  init(sim, b) { b.passive.lastHit = -99; },
  onDamaged(sim, b) { b.passive.lastHit = sim.time; },
  onTick(sim, b, dt, p) {
    const cap = b.maxHp * (p?.cap ?? 0.6);
    const on = sim.time - b.passive.lastHit > (p?.delay ?? 4) && b.hp < cap;
    b.passive.ready = on;
    if (on) b.hp = Math.min(cap, b.hp + (p?.perSecond ?? 2) * dt);
  },
};

// Mr. Fantástico: menos empuje y sin aturdimiento por golpes simples.
export const elasticBody = {
  modifyIncoming(sim, b, hit, p) {
    const out = { ...hit, knockback: (hit.knockback ?? sim.cfg.combat.knockback) * (1 - (p?.knockbackReduction ?? 0.4)) };
    if (hit.basic) out.stun = 0;
    return out;
  },
};

// Black Panther: tras X s sin atacar ni recibir daño, su siguiente golpe hace más daño.
export const stalker = {
  init(sim, b) { b.passive.idle = 0; },
  onTick(sim, b, dt, p) {
    b.passive.idle += dt;
    b.passive.ready = b.passive.idle >= (p?.delay ?? 3);
  },
  onAttack(sim, b) { if (!b.passive.ready) b.passive.idle = 0; },
  onDamaged(sim, b) { b.passive.idle = 0; },
  modifyOutgoing(sim, b, hit, p) {
    if (!b.passive.ready) { b.passive.idle = 0; return hit; }
    b.passive.idle = 0;
    b.passive.ready = false;
    sim.emit({ kind: 'passive', target: b.id, name: 'Acecho' });
    return { ...hit, damage: (hit.damage || 0) * (1 + (p?.bonus ?? 0.5)) };
  },
};

// Electro: acumula carga al golpear (sistema genérico "carga"). Con la carga llena, sus golpes simples aturden.
export const electricCharge = {
  onTick(sim, b) { b.passive.ready = !!b.energy && b.energy.v >= b.energy.max; },
  modifyOutgoing(sim, b, hit, p) {
    if (!b.passive.ready || !hit.basic) return hit;
    return { ...hit, stun: Math.max(hit.stun ?? 0, p?.stun ?? 0.5) };
  },
};

// Wolverine: "dos vidas". Una vez por vida, un golpe mortal lo deja con parte de la vida (factor curativo).
export const secondLife = {
  init(sim, b) { b.passive.usedAt = -1; },
  onTick(sim, b) { b.passive.ready = b.passive.usedAt !== b.deaths; },
  onLethal(sim, b, v, p) {
    if (b.passive.usedAt === b.deaths) return false;
    b.passive.usedAt = b.deaths;
    b.hp = Math.round(b.maxHp * (p?.hp ?? 0.5));
    b.status.invuln = Math.max(b.status.invuln, p?.invuln ?? 1.2);
    sim.emit({ kind: 'passive', target: b.id, name: 'Segunda vida' });
    return true;
  },
};
