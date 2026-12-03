// src/main.js — DUSKLINE GRAND PRIX entrypoint (v2)
// Boot + fixed-timestep loop, keyboard + mouse input, screen flow,
// ?shot= scenes, ?selftest=1, ?seed= deterministic previews.
//
// Primary path is the REAL engine (game/src/engine/game.js) driven through
// its getSnapshot() API, with the real data tables (game/src/data/*).
// Engine only: no fallback driver — the engine and data modules must load.
// Written fresh (v2: engine integration).

import { createCamera, updateCamera, drawTrack, isWaterAt } from './render/track.js';
import { buildTrack } from './engine/track.js';
import { makeEngineDriver } from './driver.js';
import { installInput } from './input.js';
import { createShotScenes } from './shots.js';
import { drawCar, drawGhost, drawNameTags } from './render/cars.js';
import { drawHUD, drawCountdown } from './render/hud.js';
import { Effects } from './render/effects.js';
import {
  drawTitle, drawSelect, drawGarage, drawPause, drawResults, drawRecords,
  drawBriefing,
  makeTitleMenu, makeSelectMenu, makeGarageMenu, makePauseMenu,
  makeResultsMenu, makeRecordsMenu,
} from './ui/screens.js';
import {
  loadRecords, saveRecords, recordBestLap, addCredits,
  addChampionshipPoints, addRivalPoints, ownedUpgradeBonuses,
} from './meta/records.js';
import { analyzeRace } from './meta/analysis.js';
import { GhostPlayer, serializeGhost, deserializeGhost } from './meta/ghost.js';
import { Sound } from './audio/sound.js';

const W = 1280, H = 800;
const DT = 1 / 60;

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SELFTEST = params.get('selftest') === '1';
const SEED = parseInt(params.get('seed') || '20261203', 10) || 20261203;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const sound = new Sound();
const effects = new Effects();
const cam = createCamera();
const ghostPlayer = new GhostPlayer();

// ------------------------------------------------------------ state
const S = {
  phase: 'title', // title | select | garage | records | countdown | racing | paused | results
  mode: 'single',
  trackIdx: 0,
  carIdx: 0,
  upgradeIdx: 0,
  shopMsg: '',
  records: loadRecords(),
  tracks: [],        // filled by boot() from the real data tables
  cars: [],
  drivers: [],
  upgrades: [],
  events: [],
  engine: null,      // { createGame, createAI, updateAI, runSelfTests } when loaded
  DATA: null,
  driver: null,      // active race driver (engine)
  results: null,
  analysis: null,
  newBest: false,
  ghostGap: null,
  cornerMinKmh: {},
  keys: {},
  mouse: { x: 0, y: 0 },
  muted: false,
  selftest: null,
  frames: 0,
  lastCountdown: -1,
  toast: null,
  toastUntilMs: 0,
  resultsSeen: false,
  selectMsg: '',
  champEventIdx: null, // championship event being raced (for Race Again)
  briefing: null,      // pre-race event briefing (championship)
};

const menus = {
  title: makeTitleMenu(),
  select: makeSelectMenu(),
  garage: makeGarageMenu(),
  pause: makePauseMenu(),
  results: makeResultsMenu(),
  records: makeRecordsMenu(),
};

// Debug / play-test hook: lets a test driver inspect live game state.
window.__duskline = S;

// Input + shot scenes live in their own modules (input.js, shots.js);
// they close over this file's state through the context objects below.
// (Installed here, before boot, so no event can fire before their
// bindings exist; the actions are hoisted function declarations.)
const inputCtl = installInput({
  S, menus, sound, canvas, W, H, startRace, quitToTitle, currentCarDef, priceOf,
});
const shots = createShotScenes({
  S, menus, effects, cam, W, H, DT, ctx,
  startRace, startDemo, onRaceFinished,
  currentTrackDef, currentCarDef, carStats, priceOf, hudVM, carScale, zoomFor,
});

// ------------------------------------------------------------ data helpers
// Presentation-layer car pricing reads the price field on the car data
// (game/src/data/cars.js); the first car is free.
export function priceOf(car) {
  return car.price ?? 0;
}

function currentTrackDef() { return S.tracks[S.trackIdx] || S.tracks[0]; }
function currentCarDef() { return S.cars[S.carIdx] || S.cars[0]; }

function carStats(def) {
  // Base ratings + owned upgrade bonuses, in display units.
  const bonuses = ownedUpgradeBonuses(S.records, S.upgrades);
  let top = def.topSpeed || 200;
  let acc = def.accel ?? 0.5, grip = def.grip ?? 0.5, drift = def.drift ?? 0.5;
  for (const b of bonuses) {
    top += b.topSpeedBonus || 0;
    acc += b.accelBonus || 0;
    grip += b.gripBonus || 0;
    drift += b.driftBonus || 0;
  }
  return {
    topSpeed: top, accel: Math.min(1, acc), grip: Math.min(1, grip),
    drift: Math.min(1, drift), handling: Math.min(1, grip),
  };
}

function normalizeRecords() {
  // Records saved against older car ids reset to the first current car.
  const ids = new Set(S.cars.map((c) => c.id));
  if (!S.records.unlockedCars.some((id) => ids.has(id))) {
    S.records.unlockedCars = [S.cars[0].id];
  }
  S.records.unlockedCars = S.records.unlockedCars.filter((id) => ids.has(id));
  if (!S.records.unlockedCars.length) S.records.unlockedCars = [S.cars[0].id];
  const tids = new Set(S.tracks.map((t) => t.id));
  S.records.unlockedTracks = S.tracks.map((t) => t.id).filter((id) => tids.has(id));
  saveRecords(S.records);
}

// ------------------------------------------------------------ view helpers
// Camera framing for the renderer and the shot scenes.


function carScale(track) {
  return Math.max(0.2, (track.width * 0.40) / 46);
}
function zoomFor(track) {
  // Zoomed in ~1.5x over the old framing so the track fills the frame
  // and the cars read large.
  return Math.min(2.2, Math.max(0.5, 100 / (track.width || 46)));
}


// ------------------------------------------------------------ race lifecycle
function startDemo() {
  if (!S.driver) return;
  S.driver.startDemo();
}

function startRace(mode, opts = {}) {
  S.mode = mode;
  const trackDef = currentTrackDef();
  const carDef = currentCarDef();
  // Locked cars cannot be raced for free: refuse with a message, or
  // auto-switch to an owned car in championship (which has no select
  // screen to pick from).
  if (!S.records.unlockedCars.includes(carDef.id)) {
    if (mode === 'championship') {
      const ownedIdx = S.cars.findIndex((c) => S.records.unlockedCars.includes(c.id));
      S.carIdx = ownedIdx >= 0 ? ownedIdx : 0;
    } else {
      S.selectMsg = `Locked — buy ${carDef.name} in the garage (${priceOf(carDef)} credits).`;
      sound.back();
      return;
    }
  }
  S.selectMsg = '';
  if (mode === 'championship') {
    S.champEventIdx = opts.eventIdx ?? S.records.nextEventIdx ?? 0;
  }
  S.driver.startRace({ mode, trackDef, carDef: currentCarDef() });
  S.phase = 'countdown';
  S.lastCountdown = -1;
  S.results = null;
  S.analysis = null;
  S.resultsSeen = false;
  S.toast = null;
  S.ghostGap = null;
  S._ghostLap = 0;
  // Pre-race event briefing (championship): shown during the countdown.
  // The track comes from the EVENT, not the select screen: the driver
  // races the event's trackId, so currentTrackDef() could name a track
  // the race never visits ("Ember Coast Sprint … Harbor Lights").
  if (mode === 'championship' && S.driver.game.event) {
    const ev = S.driver.game.event;
    const evTrack = S.driver.game.trackDef;
    S.briefing = {
      name: ev.name, idx: S.champEventIdx, total: S.events.length,
      laps: ev.laps, format: ev.format, track: evTrack ? evTrack.name : trackDef.name,
      intro: (S.DATA.trackIntros || {})[ev.trackId] || '',
    };
  } else {
    S.briefing = null;
  }
  ghostPlayer.load(loadGhostSnap(trackDef.id, currentCarDef().id));
  sound.stopMusic();
  sound.ensure();
}

function onRaceFinished() {
  // Idempotent per race instance: a double 'finish' event must never
  // double-award credits or double-count the race.
  if (S.driver && S.finishedRaceSeq === S.driver.raceSeq) return;
  if (S.driver) S.finishedRaceSeq = S.driver.raceSeq;
  const results = S.driver.buildResults();
  if (!results) return;
  S.results = results;
  S.analysis = analyzeRace(results);
  S.newBest = recordBestLap(S.records, results.trackId, results.carId, results.bestLap);
  addCredits(S.records, results.credits);
  S.records.racesRun += 1;
  if (results.positions[0] && results.positions[0].isPlayer) S.records.racesWon += 1;
  if (S.mode === 'championship') {
    const myPos = (results.positions.find((p) => p.isPlayer) || {}).pos || 6;
    const pts = [25, 18, 15, 12, 10, 8][myPos - 1] || 0;
    addChampionshipPoints(S.records, results.trackId, pts);
    // Rivals score on the same scale, so the Records screen shows a
    // real standings table instead of the player's points alone.
    for (const p of results.positions) {
      if (!p.isPlayer) {
        addRivalPoints(S.records, p.driverId, p.name, [25, 18, 15, 12, 10, 8][(p.pos || 6) - 1] || 0);
      }
    }
    // Advance past the event just raced (Race Again replays it via
    // S.champEventIdx; Next Event moves on from here).
    S.records.nextEventIdx = Math.min((S.champEventIdx ?? 0) + 1, S.events.length - 1);
    menus.results.setItems([
      { id: 'again', label: 'Race Again' },
      { id: 'next', label: 'Next Event' },
      { id: 'garage', label: 'Garage' },
      { id: 'title', label: 'Back to Title' },
    ]);
  } else {
    menus.results.setItems([
      { id: 'again', label: 'Race Again' },
      { id: 'garage', label: 'Garage' },
      { id: 'title', label: 'Back to Title' },
    ]);
  }
  menus.results.selected = 0;
  // Time-attack ghost: keep the best-lap ghost for next time. The ghost
  // is decoupled from the all-modes best lap: it saves whenever this
  // race's best lap beats the stored ghost's lap (or no ghost is stored
  // yet), so the FIRST time-attack race already leaves a ghost behind.
  // The old "only when S.newBest" gate blocked it whenever a
  // championship sprint had set a faster all-modes lap first.
  if (S.mode === 'timeattack') {
    const samples = S.driver.ghostSamples();
    if (samples) {
      const prev = loadGhostSnap(results.trackId, results.carId);
      const thisBestS = results.bestLap != null ? results.bestLap / 1000 : null;
      if (!prev || (thisBestS !== null && thisBestS < prev.duration)) {
        saveGhostSnap(results.trackId, results.carId, { samples, duration: samples[samples.length - 1].t });
      }
    }
  }
  saveRecords(S.records);
  sound.fanfare();
  const v = S.driver.view();
  if (v && v.player) effects.burstConfetti(v.player.x, v.player.y, 160);
  effects.checkpointFlash();
  S.phase = 'results';
  S.resultsSeen = true;
  menus.results.selected = 0;
}

function quitToTitle() {
  if (S.driver) S.driver.quitToTitle();
  S.results = null;
  S.analysis = null;
  S.phase = 'title';
  // Never carry a stale menu selection back to the title: Enter after
  // returning from Records must not re-open Records.
  menus.title.selected = 0;
  startDemo();
  sound.startMusic();
}

// Ghost persistence (best lap only, per track+car).
function ghostKey(trackId, carId) { return `duskline.ghost.${trackId}.${carId}`; }
function saveGhostSnap(trackId, carId, snap) {
  try { localStorage.setItem(ghostKey(trackId, carId), serializeGhost(snap)); } catch { /* best-effort */ }
}
function loadGhostSnap(trackId, carId) {
  try {
    const raw = localStorage.getItem(ghostKey(trackId, carId));
    return raw ? deserializeGhost(raw) : null;
  } catch { return null; }
}



// ------------------------------------------------------------ HUD view model
function hudVM(v) {
  const p = v.player;
  return {
    lap: Math.min((p.laps || 0) + 1, v.lapsTotal),
    totalLaps: v.lapsTotal,
    speedKmh: Math.round(p.speedKmh || 0),
    position: p.position || 1,
    totalCars: v.cars.length,
    raceTime: v.raceTimeMs,
    bestLap: v.bestLapMs,
    lastLap: v.lastLapMs,
    lapFraction: p.lapFraction || 0,
    track: v.track,
    cars: v.cars,
    wrongWay: !!v.wrongWay,
    offTrack: !!p.offTrack,
    eliminated: !!v.eliminated,
    toast: S.toast && v.raceTimeMs < S.toastUntilMs ? S.toast : null,
    countdownStep: v.countdownStep,
    mode: v.mode === 'freedrive' ? 'freedrive' : S.mode === 'championship' ? 'championship' : S.mode === 'timeattack' ? 'timeattack' : 'single',
    muted: S.muted,
    trackName: v.track.name || '',
    ghostGap: S.ghostGap,
  };
}

// ------------------------------------------------------------ render
// Persistent sunset band: the sky gradient + low sun are painted in
// screen space and then covered by the ground plane while racing, so
// the game's central idea was invisible in gameplay. This band sits
// above the world but below the HUD, keeping the dusk on screen.
function drawSunsetBand(ctx) {
  ctx.save();
  const g = ctx.createLinearGradient(0, 0, 0, 110);
  g.addColorStop(0, 'rgba(43, 27, 77, 0.88)');
  g.addColorStop(0.55, 'rgba(122, 45, 94, 0.45)');
  g.addColorStop(1, 'rgba(255, 154, 82, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1280, 110);
  const sx = 1280 * 0.72, sy = 58;
  const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 90);
  glow.addColorStop(0, 'rgba(255, 233, 168, 0.9)');
  glow.addColorStop(0.4, 'rgba(255, 150, 80, 0.4)');
  glow.addColorStop(1, 'rgba(255, 150, 80, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sx - 90, sy - 90, 180, 180);
  ctx.beginPath();
  ctx.arc(sx, sy, 22, 0, Math.PI * 2);
  ctx.fillStyle = '#ffe9a8';
  ctx.fill();
  ctx.restore();
}

let backdropTrack = null;

function render() {
  ctx.clearRect(0, 0, W, H);
  const v = S.driver ? S.driver.view() : null;
  const showWorld = v && v.track && v.track.points.length
    && (S.phase === 'title' || S.phase === 'select' || S.phase === 'garage' || S.phase === 'records'
      || S.phase === 'countdown' || S.phase === 'racing' || S.phase === 'paused' || S.phase === 'results');

  if (showWorld) {
    const focus = (S.phase === 'title')
      ? (v.cars.find((c) => c.position === 1) || v.cars[0])
      : v.player;
    if (focus) {
      const look = 0.22;
      const tx = focus.x + Math.cos(focus.angle) * (focus.speed || 0) * look;
      const ty = focus.y + Math.sin(focus.angle) * (focus.speed || 0) * look;
      updateCamera(cam, tx, ty, zoomFor(v.track), DT);
    }
    drawTrack(ctx, v.track, cam);
    effects.drawUnder(ctx, cam);
    const ghost = ghostPlayer.pose();
    if (ghost && (S.phase === 'racing' || S.phase === 'countdown')) {
      drawGhost(ctx, ghost, cam, { scale: carScale(v.track) });
    }
    const sc = carScale(v.track);
    const order = [...v.cars].sort((a, b) => (a.isPlayer ? -1 : b.isPlayer ? 1 : 0));
    for (const car of order) {
      // The player car draws ~1.5x larger at race zoom so it reads as
      // the hero car.
      drawCar(ctx, car, cam, { scale: car.isPlayer ? sc * 1.5 : sc });
    }
    // Name tags are a separate de-collided pass, racing phases only —
    // never under menu dims, so no label can leak through a panel.
    if (S.phase === 'countdown' || S.phase === 'racing' || S.phase === 'paused') {
      drawNameTags(ctx, v.cars, cam, { scale: sc });
    }
    effects.drawOver(ctx, cam, v.player);
  } else {
    // No race yet: paint the dusk backdrop alone (built once).
    if (!backdropTrack) {
      const def = currentTrackDef();
      backdropTrack = buildTrack(def.waypoints, { width: def.width || 46 });
      backdropTrack.name = def.name;
      backdropTrack.theme = def.theme;
      backdropTrack.decor = def.decor;
      backdropTrack.cornerNames = def.cornerNames;
    }
    drawTrack(ctx, backdropTrack, cam);
  }

  // HUD/countdown need a live player entry: after quitToTitle the game
  // has no entries, so guard here instead of throwing mid-frame.
  if ((S.phase === 'countdown' || S.phase === 'racing') && v && v.player) {
    drawSunsetBand(ctx);
    drawHUD(ctx, hudVM(v));
    // Briefing first, countdown numerals on top: the panel's bottom edge
    // (y~240) meets the numeral's top (y~235), and the numeral must stay
    // fully legible — drawing it after the panel keeps it in front
    // instead of clipped behind it.
    if (S.phase === 'countdown' && S.briefing) drawBriefing(ctx, S.briefing);
    if (S.phase === 'countdown' && v.countdownStep > 0) drawCountdown(ctx, v.countdownStep);
    else if (S.phase === 'countdown' && v.countdownStep === 0) drawCountdown(ctx, 0);
    // "GO!" holds for the first 0.7 s of racing: the countdown sequence
    // is 3/2/1 then racing, so step 0 never occurs during countdown and
    // the big GO would otherwise never render.
    else if (S.phase === 'racing' && v.raceTimeMs < 700) drawCountdown(ctx, 0);
  } else if (S.phase === 'paused' && v && v.player) {
    drawHUD(ctx, hudVM(v));
    drawPause(ctx, { menu: menus.pause, trackName: v.track.name || '', lap: Math.min((v.player.laps || 0) + 1, v.lapsTotal), totalLaps: v.lapsTotal, raceTime: v.raceTimeMs });
  } else if (S.phase === 'title') {
    drawTitle(ctx, { menu: menus.title, records: S.records, tracks: S.tracks, cars: S.cars });
  } else if (S.phase === 'select') {
    drawSelect(ctx, { menu: menus.select, tracks: S.tracks, trackIdx: S.trackIdx, cars: S.cars, carIdx: S.carIdx, records: S.records, mode: S.mode, priceOf, selectMsg: S.selectMsg });
  } else if (S.phase === 'garage') {
    drawGarage(ctx, { menu: menus.garage, cars: S.cars, carIdx: S.carIdx, records: S.records, upgrades: S.upgrades, carStats: carStats(currentCarDef()), shopMsg: S.shopMsg, upgradeIdx: S.upgradeIdx, priceOf });
  } else if (S.phase === 'results' && S.results) {
    drawResults(ctx, { results: S.results, analysis: S.analysis, records: S.records, menu: menus.results, newBest: S.newBest, champEventIdx: S.champEventIdx, champTotal: S.events.length, podiumLines: S.DATA.podiumLines });
  } else if (S.phase === 'records') {
    drawRecords(ctx, { menu: menus.records, records: S.records, tracks: S.tracks, cars: S.cars, events: S.events });
  }

  if (SELFTEST) shots.drawSelftestOverlay();
}

// ------------------------------------------------------------ loop
let last = performance.now();
let acc = 0;

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.25) dt = 0.25;
  acc += dt;
  let steps = 0;
  while (acc >= DT && steps < 5) {
    tick(DT);
    acc -= DT;
    steps++;
  }
  if (steps === 5) acc = 0;
  S.frames++;
  render();
}

function handleEvents() {
  if (!S.driver) return;
  for (const ev of S.driver.drainEvents()) {
    if (ev.type === 'lap') {
      sound.chime();
      effects.checkpointFlash();
      const v = S.driver.view();
      if (v) {
        S.toast = ev.lap >= v.lapsTotal ? 'FINISH!' : `LAP ${Math.min(ev.lap + 1, v.lapsTotal)}/${v.lapsTotal}`;
        S.toastUntilMs = v.raceTimeMs + 1600;
      }
    } else if (ev.type === 'go') {
      // No 'GO!' toast pill: the big GO numeral already announces it,
      // and the pill would sit on top of the numeral zone.
      sound.countBeep(true);
    } else if (ev.type === 'count') {
      sound.countBeep(false);
    } else if (ev.type === 'finish') {
      if (!S.resultsSeen) onRaceFinished();
    }
  }
}

function tick(dt) {
  if (!S.driver) return;
  const v = S.driver.view();
  if (S.phase === 'title') {
    // Demo race behind the title; restart if it ever ends.
    if (v && (v.phase === 'finished' || v.phase === 'title')) {
      if (v.phase === 'finished') startDemo();
      else S.driver.update(dt, {});
    }
  } else if (S.phase === 'countdown' || S.phase === 'racing') {
    const input = inputCtl.readInput();
    const before = v ? v.countdownStep : -1;
    // ?shot=race keeps the autopilot driving so the scene stays alive
    // and on the road for the screenshot.
    if (SHOT === 'race' && S.phase === 'racing') S.driver.autopilotTick(dt);
    else S.driver.update(dt, input);
    const v2 = S.driver.view();
    if (v2) {
      if (v2.phase === 'racing' && S.phase === 'countdown') S.phase = 'racing';
      if (v2.phase === 'countdown' && v2.countdownStep !== before && v2.countdownStep >= 0) {
        if (v2.countdownStep > 0) sound.countBeep(false);
      }
      // Corner min-speed tracking for post-race diagnosis (real data).
      if (v2.phase === 'racing' && v2.player) {
        shots.trackCorners(v2);
        // Skid + smoke while drifting / off-track.
        const p = v2.player;
        if (p.drifting && (p.speedKmh || 0) > 60) {
          // No skid marks on the sea: water holds no tyre marks.
          const sx = p.x - Math.cos(p.angle) * 8, sy = p.y - Math.sin(p.angle) * 8;
          if (!isWaterAt(v2.track, sx, sy)) effects.addSkid(sx, sy, p.angle);
          if (S.frames % 2 === 0) effects.addSmoke(p.x - Math.cos(p.angle) * 10, p.y - Math.sin(p.angle) * 10, p.vx, p.vy);
        }
        if (p.offTrack && (p.speedKmh || 0) > 40 && S.frames % 3 === 0) {
          effects.addSmoke(p.x, p.y, p.vx, p.vy);
        }
        ghostPlayer.update(dt);
        // Ghost replays one lap at a time: restart its clock at every
        // lap start so the ghost is visible from lap 1 and the gap is
        // always a same-lap comparison, never across laps.
        const curLap = v2.player ? (v2.player.laps || 0) : 0;
        if (S._ghostLap !== undefined && curLap !== S._ghostLap) ghostPlayer.t = 0;
        S._ghostLap = curLap;
        sound.engine(Math.min(1, (p.speedKmh || 0) / 260), true, !!p.drifting, currentCarDef().id);
        // Ghost gap (time attack only): player's elapsed time in the
        // current lap minus the ghost's elapsed time at the same point.
        // Positive = behind the ghost. Dead readout removed: null when
        // there is no ghost or the ghost has not started/finished.
        if (S.mode === 'timeattack' && ghostPlayer.hasGhost && ghostPlayer.data) {
          const samples = ghostPlayer.data.samples;
          const g0 = samples.length ? samples[0].t : 0;
          const lapStartMs = (v2.lapTimesMs || []).reduce((a, b) => a + b, 0);
          const playerLapMs = v2.raceTimeMs - lapStartMs;
          const ghostLapMs = ghostPlayer.t * 1000 - g0 * 1000;
          S.ghostGap = (ghostPlayer.pose() && ghostLapMs >= 0)
            ? Math.round(playerLapMs - ghostLapMs) : null;
        } else {
          S.ghostGap = null;
        }
      }
    }
    handleEvents();
  } else {
    sound.engine(0, false, false);
  }
  const vv = S.driver.view();
  effects.update(dt, vv && vv.player ? (vv.player.speedKmh || 0) : 0);
}

// ------------------------------------------------------------ boot
async function boot() {
  // Engine only: the real data tables + engine modules must load.
  // A load failure surfaces on the boot error screen (no silent fallback).
  const [dataMod, engineMod, aiMod, selftestMod] = await Promise.all([
    import('./data/index.js'),
    import('./engine/game.js'),
    import('./engine/ai.js'),
    import('./engine/selftest.js'),
  ]);
  const DATA = dataMod.DATA || dataMod;
  if (!DATA.tracks || !DATA.tracks.length || !DATA.cars || !DATA.cars.length
    || typeof engineMod.createGame !== 'function') {
    throw new Error('engine/data modules did not provide tracks, cars, or createGame');
  }
  S.DATA = DATA;
  S.tracks = DATA.tracks;
  S.cars = DATA.cars;
  S.drivers = DATA.aiDrivers || DATA.drivers || [];
  S.upgrades = DATA.upgrades || [];
  S.events = DATA.events || [];
  S.engine = {
    createGame: engineMod.createGame,
    createAI: aiMod.createAI,
    updateAI: aiMod.updateAI,
    runSelfTests: selftestMod.runSelfTests,
  };
  S.driver = makeEngineDriver(S);
  normalizeRecords();
  if (SELFTEST) {
    startDemo();
    shots.runSelftest();
    requestAnimationFrame(frame);
    return;
  }
  startDemo();
  if (SHOT) shots.applyShot(SHOT);
  else sound.startMusic();
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error('DUSKLINE boot failed', err);
  ctx.fillStyle = '#1c1026';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#ff8a8a';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DUSKLINE failed to start — see console', W / 2, H / 2);
});
