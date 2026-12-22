// Hornea la malla base riggeada + la biblioteca de animaciones de todos los personajes en un solo GLB.
// Todos los personajes comparten malla/UV; cada uno solo cambia la textura (data/characters/*.json -> modelo.textura).
// Uso: node tools/rig/bake.mjs            (lee assets-src/spiderman y assets-src/anims/*)
// Necesita "playwright" (preinstalado o npm i -D playwright). CHROME=<ruta> para usar otro Chrome.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const SRC = path.join(ROOT, 'assets-src') + '/';
const OUT = process.argv[2] || path.join(ROOT, 'public/assets/characters/base/base.glb');
const R = path.join(ROOT, 'node_modules/three') + '/';

// Biblioteca: carpeta en assets-src -> { clip del juego: archivo }. La primera carpeta da el esqueleto y la malla.
// Los clips de spiderman/ no llevan prefijo; los demás llevan "<carpeta>_".
// Prefijo corto de los clips de cada carpeta (si no, el nombre de la carpeta).
const PREFIX = { 'modelos/black-panther': 'bpn', 'modelos/capitan-america': 'capn', 'modelos/coloso': 'col', 'modelos/duende-verde': 'gob', 'modelos/antorcha-humana': 'tor', 'modelos/wolverine': 'wol' };
const LIB = {
  spiderman: {
    quieto: 'Idle.fbx', salto: 'A.fbx', guardia: 'Y.fbx', golpe: 'B.fbx', picada: 'B+X.fbx', barrida: 'B+Y.fbx',
    trampa: 'A+Y.fbx', caida: 'Caida.fbx', ko: 'Dying.fbx', levantarse: 'Getting Up.fbx', columpio: 'Telaraña en alturas.fbx',
    disparo: 'X o A+B.glb', correr: 'Standard Run.fbx',
  },
  'anims/cap': {
    quieto: 'Idle.fbx', correr: 'Run.fbx', salto: 'Jump.fbx', lanzar: 'A+B.fbx', agachado: 'A+y.fbx', patadaCaida: 'B+Y.fbx',
    recibir: 'Be push.fbx', combo: 'Combo.fbx', ko: 'Die.fbx', patada: 'Golpe fuerte.fbx', empujar: 'Push.fbx', guardia: 'Y.fbx',
  },
  'anims/bp': {
    quieto: 'Idle.fbx', correr: 'Run.fbx', salto: 'Jump.fbx', saltoAtaque: 'A+X.fbx', giro: 'Carga debil.fbx',
    voltereta: 'Esquivar.fbx', golpePiso: 'Hard explote.fbx', recibir: 'hit.fbx', impulso: 'impulsarse.fbx',
  },
  'anims/mrf': { quieto: 'Idle.fbx', empuje: 'Empuje.fbx' },
  'anims/jug': {
    quieto: 'Extra Idle.fbx', derribo: 'B+A.fbx', cubrirse: 'Cubrirse.fbx', ko: 'Die.fbx', embestida: 'Embestida.fbx',
    salto: 'Jump.fbx', lanzar: 'Lanzar.fbx', golpe: 'Punch.fbx', caminar: 'Walk.fbx',
  },
  'anims/gam': { ko: 'Die.fbx', baston: 'Golpe con palo.fbx', cartas: 'Lanzar cartas.fbx' },
  'anims/cont': {
    directo: 'Cross Punch.fbx', gancho: 'Hook.fbx', ganchoDer: 'Right Hook.fbx', codazo: 'Elbow Punching.fbx', codazo2: 'Illegal Elbow Punch.fbx',
    recibirCabeza: 'Big Hit To Head.fbx', recibir: 'Hit Reaction.fbx', aturdido: 'Stunned.fbx', rafaga: 'Punching.fbx',
    guardia: 'Fight Idle.fbx', guerrero: 'Warrior Idle.fbx', ninja: 'Ninja Idle.fbx', mareado: 'Dizzy Idle.fbx',
    granSalto: 'Big Jump.fbx', saltoAtaque: 'Jump Attack.fbx', saltoMutante: 'Mutant Jumping.fbx', mortal: 'Stylish Flip.fbx',
    esquivaAtras: 'Dodging Back.fbx', saltoArriba: 'Jumping Up.fbx', lanzarObjeto: 'Throw Object.fbx', granada: 'Grenade Throw.fbx',
    frisbee: 'Frisbee Throw.fbx', hechizo2: 'Two Hand Spell Casting.fbx', hechizo: 'Magic Spell Casting.fbx', jalar: 'Pull Heavy Object Stop.fbx',
    volar: 'Flying.fbx', flotar: 'Floating.fbx', patada: 'Soccer Pass.fbx', koVuelo: 'Flying Back Death.fbx', koAtras: 'Falling Back Death.fbx', koMutante: 'Mutant Dying.fbx',
  },
  // Modelos mejorados de Pablo (Personajes mejorados.zip): sus animaciones de Mixamo.
  'modelos/black-panther': {
    quieto: 'Ninja Idle.fbx', correr: 'Run (1).fbx', explosion: 'Explosion.fbx', patadaVoladora: 'Flying Kick.fbx',
    recibir: 'Hit To Body.fbx', caer: 'Jumping Down.fbx', tajo: 'Stable Sword Inward Slash.fbx',
  },
  'modelos/capitan-america': {
    quieto: 'Idle.fbx', correr: 'Running.fbx', salto: 'Running Jump.fbx', lanzar: 'Frisbee Throw.fbx', tajo: 'Stable Sword Inward Slash.fbx',
    ko: 'Dying.fbx', ko2: 'Standing Death Left 01.fbx', recibir: 'Stomach Hit.fbx',
  },
  'modelos/coloso': {
    quieto: 'Breathing Idle.fbx', seleccion: 'Character choice.fbx', ko: 'Dying Backwards.fbx', salto: 'Mutant Jumping.fbx',
    empujar: 'Push Stop.fbx', correr: 'Running.fbx',
  },
  'modelos/duende-verde': {
    quieto: 'Idle.fbx', seleccion: 'Character choice idle.fbx', correr: 'Running.fbx', salto: 'Jumping Up.fbx', lanzar: 'Goalie Throw.fbx',
    risa: 'Laughing.fbx', planear: 'Planear.fbx', golpe: 'Standing Torch Melee Attack 03.fbx', recibir: 'Stomach Hit.fbx', zarpazo: 'Zombie Attack.fbx',
  },
  'modelos/antorcha-humana': {
    quieto: 'Neutral Idle.fbx', seleccion: 'Character Choice.fbx', directo: 'Cross Punch.fbx', volar: 'Flying.fbx', disparo: 'Gunplay.fbx',
    barrida: 'Sweep Fall.fbx', ko: 'Sword And Shield Death.fbx', patada: 'Zombie Kicking.fbx',
  },
  'modelos/wolverine': {
    quieto: 'Crouch Idle.fbx', seleccion: 'Idle character choice.fbx', correr: 'Standard Run (2).fbx', ko: 'Die.fbx', esquivar: 'Esquivar.fbx',
    caer: 'Fall.fbx', grito: 'Grito Idle.fbx', recibir: 'Rib Hit.fbx', tajo: 'Standing Melee Attack Horizontal.fbx',
    combo: 'Standing Melee Combo Attack Ver. 3.fbx', saltoAtaque: 'Standing Melee Run Jump Attack.fbx', lanzar: 'Throw In.fbx',
  },
};
const prefix = (dir) => (dir === 'spiderman' ? '' : dir.split('/').pop() + '_');

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage();
p.on('console', (m) => { const t = m.text(); if (!/GL Driver|FBXLoader|deprecated/.test(t)) console.log('[pg]', t); });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.route('http://x/**', (route) => {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  const f = u.startsWith('/three/') ? R + u.slice(7) : u.startsWith('/a/') ? SRC + u.slice(3) : u.startsWith('/rig/') ? HERE + '/' + u.slice(5) : null;
  if (u === '/') return route.fulfill({ contentType: 'text/html', body: '<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><body></body>' });
  if (!f || !fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
  route.fulfill({ contentType: f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream', body: fs.readFileSync(f) });
});
await p.goto('http://x/');
const b64 = await p.evaluate(async ({ LIB, PREFIX }) => {
  const THREE = await import('three');
  const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const rig = await import('/rig/rig.js');
  const enc = (d, f) => '/a/' + d.split('/').map(encodeURIComponent).join('/') + '/';
  const obj = await new OBJLoader().loadAsync(enc('spiderman') + encodeURIComponent('Spiderman Modelo.obj'));
  const tex = await new THREE.TextureLoader().loadAsync(enc('spiderman') + encodeURIComponent('Spiderman texture.png'));
  tex.colorSpace = THREE.SRGBColorSpace;
  const clips = [];
  let r = null;
  for (const [dir, files] of Object.entries(LIB)) {
    const all = await rig.loadAll(enc(dir), files);
    if (!r) r = rig.buildRig({ skeletonRoot: all.quieto.root, mesh: obj.children[0], texture: tex, log: console.log });
    // Altura de cadera de cada archivo vs la base: escala la traslación de la cadera (FBX en cm, GLB en m…).
    const hipsOf = (root) => { let h = null; root.traverse((o) => { if (!h && o.isBone && o.name.endsWith('Hips')) h = o; }); return h; };
    for (const [name, d] of Object.entries(all)) {
      const h = hipsOf(d.root);
      d.root.updateMatrixWorld(true);
      // El padre de la cadera puede venir girado/escalado (GLB: Armature a -90° y 0.01): se hornea en la pista.
      const pm = h ? h.parent.matrixWorld.clone() : new THREE.Matrix4();
      const pq = new THREE.Quaternion(); pm.decompose(new THREE.Vector3(), pq, new THREE.Vector3());
      const srcY = h ? h.getWorldPosition(new THREE.Vector3()).y : 1;
      const k = Math.abs(srcY) > 1e-6 ? r.bones.Hips.position.y / srcY : 1;
      if (Math.abs(pq.w) < 0.999) console.log('cadera', dir, name, 'x' + k.toFixed(3), 'giro', pq.toArray().map((v) => v.toFixed(2)).join(','));
      const c = rig.inPlace([...d.clips].sort((a, b) => a.duration - b.duration)[0], 1);
      for (const t of c.tracks) {
        if (t.name === 'mixamorigHips.quaternion' && Math.abs(pq.w) < 0.999) {
          const q = new THREE.Quaternion();
          for (let i = 0; i < t.values.length; i += 4) { q.fromArray(t.values, i); q.premultiply(pq); q.toArray(t.values, i); }
        }
        if (t.name === 'mixamorigHips.position') {
          const v = new THREE.Vector3();
          for (let i = 0; i < t.values.length; i += 3) { v.fromArray(t.values, i).applyMatrix4(pm).multiplyScalar(k); v.toArray(t.values, i); }
          // En su lugar (ya en los ejes de la base) y sin saltos propios del clip: la altura la pone el servidor.
          const x0 = t.values[0], z0 = t.values[2], yMax = r.bones.Hips.position.y * 1.1;
          for (let i = 0; i < t.values.length; i += 3) { t.values[i] = x0; t.values[i + 1] = Math.min(t.values[i + 1], yMax); t.values[i + 2] = z0; }
        }
      }
      c.name = (dir === 'spiderman' ? '' : (PREFIX[dir] || dir.split('/').pop()) + '_') + name;
      clips.push(c);
    }
  }
  r.skeleton.pose();
  console.log('clips', clips.length, clips.map((c) => `${c.name} ${c.duration.toFixed(2)}s`).join(', '));
  const glb = await new GLTFExporter().parseAsync(r.holder, { binary: true, animations: clips, onlyVisible: false });
  const bytes = new Uint8Array(glb); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}, { LIB, PREFIX });
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(b64, 'base64'));
console.log('escrito', OUT, fs.statSync(OUT).size, 'bytes');
await browser.close();
