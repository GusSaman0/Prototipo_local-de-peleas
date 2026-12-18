// Hornea spiderman.glb: malla riggeada por código + todas las animaciones (en su lugar) + correr generado.
// Uso: npx -y playwright@latest install chromium  (una vez)
//      node tools/rig/bake.mjs "<carpeta con Spiderman Modelo.obj, textura y animaciones>" [salida.glb]
// Necesita el paquete "playwright" disponible (npm i -D playwright o global). CHROME=<ruta> para usar otro Chrome.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const S = path.resolve(process.argv[2] || 'Spiderman animations') + '/';
const OUT = process.argv[3] || path.join(ROOT, 'public/assets/characters/spiderman/spiderman.glb');
const RIG = HERE + '/';
const R = path.join(ROOT, 'node_modules/three') + '/';
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage();
p.on('console', m => { const t = m.text(); if (!t.includes('GL Driver') && !t.includes('FBXLoader') && !t.includes('deprecated')) console.log('[pg]', t); });
p.on('pageerror', e => console.log('ERR', e.message));
await p.route('http://x/**', (route) => {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  let f = u.startsWith('/three/') ? R + u.slice(7) : u.startsWith('/a/') ? S + u.slice(3) : u.startsWith('/rig/') ? RIG + u.slice(5) : null;
  if (u === '/') return route.fulfill({ contentType: 'text/html', body: `<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><body></body>` });
  if (!f || !fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
  route.fulfill({ contentType: f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream', body: fs.readFileSync(f) });
});
await p.goto('http://x/');
const b64 = await p.evaluate(async () => {
  const THREE = await import('three');
  const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const rig = await import('/rig/rig.js');
  const obj = await new OBJLoader().loadAsync('/a/' + encodeURIComponent('Spiderman Modelo.obj'));
  const tex = await new THREE.TextureLoader().loadAsync('/a/' + encodeURIComponent('Spiderman texture.png'));
  tex.colorSpace = THREE.SRGBColorSpace;
  // nombre del clip en el juego -> archivo de Pablo
  const files = {
    quieto: 'Idle.fbx', salto: 'A.fbx', esquiva: 'Y.fbx', golpe: 'B.fbx', picada: 'B+X.fbx', barrida: 'B+Y.fbx',
    trampa: 'A+Y.fbx', caida: 'Caida.fbx', ko: 'Dying.fbx', levantarse: 'Getting Up.fbx', columpio: 'Telaraña en alturas.fbx',
    disparo: 'X o A+B.glb', correr: 'Standard Run.fbx',
  };
  const all = await rig.loadAll('/a/', files);
  const r = rig.buildRig({ skeletonRoot: all.quieto.root, mesh: obj.children[0], texture: tex, log: console.log });
  const clips = [];
  for (const [name, d] of Object.entries(all)) {
    const c = [...d.clips].sort((a, b) => a.duration - b.duration)[0]; // el GLB trae 3: se usa el más corto (disparo)
    const k = rig.inPlace(c); k.name = name; clips.push(k);
  }
  r.skeleton.pose();
  if (!all.correr) clips.push(rig.makeRunClip(r.bones)); // solo si no hay animación de correr
  console.log('clips', clips.map(c => `${c.name} ${c.duration.toFixed(2)}s`).join(', '));
  const glb = await new GLTFExporter().parseAsync(r.holder, { binary: true, animations: clips, onlyVisible: false });
  const bytes = new Uint8Array(glb); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
});
fs.mkdirSync(OUT.replace(/\/[^/]+$/, ''), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(b64, 'base64'));
console.log('escrito', OUT, fs.statSync(OUT).size, 'bytes');
await browser.close();
