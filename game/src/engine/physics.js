// physics.js — DUSKLINE GRAND PRIX
// Top-down car physics, fixed timestep. Pure math, no DOM.
//
// Model: velocity split into forward / lateral components relative to the
// car heading. Engine and braking act on the forward component; lateral
// velocity is damped by grip, so the car slides when grip is low or the
// handbrake is held (drift). Off-track ground (grass/gravel) drags the car
// and caps its speed but never stops it dead like a wall.
//
// Units: world units are metres; speeds are stored in m/s and exposed in
// km/h. carDef ratings (accel / grip / drift) are 0..1 unless noted.

import { nearestSample, nearestSampleFull, trackWidthAt, sampleTangent } from './track.js';
import { clamp01 } from '../util.js';

const KMH = 3.6; // m/s -> km/h

// Normalise a car definition into derived physical constants.
// carDef: { topSpeed (km/h), accel (0..1), grip (0..1), drift (0..1) }
export function carConstants(carDef) {
  const topSpeedKmh = carDef.topSpeed || 200;
  const accel01 = clamp01(carDef.accel ?? 0.5);
  const grip01 = clamp01(carDef.grip ?? 0.5);
  const drift01 = clamp01(carDef.drift ?? 0.5);
  return {
    topSpeedKmh,
    vMax: (topSpeedKmh * 1000) / 3600,      // m/s
    vReverseMax: 9,                          // m/s backwards
    accel: 9 + accel01 * 10,                 // m/s^2 at the wheels
    brakeDecel: 26,                          // m/s^2
    reverseAccel: 8,                         // m/s^2
    gripRate: 5 + grip01 * 8,                // 1/s lateral damping, on road
    driftGripRate: 1.6 + drift01 * 1.6,      // 1/s lateral damping, sliding
    steerRate: 2.7,                          // rad/s at crawl speed
    steerFalloff: 0.045,                     // steering weakens with speed
    drag: 0.00045,                           // quadratic drag coefficient
    rolling: 0.05,                           // rolling resistance (kept small:
                                              // the engine headroom falloff, not
                                              // drag, is what caps top speed)
  };
}

export function createCar(carDef, x, y, angle) {
  const c = carConstants(carDef);
  return {
    def: carDef,
    consts: c,
    x, y, angle,
    vx: 0, vy: 0,
    speed: 0,        // m/s, magnitude
    speedKmh: 0,     // km/h, for the HUD
    forwardSpeed: 0, // m/s along the heading (negative = reversing)
    lateralSpeed: 0, // m/s sideways (large = sliding)
    offTrack: false,
    drifting: false,
    braking: false, // true while the brake pedal / handbrake is applied at speed
    topSpeedKmh: c.topSpeedKmh,
  };
}

// One fixed-timestep physics step.
// input: { up, down, left, right, brake } — brake is the handbrake/drift.
// dt: seconds (expect 1/60). track: built track (may be null for free
// driving without a circuit, in which case offTrack stays false).
// Mutates and returns state.
export function stepCar(state, input, dt, track) {
  const c = state.consts;
  const inp = input || {};
  const fx = Math.cos(state.angle);
  const fy = Math.sin(state.angle);
  // Right-hand normal in screen space (y down, angle grows clockwise).
  const rx = -fy;
  const ry = fx;

  // Split velocity into forward / lateral parts.
  let vf = state.vx * fx + state.vy * fy;
  let vl = state.vx * rx + state.vy * ry;

  // --- off-track check -------------------------------------------------
  let offTrack = false;
  let nearestIdx = 0;
  if (track) {
    nearestIdx = nearestSample(track, state.x, state.y, state._hint || 0);
    state._hint = nearestIdx;
    const p = track.points[nearestIdx];
    const dist = Math.hypot(p.x - state.x, p.y - state.y);
    offTrack = dist > trackWidthAt(track, nearestIdx) / 2;
  }
  state.offTrack = offTrack;

  const vMax = offTrack ? c.vMax * 0.65 : c.vMax;
  const accelScale = offTrack ? 0.8 : 1;

  // --- longitudinal forces --------------------------------------------
  // Braking flag for the renderer (brake lights): Down while moving
  // forward, or the handbrake while rolling.
  state.braking = (inp.down && vf > 0.5) || (!!inp.brake && vf > 0.5);
  if (inp.up) {
    // Engine pulls forward; weakens as we approach top speed.
    const headroom = Math.max(0, 1 - vf / vMax);
    vf += c.accel * accelScale * headroom * dt;
  }
  if (inp.down) {
    if (vf > 0.5) vf -= c.brakeDecel * dt;          // brake
    else vf -= c.reverseAccel * dt;                  // then reverse
    if (vf < -c.vReverseMax) vf = -c.vReverseMax;
  }
  if (inp.brake && vf > 0.5) {
    vf -= c.brakeDecel * 0.35 * dt;                  // handbrake scrubs less speed now, so a drift stays usable
  }

  // Drag + rolling resistance. Grass/gravel drags, but a car can still
  // power through it at roughly two-thirds speed to rejoin the circuit.
  // (Off-track drag raised from 0.15: cutting the infield at 75% top
  // speed was nearly free. The slope-back deflection below is untouched,
  // so a scrape still keeps the car moving — no sticky wall.)
  vf -= (c.drag * vf * Math.abs(vf) + c.rolling * vf * 0.35) * dt;
  if (offTrack) vf -= vf * 0.28 * dt;                 // grass/gravel drag
  if (vf > vMax) vf = vMax;
  if (vf < -c.vReverseMax) vf = -c.vReverseMax;

  // --- steering ---------------------------------------------------------
  const steer = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  const dir = vf >= 0 ? 1 : -1; // steering flips when reversing
  const steerAuthority = Math.min(1, Math.abs(vf) / 6); // no turn at standstill
  const steerRate = c.steerRate / (1 + Math.abs(vf) * c.steerFalloff);
  state.angle += steer * steerRate * steerAuthority * dir * dt;

  // --- lateral grip / drift --------------------------------------------
  const handbrake = !!inp.brake && Math.abs(vf) > 4;
  const gripRate = handbrake ? c.driftGripRate : c.gripRate;
  const gripDecay = Math.exp(-gripRate * dt);
  vl *= gripDecay;
  // Steering at speed feeds a little lateral velocity (the slide you feel
  // when you throw the car into a corner). Grip bleeds it away; with the
  // handbrake held, grip is weak and the slide hangs on.
  vl += steer * Math.abs(vf) * 0.9 * steerAuthority * dt;
  if (offTrack) vl *= Math.exp(-1.5 * dt);

  state.drifting = handbrake || Math.abs(vl) > 5;

  // --- recompose + integrate --------------------------------------------
  const nfx = Math.cos(state.angle);
  const nfy = Math.sin(state.angle);
  const nrx = -nfy;
  const nry = nfx;
  state.vx = nfx * vf + nrx * vl;
  state.vy = nfy * vf + nry * vl;
  // Glancing deflection: off the road, the ground slopes gently back
  // toward the racing line, so a scrape along the edge costs speed but
  // curves the car back instead of wedging it in the rough forever.
  if (offTrack && track) {
    const p = track.points[nearestIdx];
    const px = p.x - state.x, py = p.y - state.y;
    const pd = Math.hypot(px, py) || 1;
    state.vx += (px / pd) * 3.5 * dt;
    state.vy += (py / pd) * 3.5 * dt;
  }
  state.x += state.vx * dt;
  state.y += state.vy * dt;

  state.forwardSpeed = vf;
  state.lateralSpeed = vl;
  state.speed = Math.hypot(state.vx, state.vy);
  state.speedKmh = state.speed * KMH;
  state._nearestIdx = nearestIdx;
  return state;
}

// Place a car back on the racing line at sample `index` (or nearest to
// its current position), facing along the track, speed zeroed.
// Returns the state.
export function respawnCar(state, track, index) {
  const i = index != null
    ? index
    : nearestSampleFull(track, state.x, state.y);
  const p = track.points[i];
  const t = sampleTangent(track, i);
  state.x = p.x;
  state.y = p.y;
  state.angle = Math.atan2(t.y, t.x);
  state.vx = 0;
  state.vy = 0;
  state.speed = 0;
  state.speedKmh = 0;
  state.forwardSpeed = 0;
  state.lateralSpeed = 0;
  state.offTrack = false;
  state.drifting = false;
  state.braking = false;
  state._hint = i;
  state._nearestIdx = i;
  return state;
}

export { KMH };
