// Convierte un personaje con malla propia en un GLB sin animaciones (las animaciones salen de base.glb:
// los huesos se llaman igual, mixamorig*).
//
// Uso:
//   node tools/rig/bake-model.mjs --out <salida.glb> --fbx <fbx con piel de Mixamo> --tex <textura>
//   node tools/rig/bake-model.mjs --out <salida.glb> --fbx <fbx con piel> --obj <obj original> --tex <material>=<textura> ...
//        (varios materiales: se arma un atlas; el material de cada triángulo se toma del OBJ comparando UV)
//   node tools/rig/bake-model.mjs --out <salida.glb> --obj <obj> --rig <fbx de Mixamo sin malla> --tex <textura>
//        (solo OBJ: se riggea por código con el esqueleto de ese FBX, como Spiderman)
//   --color <#hex>  sin textura (color plano)
// Ej.: node tools/rig/bake-model.mjs --out public/assets/characters/juggernaut/juggernaut.glb \
//        --fbx assets-src/modelos/juggernaut/Embestida.fbx --tex "assets-src/modelos/juggernaut/Juggernaut textura.jpeg"
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');

const opt = { tex: [] };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const k = argv[i].replace(/^--/, ''), v = argv[++i];
  if (k === 'tex') opt.tex.push(v); else opt[k] = v;
}
if (!opt.out || !(opt.fbx || opt.obj)) { console.log('uso: node tools/rig/bake-model.mjs --out <glb> --fbx <fbx> [--obj <obj>] [--rig <fbx>] [--tex <img> | --tex mat=<img> ...] [--color #hex] [--rotate 180]'); process.exit(1); }
const files = {};
const reg = (p) => { const abs = path.resolve(p); const key = '/f/' + Object.keys(files).length; files[key] = abs; return key; };
const spec = {
  fbx: opt.fbx && reg(opt.fbx), obj: opt.obj && reg(opt.obj), rig: opt.rig && reg(opt.rig), color: opt.color || null, rotate: Number(opt.rotate || 0),
  tex: opt.tex.map((t) => { const m = t.match(/^([^=]+)=(.+)$/); return m && !fs.existsSync(t) ? { mat: m[1], url: reg(m[2]) } : { mat: null, url: reg(t) }; }),
  name: path.basename(opt.out, '.glb'),
};
const R = path.join(ROOT, 'node_modules/three') + '/';
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage();
p.on('console', (m) => { const t = m.text(); if (!/GL Driver|FBXLoader|deprecated/.test(t)) console.log('[pg]', t); });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.route('http://x/**', (route) => {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  const f = u.startsWith('/three/') ? R + u.slice(7) : u.startsWith('/rig/') ? path.join(HERE, u.slice(5)) : files[u];
  if (u === '/') return route.fulfill({ contentType: 'text/html', body: '<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><body></body>' });
  if (!f || !fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
  route.fulfill({ contentType: f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream', body: fs.readFileSync(f) });
});
await p.goto('http://x/');
const b64 = await p.evaluate(async (spec) => {
  const THREE = await import('three');
  const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
  const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const loadImg = (url) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error('falta ' + url)); im.src = url; });

  // ---- textura: una sola, o atlas de varias (una celda por material del OBJ) ----
  let tex = null, cells = null;
  if (spec.tex.length === 1 && !spec.tex[0].mat) {
    tex = new THREE.CanvasTexture(await (async () => { const im = await loadImg(spec.tex[0].url); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); return c; })());
  } else if (spec.tex.length) {
    const n = spec.tex.length, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), C = 2048 / cols | 0;
    const cv = document.createElement('canvas'); cv.width = C * cols; cv.height = C * rows;
    const g = cv.getContext('2d');
    cells = {};
    for (let i = 0; i < n; i++) {
      const { mat, url } = spec.tex[i], col = i % cols, row = Math.floor(i / cols);
      if (url) { try { g.drawImage(await loadImg(url), col * C, row * C, C, C); } catch (e) { console.log(e.message); } }
      cells[mat] = { col, row, cols, rows };
    }
    tex = new THREE.CanvasTexture(cv);
  }
  if (tex) { tex.colorSpace = THREE.SRGBColorSpace; tex.userData.mimeType = 'image/jpeg'; }
  const material = () => new THREE.MeshStandardMaterial({ map: tex, color: tex ? 0xffffff : new THREE.Color(spec.color || '#888888'), roughness: 0.75, metalness: 0 });

  // ---- material de cada triángulo del OBJ, por el centro de su UV ----
  let objRoot = null;
  if (spec.obj) objRoot = await new OBJLoader().loadAsync(spec.obj);
  const uvKey = (u, v) => `${Math.round(u * 2000)},${Math.round(v * 2000)}`;
  let matOfUv = null;
  if (cells && objRoot) {
    matOfUv = new Map();
    objRoot.traverse((o) => {
      if (!o.isMesh) return;
      const uv = o.geometry.attributes.uv, mats = [].concat(o.material);
      const groups = o.geometry.groups.length ? o.geometry.groups : [{ start: 0, count: uv.count, materialIndex: 0 }];
      for (const gr of groups) for (let i = gr.start; i < gr.start + gr.count; i += 3) {
        const u = (uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3, v = (uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3;
        matOfUv.set(uvKey(u, v), mats[gr.materialIndex]?.name);
      }
    });
  }
  // UV de cada triángulo -> su celda del atlas (las UV fuera de 0..1 se envuelven por triángulo).
  const toAtlas = (geo) => {
    if (!cells) return;
    const uv = geo.attributes.uv; let miss = 0;
    const first = Object.values(cells)[0];
    for (let i = 0; i < uv.count; i += 3) {
      const cu = (uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3, cv = (uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3;
      let c = cells[matOfUv?.get(uvKey(cu, cv))];
      if (!c) { miss++; c = first; }
      const fu = Math.floor(cu), fv = Math.floor(cv);
      for (let k = 0; k < 3; k++) {
        const u = Math.min(1, Math.max(0, uv.getX(i + k) - fu)), v = Math.min(1, Math.max(0, uv.getY(i + k) - fv));
        uv.setXY(i + k, (c.col + u) / c.cols, (c.rows - c.row - 1 + v) / c.rows);
      }
    }
    console.log('atlas: triángulos sin material identificado', miss, 'de', uv.count / 3);
  };

  let scene;
  if (spec.fbx) {
    // FBX con piel: Mixamo mete escalas/rotaciones en nodos padre (x100, x1000) y la malla no queda en el espacio de
    // los huesos. Se aplana: Hips cuelga directo de la escena con su transformación mundial y la malla se hornea en mundo.
    const root = await new FBXLoader().loadAsync(spec.fbx);
    const meshes = []; let hips = null;
    root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); else if (o.isMesh) o.visible = false; if (o.isBone && /Hips$/.test(o.name) && !hips) hips = o; });
    for (const m of meshes) m.skeleton.pose();
    root.updateMatrixWorld(true);
    scene = new THREE.Group(); scene.name = spec.name;
    const hw = hips.matrixWorld.clone();
    scene.add(hips); hw.decompose(hips.position, hips.quaternion, hips.scale);
    for (const m of meshes) {
      m.geometry.applyMatrix4(m.matrixWorld);
      if (cells) { m.geometry = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry; toAtlas(m.geometry); }
      m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1);
      scene.add(m);
    }
    scene.updateMatrixWorld(true);
    for (const m of meshes) { m.skeleton.calculateInverses(); m.bind(m.skeleton, new THREE.Matrix4()); m.material = material(); m.name = spec.name; }
    console.log('mallas con piel:', meshes.length);
  } else {
    // Solo OBJ: rig por código con el esqueleto del FBX (mismo método que la malla base).
    const rig = await import('/rig/rig.js');
    const skel = await new FBXLoader().loadAsync(spec.rig);
    let mesh = null; objRoot.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
    if (cells) { mesh.geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry; toAtlas(mesh.geometry); }
    const r = rig.buildRig({ skeletonRoot: skel, mesh, texture: tex, log: (m) => console.log(m) });
    r.skinned.material = material(); r.skinned.name = spec.name;
    r.skeleton.pose();
    scene = r.holder; scene.name = spec.name;
  }
  // --rotate 180: para modelos que quedan de espaldas (se revisa a ojo; los huesos no siempre lo delatan).
  if (spec.rotate) scene.rotation.y += spec.rotate * Math.PI / 180;
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true, animations: [], onlyVisible: true, maxTextureSize: 2048 });
  const bytes = new Uint8Array(glb); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}, spec);
fs.mkdirSync(path.dirname(path.resolve(opt.out)), { recursive: true });
fs.writeFileSync(opt.out, Buffer.from(b64, 'base64'));
console.log('escrito', opt.out, fs.statSync(opt.out).size, 'bytes');
await browser.close();
