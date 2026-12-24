// Capa de red: recibe mensajes WebSocket, identifica el rol y los despacha a la sala.
import { WebSocketServer } from 'ws';
import { MSG } from '../shared/protocol.js';

const MAX_MSG_BYTES = 2048;
const PING_MS = 4000;

export function attachNetwork(server, room) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG_BYTES });

  wss.on('connection', (ws, req) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    let role = null;
    let player = null;

    ws.on('message', (data) => {
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m.t !== 'string') return;

      if (!role) {
        if (m.t !== MSG.HELLO) return;
        if (m.role === 'display') {
          role = 'display';
          room.usePublicHost(req).catch(() => {}).finally(() => room.addDisplay(ws));
        } else if (m.role === 'controller') {
          const res = room.joinController(ws, m);
          if (res.error) return ws.send(JSON.stringify({ t: MSG.ERROR, code: res.error, message: res.message }));
          role = 'controller';
          player = res.player;
        }
        return;
      }

      if (role === 'display') room.onDisplayMessage(ws, m);
      else room.onControllerMessage(player, m);
    });

    ws.on('close', () => {
      if (role === 'display') room.removeDisplay(ws);
      else if (player && room.players.has(player.id)) room.disconnectController(player, ws);
    });
  });

  // Detecta teléfonos que se durmieron o perdieron WiFi sin cerrar el socket.
  const interval = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, PING_MS);
  wss.on('close', () => clearInterval(interval));
  return wss;
}
