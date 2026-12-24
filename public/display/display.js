// Pantalla principal: une red, UI y render.
import { MSG, PHASE } from '/shared/protocol.js';
import { Socket } from '/common/ws-client.js';
import { DisplayUI } from './ui.js';
import { Renderer } from './render.js';
import { loadRig } from '/common/rigged.js';

let room = null;
const infoById = new Map();


const ui = new DisplayUI({
  onMode: (mode, dummy) => socket.send({ t: MSG.MODE, mode, dummy }),
  onKick: (playerId) => socket.send({ t: MSG.KICK, playerId }),
  onPause: (paused) => socket.send({ t: MSG.PAUSE, paused }),
  onLobby: () => socket.send({ t: MSG.TO_LOBBY }),
});

const renderer = new Renderer(document.getElementById('canvas'), document.getElementById('plates'));

const socket = new Socket({
  onOpen: () => socket.send({ t: MSG.HELLO, role: 'display' }),
  onStatus: (s) => ui.connection(s === 'open'),
  onMessage: handle,
});

let scoreTimer = 0;

function handle(m) {
  switch (m.t) {
    case MSG.WELCOME:
      ui.setup(m);
      renderer.setCharacters(m.characters);
      // Precarga de los modelos jugables desde el lobby: al empezar la partida ya están listos.
      {
        const urls = m.characters.filter((c) => c.jugable !== false && c.modelo?.archivo).map((c) => c.modelo.archivo);
        urls.forEach((u) => loadRig(u));
        renderer.prewarm(urls, m.objectModels || []);
      }
      break;
    case MSG.ROOM:
      room = m;
      infoById.clear();
      for (const p of m.players) infoById.set(p.id, p);
      renderer.setPlayers(m.players);
      if (m.phase !== PHASE.MATCH && renderer.active) renderer.clearMatch();
      ui.renderRoom(m);
      break;
    case MSG.MATCH:
      renderer.buildMatch(m);
      break;
    case MSG.PONG: window.__pong?.(m.c); break;
    case MSG.STATE:
      renderer.pushSnapshot(m);
      if (performance.now() - scoreTimer > 500) { scoreTimer = performance.now(); ui.renderScore(m.p, infoById, m.m); }
      break;
    case MSG.EVENT: {
      renderer.onEvent(m);
      const who = (id) => infoById.get(id)?.name ?? '?';
      if (m.kind === 'wave') { ui.feed(m.meca ? '¡Llegó el meca de Ultron!' : m.boss ? '¡Llegó Ultron!' : `Oleada ${m.n} de ${m.of}`); break; }
      if ((m.kind === 'ko' || m.kind === 'respawn') && !infoById.has(m.target)) break;   // máquinas: sin aviso
      if (m.kind === 'ko') {
        const a = infoById.get(m.by)?.name;
        const b = infoById.get(m.target)?.name ?? '?';
        ui.feed(a ? `${a} noqueó a ${b}` : `${b} cayó`);
      } else if (m.kind === 'move' && m.key !== 'B' && infoById.has(m.target)) {
        ui.feed(`${infoById.get(m.target)?.name ?? '?'}: ${m.name} (${m.key})`);
      } else if (m.kind === 'terminal') {
        ui.feed(`${who(m.by)} activó la terminal`);
      } else if (m.kind === 'passive') {
        ui.feed(`${who(m.target)}: ${m.name}`);
      } else if (m.kind === 'counter') {
        ui.feed(`${who(m.target)} contraatacó a ${who(m.by)}`);
      } else if (m.kind === 'break' && m.size >= 3) {
        ui.feed('¡Un edificio se vino abajo!');
      } else if (m.kind === 'plate') {
        ui.feed(`${who(m.by)} activó la placa: compuerta abierta`);
      } else if (m.kind === 'trap') {
        ui.feed(`${who(m.target)} cayó en la telaraña de ${who(m.by)}`);
      } else if (m.kind === 'overload') {
        ui.feed(`${who(m.by)} sobrecargó un objeto`);
      } else if (m.kind === 'flag') {
        const tn = room?.teams?.find((t) => t.id === m.team)?.name ?? m.team;
        ui.feed(m.what === 'take' ? `${who(m.target)} tomó la bandera ${tn}` : m.what === 'capture' ? `¡${who(m.target)} capturó! Punto para ${tn}` : m.what === 'drop' ? `${who(m.target)} soltó la bandera` : `La bandera ${tn} volvió a su base`);
      } else if (m.kind === 'out') {
        ui.feed(`${who(m.target)} se quedó sin vidas`);
      } else if (m.kind === 'identity') {
        ui.feed(`${who(m.target)} ahora es ${m.name}`);
      } else if (m.kind === 'autoEvade') {
        ui.feed(`${who(m.target)} esquivó a ${who(m.by)}`);
      } else if (m.kind === 'screenCover') {
        showCover(m, who(m.by));
      } else if (m.kind === 'selfDestruct') {
        ui.feed(`${who(m.target)} se hizo explotar`);
      } else if (m.kind === 'reflect') {
        ui.feed(`${who(m.target)} le devolvió el golpe a ${who(m.by)}`);
      } else if (m.kind === 'throwBody') {
        ui.feed(m.ally ? `${who(m.target)} lanzó a ${who(m.by)} por los aires` : `${who(m.target)} azotó a ${who(m.by)}`);
      } else if (m.kind === 'immune') {
        ui.feed(`${who(m.target)} es inmune a eso`);
      } else if (m.kind === 'form' && m.form === 'fuego') {
        ui.feed(`${who(m.target)}: ¡Flamas, a mí!`);
      } else if (m.kind === 'drain') {
        ui.feed(`${who(m.by)} absorbió ${m.n} HP de ${who(m.target)}`);
      }
      break;
    }
  }
}

// Opciones de pantalla (se recuerdan en este navegador): avisos de arriba y marcador.
const OPTS_KEY = 'pantalla.opciones';
const opts = { feed: false, score: true, ...JSON.parse(localStorage.getItem(OPTS_KEY) || '{}') };
function applyOpts() {
  const g = document.getElementById('game');
  g.classList.toggle('no-feed', !opts.feed);
  g.classList.toggle('no-score', !opts.score);
  document.getElementById('optFeed').checked = opts.feed;
  document.getElementById('optScore').checked = opts.score;
  localStorage.setItem(OPTS_KEY, JSON.stringify(opts));
}
document.getElementById('optFeed').addEventListener('change', (e) => { opts.feed = e.target.checked; applyOpts(); });
document.getElementById('optScore').addEventListener('change', (e) => { opts.score = e.target.checked; applyOpts(); });
window.addEventListener('keydown', (e) => { if ((e.key === 't' || e.key === 'T') && !e.target.closest?.('input,select,textarea')) { opts.feed = !opts.feed; applyOpts(); } });
applyOpts();

window.addEventListener('keydown', (e) => {
  if (!room) return;
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
    if (room.phase === PHASE.MATCH) socket.send({ t: MSG.PAUSE, paused: !room.paused });
  } else if (e.key === 'Enter' && room.phase === PHASE.MODE) {
    const focused = document.activeElement?.dataset?.mode;
    if (!focused) socket.send({ t: MSG.MODE, mode: 'arena', dummy: ui.dummy() });
  }
});

// Final de Deadpool: imagen configurable que tapa la pantalla. Si no existe el archivo, queda el fondo de franjas.
let coverTimer = 0;
function showCover(m, name) {
  const el = document.getElementById('cover'), img = document.getElementById('coverImg');
  img.classList.remove('missing');
  img.onerror = () => img.classList.add('missing');
  img.src = m.image;
  document.getElementById('coverText').textContent = m.text || name;
  el.classList.add('on');
  clearTimeout(coverTimer);
  coverTimer = setTimeout(() => el.classList.remove('on'), (m.duration || 4) * 1000);
}

// Panel de diagnóstico (tecla D): cuadros por segundo, ping al servidor, retraso de interpolación y jitter de la red.
// Sirve para saber si lo que se traba es la PC (fps bajos) o el WiFi (jitter/ping altos).
{
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:50;font:12px/1.4 monospace;color:#fff;background:#000a;padding:6px 9px;border-radius:6px;display:none;white-space:pre';
  document.body.appendChild(el);
  let on = new URLSearchParams(location.search).has('debug'), ping = null;
  window.addEventListener('keydown', (e) => { if (e.key === 'd' || e.key === 'D') on = !on; });
  window.__pong = (c) => { ping = Math.round(performance.now() - c); };
  setInterval(() => {
    if (on) socket.send({ t: MSG.PING, c: performance.now() });
    el.style.display = on ? 'block' : 'none';
    if (!on) return;
    const s = renderer.stats();
    el.textContent = `fps ${s.fps}  resolución x${s.pr}\nping ${ping ?? '–'} ms\nretraso ${s.delay} ms  jitter ${s.jitter} ms`;
  }, 1000);
}
