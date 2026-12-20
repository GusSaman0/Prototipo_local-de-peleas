// Deadpool: regeneración, bombas colocables (máximo en config.explosive), autodestrucción y su final que tapa la pantalla.
import { explode, ko } from '../combat.js';
import { mine } from '../abilities/areas.js';

// Pasiva genérica: recupera vida por segundo (params.perSec; si no, config.regen).
export const regeneration = {
  onTick(sim, b, dt, params) {
    const c = sim.cfg.regen;
    const pause = params?.pauseAfterHit ?? c.pauseAfterHit;
    if (b.hp >= b.maxHp) return;
    if (pause > 0 && b.damageLog.length && sim.time - b.damageLog[b.damageLog.length - 1].t < pause) return;
    b.hp = Math.min(b.maxHp, b.hp + (params?.perSec ?? c.perSec) * dt);
  },
};

// Y+Y: saca un explosivo y lo deja (o lo pega a un barril/caja). Máximo config.explosive.maxActive a la vez.
export const placeBomb = {
  start(sim, b, params, move, cmd) {
    const mine_ = sim.areas.filter((a) => a.shape === 'mine' && a.owner === b.id);
    if (mine_.length >= (params.maxActive ?? sim.cfg.explosive.maxActive)) { sim.emit({ kind: 'blocked', target: b.id, why: 'bombas' }); return false; }
    return mine.start(sim, b, params, move, cmd);
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur; },
};

// X+Y+X: se vuelve explosivo. Daña en área y cae (cuenta como muerte, nadie gana el KO). Reglas por modo en config.
export const selfDestruct = {
  start(sim, b, params) {
    const rules = sim.cfg.explosive.selfDestruct.perMode[sim.modeId] || {};
    if (b.boss && rules.bossCanUse === false) { sim.emit({ kind: 'blocked', target: b.id, why: 'jefe' }); return false; }
    b.action = { type: 'fuse', t: 0, dur: params.castTime ?? 0.7, lockMove: true, noCancel: true };
    sim.emit({ kind: 'fuse', target: b.id });
    return true;
  },
  update(sim, b, act, dt, params) {
    act.t += dt;
    if (act.t < act.dur) return false;
    const rules = sim.cfg.explosive.selfDestruct.perMode[sim.modeId] || {};
    explode(sim, b.x, b.y + 1, b.z, params.radius ?? 4, params.damage ?? 40, b, { sparesOwner: true, knockdownChance: params.knockdownChance ?? 0.6, color: params.color || '#ff1e1e', categoria: 'explosivo' });
    b.action = null;
    sim.emit({ kind: 'selfDestruct', target: b.id });
    ko(sim, b, b);
    b.respawnT += rules.respawnExtra ?? 0;
    return true;
  },
};

// Final: una imagen tapa la pantalla principal unos segundos. Una vez por vida y con espera global (config.screenCover).
export const screenCover = {
  start(sim, b, params) {
    const c = sim.cfg.screenCover;
    if (c.oncePerLife && b.coverUsed) { sim.emit({ kind: 'blocked', target: b.id, why: 'unaVez' }); return false; }
    if (sim.lastCover != null && sim.time - sim.lastCover < c.globalGap) { sim.emit({ kind: 'blocked', target: b.id, why: 'espera' }); return false; }
    b.coverUsed = true;
    sim.lastCover = sim.time;
    sim.emit({ kind: 'screenCover', by: b.id, target: b.id, image: params.image || c.image, duration: params.duration ?? c.duration, text: params.text || '' });
    b.action = { type: 'cast', t: 0, dur: 0.5, moveFactor: 0.5 };
    return true;
  },
  update(sim, b, act, dt) { act.t += dt; return act.t >= act.dur; },
};
