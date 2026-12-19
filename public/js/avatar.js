// The stitched body + grafted parts. Parts are real creature limbs ripped by bone weight, animated by their own clips.
import * as THREE from 'three';
import { ripPart, maskBones, findBone, toonOf } from './assets.js';
import { PARTS, SLOTS, SLOT_SOCKET, SLOT_HIDES } from './parts.js';
import { pal } from './render.js';

const BODY_CLIPS = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', run: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', jumpStart: 'Jump_Start', air: 'Jump_Loop',
  land: 'Jump_Land', punch: 'Punch_Jab', punch2: 'Punch_Cross', hit: 'Hit_Chest', death: 'Death01', swim: 'Swim_Fwd_Loop',
  swimIdle: 'Swim_Idle_Loop', rip: 'PickUp_Table', crouch: 'Crouch_Idle_Loop', spell: 'Spell_Simple_Shoot', dance: 'Dance_Loop',
  roll: 'Roll', interact: 'Interact', climb: 'Crouch_Fwd_Loop', glide: 'Jump_Loop',
};
const ONESHOT = new Set(['punch', 'punch2', 'hit', 'death', 'rip', 'spell', 'roll', 'land', 'jumpStart', 'interact']);
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

// Skin colours for the stitched body (patchwork). Joints material = thread.
export const SKINS = [
  { name: 'Pale', main: '#d6cdb3', thread: '#3b3342' },
  { name: 'Grave', main: '#82797f', thread: '#120e16' },
  { name: 'Flesh', main: '#e0a98e', thread: '#4f1a26' },
  { name: 'Moss', main: '#8ca352', thread: '#21382a' },
  { name: 'Bruise', main: '#86557f', thread: '#120e16' },
  { name: 'Clay', main: '#ad7e4f', thread: '#2a1c19' },
];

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
  constructor(lib, skin = 0) {
    this.lib = lib;
    this.root = new THREE.Group();      // feet at y=0, faces +Z
    this.inner = new THREE.Group(); this.root.add(this.inner);
    this.body = lib.clone('body'); this.body.rotation.y = Math.PI; this.inner.add(this.body); // model faces -Z; we use +Z
    this.meshes = [];
    this.body.traverse(o => { if (o.isSkinnedMesh) { o.geometry = o.geometry.clone(); o.material = o.material.clone(); this.meshes.push(o); } });
    this.setSkin(skin);
    this.mixer = new THREE.AnimationMixer(this.body);
    this.actions = {};
    for (const [k, n] of Object.entries(BODY_CLIPS)) {
      const c = lib.clip('body', n); if (!c) continue;
      const a = this.mixer.clipAction(c);
      if (ONESHOT.has(k)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      this.actions[k] = a;
    }
    this.cur = null; this.oneShot = null;
    this.play('idle', 0); this.mixer.update(0.01);
    // normalise to 1.75m
    const b = skinnedBox(this.body); const h = b.max.y - b.min.y;
    this.bodyScale = 1.75 / h; this.body.scale.multiplyScalar(this.bodyScale);
    this.body.position.y = -b.min.y * this.bodyScale;
    this.root.updateMatrixWorld(true);
    this.sockets = {}; this.rest = {};
    for (const s of SLOTS) {
      const bone = findBone(this.body, SLOT_SOCKET[s]); this.sockets[s] = bone;
      this.rest[s] = this.root.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
      this.rest[s + 'Q'] = bone.getWorldQuaternion(new THREE.Quaternion());
    }
    this.hipRest = this.rest.legs.y;
    this.headBone = this.sockets.head;
    this.parts = {}; this.innerY = 0; this.lean = 0;
    this.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.flashT = 0;
  }
  setSkin(i) {
    const s = SKINS[i % SKINS.length]; this.skin = i;
    for (const m of this.meshes) {
      const main = /Joint/i.test(m.material.name) ? s.thread : s.main;
      m.material.color.copy(pal(main)); m.userData.baseColor = m.material.color.clone();
    }
  }
  setPart(slot, id) {
    const old = this.parts[slot]; if (old) { old.dispose(); delete this.parts[slot]; }
    if (id) {
      const p = new PartInstance(this.lib, id, this); this.parts[slot] = p; this.root.add(p.pivot);
    }
    const hide = [];
    for (const s of SLOTS) {
      const p = this.parts[s]; if (!p) continue;
      if (s === 'legs') hide.push(...SLOT_HIDES.legs);
      if (s === 'head' && p.def.replaceHead) hide.push(...SLOT_HIDES.head);
    }
    for (const m of this.meshes) maskBones(m, hide);
    const legs = this.parts.legs; if (legs) legs.measureLegs();
    this.innerY = legs ? legs.legLen - this.hipRest : 0;
  }
  ids() { const o = {}; for (const s of SLOTS) o[s] = this.parts[s] ? this.parts[s].id : null; return o; }
  play(name, fade = 0.18) {
    const a = this.actions[name]; if (!a) return;
    if (ONESHOT.has(name)) {
      a.reset().setEffectiveWeight(1).play(); if (this.cur) a.crossFadeFrom(this.cur, 0.08, false);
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
    // part states
    const ps = st.partState || 'idle';
    for (const s of SLOTS) {
      const p = this.parts[s]; if (!p) continue;
      const bone = this.sockets[s];
      bone.getWorldPosition(_v); this.root.worldToLocal(_v);
      const o = p.def.offset;
      if (s === 'head' && p.def.headTop) { _v.y += 0.18; }
      if (s === 'tail') { _v.y -= 0.02; }
      p.pivot.position.set(_v.x + o[0], _v.y + o[1], _v.z + o[2]);
      if (s === 'legs') p.pivot.position.set(o[0], Math.max(p.legLen, 0.25) + (st.bob || 0) * 0.5, o[2]);
      // follow bone rotation delta for head/back so the graft moves with the body
      if (s === 'head' || s === 'back') {
        bone.getWorldQuaternion(_q); this.root.getWorldQuaternion(_q2); _q.premultiply(_q2.invert());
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
    if (this.flashT > 0) {
      this.flashT -= dt;
      const on = this.flashT > 0;
      for (const m of this.meshes) m.material.emissive.setRGB(on ? 0.9 : 0, on ? 0.9 : 0, on ? 0.9 : 0);
    }
  }
  dispose() { for (const s of SLOTS) if (this.parts[s]) this.parts[s].dispose(); this.root.removeFromParent(); this.mixer.stopAllAction(); }
}
