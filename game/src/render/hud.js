// render/hud.js — DUSKLINE GRAND PRIX
// The in-race HUD. Everything a screenshot needs to read: lap, speed,
// position, timer, best/last lap, lap progress bar, minimap, wrong-way
// banner, countdown and checkpoint toasts. The interface stays off the road:
// panels live at the screen edges, never over the racing line. Written fresh.

export function formatTime(ms, style) {
  if (ms === null || ms === undefined || !isFinite(ms)) return '--:--.---';
  const total = Math.max(0, ms);
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const frac = Math.floor(total % 1000);
  // style 'short' drops the zero-padded minutes (1:23.456); default pads (01:23.456).
  if (style === 'short') return `${m}:${String(s).padStart(2, '0')}.${String(frac).padStart(3, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(frac).padStart(3, '0')}`;
}

// Shared panel helper (ui/screens.js uses this too — one definition,
// not one per file). Defaults are the translucent HUD look; pass opts
// for the opaque menu look ({ fill: '#120a20', stroke: 'rgba(255, 209,
// 102, 0.4)', radius: 14 }).
export function drawPanel(ctx, x, y, w, h, opts = {}) {
  ctx.fillStyle = opts.fill || 'rgba(12, 8, 24, 0.62)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, opts.radius ?? 10);
  ctx.fill();
  ctx.strokeStyle = opts.stroke || 'rgba(255, 209, 102, 0.35)';
  ctx.lineWidth = opts.strokeWidth || 1.5;
  ctx.stroke();
}

function label(ctx, text, x, y, size = 12, color = '#ffb27a', weight = 'bold') {
  ctx.font = `${weight} ${size}px sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
}

// vm: { lap, totalLaps, speedKmh, position, totalCars, raceTime, bestLap,
//   lastLap, lapFraction, track, cars, wrongWay, offTrack, countdownStep,
//   toast, mode, muted, ghostGap }
export function drawHUD(ctx, vm) {
  const W = 1280, H = 800;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // --- top-left: LAP + timer + best/last
  drawPanel(ctx, 16, 16, 250, 108);
  label(ctx, 'LAP', 30, 40, 13);
  ctx.font = 'bold 34px sans-serif';
  ctx.fillStyle = '#ffffff';
  // Free drive has no laps: show '—', never '0/0'.
  ctx.fillText(vm.totalLaps ? `${Math.min(vm.lap, vm.totalLaps)}/${vm.totalLaps}` : '—', 30, 74);
  ctx.font = 'bold 15px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(formatTime(vm.raceTime), 132, 70);
  label(ctx, `BEST  ${formatTime(vm.bestLap, 'short')}`, 30, 100, 13, '#9be7ff');
  label(ctx, `LAST  ${formatTime(vm.lastLap, 'short')}`, 150, 100, 13, '#f2ede4');

  // Lap progress bar (under the lap panel).
  drawPanel(ctx, 16, 132, 250, 26);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.roundRect(24, 140, 234, 10, 5);
  ctx.fill();
  ctx.fillStyle = '#ff7a1a';
  ctx.beginPath();
  ctx.roundRect(24, 140, Math.max(6, 234 * vm.lapFraction), 10, 5);
  ctx.fill();
  // Gate ticks on the bar.
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (let g = 1; g < 8; g++) ctx.fillRect(24 + (234 * g) / 8 - 1, 140, 2, 10);

  // --- top-right: minimap + position
  drawMinimap(ctx, vm, W - 216, 16, 200, 132);
  drawPanel(ctx, W - 216, 156, 200, 56);
  label(ctx, 'POSITION', W - 202, 178, 12);
  ctx.font = 'bold 30px sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`${vm.position}`, W - 202, 204);
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#ffb27a';
  ctx.fillText(`/ ${vm.totalCars}`, W - 168, 204);
  label(ctx, vm.mode === 'timeattack' ? 'TIME ATTACK' : vm.mode === 'championship' ? 'CHAMPIONSHIP' : vm.mode === 'freedrive' ? 'FREE DRIVE' : 'SINGLE RACE', W - 96, 200, 11, '#9be7ff');

  // --- bottom-right: big speed
  drawPanel(ctx, W - 216, H - 108, 200, 92);
  ctx.font = 'bold 52px sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  ctx.fillText(String(Math.round(vm.speedKmh)), W - 66, H - 40);
  label(ctx, 'km/h', W - 58, H - 40, 15, '#ffb27a');
  // Speed bar.
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.roundRect(W - 200, H - 30, 168, 8, 4);
  ctx.fill();
  ctx.fillStyle = vm.speedKmh > 220 ? '#ff5d5d' : '#ffd166';
  ctx.beginPath();
  ctx.roundRect(W - 200, H - 30, Math.max(4, 168 * Math.min(1, vm.speedKmh / 280)), 8, 4);
  ctx.fill();
  ctx.textAlign = 'left';

  // --- bottom-left: track name + ghost gap / mute
  label(ctx, vm.trackName || '', 20, H - 56, 15, '#f2ede4');
  label(ctx, (vm.ghostGap !== null && vm.ghostGap !== undefined)
    ? `GHOST ${vm.ghostGap >= 0 ? '+' : ''}${(vm.ghostGap / 1000).toFixed(2)}s`
    : 'R to respawn   •   P pause   •   M mute', 20, H - 32, 12, '#c9b8d9');
  if (vm.muted) label(ctx, 'MUTED', 20, H - 78, 12, '#ff8a8a');

  // --- wrong-way banner
  if (vm.wrongWay) {
    ctx.fillStyle = 'rgba(180, 20, 30, 0.85)';
    ctx.beginPath();
    ctx.roundRect(W / 2 - 190, 120, 380, 56, 10);
    ctx.fill();
    ctx.font = 'bold 30px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText('⚠  WRONG WAY  ⚠', W / 2, 158);
    ctx.textAlign = 'left';
  }

  // --- eliminated banner (elimination mode)
  if (vm.eliminated) {
    ctx.fillStyle = 'rgba(60, 20, 30, 0.88)';
    ctx.beginPath();
    ctx.roundRect(W / 2 - 190, 120, 380, 56, 10);
    ctx.fill();
    ctx.font = 'bold 30px sans-serif';
    ctx.fillStyle = '#ffb3b3';
    ctx.textAlign = 'center';
    ctx.fillText('ELIMINATED', W / 2, 158);
    ctx.textAlign = 'left';
  }

  // --- off-track cue: a pill under the toast zone, well clear of the
  // player car at screen centre (the dust ring alone was too faint).
  if (vm.offTrack) {
    ctx.font = 'bold 16px sans-serif';
    const w = 190;
    ctx.fillStyle = 'rgba(120, 70, 10, 0.85)';
    ctx.beginPath();
    ctx.roundRect(W / 2 - w / 2, 336, w, 36, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 190, 110, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffe9a8';
    ctx.textAlign = 'center';
    ctx.fillText('OFF TRACK', W / 2, 359);
    ctx.textAlign = 'left';
  }

  // --- checkpoint toast: top-centre, below the briefing panel (which
  // ends at y≈244), never over the player car at screen centre.
  if (vm.toast) {
    ctx.font = 'bold 34px sans-serif';
    const w = ctx.measureText(vm.toast).width + 48;
    ctx.fillStyle = 'rgba(12, 8, 24, 0.72)';
    ctx.beginPath();
    ctx.roundRect(W / 2 - w / 2, 256, w, 56, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.textAlign = 'center';
    ctx.fillText(vm.toast, W / 2, 294);
    ctx.textAlign = 'left';
  }

  ctx.restore();
}

export function drawCountdown(ctx, step) {
  const W = 1280, H = 800;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const text = step > 0 ? String(step) : 'GO!';
  const big = step > 0;
  ctx.font = `bold ${big ? 150 : 130}px sans-serif`;
  ctx.shadowColor = step > 0 ? '#ff7a1a' : '#7dff8a';
  ctx.shadowBlur = 42;
  ctx.fillStyle = step > 0 ? '#ffffff' : '#b6ffb0';
  // Numerals sit high (centre y 290): the old centre-screen position
  // put the giant 3/2/1 over the player car and clipped a name tag.
  // (The old "GET READY" sub-line is gone: below the numeral it sat on
  // the car, above it it collided with the briefing panel.)
  ctx.fillText(text, W / 2, 290);
  ctx.restore();
}

export function drawMinimap(ctx, vm, x, y, w, h) {
  drawPanel(ctx, x, y, w, h);
  const track = vm.track;
  if (!track || !track.points) return;
  const pts = track.points;
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of pts) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const pad = 12;
  const sx = (w - pad * 2) / Math.max(1, maxX - minX);
  const sy = (h - pad * 2) / Math.max(1, maxY - minY);
  const s = Math.min(sx, sy);
  const ox = x + pad + ((w - pad * 2) - (maxX - minX) * s) / 2;
  const oy = y + pad + ((h - pad * 2) - (maxY - minY) * s) / 2;
  const px = (p) => ox + (p.x - minX) * s;
  const py = (p) => oy + (p.y - minY) * s;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(px(pts[0]), py(pts[0]));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(px(pts[i]), py(pts[i]));
  ctx.closePath();
  ctx.strokeStyle = 'rgba(242, 237, 228, 0.75)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 122, 26, 0.9)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Start line tick.
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.arc(px(pts[0]), py(pts[0]), 3.5, 0, Math.PI * 2);
  ctx.fill();
  // Car dots: player gold, others white.
  for (const car of vm.cars || []) {
    ctx.beginPath();
    ctx.arc(px(car), py(car), car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = car.isPlayer ? '#ffd166' : (car.color || '#ffffff');
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}
