// Modelos y texturas de objetos (solo visual). Cada archivo se descarga una vez y se reutiliza.
// - fitModel(type): pieza de un OBJ con su textura, escalada (uniforme) a las medidas del objeto.
// - tiledBox(type): caja con la textura repetida cada "metros" (cemento, rejas).
// - groundTexture(tipo, metros): textura del suelo repetida.
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const objCache = new Map();
const texCache = new Map();
const loader = new THREE.TextureLoader();

function loadObj(url) {
  if (!objCache.has(url)) objCache.set(url, new OBJLoader().loadAsync(url));
  return objCache.get(url);
}

export function texture(url, { repeat = false } = {}) {
  const key = url + (repeat ? '#r' : '');
  if (!texCache.has(key)) {
    const t = loader.load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    texCache.set(key, t);
  }
  return texCache.get(key);
}

// Devuelve { group, material } o null si la pieza no existe.
export async function fitModel(type) {
  const { archivo, pieza, textura } = type.modelo;
  const root = await loadObj(archivo);
  const src = pieza ? root.children.find((c) => c.name === pieza) : root.children[0];
  if (!src) { console.warn(`Pieza "${pieza}" no encontrada en ${archivo}`); return null; }
  const geo = src.geometry.clone();
  geo.computeBoundingBox();
  const bb = geo.boundingBox, size = new THREE.Vector3(), c = new THREE.Vector3();
  bb.getSize(size); bb.getCenter(c);
  geo.translate(-c.x, -bb.min.y, -c.z);                     // base en el suelo, centrado en XZ
  const s = type.h / size.y;                                 // escala uniforme por altura
  geo.scale(s, s, s);
  geo.computeVertexNormals();
  const material = new THREE.MeshLambertMaterial({ map: textura ? texture(textura) : null, transparent: true });
  const mesh = new THREE.Mesh(geo, material);
  const group = new THREE.Group();
  group.add(mesh);
  return { group, material };
}

// Modelo GLB (edificios, objetos de calle). Se descarga una vez; cada objeto clona la escena y comparte
// geometrías y materiales (Lambert, más barato que el PBR del archivo). Si trae nodos "etapa1..3" (destrucción),
// se devuelven en stages para encender solo la que toca.
const glbCache = new Map();
function lambertFrom(src) {
  if (src.userData.lambert) return src.userData.lambert;
  const glass = /glass/i.test(src.name);
  const m = new THREE.MeshLambertMaterial({
    name: src.name, map: src.map, color: src.color,
    emissiveMap: src.emissiveMap, emissive: src.emissiveMap ? new THREE.Color('#ffffff') : new THREE.Color('#000000'),
    side: src.side,
  });
  if (src.transparent || src.alphaTest) {
    // Vidrio: transparencia real. Lo demás: recorte (sin problemas de orden de dibujo).
    if (glass) Object.assign(m, { transparent: true, opacity: 0.85, depthWrite: false });
    else m.alphaTest = 0.5;
  }
  src.userData.lambert = m;
  return m;
}
function loadGlb(url) {
  if (!glbCache.has(url)) {
    glbCache.set(url, new GLTFLoader().loadAsync(url).then((g) => {
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        o.material = Array.isArray(o.material) ? o.material.map(lambertFrom) : lambertFrom(o.material);
        for (const m of [].concat(o.material)) if (m.map) m.map.anisotropy = 4;
      });
      return g.scene;
    }));
  }
  return glbCache.get(url);
}
// Escena GLB compartida (piezas de calle): quien la use clona o reutiliza geometrías y materiales.
export const glbScene = (url) => loadGlb(url);

export async function glbModel(type) {
  const src = await loadGlb(type.modelo.archivo);
  const group = src.clone(true);   // comparte geometrías y materiales
  const stages = [];
  group.traverse((o) => { const k = /^etapa(\d)$/.exec(o.name); if (k) stages[k[1] - 1] = o; });
  // Encaja a las medidas del objeto (el archivo ya viene en metros; corrige si "dims" cambió).
  const bb = new THREE.Box3().setFromObject(stages[0] || group);
  const hgt = bb.max.y - bb.min.y;
  if (type.h && hgt > 0 && Math.abs(hgt - type.h) > 0.02) group.scale.setScalar(type.h / hgt);
  if (type.modelo.giro) group.rotation.y = type.modelo.giro * Math.PI / 180;   // carros a lo largo de x
  return { group, stages: stages.filter(Boolean) };
}

// UVs en metros: cada cara repite la textura según su tamaño real (no se estira).
export function tiledBoxGeometry(w, h, d, metros) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const spans = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * spans[f][0] / metros, uv.getY(k) * spans[f][1] / metros);
    }
  }
  return geo;
}

export function tiledMaterial(t) {
  const map = texture(t.archivo, { repeat: true });
  if (!t.transparente) return new THREE.MeshLambertMaterial({ map, transparent: true });
  // Rejas: lo oscuro de la imagen se vuelve hueco (la textura sirve también como máscara).
  // La máscara se lee lineal (sin sRGB), si no los alambres quedan demasiado oscuros y desaparecen.
  const alphaMap = loader.load(t.archivo);
  alphaMap.wrapS = alphaMap.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshLambertMaterial({ map, alphaMap, alphaTest: 0.2, transparent: true, side: THREE.DoubleSide, emissive: '#3a3a3a' });
}

export function groundMaterial(tipo, w, d, metros, layer = 0) {
  const map = loader.load(`/assets/terrain/${tipo}.jpg`); // una por zona: cada una lleva su propia repetición
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(w / metros, d / metros);
  return new THREE.MeshLambertMaterial({ map, polygonOffset: true, polygonOffsetFactor: -1 - layer, polygonOffsetUnits: -1 - layer });
}
