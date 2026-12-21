// All audio is synthesized. Short, punchy SFX + a slow generative music bed.
export class Sound {
  constructor() { this.ctx = null; this.vol = 0.7; this.musicVol = 0.5; this.started = false; this.danger = 0; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    this.ctx = new C();
    this.master = this.ctx.createGain(); this.master.gain.value = this.vol; this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain(); this.sfx.connect(this.master);
    this.mus = this.ctx.createGain(); this.mus.gain.value = this.musicVol * 0.35; this.mus.connect(this.master);
    // reverb-ish delay for music
    const d = this.ctx.createDelay(); d.delayTime.value = 0.33; const fb = this.ctx.createGain(); fb.gain.value = 0.35; const lp = this.ctx.createBiquadFilter(); lp.frequency.value = 1800;
    this.mus.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(this.master);
    const len = this.ctx.sampleRate * 1.0; this.nbuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = this.nbuf.getChannelData(0); for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  setMusic(v) { this.musicVol = v; if (this.mus) this.mus.gain.value = v * 0.35; }
  t() { return this.ctx.currentTime; }
  tone(f, dur, { type = 'square', vol = 0.15, slide = 0, delay = 0, attack = 0.005, dest } = {}) {
    if (!this.ctx) return; const t = this.t() + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(dest || this.sfx); o.start(t); o.stop(t + dur + 0.02);
  }
  noise(dur, { vol = 0.2, freq = 1200, q = 1, type = 'bandpass', delay = 0, slide = 1 } = {}) {
    if (!this.ctx) return; const t = this.t() + delay;
    const s = this.ctx.createBufferSource(); s.buffer = this.nbuf; s.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); if (slide !== 1) f.frequency.exponentialRampToValueAtTime(freq * slide, t + dur); f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  vary(f) { return f * (0.94 + Math.random() * 0.12); }
  jump() { this.tone(this.vary(320), 0.12, { type: 'square', vol: 0.06, slide: 1.8 }); }
  leap(c) { this.tone(this.vary(160), 0.35, { type: 'square', vol: 0.1, slide: 3 + c * 3 }); this.noise(0.25, { vol: 0.12, freq: 600, slide: 3 }); }
  land(v) { this.noise(0.12, { vol: Math.min(0.25, v * 0.01), freq: 300, type: 'lowpass' }); }
  boing(v) { this.tone(this.vary(140), 0.28, { type: 'sine', vol: 0.14, slide: 2.4 + Math.min(2, v * 0.08) }); this.noise(0.1, { vol: 0.08, freq: 500, type: 'lowpass' }); }
  step() { this.noise(0.05, { vol: 0.04, freq: 900, q: 2 }); }
  chop() { this.noise(0.045, { vol: 0.14, freq: this.vary(2400), q: 3 }); this.tone(this.vary(320), 0.05, { type: 'square', vol: 0.03 }); }
  wash() { this.noise(0.18, { vol: 0.07, freq: this.vary(1500), q: 0.7, slide: 0.7 }); this.tone(this.vary(900), 0.06, { type: 'sine', vol: 0.03, slide: 1.4 }); }
  stir() { this.noise(0.22, { vol: 0.05, freq: this.vary(500), q: 1.2, type: 'lowpass' }); this.tone(this.vary(120), 0.1, { type: 'sine', vol: 0.04 }); }
  pick() { this.noise(0.08, { vol: 0.1, freq: 1800, q: 1.5, slide: 0.5 }); this.tone(this.vary(700), 0.08, { type: 'triangle', vol: 0.08, slide: 1.6 }); }
  roll() { this.noise(0.22, { vol: 0.09, freq: 700, q: 0.8, slide: 0.5 }); this.tone(this.vary(180), 0.12, { type: 'square', vol: 0.04, slide: 0.6 }); }
  bell() { [0, 0.5].forEach(d => { this.tone(988, 1.4, { type: 'triangle', vol: 0.12, delay: d, attack: 0.002 }); this.tone(1976, 0.9, { type: 'sine', vol: 0.05, delay: d }); this.tone(1318, 1.1, { type: 'sine', vol: 0.04, delay: d }); }); }
  // the coin climbs with the combo: a streak sounds like a streak
  coin(combo = 0) { const k = Math.pow(2, Math.min(12, combo) / 12); this.tone(1318 * k, 0.06, { type: 'square', vol: 0.05 }); this.tone(1760 * k, 0.16, { type: 'square', vol: 0.05, delay: 0.06 }); if (combo >= 5) this.tone(2637 * k, 0.2, { type: 'triangle', vol: 0.04, delay: 0.12 }); }
  goldZone() { this.tone(2093, 0.07, { type: 'square', vol: 0.05 }); this.tone(2637, 0.1, { type: 'triangle', vol: 0.05, delay: 0.05 }); }
  perfect() { [1568, 2093, 2637].forEach((f, i) => this.tone(f, 0.18, { type: 'triangle', vol: 0.07, delay: i * 0.06 })); }
  fire() { this.noise(1.2, { vol: 0.2, freq: 900, q: 0.5, slide: 0.5 }); this.tone(180, 0.5, { type: 'sawtooth', vol: 0.07, slide: 0.5 }); this.tone(170, 0.5, { type: 'sawtooth', vol: 0.07, slide: 0.5, delay: 0.25 }); }
  throwIt() { this.noise(0.14, { vol: 0.1, freq: 1600, q: 1.2, slide: 0.4 }); }
  cleaver() { this.noise(0.12, { vol: 0.1, freq: 3200, q: 2, slide: 0.6 }); this.tone(this.vary(900), 0.08, { type: 'triangle', vol: 0.04, slide: 0.5 }); }
  thunk() { this.noise(0.08, { vol: 0.16, freq: 700, q: 1.5 }); this.tone(this.vary(220), 0.07, { type: 'square', vol: 0.06, slide: 0.6 }); }
  ding() { this.tone(1568, 0.5, { type: 'triangle', vol: 0.1, attack: 0.002 }); this.tone(2093, 0.3, { type: 'sine', vol: 0.04, delay: 0.02 }); }
  sizzle(v = 1) { this.noise(0.35 * v + 0.1, { vol: 0.05 * v + 0.02, freq: 5200, q: 0.4, type: 'highpass' }); }
  burn() { this.noise(0.6, { vol: 0.12, freq: 600, slide: 0.4 }); this.tone(110, 0.4, { type: 'sawtooth', vol: 0.06, slide: 0.6 }); }
  plate() { this.tone(this.vary(2400), 0.05, { type: 'triangle', vol: 0.06 }); this.noise(0.04, { vol: 0.05, freq: 3500, q: 3 }); }
  chomp() { [0, 0.14, 0.28].forEach(d => this.noise(0.07, { vol: 0.12, freq: 700, q: 1.2, delay: d, slide: 0.6 })); }
  angry() { this.tone(this.vary(160), 0.3, { type: 'sawtooth', vol: 0.07, slide: 0.7 }); this.tone(this.vary(120), 0.35, { type: 'sawtooth', vol: 0.06, slide: 0.6, delay: 0.12 }); }
  swing() { this.noise(0.09, { vol: 0.07, freq: 2400, q: 1.5, slide: 0.5 }); }
  hit(big) { this.noise(0.1, { vol: 0.22, freq: big ? 500 : 900, type: 'lowpass' }); this.tone(this.vary(big ? 90 : 140), 0.12, { type: 'square', vol: 0.12, slide: 0.5 }); }
  hurt() { this.tone(this.vary(220), 0.22, { type: 'sawtooth', vol: 0.1, slide: 0.5 }); this.noise(0.12, { vol: 0.15, freq: 700 }); }
  rip() { this.noise(0.35, { vol: 0.3, freq: 400, q: 0.7, slide: 4 }); this.tone(70, 0.3, { type: 'sawtooth', vol: 0.12, slide: 0.6 }); this.noise(0.15, { vol: 0.2, freq: 2400, delay: 0.25, slide: 0.3 }); }
  stitch() { [0, 0.07, 0.14, 0.21, 0.28].forEach((d, i) => this.tone(600 + i * 120, 0.05, { type: 'square', vol: 0.05, delay: d })); this.tone(880, 0.4, { type: 'triangle', vol: 0.1, delay: 0.35 }); }
  buzz() { this.tone(this.vary(180), 0.25, { type: 'sawtooth', vol: 0.06, slide: 1.4 }); }
  splash() { this.noise(0.4, { vol: 0.18, freq: 1500, q: 0.6, slide: 0.4 }); }
  tongue() { this.tone(500, 0.18, { type: 'square', vol: 0.08, slide: 2.5 }); this.noise(0.08, { vol: 0.1, freq: 3000 }); }
  charge() { this.noise(0.5, { vol: 0.18, freq: 200, slide: 3, type: 'lowpass' }); this.tone(110, 0.4, { type: 'sawtooth', vol: 0.08, slide: 1.6 }); }
  smash() { this.noise(0.6, { vol: 0.4, freq: 180, type: 'lowpass' }); this.tone(55, 0.5, { type: 'square', vol: 0.15, slide: 0.5 }); }
  howl() { this.tone(330, 1.1, { type: 'triangle', vol: 0.12, slide: 1.6, attack: 0.15 }); this.tone(332, 1.1, { type: 'sine', vol: 0.08, slide: 1.62, attack: 0.15 }); }
  death() { [0, 0.15, 0.3].forEach((d, i) => this.tone(300 - i * 70, 0.3, { type: 'square', vol: 0.08, delay: d })); }
  monster(type) { const f = { slime: 120, frog: 260, wasp: 200, stag: 90, wolf: 160, spider: 300, bat: 900, goleling: 110, dragon: 60 }[type] || 200; this.tone(this.vary(f), 0.2, { type: 'sawtooth', vol: 0.05, slide: 0.7 }); }
  levelUp() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.25, { type: 'square', vol: 0.07, delay: i * 0.09 })); this.tone(1318, 0.6, { type: 'triangle', vol: 0.08, delay: 0.38 }); }
  pickup() { this.tone(880, 0.08, { type: 'square', vol: 0.06 }); this.tone(1320, 0.12, { type: 'square', vol: 0.06, delay: 0.06 }); }
  heart() { [392, 494, 587, 784, 988].forEach((f, i) => this.tone(f, 0.5, { type: 'triangle', vol: 0.09, delay: i * 0.12 })); this.noise(1.2, { vol: 0.08, freq: 3000, delay: 0.1, slide: 0.3 }); }
  bonfire() { this.noise(0.8, { vol: 0.12, freq: 500, slide: 2 }); this.tone(392, 0.5, { type: 'triangle', vol: 0.07, delay: 0.1 }); this.tone(587, 0.6, { type: 'triangle', vol: 0.07, delay: 0.25 }); }
  ui() { this.tone(660, 0.05, { type: 'square', vol: 0.04 }); }
  roar() { this.noise(1.4, { vol: 0.35, freq: 300, q: 0.5, slide: 0.4 }); this.tone(70, 1.2, { type: 'sawtooth', vol: 0.18, slide: 0.6, attack: 0.1 }); }
  // ---- music: slow pentatonic plucks over a drone, mood shifts with danger ----
  startMusic() {
    if (!this.ctx || this.started) return; this.started = true;
    const scale = [0, 3, 5, 7, 10, 12, 15, 17]; const root = 146.83; // D
    let next = this.t() + 0.2, bar = 0;
    const tick = () => {
      if (!this.ctx) return;
      while (next < this.t() + 0.6) {
        const danger = this.danger || 0;
        if (bar % 16 === 0) { // drone
          this.tone(root / 2, 7.8, { type: 'triangle', vol: 0.05, attack: 1.5, dest: this.mus });
          this.tone(root / 2 * (danger > 0.5 ? 1.059 : 1.498), 7.8, { type: 'sine', vol: 0.03, attack: 2, dest: this.mus });
        }
        const step = bar % 8;
        if (Math.random() < (danger > 0.5 ? 0.6 : 0.42) && step !== 7) {
          const n = scale[Math.floor(Math.random() * scale.length)] + (Math.random() < 0.2 ? 12 : 0);
          this.tone(root * Math.pow(2, n / 12) * (danger > 0.5 ? 0.5 : 1), 1.4, { type: danger > 0.5 ? 'sawtooth' : 'triangle', vol: 0.05, attack: 0.01, dest: this.mus, delay: next - this.t() });
        }
        if (danger > 0.5 && step % 2 === 0) this.noise(0.08, { vol: 0.05, freq: 120, type: 'lowpass', delay: next - this.t() });
        next += danger > 0.5 ? 0.25 : 0.5; bar++;
      }
      setTimeout(tick, 200);
    };
    tick();
  }
}
