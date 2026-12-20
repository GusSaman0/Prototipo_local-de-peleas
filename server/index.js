// Punto de entrada: servidor HTTP (Express) + WebSocket en la red local.
import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { config } from './config.js';
import { loadCharacters } from './characters.js';
import { buildAudioManifest } from './audio.js';
import { loadObjectTypes } from './objects.js';
import { loadMap } from './maps.js';
import { Room } from './Room.js';
import { attachNetwork } from './net.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const app = express();
app.use(express.static(path.join(ROOT, 'public')));
app.use('/shared', express.static(path.join(ROOT, 'shared')));
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules', 'three', 'build')));
app.use('/vendor/three-addons', express.static(path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm')));
app.get('/', (_req, res) => res.redirect('/display/'));
app.get('/play', (req, res) => res.redirect(`/controller/${req.url.slice(5)}`));

const ip = config.hostIp || lanIp();
const joinUrl = `http://${ip}:${config.port}/controller/`;

const objectTypes = loadObjectTypes();
const characters = loadCharacters();
const audioManifest = buildAudioManifest(characters.characters);
const room = new Room({
  characters,
  objectTypes,
  map: loadMap(config.map, objectTypes),
  config,
  joinUrl,
  qr: (url) => QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#000000', light: '#ffffff' } }),
});
await room.init();

const server = http.createServer(app);
attachNetwork(server, room);

server.listen(config.port, '0.0.0.0', () => {
  console.log('\n  Juego de peleas – prototipo Fase 6');
  console.log(`  Pantalla principal:  http://localhost:${config.port}/`);
  console.log(`  Unirse (teléfono):   ${room.joinUrl}`);
  console.log(`  Audio: ${audioManifest.total - audioManifest.faltan}/${audioManifest.total} archivos (lista en public/assets/audio/audio_manifest.json)`);
  console.log(`  Sala: ${room.code}   Mín. jugadores: ${config.minPlayers}\n`);
  if (ip === 'localhost') console.log('  ⚠ No se detectó IP de red local. Usa HOST_IP=192.168.x.x npm start\n');
});

// Elige la IPv4 privada más probable (WiFi/Ethernet), evitando adaptadores virtuales.
function lanIp() {
  const candidates = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      let score = 0;
      if (/^192\.168\./.test(a.address)) score += 3;
      else if (/^10\./.test(a.address)) score += 2;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(a.address)) score += 1;
      if (/vbox|vmware|virtual|docker|veth|br-|hyper-v|wsl|vethernet|utun|tailscale|zerotier/i.test(name)) score -= 5;
      if (/wi-?fi|wlan|wl|en0|eth|ethernet/i.test(name)) score += 1;
      candidates.push({ address: a.address, score });
    }
  }
  candidates.sort((x, y) => y.score - x.score);
  return candidates[0]?.address || 'localhost';
}
