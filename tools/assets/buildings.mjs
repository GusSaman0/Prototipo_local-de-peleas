// Parte un GLB con varios edificios en un GLB por edificio, listo para el juego:
// base en el suelo y centrado en XZ, escala a metros del juego, texturas a JPEG de máx. 512 px y materiales sin PBR.
// También escribe data/objects/<prefijo>-NN.json con las medidas (caja de choque) de cada uno.
//   node tools/assets/buildings.mjs <entrada.glb> [--scale 0.22] [--prefix edificio] [--out public/assets/objects/edificios]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds, prune, dedup, textureCompress, unpartition } from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const input = args[0];
const scale = Number(opt('--scale', 0.3));
const prefix = opt('--prefix', 'edificio');
const outDir = opt('--out', 'public/assets/objects/edificios');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
fs.mkdirSync(outDir, { recursive: true });

const names = (await io.read(input)).getRoot().getDefaultScene().listChildren().map((n) => n.getName());
let k = 0;
for (const name of names) {
  const doc = await io.read(input);
  const scene = doc.getRoot().getDefaultScene();
  for (const n of scene.listChildren()) if (n.getName() !== name) n.dispose();
  const node = scene.listChildren()[0];
  const b = getBounds(scene);
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  const root = doc.createNode(name).setScale([scale, scale, scale]).setTranslation([-cx * scale, -b.min[1] * scale, -cz * scale]).addChild(node);
  scene.addChild(root);
  for (const m of doc.getRoot().listMaterials()) m.setMetallicFactor(0).setRoughnessFactor(1);
  await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [512, 512], quality: 78 }), unpartition());
  const id = `${prefix}-${String(++k).padStart(2, '0')}`;
  await io.write(path.join(outDir, `${id}.glb`), doc);
  const w = +((b.max[0] - b.min[0]) * scale).toFixed(2), h = +((b.max[1] - b.min[1]) * scale).toFixed(2), d = +((b.max[2] - b.min[2]) * scale).toFixed(2);
  const json = {
    id, name: `Edificio ${k}`, size: 'large', shape: 'box', color: '#8d99ae', dims: [w, h, d],
    weight: 1000, hp: 0, movable: false, cover: true, vault: true, reactsToAbilities: false,
    modelo: { archivo: `edificios/${id}.glb` },
  };
  fs.writeFileSync(path.join('data/objects', `${id}.json`), JSON.stringify(json, null, 2) + '\n');
  console.log(id, name, `${w} x ${h} x ${d} m`, (fs.statSync(path.join(outDir, `${id}.glb`)).size / 1024).toFixed(0) + ' KB');
}
