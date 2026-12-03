// render/track.js — DUSKLINE GRAND PRIX
// Draws the circuit: dusk ground, asphalt ribbon with edge lines,
// red/white kerbs on corners, checkered start/finish, trackside decor.
// Camera follows the player with smooth look-ahead. Written fresh.

import { angleDiff } from '../util.js';

export function createCamera() {
  return { x: 0, y: 0, zoom: 0.62, tx: 0, ty: 0, tzoom: 0.62 };
}

export function updateCamera(cam, tx, ty, tzoom, dt) {
  cam.tx = tx; cam.ty = ty; cam.tzoom = tzoom;
  const k = 1 - Math.exp(-4.5 * dt);
  cam.x += (tx - cam.x) * k;
  cam.y += (ty - cam.y) * k;
  cam.zoom += (tzoom - cam.zoom) * (1 - Math.exp(-3 * dt));
}

// World -> screen transform for a 1280x800 canvas.
export function applyCamera(ctx, cam, W = 1280, H = 800) {
  ctx.setTransform(cam.zoom, 0, 0, cam.zoom, W / 2 - cam.x * cam.zoom, H / 2 - cam.y * cam.zoom);
}

// Headings + named corners, computed from the spline points when the
// track builder did not supply them (the engine's tracks carry only
// points/length/width). Cached on the track object.
export function ensureTrackMeta(track) {
  if (track._meta) return track._meta;
  const pts = track.points, n = pts.length;
  const headings = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    headings[i] = Math.atan2(b.y - a.y, b.x - a.x);
  }
  const corners = findCorners(pts, headings, track.cornerNames);
  track._meta = { headings, corners };
  track.headings = headings;
  track.corners = corners;
  return track._meta;
}

export function getCorners(track) {
  return ensureTrackMeta(track).corners;
}

// True when (x, y) sits on a sea ellipse (time-attack ghost / skid
// code uses this to keep marks off the water).
export function isWaterAt(track, x, y) {
  const decor = ensureDecor(track);
  for (const s of decor.sea || []) {
    const dx = (x - s.x) / (s.w / 2 + 6);
    const dy = (y - s.y) / (s.h / 2 + 6);
    if (dx * dx + dy * dy <= 1) return true;
  }
  return false;
}

// Push a decor ellipse clear of the asphalt: its centre must sit at
// least (its own radius + half the road width + margin) from every
// track sample, so decor can never overlap the road or touch the
// racing line. Nudges away from the nearest sample; returns false
// when the ellipse cannot be placed (caller drops it).
function clampDecorEllipse(track, e, radius) {
  const pts = track.points, n = pts.length;
  const need = radius + track.width / 2 + 24;
  for (let tries = 0; tries < 8; tries++) {
    let minD2 = Infinity, bi = 0;
    for (let i = 0; i < n; i += 2) {
      const dx = e.x - pts[i].x, dy = e.y - pts[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < minD2) { minD2 = d2; bi = i; }
    }
    const minD = Math.sqrt(minD2);
    if (minD >= need) return true;
    const p = pts[bi];
    const px = e.x - p.x, py = e.y - p.y;
    const pd = Math.hypot(px, py) || 1;
    const push = need - minD;
    e.x += (px / pd) * push;
    e.y += (py / pd) * push;
  }
  return false;
}

// Corners: local maxima of heading change over a window, merged so no two
// sit closer than ~1/10 of the lap. Named from the track's own corner
// names in data (each track has its own set), falling back to generic
// names when a track carries none.
function findCorners(points, headings, cornerNames) {
  const n = points.length;
  const win = Math.max(6, Math.floor(n / 60));
  const turn = [];
  for (let i = 0; i < n; i++) {
    turn.push(angleDiff(headings[(i + win) % n], headings[(i - win + n) % n]));
  }
  const peaks = [];
  for (let i = 0; i < n; i++) {
    const t = Math.abs(turn[i]);
    if (t < 0.45) continue;
    let isPeak = true;
    for (let k = -win; k <= win; k++) {
      if (k === 0) continue;
      if (Math.abs(turn[(i + k + n) % n]) > t) { isPeak = false; break; }
    }
    if (isPeak) peaks.push({ idx: i, turn: turn[i], sharp: t });
  }
  peaks.sort((a, b) => b.sharp - a.sharp);
  const kept = [];
  for (const p of peaks) {
    if (kept.some((q) => {
      let d = Math.abs(p.idx - q.idx);
      d = Math.min(d, n - d);
      return d < n / 10;
    })) continue;
    kept.push(p);
    if (kept.length >= 5) break;
  }
  kept.sort((a, b) => a.idx - b.idx);
  const names = (Array.isArray(cornerNames) && cornerNames.length)
    ? cornerNames
    : ['Hairpin', 'Devil\'s Elbow', 'Sunset Sweeper', 'S-Curves', 'Crescent Bend'];
  return kept.map((p, i) => ({
    name: names[i % names.length],
    idx: p.idx,
    sharp: p.sharp,
    dir: p.turn > 0 ? 'left' : 'right',
  }));
}

// Deterministic decor per track: trees, stands, barriers, floodlights.
// Generated once and cached on the track object.
export function ensureDecor(track) {
  if (track._decor) return track._decor;
  let seed = track.seed || 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const pts = track.points, n = pts.length;
  const decor = { trees: [], stands: [], lights: [], rocks: [], bushes: [], sea: [], cliffs: [], containers: [], cranes: [], snow: [] };
  // Bounds of the circuit, for the ground gradient.
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of pts) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  decor.bounds = { minX: minX - 500, maxX: maxX + 500, minY: minY - 500, maxY: maxY + 500 };
  for (let i = 0; i < n; i += 2) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    const nx = -(q.y - p.y), ny = q.x - p.x;
    const nl = Math.hypot(nx, ny) || 1;
    const ux = nx / nl, uy = ny / nl;
    const r = rnd();
    if (r < 0.30) {
      // Trees crowd the roadside so the trackside reads at race zoom.
      const side = rnd() < 0.5 ? -1 : 1;
      const d = track.width / 2 + 36 + rnd() * 200;
      decor.trees.push({ x: p.x + ux * side * d, y: p.y + uy * side * d, s: 0.7 + rnd() * 0.9, hue: rnd() });
    } else if (r < 0.36) {
      const side = rnd() < 0.5 ? -1 : 1;
      const d = track.width / 2 + 50 + rnd() * 140;
      decor.bushes.push({ x: p.x + ux * side * d, y: p.y + uy * side * d, s: 0.6 + rnd() * 0.8 });
    } else if (r < 0.385) {
      const side = rnd() < 0.5 ? -1 : 1;
      const d = track.width / 2 + 130 + rnd() * 200;
      decor.rocks.push({ x: p.x + ux * side * d, y: p.y + uy * side * d, s: 0.5 + rnd() * 0.7 });
    }
  }
  // Per-track decor identity, driven by the track's decor key.
  const kind = track.decor || 'coast';
  if (kind === 'coast') {
    // Sea along the top edge of the world + cliff rock on the roadside.
    // Every ellipse is clamped clear of the asphalt (see
    // clampDecorEllipse): sea never overlaps the road or touches the
    // racing line, so no car ever drives on water.
    for (let k = 0; k < 9; k++) {
      const e = { x: minX + (k + 0.5) * ((maxX - minX) / 9), y: minY + 90 + rnd() * 120, w: 220 + rnd() * 160, h: 60 + rnd() * 50 };
      if (clampDecorEllipse(track, e, Math.max(e.w, e.h) / 2)) decor.sea.push(e);
    }
    for (let k = 0; k < 10; k++) {
      const i = Math.floor(rnd() * n);
      const p = pts[i], q = pts[(i + 1) % n];
      const nx = -(q.y - p.y), ny = q.x - p.x;
      const nl = Math.hypot(nx, ny) || 1;
      const side = rnd() < 0.5 ? -1 : 1;
      const d = track.width / 2 + 24 + rnd() * 60;
      decor.cliffs.push({ x: p.x + (nx / nl) * side * d, y: p.y + (ny / nl) * side * d, s: 0.8 + rnd() * 0.9 });
    }
  } else if (kind === 'harbor') {
    // Stacked shipping containers + dock cranes near the road.
    const cols = ['#e8632c', '#2cb3e8', '#ffd166', '#7be0a3', '#ef476f'];
    for (let k = 0; k < 16; k++) {
      const i = Math.floor(rnd() * n);
      const p = pts[i], q = pts[(i + 1) % n];
      const nx = -(q.y - p.y), ny = q.x - p.x;
      const nl = Math.hypot(nx, ny) || 1;
      const side = rnd() < 0.5 ? -1 : 1;
      const d = track.width / 2 + 70 + rnd() * 180;
      decor.containers.push({
        x: p.x + (nx / nl) * side * d, y: p.y + (ny / nl) * side * d,
        angle: Math.atan2(q.y - p.y, q.x - p.x) + (rnd() - 0.5) * 0.4,
        color: cols[k % cols.length],
      });
    }
    for (let k = 0; k < 4; k++) {
      const i = Math.floor(((k * 0.27 + 0.05) % 1) * n);
      const p = pts[i], q = pts[(i + 1) % n];
      const nx = -(q.y - p.y), ny = q.x - p.x;
      const nl = Math.hypot(nx, ny) || 1;
      decor.cranes.push({ x: p.x + (nx / nl) * (track.width / 2 + 150), y: p.y + (ny / nl) * (track.width / 2 + 150) });
    }
  } else if (kind === 'summit') {
    // Snow patches + dense grey rock on the mountain. Snow is clamped
    // clear of the asphalt like the sea, for the same reason.
    for (let k = 0; k < 14; k++) {
      const i = Math.floor(rnd() * n);
      const p = pts[i], q = pts[(i + 1) % n];
      const nx = -(q.y - p.y), ny = q.x - p.x;
      const nl = Math.hypot(nx, ny) || 1;
      const side = rnd() < 0.5 ? -1 : 1;
      const d = track.width / 2 + 80 + rnd() * 320;
      const s = 0.7 + rnd() * 1.1;
      const e = { x: p.x + (nx / nl) * side * d, y: p.y + (ny / nl) * side * d, s };
      if (clampDecorEllipse(track, e, 46 * s)) decor.snow.push(e);
    }
    for (let k = 0; k < 12; k++) {
      const i = Math.floor(rnd() * n);
      const p = pts[i], q = pts[(i + 1) % n];
      const nx = -(q.y - p.y), ny = q.x - p.x;
      const nl = Math.hypot(nx, ny) || 1;
      const side = rnd() < 0.5 ? -1 : 1;
      const d = track.width / 2 + 40 + rnd() * 120;
      decor.rocks.push({ x: p.x + (nx / nl) * side * d, y: p.y + (ny / nl) * side * d, s: 0.9 + rnd() * 0.9 });
    }
  }
  // Grandstands: a few clusters near the start/finish straight.
  for (let k = 0; k < 3; k++) {
    const i = Math.floor(((k * 0.5 + 0.08) % 1) * n);
    const p = pts[i], q = pts[(i + 8) % n];
    const nx = -(q.y - p.y), ny = q.x - p.x;
    const nl = Math.hypot(nx, ny) || 1;
    decor.stands.push({
      x: p.x + (nx / nl) * (track.width / 2 + 170),
      y: p.y + (ny / nl) * (track.width / 2 + 170),
      angle: Math.atan2(q.y - p.y, q.x - p.x),
      w: 150 + rnd() * 60,
    });
  }
  // Floodlights ringing the circuit.
  for (let i = 0; i < n; i += Math.floor(n / 14)) {
    const p = pts[i], q = pts[(i + 1) % n];
    const nx = -(q.y - p.y), ny = q.x - p.x;
    const nl = Math.hypot(nx, ny) || 1;
    decor.lights.push({ x: p.x + (nx / nl) * (track.width / 2 + 70), y: p.y + (ny / nl) * (track.width / 2 + 70) });
  }
  track._decor = decor;
  return decor;
}

function themeOf(track) {
  // Real track defs carry a theme OBJECT {asphalt, grass, kerbA, kerbB,
  // sand, sky, accent}; anything else falls back to the dusk default.
  const t = track.theme;
  if (t && typeof t === 'object') {
    return {
      groundA: shade(t.grass || '#4a3b2e', 22), groundB: shade(t.grass || '#4a3b2e', 8),
      groundC: shade(t.grass || '#4a3b2e', -6), sand: t.sand || '#c98f4e',
      sea: '#2c4a6e', tree: t.tree || '#2f6b4f', treeDark: t.treeDark || '#245741',
      asphalt: t.asphalt || '#3a3340', kerbA: t.kerbA || '#e8632c',
      kerbB: t.kerbB || '#f5efe0', sky: t.sky || '#ff9a52', accent: t.accent || '#ffb347',
    };
  }
  return {
    groundA: '#3a2350', groundB: '#57294e', groundC: '#7a3b4f',
    sand: '#c98a5a', sea: '#2c4a6e', tree: '#2f6b4f', treeDark: '#245741',
    asphalt: '#33313d', kerbA: '#e63946', kerbB: '#f2ede4', sky: '#ff9a52', accent: '#ffd166',
  };
}

// Darken/lighten a #rrggbb colour by an amount (-255..255).
function shade(hex, amt) {
  const n = parseInt(String(hex).slice(1), 16);
  if (!Number.isFinite(n)) return hex;
  const r = Math.min(255, Math.max(0, (n >> 16) + amt));
  const g = Math.min(255, Math.max(0, ((n >> 8) & 0xff) + amt));
  const b = Math.min(255, Math.max(0, (n & 0xff) + amt));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function pathThrough(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

export function drawTrack(ctx, track, cam, opts = {}) {
  const theme = themeOf(track);
  ensureTrackMeta(track);
  const decor = ensureDecor(track);
  const b = decor.bounds;
  const W = 1280, H = 800;

  // --- dusk sky-ground: vertical gradient in screen space, painted in world
  // space over the visible region so it never tiles.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#2b1b4d');
  sky.addColorStop(0.42, '#7a2d5e');
  sky.addColorStop(0.62, theme.sky);
  sky.addColorStop(0.78, theme.accent);
  sky.addColorStop(1, '#3a2350');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  // Sun glow low on the horizon.
  const sunX = W * 0.72, sunY = H * 0.60;
  const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 340);
  glow.addColorStop(0, 'rgba(255, 214, 120, 0.85)');
  glow.addColorStop(0.35, 'rgba(255, 150, 80, 0.35)');
  glow.addColorStop(1, 'rgba(255, 150, 80, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.beginPath();
  ctx.arc(sunX, sunY, 46, 0, Math.PI * 2);
  ctx.fillStyle = '#ffe9a8';
  ctx.fill();
  ctx.restore();

  applyCamera(ctx, cam, W, H);

  // --- ground (grass/sand apron) over the whole world bounds
  if (Number.isFinite(b.minX) && Number.isFinite(b.maxX) && b.maxX > b.minX) {
    const g = ctx.createLinearGradient(b.minX, b.minY, b.maxX, b.maxY);
    g.addColorStop(0, theme.groundA);
    g.addColorStop(0.5, theme.groundB);
    g.addColorStop(1, theme.groundC);
    ctx.fillStyle = g;
    ctx.fillRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
  }

  // Warm dusk glow over the ground (the sun sits low to the east).
  const duskGlow = ctx.createRadialGradient(b.maxX - 300, b.minY + 300, 50, b.maxX - 300, b.minY + 300, 1400);
  duskGlow.addColorStop(0, 'rgba(255, 150, 80, 0.14)');
  duskGlow.addColorStop(1, 'rgba(255, 150, 80, 0)');
  ctx.fillStyle = duskGlow;
  ctx.fillRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);

  // --- sea + snow BEFORE the ribbon: water and snow sit under the
  // asphalt, never on top of it, so the road is never occluded and no
  // blue ever covers the racing line. (They are also clamped clear of
  // the track in ensureDecor; this is the belt to those braces.)
  for (const s of decor.sea || []) {
    ctx.fillStyle = theme.sea;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, s.w / 2, s.h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wave texture: one soft sunset glint arc. (The old straight glint
    // bars and dark swell line read as lane markings on the road, so
    // they are gone.)
    ctx.strokeStyle = 'rgba(255, 220, 160, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(s.x - s.w / 3, s.y - 6);
    ctx.quadraticCurveTo(s.x, s.y - 14, s.x + s.w / 3, s.y - 6);
    ctx.stroke();
  }
  for (const s of decor.snow || []) {
    ctx.fillStyle = 'rgba(240, 244, 255, 0.85)';
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, 46 * s.s, 26 * s.s, 0, 0, Math.PI * 2);
    ctx.fill();
    // Snow texture: soft shadow rim + sparkle dots.
    ctx.strokeStyle = 'rgba(180, 200, 230, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y + 4 * s.s, 40 * s.s, 20 * s.s, 0, 0.2, Math.PI - 0.2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(s.x - 14 * s.s, s.y - 6 * s.s, 2.5, 0, Math.PI * 2);
    ctx.arc(s.x + 10 * s.s, s.y + 2 * s.s, 2, 0, Math.PI * 2);
    ctx.arc(s.x + 18 * s.s, s.y - 10 * s.s, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // --- track ribbon: sand shoulder, then asphalt
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  pathThrough(ctx, track.points);
  ctx.strokeStyle = theme.sand;
  ctx.lineWidth = track.width + 26;
  ctx.stroke();
  pathThrough(ctx, track.points);
  ctx.strokeStyle = theme.asphalt;
  ctx.lineWidth = track.width;
  ctx.stroke();
  // Asphalt texture: subtle centre dashes + darker inner band.
  pathThrough(ctx, track.points);
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = track.width * 0.55;
  ctx.stroke();
  pathThrough(ctx, track.points);
  ctx.setLineDash([26, 34]);
  ctx.strokeStyle = 'rgba(255, 214, 130, 0.35)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.setLineDash([]);

  // Edge lines: white outer, yellow inner.
  pathThrough(ctx, track.points);
  ctx.strokeStyle = '#f2ede4';
  ctx.lineWidth = 4;
  ctx.stroke();
  // Kerbs on corners: red/white blocks along the outer edge.
  for (const c of track.corners) {
    drawKerb(ctx, track, c.idx, 20, theme);
  }

  // Start/finish: checkered line across the track at sample 0.
  drawStartLine(ctx, track);

  // --- trackside decor (sea + snow were drawn under the ribbon above)
  for (const s of decor.stands) drawStand(ctx, s);
  for (const c of decor.containers || []) drawContainer(ctx, c);
  for (const c of decor.cranes || []) drawCrane(ctx, c);
  for (const c of decor.cliffs || []) {
    ctx.fillStyle = '#5a4a58';
    ctx.beginPath();
    ctx.moveTo(c.x - 26 * c.s, c.y + 14 * c.s);
    ctx.lineTo(c.x - 6 * c.s, c.y - 22 * c.s);
    ctx.lineTo(c.x + 18 * c.s, c.y - 8 * c.s);
    ctx.lineTo(c.x + 26 * c.s, c.y + 14 * c.s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 233, 168, 0.25)';
    ctx.beginPath();
    ctx.moveTo(c.x - 6 * c.s, c.y - 22 * c.s);
    ctx.lineTo(c.x + 18 * c.s, c.y - 8 * c.s);
    ctx.lineTo(c.x + 6 * c.s, c.y + 2 * c.s);
    ctx.closePath();
    ctx.fill();
  }
  for (const t of decor.trees) drawTree(ctx, t, theme);
  for (const bush of decor.bushes) {
    ctx.beginPath();
    ctx.arc(bush.x, bush.y, 16 * bush.s, 0, Math.PI * 2);
    ctx.fillStyle = theme.treeDark;
    ctx.fill();
  }
  for (const r of decor.rocks) {
    ctx.beginPath();
    ctx.arc(r.x, r.y, 12 * r.s, 0, Math.PI * 2);
    ctx.fillStyle = '#6b5a6e';
    ctx.fill();
  }
  for (const l of decor.lights) drawFloodlight(ctx, l);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function drawKerb(ctx, track, centerIdx, span, theme) {
  const pts = track.points, n = pts.length;
  const w = track.width;
  // Kerbs as solid blocks: a short thick segment along the outer edge,
  // alternating red/white, oriented to the track direction — not dots.
  for (let k = -span; k < span; k += 2) {
    const i = ((centerIdx + k) % n + n) % n;
    const p = pts[i], q = pts[(i + 2) % n];
    const nx = -(q.y - p.y), ny = q.x - p.x;
    const nl = Math.hypot(nx, ny) || 1;
    const ux = nx / nl, uy = ny / nl;
    const cx = p.x + ux * (w / 2 + 5), cy = p.y + uy * (w / 2 + 5);
    const ang = Math.atan2(q.y - p.y, q.x - p.x);
    const segLen = Math.hypot(q.x - p.x, q.y - p.y) * 1.4;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = (Math.floor(k / 2) % 2 === 0) ? theme.kerbA : theme.kerbB;
    ctx.fillRect(-segLen / 2, -5, segLen, 10);
    ctx.restore();
  }
}

function drawStartLine(ctx, track) {
  const p0 = track.points[0];
  const p1 = track.points[1];
  const nx = -(p1.y - p0.y), ny = p1.x - p0.x;
  const nl = Math.hypot(nx, ny) || 1;
  const ux = nx / nl, uy = ny / nl;
  const w = track.width;
  const cols = 8, rows = 2;
  const cw = w / cols, ch = 9;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const along = (r - 0.5) * ch;
      const across = -w / 2 + c * cw;
      const x = p0.x + ux * across + Math.cos(track.headings[0]) * along;
      const y = p0.y + uy * across + Math.sin(track.headings[0]) * along;
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f2ede4' : '#17161c';
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(track.headings[0]);
      ctx.fillRect(-ch / 2, -cw / 2, ch, cw);
      ctx.restore();
    }
  }
  // Start gantry posts.
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.arc(p0.x + ux * (w / 2 + 14), p0.y + uy * (w / 2 + 14), 5, 0, Math.PI * 2);
  ctx.arc(p0.x - ux * (w / 2 + 14), p0.y - uy * (w / 2 + 14), 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawTree(ctx, t, theme) {
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.scale(t.s, t.s);
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fillStyle = theme.tree;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-8, -6, 16, 0, Math.PI * 2);
  ctx.fillStyle = theme.treeDark;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(6, 8, 10, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 190, 120, 0.35)';
  ctx.fill();
  ctx.restore();
}

function drawStand(ctx, s) {
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.angle);
  ctx.fillStyle = '#241a33';
  ctx.fillRect(-s.w / 2, -26, s.w, 52);
  ctx.fillStyle = '#3d2c55';
  ctx.fillRect(-s.w / 2, -26, s.w, 14);
  // Crowd dots.
  for (let x = -s.w / 2 + 8; x < s.w / 2 - 8; x += 12) {
    for (let y = -18; y < 20; y += 12) {
      const h = ((x * 31 + y * 17) % 5 + 5) % 5;
      ctx.fillStyle = ['#ffd166', '#ef476f', '#4cc9f0', '#80ed99', '#f2ede4'][h];
      ctx.beginPath();
      ctx.arc(x, y, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawContainer(ctx, c) {
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(c.angle);
  ctx.fillStyle = c.color;
  ctx.fillRect(-34, -14, 68, 28);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  for (let x = -26; x < 34; x += 12) ctx.fillRect(x, -14, 3, 28);
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(-34, -14, 68, 28);
  ctx.restore();
}

function drawCrane(ctx, c) {
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -110);
  ctx.lineTo(70, -110);
  ctx.moveTo(0, -110);
  ctx.lineTo(-46, -110);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(52, -110);
  ctx.lineTo(52, -72);
  ctx.stroke();
  ctx.fillStyle = '#2c2a38';
  ctx.fillRect(44, -72, 16, 14);
  ctx.fillStyle = '#1c1626';
  ctx.fillRect(-14, -8, 28, 8);
  ctx.restore();
}

function drawFloodlight(ctx, l) {
  ctx.save();
  ctx.translate(l.x, l.y);
  ctx.fillStyle = '#1c1626';
  ctx.fillRect(-2, -2, 4, 4);
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#ffe9a8';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 233, 168, 0.18)';
  ctx.fill();
  ctx.restore();
}
