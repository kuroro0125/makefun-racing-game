// shots.js — DUSKLINE GRAND PRIX
// ?shot= scenes and ?selftest=1. One job: drive the real game into a
// requested state for screenshots, and self-check the build. main.js
// creates it once with the game context (createShotScenes).

import { drawTrack, getCorners, createCamera } from './render/track.js';
import { drawCar } from './render/cars.js';
import { drawHUD, drawCountdown } from './render/hud.js';
import {
  drawTitle, drawSelect, drawGarage, drawPause, drawRecords,
} from './ui/screens.js';
import { loadRecords, addCredits } from './meta/records.js';
import { analyzeRace } from './meta/analysis.js';
import { GhostRecorder, GhostPlayer } from './meta/ghost.js';
import { Sound } from './audio/sound.js';

// Game context, supplied by main.js via createShotScenes().
let S, menus, effects, cam, W, H, DT, ctx;
let startRace, startDemo, onRaceFinished;
let currentTrackDef, currentCarDef, carStats, priceOf, hudVM, carScale, zoomFor;

export function createShotScenes(deps) {
  S = deps.S; menus = deps.menus; effects = deps.effects; cam = deps.cam;
  W = deps.W; H = deps.H; DT = deps.DT; ctx = deps.ctx;
  startRace = deps.startRace; startDemo = deps.startDemo;
  onRaceFinished = deps.onRaceFinished;
  currentTrackDef = deps.currentTrackDef; currentCarDef = deps.currentCarDef;
  carStats = deps.carStats; priceOf = deps.priceOf; hudVM = deps.hudVM;
  carScale = deps.carScale; zoomFor = deps.zoomFor;
  return { applyShot, runSelftest, drawSelftestOverlay, trackCorners };
}

// ------------------------------------------------------------ ?shot= scenes
// Each scene drives the REAL game into the requested state, so screenshots
// are honest renders, not mockups.
function applyShot(name) {
  if (name === 'title') {
    S.phase = 'title';
    startDemo();
  } else if (name === 'race') {
    S.mode = 'single';
    startRace('single');
    // Fast-forward: countdown + race until lap 2, on the road in a
    // corner at speed, HUD lit.
    fastForwardRace((v) => {
      const p = v.player;
      return p && p.laps >= 1 && !p.offTrack && (p.speedKmh || 0) > 100 && nearCorner(v);
    }, 60 * 150);
    S.toast = null;
    snapCameraToPlayer();
    S.phase = 'racing';
  } else if (name === 'garage') {
    S.phase = 'garage';
    S.carIdx = 2;
    S.records.credits = 2400;
  } else if (name === 'results') {
    S.mode = 'single';
    // A real 3-lap sprint so the shot finishes honestly AND the Lap
    // Times panel shows all three laps with bars (a 1-lap staging left
    // a single "Lap 1" row in a large panel). Lap 1 includes the
    // standing start, so the three laps genuinely differ — BEST != LAST.
    const ev = { id: 'shot-results', name: 'Sprint', trackId: currentTrackDef().id, format: 'sprint', laps: 3, opponents: 5, credits: 300 };
    S.driver.startRace({ mode: 'single', trackDef: currentTrackDef(), carDef: currentCarDef(), event: ev, laps: 3 });
    S.phase = 'countdown';
    // Drive the race; once the player completes lap 2, ease the
    // autopilot off the throttle (lift 25% of the time) so the final lap
    // is genuinely slower than lap 2. Without this the standing-start
    // lap 1 is slowest and every lap gets quicker, leaving BEST == LAST
    // in the shot — the laps are still really driven (real physics,
    // real AI), just lifted on the last one, like a driver cruising
    // home with the win in hand.
    let ticks = 0;
    while (ticks < 60 * 400) {
      if (S.driver.isFinished()) break;
      const v0 = S.driver.view();
      if (v0 && v0.player && v0.player.laps >= 2) S.driver.setAutopilotLift(0.25);
      S.driver.autopilotTick(DT);
      ticks++;
      const v = S.driver.view();
      if (v) trackCorners(v);
    }
    if (!S.results) onRaceFinished();
    S.phase = 'results';
    const v = S.driver.view();
    if (v && v.player) effects.burstConfetti(v.player.x, v.player.y, 120);
  }
}

function nearCorner(v) {
  const track = v.track;
  if (!track.points.length) return false;
  const corners = getCorners(track);
  const idx = S.driver.playerSampleIdx();
  const n = track.points.length;
  for (const c of corners) {
    let d = Math.abs(idx - c.idx);
    d = Math.min(d, n - d);
    if (d < 30) return true;
  }
  return false;
}

// Corner min-speed tracking for post-race diagnosis (real data).
// Called from the live tick AND from fast-forward, so shot races get it too.
function trackCorners(v) {
  if (!v || v.phase !== 'racing' || !v.player || !v.track.points.length) return;
  // Skip the launch zone (first 5% of the lap): the standing start and the
  // first corner share the same stretch, and launch acceleration would
  // masquerade as a "slow corner". Same for respawn crawls.
  const prog = (v.player.laps || 0) + (v.player.lapFraction || 0);
  if (prog < 0.05) return;
  const corners = getCorners(v.track);
  const idx = S.driver.playerSampleIdx();
  const n = v.track.points.length;
  for (const c of corners) {
    let d = Math.abs(idx - c.idx);
    d = Math.min(d, n - d);
    if (d < 14) {
      const kmh = v.player.speedKmh || 0;
      if (kmh <= 20) continue; // ignore crawl / respawn speeds
      const prev = S.cornerMinKmh[c.name];
      S.cornerMinKmh[c.name] = prev === undefined ? kmh : Math.min(prev, kmh);
    }
  }
}

// Run the race logic headlessly (no rendering) until `done(view)` is true.
function fastForwardRace(done, maxTicks) {
  let ticks = 0;
  while (ticks < maxTicks) {
    if (S.driver.isFinished()) break;
    S.driver.autopilotTick(DT);
    ticks++;
    const v = S.driver.view();
    if (v) trackCorners(v);
    if (v && v.phase === 'racing' && done(v)) break;
  }
}

function snapCameraToPlayer() {
  const v = S.driver.view();
  if (!v || !v.player) return;
  const p = v.player;
  cam.x = p.x + Math.cos(p.angle) * 60;
  cam.y = p.y + Math.sin(p.angle) * 60;
  cam.zoom = zoomFor(v.track);
}

// ------------------------------------------------------------ selftest
function runSelftest() {
  const lines = [];
  const check = (name, cond) => lines.push({ name, pass: !!cond });
  // The engine's own suite (lap gating, wrong-way, teleport, AI lap).
  try {
    const r = S.engine.runSelfTests();
    check(`engine selftest: ${r.passed} passed`, r.failed === 0);
    for (const f of r.failures || []) lines.push({ name: `engine: ${f}`, pass: false });
  } catch (err) {
    console.error('engine selftest threw', err);
    check('engine selftest runs', false);
  }
  // Records round-trip.
  try {
    const r = loadRecords();
    const before = r.credits;
    addCredits(r, 25);
    const r2 = loadRecords();
    check('records save/load round-trip', r2.credits === before + 25);
    addCredits(r2, -25);
  } catch { check('records save/load round-trip', false); }
  // Analysis computes from real data.
  try {
    const a = analyzeRace({
      lapTimes: [91234, 88450, 90112], bestLap: 88450, topSpeedKmh: 252,
      offTrackTime: 2.4, raceTime: 270000,
      cornerMinKmh: { Hairpin: 95 }, corners: [{ name: 'Hairpin', dir: 'left', sharp: 1.4 }],
    });
    check('analysis: consistency in range', a.consistency !== null && a.consistency >= 0 && a.consistency <= 100);
    check('analysis: corner note computed from data', a.cornerNotes.length > 0 && a.cornerNotes[0].text.includes('Hairpin'));
    check('analysis: top speed km/h', a.topSpeedKmh > 200);
  } catch { check('analysis runs', false); }
  // Ghost record/replay.
  try {
    const rec = new GhostRecorder();
    rec.start();
    const car = { x: 0, y: 0, angle: 0 };
    for (let i = 0; i < 120; i++) { car.x += 8; car.angle += 0.01; rec.record(car, DT); }
    const snap = rec.stop();
    const gp = new GhostPlayer();
    gp.load(snap);
    gp.update(0.5);
    check('ghost records + replays a pose', !!gp.pose() && gp.pose().x > 0);
  } catch { check('ghost records + replays a pose', false); }
  // Render smoke test: every draw function runs without throwing.
  try {
    const off = document.createElement('canvas');
    off.width = W; off.height = H;
    const octx = off.getContext('2d');
    const v = S.driver.view();
    const testCam = createCamera();
    if (v && v.track.points.length) {
      drawTrack(octx, v.track, testCam);
      const sc = carScale(v.track);
      for (const c of v.cars) drawCar(octx, c, testCam, { scale: sc });
      drawHUD(octx, hudVM(v));
      drawCountdown(octx, 2);
    }
    drawTitle(octx, { menu: menus.title, records: S.records, tracks: S.tracks, cars: S.cars });
    drawSelect(octx, { menu: menus.select, tracks: S.tracks, trackIdx: 0, cars: S.cars, carIdx: 0, records: S.records, mode: 'single', priceOf });
    drawGarage(octx, { menu: menus.garage, cars: S.cars, carIdx: 0, records: S.records, upgrades: S.upgrades, carStats: carStats(S.cars[0]), shopMsg: '', upgradeIdx: 0, priceOf });
    drawPause(octx, { menu: menus.pause, trackName: 'Test', lap: 1, totalLaps: 3, raceTime: 60000 });
    drawRecords(octx, { menu: menus.records, records: S.records, tracks: S.tracks, cars: S.cars });
    check('all screens render without throwing', true);
  } catch (err) {
    console.error('render smoke test failed', err);
    check('all screens render without throwing', false);
  }
  // Audio must never throw, even without a gesture.
  try {
    const s = new Sound();
    s.engine(0.5, false, false);
    s.click();
    check('audio guards hold without a gesture', true);
  } catch { check('audio guards hold without a gesture', false); }

  const pass = lines.filter((l) => l.pass).length;
  const fail = lines.length - pass;
  S.selftest = { lines, pass, fail };
  window.__selftest = S.selftest;
  console.log(`SELFTEST ${fail === 0 ? 'PASS' : 'FAIL'} ${pass}/${lines.length}`);
  for (const l of lines) console.log(`${l.pass ? 'PASS' : 'FAIL'}: ${l.name}`);
}

function drawSelftestOverlay() {
  if (!S.selftest) return;
  const { lines, pass, fail } = S.selftest;
  ctx.save();
  ctx.fillStyle = 'rgba(8, 5, 16, 0.92)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'left';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillStyle = fail === 0 ? '#80ed99' : '#ff5d5d';
  ctx.fillText(`SELFTEST ${fail === 0 ? 'PASS' : 'FAIL'} — ${pass}/${lines.length}`, 60, 80);
  ctx.font = '16px monospace';
  lines.forEach((l, i) => {
    ctx.fillStyle = l.pass ? '#80ed99' : '#ff5d5d';
    ctx.fillText(`${l.pass ? 'PASS' : 'FAIL'}  ${l.name}`, 60, 120 + i * 26);
  });
  ctx.restore();
}
