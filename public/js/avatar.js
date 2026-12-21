// The playable body + grafted parts. Parts are real creature limbs ripped by bone weight, animated by their own clips.
import * as THREE from 'three';
import { ripPart, maskBones, findBone, san, TONE } from './assets.js';
import { PARTS, SLOTS } from './parts.js';
import { charOf } from './characters.js';
import { pal } from './render.js';

const ONESHOT = new Set(['punch', 'punch2', 'hit', 'death', 'rip', 'land', 'jumpStart', 'crouch', 'interact', 'throw']);
const UPPER = ['punch', 'punch2', 'throw'];   // these also get an upper-body-only copy so you can punch on the run
export const ROLL_T = 0.55;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _rq = new THREE.Quaternion(), _rp = new THREE.Vector3(), _X = new THREE.Vector3(1, 0, 0);
const _m4 = new THREE.Matrix4(), _t = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _aq = new THREE.Quaternion(), _bq = new THREE.Quaternion(), _I = new THREE.Quaternion();
// rotate a bone (in world space) so the direction bone→child points along dir, blended by w
function aimBone(bone, child, dir, w) {
  bone.getWorldPosition(_a); child.getWorldPosition(_b); _b.sub(_a).normalize();
  _aq.setFromUnitVectors(_b, dir); if (w < 1) _aq.slerpQuaternions(_I, _aq, w);
  bone.getWorldQuaternion(_bq); _bq.premultiply(_aq);
  bone.parent.getWorldQuaternion(_aq).invert(); bone.quaternion.copy(_aq.multiply(_bq));
  bone.updateMatrixWorld(true);
}
const upperClips = new Map(); // full clip uuid -> upper-body clip (shared by every avatar of that body)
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
  constructor(lib, charId, opts = {}) {
    this.lib = lib; this.opts = opts; this.outfit = [];
    this.root = new THREE.Group();      // feet at y=0, faces +Z
    this.inner = new THREE.Group(); this.root.add(this.inner);
    this.parts = {}; this.innerY = 0; this.iy = 0; this.flashT = 0; this.rollT = 0; this.overlay = null;
    this.setChar(charId);
  }
  // build (or rebuild) the body for a character; keeps grafted parts
  setChar(id) {
    const ch = charOf(id);
    if (this.body && this.char === ch.id) return;
    const keep = this.body ? this.ids() : {};
    if (this.body) { this.mixer.stopAllAction(); this.body.removeFromParent(); }
    for (const s of SLOTS) if (this.parts[s]) { this.parts[s].dispose(); delete this.parts[s]; }
    this.char = ch.id; this.def = ch; this.oneShot = null; this.cur = null; this.overlay = null; this.rollT = 0;
    this.inner.position.set(0, 0, 0); this.inner.rotation.set(0, 0, 0); this.innerY = 0; this.iy = 0;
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
      if (ch.rates && ch.rates[k]) a.timeScale = ch.rates[k];
      this.actions[k] = a;
    }
    // arms for the carry pose: [upper, lower, hand] per side
    this.arms = (ch.arms || []).map(chain => chain.map(n => findBone(this.body, n))).filter(c => c.every(Boolean));
    this.carryW = 0;
    // upper-body punches: keep only tracks for bones above the hips (the back socket's parent and everything under it)
    this.upper = {};
    const ub = findBone(this.body, ch.sockets.back), names = new Set();
    if (ub && ub.parent && ub.parent.isBone) ub.parent.traverse(o => names.add(o.name));
    for (const k of UPPER) {
      const full = this.actions[k]; if (!full || !names.size) continue;
      const fc = full.getClip(); let uc = upperClips.get(fc.uuid);
      if (!uc) { uc = new THREE.AnimationClip(fc.name + '_upper', fc.duration, fc.tracks.filter(t => names.has(t.name.slice(0, t.name.lastIndexOf('.'))))); upperClips.set(fc.uuid, uc); }
      const a = this.mixer.clipAction(uc); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; this.upper[k] = a;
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
    this.dress();
    for (const s of SLOTS) if (keep[s]) this.setPart(s, keep[s]);
    this.applyMasks();
  }
  // how far the head top / back / rump sit from their bones (so grafts sit on the surface of any body)
  measureShape() {
    const hb = this.sockets.head, bb = this.sockets.back, pb = this.sockets.legs;
    let top = -1e9, back = 1e9, hip = 1e9, headW = 0, hipW = 0, chestF = -1e9, hipF = -1e9;
    for (const m of this.meshes) {
      const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, bones = m.skeleton.bones;
      m.skeleton.update();
      for (let v = 0; v < si.count; v++) {
        let bi = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > bw) { bw = w; bi = si.getComponent(v, k); } }
        const bone = bones[bi]; if (bone !== hb && bone !== bb && bone !== pb) continue;
        m.getVertexPosition(v, _v); m.localToWorld(_v); this.root.worldToLocal(_v);
        if (bone === hb) { top = Math.max(top, _v.y); headW = Math.max(headW, Math.abs(_v.x)); }
        else if (bone === bb) { back = Math.min(back, _v.z); chestF = Math.max(chestF, _v.z); }
        else { hip = Math.min(hip, _v.z); hipF = Math.max(hipF, _v.z); hipW = Math.max(hipW, Math.abs(_v.x)); }
      }
    }
    this.shape = {
      headTop: top > -1e8 ? top - this.rest.head.y : REF.headTop,
      backDepth: back < 1e8 ? this.rest.back.z - back : REF.backDepth,
      hipDepth: hip < 1e8 ? this.rest.legs.z - hip : REF.hipDepth,
      headW: headW || 0.2, hipW: hipW || 0.15, chestF: chestF > -1e8 ? chestF : 0.12, hipF: hipF > -1e8 ? hipF : 0.1, top,
    };
  }
  // chef whites: a puffy hat on the head bone and an apron on chest + hips, fitted to the measured body
  dress() {
    for (const o of this.outfit) o.removeFromParent();
    this.outfit = []; this.hat = null; this.hats = {};
    const ch = this.def; if (!ch.apron || this.opts.chef === false) return;
    const sh = this.shape, H = ch.height, rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
    const mat = (c) => new THREE.MeshToonMaterial({ color: pal(c), gradientMap: TONE });
    const white = mat('#f1ead2'), cloth = mat(ch.apron);
    this.mats.push(white, cloth);
    const put = (obj, bone, x, y, z) => {
      bone.updateWorldMatrix(true, false);
      obj.scale.setScalar(1 / bone.getWorldScale(_v2).x);
      obj.position.copy(bone.worldToLocal(this.root.localToWorld(_v.set(x, y, z))));
      obj.quaternion.copy(bone.getWorldQuaternion(_q).invert().multiply(rootQ));
      obj.traverse(o => { if (o.isMesh) o.castShadow = true; });
      bone.add(obj); this.outfit.push(obj);
    };
    const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; };
    // hat: band + a ring of puffs + a big crown puff
    const r = sh.headW * 0.62, hat = new THREE.Group();
    hat.add(mesh(new THREE.CylinderGeometry(r, r * 0.94, r * 0.55, 16), white, 0, r * 0.27, 0));
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; hat.add(mesh(new THREE.SphereGeometry(r * 0.48, 10, 8), white, Math.cos(a) * r * 0.62, r * 0.82, Math.sin(a) * r * 0.62)); }
    const crown = mesh(new THREE.SphereGeometry(r * 0.82, 14, 10), white, 0, r * 1.05, 0); crown.scale.y = 0.8; hat.add(crown);
    put(hat, this.sockets.head, this.rest.head.x, sh.top - r * 0.25, this.rest.head.z - r * 0.08); this.hats.chef = hat;
    // hunting hat: wide-brimmed bush hat with a band and a red feather (worn out in the wild)
    const tan = mat('#8a6a42'), brown = mat('#61412d'), band = mat('#3b3342'), red = mat('#b34a37'), hunt = new THREE.Group();
    hunt.add(mesh(new THREE.CylinderGeometry(r * 1.8, r * 1.8, r * 0.09, 18), brown, 0, 0, 0));
    hunt.add(mesh(new THREE.CylinderGeometry(r * 0.88, r * 1.02, r * 0.78, 14), tan, 0, r * 0.42, 0));
    hunt.add(mesh(new THREE.CylinderGeometry(r * 1.04, r * 1.04, r * 0.2, 14), band, 0, r * 0.14, 0));
    const fe = mesh(new THREE.ConeGeometry(r * 0.13, r * 0.95, 5), red, r * 0.85, r * 0.55, -r * 0.35); fe.rotation.set(0.3, 0, -0.55); hunt.add(fe);
    hunt.rotation.x = -0.12;
    put(hunt, this.sockets.head, this.rest.head.x, sh.top - r * 0.5, this.rest.head.z - r * 0.05); this.hats.hunt = hunt;
    this.hatKind = this.hatKind || 'chef'; this.showHat();
    // apron: bib on the chest, skirt on the hips, a white tie at the waist
    const hy = this.rest.legs.y, cy = this.rest.back.y, w = sh.hipW * 1.55, d = 0.025;
    const bibH = Math.max(0.08, cy - hy) * 0.9;
    put(mesh(new THREE.BoxGeometry(w * 0.66, bibH, d), cloth), this.sockets.back, 0, hy + bibH * 0.5 + 0.02, sh.chestF + d * 0.3);
    const skirtH = H * 0.2, skirt = new THREE.Group();
    skirt.add(mesh(new THREE.BoxGeometry(w, skirtH, d), cloth, 0, -skirtH * 0.5, 0));
    skirt.add(mesh(new THREE.BoxGeometry(w * 1.06, H * 0.03, d * 1.6), white, 0, -H * 0.005, 0));
    skirt.add(mesh(new THREE.BoxGeometry(w * 0.4, skirtH * 0.28, d * 1.3), white, 0, -skirtH * 0.55, d * 0.2)); // pocket
    put(skirt, this.sockets.legs, 0, hy + H * 0.04, sh.hipF + d * 0.3);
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
    this.showHat();
    const legs = this.parts.legs; if (legs) legs.measureLegs();
    this.innerY = legs ? legs.legLen - this.hipRest : 0;
  }
  setHat(kind) { if (kind !== this.hatKind) { this.hatKind = kind; this.showHat(); } }
  showHat() { if (!this.hats) return; for (const [k, h] of Object.entries(this.hats)) h.visible = k === this.hatKind && !this.parts.head; }
  // arms out in front, as if carrying a plate (applied on top of whatever the legs are doing)
  poseCarry(w) {
    this.root.updateMatrixWorld(true);
    const rq = this.root.getWorldQuaternion(_q2), rinv = rq.clone().invert();
    for (const [ua, la, hand] of this.arms) {
      ua.getWorldPosition(_v); _v.applyMatrix4(_m4.copy(this.root.matrixWorld).invert());
      const side = Math.sign(_v.x) || 1;
      aimBone(ua, la, _t.set(-side * 0.32, -0.5, 1).normalize().applyQuaternion(rq), w);
      aimBone(la, hand, _t.set(-side * 0.75, 0.05, 1).normalize().applyQuaternion(rq), w);
    }
  }
  ids() { const o = {}; for (const s of SLOTS) o[s] = this.parts[s] ? this.parts[s].id : null; return o; }
  // name of whatever one-off move is showing (sent to friends so they see it too)
  shotName() { return this.rollT > 0 ? 'roll' : this.overlay ? this.overlay.name : this.oneShot ? this.oneShot.name : null; }
  stopOverlay() { if (this.overlay) { this.overlay.a.stop(); this.overlay = null; } }
  // punch with the arms only; the legs keep doing whatever the base animation is
  startOverlay(name, time = 0) {
    this.stopOverlay();
    const a = this.upper[name]; a.reset().setEffectiveWeight(0).play(); a.time = time;
    this.overlay = { a, name, t: (a.getClip().duration - time) / a.timeScale, el: time };
  }
  play(name, fade = 0.18) {
    if (name === 'roll') {
      this.stopOverlay(); this.oneShot = null; this.rollT = ROLL_T;
      const c = this.actions.crouch; // tucked crouch pose, flipped by update()
      if (c) { c.reset().play(); c.time = c.getClip().duration * 0.22; if (this.cur && this.cur !== c) c.crossFadeFrom(this.cur, 0.05, false); this.cur = c; }
      return;
    }
    const a = Object.hasOwn(this.actions, name) ? this.actions[name] : null; if (!a) return;
    const busy = this.oneShot && !['land', 'jumpStart'].includes(this.oneShot.name);
    if (Object.hasOwn(this.upper, name) && this.baseAnim && this.baseAnim !== 'idle' && !busy) return this.startOverlay(name);
    if (name === 'death') this.rollT = 0;
    else if (this.rollT > 0) return;
    if (ONESHOT.has(name) && name !== 'crouch') {
      this.stopOverlay();
      a.reset().setEffectiveWeight(1).play(); if (this.cur && this.cur !== a) a.crossFadeFrom(this.cur, 0.08, false);
      this.oneShot = { a, name, t: a.getClip().duration / a.timeScale };
      this.cur = a; return;
    }
    if (this.cur === a && !this.oneShot) return;
    if (this.oneShot) return; // wait for the one-shot to finish
    a.reset().play(); if (this.cur) a.crossFadeFrom(this.cur, fade, false);
    this.cur = a;
  }
  base(name) {
    if (typeof name !== 'string') name = 'idle';
    this.baseAnim = name;
    if (this.rollT > 0) return;
    // started a punch standing still, then began moving: hand the punch to the arms so the legs can run
    const os = this.oneShot;
    if (os && this.upper[os.name] && name !== 'idle') { this.oneShot = null; this.startOverlay(os.name, os.a.time); }
    if (!this.oneShot) this.play(name);
  }
  // back on your feet after dying: drop every clip (the death pose is clamped at full weight and
  // would blend with idle into a bent half-corpse) and start clean from idle
  revive() {
    this.mixer.stopAllAction(); this.overlay = null; this.oneShot = null; this.rollT = 0; this.carryW = 0;
    this.inner.rotation.set(0, 0, 0);
    const a = this.actions.idle; this.baseAnim = 'idle'; this.cur = a || null;
    if (a) a.reset().setEffectiveWeight(1).play();
    this.mixer.update(0);
  }
  flash() { this.flashT = 0.12; }
  update(dt, st = {}) {
    if (this.oneShot) {
      this.oneShot.t -= dt;
      if (this.oneShot.t <= 0.05) { const was = this.oneShot; this.oneShot = null; if (was.name !== 'death') { this.cur = was.a; this.play(this.baseAnim || 'idle', 0.15); } }
    }
    if (this.overlay) {
      const o = this.overlay; o.t -= dt; o.el += dt;
      // fade in fast, out at the end; weight >> 1 so the arms fully override the base clip
      const w = Math.min(1, o.el / 0.06) * Math.min(1, Math.max(0, o.t) / 0.15);
      o.a.setEffectiveWeight(w * 12);
      if (o.t <= 0) this.stopOverlay();
    }
    this.mixer.update(dt);
    this.carryW += ((this.carry && !this.rollT ? 1 : 0) - this.carryW) * Math.min(1, dt * 10);
    if (this.carryW > 0.01 && this.arms && this.arms.length) this.poseCarry(this.carryW);
    this.iy += (this.innerY + (st.bob || 0) - this.iy) * Math.min(1, dt * 12);
    // forward roll: spin the whole body (and grafts) around a point at hip height
    let ra = 0;
    if (this.rollT > 0) {
      this.rollT -= dt; const k = Math.min(1, 1 - this.rollT / ROLL_T);
      ra = k * k * (3 - 2 * k) * Math.PI * 2;
      if (this.rollT <= 0) { this.rollT = 0; ra = 0; this.cur = this.actions.crouch || this.cur; const b = this.baseAnim || 'idle'; this.baseAnim = null; this.base(b); }
    }
    this.rolling = ra !== 0;
    if (this.rolling) {
      _rq.setFromAxisAngle(_X, ra); _rp.set(0, this.iy + this.def.height * 0.3, 0);
      this.inner.rotation.set(ra, 0, 0);
      this.inner.position.set(0, this.iy, 0).sub(_rp).applyQuaternion(_rq).add(_rp);
    } else {
      if (this.inner.rotation.x > Math.PI) this.inner.rotation.x -= Math.PI * 2;
      this.inner.rotation.x += ((st.lean || 0) - this.inner.rotation.x) * Math.min(1, dt * 8);
      this.inner.position.set(0, this.iy, 0);
    }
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
        p.pivot.quaternion.slerp(_q, this.rolling ? 1 : Math.min(1, dt * 20));
      } else if (this.rolling) {
        p.pivot.quaternion.copy(_rq);
        if (s === 'legs') p.pivot.position.sub(_rp).applyQuaternion(_rq).add(_rp);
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
