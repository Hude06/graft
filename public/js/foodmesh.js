// Cartoon food: raw ingredients and finished dishes built from KayKit Restaurant Bits (+ a Quaternius mushroom).
// Every builder returns a group ~1 unit across, sitting on y=0. Callers scale it to fit a pan, plate or icon.
import * as THREE from 'three';
import { ITEMS, RECIPES } from './food.js';
import { pal } from './render.js';
import { TONE } from './assets.js';

const WHITE = new THREE.Color(1, 1, 1);
const COOKED = new THREE.Color(1, 0.76, 0.55), BURNT = new THREE.Color(0.2, 0.16, 0.16);
const mats = new Map(), geos = new Map();
const toon = (hex) => { let m = mats.get(hex); if (!m) { m = new THREE.MeshToonMaterial({ color: pal(hex), gradientMap: TONE }); mats.set(hex, m); } return m; };
const geo = (k, make) => { let g = geos.get(k); if (!g) { g = make(); geos.set(k, g); } return g; };
// multiply every material under o by a colour (cached per source material + colour)
function tint(o, col, key) {
  o.traverse(m => {
    if (!m.isMesh) return;
    const one = (src) => { const k = src.uuid + key; let t = mats.get(k); if (!t) { t = src.clone(); t.color = src.color.clone().multiply(col); mats.set(k, t); } return t; };
    m.material = Array.isArray(m.material) ? m.material.map(one) : one(m.material);
  });
  return o;
}
const mixTint = (hex, k = 0.55) => WHITE.clone().lerp(pal(hex), k);
// repaint every mesh one solid toon colour (jelly, rock, stingers: textures would fight the monster's colour)
function flat(o, col) {
  const key = 'flat' + col.getHexString(); let m = mats.get(key);
  if (!m) { m = new THREE.MeshToonMaterial({ color: col, gradientMap: TONE }); mats.set(key, m); }
  o.traverse(c => { if (c.isMesh) c.material = m; });
  return o;
}

// some source colours don't survive the palette: force them by material name
const FIX = { LightRed: '#b34a37', White: '#f1ead2' };
export function fixMats(o) {
  o.traverse(m => { if (m.isMesh && !Array.isArray(m.material) && FIX[m.material.name]) m.material = toon(FIX[m.material.name]); });
  return o;
}
// a model from /assets/food, centred, bottom at y=0, widest side = size
function model(lib, name, size, x = 0, z = 0, ry = 0, y = 0) {
  const src = fixMats(lib.clone('food/' + name)); src.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(src), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const inner = new THREE.Group(); inner.add(src); src.position.set(-c.x, -box.min.y, -c.z);
  const g = new THREE.Group(); g.add(inner); g.scale.setScalar(size / Math.max(s.x, s.z, 1e-3));
  g.position.set(x, y, z); g.rotation.y = ry;
  g.traverse(m => { if (m.isMesh) m.castShadow = true; });
  return g;
}
function berries(size) {
  const g = new THREE.Group(), r = size * 0.2;
  const sph = geo('berry', () => new THREE.SphereGeometry(1, 8, 6));
  [[0, 0, '#b34a37'], [0.9, 0.3, '#7d2f3c'], [-0.8, 0.5, '#b34a37'], [0.2, -0.9, '#7d2f3c'], [-0.4, -0.6, '#c95a5a'], [0.1, 0.1, '#b34a37']].forEach(([x, z, c], i) => {
    const m = new THREE.Mesh(sph, toon(c)); m.scale.setScalar(r); m.position.set(x * r * 1.2, r * (i === 5 ? 2.2 : 1), z * r * 1.2); m.castShadow = true; g.add(m);
  });
  const leaf = new THREE.Mesh(geo('leaf', () => new THREE.SphereGeometry(1, 6, 4)), toon('#5d8a3c')); leaf.scale.set(r * 1.3, r * 0.3, r * 0.7); leaf.position.set(0, r * 3, 0); leaf.rotation.z = 0.4; g.add(leaf);
  return g;
}
function soupDisc(hex, r, y) {
  const m = new THREE.Mesh(geo('disc', () => new THREE.CylinderGeometry(1, 1, 0.02, 18)), toon(hex)); m.scale.set(r, 1, r); m.position.y = y; return m;
}

// ---------- raw ingredients ----------
export function buildItem(lib, id) {
  const it = ITEMS[id], g = new THREE.Group();
  switch (it.look) {
    case 'berries': g.add(berries(1)); break;
    case 'carrot': { const c = model(lib, 'carrot', 0.45); c.rotation.z = Math.PI / 2; c.position.set(0.3, 0.22, 0); g.add(c); break; }
    default: g.add(model(lib, it.look, 0.9));
  }
  if (!it.veg && it.tint) it.flat ? flat(g, pal(it.tint)) : tint(g, mixTint(it.tint, 0.85), 'raw' + it.tint);
  return g;
}

// ---------- finished dishes ----------
export function buildDish(lib, rid, burnt = false) {
  const r = RECIPES[rid], mid = r.meat || rid, meat = ITEMS[mid] && !ITEMS[mid].veg ? ITEMS[mid] : null, g = new THREE.Group();
  const cookedMeat = (name, size, x, z, ry, y) => {
    const m = model(lib, name, size, x, z, ry, y);
    if (meat && meat.flat) return flat(m, pal(meat.tint).multiply(new THREE.Color(0.9, 0.78, 0.66)));
    return tint(m, COOKED.clone().multiply(meat && meat.tint ? mixTint(meat.tint, 0.6) : WHITE), 'ck' + (meat && meat.tint));
  };
  const add = (o) => { g.add(o); return o; };
  switch (r.look) {
    case 'salad': add(model(lib, 'bowl', 1)); add(model(lib, 'lettuce_cut', 0.72, 0, 0, 0, 0.1)); add(model(lib, 'tomato_cut', 0.42, 0.1, 0.12, 0.6, 0.2)); break;
    case 'berry_bowl': add(model(lib, 'bowl', 1)); { const b = berries(0.62); b.position.y = 0.12; add(b); } break;
    case 'fries': add(model(lib, 'potato_cut', 0.85)); break;
    case 'rings': add(model(lib, 'rings', 0.85)); break;
    case 'vegburger': add(model(lib, 'vegburger', 0.72)); break;
    case 'burger': { const b = add(model(lib, 'burger', 0.78)); if (meat && meat.tint) tint(b, mixTint(meat.tint, 0.35), 'bg' + meat.tint); break; }
    case 'stew': add(model(lib, 'stewbowl', 0.95)); break;
    case 'soup': {
      add(model(lib, 'bowl', 1)); add(soupDisc(r.soup, 0.4, 0.25));
      const gar = r.garnish;
      for (const [x, z, ry] of [[-0.14, 0.05, 0.3], [0.13, -0.08, 2]]) {
        const o = gar === 'berries' ? berries(0.22) : gar === 'cubes' ? cookedMeat('cubes', 0.2, 0, 0, 0, 0) : model(lib, gar, 0.24);
        o.position.set(x, 0.22, z); o.rotation.y = ry; add(o);
      }
      break;
    }
    case 'ham_fries': add(cookedMeat('ham_raw', 0.66, -0.1, 0, 0.4)); add(model(lib, 'potato_cut', 0.4, 0.3, 0.15, -0.5)); break;
    case 'fish_chips': add(cookedMeat('steak_raw', 0.55, -0.15, 0, 0.3)); add(model(lib, 'potato_cut', 0.45, 0.28, 0.1, -0.4)); break;
    case 'wings': add(cookedMeat('ham_raw', 0.48, -0.15, -0.1, 0.9)); add(cookedMeat('ham_raw', 0.48, 0.1, 0.12, -2.2)); add(model(lib, 'tomato_cut', 0.32, 0.3, -0.2, 0)); break;
    case 'skewer': {
      const stick = new THREE.Mesh(geo('stick', () => new THREE.CylinderGeometry(0.018, 0.018, 0.95, 5)), toon('#ad7e4f')); stick.rotation.z = Math.PI / 2; stick.position.y = 0.1; add(stick);
      [-0.28, -0.05, 0.18].forEach((x, i) => { const c = cookedMeat('cubes', 0.2, x, 0, i, 0.0); add(c); });
      add(model(lib, 'rings', 0.22, 0.36, 0, 0, 0.0));
      break;
    }
    case 'feast': add(cookedMeat('ham_raw', 0.78, -0.05, 0, 0.5)); add(model(lib, 'tomato_cut', 0.3, 0.32, -0.25)); add(model(lib, 'rings', 0.32, 0.3, 0.25)); break;
    default: add(model(lib, 'burger', 0.7));
  }
  if (burnt) tint(g, BURNT, 'burnt');
  return g;
}
