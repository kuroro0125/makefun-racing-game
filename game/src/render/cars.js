// render/cars.js — DUSKLINE GRAND PRIX
// Draws each car by silhouette shape (wedge/hatch/longtail/boxy/dart/wide)
// in its color + accent, with brake lights, drift smoke hooks and off-track
// dust. AI cars get name tags. Written fresh.

import { applyCamera } from './track.js';

const SHAPES = {
  // Each shape is a top-down polygon (x = forward, y = sideways), drawn in
  // a local frame scaled to the car's length/width.
  wedge: { len: 46, wid: 24, pts: [[23, 0], [12, -12], [-16, -12], [-21, -7], [-21, 7], [-16, 12], [12, 12]] },
  hatch: { len: 42, wid: 25, pts: [[20, -6], [16, -12], [-14, -13], [-20, -9], [-20, 9], [-14, 13], [16, 12], [20, 6]] },
  longtail: { len: 54, wid: 22, pts: [[27, 0], [18, -10], [-8, -11], [-26, -8], [-27, -4], [-27, 4], [-26, 8], [-8, 11], [18, 10]] },
  boxy: { len: 44, wid: 26, pts: [[22, -11], [22, 11], [-22, 13], [-22, -13]] },
  dart: { len: 48, wid: 20, pts: [[24, 0], [6, -10], [-20, -9], [-24, -5], [-24, 5], [-20, 9], [6, 10]] },
  wide: { len: 46, wid: 30, pts: [[22, -8], [14, -15], [-16, -15], [-22, -10], [-22, 10], [-16, 15], [14, 15], [22, 8]] },
};

function shapeOf(car) {
  return SHAPES[car.shape] || SHAPES.wedge;
}

export function drawCar(ctx, car, cam, opts = {}) {
  const s = shapeOf(car);
  // Scale: the engine's world is metres (track 46 wide, car ~14 long);
  // the fallback world is larger. scale = (0.30 * trackWidth) / 46.
  const sc = opts.scale || 1;
  applyCamera(ctx, cam);
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.scale(sc, sc);

  // Soft shadow, offset down-right (low sun).
  ctx.save();
  ctx.translate(5, 7);
  ctx.rotate(car.angle);
  ctx.fillStyle = 'rgba(10, 6, 18, 0.35)';
  ctx.beginPath();
  ctx.moveTo(s.pts[0][0], s.pts[0][1]);
  for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i][0], s.pts[i][1]);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.rotate(car.angle);

  // Wheels: four black tyres peeking out from the body, so the top-down
  // silhouette reads as a car, not a rectangle.
  ctx.fillStyle = '#0d0b12';
  const wheelW = 11, wheelH = 5.5;
  for (const [wx, wy] of [
    [s.len * 0.32, -s.wid / 2 - 1.5], [s.len * 0.32, s.wid / 2 - wheelH + 1.5],
    [-s.len * 0.32, -s.wid / 2 - 1.5], [-s.len * 0.32, s.wid / 2 - wheelH + 1.5],
  ]) {
    ctx.beginPath();
    ctx.roundRect(wx - wheelW / 2, wy, wheelW, wheelH, 2);
    ctx.fill();
  }

  // Body.
  ctx.beginPath();
  ctx.moveTo(s.pts[0][0], s.pts[0][1]);
  for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i][0], s.pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = car.color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.stroke();

  // Livery: a distinct stripe per silhouette so each car is
  // recognisable at a glance, not just by colour.
  ctx.fillStyle = car.accent || '#ffffff';
  if (car.shape === 'dart' || car.shape === 'wedge') {
    // Twin racing stripes down the centre.
    ctx.fillRect(-s.len * 0.28, -6, s.len * 0.72, 3.4);
    ctx.fillRect(-s.len * 0.28, 2.6, s.len * 0.72, 3.4);
  } else if (car.shape === 'hatch' || car.shape === 'boxy') {
    // Broad centre band + rear stripe.
    ctx.fillRect(-s.len * 0.42, -4.5, s.len * 0.85, 9);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-s.len / 2 + 2, -s.wid / 2 + 2, 4, s.wid - 4);
  } else {
    // Longtail / wide: single centre stripe to the nose.
    ctx.beginPath();
    ctx.moveTo(s.pts[0][0] * 0.72, -3);
    ctx.lineTo(s.len * 0.28, -3);
    ctx.lineTo(s.len * 0.28, 3);
    ctx.lineTo(s.pts[0][0] * 0.72, 3);
    ctx.closePath();
    ctx.fill();
  }
  // Cockpit.
  ctx.beginPath();
  ctx.ellipse(-2, 0, 9, 6.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#171a26';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-2, 0, 5.5, 4, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(140, 200, 255, 0.75)';
  ctx.fill();

  // Rear wing for longtail / wide shapes.
  if (car.shape === 'longtail' || car.shape === 'wide') {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(-s.len / 2 - 2, -s.wid / 2 + 1, 4, s.wid - 2);
  }

  // Headlights.
  ctx.fillStyle = '#fff6c9';
  ctx.beginPath();
  ctx.arc(s.len / 2 - 2, -s.wid / 2 + 5, 2.4, 0, Math.PI * 2);
  ctx.arc(s.len / 2 - 2, s.wid / 2 - 5, 2.4, 0, Math.PI * 2);
  ctx.fill();

  // Brake lights: bright red when braking, dim otherwise.
  ctx.fillStyle = car.brake ? '#ff2e2e' : 'rgba(255, 60, 60, 0.45)';
  if (car.brake) {
    ctx.shadowColor = '#ff2e2e';
    ctx.shadowBlur = 12;
  }
  ctx.beginPath();
  ctx.arc(-s.len / 2 + 1, -s.wid / 2 + 4, 2.6, 0, Math.PI * 2);
  ctx.arc(-s.len / 2 + 1, s.wid / 2 - 4, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Drift: rear tyres smoke handled by effects; here draw a small slide cue.
  if (car.drift) {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.arc(-s.len / 2 + 2, -s.wid / 2 - 2, 3, 0, Math.PI * 2);
    ctx.arc(-s.len / 2 + 2, s.wid / 2 + 2, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Off-track dust ring (stronger than the old faint ring, so going
  // off the road reads at a glance — but still translucent, so the car
  // stays readable).
  if (car.offTrack) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.beginPath();
    ctx.arc(0, 0, 30 * sc, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(201, 138, 90, 0.22)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 30 * sc, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 190, 110, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // Player marker: chevron above the car.
  if (car.isPlayer && !opts.hideMarker) {
    ctx.save();
    ctx.translate(car.x, car.y - (26 * sc + 8));
    ctx.fillStyle = '#ffd166';
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 8); ctx.lineTo(-8, -4); ctx.lineTo(8, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// --- AI name tags, drawn as a separate pass AFTER all cars so they can
// be de-collided against each other, the cars and the HUD panels.
// Call only during racing phases — never under menu dims, so no label
// can leak through an opaque panel. Tags for off-screen cars are hidden;
// a tag that would overlap another tag, a car or a HUD panel is dropped
// (after one stagger attempt), never drawn on top of anything.
export function drawNameTags(ctx, cars, cam, opts = {}) {
  const W = 1280, H = 800;
  const sc = opts.scale || 1;
  const zoom = cam.zoom || 1;
  const toScreen = (x, y) => ({
    x: W / 2 + (x - cam.x) * zoom,
    y: H / 2 + (y - cam.y) * zoom,
  });
  // HUD panel rects in screen space (must match render/hud.js layout).
  const hudRects = [
    { x: 16, y: 16, w: 250, h: 142 },   // lap panel + progress bar
    { x: 1064, y: 16, w: 200, h: 132 }, // minimap
    { x: 1064, y: 156, w: 200, h: 56 }, // position panel
    { x: 1064, y: 692, w: 200, h: 92 }, // speed panel
    { x: 0, y: 716, w: 420, h: 84 },    // track name / hints, bottom-left
  ];
  const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  // Car screen rects ( generous box around each sprite ).
  const carRects = (cars || []).map((c) => {
    const s = toScreen(c.x, c.y);
    const r = 26 * sc * (c.isPlayer ? 1.5 : 1) + 6;
    return { x: s.x - r, y: s.y - r, w: r * 2, h: r * 2 };
  });
  const placed = [];
  ctx.save();
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tags = (cars || [])
    .filter((c) => !c.isPlayer && !c.eliminated && !c.finished)
    .map((c, i) => ({ c, i }));
  for (const { c, i } of tags) {
    const s = toScreen(c.x, c.y);
    // Off-screen car: no tag.
    if (s.x < -40 || s.x > W + 40 || s.y < -40 || s.y > H + 40) continue;
    const w = ctx.measureText(c.name).width + 12;
    const h = 20;
    // Stagger vertically by car index so neighbours rarely share a row.
    const stagger = (i % 3) * 24;
    let rect = {
      x: s.x - w / 2,
      y: s.y - (26 * sc + 8) - h / 2 - stagger,
      w, h,
    };
    // Clamp inside the viewport so a tag can never be cut off at the
    // screen edge ("Mina S…", "June Par…"): the full name stays
    // readable. Clamping happens before the collision checks, so a
    // clamped tag that lands on a HUD panel is still dropped, not drawn
    // over it.
    rect.x = Math.min(Math.max(rect.x, 8), W - w - 8);
    rect.y = Math.min(Math.max(rect.y, 4), H - h - 4);
    // One stagger shift up if it sits on a car, then drop it if it
    // still collides with a tag, a car or a HUD panel.
    if (carRects.some((r) => overlaps(rect, r))) {
      rect = { ...rect, y: rect.y - 24 };
    }
    if (rect.y < 4 || rect.y + h > H - 4) continue;
    if (hudRects.some((r) => overlaps(rect, r))) continue;
    if (carRects.some((r) => overlaps(rect, r))) continue;
    if (placed.some((r) => overlaps(rect, r))) {
      rect = { ...rect, y: rect.y + 24 };
      if (hudRects.some((r) => overlaps(rect, r))) continue;
      if (carRects.some((r) => overlaps(rect, r))) continue;
      if (placed.some((r) => overlaps(rect, r))) continue;
    }
    placed.push(rect);
    ctx.fillStyle = 'rgba(12, 8, 22, 0.72)';
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 5);
    ctx.fill();
    ctx.fillStyle = '#f2ede4';
    ctx.fillText(c.name, rect.x + rect.w / 2, rect.y + rect.h / 2 + 0.5);
  }
  ctx.restore();
}

// Draw a translucent ghost car (time attack).
export function drawGhost(ctx, ghost, cam, opts = {}) {
  if (!ghost) return;
  const sc = opts.scale || 1;
  applyCamera(ctx, cam);
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.translate(ghost.x, ghost.y);
  ctx.rotate(ghost.angle);
  ctx.scale(sc, sc);
  ctx.fillStyle = '#9be7ff';
  ctx.beginPath();
  ctx.moveTo(23, 0);
  ctx.lineTo(12, -12); ctx.lineTo(-16, -12); ctx.lineTo(-21, -7);
  ctx.lineTo(-21, 7); ctx.lineTo(-16, 12); ctx.lineTo(12, 12);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
