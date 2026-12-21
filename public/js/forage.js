// Things that grow: berry bushes, mushrooms and wild veg. Walk up, press E, it goes in your sack.
// Each spot regrows a minute or two after you pick it. Picking is local (every friend gets their own harvest).
import * as THREE from 'three';
import { HUT, WATER, BONFIRES, SHRINES, P } from './world.js';
import { bagCap, bagCount, itemName } from './food.js';
import { pal } from './render.js';
import { TONE } from './assets.js';
import { fixMats } from './foodmesh.js';

const REGROW = [70, 120];
const SHOW_R = 75;
// what grows where (weights)
const ZONES = {
  meadow: { berry: 3, carrot: 2, potato: 2, onion: 2, lettuce: 2, tomato: 2, mushroom: 0.5 },
  fields: { tomato: 3, lettuce: 3, potato: 3, onion: 3, carrot: 3, berry: 1 },
  woods:  { mushroom: 5, berry: 3, onion: 0.5 },
  lake:   { lettuce: 2, onion: 2, berry: 1, potato: 1 },
  ridge:  { mushroom: 3, berry: 2, potato: 1 },
};
const YIELD = { berry: 2, mushroom: 2 };
const toon = (hex) => new THREE.MeshToonMaterial({ color: pal(hex), gradientMap: TONE });

export class Forage {
  constructor(game) { this.game = game; this.spots = []; this.checkT = 0; }
  build() {
    const W = this.game.world, lib = this.game.lib, S = this.scene = this.game.scene;
    this.mat = { dirt: toon('#61412d'), leaf: toon('#5d8a3c'), leafL: toon('#8ca352'), stake: toon('#ad7e4f') };
    this.geo = { mound: new THREE.SphereGeometry(1, 8, 5), tuft: new THREE.ConeGeometry(1, 1, 5), stake: new THREE.CylinderGeometry(0.02, 0.02, 1, 4) };
    let seed = 1337; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const ok = (x, z) => {
      const h = W.height(x, z); if (h < WATER + 0.5) return false;
      if (1 - W.normal(x, z).y > 0.22) return false;
      if (Math.hypot(x - P.hub.x, z - P.hub.z) < 14 || Math.hypot(x - HUT.x, z - HUT.z) < HUT.r + 2) return false;
      if (x > HUT.x - 10 && x < HUT.x + 11 && z > HUT.z - 10 && z < HUT.z + 26) return false;
      for (const b of BONFIRES) if (Math.hypot(x - b.x, z - b.z) < 4) return false;
      for (const s of SHRINES) if (Math.hypot(x - s.x, z - s.z) < 9) return false;
      return !this.spots.some(s => Math.hypot(s.x - x, s.z - z) < 2.2);
    };
    // a starter garden just east of the hut so the first trip is obvious
    const garden = { x: HUT.x + 17, z: HUT.z - 2 };
    ['carrot', 'potato', 'lettuce', 'tomato', 'onion', 'berry', 'carrot', 'lettuce', 'tomato', 'potato', 'onion', 'berry'].forEach((type, i) => {
      const x = garden.x + (i % 4) * 2.6 - 3.9, z = garden.z + Math.floor(i / 4) * 2.8 - 2.8;
      if (W.height(x, z) > WATER + 0.4) this.add(type, x, z, lib);
    });
    // wild spots: clusters by zone
    for (let i = 0; i < 900 && this.spots.length < 190; i++) {
      const cx = (r() - 0.5) * 470, cz = (r() - 0.5) * 470, zone = W.zoneAt(cx, cz), wts = ZONES[zone]; if (!wts) continue;
      let k = r() * Object.values(wts).reduce((a, b) => a + b, 0), type = 'berry';
      for (const [t, w] of Object.entries(wts)) { k -= w; if (k <= 0) { type = t; break; } }
      const n = type === 'berry' ? 1 + Math.floor(r() * 2) : 2 + Math.floor(r() * 3);
      for (let j = 0; j < n; j++) { const x = cx + (r() - 0.5) * 6, z = cz + (r() - 0.5) * 6; if (ok(x, z)) this.add(type, x, z, lib, r() * 6.28); }
    }
  }
  add(type, x, z, lib, ry = 0) {
    const y = this.game.world.height(x, z), g = new THREE.Group(), M = this.mat, Gm = this.geo;
    g.position.set(x, y, z); g.rotation.y = ry;
    const mesh = (geo, mat, px, py, pz, sx, sy, sz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.scale.set(sx, sy, sz); m.castShadow = true; g.add(m); return m; };
    const fm = (name, size, px = 0, py = 0, pz = 0) => {
      const o = fixMats(lib.clone('food/' + name)); o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o), s = b.getSize(new THREE.Vector3());
      const w = new THREE.Group(); w.add(o); o.position.set(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
      w.scale.setScalar(size / Math.max(s.x, s.y, s.z)); w.position.set(px, py, pz); w.traverse(m => { if (m.isMesh) m.castShadow = true; }); g.add(w); return w;
    };
    let crop = new THREE.Group(), extra = null; g.add(crop);
    const into = (o) => { g.remove(o); crop.add(o); return o; };
    if (type === 'berry') {
      const b = fm('berrybush', 1.25, 0, -0.05, 0);
      // berries are their own material; picked bushes swap it for leaves
      b.traverse(m => { if (m.isMesh) { const arr = [].concat(m.material); arr.forEach((mt, i) => { if (/berry/i.test(mt.name)) { m.userData.berry = i; m.userData.berryMat = mt; } }); } });
      extra = b;
      // bright berries on the outside so ripe bushes read from a distance
      const bm = [toon('#c95a5a'), toon('#b34a37')], sph = this.geo.berry || (this.geo.berry = new THREE.SphereGeometry(0.075, 6, 5));
      for (let k = 0; k < 9; k++) { const a = k * 2.4, el = 0.25 + (k % 3) * 0.35; const m = new THREE.Mesh(sph, bm[k % 2]); m.position.set(Math.cos(a) * Math.cos(el) * 0.58, 0.5 + Math.sin(el) * 0.5, Math.sin(a) * Math.cos(el) * 0.58); crop.add(m); }
    } else if (type === 'mushroom') {
      into(fm('mushroom', 0.42, 0, 0, 0)); into(fm('mushroom', 0.28, 0.25, 0, 0.12)); const s = into(fm('mushroom', 0.22, -0.18, 0, 0.2)); s.rotation.z = 0.3;
    } else {
      mesh(Gm.mound, M.dirt, 0, 0, 0, 0.42, 0.12, 0.36);
      if (type === 'carrot') { const c = into(fm('carrot', 0.9, 0, -0.42, 0)); c.rotation.y = 0.5; }
      else if (type === 'potato') { into(fm('potato', 0.4, 0.05, 0.02, 0)); into(fm('potato', 0.3, -0.18, 0.0, 0.12)); into(mesh(Gm.tuft, M.leafL, 0, 0.22, -0.05, 0.08, 0.25, 0.08)); }
      else if (type === 'onion') { into(fm('onion', 0.46, 0, -0.04, 0)); into(mesh(Gm.tuft, M.leaf, 0, 0.45, 0, 0.04, 0.35, 0.04)); }
      else if (type === 'lettuce') into(fm('lettuce', 0.62, 0, 0, 0));
      else if (type === 'tomato') {
        mesh(Gm.stake, M.stake, 0, 0.45, 0, 1, 0.9, 1); mesh(Gm.tuft, M.leaf, 0, 0.5, 0, 0.22, 0.5, 0.22); mesh(Gm.tuft, M.leafL, 0, 0.78, 0, 0.14, 0.3, 0.14);
        into(fm('tomato', 0.16, 0.14, 0.42, 0.05)); into(fm('tomato', 0.14, -0.1, 0.58, 0.1)); into(fm('tomato', 0.15, 0.02, 0.3, -0.15));
      }
    }
    this.scene.add(g);
    this.spots.push({ type, x, y, z, g, crop, bush: extra, ready: true, t: 0 });
  }
  setReady(s, on) {
    s.ready = on;
    if (s.crop) s.crop.visible = on;
    if (s.bush) {
      if (!this.leafMat) this.leafMat = toon('#4b7a35');
      s.bush.traverse(m => { if (m.isMesh && m.userData.berry != null) { if (Array.isArray(m.material)) { const a = m.material.slice(); a[m.userData.berry] = on ? m.userData.berryMat : this.leafMat; m.material = a; } else m.material = on ? m.userData.berryMat : this.leafMat; } });
    }
  }
  update(dt) {
    const p = this.game.player && this.game.player.pos; if (!p) return;
    this.checkT -= dt;
    const vis = this.checkT <= 0; if (vis) this.checkT = 0.4;
    const t = this.game.time;
    for (const s of this.spots) {
      if (!s.ready) { s.t -= dt; if (s.t <= 0) this.setReady(s, true); }
      if (vis) s.g.visible = Math.abs(s.x - p.x) < SHOW_R && Math.abs(s.z - p.z) < SHOW_R;
      if (s.ready && s.g.visible && s.crop) s.crop.position.y = Math.max(0, Math.sin(t * 2 + s.x) * 0.02);
    }
    // a glint now and then on ripe things nearby so they read as pickable
    if (Math.random() < dt * 3) {
      const near = this.spots.filter(s => s.ready && Math.abs(s.x - p.x) < 18 && Math.abs(s.z - p.z) < 18);
      const s = near[Math.floor(Math.random() * near.length)];
      if (s) this.game.fx.emit(s.x, s.y + 0.6, s.z, 2, { colors: ['#f7e08a', '#f1ead2'], speed: 0.6, up: 1.2, size: 0.07, life: 0.7, gravity: -0.5 });
    }
  }
  nearest() {
    const p = this.game.player.pos; let best = null, bd = 1.8;
    for (const s of this.spots) { if (!s.ready) continue; const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < bd && Math.abs(s.y - p.y) < 2.5) { bd = d; best = s; } }
    return best;
  }
  interact(inp, live) {
    const s = this.nearest(); if (!s) return null;
    const G = this.game, sv = G.save, n = YIELD[s.type] || 1, room = bagCap(sv) - bagCount(sv.bag);
    if (room <= 0) return { key: 'E', text: `Sack full (${bagCount(sv.bag)}/${bagCap(sv)}) · stock the Gut Hut fridge` };
    if (live && inp.interactP) this.pick(s, Math.min(n, room));
    return { key: 'E', text: `Pick ${itemName(s.type)}${n > 1 ? ` (+${n})` : ''}` };
  }
  pick(s, n) {
    const G = this.game, sv = G.save;
    sv.bag[s.type] = (sv.bag[s.type] || 0) + n;
    this.setReady(s, false); s.t = REGROW[0] + Math.random() * (REGROW[1] - REGROW[0]);
    G.avatar.play('rip'); G.sound.pick();
    const col = { berry: '#b34a37', mushroom: '#c95a5a', carrot: '#e08a3c', tomato: '#b34a37', onion: '#e8d2c0', potato: '#d0a86c', lettuce: '#8ca352' }[s.type];
    G.fx.emit(s.x, s.y + 0.4, s.z, 14, { colors: [col, '#8ca352', '#61412d'], speed: 2, up: 3, size: 0.08, life: 0.7, gravity: 9 });
    G.ui.itemGet(s.type, n, G);
    sv.stats.picked = (sv.stats.picked || 0) + n;
    if (!sv.seen.pickHint) { sv.seen.pickHint = 1; setTimeout(() => G.ui.toast('Veg goes with meat: most dishes need both. Take it to the <b>Gut Hut</b> fridge.', 'tip', 6000), 1500); }
    G.persist();
  }
}
