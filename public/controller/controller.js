// Teléfono: nombre, conexión/reconexión, y decide qué pantalla mostrar según la fase de la sala.
import { MSG, PHASE } from '/shared/protocol.js';
import { Socket } from '/common/ws-client.js';
import { CharacterSelect } from './select.js';
import { Gamepad } from './gamepad.js';

const $ = (id) => document.getElementById(id);
const roomCode = new URLSearchParams(location.search).get('room')?.toUpperCase() || '';
const STORE_KEY = `fight:${roomCode}`;

let creds = load();          // { playerId, token, name }
let me = null;
let joined = false;
let pendingName = null;

const select = new CharacterSelect({
  onSelect: (characterId) => socket.send({ t: MSG.SELECT, characterId }),
  onReady: (ready) => socket.send({ t: MSG.READY, ready }),
});
const pad = new Gamepad({ send: (m) => socket.send(m) });

const socket = new Socket({
  onOpen: hello,
  onMessage: handle,
  onStatus: (s, code) => {
    $('conn').style.display = s === 'open' || !joined ? 'none' : 'block';
    if (code === 4000) { $('conn').textContent = 'Este jugador se abrió en otra pestaña'; $('conn').style.display = 'block'; }
    if (s !== 'open') pad.setEnabled(false);
  },
});

if (!roomCode) {
  show('wait');
  $('waitTitle').textContent = 'Escanea el QR';
  $('waitText').textContent = 'Abre esta página desde el código QR de la pantalla principal.';
} else if (!creds) {
  showJoin();
}

function hello() {
  if (!roomCode) return;
  if (creds) socket.send({ t: MSG.HELLO, role: 'controller', room: roomCode, playerId: creds.playerId, token: creds.token, name: creds.name });
  else if (pendingName) socket.send({ t: MSG.HELLO, role: 'controller', room: roomCode, name: pendingName });
}

$('joinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('nameInput').value.trim();
  if (!name) { $('joinError').textContent = 'Escribe tu nombre'; return; }
  pendingName = name;
  $('nameInput').blur();
  goFullscreen();
  if (socket.open) hello();
});

function handle(m) {
  switch (m.t) {
    case MSG.WELCOME:
      joined = true;
      creds = { playerId: m.playerId, token: m.token, name: creds?.name || pendingName };
      save(creds);
      select.setCharacters(m.characters);
      break;
    case MSG.REMOVED:
      creds = null;
      pendingName = null;
      joined = false;
      me = null;
      localStorage.removeItem(STORE_KEY);
      pad.setEnabled(false);
      $('leaveConfirm').classList.remove('on');
      showJoin(m.reason === 'kick' ? 'Te expulsaron de la sala.' : '');
      break;
    case MSG.ERROR:
      if (m.code === 'needName' || m.code === 'room') {
        creds = null;
        localStorage.removeItem(STORE_KEY);
      }
      if (m.code === 'room') { show('wait'); $('waitTitle').textContent = 'Sala no encontrada'; $('waitText').textContent = m.message; return; }
      pendingName = null;
      showJoin(m.code === 'needName' ? '' : m.message);
      break;
    case MSG.ROOM:
      me = m.players.find((p) => p.id === creds?.playerId);
      if (me) route(m);
      break;
    case MSG.EVENT:
      if (m.kind === 'hit' && m.target === creds?.playerId) navigator.vibrate?.(m.blocked ? 15 : 40);
      if (m.kind === 'ko' && m.target === creds?.playerId) navigator.vibrate?.([80, 60, 120]);
      if (m.kind === 'sense' && m.target === creds?.playerId) navigator.vibrate?.([25, 40, 25]); // sentido arácnido
      break;
  }
}

// Salir: botón en el menú y en partida, con confirmación.
for (const b of document.querySelectorAll('[data-leave]')) {
  b.addEventListener('click', () => { pad.setEnabled(false); $('leaveConfirm').classList.add('on'); });
}
$('leaveNo').addEventListener('click', () => {
  $('leaveConfirm').classList.remove('on');
  if (lastRoom) route(lastRoom);
});
$('leaveYes').addEventListener('click', () => socket.send({ t: MSG.LEAVE }));

let lastRoom = null;
function route(room) {
  lastRoom = room;
  document.documentElement.style.setProperty('--me', me.color);
  $('padName').textContent = me.name;
  $('padHint').textContent = select.hint(me.characterId);

  if (room.phase === PHASE.MATCH && me.ready) {
    show('pad');
    $('pausedOverlay').classList.toggle('on', room.paused);
    pad.setEnabled(!room.paused && !$('leaveConfirm').classList.contains('on'));
    return;
  }
  pad.setEnabled(false);
  if (room.phase === PHASE.MODE) {
    show('wait');
    $('waitTitle').textContent = '¡Todos listos!';
    $('waitText').textContent = 'Elijan el modo en la pantalla principal.';
    return;
  }
  show('select');
  select.setMe(me, { inMatch: room.phase === PHASE.MATCH });
}

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id);
  document.body.classList.toggle('needs-landscape', id === 'pad' || id === 'select');
}

function showJoin(error = '') {
  show('join');
  $('joinError').textContent = error;
  if (creds?.name) $('nameInput').value = creds.name;
}

// Pantalla completa + bloqueo horizontal (Android/Chrome; iOS lo ignora).
async function goFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    await screen.orientation?.lock?.('landscape');
  } catch { /* no soportado */ }
}
document.addEventListener('pointerdown', () => { if (joined && !document.fullscreenElement) goFullscreen(); }, { once: false, passive: true });

// Sin zoom ni menús: gestos de iOS, doble toque y clic largo.
for (const ev of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener('touchmove', (e) => { if (!e.target.closest('.char-list')) e.preventDefault(); }, { passive: false });

function load() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)); } catch { return null; }
}
function save(c) { localStorage.setItem(STORE_KEY, JSON.stringify(c)); }
