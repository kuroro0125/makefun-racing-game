// track.js — DUSKLINE GRAND PRIX
// Closed-loop track math: Catmull-Rom spline through waypoints, arc-length
// resampled to uniform samples. Pure math, no DOM.
//
// A track is { points: [{x, y}...], length, width }.
// points are evenly spaced along the loop by arc length, so sample index
// is a linear measure of progress around the circuit.

import { wrapIndex, angleDiff } from '../util.js';

export { angleDiff };

// Normalise a waypoint to {x, y}. Accepts [x, y] arrays or {x, y} objects.
function asPoint(w) {
  if (Array.isArray(w)) return { x: w[0], y: w[1] };
  return { x: w.x, y: w.y };
}

// One Catmull-Rom segment between p1 and p2, t in [0, 1).
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t
      + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2
      + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t
      + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2
      + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

// Build a closed-loop track from waypoints.
// waypoints: [[x, y], ...] or [{x, y}, ...], at least 3.
// options: { width (default 46), samplesPerSeg (default 32) }.
// Returns { points, length, width }.
export function buildTrack(waypoints, options = {}) {
  const width = options.width || 46;
  const samplesPerSeg = options.samplesPerSeg || 32;
  const wps = waypoints.map(asPoint);
  const n = wps.length;
  if (n < 3) throw new Error('buildTrack needs at least 3 waypoints');

  // Dense Catmull-Rom sampling around the closed loop.
  const dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = wps[wrapIndex(i - 1, n)];
    const p1 = wps[i];
    const p2 = wps[wrapIndex(i + 1, n)];
    const p3 = wps[wrapIndex(i + 2, n)];
    for (let k = 0; k < samplesPerSeg; k++) {
      dense.push(catmullRom(p0, p1, p2, p3, k / samplesPerSeg));
    }
  }

  // Cumulative arc length of the dense polyline (closed).
  const m = dense.length;
  const cum = [0];
  for (let i = 1; i <= m; i++) {
    const a = dense[i - 1];
    const b = dense[i % m];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = cum[m];

  // Resample to exactly m points, evenly spaced by arc length.
  const points = [];
  let j = 0;
  for (let s = 0; s < m; s++) {
    const target = (s / m) * total;
    while (j < m - 1 && cum[j + 1] < target) j++;
    const a = dense[j];
    const b = dense[(j + 1) % m];
    const seg = cum[j + 1] - cum[j] || 1;
    const f = Math.min(1, Math.max(0, (target - cum[j]) / seg));
    points.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }

  return { points, length: total, width };
}
// Windowed search around `hint` first (cars move continuously, so the
// answer is almost always nearby); full scan fallback when the window
// best is far away (respawn / teleport case).
export function nearestSample(track, x, y, hint = 0) {
  const pts = track.points;
  const n = pts.length;
  const h = wrapIndex(Math.round(hint) || 0, n);
  let best = h;
  let bestD = Infinity;
  const window = 32;
  for (let k = -window; k <= window; k++) {
    const i = wrapIndex(h + k, n);
    const dx = pts[i].x - x;
    const dy = pts[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  // Far from the window best: the car is off the line (respawned, or was
  // teleported). Scan the whole loop so it re-acquires the racing line.
  if (bestD > 60 * 60) {
    for (let i = 0; i < n; i++) {
      const dx = pts[i].x - x;
      const dy = pts[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  return best;
}

// Full scan: the nearest sample, no hint. Use after respawns and
// teleports, where the last known sample may be nowhere near the car.
export function nearestSampleFull(track, x, y) {
  const pts = track.points;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const dx = pts[i].x - x;
    const dy = pts[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// Distance from (x, y) to the nearest sample point. Useful for off-track
// checks and respawn logic.
export function distanceToTrack(track, x, y, hint = 0) {
  const i = nearestSample(track, x, y, hint);
  const p = track.points[i];
  return { index: i, dist: Math.hypot(p.x - x, p.y - y) };
}

// Half-width aware: full drivable width of the track at sample i.
// Constant for now (the sunset circuits are uniform-width asphalt);
// exposed as a function so later tracks can vary it per sector.
export function trackWidthAt(track, _i) {
  return track.width || 46;
}

// Unit tangent at sample i (direction of travel along the loop).
export function sampleTangent(track, i) {
  const pts = track.points;
  const n = pts.length;
  const a = pts[wrapIndex(i - 1, n)];
  const b = pts[wrapIndex(i + 1, n)];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

// Unit tangent as an angle (radians), for spawning cars on the grid.
export function sampleAngle(track, i) {
  const t = sampleTangent(track, i);
  return Math.atan2(t.y, t.x);
}
