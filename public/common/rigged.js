// Personajes con modelo y animaciones (GLB riggeado). Si un personaje del JSON trae "modelo", la cápsula se
// reemplaza por este modelo y el estado que manda el servidor elige la animación.
//   "modelo": { "archivo": "/assets/characters/x/x.glb",
//               "animaciones": { "<estado>": "<clip>" }, "velocidades": { "<clip>": factor } }
// Estados: idle, run, air, ko, down, dodge, punch, sweep, dive, zip, cast, dash (y cualquier tipo de acción).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const cache = new Map();
const ONCE = new Set(['ko', 'down', 'dodge', 'punch', 'sweep', 'dive', 'air', 'cast']);

export function loadRig(url) {
  if (!cache.has(url)) cache.set(url, new GLTFLoader().loadAsync(url));
  return cache.get(url);
}

export class RigAnimator {
  constructor(gltf, modelo, height) {
    this.modelo = modelo;
    this.root = SkeletonUtils.clone(gltf.scene);
    const box = new THREE.Box3().setFromObject(this.root);
    const s = height / Math.max(0.01, box.max.y - box.min.y);
    this.root.scale.setScalar(s);
    this.root.position.y = -box.min.y * s;
    this.root.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.material = o.material.clone(); this.material = o.material; } });
    this.mixer = new THREE.AnimationMixer(this.root);
    this.clips = new Map(gltf.animations.map((c) => [c.name, c]));
    this.current = null;
    this.state = null;
  }

  clipFor(state) {
    const map = this.modelo.animaciones || {};
    return map[state] || map.idle;
  }

  // st: estado del servidor; moving: si se desplaza; fx: banderas; speed: rapidez horizontal (m/s)
  update(s, moving, dt, speed = 0) {
    const fx = s.fx || 0;
    let state = s.st === 'ko' ? 'ko' : fx & 4 ? 'down' : s.st;
    if (state === 'idle' && moving) state = 'run';
    if (!(this.modelo.animaciones || {})[state]) state = state === 'air' ? 'idle' : moving ? 'run' : 'idle';
    if (state !== this.state) this.play(state);
    if (this.current && state === 'run') this.current.timeScale = (this.modelo.velocidades?.[this.clipFor('run')] ?? 1) * Math.max(0.6, Math.min(1.6, speed / 6));
    this.mixer.update(dt);
  }

  play(state) {
    this.state = state;
    const name = this.clipFor(state);
    const clip = this.clips.get(name);
    if (!clip) return;
    const next = this.mixer.clipAction(clip);
    next.reset();
    next.timeScale = this.modelo.velocidades?.[name] ?? 1;
    if (ONCE.has(state)) { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; } else next.setLoop(THREE.LoopRepeat, Infinity);
    next.enabled = true;
    next.play();
    if (this.current && this.current !== next) this.current.crossFadeTo(next, state === 'punch' || state === 'dodge' ? 0.06 : 0.15, false);
    this.current = next;
  }
}
