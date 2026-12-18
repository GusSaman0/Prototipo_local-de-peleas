// Cámara a ~45° que sigue al grupo: centra en los jugadores y ajusta el zoom para que todos se vean.
import * as THREE from 'three';

export class FollowCamera {
  constructor(camera, { pitchDeg = 48, minDist = 14, maxDist = 70, margin = 3.5 } = {}) {
    this.camera = camera;
    this.pitch = THREE.MathUtils.degToRad(pitchDeg);
    this.minDist = minDist;
    this.maxDist = maxDist;
    this.margin = margin;
    this.center = new THREE.Vector3();
    this.dist = 30;
    this.ready = false;
  }

  // points: [{x, y, z}] de los jugadores visibles; bounds: tamaño del mapa por si no hay nadie.
  update(points, bounds, dt) {
    let minX, maxX, minZ, maxZ, maxY = 0;
    if (points.length) {
      minX = minZ = Infinity; maxX = maxZ = -Infinity;
      for (const p of points) {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
        maxY = Math.max(maxY, p.y);
      }
    } else {
      minX = -bounds.width / 2; maxX = bounds.width / 2; minZ = -bounds.depth / 2; maxZ = bounds.depth / 2;
    }
    const m = this.margin;
    const halfW = (maxX - minX) / 2 + m;
    const halfD = (maxZ - minZ) / 2 + m;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;

    const cam = this.camera;
    // Busca (bisección) la distancia mínima a la que las 8 esquinas de la caja de jugadores caben en pantalla.
    // Con perspectiva el borde cercano se ve más grande que el lejano, por eso se prueba con proyección real.
    const corners = [];
    for (const x of [cx - halfW, cx + halfW]) for (const z of [cz - halfD, cz + halfD]) for (const y of [0, 2 + maxY]) corners.push(new THREE.Vector3(x, y, z));
    const probe = this.probe || (this.probe = cam.clone());
    probe.fov = cam.fov; probe.aspect = cam.aspect; probe.updateProjectionMatrix();
    const look = new THREE.Vector3(cx, 0.8, cz), v = new THREE.Vector3();
    const fits = (d) => {
      probe.position.set(cx, 0.8 + Math.sin(this.pitch) * d, cz + Math.cos(this.pitch) * d);
      probe.lookAt(look);
      probe.updateMatrixWorld();
      return corners.every((c) => { v.copy(c).project(probe); return Math.abs(v.x) <= 0.92 && Math.abs(v.y) <= 0.88; });
    };
    let lo = this.minDist, hi = this.maxDist;
    if (fits(lo)) hi = lo;
    else for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    const dist = hi;

    const target = new THREE.Vector3(cx, 0.8, cz);
    const a = this.ready ? 1 - Math.exp(-dt * 3) : 1;
    this.center.lerp(target, a);
    this.dist += (dist - this.dist) * a;
    this.ready = true;

    cam.position.set(
      this.center.x,
      this.center.y + Math.sin(this.pitch) * this.dist,
      this.center.z + Math.cos(this.pitch) * this.dist,
    );
    cam.lookAt(this.center);
  }
}
