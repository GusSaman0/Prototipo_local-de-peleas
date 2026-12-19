// Modos de juego. "arena" no tiene lógica extra. "equipos" (combate en equipos de 3) y "bandera" (captura la
// bandera) reparten equipos, cuentan puntos y declaran ganador. El servidor es la autoridad de todo.
export function createMode(id, sim) {
  if (id === 'equipos') return new TeamFight(sim);
  if (id === 'bandera') return new CaptureFlag(sim);
  if (id === 'jefe') return new BossFight(sim);
  return null;
}

// Reparte equipos en orden de llegada, siempre al equipo con menos jugadores.
// teamCount: cuántos equipos (equipos: uno por cada 3 jugadores, mínimo 2; bandera: siempre 2).
export function assignTeams(players, cfg, mode) {
  if (mode === 'jefe') return assignBoss(players, cfg);
  const n = players.length;
  const count = mode === 'bandera' ? 2 : Math.min(cfg.teams.list.length, Math.max(2, Math.ceil(n / cfg.teams.size)));
  const teams = cfg.teams.list.slice(0, count);
  const size = Object.fromEntries(teams.map((t) => [t.id, 0]));
  for (const p of players) {
    const t = teams.reduce((a, b) => (size[b.id] < size[a.id] ? b : a));
    p.team = t.id;
    size[t.id]++;
  }
  return teams;
}

class TeamMode {
  constructor(sim) {
    this.sim = sim;
    this.teams = sim.teams;
    this.score = Object.fromEntries(this.teams.map((t) => [t.id, 0]));
    this.winner = null;
  }
  // Jugadores que entran a mitad de partida: al equipo con menos gente.
  assign(b) {
    if (b.team) return;
    const count = Object.fromEntries(this.teams.map((t) => [t.id, 0]));
    for (const o of this.sim.bodies.values()) if (o.team) count[o.team]++;
    b.team = this.teams.reduce((a, c) => (count[c.id] < count[a.id] ? c : a)).id;
    b.player.team = b.team;
  }
  win(team) {
    if (this.winner) return;
    this.winner = team;
    this.sim.over = true;
    this.sim.emit({ kind: 'win', team, name: this.teams.find((t) => t.id === team)?.name });
  }
  snapshot() { return { sc: this.score, w: this.winner }; }
}

class TeamFight extends TeamMode {
  onKo(sim, t, att) {
    if (!att || att === t || !att.team || att.team === t.team) return;
    this.score[att.team]++;
    if (this.score[att.team] >= sim.cfg.teams.koToWin) this.win(att.team);
  }
}

class CaptureFlag extends TeamMode {
  constructor(sim) {
    super(sim);
    const w = sim.map.width / 2, bases = sim.map.bases || [{ x: -w + 4, z: 0 }, { x: w - 4, z: 0 }];
    this.flags = this.teams.map((t, i) => ({ team: t.id, home: { ...bases[i] }, x: bases[i].x, y: 0, z: bases[i].z, carrier: null, dropped: false, returnT: 0 }));
  }
  flagOf(team) { return this.flags.find((f) => f.team === team); }
  atHome(f) { return !f.carrier && !f.dropped; }

  drop(f, b) {
    if (!f.carrier) return;
    f.carrier = null; f.dropped = true; f.returnT = this.sim.cfg.ctf.returnTime;
    f.x = b.x; f.z = b.z; f.y = b.groundY || 0;
    if (b) b.flag = null;
    this.sim.emit({ kind: 'flag', what: 'drop', team: f.team, target: b?.id });
  }
  home(f, why) {
    f.carrier = null; f.dropped = false; f.x = f.home.x; f.z = f.home.z; f.y = 0;
    if (why) this.sim.emit({ kind: 'flag', what: why, team: f.team });
  }
  dropFrom(b) { if (b?.flag) { const f = this.flagOf(b.flag); if (f) this.drop(f, b); } }

  onKo(sim, t) { this.dropFrom(t); }
  onKnockdown(sim, t) { if (sim.cfg.ctf.dropOnKnockdown) this.dropFrom(t); }

  step(dt) {
    const sim = this.sim, cfg = sim.cfg.ctf;
    for (const f of this.flags) {
      if (f.carrier) {
        const b = sim.bodies.get(f.carrier);
        if (!b || b.ko || b.hidden) { if (b) this.drop(f, b); else this.home(f, 'return'); continue; }
        f.x = b.x; f.y = b.y; f.z = b.z;
        // Captura: llega a su base con la bandera rival y su propia bandera está en casa.
        const own = this.flagOf(b.team);
        if (own && this.atHome(own) && Math.hypot(b.x - own.home.x, b.z - own.home.z) <= cfg.pickRadius + 1) {
          b.flag = null;
          this.home(f);
          this.score[b.team]++;
          sim.emit({ kind: 'flag', what: 'capture', team: b.team, target: b.id });
          if (this.score[b.team] >= cfg.capturesToWin) this.win(b.team);
        }
        continue;
      }
      if (f.dropped && (f.returnT -= dt) <= 0) { this.home(f, 'return'); continue; }
      for (const b of sim.bodies.values()) {
        if (b.ko || b.hidden || !b.team || b.flight || b.status.dodge > 0) continue;
        if (Math.hypot(b.x - f.x, b.z - f.z) > cfg.pickRadius + b.ch.radius || b.y - f.y > 1.5) continue;
        if (b.team === f.team) { if (f.dropped) this.home(f, 'return'); continue; } // un aliado la regresa
        if (b.flag) continue;
        f.carrier = b.id; f.dropped = false; b.flag = f.team;
        sim.dropCarried(b);
        sim.emit({ kind: 'flag', what: 'take', team: f.team, target: b.id });
        break;
      }
    }
  }

  snapshot() {
    return { ...super.snapshot(), fl: this.flags.map((f) => ({ t: f.team, x: r(f.x), y: r(f.y), z: r(f.z), c: f.carrier, d: f.dropped ? 1 : 0, hx: f.home.x, hz: f.home.z })) };
  }
}

// Modo jefe: un jugador real al azar es el jefe (el muñeco nunca), los demás son héroes.
function assignBoss(players, cfg) {
  const real = players.filter((p) => !p.bot);
  const boss = (real.length ? real : players)[Math.floor(Math.random() * (real.length || players.length))];
  for (const p of players) p.team = p === boss ? 'jefe' : 'heroes';
  return cfg.boss.teams.map((t) => ({ ...t }));
}

class BossFight extends TeamMode {
  constructor(sim) {
    super(sim);
    this.lives = {};
    this.ready = false;
    this.bossId = null;
  }
  assign(b) {
    if (!b.team) { b.team = 'heroes'; b.player.team = 'heroes'; }
    if (b.team === 'jefe') { b.boss = true; this.bossId = b.id; }
    else this.lives[b.id] = this.sim.cfg.boss.heroLives;
  }
  // Primer tick: la vida del jefe depende de cuántos héroes hay.
  setup() {
    const cfg = this.sim.cfg.boss, boss = this.sim.bodies.get(this.bossId);
    const heroes = [...this.sim.bodies.values()].filter((b) => b.team === 'heroes').length;
    if (boss) { boss.maxHp = Math.round(boss.ch.stats.vida * (cfg.hpBase + cfg.hpPerHero * Math.max(1, heroes))); boss.hp = boss.maxHp; }
    this.ready = true;
  }
  step() {
    if (!this.ready) this.setup();
    if (!this.sim.bodies.has(this.bossId) && !this.winner) this.win('heroes');   // el jefe se fue
  }
  onKo(sim, t) {
    if (t.boss) { this.win('heroes'); return; }
    if (this.lives[t.id] == null) return;
    this.lives[t.id] = Math.max(0, this.lives[t.id] - 1);
    sim.emit({ kind: 'lives', target: t.id, n: this.lives[t.id] });
    if (this.lives[t.id] === 0) { t.out = true; sim.emit({ kind: 'out', target: t.id }); }
    const alive = [...sim.bodies.values()].some((b) => b.team === 'heroes' && !b.out && !b.hidden);
    if (!alive) this.win('jefe');
  }
  snapshot() {
    const boss = this.sim.bodies.get(this.bossId);
    return { ...super.snapshot(), bo: this.bossId, bh: boss ? Math.ceil(boss.hp) : 0, bm: boss?.maxHp || 0, lv: this.lives };
  }
}

function r(v) { return Math.round(v * 100) / 100; }
