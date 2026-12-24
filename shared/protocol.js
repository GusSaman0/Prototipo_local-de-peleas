// Protocolo compartido entre servidor, pantalla y teléfonos.
// Todos los mensajes son JSON: { t: <tipo>, ...datos }

export const MSG = {
  // cliente -> servidor
  HELLO: 'hello',          // { role: 'display' } | { role: 'controller', room, name, playerId?, token? }
  SELECT: 'select',        // { characterId }
  READY: 'ready',          // { ready: bool }
  INPUT: 'input',          // { mx, my, a, b, x, y }   (mx,my en -1..1, arriba = +1)
  LEAVE: 'leave',          // el jugador sale de la sala (teléfono)
  MODE: 'mode',            // { mode, dummy?: { characterId, behavior } } (solo pantalla)
  PAUSE: 'pause',          // { paused: bool }         (solo pantalla)
  TO_LOBBY: 'toLobby',     //                          (solo pantalla)
  KICK: 'kick',            // { playerId }             (solo pantalla)
  PING: 'ping',            // { c } -> el servidor contesta PONG con el mismo c (medir latencia)

  // servidor -> cliente
  WELCOME: 'welcome',      // controller: { playerId, token, characters } | display: { room, joinUrl, qr, characters, modes }
  ERROR: 'error',          // { code, message }
  ROOM: 'room',            // { phase, paused, mode, minPlayers, players: [...] }
  MATCH: 'match',          // { mode, map, objectTypes } al iniciar partida
  STATE: 'state',          // { st, p: jugadores, o: objetos, j: proyectiles, ar: zonas } a frecuencia fija
  EVENT: 'event',          // { kind: 'hit' | 'ko' | 'respawn' | 'move' | 'heal' | ... }
  PONG: 'pong',            // { c }
  REMOVED: 'removed',      // { reason: 'kick' | 'leave' } -> el teléfono vuelve a la pantalla de ingreso
};

export const PHASE = {
  LOBBY: 'lobby',   // selección de personaje
  MODE: 'mode',     // todos listos: la pantalla elige modo
  MATCH: 'match',   // en partida (puede estar en pausa)
};

export const MODES = [
  { id: 'arena', name: 'Arena libre', desc: 'Todos contra todos en el mapa de prueba. Reapareces a los 3 s. Sin ganador.' },
  { id: 'equipos', name: 'Combate en equipos', desc: 'Equipos de 3 (se reparten solos). Sin fuego amigo. Gana el primer equipo en llegar a 15 KOs.', teams: true },
  { id: 'jefe', name: 'Modo jefe', desc: 'Un jugador al azar es el jefe: más grande, con mucha más vida y más fuerza. Los demás tienen 3 vidas cada uno para derrotarlo. Si caen todos, gana el jefe.', teams: true, minPlayers: 2 },
  { id: 'misiones', name: 'Misión: Ultron', desc: 'Cooperativo (1 a 12). Resistan 3 oleadas de drones en la ciudad industrial y derroten a Ultron. Cada héroe tiene 3 vidas.', teams: true, map: 'ciudad-reactor' },
  { id: 'bandera', name: 'Captura la bandera', desc: '2 equipos. Toma la bandera rival y llévala a tu base con la tuya en casa. Gana quien capture 3. Portándola no puedes volar, teletransportarte ni usar impulsos.', teams: true },
];
