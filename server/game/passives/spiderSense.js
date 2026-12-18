// Sentido arácnido: antes de que un ataque alcance a Spiderman, una señal visual aparece (y el teléfono vibra)
// solo un porcentaje de las veces (por defecto 60 %). Cada amenaza se evalúa una sola vez.
// Amenazas: golpes cuerpo a cuerpo en preparación cerca y de frente, proyectiles que llegarán pronto,
// minas/bombas por explotar cerca y ataques en picada que caen cerca.

const MELEE = new Set(['punch', 'sweep', 'charge', 'dash', 'grab', 'dive', 'dance']);

export const spiderSense = {
  init(sim, b) { b.passive.seen = new Map(); },

  onTick(sim, b, dt, params = {}) {
    const chance = params.chance ?? 0.6;
    const lead = params.lead ?? 0.35;
    const seen = b.passive.seen;
    const consider = (key) => {
      if (seen.has(key)) return;
      seen.set(key, sim.time);
      if (Math.random() < chance) {
        b.status.cue = sim.cfg.passive.senseLead;
        sim.emit({ kind: 'sense', target: b.id });
      }
    };

    for (const a of sim.bodies.values()) {
      if (a === b || a.ko || a.hidden || !a.action || !MELEE.has(a.action.type)) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d > 4 || d < 0.01) continue;
      if ((dx * a.face.x + dz * a.face.z) / d < 0.3) continue;
      consider(`a${a.id}:${a.action.uid}`);
    }
    for (const p of sim.projectiles) {
      if (p.owner === b.id) continue;
      const rx = b.x - p.x, rz = b.z - p.z;
      const sp = Math.hypot(p.vx, p.vz) || 1;
      const along = (rx * p.vx + rz * p.vz) / sp;           // distancia a lo largo de la trayectoria
      if (along < 0 || along / sp > lead) continue;
      const lateral = Math.abs(rx * p.vz - rz * p.vx) / sp;
      if (lateral > b.ch.radius + 0.8) continue;
      consider(`p${p.uid}`);
    }
    for (const ar of sim.areas) {
      if (ar.owner === b.id || ar.shape !== 'mine' && ar.shape !== 'mark') continue;
      if (ar.fuse - ar.t > lead) continue;
      if (Math.hypot(b.x - ar.x, b.z - ar.z) > ar.radius + b.ch.radius) continue;
      consider(`m${ar.uid}`);
    }
    // Limpia amenazas viejas
    for (const [k, t] of seen) if (sim.time - t > 5) seen.delete(k);
  },
};
