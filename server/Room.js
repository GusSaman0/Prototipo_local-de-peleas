// Sala: jugadores, fases (lobby -> modo -> partida <-> pausa), reconexión y loop de simulación.
import { randomBytes } from 'node:crypto';
import { MSG, PHASE, MODES } from '../shared/protocol.js';
import { Player } from './Player.js';
import { Simulation } from './game/Simulation.js';
import { createDummy, driveDummy, DUMMY_ID } from './game/dummy.js';
import { assignTeams } from './game/modes.js';
import { loadMap } from './maps.js';

const PLAYER_COLORS = [
  '#ff595e', '#1982c4', '#ffca3a', '#8ac926', '#6a4c93', '#ff924c',
  '#00bbf9', '#f15bb5', '#52b788', '#fee440', '#ffffff', '#9b5de5',
];

export class Room {
  constructor({ characters, objectTypes, map, config, joinUrl, qr }) {
    this.objectTypes = objectTypes;   // Map id -> tipo de objeto
    this.map = map;
    this.code = randomCode();
    this.characters = characters;       // { characters: [], byId: Map }
    this.cfg = config;
    this.joinUrl = `${joinUrl}?room=${this.code}`;
    this.qr = qr;                       // función async (url) => dataURL
    this.qrDataUrl = null;
    this.players = new Map();           // id -> Player
    this.displays = new Set();          // ws de pantallas principales
    this.phase = PHASE.LOBBY;
    this.paused = false;
    this.mode = null;
    this.sim = null;
    this.nextId = 1;
  }

  // Publicado en un dominio (no IP ni localhost) y sin PUBLIC_URL/HOST_IP: el QR usa ese dominio, con https si el
  // proxy lo indica. En la red local no cambia nada.
  async usePublicHost(req) {
    if (this.cfg.publicUrl || this.cfg.hostIp || this.publicHost) return;
    const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim();
    const name = host.replace(/:\d+$/, '');
    if (!name || name === 'localhost' || /^[\d.]+$/.test(name) || name.includes(':') || !name.includes('.')) return;
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (req.socket?.encrypted ? 'https' : 'http');
    this.publicHost = host;
    this.joinUrl = `${proto}://${host}/controller/?room=${this.code}`;
    this.qrDataUrl = await this.qr(this.joinUrl);
  }

  async init() {
    this.qrDataUrl = await this.qr(this.joinUrl);
    this.startLoop();
  }

  // ---------- conexiones ----------

  addDisplay(ws) {
    this.displays.add(ws);
    send(ws, {
      t: MSG.WELCOME, role: 'display', room: this.code, joinUrl: this.joinUrl, qr: this.qrDataUrl,
      characters: this.visibleCharacters(), pending: this.characters.pending, modes: MODES, audio: this.cfg.audio,
      objectModels: [...new Set([...this.objectTypes.values()].filter((t) => t.modelo?.glb).map((t) => t.modelo.archivo))],
    });
    if (this.sim) send(ws, { t: MSG.MATCH, mode: this.mode, ...this.sim.describe() });
    send(ws, this.roomMsg());
  }

  removeDisplay(ws) { this.displays.delete(ws); }

  joinController(ws, msg) {
    if (msg.room !== this.code) return { error: 'room', message: 'La sala ya no existe. Escanea el QR de nuevo.' };

    // Reconexión con token.
    const existing = this.players.get(msg.playerId);
    if (existing && existing.token === msg.token) {
      if (existing.ws && existing.ws !== ws) existing.ws.close(4000, 'replaced');
      existing.attach(ws);
      this.welcome(existing);
      this.broadcastRoom();
      return { player: existing };
    }

    const name = String(msg.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
    if (!name) return { error: 'needName', message: 'Escribe tu nombre.' };
    if (this.players.size >= this.cfg.maxPlayers) return { error: 'full', message: 'La sala está llena (12).' };

    const used = new Set([...this.players.values()].map((p) => p.color));
    const color = PLAYER_COLORS.find((c) => !used.has(c)) || '#cccccc';
    const player = new Player(String(this.nextId++), name, color);
    player.attach(ws);
    this.players.set(player.id, player);
    this.welcome(player);
    this.refreshReadyPhase();
    this.broadcastRoom();
    return { player };
  }

  welcome(p) {
    p.send({ t: MSG.WELCOME, role: 'controller', playerId: p.id, token: p.token, characters: this.visibleCharacters(), pending: this.characters.pending, audio: this.cfg.audio });
  }

  // Desconexión accidental: el jugador conserva su lugar mientras la sala siga abierta.
  disconnectController(player, ws) {
    if (player.ws !== ws) return; // conexión vieja ya reemplazada
    player.detach();
    this.refreshReadyPhase();
    this.broadcastRoom();
  }

  // Salida voluntaria o expulsión: el personaje desaparece y la sala sigue.
  removePlayer(player, reason) {
    if (!this.players.has(player.id)) return;
    player.send({ t: MSG.REMOVED, reason });
    const ws = player.ws;
    player.ws = null;
    if (ws) setTimeout(() => ws.close(4001, reason), 50);
    this.players.delete(player.id);
    this.sim?.removeBody(player.id);
    this.refreshReadyPhase();
    this.broadcastRoom();
  }

  // Lista para pantallas y teléfonos: sin las versiones ocultas; jugables primero.
  visibleCharacters() {
    return this.characters.characters.filter((c) => !c.oculto).sort((a, b) => (b.jugable - a.jugable));
  }

  // ---------- mensajes ----------

  onControllerMessage(p, m) {
    switch (m.t) {
      case MSG.INPUT:
        p.setInput(m);
        break;
      case MSG.LEAVE:
        this.removePlayer(p, 'leave');
        break;
      case MSG.SELECT:
        if (p.ready || !this.characters.byId.get(m.characterId)?.jugable) return;   // los no jugables solo se ven
        p.characterId = m.characterId;
        this.broadcastRoom();
        break;
      case MSG.READY: {
        const ready = !!m.ready && !!p.characterId;
        if (this.phase === PHASE.MATCH) {
          if (!ready || p.ready) return; // en partida solo se puede "entrar"
          p.ready = true;
          this.sim?.addBody(p);
        } else {
          p.ready = ready;
          this.refreshReadyPhase();
        }
        this.broadcastRoom();
        break;
      }
    }
  }

  onDisplayMessage(ws, m) {
    switch (m.t) {
      case MSG.MODE:
        if (this.phase === PHASE.MODE && MODES.some((x) => x.id === m.mode)) this.startMatch(m.mode, m.dummy);
        break;
      case MSG.PAUSE:
        if (this.phase !== PHASE.MATCH) return;
        this.paused = !!m.paused;
        this.broadcastRoom();
        break;
      case MSG.TO_LOBBY:
        this.toLobby();
        break;
      case MSG.KICK: {
        const p = this.players.get(String(m.playerId));
        if (p) this.removePlayer(p, 'kick');
        break;
      }
    }
  }

  // ---------- fases ----------

  refreshReadyPhase() {
    if (this.phase === PHASE.MATCH) return;
    const active = [...this.players.values()].filter((p) => p.connected && !p.bot);
    const allReady = active.length >= this.cfg.minPlayers && active.every((p) => p.ready);
    this.phase = allReady ? PHASE.MODE : PHASE.LOBBY;
  }

  startMatch(mode, dummy = null) {
    // Muñeco de práctica opcional (para probar con un solo teléfono).
    this.players.delete(DUMMY_ID);
    if (dummy?.characterId && this.characters.byId.has(dummy.characterId)) {
      this.players.set(DUMMY_ID, createDummy(dummy.characterId, dummy.behavior));
    }
    const players = [...this.players.values()].filter((p) => p.ready && p.characterId);
    for (const p of this.players.values()) p.team = null;
    const def = MODES.find((m) => m.id === mode);
    const teams = def?.teams ? assignTeams(players, this.cfg, mode) : null;
    // Cada modo puede tener su mapa (misiones: ciudad industrial con reactor).
    let map = this.map;
    if (def?.map) { this.maps ||= new Map(); if (!this.maps.has(def.map)) this.maps.set(def.map, loadMap(def.map, this.objectTypes)); map = this.maps.get(def.map); }
    this.mode = mode;
    this.phase = PHASE.MATCH;
    this.paused = false;
    this.sim = new Simulation({
      characters: this.characters.byId, objectTypes: this.objectTypes, map,
      config: this.cfg, players, onEvent: (e) => this.onSimEvent(e), mode, teams,
    });
    this.toDisplays({ t: MSG.MATCH, mode, ...this.sim.describe() });
    this.broadcastRoom();
  }

  toLobby() {
    this.phase = PHASE.LOBBY;
    this.paused = false;
    this.mode = null;
    this.sim = null;
    this.players.delete(DUMMY_ID);
    for (const p of this.players.values()) { p.ready = false; p.team = null; }
    this.broadcastRoom();
  }

  onSimEvent(e) {
    const msg = { t: MSG.EVENT, ...e };
    // Teléfonos: cada uno recibe lo que le pasa a su personaje o lo que él provoca (vibración, avisos y AUDIO:
    // el sonido de los personajes sale del teléfono, no de la pantalla). Victoria y bandera van a todos.
    const data = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (e.kind === 'win' || e.kind === 'flag' || p.id === e.target || p.id === e.by) if (p.ws?.readyState === 1) p.ws.send(data);
    }
    if (!['sense', 'blocked', 'hit', 'jump', 'heal', 'status', 'boom', 'lives'].includes(e.kind)) this.toDisplays(msg);
    if (e.kind === 'win') this.broadcastRoom();
  }

  // ---------- loop de tick fijo ----------

  startLoop() {
    const dt = 1 / this.cfg.tickRate;
    const ticksPerSnap = Math.max(1, Math.round(this.cfg.tickRate / this.cfg.snapshotRate));
    let last = performance.now();
    let acc = 0;
    let tick = 0;
    setInterval(() => {
      const now = performance.now();
      acc += Math.min(0.25, (now - last) / 1000);
      last = now;
      while (acc >= dt) {
        acc -= dt;
        if (!this.sim || this.paused || this.sim.over) continue;
        const bot = this.players.get(DUMMY_ID);
        if (bot) driveDummy(this.sim, bot, dt);
        this.sim.step(dt, this.players);
        if (++tick % ticksPerSnap === 0) this.toDisplays({ t: MSG.STATE, ...this.sim.snapshot() });
      }
    }, 1000 / this.cfg.tickRate / 2); // revisa al doble de la frecuencia para reducir jitter
  }

  // ---------- difusión ----------

  roomMsg() {
    return {
      t: MSG.ROOM, phase: this.phase, paused: this.paused, mode: this.mode, teams: this.sim?.teams || null, winner: this.sim?.mode?.winner || null,
      minPlayers: this.cfg.minPlayers, maxPlayers: this.cfg.maxPlayers,
      players: [...this.players.values()].map((p) => p.publicInfo()),
    };
  }

  broadcastRoom() {
    const msg = this.roomMsg();
    this.toDisplays(msg);
    const data = JSON.stringify(msg);
    for (const p of this.players.values()) if (p.ws?.readyState === 1) p.ws.send(data);
  }

  toDisplays(msg) {
    const data = JSON.stringify(msg);
    for (const ws of this.displays) if (ws.readyState === 1) ws.send(data);
  }
}

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }

function randomCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return [...randomBytes(4)].map((b) => abc[b % abc.length]).join('');
}
