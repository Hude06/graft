// The island: terrain heightfield, water, sky, props, ruins, gates, colliders, and the map image.
import * as THREE from 'three';
import { makeNoise, mulberry32, clamp, lerp, smooth } from './noise.js';
import { pal, snapColor } from './render.js';
import { TONE } from './assets.js';

export const WATER = 2.0;
const N = 257, CELL = 2, HALF = (N - 1) * CELL / 2; // 512m square
const noise = makeNoise(1337), noise2 = makeNoise(4242), noise3 = makeNoise(99);
const fbm = (x, z, o = 4) => { let a = 0, f = 1, amp = 1, s = 0; for (let i = 0; i < o; i++) { a += noise(x * f, z * f) * amp; s += amp; f *= 2.03; amp *= 0.5; } return a / s; };

// ---------- regions (hand placed) ----------
export const P = {
  hub: { x: 0, z: 0 },
  lake: { x: 140, z: -10, r: 72 }, isle: { x: 150, z: -4, r: 13 },
  mesa: { x: -14, z: -168, r1: 24, r2: 38 },
  gorge: { x: -118, w: 19 }, hill: { x: -78, z: 14 }, ridge: { x: -186, z: 36 },
  ring: { x: -42, z: 152, r: 19 },
  maw: { x: 124, z: 156, r: 76, crater: 19 },
  pond: { x: 34, z: -30 },
};
// the Gut Hut (restaurant) next to camp; r = radius of its footprint
export const HUT = { x: 19, z: 6, r: 13 };
export const BONFIRES = [
  { id: 'hub', name: 'Camp', x: 4, z: 6 },
  { id: 'lake', name: 'Lakeshore', x: 64, z: -18 },
  { id: 'mesa', name: 'Mesa Foot', x: -8, z: -112 },
  { id: 'hill', name: 'Gorge Lookout', x: -62, z: 30 },
  { id: 'woods', name: 'Old Woods', x: -10, z: 104 },
  { id: 'maw', name: 'Foot of the Maw', x: 66, z: 128 },
  { id: 'ridge', name: 'Far Ridge', x: -168, z: 14 },
];
export const SHRINES = [
  { id: 'isle', name: 'Drowned Heart', x: 150, z: -4, need: 'Swim (Fish Tail)', guard: 'frog', color: '#3f6d8c' },
  { id: 'mesa', name: 'Sky Heart', x: -14, z: -170, need: 'Leap or climb (Frog / Spider Legs)', guard: 'wasp', color: '#f0b65a' },
  { id: 'ridge', name: 'Far Heart', x: -190, z: 40, need: 'Glide (Bat Wings)', guard: 'wolf', color: '#b34a37' },
  { id: 'ring', name: 'Hollow Heart', x: -42, z: 152, need: 'Smash the boulders (Stag Antlers)', guard: 'spider', color: '#86557f' },
];
// Paths from the hub (dirt roads; also flattened a touch)
const PATHS = [
  [[0, 0], [30, -12], [64, -18], [74, -14]],
  [[0, 0], [-4, -60], [-8, -112], [-8, -126]],
  [[0, 0], [-30, 14], [-62, 30]],
  [[0, 0], [-6, 50], [-10, 104], [-30, 128]],
  [[0, 0], [30, 50], [66, 128], [86, 136]],
];
function distSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
function pathDist(x, z) { let d = 1e9; for (const p of PATHS) for (let i = 0; i < p.length - 1; i++) d = Math.min(d, distSeg(x, z, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1])); return d; }

// raw height (before grid sampling)
function rawHeight(x, z) {
  const r = Math.hypot(x, z) / 238 + noise2(x * 0.006, z * 0.006) * 0.09;
  const land = smooth(1.0, 0.82, r);
  let h = lerp(-12, 6 + fbm(x * 0.009, z * 0.009) * 6 + noise3(x * 0.03, z * 0.03) * 0.8, land);
  // hub meadow: flatten
  const dh = Math.hypot(x - P.hub.x, z - P.hub.z); h = lerp(7, h, smooth(31, 64, dh));
  // north woods: rolling
  if (z > 60) h += smooth(60, 110, z) * (fbm(x * 0.014 + 5, z * 0.014) * 3 + 1.5) * land;
  // lake bowl
  const dl = Math.hypot(x - P.lake.x, (z - P.lake.z) * 1.15) + noise(x * 0.03, z * 0.03) * 6;
  if (dl < P.lake.r) h = lerp(-7, h, smooth(P.lake.r * 0.62, P.lake.r, dl));
  // pond by the hub
  const dp = Math.hypot(x - P.pond.x, z - P.pond.z) + noise(x * 0.08, z * 0.08) * 2;
  if (dp < 30) h = lerp(WATER + 0.7, h, smooth(11, 30, dp));
  if (dp < 11) h = lerp(0.4, h, smooth(4, 11, dp));
  // lake isle
  const di = Math.hypot(x - P.isle.x, z - P.isle.z) + noise(x * 0.1, z * 0.1) * 1.5;
  h = Math.max(h, lerp(5, -7, smooth(P.isle.r * 0.55, P.isle.r, di)));
  // mesa: two tiers with sheer walls
  const dm = Math.hypot(x - P.mesa.x, z - P.mesa.z) + noise(x * 0.05, z * 0.05) * 4;
  if (dm < P.mesa.r2 + 3) {
    const tier = dm < P.mesa.r1 ? 27 + noise3(x * 0.05, z * 0.05) : dm < P.mesa.r2 ? 16 + noise3(x * 0.07, z * 0.07) * 0.5 : h;
    h = Math.max(h, tier);
  }
  // gorge: a deep cut across the west, north to south
  const gx = P.gorge.x + noise(z * 0.012, 3) * 14;
  const dg = Math.abs(x - gx);
  if (dg < P.gorge.w + 6 && land > 0.2) {
    const wall = smooth(P.gorge.w - 1, P.gorge.w + 5, dg);
    h = lerp(-22, h, wall);
  }
  // west of the gorge: a raised ridge
  if (x < gx - P.gorge.w) h = Math.max(h, (h + 5) * land + (1 - land) * h);
  // lookout hill: stepped terraces you can hop up
  const dhl = Math.hypot(x - P.hill.x, z - P.hill.z);
  if (dhl < 34) { const t = 31 * smooth(34, 6, dhl); h = Math.max(h, Math.floor(t / 1.25) * 1.25 + h * 0.15); }
  // ring ruin: a rock crown around the hollow
  const dr = Math.hypot(x - P.ring.x, z - P.ring.z) + noise(x * 0.09, z * 0.09) * 1.5;
  if (dr < P.ring.r + 8) {
    const crown = smooth(P.ring.r - 1, P.ring.r + 1, dr) * smooth(P.ring.r + 8, P.ring.r + 4, dr) * 22;
    h = Math.max(h, (h - 1) + crown);
    if (dr < P.ring.r - 1) h = Math.min(h, 8 + noise3(x * 0.1, z * 0.1) * 0.4);
  }
  // the gap in the crown (south side) — sealed by boulders
  const ga = Math.atan2(z - P.ring.z, x - P.ring.x);
  if (dr < P.ring.r + 9 && Math.abs(ga + Math.PI / 2) < 0.16) h = Math.min(h, 8.2);
  // the maw: volcano cone + crater
  const dv = Math.hypot(x - P.maw.x, z - P.maw.z) + noise(x * 0.04, z * 0.04) * 5;
  if (dv < P.maw.r) {
    const cone = 50 * Math.pow(smooth(P.maw.r, P.maw.crater + 4, dv), 1.15);
    let v = Math.max(h, cone + h * (1 - smooth(P.maw.r, P.maw.r * 0.5, dv)));
    if (dv < P.maw.crater) v = lerp(38, v, smooth(P.maw.crater - 6, P.maw.crater, dv));
    h = v;
  }
  // roads: soften
  const pd = pathDist(x, z); if (pd < 6 && h > WATER + 0.3) h = lerp(h, h * 0.9 + 0.7, smooth(6, 1, pd) * 0.3);
  return h;
}

// ---------- world ----------
export class World {
  constructor(lib, scene) {
    this.lib = lib; this.scene = scene;
    this.heights = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) this.heights[j * N + i] = rawHeight(-HALF + i * CELL, -HALF + j * CELL);
    this.circles = []; this.boxes = []; this.boulders = []; this.grid = new Map();
    this.rnd = mulberry32(777);
    this.instances = new Map(); // key -> {parts, mats: []}
    this.chests = []; this.heartPos = {}; this.bonfireObjs = {};
    this.mawSealed = true;
  }
  // exact terrain height (matches the triangulated mesh)
  height(x, z) {
    const fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
    const i = clamp(Math.floor(fx), 0, N - 2), j = clamp(Math.floor(fz), 0, N - 2);
    const u = clamp(fx - i, 0, 1), v = clamp(fz - j, 0, 1);
    const H = this.heights, h00 = H[j * N + i], h10 = H[j * N + i + 1], h01 = H[(j + 1) * N + i], h11 = H[(j + 1) * N + i + 1];
    if (u + v < 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
    return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  }
  normal(x, z) { const e = 0.6; return new THREE.Vector3(this.height(x - e, z) - this.height(x + e, z), 2 * e, this.height(x, z - e) - this.height(x, z + e)).normalize(); }
  zoneAt(x, z) {
    if (Math.hypot(x - P.maw.x, z - P.maw.z) < P.maw.r * 0.8) return 'maw';
    if (x < P.gorge.x - P.gorge.w) return 'ridge';
    if (Math.hypot(x - P.lake.x, z - P.lake.z) < P.lake.r + 14) return 'lake';
    if (Math.hypot(x - P.mesa.x, z - P.mesa.z) < 70 || z < -95) return 'fields';
    if (z > 72) return 'woods';
    return 'meadow';
  }
  zoneName(z) { return { maw: 'The Maw', ridge: 'Far Ridge', lake: 'Glass Lake', fields: 'Wasp Fields', woods: 'Old Woods', meadow: 'Camp Meadow' }[z]; }

  build(onStep) {
    this.buildSky(); onStep && onStep('sky');
    this.buildTerrain(); onStep && onStep('terrain');
    this.buildWater(); onStep && onStep('water');
    this.buildStructures(); onStep && onStep('ruins');
    this.scatter(); onStep && onStep('nature');
    this.flushInstances();
    this.buildMap();
  }

  // ---------- sky / light ----------
  buildSky() {
    const s = this.scene;
    s.background = pal('#a1c7c4');
    s.fog = new THREE.Fog(pal('#a1c7c4'), 70, 330);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: pal('#3f6d8c') }, mid: { value: pal('#6597a8') }, hor: { value: pal('#a1c7c4') }, sun: { value: pal('#f7e08a') }, sunDir: { value: new THREE.Vector3(0.45, 0.55, 0.35).normalize() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.9999; }',
      fragmentShader: 'uniform vec3 top, mid, hor, sun; uniform vec3 sunDir; varying vec3 vP; void main(){ float y = vP.y; vec3 c = mix(hor, mid, smoothstep(0.0, 0.22, y)); c = mix(c, top, smoothstep(0.22, 0.75, y)); if (y < 0.0) c = hor; float d = dot(normalize(vP), sunDir); c = mix(c, sun, smoothstep(0.9965, 0.998, d)); c += sun * smoothstep(0.96, 1.0, d) * 0.25; gl_FragColor = vec4(c, 1.0); }',
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(800, 24, 12), skyMat); this.sky.frustumCulled = false; this.sky.renderOrder = -1;
    s.add(this.sky);
    this.hemi = new THREE.HemisphereLight(pal('#a1c7c4'), pal('#5a5260'), 1.3); s.add(this.hemi);
    this.sun = new THREE.DirectionalLight(pal('#f1ead2'), 2.6);
    this.sunDir = new THREE.Vector3(0.45, 0.55, 0.35).normalize();
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera; c.left = -45; c.right = 45; c.top = 45; c.bottom = -45; c.near = 1; c.far = 220;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.04;
    s.add(this.sun); s.add(this.sun.target);
    // clouds: chunky puffs
    const cg = []; const r = mulberry32(5);
    for (let i = 0; i < 22; i++) {
      const g = new THREE.Group(); const n = 3 + Math.floor(r() * 4);
      for (let k = 0; k < n; k++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(6 + r() * 7, 0), new THREE.MeshToonMaterial({ color: pal('#f1ead2'), gradientMap: TONE, fog: false })); m.position.set(k * 9 - n * 4.5 + r() * 4, r() * 4, r() * 8); m.scale.y = 0.55; g.add(m); }
      g.position.set((r() - 0.5) * 900, 95 + r() * 40, (r() - 0.5) * 900); g.userData.v = 1 + r() * 2;
      cg.push(g); s.add(g);
    }
    this.clouds = cg;
    // day → night palettes (the hut's dinner service happens at night)
    const u = skyMat.uniforms;
    this.dayNight = {
      top: [u.top.value.clone(), pal('#141d30')], mid: [u.mid.value.clone(), pal('#1d3150')], hor: [u.hor.value.clone(), pal('#33213f')], sun: [u.sun.value.clone(), pal('#d6cdb3')],
      fog: [s.fog.color.clone(), pal('#241e2b')], hemiSky: [this.hemi.color.clone(), pal('#3f6d8c')], hemiGround: [this.hemi.groundColor.clone(), pal('#141d30')],
      sunCol: [this.sun.color.clone(), pal('#6597a8')], cloud: [pal('#f1ead2'), pal('#57386a')],
      hemiI: [1.3, 0.55], sunI: [2.6, 0.75],
    };
    this.nightK = 0;
  }
  setNight(k) {
    k = Math.round(k * 200) / 200; if (k === this.nightK) return; this.nightK = k;
    const D = this.dayNight, c = (pair, out) => out.copy(pair[0]).lerp(pair[1], k), n = (pair) => pair[0] + (pair[1] - pair[0]) * k;
    const u = this.sky.material.uniforms; c(D.top, u.top.value); c(D.mid, u.mid.value); c(D.hor, u.hor.value); c(D.sun, u.sun.value);
    c(D.fog, this.scene.fog.color); this.scene.background.copy(this.scene.fog.color);
    if (this.waterMat) this.waterMat.uniforms.fogColor.value.copy(this.scene.fog.color);
    c(D.hemiSky, this.hemi.color); c(D.hemiGround, this.hemi.groundColor); this.hemi.intensity = n(D.hemiI);
    c(D.sunCol, this.sun.color); this.sun.intensity = n(D.sunI);
    for (const g of this.clouds) for (const m of g.children) c(D.cloud, m.material.color);
  }

  // ---------- terrain ----------
  buildTerrain() {
    const C = {
      grassL: pal('#8ca352'), grass: pal('#628745'), grassD: pal('#45693b'), forest: pal('#304f32'), forestD: pal('#21382a'),
      dirt: pal('#855b3a'), dirtD: pal('#61412d'), sand: pal('#d0a86c'), sandD: pal('#ad7e4f'),
      rock: pal('#82797f'), rockD: pal('#5a5260'), rockL: pal('#ada296'), ash: pal('#3b3342'), ashL: pal('#5a5260'), field: pal('#bbc26a'), ember: pal('#61412d'),
    };
    // smooth terrain: shared vertices, per-vertex colour, smooth normals (colours dither into each other)
    const H = this.heights, pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3), idx = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, x = i * CELL - HALF, z = j * CELL - HALF, h = H[k];
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      const hx = H[j * N + Math.min(N - 1, i + 1)] - H[j * N + Math.max(0, i - 1)], hz = H[Math.min(N - 1, j + 1) * N + i] - H[Math.max(0, j - 1) * N + i];
      const steep = Math.hypot(hx, hz) / (CELL * 2);
      const zone = this.zoneAt(x, z), n = noise(x * 0.045, z * 0.045), n2 = noise2(x * 0.13, z * 0.13);
      let c;
      if (steep > 1.15) c = (Math.floor(h / 1.8) % 2 === 0) ? C.rock : C.rockD;
      else if (steep > 0.8) c = n2 > 0.1 ? C.rockD : C.dirtD;
      else if (h < WATER - 0.6) c = h < WATER - 3 ? C.sandD : C.sand;
      else if (h < WATER + 0.7) c = C.sand;
      else if (zone === 'maw' && Math.hypot(x - P.maw.x, z - P.maw.z) < P.maw.r * 0.55) c = n > 0.2 ? C.ashL : (h > 30 ? C.ash : C.rockD);
      else if (pathDist(x, z) < 2.6 + n * 0.8) c = n2 > 0.35 ? C.dirtD : C.dirt;
      else if (steep > 0.55) c = zone === 'woods' ? C.forest : C.grassD;
      else if (zone === 'woods') c = n > 0.3 ? C.forest : n < -0.3 ? C.grass : C.grassD;
      else if (zone === 'fields') c = n > 0.3 ? C.field : n < -0.25 ? C.grass : C.grassL;
      else if (zone === 'ridge') c = n > 0.25 ? C.grassD : n < -0.4 ? C.dirtD : C.grass;
      else c = n > 0.35 ? C.grassL : n < -0.35 ? C.grassD : C.grass;
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
      const a = j * N + i, b = a + 1, c2 = a + N, d = c2 + 1;
      // same diagonal as height(): (i+1,j)-(i,j+1)
      idx.push(a, c2, b, d, b, c2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.terrain = new THREE.Mesh(g, new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: TONE }));
    this.terrain.receiveShadow = true; this.terrain.castShadow = true;
    this.scene.add(this.terrain);
    // ocean floor skirt beyond the grid
    const sk = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshToonMaterial({ color: pal('#ad7e4f'), gradientMap: TONE }));
    sk.rotation.x = -Math.PI / 2; sk.position.y = -12.5; this.scene.add(sk);
  }

  // ---------- water ----------
  buildWater() {
    const tex = new THREE.DataTexture(this.heights, N, N, THREE.RedFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
    this.waterMat = new THREE.ShaderMaterial({
      uniforms: {
        hmap: { value: tex }, halfSize: { value: HALF }, time: { value: 0 }, level: { value: WATER },
        deep: { value: pal('#1d3150') }, mid: { value: pal('#2a4b6e') }, shallow: { value: pal('#3f6d8c') }, foam: { value: pal('#a1c7c4') }, glint: { value: pal('#f1ead2') },
        fogColor: { value: pal('#a1c7c4') }, fogNear: { value: 70 }, fogFar: { value: 330 },
      },
      vertexShader: `varying vec3 vW; varying float vFog; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vFog = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D hmap; uniform float halfSize, time, level; uniform vec3 deep, mid, shallow, foam, glint, fogColor; uniform float fogNear, fogFar; varying vec3 vW; varying float vFog;
        float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        void main(){
          vec2 uv = (vW.xz + halfSize) / (halfSize * 2.0);
          float ground = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? -12.0 : texture2D(hmap, uv).r;
          float d = level - ground;
          vec3 c = d > 6.0 ? deep : d > 2.2 ? mid : shallow;
          float w = sin(vW.x * 0.35 + time * 1.3) + sin(vW.z * 0.29 - time * 1.1) + sin((vW.x + vW.z) * 0.6 + time * 2.0) * 0.5;
          float fb = 0.55 + 0.25 * sin(time * 2.0 + vW.x * 0.7 + vW.z * 0.4);
          if (d < fb) c = foam;
          vec2 cell = floor(vW.xz * 0.5);
          if (w > 2.05 && h2(cell + floor(time * 1.5)) > 0.6) c = glint;
          float f = smoothstep(fogNear, fogFar, vFog);
          gl_FragColor = vec4(mix(c, fogColor, f), 1.0);
        }`,
    });
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), this.waterMat);
    this.water.rotation.x = -Math.PI / 2; this.water.position.y = WATER; this.scene.add(this.water);
  }

  // ---------- instancing ----------
  addInstance(model, mesh, x, y, z, ry, s, opts = {}) {
    const key = model + '|' + (mesh || '');
    let e = this.instances.get(key);
    if (!e) { e = { model, mesh, list: [], shadow: opts.shadow !== false }; this.instances.set(key, e); }
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), typeof s === 'number' ? new THREE.Vector3(s, s, s) : s);
    e.list.push(m);
    return m;
  }
  flushInstances() {
    this.instanceMeshes = [];
    for (const e of this.instances.values()) {
      const pr = this.lib.prop(e.model, e.mesh);
      for (const part of pr.parts) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, e.list.length);
        e.list.forEach((m, i) => im.setMatrixAt(i, m));
        im.castShadow = e.shadow; im.receiveShadow = true;
        im.computeBoundingSphere();
        this.scene.add(im); this.instanceMeshes.push(im);
      }
    }
  }
  propBox(model, mesh) { if (!this._pb) this._pb = new Map(); const k = model + '|' + mesh; if (!this._pb.has(k)) this._pb.set(k, this.lib.prop(model, mesh).box); return this._pb.get(k); }

  // ---------- colliders ----------
  cellKeys(x, z, r) { const out = []; const c = 8; for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) out.push(i + ',' + j); return out; }
  addCircle(x, z, r, y0, y1, extra = {}) { const c = { x, z, r, y0, y1, ...extra }; this.circles.push(c); for (const k of this.cellKeys(x, z, r)) { if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(c); } return c; }
  addBox(x, z, hw, hd, rot, y0, y1, extra = {}) { const b = { x, z, hw, hd, rot, cos: Math.cos(rot), sin: Math.sin(rot), y0, y1, box: true, ...extra }; this.boxes.push(b); const r = Math.hypot(hw, hd); for (const k of this.cellKeys(x, z, r)) { if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(b); } return b; }
  nearby(x, z) { return this.grid.get(Math.floor(x / 8) + ',' + Math.floor(z / 8)) || []; }

  // walkable ground under (x,z) for something whose feet are at y
  groundAt(x, z, y, step = 0.6) {
    let g = this.height(x, z);
    for (const c of this.nearby(x, z)) {
      if (c.dead || c.top === false) continue;
      if (c.box) {
        const dx = x - c.x, dz = z - c.z, lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos;
        if (Math.abs(lx) <= c.hw && Math.abs(lz) <= c.hd && c.y1 <= y + step && c.y1 > g) g = c.y1;
      } else if ((x - c.x) ** 2 + (z - c.z) ** 2 <= (c.r * 0.85) ** 2 && c.y1 <= y + step && c.y1 > g) g = c.y1;
    }
    return g;
  }
  // push a vertical capsule (feet y, height h, radius r) out of colliders. Returns true if hit.
  collide(p, r, h) {
    let hit = null, breakable = null;
    for (const c of this.nearby(p.x, p.z)) {
      if (c.dead) continue;
      if (p.y >= c.y1 - 0.05 || p.y + h <= c.y0) continue;
      if (c.box) {
        const dx = p.x - c.x, dz = p.z - c.z;
        const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos;
        const qx = clamp(lx, -c.hw, c.hw), qz = clamp(lz, -c.hd, c.hd);
        let ox = lx - qx, oz = lz - qz, d = Math.hypot(ox, oz);
        if (d >= r) continue;
        let nx, nz, push;
        if (d > 1e-5) { nx = ox / d; nz = oz / d; push = r - d; }
        else { const px = c.hw - Math.abs(lx), pz = c.hd - Math.abs(lz); if (px < pz) { nx = Math.sign(lx) || 1; nz = 0; push = px + r; } else { nx = 0; nz = Math.sign(lz) || 1; push = pz + r; } }
        const wx = nx * c.cos + nz * c.sin, wz = -nx * c.sin + nz * c.cos;
        p.x += wx * push; p.z += wz * push; hit = c;
      } else {
        const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), rr = r + c.r;
        if (d >= rr) continue;
        const nx = d > 1e-5 ? dx / d : 1, nz = d > 1e-5 ? dz / d : 0;
        p.x = c.x + nx * rr; p.z = c.z + nz * rr; hit = c;
      }
      if (hit && hit.breakable) breakable = hit;
    }
    return breakable || hit;
  }
  // ray vs terrain (marching) + colliders. Returns {point, dist, collider} or null
  raycast(o, d, max) {
    let t = 0, prevAbove = o.y - this.height(o.x, o.z);
    const p = new THREE.Vector3();
    while (t < max) {
      t += 0.4; p.copy(o).addScaledVector(d, t);
      const above = p.y - this.height(p.x, p.z);
      if (above < 0) { const tt = t - 0.4 * (-above / (prevAbove - above + 1e-6)); return { point: o.clone().addScaledVector(d, tt), dist: tt, terrain: true }; }
      prevAbove = above;
      for (const c of this.nearby(p.x, p.z)) {
        if (c.dead || p.y < c.y0 || p.y > c.y1) continue;
        if (c.box) { const dx = p.x - c.x, dz = p.z - c.z, lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos; if (Math.abs(lx) < c.hw && Math.abs(lz) < c.hd) return { point: p.clone(), dist: t, collider: c }; }
        else if ((p.x - c.x) ** 2 + (p.z - c.z) ** 2 < c.r * c.r) return { point: p.clone(), dist: t, collider: c };
      }
    }
    return null;
  }

  // ---------- structures ----------
  piece(mesh, x, z, ry, s = 2, opts = {}) {
    const y = opts.y != null ? opts.y : this.height(x, z) + (opts.dy || 0);
    this.addInstance('ruins', mesh, x, y, z, ry, s, opts);
    const b = this.propBox('ruins', mesh);
    if (opts.collide !== false) {
      const sx = (b.max.x - b.min.x) * s / 2, sz = (b.max.z - b.min.z) * s / 2, cx = (b.max.x + b.min.x) / 2 * s, cz = (b.max.z + b.min.z) / 2 * s;
      const wx = x + cx * Math.cos(ry) + cz * Math.sin(ry), wz = z - cx * Math.sin(ry) + cz * Math.cos(ry);
      this.addBox(wx, wz, Math.max(sx, 0.2), Math.max(sz, 0.2), ry, y - 1, y + (b.max.y) * s, { top: opts.top !== undefined ? opts.top : false });
    }
    return y;
  }
  buildStructures() {
    const R = (a) => a * Math.PI / 180;
    // --- The Stitchery (hub): broken chapel walls around a stone floor
    const hx = P.hub.x, hz = P.hub.z, hy = this.height(hx, hz);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) this.piece('Floor_Standard', hx + i * 4, hz + j * 4, 0, 2, { y: hy - 0.03, collide: false });
    const walls = [['Wall_ArchRound', 0, -10, 0], ['Wall_Broken', -8, -10, 0], ['Wall', 8, -10, 0], ['Wall_Overgrown', -10.2, -4, R(90)], ['Wall_Broken', -10.2, 4, R(90)], ['Wall', 10.2, -4, R(90)], ['Wall_Half', 10.2, 4, R(90)]];
    for (const [m, x, z, r] of walls) this.piece(m, hx + x, hz + z, r, 2, { y: hy - 0.3 });
    for (const [x, z] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) { this.piece('Column_Round', hx + x, hz + z, 0, 2, { y: hy - 0.3 }); this.addCircle(hx + x, hz + z, 0.8, hy - 1, hy + 8); }
    this.piece('Statue_Stag', hx - 6, hz - 7, R(20), 1.3, { y: hy - 0.2 });
    this.addInstance('ruins', 'Candles_1', hx + 4.5, hy - 0.15, hz - 7.5, 0, 1.4, { shadow: false });
    this.addInstance('ruins', 'Skull', hx + 5.6, hy - 0.1, hz - 7, R(-30), 1.6);
    // stitching slab (altar for hearts)
    this.piece('Floor_SquareLarge', hx, hz - 5, 0, 1.3, { y: hy + 0.9, collide: false });
    for (const [x, z] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) this.addInstance('ruins', 'Column_Round_Short', hx + x, hy - 0.2, hz - 5 + z, 0, 0.6);
    this.addBox(hx, hz - 5, 1.35, 1.35, 0, hy - 1, hy + 0.95, { top: true });
    this.altar = new THREE.Vector3(hx, hy + 1, hz - 5);
    // --- bonfires
    for (const b of BONFIRES) {
      const y = this.height(b.x, b.z); b.y = y;
      this.addInstance('bonfire', null, b.x, y - 0.05, b.z, b.x, 0.8);
      this.addCircle(b.x, b.z, 0.8, y - 1, y + 0.6, { top: false });
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + 0.3; this.addInstance('rocks', 'Rock_2', b.x + Math.cos(a) * 1.7, y - 0.2, b.z + Math.sin(a) * 1.7, a, 0.55); }
    }
    // --- shrines (4 hearts)
    for (const s of SHRINES) {
      const y = this.height(s.x, s.z); s.y = y;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) this.piece('Floor_Standard', s.x + i * 4, s.z + j * 4, 0, 2, { y: Math.max(y, this.height(s.x + i * 4, s.z + j * 4)) - 0.03, collide: false });
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; const cx = s.x + Math.cos(a) * 6.2, cz = s.z + Math.sin(a) * 6.2; const tall = k % 2 === 0; this.piece(tall ? 'Column_Round' : 'Column_Round_Short', cx, cz, a, tall ? 1.6 : 1.4, { y: y - 0.3 }); this.addCircle(cx, cz, 0.6, y - 1, y + (tall ? 6.4 : 2.6)); }
      this.piece('Column_Round_Short', s.x, s.z, 0, 0.9, { y: y - 0.3, collide: false });
      this.addCircle(s.x, s.z, 0.5, y - 1, y + 1.3, { top: false });
      this.heartPos[s.id] = new THREE.Vector3(s.x, y + 2.2, s.z);
    }
    // --- the ring's boulder plug (antlers smash these)
    const gz = P.ring.z - P.ring.r - 3, gx = P.ring.x;
    for (let k = 0; k < 3; k++) {
      const bx = gx + (k - 1) * 2.4, bz = gz + (k % 2) * 1.2, by = this.height(bx, bz);
      this.boulders.push({ id: 'b' + k, x: bx, y: by, z: bz, r: 2.1, hp: 1 });
    }
    // --- the maw seal: a gate arch on the crater rim path + dome
    const my = this.height(P.maw.x, P.maw.z);
    this.mawCenter = new THREE.Vector3(P.maw.x, my, P.maw.z);
    // --- chests: rewards for exploring awkward places
    const chestSpots = [[150, 4], [-14, -158], [-190, 50], [-42, 160], [-78, 14], [96, -64], [-150, -150], [30, 200], [178, 60], [-210, -60], [118, 120], [36, -28]];
    for (const [x, z] of chestSpots) {
      const y = this.height(x, z); if (y < WATER) continue;
      this.chests.push({ id: 'c' + this.chests.length, x, y, z, open: false });
      this.addBox(x, z, 0.6, 0.35, 0, y - 1, y + 0.8, { top: true });
    }
    // --- ruins scattered around the island
    const rr = this.rnd;
    const ruinSpots = [[-60, -60], [70, 60], [-150, -100], [-30, 80], [90, -110], [-200, 100], [20, -200]];
    for (const [x, z] of ruinSpots) {
      const a = rr() * Math.PI;
      for (let k = 0; k < 4; k++) {
        const m = ['Wall_Broken', 'Wall_Overgrown', 'Wall_Half', 'Column_Round'][k];
        const ox = Math.cos(a + k * 1.57) * 5, oz = Math.sin(a + k * 1.57) * 5;
        if (this.height(x + ox, z + oz) > WATER + 0.5) this.piece(m, x + ox, z + oz, a + k * 1.57 + Math.PI / 2, 2, { dy: -0.3 });
      }
    }
  }

  // ---------- nature ----------
  scatter() {
    const r = this.rnd;
    const ok = (x, z, minH = WATER + 0.6, maxSteep = 0.55) => {
      const h = this.height(x, z); if (h < minH) return false;
      const n = this.normal(x, z); if (1 - n.y > maxSteep * 0.5) return false;
      if (Math.hypot(x - P.hub.x, z - P.hub.z) < 15) return false;
      if (Math.hypot(x - HUT.x, z - HUT.z) < HUT.r + 3) return false;
      if (x > HUT.x - 10 && x < HUT.x + 11 && z > HUT.z - 10 && z < HUT.z + 26) return false; // room for the hut to grow (south) and its queue
      for (const b of BONFIRES) if (Math.hypot(x - b.x, z - b.z) < 4) return false;
      for (const s of SHRINES) if (Math.hypot(x - s.x, z - s.z) < 9) return false;
      if (pathDist(x, z) < 2.2) return false;
      if (Math.hypot(x - P.ring.x, z - (P.ring.z - P.ring.r - 6)) < 10) return false; // keep the boulder gap readable
      return true;
    };
    const place = (model, mesh, x, z, s, opts = {}) => { const y = this.height(x, z); this.addInstance(model, mesh, x, y - (opts.sink || 0.05), z, r() * Math.PI * 2, s, opts); return y; };
    const trees = ['NormalTree_1', 'NormalTree_2', 'NormalTree_3', 'NormalTree_4', 'NormalTree_5'];
    const dead = ['DeadTree_6', 'DeadTree_7', 'DeadTree_9', 'DeadTree_10'];
    for (let i = 0; i < 14000; i++) {
      const x = (r() - 0.5) * 500, z = (r() - 0.5) * 500;
      const zone = this.zoneAt(x, z), dens = (noise3(x * 0.02, z * 0.02) + 1) / 2;
      if (!ok(x, z)) continue;
      const h = this.height(x, z);
      const roll = r();
      if (zone === 'woods') {
        if (roll < 0.11 * (0.4 + dens)) { const s = 1.3 + r() * 0.8; const y = place('trees', trees[Math.floor(r() * 4)], x, z, s, { sink: 0.3 }); this.addCircle(x, z, 0.45 * s, y - 1, y + 6 * s, { top: false }); }
        else if (roll < 0.14) { const s = 4 + r() * 3; const y = place('pines', null, x, z, s, { sink: 0.2 }); this.addCircle(x, z, 0.35 * s, y - 1, y + 1.6 * s, { top: false }); }
        else if (roll < 0.2) place('fern', null, x, z, 0.14 + r() * 0.08, { shadow: false });
        else if (roll < 0.23) place('fern', null, x, z, 0.12 + r() * 0.08, { shadow: false });
        else if (roll < 0.24) { const y = place('log', null, x, z, 1.2); this.addCircle(x, z, 0.8, y - 1, y + 0.7); }
        else if (roll < 0.42) place('grass', 'Grass_Small', x, z, 1.6 + r(), { shadow: false });
      } else if (zone === 'maw') {
        if (h < 30 && roll < 0.025) { const s = 1 + r() * 0.6; const y = place('deadtrees', dead[Math.floor(r() * dead.length)], x, z, s, { sink: 0.2 }); this.addCircle(x, z, 0.4 * s, y - 1, y + 5 * s, { top: false }); }
        else if (roll < 0.05) { const s = 0.8 + r() * 1.6; const y = place('rocks', 'Rock_' + (1 + Math.floor(r() * 5)), x, z, s, { sink: 0.2 }); this.addCircle(x, z, 0.5 * s, y - 1, y + 1.1 * s); }
        else if (roll < 0.06 && h > 20) place('crystal', null, x, z, 1 + r() * 1.5);
      } else if (zone === 'ridge') {
        if (roll < 0.035) { const s = 4 + r() * 3; const y = place('pines', null, x, z, s, { sink: 0.2 }); this.addCircle(x, z, 0.35 * s, y - 1, y + 1.6 * s, { top: false }); }
        else if (roll < 0.05) { const s = 1 + r() * 0.5; const y = place('deadtrees', dead[Math.floor(r() * dead.length)], x, z, s, { sink: 0.2 }); this.addCircle(x, z, 0.4 * s, y - 1, y + 5 * s, { top: false }); }
        else if (roll < 0.3) place('grass', r() < 0.5 ? 'Grass_Small' : 'Grass_Large_Extruded', x, z, 1.5 + r(), { shadow: false });
        else if (roll < 0.35) place('grass_wispy', null, x, z, 0.8 + r() * 0.5, { shadow: false });
      } else if (zone === 'fields') {
        if (roll < 0.012) { const s = 1.2 + r() * 0.5; const y = place('trees', trees[4], x, z, s, { sink: 0.3 }); this.addCircle(x, z, 0.4 * s, y - 1, y + 3 * s, { top: false }); }
        else if (roll < 0.2) place('flowers', ['Flower_1_Clump', 'Flower_2_Clump', 'Flower_3_Clump', 'Flower_4_Clump', 'Flower_5_Clump'][Math.floor(r() * 5)], x, z, 1.6 + r() * 0.8, { shadow: false });
        else if (roll < 0.24) place('flower_group', null, x, z, 0.8 + r() * 0.4, { shadow: false });
        else if (roll < 0.42) place('grass_tall', null, x, z, 0.5 + r() * 0.4, { shadow: false });
        else if (roll < 0.44) place('bushes', 'Bush_Flowers', x, z, 1.4 + r() * 0.6);
      } else { // meadow / lake shore
        if (roll < 0.016) { const s = 1.3 + r() * 0.6; const y = place('trees', trees[Math.floor(r() * 5)], x, z, s, { sink: 0.3 }); this.addCircle(x, z, 0.45 * s, y - 1, y + 6 * s, { top: false }); }
        else if (roll < 0.03) { const s = 0.7 + r() * 0.6; place('bush', null, x, z, s); }
        else if (roll < 0.045) { const s = 0.8 + r() * 1.4; const y = place('rocks', 'Rock_' + (1 + Math.floor(r() * 5)), x, z, s, { sink: 0.2 }); this.addCircle(x, z, 0.5 * s, y - 1, y + 1.1 * s); }
        else if (roll < 0.32) place('grass', r() < 0.6 ? 'Grass_Small' : 'Grass_Large_Extruded', x, z, 1.5 + r() * 1.2, { shadow: false });
        else if (roll < 0.36) place('flowers', ['Flower_1_Clump', 'Flower_3_Clump', 'Flower_5_Clump'][Math.floor(r() * 3)], x, z, 1.4 + r() * 0.6, { shadow: false });
        else if (roll < 0.38) place('grass_wispy', null, x, z, 0.8 + r() * 0.5, { shadow: false });
      }
    }
    // big rocks along cliffs / gorge rims and the ring crown
    for (let i = 0; i < 2400; i++) {
      const x = (r() - 0.5) * 480, z = (r() - 0.5) * 480;
      const h = this.height(x, z); if (h < WATER - 1) continue;
      if (Math.hypot(x - HUT.x, z - HUT.z) < HUT.r + 6 || Math.hypot(x - P.ring.x, z - (P.ring.z - P.ring.r - 6)) < 10 || SHRINES.some(s => Math.hypot(x - s.x, z - s.z) < 10) || BONFIRES.some(b => Math.hypot(x - b.x, z - b.z) < 6)) continue;
      const n = this.normal(x, z);
      if (n.y < 0.75 && n.y > 0.35 && r() < 0.08) {
        const s = 0.5 + r() * 0.6; this.addInstance(r() < 0.5 ? 'rock_large1' : 'rock_large2', null, x, h - 1.5 * s, z, r() * 6.28, s);
        this.addCircle(x, z, 2.6 * s, h - 3, h + 4 * s, { top: true });
      }
    }
    // lilypads on the lake shallows + pond
    for (let i = 0; i < 900; i++) {
      const x = P.lake.x + (r() - 0.5) * 160, z = P.lake.z + (r() - 0.5) * 160; const h = this.height(x, z);
      if (h < WATER - 0.4 && h > WATER - 2.2) this.addInstance('lilypad', null, x, WATER + 0.02, z, r() * 6.28, 0.6 + r() * 0.8, { shadow: false });
    }
    for (let i = 0; i < 40; i++) { const a = r() * 6.28, d = r() * 7; const x = P.pond.x + Math.cos(a) * d, z = P.pond.z + Math.sin(a) * d; if (this.height(x, z) < WATER - 0.3) this.addInstance('lilypad', null, x, WATER + 0.02, z, r() * 6.28, 0.6 + r() * 0.6, { shadow: false }); }
    // crystals around the maw rim and in the hollow
    for (let i = 0; i < 40; i++) { const a = r() * 6.28, d = P.maw.crater + 2 + r() * 8; const x = P.maw.x + Math.cos(a) * d, z = P.maw.z + Math.sin(a) * d; this.addInstance('crystal_big', null, x, this.height(x, z) - 0.3, z, r() * 6.28, 0.8 + r() * 1.2); }
  }

  // ---------- map image ----------
  buildMap() {
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), img = g.createImageData(S, S);
    const col = (hex) => { const v = parseInt(hex.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; };
    const C = { deep: col('#1d3150'), mid: col('#2a4b6e'), sh: col('#3f6d8c'), sand: col('#d0a86c'), grass: col('#628745'), grassL: col('#8ca352'), forest: col('#304f32'), rock: col('#82797f'), rockD: col('#5a5260'), ash: col('#3b3342'), field: col('#bbc26a'), dirt: col('#855b3a') };
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = -HALF + (i + 0.5) / S * HALF * 2, z = -HALF + (j + 0.5) / S * HALF * 2;
      const h = this.height(x, z), n = this.normal(x, z), zone = this.zoneAt(x, z);
      let c2;
      if (h < WATER) c2 = WATER - h > 6 ? C.deep : WATER - h > 2.2 ? C.mid : C.sh;
      else if (h < WATER + 0.7) c2 = C.sand;
      else if (n.y < 0.6) c2 = C.rockD;
      else if (pathDist(x, z) < 2.4) c2 = C.dirt;
      else if (zone === 'maw') c2 = h > 28 ? C.ash : C.rock;
      else if (zone === 'woods') c2 = C.forest;
      else if (zone === 'fields') c2 = C.field;
      else c2 = h > 14 ? C.grassL : C.grass;
      // contour shading
      const shade = Math.floor(h / 4) % 2 ? 0.92 : 1;
      const o = (j * S + i) * 4; img.data[o] = c2[0] * shade; img.data[o + 1] = c2[1] * shade; img.data[o + 2] = c2[2] * shade; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.mapCanvas = c; this.mapHalf = HALF;
  }

  update(dt, t, focus) {
    this.waterMat.uniforms.time.value = t;
    this.sun.position.set(focus.x + this.sunDir.x * 100, focus.y + this.sunDir.y * 100, focus.z + this.sunDir.z * 100);
    this.sun.target.position.copy(focus);
    this.sky.position.copy(focus);
    for (const c of this.clouds) { c.position.x += c.userData.v * dt; if (c.position.x > 480) c.position.x = -480; }
  }
}
