// The Gut Hut: an open-air monster diner next to camp.
// Day: hunt, forage, stock the fridge. Night: ring the bell. Customers sit and order (tickets on screen).
// Service loop, all by hand: fridge → take the ingredients for an order → put them on the grill / pot / board →
// hold E to cook and let go in the gold for a PERFECT dish (too long and it burns; leave it burnt and it catches
// fire) → plate it → carry or throw it to their table → they eat, pay, tip into the jar and review → bus the
// dirty plate → wash it. Fast serves in a row build a combo. Regulars remember you, the critic doesn't announce
// themselves, groups eat together, bounty hunters come back for what you didn't have, and slimes raid the fridge.
// The host owns the kitchen; everyone else mirrors it and sends requests.
import * as THREE from 'three';
import { Avatar } from './avatar.js';
import { esc, num, int, own, id, stars } from './safe.js';
import { ITEMS, RECIPES, UPGRADES, COOK_T, BURN_T, tablesOf, hutLv, bagCount, canMake, takeFrom, giveBack, dishCount, menuOf, itemName, dishName, needsText, matchMix, onMenu } from './food.js';
import { buildItem, buildDish } from './foodmesh.js';
import { HUT } from './world.js';
import { pal } from './render.js';
import { TONE } from './assets.js';
import { lerpAngle } from './creatures.js';
import { GUEST_BODIES, REGULARS, REG_IDS, regOf, REVIEWS, CRITIC_REVIEWS, LINE_REVIEWS } from './guests.js';

const r2 = (v) => Math.round(v * 100) / 100;
const GS = ['in', 'wait', 'eat', 'out', 'q'];   // q = queuing outside for a table
const LINE_MAX = 5;
const WALK = 3.2, WASH_T = 1.4, SORRY_T = 0.8, DOUSE_T = 1.2, FIRE_T = 8, SPREAD_T = 12, SCRUB_T = 5;
export const ZONE = { good: 0.7, perfect: 0.88 };   // cook bar: let go past 70% = done, past 88% = PERFECT, past 100% = burnt
const GRAV = 18;
export const VERB = { grill: 'cook', pot: 'stir', board: 'chop' };

// layout (absolute world coords, derived from the hut centre). The kitchen line runs along z, fronts face -x.
const KX = HUT.x + 6.2, Z = (o) => HUT.z + o;
const FRIDGE_Z = Z(-6.2), SINK_Z = Z(1.0), MENU_Z = Z(6.4), SHELF_Z = Z(8.6), JAR = { x: KX - 0.2, z: MENU_Z - 0.75 };
const STATIONS = [
  { type: 'grill', z: Z(-4.4), need: null },
  { type: 'board', z: Z(-2.6), need: null },
  { type: 'pot', z: Z(-0.8), need: null },
  { type: 'grill', z: Z(2.8), need: 'grill2' },
  { type: 'pot', z: Z(4.6), need: 'pot2' },
];
// table spots: the first 4 fit the starting deck, 7 the bigger deck, 10 the grand hut
const TABLES = [[-2.6, -4.4], [-2.6, -0.4], [0.9, -2.4], [-2.6, 3.6], [0.9, 1.6], [0.9, 5.6], [-2.6, 7.6], [0.9, 9.6], [-2.6, 11.6], [0.9, 13.6]].map(([x, z]) => ({ x: HUT.x + x, z: HUT.z + z }));
// where guests stand at a table: kitchen-facing side first, then the two ends (groups)
const SEATS = [{ dx: -1.05, dz: 0, yaw: Math.PI / 2 }, { dx: 0, dz: -1.05, yaw: 0 }, { dx: 0, dz: 1.05, yaw: Math.PI }];
const LANE_X = HUT.x - 5.8, ROAD = { x: HUT.x - 9, z: HUT.z + 30 };
const DECK_Z1 = [7.5, 11.5, 15.5].map(Z);
const DECK = { x0: HUT.x - 6.5, x1: HUT.x + 7.5, z0: HUT.z - 7.5 };
const doorOf = (L) => ({ x: LANE_X, z: DECK_Z1[L] + 2 });
// the queue outside: a line from the door back towards the road
const lineSpot = (L, k) => { const d = doorOf(L), dx = ROAD.x - d.x, dz = ROAD.z - d.z, n = Math.hypot(dx, dz); return { x: d.x + dx / n * (1.4 + k * 1.15), z: d.z + dz / n * (1.4 + k * 1.15) }; };
const bellOf = (L) => ({ x: HUT.x - 4.2, z: DECK_Z1[L] + 0.7 });
export const FRIDGE_VIEW = { pos: new THREE.Vector3(KX - 3.0, 0, FRIDGE_Z + 0.05), look: new THREE.Vector3(KX + 0.3, 0, FRIDGE_Z + 1.05) }; // y filled in build(); look is offset so the fridge sits left of the panel

const toon = (hex, emissive) => { const m = new THREE.MeshToonMaterial({ color: pal(hex), gradientMap: TONE }); if (emissive) m.emissive = pal(emissive); return m; };
const comboMult = (c) => (c >= 8 ? 2 : c >= 5 ? 1.5 : c >= 2 ? 1.2 : 1);
// a hand (or a floor item) from the network: only shapes we know, only ids that exist
export function cleanItem(h) {
  if (!h || typeof h !== 'object') return null;
  if (h.k === 'dirty') return { k: 'dirty', n: int(h.n, 1, 12, 1) };
  if (h.k === 'dish' && own(RECIPES, h.d)) return { k: 'dish', d: h.d, q: int(h.q, 0, 2, 1) };
  if (h.k === 'raw') {
    if (Array.isArray(h.mix)) { const mix = h.mix.slice(0, 3).filter(x => own(ITEMS, x)); return mix.length ? { k: 'raw', mix } : null; }
    if (own(RECIPES, h.d) && RECIPES[h.d].needs.length) return { k: 'raw', d: h.d };
  }
  return null;
}

export class Restaurant {
  constructor(game) {
    this.game = game; this.lib = game.lib; this.scene = game.scene;
    this.imgs = {}; this.bubbles = {};
    this.night = 0; this.guestObjs = new Map(); this.held = new Map(); this.work = { t: 0, snd: 0, key: null };
    this.floorObjs = new Map(); this.pestObjs = new Map(); this.flying = [];
    this.reset();
  }
  // ---------- state ----------
  reset() {
    this.open = false; this.day = 1; this.up = {}; this.stock = {}; this.rating = []; this.known = []; this.regs = {}; this.bounties = [];
    this.guests = []; this.hands = {}; this.nextGid = 1; this.nextGrp = 1; this.spawnT = 0; this.left = 0; this.specials = 0; this.bountyQ = [];
    this.served = 0; this.angry = 0; this.earned = 0; this.reviews = []; this.wishes = [];
    this.combo = 0; this.bestCombo = 0; this.jar = 0; this.perfects = 0; this.critic = 0; this.legendT = 0;
    this.st = STATIONS.map(() => ({ dish: null, phase: 0, t: 0, dur: 1, workT: 0, q: 1, fireT: 0, douse: 0, disc: false }));
    this.tables_ = TABLES.map(() => ({ dirty: 0 }));
    this.plates = this.plateMax(); this.sink = 0; this.washT = 0; this.washWorkT = 0; this.scrubT = 0;
    this.floor = []; this.nextFid = 1; this.tossQ = []; this.shelf = [];
    this.pests = []; this.nextPid = 1; this.pestT = 30;
    this.bus = { x: KX - 1.6, z: SHELF_Z + 1.4, carry: 0, tb: -1, phase: 'home' };
    this.dirty = true; this.snapT = 0;
  }
  get host() { return this.game.isHost; }
  get myId() { return this.game.myId; }
  get L() { return hutLv(this.up); }
  plateMax() { return 3 + 2 * ((this.up && this.up.rack) || 0); }
  stockTotal() { return bagCount(this.stock); }
  dishesLeft() { return dishCount(this.stock, this.known); }
  stationOn(i) { const n = STATIONS[i].need; return !n || (this.up[n] || 0) > 0; }
  tables() { return Math.min(TABLES.length, tablesOf(this.up)); }
  // inside the hut's footprint (deck + kitchen), grown by a margin. d keeps the old "radius" meaning: HUT.r = 1m margin
  near(p, d = HUT.r) { const m = d - HUT.r + 1; return p.x > DECK.x0 - m && p.x < KX + 2.6 + m && p.z > DECK.z0 - m && p.z < DECK_Z1[this.L] + m; }
  safe(p) { return this.near(p, HUT.r + 3); }
  onDeck(x, z) { return x > DECK.x0 && x < DECK.x1 && z > DECK.z0 && z < DECK_Z1[this.L]; }
  stars() { const r = this.ratingAvg; return r != null ? r : (this.rating.length ? this.rating.reduce((a, b) => a + b, 0) / this.rating.length : 0); }
  get ratingAvg() { return this._ravg; }
  set ratingAvg(v) { this._ravg = v; }
  avgOf(list) { return list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0; }
  posOf(pid) { const G = this.game; if (pid === this.myId) return G.player && G.player.pos; const r = G.remotes.get(pid); return r ? r.pos : null; }
  nameOf(pid) { const G = this.game; if (pid === this.myId) return G.save ? G.save.name : 'Chef'; return (G.net && G.net.names && G.net.names[pid]) || 'Chef'; }

  // the host's save holds the kitchen: fridge, upgrades, rating, discovered recipes, regulars, bounties
  adopt(save) {
    this.stock = save.stock; this.up = save.up; this.day = save.day || 1; this.rating = save.rating = save.rating || [];
    this.known = save.known = save.known || []; this.regs = save.regs = save.regs || {}; this.bounties = save.bounties = save.bounties || [];
    this._ravg = null; this.plates = this.plateMax();
  }
  begin(save) {
    this.reset();
    if (this.host) this.adopt(save);
    this.clearVisuals(); this.refreshLayout();
  }
  end() { if (this.open) this.closeNight(true); this.reset(); this.clearVisuals(); this.refreshLayout(); }
  // the host left and we inherited the kitchen: our own fridge takes over, tonight is cancelled
  becameHost(save) {
    this.reset(); this.adopt(save);
    this.clearVisuals(); this.refreshLayout(); this.dirty = true;
  }

  // ---------- build the place ----------
  build() {
    const W = this.game.world, lib = this.lib, S = this.scene, h = W.height(HUT.x, HUT.z); this.y = h;
    FRIDGE_VIEW.pos.y = h + 1.45; FRIDGE_VIEW.look.y = h + 0.95;
    const add = (model, x, z, ry = 0, s = 1, y = h, parent = S) => { const o = lib.clone('kitchen/' + model); o.position.set(x, y, z); o.rotation.y = ry; o.scale.setScalar(s); o.traverse(m => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; } }); parent.add(o); return o; };
    const box = (w, hh, d, mat, x, y, z, parent = S) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
    const sprite = (x, y, z, sx, sy, mat) => { const s = new THREE.Sprite(mat); s.scale.set(sx, sy, 1); s.position.set(x, y, z); s.visible = false; S.add(s); return s; };
    const bar = (x, y, z) => sprite(x, y, z, 0.9, 0.1, new THREE.SpriteMaterial({ color: pal('#f0b65a'), depthTest: true }));
    const icon = (x, y, z) => sprite(x, y, z, 0.8, 0.88, new THREE.SpriteMaterial({ transparent: true, depthTest: true }));
    const wood = toon('#855b3a'), woodD = toon('#61412d'), red = toon('#b34a37'), cream = toon('#f1ead2'), green = toon('#5d8a3c');
    this.box = box; this.mats = { wood, woodD, red, cream, green };
    // deck: planks with a darker frame. One slab per hut size; bigger huts show the extra slabs
    const deck = (z0, z1, parent) => {
      box(DECK.x1 - DECK.x0, 0.1, z1 - z0, toon('#432d23'), (DECK.x0 + DECK.x1) / 2, h + 0.0, (z0 + z1) / 2, parent);
      for (let x = DECK.x0, i = 0; x < DECK.x1 - 0.01; x += 0.7, i++) box(0.64, 0.06, z1 - z0 - 0.1, i % 5 === 3 ? woodD : wood, x + 0.35, h + 0.07, (z0 + z1) / 2, parent);
      box(DECK.x1 - DECK.x0 + 0.3, 0.16, 0.3, woodD, (DECK.x0 + DECK.x1) / 2, h + 0.03, z1, parent);
    };
    deck(DECK.z0, DECK_Z1[0], S); box(DECK.x1 - DECK.x0 + 0.3, 0.16, 0.3, woodD, (DECK.x0 + DECK.x1) / 2, h + 0.03, DECK.z0);
    this.lvl = [new THREE.Group(), new THREE.Group(), new THREE.Group()]; this.lvlCols = [[], [], []];
    this.lvl.forEach(g => S.add(g));
    deck(DECK_Z1[0], DECK_Z1[1], this.lvl[1]); deck(DECK_Z1[1], DECK_Z1[2], this.lvl[2]);
    this.lvlOnly = [new THREE.Group(), new THREE.Group(), new THREE.Group()]; this.lvlOnly.forEach(g => S.add(g)); // shown only at exactly that size (the front edge moves)
    const RY = -Math.PI / 2; // models face +z; the kitchen faces -x
    // fridge (doors swing open when you look inside) + crates out back
    this.fridge = add('fridge', KX + 0.1, FRIDGE_Z, RY, 0.8);
    this.doors = []; this.fridge.traverse(o => { if (/door/i.test(o.name)) this.doors.push({ o, ry: o.rotation.y, z: o.rotation.z }); });
    this.doorK = 0; this.fridgeOpen = false;
    this.emptyFridge();
    this.fridgeInside = new THREE.Group(); S.add(this.fridgeInside); this.fridgeSig = null;
    this.fridgeLight = new THREE.PointLight(pal('#dfe9f0'), 0, 3, 1.2); this.fridgeLight.position.set(KX - 0.3, h + 1.15, FRIDGE_Z); S.add(this.fridgeLight);
    add('crate_steak', KX + 2.0, FRIDGE_Z - 0.4, 0.3, 0.55); add('crate_ham', KX + 2.1, FRIDGE_Z + 1.2, -0.2, 0.55);
    const crate = (n, x, z, ry, parent = S) => { const o = lib.clone('food/' + n); o.scale.setScalar(0.5); o.position.set(x, h, z); o.rotation.y = ry; parent.add(o); };
    crate('crate_tomato', KX + 2.1, Z(-2.6), 0.1); crate('crate_lettuce', KX + 2.0, Z(-1.4), -0.2); crate('crate_potato', KX + 2.1, Z(1.0), 0.25); crate('crate_onion', KX + 2.0, Z(2.2), -0.1); crate('crate_carrot', KX + 2.1, Z(3.4), 0.15);
    // stations: a stove + pan/pot (or a board) when unlocked, a plain counter + crate when not
    this.stObjs = STATIONS.map((s) => {
      if (s.type === 'board') {
        const top = h + 0.85, stove = add('counter', KX, s.z, RY, 0.85), tool = add('cboard', KX - 0.1, s.z, RY, 0.62, top);
        const knife = lib.clone('food/knife'); knife.scale.setScalar(0.42); knife.rotation.set(Math.PI / 2, 0, 0.3); knife.position.set(KX - 0.1, top + 0.08, s.z + 0.42); S.add(knife);
        return { stove, tool, knife, counter: stove, crate: tool, top, bar: bar(KX - 0.6, top + 1.0, s.z), icon: icon(KX - 0.6, top + 1.25, s.z), food: null, foodKey: null, lastPhase: 0 };
      }
      const stove = add('stove', KX, s.z, RY, 0.85), top = h + 1.2077 * 0.85;
      const tool = s.type === 'grill' ? add('pan', KX - 0.15, s.z, RY, 0.62, top) : add('stewpot', KX, s.z, RY + Math.PI / 2, 0.6, top);
      const counter = add('counter', KX, s.z, RY, 0.85); const cr = add('crate_ham', KX, s.z, 0.4, 0.45, h + 0.85);
      return { stove, tool, counter, crate: cr, top, bar: bar(KX - 0.6, top + 1.0, s.z), icon: icon(KX - 0.6, top + 1.25, s.z), food: null, foodKey: null, lastPhase: 0 };
    });
    // the gold zone on each cook bar: a thin marker sprite
    this.stObjs.forEach((o, i) => { o.mark = sprite(KX - 0.6, o.top + 1.0, STATIONS[i].z, 0.9 * (1 - ZONE.perfect), 0.16, new THREE.SpriteMaterial({ color: pal('#f7e08a'), depthTest: true, transparent: true, opacity: 0.55 })); });
    this.fireLight = new THREE.PointLight(pal('#dc7d45'), 0, 7, 1.4); S.add(this.fireLight);
    // sink with the clean-plate stack beside it (+ the auto-scrubber motor when bought)
    add('sink', KX, SINK_Z, RY, 0.85);
    this.sinkTop = h + 0.85; this.cleanStack = []; this.dirtyStack = [];
    this.washBar = bar(KX - 0.6, h + 1.9, SINK_Z);
    this.scrubber = new THREE.Group(); S.add(this.scrubber);
    box(0.36, 0.5, 0.5, toon('#5a5260'), KX + 0.55, h + 1.1, SINK_Z + 0.35, this.scrubber); box(0.08, 0.5, 0.08, toon('#82797f'), KX + 0.3, h + 1.45, SINK_Z + 0.2, this.scrubber);
    this.scrubLamp = box(0.12, 0.12, 0.12, toon('#bbc26a', '#bbc26a'), KX + 0.55, h + 1.42, SINK_Z + 0.35, this.scrubber);
    // menu board (upgrades + recipes) and the tip jar on its counter
    add('counter', KX, MENU_Z, RY, 0.85); add('menu', KX - 0.35, MENU_Z, RY, 1.5, h + 0.85);
    this.buildJar(h);
    W.addBox(KX + 0.05, (FRIDGE_Z + MENU_Z) / 2, 1.0, (MENU_Z - FRIDGE_Z) / 2 + 0.9, 0, h - 1, h + 1.1, { top: true });
    W.addBox(KX + 2.05, FRIDGE_Z + 0.4, 0.6, 1.4, 0, h - 1, h + 0.6, { top: true });
    // tables (you can stand on them)
    this.tableObjs = TABLES.map(t => {
      const o = add('rtable', t.x, t.z, 0, 1.0); o.scale.y = 1.08;
      const col = W.addCircle(t.x, t.z, 0.72, h - 1, h + 1.1, { top: true });
      return { o, col, dirtyObjs: [] };
    });
    // awning over the kitchen: posts, striped cloth, lanterns, the sign
    const awning = (az0, az1, parent, lanterns) => {
      const ax0 = KX - 2.3, ax1 = KX + 1.4;
      for (const [x, z] of [[ax0, az0], [ax0, az1], [ax1, az0], [ax1, az1]]) { box(0.18, 3.4, 0.18, woodD, x, h + 1.7, z, parent); this.colIn(parent, W.addCircle(x, z, 0.15, h - 1, h + 3.4, { top: false })); }
      const stripes = Math.round((az1 - az0) / 1.04), sw = (az1 - az0) / stripes;
      for (let i = 0; i < stripes; i++) { const m = box(ax1 - ax0 + 0.6, 0.08, sw + 0.01, i % 2 ? cream : red, (ax0 + ax1) / 2, h + 3.3, az0 + sw * (i + 0.5), parent); m.rotation.z = 0.12; }
      box(0.1, 0.32, az1 - az0 + 0.1, red, ax0 - 0.28, h + 3.1, (az0 + az1) / 2, parent); // valance
      for (const z of lanterns) {
        const lm = toon('#f0b65a', '#f0b65a'); lm.emissiveIntensity = 0.25;
        box(0.03, 0.4, 0.03, woodD, ax0 + 0.1, h + 2.85, z, parent); const lan = box(0.24, 0.3, 0.24, lm, ax0 + 0.1, h + 2.55, z, parent);
        const l = new THREE.PointLight(pal('#f0b65a'), 0, 13, 1.4); l.position.set(ax0 - 0.2, h + 2.3, z); parent.add(l); this.lanterns.push({ l, m: lm, lan, parent });
      }
      return { ax0, ax1 };
    };
    this.lanterns = [];
    const { ax0 } = awning(FRIDGE_Z - 1.2, MENU_Z + 1.1, S, [FRIDGE_Z + 1.2, Z(0.2), MENU_Z - 1.2]);
    awning(MENU_Z + 1.1, DECK_Z1[1] - 0.4, this.lvl[1], [SHELF_Z + 1.2]);
    this.sign = this.makeSign(); this.sign.position.set(ax0 - 0.36, h + 3.75, (FRIDGE_Z - 1.2 + MENU_Z + 1.1) / 2); this.sign.rotation.y = -Math.PI / 2; S.add(this.sign);
    // the warming shelf (a machine: bigger deck)
    this.shelfObj = new THREE.Group(); S.add(this.shelfObj);
    add('counter', KX, SHELF_Z, RY, 0.85, h, this.shelfObj);
    box(0.5, 0.05, 1.5, toon('#5a5260'), KX - 0.05, h + 1.5, SHELF_Z, this.shelfObj); box(0.05, 0.62, 1.5, toon('#3b3342'), KX + 0.22, h + 1.2, SHELF_Z, this.shelfObj);
    this.shelfGlow = box(0.4, 0.03, 1.4, toon('#dc7d45', '#dc7d45'), KX - 0.05, h + 1.47, SHELF_Z, this.shelfObj);
    this.shelfCol = W.addBox(KX + 0.05, SHELF_Z, 1.0, 0.9, 0, h - 1, h + 1.1, { top: true });
    this.shelfDishes = [];
    // bigger deck: a railing with fairy lights, potted bushes, a second lantern string
    this.buildDecor(h);
    // the dinner bell by the entrance (moves out to the new front edge when the deck grows)
    this.bell = new THREE.Group(); S.add(this.bell);
    box(0.16, 2.4, 0.16, woodD, 0, h + 1.2, 0, this.bell); box(0.7, 0.12, 0.12, woodD, 0.3, h + 2.35, 0, this.bell);
    this.bellHead = new THREE.Group(); this.bellHead.position.set(0.52, h + 2.28, 0); this.bell.add(this.bellHead);
    const bm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.27, 0.36, 8), toon('#f0b65a')); bm.position.y = -0.2; bm.castShadow = true; this.bellHead.add(bm);
    const clap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 4), toon('#5a5260')); clap.position.y = -0.4; this.bellHead.add(clap);
    this.bellCols = [0, 1, 2].map(L => { const b = bellOf(L); return W.addCircle(b.x, b.z, 0.2, h - 1, h + 2.4, { top: false }); });
    this.bellSwing = 0;
    // the busboy (a friendly pink slime) and the pests (wild green ones)
    this.busObj = this.makeSlime('#e58a9a', 0.55); this.busObj.visible = false; S.add(this.busObj);
    this.lastL = -1;
  }
  colIn(parent, col) { const L = this.lvl ? this.lvl.indexOf(parent) : -1; if (L > 0) this.lvlCols[L].push(col); else { const k = this.lvlOnly ? this.lvlOnly.indexOf(parent) : -1; if (k >= 0) (this.onlyCols = this.onlyCols || [[], [], []])[k].push(col); } return col; }
  buildDecor(h) {
    const W = this.game.world, { woodD, green, cream } = this.mats, box = this.box;
    // railing along the west edge and the front edge (gap for the guests' lane), sized per hut
    const rail = (L) => {
      const g = L === 0 ? null : this.lvlOnly[L], z1 = DECK_Z1[L];
      if (!g) return;
      const post = (x, z) => { box(0.14, 1.1, 0.14, woodD, x, h + 0.55, z, g); };
      for (let z = DECK.z0 + 0.4; z < z1; z += 2.2) post(DECK.x0 + 0.1, z);
      box(0.08, 0.08, z1 - DECK.z0, woodD, DECK.x0 + 0.1, h + 1.0, (DECK.z0 + z1) / 2, g); box(0.08, 0.08, z1 - DECK.z0, woodD, DECK.x0 + 0.1, h + 0.55, (DECK.z0 + z1) / 2, g);
      this.colIn(g, W.addBox(DECK.x0 + 0.1, (DECK.z0 + z1) / 2, 0.08, (z1 - DECK.z0) / 2, 0, h - 1, h + 1.1, { top: false }));
      const fx0 = LANE_X + 1.3, fx1 = KX - 2.4;
      for (let x = fx0; x < fx1; x += 2.2) post(x, z1 - 0.1);
      box(fx1 - fx0, 0.08, 0.08, woodD, (fx0 + fx1) / 2, h + 1.0, z1 - 0.1, g); box(fx1 - fx0, 0.08, 0.08, woodD, (fx0 + fx1) / 2, h + 0.55, z1 - 0.1, g);
      this.colIn(g, W.addBox((fx0 + fx1) / 2, z1 - 0.1, (fx1 - fx0) / 2, 0.08, 0, h - 1, h + 1.1, { top: false }));
      // fairy lights along the top rail
      const bulbs = ['#f0b65a', '#e58a9a', '#8fb3c9', '#bbc26a'];
      for (let z = DECK.z0 + 0.8, i = 0; z < z1; z += 0.9, i++) { const m = toon(bulbs[i % 4], bulbs[i % 4]); m.emissiveIntensity = 0.6; box(0.09, 0.09, 0.09, m, DECK.x0 + 0.1, h + 1.12, z, g); this.bulbs.push(m); }
      for (let x = fx0 + 0.4, i = 0; x < fx1; x += 0.9, i++) { const m = toon(bulbs[i % 4], bulbs[i % 4]); m.emissiveIntensity = 0.6; box(0.09, 0.09, 0.09, m, x, h + 1.12, z1 - 0.1, g); this.bulbs.push(m); }
      // potted bushes at the corners
      for (const [x, z] of [[DECK.x0 + 0.6, z1 - 0.7], [DECK.x0 + 0.6, DECK.z0 + 0.7], [fx1 + 0.3, z1 - 0.7]]) {
        box(0.6, 0.5, 0.6, toon('#855b3a'), x, h + 0.3, z, g);
        const b = this.lib.clone('bush'); b.scale.setScalar(0.55); b.position.set(x, h + 0.5, z); b.rotation.y = x * 1.7; g.add(b);
      }
    };
    this.bulbs = [];
    rail(1); rail(2);
    // the grand hut: a big striped canopy over the dining room on four posts, with two hanging lanterns
    const g = this.lvl[2], cx0 = DECK.x0 + 0.5, cx1 = HUT.x + 3.2, cz0 = DECK.z0 + 0.5, cz1 = DECK_Z1[2] - 0.5;
    for (const [x, z] of [[cx0, cz0], [cx0, cz1], [cx1, cz0], [cx1, cz1], [cx0, (cz0 + cz1) / 2], [cx1, (cz0 + cz1) / 2]]) { box(0.2, 4.2, 0.2, woodD, x, h + 2.1, z, g); this.colIn(g, W.addCircle(x, z, 0.16, h - 1, h + 4.2, { top: false })); }
    const stripes = 12, sw = (cz1 - cz0) / stripes;
    for (let i = 0; i < stripes; i++) box(cx1 - cx0 + 0.6, 0.08, sw + 0.01, i % 2 ? cream : green, (cx0 + cx1) / 2, h + 4.15, cz0 + sw * (i + 0.5), g);
    for (const z of [cz0 + (cz1 - cz0) * 0.3, cz0 + (cz1 - cz0) * 0.7]) {
      const lm = toon('#f0b65a', '#f0b65a'); lm.emissiveIntensity = 0.25;
      box(0.03, 0.7, 0.03, woodD, (cx0 + cx1) / 2, h + 3.75, z, g); const lan = box(0.3, 0.36, 0.3, lm, (cx0 + cx1) / 2, h + 3.3, z, g);
      const l = new THREE.PointLight(pal('#f0b65a'), 0, 16, 1.4); l.position.set((cx0 + cx1) / 2, h + 3.0, z); g.add(l); this.lanterns.push({ l, m: lm, lan, parent: g });
    }
  }
  buildJar(h) {
    const g = new THREE.Group(); g.position.set(JAR.x, h + 0.85, JAR.z); this.scene.add(g);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.42, 10, 1, true), new THREE.MeshBasicMaterial({ color: pal('#bfd4e0'), transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    glass.position.y = 0.21; g.add(glass);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 4, 12), toon('#8fb3c9')); rim.rotation.x = Math.PI / 2; rim.position.y = 0.42; g.add(rim);
    this.jarCoins = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.13, 1, 10), toon('#f0b65a', '#f0b65a')); this.jarCoins.material.emissiveIntensity = 0.15; g.add(this.jarCoins);
    this.jarCoins.scale.y = 0.001; this.jarCoins.position.y = 0.01; this.jarK = 0;
    const lab = document.createElement('canvas'); lab.width = 64; lab.height = 24; const x = lab.getContext('2d');
    x.fillStyle = '#f1ead2'; x.fillRect(0, 0, 64, 24); x.fillStyle = '#241e2b'; x.font = '700 15px "Pixelify Sans", monospace'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('TIPS', 32, 13);
    const t = new THREE.CanvasTexture(lab); t.magFilter = t.minFilter = THREE.NearestFilter;
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.11), new THREE.MeshBasicMaterial({ map: t })); tag.position.set(-0.18, 0.2, 0); tag.rotation.y = -Math.PI / 2; g.add(tag);
    this.jarObj = g;
  }
  makeSlime(tintHex, size) {
    const o = this.lib.clone('slime'), g = new THREE.Group();
    const s = this.game.creatureScale('slime') * size; o.scale.multiplyScalar(s);
    o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.material = m.material.clone(); m.material.color = m.material.color.clone().multiply(pal(tintHex)); } });
    g.add(o); g.userData.body = o; return g;
  }
  // wooden sign: the name, plus the star rating once there are reviews
  makeSign() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
    const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
    this.drawSign = () => {
      const st = this.stars();
      g.fillStyle = '#2a1c19'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#61412d'; g.fillRect(3, 3, 250, 58);
      g.font = '700 28px "Pixelify Sans", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const name = this.L >= 2 ? 'THE GRAND GUT HUT' : 'THE GUT HUT';
      if (this.L >= 2) g.font = '700 22px "Pixelify Sans", monospace';
      g.fillStyle = '#2a1c19'; g.fillText(name, 130, 23); g.fillStyle = '#f7e08a'; g.fillText(name, 128, 21);
      g.font = '700 17px "Pixelify Sans", monospace';
      g.fillStyle = st ? '#f0b65a' : '#ad7e4f'; g.fillText(st ? `${'★'.repeat(Math.round(st))}${'☆'.repeat(5 - Math.round(st))}  ${st.toFixed(1)}` : 'NEW · NO REVIEWS YET', 128, 47);
      t.needsUpdate = true;
    };
    this.drawSign(); if (document.fonts) document.fonts.ready.then(this.drawSign);
    return new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.15), new THREE.MeshBasicMaterial({ map: t }));
  }
  // The fridge model comes with food baked into it. Cut those pieces out (keep the cabinet and the
  // wire racks) so the shelves can show what's really in stock.
  emptyFridge() {
    let mesh = null; this.fridge.traverse(o => { if (o.isMesh && !/door/i.test(o.name) && (!mesh || o.geometry.index.count > mesh.geometry.index.count)) mesh = o; });
    if (!mesh || !mesh.geometry.index) return;
    const geo = mesh.geometry.clone(), pos = geo.attributes.position, idx = geo.index.array, n = pos.count;
    const par = new Int32Array(n).map((_, i) => i), find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    const uni = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
    for (let t = 0; t < idx.length; t += 3) { uni(idx[t], idx[t + 1]); uni(idx[t], idx[t + 2]); }
    const seen = new Map(); for (let i = 0; i < n; i++) { const k = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`; if (seen.has(k)) uni(i, seen.get(k)); else seen.set(k, i); }
    const tris = new Map(), size = new Map(), v = new THREE.Vector3();
    for (let t = 0; t < idx.length; t += 3) {
      const c = find(idx[t]); tris.set(c, (tris.get(c) || 0) + 1);
      let b = size.get(c); if (!b) size.set(c, b = new THREE.Box3());
      for (let k = 0; k < 3; k++) b.expandByPoint(v.fromBufferAttribute(pos, idx[t + k]));
    }
    // the cabinet is the biggest piece; the racks are thin rods (a handful of triangles each)
    let shell = null, big = -1; for (const [c, b] of size) { const d = b.getSize(v).length(); if (d > big) { big = d; shell = c; } }
    const keep = []; for (let t = 0; t < idx.length; t += 3) { const c = find(idx[t]); if (c === shell || tris.get(c) <= 8) keep.push(idx[t], idx[t + 1], idx[t + 2]); }
    geo.setIndex(keep); mesh.geometry = geo;
  }
  // what's in stock, on the shelves: meat up top, veg in the bottom crisper; a few of each + a count tag
  stockFridge() {
    const sig = JSON.stringify(this.stock); if (sig === this.fridgeSig || !this.fridgeInside) return; this.fridgeSig = sig;
    const g = this.fridgeInside; for (const c of [...g.children]) c.removeFromParent();
    const ids = Object.keys(this.stock).filter(k => this.stock[k] > 0 && ITEMS[k]);
    const meat = ids.filter(k => !ITEMS[k].veg), veg = ids.filter(k => ITEMS[k].veg);
    const h = this.y, fx = KX + 0.1, shelves = [h + 1.29, h + 0.81, h + 0.25], cols = [-0.4, -0.135, 0.135, 0.4];
    const slots = []; for (const sy of shelves) for (const cz of cols) slots.push({ y: sy, z: FRIDGE_Z + cz });
    // veg fills the bottom shelf from its end, meat fills from the top
    const place = []; let top = 0, bot = slots.length - 1;
    for (const k of meat) if (top <= bot) place.push([k, slots[top++]]);
    for (const k of veg) if (bot >= top) place.push([k, slots[bot--]]);
    const box = new THREE.Box3(), sz = new THREE.Vector3();
    for (const [k, sl] of place) {
      const n = Math.min(3, this.stock[k]);
      for (let i = 0; i < n; i++) {
        const o = buildItem(this.lib, k); box.setFromObject(o); box.getSize(sz);
        const sc = 0.24 / Math.max(sz.x, sz.y, sz.z, 0.01); o.scale.multiplyScalar(sc);
        const spot = [[-0.16, 0], [0.1, -0.07], [0.1, 0.07]][i];
        o.position.set(fx + spot[0], sl.y - box.min.y * sc + 0.005, sl.z + spot[1]); o.rotation.y = i * 1.7 + k.length;
        g.add(o);
      }
      const tag = new THREE.Sprite(this.countTag(this.stock[k])); tag.scale.set(0.24, 0.12, 1); tag.position.set(fx - 0.42, sl.y + 0.05, sl.z); tag.renderOrder = 2; g.add(tag);
    }
  }
  countTag(n) {
    this.tags = this.tags || {}; if (this.tags[n]) return this.tags[n];
    const c = document.createElement('canvas'); c.width = 48; c.height = 24; const x = c.getContext('2d');
    x.fillStyle = '#120e16'; x.fillRect(0, 0, 48, 24); x.fillStyle = '#f1ead2'; x.fillRect(2, 2, 44, 20);
    x.fillStyle = '#241e2b'; x.font = '700 16px "Pixelify Sans", monospace'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('×' + n, 24, 13);
    const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
    return (this.tags[n] = new THREE.SpriteMaterial({ map: t, depthTest: true }));
  }
  refreshLayout() {
    if (!this.stObjs) return;
    this.stObjs.forEach((o, i) => { if (STATIONS[i].type === 'board') return; const on = this.stationOn(i); o.stove.visible = o.tool.visible = on; o.counter.visible = o.crate.visible = !on; });
    const n = this.tables();
    this.tableObjs.forEach((t, i) => { t.o.visible = i < n; t.col.dead = i >= n; });
    const L = this.L;
    this.lvl.forEach((g, k) => { g.visible = k <= L; for (const c of this.lvlCols[k]) c.dead = k > L; });
    this.lvlOnly.forEach((g, k) => { g.visible = k === L; for (const c of (this.onlyCols || [[], [], []])[k]) c.dead = k !== L; });
    const b = bellOf(L); this.bell.position.set(b.x, 0, b.z); this.bellCols.forEach((c, k) => { c.dead = k !== L; });
    const shelf = (this.up.shelf || 0) > 0; this.shelfObj.visible = shelf; this.shelfCol.dead = !shelf;
    this.scrubber.visible = (this.up.scrub || 0) > 0;
    this.busObj.visible = (this.up.slimey || 0) > 0;
    if (L !== this.lastL) { this.lastL = L; this.drawSign && this.drawSign(); }
  }

  // ---------- food meshes (foodmesh.js) ----------
  makeFood(rid, burnt = false) { const g = buildDish(this.lib, rid, burnt); g.scale.setScalar(0.4); return g; }
  // the raw ingredients of a recipe (or a free mix) laid out side by side
  makeRawItems(n, s = 1) {
    const g = new THREE.Group();
    n.forEach((id, k) => { const o = buildItem(this.lib, id); o.scale.setScalar((n.length > 1 ? 0.24 : 0.3) * s); o.position.z = (k - (n.length - 1) / 2) * 0.26 * s; o.rotation.y = k * 1.3; g.add(o); });
    return g;
  }
  makeRawSet(rid, s = 1) { return this.makeRawItems(RECIPES[rid].needs, s); }
  plateObj(dirty) { const p = this.lib.clone(dirty ? 'kitchen/plate_dirty' : 'kitchen/plate'); p.scale.setScalar(0.44); return p; }
  makePlate(rid, q = 1) {
    const g = new THREE.Group(); g.add(this.plateObj(false)); const f = this.makeFood(rid); f.position.y = 0.03; g.add(f);
    if (q === 2) { const s = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.018, 4, 16), toon('#f7e08a', '#f0b65a')); s.rotation.x = Math.PI / 2; s.position.y = 0.04; g.add(s); }
    return g;
  }
  makeHeld(h) {
    if (h.k === 'dish') return this.makePlate(h.d, h.q);
    if (h.k === 'dirty') { const g = new THREE.Group(); for (let i = 0; i < Math.min(4, h.n || 1); i++) { const p = this.plateObj(true); p.position.y = i * 0.05; p.rotation.y = i; g.add(p); } return g; }
    const g = h.mix ? this.makeRawItems(h.mix, 1.25) : this.makeRawSet(h.d, 1.25); g.rotation.y = Math.PI / 2; return g;
  }
  disposeObj(o) { if (o) o.removeFromParent(); }

  // order bubble (speech balloon with the dish's pixel icon); critic/regular get a little mark
  icon(id) { if (this.imgs[id]) return this.imgs[id]; const im = new Image(); im.src = this.game.ui.dishIcons[id] || ''; return (this.imgs[id] = im); }
  bubble(id, kind = 'order', mark = '') {
    const key = id + kind + mark; if (this.bubbles[key]) return this.bubbles[key];
    const c = document.createElement('canvas'); c.width = 40; c.height = 44; const g = c.getContext('2d');
    const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
    const draw = () => {
      g.clearRect(0, 0, 40, 44);
      g.fillStyle = '#120e16'; g.fillRect(1, 1, 38, 36); g.fillRect(15, 36, 10, 4); g.fillRect(18, 40, 4, 3);
      g.fillStyle = { ready: '#bbc26a', burnt: '#5a5260', out: '#b34a37', bounty: '#f0b65a' }[kind] || '#f1ead2'; g.fillRect(3, 3, 34, 32); g.fillRect(17, 35, 6, 3); g.fillRect(19, 38, 2, 2);
      const im = this.icon(id); if (im.complete && im.naturalWidth) g.drawImage(im, 4, 3, 32, 32);
      if (mark === 'critic') { g.fillStyle = '#120e16'; g.fillRect(28, 1, 11, 13); g.fillStyle = '#86557f'; g.fillRect(29, 2, 9, 11); g.fillStyle = '#f1ead2'; g.fillRect(31, 4, 5, 1); g.fillRect(31, 7, 5, 1); g.fillRect(31, 10, 3, 1); }
      if (mark === 'bounty') { g.fillStyle = '#120e16'; g.fillRect(25, 1, 14, 11); g.fillStyle = '#f0b65a'; g.fillRect(26, 2, 12, 9); g.fillStyle = '#120e16'; g.font = '700 9px monospace'; g.fillText('x3', 27, 10); }
      t.needsUpdate = true;
    };
    const im = this.icon(id); if (!im.complete) im.addEventListener('load', draw, { once: true });
    draw(); return (this.bubbles[key] = t);
  }
  nameTag(name, hearts) {
    const c = document.createElement('canvas'); c.width = 160; c.height = 36; const g = c.getContext('2d');
    g.font = '16px "Pixelify Sans", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#120e16'; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) g.fillText(name, 80 + dx, 11 + dy);
    g.fillStyle = '#f7e08a'; g.fillText(name, 80, 11);
    const hs = '♥'.repeat(hearts) + '♡'.repeat(5 - hearts); g.font = '14px monospace';
    g.fillStyle = '#120e16'; g.fillText(hs, 81, 28); g.fillStyle = '#e58a9a'; g.fillText(hs, 80, 27);
    const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true })); s.scale.set(2.2, 0.5, 1); return s;
  }

  // ---------- what each order needs (everyone can work this out from the mirrored state) ----------
  inProgress(rid) {
    let n = 0;
    for (const s of this.st) if (s.dish === rid && (s.phase === 1 || s.phase === 2)) n++;
    for (const h of Object.values(this.hands)) if (h && (h.k === 'raw' || h.k === 'dish') && h.d === rid) n++;
    return n;
  }
  // per waiting guest: 'ready' to take from the fridge, 'busy' (already on the way), or 'out' of stock
  orderStatus() {
    const busy = {}, out = {};
    const count = (d) => { if (d) busy[d] = (busy[d] || 0) + 1; };
    for (const s of this.st) if (s.dish && (s.phase === 1 || s.phase === 2)) count(s.dish);
    for (const h of Object.values(this.hands)) if (h && (h.k === 'raw' || h.k === 'dish')) count(h.d);
    for (const f of this.floor) if (f.k === 'dish' && f.q > 0) count(f.d);
    for (const s of this.shelf) count(s.d);
    const stock = { ...this.stock };
    for (const g of this.guests) {
      if (g.state !== 'wait' && g.state !== 'in' && g.state !== 'q') continue;
      if (busy[g.dish] > 0) { busy[g.dish]--; out[g.id] = 'busy'; continue; }
      if (g.res) { out[g.id] = 'ready'; continue; }
      if (canMake(stock, g.dish)) { takeFrom(stock, g.dish); out[g.id] = 'ready'; } else out[g.id] = 'out';
    }
    return out;
  }

  // ---------- requests (anyone) → apply (host) ----------
  request(a) {
    if (this.host) this.apply(this.myId, a);
    else if (this.game.net) this.game.net.send({ t: 'ra', toHost: true, ...a });
  }
  emit(ev) { this.onEvent(ev); this.game.broadcast({ t: 'rev', ...ev }); }
  tell(pid, msg) { if (pid === this.myId) this.game.ui.toast(esc(msg), '', 2200); else this.game.net && this.game.net.send({ t: 'rev', k: 'msg', to: pid, m: msg }); }
  apply(pid, a) {
    if (!this.host) return;
    if (!a || typeof a.a !== 'string') return;
    const hand = this.hands[pid], i = int(a.i, -1, STATIONS.length, -1), s = this.st[i];
    const setHand = (v) => { if (v) this.hands[pid] = v; else delete this.hands[pid]; this.dirty = true; };
    const me = this.posOf(pid);
    const close = (x, z, d) => !!me && Math.hypot(me.x - x, me.z - z) < d;
    switch (a.a) {
      case 'stock':
        if (!a.items || typeof a.items !== 'object') return;
        for (const [k, n] of Object.entries(a.items).slice(0, 40)) if (own(ITEMS, k)) this.stock[k] = Math.min(99, (this.stock[k] || 0) + int(n, 0, 30));
        this.dirty = true; this.game.persist(); break;
      case 'open': {
        if (this.open) return;
        const n = this.dishesLeft();
        if (!n) return this.tell(pid, this.stockTotal() ? 'Nothing on the menu: every recipe needs veg too. Go pick some.' : 'The fridge is empty. Go hunt and forage.');
        const save = this.game.save, buzz = int(save.buzz, 0, 30);
        const base = 3 + this.tables() * 2 + Math.floor(this.day / 2) + Math.round(((this.rating.length ? this.avgOf(this.rating) : 3) - 3) * 1.5) + buzz;
        save.buzz = 0;
        this.open = true; this.served = this.angry = this.earned = this.perfects = 0; this.combo = this.bestCombo = 0; this.jar = 0;
        this.reviews = []; this.wishes = []; this.spawnT = 1.5; this.pestT = 25 + Math.random() * 20; this.nightT = 0; this.rush = false;
        this.left = Math.max(2, Math.min(n, base)); this.specials = this.day >= 2 ? 1 + Math.floor(this.left / 6) : 0;
        this.critic = this.day >= 3 && Math.random() < 0.35 ? 1 : 0;   // 1 = tonight, not yet seated; 2 = seated
        this.bountyQ = this.bounties.filter(b => b.night <= this.day).map(b => b.d);
        this.dirty = true; this.emit({ k: 'open', day: this.day, n: this.left + this.specials + this.bountyQ.length, buzz });
        break;
      }
      case 'take': { // ingredients for one dish, out of the fridge into your hands
        if (hand) return this.tell(pid, 'Your hands are full.');
        const rid = id(RECIPES, a.d); if (!rid || !onMenu(rid, this.known)) return;
        const g = this.guests.find(x => x.res && x.dish === rid && (x.state === 'wait' || x.state === 'in'));
        if (g) g.res = false; else if (canMake(this.stock, rid)) takeFrom(this.stock, rid); else return this.tell(pid, `Not enough for ${dishName(rid)}: needs ${needsText(rid)}.`);
        setHand({ k: 'raw', d: rid }); break;
      }
      case 'mix': { // a free handful for experimenting: 1-3 of anything in the fridge
        if (hand) return this.tell(pid, 'Your hands are full.');
        if (!Array.isArray(a.m)) return;
        const mix = a.m.slice(0, 3).filter(k => own(ITEMS, k)); if (!mix.length) return;
        const need = {}; for (const k of mix) need[k] = (need[k] || 0) + 1;
        if (!Object.entries(need).every(([k, n]) => (this.stock[k] || 0) >= n)) return this.tell(pid, 'Not enough of that in the fridge.');
        for (const k of mix) { this.stock[k]--; if (this.stock[k] <= 0) delete this.stock[k]; }
        setHand({ k: 'raw', mix }); break;
      }
      case 'return':
        if (hand && hand.k === 'raw') { if (hand.mix) for (const k of hand.mix) this.stock[k] = (this.stock[k] || 0) + 1; else giveBack(this.stock, hand.d); setHand(null); }
        break;
      case 'put': {
        if (!s || !this.stationOn(i) || s.phase !== 0 || !hand || hand.k !== 'raw') return;
        const type = STATIONS[i].type;
        let rid = hand.d, disc = false;
        if (hand.mix) { rid = matchMix(hand.mix, type) || 'slop'; disc = !!RECIPES[rid].secret && !this.known.includes(rid); }
        else if (RECIPES[rid].st !== type) return;
        this.putOn(i, rid, disc); setHand(null); break;
      }
      case 'work': // cooking only moves while someone stands there holding E
        if (!s || s.phase !== 1) return;
        s.t += Math.min(0.35, Math.max(0, +a.dt || 0)); s.workT = 0.45;
        if (s.t >= s.dur) {
          if (STATIONS[i].type === 'board') this.finish(i, 1);       // chopping can't burn: it's just done
          else this.burn(i, pid);
        }
        this.dirty = true; break;
      case 'release': // let go of E: past the line it's done (gold zone = perfect), before it, it waits
        if (!s || s.phase !== 1) return;
        if (s.t / s.dur >= ZONE.good) this.finish(i, s.t / s.dur >= ZONE.perfect ? 2 : 1, pid);
        break;
      case 'plate':
        if (!s || s.phase !== 2 || hand) return;
        if (this.plates <= 0) return this.tell(pid, 'No clean plates. Wash some at the sink.');
        this.plates--; setHand({ k: 'dish', d: s.dish, q: s.q }); Object.assign(s, { dish: null, phase: 0, t: 0 }); break;
      case 'scrape': if (s && s.phase === 3) { Object.assign(s, { dish: null, phase: 0, t: 0, fireT: 0 }); this.dirty = true; } break;
      case 'douse':
        if (!s || s.phase !== 4) return;
        s.douse += Math.min(0.35, Math.max(0, +a.dt || 0)); s.workT = 0.45;
        if (s.douse >= DOUSE_T) { Object.assign(s, { dish: null, phase: 0, t: 0, fireT: 0, douse: 0 }); this.emit({ k: 'out', i }); }
        this.dirty = true; break;
      case 'serve': {
        const g = this.guests.find(x => x.id === a.g);
        if (!hand || hand.k !== 'dish' || !g || g.state !== 'wait') return;
        this.serveTo(g, hand, pid, false); setHand(null); break;
      }
      case 'sorry': {
        const g = this.guests.find(x => x.id === a.g); if (!g || g.state !== 'wait') return;
        this.breakCombo(); this.leave(g, 'sorry'); this.review(g, 2, g.dish); this.dirty = true; break;
      }
      case 'bus': {
        const ti = int(a.tb, -1, TABLES.length, -1), t = this.tables_[ti]; if (!t || !t.dirty || hand) return;
        if (this.guests.some(g => g.table === ti && g.state !== 'out')) return;
        setHand({ k: 'dirty', n: t.dirty }); t.dirty = 0; break;
      }
      case 'sink': if (hand && hand.k === 'dirty') { this.sink += hand.n || 1; setHand(null); } break;
      case 'wash':
        if (hand || this.sink <= 0) return;
        this.washT += Math.min(0.35, Math.max(0, +a.dt || 0)); this.washWorkT = 0.3;
        if (this.washT >= WASH_T) { this.washT = 0; this.sink--; this.plates++; }
        this.dirty = true; break;
      case 'eat': {
        if (!hand || hand.k !== 'dish') return;
        setHand(a.away ? null : { k: 'dirty', n: 1 }); if (a.away) this.plates++;
        if (pid === this.myId) this.game.eatDish(hand.d); else this.game.net && this.game.net.send({ t: 'rev', k: 'ate', to: pid, d: hand.d });
        break;
      }
      case 'shelf': { // the warming shelf: park a dish, or take the last one back
        if (!(this.up.shelf > 0) || !close(KX - 1.4, SHELF_Z, 2.6)) return;
        if (hand && hand.k === 'dish') { if (this.shelf.length >= 3) return this.tell(pid, 'The shelf is full.'); this.shelf.push({ d: hand.d, q: hand.q }); setHand(null); }
        else if (!hand && this.shelf.length) setHand({ k: 'dish', ...this.shelf.pop() });
        break;
      }
      case 'drop': { // put what you're holding down on the floor, right where you stand
        if (!hand || !me) return;
        this.addFloor(hand, me.x + num(a.dx, -1, 1) * 0.7, me.z + num(a.dz, -1, 1) * 0.7); setHand(null); break;
      }
      case 'pick': {
        const f = this.floor.find(x => x.id === a.f); if (!f || hand || !close(f.x, f.z, 2.4)) return;
        this.floor = this.floor.filter(x => x !== f); setHand(cleanItem(f)); break;
      }
      case 'throw': { // it flies; where it lands decides what happens (a table: served; a stove: on it; the sink: in it)
        if (!hand || !me) return;
        const p = [num(a.p && a.p[0], me.x - 3, me.x + 3), num(a.p && a.p[1], me.y - 1, me.y + 4), num(a.p && a.p[2], me.z - 3, me.z + 3)];
        let v = [num(a.v && a.v[0], -20, 20), num(a.v && a.v[1], -10, 14), num(a.v && a.v[2], -20, 20)];
        const sp = Math.hypot(v[0], v[1], v[2]); if (sp > 18) v = v.map(x => x * 18 / sp);
        const land = this.flight(p, v), tid = this.nextFid++;
        this.tossQ.push({ id: tid, it: hand, p, v, land, t: land.t, pid });
        this.emit({ k: 'toss', id: tid, p: p.map(r2), v: v.map(r2), it: hand });
        setHand(null); break;
      }
      case 'swat': { // punched a pest (or hit it with a cleaver)
        const pe = this.pests.find(x => x.id === a.p); if (!pe || !close(pe.x, pe.z, a.far ? 30 : 3.5)) return;
        this.killPest(pe, pid); break;
      }
    }
  }
  putOn(i, rid, disc) {
    const s = this.st[i], type = STATIONS[i].type;
    const heat = type === 'board' ? 1 : 1 - 0.2 * (this.up.heat || 0);
    Object.assign(s, { dish: rid, phase: 1, t: 0, dur: COOK_T[type] * heat, workT: 0, q: 1, fireT: 0, douse: 0, disc });
    this.dirty = true;
  }
  finish(i, q, pid) {
    const s = this.st[i]; s.phase = 2; s.t = 0; s.q = q; this.dirty = true;
    if (s.disc) { s.disc = false; if (!this.known.includes(s.dish)) { this.known.push(s.dish); this.game.persist(); this.emit({ k: 'disc', d: s.dish, by: pid || '' }); } }
    else if (s.dish === 'slop' && pid) this.tell(pid, 'That\'s not a recipe. It\'s Mystery Slop now. Nobody orders it, but you can eat it (Q).');
    if (q === 2) this.emit({ k: 'perfect', i });
  }
  burn(i, pid) { const s = this.st[i]; s.phase = 3; s.t = 0; s.fireT = 0; this.dirty = true; this.emit({ k: 'burnt', i, by: pid || '' }); }
  serveTo(g, hand, pid, thrown) {
    const right = hand.d === g.dish, frac = Math.max(0, g.pat / g.maxPat), mult = 1 + 0.2 * (this.up.plates || 0), q = hand.q;
    let st = right ? (frac > 0.6 ? 5 : frac > 0.3 ? 4 : 3) : (frac > 0.5 ? 3 : 2);
    if (q === 2 && right) st = Math.min(5, st + 1);
    if (q === 0) st = Math.min(st, 2);
    let coins = RECIPES[hand.d].price * mult * (right ? 0.8 + 0.4 * frac : 0.55) * (st === 5 ? 1.25 : 1) * (q === 2 ? 1.25 : q === 0 ? 0.4 : 1) * (thrown && right ? 1.1 : 1);
    if (g.bounty && right) coins *= 3;
    coins = Math.max(1, Math.round(coins));
    // combo: right dish, still patient, not burnt → streak grows; the extra goes in the tip jar
    let tip = 0;
    if (right && frac > 0.3 && q > 0) {
      this.combo++; this.bestCombo = Math.max(this.bestCombo, this.combo);
      const reg = g.reg && this.regs[g.reg], friend = reg && reg.aff >= 5 ? 0.5 : 0;
      tip = Math.round(coins * (comboMult(this.combo) - 1 + friend));
      this.jar += tip;
    } else if (q === 0 || !right) { if (q === 0) this.breakCombo(); }
    if (q === 2 && right) this.perfects++;
    if (g.res) { giveBack(this.stock, g.dish); g.res = false; } // they took the substitute: their ingredients go back
    g.served = hand.d; g.sq = q; g.state = 'eat'; g.t = 5;
    if (g.grp && this.guests.some(o => o.grp === g.grp && o !== g && (o.state === 'wait' || o.state === 'in'))) g.hold = true;
    this.served++; this.earned += coins;
    this.emit({ k: 'coin', n: coins, x: r2(g.x), z: r2(g.z), by: pid, tip: st === 5 ? 1 : 0, sub: right ? 0 : 1, cb: right && q > 0 ? this.combo : 0, jt: tip, q, th: thrown ? 1 : 0, bo: g.bounty && right ? 1 : 0 });
    if (g.bounty && right) { this.bounties = this.game.save.bounties = this.bounties.filter(b => b.d !== g.dish); this.game.persist(); }
    if (right && RECIPES[hand.d].legend) { const s = this.game.save; s.buzz = Math.min(12, (s.buzz || 0) + 3); this.game.persist(); this.emit({ k: 'legend', d: hand.d }); }
    // regulars warm up (or cool off)
    if (g.reg) this.regMood(g, right && q > 0 ? 1 : 0);
    this.review(g, st, right ? g.dish : hand.d, RECIPES[hand.d].legend && right ? 2 : 1);
  }
  breakCombo() { if (this.combo >= 2) this.emit({ k: 'cbreak', n: this.combo }); this.combo = 0; }
  regMood(g, d) {
    const r = this.regs[g.reg] = this.regs[g.reg] || { aff: 0, n: 0 }, R = regOf(g.reg); if (!R) return;
    const was = r.aff; r.aff = Math.max(0, Math.min(5, r.aff + d)); r.n++;
    let gift = '';
    if (r.aff >= 3 && was < 3 && !r.gift) { r.gift = 1; if (!this.known.includes(R.gift)) { this.known.push(R.gift); gift = R.gift; } }
    this.game.persist();
    this.emit({ k: 'reg', r: g.reg, aff: r.aff, line: d > 0 ? 'yum' : d < 0 ? 'mad' : '', gift, x: r2(g.x), z: r2(g.z) });
  }
  review(g, st, dish, weight = 1, inLine = false) {
    const critic = !!g.critic, pool = inLine ? LINE_REVIEWS : (critic ? CRITIC_REVIEWS : REVIEWS)[st], txt = pool[Math.floor(Math.random() * pool.length)].replace(/\{d\}/g, dishName(dish));
    const w = critic ? 3 : weight;
    for (let k = 0; k < w; k++) this.rating.push(st);
    while (this.rating.length > 25) this.rating.shift();
    this.reviews.push({ s: st, t: txt });
    if (this.game.save && this.host) this.game.persist();
    this.emit({ k: 'review', s: st, tx: txt, x: r2(g.x), z: r2(g.z), avg: Math.round(this.avgOf(this.rating) * 10) / 10, cr: critic ? 1 : 0 });
  }

  // ---------- thrown things ----------
  // where an arc lands: tops of tables and counters catch it, otherwise the floor
  floorAt(x, z) {
    const h = this.y;
    for (let k = 0; k < this.tables(); k++) { const t = TABLES[k]; if (Math.hypot(x - t.x, z - t.z) < 0.75) return h + 1.08; }
    if (Math.abs(x - KX) < 0.6 && z > FRIDGE_Z + 0.6 && z < MENU_Z + 0.9) return h + 0.95;
    return this.game.world.height(x, z) + (this.onDeck(x, z) ? 0.1 : 0);
  }
  flight(p, v) {
    const P = [...p], V = [...v], dt = 1 / 60;
    for (let t = 0; t < 3; t += dt) {
      V[1] -= GRAV * dt; P[0] += V[0] * dt; P[1] += V[1] * dt; P[2] += V[2] * dt;
      const f = this.floorAt(P[0], P[2]);
      if (P[1] <= f && V[1] < 0) return { x: P[0], y: f, z: P[2], t };
    }
    return { x: P[0], y: this.floorAt(P[0], P[2]), z: P[2], t: 3 };
  }
  // host: the arc came down
  landToss(q) {
    const { it, land, pid } = q, x = land.x, z = land.z;
    // pests along the path get bonked
    for (const pe of this.pests) if (Math.hypot(pe.x - x, pe.z - z) < 1.1) { this.killPest(pe, pid); break; }
    if (it.k === 'dish') {
      // onto a table where someone's waiting: served (the one who wants it, if anyone does)
      for (let k = 0; k < this.tables(); k++) {
        const t = TABLES[k]; if (Math.hypot(x - t.x, z - t.z) > 1.5) continue;
        const waiting = this.guests.filter(g => g.table === k && g.state === 'wait');
        const g = waiting.find(w => w.dish === it.d) || waiting[0];
        if (g) { this.serveTo(g, it, pid, true); this.dirty = true; return; }
      }
      if (Math.abs(x - KX) < 0.9 && Math.abs(z - SHELF_Z) < 1 && this.up.shelf > 0 && this.shelf.length < 3) { this.shelf.push({ d: it.d, q: it.q }); this.dirty = true; return; }
    } else if (it.k === 'raw') {
      for (let k = 0; k < STATIONS.length; k++) {
        const s = this.st[k], def = STATIONS[k]; if (!this.stationOn(k) || s.phase !== 0 || Math.abs(x - KX) > 1.0 || Math.abs(z - def.z) > 0.8) continue;
        let rid = it.d, disc = false;
        if (it.mix) { rid = matchMix(it.mix, def.type) || 'slop'; disc = !!RECIPES[rid].secret && !this.known.includes(rid); }
        else if (RECIPES[rid].st !== def.type) continue;
        this.putOn(k, rid, disc); this.emit({ k: 'swish', x: r2(x), z: r2(z) }); return;
      }
    } else if (it.k === 'dirty' && Math.abs(x - KX) < 1.2 && Math.abs(z - SINK_Z) < 1.0) { this.sink += it.n || 1; this.emit({ k: 'swish', x: r2(x), z: r2(z) }); this.dirty = true; return; }
    this.addFloor(it, x, z, land.y);
  }
  addFloor(it, x, z, y) {
    const f = { ...cleanItem(it), id: this.nextFid++, x: r2(x), z: r2(z), y: r2(y != null ? y : this.floorAt(x, z)), t: 0 };
    this.floor.push(f);
    while (this.floor.length > 16) this.expireFloor(this.floor[0]);
    this.dirty = true;
  }
  // a floor item nobody picked up (out in the wild, or too many): plates find their way back, food goes back in the fridge
  expireFloor(f) {
    this.floor = this.floor.filter(x => x !== f);
    if (f.k === 'dish' || f.k === 'dirty') this.sink += f.n || 1;
    else if (f.k === 'raw') { if (f.mix) for (const k of f.mix) this.stock[k] = (this.stock[k] || 0) + 1; else giveBack(this.stock, f.d); }
    this.dirty = true;
  }

  // ---------- pests ----------
  killPest(pe, pid) {
    this.pests = this.pests.filter(x => x !== pe);
    this.stock.slime_body = Math.min(99, (this.stock.slime_body || 0) + 1);
    this.emit({ k: 'splat', x: r2(pe.x), z: r2(pe.z), by: pid || '' }); this.dirty = true;
  }
  simPests(dt) {
    if (this.open && this.day >= 2) {
      this.pestT -= dt;
      if (this.pestT <= 0 && this.pests.length < 2) {
        this.pestT = 30 + Math.random() * 30;
        const side = Math.random() < 0.5, z1 = DECK_Z1[this.L];
        const pe = { id: this.nextPid++, x: side ? DECK.x0 - 2 : HUT.x + Math.random() * 4, z: side ? DECK.z0 + Math.random() * (z1 - DECK.z0) : z1 + 2, st: 0, t: 0, ate: 0 };
        this.pests.push(pe); this.emit({ k: 'pest' });
      }
    }
    const fx = KX - 1.25, fz = FRIDGE_Z;
    for (const pe of this.pests) {
      pe.t += dt;
      if (pe.st === 0) {         // hop to the fridge
        const dx = fx - pe.x, dz = fz - pe.z, d = Math.hypot(dx, dz);
        if (d < 0.3) { pe.st = 1; pe.t = 0; } else { const sp = Math.min(d, dt * 1.7 * (0.5 + Math.abs(Math.sin(pe.t * 4)))); pe.x += dx / d * sp; pe.z += dz / d * sp; }
      } else if (pe.st === 1) {  // nibble: one thing every few seconds
        if (pe.t > 3.5) {
          pe.t = 0; const ids = Object.keys(this.stock).filter(k => this.stock[k] > 0);
          if (ids.length) { const k = ids[Math.floor(Math.random() * ids.length)]; this.stock[k]--; if (this.stock[k] <= 0) delete this.stock[k]; pe.ate++; this.emit({ k: 'nibble', it: k }); }
          if (pe.ate >= 3 || !ids.length) pe.st = 2;
        }
      } else {                   // full: wander off the deck
        pe.x -= dt * 2; if (pe.x < DECK.x0 - 6) pe.gone = true;
      }
    }
    if (this.pests.some(p => p.gone)) this.pests = this.pests.filter(p => !p.gone);
    if (this.pests.length) this.dirty = true;
  }
  // the slime busboy: carries dirty plates from tables to the sink, one table at a time
  simBus(dt) {
    if (!(this.up.slimey > 0)) return;
    const b = this.bus, go = (x, z, sp) => { const dx = x - b.x, dz = z - b.z, d = Math.hypot(dx, dz); if (d < 0.2) return true; const s = Math.min(d, dt * sp); b.x += dx / d * s; b.z += dz / d * s; this.dirty = true; return false; };
    if (b.phase === 'home' || b.phase === 'fetch') {
      if (b.phase === 'home') {
        const k = this.tables_.findIndex((t, ti) => t.dirty > 0 && ti < this.tables() && !this.guests.some(g => g.table === ti && g.state !== 'out'));
        if (k >= 0) { b.phase = 'fetch'; b.tb = k; } else go(KX - 1.6, SHELF_Z + 1.4, 2.2);
      }
      if (b.phase === 'fetch') {
        const t = TABLES[b.tb], tt = this.tables_[b.tb];
        if (!tt || !tt.dirty) { b.phase = 'home'; return; }
        if (go(t.x + 0.9, t.z, 2.6)) { b.carry = tt.dirty; tt.dirty = 0; b.phase = 'sink'; this.dirty = true; }
      }
    } else if (b.phase === 'sink') {
      if (go(KX - 1.3, SINK_Z, 2.6)) { this.sink += b.carry; b.carry = 0; b.phase = 'home'; this.dirty = true; }
    }
  }

  // ---------- host simulation ----------
  simulate(dt) {
    let fires = 0;
    for (let i = 0; i < this.st.length; i++) {
      const s = this.st[i]; if (!s.phase) continue;
      if (s.workT > 0) { s.workT -= dt; if (s.workT <= 0) { this.dirty = true; if (s.phase === 1 && s.t / s.dur >= ZONE.good) this.finish(i, s.t / s.dur >= ZONE.perfect ? 2 : 1); } }
      if (s.phase === 2 && STATIONS[i].type !== 'board') { s.t += dt; if (s.t >= BURN_T) this.burn(i); }
      // burnt and left alone: it catches fire
      if (s.phase === 3) { s.fireT += dt; if (s.fireT >= FIRE_T) { s.phase = 4; s.fireT = 0; s.douse = 0; this.dirty = true; this.emit({ k: 'fire', i }); } }
      if (s.phase === 4) {
        fires++; s.fireT += dt; if (s.workT <= 0 && s.douse > 0) s.douse = Math.max(0, s.douse - dt * 0.5);
        // ... and spreads to the next stove along if nobody puts it out
        if (s.fireT >= SPREAD_T) {
          s.fireT = 0;
          for (const k of [i - 1, i + 1]) { const n = this.st[k]; if (n && this.stationOn(k) && STATIONS[k].type !== 'board' && n.phase !== 4) { Object.assign(n, { dish: n.dish || 'slop', phase: 4, fireT: 0, douse: 0 }); this.emit({ k: 'fire', i: k }); break; } }
        }
      }
    }
    this.fires = fires;
    if (this.washWorkT > 0) { this.washWorkT -= dt; if (this.washWorkT <= 0) this.dirty = true; }
    if (this.up.scrub > 0 && this.sink > 0) { this.scrubT += dt; if (this.scrubT >= SCRUB_T) { this.scrubT = 0; this.sink--; this.plates++; this.dirty = true; } }
    // thrown things in the air
    for (const q of this.tossQ) { q.t -= dt; if (q.t <= 0) { q.done = true; this.landToss(q); } }
    if (this.tossQ.some(q => q.done)) this.tossQ = this.tossQ.filter(q => !q.done);
    // stuff left lying around outside the hut goes back where it belongs after a minute
    for (const f of this.floor) { f.t += dt; if (f.t > 60 && !this.near(f, HUT.r + 2)) f.exp = true; }
    for (const f of this.floor.filter(x => x.exp)) this.expireFloor(f);
    this.simBus(dt);
    this.simPests(dt);
    if (!this.open) return;
    // everybody wandered off mid-service: close up after a minute
    const G = this.game, anyone = (G.player && this.near(G.player.pos, HUT.r + 10)) || [...G.remotes.values()].some(r => r.pos && this.near(r.pos, HUT.r + 10));
    this.awayT = anyone ? 0 : (this.awayT || 0) + dt;
    if (this.awayT > 60) { this.awayT = 0; for (const g of this.guests) if (g.state === 'wait') { this.leave(g, 'angry'); this.angry++; } this.left = 0; this.specials = 0; this.bountyQ = []; this.guests = []; this.closeNight(); return; }
    // new guests while there's a clean free table and something to sell
    this.spawnT -= dt;
    const busy = new Set(this.guests.filter(g => g.state !== 'out').map(g => g.table));
    const free = [...Array(this.tables()).keys()].filter(i => !busy.has(i) && !this.tables_[i].dirty);
    const menu = menuOf(this.stock, this.known);
    // the night gets harder as it goes: arrivals speed up, patience shrinks, then the rush
    this.nightT = (this.nightT || 0) + dt; const heat = Math.min(1, this.nightT / 150);
    if (!this.rush && heat >= 0.5 && (this.left > 2 || this.specials > 0)) { this.rush = true; this.emit({ k: 'rush' }); }
    // a free table goes to whoever's been waiting in line first
    const line = this.guests.filter(g => g.state === 'q').sort((a, b) => a.id - b.id);
    while (line.length && free.length) this.seat(line.shift(), free.splice(Math.floor(Math.random() * free.length), 1)[0]);
    if (this.spawnT <= 0 && (this.left > 0 || this.specials > 0 || this.bountyQ.length) && (free.length || line.length < LINE_MAX) && (menu.length || this.bountyQ.length)) {
      this.spawnT = Math.max(2.6, (this.day <= 1 ? 9.5 : 8 - this.day * 0.35) * (1 - 0.45 * heat)) * (0.7 + Math.random() * 0.6);
      this.spawnParty(free.length ? free[Math.floor(Math.random() * free.length)] : -1, menu);
    }
    const smoke = 1 + 0.5 * Math.min(2, fires); // a kitchen fire makes everyone impatient
    for (const g of this.guests) {
      if (g.state === 'in' || g.state === 'out') {
        const wp = g.path[g.pi]; if (!wp) continue;
        const dx = wp.x - g.x, dz = wp.z - g.z, d = Math.hypot(dx, dz);
        if (d < 0.08) { g.pi++; if (g.pi >= g.path.length) { if (g.state === 'in') { g.state = 'wait'; g.yaw = SEATS[g.seat].yaw; this.dirty = true; if (g.reg || g.bounty) this.emit({ k: 'hello', g: g.id, r: g.reg || '', bo: g.bounty ? g.dish : '' }); } else g.gone = true; } continue; }
        const st = Math.min(d, WALK * dt); g.x += dx / d * st; g.z += dz / d * st; g.yaw = lerpAngle(g.yaw, Math.atan2(dx, dz), Math.min(1, dt * 10));
      } else if (g.state === 'q') {
        // shuffle up the line; standing there makes them crankier than sitting down would
        const k = line.indexOf(g), spot = lineSpot(this.L, Math.max(0, k)), dx = spot.x - g.x, dz = spot.z - g.z, d = Math.hypot(dx, dz);
        if (d > 0.08) { const st = Math.min(d, WALK * dt); g.x += dx / d * st; g.z += dz / d * st; g.yaw = lerpAngle(g.yaw, Math.atan2(dx, dz), Math.min(1, dt * 10)); }
        else g.yaw = lerpAngle(g.yaw, Math.atan2(doorOf(this.L).x - g.x, doorOf(this.L).z - g.z), Math.min(1, dt * 5));
        g.pat -= dt * smoke;
        if (g.pat <= 0) { this.leave(g, 'angry'); this.angry++; this.review(g, 1, g.dish, 1, true); this.breakCombo(); this.dirty = true; }
      } else if (g.state === 'wait') {
        g.pat -= dt * smoke;
        if (g.pat <= 0) {
          // one runs out of patience: the whole party storms out
          const party = g.grp ? this.guests.filter(o => o.grp === g.grp && o.state === 'wait') : [g];
          for (const o of party) { this.leave(o, 'angry'); this.angry++; this.review(o, 1, o.dish); }
          for (const o of this.guests) if (g.grp && o.grp === g.grp) o.hold = false;
          this.breakCombo(); this.dirty = true;
        }
      } else if (g.state === 'eat') {
        if (g.hold) { if (!this.guests.some(o => o.grp === g.grp && (o.state === 'wait' || o.state === 'in'))) { g.hold = false; if (g.grp && !this.grpPaid?.has(g.grp)) this.groupBonus(g); } this.dirty = true; }
        else { g.t -= dt; if (g.t <= 0) { this.leave(g, 'ate'); this.dirty = true; } }
      }
    }
    if (this.guests.some(g => g.gone)) { this.guests = this.guests.filter(g => !g.gone); this.dirty = true; }
    // nobody left to come, nobody still here → morning
    const nobody = !this.guests.some(g => g.state !== 'out');
    if (nobody && ((this.left <= 0 && this.specials <= 0 && !this.bountyQ.length) || (!menu.length && !this.bountyQ.length)) && this.spawnT <= 0) this.closeNight();
  }
  groupBonus(g) {
    (this.grpPaid = this.grpPaid || new Set()).add(g.grp);
    const party = this.guests.filter(o => o.grp === g.grp && o.state === 'eat'); if (party.length < 2) return;
    const bonus = Math.round(party.reduce((a, o) => a + RECIPES[o.served].price, 0) * 0.25);
    this.earned += bonus; this.emit({ k: 'coin', n: bonus, x: r2(g.x), z: r2(g.z), by: '', grp: party.length });
  }
  // who walks in: a bounty hunter you owe, a group, a regular, the critic, or just someone hungry
  spawnParty(table, menu) {
    const pick = () => {
      const w = menu.map(k => (RECIPES[k].legend ? 2 : ITEMS[k] && !ITEMS[k].veg ? 3 : RECIPES[k].secret ? 2.5 : 1));
      let r = Math.random() * w.reduce((a, b) => a + b, 0), dish = menu[0];
      for (let i = 0; i < menu.length; i++) { r -= w[i]; if (r <= 0) { dish = menu[i]; break; } }
      return dish;
    };
    const base = { table, res: true };
    const queued = table < 0;
    if (this.bountyQ.length) { const d = this.bountyQ.shift(), have = canMake(this.stock, d); if (have) takeFrom(this.stock, d); return this.addGuest({ ...base, seat: 0, dish: d, res: have, bounty: true }); }
    const stockOk = (d) => canMake(this.stock, d);
    // a group: 2-3 who eat together
    if (!queued && this.left >= 2 && this.day >= 2 && Math.random() < 0.22) {
      const n = Math.min(this.left, Math.random() < 0.4 ? 3 : 2), grp = this.nextGrp++;
      for (let k = 0; k < n; k++) { const m = menuOf(this.stock, this.known); if (!m.length) break; const d = m.includes(pick()) ? pick() : m[0]; if (!stockOk(d)) break; takeFrom(this.stock, d); this.left--; this.addGuest({ ...base, seat: k, dish: d, grp }); }
      return;
    }
    // someone who wants a monster dish you can't make: they'll leave a bounty
    const wish = Object.keys(RECIPES).filter(k => ITEMS[k] && !ITEMS[k].veg && !canMake(this.stock, k) && !RECIPES[k].legend);
    if (this.specials > 0 && wish.length && (this.left <= 0 || Math.random() < 0.3)) {
      const d = wish[Math.floor(Math.random() * wish.length)]; this.specials--; this.wishes.push(d);
      return this.addGuest({ ...base, seat: 0, dish: d, res: false, special: true });
    }
    if (this.left <= 0) return;
    // a regular (night 2+, one of each at a time)
    const here = new Set(this.guests.filter(g => g.state !== 'out' && g.reg).map(g => g.reg));
    const regs = this.day >= 2 ? REG_IDS.filter(r => !here.has(r)) : [];
    if (regs.length && Math.random() < 0.25) {
      const rid = regs[Math.floor(Math.random() * regs.length)], R = regOf(rid);
      const fav = R.likes.filter(d => menu.includes(d)); const d = fav.length ? fav[Math.floor(Math.random() * fav.length)] : pick();
      takeFrom(this.stock, d); this.left--;
      return this.addGuest({ ...base, seat: 0, dish: d, reg: rid, ch: R.ch });
    }
    const d = pick(); takeFrom(this.stock, d); this.left--;
    const critic = this.critic === 1 && this.served >= 2;
    if (critic) this.critic = 2;
    this.addGuest({ ...base, seat: 0, dish: d, critic });
  }
  patienceFor(o) {
    const heat = Math.min(1, (this.nightT || 0) / 150);
    let patience = (66 - Math.min(22, this.day * 1.6)) * (1 - 0.28 * heat) * (1 + 0.25 * (this.up.decor || 0));
    if (o.critic) patience *= 0.8;
    if (o.grp) patience *= 1.25;
    if (o.reg) { const r = this.regs[o.reg]; patience *= 1 + 0.06 * ((r && r.aff) || 0); }
    return patience;
  }
  addGuest(o) {
    const g = {
      id: this.nextGid++, ch: o.ch || GUEST_BODIES[Math.floor(Math.random() * GUEST_BODIES.length)], table: -1, seat: o.seat || 0, dish: o.dish, res: o.res, special: !!o.special,
      bounty: !!o.bounty, reg: o.reg || '', critic: !!o.critic, grp: o.grp || 0, hold: false,
      x: ROAD.x + (o.seat || 0) * 0.6, z: ROAD.z + (o.seat || 0) * 0.8, yaw: 0, state: 'q', path: [], pi: 0, pat: 1, maxPat: 1, angry: false, t: 0,
    };
    this.guests.push(g);
    if (o.table >= 0) this.seat(g, o.table);
    else { const p = 0.6 * this.patienceFor(o); g.pat = g.maxPat = p; } // no table: join the line (less patient out there)
    this.dirty = true;
  }
  // walk in and sit down at table ti
  seat(g, ti) {
    const t = TABLES[ti], S = SEATS[g.seat || 0], seat = { x: t.x + S.dx, z: t.z + S.dz };
    const fresh = this.patienceFor(g), frac = g.state === 'q' ? Math.max(0.55, g.pat / g.maxPat) : 1;
    g.table = ti; g.state = 'in'; g.pi = 0; g.path = [doorOf(this.L), { x: LANE_X, z: seat.z }, seat];
    g.pat = g.maxPat = fresh; g.pat *= frac; // a long wait in line carries over a little
    this.dirty = true;
  }
  leave(g, why) {
    const queued = g.state === 'q';
    g.state = 'out'; g.angry = why === 'angry'; g.pi = 0; g.path = queued ? [ROAD] : [{ x: LANE_X, z: g.z }, doorOf(this.L), ROAD]; g.hold = false;
    if (g.res) { giveBack(this.stock, g.dish); g.res = false; } // they never got it: the ingredients go back
    if (why === 'ate' && this.tables_[g.table]) this.tables_[g.table].dirty++; // and they leave the plate
    if (why === 'angry') { this.emit({ k: 'angry', x: r2(g.x), z: r2(g.z) }); if (g.reg) this.regMood(g, -1); }
    // a hunter who didn't get what they asked for will be back for it tomorrow (and pay triple)
    if (g.special && why !== 'ate' && this.bounties.length < 3 && !this.bounties.some(b => b.d === g.dish)) {
      this.bounties.push({ d: g.dish, night: this.day + 1, exp: this.day + 2 }); this.game.save.bounties = this.bounties; this.game.persist();
      this.emit({ k: 'bounty', d: g.dish });
    }
    if (g.special && why === 'ate' && g.served !== g.dish && this.bounties.length < 3 && !this.bounties.some(b => b.d === g.dish)) {
      this.bounties.push({ d: g.dish, night: this.day + 1, exp: this.day + 2 }); this.game.save.bounties = this.bounties; this.game.persist();
      this.emit({ k: 'bounty', d: g.dish });
    }
  }
  closeNight(quiet) {
    this.open = false;
    const best = this.reviews.slice().sort((a, b) => b.s - a.s), pick = [best[0], best[best.length - 1]].filter((x, i, a) => x && a.indexOf(x) === i);
    const sum = { day: this.day, served: this.served, angry: this.angry, earned: this.earned, avg: this.reviews.length ? Math.round(this.avgOf(this.reviews.map(r => r.s)) * 10) / 10 : 0, rv: pick, wish: [...new Set(this.wishes)].slice(0, 3), jar: this.jar, best: this.bestCombo, perf: this.perfects };
    this.day++; this.left = 0; this.specials = 0; this.bountyQ = []; this.combo = 0;
    for (const g of this.guests) if (g.res && g.dish) giveBack(this.stock, g.dish);
    this.guests = []; this.pests = []; this.grpPaid = null; this.dirty = true;
    // bounties that weren't collected in time are gone
    this.bounties = this.game.save.bounties = (this.bounties || []).filter(b => b.exp >= this.day);
    // overnight the dishwasher fairy comes
    this.tables_.forEach(t => { t.dirty = 0; }); this.plates = this.plateMax(); this.sink = 0; this.washT = 0;
    if (this.host) { this.game.save.day = this.day; this.game.persist(); }
    if (!quiet) { this.emit({ k: 'close', ...sum }); if (this.jar > 0) this.emit({ k: 'coin', n: this.jar, x: r2(JAR.x), z: r2(JAR.z), by: '', jar: 1 }); }
    this.jar = 0;
  }

  // ---------- events (everyone) ----------
  onEvent(m) {
    const G = this.game, y = this.y;
    const near = (x, z, d = 25) => G.player && Math.hypot(G.player.pos.x - x, G.player.pos.z - z) < d;
    const P = (x, z) => [num(x, -5000, 5000), num(z, -5000, 5000)];
    switch (m.k) {
      case 'open': {
        const buzz = int(m.buzz, 0, 30);
        G.ui.banner('DINNER SERVICE', `Night ${int(m.day, 1, 9999, 1)} · ${int(m.n, 0, 999)} hungry customers on the way${buzz ? ' · word got around' : ''}`, 3200); G.sound.bell(); this.bellSwing = 1;
        break;
      }
      case 'close': {
        const avg = num(m.avg, 0, 5), ang = int(m.angry, 0, 1e4), best = int(m.best, 0, 999), jar = int(m.jar, 0, 1e6), perf = int(m.perf, 0, 999);
        G.ui.banner('MORNING', `Night ${int(m.day, 1, 9999, 1)}: served ${int(m.served, 0, 1e4)}${ang ? ` · ${ang} stormed out` : ''}${avg ? ` · ★${avg}` : ''} · +${int(m.earned, 0, 1e7)} coins${jar ? ` · tips ${jar}` : ''}${best >= 2 ? ` · best combo ${best}` : ''}${perf ? ` · ${perf} perfect` : ''}`, 5200); G.sound.levelUp();
        (Array.isArray(m.rv) ? m.rv.slice(0, 2) : []).forEach((r, i) => { if (!r) return; const s = int(r.s, 1, 5, 3); setTimeout(() => G.ui.toast(`${stars(s)} <i>"${esc(String(r.t).slice(0, 140))}"</i>`, s >= 4 ? 'good' : s <= 2 ? 'bad' : '', 5000), 1200 + i * 900); });
        break;
      }
      case 'coin': {
        m.n = int(m.n, 0, 2000); const [x, z] = P(m.x, m.z);
        G.save.coins = (G.save.coins || 0) + m.n; G.persist();
        G.fx.number(x, y + 2.3, z, `+${m.n}`, '#f0b65a', m.n >= 20);
        G.fx.emit(x, y + 1.8, z, 12, { colors: ['#f0b65a', '#f7e08a'], speed: 2, up: 3, size: 0.1, life: 0.8, gravity: 6 });
        const cb = int(m.cb, 0, 999), jt = int(m.jt, 0, 2000);
        G.sound.coin(cb);
        if (jt) { this.jarShow = (this.jarShow || 0) + jt; G.fx.emit(JAR.x, y + 1.5, JAR.z, 8, { colors: ['#f0b65a', '#f7e08a'], speed: 1, up: 2, size: 0.08, life: 0.6, gravity: 6 }); }
        if (cb >= 2) G.fx.number(x, y + 3.0, z, `COMBO ${cb}`, cb >= 8 ? '#e58a9a' : cb >= 5 ? '#f7e08a' : '#bbc26a', cb >= 5);
        if (m.jar) { this.jarShow = 0; G.ui.toast(`Tip jar emptied: <b>+${m.n} coins</b>`, 'good', 3200); }
        else if (m.grp) G.ui.toast(`The table of ${int(m.grp, 2, 3, 2)} ate together. Group bonus +${m.n}.`, 'good', 2200);
        else if (m.bo) G.ui.banner('BOUNTY PAID', `+${m.n} coins. Triple, like they promised.`, 2600);
        else if (m.by === this.myId) {
          if (m.sub) G.ui.toast('They took the substitute. Half price.', '', 1800);
          else if (int(m.q, 0, 2, 1) === 2) G.ui.toast(`<b>PERFECT</b>${m.th ? ' · and caught it' : ''}`, 'good', 1400);
          else if (m.th) G.ui.toast('Nice throw. They caught it.', 'good', 1400);
          else if (m.tip) G.ui.toast('Fast service. They tipped.', 'good', 1600);
        }
        break;
      }
      case 'rush': G.ui.banner('RUSH HOUR', 'They\'re coming in faster now. Keep up.', 2600); G.sound.bell(); this.bellSwing = 1; break;
      case 'cbreak': if (int(m.n, 0, 999) >= 2) { G.ui.toast(`Combo broken at ${int(m.n, 0, 999)}.`, 'bad', 1600); G.sound.angry(); } break;
      case 'review': {
        m.s = int(m.s, 1, 5, 3); const [x, z] = P(m.x, m.z); m.tx = esc(String(m.tx).slice(0, 160));
        this.ratingAvg = num(m.avg, 0, 5); this.drawSign && this.drawSign();
        G.fx.number(x, y + 2.9, z, '★'.repeat(m.s), m.s >= 4 ? '#f0b65a' : m.s <= 2 ? '#b34a37' : '#f1ead2', m.s >= 5);
        if (m.cr) G.ui.banner('THAT WAS THE CRITIC', `${'★'.repeat(m.s)}${'☆'.repeat(5 - m.s)} · their review counts three times`, 3600);
        if (near(x, z) || m.cr) G.ui.toast(`${stars(m.s)} <i>${m.cr ? '' : '"'}${m.tx}${m.cr ? '' : '"'}</i>`, m.s >= 4 ? 'good' : m.s <= 2 ? 'bad' : '', m.cr ? 6000 : 2600);
        break;
      }
      case 'angry': { const [x, z] = P(m.x, m.z); G.fx.emit(x, y + 2, z, 16, { colors: ['#b34a37', '#3b3342'], speed: 1.5, up: 2, size: 0.18, life: 0.9, gravity: -1 }); G.sound.angry(); break; }
      case 'ate': if (m.to === this.myId && own(RECIPES, m.d)) G.eatDish(m.d); break;
      case 'msg': if (m.to === this.myId) G.ui.toast(esc(String(m.m).slice(0, 160)), '', 2400); break;
      case 'perfect': { const i = int(m.i, 0, STATIONS.length - 1); G.fx.emit(KX - 0.2, this.stObjs[i].top + 0.4, STATIONS[i].z, 18, { colors: ['#f7e08a', '#f0b65a', '#f1ead2'], speed: 2.5, up: 3, size: 0.09, life: 0.7, gravity: 4 }); G.sound.perfect(); break; }
      case 'burnt': if (m.by === this.myId) G.ui.toast('Overcooked. Scrape it off before it catches fire.', 'bad', 2200); break;
      case 'fire': { const i = int(m.i, 0, STATIONS.length - 1); G.sound.fire(); if (near(KX, STATIONS[i].z, 40)) G.ui.toast('<b>FIRE!</b> Hold E at the stove to beat it out. Customers hate smoke.', 'bad', 3000); break; }
      case 'out': { const i = int(m.i, 0, STATIONS.length - 1); G.fx.emit(KX - 0.2, this.stObjs[i].top + 0.3, STATIONS[i].z, 24, { colors: ['#d6cdb3', '#8a7f88', '#f1ead2'], speed: 1.5, up: 2.5, size: 0.2, life: 1.1, gravity: -1 }); G.sound.wash(); break; }
      case 'disc': if (own(RECIPES, m.d) && RECIPES[m.d].secret) {
        const s = G.save; s.known = s.known || []; if (!s.known.includes(m.d)) { s.known.push(m.d); G.persist(); }
        if (!this.known.includes(m.d)) this.known.push(m.d);
        G.ui.banner('NEW RECIPE', `You invented ${dishName(m.d)}. It's on the menu now.`, 3600); G.sound.heart();
      } break;
      case 'legend': if (own(RECIPES, m.d)) { G.ui.banner('LEGENDARY', `${dishName(m.d)} served. Word will get around: more customers tomorrow.`, 3600); G.sound.heart(); } break;
      case 'reg': {
        const R = regOf(m.r); if (!R) break; const aff = int(m.aff, 0, 5), [x, z] = P(m.x, m.z);
        const line = m.line === 'yum' ? R.yum : m.line === 'mad' ? R.mad : '';
        if (line && near(x, z, 30)) G.ui.toast(`<b>${esc(R.name)}</b> ${'♥'.repeat(aff)}${'♡'.repeat(5 - aff)}<br><i>"${esc(line)}"</i>`, m.line === 'mad' ? 'bad' : 'good', 3000);
        if (own(RECIPES, m.gift) && RECIPES[m.gift].secret) {
          const s = G.save; s.known = s.known || []; if (!s.known.includes(m.gift)) { s.known.push(m.gift); G.persist(); }
          if (!this.known.includes(m.gift)) this.known.push(m.gift);
          setTimeout(() => G.ui.banner('A SECRET RECIPE', `${R.name} wrote down ${dishName(m.gift)} for you.`, 3800), 1500);
        }
        if (aff >= 5 && m.line === 'yum') this.regs[m.r] = { ...(this.regs[m.r] || {}), aff };
        for (const o of this.guestObjs.values()) if (o.reg === m.r) o.tagKey = null;
        if (this.regs[m.r]) this.regs[m.r].aff = aff; else this.regs[m.r] = { aff };
        break;
      }
      case 'hello': {
        const R = regOf(m.r);
        if (R) { const g = this.guests.find(x => x.id === m.g); if (!g || near(g.x, g.z, 30)) G.ui.toast(`<b>${esc(R.name)}</b>: <i>"${esc(R.hi)}"</i>`, '', 3000); }
        else if (own(RECIPES, m.bo)) G.ui.toast(`A bounty hunter is back for <b>${esc(dishName(m.bo))}</b>. Serve it for triple.`, 'tip', 3600);
        break;
      }
      case 'bounty': if (own(RECIPES, m.d)) G.ui.toast(`Bounty posted: <b>${esc(dishName(m.d))}</b>. They'll be back tomorrow night and pay triple. Go hunt.`, 'tip', 5200); break;
      case 'pest': G.ui.toast('A slime is sneaking up on the fridge. Punch it!', 'bad', 2600); G.sound.monster('slime'); break;
      case 'nibble': if (own(ITEMS, m.it) && G.player && this.near(G.player.pos, HUT.r + 6)) { G.ui.toast(`A slime ate your ${esc(itemName(m.it).toLowerCase())}!`, 'bad', 1800); G.sound.chomp(); } break;
      case 'splat': { const [x, z] = P(m.x, m.z); G.fx.goo(x, y + 0.4, z, 20); G.sound.hit(false); if (m.by === this.myId) G.ui.toast('Splat. +1 slime jelly for the fridge.', 'good', 1600); break; }
      case 'swish': { const [x, z] = P(m.x, m.z); G.fx.emit(x, y + 1.1, z, 10, { colors: ['#f1ead2', '#f7e08a'], speed: 1.5, up: 2, size: 0.08, life: 0.5, gravity: 6 }); G.sound.plate(); break; }
      case 'toss': {
        const it = cleanItem(m.it), p = Array.isArray(m.p) ? m.p.slice(0, 3).map(v => num(v, -5000, 5000)) : null, v = Array.isArray(m.v) ? m.v.slice(0, 3).map(v2 => num(v2, -30, 30)) : null;
        if (!it || !p || !v || p.length < 3 || v.length < 3 || this.flying.length > 20) break;
        const o = this.makeHeld(it); o.position.set(...p); this.scene.add(o);
        this.flying.push({ o, v: new THREE.Vector3(...v), t: this.flight(p, v).t, spin: (Math.random() - 0.5) * 10 });
        G.sound.swing();
        break;
      }
    }
  }

  // ---------- network mirror ----------
  snapshot() {
    return {
      t: 'rs', o: this.open ? 1 : 0, d: this.day, k: this.stock, up: this.up, h: this.hands,
      g: this.guests.map(g => [g.id, g.ch, r2(g.x), r2(g.z), r2(g.yaw), GS.indexOf(g.state), g.dish, Math.round(Math.max(0, g.pat / g.maxPat) * 100), g.angry ? 1 : 0, g.table, g.res ? 1 : 0, g.special ? 1 : 0, g.served || 0,
        (g.critic ? 1 : 0) | (g.grp ? 2 : 0) | (g.bounty ? 4 : 0) | (g.hold ? 8 : 0), g.reg || '', g.seat, g.grp || 0, g.sq == null ? 1 : g.sq]),
      s: this.st.map((s, i) => [s.dish || 0, s.phase, Math.round(Math.min(1.2, s.phase === 1 ? s.t / s.dur : s.phase === 2 && STATIONS[i].type !== 'board' ? s.t / BURN_T : s.phase === 4 ? s.douse / DOUSE_T : 0) * 100), s.workT > 0 ? 1 : 0, s.q]),
      n: [this.served, this.angry, this.earned, this.left + this.specials + this.bountyQ.length, this.combo, this.jar, this.bestCombo],
      p: [this.plates, this.sink, Math.round(this.washT / WASH_T * 100), this.washWorkT > 0 ? 1 : 0],
      tb: this.tables_.map(t => t.dirty),
      r: this.rating.length ? Math.round(this.avgOf(this.rating) * 10) : 0,
      fl: this.floor.map(f => [f.id, f.k, f.d || 0, f.q == null ? 1 : f.q, f.n || 1, f.mix || 0, f.x, f.y, f.z]),
      pe: this.pests.map(p => [p.id, r2(p.x), r2(p.z), p.st]),
      bb: [r2(this.bus.x), r2(this.bus.z), this.bus.carry],
      sh: this.shelf.map(s => [s.d, s.q]),
      kn: this.known, bo: this.bounties.map(b => [b.d, b.night]),
      rg: Object.fromEntries(Object.entries(this.regs).map(([k, v]) => [k, v.aff || 0])),
    };
  }
  sendSnap(to) { if (this.game.net && this.host) this.game.net.send(to ? { ...this.snapshot(), to } : this.snapshot()); }
  // the host's kitchen, mirrored. Everything is checked: a bad snapshot must not break our game.
  applySnap(m) {
    if (this.host) return;
    const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
    const items = (o) => { const out = {}; if (o && typeof o === 'object') for (const [k, v] of Object.entries(o).slice(0, 60)) if (own(ITEMS, k)) { const n = int(v, 0, 999); if (n) out[k] = n; } return out; };
    const up = {}; if (m.up && typeof m.up === 'object') for (const k of Object.keys(UPGRADES)) { const v = int(m.up[k], 0, 9); if (v) up[k] = v; }
    const hands = {}; if (m.h && typeof m.h === 'object') for (const [pid, h] of Object.entries(m.h).slice(0, 8)) { const c = cleanItem(h); if (c && typeof pid === 'string' && pid.length < 40) hands[pid] = c; }
    const upSig = JSON.stringify(up);
    this.open = !!m.o; this.day = int(m.d, 1, 9999, 1); this.stock = items(m.k); this.hands = hands;
    if (upSig !== this.upSig) { this.upSig = upSig; this.up = up; this.refreshLayout(); }
    this.known = arr(m.kn, 40).filter(k => own(RECIPES, k) && RECIPES[k].secret);
    this.bounties = arr(m.bo, 3).filter(b => Array.isArray(b) && own(RECIPES, b[0])).map(b => ({ d: b[0], night: int(b[1], 1, 1e4, 1) }));
    this.regs = {}; if (m.rg && typeof m.rg === 'object') for (const r of REG_IDS) if (m.rg[r] != null) this.regs[r] = { aff: int(m.rg[r], 0, 5) };
    this.guests = arr(m.g, TABLES.length * 3).filter(a => Array.isArray(a) && own(RECIPES, a[6])).map(a => {
      const gid = int(a[0], 0, 1e9), old = this.guests.find(g => g.id === gid);
      const g = old || { id: gid, x: num(a[2], -5000, 5000), z: num(a[3], -5000, 5000), yaw: num(a[4], -10, 10) };
      const fl = int(a[13], 0, 15);
      Object.assign(g, {
        ch: GUEST_BODIES.includes(a[1]) ? a[1] : GUEST_BODIES[0], tx: num(a[2], -5000, 5000), tz: num(a[3], -5000, 5000), tyaw: num(a[4], -10, 10), state: GS[int(a[5], 0, 4)], dish: a[6], pat: num(a[7], 0, 100) / 100, maxPat: 1,
        angry: !!a[8], table: int(a[9], -1, TABLES.length - 1), res: !!a[10], special: !!a[11], served: own(RECIPES, a[12]) ? a[12] : null,
        critic: !!(fl & 1), grp: fl & 2 ? int(a[16], 1, 1e9, 1) : 0, bounty: !!(fl & 4), hold: !!(fl & 8), reg: REG_IDS.includes(a[14]) ? a[14] : '', seat: int(a[15], 0, 2), sq: int(a[17], 0, 2, 1),
      });
      return g;
    });
    arr(m.s, STATIONS.length).forEach((a, i) => { const s = this.st[i]; if (!s || !Array.isArray(a)) return; s.dish = own(RECIPES, a[0]) ? a[0] : null; s.phase = s.dish ? int(a[1], 0, 4) : 0; s.prog = num(a[2], 0, 120) / 100; s.workT = a[3] ? 0.3 : 0; s.q = int(a[4], 0, 2, 1); });
    const n = arr(m.n, 7); this.served = int(n[0], 0, 1e4); this.angry = int(n[1], 0, 1e4); this.earned = int(n[2], 0, 1e7); this.left = int(n[3], 0, 1e3); this.specials = 0; this.bountyQ = [];
    this.combo = int(n[4], 0, 999); this.jar = int(n[5], 0, 1e6); this.bestCombo = int(n[6], 0, 999);
    const p = arr(m.p, 4); this.plates = int(p[0], 0, 99); this.sink = int(p[1], 0, 99); this.washProg = num(p[2], 0, 100) / 100; this.washWorkT = p[3] ? 0.3 : 0;
    arr(m.tb, TABLES.length).forEach((d, i) => { if (this.tables_[i]) this.tables_[i].dirty = int(d, 0, 12); });
    const avg = m.r ? num(m.r, 0, 50) / 10 : null; if (avg !== this._ravg) { this._ravg = avg; this.drawSign && this.drawSign(); }
    this.floor = arr(m.fl, 16).filter(Array.isArray).map(a => { const it = cleanItem({ k: a[1], d: a[2], q: a[3], n: a[4], mix: Array.isArray(a[5]) ? a[5] : undefined }); return it && { ...it, id: int(a[0], 0, 1e9), x: num(a[6], -5000, 5000), y: num(a[7], -100, 500), z: num(a[8], -5000, 5000) }; }).filter(Boolean);
    this.pests = arr(m.pe, 4).filter(Array.isArray).map(a => ({ id: int(a[0], 0, 1e9), x: num(a[1], -5000, 5000), z: num(a[2], -5000, 5000), st: int(a[3], 0, 2) }));
    const bb = arr(m.bb, 3); this.bus.x = num(bb[0], -5000, 5000, this.bus.x); this.bus.z = num(bb[1], -5000, 5000, this.bus.z); this.bus.carry = int(bb[2], 0, 12);
    this.shelf = arr(m.sh, 3).filter(a => Array.isArray(a) && own(RECIPES, a[0])).map(a => ({ d: a[0], q: int(a[1], 0, 2, 1) }));
  }

  // ---------- frame ----------
  update(dt) {
    const G = this.game;
    if (this.host) {
      this.simulate(dt);
      if (G.net) { this.snapT -= dt; if (this.snapT <= 0 && (this.open || this.dirty || this.guests.length)) { this.snapT = 0.2; this.dirty = false; this.sendSnap(); } }
    } else {
      for (const g of this.guests) { if (g.tx == null) continue; const k = Math.min(1, dt * 8); g.x += (g.tx - g.x) * k; g.z += (g.tz - g.z) * k; g.yaw = lerpAngle(g.yaw, g.tyaw, k); }
    }
    this.night += ((this.open ? 1 : 0) - this.night) * Math.min(1, dt * 0.6);
    if (Math.abs(this.night - (this.open ? 1 : 0)) < 0.002) this.night = this.open ? 1 : 0;
    this.render(dt);
  }
  render(dt) {
    const G = this.game, y = this.y, t = G.time;
    for (const L of this.lanterns) { const on = L.parent.visible !== false; L.l.intensity = on ? this.night * (5 + Math.sin(t * 9 + L.l.position.z) * 0.5) : 0; L.m.emissiveIntensity = 0.25 + this.night * 0.75; }
    for (let i = 0; i < this.bulbs.length; i++) this.bulbs[i].emissiveIntensity = 0.35 + this.night * (0.5 + 0.4 * Math.sin(t * 3 + i * 1.3));
    if (this.bellSwing > 0) { this.bellSwing = Math.max(0, this.bellSwing - dt * 0.7); this.bellHead.rotation.x = Math.sin(t * 16) * 0.5 * this.bellSwing; }
    // fridge doors
    this.doorK += ((this.fridgeOpen ? 1 : 0) - this.doorK) * Math.min(1, dt * 7);
    for (const d of this.doors) d.o.rotation.y = d.ry - this.doorK * 2.5;
    this.fridgeLight.intensity = this.doorK * 0.7;
    if (this.doorK > 0.01 || this.fridgeSig === null) this.stockFridge();
    this.fridgeInside.visible = this.doorK > 0.01;
    // tip jar fills with tonight's tips
    const jk = Math.min(1, (this.jar || 0) / 150); this.jarK += (jk - this.jarK) * Math.min(1, dt * 4);
    this.jarCoins.scale.y = Math.max(0.001, this.jarK * 0.38); this.jarCoins.position.y = this.jarK * 0.19 + 0.01;
    // auto-scrubber light blinks while it works
    if (this.scrubber.visible) { this.scrubLamp.material.emissiveIntensity = this.sink > 0 ? 0.5 + 0.5 * Math.sin(t * 10) : 0.15; if (this.sink > 0 && Math.random() < dt * 10) G.fx.emit(KX - 0.1, this.sinkTop + 0.1, SINK_Z, 1, { colors: ['#8fb3c9', '#f1ead2'], speed: 1, up: 1.6, size: 0.06, life: 0.5, gravity: 6 }); }
    const status = this.open ? this.orderStatus() : {};
    // guests
    const alive = new Set();
    for (const g of this.guests) {
      alive.add(g.id);
      let o = this.guestObjs.get(g.id);
      if (!o) {
        const av = new Avatar(this.lib, g.ch, { chef: false }); this.scene.add(av.root);
        const bub = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.bubble(g.dish), transparent: true, depthTest: true })); bub.scale.set(0.72, 0.8, 1); this.scene.add(bub);
        const bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: pal('#8ca352'), depthTest: true })); bar.scale.set(0.7, 0.08, 1); this.scene.add(bar);
        o = { av, bub, bar, bkey: null, plate: null, lastState: null, tag: null, tagKey: null, reg: g.reg }; this.guestObjs.set(g.id, o);
      }
      const gy = G.world.height(g.x, g.z) + (this.onDeck(g.x, g.z) ? 0.08 : 0);
      o.av.root.position.set(g.x, gy, g.z); o.av.root.rotation.y = g.yaw;
      const sp = o.px == null ? 0 : Math.hypot(g.x - o.px, g.z - o.pz) / Math.max(dt, 1e-3); o.px = g.x; o.pz = g.z;
      o.mv = (o.mv || 0) + ((sp > 0.6 ? 1 : 0) - (o.mv || 0)) * Math.min(1, dt * 10);
      const moving = g.state === 'out' || g.state === 'in' || o.mv > 0.5;
      if (g.state !== o.lastState) {
        if (g.state === 'eat' && !g.hold) G.sound.chomp();
        if (g.state === 'out' && g.angry) o.av.play('hit');
        o.lastState = g.state;
      }
      o.av.base(moving ? 'walk' : g.state === 'eat' && !g.hold ? 'dance' : 'idle');
      o.av.update(dt, { partState: moving ? 'move' : 'idle' });
      o.bub.visible = g.state === 'wait' || g.state === 'in' || g.state === 'q'; o.bar.visible = g.state === 'wait' || g.state === 'q';
      const kind = status[g.id] === 'out' ? 'out' : g.bounty ? 'bounty' : 'order', mark = g.critic ? 'critic' : g.bounty ? 'bounty' : '';
      const bkey = g.dish + kind + mark;
      if (o.bkey !== bkey) { o.bkey = bkey; o.bub.material.map = this.bubble(g.dish, kind, mark); o.bub.material.needsUpdate = true; }
      o.bub.position.set(g.x, gy + 2.45, g.z);
      // regulars wear a name tag with their hearts
      if (g.reg) {
        const R = regOf(g.reg), aff = (this.regs[g.reg] && this.regs[g.reg].aff) || 0, key = g.reg + aff;
        if (R && o.tagKey !== key) { if (o.tag) o.tag.removeFromParent(); o.tag = this.nameTag(R.name, aff); this.scene.add(o.tag); o.tagKey = key; }
        if (o.tag) o.tag.position.set(g.x, gy + (o.bub.visible ? 3.15 : 2.3), g.z);
      }
      if (o.bar.visible) {
        const f = Math.max(0, Math.min(1, g.pat / g.maxPat));
        o.bar.position.set(g.x, gy + 2.0, g.z); o.bar.scale.x = 0.7 * Math.max(0.04, f);
        o.bar.material.color.set(f > 0.5 ? '#8ca352' : f > 0.25 ? '#f0b65a' : '#b34a37');
        if (f < 0.25) o.bub.position.y += Math.sin(t * 20) * 0.03;
      }
      if (g.state === 'eat' && !o.plate) { const tb = TABLES[g.table], S = SEATS[g.seat || 0]; o.plate = this.makePlate(g.served || g.dish, g.sq); o.plate.position.set(tb.x + S.dx * 0.32, y + 1.08, tb.z + S.dz * 0.32); this.scene.add(o.plate); }
      if (g.state === 'eat' && !g.hold && Math.random() < dt * 6) G.fx.emit(g.x + 0.4, gy + 1.5, g.z, 1, { colors: ['#d0a86c', '#ad7e4f'], speed: 1, up: 1.5, size: 0.06, life: 0.5, gravity: 8 });
      if (g.state === 'out' && o.plate) { this.disposeObj(o.plate); o.plate = null; }
    }
    for (const [gid, o] of this.guestObjs) if (!alive.has(gid)) { o.av.dispose(); o.bub.removeFromParent(); o.bar.removeFromParent(); this.disposeObj(o.plate); this.disposeObj(o.tag); this.guestObjs.delete(gid); }
    // dirty plates left on tables (a little stack per table)
    this.tableObjs.forEach((to, i) => {
      const n = Math.min(3, this.tables_[i].dirty || 0);
      while (to.dirtyObjs.length < n) { const p = this.plateObj(true), k = to.dirtyObjs.length; p.position.set(TABLES[i].x + [-0.3, 0, 0][k], y + 1.08, TABLES[i].z + [0, -0.3, 0.3][k]); p.rotation.y = i + k; this.scene.add(p); to.dirtyObjs.push(p); }
      while (to.dirtyObjs.length > n) this.disposeObj(to.dirtyObjs.pop());
      if (n && Math.random() < dt * 1.5) G.fx.emit(TABLES[i].x - 0.3, y + 1.2, TABLES[i].z, 1, { colors: ['#8ca352', '#5a5260'], speed: 0.2, up: 0.8, size: 0.06, life: 1, gravity: -0.5 });
    });
    // plate stacks at the sink: clean beside it, dirty in the basin
    const stack = (list, n, dirty, x, z, dy) => {
      while (list.length < n) { const p = this.plateObj(dirty); this.scene.add(p); list.push(p); }
      while (list.length > n) this.disposeObj(list.pop());
      list.forEach((p, k) => p.position.set(x, this.sinkTop + dy + k * 0.045, z + (dirty ? (k % 2) * 0.04 : 0)));
    };
    stack(this.cleanStack, Math.min(12, this.plates), false, KX - 0.2, SINK_Z - 0.62, 0.02);
    stack(this.dirtyStack, Math.min(8, this.sink), true, KX - 0.05, SINK_Z + 0.05, -0.12);
    const washing = this.washWorkT > 0, wprog = this.host ? this.washT / WASH_T : (this.washProg || 0);
    this.washBar.visible = this.sink > 0 && wprog > 0; if (this.washBar.visible) this.washBar.scale.x = 0.9 * Math.max(0.05, wprog);
    if (washing && Math.random() < dt * 20) G.fx.emit(KX - 0.1, this.sinkTop + 0.1, SINK_Z, 1, { colors: ['#8fb3c9', '#f1ead2', '#bfd4e0'], speed: 1.4, up: 2, size: 0.07, life: 0.5, gravity: 8 });
    // stations
    let fireAt = null;
    this.st.forEach((s, i) => {
      const o = this.stObjs[i], def = STATIONS[i], board = def.type === 'board';
      const key = s.dish ? s.dish + (s.phase === 1 ? ':raw' : s.phase >= 3 ? ':b' : ':d') : null;
      const fy = board ? o.top + 0.05 : def.type === 'grill' ? o.top + 0.1 : o.top + 0.36;
      if (key !== o.foodKey) {
        this.disposeObj(o.food); o.food = null; o.foodKey = key;
        if (s.dish) { o.food = s.phase === 1 && RECIPES[s.dish].needs.length ? this.makeRawSet(s.dish) : this.makeFood(s.dish, s.phase >= 3); o.food.position.set(KX - (def.type === 'grill' ? 0.15 : 0.05), fy, def.z); this.scene.add(o.food); }
      }
      const working = s.phase === 1 && s.workT > 0;
      if (o.food) {
        o.food.rotation.y = working && def.type === 'pot' ? t * 3 : 0;
        o.food.rotation.z = working && def.type === 'grill' ? Math.max(0, Math.sin(t * 9)) * 0.5 : 0;   // flipping
        o.food.position.y = fy + (working && def.type === 'grill' ? Math.max(0, Math.sin(t * 9)) * 0.12 : 0) + (s.phase === 1 && def.type === 'pot' ? Math.sin(t * 6) * 0.03 : 0);
      }
      // my own hold on this station runs ahead of the host's (that's what you're timing against)
      const mine = this.myCook && this.myCook.i === i ? this.myCook.prog : null;
      const prog = mine != null ? mine : this.host ? (s.phase === 1 ? s.t / s.dur : s.phase === 2 && !board ? s.t / BURN_T : 0) : (s.prog || 0);
      o.bar.visible = s.phase === 1 || (s.phase === 2 && !board);
      o.mark.visible = s.phase === 1;
      if (o.bar.visible) {
        const cook = s.phase === 1, p = Math.min(1, prog);
        o.bar.scale.x = 0.9 * Math.max(0.05, cook ? p : 1 - prog);
        o.bar.position.x = KX - 0.6; o.bar.position.z = def.z - (cook ? (1 - Math.max(0.05, p)) * 0.45 : 0) * 0;
        o.bar.material.color.set(cook ? (p >= ZONE.perfect ? (Math.sin(t * 30) > 0 ? '#f7e08a' : '#f0b65a') : p >= ZONE.good ? '#bbc26a' : '#dc7d45') : prog > 0.6 ? '#b34a37' : '#bbc26a');
      }
      o.icon.visible = s.phase >= 2; if (o.icon.visible) { const tx = this.bubble(s.dish, s.phase >= 3 ? 'burnt' : 'ready'); if (o.icon.material.map !== tx) { o.icon.material.map = tx; o.icon.material.needsUpdate = true; } o.icon.position.y = o.top + 1.4 + Math.sin(t * 4) * 0.05; }
      if (s.phase === 2 && s.q === 2 && Math.random() < dt * 6) G.fx.emit(KX - 0.2, o.top + 0.3, def.z, 1, { colors: ['#f7e08a', '#f1ead2'], speed: 0.6, up: 1.4, size: 0.06, life: 0.6, gravity: 1 });
      if (board) {
        o.knife.position.y = o.top + 0.08 + (working ? Math.abs(Math.sin(t * 22)) * 0.16 : 0);
        o.knife.position.z = def.z + (working ? 0.1 : 0.42);
        if (working && Math.random() < dt * 12) { const c = (RECIPES[s.dish].needs.length ? RECIPES[s.dish].needs : ['potato']).map(n => ({ lettuce: '#8ca352', tomato: '#b34a37', berry: '#7d2f3c', potato: '#d0a86c', onion: '#e8d2c0', carrot: '#e08a3c', mushroom: '#ad7e4f' }[n] || '#d0a86c')); G.fx.emit(KX - 0.05, o.top + 0.12, def.z, 2, { colors: c, speed: 1.2, up: 1.6, size: 0.06, life: 0.5, gravity: 9 }); }
      }
      if (working && !board && Math.random() < dt * 16) def.type === 'grill' ? G.fx.fire(KX - 0.1 + (Math.random() - 0.5) * 0.4, o.top + 0.1, def.z + (Math.random() - 0.5) * 0.4, 1) : G.fx.emit(KX, o.top + 0.5, def.z, 1, { colors: ['#f1ead2', '#d6cdb3'], speed: 0.3, up: 1.4, size: 0.12, life: 0.9, gravity: -1 });
      if (s.phase === 2 && !board && prog > 0.6 && Math.random() < dt * 8) G.fx.emit(KX, o.top + 0.3, def.z, 1, { colors: ['#5a5260', '#3b3342'], speed: 0.3, up: 1.6, size: 0.16, life: 1, gravity: -1 });
      if (s.phase === 3 && Math.random() < dt * 14) G.fx.emit(KX, o.top + 0.3, def.z, 1, { colors: ['#241e2b', '#3b3342'], speed: 0.3, up: 1.8, size: 0.2, life: 1.2, gravity: -1 });
      if (s.phase === 4) {
        fireAt = fireAt || def;
        if (Math.random() < dt * 40) G.fx.fire(KX - 0.1 + (Math.random() - 0.5) * 0.7, o.top + 0.15 + Math.random() * 0.3, def.z + (Math.random() - 0.5) * 0.7, 1);
        if (Math.random() < dt * 12) G.fx.emit(KX, o.top + 1.0, def.z, 1, { colors: ['#241e2b', '#3b3342', '#5a5260'], speed: 0.6, up: 2.4, size: 0.35, life: 1.6, gravity: -1.5 });
      }
      if (s.phase !== o.lastPhase) {
        const near = G.player && Math.hypot(G.player.pos.x - KX, G.player.pos.z - def.z) < 30;
        if (near) { if (s.phase === 2) G.sound.ding(); if (s.phase === 3) G.sound.burn(); }
        o.lastPhase = s.phase;
      }
    });
    if (fireAt) { this.fireLight.position.set(KX - 0.6, y + 1.6, fireAt.z); this.fireLight.intensity = 4 + Math.sin(t * 23) * 1.5; } else this.fireLight.intensity = 0;
    // the warming shelf
    const shSig = this.shelf.map(s => s.d + s.q).join(',');
    if (shSig !== this.shelfSig) {
      this.shelfSig = shSig; for (const o of this.shelfDishes) this.disposeObj(o); this.shelfDishes = [];
      this.shelf.forEach((s, k) => { const o = this.makePlate(s.d, s.q); o.position.set(KX - 0.1, y + 1.53, SHELF_Z - 0.45 + k * 0.45); this.scene.add(o); this.shelfDishes.push(o); });
    }
    if (this.shelfObj.visible && this.shelf.length) this.shelfGlow.material.emissiveIntensity = 0.4 + 0.2 * Math.sin(t * 4);
    // things on the floor
    const fl = new Set();
    for (const f of this.floor) {
      fl.add(f.id); let o = this.floorObjs.get(f.id);
      if (!o) { o = this.makeHeld(f); o.position.set(f.x, f.y + 0.02, f.z); o.rotation.y = f.id; this.scene.add(o); this.floorObjs.set(f.id, o); }
    }
    for (const [fid, o] of this.floorObjs) if (!fl.has(fid)) { this.disposeObj(o); this.floorObjs.delete(fid); }
    // things in the air
    for (const f of this.flying) {
      f.t -= dt; f.v.y -= GRAV * dt; f.o.position.addScaledVector(f.v, dt); f.o.rotation.y += f.spin * dt;
      if (f.t <= 0) { f.done = true; this.disposeObj(f.o); }
    }
    if (this.flying.some(f => f.done)) this.flying = this.flying.filter(f => !f.done);
    // pests: little green slimes hopping at the fridge
    const pl = new Set();
    for (const pe of this.pests) {
      pl.add(pe.id); let o = this.pestObjs.get(pe.id);
      if (!o) { o = { g: this.makeSlime('#bbc26a', 0.42), x: pe.x, z: pe.z }; this.scene.add(o.g); this.pestObjs.set(pe.id, o); }
      const k = Math.min(1, dt * 8); o.x += (pe.x - o.x) * k; o.z += (pe.z - o.z) * k;
      const hop = pe.st === 1 ? Math.abs(Math.sin(t * 9)) * 0.08 : Math.abs(Math.sin(t * 6 + pe.id)) * 0.35;
      o.g.position.set(o.x, G.world.height(o.x, o.z) + (this.onDeck(o.x, o.z) ? 0.1 : 0) + hop, o.z);
      o.g.rotation.y = pe.st === 2 ? -Math.PI / 2 : Math.atan2(KX - o.x, FRIDGE_Z - o.z);
      const sq = 1 + (pe.st === 1 ? Math.sin(t * 18) * 0.08 : 0); o.g.scale.set(sq, 1 / sq, sq);
    }
    for (const [pid, o] of this.pestObjs) if (!pl.has(pid)) { this.disposeObj(o.g); this.pestObjs.delete(pid); }
    // the busboy
    if (this.busObj.visible) {
      const b = this.bus, o = this.busObj, k = Math.min(1, dt * 8);
      o.userData.x = o.userData.x == null ? b.x : o.userData.x + (b.x - o.userData.x) * k; o.userData.z = o.userData.z == null ? b.z : o.userData.z + (b.z - o.userData.z) * k;
      const mv = Math.hypot(b.x - o.userData.x, b.z - o.userData.z) > 0.02 || (this.host && b.phase !== 'home');
      if (mv) o.rotation.y = lerpAngle(o.rotation.y, Math.atan2(b.x - (o.userData.px ?? b.x), b.z - (o.userData.pz ?? b.z)) || o.rotation.y, Math.min(1, dt * 8));
      o.userData.px = o.userData.x; o.userData.pz = o.userData.z;
      o.position.set(o.userData.x, y + 0.1 + (mv ? Math.abs(Math.sin(t * 7)) * 0.25 : 0), o.userData.z);
      const want = Math.min(3, b.carry || 0);
      o.userData.plates = o.userData.plates || [];
      while (o.userData.plates.length < want) { const p = this.plateObj(true); p.scale.setScalar(0.44 / o.scale.x); o.add(p); o.userData.plates.push(p); }
      while (o.userData.plates.length > want) this.disposeObj(o.userData.plates.pop());
      o.userData.plates.forEach((p, i) => p.position.set(0, 0.75 + i * 0.05, 0));
    }
    // whatever people are carrying, held out in front with both arms
    const holders = new Set();
    for (const [pid, hd] of Object.entries(this.hands)) {
      const av = pid === this.myId ? G.avatar : G.remotes.get(pid) && G.remotes.get(pid).avatar; if (!av || !hd) continue;
      holders.add(pid);
      const hk = hd.k + ':' + (hd.d || '') + ':' + (hd.mix ? hd.mix.join('+') : '') + ':' + (hd.q ?? '') + ':' + (hd.n || '');
      let h = this.held.get(pid);
      if (!h || h.key !== hk || h.av !== av) { if (h) this.disposeObj(h.o); const o = this.makeHeld(hd); av.root.add(o); h = { key: hk, o, av }; this.held.set(pid, h); }
      const sh = av.shape, hy = av.rest.back.y - 0.02;
      h.o.position.set(0, hy + Math.sin(t * 8) * 0.01, (sh.chestF || 0.3) + 0.2);
      av.carry = true;
    }
    for (const [pid, h] of this.held) if (!holders.has(pid)) { this.disposeObj(h.o); h.av.carry = false; this.held.delete(pid); }
  }
  clearVisuals() {
    for (const o of this.guestObjs.values()) { o.av.dispose(); o.bub.removeFromParent(); o.bar.removeFromParent(); this.disposeObj(o.plate); this.disposeObj(o.tag); }
    this.guestObjs.clear();
    for (const h of this.held.values()) { this.disposeObj(h.o); h.av.carry = false; } this.held.clear();
    for (const o of this.floorObjs.values()) this.disposeObj(o); this.floorObjs.clear();
    for (const o of this.pestObjs.values()) this.disposeObj(o.g); this.pestObjs.clear();
    for (const f of this.flying) this.disposeObj(f.o); this.flying = [];
    if (this.shelfDishes) { for (const o of this.shelfDishes) this.disposeObj(o); this.shelfDishes = []; this.shelfSig = null; }
  }
  holding(pid = this.myId) { return this.hands[pid] || null; }
  heldName(h) {
    if (!h) return '';
    if (h.k === 'dirty') return (h.n || 1) > 1 ? `${h.n} dirty plates` : 'dirty plate';
    if (h.k === 'raw') return h.mix ? `a mix of ${h.mix.map(itemName).join(' + ')}` : `${dishName(h.d)} ingredients`;
    return (h.q === 2 ? 'perfect ' : '') + dishName(h.d);
  }

  // ---------- my hands: drop, throw, swat ----------
  dropHeld() {
    const G = this.game, h = this.holding(); if (!h) return false;
    const s = Math.sin(G.player.yaw), c = Math.cos(G.player.yaw);
    this.request({ a: 'drop', dx: r2(s), dz: r2(c) }); G.sound.plate(); return true;
  }
  throwHeld() {
    const G = this.game, h = this.holding(); if (!h) return false;
    const d = new THREE.Vector3(); G.camera.getWorldDirection(d);
    const flat = Math.hypot(d.x, d.z) || 1, pitch = Math.max(-0.2, Math.min(0.6, d.y + 0.25));
    const pl = G.player; pl.yaw = Math.atan2(d.x, d.z);
    const p = [pl.pos.x + d.x / flat * 0.6, pl.pos.y + 1.3, pl.pos.z + d.z / flat * 0.6];
    const sp = 9.5, v = [d.x / flat * sp, 3.6 + pitch * 7, d.z / flat * sp];
    this.request({ a: 'throw', p: p.map(r2), v: v.map(r2) });
    G.avatar.play('throw'); G.sound.swing(); return true;
  }
  // a punch or a cleaver near a pest
  swatAt(x, z, r, far) {
    let best = null, bd = r;
    for (const pe of this.pests) { const d = Math.hypot(pe.x - x, pe.z - z); if (d < bd) { bd = d; best = pe; } }
    if (best) { this.request({ a: 'swat', p: best.id, far: far ? 1 : 0 }); return true; }
    return false;
  }

  // ---------- my interactions → prompt ----------
  interact(inp, live, dt = 0) {
    const G = this.game, p = G.player.pos;
    const held = this.holding();
    if (!this.near(p, HUT.r + 4)) {
      // out in the wild you can still pick up what you threw
      const f = !held && this.floor.find(x => Math.hypot(x.x - p.x, x.z - p.z) < 1.6);
      if (f) { if (live && inp.interactP) this.request({ a: 'pick', f: f.id }); return { key: 'E', text: `Pick up the ${this.heldName(f)}` }; }
      if (held && held.k === 'dish') { if (live && inp.ability) this.request({ a: 'eat', away: 1 }); return { key: 'Q', text: `Eat the ${dishName(held.d)} yourself · R throw · G drop` }; }
      return null;
    }
    const cands = [];
    const opt = (x, z, r, fn, pri = 0) => { const d = Math.hypot(p.x - x, p.z - z); if (d < r) cands.push({ d: d - pri, fn }); };
    // stuff on the floor: pick it up
    if (!held) for (const f of this.floor) opt(f.x, f.z, 1.5, () => ({ text: `Pick up the ${this.heldName(f)}`, go: () => { this.request({ a: 'pick', f: f.id }); G.sound.plate(); } }), 1.3);
    // fridge: look inside (or put ingredients back)
    opt(KX - 1.4, FRIDGE_Z, 1.9, () => {
      if (held && held.k === 'raw') return { text: `Put the ${this.heldName(held)} back`, go: () => this.request({ a: 'return' }) };
      if (held) return { text: `Fridge · hands full (${this.heldName(held)})` };
      const sk = bagCount(G.save.bag);
      return { text: `Open the fridge · ${this.stockTotal()} ingredients${sk ? ` · unpack your sack (${sk})` : ''}`, go: () => G.ui.openFridge(G) };
    });
    // stations
    STATIONS.forEach((def, i) => {
      if (!this.stationOn(i)) return;
      const st = this.st[i], relevant = (held && held.k === 'raw' && (held.mix || RECIPES[held.d].st === def.type) && st.phase === 0) || st.phase === 4;
      opt(KX - 1.5, def.z, 1.25, () => {
        const name = { grill: 'grill', pot: 'pot', board: 'chopping board' }[def.type];
        if (st.phase === 4) return { text: 'FIRE! Hold to beat it out', hold: this.host ? st.douse / DOUSE_T : st.prog, work: { a: 'douse', i, snd: 'douse' } };
        if (st.phase === 1) {
          const prog = this.myCook && this.myCook.i === i ? this.myCook.prog : this.host ? st.t / st.dur : st.prog;
          return { text: `Hold to ${VERB[def.type]} the ${dishName(st.dish)} · let go in the gold`, hold: prog, zone: true, work: { a: 'work', i, snd: def.type, cook: true } };
        }
        if (st.phase === 2) {
          if (held) return { text: `${st.q === 2 ? 'Perfect ' : ''}${dishName(st.dish)} is ready · hands full` };
          if (this.plates <= 0) return { text: 'No clean plates · wash some at the sink' };
          return { text: `Plate the ${st.q === 2 ? 'PERFECT ' : ''}${dishName(st.dish)} (${this.plates} clean plate${this.plates === 1 ? '' : 's'})`, go: () => { this.request({ a: 'plate', i }); G.sound.plate(); } };
        }
        if (st.phase === 3) return { text: `Scrape off the burnt ${dishName(st.dish)} before it catches fire`, go: () => { this.request({ a: 'scrape', i }); G.sound.plate(); } };
        if (held && held.k === 'raw') {
          if (held.mix) return { text: `Put the mix on the ${name} and see what happens`, go: () => { this.request({ a: 'put', i }); G.sound.plate(); } };
          const want = RECIPES[held.d].st;
          return want === def.type ? { text: `Put the ${dishName(held.d)} on the ${name}`, go: () => { this.request({ a: 'put', i }); G.sound.plate(); } } : { text: `${dishName(held.d)} goes on the ${want === 'board' ? 'chopping board' : want}` };
        }
        return { text: `The ${name} · bring ingredients from the fridge` };
      }, relevant ? 1 : 0);
    });
    // sink
    opt(KX - 1.5, SINK_Z, 1.3, () => {
      if (held && held.k === 'dirty') return { text: `Drop ${held.n > 1 ? 'the plates' : 'the plate'} in the sink`, go: () => { this.request({ a: 'sink' }); G.sound.plate(); } };
      if (!held && this.sink > 0) return { text: `Hold to wash · ${this.sink} dirty`, hold: this.host ? this.washT / WASH_T : this.washProg, work: { a: 'wash', snd: 'wash' } };
      return { text: `Sink · ${this.plates} clean plate${this.plates === 1 ? '' : 's'}` };
    }, held && held.k === 'dirty' ? 1 : 0);
    // warming shelf
    if (this.up.shelf > 0) opt(KX - 1.4, SHELF_Z, 1.4, () => {
      if (held && held.k === 'dish') return this.shelf.length < 3 ? { text: `Put the ${dishName(held.d)} on the warming shelf (${this.shelf.length}/3)`, go: () => { this.request({ a: 'shelf' }); G.sound.plate(); } } : { text: 'Warming shelf is full' };
      if (!held && this.shelf.length) { const top = this.shelf[this.shelf.length - 1]; return { text: `Take the ${dishName(top.d)} off the warming shelf`, go: () => { this.request({ a: 'shelf' }); G.sound.plate(); } }; }
      return { text: `Warming shelf · ${this.shelf.length}/3 · keeps plated dishes hot` };
    }, held && held.k === 'dish' ? 0.4 : 0);
    // menu board → upgrades + recipes
    opt(KX - 1.4, MENU_Z, 1.6, () => ({ text: `Upgrades & recipes · ${G.save.coins || 0} coins`, go: () => G.ui.openShop(G) }));
    // bell
    const bell = bellOf(this.L);
    if (!this.open) opt(bell.x, bell.z, 2.0, () => {
      if (!this.host) return { text: 'Ring the bell · open for dinner', go: () => this.request({ a: 'open' }) };
      const n = this.dishesLeft();
      if (n) return { text: `Ring the bell · open for dinner (${n} dish${n === 1 ? '' : 'es'} in the fridge)`, go: () => this.request({ a: 'open' }) };
      return { text: this.stockTotal() ? 'Nothing cookable yet · pick some veg to go with the meat' : 'Fridge is empty · hunt and forage first' };
    });
    // tables: serve / substitute / apologise / bus dirty plates (the whole table is the target)
    const status = this.open ? this.orderStatus() : {};
    TABLES.forEach((tb, ti) => {
      if (ti >= this.tables()) return;
      const waiting = this.guests.filter(x => x.table === ti && x.state === 'wait'), dirty = this.tables_[ti].dirty;
      if (!waiting.length && !dirty) return;
      const g = (held && held.k === 'dish' && waiting.find(w => w.dish === held.d)) || waiting.slice().sort((a, b) => a.pat / a.maxPat - b.pat / b.maxPat)[0];
      const cx = tb.x - 0.3, pri = held && ((held.k === 'dish' && g) || (!held && dirty)) ? 1.2 : 0.3;
      opt(cx, tb.z, 2.5, () => {
        if (g) {
          const who = g.reg ? regOf(g.reg).name : g.bounty ? 'The bounty hunter' : waiting.length > 1 ? 'One of them' : 'They';
          if (held && held.k === 'dish') return held.d === g.dish ? { text: `Serve the ${held.q === 2 ? 'PERFECT ' : ''}${dishName(g.dish)}${g.bounty ? ' (bounty: triple pay)' : ''}`, go: () => { this.request({ a: 'serve', g: g.id }); G.sound.plate(); } }
            : { text: `Offer ${dishName(held.d)} instead (${who.toLowerCase() === 'they' ? 'they want' : who + ' wants'} ${dishName(g.dish)}) · half price`, go: () => { this.request({ a: 'serve', g: g.id }); G.sound.plate(); } };
          if (held) return { text: `${who} want${who === 'They' ? '' : 's'} ${dishName(g.dish)} · you're holding ${this.heldName(held)}` };
          const out = status[g.id] === 'out';
          const what = waiting.length > 1 ? `Table of ${this.guests.filter(x => x.table === ti && x.state !== 'out').length}: ${waiting.map(w => dishName(w.dish)).join(', ')}` : `${who} want${who === 'They' ? '' : 's'} ${dishName(g.dish)}`;
          return { text: out ? `${what}: OUT OF STOCK · serve something else, or hold E to apologise` : `${what} (${needsText(g.dish)}) · hold E to apologise`, hold: this.sorryG === g.id ? this.work.t / SORRY_T : 0, work: { a: 'sorry', g: g.id, local: true } };
        }
        if (held) return { text: `Dirty plates · hands full (${this.heldName(held)})` };
        return { text: `Pick up ${dirty > 1 ? `the ${dirty} dirty plates` : 'the dirty plate'}`, go: () => { this.request({ a: 'bus', tb: ti }); G.sound.plate(); } };
      }, pri);
    });
    cands.sort((a, b) => a.d - b.d);
    let pr = cands.length ? cands[0].fn() : null;
    if (pr && pr.go && live && inp.interactP) pr.go();
    // hold-E jobs: cook / stir / chop / wash / douse go to the host in slices; apologising is a short local hold
    const W = this.work, wk = pr && pr.work;
    const key = wk ? wk.a + (wk.i != null ? wk.i : '') + (wk.g || '') : null;
    if (wk && live && inp.interact) {
      if (W.key !== key) { this.releaseCook(); W.key = key; W.t = 0; W.acc = 0; if (wk.cook) { const st = this.st[wk.i]; this.myCook = { i: wk.i, base: this.host ? st.t / st.dur : (st.prog || 0), dur: this.host ? st.dur : null, prog: 0, gold: false }; } }
      W.t += dt; W.acc = (W.acc || 0) + dt; W.snd -= dt;
      if (wk.local) { this.sorryG = wk.g; if (W.t >= SORRY_T) { this.request({ a: 'sorry', g: wk.g }); W.t = 0; W.key = null; G.sound.angry(); } }
      else {
        if (W.snd <= 0) { W.snd = wk.snd === 'board' ? 0.16 : 0.3; wk.snd === 'board' ? G.sound.chop() : wk.snd === 'wash' ? G.sound.wash() : wk.snd === 'pot' ? G.sound.stir() : wk.snd === 'douse' ? G.sound.hit(false) : G.sound.sizzle(0.5); }
        if (W.acc >= 0.12) { this.request({ a: wk.a, i: wk.i, dt: W.acc }); W.acc = 0; }
        if (wk.cook && this.myCook) {
          const st = this.st[wk.i], dur = this.host ? st.dur : this.cookDur(wk.i);
          this.myCook.prog = this.host ? st.t / st.dur + (W.acc || 0) / st.dur : this.myCook.base + W.t / dur;
          if (!this.myCook.gold && this.myCook.prog >= ZONE.perfect) { this.myCook.gold = true; G.sound.goldZone(); }
          if (st.phase !== 1) this.myCook = null;
        }
      }
      if (!G.avatar.oneShot) G.avatar.play(wk.snd === 'board' || wk.snd === 'douse' ? 'punch' : 'interact');
    } else { this.releaseCook(); W.key = null; W.t = 0; W.acc = 0; this.sorryG = null; }
    if (held && held.k === 'dish' && live && inp.ability) { this.request({ a: 'eat' }); return null; }
    if (!pr && held) pr = held.k === 'dish' ? { key: 'Q', text: `Eat the ${dishName(held.d)} yourself · R throw · G drop` } : { text: held.k === 'dirty' ? 'Carrying dirty plates · take them to the sink (or throw them in)' : held.mix ? 'Carrying a mix · put it on any station to find out what it makes' : `Carrying ${dishName(held.d)} ingredients · take them to the ${RECIPES[held.d].st === 'board' ? 'chopping board' : RECIPES[held.d].st}` };
    return pr ? { key: pr.key || 'E', text: pr.text, hold: pr.hold, zone: pr.zone } : null;
  }
  cookDur(i) { const type = STATIONS[i].type; return COOK_T[type] * (type === 'board' ? 1 : 1 - 0.2 * (this.up.heat || 0)); }
  // let go of E on a stove: send the last slice, then tell the host we let go
  releaseCook() {
    const W = this.work;
    if (this.myCook) {
      const i = this.myCook.i;
      if (W.acc > 0) { this.request({ a: 'work', i, dt: W.acc }); W.acc = 0; }
      this.request({ a: 'release', i });
      this.myCook = null;
    }
  }
  fridgeList() { return Object.entries(this.stock).map(([k, n]) => `${n}× ${itemName(k)}`).join(' · '); }
}
