// Simulación autoritativa en 3D (plano XZ + salto en Y). Orquesta entradas, habilidades,
// física, objetos, proyectiles y zonas. El teléfono solo manda entradas; todo se calcula aquí.
import { InputBuffer } from './InputBuffer.js';
import { ABILITIES } from './abilities/index.js';
import { projectile as projectileAbility } from './abilities/projectiles.js';
import { moveBody, separateBodies, groundAt, isSolid } from './physics.js';
import { applyHit, explode, freshStatus, isTargetable, stat, tickStatus, cancelAction } from './combat.js';
import { createObject, updateObjects, damageObject } from './objects.js';
import { interact, zipAction } from './interact.js';

export class Simulation {
  constructor({ characters, objectTypes, map, config, players, onEvent }) {
    this.chars = characters;
    this.types = objectTypes;
    this.map = map;
    this.cfg = config;
    this.onEvent = onEvent || (() => {});
    this.time = 0;
    this.uidSeq = 1;
    this.bodies = new Map();
    this.objects = new Map();
    this.projectiles = [];
    this.areas = [];
    this.timers = [];
    this.deferred = [];

    for (const p of map.objects) {
      const o = createObject(this, objectTypes.get(p.type), p.x, p.z, p);
      this.objects.set(o.uid, o);
    }
    players.forEach((p) => this.addBody(p));
  }

  nextUid() { return this.uidSeq++; }
  emit(e) { this.onEvent(e); }
  queue(fn) { this.deferred.push(fn); }

  // ---------- jugadores ----------

  addBody(player) {
    const ch = this.chars.get(player.characterId);
    if (!ch || this.bodies.has(player.id)) return;
    const s = this.freeSpawn();
    const b = {
      id: player.id, player, ch,
      x: s.x, y: 0, z: s.z, vx: 0, vy: 0, vz: 0,
      face: { x: s.x > 0 ? -1 : 1, z: 0 },
      onGround: true, groundY: 0, crouch: false, prep: false,
      hp: ch.stats.vida, maxHp: ch.stats.vida,
      action: null, cd: {}, status: freshStatus(),
      carry: null, gliding: false, hasGlider: ch.interact.includes('glider'),
      webLine: null, flash: 0,
      ko: false, respawnT: 0, kos: 0, deaths: 0, hidden: !player.connected,
      input: new InputBuffer(this.cfg.input, ch.moves),
      pushPower: 0,
    };
    b.pushPower = stat(this, b, 'pushPower');
    this.bodies.set(player.id, b);
  }

  removeBody(id) {
    const b = this.bodies.get(id);
    if (!b) return;
    this.dropCarried(b);
    if (b.gliding) this.endGlide(b);
    this.bodies.delete(id);
  }

  freeSpawn() {
    const spawns = this.map.spawns;
    let best = spawns[0], bestD = -1;
    for (const s of spawns) {
      let d = Infinity;
      for (const b of this.bodies.values()) if (!b.hidden) d = Math.min(d, Math.hypot(b.x - s.x, b.z - s.z));
      if (d > bestD) { bestD = d; best = s; }
    }
    return best;
  }

  respawn(b) {
    const s = this.freeSpawn();
    Object.assign(b, { x: s.x, y: 3, z: s.z, vx: 0, vy: 0, vz: 0, hp: b.maxHp, ko: false, action: null, flash: 0, webLine: null });
    b.status = freshStatus();
    b.status.invuln = 1.5;
    b.input.reset();
    this.emit({ kind: 'respawn', target: b.id });
  }

  // ---------- tick ----------

  step(dt, players) {
    this.time += dt;
    const now = performance.now() / 1000;

    for (const t of this.timers) t.t -= dt;
    for (const t of this.timers.filter((x) => x.t <= 0)) t.fn();
    this.timers = this.timers.filter((x) => x.t > 0);

    for (const b of this.bodies.values()) {
      const p = players.get(b.id);
      if (!p) { this.removeBody(b.id); continue; }
      this.updateBody(b, p, dt, now);
    }
    separateBodies(this);
    updateObjects(this, dt);
    this.updateProjectiles(dt);
    this.updateAreas(dt);
    while (this.deferred.length) this.deferred.shift()();
  }

  updateBody(b, p, dt, now) {
    b.flash = Math.max(0, b.flash - dt);
    if (b.webLine && (b.webLine.t -= dt) <= 0) b.webLine = null;
    for (const k in b.cd) b.cd[k] = Math.max(0, b.cd[k] - dt);

    // Desconectado: se oculta y conserva su estado hasta que vuelva.
    const wasHidden = b.hidden;
    b.hidden = !p.connected;
    if (b.hidden) {
      if (!wasHidden) { this.dropCarried(b); cancelAction(this, b); }
      p.drainEvents();
      return;
    }

    if (b.ko) {
      p.drainEvents();
      if ((b.respawnT -= dt) <= 0) this.respawn(b);
      return;
    }

    tickStatus(b, dt);
    const s = b.status;
    const disabled = s.down > 0 || s.root > 0;
    const canAct = !disabled && s.stun <= 0;

    // Entradas -> comandos
    const { cmds, crouch, prep } = b.input.update(now, p.drainEvents(), p.held);
    b.crouch = crouch && b.onGround && canAct && !b.action;
    b.prep = prep && b.onGround;
    if (canAct) for (const c of cmds) this.execute(b, c);

    // Acción en curso (habilidad)
    if (b.action) {
      const a = b.action;
      const impl = a.type === 'zip' ? zipAction : ABILITIES[a.ability];
      if (disabled || !impl || impl.update(this, b, a, dt, a.params || {})) {
        if (b.action === a) b.action = null;
      }
    }

    // Movimiento con el joystick (x = derecha, z = hacia la cámara; arriba en el joystick = alejarse)
    const lock = b.action?.lockMove;
    const { mx, my } = p.input;
    const mag = Math.hypot(mx, my);
    if (!lock) {
      let speed = stat(this, b, 'speed');
      if (s.slow > 0) speed *= this.cfg.combat.slowFactor;
      if (s.smoke > 0) speed *= 1 - s.smoke;
      if (b.crouch || b.prep) speed = 0;
      if (b.action?.moveFactor !== undefined) speed *= b.action.moveFactor;
      const carried = b.carry && this.objects.get(b.carry);
      if (carried?.carryMode === 'carry') speed *= this.cfg.interact.carrySpeedFactor;
      if (carried?.carryMode === 'drag') speed *= this.cfg.interact.dragSpeedFactor;
      if (!canAct) speed = 0;

      const tx = mx * speed, tz = -my * speed;
      const accel = (b.onGround ? this.cfg.physics.groundAccel : this.cfg.physics.airAccel * stat(this, b, 'airControl')) * dt;
      if (canAct || b.onGround) {
        b.vx += clamp(tx - b.vx, accel);
        b.vz += clamp(tz - b.vz, accel);
      }
      if (canAct && mag > 0.2 && !b.action) b.face = { x: mx / mag, z: -my / mag };
    }

    moveBody(this, b, dt);
  }

  execute(b, cmd) {
    const busy = b.action && b.action.type !== 'glide';
    if (cmd.type === 'jump') {
      if (busy || !b.onGround || b.gliding) return;
      const carried = b.carry && this.objects.get(b.carry);
      b.vy = stat(this, b, 'jump') * (carried && carried.type.size !== 'small' ? 0.6 : 1);
      b.onGround = false;
      return;
    }
    if (cmd.type === 'interact') {
      if (!busy) interact(this, b);
      return;
    }
    const move = b.ch.moves[cmd.key];
    if (!move) return;
    if (cmd.key === 'B' && b.carry) { this.throwCarried(b); return; }
    const isSequence = cmd.key.includes(',');
    if (b.action && !isSequence) return;
    if (b.cd[cmd.key] > 0) return;
    if (b.carry && move.ability !== 'glider') this.dropCarried(b);
    if (b.action) cancelAction(this, b);

    const impl = ABILITIES[move.ability];
    if (!impl.start(this, b, move.params, move)) return;
    if (b.action) { b.action.ability = move.ability; b.action.params = move.params; }
    const cd = move.params.cooldown ?? (impl.defaultCooldown ? impl.defaultCooldown(this) : this.cfg.combat.defaultCooldown);
    b.cd[cmd.key] = cd;
    this.emit({ kind: 'move', target: b.id, key: cmd.key, name: move.name });
  }

  // ---------- cargar / lanzar ----------

  dropCarried(b, gentle = false) {
    if (!b?.carry) return;
    const o = this.objects.get(b.carry);
    b.carry = null;
    if (!o) return;
    o.carriedBy = null;
    o.vx = b.face.x * (gentle ? 1 : 2);
    o.vz = b.face.z * (gentle ? 1 : 2);
    o.vy = 0;
  }

  throwCarried(b) {
    const o = this.objects.get(b.carry);
    if (!o) { b.carry = null; return; }
    const heavy = o.type.size !== 'small';
    const speed = this.cfg.interact.throwSpeed * (heavy ? 0.65 : 1);
    this.dropCarried(b);
    o.vx = b.face.x * speed;
    o.vz = b.face.z * speed;
    o.vy = heavy ? 4 : 3;
    o.y = Math.max(o.y, b.y + 0.6);
    o.thrownBy = b.id;
    o.thrownDamage = (o.type.throwDamage || 6) + stat(this, b, 'damage') * 0.3;
  }

  endGlide(b) {
    if (!b.gliding) return;
    b.gliding = false;
    const type = this.types.get('planeador');
    if (type) {
      const o = createObject(this, type, b.x - b.face.x * 0.8, b.z - b.face.z * 0.8, { owner: b.id });
      o.y = b.y;
      this.objects.set(o.uid, o);
    } else {
      b.hasGlider = true;
    }
  }

  damageObject(o, dmg, impulse) { damageObject(this, o, dmg, impulse); }

  // ---------- proyectiles ----------

  spawnProjectile(p) {
    p.uid = this.nextUid();
    this.projectiles.push(p);
  }

  updateProjectiles(dt) {
    const keep = [];
    for (const p of this.projectiles) {
      if (p.arc) p.vy -= projectileAbility.gravity * dt;
      const sx = p.vx * dt, sz = p.vz * dt;
      p.x += sx; p.y += p.vy * dt; p.z += sz;
      p.traveled += Math.hypot(sx, sz);
      let done = false;

      for (const t of this.bodies.values()) {
        if (t.id === p.owner || !isTargetable(t)) continue;
        if (Math.hypot(t.x - p.x, t.z - p.z) > t.ch.radius + 0.25 || p.y < t.y - 0.1 || p.y > t.y + t.ch.height + 0.1) continue;
        this.impact(p, t);
        done = true;
        break;
      }
      if (!done) {
        for (const o of this.objects.values()) {
          if (!isSolid(o) || !o.type.cover) continue;
          if (Math.abs(p.x - o.x) > o.type.w / 2 || Math.abs(p.z - o.z) > o.type.d / 2 || p.y > o.y + o.type.h || p.y < o.y) continue;
          this.impact(p, null, o);
          done = true;
          break;
        }
      }
      const g = groundAt(this, p.x, p.z, 0, p.y);
      if (!done && p.y <= g) { this.impact(p, null); done = true; }
      if (!done && p.traveled > p.maxDist) { if (p.explodeRadius) this.impact(p, null); done = true; }
      if (!done && (Math.abs(p.x) > this.map.width / 2 || Math.abs(p.z) > this.map.depth / 2)) done = true;
      if (!done) keep.push(p);
    }
    this.projectiles = keep;
  }

  impact(p, target, obj = null) {
    const owner = this.bodies.get(p.owner);
    if (p.explodeRadius) {
      explode(this, p.x, Math.max(p.y, 0.3), p.z, p.explodeRadius, p.damage, owner);
      return;
    }
    if (target) {
      const n = Math.hypot(p.vx, p.vz) || 1;
      applyHit(this, owner, target, { damage: p.damage, dir: { x: p.vx / n, z: p.vz / n }, knockback: 1.5, effect: p.effect, stun: 0.1 });
    } else if (obj) {
      this.damageObject(obj, p.damage, { x: p.vx * 0.2, z: p.vz * 0.2, y: 0 });
    }
  }

  // ---------- zonas (humo, red, minas, explosiones visuales) ----------

  spawnArea(a) {
    this.areas.push({ uid: this.nextUid(), t: 0, linger: 0, ...a });
  }

  updateAreas(dt) {
    const keep = [];
    for (const a of this.areas) {
      a.t += dt;
      if (a.shape === 'mine') {
        if (a.attachTo) {
          const o = this.objects.get(a.attachTo);
          if (o && !o.dead) { a.x = o.x; a.y = o.y + o.type.h; a.z = o.z; } else { a.attachTo = null; a.y = 0; }
        }
        if (a.t >= a.fuse) {
          const owner = this.bodies.get(a.owner);
          if (a.attachTo) {
            const o = this.objects.get(a.attachTo);
            if (o) this.damageObject(o, 999, null); // la bomba revienta el objeto (el barril explota también)
          }
          explode(this, a.x, a.y + 0.3, a.z, a.radius, a.damage, owner, { knockdownChance: 0.5 });
          continue;
        }
        keep.push(a);
        continue;
      }
      if (a.effect?.smokeSlow) {
        for (const b of this.bodies.values()) {
          if (b.id === a.owner || b.ko || b.hidden) continue;
          if (Math.hypot(b.x - a.x, b.z - a.z) <= a.radius) b.status.smoke = Math.max(b.status.smoke, a.effect.smokeSlow);
        }
      }
      if (a.t < a.linger) keep.push(a);
    }
    this.areas = keep;
  }

  // ---------- red ----------

  snapshot() {
    const p = [];
    for (const b of this.bodies.values()) {
      const s = b.status;
      let fx = 0;
      if (s.slow > 0) fx |= 1;
      if (s.root > 0) fx |= 2;
      if (s.down > 0) fx |= 4;
      if (s.invuln > 0) fx |= 8;
      if (b.crouch) fx |= 16;
      if (b.prep) fx |= 32;
      if (b.gliding) fx |= 64;
      if (b.flash > 0) fx |= 128;
      if (b.hidden) fx |= 256;
      if (s.smoke > 0) fx |= 512;
      if (s.stun > 0) fx |= 1024;
      const e = {
        id: b.id, c: b.ch.id, x: r(b.x), y: r(b.y), z: r(b.z), a: r(Math.atan2(b.face.z, b.face.x)), gy: r(b.groundY),
        hp: Math.ceil(b.hp), mhp: b.maxHp, st: b.ko ? 'ko' : b.action?.type || (b.onGround ? 'idle' : 'air'),
        at: b.action ? r(b.action.t) : 0, fx, k: b.kos, d: b.deaths,
      };
      if (b.webLine) e.ln = [r(b.webLine.x), r(b.webLine.y), r(b.webLine.z)];
      p.push(e);
    }
    const o = [];
    for (const x of this.objects.values()) {
      if (x.dead && x.type.spawnOnly) continue;
      o.push({ u: x.uid, t: x.type.id, x: r(x.x), y: r(x.y), z: r(x.z), s: (x.dead ? 1 : 0) | (x.open ? 2 : 0) | (x.carriedBy ? 4 : 0), h: x.type.hp ? Math.max(0, Math.round((x.hp / x.type.hp) * 100)) : 100 });
    }
    const j = this.projectiles.map((q) => ({ u: q.uid, s: q.shape, c: q.color, x: r(q.x), y: r(q.y), z: r(q.z) }));
    const ar = this.areas.map((a) => ({
      u: a.uid, s: a.shape, c: a.color, x: r(a.x), y: r(a.y || 0), z: r(a.z), r: a.radius,
      f: a.shape === 'mine' ? r(a.t / a.fuse) : r(a.linger ? a.t / a.linger : 0),
    }));
    return { st: Math.round(this.time * 1000), p, o, j, ar };
  }

  // Datos estáticos para que la pantalla arme la escena.
  describe() {
    return {
      map: { id: this.map.id, name: this.map.name, width: this.map.width, depth: this.map.depth },
      objectTypes: [...this.types.values()],
    };
  }
}

function clamp(v, m) { return Math.max(-m, Math.min(m, v)); }
function r(v) { return Math.round(v * 1000) / 1000; }
