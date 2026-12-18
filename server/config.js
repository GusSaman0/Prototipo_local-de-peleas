// Constantes del servidor y del juego. Ajusta aquí el "feel" sin tocar la lógica.
export const config = {
  port: Number(process.env.PORT) || 3000,
  hostIp: process.env.HOST_IP || null,          // fuerza la IP del QR si la detección falla
  minPlayers: Number(process.env.MIN_PLAYERS) || 1,   // 1 = se puede probar solo (con muñeco de práctica)
  maxPlayers: 12,
  map: process.env.MAP || 'prueba',

  tickRate: 60,          // simulación (Hz)
  snapshotRate: 30,      // envío de estado a la pantalla (Hz)

  input: {
    seqGap: 0.4,         // s máximo entre un botón y el siguiente de una secuencia ("A+B" = A y luego B)
    holdThreshold: 0.25, // s: soltar antes = golpe normal; mantener más = ataque cargado ("mantener B")
    holdMax: 1.0,        // s: carga máxima (se suelta sola)
    maxBuffer: 8,        // pulsaciones recordadas
  },

  // Tipos de ataque. Todos se esquivan con la voltereta (Y) o moviéndose. "golpe" es físico (contraataque y
  // escudo elástico lo devuelven); la guardia frena "proyectil" en el aire. Un movimiento con "interrumpe": true
  // cancela cargas y guardias.
  attackTypes: {
    golpe: { physical: true },
    proyectil: {},
    area: {},
  },

  // Esquiva universal (botón Y): voltereta corta hacia donde apunta la rueda (hacia atrás si no se toca).
  dodge: {
    iframes: 0.3,                                     // s de invulnerabilidad desde que empieza
    duration: 0.3,                                    // s que dura la voltereta
    distance: (movilidad) => 3 * (0.7 + 0.06 * movilidad),   // m (Movilidad 5 = 3 m, 10 = 3.9 m)
    cooldown: (movilidad) => 1.5 * (1.3 - 0.06 * movilidad), // s (Movilidad 5 = 1.5 s, 10 = 1.05 s)
    groundOnly: true,
  },

  physics: {
    gravity: -32,
    maxFallSpeed: -30,
    groundAccel: 70,
    airAccel: 22,
    friction: 10,        // frenado de objetos en el suelo
    stepHeight: 0.35,    // altura que se sube sin saltar
  },

  // Conversión de stats 1-10 del JSON a números de juego.
  stats: {
    damage: (fuerza) => 4 + 1.2 * fuerza,
    speed: (velocidad) => 3 + 0.5 * velocidad,
    resist: (resistencia) => 0.03 * resistencia,          // reducción de daño
    jump: (movilidad) => 7 + 0.5 * movilidad,
    airControl: (movilidad) => 0.3 + 0.06 * movilidad,
    mobility: (movilidad) => 0.6 + 0.06 * movilidad,       // multiplica distancias de impulsos
    reach: (alcance) => 0.7 + 0.1 * alcance,               // largo del golpe (m, desde el borde del cuerpo)
    range: (alcance) => 0.6 + 0.06 * alcance,              // multiplica alcance de proyectiles
    pushPower: (fuerza) => 20 + 2 * fuerza,                // para empujar y cargar objetos
  },

  combat: {
    punch: { windup: 0.05, active: 0.1, recovery: 0.16, cooldown: 0.2 },
    knockback: 6,
    hitStun: 0.22,
    knockdownTime: 1.2,
    slowFactor: 0.5,
    respawnTime: 3,
    defaultCooldown: 1,
    heavyMultiplier: 2.5,   // daño extra de golpes fuertes contra edificios (si el objeto no define el suyo)
    damageLogWindow: 4,     // s de daño recibido que se recuerdan (explosión cinética de Black Panther)
  },

  passive: {
    senseLead: 0.3,         // s que dura la señal del sentido arácnido
  },

  interact: {
    range: 1.1,          // m desde el borde del cuerpo
    webRange: 11,
    stretchRange: 6,       // brazo largo de Mr. Fantástico
    vaultRange: 5,         // salto a postes/paredes de Black Panther
    plateWeight: 25,       // peso mínimo para activar una placa de presión
    shieldOnPlate: 8,      // s que el escudo del Capitán se queda en la placa
    webCone: 0.75,       // cos del ángulo máximo para apuntar con telaraña
    throwSpeed: 13,
    carrySpeedFactor: 0.75,
    dragSpeedFactor: 0.45,
  },
};
