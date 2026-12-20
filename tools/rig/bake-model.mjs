// Convierte un personaje con malla propia (FBX con piel de Mixamo) + su textura en un GLB sin animaciones.
// Las animaciones salen de la biblioteca compartida (base.glb) porque los huesos se llaman igual (mixamorig*).
// Uso: node tools/rig/bake-model.mjs <archivo.fbx con malla> <textura> <salida.glb>
// Ej.: node tools/rig/bake-model.mjs assets-src/modelos/juggernaut/Embestida.fbx "assets-src/modelos/juggernaut/Juggernaut textura.jpeg" public/assets/characters/juggernaut/juggernaut.glb
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const [FBX, TEX, OUT] = process.argv.slice(2).map((p) => path.resolve(p));
if (!OUT) { console.log('uso: node tools/rig/bake-model.mjs <fbx> <textura> <salida.glb>'); process.exit(1); }
const R = path.join(ROOT, 'node_modules/three') + '/';
const files = { '/m.fbx': FBX, '/t': TEX };
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage();
p.on('console', (m) => { const t = m.text(); if (!/GL Driver|FBXLoader|deprecated/.test(t)) console.log('[pg]', t); });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.route('http://x/**', (route) => {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  const f = u.startsWith('/three/') ? R + u.slice(7) : files[u];
  if (u === '/') return route.fulfill({ contentType: 'text/html', body: '<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><body></body>' });
  if (!f || !fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
  route.fulfill({ contentType: f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream', body: fs.readFileSync(f) });
});
await p.goto('http://x/');
const b64 = await p.evaluate(async (name) => {
  const THREE = await import('three');
  const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const root = await new FBXLoader().loadAsync('/m.fbx');
  const tex = await new THREE.TextureLoader().loadAsync('/t');
  tex.colorSpace = THREE.SRGBColorSpace;
  // Mixamo mete escalas/rotaciones en nodos padre (x100, x1000) y la malla no queda en el mismo espacio que los huesos.
  // Se aplanan: Hips cuelga directo de la escena con su transformación mundial, y la malla se hornea en coordenadas mundiales.
  const meshes = []; let hips = null;
  root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); else if (o.isMesh) o.visible = false; if (o.isBone && /Hips$/.test(o.name) && !hips) hips = o; });
  for (const m of meshes) m.skeleton.pose();
  root.updateMatrixWorld(true);
  const scene = new THREE.Group(); scene.name = name;
  const hw = hips.matrixWorld.clone();
  scene.add(hips); hw.decompose(hips.position, hips.quaternion, hips.scale);
  for (const m of meshes) {
    m.geometry.applyMatrix4(m.matrixWorld);
    m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1);
    scene.add(m);
  }
  scene.updateMatrixWorld(true);
  for (const m of meshes) {
    m.skeleton.calculateInverses(); m.bind(m.skeleton, new THREE.Matrix4());
    m.material = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, metalness: 0 }); m.name = name;
  }
  const n = meshes.length;
  root.animations = [];
  console.log('mallas con piel:', n);
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true, animations: [], onlyVisible: true });
  const bytes = new Uint8Array(glb); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}, path.basename(OUT, '.glb'));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(b64, 'base64'));
console.log('escrito', OUT, fs.statSync(OUT).size, 'bytes');
await browser.close();
