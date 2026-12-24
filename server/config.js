// Constantes del servidor y del juego. Ajusta aquí el "feel" sin tocar la lógica.
export const config = {
  port: process.env.PORT || 3000,                // número, o ruta de socket en algunos hostings
  publicUrl: process.env.PUBLIC_URL || null,     // URL pública (https://dominio) si el juego se publica en internet
  hostIp: process.env.HOST_IP || null,          // fuerza la IP del QR si la detección falla
  minPlayers: Number(process.env.MIN_PLAYERS) || 1,   // 1 = se puede probar solo (con muñeco de práctica)
  maxPlayers: 12,
  map: process.env.MAP || 'prueba',

  tickRate: 60,          // simulación (Hz)
  snapshotRate: 30,      // envío de estado a la pantalla (Hz)

  // Controles 2 (Fase 7, personajes con "controles": 2): A salto, B ataque, X guardia, Y acción.
  v2: {
    walkFactor: 0.45,          // Y mantenido + palanca = caminar
    chainGap: 0.8,             // s entre B y B para seguir la cadena de golpes básicos
    guard: { base: 0.45, perDefense: 0.045, moveFactor: 0.15, maxTime: 8 },   // reducción = base + 0.045 x defensa
    hpScale: 8,                // la vida de las fichas nuevas (1000, 1800...) se divide entre esto para el juego
  },

  input: {
    seqGap: 0.4,         // s máximo entre un botón y el siguiente de una secuencia ("A+B" = A y luego B)
    holdThreshold: 0.25, // s: soltar antes = golpe normal; mantener más = ataque cargado ("mantener B")
    holdMax: 1.0,        // s: carga máxima (se suelta sola)
    maxBuffer: 14,
    spinTurn: 1.6 * Math.PI,   // controles 2: ángulo que hay que girar la palanca para "mantener + girar"       // pulsaciones recordadas (el final de Deadpool es de 12 botones)
    // Si las últimas pulsaciones (más largas que un combo corto) son el inicio de un combo más largo, el corto NO
    // sale: así A›A›A›A›X›X (Tormenta) no dispara A›X a mitad y X›B›Y›B›Y (Ghost Rider) no dispara B›Y.
    longerComboWins: true,
    // A (saltar) y X (interactuar) tampoco hacen su acción simple si continúan un combo de 2+ botones (igual que Y).
    suppressSimpleInCombo: ['A', 'X', 'Y'],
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
    // Personajes muy lentos (Movilidad <= maxMovilidad): paso lateral corto en vez de voltereta y enfriamiento largo.
    slow: { maxMovilidad: 4, distanceMul: 0.6, cooldownMul: 1.7, iframes: 0.22 },
  },

  // Categorías de daño (además del tipo golpe/proyectil/area). Un personaje con la pasiva "inmunidad" ignora las que liste.
  damageCategories: ['fisico', 'psiquico', 'fuego', 'electrico', 'explosivo'],

  // Peso/tamaño para agarrar y lanzar jugadores. Cada JSON trae "peso" (si no, se deduce de vida y resistencia).
  // Alguien puede levantar a otro si clase(objetivo) <= "levanta" del que agarra (Juggernaut levanta hasta "pesado").
  weight: {
    classes: { ligero: 1, medio: 2, pesado: 3, coloso: 4 },
    guess: (stats) => (stats.vida >= 220 && stats.resistencia >= 9 ? 'coloso' : stats.vida >= 190 || stats.resistencia >= 8 ? 'pesado' : stats.vida <= 140 ? 'ligero' : 'medio'),
    defaultLift: 'medio',          // si el JSON no dice "levanta"
  },

  // Fuerza bruta: embestidas que rompen cosas, choques contra obstáculos, cargar jugadores.
  heavy: {
    breakArmored: { types: ['pilar', 'poste', 'compuerta'], respawn: 30 },   // lo que solo rompe "rompeBlindados"
    slam: { damage: 10, stun: 0.8, minSpeed: 5, window: 0.6 },              // empujado contra una pared/objeto
    carryBody: { maxTime: 3, moveFactor: 0.8, throwSpeed: 14, allyThrowUp: 13, allyThrowForward: 7, escapeInvuln: 0.4 },
    downTime: 1.2,                 // derribo forzado por defecto (s)
  },

  // Reflejo (La Mole Y+B): durante la ventana devuelve todo el daño recibido.
  reflect: { window: 1.2, damageMul: 1.0, moveFactor: 0 },

  // Explosivos de Deadpool y su autodestrucción. Reglas por modo.
  explosive: {
    maxActive: 2,                  // bombas colocadas a la vez por jugador
    selfDestruct: {
      perMode: {
        arena: { respawnExtra: 0 },           // cuenta como muerte, no da KO a nadie
        equipos: { respawnExtra: 1 },         // no da punto al rival (no hay asesino)
        bandera: { respawnExtra: 2 },         // suelta la bandera; tarda 2 s más en volver
        jefe: { respawnExtra: 0, bossCanUse: false },   // un héroe gasta una vida; el jefe no puede usarla
      },
    },
  },

  // Efecto que tapa la pantalla principal (final de Deadpool). Una vez por vida y con espera global entre usos.
  screenCover: { duration: 4, globalGap: 25, oncePerLife: true, image: '/assets/fx/deadpool_pantalla.png' },

  // Formas (Antorcha Humana): HUMANA en el piso, FUEGO al volar. Lo que cambia en fuego se define en su JSON.
  forms: { announceChange: true },

  // Estados alterados. El teléfono del afectado muestra un aviso (hielo, fuego, raíces, lento).
  status: {
    freeze: { blocksAct: true, blocksMove: true, endsFlight: true, blocksTeleport: true },   // congelado
    root: { blocksAct: true, blocksMove: true, endsFlight: true, blocksTeleport: true },    // inmovilizado
    burn: { tick: 0.5, damagePerTick: 2 },                                                  // en llamas
    barrierKeepsWhenFrozen: true,   // la barrera/escudo sigue absorbiendo daño aunque estés congelado
  },

  // Vuelo temporal (Electro A+A, Rogue A+X, Tormenta A+X). Cada movimiento puede cambiar duración/altura/velocidad.
  flight: { height: 2.6, speedMul: 1.15, duration: 3, riseSpeed: 6, attackWhileFlying: true },

  // Teletransporte (Nightcrawler): se detiene antes de paredes/objetos sólidos y del borde del mapa.
  teleport: { step: 0.25, margin: 0.2 },

  // Carga acumulativa (Electro): se gana al golpear, potencia los movimientos con "usaCarga".
  energy: { max: 5, perHit: 1, decayAfter: 6, decayPerSec: 0.5, damagePerStack: 0.12 },

  // Equipos (modos "equipos" y "bandera").
  teams: {
    size: 3,                       // jugadores por equipo
    friendlyFire: false,
    list: [
      { id: 'rojo', name: 'Rojo', color: '#e63946' }, { id: 'azul', name: 'Azul', color: '#3a86ff' },
      { id: 'verde', name: 'Verde', color: '#2a9d8f' }, { id: 'amarillo', name: 'Amarillo', color: '#ffb703' },
    ],
    koToWin: 15,                   // combate en equipos: KOs del equipo para ganar
  },
  // Modo jefe: un jugador (al azar) contra todos.
  boss: {
    teams: [{ id: 'jefe', name: 'Jefe', color: '#9d4edd' }, { id: 'heroes', name: 'Héroes', color: '#3a86ff' }],
    hpBase: 1.5,                   // vida del jefe = vida del personaje × (hpBase + hpPerHero × héroes)
    hpPerHero: 1.0,
    damageMul: 1.5,                // daño que hace el jefe
    knockbackTaken: 0.35,          // empuje que recibe (fracción)
    stunTaken: 0.4,                // aturdimiento que recibe (fracción)
    knockdownTaken: 0.2,           // probabilidad de derribo que recibe (fracción)
    freezeTaken: 0.5,              // duración de congelado/enraizado que recibe (fracción)
    scale: 1.4,                    // tamaño visual
    heroLives: 3,                  // vidas de cada héroe; sin vidas queda fuera
  },
  // Modo misiones: oleadas de máquinas y Ultron como jefe final. Se escala con la cantidad de héroes.
  mission: {
    teams: [{ id: 'heroes', name: 'Héroes', color: '#3a86ff' }, { id: 'maquinas', name: 'Máquinas', color: '#ef233c' }],
    heroLives: 3,
    pause: 4,                      // s entre oleadas
    maxAlive: 14,                  // máquinas a la vez (rendimiento); el resto entra como refuerzo
    // Cada oleada: cuántos de cada tipo con 1 héroe, más "porHeroe" por cada héroe extra.
    waves: [
      { dron: 3, 'dron-tirador': 0, porHeroe: { dron: 1 } },
      { dron: 4, 'dron-tirador': 2, porHeroe: { dron: 1, 'dron-tirador': 0.5 } },
      { dron: 5, 'dron-tirador': 3, porHeroe: { dron: 1.5, 'dron-tirador': 1 } },
    ],
    boss: { id: 'ultron', hpBase: 1.0, hpPerHero: 0.6, escort: { every: 14, dron: 2, 'dron-tirador': 1 } },
    meca: { id: 'meca', hpBase: 1.0, hpPerHero: 0.5, delay: 3 },   // segunda fase: al caer Ultron entra el meca
  },
  ctf: {
    capturesToWin: 3,
    returnTime: 10,                // s que una bandera tirada tarda en volver sola
    pickRadius: 1.2,
    carrierSpeed: 0.85,            // multiplica la velocidad de quien la porta
    blockMovementAbilities: true,
    heavyCarrierSpeed: 0.75,       // pesos "pesado"/"coloso" con bandera (en vez de carrierSpeed)  // vuelo, teletransporte, sprint e impulsos bloqueados al portarla
    allowDodge: true,              // la voltereta (Y) sí se permite
    dropOnKnockdown: true,
    teleportDropsFlag: true,       // si un teletransporte automático (Nightcrawler A+Y) se activa, suelta la bandera
  },

  // Regeneración por defecto (pasiva "regeneracion"; cada JSON puede cambiar perSec).
  regen: { perSec: 3, pauseAfterHit: 0 },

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

  // Audio: suena en el TELÉFONO de cada jugador (su personaje), nunca en la pantalla. Frases con enfriamiento largo.
  audio: { phraseCooldown: 25, phraseChance: 0.35, effortChance: 0.6, hurtGap: 0.4 },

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
