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
//   --rotate 180    si el modelo queda de espaldas
//   --keep-rest 1   no poner la pose de enlace (FBX cuya pose de enlace está en otro espacio, p. ej. el meca de Ultron)
//   --bones bip     esqueleto Biped de 3ds Max (Bip001_*): se renombra a mixamorig*, se reacomoda como Mixamo y el juego
//                   reajusta las animaciones de la biblioteca a su postura de reposo (userData.retarget)
//   --anims-self <prefijo>  guarda todas las animaciones del mismo FBX como <prefijo>_<nombre>
//   --anim <nombre>=<fbx>  animación propia que se guarda dentro del GLB (para esqueletos que no son de Mixamo)
//   Con varias mallas con piel, --tex <material>=<textura> asigna cada textura por nombre de material.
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
  if (k === 'tex') opt.tex.push(v); else if (k === 'anim') (opt.anim ??= []).push(v); else opt[k] = v;
}
if (!opt.out || !(opt.fbx || opt.obj)) { console.log('uso: node tools/rig/bake-model.mjs --out <glb> --fbx <fbx> [--obj <obj>] [--rig <fbx>] [--tex <img> | --tex mat=<img> ...] [--color #hex] [--rotate 180]'); process.exit(1); }
const files = {};
const reg = (p) => { const abs = path.resolve(p); const had = Object.keys(files).find((k) => files[k] === abs); if (had) return had; const key = '/f/' + Object.keys(files).length; files[key] = abs; return key; };
const spec = {
  fbx: opt.fbx && reg(opt.fbx), obj: opt.obj && reg(opt.obj), rig: opt.rig && reg(opt.rig), color: opt.color || null, rotate: Number(opt.rotate || 0), bones: opt.bones || null, keepRest: opt['keep-rest'] === '1', animsSelf: opt['anims-self'] || null,
  anims: (opt.anim || []).map((a) => { const [n, fl] = a.split(/=(.+)/); return { name: n, url: reg(fl) }; }),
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

  // ---- Biped de 3ds Max -> nombres y jerarquía de Mixamo ----
  const BIP = { Pelvis: 'Hips', Spine: 'Spine', Spine1: 'Spine1', Spine2: 'Spine2', Neck: 'Neck', Head: 'Head' };
  for (const [sd, md] of [['L', 'Left'], ['R', 'Right']]) {
    Object.assign(BIP, { [`${sd}_Clavicle`]: `${md}Shoulder`, [`${sd}_UpperArm`]: `${md}Arm`, [`${sd}_Forearm`]: `${md}ForeArm`, [`${sd}_Hand`]: `${md}Hand`,
      [`${sd}_Thigh`]: `${md}UpLeg`, [`${sd}_Calf`]: `${md}Leg`, [`${sd}_Foot`]: `${md}Foot`, [`${sd}_Toe0`]: `${md}ToeBase` });
    ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].forEach((fn, i) => { BIP[`${sd}_Finger${i}`] = `${md}Hand${fn}1`; BIP[`${sd}_Finger${i}1`] = `${md}Hand${fn}2`; });
  }
  const PARENT = { LeftUpLeg: 'Hips', RightUpLeg: 'Hips', LeftShoulder: 'Spine2', RightShoulder: 'Spine2' };   // padre como en Mixamo
  // Devuelve [{bone, orig, parentOrig}] y deja el esqueleto con nombres mixamorig*.
  function prepareBip(root, meshes) {
    // Algunos exportan "Bip001-L-Thigh" (guiones): se pasa a "Bip001_L_Thigh". Solo sin clips propios (sus pistas usan el nombre original).
    if (!spec.animsSelf) root.traverse((o) => { if (o.isBone && /^Bip0+1-/.test(o.name)) o.name = o.name.replace(/-/g, '_'); });
    // Nodos repetidos con el mismo nombre (identidad): se quitan y sus hijos pasan al de afuera.
    const dups = []; root.traverse((o) => { if (o.isBone && o.parent?.isBone && o.parent.name === o.name) dups.push(o); });
    for (const d of dups.reverse()) {
      const up = d.parent; for (const c of [...d.children]) up.attach(c);
      up.remove(d);
      for (const m of meshes) m.skeleton.bones = m.skeleton.bones.map((b) => (b === d ? up : b));
    }
    // Huesos de la piel que quedaron fuera del árbol (repetidos en otra rama): se cambian por el del mismo nombre que sí está.
    const inTree = new Map(); root.traverse((o) => { if (o.isBone && !inTree.has(o.name)) inTree.set(o.name, o); });
    for (const m of meshes) m.skeleton.bones = m.skeleton.bones.map((b) => {
      let a = b; while (a && a !== root) a = a.parent;
      if (a === root) return b;
      const r = inTree.get(b.name); console.log('hueso fuera del árbol:', b.name, r ? '-> reemplazado' : '-> sin reemplazo'); return r || b;
    });
    const byOrig = {}; root.traverse((o) => { if (o.isBone && /^Bip0+1_/.test(o.name) && !byOrig[o.name]) byOrig[o.name] = o; });
    const pre = Object.keys(byOrig)[0]?.match(/^Bip0+1_/)?.[0] || 'Bip001_';   // Bip001_ (Abominación) o Bip01_
    for (const [k, v] of Object.entries(BIP)) if (byOrig[pre + k]) { byOrig[pre + k].userData.orig = pre + k; byOrig[pre + k].name = 'mixamorig' + v; }
    root.traverse((o) => { if (o.isBone && !o.userData.orig) o.userData.orig = o.name; });
    for (const [c, pa] of Object.entries(PARENT)) { const cb = root.getObjectByName('mixamorig' + c), pb = root.getObjectByName('mixamorig' + pa); if (cb && pb) pb.attach(cb); }
    for (const m of meshes) for (const b of m.skeleton.bones) if (!b.userData.orig) b.userData.orig = b.name;
    console.log('esqueleto Biped -> Mixamo:', Object.keys(byOrig).length, 'huesos, repetidos quitados', dups.length);
  }
  // Animación propia: se reproduce en su FBX original y se reescribe para la jerarquía final (Hips en espacio de escena).
  // Se quita el desplazamiento horizontal acumulado (root motion): el servidor es quien mueve al jugador.
  async function ownClip(a, scene) {
    const src = await new FBXLoader().loadAsync(a.url);
    return bakeClip(src, src.animations[0], a.name, scene);
  }
  function bakeClip(src, clip, name, scene) {
    const mixer = new THREE.AnimationMixer(src); const action = mixer.clipAction(clip); action.play();
    const byName = {}; src.traverse((o) => { if (!byName[o.name]) byName[o.name] = o; });
    const bones = []; scene.traverse((o) => { if (o.isBone && byName[o.userData.orig || o.name]) bones.push(o); });
    const fps = 30, n = Math.max(2, Math.round(clip.duration * fps) + 1), times = new Float32Array(n);
    const q = {}, pos = new Float32Array(n * 3);
    for (const b of bones) q[b.name] = new Float32Array(n * 4);
    const pw = new THREE.Matrix4(), lm = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const t = Math.min(clip.duration, i / fps); times[i] = t;
      mixer.setTime(t); src.updateMatrixWorld(true);
      for (const b of bones) {
        const w = byName[b.userData.orig || b.name].matrixWorld;
        // Huesos sueltos (p. ej. Bip01_Ponytail1Nub de Wolverine) también cuelgan de la escena: la posición es solo de la cadera.
        if (b.parent === scene || !b.parent?.isBone) { lm.copy(w); lm.decompose(P, Q, S); if (/Hips$/.test(b.name)) pos.set([P.x, P.y, P.z], i * 3); }
        else { const po = byName[b.parent.userData.orig || b.parent.name]; pw.copy(po.matrixWorld).invert(); lm.multiplyMatrices(pw, w); lm.decompose(P, Q, S); }
        q[b.name].set([Q.x, Q.y, Q.z, Q.w], i * 4);
      }
    }
    action.stop(); mixer.uncacheRoot(src);
    // Sin deriva horizontal: la cadera termina donde empezó (x,z), el resto del vaivén se conserva.
    const dx = pos[(n - 1) * 3] - pos[0], dz = pos[(n - 1) * 3 + 2] - pos[2];
    for (let i = 0; i < n; i++) { const k = i / (n - 1); pos[i * 3] -= dx * k; pos[i * 3 + 2] -= dz * k; }
    const tracks = bones.map((b) => new THREE.QuaternionKeyframeTrack(b.name + '.quaternion', times, q[b.name]));
    const hips = bones.find((b) => /Hips$/.test(b.name));
    if (hips) tracks.push(new THREE.VectorKeyframeTrack(hips.name + '.position', times, pos));
    return new THREE.AnimationClip(name, clip.duration, tracks);
  }

  // ---- textura: una sola, o atlas de varias (una celda por material del OBJ) ----
  let tex = null, cells = null;
  if (spec.tex.length === 1 && !spec.tex[0].mat) {
    tex = new THREE.CanvasTexture(await (async () => { const im = await loadImg(spec.tex[0].url); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); return c; })());
  } else if (spec.tex.length) {
    const urls = [...new Set(spec.tex.map((t) => t.url))];   // una celda por imagen (varios materiales pueden compartirla)
    const n = urls.length, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), C = 2048 / cols | 0;
    const cv = document.createElement('canvas'); cv.width = C * cols; cv.height = C * rows;
    const g = cv.getContext('2d');
    cells = {};
    for (const [i, url] of urls.entries()) { try { g.drawImage(await loadImg(url), (i % cols) * C, Math.floor(i / cols) * C, C, C); } catch (e) { console.log(e.message); } }
    for (const { mat, url } of spec.tex) {
      const i = urls.indexOf(url), col = i % cols, row = Math.floor(i / cols);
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
  const toAtlas = (geo, forced) => {
    if (!cells) return;
    const uv = geo.attributes.uv; let miss = 0;
    const first = Object.values(cells)[0];
    for (let i = 0; i < uv.count; i += 3) {
      const cu = (uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3, cv = (uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3;
      let c = cells[forced ?? matOfUv?.get(uvKey(cu, cv))];
      if (!c) { miss++; c = first; }
      const fu = Math.floor(cu), fv = Math.floor(cv);
      for (let k = 0; k < 3; k++) {
        const u = Math.min(1, Math.max(0, uv.getX(i + k) - fu)), v = Math.min(1, Math.max(0, uv.getY(i + k) - fv));
        uv.setXY(i + k, (c.col + u) / c.cols, (c.rows - c.row - 1 + v) / c.rows);
      }
    }
    console.log('atlas: triángulos sin material identificado', miss, 'de', uv.count / 3);
  };

  let scene, fbxRoot = null;
  if (spec.fbx) {
    // FBX con piel: Mixamo mete escalas/rotaciones en nodos padre (x100, x1000) y la malla no queda en el espacio de
    // los huesos. Se aplana: Hips cuelga directo de la escena con su transformación mundial y la malla se hornea en mundo.
    const root = await new FBXLoader().loadAsync(spec.fbx);
    if (spec.animsSelf) fbxRoot = await new FBXLoader().loadAsync(spec.fbx);   // copia intacta para reproducir sus clips
    const meshes = []; let hips = null;
    root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); else if (o.isMesh) o.visible = false; });
    if (!spec.keepRest) for (const m of meshes) m.skeleton.pose();
    root.updateMatrixWorld(true);
    if (spec.bones === 'bip') prepareBip(root, meshes);
    root.traverse((o) => { if (o.isBone && /Hips$/.test(o.name) && !hips) hips = o; });
    if (!spec.keepRest) for (const m of meshes) m.skeleton.pose();
    root.updateMatrixWorld(true);
    // Huesos de la piel fuera de la rama de la cadera (p. ej. Bip01 suelto de Strange): se cuelgan de la cadera para que se exporten.
    // Si es un ancestro de la cadera (Bip01, que se mueve con ella), se usa la cadera en su lugar.
    for (const m of meshes) {
      let changed = false;
      const out = m.skeleton.bones.map((b) => {
        let a = b; while (a && a !== hips) a = a.parent;
        if (a) return b;
        let up = hips.parent; while (up && up !== b) up = up.parent;
        changed = true;
        if (up === b) { console.log('hueso fuera de la cadera:', b.name, '-> se usa la cadera'); return hips; }
        console.log('hueso fuera de la cadera:', b.name, '-> cuelga de la cadera'); hips.attach(b); return b;
      });
      if (changed) {
        // Sin huesos repetidos (el exportador los junta y los índices de la piel quedarían corridos): se reindexa la piel.
        const uniq = [...new Set(out)], map = out.map((b) => uniq.indexOf(b));
        const si = m.geometry.attributes.skinIndex;
        for (let i = 0; i < si.array.length; i++) si.array[i] = map[si.array[i]];
        si.needsUpdate = true;
        m.skeleton = new THREE.Skeleton(uniq);
      }
    }
    root.updateMatrixWorld(true);
    scene = new THREE.Group(); scene.name = spec.name;
    const hw = hips.matrixWorld.clone();
    scene.add(hips); hw.decompose(hips.position, hips.quaternion, hips.scale);
    for (const m of meshes) {
      m.geometry.applyMatrix4(m.matrixWorld);
      const mm = [].concat(m.material)[0]?.name;
      if (cells) { m.geometry = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry; toAtlas(m.geometry, objRoot ? undefined : (cells[mm] ? mm : undefined)); }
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
  const clips = [];
  for (const a of spec.anims) clips.push(await ownClip(a, scene));
  // --anims-self <prefijo>: todas las animaciones del propio FBX (modelos con biblioteca propia, p. ej. MUA).
  if (spec.animsSelf && fbxRoot) for (const c of fbxRoot.animations) clips.push(bakeClip(fbxRoot, c, spec.animsSelf + '_' + c.name.replace(/[^A-Za-z0-9]+/g, '_'), scene));
  console.log('animaciones propias:', clips.length);
  if (spec.bones === 'bip') scene.userData.retarget = true;
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true, animations: clips, onlyVisible: true, maxTextureSize: 2048 });
  const bytes = new Uint8Array(glb); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}, spec);
fs.mkdirSync(path.dirname(path.resolve(opt.out)), { recursive: true });
fs.writeFileSync(opt.out, Buffer.from(b64, 'base64'));
console.log('escrito', opt.out, fs.statSync(opt.out).size, 'bytes');
await browser.close();
