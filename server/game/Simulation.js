// Simulación autoritativa en 3D (plano XZ + salto en Y). Orquesta entradas, habilidades, pasivas,
// física, objetos, proyectiles y zonas. El teléfono solo manda entradas; todo se calcula aquí.
import { InputBuffer, isSequenceKey } from './InputBuffer.js';
import { ABILITIES, MOVEMENT_ABILITIES } from './abilities/index.js';
import { createMode } from './modes.js';
import { isEnemy } from './teams.js';
import { projectile as projectileAbility } from './abilities/projectiles.js';
import { inPattern } from './abilities/areas.js';
import { moveBody, separateBodies, groundAt, isSolid, circleBoxPush, distToBox } from './physics.js';
import { applyHit, explode, freshStatus, isTargetable, stat, tickStatus, cancelAction, recentDamage, endFlight, useEnergy, setStatus } from './combat.js';
import { tryDodge, dodgeAction } from './dodge.js';
import { createObject, updateObjects, damageObject, updatePlates } from './objects.js';
import { interact, zipAction, vaultAction } from './interact.js';
import { runPassive, initPassive } from './passives/index.js';

const SPECIAL_ACTIONS = { zip: zipAction, vault: vaultAction, dodge: dodgeAction };

// Jugador "títere": conserva los datos del original pero toma las entradas de otro (src) o ninguna.
const NO_HELD = Object.freeze({ A: false, B: false, X: false, Y: false });
function puppetPlayer(base, src) {
  const o = Object.create(base);
  Object.defineProperty(o, 'held', { get: () => (src ? src.held : NO_HELD), set() {} });
  Object.defineProperty(o, 'input', { get: () => (src ? src.input : { mx: 0, my: 0 }), set() {} });
  o.drainEvents = () => (src ? src.drainEvents() : []);
  o.setInput = () => {};
  return o;
}

export class Simulation {
  constructor({ characters, objectTypes, map, config, players, onEvent, mode = 'arena', teams = null }) {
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
    this.modeId = mode;
    this.teams = teams;           // [{ id, name, color }] en modos por equipos
    this.over = false;
    this.mode = teams ? createMode(mode, this) : null;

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
      onGround: true, groundY: 0, charging: 0, dodgeCd: 0,
      hp: ch.stats.vida, maxHp: ch.stats.vida, team: this.teams ? player.team || null : null,
      moves: ch.moves, identity: null, flight: null, flag: null, barrierHp: 0,
      energy: ch.carga ? { v: 0, max: ch.carga.max ?? this.cfg.energy.max, idle: 0 } : null,
      action: null, cd: {}, status: freshStatus(), damageLog: [],
      carry: null, gliding: false, guarding: false,
      hasGlider: ch.interact.includes('glider'),
      hasShield: ch.interact.includes('plate') || Object.values(ch.moves).some((m) => m.params.requiresShield),
      webLine: null, flash: 0,
      ko: false, respawnT: 0, kos: 0, deaths: 0, hidden: !player.connected,
      input: new InputBuffer(this.cfg.input, ch.moves, ch.controles),
      chain: 0, chainT: -9, airJumps: 0, walking: false,
      pushPower: 0,
    };
    b.pushPower = stat(this, b, 'pushPower');
    b.escapeKey = Object.values(ch.moves).find((m) => m.ability === 'escape')?.key || null;
    const wc = this.cfg.weight;
    b.weightClass = wc.classes[ch.peso || wc.guess(ch.stats)] ?? 2;
    b.liftClass = wc.classes[ch.levanta || wc.defaultLift] ?? 2;
    this.mode?.assign?.(b);
    if (b.team) { const s = this.teamSpawn(b.team); if (s) { b.x = s.x; b.z = s.z; b.face = { x: s.x > 0 ? -1 : 1, z: 0 }; } }
    initPassive(this, b);
    this.bodies.set(player.id, b);
  }

  removeBody(id) {
    const b = this.bodies.get(id);
    if (!b) return;
    this.mode?.dropFrom?.(b);
    this.dropCarried(b);
    this.releaseBody(b);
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

  // En modos por equipos se aparece en el lado del equipo (base de su bandera o mitad del mapa).
  teamSpawn(team) {
    if (this.modeId === 'misiones') return null;   // héroes en los puntos del mapa; las máquinas las coloca el modo
    const i = this.teams?.findIndex((t) => t.id === team) ?? -1;
    if (i < 0) return null;
    const flag = this.mode?.flagOf?.(team);
    const w = this.map.width / 2;
    const base = flag ? flag.home : [{ x: -w + 4, z: 0 }, { x: w - 4, z: 0 }, { x: 0, z: -this.map.depth / 2 + 3 }, { x: 0, z: this.map.depth / 2 - 3 }][i];
    return { x: base.x + (Math.random() - 0.5) * 3, z: base.z + (Math.random() - 0.5) * 4 };
  }

  respawn(b) {
    const s = (b.team && this.teamSpawn(b.team)) || this.freeSpawn();
    Object.assign(b, { x: s.x, y: 3, z: s.z, vx: 0, vy: 0, vz: 0, hp: b.maxHp, ko: false, action: null, flash: 0, webLine: null, guarding: false });
    b.status = freshStatus();
    b.status.invuln = 1.5;
    b.flight = null; b.flag = null; b.coverUsed = false; b.slam = null; b.heldBy = null; b.carryBody = null;
    if (b.identity) { b.identity = null; b.moves = b.ch.moves; b.input.setMoves(b.moves); }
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
      let p = b.player.npc ? b.player : players.get(b.id);
      if (!p) { this.removeBody(b.id); continue; }
      // Venom controlando a otro: el controlado usa las entradas del teléfono de Venom y Venom no recibe ninguna.
      let puppet = null;
      if (b.controlledBy != null) {
        const c = this.bodies.get(b.controlledBy);
        const cp = c && (c.player.npc ? c.player : players.get(c.id));
        if (cp) { p.drainEvents(); puppet = puppetPlayer(p, cp); }
      } else if (b.possessing != null) puppet = puppetPlayer(p, null);
      if (puppet) { const real = b.player; b.player = puppet; try { this.updateBody(b, puppet, dt, now); } finally { b.player = real; } }
      else this.updateBody(b, p, dt, now);
    }
    separateBodies(this);
    updateObjects(this, dt);
    updatePlates(this);
    this.updateProjectiles(dt);
    this.updateAreas(dt);
    this.mode?.step?.(dt);
    for (const b of this.bodies.values()) if (!b.ko && !b.hidden) runPassive(this, b, 'onTick', dt);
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
      if (!wasHidden) { this.dropCarried(b); this.releaseBody(b); cancelAction(this, b); b.input.reset(); }
      p.drainEvents();
      return;
    }

    if (b.ko) {
      p.drainEvents();
      if (!b.out && (b.respawnT -= dt) <= 0) this.respawn(b);
      return;
    }

    tickStatus(this, b, dt);
    // Wolverine: mantener Y estando atrapado o inmovilizado lo suelta.
    if (b.escapeKey && (b.heldBy != null || b.status.root > 0)) {
      b.escapeT = p.held.Y ? (b.escapeT || 0) + dt : 0;
      if (b.escapeT >= this.cfg.input.holdThreshold && !(b.cd[b.escapeKey] > 0)) { b.escapeT = 0; this.breakFree(b); }
    } else b.escapeT = 0;
    // Levantado por otro (Juggernaut): va sobre sus brazos y no actúa.
    if (b.heldBy != null) {
      const c = this.bodies.get(b.heldBy);
      const still = c && !c.ko && !c.hidden && (c.carryBody?.id === b.id || c.action?.target === b.id);
      if (!still) b.heldBy = null;
      else {
        b.x = c.x + c.face.x * 0.15; b.z = c.z + c.face.z * 0.15; b.y = c.y + c.ch.height * 0.8;
        b.vx = b.vy = b.vz = 0; b.onGround = false; b.charging = 0;
        p.drainEvents(); b.input.reset();
        return;
      }
    }
    const s = b.status;
    const sc = this.cfg.status;
    const disabled = s.down > 0 || s.freeze > 0 || (s.root > 0 && sc.root.blocksAct);
    const canAct = !disabled && s.stun <= 0;
    const rooted = s.root > 0 || s.freeze > 0;

    // Vuelo temporal: mantiene la altura; termina por tiempo, congelado/inmovilizado o al portar bandera.
    if (b.flight) {
      const f = b.flight;
      f.t += dt;
      // whileHeld (Strange A›mantener A): vuela mientras mantenga el botón; al soltarlo baja.
      if ((f.whileHeld && f.t > 0.25 && !p.held[f.whileHeld]) || f.t >= f.dur || (s.freeze > 0 && sc.freeze.endsFlight) || (s.root > 0 && sc.root.endsFlight) || s.down > 0 || b.flag) endFlight(this, b);
      else b.vy = (b.groundY + f.height - b.y) * this.cfg.flight.riseSpeed;
    }

    // Entradas -> comandos
    b.dodgeCd = Math.max(0, b.dodgeCd - dt);
    const { cmds, charging } = b.input.update(now, p.drainEvents(), p.held, p.input);
    b.walking = b.input.walking && canAct && !b.action;   // controles 2: Y mantenido + palanca = caminar
    b.charging = canAct ? charging : 0;
    if (canAct) for (const c of cmds) this.execute(b, c);

    // Acción en curso (habilidad)
    if (b.action) {
      const a = b.action;
      const impl = SPECIAL_ACTIONS[a.type] || ABILITIES[a.ability];
      if (disabled || !impl || impl.update(this, b, a, dt, a.params || {})) {
        if (b.action === a && a.type === 'dodge' && b.queued) {
          const q = b.queued; b.queued = null; b.action = null;
          if (this.time - q.t < 0.4 && !disabled) this.execute(b, q.cmd);
        }
        if (b.action === a) { b.action = null; if (a.type === 'guard' || a.type === 'elastic') { b.guarding = false; b.guardReflect = false; b.guardRepel = 0; } }
      }
    }
    // Venom: si su acción de control terminó por cualquier vía (derribado, congelado…), el rival recupera el control.
    if (b.possessing != null && b.action?.type !== 'possess') {
      const t = this.bodies.get(b.possessing); b.possessing = null;
      if (t && t.controlledBy === b.id) { t.controlledBy = null; t.input.reset(); this.emit({ kind: 'possessEnd', target: t.id, by: b.id }); }
    }
    if (b.controlledBy != null && this.bodies.get(b.controlledBy)?.possessing !== b.id) b.controlledBy = null;

    // Movimiento con el joystick (x = derecha, z = hacia la cámara; arriba en el joystick = alejarse)
    const lock = b.action?.lockMove;
    const { mx, my } = p.input;
    const mag = Math.hypot(mx, my);
    if (!lock) {
      let speed = stat(this, b, 'speed') * runPassive(this, b, 'speedMul', 1);
      if (s.slow > 0) speed *= this.cfg.combat.slowFactor;
      if (s.haste > 0) speed *= b.hasteMul || 1.5;
      if (b.flight) speed *= b.flight.speedMul;
      if (b.flag) speed *= b.weightClass >= 3 ? this.cfg.ctf.heavyCarrierSpeed : this.cfg.ctf.carrierSpeed;
      if (s.smoke > 0) speed *= 1 - s.smoke;
      if (b.charging > 0) speed *= 0.4;
      if (b.walking) speed *= this.cfg.v2.walkFactor;
      if (b.action?.moveFactor !== undefined) speed *= b.action.moveFactor;
      const carried = b.carry && this.objects.get(b.carry);
      if (carried?.carryMode === 'carry') speed *= b.ch.interactParams.carrySpeed ?? this.cfg.interact.carrySpeedFactor;
      if (b.carryBody) speed *= this.cfg.heavy.carryBody.moveFactor;
      if (carried?.carryMode === 'drag') speed *= this.cfg.interact.dragSpeedFactor;
      if (!canAct || rooted) speed = 0;

      const tx = mx * speed, tz = -my * speed;
      const accel = (b.onGround || b.flight ? this.cfg.physics.groundAccel : this.cfg.physics.airAccel * stat(this, b, 'airControl')) * dt;
      if (canAct || b.onGround || b.flight) {
        b.vx += clamp(tx - b.vx, accel);
        b.vz += clamp(tz - b.vz, accel);
      }
      // Controles 2: al soltar la palanca en el suelo se detiene en seco (la animación de correr no sigue).
      if (b.ch.controles === 2 && mag < 0.2 && b.onGround && !b.action && canAct && !b.slam) { b.vx = 0; b.vz = 0; }
      b.stickOn = canAct && mag > 0.2 && speed > 0;
      if (canAct && mag > 0.2 && (!b.action || !b.action.keepFace && b.action.type !== 'punch')) b.face = { x: mx / mag, z: -my / mag };
    } else b.stickOn = mag > 0.2 && b.action?.type === 'wall';

    if (b.carryBody) {
      b.carryBody.t += dt;
      if (b.carryBody.t >= this.cfg.heavy.carryBody.maxTime) this.releaseBody(b);
    }
    const speedBefore = Math.hypot(b.vx, b.vz);
    moveBody(this, b, dt);
    if (b.ch.espera) this.updateRest(b, dt, canAct && !rooted, p);
    // Choque contra obstáculo después de un empujón fuerte (slam).
    if (b.slam) {
      b.slam.t -= dt;
      if (b.bump && speedBefore >= this.cfg.heavy.slam.minSpeed) {
        const sl = b.slam; b.slam = null;
        applyHit(this, sl.by != null ? this.bodies.get(sl.by) : null, b, { damage: sl.damage, knockback: 0, stun: sl.stun, tipo: 'golpe', heavy: true, interrupt: true, unavoidable: true });
        this.emit({ kind: 'slam', target: b.id, by: sl.by, x: b.x, z: b.z });
      } else if (b.slam.t <= 0) b.slam = null;
    }
  }

  // ---------- levantar jugadores ----------

  // Suelta a quien b carga (por X, tiempo, derribo o KO). El soltado queda un instante invulnerable.
  // Pose de espera (Wolverine): quieto un rato, si hay un objeto bajo al lado se sienta en él (de espaldas al objeto);
  // si no y hay una pared al lado, se recarga en ella. Cualquier acción o movimiento lo levanta.
  updateRest(b, dt, canAct, p) {
    const e = b.ch.espera;
    const busy = !canAct || !b.onGround || b.action || b.stickOn || b.carry || b.carryBody || b.charging > 0 || b.guarding
      || p.held.A || p.held.B || p.held.X || p.held.Y || Math.hypot(b.vx, b.vz) > 0.2;
    if (busy) { b.restT = 0; b.rest = null; return; }
    b.restT = (b.restT || 0) + dt;
    if (b.rest || b.restT < e.tras) return;
    const [lo, hi] = e.asiento;
    let seat = null, wall = null;
    for (const o of this.objects.values()) {
      if (o.dead || o.carriedBy || o.type.plate || o.type.gate || o.type.heal) continue;
      const d = distToBox(b.x, b.z, o) - b.ch.radius;
      if (d > 1.2) continue;
      if (o.type.h >= lo && o.type.h <= hi && Math.abs(o.y - b.groundY) < 0.1) { if (!seat || d < seat.d) seat = { o, d }; }
      else if (o.type.h >= 1.5 && !o.type.movable && isSolid(o) && d <= e.pared && (!wall || d < wall.d)) wall = { o, d };
    }
    const awayFrom = (o) => {   // dirección desde el borde más cercano del objeto hacia el personaje
      const t = o.type, cx = Math.max(o.x - t.w / 2, Math.min(o.x + t.w / 2, b.x)), cz = Math.max(o.z - t.d / 2, Math.min(o.z + t.d / 2, b.z));
      let nx = b.x - cx, nz = b.z - cz, l = Math.hypot(nx, nz);
      if (l < 1e-3) { nx = b.x - o.x; nz = b.z - o.z; l = Math.hypot(nx, nz) || 1; }
      return { x: nx / l, z: nz / l, cx, cz };
    };
    if (seat) {
      const n = awayFrom(seat.o);
      b.face = { x: n.x, z: n.z };
      // De espaldas al objeto: la animación sube y deja la cadera ~0.9 m atrás, sobre el borde del objeto.
      const gap = Math.max(b.ch.radius + 0.02, 0.6);
      b.x = n.cx + n.x * gap; b.z = n.cz + n.z * gap;
      b.rest = { k: 2, h: seat.o.type.h };
    } else if (wall) {
      const n = awayFrom(wall.o);
      b.face = { x: n.x, z: n.z };
      b.rest = { k: 1 };
    } else b.rest = { k: 0 };
  }

  // Se suelta de quien lo tiene agarrado (o de la atadura) y hace su animación de zafarse.
  breakFree(b) {
    const c = b.heldBy != null && this.bodies.get(b.heldBy);
    if (c) {
      if (c.carryBody?.id === b.id) this.releaseBody(c);
      if (c.action?.target === b.id) { cancelAction(this, c); c.status.stun = Math.max(c.status.stun, 0.4); }
    }
    b.heldBy = null;
    b.status.root = 0; b.status.stun = 0;
    b.vy = 3; b.onGround = false;
    b.escaping = true;
    b.input.reset();
    this.execute(b, { type: 'move', key: b.escapeKey });
    b.escaping = false;
    this.emit({ kind: 'escape', target: b.id });
  }

  releaseBody(b) {
    const free = (id) => {
      const t = id != null && this.bodies.get(id);
      if (!t || t.heldBy !== b.id) return;
      t.heldBy = null;
      t.x = b.x + b.face.x * (b.ch.radius + t.ch.radius + 0.2); t.z = b.z + b.face.z * (b.ch.radius + t.ch.radius + 0.2);
      t.vy = 2;
      t.status.invuln = Math.max(t.status.invuln, this.cfg.heavy.carryBody.escapeInvuln);
    };
    if (b.carryBody) { free(b.carryBody.id); b.carryBody = null; }
    if (b.action?.type === 'lift') { free(b.action.target); b.action = null; }
    if (b.heldBy != null) b.heldBy = null;
  }

  // B cargando a alguien: a un aliado lo lanza alto (para subir a techos); a un rival lo azota con daño.
  throwBody(b) {
    const cb = b.carryBody, c = this.cfg.heavy.carryBody;
    const t = this.bodies.get(cb.id);
    b.carryBody = null;
    if (!t || t.heldBy !== b.id) return;
    t.heldBy = null;
    t.x = b.x + b.face.x * (b.ch.radius + t.ch.radius + 0.2); t.z = b.z + b.face.z * (b.ch.radius + t.ch.radius + 0.2); t.y = b.y + 1.2;
    const ip = b.ch.interactParams.lanzarJugador || {};
    if (cb.ally) {
      t.vx = b.face.x * (ip.allyForward ?? c.allyThrowForward); t.vz = b.face.z * (ip.allyForward ?? c.allyThrowForward); t.vy = ip.allyUp ?? c.allyThrowUp;
      t.status.invuln = Math.max(t.status.invuln, 0.6);
      t.onGround = false;
    } else {
      applyHit(this, b, t, { damage: ip.damage ?? 18, dir: { ...b.face }, knockback: ip.knockback ?? c.throwSpeed, lift: 6, forceDown: true, slam: true, tipo: 'golpe', heavy: true, interrupt: true, unavoidable: true });
    }
    this.emit({ kind: 'throwBody', target: b.id, by: t.id, ally: cb.ally });
  }

  // Pegarse a la pared fija y alta más cercana que esté tocando (misma acción que tras chocar columpiándose).
  startWallClimb(b) {
    let best = null;
    for (const o of this.objects.values()) {
      if (o.dead || !isSolid(o) || o.type.movable || o.type.h < 1.5) continue;
      if (b.y >= o.y + o.type.h - 0.3 || b.y + b.ch.height <= o.y) continue;
      const hw = o.type.w / 2, hd = o.type.d / 2;
      const cx = Math.max(o.x - hw, Math.min(b.x, o.x + hw)), cz = Math.max(o.z - hd, Math.min(b.z, o.z + hd));
      const dx = b.x - cx, dz = b.z - cz, d = Math.hypot(dx, dz);
      if (d < 1e-4 || d > b.ch.radius + 0.45) continue;
      if (!best || d < best.d) best = { o, d, n: { x: dx / d, z: dz / d } };
    }
    if (!best) return false;
    const swingMove = Object.values(b.moves).find((m) => m.ability === 'swing');
    b.action = { type: 'wall', ability: 'swing', params: swingMove?.params || {}, t: 0, lockMove: true, wall: best.o.uid, n: best.n, aUp: true, loose: 0, wt: 0, key: null, uid: this.nextUid() };
    b.face = { x: -best.n.x, z: -best.n.z };
    b.onGround = false;
    this.emit({ kind: 'wall', target: b.id });
    return true;
  }

  execute(b, cmd) {
    const act = b.action;
    if (cmd.type === 'guard') {   // controles 2: X mantenido = guardia frontal (reduce según "defensa")
      if (act || b.carryBody) return;
      // Spiderman junto a un muro: X lo trepa (gana sobre impulso y guardia).
      if (b.ch.interact.includes('trepar') && this.startWallClimb(b)) { b.input.xMoveHold = null; return; }
      if (cmd.onlyWall) return;
      // X según el contexto (Nightcrawler): con la palanca = "X en movimiento"; con un rival cerca = "X cerca".
      if (cmd.moving && b.moves['X:move'] && !(b.cd['X:move'] > 0)) return this.execute(b, { type: 'move', key: 'X:move' });
      const near = b.moves['X:near'];
      if (near && !(b.cd['X:near'] > 0)) {
        const lim = near.params.near ?? 3.5;
        for (const t of this.bodies.values()) {
          if (t === b || t.ko || t.hidden || !isEnemy(this, b, t)) continue;
          if (Math.hypot(t.x - b.x, t.z - b.z) <= lim + b.ch.radius + t.ch.radius) return this.execute(b, { type: 'move', key: 'X:near' });
        }
      }
      const g = this.cfg.v2.guard;
      b.guarding = true;
      b.guardFactor = 1 - Math.min(0.95, g.base + g.perDefense * (b.ch.stats.defensa ?? 5));
      b.action = { type: 'guard', ability: 'guard', params: { minTime: 0.1, maxTime: g.maxTime }, t: 0, moveFactor: g.moveFactor, btn: 'X', keepFace: true, key: null };
      return;
    }
    if (cmd.type === 'jump') {
      // Doble salto (Spiderman): un salto más en el aire.
      if (!b.onGround && !act && !b.gliding && !b.flight && b.airJumps < (b.ch.saltosAire ?? 0)) {
        b.airJumps++;
        b.vy = stat(this, b, 'jump') * 0.9;
        this.emit({ kind: 'jump', target: b.id, air: true });
        b.airJumpT = this.time;
        return;
      }
      if (act || !b.onGround || b.gliding || b.flight) return;
      const carried = b.carry && this.objects.get(b.carry);
      b.vy = stat(this, b, 'jump') * (carried && carried.type.size !== 'small' ? 0.6 : 1);
      b.onGround = false;
      this.emit({ kind: 'jump', target: b.id });
      return;
    }
    if (cmd.type === 'dodge') { if (!b.flag || this.cfg.ctf.allowDodge) tryDodge(this, b); return; }
    if (cmd.type === 'interact') {
      if (!act || act.type === 'glide') interact(this, b);
      return;
    }
    const move = b.moves[cmd.key];
    if (!move) return;
    // Portando la bandera no se usan vuelo, teletransporte, sprint ni impulsos.
    if (b.flag && this.cfg.ctf.blockMovementAbilities && (MOVEMENT_ABILITIES.has(move.ability) || move.params.movimiento)) {
      this.emit({ kind: 'blocked', target: b.id, why: 'bandera' });
      return;
    }
    if (cmd.key === 'B' && b.carry) { this.throwCarried(b); return; }
    if (b.carryBody) { if (cmd.key === 'B') { this.throwBody(b); return; } this.releaseBody(b); }

    // Durante la voltereta, el siguiente movimiento se guarda y sale al terminar (Y›B de Black Panther).
    if (act?.type === 'dodge') { b.queued = { cmd, t: this.time }; return; }
    // Una secuencia (o un golpe ya pasado su momento activo) puede cancelar la acción en curso.
    if (act) {
      const punchDone = act.type === 'punch' && act.t >= this.cfg.combat.punch.windup + this.cfg.combat.punch.active;
      // "mantener Y" que ya atrapó puede seguir a "mantener Y›X" (agarre -> secuestro de Nightcrawler).
      const followUp = act.key && act.key.startsWith('hold:') && cmd.key.startsWith(act.key + '+');
      const canCancel = followUp || (!act.noCancel && (isSequenceKey(cmd.key) || punchDone || cmd.key.includes('hold:')));
      if (!canCancel || (act.type === 'glide' && move.ability !== 'bombRun')) return;
    }
    if (b.cd[cmd.key] > 0) return;
    if (b.carry && move.ability !== 'glider' && move.ability !== 'bombRun') this.dropCarried(b);

    const impl = ABILITIES[move.ability];
    const prev = b.action;
    if (prev && prev.type !== 'glide') { b.action = null; b.guarding = false; b.guardReflect = false; b.guardRepel = 0; }
    // Carga acumulativa (Electro): los movimientos con "usaCarga" la consumen y pegan más fuerte.
    const mul = move.params.usaCarga ? useEnergy(this, b) : 1;
    const params = mul !== 1 ? scaleDamage(move.params, mul) : move.params;
    if (!impl.start(this, b, params, move, cmd)) { if (!b.action) b.action = prev && prev.type === 'glide' ? prev : null; return; }
    if (b.action && b.action !== prev) {
      b.action.uid = this.nextUid();
      b.action.ability = b.action.ability || move.ability;
      b.action.params = b.action.params || params;
      b.action.key = move.key;
    }
    // Cadena de golpes básicos (controles 2): cada B seguido usa la siguiente animación de la lista.
    if (move.anims) {
      b.chain = this.time - b.chainT < this.cfg.v2.chainGap ? b.chain + 1 : 0;
      b.chainT = this.time;
      if (b.action) b.action.ci = b.action.ciFixed ?? b.chain % move.anims.length;   // ciFixed: la habilidad elige la animación
    }
    const cd = move.params.cooldown ?? (impl.defaultCooldown ? impl.defaultCooldown(this) : this.cfg.combat.defaultCooldown);
    b.cd[cmd.key] = cd;
    runPassive(this, b, 'onAttack');
    this.emit({ kind: 'move', target: b.id, key: move.label, mk: move.key, name: move.name, final: move.final, sonido: move.sonido });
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
    const speed = this.cfg.interact.throwSpeed * (heavy ? 0.65 : 1) * (b.ch.interactParams.throwSpeedMul ?? 1);
    this.dropCarried(b);
    o.vx = b.face.x * speed;
    o.vz = b.face.z * speed;
    o.vy = heavy ? 4 : 3;
    o.y = Math.max(o.y, b.y + 0.6);
    o.thrownBy = b.id;
    o.thrownDamage = ((o.type.throwDamage || 6) + stat(this, b, 'damage') * 0.3) * (b.ch.interactParams.throwDamageMul ?? 1);
    o.thrownKb = b.ch.interactParams.throwKnockback ?? null;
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

  // Teletransporte: avanza en pasos cortos y se detiene antes de una pared/objeto sólido o del borde del mapa.
  teleport(b, dir, dist) {
    if (b.flag && this.cfg.ctf.teleportDropsFlag) this.mode?.dropFrom?.(b);
    const { step, margin } = this.cfg.teleport;
    const hw = this.map.width / 2 - b.ch.radius - margin, hd = this.map.depth / 2 - b.ch.radius - margin;
    let x = b.x, z = b.z;
    for (let s = step; s <= dist + 1e-6; s += step) {
      const nx = b.x + dir.x * s, nz = b.z + dir.z * s;
      if (Math.abs(nx) > hw || Math.abs(nz) > hd) break;
      let blocked = false;
      for (const o of this.objects.values()) {
        if (!isSolid(o) || b.y >= o.y + o.type.h - 0.05 || b.y + b.ch.height <= o.y) continue;
        if (circleBoxPush(nx, nz, b.ch.radius + margin, o)) { blocked = true; break; }
      }
      if (blocked) break;
      x = nx; z = nz;
    }
    b.x = x; b.z = z;
    b.vx = b.vz = 0;
  }

  damageObject(o, dmg, impulse, heavy = false) { damageObject(this, o, dmg, impulse, heavy); }

  // ---------- proyectiles ----------

  spawnProjectile(p) {
    p.uid = this.nextUid();
    p.hitIds = p.hitIds || new Set();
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

      // Escudo regresando al Capitán
      if (p.returning) {
        const o = this.bodies.get(p.owner);
        if (!o || o.ko) { done = true; } else {
          const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz);
          if (d < 0.8) { o.hasShield = true; done = true; } else { p.vx = (dx / d) * p.speed; p.vz = (dz / d) * p.speed; p.y = o.y + 1.1; }
        }
        if (!done) keep.push(p);
        continue;
      }

      // Guardia frontal: el Capitán frena proyectiles que llegan de frente (protege a quien esté detrás).
      for (const g of this.bodies.values()) {
        if (!g.guarding || g.id === p.owner || g.ko || g.hidden || p.hitIds.has(g.id)) continue;
        if (!isEnemy(this, g, this.bodies.get(p.owner) || { team: null })) continue;
        const dx = p.x - g.x, dz = p.z - g.z, d = Math.hypot(dx, dz);
        if (d > g.ch.radius + 0.8) continue;
        if ((dx * g.face.x + dz * g.face.z) / (d || 1) < 0.2 || (p.vx * g.face.x + p.vz * g.face.z) >= 0) continue;
        this.emit({ kind: 'block', target: g.id });
        if (g.guardDeflect && !p.isShield) {   // corriente de aire: lo desvía de lado y ya no daña a nadie de ese lado
          const side = (p.vx * g.face.z - p.vz * g.face.x) >= 0 ? 1 : -1;
          const sp = Math.hypot(p.vx, p.vz);
          p.vx = -g.face.z * side * sp; p.vz = g.face.x * side * sp;
          p.hitIds.add(g.id);
          p.x += p.vx * 0.05; p.z += p.vz * 0.05;
          break;
        }
        if (g.guardReflect && !p.isShield) {   // escudo elástico: lo devuelve y ahora es de quien lo rebotó
          p.vx = -p.vx; p.vz = -p.vz; p.vy = Math.max(0, p.vy);
          p.owner = g.id; p.hitIds = new Set(); p.traveled = 0;
          p.x += p.vx * 0.05; p.z += p.vz * 0.05;
          break;
        }
        if (p.explodeRadius) this.impact(p, null); // la bomba explota en el escudo
        done = true;
        break;
      }

      if (!done) {
        for (const t of this.bodies.values()) {
          if (t.id === p.owner || !isTargetable(t) || p.hitIds.has(t.id)) continue;
          const ow = this.bodies.get(p.owner);
          if (ow && !isEnemy(this, ow, t)) continue;   // los proyectiles atraviesan aliados
          if (Math.hypot(t.x - p.x, t.z - p.z) > t.ch.radius + (p.size ?? 0.25) || p.y < t.y - 0.1 || p.y > t.y + t.ch.height + 0.1) continue;
          p.hitIds.add(t.id);
          this.impact(p, t);
          if (p.bounces > 0) { if (this.bounce(p)) continue; }
          if (p.isShield) { p.returning = true; continue; }
          if (p.pierce > 0) { p.pierce--; continue; }
          done = true;
          break;
        }
      }
      if (!done) {
        for (const o of this.objects.values()) {
          if (!isSolid(o) || !(o.type.cover || o.type.reactsToAbilities)) continue;
          if (Math.abs(p.x - o.x) > o.type.w / 2 || Math.abs(p.z - o.z) > o.type.d / 2 || p.y > o.y + o.type.h || p.y < o.y) continue;
          this.impact(p, null, o);
          if (p.isShield) { p.returning = true; } else done = true;
          break;
        }
      }
      const g = groundAt(this, p.x, p.z, 0, p.y);
      if (!done && !p.returning && p.y <= g) { this.impact(p, null); done = !p.isShield; if (p.isShield) p.returning = true; }
      if (!done && !p.returning && p.traveled > p.maxDist) {
        if (p.explodeRadius) this.impact(p, null);
        if (p.isShield) p.returning = true; else done = true;
      }
      if (!done && (Math.abs(p.x) > this.map.width / 2 + 2 || Math.abs(p.z) > this.map.depth / 2 + 2)) {
        if (p.isShield) p.returning = true; else done = true;
      }
      if (!done) keep.push(p);
    }
    this.projectiles = keep;
  }

  // Rebote del escudo hacia el siguiente enemigo cercano. Devuelve true si encontró a quién.
  bounce(p) {
    let best = null;
    for (const t of this.bodies.values()) {
      if (t.id === p.owner || !isTargetable(t) || p.hitIds.has(t.id)) continue;
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d <= p.bounceRange && (!best || d < best.d)) best = { t, d };
    }
    if (!best) return false;
    p.bounces--;
    const dx = best.t.x - p.x, dz = best.t.z - p.z, d = best.d || 1;
    p.vx = (dx / d) * p.speed; p.vz = (dz / d) * p.speed;
    p.traveled = 0;
    p.maxDist = p.bounceRange + 2;
    return true;
  }

  impact(p, target, obj = null) {
    const owner = this.bodies.get(p.owner);
    if (p.explodeRadius) {
      explode(this, p.x, Math.max(p.y, 0.3), p.z, p.explodeRadius, p.damage, owner, { sparesOwner: p.sparesOwner, effect: p.effect, categoria: p.categoria, knockdownChance: p.knockdownChance });
      return;
    }
    if (target) {
      const n = Math.hypot(p.vx, p.vz) || 1;
      applyHit(this, owner, target, { damage: p.damage, dir: { x: p.vx / n, z: p.vz / n }, knockback: p.knockback ?? 1.5, effect: p.effect, stun: 0.12, tipo: p.tipo, heavy: p.heavy, categoria: p.categoria, from: { x: p.x - p.vx * 0.05, z: p.z - p.vz * 0.05 } });
    } else if (obj) {
      this.damageObject(obj, p.damage, { x: p.vx * 0.2, z: p.vz * 0.2, y: 0 }, p.heavy);
    }
  }

  // ---------- zonas (humo, red, minas, marcas, zona eléctrica, explosiones visuales) ----------

  spawnArea(a) {
    this.areas.push({ uid: this.nextUid(), t: 0, linger: 0, ...a });
  }

  updateAreas(dt) {
    const keep = [];
    for (const a of this.areas) {
      a.t += dt;
      if (a.visualOnly) { if (a.t < a.linger) keep.push(a); continue; }
      if (a.shape === 'mine' || a.shape === 'mark') {
        if (a.attachTo) {
          const o = this.objects.get(a.attachTo);
          if (o && !o.dead) { a.x = o.x; a.y = o.y + o.type.h; a.z = o.z; } else { a.attachTo = null; a.y = 0; }
        }
        if (a.t >= a.fuse) {
          const owner = this.bodies.get(a.owner);
          if (a.attachTo) {
            const o = this.objects.get(a.attachTo);
            if (o) this.damageObject(o, 999, null, true); // revienta el objeto (el barril explota también)
          }
          explode(this, a.x, a.y + 0.3, a.z, a.radius, a.damage, owner, { knockdownChance: a.knockdownChance ?? 0.5, color: a.shape === 'mark' ? a.color : undefined, onlyEnemies: a.onlyEnemies, knockback: a.knockback });
          continue;
        }
        keep.push(a);
        continue;
      }
      if (a.strike) {   // rayo que cae (Tormenta A+B): sigue al objetivo y golpea al llegar la cuenta
        const f = a.follow != null && this.bodies.get(a.follow);
        if (f && !f.ko && a.t < a.fuse * 0.7) { a.x = f.x; a.z = f.z; }
        if (a.t >= a.fuse) {
          const owner = this.bodies.get(a.owner);
          for (const b of this.bodies.values()) {
            if (!isTargetable(b) || Math.hypot(b.x - a.x, b.z - a.z) > a.radius + b.ch.radius) continue;
            const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
            applyHit(this, owner, b, { ...a.strike, dir: { x: dx / d, z: dz / d }, interrupt: true, from: { x: a.x, z: a.z } });
          }
          this.spawnArea({ shape: 'boltHit', color: a.color, x: a.x, y: 0, z: a.z, radius: a.radius, linger: 0.3, owner: a.owner });
          this.emit({ kind: 'thunder', x: a.x, z: a.z, by: a.owner });
          continue;
        }
        keep.push(a);
        continue;
      }
      if (a.storm) {   // tormenta: crece y lanza rayos a rivales dentro
        if (a.growTo) { a.r0 ??= a.radius; a.radius = a.r0 + (a.growTo - a.r0) * Math.min(1, a.t / (a.growTime || 1)); }
        a.storm.next -= dt;
        if (a.storm.next <= 0 && a.t < a.linger - 0.5) {
          a.storm.next = a.storm.every;
          const owner = this.bodies.get(a.owner);
          const inside = [...this.bodies.values()].filter((b) => owner && isEnemy(this, owner, b) && isTargetable(b) && Math.hypot(b.x - a.x, b.z - a.z) <= a.radius);
          const t = inside[Math.floor(Math.random() * inside.length)];
          const ang = Math.random() * Math.PI * 2, rr = Math.random() * a.radius;
          this.spawnArea({ shape: 'bolt', color: a.color, x: t ? t.x : a.x + Math.cos(ang) * rr, y: 0, z: t ? t.z : a.z + Math.sin(ang) * rr, radius: 1.1, fuse: 0.25, follow: t?.id ?? null, owner: a.owner, strike: { damage: a.storm.damage, stun: a.storm.stun, knockback: 2, tipo: 'area' } });
        }
      }
      if (a.portal) {   // portal de Strange: quien entra (rival o aliado) sale por el otro extremo
        const P = a.portal;
        for (const b of this.bodies.values()) {
          if (b.ko || b.hidden || b.heldBy != null || (P.cd.get(b.id) ?? 0) > this.time) continue;
          if (Math.hypot(b.x - a.x, b.z - a.z) > a.radius * 0.8 || b.y - (b.groundY ?? 0) > 1.2) continue;
          b.x = P.ex + (b.x - a.x); b.z = P.ez + (b.z - a.z); b.y = groundAt(this, b.x, b.z, b.ch.radius, 50) ?? 0; b.vy = 0;
          P.cd.set(b.id, this.time + 1.2);
          this.spawnArea({ shape: 'puff', color: a.color, x: b.x, y: b.y, z: b.z, radius: 0.9, linger: 0.5, owner: a.owner, visualOnly: true });
          this.emit({ kind: 'portal', target: b.id, by: a.owner });
        }
      }
      if (a.effect?.slowAura) {   // viento: ralentiza a los rivales dentro
        const owner = this.bodies.get(a.owner);
        for (const b of this.bodies.values()) {
          if (!owner || !isEnemy(this, owner, b) || b.ko || b.hidden) continue;
          if (Math.hypot(b.x - a.x, b.z - a.z) <= a.radius) setStatus(this, b, 'slow', 0.3);
        }
      }
      if (a.trap) {   // trampa: el primer enemigo que la pisa queda inmovilizado
        const owner = this.bodies.get(a.owner);
        const t = [...this.bodies.values()].find((b) => b.id !== a.owner && isTargetable(b) && (!owner || isEnemy(this, owner, b)) && b.onGround && Math.hypot(b.x - a.x, b.z - a.z) <= a.radius + b.ch.radius * 0.5);
        if (t) {
          applyHit(this, owner, t, { damage: a.damage || 0, knockback: 0, effect: a.trap.root ? { root: a.trap.root } : null, stun: a.trap.stun ?? 0, tipo: 'area', from: { x: a.x, z: a.z } });
          this.emit({ kind: 'trap', target: t.id, by: a.owner });
          continue;
        }
      }
      if (a.effect?.smokeSlow) {
        for (const b of this.bodies.values()) {
          if (b.id === a.owner || b.ko || b.hidden || (this.bodies.get(a.owner) && !isEnemy(this, this.bodies.get(a.owner), b))) continue;
          if (Math.hypot(b.x - a.x, b.z - a.z) <= a.radius) b.status.smoke = Math.max(b.status.smoke, a.effect.smokeSlow);
        }
      }
      if (a.tickDamage) {
        a.nextTick -= dt;
        if (a.nextTick <= 0) {
          a.nextTick += a.tick;
          const owner = this.bodies.get(a.owner);
          for (const b of this.bodies.values()) {
            if (b.id === a.owner || !isTargetable(b) || !inPattern(a, b.x, b.z, b.ch.radius)) continue;
            applyHit(this, owner, b, { damage: a.tickDamage, knockback: 0, stun: a.tickStun, tipo: a.tipo, heavy: true, from: { x: a.x, z: a.z } });
          }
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
      if (s.dodge > 0) fx |= 16;   // invulnerable por voltereta (antes: agachado)
      if (b.charging > 0) fx |= 32;
      if (b.gliding) fx |= 64;
      if (b.flash > 0) fx |= 128;
      if (b.hidden) fx |= 256;
      if (s.smoke > 0) fx |= 512;
      if (s.stun > 0) fx |= 1024;
      if (b.guarding) fx |= 2048;
      if (s.dr > 0) fx |= 4096;
      if (s.evade > 0) fx |= 8192;
      if (s.counter > 0) fx |= 16384;
      if (s.cue > 0) fx |= 32768;
      if (b.passive?.ready) fx |= 65536;
      if (b.hasShield === false && b.ch.interact.includes('plate')) fx |= 131072;
      if (s.freeze > 0) fx |= 1 << 18;
      if (s.burn > 0) fx |= 1 << 19;
      if (s.barrier > 0) fx |= 1 << 20;
      if (b.flight) fx |= 1 << 21;
      if (s.haste > 0) fx |= 1 << 22;
      if (s.autoEvade > 0) fx |= 1 << 23;
      if (s.invisible > 0) fx |= 1 << 24;
      if (s.steel > 0) fx |= 1 << 25;
      if (s.reflect > 0) fx |= 1 << 26;
      if (b.controlledBy != null) fx |= 1 << 27;   // controlado por Venom
      const e = {
        id: b.id, c: b.ch.id, x: r(b.x), y: r(b.y), z: r(b.z), a: r(Math.atan2(b.face.z, b.face.x)), gy: r(b.groundY),
        hp: Math.ceil(b.hp), mhp: b.maxHp, st: b.ko ? 'ko' : b.heldBy != null ? 'held' : b.action?.type || (b.carryBody ? 'carryBody' : b.onGround ? 'idle' : 'air'),
        at: b.action ? r(b.action.t) : 0, fx, k: b.kos, d: b.deaths,
      };
      if (b.charging > 0) e.ch = r(b.charging);
      if (b.action?.key) e.mv = b.action.key;
      if (b.stickOn) e.in = 1;
      if (b.rest?.k) e.es = b.rest.k;   // 1 recargado en la pared, 2 sentado
      if (b.rest?.h) e.eh = r(b.rest.h);   // altura del asiento
      if (b.team) e.tm = b.team;
      if (b.boss) e.bs = this.cfg.boss.scale;
      if (b.out) e.out = 1;
      if (b.identity) e.idn = b.identity;
      if (b.energy) e.en = Math.floor(b.energy.v);
      if (b.flag) e.fl = b.flag;
      if (b.webLine?.color) e.lc = b.webLine.color;
      if (b.action?.type === 'dodge' && b.action.back) e.rb = 1;
      if (b.action?.type === 'dodge' && b.action.slow) e.rs = 1;
      if (b.form) e.fm = b.form;
      if (b.walking) e.wk = 1;
      if (b.spunUntil > this.time) e.sp = 1;
      if (b.action?.ci != null) e.ci = b.action.ci;
      if (b.airJumpT != null && this.time - b.airJumpT < 0.6 && !b.onGround) e.dj = 1;
      const kin = recentDamage(b);
      if (kin > 0) e.kc = r(Math.min(1, kin / 60));
      if (b.webLine) e.ln = [r(b.webLine.x), r(b.webLine.y), r(b.webLine.z)];
      p.push(e);
    }
    const o = [];
    for (const x of this.objects.values()) {
      if (x.dead && x.type.spawnOnly) continue;
      o.push({ u: x.uid, t: x.type.id, x: r(x.x), y: r(x.y), z: r(x.z), s: (x.dead ? 1 : 0) | (x.open ? 2 : 0) | (x.carriedBy ? 4 : 0) | (x.active ? 8 : 0), h: x.type.hp ? Math.max(0, Math.round((x.hp / x.type.hp) * 100)) : 100 });
    }
    const j = this.projectiles.map((q) => ({ u: q.uid, s: q.shape, c: q.color, x: r(q.x), y: r(q.y), z: r(q.z), z0: q.size ? r(q.size) : undefined, a: q.shape === 'crescent' ? r(Math.atan2(q.vz, q.vx)) : undefined }));
    const ar = this.areas.map((a) => ({
      u: a.uid, s: a.shape, c: a.color, x: r(a.x), y: r(a.y || 0), z: r(a.z), r: a.radius,
      f: a.fuse ? r(a.t / a.fuse) : r(a.linger ? a.t / a.linger : 0), an: a.pattern === 'cross' ? r(a.angle) : undefined, w: a.width,
      ex: a.ex != null ? r(a.ex) : undefined, ez: a.ez != null ? r(a.ez) : undefined,
    }));
    const out = { st: Math.round(this.time * 1000), p, o, j, ar };
    if (this.mode) out.m = this.mode.snapshot();
    return out;
  }

  // Datos estáticos para que la pantalla arme la escena.
  describe() {
    return {
      map: { id: this.map.id, name: this.map.name, width: this.map.width, depth: this.map.depth, suelo: this.map.suelo },
      teams: this.teams,
      objectTypes: [...this.types.values()],
      npcs: [...this.chars.values()].filter((c) => c.npc),
    };
  }
}

// Multiplica todos los daños de un movimiento (carga eléctrica).
function scaleDamage(p, mul) {
  const q = { ...p };
  for (const k of ['damage', 'minDamage', 'maxDamage', 'tickDamage', 'burstDamage', 'amount']) if (q[k] != null) q[k] *= mul;
  if (q.damage == null && q.minDamage == null) q.damageMul = (q.damageMul ?? 1) * mul;
  if (q.effect?.stun || mul > 1) q.stun = Math.max(q.stun ?? 0, 0.3);
  return q;
}

function clamp(v, m) { return Math.max(-m, Math.min(m, v)); }
function r(v) { return Math.round(v * 1000) / 1000; }
