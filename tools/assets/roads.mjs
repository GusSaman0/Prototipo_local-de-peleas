// Módulos de calle (paquete "Regular Road Modules" de Pablo) -> public/assets/objects/calle/calles.glb con 4 piezas
// planas de 1 m de ancho (se escalan al ancho de cada calle del mapa): recta (1 x 1.5), paso (recta con paso peatonal),
// cruce (1 x 1) y te (1 x 1). Van pegadas al piso, sin altura, para que no haya escalones.
//   CHROME=/usr/bin/google-chrome node tools/assets/roads.mjs "assets-src/modelos/calles/Regular Road Modules Preview.fbx" assets-src/modelos/calles/Regular_road_BaseColor.png
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const [fbx, tex] = process.argv.slice(2);
const R = path.join(ROOT, 'node_modules/three') + '/';
const files = { '/f/m.fbx': path.resolve(fbx), '/f/t.png': path.resolve(tex) };
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage();
p.on('console', (m) => { const t = m.text(); if (!/GL Driver|FBXLoader|deprecated/.test(t)) console.log('[pg]', t); });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.route('http://x/**', (route) => {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  if (u === '/') return route.fulfill({ contentType: 'text/html', body: '<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><body></body>' });
  const f = u.startsWith('/three/') ? R + u.slice(7) : files[u];
  if (!f || !fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
  route.fulfill({ contentType: f.endsWith('.js') ? 'text/javascript' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream', body: fs.readFileSync(f) });
});
await p.goto('http://x/');
const b64 = await p.evaluate(async () => {
  const THREE = await import('three');
  const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const src = await new FBXLoader().loadAsync('/f/m.fbx'); src.updateMatrixWorld(true);
  // Textura a 2048 px (la original es de 8K).
  const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = '/f/t.png'; });
  const cv = document.createElement('canvas'); cv.width = cv.height = 2048; cv.getContext('2d').drawImage(img, 0, 0, 2048, 2048);
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.flipY = true; map.userData.mimeType = 'image/jpeg';
  const mat = new THREE.MeshStandardMaterial({ name: 'calle', map, roughness: 1, metalness: 0 });
  const PIECES = { recta: 'Дорога_вид_1', paso: 'Дорога_с_переходом', cruce: 'Перекрёсток', te: 'Развилка' };
  const out = new THREE.Group(); out.name = 'calles';
  for (const [name, mesh] of Object.entries(PIECES)) {
    let m = null; src.traverse((o) => { if (o.isMesh && o.name === mesh) m = o; });
    if (!m) { console.log('falta', mesh); continue; }
    let g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld); g = g.index ? g.toNonIndexed() : g;
    // Solo las caras que miran hacia arriba (lados y fondo sobran en un piso plano y se pelearían con la de arriba).
    const P = g.attributes.position, keep = [], a = new THREE.Vector3(), b2 = new THREE.Vector3(), c2 = new THREE.Vector3();
    for (let t = 0; t < P.count; t += 3) {
      a.fromBufferAttribute(P, t); b2.fromBufferAttribute(P, t + 1); c2.fromBufferAttribute(P, t + 2);
      const n = b2.clone().sub(a).cross(c2.clone().sub(a)).normalize();
      if (n.y > 0.7) keep.push(t, t + 1, t + 2);
    }
    const ng = new THREE.BufferGeometry();
    for (const [k, att] of Object.entries(g.attributes)) { if (k === 'normal') continue; const arr = new Float32Array(keep.length * att.itemSize); keep.forEach((v, i) => { for (let j = 0; j < att.itemSize; j++) arr[i * att.itemSize + j] = att.array[v * att.itemSize + j]; }); ng.setAttribute(k, new THREE.BufferAttribute(arr, att.itemSize)); }
    g = ng; g.computeBoundingBox();
    const bb = g.boundingBox.clone(), w = bb.max.x - bb.min.x, c = bb.getCenter(new THREE.Vector3());
    g.translate(-c.x, -bb.max.y, -c.z); g.scale(1 / w, 1 / w, 1 / w);
    const pos = g.attributes.position; for (let i = 0; i < pos.count; i++) pos.setY(i, 0);
    g.deleteAttribute('normal'); g.computeVertexNormals();
    const piece = new THREE.Mesh(g, mat); piece.name = name; out.add(piece);
    console.log(name, 'largo', ((bb.max.z - bb.min.z) / w).toFixed(2));
  }
  const glb = await new GLTFExporter().parseAsync(out, { binary: true, maxTextureSize: 2048 });
  const bytes = new Uint8Array(glb); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
});
const outFile = path.join(ROOT, 'public/assets/objects/calle/calles.glb');
fs.writeFileSync(outFile, Buffer.from(b64, 'base64'));
console.log('escrito', outFile, (fs.statSync(outFile).size / 1024).toFixed(0) + ' KB');
await browser.close();
