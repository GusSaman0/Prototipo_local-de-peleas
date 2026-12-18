// Rig automático: pega la malla OBJ (pose A) al esqueleto Mixamo de las animaciones (pose T),
// pone los brazos/piernas del esqueleto en la pose de la malla y reparte pesos por cercanía a cada hueso.
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

const P = 'mixamorig';
const N = (n) => P + n;

// Segmentos (hueso -> hijo) que reciben vértices. La punta de la mano se extiende en la misma dirección.
const SEGMENTS = [
  ['Hips', 'Spine'], ['Spine', 'Spine1'], ['Spine1', 'Spine2'], ['Spine2', 'Neck'], ['Neck', 'Head'], ['Head', 'HeadTop_End'],
  ['LeftShoulder', 'LeftArm'], ['LeftArm', 'LeftForeArm'], ['LeftForeArm', 'LeftHand'], ['LeftHand', 'LeftHandIndex2'],
  ['RightShoulder', 'RightArm'], ['RightArm', 'RightForeArm'], ['RightForeArm', 'RightHand'], ['RightHand', 'RightHandIndex2'],
  ['LeftUpLeg', 'LeftLeg'], ['LeftLeg', 'LeftFoot'], ['LeftFoot', 'LeftToeBase'], ['LeftToeBase', 'LeftToe_End'],
  ['RightUpLeg', 'RightLeg'], ['RightLeg', 'RightFoot'], ['RightFoot', 'RightToeBase'], ['RightToeBase', 'RightToe_End'],
];

export async function loadAll(base, files) {
  const fbx = new FBXLoader(), gltf = new GLTFLoader();
  const out = {};
  for (const [key, f] of Object.entries(files)) {
    const url = base + encodeURIComponent(f);
    if (f.endsWith('.glb')) { const g = await gltf.loadAsync(url); out[key] = { root: g.scene, clips: g.animations }; }
    else { const r = await fbx.loadAsync(url); out[key] = { root: r, clips: r.animations }; }
  }
  return out;
}

const wp = (b) => b.getWorldPosition(new THREE.Vector3());

// Gira el hueso b (en mundo) para que la dirección b->child apunte a target.
function aim(b, child, target) {
  b.updateMatrixWorld(true);
  const from = wp(child).sub(wp(b)).normalize();
  const to = target.clone().sub(wp(b)).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(from, to);
  const pw = b.parent.getWorldQuaternion(new THREE.Quaternion());
  const bw = b.getWorldQuaternion(new THREE.Quaternion());
  const nw = q.multiply(bw);
  b.quaternion.copy(pw.invert().multiply(nw));
  b.updateMatrixWorld(true);
}

function distToSegment(p, a, b) {
  const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq()));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

export function buildRig({ skeletonRoot, mesh, texture, log = () => {} }) {
  // 1) Esqueleto limpio (copia del de Idle, sin animación aplicada).
  const skelRoot = skeletonRoot.clone(true);
  skelRoot.updateMatrixWorld(true);
  const bones = {};
  skelRoot.traverse((o) => { if (o.isBone) bones[o.name.replace(P, '')] = o; });

  // 2) Geometría: un solo buffer no indexado, alineado al esqueleto.
  let geo = mesh.geometry.clone();
  if (geo.index) geo = geo.toNonIndexed();
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  // Caras al revés (normales hacia adentro): si el volumen con signo es negativo, se invierte el orden de cada triángulo.
  {
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    let vol = 0;
    for (let i = 0; i < pos.count; i += 3) {
      A.fromBufferAttribute(pos, i); B.fromBufferAttribute(pos, i + 1); C.fromBufferAttribute(pos, i + 2);
      vol += A.dot(B.clone().cross(C));
    }
    if (vol < 0) {
      for (const name of Object.keys(geo.attributes)) {
        const at = geo.attributes[name];
        for (let i = 0; i < at.count; i += 3) for (let k = 0; k < at.itemSize; k++) {
          const t = at.array[(i + 1) * at.itemSize + k];
          at.array[(i + 1) * at.itemSize + k] = at.array[(i + 2) * at.itemSize + k];
          at.array[(i + 2) * at.itemSize + k] = t;
        }
      }
      log('caras invertidas: corregidas');
    }
  }
  // Escala: la malla se lleva a la altura del esqueleto (el OBJ puede venir en otra unidad).
  geo.computeBoundingBox();
  const skelH = wp(bones.HeadTop_End).y - Math.min(wp(bones.LeftToe_End).y, wp(bones.LeftFoot).y);
  const meshH = geo.boundingBox.max.y - geo.boundingBox.min.y;
  if (Math.abs(meshH / skelH - 1) > 0.05) { geo.scale(skelH / meshH, skelH / meshH, skelH / meshH); log(`escala x${(skelH / meshH).toFixed(2)}`); }
  // Alinear: centro del torso de la malla con la columna del esqueleto.
  const hipsY = wp(bones.Hips).y, neckY = wp(bones.Neck).y;
  let cx = 0, cz = 0, n = 0, minY = Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i); minY = Math.min(minY, v.y);
    if (v.y > hipsY && v.y < neckY) { cx += v.x; cz += v.z; n++; }
  }
  cx /= n; cz /= n;
  const spine = wp(bones.Spine1);
  const footY = Math.min(wp(bones.LeftToe_End).y, wp(bones.LeftFoot).y);
  geo.translate(spine.x - cx, footY - minY, spine.z - cz);
  log(`alineación dx=${(spine.x - cx).toFixed(2)} dz=${(spine.z - cz).toFixed(2)} dy=${(footY - minY).toFixed(2)}`);

  // 3) Poner brazos y piernas del esqueleto en la pose de la malla (pose A).
  const extreme = (side, yMin, yMax) => { // vértice más alejado del eje en ese lado y rango de alturas
    let best = null, bd = -1;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (v.y < yMin || v.y > yMax || Math.sign(v.x) !== side) continue;
      const d = Math.abs(v.x);
      if (d > bd) { bd = d; best = v.clone(); }
    }
    return best;
  };
  // Muñeca = punto más externo de cada lado entre la cadera y los hombros.
  for (const [side, s] of [['Left', 1], ['Right', -1]]) {
    const hand = extreme(s, hipsY - 1.5, wp(bones[side + 'Arm']).y - 0.3);
    if (!hand) continue;
    // Punta de la mano -> el codo apunta a medio camino; brazo recto hacia la mano.
    aim(bones[side + 'Arm'], bones[side + 'Hand'], hand);
    log(`${side} mano en ${hand.toArray().map((x) => x.toFixed(2))}`);
  }

  // 4) Pesos: los 2 segmentos más cercanos, peso ∝ 1/d^6 (uniones suaves pero piezas firmes).
  const boneList = [];
  skelRoot.traverse((o) => { if (o.isBone) boneList.push(o); });
  const segs = SEGMENTS.filter(([a, b]) => bones[a] && bones[b]).map(([a, b]) => ({ a: wp(bones[a]), b: wp(bones[b]), bone: boneList.indexOf(bones[a]), name: a }));
  // La mano: extiende el segmento para cubrir el puño.
  for (const s of segs) if (s.name.endsWith('Hand')) s.b = s.a.clone().add(s.b.clone().sub(s.a).multiplyScalar(2.5));
  const si = new Uint16Array(pos.count * 4), sw = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ds = segs.map((s) => ({ s, d: Math.max(1e-3, distToSegment(v, s.a, s.b)) })).sort((x, y) => x.d - y.d);
    const top = ds.slice(0, 2).map(({ s, d }) => ({ bone: s.bone, w: 1 / d ** 6 }));
    const tot = top.reduce((t, x) => t + x.w, 0);
    top.forEach((x, k) => { si[i * 4 + k] = x.bone; sw[i * 4 + k] = x.w / tot; });
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85, metalness: 0, flatShading: true });
  const skinned = new THREE.SkinnedMesh(geo, mat);
  skinned.name = 'Spiderman';
  const skeleton = new THREE.Skeleton(boneList);
  const holder = new THREE.Group();
  holder.name = 'Spiderman';
  holder.add(skelRoot.children.find((c) => c.isBone) || bones.Hips);
  holder.add(skinned);
  holder.updateMatrixWorld(true);
  skinned.bind(skeleton);
  return { holder, skinned, skeleton, bones };
}

// Quita el desplazamiento horizontal de la cadera (las animaciones quedan "en su lugar").
// k: escala de la traslación de la cadera (fuentes con otro tamaño de esqueleto). Se descartan las demás
// pistas de posición para no deformar los huesos de la malla base.
export function inPlace(clip, k = 1) {
  const c = clip.clone();
  c.tracks = c.tracks.filter((t) => !t.name.endsWith('.position') || t.name === N('Hips') + '.position');
  c.tracks = c.tracks.filter((t) => !t.name.endsWith('.scale'));
  for (const t of c.tracks) {
    if (t.name === N('Hips') + '.position') {
      const x0 = t.values[0], z0 = t.values[2];
      for (let i = 0; i < t.values.length; i += 3) { t.values[i] = x0 * k; t.values[i + 1] *= k; t.values[i + 2] = z0 * k; }
    }
  }
  return c;
}

// Correr (no venía en las animaciones): ciclo simple generado sobre la pose de reposo.
// Gira piernas y brazos alrededor del eje lateral del personaje (X del mundo; el personaje mira a +Z).
export function makeRunClip(bones, { duration = 0.62, stride = 0.75, keys = 12 } = {}) {
  const X = new THREE.Vector3(1, 0, 0);
  const rest = {};
  for (const [k, b] of Object.entries(bones)) rest[k] = { q: b.quaternion.clone(), wq: b.getWorldQuaternion(new THREE.Quaternion()), pwq: b.parent.getWorldQuaternion(new THREE.Quaternion()) };
  // Rotación en mundo -> local respecto a la pose de reposo.
  const local = (k, angle) => {
    const r = rest[k];
    const qw = new THREE.Quaternion().setFromAxisAngle(X, angle).multiply(r.wq);
    return r.pwq.clone().invert().multiply(qw);
  };
  const times = [], tracks = {};
  const plan = {
    LeftUpLeg: (ph) => -Math.sin(ph) * stride,
    RightUpLeg: (ph) => Math.sin(ph) * stride,
    LeftLeg: (ph) => (0.35 + 0.65 * Math.max(0, Math.sin(ph + Math.PI / 2))) * 1.3,
    RightLeg: (ph) => (0.35 + 0.65 * Math.max(0, Math.sin(ph - Math.PI / 2))) * 1.3,
    LeftArm: (ph) => Math.sin(ph) * stride * 0.9,
    RightArm: (ph) => -Math.sin(ph) * stride * 0.9,
    Spine: () => -0.25,
  };
  for (const k of Object.keys(plan)) tracks[k] = [];
  const hips = [];
  const h0 = bones.Hips.position.clone();
  for (let i = 0; i <= keys; i++) {
    const t = (i / keys) * duration, ph = (i / keys) * Math.PI * 2;
    times.push(t);
    for (const [k, f] of Object.entries(plan)) if (bones[k]) tracks[k].push(...local(k, f(ph)).toArray());
    hips.push(h0.x, h0.y - 0.15 + Math.abs(Math.sin(ph)) * 0.15, h0.z);
  }
  const kt = Object.entries(tracks).filter(([k]) => bones[k]).map(([k, v]) => new THREE.QuaternionKeyframeTrack(`${P}${k}.quaternion`, times, v));
  kt.push(new THREE.VectorKeyframeTrack(`${P}Hips.position`, times, hips));
  return new THREE.AnimationClip('correr', duration, kt);
}
