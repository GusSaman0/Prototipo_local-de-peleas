// Control en partida: joystick flotante a la izquierda y botones A/B/X/Y a la derecha.
// Multitouch con Pointer Events. Botones y arrancar/soltar la palanca se envían al instante; los cambios finos de la
// palanca, como mucho cada 33 ms (con 12 teléfonos, cientos de paquetes por segundo saturan el WiFi y meten jitter).
// Latido cada 50 ms solo si no se mandó nada.

const DEADZONE = 0.15;
const HEARTBEAT_MS = 50;

export class Gamepad {
  constructor({ send }) {
    this.send = send;
    this.state = { mx: 0, my: 0, a: false, b: false, x: false, y: false };
    this.lastSent = '';
    this.enabled = false;
    this.zone = document.getElementById('stickZone');
    this.base = document.getElementById('stickBase');
    this.knob = document.getElementById('stickKnob');
    this.stickPointer = null;
    this.origin = { x: 0, y: 0 };
    this.radius = 70;
    this.btnPointers = new Map(); // pointerId -> botón

    this.initStick();
    this.initButtons();
    setInterval(() => this.flush(true), HEARTBEAT_MS);
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) this.reset();
    this.keepAwake(on);
  }

  // La pantalla no se apaga mientras se juega (si se apaga, el navegador corta la conexión).
  // wakeLock solo existe con https; en el WiFi local (http://IP) se usa un video mudo en bucle, que los teléfonos
  // tratan como reproducción activa. El video arranca con el primer toque (los navegadores exigen un gesto).
  async keepAwake(on) {
    if (!navigator.wakeLock) {
      if (!this.video) {
        const v = this.video = document.createElement('video');
        v.muted = true; v.loop = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
        v.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.01;pointer-events:none';
        for (const [src, type] of [['/assets/misc/despierto.webm', 'video/webm'], ['/assets/misc/despierto.mp4', 'video/mp4']]) { const so = document.createElement('source'); so.src = src; so.type = type; v.appendChild(so); }
        document.body.appendChild(v);
        const kick = () => { if (this.enabled && v.paused) v.play().catch(() => {}); };
        document.addEventListener('pointerdown', kick, true);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') kick(); });
      }
      if (on) this.video.play().catch(() => {}); else this.video.pause();
      return;
    }
    try {
      if (on && !this.wake && navigator.wakeLock) {
        this.wake = await navigator.wakeLock.request('screen');
        this.wake.addEventListener('release', () => { this.wake = null; });
        if (!this.wakeHook) { this.wakeHook = true; document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && this.enabled) this.keepAwake(true); }); }
      } else if (!on && this.wake) { await this.wake.release(); this.wake = null; }
    } catch { /* sin permiso o sin soporte: se ignora */ }
  }

  reset() {
    this.stickPointer = null;
    this.btnPointers.clear();
    document.querySelectorAll('.pbtn.down').forEach((b) => b.classList.remove('down'));
    Object.assign(this.state, { mx: 0, my: 0, a: false, b: false, x: false, y: false });
    this.knob.style.transform = '';
    this.flush(true);
  }

  initStick() {
    const z = this.zone;
    z.addEventListener('pointerdown', (e) => {
      if (this.stickPointer !== null) return;
      e.preventDefault();
      z.setPointerCapture(e.pointerId);
      this.stickPointer = e.pointerId;
      // Joystick flotante: la base aparece donde pones el dedo.
      const r = z.getBoundingClientRect();
      this.radius = this.base.offsetWidth / 2 - 10;
      this.origin = { x: e.clientX, y: e.clientY };
      this.base.style.left = `${e.clientX - r.left}px`;
      this.base.style.top = `${e.clientY - r.top}px`;
      this.moveStick(e);
    });
    z.addEventListener('pointermove', (e) => { if (e.pointerId === this.stickPointer) this.moveStick(e); });
    const end = (e) => {
      if (e.pointerId !== this.stickPointer) return;
      this.stickPointer = null;
      this.knob.style.transform = '';
      this.state.mx = 0; this.state.my = 0;
      this.flush();
    };
    z.addEventListener('pointerup', end);
    z.addEventListener('pointercancel', end);
  }

  moveStick(e) {
    let dx = e.clientX - this.origin.x;
    let dy = e.clientY - this.origin.y;
    const len = Math.hypot(dx, dy);
    if (len > this.radius) { dx = (dx / len) * this.radius; dy = (dy / len) * this.radius; }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    let mx = dx / this.radius, my = -dy / this.radius; // arriba = +1
    if (Math.hypot(mx, my) < DEADZONE) { mx = 0; my = 0; }
    const wasIdle = !this.state.mx && !this.state.my;
    this.state.mx = Math.round(mx * 20) / 20;
    this.state.my = Math.round(my * 20) / 20;
    this.flush(false, !wasIdle && (this.state.mx || this.state.my));
  }

  initButtons() {
    for (const btn of document.querySelectorAll('.pbtn')) {
      const key = btn.dataset.btn;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        this.btnPointers.set(e.pointerId, key);
        btn.classList.add('down');
        navigator.vibrate?.(8);
        this.updateButtons();
      });
      const up = (e) => {
        if (!this.btnPointers.has(e.pointerId)) return;
        this.btnPointers.delete(e.pointerId);
        if (![...this.btnPointers.values()].includes(key)) btn.classList.remove('down');
        this.updateButtons();
      };
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
    }
  }

  updateButtons() {
    const held = new Set(this.btnPointers.values());
    for (const k of ['a', 'b', 'x', 'y']) this.state[k] = held.has(k);
    this.flush();
  }

  flush(heartbeat = false, throttle = false) {
    if (!this.enabled) return;
    const s = this.state, now = performance.now();
    const key = `${s.mx},${s.my},${+s.a}${+s.b}${+s.x}${+s.y}`;
    if (heartbeat) { if (now - (this.lastT || 0) < 45) return; }
    else if (key === this.lastSent) return;
    else if (throttle && now - (this.lastT || 0) < 33) {   // solo dirección de la palanca: se agrupa
      if (!this.pendingT) this.pendingT = setTimeout(() => { this.pendingT = null; this.flush(); }, 33 - (now - (this.lastT || 0)));
      return;
    }
    if (this.pendingT) { clearTimeout(this.pendingT); this.pendingT = null; }
    this.lastSent = key; this.lastT = now;
    this.send({ t: 'input', ...s });
  }
}
