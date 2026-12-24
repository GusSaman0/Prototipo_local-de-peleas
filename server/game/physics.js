// Física simple en el plano XZ con salto en Y.
// Jugadores = cilindros (radio + alto). Objetos medianos y grandes = cajas alineadas a los ejes (AABB).

export const EPS = 1e-4;

// Objetos que bloquean el paso de jugadores y de otros objetos.
export function isSolid(o) {
  return !o.dead && !o.carriedBy && o.type.size !== 'small' && !o.type.plate && !(o.type.gate && o.open);
}

// Empuje mínimo para sacar un círculo (x,z,r) de una caja; null si no se tocan.
export function circleBoxPush(x, z, r, o) {
  const hw = o.type.w / 2, hd = o.type.d / 2;
  const cx = Math.max(o.x - hw, Math.min(x, o.x + hw));
  const cz = Math.max(o.z - hd, Math.min(z, o.z + hd));
  let dx = x - cx, dz = z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 > r * r) return null;
  if (d2 > EPS) {
    const d = Math.sqrt(d2);
    return { x: (dx / d) * (r - d), z: (dz / d) * (r - d) };
  }
  // Centro dentro de la caja: salir por el lado más cercano.
  const px = hw + r - Math.abs(x - o.x), pz = hd + r - Math.abs(z - o.z);
  return px < pz ? { x: Math.sign(x - o.x || 1) * px, z: 0 } : { x: 0, z: Math.sign(z - o.z || 1) * pz };
}

// Distancia del punto al borde de la caja en XZ (0 si está dentro).
export function distToBox(x, z, o) {
  const hw = o.type.w / 2, hd = o.type.d / 2;
  const dx = Math.max(0, Math.abs(x - o.x) - hw);
  const dz = Math.max(0, Math.abs(z - o.z) - hd);
  return Math.hypot(dx, dz);
}

// Altura del suelo bajo (x,z): 0 o la parte de arriba de una caja sobre la que se puede estar.
export function groundAt(sim, x, z, r, y, ignore = null) {
  let g = 0;
  const step = sim.cfg.physics.stepHeight;
  for (const o of sim.objects.values()) {
    if (o === ignore || !isSolid(o)) continue;
    const top = o.y + o.type.h;
    if (top > y + step) continue;
    if (Math.abs(x - o.x) <= o.type.w / 2 + r * 0.3 && Math.abs(z - o.z) <= o.type.d / 2 + r * 0.3) g = Math.max(g, top);
  }
  return g;
}

export function clampToMap(sim, e, r) {
  const hw = sim.map.width / 2 - r, hd = sim.map.depth / 2 - r;
  if (e.x < -hw) { e.x = -hw; e.vx = Math.max(0, e.vx); }
  if (e.x > hw) { e.x = hw; e.vx = Math.min(0, e.vx); }
  if (e.z < -hd) { e.z = -hd; e.vz = Math.max(0, e.vz); }
  if (e.z > hd) { e.z = hd; e.vz = Math.min(0, e.vz); }
}

// Integra un jugador y resuelve colisiones con objetos (los movibles se empujan según su peso).
export function moveBody(sim, b, dt) {
  const ph = sim.cfg.physics;
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  b.bump = false;   // chocó con algo fijo (para el daño por choque, "slam")
  b.bumpObj = null; b.bumpN = null;   // pared fija con la que chocó y su normal (Spiderman se pega a ella)

  for (const o of sim.objects.values()) {
    if (!isSolid(o)) continue;
    if (b.y >= o.y + o.type.h - 0.05 || b.y + b.ch.height <= o.y) continue;
    const push = circleBoxPush(b.x, b.z, b.ch.radius, o);
    if (!push) continue;
    if (o.type.movable) {
      const power = b.pushPower * (b.action?.type === 'dash' ? 3 : 1);
      const share = power / (power + o.type.weight);
      o.x -= push.x * share;
      o.z -= push.z * share;
      b.x += push.x * (1 - share);
      b.z += push.z * (1 - share);
      o.moved = true;
      if (share < 0.3) b.bump = true;
    } else {
      b.x += push.x;
      b.z += push.z;
      b.bump = true;
      const pl = Math.hypot(push.x, push.z);
      if (pl > 1e-6) { b.bumpObj = o; b.bumpN = { x: push.x / pl, z: push.z / pl }; }
    }
  }

  if (!b.gliding && !b.flight) b.vy = Math.max(ph.maxFallSpeed, b.vy + ph.gravity * dt);
  const prevY = b.y;
  b.y += b.vy * dt;
  const bx = b.x, bz = b.z;
  clampToMap(sim, b, b.ch.radius);
  if (bx !== b.x || bz !== b.z) b.bump = true;   // borde del mapa

  const g = groundAt(sim, b.x, b.z, b.ch.radius, Math.max(prevY, b.y));
  b.groundY = g;
  if (b.y <= g + EPS && b.vy <= 0) {
    b.y = g;
    b.vy = 0;
    b.onGround = true; b.airJumps = 0;
  } else {
    b.onGround = false;
  }
}

// Separa jugadores que se encimaron (círculos).
export function separateBodies(sim) {
  const list = [...sim.bodies.values()].filter((b) => !b.ko && !b.hidden);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], c = list[j];
      if (Math.abs(a.y - c.y) > 1.2) continue;
      const dx = c.x - a.x, dz = c.z - a.z;
      const min = a.ch.radius + c.ch.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 0.01;
      const push = (min - d) / 2;
      const nx = d2 > EPS ? dx / d : 1, nz = d2 > EPS ? dz / d : 0;
      a.x -= nx * push; a.z -= nz * push;
      c.x += nx * push; c.z += nz * push;
    }
  }
}
