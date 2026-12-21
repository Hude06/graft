// DOM UI: HUD, body/mutation screen, the hut's shop, map, bonfire travel, toasts, banners.
import * as THREE from 'three';
import { PARTS, SLOTS, SLOT_NAMES, TIER_NAMES, partLabel } from './parts.js';
import { PartInstance, Avatar, skinnedBox } from './avatar.js';
import { CHARACTERS } from './characters.js';
import { PALETTE } from './render.js';
import { BONFIRES, SHRINES, P } from './world.js';
import { xpNeed } from './game.js';
import { ITEMS, RECIPES, UPGRADES, upLv, upBlock, hutLv, HUT_TABLES, bagCap, bagCount, tablesOf, isVeg, itemName, dishName, needsText, menuOf, onMenu } from './food.js';
import { FRIDGE_VIEW, ZONE } from './restaurant.js';
import { regOf } from './guests.js';
import { buildItem, buildDish } from './foodmesh.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HUT_R = 13;
const PAL_RGB = PALETTE.map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
const ABILITY_KEY = { jump: 'HOLD SPACE', climb: 'WALK INTO WALLS', speed: 'SHIFT', glide: 'HOLD SPACE (AIR)', flutter: 'SPACE (AIR)', fly: 'HOLD SPACE (AIR)', charge: 'Q', tongue: 'Q', bite: 'Q', swim: 'PASSIVE', poison: 'PASSIVE', agile: 'PASSIVE', bounce: 'LAND HARD', armor: 'PASSIVE · Q' };

export class UI {
  constructor() {
    this.icons = {}; this.toasts = $('#toasts'); this.open = null; this.lastZone = null; this.zoneT = 0;
    this.muted = new Set(); this.chatOpen = false;
  }

  // ---------- chat ----------
  // Lines are built from text nodes only (never innerHTML), so nothing anyone types can become markup.
  initChat(game) {
    this.chatEl = $('#chat'); this.chatLog = $('#chat-log'); this.chatIn = $('#chat-in');
    this.chatIn.addEventListener('keydown', (e) => {
      e.stopPropagation(); // typing never moves the chef or opens menus
      if (e.key === 'Enter') { e.preventDefault(); const v = this.chatIn.value; this.chatIn.value = ''; this.closeChat(); if (v.trim()) game.say(v); }
      else if (e.key === 'Escape') { e.preventDefault(); this.chatIn.value = ''; this.closeChat(); }
    });
    this.chatIn.addEventListener('blur', () => this.closeChat());
    this.setChatOn(game.settings.chat !== false);
  }
  setChatOn(on) { this.chatEl.classList.toggle('off', !on); if (!on) this.closeChat(); }
  openChat(game) {
    if (this.chatOpen || this.chatEl.classList.contains('off') || game.mode !== 'play' || this.overlayOpen()) return;
    this.chatOpen = true; this.chatEl.classList.add('on');
    game.keys = {}; game.pressed.clear(); game.mouse.l = game.mouse.r = false; // let go of WASD etc. while typing
    this.chatIn.focus();
  }
  closeChat() {
    if (!this.chatOpen) return; this.chatOpen = false;
    this.chatEl.classList.remove('on'); if (document.activeElement === this.chatIn) this.chatIn.blur();
  }
  chatAdd(li) {
    this.chatLog.appendChild(li);
    while (this.chatLog.children.length > 10) this.chatLog.firstChild.remove();
    setTimeout(() => li.classList.add('old'), 12000);
  }
  chatLine(name, text, mine) {
    const li = document.createElement('li'), b = document.createElement('b');
    if (mine) li.className = 'me';
    b.textContent = name; li.append(b, document.createTextNode(text)); this.chatAdd(li);
  }
  chatSys(text) {
    const last = this.chatLog.lastElementChild; if (last && last.classList.contains('sys') && last.textContent === text && !last.classList.contains('old')) return;
    const li = document.createElement('li'); li.className = 'sys'; li.textContent = text; this.chatAdd(li); }
  clearChat() { this.chatLog.replaceChildren(); this.closeChat(); }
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
  // pixel icons for every ingredient and dish (same meshes as in the kitchen)
  makeFoodIcons(lib) {
    const { scene, snap, done } = this.iconRig(48);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
    this.itemIcons = {}; this.dishIcons = {};
    const shoot = (g) => {
      g.rotation.y = 0.5; scene.add(g); g.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3()), R = box.getSize(new THREE.Vector3()).length() * 0.5;
      cam.position.copy(c).addScaledVector(new THREE.Vector3(0, 0.62, 1).normalize(), R / Math.sin(THREE.MathUtils.degToRad(15)) * 0.86); cam.lookAt(c);
      const url = snap(cam); scene.remove(g); return url;
    };
    for (const id of Object.keys(ITEMS)) this.itemIcons[id] = shoot(buildItem(lib, id));
    for (const id of Object.keys(RECIPES)) this.dishIcons[id] = shoot(buildDish(lib, id));
    done();
  }
  food(id, kind = 'item', cls = '') { const src = (kind === 'dish' ? this.dishIcons : this.itemIcons)[id]; return `<img class="picon ${cls}" src="${src}" alt="">`; }
  icon(id, cls = '') { return id ? `<img class="picon ${cls}" src="${this.icons[id]}" alt="">` : `<span class="picon empty ${cls}"></span>`; }
  show(screen) {
    for (const el of document.querySelectorAll('.screen')) el.classList.toggle('on', el.id === screen);
    document.body.dataset.screen = screen;
  }
  overlayOpen() { return !!this.open; }
  closeOverlay() {
    if (!this.open) return;
    if (this.open === 'fridge' && this.game) { this.game.camFocus = null; this.game.hut.fridgeOpen = false; }
    $('#' + this.open).classList.remove('on'); this.open = null; $('#hud').dataset.ov = '';
  }
  openOverlay(id) { this.closeOverlay(); this.open = id; $('#' + id).classList.add('on'); $('#hud').dataset.ov = id; if (document.pointerLockElement) document.exitPointerLock(); }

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
    // purse, sack, and tonight's service
    const hut = game.hut, wsig = `${s.coins || 0}|${bagCount(s.bag)}|${bagCap(s)}`;
    if (wsig !== this.walletSig) { this.walletSig = wsig; $('#wallet').innerHTML = `<span class="coin"><i></i>${s.coins || 0}</span><span class="sack ${bagCount(s.bag) >= bagCap(s) ? 'full' : ''}">SACK ${bagCount(s.bag)}/${bagCap(s)}</span>`; }
    const inLine = hut.guests.filter(g => g.state === 'q').length;
    const ssig = hut.open ? `${hut.served}|${hut.angry}|${hut.earned}|${hut.left + hut.guests.filter(g => g.state !== 'out').length}|${hut.stars()}|${hut.combo}|${hut.jar}|${inLine}` : '';
    if (ssig !== this.serviceSig) {
      const cbWas = this.cbWas || 0; this.cbWas = hut.combo;
      this.serviceSig = ssig; const el = $('#service'); el.classList.toggle('on', !!hut.open);
      const cb = hut.combo, mult = cb >= 8 ? 2 : cb >= 5 ? 1.5 : cb >= 2 ? 1.2 : 1;
      if (hut.open) el.innerHTML = `<b>DINNER SERVICE</b>${hut.stars() ? `<span class="gold">★${hut.stars().toFixed(1)}</span>` : ''}<span>served ${hut.served}</span>${hut.angry ? `<span class="bad">${hut.angry} left angry</span>` : ''}<span>${hut.left + hut.guests.filter(g => g.state !== 'out').length} to go</span>${inLine ? `<span class="bad">${inLine} in line</span>` : ''}<span class="gold">+${hut.earned}</span>${hut.jar ? `<span class="jar">tips ${hut.jar}</span>` : ''}${cb >= 2 ? `<span class="combo ${cb > cbWas ? 'pop' : ''} ${cb >= 8 ? 'c3' : cb >= 5 ? 'c2' : ''}">COMBO ${cb} ×${mult}</span>` : ''}`;
    }
    // charge ring
    const ch = $('#charge'); ch.style.display = pl.charging ? 'block' : 'none'; if (pl.charging) ch.style.setProperty('--c', pl.charge.toFixed(2));
    // crosshair only when a head ability aims
    $('#cross').style.display = (pl.has('tongue') || (!game.hut.holding() && !game.hut.near(pl.pos, HUT_R))) && !this.open ? 'block' : 'none';
    // objective
    const obj = this.objective(game); if (obj !== this.lastObj) { this.lastObj = obj; $('#objective').innerHTML = obj; }
    // zone name
    const z = game.world.zoneAt(pl.pos.x, pl.pos.z);
    if (z !== this.lastZone) { this.lastZone = z; const el = $('#zone'); el.textContent = game.world.zoneName(z); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }
    // boss bar
    if (this.boss) { $('#boss-fill').style.width = (Math.max(0, this.boss.hp) / this.boss.maxHp * 100) + '%'; if (this.boss.dead) this.bossBar(null); }
    if (this.open === 'map') this.drawMap(game);
    if (this.open === 'graft' && game.nearFire() !== this.fireWas) this.renderGraft(game);
    if (this.open === 'fridge') { const sig = this.fridgeSig(game); if (sig !== this.fridgeSigWas) this.renderFridge(game); }
    this.tickets(game);
  }
  objective(game) {
    const s = game.save, owned = Object.keys(s.parts).length, hut = game.hut;
    if (hut.bounties && hut.bounties.length && !hut.open) this.bountyHint = this.bountyLine(hut); else this.bountyHint = '';
    const hutLine = `<small>Gut Hut · night ${hut.day} · ${hut.stars() ? `★${hut.stars().toFixed(1)} · ` : ''}${s.coins || 0} coins · fridge ${hut.stockTotal()} · ${hut.plates} clean plates</small>`;
    if (hut.open) {
      const h = hut.holding();
      const step = !h ? (hut.tables_.some(t => t.dirty) && hut.plates < 2 ? 'Bus the dirty plates and wash them at the sink.' : 'Open the <b>fridge</b> <kbd>E</kbd> and take the ingredients for an order.')
        : h.k === 'raw' ? (h.mix ? 'Put the mix on any station and cook it. Right ingredients on the right station = a new recipe.' : `Put them on the <b>${RECIPES[h.d].st === 'board' ? 'chopping board' : RECIPES[h.d].st}</b>. Hold <kbd>E</kbd> and <b>let go in the gold</b> for a perfect dish. Hold too long and it burns.`)
        : h.k === 'dish' ? 'Carry it to their table and press <kbd>E</kbd>, or throw it onto the table <kbd>R</kbd>. Wrong dish? Half price.'
        : 'Drop the plates in the <b>sink</b> (or throw them in) and hold <kbd>E</kbd> to wash.';
      return `<h4>DINNER SERVICE</h4><p>${step}</p><small>Fast serves in a row build a combo; tips go in the jar. <kbd>G</kbd> puts down what you hold.</small><br>${hutLine}${this.bountyLine(hut)}`;
    }
    if (!owned && !s.stats.rips) return `<h4>FIRST HUNT</h4><p>Punch a monster to death <kbd>CLICK</kbd>, then hold <kbd>E</kbd> on the body to butcher it. Pick berries and veg on the way <kbd>E</kbd>.</p>`;
    if (bagCount(s.bag) && !s.seen.stocked) return `<h4>BRING IT HOME</h4><p>Carry it to the <b>Gut Hut</b> next to camp open the fridge <kbd>E</kbd>, then put your sack away <kbd>Q</kbd>. Monster dishes need veg too: there's a garden just past the hut.</p>`;
    if (hut.stockTotal() && !hut.dishesLeft()) return `<h4>NEEDS VEG</h4><p>The fridge has meat but every recipe wants something on the side. Pick berries, mushrooms or veg <kbd>E</kbd>. The menu board lists every recipe.</p>${hutLine}`;
    if (hut.stockTotal() && !s.stats.served) return `<h4>OPEN UP</h4><p>Ring the bell at the Gut Hut's entrance. Customers come at night and pay for what you cook.</p>${hutLine}`;
    if (s.boss) return `<h4>FREE ROAM</h4><p>You are the strangest thing on this island. Eat every part. Grow them all to III. Keep the Gut Hut busy.</p><small>${owned}/${Object.keys(PARTS).length} parts</small><br>${hutLine}${this.bountyHint}`;
    if (s.hearts.length >= 4) return `<h4>THE MAW</h4><p>Climb the volcano in the north-east. Kill what lives in the crater. It would feed the hut for a week.</p>${hutLine}${this.bountyHint}`;
    const left = SHRINES.filter(x => !s.hearts.includes(x.id));
    return `<h4>FOUR HEARTS · ${s.hearts.length}/4</h4><p>Each shrine needs a different body. You are what you eat.</p><ul>${left.map(x => `<li><i style="background:${x.color}"></i>${esc(x.name)}<small>${esc(x.need)}</small></li>`).join('')}</ul>${hutLine}${this.bountyHint}<br><small><kbd>M</kbd> map · <kbd>TAB</kbd> body · <kbd>R</kbd> throw a cleaver</small>`;
  }
  bountyLine(hut) {
    if (!hut.bounties || !hut.bounties.length) return '';
    return `<br><small class="bounty">BOUNTIES ×3: ${hut.bounties.map(b => `${esc(dishName(b.d))}${b.night > hut.day ? ' (tomorrow)' : ' (tonight)'}`).join(' · ')}</small>`;
  }
  prompt(p) {
    const el = $('#prompt');
    if (!p) { if (this.lastPrompt) { el.classList.remove('on'); this.lastPrompt = null; } return; }
    const key = p.key + p.text + (p.zone ? 'z' : '');
    if (key !== this.lastPrompt) { this.lastPrompt = key; el.innerHTML = `<kbd>${p.key}</kbd> ${esc(p.text)}${p.zone ? `<i class="zone" style="--g:${ZONE.good * 100}%;--p:${ZONE.perfect * 100}%"></i>` : ''}<i class="hold"></i>`; el.classList.toggle('cook', !!p.zone); el.classList.add('on'); }
    const hv = Math.min(1, p.hold || 0), hb = el.querySelector('.hold');
    hb.style.width = (hv * 100).toFixed(0) + '%';
    if (p.zone) hb.dataset.z = hv >= ZONE.perfect ? 'p' : hv >= ZONE.good ? 'g' : ''; else hb.dataset.z = '';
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
  partGet(id, def, dish) {
    const el = $('#partget');
    el.innerHTML = `<div class="pg-icon">${this.icon(id, 'big')}</div><div><small>YOU ATE ${esc((dish || '').toUpperCase())} · YOU GREW</small><h3>${esc(def.name)}</h3><p>${esc(def.power)}</p><em>${SLOT_NAMES[def.slot]} · ${ABILITY_KEY[def.stat]}</em></div>`;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(this.pgT); this.pgT = setTimeout(() => el.classList.remove('on'), 4200);
  }
  meatGet(ids, game) {
    if (!ids.length) return;
    const html = ids.map(id => `<span class="meat">${this.food(id, 'item', 'tiny')}<b>${esc(itemName(id))}</b></span>`).join('');
    this.toast(`${html}<small>sack ${bagCount(game.save.bag)}/${bagCap(game.save)}</small>`, 'meat', 2800);
  }
  itemGet(id, n, game) {
    this.toast(`<span class="meat">${this.food(id, 'item', 'tiny')}<b>${esc(itemName(id))}${n > 1 ? ` ×${n}` : ''}</b></span><small>sack ${bagCount(game.save.bag)}/${bagCap(game.save)}</small>`, 'meat', 2000);
  }
  death(cause) {
    const d = $('#death');
    if (!cause) { d.classList.remove('on'); return; }
    clearTimeout(this.bannerT); $('#banner').classList.remove('on');
    d.innerHTML = `<h2>YOU GOT EATEN</h2><p>${esc(cause)} got you. Back to the bonfire…</p>`; d.classList.add('on');
  }
  bossBar(b) { this.boss = b; $('#bossbar').classList.toggle('on', !!b); if (b) $('#boss-name').textContent = b.def.name; }
  paused(on) { $('#pause').classList.toggle('on', on); }
  roster(list, myId) {
    this.rosterList = list; const n = list ? list.length : 0;
    $('#room-tag').textContent = list ? `ONLINE · ${n} CHEF${n === 1 ? '' : 'S'}` : '';
    const c = $('#room-code'); if (c) c.textContent = `${n} chef${n === 1 ? '' : 's'} here`;
    const el = $('#roster'); if (!el) return;
    el.replaceChildren(...(list || []).map(p => {
      const li = document.createElement('li'); li.append(document.createTextNode(p.name));
      if (p.host) { const sm = document.createElement('small'); sm.textContent = ' runs the hut'; li.append(sm); }
      if (p.id !== myId) { // mute hides someone's chat for you, for as long as they're here
        const b = document.createElement('button'), set = () => { const m = this.muted.has(p.id); b.textContent = m ? 'MUTED' : 'MUTE'; b.classList.toggle('on', m); };
        b.className = 'mute'; set(); b.onclick = () => { if (this.muted.has(p.id)) this.muted.delete(p.id); else this.muted.add(p.id); set(); };
        li.append(b);
      }
      return li;
    }));
  }

  // ---------- inventory: only what you have (sack + grown parts), details on the right ----------
  toggleGraft(game) { if (this.open === 'graft') { this.closeOverlay(); game.lock(); } else { this.openOverlay('graft'); this.renderGraft(game); } }
  renderGraft(game) {
    const s = game.save, el = $('#graft-body'), fire = game.nearFire(); this.fireWas = fire;
    const tab = this.invTab || 'sack';
    $('#inv-tabs').innerHTML = [['sack', 'SACK'], ['parts', 'PARTS']].map(([k, n]) => `<button class="${tab === k ? 'on' : ''}" data-tab="${k}">${n}</button>`).join('');
    $('#inv-coins').innerHTML = `<span class="coin"><i></i>${s.coins || 0}</span>`;
    $('#inv-tabs').querySelectorAll('button').forEach(b => b.onclick = () => { this.invTab = b.dataset.tab; this.invSel = null; this.renderGraft(game); game.sound.ui(); });
    let grid = '', detail = '';
    if (tab === 'sack') {
      const ids = Object.keys(s.bag).filter(k => s.bag[k] > 0 && ITEMS[k]).sort((a, b) => isVeg(a) - isVeg(b));
      if (!ids.includes(this.invSel)) this.invSel = ids[0] || null;
      const tiles = ids.map(k => `<button class="inv-tile ${this.invSel === k ? 'sel' : ''}" data-sel="${k}">${this.food(k)}<i>${s.bag[k]}</i></button>`);
      while (tiles.length < Math.max(12, Math.ceil((ids.length + 1) / 6) * 6)) tiles.push('<div class="inv-tile empty"></div>');
      grid = `<p class="inv-sub">SACK <b>${bagCount(s.bag)}/${bagCap(s)}</b></p><div class="inv-grid">${tiles.join('')}</div>`;
      const k = this.invSel;
      if (k) {
        const uses = Object.keys(RECIPES).filter(r => RECIPES[r].needs.includes(k)).map(dishName);
        const part = !isVeg(k) && PARTS[k];
        detail = `${this.food(k)}<h4>${esc(itemName(k))} <i>×${s.bag[k]}</i></h4>
          <p>${part ? `Monster meat. Roast it by a fire and eat it to grow <b>${esc(part.name)}</b>${s.parts[k] ? ` (you have ${TIER_NAMES[s.parts[k]]})` : ''}.` : 'Fresh from the wild. Roast it for a quick heal, or cook it properly at the Gut Hut.'}</p>
          <small>Goes in: ${esc(uses.slice(0, 4).join(', ')) || 'nothing yet'}</small>
          <button class="btn ${fire ? 'hot' : ''}" data-eat="${k}" ${fire ? '' : 'disabled'}>ROAST &amp; EAT</button>
          ${fire ? '' : '<small>Stand by a lit bonfire or in the Gut Hut to roast.</small>'}`;
      } else detail = `<p class="none">Your sack is empty. Butcher monsters and pick berries and veg <kbd>E</kbd>, then stock the Gut Hut fridge.</p>`;
    } else {
      const owned = Object.keys(PARTS).filter(id => s.parts[id]);
      if (!owned.includes(this.invSel)) this.invSel = owned.find(id => Object.values(s.equipped).includes(id)) || owned[0] || null;
      const worn = SLOTS.map(sl => { const id = s.equipped[sl]; return `<button class="inv-tile ${id && this.invSel === id ? 'sel' : ''} ${id ? '' : 'empty'}" ${id ? `data-sel="${id}"` : ''}>${id ? this.icon(id) : ''}<small>${SLOT_NAMES[sl]}</small></button>`; }).join('');
      const tiles = owned.map(id => `<button class="inv-tile ${this.invSel === id ? 'sel' : ''} ${Object.values(s.equipped).includes(id) ? 'worn' : ''}" data-sel="${id}">${this.icon(id)}<em>${TIER_NAMES[s.parts[id]]}</em></button>`);
      while (tiles.length < 12) tiles.push('<div class="inv-tile empty"></div>');
      grid = `<p class="inv-sub">WEARING</p><div class="inv-worn">${worn}</div><p class="inv-sub" style="margin-top:26px">GROWN PARTS</p><div class="inv-grid">${tiles.join('')}</div>`;
      const id = this.invSel;
      if (id) {
        const d = PARTS[id], on = s.equipped[d.slot] === id;
        detail = `${this.icon(id)}<h4>${esc(d.name)} <i>${TIER_NAMES[s.parts[id]]}</i></h4><p>${esc(d.power)}</p>
          <small>${SLOT_NAMES[d.slot]} · ${ABILITY_KEY[d.stat]}${s.parts[id] < 3 ? ` · eat ${esc(dishName(id))} again to grow it` : ' · fully grown'}</small>
          <button class="btn ${on ? '' : 'hot'}" data-wear="${on ? '' : id}" data-slot="${d.slot}">${on ? 'TAKE OFF' : 'WEAR'}</button>`;
      } else detail = `<p class="none">No parts yet. Eat a monster dish (or roast monster meat at a fire) to grow its part.</p>`;
    }
    el.innerHTML = `<div class="inv"><div>${grid}</div><div class="inv-detail">${detail}</div></div>`;
    el.querySelectorAll('[data-sel]').forEach(b => b.onclick = () => { this.invSel = b.dataset.sel; this.renderGraft(game); game.sound.ui(); });
    el.querySelectorAll('button[data-eat]').forEach(b => b.onclick = () => { if (game.eatFrom('bag', b.dataset.eat)) this.renderGraft(game); });
    el.querySelectorAll('button[data-wear]').forEach(b => b.onclick = () => { game.graft(b.dataset.slot, b.dataset.wear || null); this.renderGraft(game); game.sound.ui(); });
  }

  // ---------- the fridge: the camera looks in, the panel lists what's inside and what you can take ----------
  openFridge(game) {
    this.game = game; const s = game.save, hut = game.hut;
    game.camFocus = FRIDGE_VIEW; hut.fridgeOpen = true; game.sound.pickup();
    this.openOverlay('fridge'); this.renderFridge(game);
  }
  // your sack stays yours until you choose to unpack it: one kind at a time, or everything (Q)
  stash(k) {
    const game = this.game, s = game.save, items = {};
    for (const [id, n] of Object.entries(s.bag)) if (n > 0 && (!k || id === k)) items[id] = n;
    const n = bagCount(items); if (!n) return;
    for (const id of Object.keys(items)) delete s.bag[id];
    game.persist(); game.hut.request({ a: 'stock', items }); s.seen.stocked = 1; game.sound.pickup();
    if (!k) this.toast(`Put away ${n} thing${n === 1 ? '' : 's'} from your sack.`, 'good', 1800);
    this.renderFridge(game);
  }
  fridgeSig(game) { const h = game.hut; return JSON.stringify([game.save.bag, h.stock, h.hands[game.myId] || 0, h.open ? h.orderStatus() : 0, h.guests.filter(g => g.state === 'wait').map(g => g.id), h.known, this.mix || []]); }
  renderFridge(game) {
    const hut = game.hut, el = $('#fridge-body'), held = hut.holding(); this.fridgeSigWas = this.fridgeSig(game);
    const stock = hut.stock, ids = Object.keys(stock).filter(k => stock[k] > 0 && ITEMS[k]).sort((a, b) => isVeg(a) - isVeg(b));
    const needs = (r) => RECIPES[r].needs.map(n => `<img src="${this.itemIcons[n]}" alt="">`).join('') + ' ' + esc(needsText(r));
    let key = 0; // number keys 1-9 take the matching dish
    const take = (r) => { if (held) return ''; key++; return `<button class="btn small hot" data-take="${r}">${key <= 9 ? `<kbd>${key}</kbd>` : ''}TAKE</button>`; };
    const where = (r) => ({ grill: 'grill', pot: 'pot', board: 'chopping board' }[RECIPES[r].st]);
    const bag = game.save.bag, bagIds = Object.keys(bag).filter(k => bag[k] > 0 && ITEMS[k]).sort((a, b) => isVeg(a) - isVeg(b));
    let html = bagIds.length ? `<div class="sackbar"><h4>YOUR SACK · ${bagCount(bag)} <small class="sub">click to put away</small></h4><button class="btn small hot" data-stash="*"><kbd>Q</kbd>PUT ALL AWAY</button></div><div class="fgrid sack">${bagIds.map(k => `<button class="ftile" data-stash="${k}">${this.food(k)}<i>${bag[k]}</i><span>${esc(itemName(k))}</span></button>`).join('')}</div>` : '';
    html += held ? `<p class="hands">In your hands: <b>${esc(hut.heldName(held))}</b>${held.k === 'raw' ? ' <button class="btn small" data-return="1">PUT BACK</button>' : ''}</p>` : '';
    // during service the orders come first: that's what you came for
    if (hut.open) {
      const st = hut.orderStatus(), waiting = hut.guests.filter(g => g.state === 'wait');
      html += `<h4>ORDERS · ${waiting.length}</h4>` + (waiting.length ? waiting.map(g => {
        const s2 = st[g.id];
        const note = s2 === 'out' ? (g.special ? '<em>Out of stock. They\'ll post a bounty and come back tomorrow.</em>' : '<em>Out of stock. Serve them something else, or hold E at their table to apologise.</em>') : s2 === 'busy' ? '<small class="ok">already on the way</small>' : `<small>cook it on the ${where(g.dish)}</small>`;
        const who = g.reg ? `<i class="who">${esc(regOf(g.reg).name)}</i>` : g.bounty ? '<i class="who gold">BOUNTY ×3</i>' : g.grp ? '<i class="who">GROUP</i>' : '';
        return `<div class="frow ${s2 === 'out' ? 'out' : ''}">${this.food(g.dish, 'dish')}<div><b>${esc(dishName(g.dish))} ${who}</b><small>${needs(g.dish)}</small>${note}</div>${s2 === 'ready' ? take(g.dish) : ''}</div>`;
      }).join('') : '<p class="none">Nobody has ordered yet.</p>');
    }
    // INSIDE doubles as the experiment bench: click up to 3 things, then take the mix
    this.mix = (this.mix || []).filter(k => stock[k] > 0);
    const used = (k) => this.mix.filter(x => x === k).length;
    html += `<h4>INSIDE · ${hut.stockTotal()}${held ? '' : ' <small class="sub">click things to mix them</small>'}</h4>` + (ids.length ? `<div class="fgrid">${ids.map(k => `<button class="ftile ${used(k) ? 'picked' : ''} ${ITEMS[k].legend ? 'legend' : ''}" data-mix="${k}" ${held ? 'disabled' : ''}>${this.food(k)}<i>${stock[k] - used(k)}</i><span>${esc(itemName(k))}</span>${used(k) ? `<b class="pk">${used(k)}</b>` : ''}</button>`).join('')}</div>` : (bagIds.length ? '<p class="none">Empty. Put away what\'s in your sack.</p>' : '<p class="none">Empty. Hunt monsters and pick veg, then come back.</p>'));
    if (this.mix.length && !held) html += `<div class="mixbar"><span>EXPERIMENT: ${this.mix.map(k => `<img src="${this.itemIcons[k]}" alt="">`).join('')} ${esc(this.mix.map(itemName).join(' + '))}</span><button class="btn small" data-mixclear="1">CLEAR</button><button class="btn small hot" data-mixtake="1"><kbd>X</kbd>TAKE MIX</button></div><p class="hint">Put a mix on a grill, pot or board. The right ingredients on the right station make a secret recipe. The wrong ones make slop.</p>`;
    const menu = menuOf(stock, hut.known);
    html += `<h4>COOK ANYTHING</h4>` + (menu.length ? menu.map(r => `<div class="frow">${this.food(r, 'dish')}<div><b>${esc(dishName(r))}</b><small>${needs(r)}</small></div>${take(r)}</div>`).join('') : '<p class="none">Nothing you can make yet. Most dishes need meat and veg.</p>');
    // one ingredient short: tells you what to go and get
    const almost = Object.keys(RECIPES).filter(r => !menu.includes(r) && onMenu(r, hut.known) && !RECIPES[r].legend).map(r => {
      const have = { ...stock }, miss = [];
      for (const n of RECIPES[r].needs) { if (have[n] > 0) have[n]--; else miss.push(n); }
      return { r, miss };
    }).filter(x => x.miss.length === 1).slice(0, 5);
    if (almost.length) html += `<h4>ONE THING SHORT</h4>` + almost.map(({ r, miss }) => {
      const m = miss[0], src = !isVeg(m) && PARTS[m] ? `hunt a ${this.sourceName(m)}` : 'pick some';
      return `<div class="frow dim">${this.food(r, 'dish')}<div><b>${esc(dishName(r))}</b><small>needs <img src="${this.itemIcons[m]}" alt=""> ${esc(itemName(m))} · ${esc(src)}</small></div></div>`;
    }).join('');
    el.innerHTML = html;
    el.querySelectorAll('button[data-stash]').forEach(b => b.onclick = () => this.stash(b.dataset.stash === '*' ? null : b.dataset.stash));
    el.querySelectorAll('button[data-take]').forEach(b => b.onclick = () => this.fridgeTake(b.dataset.take));
    el.querySelectorAll('button[data-return]').forEach(b => b.onclick = () => { hut.request({ a: 'return' }); game.sound.plate(); });
    el.querySelectorAll('button[data-mix]').forEach(b => b.onclick = () => {
      const k = b.dataset.mix; if (!ITEMS[k]) return;
      if (used(k) && (used(k) >= stock[k] || this.mix.length >= 3)) this.mix.splice(this.mix.lastIndexOf(k), 1); else if (this.mix.length < 3 && used(k) < stock[k]) this.mix.push(k); else if (used(k)) this.mix.splice(this.mix.lastIndexOf(k), 1);
      game.sound.ui(); this.renderFridge(game);
    });
    el.querySelectorAll('button[data-mixclear]').forEach(b => b.onclick = () => { this.mix = []; game.sound.ui(); this.renderFridge(game); });
    el.querySelectorAll('button[data-mixtake]').forEach(b => b.onclick = () => this.fridgeMix());
  }
  fridgeMix() { const game = this.game; if (!this.mix || !this.mix.length || game.hut.holding()) return; game.hut.request({ a: 'mix', m: this.mix.slice(0, 3) }); this.mix = []; game.sound.plate(); this.closeOverlay(); game.lock(); }
  fridgeTake(rid) { const game = this.game; game.hut.request({ a: 'take', d: rid }); game.sound.plate(); this.closeOverlay(); game.lock(); }
  fridgeKey(n) { const b = $('#fridge-body').querySelectorAll('button[data-take]')[n - 1]; if (b) this.fridgeTake(b.dataset.take); }

  // ---------- order tickets along the top during service ----------
  tickets(game) {
    const hut = game.hut, el = $('#tickets');
    if (!hut.open || this.open) { if (this.tkSig) { el.innerHTML = ''; this.tkSig = ''; } return; }
    const st = hut.orderStatus(), all = hut.guests.filter(g => g.state === 'wait').sort((a, b) => a.pat / a.maxPat - b.pat / b.maxPat), list = all.slice(0, 6), line = hut.guests.filter(g => g.state === 'q');
    el.classList.toggle('many', list.length + (line.length ? 1 : 0) >= 6);
    const sig = list.map(g => `${g.id}${st[g.id]}${Math.round(g.pat / g.maxPat * 40)}`).join('|') + '|' + line.map(g => Math.round(g.pat / g.maxPat * 10)).join(',');
    if (sig === this.tkSig) return; this.tkSig = sig;
    el.innerHTML = list.map(g => {
      const f = Math.max(0, g.pat / g.maxPat), s2 = st[g.id], r = RECIPES[g.dish];
      const tag = g.reg ? `<u>${esc(regOf(g.reg).name)}</u>` : g.bounty ? '<u class="gold">BOUNTY ×3</u>' : g.critic ? '<u class="cr">✎</u>' : g.grp ? '<u>GROUP</u>' : '';
      return `<div class="ticket ${s2} ${f < 0.25 ? 'urgent' : ''} ${g.bounty ? 'bounty' : ''}">${tag}${this.food(g.dish, 'dish')}<b>${esc(r.name)}</b><span class="needs">${r.needs.map(n => `<img src="${this.itemIcons[n]}" alt="">`).join('')}</span><span class="st">${s2 === 'out' ? 'OUT OF STOCK' : s2 === 'busy' ? 'ON IT' : r.st === 'board' ? 'CHOP' : r.st.toUpperCase()}</span><span class="pat"><i class="${f < 0.25 ? 'low' : f < 0.5 ? 'mid' : ''}" style="width:${(f * 100).toFixed(0)}%"></i></span></div>`;
    }).join('') + (all.length > list.length ? `<div class="ticket more"><b>+${all.length - list.length}</b><span class="st">MORE</span></div>` : '') + (line.length ? `<div class="ticket line ${line.some(g => g.pat / g.maxPat < 0.3) ? 'urgent' : ''}"><b>IN LINE</b><span class="big">${line.length}</span><span class="st">NO TABLE</span><span class="pat"><i class="${Math.min(...line.map(g => g.pat / g.maxPat)) < 0.3 ? 'low' : 'mid'}" style="width:${(Math.min(...line.map(g => g.pat / g.maxPat)) * 100).toFixed(0)}%"></i></span></div>` : '');
  }
  sourceName(id) { return { frog: 'frog', spider: 'spider', wolf: 'wolf', bat: 'bat', wasp: 'wasp', dragon: '???', stag: 'stag', fish: 'fish', slime: 'slime', goleling: 'goleling' }[PARTS[id].from] || 'monster'; }

  // ---------- the Gut Hut's menu board ----------
  openShop(game) { this.openOverlay('shop'); this.renderShop(game); }
  renderShop(game) {
    const s = game.save, el = $('#shop-body');
    const known = game.isHost ? game.hut.known : (s.known || []);
    const L = hutLv(s.up);
    const card = (k, U) => {
      const lv = upLv(s, k), cost = U.cost[lv], maxed = cost == null, why = upBlock(s.up, k), can = !maxed && !why && (s.coins || 0) >= cost;
      const name = k === 'hut' ? (maxed ? 'The Grand Gut Hut' : U.lvNames[lv]) : U.name;
      return `<div class="shop-card ${maxed ? 'maxed' : ''} ${U.hut ? 'machine' : ''} ${k === 'hut' ? 'big' : ''}"><b>${esc(name)}</b><small>${esc(k === 'hut' && !maxed ? (lv === 0 ? 'Build the deck out: room for 7 tables, and kitchen space for machines (warming shelf, scrubber, slime busboy).' : 'A striped canopy, hanging lanterns, room for 10 tables. Bigger sign.') : U.desc)}</small><div class="pips">${U.cost.map((_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('')}</div>
        ${maxed ? '<em>MAXED</em>' : why ? `<em class="why">${esc(why)}</em>` : `<button class="btn small ${can ? 'hot' : ''}" data-buy="${k}" ${can ? '' : 'disabled'}>BUY · ${cost}</button>`}</div>`;
    };
    const ups = Object.entries(UPGRADES), hutCards = ups.filter(([k, U]) => k === 'hut' || k === 'tables'), kit = ups.filter(([k, U]) => k !== 'hut' && k !== 'tables' && !U.hut), mach = ups.filter(([, U]) => U.hut);
    const nRec = Object.keys(RECIPES).filter(k => !RECIPES[k].nomenu).length, nKnown = Object.keys(RECIPES).filter(k => !RECIPES[k].nomenu && (!RECIPES[k].secret || known.includes(k))).length;
    el.innerHTML = `<p class="purse"><span class="coin"><i></i>${s.coins || 0}</span> coins${game.isHost ? '' : ' · upgrades apply to your own Gut Hut (when you host)'}</p>` +
      `<h4 class="book-h">THE HUT · ${['STARTER DECK', 'BIGGER DECK', 'GRAND GUT HUT'][L]} · ${tablesOf(s.up)}/${HUT_TABLES[L]} TABLES</h4><div class="shop-grid">${hutCards.map(([k, U]) => card(k, U)).join('')}</div>` +
      `<h4 class="book-h">KITCHEN</h4><div class="shop-grid">${kit.map(([k, U]) => card(k, U)).join('')}</div>` +
      `<h4 class="book-h">MACHINES${L < 1 ? ' · need the bigger deck' : ''}</h4><div class="shop-grid">${mach.map(([k, U]) => card(k, U)).join('')}</div>` +
      `<p class="hint">Sack: ${bagCap(s)} · prices: +${upLv(s, 'plates') * 20}%</p>` +
      `<h4 class="book-h">RECIPE BOOK · ${nKnown}/${nRec}</h4><div class="book">` + Object.entries(RECIPES).filter(([, r]) => !r.nomenu).map(([k, r]) => {
        if (r.secret && !known.includes(k)) return `<div class="recipe secret"><span class="picon q">?</span><div><b>???</b><small>${esc(r.hint || '')}</small><em>${r.st === 'board' ? 'chop' : r.st} · ${r.needs.length} ingredient${r.needs.length > 1 ? 's' : ''} · mix it in the fridge</em></div></div>`;
        const grows = r.meat ? PARTS[r.meat] : PARTS[k];
        return `<div class="recipe ${grows && !s.parts[r.meat || k] ? 'dim' : ''} ${r.legend ? 'legend' : ''} ${r.secret ? 'found' : ''}">${this.food(k, 'dish')}<div><b>${esc(r.name)}${r.legend ? ' <i>LEGENDARY</i>' : ''}</b><small>${r.needs.map(n => this.food(n, 'item', 'tiny')).join('')} ${esc(needsText(k))}</small><em>${r.st === 'board' ? 'chop' : r.st} · ${r.price} coins${grows ? ' · grows ' + esc(grows.name) : ''}</em></div></div>`;
      }).join('') + `</div>`;
    el.querySelectorAll('button[data-buy]').forEach(b => b.onclick = () => { if (game.buyUpgrade(b.dataset.buy)) this.renderShop(game); });
  }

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
