// Carros (paquete "Car" de Pablo) -> un GLB por carro con 3 etapas de daño hechas aquí (el paquete no trae dañados):
// etapa1 entero, etapa2 abollado (más oscuro, ladeado, sin luces), etapa3 quemado (casi negro, aplastado, sin llantas).
// Además escribe data/objects/carro-N.json (a lo largo de z) y carro-N-x.json (girado, a lo largo de x).
//   node tools/assets/cars.mjs assets-src/modelos/carros/Models [--largo 3.6]   (largo en metros: cada carro se escala a él)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds, prune, dedup, textureCompress, join } from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dir = args[0];
const largo = Number(args[args.indexOf('--largo') + 1]) || 3.6;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const outDir = 'public/assets/objects/calle';
const NAMES = { 1: 'Sedán', 2: 'Compacto', 3: 'Camioneta', 4: 'Deportivo', 5: 'Hatchback' };
const COLORS = { 1: '#8d99ae', 2: '#e76f51', 3: '#2a9d8f', 4: '#e9c46a', 5: '#457b9d' };

for (let n = 1; n <= 5; n++) {
  const doc = await io.read(path.join(dir, `Car_0${n}.glb`));
  const root = doc.getRoot(), scene = root.getDefaultScene() || root.listScenes()[0];
  const parts = scene.listChildren().slice();
  const b = getBounds(scene);
  const scale = largo / Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]);
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  const top = doc.createNode(`carro-${n}`).setScale([scale, scale, scale]).setTranslation([-cx * scale, -b.min[1] * scale, -cz * scale]);
  const e1 = doc.createNode('etapa1');
  for (const p of parts) { scene.removeChild(p); e1.addChild(p); }
  // Copias con otro material: k = cuánto se oscurece; las luces se apagan.
  const variant = (name, k, drop, tilt, squash) => {
    const st = doc.createNode(name);
    const mats = new Map();
    const matFor = (m) => {
      if (!mats.has(m)) { const c = m.clone().setName(m.getName() + '_' + name).setEmissiveTexture(null).setEmissiveFactor([0, 0, 0]); const f = c.getBaseColorFactor(); c.setBaseColorFactor([f[0] * k, f[1] * k, f[2] * k, f[3]]); mats.set(m, c); }
      return mats.get(m);
    };
    for (const p of parts) {
      if (drop && /tire/i.test(p.getName())) continue;
      const mesh = p.getMesh(); if (!mesh) continue;
      const m2 = doc.createMesh(mesh.getName() + '_' + name);
      for (const pr of mesh.listPrimitives()) m2.addPrimitive(pr.clone().setMaterial(matFor(pr.getMaterial())));
      st.addChild(doc.createNode(p.getName() + '_' + name).setMesh(m2).setTranslation(p.getTranslation()).setRotation(p.getRotation()).setScale(p.getScale()));
    }
    const s = Math.sin(tilt / 2);
    st.setRotation([0, 0, s, Math.cos(tilt / 2)]).setScale([1, squash, 1]);
    return st;
  };
  top.addChild(e1).addChild(variant('etapa2', 0.55, false, 0.05, 0.93)).addChild(variant('etapa3', 0.16, true, -0.08, 0.72));
  scene.addChild(top);
  for (const m of root.listMaterials()) m.setMetallicFactor(0).setRoughnessFactor(1);
  await doc.transform(dedup(), join({ keepNamed: false }), prune({ keepLeaves: true }), textureCompress({ encoder: sharp, resize: [512, 512] }));   // join: menos mallas por carro (menos llamadas de dibujo)
  await io.write(path.join(outDir, `carro-${n}.glb`), doc);
  const r = (v) => +(v * scale).toFixed(2);
  const dims = [r(b.max[0] - b.min[0]), r(b.max[1] - b.min[1]), r(b.max[2] - b.min[2])];
  // Carga y destrucción: solo los fuertes lo levantan y lanzan ("soloFuertes"); los demás se suben encima o se cubren.
  const base = { shape: 'box', color: COLORS[n], reactsToAbilities: true, size: 'large', weight: 300, hp: 110, movable: true, grab: true, soloFuertes: true, throwDamage: 30, cover: true, respawn: 45 };
  fs.writeFileSync(`data/objects/carro-${n}.json`, JSON.stringify({ id: `carro-${n}`, name: NAMES[n], ...base, dims, modelo: { archivo: `calle/carro-${n}.glb`, etapas: 3 } }, null, 2) + '\n');
  fs.writeFileSync(`data/objects/carro-${n}-x.json`, JSON.stringify({ id: `carro-${n}-x`, name: NAMES[n], ...base, dims: [dims[2], dims[1], dims[0]], modelo: { archivo: `calle/carro-${n}.glb`, etapas: 3, giro: 90 } }, null, 2) + '\n');
  console.log(`carro-${n}`, dims.join(' x '), 'm', (fs.statSync(path.join(outDir, `carro-${n}.glb`)).size / 1024).toFixed(0) + ' KB');
}
