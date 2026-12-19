// GRAFT server: static files + tiny co-op relay. The room host's browser simulates the monsters.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const MOUNTS = [
  ['/vendor/addons/', path.join(ROOT, 'node_modules/three/examples/jsm')],
  ['/vendor/', path.join(ROOT, 'node_modules/three/build')],
  ['/', path.join(ROOT, 'public')],
];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.glb': 'model/gltf-binary', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const server = http.createServer((req, res) => {
  let url; try { url = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); res.end('bad request'); return; }
  if (url === '/health') { res.writeHead(200); res.end('ok'); return; }
  for (const [prefix, dir] of MOUNTS) {
    if (!url.startsWith(prefix)) continue;
    let file = path.join(dir, url.slice(prefix.length));
    if (!file.startsWith(dir)) break;
    if (url.endsWith('/')) file = path.join(file, 'index.html');
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': url.startsWith('/assets/') || url.startsWith('/vendor/') ? 'max-age=3600' : 'no-cache' });
      fs.createReadStream(file).pipe(res);
    });
    return;
  }
  res.writeHead(404); res.end('not found');
});

const rooms = new Map(); // code -> { code, host, players: Map(id -> ws) }
let nextId = 1;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const makeCode = () => { let c; do { c = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join(''); } while (rooms.has(c)); return c; };
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const roster = (room) => [...room.players.values()].map(w => ({ id: w.pid, name: w.pname, host: w.pid === room.host }));

function leave(ws) {
  const room = ws.room; if (!room) return;
  room.players.delete(ws.pid); ws.room = null;
  if (!room.players.size) { rooms.delete(room.code); return; }
  if (room.host === ws.pid) room.host = room.players.keys().next().value;
  for (const w of room.players.values()) send(w, { t: 'left', id: ws.pid, host: room.host, roster: roster(room) });
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
wss.on('connection', (ws) => {
  ws.pid = 'p' + (nextId++); ws.alive = true; ws.room = null;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'create' || m.t === 'join') {
      if (ws.room) return;
      let room;
      if (m.t === 'create') { room = { code: makeCode(), host: ws.pid, players: new Map() }; rooms.set(room.code, room); }
      else {
        room = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!room) return send(ws, { t: 'error', msg: 'Room not found. Check the code.' });
        if (room.players.size >= 4) return send(ws, { t: 'error', msg: 'Room is full (4 max).' });
      }
      ws.pname = String(m.name || 'Stitch').slice(0, 14);
      room.players.set(ws.pid, ws); ws.room = room;
      send(ws, { t: 'welcome', id: ws.pid, code: room.code, host: room.host, roster: roster(room) });
      for (const w of room.players.values()) if (w !== ws) send(w, { t: 'joined', id: ws.pid, name: ws.pname, roster: roster(room) });
      return;
    }
    if (m.t === 'ping') return send(ws, { t: 'pong', c: m.c, s: Date.now() });
    const room = ws.room; if (!room) return;
    m.from = ws.pid;
    const out = JSON.stringify(m);
    if (m.to) { const w = room.players.get(m.to); if (w && w.readyState === 1) w.send(out); return; }
    if (m.toHost) { const w = room.players.get(room.host); if (w && w !== ws && w.readyState === 1) w.send(out); return; }
    for (const w of room.players.values()) if (w !== ws && w.readyState === 1) w.send(out);
  });
  ws.on('close', () => leave(ws));
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 15000);

server.listen(PORT, () => console.log(`GRAFT running → http://localhost:${PORT}`));
