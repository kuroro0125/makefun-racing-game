// render/effects.js — DUSKLINE GRAND PRIX
// Speed lines, skid marks (fading), drift smoke particles, checkpoint
// flash and finish confetti. Written fresh.

import { applyCamera } from './track.js';

export class Effects {
  constructor() {
    this.skids = [];   // {x, y, angle, life}
    this.smoke = [];   // {x, y, vx, vy, r, life, maxLife}
    this.confetti = []; // {x, y, vx, vy, color, rot, vr, life}
    this.flash = 0;    // checkpoint flash 0..1
    this.speedLines = [];
    this._lineTimer = 0;
  }

  addSkid(x, y, angle) {
    if (this.skids.length > 420) this.skids.shift();
    this.skids.push({ x, y, angle, life: 1 });
  }

  addSmoke(x, y, vx, vy) {
    if (this.smoke.length > 120) this.smoke.shift();
    this.smoke.push({ x, y, vx: vx * 0.3, vy: vy * 0.3, r: 4 + Math.random() * 3, life: 1, maxLife: 0.7 });
  }

  burstConfetti(x, y, n = 140) {
    const colors = ['#ffd166', '#ef476f', '#4cc9f0', '#80ed99', '#f2ede4', '#ff7a1a'];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 120 + Math.random() * 320;
      this.confetti.push({
        x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 160,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 12,
        life: 1,
      });
    }
  }

  checkpointFlash() { this.flash = 1; }

  update(dt, playerSpeed) {
    for (const s of this.skids) s.life -= dt * 0.25;
    this.skids = this.skids.filter((s) => s.life > 0);
    for (const p of this.smoke) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.r += 14 * dt;
      p.life -= dt / p.maxLife;
    }
    this.smoke = this.smoke.filter((p) => p.life > 0);
    for (const c of this.confetti) {
      c.vy += 420 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt;
      c.rot += c.vr * dt;
      c.life -= dt * 0.45;
    }
    this.confetti = this.confetti.filter((c) => c.life > 0);
    this.flash = Math.max(0, this.flash - dt * 2.2);
    // Speed lines spawn faster with speed (speedKmh here). The slowest
    // car tops out at 196 km/h, so the threshold sits at 120.
    this._lineTimer -= dt;
    if (playerSpeed > 120 && this._lineTimer <= 0) {
      this._lineTimer = 0.022;
      // Screen-space offset from centre, clamped on-screen (sx stays
      // inside 82..1198 once the 0.9 factor is applied).
      this.speedLines.push({
        x: (Math.random() * 2 - 1) * 620,
        y: (Math.random() - 0.5) * 900,
        life: 1,
      });
      if (this.speedLines.length > 70) this.speedLines.shift();
    }
    for (const l of this.speedLines) l.life -= dt * 3.2;
    this.speedLines = this.speedLines.filter((l) => l.life > 0);
  }

  // Skid marks + drift smoke: drawn under the cars, in world space —
  // smoke is BEHIND the car (the old opaque cloud drawn over the cars
  // hid the player mid-drift). Skids are thin and short-lived now, not
  // thick black scribbles.
  drawUnder(ctx, cam) {
    if (!this.skids.length && !this.smoke.length) return;
    applyCamera(ctx, cam);
    ctx.save();
    for (const s of this.skids) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.fillStyle = `rgba(12, 10, 16, ${0.32 * s.life})`;
      // Two thin tyre lines with a gap between them — not one solid bar.
      ctx.fillRect(-7, -5, 14, 2.2);
      ctx.fillRect(-7, 2.8, 14, 2.2);
      ctx.restore();
    }
    for (const p of this.smoke) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(235, 228, 220, ${0.12 * p.life})`;
      ctx.fill();
    }
    ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // Confetti + flash + speed lines, in world/screen space.
  drawOver(ctx, cam, player) {
    applyCamera(ctx, cam);
    ctx.save();
    for (const c of this.confetti) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.globalAlpha = Math.max(0, c.life);
      ctx.fillStyle = c.color;
      ctx.fillRect(-4, -2.5, 8, 5);
      ctx.restore();
    }
    ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.save();
    // Speed lines: long, bright, radial streaks rushing outward from
    // the screen centre — denser and longer the faster you go.
    if (player && (player.speedKmh || 0) > 120) {
      const speedFrac = Math.min(1, ((player.speedKmh || 0) - 120) / 140);
      const a = 0.25 + 0.6 * speedFrac;
      ctx.strokeStyle = `rgba(255, 240, 200, ${a})`;
      ctx.lineWidth = 3;
      for (const l of this.speedLines) {
        const sx = 640 + l.x * 0.9;
        const sy = 400 + l.y * 0.9;
        const len = 0.28 + 0.3 * speedFrac;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + (sx - 640) * len, sy + (sy - 400) * len);
        ctx.stroke();
      }
    }
    // Checkpoint flash: warm ring closing in from the edges.
    if (this.flash > 0) {
      ctx.strokeStyle = `rgba(255, 209, 102, ${0.55 * this.flash})`;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.roundRect(14, 14, 1252, 772, 18);
      ctx.stroke();
    }
    ctx.restore();
  }
}
