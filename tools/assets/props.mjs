// Convierte objetos de calle con etapas de destrucción (OBJ + MTL + PNG) en un GLB por objeto.
// Cada GLB trae un nodo por etapa: "etapa1" (entero), "etapa2" (dañado), "etapa3" (destruido), todos con la misma base,
// así que la pantalla solo enciende la etapa que toca. Texturas a JPEG/PNG de máx. 256 px, materiales sin PBR.
// Además escribe data/objects/<id>.json con medidas, vida y comportamiento.
//   node tools/assets/props.mjs <carpeta "Retro Street Pack"> [carpeta de texturas extra] [--scale 1.2]
import obj2gltf from 'obj2gltf';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds, prune, dedup, textureCompress, unpartition, mergeDocuments } from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const pack = args[0];
const extraTex = args[1] && !args[1].startsWith('--') ? args[1] : null;
const scale = Number(opt('--scale', 1.2));
const outDir = 'public/assets/objects/calle';
fs.mkdirSync(outDir, { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// Texturas que el MTL nombra con otro nombre del que trae el paquete.
const ALIAS = { 'UV_Payphone_Door.png': 'UV_Door_Albedo.png' };

const PROPS = [
  { id: 'barrera', name: 'Barrera de concreto', dir: 'Barriers', etapas: [['Barriers1'], ['Barriers2'], ['Barriers3']],
    json: { size: 'large', weight: 400, hp: 120, movable: false, cover: true, vault: true, heavyMultiplier: 2, respawn: 40 } },
  { id: 'buzon', name: 'Buzón', dir: 'MailBox', etapas: [['MailBox1'], ['MailBox2'], ['MailBox3']],
    json: { size: 'medium', weight: 35, hp: 40, movable: true, grab: true, throwDamage: 12, cover: true, respawn: 30 } },
  { id: 'parquimetro', name: 'Parquímetro', dir: 'ParkingMetter', etapas: [['ParlingMetter1'], ['ParlingMetter2'], ['ParlingMetter3']],
    json: { size: 'medium', weight: 20, hp: 25, movable: false, respawn: 30 } },
  { id: 'telefono', name: 'Teléfono público', dir: 'PayPhone', etapas: [['PayPhone1'], ['PayPhone2'], ['PayPhone3', 'PayPhone3_Door']],
    json: { size: 'medium', weight: 150, hp: 70, movable: false, cover: true, respawn: 40 } },
  { id: 'refresquera', name: 'Máquina de refrescos', dir: 'SodaMachine', etapas: [['SodaMachine1'], ['SodaMachine2'], ['SodaMachine3']],
    json: { size: 'medium', weight: 60, hp: 80, movable: true, grab: true, throwDamage: 18, cover: true, respawn: 40 } },
  { id: 'bote', name: 'Bote de basura', dir: 'TrashCan', etapas: [['TrashCan1'], ['TrashCan2'], ['TrashCan3']],
    json: { size: 'small', weight: 6, hp: 20, movable: true, pickup: true, throwDamage: 10, respawn: 25 } },
];

const texDirs = [path.join(pack, 'Texture'), extraTex].filter(Boolean);
function findTex(name) {
  name = ALIAS[name] || name;
  for (const d of texDirs) if (fs.existsSync(path.join(d, name))) return path.join(d, name);
  return null;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'props-'));
const missing = new Set();
for (const p of PROPS) {
  // Copia OBJ/MTL a una carpeta temporal con rutas de textura relativas (el MTL trae rutas absolutas de Windows).
  for (const f of fs.readdirSync(path.join(pack, 'Models', p.dir))) {
    let txt = fs.readFileSync(path.join(pack, 'Models', p.dir, f), 'utf8');
    if (f.endsWith('.mtl')) {
      txt = txt.replace(/^(map_\w+)\s+(.+)$/gm, (all, k, file) => {
        const base = path.basename(file.trim().replace(/\\/g, '/'));
        const src = findTex(base);
        if (!src) { missing.add(base); return ''; }
        fs.copyFileSync(src, path.join(tmp, path.basename(src)));
        return `${k} ${path.basename(src)}`;
      });
    }
    // Algunos OBJ nombran un MTL que no viene (MailBox.mtl); se usa el MTL con su mismo nombre.
    if (f.endsWith('.obj')) txt = txt.replace(/^mtllib\s+(.+)$/m, (all, m) => fs.existsSync(path.join(pack, 'Models', p.dir, m.trim())) ? all : `mtllib ${f.replace(/\.obj$/, '.mtl')}`);
    fs.writeFileSync(path.join(tmp, f), txt);
  }
  // Une las etapas en un documento: un nodo por etapa.
  const doc = await io.readBinary(await obj2gltf(path.join(tmp, p.etapas[0][0] + '.obj'), { binary: true, unlit: false }));
  const scene = doc.getRoot().getDefaultScene();
  const root0 = scene.listChildren().slice();
  const stage = (i) => doc.createNode(`etapa${i + 1}`);
  const nodes = [stage(0)];
  for (const n of root0) { scene.removeChild(n); nodes[0].addChild(n); }
  for (let i = 0; i < p.etapas.length; i++) {
    for (const [j, part] of p.etapas[i].entries()) {
      if (i === 0 && j === 0) continue;
      const other = await io.readBinary(await obj2gltf(path.join(tmp, part + '.obj'), { binary: true }));
      const before = new Set(doc.getRoot().getDefaultScene() ? doc.getRoot().listScenes() : []);
      mergeDocuments(doc, other);
      const added = doc.getRoot().listScenes().filter((s) => !before.has(s));
      if (!nodes[i]) nodes[i] = stage(i);
      for (const s of added) { for (const n of s.listChildren()) { s.removeChild(n); nodes[i].addChild(n); } s.dispose(); }
    }
  }
  for (const n of nodes) scene.addChild(n);
  doc.getRoot().setDefaultScene(scene);
  // Base de la etapa 1 en el suelo y centrada.
  const tmpScene = doc.createScene('b').addChild(nodes[0]);
  const b = getBounds(tmpScene);
  scene.addChild(nodes[0]); tmpScene.dispose();
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  const top = doc.createNode(p.id).setScale([scale, scale, scale]).setTranslation([-cx * scale, -b.min[1] * scale, -cz * scale]);
  for (const n of nodes) { scene.removeChild(n); top.addChild(n); }
  scene.addChild(top);
  for (const m of doc.getRoot().listMaterials()) m.setMetallicFactor(0).setRoughnessFactor(1);
  await doc.transform(dedup(), prune({ keepLeaves: true }), textureCompress({ encoder: sharp, resize: [256, 256] }), unpartition());
  await io.write(path.join(outDir, `${p.id}.glb`), doc);
  const r = (v) => +(v * scale).toFixed(2);
  const dims = [r(b.max[0] - b.min[0]), r(b.max[1] - b.min[1]), r(b.max[2] - b.min[2])];
  const json = { id: p.id, name: p.name, shape: 'box', color: '#9a8c7a', dims, reactsToAbilities: true, ...p.json, modelo: { archivo: `calle/${p.id}.glb`, etapas: nodes.length } };
  fs.writeFileSync(path.join('data/objects', `${p.id}.json`), JSON.stringify(json, null, 2) + '\n');
  console.log(p.id, dims.join(' x '), 'm', nodes.length, 'etapas', (fs.statSync(path.join(outDir, `${p.id}.glb`)).size / 1024).toFixed(0) + ' KB');
}
if (missing.size) console.log('Texturas que no vienen en el paquete:', [...missing].join(', '));
fs.rmSync(tmp, { recursive: true, force: true });
