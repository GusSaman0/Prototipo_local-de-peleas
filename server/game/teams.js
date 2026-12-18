// Equipos: en modos por equipos cada cuerpo tiene b.team. Sin equipos todos son rivales.
export function sameTeam(sim, a, b) {
  return !!(a && b && a !== b && a.team && a.team === b.team);
}

// ¿t es un rival válido para b? (sirve para apuntar, zonas y búsquedas de objetivo)
export function isEnemy(sim, b, t) {
  return t !== b && !sameTeam(sim, b, t);
}
