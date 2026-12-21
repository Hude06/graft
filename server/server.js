// GRAFT server: a tiny co-op relay (plus the game files when run locally). There are no room codes:
// everyone who plays online lands in the shared world. A world holds 8 chefs; when it's full the
// next player starts another one, and newcomers always fill the busiest world first.
// The world's host (whoever has been there longest) simulates the monsters and the kitchen in their
// browser; this only passes messages between players.
//
// Safety rules (the relay is the only part strangers can reach):
//   - only known message types are passed on; server-only types can't be faked by players
//   - world/kitchen updates are only accepted from the room's host
//   - every connection has a message + byte budget; floods are dropped, then disconnected
//   - limits on total connections, connections per IP and worlds
//   - player text is only names (cleaned, max 14 chars) and chat. Chat is built here, never relayed
//     as sent: the server cleans the text (no control/invisible/direction-flip characters, no
//     stacked accents, max 120 chars), masks slurs, stamps the sender's real id and name, and
//     rate-limits it (a burst of 3, then one every 1.5 s; spammers are paused for a minute)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { WebSocketServer } from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || (process.env.NODE_ENV === 'production' ? '127.0.0.1' : '0.0.0.0');
// behind nginx (production) the real address comes from X-Real-IP; trust it only from localhost
const BEHIND_PROXY = process.env.NODE_ENV === 'production' || process.env.BEHIND_PROXY === '1';

const LIMITS = {
  conns: 400,          // open sockets, whole server
  perIp: 8,            // open sockets per address (a household with 4 players + reconnects)
  rooms: 100,
  roomSize: 8,
  payload: 32 * 1024,  // biggest single message (a full world snapshot is ~6 KB)
  msgRate: 70, msgBurst: 160,          // messages per second (a host sends ~30/s)
  byteRate: 160 * 1024, byteBurst: 400 * 1024,
  strikes: 400,        // dropped messages before we hang up
  helloMs: 10000,      // time to join a world after connecting
  chatLen: 120, chatBurst: 3, chatEvery: 1500, chatStrikes: 8, chatMuteMs: 60000,
};

// message types players may send, and who they go to
const ANY = new Set(['ps', 'butch', 'boulder', 'shot']);                                        // to everyone
const TO_HOST = new Set(['ra', 'hit', 'scare']);                                         // to the host only
const HOST_ONLY = new Set(['cs', 'cdie', 'crev', 'world', 'boss', 'fb', 'bslam', 'rs', 'rev', 'hurt']); // from the host only

// ---------- static files (local play only; in production nginx serves them) ----------
const PUBLIC = path.join(ROOT, 'public');
const SERVE_FILES = process.env.NODE_ENV !== 'production' && fs.existsSync(PUBLIC); // production: relay only
const MOUNTS = [
  ['/vendor/addons/', path.join(ROOT, 'node_modules/three/examples/jsm')],
  ['/vendor/', path.join(ROOT, 'node_modules/three/build')],
  ['/', PUBLIC],
];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.glb': 'model/gltf-binary', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
// the page's one inline script (the import map) is allowed by its hash; nothing else inline runs
const importMapHash = () => {
  try {
    const m = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').match(/<script type="importmap">([\s\S]*?)<\/script>/);
    return m ? `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'` : '';
  } catch { return ''; }
};
const IMPORTMAP_HASH = SERVE_FILES ? importMapHash() : '';
const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Content-Security-Policy': `default-src 'self'; script-src 'self' ${IMPORTMAP_HASH}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'`,
};

function inside(dir, file) { return file === dir || file.startsWith(dir + path.sep); }

const server = http.createServer((req, res) => {
  const pathOnly = (req.url || '/').split('?')[0];
  if (pathOnly === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return; }
  if (!SERVE_FILES) { res.writeHead(404); res.end(); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
  let url; try { url = decodeURIComponent(pathOnly); } catch { res.writeHead(400); res.end('bad request'); return; }
  if (url.includes('\0') || url.includes('\\') || /(^|\/)\./.test(url)) { res.writeHead(404); res.end('not found'); return; }
  for (const [prefix, dir] of MOUNTS) {
    if (!url.startsWith(prefix)) continue;
    let file = path.resolve(dir, '.' + url.slice(prefix.length - 1));
    if (!inside(dir, file)) break;
    if (url.endsWith('/')) file = path.join(file, 'index.html');
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
      const long = url.startsWith('/assets/') || url.startsWith('/vendor/') || url.startsWith('/fonts/');
      res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': long ? 'max-age=3600' : 'no-cache' });
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    });
    return;
  }
  res.writeHead(404); res.end('not found');
});
server.on('clientError', (err, sock) => { try { sock.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch {} });
server.headersTimeout = 10000; server.requestTimeout = 15000;

// ---------- rooms ----------
const rooms = new Map(); // id -> { code, host, players: Map(id -> ws) }   (code: internal world id)
const perIp = new Map(); // ip -> open sockets
let nextId = 1;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const makeCode = () => { let c; do { c = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join(''); } while (rooms.has(c)); return c; };
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const roster = (room) => [...room.players.values()].map(w => ({ id: w.pid, name: w.pname, host: w.pid === room.host }));
// names: printable letters, digits, spaces and a little punctuation; no control or direction-flip characters
const cleanName = (s) => String(s ?? '').normalize('NFKC').replace(/[^\p{L}\p{N} '._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Chef';

// chat text: printable only. \p{C} covers control, format (zero-width, bidi overrides), private-use
// and unassigned characters; long runs of combining marks ("zalgo") are cut to two
const cleanChat = (s) => Array.from(String(s ?? '').normalize('NFKC').replace(/[\p{C}\u2028\u2029]/gu, '').replace(/(\p{M}{2})\p{M}+/gu, '$1').replace(/\s+/g, ' ').trim()).slice(0, LIMITS.chatLen).join('');
// a short list of slurs, matched through repeats, spacing and look-alike digits/symbols, masked with *
const LOOK = { a: '[a@4]', e: '[e3]', i: '[i1!l|]', o: '[o0]', s: '[s$5z]', g: '[g9]', t: '[t7+]' };
const SLUR = new RegExp('\\b(?:' + ['nigger', 'nigga', 'faggot', 'fag', 'retard', 'kike', 'chink', 'spic', 'tranny', 'coon', 'wetback']
  .map(w => [...w].map(c => (LOOK[c] || c) + '+[\\s._-]*').join('')).join('|') + ')(?:s|z|es)?\\b', 'giu');
const maskChat = (s) => s.replace(SLUR, (m) => '*'.repeat(Array.from(m).length));

function chat(ws, m) {
  const room = ws.room; if (!room || typeof m.m !== 'string') return;
  const now = Date.now();
  if (ws.chatMute > now) return send(ws, { t: 'chatno', msg: 'Chat is paused for you for a minute: too many messages.' });
  ws.chatTok = Math.min(LIMITS.chatBurst, (ws.chatTok ?? LIMITS.chatBurst) + (now - (ws.chatAt || now)) / LIMITS.chatEvery); ws.chatAt = now;
  if (ws.chatTok < 1) {
    if (++ws.chatStrikes >= LIMITS.chatStrikes) { ws.chatMute = now + LIMITS.chatMuteMs; ws.chatStrikes = 0; }
    return send(ws, { t: 'chatno', msg: 'Slow down a little.' });
  }
  const text = maskChat(cleanChat(m.m)); if (!text) return;
  if (text === ws.chatLast && now - ws.chatLastAt < 15000) return send(ws, { t: 'chatno', msg: 'You just said that.' });
  ws.chatTok -= 1; ws.chatLast = text; ws.chatLastAt = now; ws.chatStrikes = Math.max(0, (ws.chatStrikes || 0) - 1);
  // a fresh message: only these four fields, whatever the sender put in theirs
  const out = JSON.stringify({ t: 'chat', from: ws.pid, name: ws.pname, m: text });
  for (const w of room.players.values()) if (w.readyState === 1) w.send(out); // the sender gets it too: they see what others saw
}

function ipOf(req) {
  const peer = req.socket.remoteAddress || '';
  const local = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  const fwd = BEHIND_PROXY && local ? String(req.headers['x-real-ip'] || '').trim() : '';
  return fwd || peer;
}

function leave(ws) {
  const room = ws.room; if (!room) return;
  room.players.delete(ws.pid); ws.room = null;
  if (!room.players.size) { rooms.delete(room.code); return; }
  if (room.host === ws.pid) room.host = room.players.keys().next().value;
  for (const w of room.players.values()) send(w, { t: 'left', id: ws.pid, host: room.host, roster: roster(room) });
}

// token bucket: true if this message fits the budget
function budget(ws, bytes) {
  const now = Date.now(), dt = (now - ws.bt) / 1000; ws.bt = now;
  ws.msgs = Math.min(LIMITS.msgBurst, ws.msgs + dt * LIMITS.msgRate);
  ws.bytes = Math.min(LIMITS.byteBurst, ws.bytes + dt * LIMITS.byteRate);
  if (ws.msgs < 1 || ws.bytes < bytes) return false;
  ws.msgs -= 1; ws.bytes -= bytes; return true;
}

function sameSite(req) {
  const origin = req.headers.origin; if (!origin) return !BEHIND_PROXY; // browsers always send it
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

const wss = new WebSocketServer({
  server, path: '/ws', maxPayload: LIMITS.payload, perMessageDeflate: false, clientTracking: true,
  verifyClient: ({ req }, done) => {
    const ip = ipOf(req);
    if (!sameSite(req)) return done(false, 403);
    if (wss.clients.size >= LIMITS.conns) return done(false, 503);
    if ((perIp.get(ip) || 0) >= LIMITS.perIp) return done(false, 429);
    done(true);
  },
});
wss.on('error', (e) => console.error('wss error', e.message));

wss.on('connection', (ws, req) => {
  ws.ip = ipOf(req); perIp.set(ws.ip, (perIp.get(ws.ip) || 0) + 1);
  ws.pid = 'p' + (nextId++); ws.alive = true; ws.room = null;
  ws.bt = Date.now(); ws.msgs = LIMITS.msgBurst; ws.bytes = LIMITS.byteBurst; ws.strikes = 0; ws.chatStrikes = 0;
  const hello = setTimeout(() => { if (!ws.room) ws.close(4000, 'no room'); }, LIMITS.helloMs);
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => { try { ws.terminate(); } catch {} }); // bad frames, too big: just drop the socket
  ws.on('message', (raw, isBinary) => {
    if (isBinary) return ws.close(1003, 'text only');
    if (!budget(ws, raw.length)) { if (++ws.strikes > LIMITS.strikes) ws.close(1008, 'too fast'); return; }
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string') return;
    try { handle(ws, m); } catch (e) { console.error('handle', e.message); }
  });
  ws.on('close', () => {
    clearTimeout(hello); leave(ws);
    const n = (perIp.get(ws.ip) || 1) - 1; if (n > 0) perIp.set(ws.ip, n); else perIp.delete(ws.ip);
  });
});

function handle(ws, m) {
  if (m.t === 'play') {
    if (ws.room) return;
    // after a dropped connection, go back to the same world if it's still there and has room
    const want = String(m.prefer || '').toUpperCase().slice(0, 4), back = rooms.get(want);
    let room = back && back.players.size < LIMITS.roomSize ? back : null;
    // otherwise the busiest world with a free spot, so players actually meet
    if (!room) for (const r of rooms.values()) if (r.players.size < LIMITS.roomSize && (!room || r.players.size > room.players.size)) room = r;
    if (!room) {
      if (rooms.size >= LIMITS.rooms) return send(ws, { t: 'error', msg: 'The world is full right now. Play solo, or try again in a bit.' });
      room = { code: makeCode(), host: ws.pid, players: new Map() }; rooms.set(room.code, room);
    }
    ws.pname = cleanName(m.name);
    room.players.set(ws.pid, ws); ws.room = room;
    send(ws, { t: 'welcome', id: ws.pid, code: room.code, host: room.host, roster: roster(room) });
    for (const w of room.players.values()) if (w !== ws) send(w, { t: 'joined', id: ws.pid, name: ws.pname, roster: roster(room) });
    return;
  }
  if (m.t === 'ping') return send(ws, { t: 'pong', c: Number(m.c) || 0, s: Date.now() });
  if (m.t === 'chat') return chat(ws, m);
  const room = ws.room; if (!room) return;
  const isHost = room.host === ws.pid;
  if (!ANY.has(m.t) && !TO_HOST.has(m.t) && !HOST_ONLY.has(m.t)) return;
  if (HOST_ONLY.has(m.t) && !isHost) return;
  m.from = ws.pid;
  const to = typeof m.to === 'string' ? m.to : null;
  delete m.to; delete m.toHost;
  if (to) m.to = to; // clients use it to check "is this for me"
  const out = JSON.stringify(m);
  const pass = (w) => { if (w && w !== ws && w.readyState === 1) w.send(out); };
  if (TO_HOST.has(m.t)) return pass(room.players.get(room.host));
  if (to) return pass(room.players.get(to));
  for (const w of room.players.values()) pass(w);
}

setInterval(() => {
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
}, 15000).unref();

server.listen(PORT, HOST, () => console.log(`GRAFT running → http://localhost:${PORT}${SERVE_FILES ? '' : ' (relay only)'}`));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { for (const ws of wss.clients) ws.close(1012, 'restarting'); server.close(); setTimeout(() => process.exit(0), 300).unref(); });
