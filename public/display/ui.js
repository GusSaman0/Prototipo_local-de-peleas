// Pantallas HTML de la pantalla principal: lobby, selección de modo, HUD y pausa.
import { PHASE } from '/shared/protocol.js';

const $ = (id) => document.getElementById(id);

export class DisplayUI {
  constructor({ onMode, onPause, onLobby, onKick }) {
    this.onMode = onMode;
    this.onKick = onKick;
    // Expulsar: primer clic pide confirmación, segundo clic (en 3 s) expulsa.
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-kick]');
      if (!btn) return;
      if (btn.classList.contains('confirm')) { this.onKick(btn.dataset.kick); return; }
      btn.classList.add('confirm');
      btn.textContent = '¿Expulsar?';
      setTimeout(() => { btn.classList.remove('confirm'); btn.textContent = '×'; }, 3000);
    });
    this.characters = [];
    this.charById = new Map();
    this.modes = [];
    $('pauseBtn').onclick = () => onPause(true);
    $('resumeBtn').onclick = () => onPause(false);
    $('lobbyBtn').onclick = () => onLobby();
    $('winLobbyBtn').onclick = () => onLobby();
  }

  setup({ qr, joinUrl, room, characters, modes, pending = [] }) {
    this.characters = characters;
    this.charById = new Map(characters.map((c) => [c.id, c]));
    this.modes = modes;
    $('qr').src = qr;
    $('miniQr').src = qr;
    $('roomCode').textContent = room;
    $('joinUrl').textContent = joinUrl;

    $('chars').innerHTML = characters.map((c) => `
      <div class="char" data-id="${c.id}">
        <div class="circle" style="background:${c.color}">${c.icono ? `<img src="${c.icono}" alt="">` : esc(c.name[0])}</div>
        <b>${esc(c.name)}</b>
        <div class="pickers"></div>
      </div>`).join('');
    // Próximamente: personajes registrados sin ficha (deshabilitados).
    $('soon').innerHTML = pending.length ? `<h2>Próximamente</h2><div class="soon">${pending.map((c) => `<div class="sc" title="${esc(c.name)}${c.notas ? ' – ' + esc(c.notas) : ''}">${c.icono ? `<img src="${c.icono}" alt="">` : `<span>${esc(c.name[0])}</span>`}</div>`).join('')}</div>` : '';

    $('modeList').innerHTML = modes.map((m) => `
      <button class="mode" data-mode="${m.id}"><b>${esc(m.name)}</b><span>${esc(m.desc)}</span></button>`).join('');
    $('modeList').querySelectorAll('.mode').forEach((b) => { b.onclick = () => this.onMode(b.dataset.mode, this.dummy()); });
    $('dummyChar').innerHTML = '<option value="">Ninguno</option>' + characters.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    const saved = JSON.parse(localStorage.getItem('dummy') || 'null');
    if (saved) { $('dummyChar').value = saved.characterId || ''; $('dummyBehavior').value = saved.behavior || 'quieto'; }
  }

  // Opción elegida en la pantalla de modos (se recuerda entre partidas).
  dummy() {
    const d = { characterId: $('dummyChar').value || null, behavior: $('dummyBehavior').value };
    localStorage.setItem('dummy', JSON.stringify(d));
    return d.characterId ? d : null;
  }

  show(id) {
    for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id);
    if (id === 'modes') $('modeList').querySelector('.mode')?.focus();
  }

  renderRoom(room) {
    this.teams = room.teams;
    $('winner').classList.toggle('on', room.phase === PHASE.MATCH && !!room.winner);
    if (room.winner) { const t = room.teams?.find((x) => x.id === room.winner); $('winTitle').textContent = `¡Gana el equipo ${t?.name ?? room.winner}!`; $('winTitle').style.color = t?.color || '#fff'; }
    const screen = room.phase === PHASE.MATCH ? 'game' : room.phase === PHASE.MODE ? 'modes' : 'lobby';
    this.show(screen);
    $('pause').classList.toggle('on', room.phase === PHASE.MATCH && room.paused);
    this.renderPlayers(room);
  }

  renderPlayers(room) {
    let { players, maxPlayers, minPlayers } = room;
    this.renderPicks(players);

    // Puntos de color bajo cada personaje: quién lo eligió.
    for (const el of $('chars').children) {
      const picks = players.filter((p) => p.characterId === el.dataset.id);
      el.querySelector('.pickers').innerHTML = picks.map((p) => `<span class="dot" style="background:${p.color}" title="${esc(p.name)}"></span>`).join('');
    }

    players = players.filter((p) => !p.bot);
    const cards = players.map((p) => {
      const ch = this.charById.get(p.characterId);
      const mini = ch ? `<div class="mini" style="background:${ch.color}">${esc(ch.name[0])}</div>` : '<div class="mini">?</div>';
      const st = !p.connected ? 'Desconectado' : p.ready ? 'LISTO' : ch ? ch.name : 'Eligiendo…';
      return `<div class="pl ${p.ready ? 'ready' : ''} ${p.connected ? '' : 'off'}" style="border-left-color:${p.color}">
        ${mini}<div style="min-width:0;flex:1"><div class="nm">${esc(p.name)}</div><div class="st">${esc(st)}</div></div>
        <button class="kick" data-kick="${p.id}" title="Expulsar">×</button></div>`;
    });
    $('pausePlayers').innerHTML = players.map((p) => `
      <div class="pl ${p.connected ? '' : 'off'}" style="border-left-color:${p.color}">
        <div style="min-width:0;flex:1"><div class="nm">${esc(p.name)}</div><div class="st">${p.connected ? (this.charById.get(p.characterId)?.name ?? '') : 'Desconectado'}</div></div>
        <button class="kick" data-kick="${p.id}" title="Expulsar">×</button></div>`).join('');
    for (let i = players.length; i < Math.max(minPlayers, Math.min(maxPlayers, players.length + 1)); i++) {
      cards.push('<div class="pl empty">Esperando…</div>');
    }
    $('players').innerHTML = cards.join('');

    const active = players.filter((p) => p.connected);
    const ready = active.filter((p) => p.ready).length;
    $('lobbyStatus').textContent = active.length < minPlayers
      ? `Se necesita${minPlayers > 1 ? 'n' : ''} al menos ${minPlayers} jugador${minPlayers > 1 ? 'es' : ''}`
      : `Listos ${ready}/${active.length}. Cuando todos presionen "Listo" se elige el modo.`;
  }

  // Arriba al centro: el icono chico del personaje de cada jugador, en cuanto lo elige en su control.
  renderPicks(players) {
    const html = players.filter((p) => p.characterId && !p.bot).map((p) => {
      const ch = this.charById.get(p.characterId);
      if (!ch) return '';
      const pic = ch.icono ? `<img src="${ch.icono}" alt="${esc(ch.name)}" style="border-color:${p.color}">`
        : `<div class="ini" style="background:${ch.color};border-color:${p.color}">${esc(ch.name[0])}</div>`;
      return `<div class="pk ${p.connected ? '' : 'off'}" data-k="${p.id}:${p.characterId}">${pic}<span style="color:${p.color}">${esc(p.name)}</span></div>`;
    }).join('');
    // Solo redibuja si cambió algo (así la animación de entrada sale una vez por elección).
    if (html !== this.picksHtml) { this.picksHtml = html; $('picks').innerHTML = html; }
  }

  renderScore(snapshotPlayers, infoById, mode = null) {
    // Modos por equipos: marcador del equipo arriba a la izquierda.
    // Modo jefe: barra de vida del jefe y vidas de cada héroe.
    if (mode?.wv !== undefined) return this.renderMission(snapshotPlayers, infoById, mode);
    if (mode?.bo !== undefined) return this.renderBoss(snapshotPlayers, infoById, mode);
    const teamHtml = mode && this.teams ? `<div class="teams">${this.teams.map((t) => `<span style="background:${t.color}">${esc(t.name)} ${mode.sc?.[t.id] ?? 0}</span>`).join('')}<small>${mode.fl ? 'capturas' : 'KOs'}</small></div>` : '';
    const rows = [...snapshotPlayers].sort((a, b) => b.k - a.k || a.d - b.d);
    const teamColor = (id) => this.teams?.find((t) => t.id === id)?.color;
    $('score').innerHTML = teamHtml + rows.map((s) => {
      const p = infoById.get(s.id);
      return p ? `<div style="border-left-color:${teamColor(s.tm) || p.color}">${esc(p.name)} · ${s.k} KO${s.fl ? ' ⚑' : ''}</div>` : '';
    }).join('');
  }

  renderBoss(snapshotPlayers, infoById, mode) {
    const boss = infoById.get(mode.bo);
    const pct = mode.bm ? Math.max(0, Math.min(100, (mode.bh / mode.bm) * 100)) : 0;
    const head = `<div class="boss"><b>JEFE · ${esc(boss?.name ?? '')}</b><i><u style="width:${pct}%"></u></i><small>${mode.bh}/${mode.bm}</small></div>`;
    const rows = snapshotPlayers.filter((s) => s.id !== mode.bo).map((s) => {
      const p = infoById.get(s.id);
      const n = mode.lv?.[s.id] ?? 0;
      return p ? `<div style="border-left-color:${p.color};${n ? '' : 'opacity:.45'}">${esc(p.name)} · ${'♥'.repeat(n) || 'fuera'}</div>` : '';
    }).join('');
    $('score').innerHTML = head + rows;
  }

  // Misiones: oleada actual (o cuenta regresiva), máquinas restantes, barra de Ultron y vidas de cada héroe.
  renderMission(snapshotPlayers, infoById, mode) {
    let head;
    if (mode.bo !== undefined) {
      const pct = mode.bm ? Math.max(0, Math.min(100, (mode.bh / mode.bm) * 100)) : 0;
      head = `<div class="boss"><b>JEFE · ${esc(mode.bn ?? '')}</b><i><u style="width:${pct}%"></u></i><small>${mode.bh}/${mode.bm}</small></div>`;
    } else {
      const next = mode.mw ? `¡Ultron cayó! Llega su meca en ${mode.cd}` : mode.cd != null ? (mode.wv >= mode.wn ? `Llega el jefe en ${mode.cd}` : `Oleada ${mode.wv + 1} en ${mode.cd}`) : `Oleada ${mode.wv}/${mode.wn} · quedan ${mode.mq} máquinas`;
      head = `<div class="boss"><b>MISIÓN · ${esc(next)}</b></div>`;
    }
    const rows = snapshotPlayers.filter((s) => infoById.has(s.id)).map((s) => {
      const p = infoById.get(s.id), n = mode.lv?.[s.id] ?? 0;
      return `<div style="border-left-color:${p.color};${n ? '' : 'opacity:.45'}">${esc(p.name)} · ${'♥'.repeat(n) || 'fuera'}</div>`;
    }).join('');
    $('score').innerHTML = head + rows;
  }

  feed(text) {
    const el = document.createElement('div');
    el.textContent = text;
    $('feed').prepend(el);
    setTimeout(() => el.remove(), 3500);
    while ($('feed').children.length > 4) $('feed').lastChild.remove();
  }

  connection(ok) { $('conn').style.display = ok ? 'none' : 'block'; }
}

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
