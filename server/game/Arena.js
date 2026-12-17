// Arena libre: suelo plano + plataformas atravesables desde abajo.
// El ancho crece con el número de jugadores para que 12 quepan sin amontonarse.

export function createArena(playerCount) {
  const width = Math.round(Math.min(48, Math.max(24, 18 + playerCount * 2.5)));
  const half = width / 2;
  return {
    id: 'arena',
    width,
    groundY: 0,
    minX: -half,
    maxX: half,
    platforms: [
      { x: -width * 0.27, y: 3.2, w: Math.max(5, width * 0.18) },
      { x: width * 0.27, y: 3.2, w: Math.max(5, width * 0.18) },
      { x: 0, y: 6.2, w: Math.max(6, width * 0.22) },
    ],
  };
}

export function spawnPoint(arena, index, total) {
  const usable = arena.width - 4;
  const x = total <= 1 ? 0 : -usable / 2 + (usable * index) / (total - 1);
  return { x, y: 4 };
}
