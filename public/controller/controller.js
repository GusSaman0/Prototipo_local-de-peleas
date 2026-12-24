// Teléfono: nombre, conexión/reconexión, y decide qué pantalla mostrar según la fase de la sala.
import { MSG, PHASE } from '/shared/protocol.js';
import { Socket } from '/common/ws-client.js';
import { CharacterSelect } from './select.js';

let screen = null, leaving = null;   // pantalla visible y despedida en curso (menu_goodbye)
import { Gamepad } from './gamepad.js';
import { PhoneAudio } from './audio.js';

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
const audio = new PhoneAudio();
let preloadedChar = null;
setupAudioPanel();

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

// Ping al servidor (esquina superior derecha): verde < 60 ms, amarillo < 150, rojo arriba. Si sube mucho, el WiFi es el cuello.
const pingEl = Object.assign(document.createElement('div'), { className: 'ping' });
document.body.appendChild(pingEl);
// Opción (se recuerda en el teléfono): mostrar u ocultar el ping de arriba.
{
  const k = 'control.ping', box = document.getElementById('optPing');
  const set = (on) => { document.body.classList.toggle('no-ping', !on); box.checked = on; localStorage.setItem(k, on ? '1' : '0'); };
  set(localStorage.getItem(k) !== '0');
  box.addEventListener('change', () => set(box.checked));
}
setInterval(() => { if (joined && socket.open) socket.send({ t: MSG.PING, c: performance.now() }); else pingEl.textContent = ''; }, 2000);

function handle(m) {
  switch (m.t) {
    case MSG.PONG: {
      const ms = Math.round(performance.now() - m.c);
      pingEl.textContent = ms + ' ms';
      pingEl.style.color = ms < 60 ? '#06d6a0' : ms < 150 ? '#ffd166' : '#ef476f';
      return;
    }
    case MSG.WELCOME:
      joined = true;
      creds = { playerId: m.playerId, token: m.token, name: creds?.name || pendingName };
      save(creds);
      select.setCharacters(m.characters, m.pending || []);
      if (m.audio) Object.assign(audio.cfg, m.audio);
      audio.preload();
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
      if (me?.characterId && me.characterId !== preloadedChar) { preloadedChar = me.characterId; audio.preload(me.characterId); }
      if (me) route(m);
      break;
    case MSG.EVENT:
      if (m.kind === 'hit' && m.target === creds?.playerId) navigator.vibrate?.(m.blocked ? 15 : 40);
      if (m.kind === 'ko' && m.target === creds?.playerId) navigator.vibrate?.([80, 60, 120]);
      if (m.kind === 'sense' && m.target === creds?.playerId) navigator.vibrate?.([25, 40, 25]); // sentido arácnido
      if (m.kind === 'status' && m.target === creds?.playerId) showStatus(m.s, m.d);
      if (m.kind === 'win') showWin(m);
      if (m.kind === 'blocked' && m.target === creds?.playerId) flashNote(m.why === 'noObject' ? 'No hay un objeto cerca' : 'Con la bandera no puedes usar eso');
      if (m.kind === 'identity' && m.target === creds?.playerId) flashNote(m.name);
      if (m.kind === 'possess' && m.target === creds?.playerId) { navigator.vibrate?.([60, 40, 60]); flashNote(`¡Venom te controla! (${m.dur ?? 6} s)`); }
      if (m.kind === 'possess' && m.by === creds?.playerId) flashNote('Controlas a tu rival: muévelo y ataca');
      if (m.kind === 'possessEnd' && m.target === creds?.playerId) flashNote('Recuperaste el control');
      if (m.kind === 'possessEnd' && m.by === creds?.playerId) flashNote('Soltaste al rival');
      if (m.kind === 'lives' && m.target === creds?.playerId) flashNote(m.n ? `Te quedan ${m.n} ${m.n === 1 ? 'vida' : 'vidas'}` : 'Sin vidas: quedaste fuera');
      audio.onEvent(m, creds?.playerId, me?.characterId);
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
  const team = room.teams?.find((t) => t.id === me.team);
  $('teamTag').textContent = team ? `Equipo ${team.name}` : '';
  $('teamTag').style.background = team?.color || 'transparent';
  if (!room.winner) $('winOverlay').classList.remove('on');
  $('padName').textContent = me.name;
  $('leaveHint').textContent = select.hint(me.characterId);   // las notas de habilidades solo se ven al presionar Salir

  // Al salir de la selección (todos listos o empieza la partida), el personaje se despide (menu_goodbye) 1.5 s.
  if (room.phase !== PHASE.LOBBY && screen === 'select' && me.ready && !room.paused) {
    if (!leaving) { select.goodbye(); leaving = setTimeout(() => { leaving = null; screen = 'gone'; route(lastRoom); }, 1500); }
    return;
  }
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

// Aviso visual cuando a MI personaje lo congelan, queman, inmovilizan o ralentizan (lo decide el servidor).
const STATUS_TXT = { freeze: '¡Congelado!', burn: '¡En llamas!', root: 'Inmovilizado', slow: 'Ralentizado' };
const statusTimers = {};
function showStatus(s, d) {
  const el = $('statusFx');
  el.classList.add(s);
  $('statusTxt').textContent = STATUS_TXT[s] || '';
  navigator.vibrate?.(s === 'burn' ? [60, 40, 60, 40, 60] : s === 'freeze' ? [150] : 30);
  clearTimeout(statusTimers[s]);
  statusTimers[s] = setTimeout(() => { el.classList.remove(s); if (!el.className.trim()) $('statusTxt').textContent = ''; }, Math.max(300, d * 1000));
}

function showWin(m) {
  $('winText').textContent = m.team === me?.team ? '¡Tu equipo ganó!' : `Ganó el equipo ${m.name}`;
  $('winOverlay').classList.add('on');
  navigator.vibrate?.([100, 60, 100, 60, 200]);
}

let noteTimer = 0;
function flashNote(t) {
  $('padNote').textContent = t;
  $('padNote').classList.add('on');
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => $('padNote').classList.remove('on'), 1400);
}

// Panel de sonido (volumen general, efectos, voces y silenciar). El audio sale de este teléfono.
function setupAudioPanel() {
  const s = audio.settings;
  for (const k of ['master', 'sfx', 'voice']) {
    const el = $('vol-' + k);
    el.value = Math.round(s[k] * 100);
    el.addEventListener('input', () => audio.set(k, el.value / 100));
  }
  const mute = $('muteBtn');
  const paint = () => { mute.textContent = audio.settings.muted ? 'Activar sonido' : 'Silenciar'; for (const b of document.querySelectorAll('[data-sound]')) b.classList.toggle('muted', audio.settings.muted); };
  mute.addEventListener('click', () => { audio.set('muted', !audio.settings.muted); paint(); });
  const chk = $('synthChk');
  chk.checked = audio.settings.synth !== false;
  chk.addEventListener('change', () => audio.set('synth', chk.checked));
  $('testSound').addEventListener('click', () => { audio.ensure(); audio.ctx?.resume?.(); const c = me?.characterId; audio.play(c || 'generic', c ? 'esfuerzo' : 'impacto') || audio.play('generic', 'impacto'); });
  for (const b of document.querySelectorAll('[data-sound]')) b.addEventListener('click', () => { pad.setEnabled(false); $('audioPanel').classList.add('on'); });
  $('audioClose').addEventListener('click', () => { $('audioPanel').classList.remove('on'); if (lastRoom) route(lastRoom); });
  paint();
}

function show(id) {
  screen = id;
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
