// Monsters: definitions, spawning, AI (runs on the host), and rendering (everyone).
import * as THREE from 'three';
import { WATER, P, SHRINES } from './world.js';
import { mulberry32, clamp } from './noise.js';

// size = longest dimension (m). parts = what you can rip off the corpse.
export const CREATURES = {
  slime: { name: 'Slime', model: 'slime', size: 1.0, hp: 22, dmg: 6, speed: 2.6, xp: 8, aggro: 9, range: 1.3, r: 0.5, hop: true, parts: ['slime_body'], clips: { idle: 'Idle', move: 'Walk', attack: 'Bite_Front', hit: 'HitRecieve', die: 'Death' } },
  frog: { name: 'Frog', model: 'frog', size: 1.25, hp: 30, dmg: 8, speed: 4.2, xp: 14, aggro: 8, range: 1.6, r: 0.55, hop: true, parts: ['frog_legs', 'frog_head'], clips: { idle: 'Frog_Idle', move: 'Frog_Jump', attack: 'Frog_Attack', die: 'Frog_Death' } },
  wasp: { name: 'Wasp', model: 'wasp', size: 1.15, hp: 26, dmg: 9, speed: 5.2, xp: 16, aggro: 13, range: 1.7, r: 0.5, fly: 2.2, parts: ['wasp_wings', 'wasp_sting'], clips: { idle: 'Wasp_Flying', move: 'Wasp_Flying', attack: 'Wasp_Attack', die: 'Wasp_Death' } },
  stag: { name: 'Stag', model: 'stag', size: 2.6, hp: 90, dmg: 16, speed: 7, xp: 45, aggro: 0, range: 2.3, r: 0.9, neutral: true, parts: ['stag_antlers'], clips: { idle: 'Idle', walk: 'Walk', move: 'Gallop', attack: 'Attack_Headbutt', hit: 'Idle_HitReact_Left', die: 'Death' } },
  wolf: { name: 'Wolf', model: 'wolf', size: 1.7, hp: 55, dmg: 12, speed: 7.4, xp: 30, aggro: 16, range: 1.9, r: 0.6, parts: ['wolf_legs', 'wolf_head', 'wolf_tail'], clips: { idle: 'Idle', walk: 'Walk', move: 'Gallop', attack: 'Attack', hit: 'Idle_HitReact_Left', die: 'Death' } },
  spider: { name: 'Spider', model: 'spider', size: 2.1, hp: 65, dmg: 14, speed: 5.6, xp: 34, aggro: 12, range: 2.0, r: 0.9, parts: ['spider_legs'], clips: { idle: 'Spider_Idle', move: 'Spider_Walk', attack: 'Spider_Attack', die: 'Spider_Death' } },
  bat: { name: 'Bat', model: 'bat', size: 1.4, hp: 24, dmg: 8, speed: 6.2, xp: 18, aggro: 14, range: 1.6, r: 0.5, fly: 3.0, parts: ['bat_wings'], clips: { idle: 'Bat_Flying', move: 'Bat_Flying', attack: 'Bat_Attack', hit: 'Bat_Hit', die: 'Bat_Death' } },
  fish: { name: 'Fish', model: 'fish', size: 0.9, hp: 14, dmg: 0, speed: 3.6, xp: 10, aggro: 0, range: 0, r: 0.4, swim: true, timid: true, parts: ['fish_tail'], clips: { idle: 'Swim', move: 'Swim' } },
  goleling: { name: 'Goleling', model: 'goleling', size: 1.6, hp: 50, dmg: 13, speed: 5.5, xp: 32, aggro: 15, range: 1.8, r: 0.6, fly: 2.6, parts: ['goleling_head'], clips: { idle: 'Flying_Idle', move: 'Fast_Flying', attack: 'Headbutt', hit: 'HitReact', die: 'Death' } },
  dragon: { name: 'The Maw Wyrm', model: 'dragon', size: 9, hp: 1400, dmg: 22, speed: 9, xp: 600, aggro: 60, range: 4.5, r: 2.6, fly: 11, boss: true, parts: ['dragon_wings'], clips: { idle: 'Flying_Idle', move: 'Fast_Flying', attack: 'Headbutt', hit: 'HitReact', die: 'Death' } },
};
export const TYPES = Object.keys(CREATURES);

// Where they live. lvl scales hp/dmg.
export const SPAWNS = [
  { type: 'slime', x: -14, z: 42, r: 22, n: 5, lvl: 1 }, { type: 'slime', x: -30, z: -20, r: 25, n: 4, lvl: 1 },
  { type: 'frog', x: P.pond.x, z: P.pond.z, r: 12, n: 4, lvl: 1 }, { type: 'frog', x: 80, z: -40, r: 18, n: 3, lvl: 2 },
  { type: 'wasp', x: -20, z: -120, r: 35, n: 6, lvl: 2 }, { type: 'wasp', x: 40, z: -150, r: 30, n: 4, lvl: 3 },
  { type: 'stag', x: 50, z: -80, r: 30, n: 2, lvl: 3 }, { type: 'stag', x: -60, z: -110, r: 30, n: 2, lvl: 3 },
  { type: 'fish', x: 92, z: -10, r: 14, n: 4, lvl: 1 }, { type: 'fish', x: 120, z: -60, r: 14, n: 3, lvl: 1 },
  { type: 'wolf', x: -20, z: 120, r: 30, n: 3, lvl: 4 }, { type: 'wolf', x: 40, z: 170, r: 30, n: 3, lvl: 5 },
  { type: 'spider', x: -80, z: 110, r: 30, n: 3, lvl: 4 }, { type: 'spider', x: -40, z: 195, r: 25, n: 2, lvl: 5 },
  { type: 'bat', x: -70, z: 30, r: 26, n: 4, lvl: 3 }, { type: 'bat', x: -150, z: 60, r: 30, n: 3, lvl: 5 },
  { type: 'wolf', x: -190, z: 0, r: 40, n: 3, lvl: 6 }, { type: 'slime', x: -175, z: 70, r: 30, n: 4, lvl: 5 },
  { type: 'goleling', x: P.maw.x - 30, z: P.maw.z - 30, r: 28, n: 4, lvl: 7 },
];

const CLIP_CODES = ['idle', 'walk', 'move', 'attack', 'hit', 'die'];
const _v = new THREE.Vector3();

export class Creature {
  constructor(game, id, type, x, z, opts = {}) {
    const def = CREATURES[type];
    this.game = game; this.id = id; this.type = type; this.def = def;
    this.lvl = opts.lvl || 1; this.elite = !!opts.elite;
    const mult = 1 + (this.lvl - 1) * 0.35;
    this.maxHp = Math.round(def.hp * mult * (this.elite ? 3.2 : 1)); this.hp = this.maxHp;
    this.dmg = Math.round(def.dmg * (1 + (this.lvl - 1) * 0.22) * (this.elite ? 1.5 : 1));
    this.home = new THREE.Vector3(x, 0, z); this.leash = opts.leash || 40;
    this.pos = new THREE.Vector3(x, game.world.height(x, z), z); this.vel = new THREE.Vector3();
    this.yaw = Math.random() * Math.PI * 2; this.state = 'idle'; this.t = Math.random() * 3; this.target = null;
    this.atkT = 0; this.cool = 0; this.stun = 0; this.poison = 0; this.poisonBy = null; this.provoked = false;
    this.dead = false; this.deadT = 0; this.ripped = new Set(); this.respawnAt = 0; this.spawn = opts.spawn || null;
    this.anim = 'idle'; this.hopT = 0; this.flyBob = Math.random() * 6;
    // visuals
    const lib = game.lib;
    this.root = new THREE.Group();
    this.model = lib.clone(def.model);
    const s = game.creatureScale(type) * (this.elite ? 1.6 : 1) * (def.boss ? 1 : 1);
    this.model.scale.multiplyScalar(s);
    this.root.add(this.model);
    this.model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = !def.boss; if (o.material) { o.material = o.material.clone(); o.userData.base = o.material.emissive ? o.material.emissive.clone() : null; } } });
    this.mixer = new THREE.AnimationMixer(this.model); this.actions = {};
    for (const [k, n] of Object.entries(def.clips)) {
      const c = lib.clip(def.model, n); if (!c) continue;
      const a = this.mixer.clipAction(c);
      if (k === 'attack' || k === 'hit' || k === 'die') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      this.actions[k] = a;
    }
    this.cur = null; this.play('idle');
    this.mixer.update(Math.random());
    this.flash = 0;
    this.radius = def.r * (this.elite ? 1.6 : 1);
    game.scene.add(this.root);
    // net interpolation targets
    this.np = this.pos.clone(); this.nyaw = this.yaw;
  }
  play(k, fade = 0.2) {
    if (this.dead && k !== 'die') return; // corpses stay corpses (a late 'hit' used to restart the flying loop)
    const a = this.actions[k] || (k === 'walk' && this.actions.move) || (k === 'hit' && null) || this.actions.idle; if (!a) return;
    this.anim = k;
    if (a === this.cur && (k !== 'attack' && k !== 'hit')) return;
    a.reset(); a.play(); if (this.cur && this.cur !== a) a.crossFadeFrom(this.cur, fade, false);
    if (k === 'move' || k === 'walk') a.timeScale = this.def.hop ? 1.4 : 1;
    this.cur = a;
  }
  get alive() { return !this.dead; }
  // ---- host-side brain ----
  think(dt, players) {
    const def = this.def, W = this.game.world;
    if (this.dead) return;
    this.t -= dt; this.cool -= dt; this.stun -= dt;
    if (this.poison > 0) { this.poison -= dt; this.poisonTick = (this.poisonTick || 0) - dt; if (this.poisonTick <= 0) { this.poisonTick = 0.6; this.game.hostDamage(this, Math.round(3 + this.game.lvlOf(this.poisonBy) * 0.6), this.poisonBy, { dot: true }); if (this.dead) return; } }
    // pick target
    let best = null, bd = 1e9;
    for (const p of players) {
      if (p.dead || p.ghost || (this.game.hut && this.game.hut.safe(p.pos))) continue; // nobody fights in the restaurant
      const d = Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z);
      const ag = (def.neutral || def.timid) && !this.provoked ? 0 : (def.aggro * (this.elite ? 1.4 : 1));
      if (d < ag && d < bd && Math.abs(p.pos.y - this.pos.y) < 14) { best = p; bd = d; }
      if (def.timid && d < 7 && d < bd) { best = p; bd = d; }
    }
    const homeD = Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z);
    if (homeD > this.leash) { best = null; this.provoked = false; }
    if (this.state === 'attack') {
      this.atkT -= dt;
      if (!this.hitDone && this.atkT < this.atkLen * 0.45) {
        this.hitDone = true;
        const p = this.target;
        if (p && !p.dead) {
          const dx = p.pos.x - this.pos.x, dz = p.pos.z - this.pos.z, d = Math.hypot(dx, dz);
          if (d < def.range * (this.elite ? 1.4 : 1) + 0.6 && Math.abs(p.pos.y - (this.pos.y + (def.fly ? -def.fly * 0.6 : 0))) < 3) this.game.hostHitPlayer(p, this.dmg, this, dx / (d || 1), dz / (d || 1));
        }
      }
      if (this.atkT <= 0) { this.state = 'chase'; this.cool = 0.7 + Math.random() * 0.6; }
      this.vel.multiplyScalar(0.8);
    } else if (this.stun > 0) {
      this.vel.multiplyScalar(0.9);
    } else if (best && def.timid) {
      this.state = 'flee'; const dx = this.pos.x - best.pos.x, dz = this.pos.z - best.pos.z, d = Math.hypot(dx, dz) || 1;
      this.steer(dx / d, dz / d, def.speed * 1.3, dt);
    } else if (best) {
      this.state = 'chase'; this.target = best;
      const dx = best.pos.x - this.pos.x, dz = best.pos.z - this.pos.z, d = Math.hypot(dx, dz) || 1;
      const reach = def.range * (this.elite ? 1.4 : 1);
      if (d < reach && this.cool <= 0) {
        this.state = 'attack'; this.hitDone = false;
        const a = this.actions.attack; this.atkLen = a ? Math.min(1.2, a.getClip().duration) : 0.8; this.atkT = this.atkLen + 0.15;
        this.yaw = Math.atan2(dx, dz); this.play('attack', 0.1); this.vel.set(0, 0, 0);
        this.game.hostEvent({ k: 'catk', id: this.id });
      } else if (d > reach * 0.8) this.steer(dx / d, dz / d, def.speed * (this.elite ? 1.1 : 1), dt);
      else this.vel.multiplyScalar(0.8);
    } else {
      // wander / go home
      this.state = 'idle';
      if (homeD > this.leash * 0.6) { const dx = this.home.x - this.pos.x, dz = this.home.z - this.pos.z, d = Math.hypot(dx, dz) || 1; this.steer(dx / d, dz / d, def.speed * 0.6, dt); }
      else if (this.t <= 0) { this.t = 2 + Math.random() * 4; this.wander = Math.random() < 0.55 ? Math.random() * Math.PI * 2 : null; }
      if (this.wander != null && homeD <= this.leash * 0.6) this.steer(Math.sin(this.wander), Math.cos(this.wander), def.speed * 0.35, dt);
      else if (homeD <= this.leash * 0.6) this.vel.multiplyScalar(0.85);
    }
    this.integrate(dt);
  }
  steer(dx, dz, speed, dt) {
    const def = this.def;
    if (def.hop) { // move in bursts
      this.hopT -= dt;
      if (this.hopT <= 0) { this.hopT = 0.75; this.vel.x = dx * speed * 1.6; this.vel.z = dz * speed * 1.6; this.hopUp = 1; }
      else { this.vel.x *= 0.93; this.vel.z *= 0.93; }
    } else { const k = Math.min(1, dt * 6); this.vel.x += (dx * speed - this.vel.x) * k; this.vel.z += (dz * speed - this.vel.z) * k; }
    this.yaw = lerpAngle(this.yaw, Math.atan2(dx, dz), Math.min(1, dt * 8));
  }
  integrate(dt) {
    const def = this.def, W = this.game.world;
    const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    const gh = W.height(nx, nz);
    let okMove = true;
    if (def.swim) okMove = gh < WATER - 0.9;
    else if (!def.fly) okMove = gh > WATER - 0.4 && gh - W.height(this.pos.x, this.pos.z) < 1.0;
    if (okMove) { this.pos.x = nx; this.pos.z = nz; } else { this.vel.x *= -0.3; this.vel.z *= -0.3; this.wander = this.wander != null ? this.wander + Math.PI : null; }
    if (!def.fly && !def.swim) { _v.set(this.pos.x, this.pos.y, this.pos.z); W.collide(_v, this.radius, 1.5); this.pos.x = _v.x; this.pos.z = _v.z; }
    const g = def.swim ? WATER - 0.55 : W.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.5);
    if (def.fly) {
      this.flyBob += dt * 2;
      let want = g + def.fly + Math.sin(this.flyBob) * 0.4;
      // swoop down to head height when closing in, so you can actually punch them
      if (this.target && !def.boss && (this.state === 'chase' || this.state === 'attack')) {
        const d = Math.hypot(this.target.pos.x - this.pos.x, this.target.pos.z - this.pos.z);
        if (d < 9) want = THREE.MathUtils.lerp(this.target.pos.y + 1.1, want, Math.max(0, (d - 2.5) / 6.5));
      }
      this.pos.y += (want - this.pos.y) * Math.min(1, dt * 3);
    } else if (def.hop) {
      this.hopUp = Math.max(0, (this.hopUp || 0) - dt * 2.2);
      this.pos.y = g + Math.sin(this.hopUp * Math.PI) * 0.9;
    } else this.pos.y = g;
  }
  // ---- visuals (everyone) ----
  render(dt, host) {
    if (!host && !this.dead) { // interpolate network state
      const k = Math.min(1, dt * 12);
      this.pos.lerp(this.np, k); this.yaw = lerpAngle(this.yaw, this.nyaw, k);
    }
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    if (!this.dead && this.state !== 'attack' && this.anim !== 'hit') {
      const sp = Math.hypot(this.vel.x, this.vel.z);
      this.play(sp > 0.6 ? (sp > this.def.speed * 0.6 || !this.actions.walk ? 'move' : 'walk') : 'idle');
    }
    if (!this.dead && this.anim === 'hit' && this.cur && !this.cur.isRunning()) this.play('idle');
    this.mixer.update(dt);
    if (this.flash > 0) this.flash -= dt;
    const on = this.flash > 0, pois = this.poison > 0;
    this.model.traverse(o => { if (o.isMesh && o.material.emissive) o.material.emissive.setRGB(on ? 1 : pois ? 0.1 : 0, on ? 1 : pois ? 0.35 : 0, on ? 1 : pois ? 0.05 : 0); });
    if (this.dead) {
      this.deadT += dt;
      // fliers drop out of the sky instead of snapping to the floor
      if (this.def.fly && !this.def.boss) {
        const gy = this.game.world.groundAt(this.pos.x, this.pos.z, this.pos.y) + 0.05;
        if (this.pos.y > gy) { this.fallV = (this.fallV || 0) + 22 * dt; this.pos.y = Math.max(gy, this.pos.y - this.fallV * dt); this.root.position.y = this.pos.y; if (this.pos.y === gy) this.game.fx && this.game.fx.emit(this.pos.x, gy + 0.1, this.pos.z, 8, { colors: ['#8a7f88', '#61412d'], speed: 1.5, up: 1, size: 0.12, life: 0.5, gravity: 6 }); }
      }
      // corpse sinks once picked clean / after a while
      if (this.deadT > 44) this.root.position.y -= Math.min(2, (this.deadT - 44) * 0.5);
    }
  }
  die() {
    this.dead = true; this.deadT = 0; this.vel.set(0, 0, 0); this.state = 'dead'; this.fallV = 0; this.butchered = false;
    if (this.def.boss) this.pos.y = this.game.world.groundAt(this.pos.x, this.pos.z, this.pos.y);
    if (this.def.swim) this.pos.y = WATER - 0.2;
    if (this.cur) this.cur.fadeOut(0.1);
    for (const [k, x] of Object.entries(this.actions)) if (k !== 'die') x.stop();
    const a = this.actions.die; if (a) { a.reset().setEffectiveWeight(1).play(); this.cur = a; this.anim = 'die'; }
  }
  revive(x, z) {
    this.dead = false; this.hp = this.maxHp; this.ripped.clear(); this.provoked = false; this.poison = 0;
    this.pos.set(x, this.game.world.height(x, z), z); this.np.copy(this.pos); this.state = 'idle';
    if (this.actions.die) this.actions.die.stop();
    this.cur = null; this.butchered = false; this.play('idle'); this.root.visible = true;
  }
  dispose() { this.root.removeFromParent(); this.mixer.stopAllAction(); }
  snap() { return [this.id, Math.round(this.pos.x * 100) / 100, Math.round(this.pos.y * 100) / 100, Math.round(this.pos.z * 100) / 100, Math.round(this.yaw * 100) / 100, CLIP_CODES.indexOf(this.anim), Math.ceil(this.hp), Math.round(this.vel.x * 10) / 10, Math.round(this.vel.z * 10) / 10, this.poison > 0 ? 1 : 0]; }
  applySnap(s) {
    const f = (v, lim) => { v = +v; return Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0; };
    this.np.set(f(s[1], 5000), f(s[2], 5000), f(s[3], 5000)); this.nyaw = f(s[4], 10);
    const anim = CLIP_CODES[s[5] | 0];
    if ((anim === 'attack' || anim === 'hit') && this.anim !== anim) this.play(anim, 0.1);
    this.hp = Math.max(0, f(s[6], 1e5)); this.vel.x = f(s[7], 60); this.vel.z = f(s[8], 60); this.poison = s[9] ? 1 : 0;
    if (anim === 'attack') this.state = 'attack'; else if (this.state === 'attack' && anim !== 'attack') this.state = 'chase';
  }
}

export function lerpAngle(a, b, t) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; }

// Build the island's population (deterministic ids so clients agree).
export function populate(game) {
  const out = []; const r = mulberry32(31337); let n = 0;
  const W = game.world;
  for (const sp of SPAWNS) {
    for (let i = 0; i < sp.n; i++) {
      let x, z, tries = 0;
      do { const a = r() * Math.PI * 2, d = Math.sqrt(r()) * sp.r; x = sp.x + Math.cos(a) * d; z = sp.z + Math.sin(a) * d; tries++; }
      while (tries < 30 && (CREATURES[sp.type].swim ? W.height(x, z) > WATER - 1.2 : W.height(x, z) < WATER + 0.3));
      // about one in ten is an elite: bigger, tougher, glints gold, carries a prime cut (same picks on every client)
      const elite = sp.type !== 'fish' && r() < 0.1;
      out.push(new Creature(game, 'c' + (n++), sp.type, x, z, { lvl: sp.lvl, spawn: sp, elite }));
    }
  }
  // shrine guardians
  for (const s of SHRINES) {
    const a = 0.7; const x = s.x + Math.cos(a) * 3.5, z = s.z + Math.sin(a) * 3.5;
    out.push(new Creature(game, 'g_' + s.id, s.guard, x, z, { lvl: 5, elite: true, leash: 22, spawn: { x: s.x, z: s.z, r: 4 } }));
  }
  return out;
}
