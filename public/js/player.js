// Local player controller: movement, physics, and every grafted power.
import * as THREE from 'three';
import { WATER } from './world.js';
import { clamp } from './noise.js';
import { lerpAngle } from './creatures.js';
import { ROLL_T } from './avatar.js';

export const PR = 0.38, PH = 1.75;
const GRAV = 26, RUN = 6.4, SPRINT = 9.4, JUMP = 9.2, STEP = 0.6;
const _v = new THREE.Vector3(), _d = new THREE.Vector3();

export class Player {
  constructor(game, avatar) {
    this.game = game; this.avatar = avatar;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.yaw = 0;
    this.grounded = false; this.coyote = 0; this.jumpBuf = 0; this.mode = 'ground';
    this.stamina = 100; this.stamDelay = 0; this.hp = 100; this.maxHp = 100;
    this.charge = 0; this.charging = false; this.flutters = 3; this.atkCd = 0; this.combo = 0; this.abilityCd = 0;
    this.dash = 0; this.tongue = null; this.dead = false; this.deadT = 0; this.invuln = 0; this.hitT = 0;
    this.ripT = 0; this.lastSafe = new THREE.Vector3(); this.airT = 0; this.landT = 0; this.drown = 0;
    this.partState = 'idle'; this.abilityAnim = 0; this.roll = 0; this.rollCd = 0;
  }
  has(stat) { const ids = this.avatar.ids(); for (const s in ids) if (ids[s] && this.game.partDef(ids[s]).stat === stat) return true; return false; }
  tier(stat) { const ids = this.avatar.ids(); for (const s in ids) if (ids[s] && this.game.partDef(ids[s]).stat === stat) return this.game.save.parts[ids[s]] || 1; return 0; }

  update(dt, inp) {
    const W = this.game.world;
    this.atkCd -= dt; this.abilityCd -= dt; this.invuln -= dt; this.hitT -= dt; this.abilityAnim -= dt; this.rollCd -= dt;
    if (this.dead) { this.deadT += dt; this.vel.set(0, 0, 0); return; }
    const p = this.pos, v = this.vel;
    const ground = W.height(p.x, p.z);
    const depth = WATER - ground;
    const inDeep = depth > 1.35 && p.y < WATER - 0.6;
    // ---------- input → desired direction ----------
    let wx = inp.wx, wz = inp.wz; const wl = Math.hypot(wx, wz); if (wl > 1) { wx /= wl; wz /= wl; }
    const legsWolf = this.has('speed'), tailAgile = this.has('agile'); this.bouncy = this.tier('bounce');
    let speed = RUN * (tailAgile ? 1.15 : 1);
    const wantSprint = inp.sprint && wl > 0.1 && this.stamina > 1 && this.grounded;
    if (wantSprint) { speed = legsWolf ? 13.5 + this.tier('speed') : SPRINT * (tailAgile ? 1.1 : 1); this.stamina -= dt * (legsWolf ? 9 : 22); this.stamDelay = 0.7; }
    this.sprinting = wantSprint;
    // ---------- tongue swing ----------
    if (this.tongue) {
      const t = this.tongue; t.t += dt;
      _d.subVectors(t.point, p); _d.y -= 0.8; const dist = _d.length();
      if (dist < 1.6 || t.t > 1.3 || inp.jump) { this.tongue = null; if (inp.jump) v.y = Math.max(v.y, 8); }
      else { _d.normalize(); v.lerp(_d.multiplyScalar(24 + this.tier('tongue') * 3), Math.min(1, dt * 9)); v.y += 2 * dt; }
    }
    // ---------- dash (antlers) ----------
    if (this.dash > 0) {
      this.dash -= dt; const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      v.x = s * 17; v.z = c * 17; this.game.chargeHits(this);
    }
    // ---------- swimming ----------
    if (inDeep && !this.tongue && this.dash <= 0) {
      if (this.mode !== 'swim') { this.game.fx.splash(p.x, WATER, p.z); this.game.sound.splash(); }
      this.mode = 'swim'; this.grounded = false; this.flutters = 3;
      const fish = this.has('swim');
      const sp = fish ? 9.5 + this.tier('swim') * 1.2 : 2.8;
      const k = Math.min(1, dt * 4); v.x += (wx * sp - v.x) * k; v.z += (wz * sp - v.z) * k;
      v.y += ((WATER - 1.15) - p.y) * Math.min(1, dt * 6) * 8 - v.y * Math.min(1, dt * 6);
      if (!fish) { this.stamina -= dt * 14; this.stamDelay = 0.8; }
      if (this.stamina <= 0 && !fish) {
        this.drown += dt;
        if (this.drown > 0.5) { this.drown = 0; this.game.hurtLocal(Math.ceil(this.maxHp * 0.14), null, 0, 0, 'drowning'); }
      }
      if (wl > 0.1) this.yaw = lerpAngle(this.yaw, Math.atan2(wx, wz), Math.min(1, dt * 8));
      p.addScaledVector(v, dt);
      this.collideXZ();
      this.partState = 'swim';
      this.regen(dt);
      return;
    }
    if (this.mode === 'swim') { this.mode = 'air'; if (v.y < 4) v.y = 5.5; }
    this.drown = 0;
    // ---------- roll (C): quick burst, i-frames ----------
    if (inp.roll && this.rollCd <= 0 && this.roll <= 0 && (this.grounded || this.coyote > 0) && this.dash <= 0 && !this.tongue && !this.charging && this.stamina >= 12) {
      this.roll = ROLL_T; this.rollCd = ROLL_T + 0.2; this.stamina -= 18; this.stamDelay = 0.8;
      if (wl > 0.1) this.yaw = Math.atan2(wx, wz);
      this.invuln = Math.max(this.invuln, 0.4);
      this.avatar.play('roll'); this.game.sound.roll(); this.game.fx.dust(p.x, p.y, p.z, 8);
    }
    if (this.roll > 0) {
      this.roll -= dt;
      const sp = (legsWolf ? 9 : 6.5) + 7.5 * Math.max(0, this.roll / ROLL_T), s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      v.x = s * sp; v.z = c * sp;
      if (inp.jump) this.roll = 0; // roll-jump keeps the momentum (and the flip)
    }
    // ---------- horizontal control ----------
    if (this.dash <= 0 && !this.tongue && this.roll <= 0) {
      const accel = this.grounded ? 60 : 16;
      const tx = wx * speed, tz = wz * speed;
      const dvx = tx - v.x, dvz = tz - v.z, dl = Math.hypot(dvx, dvz), m = accel * dt;
      if (this.mode === 'glide' || this.mode === 'fly') { /* handled below */ }
      else if (dl <= m) { v.x = tx; v.z = tz; } else { v.x += dvx / dl * m; v.z += dvz / dl * m; }
      if (wl > 0.1 && this.mode !== 'climb') this.yaw = lerpAngle(this.yaw, Math.atan2(wx, wz), Math.min(1, dt * 14));
    }
    // ---------- jump / legs ----------
    if (inp.jump) this.jumpBuf = 0.14;
    this.jumpBuf -= dt; this.coyote -= dt;
    const frog = this.has('jump');
    if (frog && this.grounded && inp.jumpHeld && this.jumpBuf > 0 && !this.charging) { this.charging = true; this.charge = 0; this.jumpBuf = 0; }
    if (this.charging) {
      this.charge = Math.min(1, this.charge + dt * 1.25);
      v.x *= 0.85; v.z *= 0.85;
      if (!inp.jumpHeld || (!this.grounded && this.coyote <= 0)) {
        const c = this.charge; this.charging = false;
        if (this.grounded || this.coyote > 0) {
          const tb = this.tier('jump');
          v.y = JUMP + 1 + c * (13.5 + tb * 1.5);
          const s = Math.sin(this.yaw), co = Math.cos(this.yaw); const fw = c * (6 + tb);
          v.x += s * fw; v.z += co * fw;
          this.leave(); this.bigJump = true; this.game.sound.leap(c); this.game.fx.dust(p.x, p.y, p.z, 10 + c * 20);
          if (c > 0.6) this.game.shake(0.25);
        }
      }
    } else if (this.jumpBuf > 0 && (this.grounded || this.coyote > 0)) {
      v.y = JUMP + (legsWolf ? 1.4 : 0) + (this.bouncy ? 2.6 : 0);
      if (legsWolf && this.sprinting) { const s = Math.sin(this.yaw), c = Math.cos(this.yaw); v.x += s * 3; v.z += c * 3; }
      this.jumpBuf = 0; this.leave(); this.game.sound.jump();
    } else if (inp.jump && !this.grounded && this.coyote <= 0 && this.mode !== 'climb') {
      // air jump: wasp flutter
      if (this.has('flutter') && this.flutters > 0) { this.flutters--; v.y = 8.4 + this.tier('flutter') * 0.6; this.game.sound.buzz(); this.game.fx.dust(p.x, p.y, p.z, 6); this.abilityAnim = 0.4; }
    }
    if (!inp.jumpHeld && v.y > 3 && this.mode === 'air' && !this.tongue && !this.bigJump && this.airT < 0.3) v.y -= 40 * dt; // short hop
    // ---------- wings ----------
    this.mode = this.grounded ? 'ground' : (this.mode === 'climb' ? 'climb' : 'air');
    if (!this.grounded && inp.jumpHeld && this.airT > 0.2 && !this.tongue && this.dash <= 0) {
      if (this.has('fly')) {
        this.mode = 'fly'; const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
        const fw = wl > 0.1 ? 15 : 4;
        v.x += (s * fw - v.x) * Math.min(1, dt * 3); v.z += (c * fw - v.z) * Math.min(1, dt * 3);
        const lift = p.y > 95 ? 0 : 7 + this.tier('fly') * 0.8;
        v.y += (lift - v.y) * Math.min(1, dt * 2.5);
        if (wl > 0.1) this.yaw = lerpAngle(this.yaw, Math.atan2(wx, wz), Math.min(1, dt * 3));
      } else if (this.has('glide') && v.y < 0) {
        this.mode = 'glide'; const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
        const fw = 11 + this.tier('glide') * 1.2;
        v.x += (s * fw - v.x) * Math.min(1, dt * 2.2); v.z += (c * fw - v.z) * Math.min(1, dt * 2.2);
        v.y = Math.max(v.y, -2.1 + this.tier('glide') * 0.25);
        if (wl > 0.1) this.yaw = lerpAngle(this.yaw, Math.atan2(wx, wz), Math.min(1, dt * 2.6));
      } else if (this.has('flutter') && v.y < -3) { v.y = Math.max(v.y, -5.5); }
    }
    // ---------- gravity ----------
    if (!this.tongue && this.dash <= 0 && this.mode !== 'climb') v.y -= GRAV * dt * (this.mode === 'glide' ? 0.35 : this.mode === 'fly' ? 0 : 1);
    if (this.dash > 0) v.y = Math.max(v.y - GRAV * dt, -4);
    if (!this.grounded && this.mode === 'air' && this.has('fly') && !this.tongue && this.dash <= 0) v.y = Math.max(v.y, -7); // dragon wings spread on the way down
    v.y = Math.max(v.y, -38);
    // ---------- integrate with collision ----------
    const steps = Math.max(1, Math.ceil(Math.hypot(v.x, v.y, v.z) * dt / 0.3));
    const sdt = dt / steps; let climbing = false;
    for (let i = 0; i < steps; i++) climbing = this.step(sdt, wx, wz) || climbing;
    if (climbing) this.mode = 'climb'; else if (this.mode === 'climb') this.mode = this.grounded ? 'ground' : 'air';
    if (this.grounded) { this.flutters = 3; this.airT = 0; this.bigJump = false; if (ground > WATER - 0.2) this.lastSafe.copy(p); } else this.airT += dt;
    // fell into the abyss / off the world
    if (p.y < -16 || Math.hypot(p.x, p.z) > 330) this.game.fellOut();
    // ---------- part state for animation ----------
    const hs = Math.hypot(v.x, v.z);
    this.partState = this.mode === 'climb' ? 'climb' : this.mode === 'glide' || this.mode === 'fly' ? 'glide' : !this.grounded || this.roll > 0 ? 'air' : this.charging ? 'charge' : this.dash > 0 ? 'sprint' : hs > 0.5 ? (this.sprinting ? 'sprint' : 'move') : 'idle';
    this.regen(dt);
  }
  regen(dt) {
    this.stamDelay -= dt;
    if (this.stamDelay <= 0) this.stamina = Math.min(100, this.stamina + dt * 32 * (this.has('agile') ? 1.5 : 1));
    this.stamina = Math.max(0, this.stamina);
  }
  leave() { this.grounded = false; this.coyote = 0; this.airT = 0; this.mode = 'air'; }
  // one physics sub-step. returns true if climbing this step.
  step(dt, wx, wz) {
    const W = this.game.world, p = this.pos, v = this.vel;
    const spider = this.has('climb');
    let climbing = false;
    // horizontal
    const ox = p.x, oz = p.z, oy = p.y;
    const nx = p.x + v.x * dt, nz = p.z + v.z * dt;
    const gNew = W.groundAt(nx, nz, p.y, STEP);
    const rise = gNew - p.y;
    // terrain steeper than ~50° is a wall (unless you're already above it); collider tops use the step height
    const tNew = W.height(nx, nz), hd = Math.hypot(nx - ox, nz - oz) || 1e-4;
    const steep = tNew > p.y + 0.02 && (tNew - W.height(ox, oz)) / hd > 1.2;
    const blocked = rise > STEP || steep;
    if (blocked) {
      // wall: spiders climb it, everyone else slides along
      const pushing = (wx * (nx - ox) + wz * (nz - oz)) > 0 || Math.hypot(wx, wz) > 0.1;
      if (spider && pushing) {
        climbing = true; v.y = 5.2 + this.tier('climb') * 0.6;
        p.y += v.y * dt; this.grounded = false;
        if (p.y >= gNew - 0.05) { p.x = nx; p.z = nz; }
      } else {
        // try each axis
        const okAt = (x, z) => { const t = W.height(x, z); return W.groundAt(x, z, p.y, STEP) - p.y <= STEP && !(t > p.y + 0.02 && (t - W.height(p.x, p.z)) / (Math.hypot(x - p.x, z - p.z) || 1e-4) > 1.2); };
        if (okAt(nx, p.z)) p.x = nx; else v.x = 0;
        if (okAt(p.x, nz)) p.z = nz; else v.z = 0;
      }
    } else { p.x = nx; p.z = nz; }
    // colliders (trees, walls, rocks)
    _v.set(p.x, p.y, p.z);
    const hit = W.collide(_v, PR, PH);
    if (hit) {
      if (spider && Math.hypot(wx, wz) > 0.1 && hit.y1 - p.y > STEP && hit.y1 - p.y < 30) { climbing = true; v.y = 5.2; }
      if (this.dash > 0 && hit.breakable) this.game.smashBoulder(hit);
    }
    p.x = _v.x; p.z = _v.z;
    // vertical
    if (!climbing) p.y += v.y * dt;
    const g = W.groundAt(p.x, p.z, Math.max(p.y, oy), STEP);
    if (p.y <= g + 0.001 && v.y <= 0.01) {
      if (v.y < -7.5 && this.bouncy && !this.charging && this.dash <= 0) { // slime legs: spring back up
        p.y = g + 0.01; v.y = Math.min(19, -v.y * (0.66 + this.bouncy * 0.06)); this.grounded = false; this.coyote = 0; this.airT = 0.25; this.bigJump = true;
        this.game.fx.goo(p.x, g + 0.2, p.z, 10); this.game.sound.boing(v.y); this.avatar.play('land');
        return climbing;
      }
      if (!this.grounded && v.y < -14) { this.game.fx.dust(p.x, g, p.z, 8); this.game.sound.land(-v.y); this.avatar.play('land'); }
      p.y = g; if (v.y < 0) v.y = 0; this.grounded = true; this.coyote = 0.12;
    } else if (p.y < g) { p.y = g; if (v.y < 0) v.y = 0; }
    else if (this.grounded && p.y - g < 0.35 && v.y <= 0) { p.y = g; this.coyote = 0.12; } // stick to slopes going down
    else { if (this.grounded) this.coyote = 0.12; this.grounded = false; }
    // head bump under colliders
    return climbing;
  }
  collideXZ() { _v.copy(this.pos); this.game.world.collide(_v, PR, PH); this.pos.x = _v.x; this.pos.z = _v.z; }
}
