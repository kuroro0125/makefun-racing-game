// audio/sound.js — DUSKLINE GRAND PRIX
// WebAudio synth, no audio files: engine hum (pitch follows speed), skid
// noise, checkpoint chime, countdown beeps, finish fanfare, click/select
// blips, and a simple bass arpeggio loop on the title screen.
// Must init on first user gesture; everything is guarded so a headless
// browser (or a denied context) never throws. Written fresh.

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicOn = false;
    this._engineOsc = null;
    this._engineOsc2 = null;
    this._engineGain = null;
    this._skidSrc = null;
    this._skidGain = null;
    this._musicTimer = null;
    this._musicStep = 0;
    this._master = null;
  }

  // Call from a user gesture (keydown / pointerdown). Safe to call often.
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this._master = this.ctx.createGain();
      this._master.gain.value = this.muted ? 0 : 0.5;
      this._master.connect(this.ctx.destination);
      this._buildEngine();
      this._buildSkid();
      return true;
    } catch {
      this.ctx = null;
      return false;
    }
  }

  setMuted(m) {
    this.muted = !!m;
    if (this._master && this.ctx) {
      this._master.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.05);
    }
  }

  _buildEngine() {
    const ctx = this.ctx;
    this._engineGain = ctx.createGain();
    this._engineGain.gain.value = 0;
    this._engineGain.connect(this._master);
    this._engineOsc = ctx.createOscillator();
    this._engineOsc.type = 'sawtooth';
    this._engineOsc.frequency.value = 55;
    this._engineOsc2 = ctx.createOscillator();
    this._engineOsc2.type = 'square';
    this._engineOsc2.frequency.value = 28;
    const g2 = ctx.createGain();
    g2.gain.value = 0.4;
    this._engineOsc.connect(this._engineGain);
    this._engineOsc2.connect(g2);
    g2.connect(this._engineGain);
    this._engineOsc.start();
    this._engineOsc2.start();
  }

  _buildSkid() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 0.5;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.8;
    this._skidGain = ctx.createGain();
    this._skidGain.gain.value = 0;
    src.connect(filter);
    filter.connect(this._skidGain);
    this._skidGain.connect(this._master);
    src.start();
    this._skidSrc = src;
  }

  // Per-frame engine update: pitch + volume follow speed (0..1), drift adds
  // a little rasp. Call every frame during racing; silent otherwise.
  // carId picks the car's engine timbre (pitch + waveform offset from
  // the car id) so cars don't all sound identical. The title motif is
  // untouched (startMusic keeps its own notes).
  engine(speed01, racing, drifting, carId) {
    if (!this.ctx || !this._engineGain) return;
    if (carId && carId !== this._carId) {
      this._carId = carId;
      const h = String(carId).split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
      const types = ['sawtooth', 'square', 'triangle'];
      this._carBase = 46 + (h % 5) * 6;
      this._carType = types[h % types.length];
      this._carType2 = types[(h + 1) % types.length];
      try {
        this._engineOsc.type = this._carType;
        this._engineOsc2.type = this._carType2;
      } catch { /* oscillator type is best-effort */ }
    }
    const t = this.ctx.currentTime;
    const target = racing ? 0.05 + speed01 * 0.11 : 0;
    this._engineGain.gain.setTargetAtTime(target, t, 0.08);
    const base = this._carBase || 52;
    const freq = base + speed01 * 165 + (drifting ? 14 : 0);
    this._engineOsc.frequency.setTargetAtTime(freq, t, 0.06);
    this._engineOsc2.frequency.setTargetAtTime(freq / 2, t, 0.06);
    if (this._skidGain) {
      this._skidGain.gain.setTargetAtTime(drifting && racing ? 0.12 : 0, t, 0.05);
    }
  }

  _blip(freq, dur, type = 'sine', vol = 0.22, when = 0) {
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime + when;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g);
      g.connect(this._master);
      o.start(t);
      o.stop(t + dur + 0.02);
    } catch { /* audio is best-effort */ }
  }

  click() { this._blip(740, 0.07, 'triangle', 0.16); }
  select() { this._blip(520, 0.08, 'triangle', 0.2); this._blip(780, 0.1, 'triangle', 0.18, 0.06); }
  back() { this._blip(330, 0.09, 'triangle', 0.16); }
  countBeep(final) {
    if (final) { this._blip(880, 0.5, 'sine', 0.3); this._blip(1320, 0.4, 'sine', 0.18, 0.02); }
    else this._blip(440, 0.16, 'sine', 0.26);
  }
  chime() {
    this._blip(660, 0.18, 'sine', 0.22);
    this._blip(990, 0.28, 'sine', 0.2, 0.09);
  }
  fanfare() {
    const notes = [523, 659, 784, 1047, 784, 1047];
    notes.forEach((f, i) => this._blip(f, 0.34, 'triangle', 0.24, i * 0.13));
    this._blip(1319, 0.7, 'sine', 0.2, notes.length * 0.13);
  }

  // Title music: a slow bass arpeggio (A minor-ish sunset progression).
  startMusic() {
    if (!this.ctx || this._musicTimer) return;
    const bass = [55, 65.41, 49, 61.74]; // A1 C2 G1 B1
    this._musicStep = 0;
    this._musicTimer = setInterval(() => {
      if (this.muted || !this.ctx) return;
      const f = bass[this._musicStep % bass.length];
      this._musicStep++;
      this._blip(f, 0.9, 'triangle', 0.12);
      this._blip(f * 2, 0.5, 'sine', 0.05);
      if (this._musicStep % 2 === 0) this._blip(f * 3, 0.4, 'sine', 0.03);
    }, 480);
    this.musicOn = true;
  }

  stopMusic() {
    if (this._musicTimer) {
      clearInterval(this._musicTimer);
      this._musicTimer = null;
    }
    this.musicOn = false;
  }
}
