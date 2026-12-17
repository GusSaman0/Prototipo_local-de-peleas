// WebSocket con reconexión automática (backoff corto: estamos en red local).
export class Socket {
  constructor({ onOpen, onMessage, onStatus }) {
    this.onOpen = onOpen;
    this.onMessage = onMessage;
    this.onStatus = onStatus || (() => {});
    this.ws = null;
    this.retry = 0;
    this.closedByUser = false;
    this.connect();
  }

  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    this.onStatus('connecting');
    ws.onopen = () => { this.retry = 0; this.onStatus('open'); this.onOpen?.(); };
    ws.onmessage = (e) => { try { this.onMessage(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.onStatus('closed', e.code);
      if (this.closedByUser || e.code === 4000) return; // 4000: otra pestaña tomó este jugador
      const delay = Math.min(3000, 300 * 2 ** this.retry++);
      setTimeout(() => this.connect(), delay);
    };
  }

  send(msg) {
    if (this.ws?.readyState === 1) { this.ws.send(JSON.stringify(msg)); return true; }
    return false;
  }

  get open() { return this.ws?.readyState === 1; }
}
