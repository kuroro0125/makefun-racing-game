// ai.js — DUSKLINE GRAND PRIX
// AI drivers: follow the spline racing line with per-driver skill,
// corner braking, rubber-banding and a mistake model.
//
// Deterministic where it matters: every driver gets a seeded RNG
// (mulberry32, implemented here) so replays and ghosts are stable.
// Pure logic, no DOM. update() returns an input object shaped exactly
// like the player's { up, down, left, right, brake }, which the game
// feeds into stepCar.

import { createCar } from './physics.js';
import {
  nearestSample, sampleTangent, sampleAngle, trackWidthAt,
} from './track.js';
import { wrapIndex, angleDiff, clamp } from '../util.js';

// --- seeded RNG (mulberry32, own implementation) --------------------------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str ?? 'driver');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Create an AI driver bound to a car on a track.
// driverDef: { id, name, skill (0..1, default 0.5), aggression (0..1) }.
// carDef: passed through to createCar unless `existingCar` is given —
// pass the entry's car so the AI steers the car the game actually steps.
// The car starts on the start line; the game repositions it onto the
// grid with ai.place(x, y, angle).
export function createAI(driverDef, carDef, track, existingCar) {
  const def = driverDef || {};
  const skill = clamp(Number(def.skill ?? 0.5), 0, 1);
  const rng = mulberry32(hashString(def.id ?? def.name ?? 'ai'));
  const start = track.points[0];
  const car = existingCar || createCar(carDef, start.x, start.y, sampleAngle(track, 0));
  return {
    def,
    id: def.id ?? 'ai',
    name: def.name ?? 'Driver',
    skill,
    aggression: clamp(Number(def.aggression ?? 0.5), 0, 1),
    car,
    track,
    rng,
    // Racing-line noise: slow deterministic wobble so drivers don't all
    // ride the exact centreline.
    phase: rng() * Math.PI * 2,
    noiseAmp: 0.25 + rng() * 0.35,
    time: 0,
    // Progress estimate (samples travelled, laps counted separately).
    sampleIdx: 0,
    laps: 0,
    totalProgress: 0,
    // Mistake model: occasionally runs wide / brakes late.
    nextMistakeAt: 10 + rng() * 14,
    mistakeUntil: -1,
    mistakeOffset: 0,
    mistakeBrakeLate: false,
    // Stuck recovery.
    stuckTime: 0,
    // Lateral avoidance set by the game when another car is alongside
    // ahead: { side: -1 | 1, until: ai.time } — steers away from it.
    avoid: null,

    // One AI tick, returning input for stepCar.
    update(dt, playerProgress) {
      return updateAI(this, dt, playerProgress);
    },

    place(x, y, angle) {
      this.car.x = x;
      this.car.y = y;
      this.car.angle = angle;
      this.car.vx = 0;
      this.car.vy = 0;
      this.car.speed = 0;
      this.car.speedKmh = 0;
      this.car.forwardSpeed = 0;
      this.car.lateralSpeed = 0;
      this.sampleIdx = nearestSample(track, x, y, 0);
      this.laps = 0;
      this.totalProgress = 0;
      this.time = 0;
      this.stuckTime = 0;
    },
  };
}

// Corner speed from the bend ahead: estimate the turn radius from the
// angle between the tangent here and the tangent ~30 units ahead, then
// v = sqrt(lateralAccel * R). Tight hairpin -> slow down; gentle kink ->
// flat out.
function cornerSpeed(ai, idx, spacing) {
  const n = ai.track.points.length;
  const ahead = Math.max(4, Math.round(30 / spacing));
  const t0 = sampleTangent(ai.track, idx);
  const t1 = sampleTangent(ai.track, wrapIndex(idx + ahead, n));
  const a0 = Math.atan2(t0.y, t0.x);
  const a1 = Math.atan2(t1.y, t1.x);
  const turn = Math.abs(angleDiff(a1, a0));
  if (turn < 0.05) return Infinity;
  const radius = 30 / turn;
  return Math.sqrt(28 * radius);
}

// One AI tick. playerProgress is the player's total race progress in
// samples (laps * n + progress) for rubber-banding; pass null to disable.
// Returns input { up, down, left, right, brake } for stepCar.
export function updateAI(ai, dt, playerProgress) {
  const track = ai.track;
  const car = ai.car;
  const n = track.points.length;
  const spacing = track.length / n;
  const halfWidth = trackWidthAt(track, 0) / 2;
  ai.time += dt;

  // --- where am I on the line? ------------------------------------------
  const idx = nearestSample(track, car.x, car.y, ai.sampleIdx);
  let delta = idx - ai.sampleIdx;
  if (delta > n / 2) delta -= n;
  if (delta < -n / 2) delta += n;
  if (Math.abs(delta) <= 16) {
    if (delta > 0) ai.totalProgress += delta;
    ai.sampleIdx = idx;
  } else {
    ai.sampleIdx = idx; // teleported / respawned: re-acquire silently
  }

  // --- mistake model ------------------------------------------------------
  if (ai.time >= ai.nextMistakeAt && ai.time > ai.mistakeUntil) {
    const dur = 1.2 + ai.rng() * 1.3;
    ai.mistakeUntil = ai.time + dur;
    ai.mistakeOffset = (ai.rng() < 0.5 ? -1 : 1) * (0.55 + ai.rng() * 0.4);
    ai.mistakeBrakeLate = ai.rng() < 0.45;
    // Better drivers make mistakes less often (longer gaps between them).
    ai.nextMistakeAt = ai.mistakeUntil + (12 + ai.rng() * 20) * (0.6 + ai.skill * 0.9);
  }
  const inMistake = ai.time < ai.mistakeUntil;

  // --- target point on the racing line ------------------------------------
  const speed = Math.abs(car.forwardSpeed);
  const lookDist = clamp(speed * 0.85, 16, 55);
  const lookSamples = Math.max(3, Math.round(lookDist / spacing));
  const targetIdx = wrapIndex(idx + lookSamples, n);
  const tp = track.points[targetIdx];

  // Lateral offset: gentle deterministic wobble plus a wide line while
  // a mistake is active (the classic "ran wide" moment).
  const wobble = Math.sin(ai.time * 0.35 + ai.phase) * 0.6
    + Math.sin(ai.time * 0.9 + ai.phase * 2.3) * 0.35;
  let lateral = wobble * ai.noiseAmp * halfWidth * 0.5;
  if (inMistake) lateral += ai.mistakeOffset * halfWidth * 0.85;
  // Lateral avoidance: a car alongside ahead — give it room.
  // mag widens the swing for a stopped car (pass around it, don't
  // ride its bumper); a wide pass also eases off the throttle so the
  // AI does not sideswipe at full speed while moving across.
  if (ai.avoid && ai.time < ai.avoid.until) {
    lateral += ai.avoid.side * halfWidth * (ai.avoid.mag || 0.45);
  }
  const tangent = sampleTangent(track, targetIdx);
  // Normal to the tangent (either side is fine as long as it's consistent).
  const nx = -tangent.y;
  const ny = tangent.x;
  const tx = tp.x + nx * lateral;
  const ty = tp.y + ny * lateral;

  // --- target speed ---------------------------------------------------------
  // Base pace from skill: 0.80..0.97 of top speed, then corner braking,
  // then rubber-banding to keep the field close.
  const pace = 0.80 + ai.skill * 0.17;
  let targetSpeed = car.consts.vMax * pace;
  const vCorner = cornerSpeed(ai, idx, spacing);
  if (Number.isFinite(vCorner)) targetSpeed = Math.min(targetSpeed, vCorner);
  if (inMistake && ai.mistakeBrakeLate) targetSpeed *= 1.12; // late braking
  if (ai.avoid && ai.time < ai.avoid.until && (ai.avoid.mag || 0) > 0.6) {
    targetSpeed = Math.min(targetSpeed, car.consts.vMax * 0.7);
  }
  if (playerProgress != null) {
    const diff = playerProgress - ai.totalProgress; // >0: AI is behind
    if (diff > 30) targetSpeed *= 1.07;             // catch up a little
    else if (diff < -30) targetSpeed *= 0.95;       // don't run away
  }
  targetSpeed = Math.min(targetSpeed, car.consts.vMax * 1.02);

  // --- steering -------------------------------------------------------------
  const desired = Math.atan2(ty - car.y, tx - car.x);
  const diff = angleDiff(desired, car.angle);
  const input = { up: false, down: false, left: false, right: false, brake: false };

  // Stuck recovery: facing the wrong way at a crawl — reverse out.
  if (Math.abs(diff) > 2.6 && speed < 2) {
    input.down = true;
    input.left = diff > 0;
    input.right = diff < 0;
    return input;
  }

  if (diff > 0.03) input.right = true;
  else if (diff < -0.03) input.left = true;

  // --- throttle / brake -----------------------------------------------------
  const vf = car.forwardSpeed;
  if (vf < targetSpeed) {
    input.up = true;
  } else if (vf > targetSpeed * 1.12) {
    input.down = true; // brake for the corner
  } else if (vf > targetSpeed) {
    input.up = false; // coast into the corner
  }

  // Off-track and slow: get back on the gas once pointed at the line.
  if (car.offTrack && Math.abs(diff) < 0.6 && vf < targetSpeed * 0.7) {
    input.up = true;
    input.down = false;
  }

  return input;
}
