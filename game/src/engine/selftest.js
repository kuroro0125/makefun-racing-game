// selftest.js — DUSKLINE GRAND PRIX
// Node-safe engine self-tests (no DOM). Run with:
//   node game/src/engine/selftest.js
// Prints "engine selftest: X passed, Y failed" and exits non-zero on
// failure. Also importable: runSelfTests() returns { passed, failed,
// failures[] }.
//
// Covered: 1 loop = 1 lap; 2 loops = 2 laps; finish-line cross without
// gates does not count; teleport across the line after a partial lap
// does not count; backwards driving flags wrongWay and counts no lap;
// off-track respawn re-acquires the line; lapFraction is monotone over
// a lap; AI completes a full lap on each track shape; elimination
// removes the last-placed car.

import { buildTrack, nearestSample } from './track.js';
import { makeRace } from './race.js';
import { createCar, stepCar, respawnCar } from './physics.js';
import { createAI, updateAI } from './ai.js';
import { createGame } from './game.js';

// --- synthetic tracks -------------------------------------------------------
const OVAL_WP = [
  [0, -60], [60, -60], [100, -30], [100, 30],
  [60, 60], [0, 60], [-60, 60], [-100, 0],
];
const S_WP = [
  [0, 0], [100, -20], [200, 30], [300, -30], [400, 0],
  [400, 120], [300, 150], [200, 110], [100, 150], [0, 120],
];
const HAIRPIN_WP = [
  [0, 0], [150, 0], [220, 10], [230, 60],
  [200, 110], [120, 120], [60, 90], [20, 50],
];

const DT = 1 / 60;

// Drive a race machine exactly along the spline from sample `from`
// for `steps` samples (1 sample per tick).
function driveAlong(race, track, from, steps) {
  const n = track.points.length;
  let laps = 0;
  for (let s = 0; s < steps; s++) {
    const p = track.points[(((from + s) % n) + n) % n];
    const ev = race.update(p.x, p.y);
    if (ev.lap) laps = ev.lap;
  }
  return laps;
}

export function runSelfTests() {
  const failures = [];
  let passed = 0;
  function check(name, cond) {
    if (cond) passed++;
    else failures.push(name);
  }

  const oval = buildTrack(OVAL_WP);
  const n = oval.points.length;
  check('track length sane', oval.length > 400 && oval.length < 900);
  check('track closed: first/last samples near',
    Math.hypot(
      oval.points[0].x - oval.points[n - 1].x,
      oval.points[0].y - oval.points[n - 1].y,
    ) < 5);

  // 1. One full loop = exactly 1 lap.
  {
    const race = makeRace(oval, 8);
    const laps = driveAlong(race, oval, 0, n + 20);
    check('one full loop = exactly 1 lap', laps === 1 && race.laps === 1);
  }

  // 2. Two full loops = 2 laps.
  {
    const race = makeRace(oval, 8);
    const laps = driveAlong(race, oval, 0, n * 2 + 20);
    check('two full loops = 2 laps', laps === 2 && race.laps === 2);
  }

  // 3. Crossing the finish line WITHOUT the gates does not count.
  {
    const race = makeRace(oval, 8);
    driveAlong(race, oval, 0, 7);
    check('finish-line cross without gates does not count', race.laps === 0);
  }

  // 4. Partial lap, then teleport across the line: still no lap.
  {
    const race = makeRace(oval, 8);
    driveAlong(race, oval, 0, Math.floor(n * 0.4));
    driveAlong(race, oval, n - 3, 6);
    check('teleport across line after partial lap does not count', race.laps === 0);
  }

  // 5. Backwards driving flags wrongWay and counts no lap.
  {
    const race = makeRace(oval, 8);
    let sawWrong = false;
    for (let s = 0; s < 30; s++) {
      const p = oval.points[((n - s) % n + n) % n];
      const ev = race.update(p.x, p.y);
      if (ev.wrongWay) sawWrong = true;
    }
    check('backwards driving flags wrongWay', sawWrong && race.wrongWay);
    check('backwards driving counts no lap', race.laps === 0);
  }

  // 6. Off-track respawn re-acquires the line; the lap then completes.
  {
    const race = makeRace(oval, 8);
    const carDef = { topSpeed: 200, accel: 0.6, grip: 0.6, drift: 0.5 };
    const car = createCar(carDef, oval.points[0].x, oval.points[0].y, 0);
    driveAlong(race, oval, 0, Math.floor(n / 2));
    // Flung far off the circuit (cheat attempt / crash).
    car.x = 500;
    car.y = 500;
    respawnCar(car, oval);
    race.respawnTo(car.x, car.y);
    const backOnLine = Math.hypot(
      car.x - oval.points[race.lastIdx].x,
      car.y - oval.points[race.lastIdx].y,
    ) < 3;
    check('off-track respawn re-acquires the line', backOnLine);
    const laps = driveAlong(race, oval, race.lastIdx + 1, n);
    check('lap completes after respawn', race.laps === 1 && laps === 1);
    const farIdx = nearestSample(oval, 500, 500, 0);
    check('far-off-track point still maps to a sample', farIdx >= 0 && farIdx < n);
  }

  // 7. lapFraction is monotone over a lap.
  {
    const race = makeRace(oval, 8);
    let mono = true;
    let prev = -1;
    for (let s = 0; s < n - 5; s++) {
      race.update(oval.points[s].x, oval.points[s].y);
      const f = race.lapFraction();
      if (f < prev - 1e-9) mono = false;
      prev = f;
    }
    check('lapFraction monotone over a lap', mono);
  }

  // 8. AI completes a full lap on each track shape (physics + AI + gates).
  for (const [shapeName, wp] of [['oval', OVAL_WP], ['s-curve', S_WP], ['hairpin', HAIRPIN_WP]]) {
    const track = buildTrack(wp);
    const carDef = { topSpeed: 200, accel: 0.6, grip: 0.6, drift: 0.5 };
    const driver = { id: `test-${shapeName}`, name: 'Test', skill: 0.75 };
    const ai = createAI(driver, carDef, track);
    const startIdx = track.points.length - 12;
    const sp = track.points[startIdx];
    // Face along the track at the start spot.
    const a = track.points[(startIdx + 1) % track.points.length];
    const b = track.points[(startIdx - 1 + track.points.length) % track.points.length];
    ai.place(sp.x, sp.y, Math.atan2(a.y - b.y, a.x - b.x));
    const race = makeRace(track, 8);
    race.respawnTo(sp.x, sp.y);
    let laps = 0;
    let ticks = 0;
    const maxTicks = 60 * 180; // 3 simulated minutes max
    while (laps < 1 && ticks < maxTicks) {
      const input = updateAI(ai, DT, null);
      stepCar(ai.car, input, DT, track);
      const ev = race.update(ai.car.x, ai.car.y);
      if (ev.lap) laps = ev.lap;
      ticks++;
    }
    check(`AI completes a full lap (${shapeName})`, laps === 1);
  }

  // 9. Elimination removes the last-placed car.
  {
    const slowCar = { id: 'slow', name: 'Slow', color: '#888888', topSpeed: 110, accel: 0.2, grip: 0.5, drift: 0.4 };
    const data = {
      tracks: [{ id: 'oval', name: 'Oval', waypoints: OVAL_WP }],
      cars: [
        { id: 'fast', name: 'Fast', color: '#ffd23e', topSpeed: 220, accel: 0.8, grip: 0.7, drift: 0.5 },
        { id: 'c2', name: 'C2', color: '#88aaff', topSpeed: 200, accel: 0.6, grip: 0.6, drift: 0.5 },
        { id: 'c3', name: 'C3', color: '#88ff88', topSpeed: 200, accel: 0.6, grip: 0.6, drift: 0.5 },
        { id: 'c4', name: 'C4', color: '#ff88ff', topSpeed: 200, accel: 0.6, grip: 0.6, drift: 0.5 },
        { id: 'c5', name: 'C5', color: '#88ffff', topSpeed: 200, accel: 0.6, grip: 0.6, drift: 0.5 },
        slowCar,
      ],
      events: [{ id: 'elim', name: 'Elimination', trackId: 'oval', laps: 3, mode: 'elimination' }],
      drivers: [
        { id: 'd1', name: 'Aoi', skill: 0.88 },
        { id: 'd2', name: 'Ren', skill: 0.8 },
        { id: 'd3', name: 'Mika', skill: 0.72 },
        { id: 'd4', name: 'Sora', skill: 0.64 },
        { id: 'd5', name: 'Yui', skill: 0.1 },
      ],
    };
    const game = createGame(data);
    const ok = game.startRace('elim', 'fast');
    let eliminated = false;
    let ticks = 0;
    const maxTicks = 60 * 240;
    while (ok && ticks < maxTicks && !eliminated && game.state !== 'finished') {
      game.update(DT, { up: true, down: false, left: false, right: false, brake: false });
      eliminated = game.entries.some((e) => e.eliminated);
      ticks++;
    }
    check('elimination removes last place', eliminated);
  }

  return { passed, failed: failures.length, failures };
}

// CLI entry: `node game/src/engine/selftest.js`
const isCLI = typeof process !== 'undefined'
  && Array.isArray(process.argv)
  && typeof process.argv[1] === 'string'
  && (process.argv[1].endsWith('/selftest.js') || process.argv[1].endsWith('\\selftest.js'));
if (isCLI) {
  const result = runSelfTests();
  if (result.failures.length) {
    for (const f of result.failures) console.log('FAIL:', f);
  }
  console.log(`engine selftest: ${result.passed} passed, ${result.failed} failed`);
  process.exit(result.failed ? 1 : 0);
}
