// WebSocket client for co-op rooms.
export class Net {
  constructor() { this.ws = null; this.id = null; this.code = null; this.isHost = false; this.handlers = new Set(); this.closed = false; this.ping = 0; }
  connect(first) {
    return new Promise((resolve, reject) => {
      // next to the page: /ws locally, /graft/ws on apps.judemakes.dev
      const url = new URL('ws', location.href); url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'; url.search = ''; url.hash = '';
      const ws = new WebSocket(url); this.ws = ws;
      const to = setTimeout(() => { reject(new Error('Could not reach the server.')); try { ws.close(); } catch {} }, 8000);
      ws.onopen = () => ws.send(JSON.stringify(first));
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'welcome') { clearTimeout(to); this.id = m.id; this.code = m.code; this.isHost = m.host === m.id; this.hostId = m.host; this.roster = m.roster; resolve(m); return; }
        if (m.t === 'error') { clearTimeout(to); reject(new Error(m.msg)); return; }
        if (m.t === 'pong') { this.ping = Date.now() - m.c; return; }
        for (const h of this.handlers) h(m);
      };
      ws.onclose = () => { clearTimeout(to); clearInterval(this.pingT); if (!this.closed) for (const h of this.handlers) h({ t: 'disconnected' }); reject(new Error('Connection closed.')); };
      ws.onerror = () => {};
      this.pingT = setInterval(() => this.send({ t: 'ping', c: Date.now() }), 3000);
    });
  }
  on(h) { this.handlers.add(h); }
  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { this.closed = true; clearInterval(this.pingT); try { this.ws && this.ws.close(); } catch {} }
}
