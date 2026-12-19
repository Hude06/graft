// Boot: load models, build the island, run the menu, start solo or co-op sessions.
import * as THREE from 'three';
import { PixelRenderer } from './render.js';
import { AssetLib, MODELS } from './assets.js';
import { Game, newSave } from './game.js';
import { Avatar } from './avatar.js';
import { CHARACTERS, charOf } from './characters.js';
import { UI } from './ui.js';
import { Sound } from './sound.js';
import { Net } from './net.js';
import { BONFIRES } from './world.js';

const $ = (s) => document.querySelector(s);
const DEF_SETTINGS = { sens: 1, invert: false, fov: 62, pix: 300, vol: 0.7, mus: 0.5, shake: 1 };
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ? { ...d, ...v } : null; } catch { return null; } };
const settings = load('graft.settings', DEF_SETTINGS) || { ...DEF_SETTINGS };
let save = load('graft.save', newSave());
const saveSettings = () => { try { localStorage.setItem('graft.settings', JSON.stringify(settings)); } catch {} };

const canvas = $('#c');
const pr = new PixelRenderer(canvas); pr.setQuality(settings.pix);
const ui = new UI();
const sound = new Sound(); sound.setVolume(settings.vol); sound.setMusic(settings.mus);
const lib = new AssetLib();
let game = null;

function setLoad(f, txt) { $('#load-fill').style.width = (f * 100).toFixed(0) + '%'; if (txt) $('#load-txt').textContent = txt; }

async function boot() {
  try {
    await lib.load(MODELS, (f, n) => setLoad(f * 0.7, `digging up ${n}…`));
    setLoad(0.75, 'raising the island…');
    await new Promise(r => setTimeout(r, 30));
    game = new Game({ renderer: pr, lib, ui, sound, settings });
    game.build((step) => setLoad(0.8, `${step}…`));
    setLoad(0.92, 'cutting out parts…');
    await new Promise(r => setTimeout(r, 30));
    ui.makeIcons(lib); ui.makeCharIcons(lib);
    game.bindInput(canvas);
    setupMenu();
    window.__graft = { game, ui, lib, THREE };
    setLoad(1, 'ready');
    toMenu();
    requestAnimationFrame(loop);
  } catch (e) {
    console.error(e);
    $('#load-txt').textContent = 'Something broke while loading: ' + e.message;
  }
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  requestAnimationFrame(loop);
  try { game.update(dt); pr.render(game.scene, game.camera); }
  catch (e) { if (!loop.failed) { loop.failed = true; console.error(e); ui.toast('Something glitched: ' + e.message, 'bad', 6000); } }
}
addEventListener('resize', () => { pr.resize(); game && game.resize(); });

// ---------- menu ----------
let menuAvatar = null;
function placeMenuAvatar() {
  if (!menuAvatar) { menuAvatar = new Avatar(lib, save ? save.char : 'stitch'); game.scene.add(menuAvatar.root); game.menuAvatar = menuAvatar; }
  const b = BONFIRES[0];
  menuAvatar.root.visible = true;
  menuAvatar.root.position.set(b.x + 2.2, game.world.height(b.x + 2.2, b.z + 1.2), b.z + 1.2);
  menuAvatar.root.rotation.y = -2.2;
  menuAvatar.setChar(save ? save.char : 'stitch');
  for (const s of ['head', 'back', 'legs', 'tail']) { const id = save && save.equipped[s]; menuAvatar.setPart(s, id && save.parts[id] ? id : null); }
  menuAvatar.base('idle');
}
function toMenu() {
  ui.show('menu'); closePanels();
  placeMenuAvatar();
  if (game.avatar) game.avatar.root.visible = false;
  // aim the menu camera at our body, leaving the left side for the menu
  game.updateMenu = function (dt) {
    const t = this.time * 0.06, p = menuAvatar.root.position;
    const r = 5.4, cx = p.x + Math.sin(t) * r, cz = p.z + Math.cos(t) * r;
    this.camera.position.set(cx, p.y + 1.9, cz);
    const lx = Math.cos(t), lz = -Math.sin(t); // camera-right
    this.camera.lookAt(p.x - lx * 1.9, p.y + 1.15, p.z - lz * 1.9);
    this.updateCreatures(dt, true); this.updateProps(dt); this.fx.update(dt);
    this.world.update(dt, this.time, p);
    menuAvatar.update(dt, { partState: 'idle' });
  };
  $('#b-continue').style.display = save && (save.level > 1 || Object.keys(save.parts).length || save.stats.kills) ? '' : 'none';
  $('#b-continue').textContent = 'CONTINUE';
  $('#save-line').textContent = save && $('#b-continue').style.display === '' ? `${save.name} · level ${save.level} · ${save.hearts.length}/4 hearts · ${Object.keys(save.parts).length} parts` : '';
}
function closePanels() { document.querySelectorAll('.panel').forEach(p => p.classList.remove('on')); $('#menu').classList.remove('panel-open'); }
function openPanel(id) { closePanels(); $(id).classList.add('on'); $('#menu').classList.add('panel-open'); sound.init(); sound.ui(); }

function setupMenu() {
  // unlock audio on first gesture
  addEventListener('pointerdown', () => { sound.init(); }, { once: false });
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { closePanels(); placeMenuAvatar(); sound.ui(); });
  $('#b-continue').onclick = () => startSolo();
  $('#b-new').onclick = () => {
    openPanel('#p-new');
    $('#in-name').value = save ? save.name : randomName();
    for (const s of ['head', 'back', 'legs', 'tail']) menuAvatar.setPart(s, null); // a new body starts bare
    pickChar(save ? save.char : 'stitch');
    const has = save && (save.level > 1 || Object.keys(save.parts).length);
    $('#new-warn').textContent = has ? `This replaces ${save.name} (level ${save.level}).` : '';
  };
  document.querySelectorAll('.chars').forEach(el => {
    el.innerHTML = CHARACTERS.map(c => `<button data-c="${c.id}" title="${c.name}"><img src="${ui.charIcons[c.id]}" alt=""><span>${c.name}</span></button>`).join('');
    el.querySelectorAll('button').forEach(b => b.onclick = () => pickChar(b.dataset.c));
  });
  $('#b-create').onclick = () => {
    const name = ($('#in-name').value || '').trim().slice(0, 14) || randomName();
    save = newSave(name, pendingChar); game.save = save; persist();
    startSolo();
  };
  $('#b-friends').onclick = () => { openPanel('#p-friends'); $('#net-err').textContent = ''; $('#f-name').value = save ? save.name : randomName(); pickChar(save ? save.char : 'stitch'); };
  $('#b-host').onclick = () => startOnline({ t: 'create' });
  $('#b-join').onclick = () => { const code = $('#in-code').value.trim().toUpperCase(); if (code.length !== 4) { $('#net-err').textContent = 'Codes are 4 letters.'; return; } startOnline({ t: 'join', code }); };
  $('#in-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('#b-join').click(); });
  $('#b-settings').onclick = () => { openPanel('#p-settings'); fillSettings(); };
  $('#b-credits').onclick = () => openPanel('#p-credits');
  // settings
  const bindS = (id, key, parse = Number, after) => { const el = $(id); el.oninput = el.onchange = () => { settings[key] = el.type === 'checkbox' ? el.checked : parse(el.value); saveSettings(); after && after(); }; };
  bindS('#s-sens', 'sens'); bindS('#s-invert', 'invert'); bindS('#s-fov', 'fov', Number, () => { game.settings.fov = settings.fov; });
  bindS('#s-pix', 'pix', Number, () => pr.setQuality(settings.pix)); bindS('#s-vol', 'vol', Number, () => sound.setVolume(settings.vol)); bindS('#s-mus', 'mus', Number, () => sound.setMusic(settings.mus));
  bindS('#s-shake', 'shake', (v) => v, () => { settings.shake = $('#s-shake').checked ? 1 : 0; saveSettings(); });
  // pause
  $('#b-resume').onclick = () => { game.lock(); };
  $('#b-quit').onclick = () => { game.persist(); game.stop(); ui.paused(false); ui.closeOverlay(); toMenu(); };
  $('#b-psettings').onclick = () => { ui.paused(false); ui.show('menu'); openPanel('#p-settings'); fillSettings(); settingsFromPause = true; };
  $('#b-copy').onclick = () => { const url = `${location.origin}/?room=${game.net.code}`; navigator.clipboard && navigator.clipboard.writeText(url).then(() => ui.toast('Invite link copied', 'good', 1800), () => ui.toast(url, '', 6000)); };
  document.querySelector('#p-settings [data-close]').onclick = () => { closePanels(); if (settingsFromPause) { settingsFromPause = false; ui.show('hud'); ui.paused(true); } };
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && game.mode === 'play' && ui.overlayOpen() && ui.open !== 'pause') { ui.closeOverlay(); ui.paused(true); }
  });
  // invite link
  const room = new URLSearchParams(location.search).get('room');
  if (room) { setTimeout(() => { openPanel('#p-friends'); $('#in-code').value = room.toUpperCase().slice(0, 4); }, 50); }
}
let settingsFromPause = false;
function fillSettings() { $('#s-sens').value = settings.sens; $('#s-invert').checked = settings.invert; $('#s-fov').value = settings.fov; $('#s-pix').value = settings.pix; $('#s-vol').value = settings.vol; $('#s-mus').value = settings.mus; $('#s-shake').checked = !!settings.shake; }
let pendingChar = 'stitch';
function pickChar(id) {
  pendingChar = charOf(id).id;
  document.querySelectorAll('.chars button').forEach(b => b.classList.toggle('on', b.dataset.c === pendingChar));
  document.querySelectorAll('.char-blurb').forEach(p => { p.textContent = charOf(pendingChar).blurb; });
  if (menuAvatar) menuAvatar.setChar(pendingChar);
  sound.ui();
}
function randomName() { const a = ['Stitch', 'Patch', 'Gristle', 'Seam', 'Knuckle', 'Hinge', 'Sinew', 'Mott', 'Burlap', 'Twine']; return a[Math.floor(Math.random() * a.length)]; }
function persist() { try { localStorage.setItem('graft.save', JSON.stringify(save)); } catch {} }

function beginPlay(net) {
  sound.init(); closePanels();
  if (menuAvatar) menuAvatar.root.visible = false;
  if (!save) save = newSave(randomName());
  game.start(save, net);
  game.avatar.root.visible = true;
  $('#room-tag').textContent = net ? `ROOM ${net.code}` : '';
  $('#room-box').classList.toggle('on', !!net);
  if (net) { $('#room-code').textContent = net.code; ui.roster(net.roster); }
  game.lock();
  setTimeout(() => { if (document.pointerLockElement !== canvas) ui.paused(true); }, 400);
}
function startSolo() { beginPlay(null); }
async function startOnline(first) {
  $('#net-err').textContent = 'Connecting…';
  const name = ($('#f-name').value || '').trim().slice(0, 14) || randomName();
  if (!save) save = newSave(name, pendingChar);
  else { save.name = name; save.char = pendingChar; }
  persist();
  const net = new Net();
  try {
    await net.connect({ ...first, name: save.name });
    net.on((m) => {
      if (m.t === 'disconnected') { ui.toast('Disconnected from the room. You keep playing solo.', 'bad', 5000); game.net = null; game.isHost = true; game.myId = 'me'; $('#room-tag').textContent = ''; $('#room-box').classList.remove('on'); for (const id of [...game.remotes.keys()]) game.removeRemote(id); return; }
      game.onNet(m);
    });
    $('#net-err').textContent = '';
    history.replaceState(null, '', `/?room=${net.code}`);
    beginPlay(net);
    if (first.t === 'create') ui.toast(`Room <b>${net.code}</b> is open. Pause (ESC) to copy the invite link.`, 'tip', 7000);
  } catch (e) { $('#net-err').textContent = e.message; }
}

boot();
