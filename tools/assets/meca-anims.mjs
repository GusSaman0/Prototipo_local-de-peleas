// Animaciones del meca de Ultron hechas por código (el FBX no trae ninguna). Los huesos del Biped horneado apuntan a +Y
// local y doblan sobre su X local. Se escriben en el mismo GLB: node tools/assets/meca-anims.mjs public/assets/characters/ultron/meca.glb
import { NodeIO } from '@gltf-transform/core';
const file = process.argv[2];
const io = new NodeIO(); const doc = await io.read(file);
const root = doc.getRoot(); const buf = root.listBuffers()[0];
for (const a of root.listAnimations()) a.dispose();
const N = Object.fromEntries(root.listNodes().map((n) => [n.getName().replace('mixamorig', ''), n]));
const D = Math.PI / 180;
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const aa = (ax, ang) => { const s = Math.sin(ang / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)]; };
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
const rest = Object.fromEntries(Object.entries(N).map(([k, n]) => [k, { r: n.getRotation(), t: n.getTranslation() }]));
// clip(nombre, duración, { hueso: (u) => ángulo en X local | [eje, ángulo] }, hips: (u) => {dy, fall})
function clip(name, dur, bones, hips) {
  const anim = doc.createAnimation(name), fps = 30, n = Math.round(dur * fps) + 1;
  const times = Array.from({ length: n }, (_, i) => Math.min(dur, i / fps));
  const add = (node, path, vals, size) => {
    const inp = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(times)).setBuffer(buf);
    const out = doc.createAccessor().setType(size === 4 ? 'VEC4' : 'VEC3').setArray(new Float32Array(vals)).setBuffer(buf);
    const s = doc.createAnimationSampler().setInput(inp).setOutput(out).setInterpolation('LINEAR');
    anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(s));
  };
  // Bone001/Bone004: copias del brazo que también cargan piel del hombro; se mueven igual que el brazo.
  if (bones.LeftArm) bones.Bone001 = bones.LeftArm;
  if (bones.RightArm) bones.Bone004 = bones.RightArm;
  for (const [b, f] of Object.entries(bones)) {
    if (!N[b]) continue; const v = [];
    for (const t of times) { const r = f(t / dur); const [ax, ang] = Array.isArray(r) ? r : [X, r]; v.push(...mul(rest[b].r, aa(ax, ang))); }
    add(N[b], 'rotation', v, 4);
  }
  if (hips) {
    const vp = [], vr = [];
    for (const t of times) { const h = hips(t / dur); const p = rest.Hips.t; vp.push(p[0] + (h.dx || 0), p[1] + (h.dy || 0), p[2]); vr.push(...mul(aa(Z, h.fall || 0), rest.Hips.r)); }
    add(N.Hips, 'translation', vp, 3); add(N.Hips, 'rotation', vr, 4);
  }
}
const sin = (u, k = 1, ph = 0) => Math.sin((u * k + ph) * 2 * Math.PI);
const ease = (u, a, b) => Math.max(0, Math.min(1, (u - a) / (b - a)));
const sm = (x) => x * x * (3 - 2 * x);
// Quieto: respira y mueve un poco los brazos.
clip('mec_idle', 2.4, { Spine: (u) => 3 * D * sin(u), Spine2: (u) => 2 * D * sin(u, 1, 0.2), LeftArm: (u) => 4 * D * sin(u, 1, 0.1), RightArm: (u) => 4 * D * sin(u, 1, 0.6), Neck: (u) => -2 * D * sin(u) }, (u) => ({ dy: -6 * (0.5 + 0.5 * sin(u)) }));
// Caminar pesado: piernas alternadas, rodilla dobla al pasar, brazos al revés, cadera baja en cada pisada.
const step = (ph) => (u) => 28 * D * sin(u, 1, ph);
const knee = (ph) => (u) => -(10 + 35 * Math.max(0, sin(u, 1, ph + 0.25))) * D;
clip('mec_walk', 1.5, { LeftUpLeg: step(0), RightUpLeg: step(0.5), LeftLeg: knee(0), RightLeg: knee(0.5), LeftFoot: (u) => -10 * D * sin(u, 1, 0), RightFoot: (u) => -10 * D * sin(u, 1, 0.5),
  LeftArm: (u) => -14 * D * sin(u, 1, 0), RightArm: (u) => -14 * D * sin(u, 1, 0.5), Spine: (u) => 3 * D * sin(u, 2) }, (u) => ({ dy: -14 * Math.abs(sin(u, 1)) }));
// Pisotón / golpe al frente: sube el brazo derecho y lo baja con todo el cuerpo.
const up = (u) => sm(ease(u, 0, 0.55)) - sm(ease(u, 0.62, 0.75));
clip('mec_stomp', 1.6, { RightArm: (u) => (-110 * up(u) + 25 * sm(ease(u, 0.62, 0.75)) * (1 - ease(u, 0.85, 1))) * D, RightForeArm: (u) => -40 * up(u) * D, Spine: (u) => (-12 * up(u) + 18 * sm(ease(u, 0.62, 0.72)) * (1 - ease(u, 0.85, 1))) * D, LeftArm: (u) => -20 * up(u) * D },
  (u) => ({ dy: -40 * sm(ease(u, 0.6, 0.72)) * (1 - ease(u, 0.85, 1)) }));
// Misiles: se echa atrás, abre los brazos y tiembla mientras salen.
const open = (u) => sm(ease(u, 0, 0.3)) * (1 - sm(ease(u, 0.85, 1)));
clip('mec_missiles', 2, { Spine: (u) => (-16 * open(u) + 1.5 * open(u) * sin(u, 18)) * D, Spine2: (u) => -10 * open(u) * D, Neck: (u) => 14 * open(u) * D, LeftArm: (u) => [Z, -45 * open(u) * D], RightArm: (u) => [Z, 45 * open(u) * D] }, (u) => ({ dy: -10 * open(u) }));
// Onda: sube los dos brazos y golpea el piso con ambos.
clip('mec_wave', 2, { LeftArm: (u) => (-140 * up(u) + 30 * sm(ease(u, 0.62, 0.75)) * (1 - ease(u, 0.85, 1))) * D, RightArm: (u) => (-140 * up(u) + 30 * sm(ease(u, 0.62, 0.75)) * (1 - ease(u, 0.85, 1))) * D, Spine: (u) => (-14 * up(u) + 24 * sm(ease(u, 0.62, 0.72)) * (1 - ease(u, 0.85, 1))) * D },
  (u) => ({ dy: -60 * sm(ease(u, 0.6, 0.72)) * (1 - ease(u, 0.85, 1)) }));
// Golpe recibido.
clip('mec_hurt', 0.6, { Spine: (u) => -12 * Math.sin(u * Math.PI) * D, Neck: (u) => 10 * Math.sin(u * Math.PI) * D }, (u) => ({ dy: -8 * Math.sin(u * Math.PI) }));
// Derribado: se va de espaldas y queda en el piso.
clip('mec_ko', 1.6, { LeftUpLeg: (u) => 40 * sm(ease(u, 0, 0.6)) * D, RightUpLeg: (u) => 30 * sm(ease(u, 0, 0.6)) * D, LeftArm: (u) => [Z, -50 * sm(ease(u, 0.1, 0.7)) * D], RightArm: (u) => [Z, 50 * sm(ease(u, 0.1, 0.7)) * D] },
  (u) => { const k = sm(ease(u, 0, 0.7)); return { fall: 80 * D * k, dy: -300 * k, dx: -150 * k }; });
await io.write(file, doc);
console.log('animaciones:', root.listAnimations().map((a) => a.getName()).join(' '));
