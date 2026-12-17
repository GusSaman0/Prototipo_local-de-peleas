// Simulación autoritativa. El servidor es el único que mueve personajes y aplica daño.
// Plano 2D (x, y); la pantalla lo dibuja en 3D visto de lado.
import { createArena, spawnPoint } from './Arena.js';

export class Simulation {
  constructor({ characters, config, players, onEvent }) {
    this.chars = characters;           // Map id -> personaje
    this.cfg = config;
    this.onEvent = onEvent || (() => {});
    this.arena = createArena(players.length);
    this.bodies = new Map();           // playerId -> cuerpo
    this.time = 0;                     // s de simulación
    players.forEach((p, i) => this.addBody(p, i, players.length));
  }

  addBody(player, index = this.bodies.size, total = this.bodies.size + 1) {
    const ch = this.chars.get(player.characterId);
    if (!ch || this.bodies.has(player.id)) return;
    const s = spawnPoint(this.arena, index, Math.max(total, 2));
    this.bodies.set(player.id, {
      id: player.id, ch,
      x: s.x, y: s.y, vx: 0, vy: 0,
      face: s.x > 0 ? -1 : 1,
      onGround: false, crouch: false, block: false,
      hp: ch.stats.maxHp,
      attackT: -1, cooldown: 0, hitSet: new Set(),
      stun: 0, flash: 0, dropT: 0,
      ko: false, respawnT: 0, kos: 0, deaths: 0,
    });
  }

  removeBody(id) { this.bodies.delete(id); }

  // players: Map id -> Player (fuente de las entradas)
  step(dt, players) {
    this.time += dt;
    for (const b of this.bodies.values()) {
      const p = players.get(b.id);
      if (!p) { this.bodies.delete(b.id); continue; }
      this.updateBody(b, p, dt);
    }
    for (const b of this.bodies.values()) this.resolveAttack(b);
  }

  updateBody(b, p, dt) {
    const { physics: ph, combat: cb } = this.cfg;
    const a = this.arena;
    b.flash = Math.max(0, b.flash - dt);

    if (b.ko) {
      b.respawnT -= dt;
      p.consume('jump'); p.consume('attack');
      if (b.respawnT <= 0) this.respawn(b);
      return;
    }

    const inp = p.input;
    const jump = p.consume('jump');
    const attack = p.consume('attack');
    const down = inp.y || inp.my < -0.5;
    const canAct = b.stun <= 0;

    b.stun = Math.max(0, b.stun - dt);
    b.cooldown = Math.max(0, b.cooldown - dt);
    b.dropT = Math.max(0, b.dropT - dt);

    b.crouch = b.onGround && down && canAct;
    b.block = b.onGround && inp.x && canAct && b.attackT < 0;

    // Dirección: solo si no está atacando, para que el golpe no "gire" a medio camino.
    if (canAct && b.attackT < 0 && Math.abs(inp.mx) > 0.2) b.face = Math.sign(inp.mx);

    // Movimiento horizontal hacia una velocidad objetivo.
    let target = canAct ? inp.mx * b.ch.stats.speed : b.vx;
    if (b.crouch) target *= ph.crouchSpeedFactor;
    else if (b.block) target *= ph.blockSpeedFactor;
    const accel = (b.onGround ? ph.groundAccel : ph.airAccel) * dt;
    if (canAct) b.vx += Math.max(-accel, Math.min(accel, target - b.vx));
    else b.vx *= Math.max(0, 1 - 3 * dt);

    // Salto / bajar de plataforma (abajo + A).
    if (jump && canAct && b.onGround) {
      if (down && b.y > a.groundY + 0.01) { b.dropT = 0.25; b.onGround = false; }
      else if (!b.block) { b.vy = b.ch.stats.jump; b.onGround = false; }
    }

    // Ataque.
    if (attack && canAct && b.cooldown <= 0 && !b.block) {
      b.attackT = 0;
      b.cooldown = cb.cooldown;
      b.hitSet.clear();
    }
    if (b.attackT >= 0) {
      b.attackT += dt;
      if (b.attackT > cb.windup + cb.active + cb.recovery) b.attackT = -1;
    }

    // Integración + colisiones con el mapa.
    const prevY = b.y;
    b.vy = Math.max(ph.maxFallSpeed, b.vy + ph.gravity * dt);
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    const hw = b.ch.width / 2;
    if (b.x < a.minX + hw) { b.x = a.minX + hw; b.vx = 0; }
    if (b.x > a.maxX - hw) { b.x = a.maxX - hw; b.vx = 0; }

    b.onGround = false;
    if (b.y <= a.groundY) { b.y = a.groundY; b.vy = 0; b.onGround = true; }
    else if (b.vy <= 0 && b.dropT <= 0) {
      for (const pl of a.platforms) {
        if (prevY >= pl.y - 0.001 && b.y <= pl.y && Math.abs(b.x - pl.x) <= pl.w / 2 + hw * 0.5) {
          b.y = pl.y; b.vy = 0; b.onGround = true; break;
        }
      }
    }
  }

  resolveAttack(att) {
    const cb = this.cfg.combat;
    if (att.ko || att.attackT < cb.windup || att.attackT > cb.windup + cb.active) return;

    const h = this.height(att);
    const box = {
      x0: att.face > 0 ? att.x + att.ch.width * 0.3 : att.x - att.ch.width * 0.3 - cb.range,
      x1: att.face > 0 ? att.x + att.ch.width * 0.3 + cb.range : att.x - att.ch.width * 0.3,
      y0: att.y + h * 0.55 - cb.hitHeight / 2,
      y1: att.y + h * 0.55 + cb.hitHeight / 2,
    };

    for (const t of this.bodies.values()) {
      if (t === att || t.ko || att.hitSet.has(t.id)) continue;
      const th = this.height(t), hw = t.ch.width / 2;
      if (box.x1 < t.x - hw || box.x0 > t.x + hw || box.y1 < t.y || box.y0 > t.y + th) continue;

      att.hitSet.add(t.id);
      const blocked = t.block && t.face === -att.face;
      const power = att.ch.stats.strength / 10;
      const dmg = att.ch.stats.strength * (blocked ? cb.blockFactor : 1);
      t.hp = Math.max(0, t.hp - dmg);
      t.vx = att.face * cb.knockback * power * (blocked ? 0.3 : 1);
      if (!blocked) { t.vy = cb.knockUp * power; t.onGround = false; t.stun = cb.hitStun; t.attackT = -1; }
      t.flash = 0.15;
      this.onEvent({ kind: 'hit', target: t.id, by: att.id, dmg: Math.round(dmg), blocked });

      if (t.hp <= 0) {
        t.ko = true; t.respawnT = cb.respawnTime; t.deaths++;
        t.vx = 0; t.vy = 0; t.attackT = -1; t.block = t.crouch = false;
        att.kos++;
        this.onEvent({ kind: 'ko', target: t.id, by: att.id });
      }
    }
  }

  respawn(b) {
    const s = spawnPoint(this.arena, Math.floor(Math.random() * 6), 6);
    Object.assign(b, {
      x: s.x, y: s.y + 4, vx: 0, vy: 0, hp: b.ch.stats.maxHp,
      ko: false, stun: 0, attackT: -1, flash: 0, dropT: 0,
    });
    this.onEvent({ kind: 'respawn', target: b.id });
  }

  height(b) { return b.crouch ? b.ch.height * 0.6 : b.ch.height; }

  // Estado compacto para la red.
  snapshot() {
    const cb = this.cfg.combat;
    const p = [];
    for (const b of this.bodies.values()) {
      let atk = 0; // 0 nada, 0..1 progreso del golpe
      if (b.attackT >= 0) atk = Math.min(1, b.attackT / (cb.windup + cb.active + cb.recovery));
      p.push({
        id: b.id, c: b.ch.id,
        x: r(b.x), y: r(b.y), f: b.face,
        hp: Math.ceil(b.hp), mhp: b.ch.stats.maxHp,
        cr: b.crouch ? 1 : 0, bl: b.block ? 1 : 0, at: r(atk),
        ko: b.ko ? 1 : 0, fl: b.flash > 0 ? 1 : 0, g: b.onGround ? 1 : 0,
        k: b.kos, d: b.deaths,
      });
    }
    return { st: Math.round(this.time * 1000), p };
  }
}

function r(v) { return Math.round(v * 1000) / 1000; }
