// "Ver a través": cuando un personaje queda detrás de un objeto, solo la zona del objeto que lo tapa se aclara
// con un tramado (se descartan píxeles en patrón), así se ve al personaje sin hacer transparente todo el objeto.
// No requiere ordenar transparencias: es un descarte en el shader de los materiales de objetos.
// Cada cuadro se pasan hasta 12 personajes: posición en pantalla (px del búfer), radio (px) y profundidad.
import * as THREE from 'three';

export const MAX_SEE = 12;
export const seeUniforms = {
  uSeeN: { value: 0 },
  uSee: { value: Array.from({ length: MAX_SEE }, () => new THREE.Vector4()) },
};

const HEAD = /* glsl */`
uniform int uSeeN;
uniform vec4 uSee[${MAX_SEE}];
float seeBayer(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  int i = int(q.x) + int(q.y) * 4;
  float m[16] = float[16](0.0,8.0,2.0,10.0, 12.0,4.0,14.0,6.0, 3.0,11.0,1.0,9.0, 15.0,7.0,13.0,5.0);
  return (m[i] + 0.5) / 16.0;
}
`;
const BODY = /* glsl */`
  for (int i = 0; i < ${MAX_SEE}; i++) {
    if (i >= uSeeN) break;
    vec4 s = uSee[i];
    if (gl_FragCoord.z >= s.w) continue;               // el objeto está detrás del personaje: no tapa
    float d = length(gl_FragCoord.xy - s.xy) / s.z;
    if (d >= 1.0) continue;
    float a = 0.8 * (1.0 - smoothstep(0.55, 1.0, d));  // centro más abierto, borde suave
    if (seeBayer(gl_FragCoord.xy) < a) discard;
  }
`;

// Aplica el efecto a un material (una vez). Los materiales iguales comparten programa.
export function seeThrough(mat) {
  if (!mat || mat.userData.see) return mat;
  mat.userData.see = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uSeeN = seeUniforms.uSeeN;
    sh.uniforms.uSee = seeUniforms.uSee;
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', HEAD + 'void main() {' + BODY);
  };
  const key = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => (key ? key() : '') + '|see';
  mat.needsUpdate = true;
  return mat;
}

export function seeThroughObject(root) {
  root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) seeThrough(m); });
}

// Actualiza los uniforms con los personajes visibles. list: [{x, y, z, h}] (pies y altura en metros).
const v = new THREE.Vector3(), top = new THREE.Vector3(), toCam = new THREE.Vector3();
export function updateSeeThrough(camera, renderer, list) {
  const size = renderer.getDrawingBufferSize(updateSeeThrough.size ||= new THREE.Vector2());
  let n = 0;
  for (const c of list) {
    if (n >= MAX_SEE) break;
    // Profundidad: del punto del personaje más cercano a la cámara (así su propio techo/piso no se aclara).
    toCam.copy(camera.position).sub(v.set(c.x, c.y + c.h * 0.5, c.z)).normalize().multiplyScalar(0.9);
    v.add(toCam).project(camera);
    if (v.z < -1 || v.z > 1) continue;
    const sx = (v.x * 0.5 + 0.5) * size.x, sy = (v.y * 0.5 + 0.5) * size.y, depth = v.z * 0.5 + 0.5;
    top.set(c.x, c.y + c.h, c.z).project(camera);
    const r = Math.hypot((top.x - v.x) * 0.5 * size.x, (top.y - v.y) * 0.5 * size.y) * 1.25 + 0.025 * size.y;
    seeUniforms.uSee.value[n++].set(sx, sy, r, depth);
  }
  seeUniforms.uSeeN.value = n;
}
