// Boot: load models, build the island, run the menu, start a solo game or join the online world.
import * as THREE from 'three';
import { PixelRenderer } from './render.js';
import { AssetLib, MODELS } from './assets.js';
import { Game, newSave, migrateSave } from './game.js';
import { Avatar } from './avatar.js';
import { CHARACTERS, charOf } from './characters.js';
import { UI } from './ui.js';
import { Sound } from './sound.js';
import { Net } from './net.js';
import { esc } from './safe.js';
import { BONFIRES } from './world.js';

const $ = (s) => document.querySelector(s);
const DEF_SETTINGS = { sens: 1, invert: false, fov: 62, pix: 300, vol: 0.7, mus: 0.5, shake: 1, chat: true };
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ? { ...d, ...v } : null; } catch { return null; } };
const settings = load('graft.settings', DEF_SETTINGS) || { ...DEF_SETTINGS };
let save = load('graft.save', newSave()); if (save) migrateSave(save);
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
    ui.makeIcons(lib); ui.makeFoodIcons(lib); ui.makeCharIcons(lib);
    game.bindInput(canvas); ui.initChat(game);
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
  if (!menuAvatar) { menuAvatar = new Avatar(lib, save ? save.char : 'knight'); game.scene.add(menuAvatar.root); game.menuAvatar = menuAvatar; }
  const b = BONFIRES[0];
  menuAvatar.root.visible = true;
  menuAvatar.root.position.set(b.x + 2.2, game.world.height(b.x + 2.2, b.z + 1.2), b.z + 1.2);
  menuAvatar.root.rotation.y = -2.2;
  menuAvatar.setChar(save ? save.char : 'knight');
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
  $('#save-line').textContent = save ? `${save.name} · level ${save.level} · ${save.coins || 0} coins · night ${save.day || 1} · ${Object.keys(save.parts).length} parts` : '';
  $('#net-err').textContent = '';
}
function closePanels() { document.querySelectorAll('.panel').forEach(p => p.classList.remove('on')); $('#menu').classList.remove('panel-open'); }
function openPanel(id) { closePanels(); $(id).classList.add('on'); $('#menu').classList.add('panel-open'); sound.init(); sound.ui(); }

function setupMenu() {
  // unlock audio on first gesture
  addEventListener('pointerdown', () => { sound.init(); }, { once: false });
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { closePanels(); placeMenuAvatar(); sound.ui(); });
  // no chef yet: make one first, then go where they clicked
  $('#b-online').onclick = () => { if (save) startOnline(); else openNew(); };
  $('#b-solo').onclick = () => { if (save) startSolo(); else openNew(); };
  $('#b-new').onclick = () => openNew();
  const openNew = () => {
    openPanel('#p-new');
    $('#in-name').value = save ? save.name : randomName();
    for (const s of ['head', 'back', 'legs', 'tail']) menuAvatar.setPart(s, null); // a new body starts bare
    pickChar(save ? save.char : 'knight');
    const has = save && (save.level > 1 || Object.keys(save.parts).length);
    $('#new-warn').textContent = has ? `This replaces ${save.name} (level ${save.level}).` : '';
  };
  document.querySelectorAll('.chars').forEach(el => {
    el.innerHTML = CHARACTERS.map(c => `<button data-c="${c.id}" title="${c.name}"><img src="${ui.charIcons[c.id]}" alt=""><span>${c.name}</span></button>`).join('');
    el.querySelectorAll('button').forEach(b => b.onclick = () => pickChar(b.dataset.c));
  });
  const create = () => { const name = ($('#in-name').value || '').trim().slice(0, 14) || randomName(); save = newSave(name, pendingChar); game.save = save; persist(); };
  $('#b-create').onclick = () => { create(); closePanels(); startOnline(); };
  $('#b-create-solo').onclick = () => { create(); startSolo(); };
  $('#b-settings').onclick = () => { openPanel('#p-settings'); fillSettings(); };
  $('#b-credits').onclick = () => openPanel('#p-credits');
  // settings
  const bindS = (id, key, parse = Number, after) => { const el = $(id); el.oninput = el.onchange = () => { settings[key] = el.type === 'checkbox' ? el.checked : parse(el.value); saveSettings(); after && after(); }; };
  bindS('#s-sens', 'sens'); bindS('#s-invert', 'invert'); bindS('#s-fov', 'fov', Number, () => { game.settings.fov = settings.fov; });
  bindS('#s-pix', 'pix', Number, () => pr.setQuality(settings.pix)); bindS('#s-vol', 'vol', Number, () => sound.setVolume(settings.vol)); bindS('#s-mus', 'mus', Number, () => sound.setMusic(settings.mus));
  bindS('#s-chat', 'chat', Boolean, () => ui.setChatOn(settings.chat));
  bindS('#s-shake', 'shake', (v) => v, () => { settings.shake = $('#s-shake').checked ? 1 : 0; saveSettings(); });
  // pause
  $('#b-resume').onclick = () => { game.lock(); };
  $('#shop-close').onclick = () => { ui.closeOverlay(); game.lock(); };
  $('#b-quit').onclick = () => { game.persist(); game.stop(); ui.paused(false); ui.closeOverlay(); toMenu(); };
  $('#b-psettings').onclick = () => { ui.paused(false); ui.show('menu'); openPanel('#p-settings'); fillSettings(); settingsFromPause = true; };
  document.querySelector('#p-settings [data-close]').onclick = () => { closePanels(); if (settingsFromPause) { settingsFromPause = false; ui.show('hud'); ui.paused(true); } };
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && game.mode === 'play' && ui.overlayOpen() && ui.open !== 'pause') { ui.closeOverlay(); ui.paused(true); }
  });
  // old invite links (?room=CODE) just open the menu now: everyone shares one world
  if (location.search) history.replaceState(null, '', location.pathname);
  // a host in a hidden tab freezes the world for everyone (browsers pause hidden pages), so after
  // a while hidden we step out; coming back rejoins the same world
  document.addEventListener('visibilitychange', () => {
    clearTimeout(awayT);
    if (document.hidden) { if (game.net && game.mode === 'play') awayT = setTimeout(stepOut, game.isHost ? 15000 : 60000); }
    else if (steppedOut && game.mode === 'play') { steppedOut = false; rejoin(); }
  });
}
let settingsFromPause = false;
function fillSettings() { $('#s-chat').checked = settings.chat !== false; $('#s-sens').value = settings.sens; $('#s-invert').checked = settings.invert; $('#s-fov').value = settings.fov; $('#s-pix').value = settings.pix; $('#s-vol').value = settings.vol; $('#s-mus').value = settings.mus; $('#s-shake').checked = !!settings.shake; }
let pendingChar = 'knight';
function pickChar(id) {
  pendingChar = charOf(id).id;
  document.querySelectorAll('.chars button').forEach(b => b.classList.toggle('on', b.dataset.c === pendingChar));
  document.querySelectorAll('.char-blurb').forEach(p => { p.textContent = charOf(pendingChar).blurb; });
  if (menuAvatar) menuAvatar.setChar(pendingChar);
  sound.ui();
}
let awayT = 0, steppedOut = false, lastWorld = '';
function stepOut() { if (!game.net || game.mode !== 'play') return; lastWorld = game.net.code; goSolo(); steppedOut = true; }
function randomName() { const a = ['Patch', 'Gristle', 'Knuckle', 'Hinge', 'Sinew', 'Mott', 'Burlap', 'Twine', 'Gravy', 'Brisket', 'Pickle', 'Mungo']; return a[Math.floor(Math.random() * a.length)]; }
function persist() { try { localStorage.setItem('graft.save', JSON.stringify(save)); } catch {} }

function beginPlay(net) {
  sound.init(); closePanels();
  if (menuAvatar) menuAvatar.root.visible = false;
  if (!save) save = newSave(randomName());
  ui.clearChat(); game.start(save, net);
  game.avatar.root.visible = true;
  roomUi(net);
  game.lock();
  setTimeout(() => { if (document.pointerLockElement !== canvas) ui.paused(true); }, 400);
}
function startSolo() { beginPlay(null); }

// ---------- co-op connection: drop to solo, then try to get back into the same room ----------
function onNetMsg(m) { if (m.t === 'disconnected') reconnect(); else game.onNet(m); }
function roomUi(net) {
  $('#room-box').classList.toggle('on', !!net);
  if (net) game.setRoster(net.roster); else ui.roster(null);
}
function goSolo() {
  const wasHost = game.isHost;
  if (game.net) { game.net.closed = true; game.net.close(); }
  game.net = null; game.myId = 'me'; game.isHost = true;
  if (!wasHost) game.hut.becameHost(game.save); // the host's kitchen went with them; ours takes over
  else game.hut.hands = game.hut.hands.me ? { me: game.hut.hands.me } : {};
  for (const id of [...game.remotes.keys()]) game.removeRemote(id);
  roomUi(null);
}
let reconnecting = false;
async function reconnect() {
  const old = game.net; if (!old || reconnecting || game.mode !== 'play') return;
  lastWorld = old.code; goSolo();
  ui.toast('Lost the connection. Reconnecting…', 'bad', 3000);
  rejoin();
}
// back into the online world: the same one if it's still there, otherwise the busiest
async function rejoin() {
  if (reconnecting) return; reconnecting = true;
  for (const w of [300, 1500, 2500, 4000, 6000, 8000]) {
    await new Promise(r => setTimeout(r, w));
    if (game.mode !== 'play' || game.net || steppedOut) break;
    const net = new Net();
    try { await net.connect({ t: 'play', prefer: lastWorld, name: save.name }); attachNet(net); reconnecting = false; ui.toast('Back online', 'good', 2000); return; }
    catch (e) { net.close(); if (/full/i.test(e.message)) { ui.toast(esc(e.message), 'bad', 4000); break; } }
  }
  reconnecting = false;
  if (!game.net && game.mode === 'play' && !steppedOut) ui.toast('Could not get back online. You keep playing solo.', 'bad', 4000);
}
function attachNet(net) {
  if (game.mode !== 'play') { net.close(); return; }
  net.on(onNetMsg);
  const held = game.hut.hands.me;
  game.net = net; game.myId = net.id; game.isHost = net.isHost;
  if (net.isHost) { game.hut.hands = held ? { [net.id]: held } : {}; game.hut.dirty = true; }
  roomUi(net);
}
let connecting = false;
async function startOnline() {
  if (connecting) return; connecting = true;
  $('#net-err').textContent = 'Finding the world…';
  const net = new Net();
  try {
    await net.connect({ t: 'play', name: save.name });
    net.on(onNetMsg);
    $('#net-err').textContent = '';
    beginPlay(net);
    const others = (net.roster || []).length - 1;
    ui.toast(others > 0 ? `You're online with ${others} other chef${others === 1 ? '' : 's'}.` : `You're online. Nobody else is here yet: anyone who joins lands next to you.`, 'tip', 6000);
  } catch (e) { net.close(); $('#net-err').textContent = e.message + ' Try PLAY SOLO.'; }
  connecting = false;
}

boot();
