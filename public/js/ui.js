// DOM UI: HUD, graft screen, map, bonfire travel, toasts, banners.
import * as THREE from 'three';
import { PARTS, SLOTS, SLOT_NAMES, TIER_NAMES, partLabel } from './parts.js';
import { PartInstance, Avatar, skinnedBox } from './avatar.js';
import { CHARACTERS } from './characters.js';
import { PALETTE } from './render.js';
import { BONFIRES, SHRINES, P } from './world.js';
import { xpNeed } from './game.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAL_RGB = PALETTE.map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
const ABILITY_KEY = { jump: 'HOLD SPACE', climb: 'WALK INTO WALLS', speed: 'SHIFT', glide: 'HOLD SPACE (AIR)', flutter: 'SPACE (AIR)', fly: 'HOLD SPACE (AIR)', charge: 'Q', tongue: 'Q', bite: 'Q', swim: 'PASSIVE', poison: 'PASSIVE', agile: 'PASSIVE', bounce: 'LAND HARD', armor: 'PASSIVE · Q' };

export class UI {
  constructor() {
    this.icons = {}; this.toasts = $('#toasts'); this.open = null; this.lastZone = null; this.zoneT = 0;
  }
  // one offscreen renderer for pixel icons (parts + character portraits)
  iconRig(size) {
    const r = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
    r.setPixelRatio(1); r.setSize(size, size); r.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f88, 2.6)); const d = new THREE.DirectionalLight(0xffffff, 3.2); d.position.set(2, 3, 4); scene.add(d);
    const c2 = document.createElement('canvas'); c2.width = c2.height = size; const g = c2.getContext('2d', { willReadFrequently: true });
    const snap = (cam) => {
      r.render(scene, cam);
      g.clearRect(0, 0, size, size); g.drawImage(r.domElement, 0, 0);
      const D = g.getImageData(0, 0, size, size).data;
      for (let i = 0; i < D.length; i += 4) {
        if (D[i + 3] < 100) { D[i + 3] = 0; continue; }
        let best = 0, bd = 1e9; for (let k = 0; k < PAL_RGB.length; k++) { const q = PAL_RGB[k]; const dd = (q[0] - D[i]) ** 2 * 0.3 + (q[1] - D[i + 1]) ** 2 * 0.59 + (q[2] - D[i + 2]) ** 2 * 0.11; if (dd < bd) { bd = dd; best = k; } }
        D[i] = PAL_RGB[best][0]; D[i + 1] = PAL_RGB[best][1]; D[i + 2] = PAL_RGB[best][2]; D[i + 3] = 255;
      }
      // 1px dark outline
      const out = new Uint8ClampedArray(D), m = size - 1;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const i = (y * size + x) * 4; if (D[i + 3]) continue; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx > m || yy > m) continue; if (D[(yy * size + xx) * 4 + 3]) { out[i] = 18; out[i + 1] = 14; out[i + 2] = 22; out[i + 3] = 255; break; } } }
      g.putImageData(new ImageData(out, size, size), 0, 0);
      return c2.toDataURL();
    };
    return { scene, snap, done: () => { r.dispose(); r.forceContextLoss && r.forceContextLoss(); } };
  }
  // render a pixel icon for every part (real ripped meshes)
  makeIcons(lib) {
    const { scene, snap, done } = this.iconRig(48);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100), fake = { lib };
    for (const id of Object.keys(PARTS)) {
      const p = new PartInstance(lib, id, fake); scene.add(p.pivot);
      p.pivot.rotation.y = PARTS[id].slot === 'back' ? Math.PI * 0.85 : PARTS[id].slot === 'tail' ? Math.PI * 0.6 : 0.6;
      p.pivot.updateMatrixWorld(true);
      const box = skinnedBox(p.pivot); const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
      const R = s.length() * 0.5, dir = new THREE.Vector3(0.32, 0.26, 1).normalize();
      cam.position.copy(c).addScaledVector(dir, R / Math.sin(THREE.MathUtils.degToRad(15)) * 0.92); cam.lookAt(c);
      this.icons[id] = snap(cam);
      p.dispose(); scene.remove(p.pivot);
    }
    done();
  }
  // full-body portrait of every playable character
  makeCharIcons(lib) {
    const { scene, snap, done } = this.iconRig(72);
    const cam = new THREE.PerspectiveCamera(26, 1, 0.01, 100);
    this.charIcons = {};
    for (const ch of CHARACTERS) {
      const av = new Avatar(lib, ch.id); scene.add(av.root);
      av.root.rotation.y = 0.45; av.update(0.016, {});
      cam.position.set(0, 1.05, 4.3); cam.lookAt(0, 0.88, 0);
      this.charIcons[ch.id] = snap(cam);
      av.dispose();
    }
    done();
  }
  icon(id, cls = '') { return id ? `<img class="picon ${cls}" src="${this.icons[id]}" alt="">` : `<span class="picon empty ${cls}"></span>`; }
  show(screen) {
    for (const el of document.querySelectorAll('.screen')) el.classList.toggle('on', el.id === screen);
    document.body.dataset.screen = screen;
  }
  overlayOpen() { return !!this.open; }
  closeOverlay() { if (!this.open) return; $('#' + this.open).classList.remove('on'); this.open = null; }
  openOverlay(id) { this.closeOverlay(); this.open = id; $('#' + id).classList.add('on'); if (document.pointerLockElement) document.exitPointerLock(); }

  // ---------- HUD ----------
  hud(game) {
    const pl = game.player, s = game.save;
    $('#hp-fill').style.width = (pl.hp / pl.maxHp * 100).toFixed(1) + '%';
    $('#hp-txt').textContent = `${Math.ceil(pl.hp)} / ${pl.maxHp}`;
    $('#st-fill').style.width = pl.stamina.toFixed(1) + '%';
    $('#st-bar').classList.toggle('low', pl.stamina < 25);
    $('#xp-fill').style.width = (s.xp / xpNeed(s.level) * 100).toFixed(1) + '%';
    $('#lvl').textContent = s.level;
    // slots
    const sig = JSON.stringify(s.equipped) + JSON.stringify(s.parts);
    if (sig !== this.slotSig) {
      this.slotSig = sig;
      $('#slots').innerHTML = SLOTS.map(sl => { const id = s.equipped[sl]; const d = id && PARTS[id]; return `<div class="slot ${id ? '' : 'empty'}">${this.icon(id)}<div><b>${SLOT_NAMES[sl]}</b><span>${d ? esc(partLabel(id, s.parts[id])) : 'empty'}</span>${d ? `<kbd>${ABILITY_KEY[d.stat]}</kbd>` : ''}</div></div>`; }).join('');
    }
    // charge ring
    const ch = $('#charge'); ch.style.display = pl.charging ? 'block' : 'none'; if (pl.charging) ch.style.setProperty('--c', pl.charge.toFixed(2));
    // crosshair only when a head ability aims
    $('#cross').style.display = pl.has('tongue') ? 'block' : 'none';
    // objective
    const obj = this.objective(game); if (obj !== this.lastObj) { this.lastObj = obj; $('#objective').innerHTML = obj; }
    // zone name
    const z = game.world.zoneAt(pl.pos.x, pl.pos.z);
    if (z !== this.lastZone) { this.lastZone = z; const el = $('#zone'); el.textContent = game.world.zoneName(z); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }
    // boss bar
    if (this.boss) { $('#boss-fill').style.width = (Math.max(0, this.boss.hp) / this.boss.maxHp * 100) + '%'; if (this.boss.dead) this.bossBar(null); }
    if (this.open === 'map') this.drawMap(game);
  }
  objective(game) {
    const s = game.save, owned = Object.keys(s.parts).length;
    if (s.boss) return `<h4>FREE ROAM</h4><p>You are the strangest thing on this island. Collect every part. Upgrade them all to III.</p><small>${owned}/${Object.keys(PARTS).length} parts</small>`;
    if (s.hearts.length >= 4) return `<h4>THE MAW</h4><p>Climb the volcano in the north-east. Kill what lives in the crater.</p>`;
    if (!owned) return `<h4>FIRST BLOOD</h4><p>Punch a monster to death <kbd>CLICK</kbd>, then hold <kbd>E</kbd> on the body to rip off a part.</p>`;
    const left = SHRINES.filter(x => !s.hearts.includes(x.id));
    return `<h4>FOUR HEARTS · ${s.hearts.length}/4</h4><p>Each shrine needs a different body.</p><ul>${left.map(x => `<li><i style="background:${x.color}"></i>${esc(x.name)}<small>${esc(x.need)}</small></li>`).join('')}</ul><small><kbd>M</kbd> map · <kbd>TAB</kbd> graft</small>`;
  }
  prompt(p) {
    const el = $('#prompt');
    if (!p) { if (this.lastPrompt) { el.classList.remove('on'); this.lastPrompt = null; } return; }
    const key = p.key + p.text;
    if (key !== this.lastPrompt) { this.lastPrompt = key; el.innerHTML = `<kbd>${p.key}</kbd> ${esc(p.text)}<i class="hold"></i>`; el.classList.add('on'); }
    el.querySelector('.hold').style.width = ((p.hold || 0) * 100).toFixed(0) + '%';
  }
  toast(html, kind = '', ms = 2600) {
    const t = document.createElement('div'); t.className = 'toast ' + kind; t.innerHTML = html; this.toasts.appendChild(t);
    while (this.toasts.children.length > 4) this.toasts.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, ms);
  }
  banner(title, sub, ms = 2500) {
    const b = $('#banner'); b.innerHTML = `<h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}`;
    b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
    clearTimeout(this.bannerT); this.bannerT = setTimeout(() => b.classList.remove('on'), ms);
  }
  partGet(id, def) {
    const el = $('#partget');
    el.innerHTML = `<div class="pg-icon">${this.icon(id, 'big')}</div><div><small>RIPPED OFF</small><h3>${esc(def.name)}</h3><p>${esc(def.power)}</p><em>${SLOT_NAMES[def.slot]} · ${ABILITY_KEY[def.stat]}</em></div>`;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(this.pgT); this.pgT = setTimeout(() => el.classList.remove('on'), 4200);
  }
  death(cause) {
    const d = $('#death');
    if (!cause) { d.classList.remove('on'); return; }
    clearTimeout(this.bannerT); $('#banner').classList.remove('on');
    d.innerHTML = `<h2>YOUR STITCHES CAME LOOSE</h2><p>${esc(cause)} got you. Back to the bonfire…</p>`; d.classList.add('on');
  }
  bossBar(b) { this.boss = b; $('#bossbar').classList.toggle('on', !!b); if (b) $('#boss-name').textContent = b.def.name; }
  paused(on) { $('#pause').classList.toggle('on', on); }
  roster(list) { this.rosterList = list; const el = $('#roster'); if (!el) return; el.innerHTML = (list || []).map(p => `<li>${esc(p.name)}${p.host ? ' <small>host</small>' : ''}</li>`).join(''); }

  // ---------- graft screen ----------
  toggleGraft(game) { if (this.open === 'graft') { this.closeOverlay(); game.lock(); } else { this.openOverlay('graft'); this.renderGraft(game); } }
  renderGraft(game) {
    const s = game.save, el = $('#graft-body');
    const owned = Object.keys(PARTS).filter(id => s.parts[id]);
    el.innerHTML = SLOTS.map(sl => {
      const list = Object.keys(PARTS).filter(id => PARTS[id].slot === sl);
      const cur = s.equipped[sl];
      return `<section><h4>${SLOT_NAMES[sl]}</h4><div class="cards">
        <button class="card ${!cur ? 'on' : ''}" data-slot="${sl}" data-id=""><span class="picon empty"></span><b>Bare</b><small>your own ${sl === 'back' || sl === 'tail' ? 'nothing' : sl}</small></button>
        ${list.map(id => { const d = PARTS[id], t = s.parts[id]; return t ? `<button class="card ${cur === id ? 'on' : ''}" data-slot="${sl}" data-id="${id}">${this.icon(id)}<b>${esc(d.name)} <i>${TIER_NAMES[t]}</i></b><small>${esc(d.power)}</small></button>` : `<div class="card locked">${'<span class="picon empty q">?</span>'}<b>???</b><small>rip it off a ${esc(this.sourceName(id))}</small></div>`; }).join('')}
      </div></section>`;
    }).join('') + `<p class="graft-foot">${owned.length}/${Object.keys(PARTS).length} parts collected · rip duplicates to upgrade I → II → III</p>`;
    el.querySelectorAll('button.card').forEach(b => b.onclick = () => { game.graft(b.dataset.slot, b.dataset.id || null); this.renderGraft(game); game.sound.ui(); });
  }
  sourceName(id) { return { frog: 'frog', spider: 'spider', wolf: 'wolf', bat: 'bat', wasp: 'wasp', dragon: '???', stag: 'stag', fish: 'fish', slime: 'slime', goleling: 'goleling' }[PARTS[id].from]; }

  // ---------- map ----------
  toggleMap(game) { if (this.open === 'map') { this.closeOverlay(); game.lock(); } else { this.openOverlay('map'); this.travelFrom = null; this.drawMap(game); } }
  drawMap(game) {
    const cv = $('#map-canvas'), g = cv.getContext('2d'), W = game.world, S = cv.width, H = W.mapHalf;
    g.imageSmoothingEnabled = false; g.drawImage(W.mapCanvas, 0, 0, S, S);
    const toM = (x, z) => [(x + H) / (H * 2) * S, (z + H) / (H * 2) * S];
    const s = game.save;
    // shrines
    for (const sh of SHRINES) { const [x, y] = toM(sh.x, sh.z); const got = s.hearts.includes(sh.id); g.fillStyle = '#120e16'; g.fillRect(x - 7, y - 7, 14, 14); g.fillStyle = got ? '#5a5260' : sh.color; g.fillRect(x - 5, y - 5, 10, 10); }
    // the maw
    { const [x, y] = toM(P.maw.x, P.maw.z); g.strokeStyle = game.sealOpen() ? '#dc7d45' : '#86557f'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 14, 0, Math.PI * 2); g.stroke(); }
    // bonfires
    for (const b of BONFIRES) { const [x, y] = toM(b.x, b.z); const lit = s.bonfires.includes(b.id); g.fillStyle = '#120e16'; g.fillRect(x - 5, y - 5, 10, 10); g.fillStyle = lit ? '#f0b65a' : '#3b3342'; g.fillRect(x - 3, y - 3, 6, 6); }
    // chests found
    for (const c of W.chests) if (c.open) { const [x, y] = toM(c.x, c.z); g.fillStyle = '#855b3a'; g.fillRect(x - 2, y - 2, 4, 4); }
    // friends
    for (const r of game.remotes.values()) { const [x, y] = toM(r.pos.x, r.pos.z); g.fillStyle = '#120e16'; g.fillRect(x - 5, y - 5, 10, 10); g.fillStyle = '#6597a8'; g.fillRect(x - 3, y - 3, 6, 6); }
    // me: arrow
    const [mx, my] = toM(game.player.pos.x, game.player.pos.z), a = game.player.yaw;
    g.save(); g.translate(mx, my); g.rotate(-a); g.fillStyle = '#120e16'; g.beginPath(); g.moveTo(0, 11); g.lineTo(8, -7); g.lineTo(-8, -7); g.closePath(); g.fill(); g.fillStyle = '#f1ead2'; g.beginPath(); g.moveTo(0, 7); g.lineTo(5, -4); g.lineTo(-5, -4); g.closePath(); g.fill(); g.restore();
    const list = $('#map-travel');
    const sig = (this.travelFrom ? this.travelFrom.id : '') + s.bonfires.join(',');
    if (sig !== this.travelSig) {
      this.travelSig = sig;
      list.innerHTML = this.travelFrom ? `<h4>TRAVEL</h4>` + BONFIRES.filter(b => s.bonfires.includes(b.id)).map(b => `<button class="btn small ${b.id === this.travelFrom.id ? 'dim' : ''}" data-b="${b.id}">${esc(b.name)}</button>`).join('') : `<h4>LEGEND</h4><p><i class="lg" style="background:#f0b65a"></i>bonfire (lit)</p><p><i class="lg" style="background:#86557f"></i>heart shrine</p><p><i class="lg" style="background:#6597a8"></i>friend</p><p>Rest at a bonfire to fast-travel.</p>`;
      list.querySelectorAll('button[data-b]').forEach(btn => btn.onclick = () => { const b = BONFIRES.find(x => x.id === btn.dataset.b); game.travelTo(b); });
    }
  }
  bonfireMenu(game, b) {
    game.player.hp = game.player.maxHp; game.sound.bonfire();
    game.persist();
    this.openOverlay('map'); this.travelFrom = b; this.travelSig = null; this.drawMap(game);
    this.toast(`Rested at ${b.name}. Health restored.`, 'good', 2200);
  }
}
