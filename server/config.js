// Constantes del servidor y del juego. Ajusta aquí el "feel" sin tocar la lógica.
export const config = {
  port: Number(process.env.PORT) || 3000,
  hostIp: process.env.HOST_IP || null,          // fuerza la IP del QR si la detección falla
  minPlayers: Number(process.env.MIN_PLAYERS) || 2,
  maxPlayers: 12,

  tickRate: 60,          // simulación (Hz)
  snapshotRate: 30,      // envío de estado a la pantalla (Hz)
  reconnectGraceMs: 60_000,

  physics: {
    gravity: -38,
    maxFallSpeed: -28,
    groundAccel: 60,     // m/s² para alcanzar la velocidad objetivo en suelo
    airAccel: 30,
    crouchSpeedFactor: 0,
    blockSpeedFactor: 0.25,
  },

  combat: {
    windup: 0.07,        // s antes de que el golpe sea activo
    active: 0.12,        // s que el golpe puede conectar
    recovery: 0.16,      // s después del golpe
    cooldown: 0.4,       // s mínimo entre golpes
    range: 1.1,          // largo de la caja de golpe (m)
    hitHeight: 0.9,      // alto de la caja de golpe (m)
    knockback: 7,        // empuje horizontal base (escala con fuerza/10)
    knockUp: 6,
    blockFactor: 0.2,    // multiplicador de daño al bloquear de frente
    hitStun: 0.25,
    respawnTime: 3,
  },
};
