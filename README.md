# Prototipo local de peleas (Fase 5)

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
3. Cada uno elige personaje (hay 16; los de "Próximamente" aparecen apagados). En el teléfono ves la vista 3D, stats, habilidades con su secuencia y tipo, la pasiva e interacciones. Toca **Listo** en ambos.
4. En la PC: clic en *Arena libre*, *Combate en equipos*, *Captura la bandera* o *Modo jefe* (o Enter = arena).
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

### Personajes con modelo (los 21)
- Todos comparten **una malla y un UV** (los OBJ de Pablo) y **una biblioteca de animaciones**: `public/assets/characters/base/base.glb` (36 clips: Spiderman sin prefijo, `cap_*`, `bp_*`, `mrf_*`).
- En cada JSON: `"modelo": { "textura": "<id>", "estilo": "spi|cap|bp|mrf", "extras": [...] }`. La textura es `public/assets/characters/textures/<id>.png`; `estilo` elige quieto/correr/salto; `extras` agrega piezas de pocos polígonos pegadas a los huesos: `escudo` (Cap), `capa` (Moon Knight, Tormenta), `cola` (Nightcrawler), `baston` (Mr. Knight; `"uno": true` = uno largo, Gambito), `flamas` (Ghost Rider), `garras` (Wolverine), `pinchos` (Abominación), `gabardina` (Gambito). `"ancho"` ensancha el modelo (Hulk 1.3, Abominación 1.22). `"solo"`/`"sin": "<identidad>"` los muestra u oculta según la identidad.
- Cada movimiento puede llevar `"anim": "cap/lanzar"` (clip de la biblioteca). Si falta, se usa la del tipo de acción (golpe, barrida, voltereta…). `"animPendiente"` documenta qué animación propia falta y cuál la sustituye.
- Estados: congelado detiene la animación; aturdido = `cap/recibir`; vuelo = `cap/salto`; moto = `cap/agachado`; esquiva (Y) = voltereta de Black Panther para todos.
- **Texturas:** Spiderman, Cap y Mr. Fantástico usan las de Pablo (`assets-src/`). Las otras 14 (y Antorcha Humana rubia para después) se pintan por código: `python3 -I tools/paint/paint.py "assets-src/spiderman/Spiderman Modelo.obj" public/assets/characters/textures [id]`. Cada personaje es una función con colores planos por zona del cuerpo (cabeza, cara, ojos, torso, brazos, guantes, piernas, botas…).
- **Regenerar el GLB** (necesita Playwright): `node tools/rig/bake.mjs`. Toma `assets-src/spiderman/` (malla + clips base) y `assets-src/anims/{cap,bp,mrf}/`, riggea la malla por código, deja todo en su lugar, ajusta la altura de cadera de cada fuente y corrige el GLB girado de Spiderman.

### Iconos de personaje
- `"icono": "/assets/icons/<id>.png"` en cada JSON de personaje (PNG circular, 256 px, en `public/assets/icons/`). Se ve en la selección del teléfono, en el lobby y, en cuanto un jugador elige personaje, arriba al centro de la pantalla (borde del color del jugador), también durante la partida. Original en `assets-src/iconos/`. Sin `icono` se muestra la inicial.

### Agregar un personaje
Copia un JSON de `data/characters/`, cambia `id`, `name`, `color`, `stats` y en `moves` asigna a cada entrada (`"B"`, `"A+B"`, `"B+B+Y+A+B"`, `"mantener B"`) una habilidad del registro (`punch`, `sweep`, `diveStrike`, `dash`, `backstep`, `glider`, `projectile`, `zone`, `mine`, `charge`, `guard`, `buff`, `evade`, `counter`, `grab`, `bombRun`, `dance`, `flight`, `teleport`, `beam`, `bolt`, `barrier`, `drain`, `sprint`, `autoEvade`, `blink`, `vehicle`, `identity`, `leap`, `storm`) con `tipo` (golpe/proyectil/area), `interrumpe`, `final`/`fuerte` opcionales y sus `params`. La `pasiva` elige una de `server/game/passives/`. Reinicia el servidor: si algo no existe o un combo final contiene a otro, avisa al arrancar. Para que se vea con modelo, agrega `"modelo": { "textura": "<id>", "estilo": "spi" }` y su textura.

## Cómo funciona la red
- **El servidor manda.** El teléfono solo envía `{mx, my, a, b, x, y}` cuando cambia y un latido cada 50 ms. El servidor simula a **60 Hz** (movimiento, colisiones, daño, estados, objetos) y envía el estado a la pantalla a **30 Hz**.
- La pantalla dibuja con **~90 ms de retraso** e interpola entre estados para que el movimiento sea fluido aunque el WiFi tenga variaciones.
- Los toques muy cortos no se pierden: el servidor guarda cada pulsación y liberación con su hora hasta el siguiente tick.

## Fase 5: personajes nuevos, audio y modos
- **Personajes nuevos** (`data/characters/`): Electro, Rogue, Nightcrawler, Moon Knight (cambia a Mr. Knight con A›X›Y›B›B›B), Ghost Rider y Tormenta. Sistemas genéricos nuevos en `server/game/abilities/powers.js`: vuelo temporal, teletransporte que respeta paredes, rayo dirigido (se carga), relámpago, barrera, absorber con robo de vida, esprint, esquiva automática, golpes múltiples teletransportándose, vehículo, cambio de identidad, salto a objeto y tormenta. Estados: congelado, enraizado, quemadura (también se ve en el teléfono afectado), lento y barrera. Carga acumulable (Electro).
- **Modos:** *Combate en equipos* (equipos de 3, gana el primero en 15 KOs) y *Captura la bandera* (2 equipos, 3 capturas; la bandera se suelta al caer o al morir y vuelve a su base a los 10 s). Sin fuego amigo. Con la bandera no se puede volar, teletransportarse, hacer esprint ni otros movimientos especiales (la esquiva sí).
- **Audio en los teléfonos** (nunca en la pantalla): volumen general/efectos/voz y silencio en el botón ♪. `public/assets/audio/audio_manifest.json` lista los 144 archivos esperados y cuáles faltan; un archivo que falta solo avisa en la consola. No hay voces incluidas: van en `public/assets/audio/<personaje>/` con los nombres del manifiesto.
- **Próximamente** (`data/pendientes.json`): 24 personajes con icono y notas, apagados en los menús.
- Todo número está en `server/config.js` (`flight`, `teleport`, `energy`, `status`, `teams`, `ctf`, `audio`).

## Wolverine, Hulk, Abominación y Gambito
- Fichas de Pablo en `data/characters/`. Sistemas nuevos reutilizables: pasiva `segundaVida` (Wolverine: una vez por vida un golpe mortal lo deja con 50 %), `grab` con `carry` (se lleva al rival y lo avienta), `mantener A` (salta al tocar; mantenido, sale el movimiento), `evade` con `counter` (contraataca si esquiva a alguien cerca), `dash` con `toTarget`, `charge` con `stun` y modo `wave` (onda alrededor), `overloadObject` (vuelve explosivo el objeto más cercano) y proyectil `card`.

## Audio sintetizado
- Mientras no haya archivos, el teléfono genera los sonidos con Web Audio (`public/controller/synth.js`): impactos, explosiones, trueno, hielo, fuego, teletransporte, voltereta, KO, bandera, victoria, telaraña, goma, garras, cartas, electricidad, viento, motor, rugido y gruñidos de esfuerzo/daño/muerte con un tono por personaje (Moon Knight sin voz). No son voces ni frases: las frases solo suenan con el archivo de Pablo.
- Un archivo puesto en `public/assets/audio/` gana sobre el sintetizado. En el panel ♪: casilla "Sonidos sintetizados" y botón "Probar sonido".

## Modo jefe
- Un jugador real al azar es el **jefe** (el muñeco nunca): 1.4 veces más grande, con corona, vida = vida del personaje × (1.5 + 1 por héroe), 1.5 veces más daño, recibe 35 % del empuje, 40 % del aturdimiento, 20 % de los derribos y la mitad del congelado/enraizado.
- Los demás son **héroes** con 3 vidas cada uno; sin vidas quedan fuera (su teléfono avisa cuántas les quedan). Ganan si derrotan al jefe; el jefe gana si caen todos.
- Arriba a la izquierda: barra de vida del jefe y corazones de cada héroe. Todo en `server/config.js` → `boss`.

## Fase 6: Juggernaut, Coloso, La Mole, Antorcha Humana y Deadpool
- **Fichas** en `data/characters/` (una por personaje). Lógica propia en `server/game/special/<personaje>.js`; lo reutilizable en `server/game/abilities/heavy.js` y `combat.js`.
- **Sistemas genéricos nuevos:**
  - `rush` (embestida en línea recta): `breakArmored` rompe pilares, postes y compuertas; `objectDamage` daña edificios; `carryPlayers` arrastra rivales y los aturde al final.
  - `strike` (golpe con `forceDown`/`downTime`, `around` = alrededor), `flurry` (ráfaga de N golpes) y `throwPlayer` (levanta y avienta).
  - `slam`: empujado contra pared u objeto = daño y aturdimiento extra.
  - Peso: `"peso"` (ligero/medio/pesado/coloso) y `"levanta"` en el JSON, reglas en `config.weight`.
  - Interacciones (X): `lanzarJugadores` (B lanza, X suelta; al aliado lo sube alto), `fuerzaBruta` (abre compuertas) e `interactParams.levantaPesado`.
  - Estados `steel` (indestructible) y `reflect` (devuelve el daño).
  - Pasivas `inmunidad` (categorías de daño, `config.damageCategories`, incluye `psiquico`), `regeneracion`, `formaFuego` y `cuerpoDeAcero`.
  - `rain` (lluvia de proyectiles), `placeBomb` (máximo en config), `selfDestruct` (reglas por modo en `config.explosive`) y `screenCover` (imagen que tapa la pantalla, `config.screenCover`).
- **Esquiva de los lentos** (Movilidad ≤ 4): paso corto (60 % de distancia) con 1.7 veces de espera (`config.dodge.slow`).
- **Bandera:** los pesados con bandera van a 75 % (`ctf.heavyCarrierSpeed`). Las embestidas cuentan como movimiento especial, así que no se usan con bandera.
- **Modelos propios:** `tools/rig/bake-model.mjs` convierte los FBX de Mixamo a GLB. Formas de uso:
  - FBX con piel: `--out <glb> --fbx <fbx> --tex <img>`.
  - FBX + OBJ con varios materiales: `--fbx <fbx> --obj <obj> --tex mat=<img> ...`. Arma un atlas de texturas.
  - Solo OBJ: `--obj <obj> --rig <fbx sin malla> --tex <img>`. Riggea por código.
  - `--color #hex` sin textura; `--rotate 180` si el modelo queda de espaldas.
  - Esqueleto Biped de 3ds Max (Abominación): `--bones bip` lo renombra a Mixamo y el juego reajusta las animaciones de la biblioteca a su postura; sus animaciones propias van dentro del GLB con `--anim abo_golpe=<fbx>`.
  Con esto se hicieron Abominación, Juggernaut, Gambito, Wolverine, Duende Verde, Antorcha, Black Panther y Capitán América (fuentes en `assets-src/modelos/`). `base.glb` tiene 130 clips con prefijo por personaje: `jug_ gam_ cont_ bpn_ capn_ col_ gob_ tor_ wol_`. El fuego del cuerpo y de la cabeza usa `public/assets/fx/fuego.png` (de Pablo, fondo quitado). Faltan texturas de Pablo: Black Panther (1102_d.png, va en negro liso), Coloso (7802_d.png, sigue el modelo anterior) y la cara del Duende Verde.
- **FX:** `public/assets/fx/rayo.png` y `nube.png` (de Pablo, con fondo quitado) en relámpagos, zona eléctrica, tormenta, humo y teletransporte.
- **Texturas:** se pintan con luz suave, ruido de tela, piel, roca o metal, costuras entre colores y sin ojos.
- **Final de Deadpool:** la imagen va en `public/assets/fx/deadpool_pantalla.png`. Si falta, sale un fondo de franjas con el texto.

## Fuera de esta fase
Modo coliseo, mapas elaborados, voces y efectos de audio, animaciones propias de los personajes nuevos y los 15 de "Próximamente".

> Nota: los personajes, iconos y texturas son de Marvel. Sirven para el prototipo privado; hay que reemplazarlos antes de publicar o vender el juego.

## Fase 7: controles nuevos y personajes rehechos

- **Controles 2** (personajes con `"controles": 2`): palanca = moverse, **A** salto, **B** ataque, **X** guardia (mantener), **Y** acción (recoger/cargar objetos). Y mantenido + palanca = caminar.
- Entradas nuevas en los JSON: `"mantener B"`, `"A+mantener B"` (secuencia que termina manteniendo), `"mantener B+Y"`, `"mantener B+girar"` (mantener y dar una vuelta a la palanca). `"anims"`: cadena de golpes de B (cada B seguido usa la siguiente). `"animSeq"`: [inicio, bucle, final].
- Fichas nuevas: `hp` (se divide entre `config.v2.hpScale` = 8 para el juego), `agilidad`, `distancia` y `defensa` (la defensa sube la reducción de la guardia).
- Solo **Spiderman, Hulk y Nightcrawler** son jugables (`"jugable": false` en los demás: se ven en gris, "No jugable"). Sus versiones anteriores quedan como `*-clasico.json` ocultas, solo para pruebas.
- Modelos con esqueleto Biped (Bip01) y todas sus animaciones dentro del GLB: `node tools/rig/bake-model.mjs --out <glb> --fbx <fbx> --bones bip --anims-self spm --rotate -90 --tex ...`. Animaciones de estado en `modelo.animaciones` (idle, idleLong, run, walk, stop, jump, doubleJump, guard, guardHit, charge, hurt, spun, tied, held, down, ko, select, ready, start).
- Habilidades nuevas en `server/game/abilities/v2.js`: blinkStrike, teleGrab, skyLaunch, swing, burst, shove.

## Modo misiones (Ultron y su meca)

- 3 oleadas de drones, luego Ultron (`data/characters/ultron.json`) y, al caer, su meca gigante (`meca.json`, `config.mission.meca`). La misión se gana al destruir el meca.
- Ultron: modelo `public/assets/characters/ultron/ultron.glb` (hecho con `tools/assets/ultron-glb.mjs`); no trae animaciones, usa las de Hulk reajustadas (`"biblioteca"`).
- Meca: `meca.glb` hecho con `bake-model --bones bip --keep-rest 1` y animaciones por código (`tools/assets/meca-anims.mjs`: quieto, caminar, pisotón, misiles, onda, golpe, caída). IA `"ia": "mech"`: pisotón al frente, misiles sobre los héroes y onda alrededor; todos avisan con un aro en el piso (ability `telegraph`) y no dañan a las máquinas.
- Para probar: `MISION_INICIO=jefe` o `MISION_INICIO=meca` al arrancar el servidor salta directo a esa fase.
## Edificios, objetos de calle y zona translúcida

- **Edificios** (`edificio-01` … `edificio-10`, `public/assets/objects/edificios/`): GLB con texturas, sirven de muro y azotea (se choca, se camina encima, Spiderman los trepa con X). Indestructibles. Se regeneran desde el paquete original con `node tools/assets/buildings.mjs <Buildings.glb> [--scale 0.3]` (parte el archivo en un GLB por edificio, texturas a JPEG de 512 px, escribe `data/objects/edificio-NN.json`).
- **Objetos de calle con 3 etapas de destrucción** (`barrera`, `buzon`, `parquimetro`, `telefono`, `refresquera`, `bote`, en `public/assets/objects/calle/`): cada GLB trae los nodos `etapa1` (entero), `etapa2` (menos de la mitad de vida) y `etapa3` (destruido: quedan los restos sin choque hasta que reaparece). `"modelo": { "archivo": "calle/buzon.glb", "etapas": 3 }`. Se regeneran con `node tools/assets/props.mjs "<Retro Street Pack>" [texturas extra]`.
- **Zona translúcida**: cuando un personaje queda detrás de un objeto alto, solo el círculo del objeto que lo tapa se aclara con un tramado (shader en `public/common/seethrough.js`, hasta 12 personajes, sin ordenar transparencias). Lo demás del objeto se ve normal.
- Los modelos de objetos se precargan y compilan en el lobby (`objectModels` del WELCOME), igual que los personajes.

## Calles y carros
- El piso de las zonas `carretera` se arma con módulos de calle (recta, cruce, paso peatonal junto a cada cruce), planos y sin escalones; todo va en una sola malla. `"suelo": { "calles": false }` vuelve al piso simple.
- 5 carros (`carro-1` a `carro-5`; `-x` = girado 90°). Son cobertura, se destruyen en 3 etapas (entero, abollado y oscuro, quemado sin llantas) y reaparecen a los 45 s. Solo los personajes con fuerza ≥ 9 (Hulk, Venom) los levantan (Y) y los lanzan (B); `config.interact.fuerzaPesado`.
- Regenerar: `node tools/assets/cars.mjs` (lee `assets-src/modelos/carros/`) y `CHROME=/usr/bin/google-chrome node tools/assets/roads.mjs "<fbx>" <png>`. Ninguno de los dos paquetes trae licencia: confirmarla antes de publicar.

## Wolverine

- Modelo `public/assets/characters/wolverine/wolverine.glb` (41 animaciones con prefijo `wol_`), hecho con `node tools/rig/bake-model.mjs --out public/assets/characters/wolverine/wolverine.glb --fbx assets-src/modelos/wolverine/source/03_wolverine.fbx --bones bip --anims-self wol --rotate -90 --tex assets-src/modelos/wolverine/textures/0304_d.png`. Ficha de Pablo en `assets-src/modelos/wolverine/Wolverine.txt`.
- Y: con un rival en el piso cerca lo ataca y recupera como vida el daño que hace (`clawDrain`); si hay un objeto, lo toma; si no, dash. Mantener Y atrapado o inmovilizado: se suelta (`escape`).
- `"espera"`: quieto 4 s, junto a una pared se recarga (`lean`) y junto a un objeto de 0.7 a 1.35 m se sienta de espaldas a él (`sit`, luego `sitLoop`). El estado lleva `es` (1 pared, 2 sentado).

## Venom

- B cadena de golpes; mantener B carga; X›B aturde y frena; A›B barrida; Y›B golpe al piso.
- Y tocada moviéndose = sprint (2.5 s); Y mantenida con la palanca = caminar (ahora igual para todos).
- A›mantener A = columpio como Spiderman, máximo 7 s y sin pegarse a paredes.
- Y›X›A›B = controla 6 s al rival de enfrente (2.6 m): su palanca y botones pasan al teléfono de Venom, ataca a sus propios aliados y su teléfono avisa. Venom queda quieto; si lo golpean, lo suelta. No sirve con aliados ni con Ultron; con drones sí.
- Pose de aburrido tras 6 s quieto. Caída y KO = death_gen (recortado para que no se levante: `"clip@t"` en animaciones).
- Prueba: /home/user/scripts/t13.mjs (fuera del repo).

## Doctor Strange

- Modelo `public/assets/characters/strange/strange.glb` (prefijo `str_`). El FBX traía un hueso `Bip01` suelto en la piel que dejaba el GLB roto; bake-model ahora lo cambia por la cadera.
- B = proyectil por cada B (cadena de 6 animaciones); mantener B = disparo cargado; X›B desorienta; Y›X escudo 4 s; X›A levanta a los cercanos (3.5 m); X›mantener Y proyectil que congela 2.2 s.
- A›mantener A = vuela mientras mantenga A (flight con `whileHeld`); al soltar baja.
- Mantener Y = portal (5 s) junto a él con salida al azar en suelo libre a 8 m o más; lo cruza cualquiera. Área `portal` en el servidor y en effects.js.
- Espera: una de `esperaAzar` al azar. Sin derribo/KO propios: usa zone_strange1_zone3 (acostado).
- Prueba: /home/user/scripts/t14.mjs (fuera del repo).

## Opciones de pantalla

En la pausa (P) de la PC: mostrar u ocultar los avisos de arriba (también con la tecla T; vienen ocultos) y el marcador. En el teléfono, en Salir: mostrar u ocultar el ping. Se recuerdan en cada navegador.

## Diagnóstico de rendimiento

- En la pantalla, la tecla **D** (o abrir con `?debug`) muestra los fps, el ping, el retraso de interpolación y el jitter.
- Cada teléfono muestra su ping arriba a la derecha.
- Si los fps salen bajos, el problema es la PC. La resolución interna baja sola.
- Si el ping o el jitter salen altos, el problema es el WiFi. Ayuda usar 5 GHz y conectar la PC por cable.

## Publicar en internet

- El servidor arranca sin `await` de nivel superior (se puede cargar con `require()`, como hace Passenger/LiteSpeed) y acepta `PORT` como número o como ruta de socket.
- QR: con `PUBLIC_URL=https://mi-dominio.com` el QR usa ese dominio. Sin ella, si la pantalla se abre desde un dominio, el QR toma ese dominio (y https si el proxy lo indica); en la red local sigue usando la IP.
- **Requisito:** el hosting debe aceptar WebSockets entrantes (`/ws`). Los planes Web y Cloud de Hostinger no los aceptan; hace falta un VPS u otro servicio con Node y WebSockets.
