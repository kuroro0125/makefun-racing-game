// ui/screens.js — DUSKLINE GRAND PRIX
// Title (live demo race behind), car/track select, pause menu,
// results/podium screen, garage (car stats + upgrade shop), records.
// Each draw function takes (ctx, s) where s is the view state main.js
// builds. Written fresh.

import { Menu, drawButton, drawMenuList } from './menu.js';
import { formatTime, drawPanel } from '../render/hud.js';
import { drawCar } from '../render/cars.js';

const W = 1280, H = 800;

function dim(ctx, alpha = 0.45) {
  ctx.save();
  ctx.fillStyle = `rgba(10, 6, 20, ${alpha})`;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function titleText(ctx, text, y, size = 84) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${size}px sans-serif`;
  const grad = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2);
  grad.addColorStop(0, '#ffe9a8');
  grad.addColorStop(0.5, '#ff9a3d');
  grad.addColorStop(1, '#ef476f');
  ctx.shadowColor = 'rgba(255, 122, 26, 0.7)';
  ctx.shadowBlur = 30;
  ctx.fillStyle = grad;
  ctx.fillText(text, W / 2, y);
  ctx.restore();
}

function statBar(ctx, x, y, w, label, frac, color = '#ff7a1a') {
  ctx.save();
  ctx.font = 'bold 13px sans-serif';
  ctx.fillStyle = '#ffb27a';
  ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 6);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, 10, 5);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(4, w * Math.min(1, Math.max(0, frac))), 10, 5);
  ctx.fill();
  ctx.restore();
}

function footer(ctx, text) {
  // Bottom padding: the footer never sits on the screen's bottom edge.
  ctx.save();
  ctx.font = '13px sans-serif';
  ctx.fillStyle = 'rgba(242, 237, 228, 0.6)';
  ctx.textAlign = 'center';
  ctx.fillText(text, W / 2, H - 26);
  ctx.restore();
}

export function drawBriefing(ctx, b) {
  // Pre-race championship briefing, shown during the countdown.
  // The track intro (data/names.js TRACK_INTROS) lives here now, so
  // the flavour text is actually read instead of sitting dead in data.
  ctx.save();
  ctx.fillStyle = '#120a20';
  ctx.beginPath();
  ctx.roundRect(W / 2 - 300, 96, 600, 148, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(b.name, W / 2, 128);
  ctx.font = '15px sans-serif';
  ctx.fillStyle = '#f2ede4';
  const fmt = b.format === 'timeattack' ? 'Time Attack' : b.format === 'elimination' ? 'Elimination' : b.format === 'grandprix' ? 'Grand Prix' : 'Sprint';
  ctx.fillText(`Event ${b.idx + 1} of ${b.total}  •  ${b.track}  •  ${b.laps} laps  •  ${fmt}`, W / 2, 158);
  ctx.fillStyle = '#c9b8d9';
  if (b.intro) {
    ctx.font = '14px sans-serif';
    wrapText(ctx, b.intro, W / 2, 184, 560, 19);
  } else {
    ctx.fillText('Finish the event to score championship points', W / 2, 184);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- title
export function drawTitle(ctx, s) {
  // The live demo race is already drawn underneath; darken the left side
  // for legibility and keep the road visible on the right.
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, 'rgba(10, 6, 20, 0.82)');
  grad.addColorStop(0.55, 'rgba(10, 6, 20, 0.45)');
  grad.addColorStop(1, 'rgba(10, 6, 20, 0.05)');
  ctx.save();
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  titleText(ctx, 'DUSKLINE', 128, 92);
  titleText(ctx, 'GRAND PRIX', 216, 54);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('—  chase the sunset, own the dusk  —', W / 2, 268);
  ctx.restore();

  drawMenuList(ctx, s.menu, 300, 320, 360, 54, 12);
  drawPanel(ctx, 700, 320, 500, 296, { fill: '#120a20', stroke: 'rgba(255, 209, 102, 0.4)', radius: 14 });
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('TONIGHT ON THE DUSKLINE', 726, 352);
  ctx.font = '15px sans-serif';
  ctx.fillStyle = '#f2ede4';
  const lines = [
    `${s.tracks.length} circuits under one sunset`,
    `${s.cars.length} cars, each with its own temper`,
    'Championship · Single Race · Time Attack · Free Drive',
    'Tune in the garage, chase ghosts, earn credits',
    '',
    `Credits: ${s.records.credits}   •   Races won: ${s.records.racesWon}/${s.records.racesRun}`,
    s.records.fastestLapEver ? `Fastest lap ever: ${formatTime(s.records.fastestLapEver, 'short')}` : 'No laps on the board yet — go set one.',
  ];
  lines.forEach((l, i) => ctx.fillText(l, 726, 384 + i * 26));
  ctx.restore();
  footer(ctx, 'Arrows / WASD to drive  •  Space to drift  •  R respawn  •  P pause  •  M mute  •  Enter to select');
}

// ---------------------------------------------------------------- select
export function drawSelect(ctx, s) {
  dim(ctx, 0.74);
  titleText(ctx, s.mode === 'championship' ? 'CHAMPIONSHIP' : s.mode === 'timeattack' ? 'TIME ATTACK' : s.mode === 'freedrive' ? 'FREE DRIVE' : 'SINGLE RACE', 84, 52);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '15px sans-serif';
  ctx.fillStyle = '#c9b8d9';
  ctx.fillText('← → to change track and car, Enter to race, Esc for title', W / 2, 122);
  ctx.restore();

  // Track cards (clickable: rects registered on the menu for mouse).
  const tracks = s.tracks;
  tracks.forEach((t, i) => {
    const x = 90 + i * 380, y = 160, w = 350, h = 210;
    const sel = i === s.trackIdx;
    s.menu.rects.set(`track:${i}`, { x, y, w, h });
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 12);
    ctx.fillStyle = sel ? '#ff7a1a' : '#140d24';
    ctx.fill();
    ctx.strokeStyle = sel ? '#ffd166' : 'rgba(255, 209, 102, 0.3)';
    ctx.lineWidth = sel ? 3 : 1.5;
    ctx.stroke();
    ctx.fillStyle = sel ? '#1c1026' : '#f2ede4';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(t.name, x + 20, y + 42);
    ctx.font = '15px sans-serif';
    ctx.fillStyle = sel ? 'rgba(28,16,38,0.8)' : '#c9b8d9';
    const par = t.parLapSeconds ? `par ${formatTime(t.parLapSeconds * 1000, 'short')}` : `${t.laps || 3} laps`;
    const diff = t.difficulty ? `  •  difficulty ${'★'.repeat(t.difficulty)}` : '';
    ctx.fillText(`${par}${diff}`, x + 20, y + 72);
    // Tagline wrapped to the 350px card (was a single clipped line:
    // "unforgiv…", "trust the li…").
    wrapText(ctx, t.tagline || '', x + 20, y + 98, w - 40, 18);
    // Mini track outline.
    drawTrackThumb(ctx, t, x + 20, y + 132, w - 40, 62);
    ctx.restore();
  });

  // Car cards (clickable: rects registered on the menu for mouse).
  const cars = s.cars;
  cars.forEach((c, i) => {
    const x = 90 + i * 195, y = 410, w = 178, h = 200;
    const sel = i === s.carIdx;
    const owned = s.records.unlockedCars.includes(c.id);
    const price = s.priceOf ? s.priceOf(c) : (c.price || 0);
    s.menu.rects.set(`car:${i}`, { x, y, w, h });
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 12);
    ctx.fillStyle = sel ? '#ff7a1a' : '#140d24';
    ctx.fill();
    ctx.strokeStyle = sel ? '#ffd166' : 'rgba(255, 209, 102, 0.3)';
    ctx.lineWidth = sel ? 3 : 1.5;
    ctx.stroke();
    // Car preview, top-down, pointing up — large showcase (2.5x).
    const cam = { x: (W / 2 - (x + w / 2)) / 2.5, y: (H / 2 - (y + 78)) / 2.5, zoom: 2.5 };
    drawCar(ctx, { x: 0, y: 0, angle: -Math.PI / 2, color: c.color, accent: c.accent, shape: c.shape, name: c.name, isPlayer: true, brake: false, drift: false }, cam, { hideMarker: true, showNames: false });
    ctx.fillStyle = sel ? '#1c1026' : '#f2ede4';
    ctx.font = 'bold 17px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(c.name, x + w / 2, y + 148);
    ctx.font = '12px sans-serif';
    ctx.fillStyle = sel ? 'rgba(28,16,38,0.75)' : '#c9b8d9';
    const sub = owned ? `${c.topSpeed} km/h top speed` : `LOCKED — ${price} credits`;
    ctx.fillText(sub, x + w / 2, y + 170);
    ctx.restore();
  });
  if (s.selectMsg) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillStyle = '#ff8a8a';
    ctx.fillText(s.selectMsg, W / 2, 632);
    ctx.restore();
  }
  drawMenuList(ctx, s.menu, W / 2, 648, 360, 50, 12);
  footer(ctx, 'Unlock cars in the garage with credits earned from racing.');
}

// Small track outline thumbnail from waypoints ([x, y] or {x, y}).
function drawTrackThumb(ctx, track, x, y, w, h) {
  const pts = track.waypoints.map((p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : p));
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of pts) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const s = Math.min((w - 8) / (maxX - minX), (h - 8) / (maxY - minY));
  const ox = x + (w - (maxX - minX) * s) / 2;
  const oy = y + (h - (maxY - minY) * s) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ox + (pts[0].x - minX) * s, oy + (pts[0].y - minY) * s);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(ox + (pts[i].x - minX) * s, oy + (pts[i].y - minY) * s);
  ctx.closePath();
  ctx.strokeStyle = '#ffe9a8';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- garage
export function drawGarage(ctx, s) {
  dim(ctx, 0.78);
  titleText(ctx, 'GARAGE', 84, 56);
  const car = s.cars[s.carIdx];
  const owned = s.records.unlockedCars.includes(car.id);
  const price = s.priceOf ? s.priceOf(car) : (car.price || 0);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`Credits: ${s.records.credits}`, W / 2, 128);
  ctx.restore();

  // Car showcase panel.
  drawPanel(ctx, 80, 160, 560, 470, { fill: '#120a20', stroke: 'rgba(255, 209, 102, 0.4)', radius: 14 });
  const cam = { x: (W / 2 - 360) / 3.0, y: (H / 2 - 290) / 3.0, zoom: 3.0 };
  drawCar(ctx, { x: 0, y: 0, angle: -Math.PI / 2, color: car.color, accent: car.accent, shape: car.shape, name: car.name, isPlayer: true, brake: false, drift: false }, cam, { hideMarker: true, showNames: false });
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(car.name, 360, 400);
  ctx.font = '14px sans-serif';
  ctx.fillStyle = '#c9b8d9';
  wrapCentered(ctx, car.blurb || car.desc || '', 360, 424, 500, 19);
  ctx.restore();
  // Stats (ratings are 0..1; top speed in km/h) — 34 px spacing so
  // labels never crowd the bars.
  const st = s.carStats;
  statBar(ctx, 120, 470, 440, 'TOP SPEED', (st.topSpeed || 200) / 280, '#ff7a1a');
  statBar(ctx, 120, 504, 440, 'ACCELERATION', st.accel ?? 0.5, '#ffd166');
  statBar(ctx, 120, 538, 440, 'GRIP', st.grip ?? 0.5, '#4cc9f0');
  statBar(ctx, 120, 572, 440, 'DRIFT', st.drift ?? 0.5, '#80ed99');
  // Price sits BELOW the stat bars, so it can never overlap TOP SPEED.
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillStyle = owned ? '#80ed99' : '#ffb27a';
  ctx.fillText(owned ? 'OWNED' : `PRICE ${price} CREDITS`, 360, 612);
  ctx.restore();

  // Upgrade shop: lines with levels.
  drawPanel(ctx, 680, 160, 520, 470, { fill: '#120a20', stroke: 'rgba(255, 209, 102, 0.4)', radius: 14 });
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = 'bold 19px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('UPGRADE SHOP', 708, 196);
  ctx.restore();
  let y = 214;
  const ownedLevel = (lineId) => {
    let best = 0;
    for (const u of s.records.upgrades || []) {
      const [line, lvl] = String(u).split(':');
      if (line === lineId) best = Math.max(best, parseInt(lvl, 10) || 0);
    }
    return best;
  };
  s.upgrades.forEach((line, li) => {
    const levels = line.levels || [];
    const ownedLv = ownedLevel(line.id);
    const next = levels[ownedLv];
    const sel = li === (s.upgradeIdx || 0);
    const maxed = ownedLv >= levels.length;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(708, y, 464, 76, 8);
    ctx.fillStyle = sel ? 'rgba(255, 122, 26, 0.22)' : 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = sel ? '#ffd166' : 'rgba(255, 209, 102, 0.2)';
    ctx.lineWidth = sel ? 2 : 1;
    ctx.stroke();
    ctx.font = 'bold 16px sans-serif';
    ctx.fillStyle = '#f2ede4';
    ctx.textAlign = 'left';
    ctx.fillText(line.name, 722, y + 22);
    // Level pips.
    ctx.font = '15px sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText('●'.repeat(ownedLv) + '○'.repeat(Math.max(0, levels.length - ownedLv)), 722, y + 46);
    ctx.font = '13px sans-serif';
    ctx.fillStyle = '#c9b8d9';
    const bonus = next
      ? `Lv.${ownedLv + 1}: +${next.topSpeedBonus || 0} km/h, +${((next.accelBonus || 0) * 100).toFixed(0)}% accel, +${((next.gripBonus || 0) * 100).toFixed(0)}% grip`
      : 'Maxed out.';
    ctx.fillText(bonus, 722, y + 64);
    ctx.textAlign = 'right';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillStyle = maxed ? '#80ed99' : (s.records.credits >= (next ? next.cost : 0) ? '#ffd166' : '#8a7ba3');
    ctx.fillText(maxed ? 'MAXED' : `${next.cost} cr`, 1160, y + 30);
    ctx.restore();
    y += 86;
  });
  ctx.save();
  ctx.font = '13px sans-serif';
  ctx.fillStyle = '#c9b8d9';
  ctx.textAlign = 'left';
  // Upgrades are global: they apply to every car you race, not just
  // the one on display.
  ctx.fillText(s.shopMsg || 'Upgrades apply to all your cars.', 708, 606);
  ctx.restore();

  // Footer hint ABOVE the button stack (the buttons used to end at
  // ~y784, colliding with the footer at 782).
  ctx.save();
  ctx.font = '13px sans-serif';
  ctx.fillStyle = 'rgba(242, 237, 228, 0.6)';
  ctx.textAlign = 'center';
  ctx.fillText('← → switch car  •  W / S or Tab pick an upgrade line  •  ↑ ↓ move menu  •  Enter buy / select  •  Esc title', W / 2, 652);
  ctx.restore();
  drawMenuList(ctx, s.menu, W / 2, 668, 360, 38, 6);
}

// ---------------------------------------------------------------- pause
export function drawPause(ctx, s) {
  dim(ctx, 0.55);
  drawPanel(ctx, W / 2 - 260, 190, 520, 400, { fill: '#120a20', stroke: 'rgba(255, 209, 102, 0.4)', radius: 14 });
  titleText(ctx, 'PAUSED', 260, 48);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '15px sans-serif';
  ctx.fillStyle = '#c9b8d9';
  ctx.fillText(`${s.trackName}  •  ${s.totalLaps ? `Lap ${s.lap}/${s.totalLaps}` : 'Free Drive'}  •  ${formatTime(s.raceTime)}`, W / 2, 300);
  ctx.restore();
  drawMenuList(ctx, s.menu, W / 2, 330, 340, 52, 12);
  footer(ctx, 'P / Esc resume  •  M mute');
}

// ---------------------------------------------------------------- results
export function drawResults(ctx, s) {
  const r = s.results;
  const a = s.analysis;
  dim(ctx, 0.6);
  titleText(ctx, r.positions[0] && r.positions[0].isPlayer ? 'VICTORY AT DUSK' : 'RACE COMPLETE', 76, 46);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#ffd166';
  const champLine = r.mode === 'championship' && s.champEventIdx !== null && s.champEventIdx !== undefined
    ? `  •  Event ${(s.champEventIdx || 0) + 1} of ${s.champTotal || 12}  •  ${s.records.totalPoints} pts` : '';
  ctx.fillText(`${r.trackName}  •  ${r.mode === 'timeattack' ? 'Time Attack' : r.mode === 'championship' ? 'Championship' : 'Single Race'}  •  +${r.credits} credits${s.newBest ? '  •  NEW BEST LAP!' : ''}${champLine}`, W / 2, 112);
  ctx.restore();

  // Podium line (data/names.js PODIUM_LINES): the result gets a voice
  // instead of the flavour text sitting dead in data.
  if (s.podiumLines && s.podiumLines.length) {
    const myPos = (r.positions.find((p) => p.isPlayer) || {}).pos || 6;
    const line = myPos <= 3
      ? s.podiumLines[myPos - 1]
      : s.podiumLines[3 + ((myPos - 4) % 3)];
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = 'italic 15px sans-serif';
    ctx.fillStyle = '#c9b8d9';
    ctx.fillText(line, 400, 134);
    ctx.restore();
  }

  // Podium: top 3, each with a real top-down car sprite + time.
  // ONE gap convention: every car shows either its finish time, or its
  // gap to the winner in seconds ("+14.3s") — "+N Lap" never appears,
  // so a 5th place on laps can never sit next to a 6th place on seconds.
  // Only eliminated cars ever read DNF.
  const winnerMs = (r.positions.find((p) => p.totalTime !== null && p.totalTime !== undefined) || {}).totalTime ?? null;
  const resultTime = (p) => {
    if (p.eliminated) return 'DNF';
    if (p.totalTime !== null && p.totalTime !== undefined) return formatTime(p.totalTime, 'short');
    if (p.projectedTime !== null && p.projectedTime !== undefined && winnerMs !== null) {
      return `+${((p.projectedTime - winnerMs) / 1000).toFixed(1)}s`;
    }
    if (p.projectedTime !== null && p.projectedTime !== undefined) return formatTime(p.projectedTime, 'short');
    // Unreachable in practice (the driver always projects a time), but
    // if it ever fires, stay in seconds: estimate from laps behind at
    // the winner's best-lap pace.
    const pace = (r.bestLap || 90000) / 1000;
    return `+${(Math.max(1, p.lapsBehind || 1) * pace).toFixed(1)}s`;
  };
  const top3 = r.positions.slice(0, 3);
  const podiumX = 120;
  const baseY = 420;
  const heights = [160, 120, 100];
  const cols = ['#ffd166', '#dfe3ee', '#e09a5f'];
  top3.forEach((p, i) => {
    const x = podiumX + i * 200;
    const h = heights[i];
    ctx.save();
    ctx.fillStyle = cols[i];
    ctx.beginPath();
    ctx.roundRect(x, baseY - h, 170, h, 8);
    ctx.fill();
    ctx.fillStyle = '#1c1026';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(p.pos), x + 85, baseY - h + 44);
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(p.name, x + 85, baseY - h + 72);
    ctx.font = '13px sans-serif';
    ctx.fillText(resultTime(p), x + 85, baseY - h + 92);
    ctx.restore();
    // Real car sprite above the podium step (not a coloured dot).
    const camP = { x: (W / 2 - (x + 85)) / 1.6, y: (H / 2 - (baseY - h - 34)) / 1.6, zoom: 1.6 };
    drawCar(ctx, { x: 0, y: 0, angle: -Math.PI / 2, color: p.color, accent: p.accent || '#ffffff', shape: p.shape || 'wedge', name: p.name, isPlayer: false, brake: false, drift: false }, camP, { hideMarker: true, showNames: false });
  });

  // Full positions table.
  drawPanel(ctx, 740, 140, 420, 280, { fill: '#120a20', stroke: 'rgba(255, 209, 102, 0.4)', radius: 14 });
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('POSITIONS', 766, 172);
  r.positions.forEach((p, i) => {
    const y = 198 + i * 34;
    ctx.font = 'bold 15px sans-serif';
    ctx.fillStyle = p.isPlayer ? '#ffd166' : '#f2ede4';
    ctx.fillText(`${p.pos}.`, 766, y);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(806, y - 5, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = p.isPlayer ? '#ffd166' : '#f2ede4';
    ctx.fillText(p.name, 822, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#c9b8d9';
    ctx.fillText(resultTime(p), 1134, y);
    ctx.textAlign = 'left';
  });
  ctx.restore();

  // Lap times + analysis.
  drawPanel(ctx, 120, 440, 600, 210, { fill: '#120a20', stroke: 'rgba(255, 209, 102, 0.4)', radius: 14 });
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('LAP TIMES', 146, 472);
  if (a && a.lapBars.length) {
    const maxW = 420;
    a.lapBars.forEach((b, i) => {
      const y = 492 + i * 30;
      ctx.font = 'bold 14px sans-serif';
      ctx.fillStyle = b.isBest ? '#80ed99' : '#f2ede4';
      ctx.fillText(`Lap ${b.lap}`, 146, y + 4);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.roundRect(210, y - 8, maxW, 14, 7);
      ctx.fill();
      ctx.fillStyle = b.isBest ? '#80ed99' : '#ff7a1a';
      ctx.beginPath();
      ctx.roundRect(210, y - 8, Math.max(6, maxW * b.frac), 14, 7);
      ctx.fill();
      ctx.fillStyle = '#f2ede4';
      ctx.fillText(formatTime(b.ms, 'short'), 210 + maxW + 10, y + 4);
    });
    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#c9b8d9';
    ctx.fillText(`Best ${formatTime(a.bestLap, 'short')}   •   Avg ${formatTime(a.avgLap, 'short')}   •   Consistency ${a.consistency !== null ? a.consistency + '/100' : '—'}`, 146, 492 + a.lapBars.length * 30 + 8);
  } else {
    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#c9b8d9';
    ctx.fillText('No completed laps this race.', 146, 500);
  }
  ctx.restore();

  drawPanel(ctx, 740, 440, 420, 210, { fill: '#120a20', stroke: 'rgba(255, 209, 102, 0.4)', radius: 14 });
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('RACE ANALYSIS', 766, 472);
  ctx.font = '14px sans-serif';
  ctx.fillStyle = '#f2ede4';
  wrapText(ctx, a ? a.summary : 'No analysis available.', 766, 496, 368, 20);
  if (a && a.cornerNotes.length) {
    const note = a.cornerNotes.find((n) => n.severity === 'slow')
      || a.cornerNotes.find((n) => n.severity === 'fast')
      || a.cornerNotes[0];
    ctx.font = 'bold 14px sans-serif';
    ctx.fillStyle = note.severity === 'good' ? '#80ed99' : '#ffb27a';
    wrapText(ctx, '▸ ' + note.text, 766, 570, 368, 20);
  }
  ctx.restore();

  // Championship adds a fourth button (Next Event): lay the menu out as
  // a 2x2 grid so every button stays below the panels and on screen.
  const nItems = s.menu.items.length;
  if (nItems > 3) {
    s.menu.items.forEach((it, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      drawButton(ctx, s.menu, it.id, W / 2 - 370 + col * 380, 660 + row * 54, 360, 42, it.label, { hint: it.hint });
    });
  } else {
    drawMenuList(ctx, s.menu, W / 2, 656, 360, 42, 8);
  }
}

function wrapText(ctx, text, x, y, maxW, lineH) {
  const words = text.split(' ');
  let line = '';
  let cy = y;
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, cy);
      line = w;
      cy += lineH;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, cy);
}

// Centred version of wrapText (garage car blurb).
function wrapCentered(ctx, text, cx, y, maxW, lineH) {
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  lines.forEach((l, i) => ctx.fillText(l, cx, y + i * lineH));
}

// ---------------------------------------------------------------- records
export function drawRecords(ctx, s) {
  dim(ctx, 0.66);
  titleText(ctx, 'RECORDS', 84, 56);
  drawPanel(ctx, 140, 150, 1000, 460, { fill: '#120a20', stroke: 'rgba(255, 209, 102, 0.4)', radius: 14 });
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('BEST LAPS — TRACK × CAR', 170, 186);
  let y = 214;
  ctx.font = '15px sans-serif';
  let any = false;
  let shown = 0;
  for (const t of s.tracks) {
    for (const c of s.cars) {
      const key = `${t.id}:${c.id}`;
      const v = s.records.bestLaps[key];
      if (v === undefined) continue;
      any = true;
      if (shown >= 5) continue;
      shown++;
      ctx.fillStyle = '#f2ede4';
      ctx.fillText(`${t.name}  —  ${c.name}`, 170, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#80ed99';
      ctx.fillText(formatTime(v, 'short'), 1110, y);
      ctx.textAlign = 'left';
      y += 26;
    }
  }
  if (!any) {
    ctx.fillStyle = '#c9b8d9';
    ctx.fillText('No best laps yet. Finish a race and your times will live here.', 170, 230);
  }
  // Championship standings: the player AND the AI rivals, on the same
  // points scale — a real table, not the player's points alone.
  const events = s.events || [];
  const nextIdx = Math.min(s.records.nextEventIdx || 0, events.length - 1);
  const nextEv = events[nextIdx];
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('CHAMPIONSHIP STANDINGS', 170, 386);
  ctx.font = '15px sans-serif';
  const rows = [{ name: 'You', pts: s.records.totalPoints || 0, isPlayer: true }];
  for (const [id, r] of Object.entries(s.records.rivalPoints || {})) {
    rows.push({ name: r.name || id, pts: r.pts || 0, isPlayer: false });
  }
  rows.sort((a, b) => b.pts - a.pts);
  let sy = 412;
  rows.forEach((row, i) => {
    ctx.fillStyle = row.isPlayer ? '#ffd166' : '#f2ede4';
    ctx.fillText(`${i + 1}.  ${row.name}`, 170, sy);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffd166';
    ctx.fillText(`${row.pts} pts`, 560, sy);
    ctx.textAlign = 'left';
    sy += 24;
  });
  // Empty state on its OWN line below the standings rows, gated on no
  // championship race having been run yet — it used to share y=412
  // with the "1. You … 0 pts" row and print straight over it.
  const champRaced = (s.records.totalPoints || 0) > 0
    || Object.keys(s.records.rivalPoints || {}).length > 0;
  if (!champRaced) {
    ctx.fillStyle = '#c9b8d9';
    ctx.fillText('No championship races yet — rivals join the table after event 1.', 170, sy + 4);
  }
  ctx.font = 'bold 15px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`Total: ${s.records.totalPoints} pts   •   Next: Event ${(nextIdx || 0) + 1} of ${events.length} — ${nextEv ? nextEv.name : '—'}`, 170, 560);
  ctx.fillText(`Credits: ${s.records.credits}   •   Races won: ${s.records.racesWon}/${s.records.racesRun}`, 170, 588);
  ctx.restore();
  drawMenuList(ctx, s.menu, W / 2, 630, 360, 48, 10);
  footer(ctx, 'Records are stored locally in your browser.');
}

export function makeTitleMenu() {
  return new Menu([
    { id: 'championship', label: 'Championship' },
    { id: 'single', label: 'Single Race' },
    { id: 'timeattack', label: 'Time Attack', hint: 'you vs. the ghost', h: 68 },
    { id: 'freedrive', label: 'Free Drive' },
    { id: 'garage', label: 'Garage' },
    { id: 'records', label: 'Records' },
  ]);
}

export function makeSelectMenu() {
  return new Menu([{ id: 'race', label: 'Start Race' }, { id: 'back', label: 'Back to Title' }]);
}

export function makeGarageMenu() {
  return new Menu([
    { id: 'buy-car', label: 'Buy / Select Car' },
    { id: 'buy-upgrade', label: 'Buy Selected Upgrade' },
    { id: 'back', label: 'Back to Title' },
  ]);
}

export function makePauseMenu() {
  return new Menu([
    { id: 'resume', label: 'Resume' },
    { id: 'restart', label: 'Restart Race' },
    { id: 'quit', label: 'Quit to Title' },
  ]);
}

export function makeResultsMenu() {
  return new Menu([
    { id: 'again', label: 'Race Again' },
    { id: 'garage', label: 'Garage' },
    { id: 'title', label: 'Back to Title' },
  ]);
}

export function makeRecordsMenu() {
  return new Menu([{ id: 'back', label: 'Back to Title' }]);
}
