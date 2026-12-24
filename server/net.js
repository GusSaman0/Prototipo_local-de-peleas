// Capa de red: recibe mensajes WebSocket, identifica el rol y los despacha a la sala.
import { WebSocketServer } from 'ws';
import { MSG } from '../shared/protocol.js';

const MAX_MSG_BYTES = 2048;
const PING_MS = 5000;
const MAX_MISSED = 2;   // pings sin respuesta antes de cortar (~10-15 s): un teléfono con WiFi lento no se cae

export function attachNetwork(server, room) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG_BYTES });

  wss.on('connection', (ws, req) => {
    ws.missed = 0;
    ws.on('pong', () => { ws.missed = 0; });

    let role = null;
    let player = null;

    ws.on('message', (data) => {
      ws.missed = 0;   // cualquier mensaje (los controles mandan cada 50 ms) cuenta como vivo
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

      if (m.t === MSG.PING) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: MSG.PONG, c: m.c })); return; }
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
      if (ws.missed >= MAX_MISSED) { ws.terminate(); continue; }
      ws.missed++;
      ws.ping();
    }
  }, PING_MS);
  wss.on('close', () => clearInterval(interval));
  return wss;
}
