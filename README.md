# Prototipo local de peleas (Fase 1)

Juego de peleas 2.5D para 2 a 12 jugadores en la misma pantalla. La PC o laptop es el servidor y muestra el juego. Cada teléfono escanea un QR y se vuelve un control, sin instalar nada.

## Requisitos
- Node.js 18 o superior.
- La PC y los teléfonos en **la misma red WiFi**.

## Ejecutar
```bash
npm install
npm start
```
La consola muestra algo así:
```
Pantalla principal:  http://localhost:3000/
Unirse (teléfono):   http://192.168.1.50:3000/controller/?room=ABCD
```
Abre la **pantalla principal** en el navegador de la PC (mejor en pantalla completa con F11).

Variables opcionales:
| Variable | Uso |
|---|---|
| `PORT=4000` | Cambia el puerto (3000 por defecto). |
| `HOST_IP=192.168.1.50` | Fuerza la IP del QR si detectó la equivocada (VPN, Docker, VirtualBox). |
| `MIN_PLAYERS=1` | Permite probar solo con un teléfono (`npm run solo` en macOS/Linux). |

## Probar con 2 teléfonos
1. Corre `npm start` y abre `http://localhost:3000/` en la PC.
2. **Teléfono 1:** escanea el QR, escribe tu nombre y toca *Entrar*. Gira el teléfono a horizontal.
3. **Teléfono 2:** lo mismo. Los dos nombres aparecen abajo en la pantalla principal.
4. En cada teléfono toca un personaje: verás la vista 3D, sus stats y, en la PC, el punto de color bajo el personaje elegido. Toca **Listo**.
5. Cuando los dos estén listos, la PC muestra **Modo de juego**. Haz clic en *Arena libre* o presiona Enter.
6. A pelear:
   - **Joystick (izquierda):** pon el dedo en cualquier parte de la mitad izquierda; abajo = agacharse.
   - **A** saltar · **B** golpe · **X** bloqueo (mantener) · **Y** agacharse.
   - **Abajo + A** sobre una plataforma: bajar de ella.
7. **Pausa:** botón `II` arriba a la derecha o tecla **P**. Desde la pausa puedes volver a la selección.
8. **Reconexión:** bloquea un teléfono o recarga la página. Al volver entra al mismo jugador, con su personaje (se guarda 60 s).

### Si el teléfono no carga la página
- Revisa que estén en la misma red (no en datos móviles ni en una red de invitados aislada).
- **Windows:** la primera vez acepta el aviso del Firewall para *redes privadas*, o permite Node.js en *Firewall de Windows > Permitir una aplicación*.
- **macOS:** acepta "¿Permitir conexiones entrantes?" para `node`.
- Si la IP del QR no es la de tu WiFi: `HOST_IP=<tu IP> npm start` (Windows PowerShell: `$env:HOST_IP="192.168.1.50"; npm start`).

## Estructura
```
data/characters.json       Personajes. Para agregar uno, copia un bloque (sin tocar código).
shared/protocol.js         Mensajes y fases compartidos entre cliente y servidor.
server/
  index.js                 Express + WebSocket, IP local, QR.
  config.js                Puerto, frecuencias y constantes de física y combate.
  net.js                   Recibe mensajes WS y detecta conexiones muertas (ping 4 s).
  Room.js                  Sala, fases, Listo, reconexión, loop de tick fijo.
  Player.js                Estado del jugador y sus entradas.
  characters.js            Carga y valida el JSON.
  game/Simulation.js       Física 2D, golpes, bloqueo, KO y reaparición (autoridad).
  game/Arena.js            Mapa de arena libre.
public/
  common/ws-client.js      WebSocket con reconexión automática.
  common/shapes.js         Modelos low poly a partir del JSON + animación por estado.
  display/                 Pantalla principal (lobby, modos, render Three.js, HUD, pausa).
  controller/              Teléfono (nombre, selección, joystick y botones).
```

## Cómo funciona la red
- **El servidor manda.** El teléfono solo envía `{mx, my, a, b, x, y}` cuando cambia y un latido cada 50 ms. El servidor simula a **60 Hz** y envía el estado a la pantalla a **30 Hz**.
- La pantalla dibuja con **~90 ms de retraso** e interpola entre estados para que el movimiento sea fluido aunque el WiFi tenga variaciones.
- Los toques muy cortos no se pierden: el servidor guarda los "flancos" de A y B hasta el siguiente tick.

## Personaje nuevo (ejemplo)
```json
{
  "id": "trueno", "name": "Trueno", "color": "#3a86ff", "shape": "box",
  "width": 1.0, "height": 1.9,
  "stats": { "maxHp": 120, "strength": 12, "speed": 6, "jump": 12 },
  "abilities": [{ "name": "Martillo", "desc": "Golpe fuerte." }],
  "combos": [{ "name": "Tormenta", "input": "B, B, B" }]
}
```
`shape`: `capsule`, `box`, `cone`, `cylinder` o `gem`. Reinicia el servidor para cargarlo.

## Fuera de esta fase
Combos, otros modos (coliseo, bandera, jefe, equipos), mapas elaborados y modelos finales.
