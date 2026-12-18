# Prototipo local de peleas (Fase 4, en curso)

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

## Probar con 1 teléfono (muñeco de práctica)
1. `npm start`, abre `http://localhost:3000/` en la PC y entra con tu teléfono.
2. Elige personaje y toca **Listo** (basta 1 jugador; para exigir más: `MIN_PLAYERS=2 npm start`).
3. En la pantalla de modos elige **Muñeco de práctica** (qué personaje usa) y su **comportamiento**: *Quieto* (saco de golpes) o *Ataca* (te persigue, golpea y a veces esquiva). Luego *Arena libre*.
4. El muñeco reaparece a los 3 s tras un KO. Se puede expulsar desde la pausa. La opción se recuerda para la siguiente partida.

## Probar con 2 teléfonos
1. `npm start` y abre `http://localhost:3000/` en la PC.
2. **Teléfono 1 y 2:** escanea el QR, escribe tu nombre, *Entrar*, gira a horizontal.
3. Cada uno elige personaje (hay 6). En el teléfono ves la vista 3D, stats, habilidades con su secuencia y tipo, la pasiva e interacciones. Toca **Listo** en ambos.
4. En la PC: clic en *Arena libre* (o Enter).
5. La cámara (45°) sigue a todos y se aleja/acerca para que todos quepan en pantalla.

### Controles
| Entrada | Qué hace |
|---|---|
| Joystick | Mover en 2 ejes (arriba = alejarse de la cámara). |
| **A** | Saltar (instantáneo). |
| **B** | Golpe. Si cargas algo, lo lanza. |
| **X** | Interactuar según lo que tengas cerca o enfrente (ver cada personaje). |
| **Y** | **Esquivar**: voltereta corta hacia donde apunta la rueda (hacia atrás si no la tocas). Invulnerable 0.3 s; distancia y enfriamiento según Movilidad (3 m / 1.5 s con Movilidad 5). |
| **Secuencia** `A›B`, `B›B›Y›A›B`… | Botones uno tras otro, máximo **0.4 s** entre cada uno. |
| **Mantener B** (solo Capitán, Red Skull y Mr. Fantástico) | Carga 0.25–1 s y suelta. Toque corto = golpe normal. |

**Cómo se resuelve una secuencia ("inmediato + remate"):** cada botón hace su acción en cuanto lo tocas (A salta, B golpea, X interactúa). Si el siguiente botón completa una secuencia, ese último botón dispara la habilidad en lugar de su acción simple. Gana siempre la secuencia más larga. Ejemplo: `B›Y` hace golpe y luego barrida; `A›B` salta y en el aire lanza la habilidad. **Y** esquiva al instante salvo que complete un combo (`B›Y`) o continúe uno ya empezado de 2+ botones (la Y de `B›B›Y›A›B`). Lo que aprietes durante la voltereta sale al terminarla (`Y›B` de Black Panther = voltereta y contraataque). Las ventanas están en `server/config.js` (`input.seqGap`, `input.holdThreshold`).

**Tipos de ataque** (`config.attackTypes`): **golpe**, **proyectil** y **área**. Todos se esquivan con la voltereta o moviéndote. El contraataque y el escudo elástico solo responden a golpes; la guardia frena proyectiles. Un movimiento con `"interrumpe": true` cancela cargas y guardias (barridas y golpes bajos).

### Checklist por personaje
`›` = en secuencia. En el teléfono, abajo del control, aparece el resumen del personaje.

**Spiderman** · pasiva *Sentido arácnido*: rayitas amarillas sobre su cabeza y vibración del teléfono antes de que lo ataquen (60 %).
B golpe · A›B telaraña (ralentiza) · A›X impulso · A›Y trampa de telaraña (inmoviliza 1 s al primero que la pisa) · B›X golpe en picada · B›Y barrida (interrumpe) · **B›B›Y›A›B** red total (jaula) · X a un **poste**: se columpia y sale disparado hacia donde apuntes · X a un pilar: sube · X a una caja lejana: la atrae.

**Duende Verde** · pasiva *Suero inestable*: con menos de 35 % de vida, +20 % velocidad y daño (rombo sobre la cabeza).
A›B bomba en arco · A›X planeador · A›Y bomba de humo (en su lugar) · B›X embestida · B›Y bomba de suelo · **A›A›X›B›B** lluvia de bombas · X en la terminal abre/cierra la compuerta.

**Capitán América** · pasiva *Inquebrantable*: ignora un derribo cada 12 s.
B›B›B combo · **mantener B** golpe contundente · A›B el escudo rebota entre hasta 3 enemigos y vuelve (sin escudo no puede usarlo) · B›Y golpe bajo · **A›Y y mantén Y** guardia: frena golpes de frente y proyectiles, protege a quien esté detrás · **X›X›X›B›B** onda de impacto · X sobre la **placa verde**: deja el escudo y se abre la compuerta este 8 s · X junto a un jugador derribado: lo levanta.

**Red Skull** · pasiva *Recuperación HYDRA*: tras 4 s sin daño regenera 2/s hasta 60 %.
A›B pistola · B›X disparo descendente (marca a distancia) · A›Y dispositivo (aura de reducción de daño) · B›Y patada baja · **mantener B** disparo potente que atraviesa · **X›B›X›B›X** tormenta eléctrica (daña y aturde) · X en un barril/caja: lo sobrecarga y explota en 2 s.

**Mr. Fantástico** · pasiva *Cuerpo elástico*: 40 % menos empuje, no se aturde con golpes simples.
**mantener B** brazo concentrado · A›B atrapar (brazo azul) · A›X impulso · A›Y escudo elástico 1.5 s (devuelve proyectiles, rechaza golpes) · X›Y empujón · **A›X›Y›B›X** cruz elástica · X a distancia (6 m): atrae objetos, se jala a postes/pilares, levanta a un derribado.

**Black Panther** · pasiva *Acecho*: tras 3 s sin atacar ni recibir daño, su siguiente golpe hace +50 % (rombo morado).
B›B›B garras · A›B descarga · A›X golpe al piso · X›Y explosión cinética (más grande cuanto más daño recibió, anillo morado) · Y›B contraataque (si le pegan en la ventana, devuelve el golpe) · **X›X›B›B›Y** danza del rey · X a un poste o edificio (5 m): salta y se impulsa · X junto a caja/pilar: trepa.

**Escenario:** los **edificios** grises tienen vida: se agrietan al 66 % y 33 % y se derrumban con escombros (los ataques fuertes les hacen ×2.5); reaparecen a los 45 s · los **postes** son obstáculos para todos menos Spiderman, Black Panther y Mr. Fantástico · la **placa verde** abre la compuerta este con el escudo del Capitán o con un objeto pesado encima · los barriles explotan al romperse.

**Salir / expulsar / reingreso:** igual que la Fase 2 (*Salir* en el teléfono, × en la PC, recargar el teléfono retoma el lugar).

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
  game/InputBuffer.js      Secuencias con ventana de tiempo, mantener B, esquiva en Y.
  game/dodge.js            Voltereta universal (Y).
  game/dummy.js            Muñeco de práctica (jugador controlado por el servidor).
  game/physics.js          Movimiento XZ + salto, colisiones con cajas y entre jugadores.
  game/combat.js           Tubería de daño: esquiva por tipo, contra, pasivas, guardia, resistencia, derribo, KO.
  game/abilities/          Habilidades genéricas: melee, movement, projectiles, areas, charge, defense,
                           control, ultimates + registro (index.js).
  game/passives/           Pasivas (ganchos onTick, modifyIncoming/Outgoing, onDamaged, onAttack, speedMul).
  game/objects.js          Cargar/lanzar, daño, edificios, reaparición, terminal/compuerta, placa.
  game/interact.js         Qué hace X según el contexto.
public/
  common/shapes.js         Cápsulas, objetos y su animación por estado.
  display/camera.js        Cámara 45° con zoom dinámico.
  display/render.js        Escena, interpolación, objetos.
  display/effects.js       Telarañas/brazos, bombas, escudo, humo, minas, marcas, cruz, tormenta, escombros.
  display/ui.js            Lobby, modos, pausa, expulsar.
  controller/              Teléfono: ingreso, selección, control, salir.
```

### Modelos, texturas y suelo
- **Objetos** (`data/objects/*.json`): `"modelo": { "archivo": "objetos.obj", "pieza": "Cube", "textura": "caja.jpg" }` usa una pieza de un OBJ con su textura, escalada a `dims` (solo visual; la colisión sigue siendo la caja). `"textura": { "archivo": "cemento.jpg", "metros": 3, "transparente": false }` repite la textura sobre la caja cada N metros; `transparente` vuelve hueco lo oscuro (rejas). Los archivos van en `public/assets/objects/` o `public/assets/terrain/`.
- **Suelo** (`data/maps/*.json`): `"suelo": { "base": "tierra", "metros": 4, "zonas": [ { "tipo": "carretera", "x": 0, "z": 0, "w": 40, "d": 5 } ] }`. Cada tipo es `public/assets/terrain/<tipo>.jpg`; las zonas se dibujan en orden, una encima de otra.
- El servidor avisa al arrancar si falta algún archivo.

### Personajes con modelo (Spiderman)
- `data/characters/spiderman.json` → `"modelo"`: el GLB riggeado y qué animación va en cada estado (`idle`, `run`, `air`, `punch`, `dodge`, `sweep`, `dive`, `zip`, `cast`, `down`, `ko`…) más su velocidad. Sin `"modelo"` el personaje sigue siendo cápsula. La colisión no cambia.
- El GLB se genera desde los archivos originales de `assets-src/spiderman/` (OBJ sin huesos + animaciones Mixamo sin malla): `tools/rig/bake.mjs` pone el esqueleto de las animaciones dentro de la malla, ajusta los brazos a la pose A del modelo, reparte pesos por cercanía a cada hueso, deja las animaciones en su lugar (correr = `Standard Run.fbx`; si falta, genera uno simple) y corrige caras invertidas y la escala del OBJ.
- Para regenerarlo (necesita Playwright): `npm i -D playwright && npx playwright install chromium && node tools/rig/bake.mjs assets-src/spiderman`.
- Si después consigues el FBX "With Skin" de Mixamo, se puede reemplazar el GLB sin tocar el juego.

### Iconos de personaje
- `"icono": "/assets/icons/<id>.png"` en cada JSON de personaje (PNG circular, 256 px, en `public/assets/icons/`). Se ve en la selección del teléfono, en el lobby y, en cuanto un jugador elige personaje, arriba al centro de la pantalla (borde del color del jugador), también durante la partida. Original en `assets-src/iconos/`. Sin `icono` se muestra la inicial.

### Agregar un personaje
Copia un JSON de `data/characters/`, cambia `id`, `name`, `color`, `stats` y en `moves` asigna a cada entrada (`"B"`, `"A+B"`, `"B+B+Y+A+B"`, `"mantener B"`) una habilidad del registro (`punch`, `sweep`, `diveStrike`, `dash`, `backstep`, `glider`, `projectile`, `zone`, `mine`, `charge`, `guard`, `buff`, `evade`, `counter`, `grab`, `bombRun`, `dance`) con `tipo` (golpe/proyectil/area), `interrumpe`, `final`/`fuerte` opcionales y sus `params`. La `pasiva` elige una de `server/game/passives/`. Reinicia el servidor: si algo no existe o un combo final contiene a otro, avisa al arrancar.

## Cómo funciona la red
- **El servidor manda.** El teléfono solo envía `{mx, my, a, b, x, y}` cuando cambia y un latido cada 50 ms. El servidor simula a **60 Hz** (movimiento, colisiones, daño, estados, objetos) y envía el estado a la pantalla a **30 Hz**.
- La pantalla dibuja con **~90 ms de retraso** e interpola entre estados para que el movimiento sea fluido aunque el WiFi tenga variaciones.
- Los toques muy cortos no se pierden: el servidor guarda cada pulsación y liberación con su hora hasta el siguiente tick.

## Fuera de esta fase
Modos de juego (coliseo, bandera, jefe, equipos), mapas elaborados, modelos finales y más personajes.

> Nota: los 6 personajes son marcas de Marvel. Sirven para el prototipo privado; hay que reemplazarlos antes de publicar o vender el juego.
