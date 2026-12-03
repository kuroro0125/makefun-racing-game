// meta/ghost.js — DUSKLINE GRAND PRIX
// Time-attack ghost: records the player's position each tick on their best
// lap, then replays it as a translucent car. Written fresh.

export class GhostRecorder {
  constructor() {
    this.active = false;
    this.samples = []; // {t, x, y, angle}
    this.t = 0;
    this.every = 2; // record every 2nd tick (30 Hz) to keep it light
    this._tick = 0;
  }

  start() {
    this.active = true;
    this.samples = [];
    this.t = 0;
    this._tick = 0;
  }

  record(car, dt) {
    if (!this.active) return;
    this.t += dt;
    this._tick++;
    if (this._tick % this.every !== 0) return;
    this.samples.push({ t: this.t, x: car.x, y: car.y, angle: car.angle });
    if (this.samples.length > 60 * 90) this.samples.shift(); // cap ~3 min
  }

  stop() {
    this.active = false;
    return this.samples.length ? { samples: this.samples.slice(), duration: this.t } : null;
  }
}

export class GhostPlayer {
  constructor() {
    this.data = null;
    this.t = 0;
  }

  load(data) {
    this.data = data && data.samples && data.samples.length ? data : null;
    this.t = 0;
  }

  get hasGhost() { return !!this.data; }

  update(dt) {
    if (this.data) this.t += dt;
  }

  // Interpolated ghost pose at the current replay time, or null when the
  // ghost has finished its lap. Samples are lap-relative (t = 0 at the
  // start of the lap), so the ghost is visible from lap 1, t = 0.
  pose() {
    if (!this.data) return null;
    const s = this.data.samples;
    if (this.t >= s[s.length - 1].t) return null;
    if (this.t <= s[0].t) return { x: s[0].x, y: s[0].y, angle: s[0].angle };
    let lo = 0, hi = s.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (s[mid].t <= this.t) lo = mid; else hi = mid;
    }
    const a = s[lo], b = s[hi];
    const f = b.t > a.t ? (this.t - a.t) / (b.t - a.t) : 0;
    let d = b.angle - a.angle;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, angle: a.angle + d * f };
  }

  // The ghost gap lives in exactly one place: main.js computes it from
  // lap timing (player's elapsed lap time minus the ghost's at the same
  // lap point). No stub here.
}

// Serialize a ghost lap for localStorage (best lap only).
export function serializeGhost(data) {
  if (!data) return null;
  return JSON.stringify({ duration: data.duration, samples: data.samples });
}

export function deserializeGhost(json) {
  try {
    const d = JSON.parse(json);
    if (d && Array.isArray(d.samples) && d.samples.length > 4) return d;
  } catch { /* corrupted ghost: ignore */ }
  return null;
}
