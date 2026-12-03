// driver.js — DUSKLINE GRAND PRIX
// The real-engine race driver: owns the engine game instance, turns
// its snapshots into the view the renderer consumes, and builds race
// results. One job: drive a race. Created by main.js boot().

import { getCorners } from './render/track.js';
import { ownedUpgradeBonuses } from './meta/records.js';

// Pick the event for a mode + track (championship follows the chain).
function pickEvent(S, mode, trackId) {
  if (mode === 'championship') {
    const idx = S.champEventIdx ?? Math.min(S.records.nextEventIdx || 0, S.events.length - 1);
    const ev = S.events[idx] || S.events[0];
    // Championship progression: later events run faster AI
    // (+0.02 skill per event, capped at +0.20).
    return { ...ev, championship: true, skillBoost: Math.min(0.2, idx * 0.02) };
  }
  const format = mode === 'timeattack' ? 'timeattack' : 'sprint';
  return S.events.find((e) => e.trackId === trackId && e.format === format)
    || S.events.find((e) => e.trackId === trackId)
    || { id: `pick-${trackId}`, name: 'Sprint', trackId, format: 'sprint', laps: 3, opponents: format === 'timeattack' ? 0 : 5, credits: 300 };
}

// --- real engine driver ---------------------------------------------------
export function makeEngineDriver(S) {
  const { createGame, createAI, updateAI } = S.engine;
  const game = createGame(S.DATA, { trackWidth: 46 });
  let eventQueue = [];
  let logCursor = 0;
  let autopilot = null;
  let finishedNotified = false;

  function pollEvents() {
    const log = game.eventsLog || [];
    for (; logCursor < log.length; logCursor++) {
      const e = log[logCursor];
      if (e.type === 'lap' && e.carId === 'player') eventQueue.push({ type: 'lap', lap: e.lap, time: e.time });
      else if (e.type === 'go') eventQueue.push({ type: 'go' });
      else if (e.type === 'wrongWay') eventQueue.push({ type: 'wrongWay' });
      else if (e.type === 'raceFinished') eventQueue.push({ type: 'finish' });
      else if (e.type === 'eliminated' && e.carId === 'player') eventQueue.push({ type: 'eliminated' });
    }
  }

  function enrichCars(snap) {
    const byId = new Map(game.entries.map((e) => [e.id, e]));
    return snap.cars.map((c) => {
      const entry = byId.get(c.id);
      const def = entry ? entry.carDef : {};
      return {
        ...c,
        shape: def.shape || 'wedge',
        accent: def.accent || '#ffffff',
        drift: !!c.drifting,
        brake: entry ? !!entry.car.braking : false,
        speed: (c.speedKmh || 0) / 3.6,
        vx: entry ? entry.car.vx : 0,
        vy: entry ? entry.car.vy : 0,
        position: (snap.positions.find((p) => p.id === c.id) || {}).position || 1,
      };
    });
  }

  function view() {
    const snap = game.getSnapshot();
    const cars = enrichCars(snap);
    const player = cars.find((c) => c.isPlayer) || cars[0];
    const posRow = snap.positions.find((p) => p.isPlayer) || {};
    const lapTimesMs = (snap.lapTimes || []).map((t) => t * 1000);
    const bestLapMs = lapTimesMs.length ? Math.min(...lapTimesMs) : null;
    const track = game.track || { points: [], length: 0, width: 46 };
    if (game.trackDef) {
      track.name = game.trackDef.name;
      track.id = game.trackDef.id;
      track.theme = game.trackDef.theme;
      track.decor = game.trackDef.decor;
      track.cornerNames = game.trackDef.cornerNames;
    }
    return {
      phase: snap.state,
      mode: snap.mode,
      demo: snap.demo,
      track,
      cars,
      player,
      raceTimeMs: snap.raceTime * 1000,
      lapsTotal: snap.lapsTotal ?? 3, // 0 = free drive (no laps); never `|| 3`, which would erase the 0
      countdownStep: snap.countdown,
      wrongWay: !!snap.wrongWay,
      eliminated: !!(posRow.eliminated),
      lapTimesMs,
      bestLapMs,
      lastLapMs: lapTimesMs.length ? lapTimesMs[lapTimesMs.length - 1] : null,
      topSpeedKmh: snap.topSpeed || 0,
      offTrackTimeS: snap.offTrackTime || 0,
      positions: snap.positions,
      results: game.results,
      ghost: snap.ghost,
    };
  }

  function buildResults() {
    const r = game.results;
    const v = view();
    const playerEntry = game.entries[game.playerIndex];
    const lapTimesMs = (r.lapTimes || []).map((t) => t * 1000);
    const bestLapMs = r.bestLap !== null && r.bestLap !== undefined ? r.bestLap * 1000 : null;
    // Projected finishes: the race ends when the player finishes, so
    // trailing AI get a projected time/gap (remaining distance at
    // current speed) instead of a "DNF" wall. DNF is reserved for cars
    // that were actually eliminated/retired.
    const n = v.track.points.length || 1;
    const spacing = (v.track.length || 1) / n;
    const lapsTotal = v.lapsTotal ?? 3;
    const nowMs = (r.raceTime || 0) * 1000;
    const winnerTime = (r.positions || []).find((p) => p.finishTime !== null && p.finishTime !== undefined);
    const winnerMs = winnerTime ? winnerTime.finishTime * 1000 : null;
    const positions = (r.positions || []).map((p, i) => {
      const entry = game.entries.find((e) => e.id === p.id);
      const entryBest = entry && entry.lapTimes.length ? Math.min(...entry.lapTimes) * 1000 : null;
      const totalTime = p.finishTime !== null && p.finishTime !== undefined ? p.finishTime * 1000 : null;
      let projectedTime = null;
      if (totalTime === null && !p.eliminated) {
        // ONE gap convention: every unfinished car gets a projected
        // time in seconds — never "+N Lap". A near-stationary car gets
        // a crawl-speed floor (8 m/s) so it always projects instead of
        // falling through to the lap branch.
        const remaining = Math.max(1, lapsTotal * n - (p.totalProgress || 0));
        const speedMs = Math.max(8, (p.speedKmh || 0) / 3.6);
        const samplesPerSec = speedMs / spacing;
        projectedTime = nowMs + (remaining / samplesPerSec) * 1000;
      }
      return {
        pos: i + 1, name: p.name, color: p.color, isPlayer: p.isPlayer,
        driverId: p.id,
        shape: entry ? entry.carDef.shape : 'wedge',
        accent: entry ? entry.carDef.accent : '#ffffff',
        bestLap: entryBest, totalTime, projectedTime,
        gapMs: projectedTime !== null && winnerMs !== null ? projectedTime - winnerMs : null,
        lapsBehind: Math.max(0, lapsTotal - (p.laps || 0)),
        finished: !!p.finished, eliminated: !!p.eliminated,
      };
    });
    const myPos = (positions.find((p) => p.isPlayer) || {}).pos || 6;
    const ev = game.event || {};
    const baseCredits = ev.credits || 300;
    const credits = myPos === 1 ? baseCredits : myPos === 2 ? Math.round(baseCredits * 0.6)
      : myPos === 3 ? Math.round(baseCredits * 0.4) : Math.round(baseCredits * 0.25);
    return {
      positions,
      lapTimes: lapTimesMs,
      bestLap: bestLapMs,
      topSpeedKmh: r.topSpeed || 0,
      offTrackTime: r.offTrackTime || 0,
      raceTime: (r.raceTime || 0) * 1000,
      credits,
      cornerMinKmh: { ...S.cornerMinKmh },
      corners: v.track.points.length ? getCorners(v.track) : [],
      trackName: v.track.name || r.track || 'Unknown Circuit',
      trackId: v.track.id || (game.trackDef && game.trackDef.id) || '',
      carId: playerEntry ? playerEntry.carDef.id : '',
      mode: S.mode,
      status: r.status,
      lapsTotal,
    };
  }

  return {
    kind: 'engine',
    game,
    raceSeq: 0,
    startDemo() {
      game.startDemo();
      logCursor = (game.eventsLog || []).length;
      autopilot = null;
      finishedNotified = false;
    },
    startRace({ mode, trackDef, carDef, event, laps }) {
      const bonuses = ownedUpgradeBonuses(S.records, S.upgrades);
      this.raceSeq = (this.raceSeq || 0) + 1;
      if (mode === 'freedrive') {
        game.startFreeDrive(carDef.id, bonuses);
      } else {
        let ev = event || pickEvent(S, mode, trackDef.id);
        if (laps && ev) ev = { ...ev, laps };
        game.startRace(ev, carDef.id, bonuses);
      }
      logCursor = 0;
      eventQueue = [];
      autopilot = null;
      finishedNotified = false;
      S.cornerMinKmh = {};
      // Autopilot brain for the player slot (fast-forward + shots).
      const entry = game.entries[game.playerIndex];
      if (entry) {
        autopilot = createAI(
          { id: 'autopilot', name: 'Autopilot', skill: 0.95, aggression: 0.6 },
          entry.carDef, game.track, entry.car,
        );
        autopilot.place(entry.car.x, entry.car.y, entry.car.angle);
      }
    },
    update(dt, input) {
      pollEvents();
      const engInput = {
        up: !!input.up, down: !!input.down,
        left: !!input.left, right: !!input.right,
        brake: !!input.drift,
      };
      game.update(dt, engInput);
      pollEvents();
      if (game.state === 'finished' && !finishedNotified) {
        finishedNotified = true;
        eventQueue.push({ type: 'finish' });
      }
    },
    autopilotTick(dt) {
      const entry = game.entries[game.playerIndex];
      if (!entry || !autopilot || !game.track) return;
      const inp = updateAI(autopilot, dt, entry.race.total());
      // Throttle lift: the results scene eases off on the final lap
      // (liftFrac of each 3 s window with the throttle cut). Skill alone
      // cannot slow the car — the pace multiplier never binds, the car
      // is always corner- or acceleration-limited — so the lift is the
      // lever that genuinely changes the lap time.
      if (autopilot.liftFrac) {
        this._liftPhase = (((this._liftPhase || 0) + dt) % 3);
        if (this._liftPhase < 3 * autopilot.liftFrac) inp.up = false;
      }
      game.update(dt, inp);
      pollEvents();
      if (game.state === 'finished' && !finishedNotified) {
        finishedNotified = true;
        eventQueue.push({ type: 'finish' });
      }
    },
    pause() { game.pause(); },
    resume() { game.resume(); },
    // Lift the autopilot's throttle for a fraction of the time (results
    // scene: ease off on the final lap so it is genuinely slower than
    // lap 2). 0 = full throttle.
    setAutopilotLift(frac) {
      if (autopilot) autopilot.liftFrac = Math.min(1, Math.max(0, frac));
    },
    respawn() { game.respawnPlayer(); },
    quitToTitle() { game.quitToTitle(); },
    drainEvents() { const q = eventQueue; eventQueue = []; return q; },
    view,
    buildResults,
    playerSampleIdx() {
      const entry = game.entries[game.playerIndex];
      return entry ? entry.race.lastIdx : 0;
    },
    ghostSamples() {
      const g = game.ghost || {};
      return g.bestLapGhost && g.bestLapGhost.length ? g.bestLapGhost : null;
    },
    isFinished() { return game.state === 'finished'; },
  };
}
