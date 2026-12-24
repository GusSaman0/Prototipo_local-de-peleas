// Equipos: en modos por equipos cada cuerpo tiene b.team. Sin equipos todos son rivales.
export function sameTeam(sim, a, b) {
  return !!(a && b && a !== b && a.team && a.team === b.team);
}

// ¿t es un rival válido para b? (sirve para apuntar, zonas y búsquedas de objetivo)
export function isEnemy(sim, b, t) {
  if (t === b) return false;
  // Controlado por Venom: ataca a todos menos a Venom y a su equipo.
  const ctl = b.controlledBy != null && sim.bodies.get(b.controlledBy);
  if (ctl) return t !== ctl && !sameTeam(sim, ctl, t);
  return !sameTeam(sim, b, t);
}
