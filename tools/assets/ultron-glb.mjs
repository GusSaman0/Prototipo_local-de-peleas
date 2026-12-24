// Ultron (gltf de Blender, huesos Bone.xxx) -> GLB con nombres Mixamo, de frente a +Z, marcado para reajustar clips.
// node tools/assets/ultron-glb.mjs assets-src/modelos/ultron/prime/Ultron.gltf public/assets/characters/ultron/ultron.glb
import { NodeIO } from '@gltf-transform/core';
const [inp, out] = process.argv.slice(2);
const io = new NodeIO(); const doc = await io.read(inp);
const MAP = { 'Bone.012': 'Hips', 'Bone.013': 'Spine', 'Bone.014': 'Spine2', 'Bone': 'Neck', 'Bone.001': 'Head', 'Bone.002': 'HeadTop_End',
  'Bone.004': 'RightUpLeg', 'Bone.005': 'RightLeg', 'Bone.006': 'RightFoot', 'Bone.007': 'RightToeBase',
  'Bone.008': 'LeftUpLeg', 'Bone.009': 'LeftLeg', 'Bone.010': 'LeftFoot', 'Bone.011': 'LeftToeBase',
  'Bone.023': 'RightShoulder', 'Bone.015': 'RightArm', 'Bone.016': 'RightForeArm', 'Bone.018': 'RightHand',
  'Bone.024': 'LeftShoulder', 'Bone.019': 'LeftArm', 'Bone.020': 'LeftForeArm', 'Bone.022': 'LeftHand' };
const root = doc.getRoot();
for (const n of root.listNodes()) if (MAP[n.getName()]) n.setName('mixamorig' + MAP[n.getName()]);
// La armadura trae un desplazamiento (y 1.59) y la cadera va en negativo: se pasa a la cadera para que su altura sea la real.
const arm = root.listNodes().find((n) => n.getName().startsWith('Арматура'));
const hips = root.listNodes().find((n) => n.getName() === 'mixamorigHips');
const at = arm.getTranslation(), ht = hips.getTranslation();
hips.setTranslation([ht[0] + at[0], ht[1] + at[1], ht[2] + at[2]]); arm.setTranslation([0, 0, 0]);
const scene = root.listScenes()[0];
const holder = doc.createNode('ultron').setRotation([0, -Math.SQRT1_2, 0, Math.SQRT1_2]).setExtras({ retarget: true });
for (const c of scene.listChildren()) { scene.removeChild(c); holder.addChild(c); }
scene.addChild(holder);
await io.write(out, doc);
console.log('ok', out);
