// Model loading, palette/toon material conversion, cloning, and the limb ripper.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { snapColor } from './render.js';

export const MODELS = [
  ...['knight', 'barbarian', 'mage', 'rogue'].map(n => 'chefs/' + n), 'frog', 'bat', 'spider', 'stag', 'wolf', 'fish', 'wasp', 'slime', 'dragon', 'goleling',
  'trees', 'pines', 'deadtrees', 'rocks', 'rock_large1', 'rock_large2', 'grass', 'grass_tall', 'grass_wispy',
  'flowers', 'flower_group', 'bush', 'bushes', 'ruins', 'crystal_big', 'crystal', 'log', 'bonfire', 'lilypad', 'fern',
  ...['stove', 'pan', 'stewpot', 'counter', 'fridge', 'crate_steak', 'crate_ham', 'rtable', 'plate', 'menu', 'cboard', 'sink', 'plate_dirty'].map(n => 'kitchen/' + n),
  ...['berrybush', 'bowl', 'burger', 'carrot', 'carrot_cut', 'crate_carrot', 'crate_lettuce', 'crate_onion', 'crate_potato', 'crate_tomato', 'cubes', 'ham_raw', 'knife',
    'lettuce', 'lettuce_cut', 'mushroom', 'onion', 'potato', 'potato_cut', 'rings', 'steak_raw', 'stewbowl', 'tomato', 'tomato_cut', 'vegburger'].map(n => 'food/' + n),
];

const tone = (() => {
  const d = new Uint8Array([70, 150, 255]);
  const t = new THREE.DataTexture(d, 3, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
})();
export const TONE = tone;

const matCache = new Map();
export function toonOf(m, opts = {}) {
  const key = m.uuid + (opts.tint || '');
  if (matCache.has(key)) return matCache.get(key);
  const hasMap = !!m.map;
  const t = new THREE.MeshToonMaterial({
    name: m.name, gradientMap: tone,
    color: hasMap ? new THREE.Color(1, 1, 1) : snapColor(opts.tint ? new THREE.Color(opts.tint) : m.color),
    map: m.map || null,
    side: m.side,
    alphaTest: hasMap || m.alphaTest > 0 || m.transparent ? 0.45 : 0,
    transparent: false,
  });
  if (t.map) { t.map.minFilter = THREE.NearestFilter; t.map.magFilter = THREE.NearestFilter; t.map.generateMipmaps = false; t.map.needsUpdate = true; }
  if (m.emissive && m.emissive.getHex() !== 0) t.emissive = snapColor(m.emissive);
  matCache.set(key, t);
  return t;
}

export class AssetLib {
  constructor() { this.models = {}; this.loader = new GLTFLoader(); }
  async load(names, onProgress) {
    let done = 0;
    await Promise.all(names.map(n => new Promise((res, rej) => {
      this.loader.load(`assets/${n}.glb`, g => {
        g.scene.traverse(o => {
          if (o.isMesh) {
            o.material = Array.isArray(o.material) ? o.material.map(m => toonOf(m)) : toonOf(o.material);
            o.castShadow = true; o.receiveShadow = true;
            if (o.isSkinnedMesh) o.frustumCulled = false;
          }
        });
        g.scene.updateMatrixWorld(true);
        this.models[n] = g; done++; onProgress && onProgress(done / names.length, n); res();
      }, undefined, e => rej(new Error('Failed to load ' + n + ': ' + (e.message || e))));
    })));
  }
  get(n) { return this.models[n]; }
  clone(n) { return SkeletonUtils.clone(this.models[n].scene); }
  clips(n) { return this.models[n].animations; }
  clip(n, name) {
    const a = this.models[n].animations;
    return a.find(c => c.name === name) || a.find(c => c.name.endsWith('|' + name)) || a.find(c => c.name.toLowerCase().includes(name.toLowerCase()));
  }
  // A static prop: every mesh under node `meshName` (or whole scene) baked to root space → [{geometry, material}]
  prop(n, meshName) {
    const g = this.models[n]; let node = g.scene;
    if (meshName) { node = null; meshName = san(meshName); g.scene.traverse(o => { if (!node && o.name === meshName) node = o; }); if (!node) throw new Error(`no mesh ${meshName} in ${n}`); }
    const parts = []; const inv = new THREE.Matrix4();
    // bake relative to the node's parent (keeps the node's own rotation/scale), then drop its translation
    node.updateWorldMatrix(true, true);
    if (node.parent) inv.copy(node.parent.matrixWorld).invert();
    const t = node === g.scene ? new THREE.Vector3() : node.position.clone();
    node.traverse(o => {
      if (!o.isMesh) return;
      const geo = o.geometry.clone();
      const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      m.premultiply(new THREE.Matrix4().makeTranslation(-t.x, -t.y, -t.z));
      geo.applyMatrix4(m);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.length > 1 && geo.groups.length) {
        geo.groups.forEach(gr => {
          const sub = geo.clone(); sub.clearGroups(); const idx = geo.index.array.slice(gr.start, gr.start + gr.count);
          sub.setIndex(new THREE.BufferAttribute(idx, 1)); parts.push({ geometry: sub, material: mats[gr.materialIndex] });
        });
      } else parts.push({ geometry: geo, material: mats[0] });
    });
    const box = new THREE.Box3(); parts.forEach(p => { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox); });
    return { parts, box };
  }
}

// three.js sanitizes node names (drops . : / [ ]), so compare sanitized forms
export const san = (n) => String(n).replace(/\s/g, '_').replace(/[\[\]\.:\/]/g, '');

// ---------- limb ripper ----------
// Clone a creature, keep only triangles skinned (mostly) to the given bone subtrees, plus whole named meshes.
export function ripPart(lib, model, { bones = [], meshes = [], exclude = [] }) {
  const root = lib.clone(model);
  bones = bones.map(san); meshes = meshes.map(san); exclude = exclude.map(san);
  const keep = new Set(), drop = new Set();
  root.traverse(o => { if (o.isBone && bones.includes(o.name)) o.traverse(c => { if (c.isBone) keep.add(c); }); });
  root.traverse(o => { if (o.isBone && exclude.includes(o.name)) o.traverse(c => { if (c.isBone) drop.add(c); }); });
  for (const b of drop) keep.delete(b);
  const hide = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    let named = false; for (let p = o; p; p = p.parent) if (meshes.includes(p.name)) named = true;
    if (named) return;
    if (!o.isSkinnedMesh) { hide.push(o); return; }
    const geo = o.geometry.clone(); o.geometry = geo;
    const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, bonesArr = o.skeleton.bones;
    const n = geo.attributes.position.count, w = new Float32Array(n);
    for (let v = 0; v < n; v++) {
      let s = 0;
      for (let k = 0; k < 4; k++) { const wt = sw.getComponent(v, k); if (wt > 0 && keep.has(bonesArr[si.getComponent(v, k)])) s += wt; }
      w[v] = s;
    }
    const src = geo.index ? geo.index.array : [...Array(n).keys()];
    const out = [];
    const groups = geo.groups.length ? geo.groups : [{ start: 0, count: src.length, materialIndex: 0 }];
    const newGroups = [];
    for (const g of groups) {
      const start = out.length;
      for (let i = g.start; i < g.start + g.count; i += 3) {
        const a = src[i], b = src[i + 1], c = src[i + 2];
        if ((w[a] + w[b] + w[c]) / 3 > 0.5) out.push(a, b, c);
      }
      newGroups.push({ start, count: out.length - start, materialIndex: g.materialIndex });
    }
    if (!out.length) { hide.push(o); return; }
    geo.setIndex(out); geo.clearGroups();
    if (groups.length > 1 || geo.groups.length) newGroups.forEach(g => g.count && geo.addGroup(g.start, g.count, g.materialIndex));
  });
  hide.forEach(o => { o.visible = false; });
  return root;
}

// Hide triangles of a skinned mesh weighted to bone subtrees (used to remove the body's own legs/head when grafting).
export function maskBones(mesh, boneSubtreeNames) {
  if (!mesh.userData.fullIndex) mesh.userData.fullIndex = mesh.geometry.index.array.slice();
  const full = mesh.userData.fullIndex, geo = mesh.geometry;
  if (!boneSubtreeNames.length) { geo.setIndex(new THREE.BufferAttribute(full.slice(), 1)); return; }
  const drop = new Set();
  const names = boneSubtreeNames.map(san);
  mesh.skeleton.bones.forEach(b => { if (names.includes(b.name)) b.traverse(c => c.isBone && drop.add(c)); });
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, bones = mesh.skeleton.bones;
  const n = geo.attributes.position.count, w = new Float32Array(n);
  for (let v = 0; v < n; v++) { let s = 0; for (let k = 0; k < 4; k++) { const wt = sw.getComponent(v, k); if (wt > 0 && drop.has(bones[si.getComponent(v, k)])) s += wt; } w[v] = s; }
  const out = [];
  for (let i = 0; i < full.length; i += 3) { const a = full[i], b = full[i + 1], c = full[i + 2]; if ((w[a] + w[b] + w[c]) / 3 <= 0.5) out.push(a, b, c); }
  geo.setIndex(out);
}

export function findBone(root, name) { let r = null; name = san(name); root.traverse(o => { if (!r && o.isBone && o.name === name) r = o; }); return r; }
export function findNode(root, name) { let r = null; name = san(name); root.traverse(o => { if (!r && o.name === name) r = o; }); return r; }
