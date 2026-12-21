// GRAFT core: world + you + monsters + combat + butchering/eating + the Gut Hut + progression + co-op sync.
import * as THREE from 'three';
import { World, WATER, P, BONFIRES, SHRINES, HUT } from './world.js';
import { Avatar, skinnedBox } from './avatar.js';
import { Player, PR, PH } from './player.js';
import { Creature, CREATURES, populate, lerpAngle } from './creatures.js';
import { PARTS, SLOTS, partLabel } from './parts.js';
import { FX } from './fx.js';
import { pal } from './render.js';
import { clamp } from './noise.js';
import { Restaurant } from './restaurant.js';
import { ITEMS, RECIPES, UPGRADES, bagCap, bagCount, upLv, upBlock, isVeg, itemName, dishName } from './food.js';
import { Forage } from './forage.js';
import { charOf } from './characters.js';
import { esc, num, int, own, vec3, cleanName } from './safe.js';
// world + kitchen updates only the room host may send (the server enforces this too)
const HOST_ONLY = new Set(['cs', 'cdie', 'crev', 'world', 'boss', 'fb', 'bslam', 'rs', 'rev', 'hurt']);

export const xpNeed = (lvl) => Math.round(40 + lvl * lvl * 22);
export const baseDamage = (lvl) => 10 + (lvl - 1) * 2.5;
export const maxHpFor = (lvl) => 100 + (lvl - 1) * 12;
const r2 = (v) => Math.round(v * 100) / 100;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

export function newSave(name = 'Patch', char = 'knight') {
  return migrateSave({ v: 3, name, char, level: 1, xp: 0, parts: {}, equipped: { head: null, back: null, legs: null, tail: null }, hearts: [], bonfires: ['hub'], lastBonfire: 'hub', chests: [], boss: false, stats: { kills: 0, rips: 0, deaths: 0, served: 0, eaten: 0 }, seen: {} });
}
// older saves predate the Gut Hut: give them an empty sack, fridge and purse
export function migrateSave(s) {
  s.bag = s.bag || {}; s.stock = s.stock || {}; s.coins = s.coins || 0; s.up = s.up || {}; s.day = s.day || 1;
  s.stats = { kills: 0, rips: 0, deaths: 0, served: 0, eaten: 0, ...(s.stats || {}) }; s.seen = s.seen || {}; s.v = 3;
  s.known = Array.isArray(s.known) ? s.known.filter(k => RECIPES[k] && RECIPES[k].secret) : []; s.regs = s.regs && typeof s.regs === 'object' ? s.regs : {};
  s.bounties = Array.isArray(s.bounties) ? s.bounties.filter(b => b && RECIPES[b.d]).slice(0, 3) : []; s.buzz = s.buzz || 0;
  // the old hut fit 6 tables; it now takes the bigger deck to have more than 4, so old saves get it free
  if ((s.up.tables || 0) > 2 && !s.up.hut) s.up.hut = 1;
  return s;
}

export class Game {
  constructor({ renderer, lib, ui, sound, settings }) {
    this.pr = renderer; this.lib = lib; this.ui = ui; this.sound = sound; this.settings = settings;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(settings.fov || 60, innerWidth / innerHeight, 0.3, 900);
    this.world = new World(lib, this.scene);
    this.scales = {};
    this.mode = 'menu'; this.time = 0;
    this.keys = {}; this.pressed = new Set(); this.mouse = { l: false, r: false, lp: false, rp: false };
    this.camYaw = Math.PI; this.camPitch = 0.32; this.camDist = 6.2;
    this.remotes = new Map(); this.creatures = new Map(); this.projectiles = []; this.cleavers = []; this.cleaverCd = 0;
    this.net = null; this.isHost = true; this.myId = 'me'; this.sendT = 0; this.csT = 0;
    this.hitstop = 0; this.shakeT = 0; this.shakeAmt = 0;
  }
  build(onStep) {
    this.world.build(onStep);
    this.fx = new FX(this.scene);
    for (const c of populate(this)) this.creatures.set(c.id, c);
    this.buildInteractables();
    this.hut = new Restaurant(this); this.hut.build();
    this.forage = new Forage(this); this.forage.build();
    // the tongue
    this.tongueMesh = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 1), new THREE.MeshToonMaterial({ color: pal('#e0a98e') }));
    this.tongueMesh.visible = false; this.scene.add(this.tongueMesh);
  }
  creatureScale(type) {
    if (this.scales[type]) return this.scales[type];
    const def = CREATURES[type], m = this.lib.clone(def.model);
    const mixer = new THREE.AnimationMixer(m); const c = this.lib.clip(def.model, def.clips.idle); if (c) { mixer.clipAction(c).play(); mixer.update(0.01); }
    const b = skinnedBox(m), s = b.getSize(new THREE.Vector3());
    return (this.scales[type] = def.size / Math.max(s.x, s.y, s.z));
  }
  partDef(id) { return PARTS[id]; }
  tierOf(id, stat) { return id === this.myId ? this.player.tier(stat) : 1; }
  lvlOf(id) { if (id === this.myId) return this.save.level; const r = this.remotes.get(id); return r ? r.level || 1 : 1; }

  // ---------- interactables ----------
  buildInteractables() {
    const W = this.world, lib = this.lib;
    const propMesh = (model, mesh, s = 1) => { const g = new THREE.Group(); for (const p of lib.prop(model, mesh).parts) { const m = new THREE.Mesh(p.geometry, p.material); m.castShadow = m.receiveShadow = true; g.add(m); } g.scale.setScalar(s); return g; };
    // boulders
    this.boulderObjs = {};
    for (const b of W.boulders) {
      const g = propMesh('rock_large2', null, 0.42); g.position.set(b.x, b.y - 0.8, b.z); g.rotation.y = b.x * 3.1;
      this.scene.add(g); b.mesh = g;
      b.col = W.addCircle(b.x, b.z, b.r, b.y - 7, b.y + 3.6, { breakable: true, bid: b.id, top: false });
    }
    // chests
    for (const c of W.chests) {
      const base = propMesh('ruins', 'Chest_Base', 1.1), top = propMesh('ruins', 'Chest_Top', 1.1);
      const g = new THREE.Group(); g.add(base);
      const hinge = new THREE.Group(); const bb = lib.prop('ruins', 'Chest_Top').box; hinge.position.set(0, bb.min.y * 1.1, bb.min.z * 1.1); top.position.set(0, -bb.min.y * 1.1, -bb.min.z * 1.1); hinge.add(top); g.add(hinge);
      g.position.set(c.x, c.y - 0.05, c.z); g.rotation.y = Math.atan2(-c.x, -c.z); this.scene.add(g); c.obj = g; c.lid = hinge;
    }
    // hearts at shrines
    this.heartObjs = {};
    for (const s of SHRINES) {
      const g = propMesh('crystal_big', null, 0.75);
      g.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.map = null; o.material.color = pal(s.color); o.material.emissive = pal(s.color).multiplyScalar(0.45); } });
      const p = W.heartPos[s.id]; g.position.copy(p); this.scene.add(g);
      const light = new THREE.PointLight(pal(s.color), 6, 14, 1.6); light.position.copy(p); this.scene.add(light);
      this.heartObjs[s.id] = { g, light };
    }
    // altar hearts at the hub (filled as you collect)
    this.altarObjs = {};
    SHRINES.forEach((s, i) => {
      const g = propMesh('crystal', null, 0.5);
      g.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.map = null; o.material.color = pal(s.color); o.material.emissive = pal(s.color).multiplyScalar(0.5); } });
      g.visible = false; this.scene.add(g); this.altarObjs[s.id] = { g, i };
    });
    // bonfire lights
    for (const b of BONFIRES) {
      const l = new THREE.PointLight(pal('#f0b65a'), 0, 12, 1.5); l.position.set(b.x, b.y + 1.4, b.z); this.scene.add(l); b.light = l;
    }
    // the maw seal
    const mc = W.mawCenter;
    this.dome = new THREE.Mesh(new THREE.IcosahedronGeometry(P.maw.crater + 6, 2), new THREE.MeshBasicMaterial({ color: pal('#86557f'), transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }));
    this.dome.position.set(mc.x, mc.y + 2, mc.z); this.scene.add(this.dome);
    this.domeR = P.maw.crater + 6;
  }

  // ---------- session ----------
  start(save, net) {
    this.save = migrateSave(save); this.net = net || null;
    this.isHost = !net || net.isHost; this.myId = net ? net.id : 'me';
    this.mode = 'play';
    if (!this.avatar) { this.avatar = new Avatar(this.lib, save.char); this.scene.add(this.avatar.root); this.player = new Player(this, this.avatar); }
    this.avatar.setChar(save.char);
    for (const s of SLOTS) { const id = save.equipped[s]; this.avatar.setPart(s, id && save.parts[id] ? id : null); }
    this.player.maxHp = maxHpFor(save.level); this.player.hp = this.player.maxHp;
    const b = BONFIRES.find(x => x.id === save.lastBonfire) || BONFIRES[0];
    this.player.pos.set(b.x + 2.5, this.world.height(b.x + 2.5, b.z + 2.5), b.z + 2.5); this.player.vel.set(0, 0, 0);
    this.camYaw = Math.atan2(-(b.x - P.hub.x) || 0.001, -(b.z - P.hub.z) || -1);
    this.refreshWorldState();
    this.hut.begin(save);
    this.ui.show('hud');
    this.sound.startMusic();
    if (!save.seen.intro) { save.seen.intro = 1; this.persist(); this.ui.banner('GRAFT', 'Hunt it. Cook it. Serve it. Eat the leftovers.', 3800); setTimeout(() => this.ui.toast('Kill a monster, then hold <b>E</b> on the body to butcher it.', 'tip', 7000), 3900); }
  }
  stop() {
    this.mode = 'menu';
    this.hut.end(); this.hut.night = 0; this.world.setNight(0);
    for (const r of this.remotes.values()) r.avatar.dispose(), r.tag && r.tag.removeFromParent();
    this.remotes.clear();
    if (this.boss) { this.creatures.delete(this.boss.id); this.boss.dispose(); this.boss = null; }
    for (const c of this.cleavers) c.mesh.removeFromParent(); this.cleavers = [];
    if (this.net) { this.net.close(); this.net = null; }
    this.isHost = true; this.myId = 'me';
    for (const b of this.world.boulders) { b.col.dead = false; b.mesh.visible = true; }
    if (document.pointerLockElement) document.exitPointerLock();
  }
  travelTo(b) {
    this.ui.closeOverlay(); this.save.lastBonfire = b.id; this.persist();
    const p = this.player; p.pos.set(b.x + 2.2, this.world.height(b.x + 2.2, b.z + 2.2), b.z + 2.2); p.vel.set(0, 0, 0); p.tongue = null;
    this.camSmoothDist = null; this.fx.stitch(p.pos.x, p.pos.y + 1, p.pos.z); this.sound.bonfire(); this.lock();
  }
  persist() { try { localStorage.setItem('graft.save', JSON.stringify(this.save)); } catch {} }
  refreshWorldState() {
    const s = this.save;
    for (const sh of SHRINES) { const h = this.heartObjs[sh.id]; const got = s.hearts.includes(sh.id); h.g.visible = !got; h.light.intensity = got ? 0 : 6; const a = this.altarObjs[sh.id]; a.g.visible = got; }
    for (const c of this.world.chests) { c.open = s.chests.includes(c.id); c.lid.rotation.x = c.open ? -1.9 : 0; }
    for (const b of BONFIRES) b.light.intensity = s.bonfires.includes(b.id) ? 5 : 0;
    this.updateSeal();
  }
  sealOpen() { if (this.save.hearts.length >= 4) return true; for (const r of this.remotes.values()) if ((r.hearts || 0) >= 4) return true; return false; }
  updateSeal() { const open = this.sealOpen(); this.dome.visible = !open || false; this.dome.material.opacity = open ? 0 : 0.32; }

  // ---------- input ----------
  bindInput(canvas) {
    this.canvas = canvas;
    const kd = (e) => {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (!this.keys[e.code]) this.pressed.add(e.code);
      this.keys[e.code] = true;
      if (['Space', 'Tab', 'KeyM'].includes(e.code)) e.preventDefault();
      if (this.mode !== 'play') return;
      if ((e.key === '/' || e.code === 'Slash') && !e.repeat && !this.ui.overlayOpen()) { e.preventDefault(); this.ui.openChat(this); return; }
      if (e.code === 'Tab') { if (this.ui.open === 'fridge') { this.ui.closeOverlay(); this.lock(); } else this.ui.toggleGraft(this); }
      if (e.code === 'KeyE' && this.ui.open === 'fridge' && !e.repeat) { this.ui.closeOverlay(); this.lock(); this.pressed.delete('KeyE'); }
      if (this.ui.open === 'fridge' && /^Digit[1-9]$/.test(e.code) && !e.repeat) this.ui.fridgeKey(+e.code.slice(5));
      if (this.ui.open === 'fridge' && e.code === 'KeyX' && !e.repeat) this.ui.fridgeMix();
      if (this.ui.open === 'fridge' && e.code === 'KeyQ' && !e.repeat) { this.ui.stash(null); this.pressed.delete('KeyQ'); }
      if (e.code === 'KeyM') this.ui.toggleMap(this);
    };
    const ku = (e) => { this.keys[e.code] = false; };
    const mm = (e) => {
      if (document.pointerLockElement !== canvas) return;
      const s = 0.0024 * (this.settings.sens || 1);
      this.camYaw -= e.movementX * s; this.camPitch = clamp(this.camPitch + e.movementY * s * (this.settings.invert ? -1 : 1), -0.6, 1.35);
    };
    const md = (e) => {
      if (this.mode !== 'play') return;
      if (document.pointerLockElement !== canvas) { if (e.target === canvas && !this.ui.overlayOpen()) this.lock(); return; }
      if (e.target !== canvas || this.ui.overlayOpen()) return; // a click on a menu button is not a punch (or a throw)
      if (e.button === 0) { this.mouse.l = true; this.mouse.lp = true; }
      if (e.button === 2) { this.mouse.r = true; this.mouse.rp = true; }
    };
    const mu = (e) => { if (e.button === 0) this.mouse.l = false; if (e.button === 2) this.mouse.r = false; };
    const wh = (e) => { if (this.mode === 'play' && document.pointerLockElement === canvas) this.camDist = clamp(this.camDist + Math.sign(e.deltaY) * 0.8, 3, 14); };
    const pl = () => { if (document.pointerLockElement !== canvas) this.ui.closeChat(); if (this.mode === 'play') this.ui.paused(document.pointerLockElement !== canvas && !this.ui.overlayOpen()); };
    const bl = () => { this.keys = {}; this.mouse.l = this.mouse.r = false; };
    addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('mousemove', mm); addEventListener('mousedown', md); addEventListener('mouseup', mu);
    addEventListener('wheel', wh, { passive: true }); document.addEventListener('pointerlockchange', pl); addEventListener('blur', bl);
    addEventListener('contextmenu', (e) => { if (this.mode === 'play') e.preventDefault(); });
  }
  lock() { try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch {} }
  input() {
    const k = this.keys, p = this.pressed;
    const f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0), r = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    const s = Math.sin(this.camYaw), c = Math.cos(this.camYaw);
    // camera looks along -forward; forward on ground = (sin(yaw+PI), cos(yaw+PI))
    const fx = -s, fz = -c, rx = c, rz = -s;
    return {
      wx: fx * f + rx * r, wz: fz * f + rz * r,
      jump: p.has('Space'), jumpHeld: !!k.Space, sprint: !!(k.ShiftLeft || k.ShiftRight),
      attack: this.mouse.lp || p.has('KeyF'), ability: p.has('KeyQ') || this.mouse.rp, interact: !!k.KeyE, interactP: p.has('KeyE'), roll: p.has('KeyC'),
      throw: p.has('KeyR'), drop: p.has('KeyG'),
    };
  }

  // ---------- frame ----------
  update(dt) {
    this.time += dt;
    if (this.hitstop > 0) { this.hitstop -= dt; dt *= 0.08; }
    if (this.mode === 'menu') return this.updateMenu(dt);
    const pl = this.player, live = document.pointerLockElement === this.canvas && !this.ui.overlayOpen();
    const inp = live ? this.input() : { wx: 0, wz: 0 };
    pl.update(dt, inp);
    if (pl.dead) { if (pl.deadT > 2.6) this.respawn(); }
    else if (live) this.actions(dt, inp);
    this.interactions(dt, inp, live);
    this.animateAvatar(dt);
    this.updateCreatures(dt);
    this.hut.update(dt); this.forage.update(dt); this.world.setNight(this.hut.night);
    // chef's hat in the kitchen, hunting hat out in the wild
    this.avatar.setHat(this.hut.near(pl.pos, HUT.r + 3) ? 'chef' : 'hunt');
    for (const r of this.remotes.values()) if (r.avatar) r.avatar.setHat(this.hut.near(r.pos, HUT.r + 3) ? 'chef' : 'hunt');
    this.updateRemotes(dt);
    this.updateProjectiles(dt);
    this.updateCleavers(dt);
    this.updateProps(dt);
    this.netTick(dt);
    this.fx.update(dt);
    this.updateCamera(dt);
    this.world.update(dt, this.time, pl.pos);
    this.ui.hud(this);
    this.pressed.clear(); this.mouse.lp = this.mouse.rp = false;
  }
  updateMenu(dt) {
    // slow orbit over the stitchery
    const t = this.time * 0.05, c = this.world.altar;
    this.camera.position.set(c.x + Math.sin(t) * 26, c.y + 11, c.z + Math.cos(t) * 26);
    this.camera.lookAt(c.x, c.y + 2, c.z);
    this.updateCreatures(dt, true);
    this.updateProps(dt);
    this.fx.update(dt);
    this.world.update(dt, this.time, c);
    if (this.menuAvatar) this.menuAvatar.update(dt, { partState: 'idle' });
  }

  // ---------- player actions ----------
  actions(dt, inp) {
    const pl = this.player, av = this.avatar;
    this.cleaverCd -= dt;
    // hands full: click or R throws it, G puts it down
    const plate = this.hut.holding();
    if (plate && !pl.dead) {
      if ((inp.throw || inp.attack) && pl.atkCd <= 0) { pl.atkCd = 0.4; this.hut.throwHeld(); }
      else if (inp.drop) this.hut.dropHeld();
    } else if (inp.throw) this.throwCleaver();
    // punch
    if (inp.attack && !plate && pl.atkCd <= 0 && pl.dash <= 0 && pl.roll <= 0 && !pl.tongue && pl.mode !== 'swim') {
      pl.atkCd = 0.36; pl.combo = 1 - pl.combo;
      // face camera direction when attacking
      const s = Math.sin(this.camYaw), c = Math.cos(this.camYaw);
      pl.yaw = Math.atan2(-s, -c);
      av.play(pl.combo ? 'punch' : 'punch2'); this.sound.swing();
      this.pendingHit = 0.13;
    }
    if (this.pendingHit != null) { this.pendingHit -= dt; if (this.pendingHit <= 0) { this.pendingHit = null; this.meleeHit(); } }
    // head ability (Q / right click)
    if (inp.ability && !plate && pl.abilityCd <= 0) this.headAbility();
  }
  myDamage() {
    let d = baseDamage(this.save.level);
    if (this.player.has('bite')) d *= 1.6 + this.player.tier('bite') * 0.1;
    return Math.round(d * (0.9 + Math.random() * 0.2));
  }
  meleeHit() {
    const pl = this.player, s = Math.sin(pl.yaw), c = Math.cos(pl.yaw);
    let any = false;
    for (const cr of this.creatures.values()) {
      if (cr.dead) continue;
      const dx = cr.pos.x - pl.pos.x, dz = cr.pos.z - pl.pos.z, dy = cr.pos.y - pl.pos.y, d = Math.hypot(dx, dz);
      const reach = 1.7 + cr.radius;
      if (d > reach || dy > 2.6 + (cr.def.fly ? 1 : 0) || dy < -2) continue;
      if (d > 0.4 && (dx * s + dz * c) / d < 0.3) continue;
      any = true;
      this.dealDamage(cr, this.myDamage(), { kx: dx / (d || 1), kz: dz / (d || 1), poison: pl.has('poison') });
    }
    // kitchen pests
    if (this.hut.swatAt(pl.pos.x + s * 1.0, pl.pos.z + c * 1.0, 1.4)) any = true;
    if (any) { this.hitstop = 0.05; this.shake(0.12); }
  }
  // the ranged attack: a spinning cleaver, thrown where the camera looks (nudged onto whatever's near the aim)
  throwCleaver() {
    const pl = this.player;
    if (this.cleaverCd > 0 || pl.dead || pl.roll > 0 || pl.mode === 'swim' || pl.tongue) return;
    if (pl.stamina < 8) { if (!this.save.seen.cleaverTired) { this.save.seen.cleaverTired = 1; this.ui.toast('Too tired to throw. Let your stamina come back.', '', 1800); } return; }
    this.cleaverCd = 0.65; pl.stamina -= 8; pl.stamDelay = 0.5;
    const d = new THREE.Vector3(); this.camera.getWorldDirection(d);
    const from = new THREE.Vector3(pl.pos.x, pl.pos.y + 1.3, pl.pos.z);
    // aim assist: the creature closest to the crosshair ray, within a few degrees
    const cam = this.camera.position; let best = null, ba = 0.13;
    for (const cr of this.creatures.values()) {
      if (cr.dead) continue; _v.set(cr.pos.x, cr.pos.y + (cr.def.fly ? 0.3 : 0.7) * (cr.elite ? 1.5 : 1), cr.pos.z); const dist = _v.distanceTo(from); if (dist > 30) continue;
      _v2.copy(_v).sub(cam).normalize(); const a = Math.acos(Math.min(1, _v2.dot(d))); if (a < ba) { ba = a; best = _v.clone(); }
    }
    for (const pe of this.hut.pests) { _v.set(pe.x, this.hut.y + 0.3, pe.z); _v2.copy(_v).sub(cam).normalize(); const a = Math.acos(Math.min(1, _v2.dot(d))); if (a < ba && _v.distanceTo(from) < 30) { ba = a; best = _v.clone(); } }
    const dir = best ? best.sub(from).normalize() : d.clone();
    if (!best) { dir.y += 0.04; dir.normalize(); }
    pl.yaw = Math.atan2(dir.x, dir.z);
    const v = dir.multiplyScalar(30);
    this.spawnCleaver(from.toArray(), v.toArray(), true);
    this.avatar.play('throw'); this.sound.cleaver();
    if (this.net) this.net.send({ t: 'shot', p: from.toArray().map(r2), v: v.toArray().map(r2) });
  }
  spawnCleaver(p, v, mine) {
    if (this.cleavers.length > 24) { const o = this.cleavers.shift(); o.mesh.removeFromParent(); }
    const m = this.lib.clone('food/knife'); m.scale.setScalar(0.55);
    const g = new THREE.Group(); g.add(m); m.rotation.set(0, Math.PI / 2, 0); g.position.set(...p); this.scene.add(g);
    this.cleavers.push({ mesh: g, inner: m, v: new THREE.Vector3(...v), t: 0, mine, stuck: 0, hit: new Set() });
  }
  updateCleavers(dt) {
    for (const c of this.cleavers) {
      if (c.stuck > 0) { c.stuck -= dt; if (c.stuck <= 0) c.done = true; continue; }
      c.t += dt; c.v.y -= 4 * dt;
      const p = c.mesh.position; p.addScaledVector(c.v, dt);
      c.mesh.rotation.y = Math.atan2(c.v.x, c.v.z); c.inner.rotation.x -= dt * 26;
      if (c.mine) {
        for (const cr of this.creatures.values()) {
          if (cr.dead || c.hit.has(cr.id)) continue;
          const dx = cr.pos.x - p.x, dz = cr.pos.z - p.z, dy = p.y - cr.pos.y;
          if (Math.hypot(dx, dz) < cr.radius + 0.45 && dy > -0.6 && dy < 2.2 * (cr.elite ? 1.6 : 1) + (cr.def.fly ? 1 : 0) + (cr.def.boss ? 4 : 0)) {
            c.hit.add(cr.id); const n = Math.hypot(c.v.x, c.v.z) || 1;
            this.dealDamage(cr, Math.round(this.myDamage() * 0.75), { kx: c.v.x / n * 0.5, kz: c.v.z / n * 0.5, kb: 0.5 });
            this.sound.thunk(); c.done = true; break;
          }
        }
        if (!c.done && this.hut.near(p, HUT.r + 6) && this.hut.swatAt(p.x, p.z, 0.7, true)) { this.sound.thunk(); c.done = true; }
      }
      if (c.done) continue;
      const g = this.world.groundAt(p.x, p.z, p.y + 0.3);
      if (p.y <= g + 0.05) { p.y = g + 0.05; c.stuck = 1.6; this.fx.dust && this.fx.dust(p.x, p.y, p.z, 4); }
      else if (c.t > 1.4) c.done = true;
    }
    if (this.cleavers.some(c => c.done)) this.cleavers = this.cleavers.filter(c => { if (c.done) c.mesh.removeFromParent(); return !c.done; });
  }
  dealDamage(cr, dmg, o = {}) {
    const big = dmg >= 30;
    this.fx.number(cr.pos.x, cr.pos.y + (cr.def.boss ? 4 : 1.8) * (cr.elite ? 1.4 : 1), cr.pos.z, String(dmg), big ? '#f0b65a' : '#f1ead2', big);
    cr.def.model === 'slime' ? this.fx.goo(cr.pos.x, cr.pos.y + 0.6, cr.pos.z, 6) : this.fx.blood(cr.pos.x, cr.pos.y + 0.8, cr.pos.z, 6);
    this.sound.hit(big); cr.flash = 0.1;
    if (this.isHost) this.hostDamage(cr, dmg, this.myId, o);
    else this.net.send({ t: 'hit', toHost: true, id: cr.id, dmg, kx: r2(o.kx || 0), kz: r2(o.kz || 0), poison: o.poison ? 1 : 0, kb: o.kb || 0 });
  }
  headAbility() {
    const pl = this.player, av = this.avatar;
    if (pl.has('charge')) {
      pl.abilityCd = 2.2 - pl.tier('charge') * 0.2; pl.dash = 0.5; pl.charged = new Set();
      const s = Math.sin(this.camYaw), c = Math.cos(this.camYaw); pl.yaw = Math.atan2(-s, -c);
      this.sound.charge(); this.shake(0.15);
    } else if (pl.has('tongue')) {
      pl.abilityCd = 0.7; this.sound.tongue(); pl.abilityAnim = 0.5;
      const o = this.camera.position.clone(), d = new THREE.Vector3(); this.camera.getWorldDirection(d);
      o.addScaledVector(d, this.camDist * 0.9);
      // creatures first: whip + yank
      let best = null, bt = 22;
      for (const cr of this.creatures.values()) {
        if (cr.dead) continue; _v.copy(cr.pos); _v.y += 0.7; _v.sub(o); const t = _v.dot(d); if (t < 0 || t > 22) continue;
        const off = _v.addScaledVector(d, -t).length(); if (off < 1.2 + cr.radius && t < bt) { bt = t; best = cr; }
      }
      if (best) {
        this.tongueShow = { to: best.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), t: 0.22 };
        this.dealDamage(best, Math.round(this.myDamage() * 0.8), { kx: -(best.pos.x - pl.pos.x) * 0.25, kz: -(best.pos.z - pl.pos.z) * 0.25, kb: -1 });
        return;
      }
      const hit = this.world.raycast(o, d, 30);
      if (hit && hit.point.distanceTo(pl.pos) < 32) { pl.tongue = { point: hit.point, t: 0 }; pl.leave(); pl.vel.y = Math.max(pl.vel.y, 4); }
      else this.tongueShow = { to: o.clone().addScaledVector(d, 14), t: 0.18 };
    } else if (pl.has('bite')) {
      pl.abilityCd = 8; this.sound.howl(); pl.abilityAnim = 1.2;
      for (const cr of this.creatures.values()) if (!cr.dead && cr.pos.distanceTo(pl.pos) < 14 && !cr.def.boss) { if (this.isHost) this.hostScare(cr, pl.pos); else this.net.send({ t: 'scare', toHost: true, id: cr.id, x: pl.pos.x, z: pl.pos.z }); }
      this.ui.toast('AWOOOO', 'tip', 1200);
    } else if (pl.has('armor')) {
      pl.abilityCd = 7; pl.invuln = 1.3 + pl.tier('armor') * 0.2; pl.abilityAnim = 0.6; pl.stoneT = pl.invuln;
      this.sound.smash(); this.shake(0.2); this.fx.emit(pl.pos.x, pl.pos.y + 1, pl.pos.z, 24, { colors: ['#82797f', '#5a5260', '#ada296'], speed: 3, up: 3, size: 0.16, life: 0.6, gravity: 10 });
    } else if (!this.save.seen.noAbility) { this.save.seen.noAbility = 1; this.ui.toast('No head power yet. Eat a frog tongue, wolf jowls, rock skull or antlers to grow one.', 'tip', 4500); }
  }
  chargeHits(pl) {
    for (const cr of this.creatures.values()) {
      if (cr.dead || pl.charged.has(cr.id)) continue;
      const d = Math.hypot(cr.pos.x - pl.pos.x, cr.pos.z - pl.pos.z);
      if (d < 1.6 + cr.radius && Math.abs(cr.pos.y - pl.pos.y) < 3) {
        pl.charged.add(cr.id);
        const dmg = Math.round(baseDamage(this.save.level) * (2.4 + pl.tier('charge') * 0.3));
        this.dealDamage(cr, dmg, { kx: Math.sin(pl.yaw) * 2.5, kz: Math.cos(pl.yaw) * 2.5, kb: 2.5 }); this.hitstop = 0.07; this.shake(0.3);
      }
    }
  }
  smashBoulder(col) {
    if (col.dead) return; col.dead = true;
    const b = this.world.boulders.find(x => x.id === col.bid); if (!b) return;
    b.mesh.visible = false; this.fx.emit(b.x, b.y + 1.5, b.z, 60, { colors: ['#82797f', '#5a5260', '#ada296'], speed: 8, up: 8, size: 0.35, life: 1.4, gravity: 22 });
    this.sound.smash(); this.shake(0.6);
    if (this.net) this.net.send({ t: 'boulder', id: b.id });
    if (this.world.boulders.every(x => x.col.dead)) this.ui.toast('The way into the Hollow is open.', 'good', 4000);
  }

  // ---------- host authority ----------
  hostDamage(cr, dmg, by, o = {}) {
    if (cr.dead) return;
    cr.hp -= dmg; cr.provoked = true; cr.flash = 0.1;
    if (o.poison) { cr.poison = 4 + this.tierOf(by, 'poison'); cr.poisonBy = by; }
    if (!o.dot) {
      const kb = cr.def.boss ? 0 : (o.kb || 1) * (cr.elite ? 0.4 : 1);
      cr.vel.x = (o.kx || 0) * 7 * kb; cr.vel.z = (o.kz || 0) * 7 * kb; cr.stun = cr.def.boss ? 0 : 0.28;
      if (cr.state !== 'attack' && cr.actions.hit && !cr.def.boss) cr.play('hit', 0.05);
    }
    if (cr.hp <= 0) {
      cr.hp = 0; cr.die();
      this.broadcast({ t: 'cdie', id: cr.id, by, p: [r2(cr.pos.x), r2(cr.pos.y), r2(cr.pos.z)] });
      this.onCreatureDied(cr, by);
    }
  }
  hostScare(cr, from) { cr.stun = 2.2; const dx = cr.pos.x - from.x, dz = cr.pos.z - from.z, d = Math.hypot(dx, dz) || 1; cr.vel.x = dx / d * 8; cr.vel.z = dz / d * 8; cr.provoked = false; }
  hostHitPlayer(p, dmg, cr, dx, dz) {
    if (p.id === this.myId || p === this.player) this.hurtLocal(dmg, cr, dx, dz);
    else this.net.send({ t: 'hurt', to: p.id, dmg, dx: r2(dx), dz: r2(dz), by: cr.id });
  }
  hostEvent(e) { if (e.k === 'catk') { const cr = this.creatures.get(e.id); if (cr) this.sound.monster(cr.type); } }
  broadcast(m) { if (this.net) this.net.send(m); }
  // everyone: someone killed something
  onCreatureDied(cr, by) {
    this.sound.monster(cr.type);
    if (cr.def.boss) { this.bossDefeated(); }
    if (cr.def.model === 'slime') { this.fx.goo(cr.pos.x, cr.pos.y + 0.5, cr.pos.z, 24); if (this.player.pos.distanceTo(cr.pos) < 12) this.heal(15); }
    // xp to me if I killed it or I'm nearby (co-op friendly)
    const near = this.player.pos.distanceTo(cr.pos) < 45;
    if (by === this.myId || near) {
      const xp = Math.round(cr.def.xp * (1 + (cr.lvl - 1) * 0.3) * (cr.elite ? 3 : 1));
      this.gainXp(by === this.myId ? xp : Math.round(xp * 0.7));
      if (by === this.myId) this.save.stats.kills++;
    }
    if (cr.def.parts.length && near && !this.save.seen.ripHint) { this.save.seen.ripHint = 1; this.ui.toast(`Hold <b>E</b> on the ${cr.def.name.toLowerCase()} to butcher it for meat.`, 'tip', 5000); }
  }
  gainXp(n) {
    const s = this.save; s.xp += n;
    this.fx.number(this.player.pos.x, this.player.pos.y + 2.4, this.player.pos.z, `+${n}xp`, '#bbc26a');
    while (s.xp >= xpNeed(s.level)) {
      s.xp -= xpNeed(s.level); s.level++;
      this.player.maxHp = maxHpFor(s.level); this.player.hp = this.player.maxHp;
      this.ui.banner(`LEVEL ${s.level}`, `+12 max HP · +2.5 damage`, 2200); this.sound.levelUp();
      this.fx.stitch(this.player.pos.x, this.player.pos.y + 1, this.player.pos.z);
    }
    this.persist();
  }
  heal(n) { const p = this.player; p.hp = Math.min(p.maxHp, p.hp + n); }
  hurtLocal(dmg, cr, dx = 0, dz = 0, cause) {
    const p = this.player; if (p.dead || p.invuln > 0) return;
    if (p.has('armor') && cause !== 'the abyss' && cause !== 'drowning') dmg = Math.max(1, Math.round(dmg * (0.75 - p.tier('armor') * 0.05)));
    p.hp -= dmg; p.invuln = 0.35; p.hitT = 0.3;
    if (cr) { p.vel.x += dx * 7; p.vel.z += dz * 7; if (p.grounded) p.vel.y = 4; p.leave(); }
    this.avatar.flash(); if (cause !== 'drown') this.avatar.play('hit');
    this.sound.hurt(); this.shake(0.3); this.pr.post.uniforms.flash.value = 0.35;
    this.fx.blood(p.pos.x, p.pos.y + 1, p.pos.z, 8);
    if (p.hp <= 0) this.die(cause || (cr ? cr.def.name : 'something'));
  }
  die(cause) {
    const p = this.player; p.hp = 0; p.dead = true; p.deadT = 0; p.tongue = null; p.dash = 0;
    this.avatar.play('death'); this.sound.death(); this.save.stats.deaths++;
    this.ui.death(cause);
  }
  respawn() {
    const p = this.player, b = BONFIRES.find(x => x.id === this.save.lastBonfire) || BONFIRES[0];
    p.dead = false; p.hp = p.maxHp; p.stamina = 100; p.invuln = 2; p.roll = 0;
    p.pos.set(b.x + 2.2, this.world.height(b.x + 2.2, b.z + 2.2), b.z + 2.2); p.vel.set(0, 0, 0);
    this.avatar.revive();
    this.ui.death(null); this.fx.stitch(p.pos.x, p.pos.y + 1, p.pos.z);
  }
  fellOut() {
    const p = this.player; if (p.dead) return;
    const s = p.lastSafe.lengthSq() ? p.lastSafe : p.pos;
    p.pos.copy(s); p.vel.set(0, 0, 0); p.tongue = null;
    this.hurtLocal(Math.round(p.maxHp * 0.2), null, 0, 0, 'the abyss');
    this.fx.stitch(p.pos.x, p.pos.y + 1, p.pos.z);
  }
  shake(a) { this.shakeAmt = Math.max(this.shakeAmt, a * (this.settings.shake ?? 1)); }

  // ---------- butchering, eating, mutating ----------
  nearestCorpse() {
    let best = null, bd = 2.6;
    for (const cr of this.creatures.values()) {
      if (!cr.dead || cr.butchered || !cr.def.parts.length || cr.deadT > 44 || cr.ripped.has(this.myId)) continue;
      const d = Math.hypot(cr.pos.x - this.player.pos.x, cr.pos.z - this.player.pos.z) - cr.radius;
      if (d < bd && Math.abs(cr.pos.y - this.player.pos.y) < 3) { bd = d; best = cr; }
    }
    return best;
  }
  // which cuts you get: parts you haven't eaten yet come first so the hunt keeps opening the island
  pickCuts(cr) {
    const s = this.save, ps = cr.def.parts, n = cr.def.boss ? 3 : cr.elite ? 2 : 1, out = [];
    for (let i = 0; i < n; i++) {
      const fresh = ps.filter(id => !s.parts[id] && !(s.bag[id] > 0) && !out.includes(id));
      const pool = fresh.length ? fresh : ps;
      out.push(pool[Math.floor(Math.random() * pool.length)]);
    }
    return out;
  }
  butcher(cr) {
    const s = this.save, room = bagCap(s) - bagCount(s.bag);
    if (room <= 0) { this.ui.toast('Your sack is full. Take it to the <b>Gut Hut</b> fridge.', 'bad', 3200); return; }
    cr.ripped.add(this.myId);
    this.avatar.play('rip'); this.sound.rip(); this.shake(0.25); this.hitstop = 0.08;
    cr.def.model === 'slime' ? this.fx.goo(cr.pos.x, cr.pos.y + 0.6, cr.pos.z, 30) : this.fx.blood(cr.pos.x, cr.pos.y + 0.6, cr.pos.z, 30);
    if (cr.def.model === 'stag') { cr.model.traverse(o => { if (o.name === 'Stag_Horns') o.visible = false; }); }
    const cuts = this.pickCuts(cr);
    if (cr.elite) cuts.push('prime_cut');        // the big glinting ones carry the good stuff
    if (cr.def.boss) cuts.push('wyrm_heart');
    cuts.splice(room);
    this.vanishCorpse(cr); this.broadcast({ t: 'butch', id: cr.id });
    for (const id of cuts) s.bag[id] = (s.bag[id] || 0) + 1;
    s.stats.rips++;
    this.ui.meatGet(cuts, this);
    if (!s.seen.haulHint) { s.seen.haulHint = 1; setTimeout(() => this.ui.toast('Carry it to the <b>Gut Hut</b> next to camp and stock the fridge. Or press <b>TAB</b> by a fire to roast it and eat it yourself.', 'tip', 7000), 1800); }
    this.persist();
  }
  // a butchered body is gone: everything useful went in the sack
  vanishCorpse(cr) {
    if (cr.butchered) return; cr.butchered = true; cr.root.visible = false;
    const y = cr.pos.y + 0.4, n = cr.def.boss ? 60 : 24;
    this.fx.emit(cr.pos.x, y, cr.pos.z, n, { colors: ['#f1ead2', '#d6cdb3', '#8a7f88'], speed: 2.5, up: 2.5, size: cr.def.boss ? 0.5 : 0.22, life: 0.7, gravity: -0.5, drag: 3 });
  }
  // standing by a lit bonfire or in the hut's kitchen: you can cook for yourself
  nearFire() {
    const p = this.player.pos;
    if (this.hut.near(p)) return true;
    return BONFIRES.some(b => this.save.bonfires.includes(b.id) && Math.hypot(b.x - p.x, b.z - p.z) < 5);
  }
  // cook + eat one ingredient straight from your sack (or your own fridge when you run the hut)
  eatFrom(where, id) {
    const s = this.save, src = where === 'stock' ? this.hut.stock : s.bag;
    if (!this.nearFire()) { this.ui.toast('You need a fire. Stand by a lit bonfire or in the Gut Hut.', 'bad', 2600); return false; }
    if (where === 'stock' && !this.isHost) return false;
    if (!(src[id] > 0)) return false;
    src[id]--; if (!src[id]) delete src[id];
    if (where === 'stock') this.hut.dirty = true;
    this.sound.sizzle();
    if (isVeg(id)) { this.munch(); this.heal(18); this.ui.toast(`Roasted ${itemName(id).toLowerCase()}. +18 HP`, 'good', 1800); this.persist(); }
    else this.eatDish(id, `Roast ${itemName(id)}`);
    return true;
  }
  munch() {
    this.avatar.play('rip'); this.sound.chomp();
    this.fx.emit(this.player.pos.x, this.player.pos.y + 1.4, this.player.pos.z, 20, { colors: ['#d0a86c', '#ad7e4f', '#f7e08a'], speed: 2, up: 2, size: 0.1, life: 0.7, gravity: 8 });
    this.save.stats.eaten = (this.save.stats.eaten || 0) + 1;
  }
  // you are what you eat: a monster dish grows its part on you (again = stronger); veg dishes heal
  eatDish(dish, label) {
    const s = this.save, r = RECIPES[dish], name = label || dishName(dish);
    // which part it grows: monster dishes share the meat's id, secret/legendary ones name their meat
    const id = r && r.meat ? r.meat : dish, def = PARTS[id];
    const legend = (r && r.legend) || (ITEMS[dish] && ITEMS[dish].legend);
    if (dish === 'slop') { this.munch(); this.heal(10); this.ui.toast('You ate the Mystery Slop. It was... food. +10 HP', '', 2400); this.persist(); return; }
    if (legend) { this.player.hp = this.player.maxHp; this.player.stamina = 100; this.gainXp(120); this.ui.toast(`<b>${esc(name)}</b>. Legendary. Full health, +120 XP.`, 'good', 3000); }
    if (!def) {
      if (!r && !ITEMS[dish]) return;
      this.munch();
      if (!legend) { this.heal(45); this.player.stamina = 100; this.ui.toast(`You ate the ${esc(name)}. +45 HP, stamina full.`, 'good', 2400); }
      this.persist(); return;
    }
    this.munch(); this.sound.stitch();
    if (s.parts[id]) {
      if (s.parts[id] < 3) { s.parts[id]++; this.ui.toast(`You ate ${name}. <b>${partLabel(id, s.parts[id])}</b> grows stronger.`, 'good', 3200); }
      else this.ui.toast(`You ate ${name}. Delicious, but ${def.name} can't get any stronger.`, '', 2800);
      this.fx.stitch(this.player.pos.x, this.player.pos.y + 1, this.player.pos.z);
    } else {
      s.parts[id] = 1;
      this.ui.partGet(id, def, name);
      if (!s.equipped[def.slot]) this.graft(def.slot, id, true);
      else this.ui.toast(`Press <b>TAB</b> to switch to ${def.name}.`, 'tip', 3600);
    }
    this.persist(); if (this.net) this.sendState(true);
  }
  buyUpgrade(k) {
    const s = this.save, U = UPGRADES[k], lv = upLv(s, k), cost = U && U.cost[lv];
    if (cost == null || (s.coins || 0) < cost || upBlock(s.up, k)) return false;
    s.coins -= cost; s.up[k] = lv + 1; this.persist();
    if (this.isHost) { this.hut.refreshLayout(); if (k === 'rack') this.hut.plates += 2; this.hut.dirty = true; }
    this.sound.levelUp();
    if (k === 'hut') { this.ui.banner(U.lvNames[lv].toUpperCase(), lv === 0 ? 'More deck, more tables, room for machines.' : 'A canopy, lanterns, room for ten tables.', 3200); this.fx.stitch(this.player.pos.x, this.player.pos.y + 1, this.player.pos.z); }
    else this.ui.toast(`<b>${U.name}</b> bought.`, 'good', 2200);
    return true;
  }
  graft(slot, id, quiet) {
    const s = this.save; s.equipped[slot] = id;
    this.avatar.setPart(slot, id);
    this.fx.stitch(this.player.pos.x, this.player.pos.y + 1.1, this.player.pos.z); this.sound.stitch();
    if (!quiet && id) this.ui.toast(`Switched to <b>${PARTS[id].name}</b>`, 'good', 1800);
    this.persist();
    if (this.net) this.sendState(true);
  }

  // ---------- interactions: corpses, the hut, bonfires, chests, hearts ----------
  interactions(dt, inp, live) {
    const pl = this.player, s = this.save; if (pl.dead) { this.ui.prompt(null); return; }
    let prompt = null;
    // corpse rip (hold E)
    const cr = this.nearestCorpse();
    if (cr) {
      const full = bagCount(s.bag) >= bagCap(s);
      prompt = full ? { key: 'E', text: `Sack full (${bagCount(s.bag)}/${bagCap(s)}) · stock the Gut Hut fridge` } : { key: 'E', text: `Hold to butcher the ${cr.def.name.toUpperCase()}`, hold: pl.ripT / 0.6 };
      if (live && inp.interact && !full) { pl.ripT += dt; if (pl.ripT >= 0.6) { pl.ripT = 0; this.butcher(cr); } }
      else pl.ripT = 0;
      if (full && live && inp.interactP) this.butcher(cr);
    } else pl.ripT = 0;
    // berries, mushrooms, veg
    const fp = this.forage.interact(cr ? { ...inp, interactP: false } : inp, live);
    if (fp && !prompt) prompt = fp;
    // the Gut Hut (fridge, stoves, customers, bell, upgrades) and the plate in your hands
    const hp = this.hut.interact(cr || fp ? { ...inp, interactP: false, interact: false } : inp, live, dt);
    if (hp && !prompt) prompt = hp;
    // bonfires
    for (const b of BONFIRES) {
      const d = Math.hypot(b.x - pl.pos.x, b.z - pl.pos.z);
      if (d < 6 && !s.bonfires.includes(b.id)) { s.bonfires.push(b.id); b.light.intensity = 5; this.sound.bonfire(); this.ui.toast(`BONFIRE LIT · ${b.name}`, 'good', 3000); this.persist(); }
      if (d < 3.6) {
        if (s.lastBonfire !== b.id) { s.lastBonfire = b.id; this.persist(); }
        if (pl.hp < pl.maxHp) pl.hp = Math.min(pl.maxHp, pl.hp + dt * 40);
        if (!prompt) prompt = { key: 'E', text: bagCount(s.bag) ? 'Rest · travel · TAB to cook what you carry' : 'Rest · travel to another bonfire' };
        if (live && inp.interactP && !cr && !fp && !this.hut.holding()) this.ui.bonfireMenu(this, b);
      }
    }
    // chests
    for (const c of this.world.chests) {
      if (c.open) continue;
      if (Math.hypot(c.x - pl.pos.x, c.z - pl.pos.z) < 2.4 && Math.abs(c.y - pl.pos.y) < 2.5) {
        if (!prompt) prompt = { key: 'E', text: 'Open chest' };
        if (live && inp.interactP) this.openChest(c);
      }
    }
    // hearts
    for (const sh of SHRINES) {
      if (s.hearts.includes(sh.id)) continue;
      const hp = this.world.heartPos[sh.id];
      if (Math.hypot(hp.x - pl.pos.x, hp.z - pl.pos.z) < 3 && Math.abs(hp.y - 2 - pl.pos.y) < 3) {
        if (!prompt) prompt = { key: 'E', text: `Take the ${sh.name}` };
        if (live && inp.interactP) this.takeHeart(sh);
      }
    }
    // the seal
    const mc = this.world.mawCenter, dm = Math.hypot(pl.pos.x - mc.x, pl.pos.z - mc.z);
    if (!this.sealOpen() && dm < this.domeR + PR) {
      const k = (this.domeR + PR) / (dm || 1); pl.pos.x = mc.x + (pl.pos.x - mc.x) * k; pl.pos.z = mc.z + (pl.pos.z - mc.z) * k;
      if (!this.sealMsgT || this.time - this.sealMsgT > 4) { this.sealMsgT = this.time; this.ui.toast(`The Maw is sealed. Hearts: ${s.hearts.length}/4`, 'bad', 2600); }
    }
    if (this.sealOpen() && dm < P.maw.crater + 2 && pl.pos.y > 30 && !this.boss && !s.boss && this.isHost) this.spawnBoss();
    this.ui.prompt(prompt);
  }
  openChest(c) {
    c.open = true; this.save.chests.push(c.id);
    this.sound.pickup(); this.fx.stitch(c.x, c.y + 1, c.z);
    const xp = 80 + this.save.level * 25;
    // upgrade a random owned part
    const owned = Object.keys(this.save.parts).filter(id => this.save.parts[id] < 3);
    let msg = `CHEST · +${xp} XP`;
    if (owned.length) { const id = owned[Math.floor(Math.random() * owned.length)]; this.save.parts[id]++; msg += ` · ${partLabel(id, this.save.parts[id])}`; }
    this.ui.toast(msg, 'good', 3600); this.gainXp(xp);
  }
  takeHeart(sh) {
    const s = this.save; s.hearts.push(sh.id); this.persist();
    this.refreshWorldState(); this.sound.heart();
    this.fx.emit(this.world.heartPos[sh.id].x, this.world.heartPos[sh.id].y, this.world.heartPos[sh.id].z, 80, { colors: [sh.color, '#f7e08a', '#f1ead2'], speed: 6, up: 6, size: 0.18, life: 1.6, gravity: 2 });
    this.gainXp(150);
    if (s.hearts.length >= 4) this.ui.banner('THE MAW OPENS', 'All four hearts beat as one. Climb the volcano.', 4200);
    else this.ui.banner(sh.name.toUpperCase(), `${s.hearts.length} of 4 hearts`, 3000);
    if (this.net) this.sendState(true);
  }

  // ---------- boss ----------
  spawnBoss(fromNet) {
    if (this.boss) return;
    const mc = this.world.mawCenter;
    const b = new Creature(this, 'boss', 'dragon', mc.x + 8, mc.z, { lvl: 1, leash: 60 });
    b.pos.y = mc.y + 14; this.boss = b; this.creatures.set(b.id, b);
    b.phase = 'circle'; b.pt = 0; b.ang = 0; b.fireT = 2;
    b.think = (dt, players) => this.bossThink(b, dt, players);
    this.ui.banner('THE MAW WYRM', 'it was waiting for something like you', 3200); this.sound.roar(); this.shake(0.8);
    this.ui.bossBar(b);
    if (!fromNet) this.broadcast({ t: 'boss' });
  }
  bossThink(b, dt, players) {
    if (b.dead) return;
    const mc = this.world.mawCenter, floor = this.world.height(mc.x, mc.z);
    const alive = players.filter(p => !p.dead && Math.hypot(p.pos.x - mc.x, p.pos.z - mc.z) < 60);
    if (!alive.length) { b.hp = Math.min(b.maxHp, b.hp + dt * 40); }
    const tgt = alive.length ? alive[Math.floor(this.time / 6) % alive.length] : null;
    const rage = b.hp < b.maxHp * 0.5;
    b.pt += dt; b.fireT -= dt; b.cool -= dt;
    if (b.phase === 'circle') {
      b.ang += dt * (rage ? 0.6 : 0.42);
      const R = 17, want = new THREE.Vector3(mc.x + Math.cos(b.ang) * R, floor + 12 + Math.sin(this.time) * 1.5, mc.z + Math.sin(b.ang) * R);
      b.vel.subVectors(want, b.pos).multiplyScalar(1.6);
      b.pos.addScaledVector(b.vel, dt);
      const lookAt = tgt ? tgt.pos : mc; b.yaw = lerpAngle(b.yaw, Math.atan2(lookAt.x - b.pos.x, lookAt.z - b.pos.z), Math.min(1, dt * 3));
      if (tgt && b.fireT <= 0) { b.fireT = rage ? 1.3 : 2.1; this.bossFire(b, tgt, rage ? 3 : 1); }
      if (b.pt > (rage ? 6 : 9) && tgt) { b.phase = 'dive'; b.pt = 0; b.diveTo = tgt.pos.clone(); b.play('move'); this.sound.roar(); }
    } else if (b.phase === 'dive') {
      const want = b.diveTo.clone(); want.y += 1.2;
      _v.subVectors(want, b.pos); const d = _v.length();
      b.pos.addScaledVector(_v.normalize(), Math.min(d, dt * (rage ? 26 : 21)));
      b.yaw = lerpAngle(b.yaw, Math.atan2(want.x - b.pos.x, want.z - b.pos.z), Math.min(1, dt * 6));
      if (d < 2.5 || b.pt > 2.4) {
        b.phase = 'slam'; b.pt = 0; b.play('attack', 0.05); this.shake(0.7); this.sound.smash();
        this.fx.emit(b.pos.x, b.pos.y - 1, b.pos.z, 50, { colors: ['#3b3342', '#dc7d45', '#82797f'], speed: 9, up: 6, size: 0.3, life: 1, gravity: 20 });
        for (const p of alive) { const dd = p.pos.distanceTo(b.pos); if (dd < 6.5) this.hostHitPlayer(p, b.dmg + 8, b, (p.pos.x - b.pos.x) / (dd || 1), (p.pos.z - b.pos.z) / (dd || 1)); }
        this.broadcast({ t: 'bslam', p: [r2(b.pos.x), r2(b.pos.y), r2(b.pos.z)] });
      }
    } else if (b.phase === 'slam') {
      b.vel.set(0, 0, 0);
      if (b.pt > (rage ? 1.4 : 2.2)) { b.phase = 'circle'; b.pt = 0; b.ang = Math.atan2(b.pos.z - mc.z, b.pos.x - mc.x); b.play('idle'); }
    }
    b.state = b.phase === 'slam' ? 'attack' : 'chase';
  }
  bossFire(b, tgt, n) {
    for (let i = 0; i < n; i++) {
      const o = b.pos.clone(); o.y += 1.5;
      const aim = tgt.pos.clone(); aim.x += (Math.random() - 0.5) * (i ? 8 : 2); aim.z += (Math.random() - 0.5) * (i ? 8 : 2);
      const T = 1.3, v = new THREE.Vector3((aim.x - o.x) / T, (aim.y - o.y) / T + 0.5 * 18 * T, (aim.z - o.z) / T);
      const m = { t: 'fb', p: [r2(o.x), r2(o.y), r2(o.z)], v: [r2(v.x), r2(v.y), r2(v.z)], dmg: b.dmg };
      this.spawnFireball(m); this.broadcast(m);
    }
    this.sound.monster('dragon');
  }
  spawnFireball(m) {
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 0), new THREE.MeshBasicMaterial({ color: pal('#dc7d45') }));
    mesh.position.set(...m.p); this.scene.add(mesh);
    this.projectiles.push({ mesh, v: new THREE.Vector3(...m.v), dmg: m.dmg, t: 0 });
  }
  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const f = this.projectiles[i]; f.t += dt; f.v.y -= 18 * dt; f.mesh.position.addScaledVector(f.v, dt); f.mesh.rotation.x += dt * 8;
      this.fx.fire(f.mesh.position.x, f.mesh.position.y, f.mesh.position.z, 2);
      const p = f.mesh.position, g = this.world.height(p.x, p.z);
      if (p.y <= g + 0.3 || f.t > 4) {
        this.fx.emit(p.x, g + 0.3, p.z, 40, { colors: ['#dc7d45', '#f0b65a', '#b34a37', '#3b3342'], speed: 7, up: 6, size: 0.25, life: 0.9, gravity: 14 });
        this.sound.smash();
        const pl = this.player, d = Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z);
        if (d < 3.2 && Math.abs(pl.pos.y - g) < 3) this.hurtLocal(f.dmg, { def: { name: 'dragonfire' } }, (pl.pos.x - p.x) / (d || 1), (pl.pos.z - p.z) / (d || 1), 'dragonfire');
        f.mesh.removeFromParent(); f.mesh.geometry.dispose(); this.projectiles.splice(i, 1);
      }
    }
  }
  bossDefeated() {
    this.save.boss = true; this.persist();
    this.ui.bossBar(null);
    this.ui.banner('THE MAW IS QUIET', 'Rip its wings. The sky is yours.', 5000);
    this.sound.heart();
  }

  // ---------- creatures ----------
  updateCreatures(dt, menu) {
    const players = menu ? [] : this.playerList();
    let danger = this.boss && !this.boss.dead ? 1 : 0;
    for (const cr of this.creatures.values()) {
      if (!menu && !cr.dead && (cr.state === 'chase' || cr.state === 'attack') && Math.hypot(cr.pos.x - this.player.pos.x, cr.pos.z - this.player.pos.z) < 18) danger = 1;
      const near = menu ? cr.pos.distanceTo(this.camera.position) < 120 : this.nearAnyPlayer(cr.pos, cr.def.boss ? 200 : 110);
      if (this.isHost) {
        if (near && !cr.dead) cr.think(dt, players);
        if (cr.dead && !cr.def.boss && cr.deadT > 50 && !this.nearAnyPlayer(cr.pos, 35)) this.respawnCreature(cr);
      }
      if ((near || cr.dead) && !cr.butchered) { cr.root.visible = !(cr.dead && cr.deadT > 47); cr.render(dt, this.isHost); }
      else cr.root.visible = false;
      // elites shimmer gold: they're tougher, and they carry a prime cut
      if (!menu && cr.elite && !cr.dead && Math.random() < dt * 6 && (near)) this.fx.emit(cr.pos.x + (Math.random() - 0.5) * cr.radius * 2, cr.pos.y + 0.5 + Math.random() * 1.6, cr.pos.z + (Math.random() - 0.5) * cr.radius * 2, 1, { colors: ['#f7e08a', '#f0b65a'], speed: 0.3, up: 1.2, size: 0.12, life: 0.8, gravity: -0.4, drag: 1 });
      // rippable corpses glint so you know to go hold E on them
      if (!menu && cr.dead && cr.deadT < 44 && cr.def.parts.length && !cr.ripped.has(this.myId) && Math.random() < dt * 5 && this.nearAnyPlayer(cr.pos, 40))
        this.fx.emit(cr.pos.x + (Math.random() - 0.5) * cr.radius * 1.5, cr.pos.y + 0.4 + Math.random() * 0.6, cr.pos.z + (Math.random() - 0.5) * cr.radius * 1.5, 1, { colors: ['#f0b65a', '#f7e08a'], speed: 0.3, up: 1.6, size: 0.1, life: 0.9, gravity: -0.5, drag: 1 });
    }
    this.sound.danger += ((danger || 0) - (this.sound.danger || 0)) * Math.min(1, dt * 0.8);
  }
  respawnCreature(cr) {
    const sp = cr.spawn || { x: cr.home.x, z: cr.home.z, r: 4 };
    let x, z, n = 0; const W = this.world;
    do { const a = Math.random() * 6.28, d = Math.random() * sp.r; x = sp.x + Math.cos(a) * d; z = sp.z + Math.sin(a) * d; n++; } while (n < 20 && (cr.def.swim ? W.height(x, z) > WATER - 1.2 : W.height(x, z) < WATER + 0.3));
    cr.revive(x, z); this.broadcast({ t: 'crev', id: cr.id, x: r2(x), z: r2(z) });
  }
  playerList() {
    const out = [{ id: this.myId, pos: this.player.pos, dead: this.player.dead }];
    for (const [id, r] of this.remotes) out.push({ id, pos: r.pos, dead: r.dead });
    return out;
  }
  nearAnyPlayer(p, d) {
    if (Math.hypot(p.x - this.player.pos.x, p.z - this.player.pos.z) < d) return true;
    for (const r of this.remotes.values()) if (Math.hypot(p.x - r.pos.x, p.z - r.pos.z) < d) return true;
    return false;
  }

  // ---------- visuals ----------
  animateAvatar(dt) {
    const pl = this.player, av = this.avatar;
    const hs = Math.hypot(pl.vel.x, pl.vel.z);
    let base = 'idle', lean = 0;
    if (pl.dead) base = 'death';
    else if (pl.mode === 'swim') base = hs > 0.5 ? 'swim' : 'swimIdle';
    else if (pl.mode === 'climb') { base = 'idle'; lean = -1.05; }
    else if (pl.mode === 'glide' || pl.mode === 'fly') { base = 'glide'; lean = 0.9; }
    else if (!pl.grounded) base = 'air';
    else if (pl.charging) base = 'crouch';
    else if (pl.dash > 0) { base = 'sprint'; lean = 0.35; }
    else if (hs > 0.4) base = pl.sprinting ? 'sprint' : hs > 4 ? 'run' : 'walk';
    if (!pl.dead) av.base(base);
    av.root.position.copy(pl.pos);
    av.root.rotation.y = pl.yaw;
    pl.stoneT = (pl.stoneT || 0) - dt;
    av.update(dt, { partState: pl.partState, lean, ability: pl.abilityAnim > 0, bob: pl.charging ? -pl.charge * 0.25 : 0, stone: pl.stoneT > 0 });
    // footsteps
    if (pl.grounded && hs > 3 && !pl.dead) { this.stepT = (this.stepT || 0) - dt * hs; if (this.stepT <= 0) { this.stepT = 2.2; this.sound.step(); } }
    // tongue rendering
    const show = pl.tongue ? pl.tongue.point : (this.tongueShow && this.tongueShow.t > 0 ? this.tongueShow.to : null);
    if (this.tongueShow) this.tongueShow.t -= dt;
    if (show) {
      const head = av.headBone.getWorldPosition(_v2); head.y += 0.05;
      const mid = _v.addVectors(head, show).multiplyScalar(0.5); this.tongueMesh.position.copy(mid);
      this.tongueMesh.lookAt(show); this.tongueMesh.scale.z = head.distanceTo(show); this.tongueMesh.visible = true;
    } else this.tongueMesh.visible = false;
  }
  updateProps(dt) {
    const t = this.time;
    for (const s of SHRINES) { const h = this.heartObjs[s.id]; if (!h.g.visible) continue; h.g.rotation.y = t * 1.2; h.g.position.y = this.world.heartPos[s.id].y + Math.sin(t * 2) * 0.25; }
    const a = this.world.altar;
    for (const s of SHRINES) { const o = this.altarObjs[s.id]; if (!o.g.visible) continue; const ang = t * 0.8 + o.i * Math.PI / 2; o.g.position.set(a.x + Math.cos(ang) * 1.3, a.y + 0.6 + Math.sin(t * 2 + o.i) * 0.15, a.z + Math.sin(ang) * 1.3); o.g.rotation.y = t * 2; }
    if (this.dome.visible) { this.dome.rotation.y = t * 0.05; this.dome.material.opacity = 0.26 + Math.sin(t * 1.7) * 0.06; }
    // bonfire flames near the camera
    const cp = this.camera.position;
    for (const b of BONFIRES) {
      if (!b.light.intensity && this.mode === 'play') continue;
      if (Math.hypot(b.x - cp.x, b.z - cp.z) > 70) continue;
      if (Math.random() < dt * 30) this.fx.fire(b.x + (Math.random() - 0.5) * 0.6, b.y + 0.5, b.z + (Math.random() - 0.5) * 0.6, 1);
      b.light.intensity = (this.mode === 'menu' || this.save && this.save.bonfires.includes(b.id)) ? 4.5 + Math.sin(t * 13 + b.x) * 0.6 : 0;
    }
  }
  updateCamera(dt) {
    const pl = this.player, cam = this.camera;
    const target = _v.set(pl.pos.x, pl.pos.y + 1.55, pl.pos.z);
    const cp = Math.cos(this.camPitch), dir = _v2.set(Math.sin(this.camYaw) * cp, Math.sin(this.camPitch), Math.cos(this.camYaw) * cp);
    let dist = this.camDist + (pl.mode === 'glide' || pl.mode === 'fly' ? 2 : 0) + (this.boss && !this.boss.dead ? 4 : 0);
    const hit = this.world.raycast(target, dir, dist);
    if (hit) dist = Math.max(1.2, hit.dist - 0.5);
    this.camSmoothDist = this.camSmoothDist == null ? dist : this.camSmoothDist + (dist - this.camSmoothDist) * Math.min(1, dt * (dist < this.camSmoothDist ? 20 : 4));
    cam.position.copy(target).addScaledVector(dir, this.camSmoothDist);
    const floor = this.world.height(cam.position.x, cam.position.z) + 0.5; if (cam.position.y < floor) cam.position.y = floor;
    if (this.shakeAmt > 0) { this.shakeAmt = Math.max(0, this.shakeAmt - dt * 1.8); cam.position.x += (Math.random() - 0.5) * this.shakeAmt; cam.position.y += (Math.random() - 0.5) * this.shakeAmt; }
    // a scripted shot (looking into the fridge) blends over the follow camera
    this.camFocusK = (this.camFocusK || 0) + ((this.camFocus ? 1 : 0) - (this.camFocusK || 0)) * Math.min(1, dt * 6);
    if (this.camFocus) this.camFocusLast = this.camFocus;
    if (this.camFocusK > 0.002 && this.camFocusLast) {
      const f = this.camFocusLast, k = this.camFocusK * this.camFocusK * (3 - 2 * this.camFocusK);
      cam.position.lerp(f.pos, k); cam.lookAt(_v2.copy(target).lerp(f.look, k));
    } else cam.lookAt(target);
    if (this.avatar) this.avatar.root.visible = this.camFocusK < 0.4; // don't stand in our own shot
    const f = this.pr.post.uniforms.flash; f.value = Math.max(0, f.value - dt * 2.5);
    const fov = (this.settings.fov || 60) + (pl.sprinting || pl.dash > 0 || pl.mode === 'glide' || pl.mode === 'fly' ? 8 : 0);
    if (Math.abs(cam.fov - fov) > 0.1) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 5); cam.updateProjectionMatrix(); }
  }
  resize() { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); }

  // ---------- co-op ----------
  sendState(force) {
    if (!this.net) return;
    const p = this.player;
    this.net.send({ t: 'ps', p: [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z)], y: r2(p.yaw), a: this.avatar.baseAnim || 'idle', os: this.avatar.shotName(), ps: p.partState, ab: p.abilityAnim > 0 ? 1 : 0, dead: p.dead ? 1 : 0, eq: this.save.equipped, ch: this.save.char, name: this.save.name, lvl: this.save.level, hp: Math.ceil(p.hp), mhp: p.maxHp, hearts: this.save.hearts.length, tg: p.tongue ? p.tongue.point.toArray().map(r2) : null });
  }
  netTick(dt) {
    if (!this.net) return;
    this.sendT -= dt; if (this.sendT <= 0) { this.sendT = 1 / 12; this.sendState(); }
    if (this.isHost) {
      this.csT -= dt;
      if (this.csT <= 0) {
        this.csT = 1 / 9;
        const snaps = [];
        for (const cr of this.creatures.values()) if (!cr.dead && this.nearAnyPlayer(cr.pos, cr.def.boss ? 220 : 120)) snaps.push(cr.snap());
        this.net.send({ t: 'cs', s: snaps });
      }
    }
  }
  // Messages from other players. The server already drops unknown types and world updates that
  // didn't come from the host; we check again here and clean every field before using it.
  onNet(m) {
    if (!m || typeof m.t !== 'string') return;
    const net = this.net, fromHost = !!net && m.from === net.hostId;
    if (HOST_ONLY.has(m.t) && !fromHost) return;
    const cr = (k) => (typeof k === 'string' && k.length < 24 ? this.creatures.get(k) : undefined);
    switch (m.t) {
      case 'ps': if (typeof m.from === 'string' && m.from !== this.myId) this.remoteState(m); break;
      // chat only ever comes from the server (players can't send this type through the relay); check it anyway
      case 'chat': {
        if (typeof m.m !== 'string' || typeof m.from !== 'string' || this.ui.muted.has(m.from)) break;
        const text = m.m.replace(/[\p{C}]/gu, '').slice(0, 160); if (!text.trim()) break;
        this.ui.chatLine((net && net.names && net.names[m.from]) || cleanName(m.name), text, m.from === this.myId); break;
      }
      case 'chatno': if (typeof m.msg === 'string') this.ui.chatSys(m.msg.replace(/[\p{C}]/gu, '').slice(0, 120)); break;
      case 'joined': this.ui.toast(`${esc(cleanName(m.name))} joined`, 'good', 2500); this.setRoster(m.roster); if (this.isHost) { this.sendWorld(m.id); this.hut.sendSnap(m.id); } break;
      case 'left': this.removeRemote(m.id); this.setRoster(m.roster); delete this.hut.hands[m.id]; if (net) net.hostId = m.host;
        if (m.host === this.myId && !this.isHost) { this.isHost = true; net.isHost = true; this.hut.becameHost(this.save); this.ui.toast('You are now the host · the Gut Hut is yours', 'tip', 3000); } break;
      case 'rs': this.hut.applySnap(m); break;
      case 'butch': { const c = cr(m.id); if (c && c.dead) this.vanishCorpse(c); break; }
      case 'shot': { const p = vec3(m.p), v = vec3(m.v, 40); if (p && v && typeof m.from === 'string' && this.remotes.has(m.from)) { this.spawnCleaver(p, v, false); const r = this.remotes.get(m.from); if (r && r.pos.distanceTo(this.player.pos) < 40) this.sound.cleaver(); } break; }
      case 'ra': if (this.isHost && typeof m.from === 'string' && this.remotes.has(m.from)) this.hut.apply(m.from, m); break;
      case 'rev': if (m.to && m.to !== this.myId) break; this.hut.onEvent(m); break;
      case 'cs': if (!this.isHost && Array.isArray(m.s)) for (const sn of m.s.slice(0, 400)) { if (!Array.isArray(sn)) continue; const c = cr(sn[0]); if (c && !c.dead) c.applySnap(sn); } break;
      case 'hit': if (this.isHost) { const c = cr(m.id); if (c && !c.dead) { this.hostDamage(c, int(m.dmg, 0, 200), m.from, { kx: num(m.kx, -10, 10), kz: num(m.kz, -10, 10), poison: m.poison ? 1 : 0, kb: num(m.kb, 0, 5) }); c.flash = 0.1; } } break;
      case 'scare': if (this.isHost) { const c = cr(m.id); if (c) this.hostScare(c, { x: num(m.x, -5000, 5000), z: num(m.z, -5000, 5000) }); } break;
      case 'cdie': { const c = cr(m.id), p = vec3(m.p); if (c && !c.dead && p) { c.pos.set(...p); c.die(); this.onCreatureDied(c, m.by); } break; }
      case 'crev': { const c = cr(m.id); if (c) c.revive(num(m.x, -5000, 5000), num(m.z, -5000, 5000)); break; }
      case 'hurt': if (m.to === this.myId) this.hurtLocal(int(m.dmg, 0, 150), cr(m.by) || { def: { name: 'something' } }, num(m.dx, -1, 1), num(m.dz, -1, 1)); break;
      case 'boulder': { const b = this.world.boulders.find(x => x.id === m.id); if (b && !b.col.dead) { b.col.dead = true; b.mesh.visible = false; this.fx.emit(b.x, b.y + 1.5, b.z, 40, { colors: ['#82797f', '#5a5260'], speed: 8, up: 8, size: 0.35, life: 1.2, gravity: 22 }); this.sound.smash(); } break; }
      case 'world':
        if (m.to && m.to !== this.myId) break;
        for (const d of (Array.isArray(m.dead) ? m.dead : []).slice(0, 400)) { if (!Array.isArray(d)) continue; const c = cr(d[0]), p = vec3(d.slice(1, 4)); if (c && !c.dead && p) { c.pos.set(...p); c.die(); c.deadT = num(d[4], 0, 600); } }
        for (const id of (Array.isArray(m.boulders) ? m.boulders : []).slice(0, 400)) { const b = this.world.boulders.find(x => x.id === id); if (b) { b.col.dead = true; b.mesh.visible = false; } }
        if (m.boss && !this.boss) this.spawnBoss(true); if (m.bossDead && this.boss) { this.boss.hp = 0; this.boss.die(); } break;
      case 'boss': if (!this.boss) this.spawnBoss(true); break;
      case 'fb': { const p = vec3(m.p), v = vec3(m.v, 80); if (p && v && this.projectiles.length < 40) this.spawnFireball({ p, v, dmg: int(m.dmg, 0, 80) }); break; }
      case 'bslam': { const p = vec3(m.p); if (!p) break; this.shake(0.6); this.sound.smash(); this.fx.emit(p[0], p[1] - 1, p[2], 40, { colors: ['#3b3342', '#dc7d45'], speed: 9, up: 6, size: 0.3, life: 1, gravity: 20 }); break; }
    }
  }
  say(text) {
    const t = Array.from(String(text).replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim()).slice(0, 120).join(''); if (!t) return;
    if (!this.net) { this.ui.chatSys('Chat reaches other chefs when you play online.'); return; }
    this.net.send({ t: 'chat', m: t });
  }
  setRoster(list) {
    const clean = (Array.isArray(list) ? list : []).slice(0, 8).map(p => ({ id: String(p && p.id || ''), name: cleanName(p && p.name), host: !!(p && p.host) }));
    if (this.net) { this.net.roster = clean; this.net.names = Object.fromEntries(clean.map(p => [p.id, p.name])); }
    this.ui.roster(clean, this.myId);
  }
  sendWorld(to) { this.net.send({ t: 'world', to, boulders: this.world.boulders.filter(b => b.col.dead).map(b => b.id), dead: [...this.creatures.values()].filter(c => c.dead && !c.def.boss).map(c => [c.id, r2(c.pos.x), r2(c.pos.y), r2(c.pos.z), Math.round(c.deadT)]), boss: !!this.boss, bossDead: !!(this.boss && this.boss.dead) }); }
  remoteState(m) {
    const p = vec3(m.p); if (!p) return;
    const name = (this.net && this.net.names && this.net.names[m.from]) || cleanName(m.name);
    const ch = charOf(m.ch).id, eq = m.eq && typeof m.eq === 'object' ? m.eq : {};
    let r = this.remotes.get(m.from);
    if (!r) {
      if (this.remotes.size >= 7) return;
      const av = new Avatar(this.lib, ch); this.scene.add(av.root);
      r = { avatar: av, pos: new THREE.Vector3(...p), tp: new THREE.Vector3(...p), yaw: num(m.y, -10, 10), ty: num(m.y, -10, 10), eq: {}, name };
      r.tag = this.makeTag(name); this.scene.add(r.tag);
      this.remotes.set(m.from, r);
    }
    r.tp.set(...p); r.ty = num(m.y, -10, 10); r.anim = typeof m.a === 'string' ? m.a.slice(0, 24) : 'idle'; r.ps = typeof m.ps === 'string' ? m.ps.slice(0, 12) : 'idle'; r.ab = m.ab ? 1 : 0; if (r.dead && !m.dead) r.avatar.revive(); r.dead = !!m.dead;
    r.level = int(m.lvl, 1, 999, 1); r.mhp = int(m.mhp, 1, 9999, 100); r.hp = int(m.hp, 0, r.mhp); r.hearts = int(m.hearts, 0, 4); r.tg = vec3(m.tg);
    if (r.avatar.char !== ch) r.avatar.setChar(ch);
    for (const s of SLOTS) { const want = own(PARTS, eq[s]) && PARTS[eq[s]].slot === s ? eq[s] : null; if ((r.avatar.ids()[s] || null) !== want) r.avatar.setPart(s, want); }
    const os = typeof m.os === 'string' ? m.os.slice(0, 24) : null;
    if (os && os !== r.lastOs) r.avatar.play(os);
    r.lastOs = os;
    if (name !== r.name) { r.name = name; r.tag.removeFromParent(); r.tag = this.makeTag(name); this.scene.add(r.tag); }
    this.updateSeal();
  }
  removeRemote(id) { const r = this.remotes.get(id); if (!r) return; r.avatar.dispose(); r.tag.removeFromParent(); this.remotes.delete(id); }
  updateRemotes(dt) {
    for (const r of this.remotes.values()) {
      const k = Math.min(1, dt * 14);
      r.pos.lerp(r.tp, k); r.yaw = lerpAngle(r.yaw, r.ty, k);
      r.avatar.root.position.copy(r.pos); r.avatar.root.rotation.y = r.yaw;
      if (r.anim) r.avatar.base(r.anim);
      const lean = r.ps === 'glide' ? 0.9 : r.ps === 'climb' ? -1.05 : 0;
      r.avatar.update(dt, { partState: r.ps || 'idle', ability: !!r.ab, lean });
      r.tag.position.set(r.pos.x, r.pos.y + 2.35, r.pos.z);
    }
  }
  makeTag(name) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 24; const g = c.getContext('2d');
    g.font = '16px "Pixelify Sans", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#120e16'; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) g.fillText(name, 64 + dx, 12 + dy);
    g.fillStyle = '#f1ead2'; g.fillText(name, 64, 12);
    const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true })); s.scale.set(2.4, 0.45, 1); return s;
  }
}
