// Particles (instanced cubes in palette colours) and floating damage numbers.
import * as THREE from 'three';
import { pal } from './render.js';

const MAX = 900;
export class FX {
  constructor(scene) {
    this.scene = scene;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ vertexColors: false }), MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
    scene.add(this.mesh);
    this.p = []; this.nums = []; this._m = new THREE.Matrix4(); this._c = new THREE.Color();
  }
  emit(x, y, z, n, o = {}) {
    const cols = (o.colors || ['#d6cdb3']).map(pal);
    for (let i = 0; i < n && this.p.length < MAX; i++) {
      const a = Math.random() * Math.PI * 2, s = (o.speed || 4) * (0.4 + Math.random() * 0.8);
      this.p.push({ x, y, z, vx: Math.cos(a) * s, vy: (o.up || 4) * (0.5 + Math.random()), vz: Math.sin(a) * s, life: (o.life || 0.8) * (0.6 + Math.random() * 0.6), t: 0, size: (o.size || 0.12) * (0.7 + Math.random() * 0.6), g: o.gravity ?? 14, c: cols[Math.floor(Math.random() * cols.length)], drag: o.drag || 1.5 });
    }
  }
  dust(x, y, z, n = 8) { this.emit(x, y + 0.1, z, n, { colors: ['#ada296', '#d6cdb3', '#82797f'], speed: 3, up: 1.5, size: 0.16, life: 0.6, gravity: 2 }); }
  splash(x, y, z) { this.emit(x, y, z, 26, { colors: ['#a1c7c4', '#f1ead2', '#6597a8'], speed: 3.5, up: 6, size: 0.14, life: 0.8, gravity: 18 }); }
  blood(x, y, z, n = 14) { this.emit(x, y, z, n, { colors: ['#80292f', '#4f1a26', '#b34a37'], speed: 4.5, up: 5, size: 0.13, life: 0.8, gravity: 20 }); }
  goo(x, y, z, n = 14) { this.emit(x, y, z, n, { colors: ['#8ca352', '#bbc26a', '#628745'], speed: 4, up: 5, size: 0.15, life: 0.9, gravity: 18 }); }
  stitch(x, y, z) { this.emit(x, y, z, 30, { colors: ['#f0b65a', '#f7e08a', '#f1ead2'], speed: 3, up: 3, size: 0.1, life: 1.1, gravity: -1, drag: 2.5 }); }
  sparks(x, y, z) { this.emit(x, y, z, 10, { colors: ['#f7e08a', '#f1ead2'], speed: 6, up: 3, size: 0.08, life: 0.35, gravity: 4 }); }
  fire(x, y, z, n = 3) { this.emit(x, y, z, n, { colors: ['#dc7d45', '#f0b65a', '#b34a37'], speed: 0.6, up: 2.2, size: 0.18, life: 0.7, gravity: -2 }); }
  number(x, y, z, text, color = '#f1ead2', big = false) {
    const c = document.createElement('canvas'); const S = big ? 2 : 1; c.width = 64 * S; c.height = 24 * S;
    const g = c.getContext('2d'); g.font = `${18 * S}px "Pixelify Sans", monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#120e16'; for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) g.fillText(text, 32 * S + dx, 12 * S + dy);
    g.fillStyle = color; g.fillText(text, 32 * S, 12 * S);
    const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
    sp.scale.set(1.6 * S, 0.6 * S, 1); sp.position.set(x + (Math.random() - 0.5) * 0.6, y, z); sp.renderOrder = 10;
    this.scene.add(sp); this.nums.push({ sp, t: 0, vy: 2.4 });
  }
  update(dt) {
    let n = 0; const m = this._m;
    for (let i = this.p.length - 1; i >= 0; i--) {
      const q = this.p[i]; q.t += dt;
      if (q.t >= q.life) { this.p[i] = this.p[this.p.length - 1]; this.p.pop(); continue; }
      q.vy -= q.g * dt; const d = Math.max(0, 1 - q.drag * dt); q.vx *= d; q.vz *= d;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      const s = q.size * (1 - q.t / q.life * 0.6);
      m.makeScale(s, s, s); m.setPosition(q.x, q.y, q.z);
      this.mesh.setMatrixAt(n, m); this.mesh.setColorAt(n, q.c); n++;
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const q = this.nums[i]; q.t += dt; q.sp.position.y += q.vy * dt; q.vy *= 1 - dt * 3;
      if (q.t > 0.9) { q.sp.removeFromParent(); q.sp.material.map.dispose(); q.sp.material.dispose(); this.nums.splice(i, 1); }
    }
  }
}
