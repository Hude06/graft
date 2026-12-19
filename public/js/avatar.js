// The playable body + grafted parts. Parts are real creature limbs ripped by bone weight, animated by their own clips.
import * as THREE from 'three';
import { ripPart, maskBones, findBone, san } from './assets.js';
import { PARTS, SLOTS } from './parts.js';
import { charOf } from './characters.js';
import { pal } from './render.js';

const ONESHOT = new Set(['punch', 'punch2', 'hit', 'death', 'rip', 'land', 'jumpStart', 'crouch']);
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
// Stitch's measured shape: part offsets in parts.js were tuned on it, other bodies shift by the difference
const REF = { headTop: 0.252, backDepth: 0.155, hipDepth: 0.074 };

export function skinnedBox(root) {
  const box = new THREE.Box3(); root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isSkinnedMesh || !o.visible) return;
    o.skeleton.update();
    const idx = o.geometry.index ? o.geometry.index.array : null;
    const seen = new Set(); const n = idx ? idx.length : o.geometry.attributes.position.count;
    for (let i = 0; i < n; i++) {
      const v = idx ? idx[i] : i; if (seen.has(v)) continue; seen.add(v);
      o.getVertexPosition(v, _v); o.localToWorld(_v); box.expandByPoint(_v);
    }
  });
  root.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || !o.visible) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) { _v.fromBufferAttribute(pos, i); o.localToWorld(_v); box.expandByPoint(_v); }
  });
  return box;
}

export class PartInstance {
  constructor(lib, id, avatar) {
    const def = PARTS[id]; this.id = id; this.def = def; this.avatar = avatar;
    this.model = ripPart(lib, def.from, def);
    this.pivot = new THREE.Group(); this.orient = new THREE.Group();
    this.orient.rotation.set(...def.rot);
    this.pivot.add(this.orient); this.orient.add(this.model);
    // measure at unit scale, then scale to the requested size
    this.model.scale.setScalar(1); this.model.position.set(0, 0, 0);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const [state, [clip, ts]] of Object.entries(def.anims || {})) {
      const c = lib.clip(def.from, clip); if (!c) continue;
      const a = this.mixer.clipAction(c); a.timeScale = ts; this.actions[state] = a;
    }
    this.cur = null; this.play('idle', 0);
    this.mixer.update(0.01);
    this.pivot.updateMatrixWorld(true);
    const b = skinnedBox(this.model); const sz = b.getSize(new THREE.Vector3());
    this.scale = def.size / Math.max(sz.x, sz.y, sz.z, 1e-4);
    this.model.scale.multiplyScalar(this.scale);
    this.anchorBones = (def.anchor || []).map(n => findBone(this.model, n)).filter(Boolean);
    if (def.tint) this.model.traverse(o => { if (o.isMesh && def.tint[o.material.name]) { o.material = o.material.clone(); o.material.color.copy(pal(def.tint[o.material.name])); } });
    this.model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    if (!this.anchorBones.length) {
      // static mesh parts (antlers): put the kept mesh's base-centre on the pivot
      this.pivot.updateMatrixWorld(true);
      const bb = skinnedBox(this.pivot), c = bb.getCenter(new THREE.Vector3());
      this.model.position.sub(new THREE.Vector3(c.x, bb.min.y, c.z));
    }
    this.align();
    this.measureLegs();
  }
  // leg length (pivot → lowest point) so the body can stand on these legs
  measureLegs() {
    if (!this.def.legs) return;
    this.pivot.position.set(0, 0, 0); this.pivot.quaternion.identity(); this.pivot.updateMatrixWorld(true);
    const bb = skinnedBox(this.pivot); this.legLen = Math.max(0.3, -bb.min.y);
  }
  play(state, fade = 0.2) {
    const a = this.actions[state] || this.actions.move && (state === 'sprint' || state === 'climb') && this.actions.move || this.actions.idle;
    if (!a || a === this.cur) return;
    a.reset().play(); if (this.cur) a.crossFadeFrom(this.cur, fade, false);
    this.cur = a;
  }
  // translate the model so the anchor bones' centre sits at the pivot origin
  align() {
    this.pivot.updateMatrixWorld(true);
    if (!this.anchorBones.length) return;
    _v.set(0, 0, 0);
    for (const b of this.anchorBones) _v.add(b.getWorldPosition(_v2));
    _v.multiplyScalar(1 / this.anchorBones.length);
    this.orient.worldToLocal(_v);
    this.model.position.sub(_v);
  }
  update(dt) { this.mixer.update(dt); this.align(); }
  dispose() { this.pivot.removeFromParent(); this.mixer.stopAllAction(); this.model.traverse(o => { if (o.isMesh && o.geometry) o.geometry.dispose(); }); }
}

export class Avatar {
  constructor(lib, charId) {
    this.lib = lib;
    this.root = new THREE.Group();      // feet at y=0, faces +Z
    this.inner = new THREE.Group(); this.root.add(this.inner);
    this.parts = {}; this.innerY = 0; this.flashT = 0;
    this.setChar(charId);
  }
  // build (or rebuild) the body for a character; keeps grafted parts
  setChar(id) {
    const ch = charOf(id);
    if (this.body && this.char === ch.id) return;
    const keep = this.body ? this.ids() : {};
    if (this.body) { this.mixer.stopAllAction(); this.body.removeFromParent(); }
    for (const s of SLOTS) if (this.parts[s]) { this.parts[s].dispose(); delete this.parts[s]; }
    this.char = ch.id; this.def = ch; this.oneShot = null; this.cur = null;
    this.inner.position.set(0, 0, 0); this.inner.rotation.set(0, 0, 0); this.innerY = 0;
    this.body = this.lib.clone(ch.model); this.body.rotation.y = ch.facing; this.inner.add(this.body);
    this.meshes = []; this.mats = [];
    const hideM = (ch.hideMeshes || []).map(san);
    this.body.traverse(o => {
      if (!o.isMesh) return;
      for (let p = o; p; p = p.parent) if (hideM.includes(p.name)) { o.visible = false; return; }
      o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
      for (const m of [].concat(o.material)) { if (ch.colors && ch.colors[m.name]) m.color.copy(pal(ch.colors[m.name])); this.mats.push(m); }
      if (o.isSkinnedMesh) { o.geometry = o.geometry.clone(); this.meshes.push(o); }
      o.castShadow = true; o.receiveShadow = true;
    });
    this.mixer = new THREE.AnimationMixer(this.body);
    this.actions = {};
    for (const [k, n] of Object.entries(ch.clips)) {
      const c = this.lib.clip(ch.model, n); if (!c) continue;
      const a = this.mixer.clipAction(c);
      if (ONESHOT.has(k)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      this.actions[k] = a;
    }
    this.play('idle', 0); this.mixer.update(0.01);
    // normalise height
    this.body.scale.setScalar(1); this.body.position.set(0, 0, 0); this.root.updateMatrixWorld(true);
    const b0 = skinnedBox(this.body), rootInv = this.root.matrixWorld.clone().invert();
    const lo = b0.min.clone().applyMatrix4(rootInv).y, hi = b0.max.clone().applyMatrix4(rootInv).y;
    this.bodyScale = ch.height / (hi - lo); this.body.scale.setScalar(this.bodyScale);
    this.body.position.y = -lo * this.bodyScale;
    this.root.updateMatrixWorld(true);
    // sockets: rest position + rest rotation relative to the root
    this.sockets = {}; this.rest = {};
    const rq = this.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const s of SLOTS) {
      const bone = findBone(this.body, ch.sockets[s]); this.sockets[s] = bone;
      this.rest[s] = this.root.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
      this.rest[s + 'Q'] = rq.clone().multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
    }
    this.hipRest = this.rest.legs.y;
    this.headBone = this.sockets.head;
    this.measureShape();
    for (const s of SLOTS) if (keep[s]) this.setPart(s, keep[s]);
    this.applyMasks();
  }
  // how far the head top / back / rump sit from their bones (so grafts sit on the surface of any body)
  measureShape() {
    const hb = this.sockets.head, bb = this.sockets.back, pb = this.sockets.legs;
    let top = -1e9, back = 1e9, hip = 1e9;
    for (const m of this.meshes) {
      const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, bones = m.skeleton.bones;
      m.skeleton.update();
      for (let v = 0; v < si.count; v++) {
        let bi = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > bw) { bw = w; bi = si.getComponent(v, k); } }
        const bone = bones[bi]; if (bone !== hb && bone !== bb && bone !== pb) continue;
        m.getVertexPosition(v, _v); m.localToWorld(_v); this.root.worldToLocal(_v);
        if (bone === hb) top = Math.max(top, _v.y); else if (bone === bb) back = Math.min(back, _v.z); else hip = Math.min(hip, _v.z);
      }
    }
    this.shape = {
      headTop: top > -1e8 ? top - this.rest.head.y : REF.headTop,
      backDepth: back < 1e8 ? this.rest.back.z - back : REF.backDepth,
      hipDepth: hip < 1e8 ? this.rest.legs.z - hip : REF.hipDepth,
    };
  }
  setPart(slot, id) {
    if (id && !PARTS[id]) id = null;
    const old = this.parts[slot]; if (old) { old.dispose(); delete this.parts[slot]; }
    if (id) { const p = new PartInstance(this.lib, id, this); this.parts[slot] = p; this.root.add(p.pivot); }
    this.applyMasks();
  }
  applyMasks() {
    const hide = [];
    for (const s of SLOTS) {
      const p = this.parts[s]; if (!p) continue;
      if (s === 'legs') hide.push(...this.def.hides.legs);
      if (s === 'head' && p.def.replaceHead) hide.push(...this.def.hides.head);
    }
    for (const m of this.meshes) maskBones(m, hide);
    const legs = this.parts.legs; if (legs) legs.measureLegs();
    this.innerY = legs ? legs.legLen - this.hipRest : 0;
  }
  ids() { const o = {}; for (const s of SLOTS) o[s] = this.parts[s] ? this.parts[s].id : null; return o; }
  play(name, fade = 0.18) {
    const a = this.actions[name]; if (!a) return;
    if (ONESHOT.has(name) && name !== 'crouch') {
      a.reset().setEffectiveWeight(1).play(); if (this.cur && this.cur !== a) a.crossFadeFrom(this.cur, 0.08, false);
      this.oneShot = { a, name, t: a.getClip().duration / a.timeScale };
      this.cur = a; return;
    }
    if (this.cur === a && !this.oneShot) return;
    if (this.oneShot) return; // wait for the one-shot to finish
    a.reset().play(); if (this.cur) a.crossFadeFrom(this.cur, fade, false);
    this.cur = a;
  }
  base(name) { this.baseAnim = name; if (!this.oneShot) this.play(name); }
  flash() { this.flashT = 0.12; }
  update(dt, st = {}) {
    if (this.oneShot) {
      this.oneShot.t -= dt;
      if (this.oneShot.t <= 0.05) { const was = this.oneShot; this.oneShot = null; if (was.name !== 'death') { this.cur = was.a; this.play(this.baseAnim || 'idle', 0.15); } }
    }
    this.mixer.update(dt);
    this.inner.position.y += (this.innerY + (st.bob || 0) - this.inner.position.y) * Math.min(1, dt * 12);
    this.inner.rotation.x += ((st.lean || 0) - this.inner.rotation.x) * Math.min(1, dt * 8);
    this.root.updateMatrixWorld(true);
    const ps = st.partState || 'idle', sh = this.shape;
    this.root.getWorldQuaternion(_q2); const rootInv = _q2.invert().clone();
    for (const s of SLOTS) {
      const p = this.parts[s]; if (!p) continue;
      const bone = this.sockets[s];
      bone.getWorldPosition(_v); this.root.worldToLocal(_v);
      const o = p.def.offset;
      if (s === 'head' && p.def.headTop) _v.y += 0.18 + (sh.headTop - REF.headTop);
      if (s === 'back') _v.z -= sh.backDepth - REF.backDepth;
      if (s === 'tail') { _v.y -= 0.02; _v.z -= sh.hipDepth - REF.hipDepth; }
      p.pivot.position.set(_v.x + o[0], _v.y + o[1], _v.z + o[2]);
      if (s === 'legs') p.pivot.position.set(o[0], Math.max(p.legLen, 0.25) + (st.bob || 0) * 0.5, o[2]);
      // follow bone rotation delta for head/back so the graft moves with the body
      if (s === 'head' || s === 'back') {
        bone.getWorldQuaternion(_q); _q.premultiply(rootInv);
        _q2.copy(this.rest[s + 'Q']).invert(); _q.multiply(_q2);
        p.pivot.quaternion.slerp(_q, Math.min(1, dt * 20));
      } else p.pivot.quaternion.identity();
      let want = ps;
      if (s === 'legs' && (ps === 'glide' || ps === 'swim')) want = 'air';
      if (s === 'head' && st.ability) want = 'ability';
      if (s === 'tail' && st.ability && p.actions.ability) want = 'ability';
      if (s === 'tail' && ps === 'swim') want = 'swim';
      p.play(p.actions[want] ? want : (want === 'sprint' || want === 'climb' || want === 'charge' ? 'move' : 'idle'));
      p.update(dt);
    }
    // emissive: white hit-flash, grey while turned to stone
    if (this.flashT > 0) this.flashT -= dt;
    const e = this.flashT > 0 ? 0.9 : st.stone ? 0.22 : 0;
    if (e !== this.lastE) { this.lastE = e; for (const m of this.mats) if (m.emissive) m.emissive.setRGB(e, e * 0.96, e * 1.04); }
  }
  dispose() { for (const s of SLOTS) if (this.parts[s]) this.parts[s].dispose(); this.root.removeFromParent(); this.mixer.stopAllAction(); }
}
