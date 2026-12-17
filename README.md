# Prototipo local de peleas (Fase 2)

Juego de peleas 3D (cámara a 45°) para 2 a 12 jugadores en la misma pantalla. La PC o laptop es el servidor y muestra el juego. Cada teléfono escanea un QR y se vuelve un control, sin instalar nada.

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
| `MAP=prueba` | Mapa a cargar desde `data/maps/`. |

## Probar con 2 teléfonos
1. `npm start` y abre `http://localhost:3000/` en la PC.
2. **Teléfono 1 y 2:** escanea el QR, escribe tu nombre, *Entrar*, gira a horizontal.
3. Uno elige **Spiderman** y el otro **Duende Verde**. En el teléfono ves su vista 3D, stats, habilidades con su botón e interacciones. Toca **Listo** en ambos.
4. En la PC: clic en *Arena libre* (o Enter).
5. La cámara (45°) sigue a todos y se aleja/acerca según qué tan separados estén.

### Controles
| Entrada | Qué hace |
|---|---|
| Joystick | Mover en 2 ejes (arriba = alejarse de la cámara). |
| **A** (toque) | Saltar (tiene 0.09 s de preparación). |
| **B** (toque) | Golpe. Si cargas algo, lo lanza. |
| **X** (toque) | Interactuar: botiquín, recoger/soltar, terminal, planeador, telaraña a distancia (Spiderman). |
| **Y** (mantener) | Agacharse. |
| **Dos botones juntos** (≤ 0.09 s) o **mantener A/B + tocar otro** | Habilidad combinada. |
| **B,B,Y,A,B** (seguido, ≤ 0.4 s entre botones) | Red total de Spiderman. |

En el teléfono, abajo del control aparece el resumen de combinaciones del personaje.

### Checklist de prueba
**Spiderman:** B golpe · A+B telaraña (el otro va lento, con anillo azul) · A+X impulso hacia donde apuntas · A+Y evasión atrás · B+X salta y cae con onda que derriba · B+Y barrida · B,B,Y,A,B red blanca que inmoviliza (jaula) · X apuntando a un pilar a distancia: se engancha y queda arriba · X apuntando a una caja lejana: la atrae.

**Duende Verde:** A+B bomba en arco · A+X planeador ~3 s (luego queda en el suelo: acércate y X para recuperarlo) · A+Y humo + retroceso (ralentiza a quien entre) · B+X embestida · B+Y bomba de suelo con temporizador; pegado a un barril se adhiere y lo hace explotar · X en la terminal azul abre/cierra la compuerta amarilla.

**Objetos:** camina contra una caja para empujarla · X sobre una piedra la cargas y B la lanzas · X sobre caja/barril lo cargas (o arrastras si pesa más que tu fuerza) · botiquín con X cura 35 · los barriles explotan al romperse.

**Salir / expulsar / reingreso:**
- Teléfono: *Salir* (en el menú o arriba a la izquierda en partida) → confirmar. Su personaje desaparece y la sala sigue.
- PC: botón × junto a cada jugador en el lobby o en la pausa (dos clics para confirmar). El teléfono vuelve a la pantalla de ingreso.
- Bloquea o recarga un teléfono: el personaje se oculta y al volver retoma su lugar con la misma vida, mientras el servidor siga abierto.

### Si el teléfono no carga la página
- Misma red WiFi (no datos móviles ni red de invitados aislada).
- **Windows:** acepta el aviso del Firewall para *redes privadas*, o permite Node.js en *Firewall de Windows > Permitir una aplicación*.
- **macOS:** acepta "¿Permitir conexiones entrantes?" para `node`.
- IP equivocada en el QR: `HOST_IP=<tu IP> npm start` (PowerShell: `$env:HOST_IP="192.168.1.50"; npm start`).

## Estructura
```
data/characters/*.json     Un archivo por personaje: stats 1-10, botón -> habilidad con parámetros, interacciones.
data/objects/*.json        Tipos de objeto: tamaño, peso, vida, si se mueve, si reacciona, curación, explosivo, enganche...
data/maps/prueba.json      Mapa de prueba: tamaño, puntos de aparición y objetos colocados.
shared/protocol.js         Mensajes y fases compartidos.
server/
  index.js                 Express + WebSocket, IP local, QR.
  config.js                Frecuencias, ventanas de entrada, física, conversión de stats, combate.
  net.js, Room.js          Red, sala, fases, salir/expulsar, reconexión, loop de tick fijo.
  Player.js                Entradas crudas del teléfono.
  characters.js, objects.js, maps.js   Cargan y validan los JSON.
  game/Simulation.js       Orquesta el tick: entradas -> habilidades -> física -> objetos -> proyectiles -> zonas.
  game/InputBuffer.js      Toques, combinaciones y secuencias con ventana de tiempo.
  game/physics.js          Movimiento XZ + salto, colisiones con cajas y entre jugadores.
  game/combat.js           Daño, empuje, ralentizar/inmovilizar/derribar, explosiones, KO.
  game/abilities/          Habilidades genéricas (melee, movement, projectiles, areas) + registro.
  game/objects.js          Cargar/lanzar, daño, destrucción, reaparición, terminal/compuerta.
  game/interact.js         Qué hace X según el contexto.
public/
  common/shapes.js         Cápsulas, objetos y su animación por estado.
  display/camera.js        Cámara 45° con zoom dinámico.
  display/render.js        Escena, interpolación, objetos.
  display/effects.js       Telarañas, bombas, humo, minas, explosiones.
  display/ui.js            Lobby, modos, pausa, expulsar.
  controller/              Teléfono: ingreso, selección, control, salir.
```

### Agregar un personaje
Copia `data/characters/spiderman.json`, cambia `id`, `name`, `color`, `stats` y en `moves` asigna a cada entrada (`"B"`, `"A+B"`, `"B,B,Y,A,B"`…) una habilidad del registro (`punch`, `sweep`, `diveStrike`, `dash`, `backstep`, `glider`, `projectile`, `zone`, `mine`) con sus `params`. Reinicia el servidor. Si la habilidad o la entrada no existen, el servidor avisa al arrancar.

## Cómo funciona la red
- **El servidor manda.** El teléfono solo envía `{mx, my, a, b, x, y}` cuando cambia y un latido cada 50 ms. El servidor simula a **60 Hz** (movimiento, colisiones, daño, estados, objetos) y envía el estado a la pantalla a **30 Hz**.
- La pantalla dibuja con **~90 ms de retraso** e interpola entre estados para que el movimiento sea fluido aunque el WiFi tenga variaciones.
- Los toques muy cortos no se pierden: el servidor guarda los "flancos" de A y B hasta el siguiente tick.

## Fuera de esta fase
Modos de juego (coliseo, bandera, jefe, equipos), mapas elaborados, modelos finales y más personajes.

> Nota: Spiderman y Duende Verde son marcas de Marvel. Sirven para el prototipo privado; hay que reemplazarlos antes de publicar o vender el juego.
