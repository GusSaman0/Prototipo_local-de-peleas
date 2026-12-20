// Juggernaut: inmune a ataques psíquicos (pasiva "inmunidad") y fuerza bruta al interactuar (X):
// levantar jugadores (aliados o rivales que su peso permita), forzar compuertas y cargar objetos pesados casi sin frenarse.
// Las reglas genéricas de cargar jugadores viven en Simulation (heldBy / carryBody) para que otros personajes las usen.

// Pasiva genérica: ignora las categorías de daño listadas (config.damageCategories).
export const immunity = {
  init(sim, b, params) { b.immune = new Set(params?.categorias || ['psiquico']); },
};
