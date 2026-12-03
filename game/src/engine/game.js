// game.js — DUSKLINE GRAND PRIX
// Game orchestration: state machine, race setup, per-tick updates,
// positions, elimination format, time-attack ghosts, results.
//
// Pure logic — NO rendering, NO DOM. The presentation builder's main.js
// calls createGame(DATA), startRace(...), update(dt, input) every frame
// and reads getSnapshot() to draw. Fixed timestep (1/60) internally, so
// replays and ghosts are stable regardless of frame rate.

import { buildTrack, sampleAngle, trackWidthAt } from './track.js';
import { makeRace } from './race.js';
import { createCar, stepCar, respawnCar } from './physics.js';
import { createAI, updateAI } from './ai.js';
import { wrapIndex, clamp01 } from '../util.js';

export const FIXED_DT = 1 / 60;
const COUNTDOWN_SECONDS = 3.0;
const RESPAWN_STUCK_SECONDS = 3.5;
const COLLISION_RADIUS = 12; // world units: car bodies are ~24 long

function pick(list, id) {
  if (!Array.isArray(list) || list.length === 0) return null;
  if (id == null) return list[0];
  // No silent fallback: an unknown id is a miss, not the first entry.
  return list.find((e) => e.id === id) || null;
}

// Apply upgrades to a car definition (returns a fresh def).
// Additive bonuses only (the UPGRADES table's stacked level bonuses):
// { topSpeedBonus (km/h), accelBonus, gripBonus, driftBonus } — an
// array of such objects is summed first.
export function applyUpgrades(carDef, upgrades) {
  if (!upgrades) return { ...carDef };
  const list = Array.isArray(upgrades) ? upgrades : [upgrades];
  const out = { ...carDef };
  const bonus = { topSpeedBonus: 0, accelBonus: 0, gripBonus: 0, driftBonus: 0 };
  let hasBonus = false;
  for (const u of list) {
    if (!u) continue;
    for (const k of Object.keys(bonus)) {
      if (Number.isFinite(u[k])) { bonus[k] += u[k]; hasBonus = true; }
    }
  }
  if (hasBonus) {
    out.topSpeed = (out.topSpeed || 200) + bonus.topSpeedBonus;
    out.accel = clamp01((out.accel ?? 0.5) + bonus.accelBonus);
    out.grip = clamp01((out.grip ?? 0.5) + bonus.gripBonus);
    out.drift = clamp01((out.drift ?? 0.5) + bonus.driftBonus);
  }
  return out;
}

// Map an event's format to an engine mode.
// Formats (data/events.js): sprint, grandprix, timeattack, elimination.
// FREE_DRIVE has no format but laps: Infinity.
function modeFromEvent(ev) {
  if (!ev) return 'race';
  if (ev.mode) return ev.mode;
  if (ev.format === 'timeattack') return 'timeattack';
  if (ev.format === 'elimination' || ev.elimination) return 'elimination';
  if (ev.format === 'freedrive' || ev.format === 'free'
    || ev.freeDrive || ev.id === 'free' || ev.laps === Infinity) return 'freedrive';
  return 'race';
}

// DATA: { tracks, cars, events, drivers } — lower-case keys only.
// opts: { trackWidth } — override the drivable road width (default 46);
// pass the width the renderer draws so off-track detection matches the
// visible asphalt. Track defs may also carry their own `width`.
export function createGame(DATA, opts = {}) {
  const data = DATA || {};
  const tracks = data.tracks || [];
  const cars = data.cars || [];
  // The free-drive event lives outside EVENTS (data.freeDrive), so merge
  // it in for id lookups — startRace('free') must find it.
  const events = [
    ...(data.events || []),
    ...(data.freeDrive ? [data.freeDrive] : []),
  ];
  const drivers = data.drivers || data.aiDrivers || [];

  const game = {
    data,
    tracks,
    cars,
    events,
    drivers,
    state: 'title', // title | countdown | racing | paused | finished
    mode: 'race',   // race | elimination | timeattack | freedrive
    event: null,
    track: null,
    trackDef: null,
    lapsTotal: 3,
    raceTime: 0,
    countdownT: 0,
    entries: [],    // one per car on the grid
    playerIndex: 0,
    results: null,
    finishStatus: null, // finished | eliminated
    eventsLog: [],
    ghost: { recording: [], bestLapGhost: [], bestLap: null },
    demo: false,
    trackWidth: opts.trackWidth || null,
    _pausedFrom: null,
    _maxLapSeen: 0, // highest lap number any car has completed (elimination gate)
    _progressMark: null, // { t, total } — stall detection for auto-respawn

    // --- setup ----------------------------------------------------------
    _log(type, payload) {
      this.eventsLog.push({ type, t: this.raceTime, ...payload });
      if (this.eventsLog.length > 60) this.eventsLog.shift();
    },

    _resolveTrack(event) {
      if (event && event.waypoints) return event;
      if (event && event.track) return event.track;
      if (event && event.trackId) {
        return pick(tracks, event.trackId) || tracks[0] || null;
      }
      return tracks[0] || null;
    },

    _gridSpot(i, count) {
      // Grid slots behind the start/finish line, staggered left/right.
      const n = this.track.points.length;
      const idx = wrapIndex(n - 10 - i * 5, n);
      const p = this.track.points[idx];
      const angle = sampleAngle(this.track, idx);
      const side = i % 2 === 0 ? -1 : 1;
      const lat = side * trackWidthAt(this.track, idx) * 0.22;
      const nx = -Math.sin(angle);
      const ny = Math.cos(angle);
      return { x: p.x + nx * lat, y: p.y + ny * lat, angle };
    },

    _makeEntry({ id, name, color, carDef, driverDef, isPlayer }) {
      const spot = this._gridSpot(this.entries.length, 6);
      const car = createCar(carDef, spot.x, spot.y, spot.angle);
      const race = makeRace(this.track, 8);
      race.respawnTo(spot.x, spot.y);
      // Championship progression: later events run faster AI.
      let def = driverDef;
      if (!isPlayer && this._skillBoost) {
        def = { ...driverDef, skill: Math.min(1, (driverDef.skill ?? 0.5) + this._skillBoost) };
      }
      // Pass the entry's car in: the AI must steer the car the game
      // steps, not a private copy.
      const ai = isPlayer ? null : createAI(def, carDef, this.track, car);
      if (ai) ai.place(spot.x, spot.y, spot.angle);
      return {
        id, name, color: color || '#ffffff',
        isPlayer: !!isPlayer,
        carDef, driverDef: def || null,
        car, race, ai,
        lapTimes: [],
        lapStart: 0,
        finished: false,
        finishTime: null,
        eliminated: false,
        eliminatedAt: null,
        topSpeedKmh: 0,
        offTrackTime: 0,
        _stuckTime: 0,
      };
    },

    _setupRace(trackDef, playerCarDef, aiCarDefs, driverDefs) {
      this.trackDef = trackDef;
      this.track = buildTrack(trackDef.waypoints, {
        width: trackDef.width || this.trackWidth || 46,
      });
      this.entries = [];
      this.raceTime = 0;
      this.results = null;
      this.finishStatus = null;
      this.eventsLog = [];
      this._maxLapSeen = 0;
      this._progressMark = null;
      this.ghost = { recording: [], bestLapGhost: [], bestLap: null };
      // Grid order: the player starts mid-grid in single races
      // (slot 3, 0-based) so the lead is contested from the lights;
      // championship keeps the pole slot.
      const total = 1 + aiCarDefs.length;
      const slot = Math.min(this._playerSlot || 0, total - 1);
      const specs = [];
      for (let i = 0; i < total; i++) specs.push(i === slot ? { player: true } : { ai: i < slot ? i : i - 1 });
      for (const spec of specs) {
        if (spec.player) {
          this.entries.push(this._makeEntry({
            id: 'player', name: 'You', color: playerCarDef.color || '#ffd23e',
            carDef: playerCarDef, driverDef: null, isPlayer: true,
          }));
          this.playerIndex = this.entries.length - 1;
        } else {
          const i = spec.ai;
          const d = driverDefs[i % Math.max(1, driverDefs.length)] || {};
          this.entries.push(this._makeEntry({
            id: d.id || `ai-${i + 1}`, name: d.name || `Driver ${i + 1}`,
            color: aiCarDefs[i].color || '#88aaff',
            carDef: aiCarDefs[i], driverDef: d, isPlayer: false,
          }));
        }
      }
    },

    // --- public: modes ----------------------------------------------------
    // Attract-mode demo behind the title screen: six AI cars circulate.
    startDemo() {
      const trackDef = tracks[0];
      if (!trackDef) return false;
      this.mode = 'race';
      this.event = null;
      this.demo = true;
      this._skillBoost = 0;
      this._playerSlot = 0;
      const carDefs = [];
      for (let i = 0; i < 6; i++) {
        carDefs.push(cars[i % Math.max(1, cars.length)]);
      }
      this._setupRace(trackDef, carDefs[0], carDefs.slice(1), drivers);
      // Demo is AI-only: the "player" slot is driven by a driver too.
      const playerEntry = this.entries[0];
      playerEntry.isPlayer = false;
      playerEntry.ai = createAI(drivers[0], playerEntry.carDef, this.track, playerEntry.car);
      playerEntry.ai.place(playerEntry.car.x, playerEntry.car.y, playerEntry.car.angle);
      this.state = 'title';
      return true;
    },

    // Start a race. event may be an event object or an event id.
    // carId picks the player's car (id or car object); upgrades are
    // additive bonuses (see applyUpgrades).
    startRace(event, carId, upgrades) {
      const ev = typeof event === 'string'
        ? pick(events, event)
        : (event || events[0] || null);
      if (!ev) return false;
      const trackDef = this._resolveTrack(ev);
      if (!trackDef) return false;
      this.event = ev;
      this.demo = false;
      this.mode = modeFromEvent(ev);
      this.lapsTotal = this.mode === 'freedrive' ? Infinity : (ev.laps || 3);
      // Championship progression: later events run faster AI
      // (+0.02 skill per event, capped at +0.20).
      this._skillBoost = ev.skillBoost || 0;
      // Single races start the player mid-grid (slot 3); championship,
      // time attack and free drive keep the pole / solo slot.
      this._playerSlot = (this.mode === 'race' && !ev.championship) ? 3 : 0;

      const playerDef = applyUpgrades(
        (carId && typeof carId === 'object') ? carId
          : (pick(cars, carId) || cars[0]),
        upgrades,
      );
      // AI cars: honour each driver's preferred carId when it is free,
      // otherwise take the next unused car from the pool.
      // Time attack and free drive are solo: no AI on the grid.
      const allCars = cars.length ? cars : [playerDef];
      const used = new Set([playerDef.id]);
      const aiCount = (this.mode === 'timeattack' || this.mode === 'freedrive') ? 0 : 5;
      const aiCarDefs = [];
      for (let i = 0; i < aiCount; i++) {
        const d = drivers[i % Math.max(1, drivers.length)] || {};
        let choice = d.carId ? pick(allCars, d.carId) : null;
        if (!choice || used.has(choice.id)) {
          choice = allCars.find((c) => !used.has(c.id)) || allCars[0];
        }
        used.add(choice.id);
        aiCarDefs.push(choice);
      }
      this._setupRace(trackDef, playerDef, aiCarDefs, drivers);
      this.countdownT = COUNTDOWN_SECONDS;
      this.state = 'countdown';
      return true;
    },

    // Free drive: no laps, no finish, no elimination — just drive the
    // circuit. Convenience wrapper over startRace with a synthetic event.
    startFreeDrive(carId, upgrades) {
      const trackDef = tracks[0];
      if (!trackDef) return false;
      return this.startRace(
        { id: 'freedrive', name: 'Free Drive', trackId: trackDef.id, mode: 'freedrive' },
        carId, upgrades,
      );
    },

    pause() {
      if (this.state === 'racing' || this.state === 'countdown') {
        this._pausedFrom = this.state;
        this.state = 'paused';
      }
    },

    resume() {
      if (this.state === 'paused') this.state = this._pausedFrom || 'racing';
    },

    togglePause() {
      if (this.state === 'paused') this.resume();
      else this.pause();
    },

    quitToTitle() {
      this.state = 'title';
      this.entries = [];
      this.results = null;
      this.demo = false;
    },

    respawnPlayer() {
      const p = this.entries[this.playerIndex];
      if (!p) return;
      const idx = p.race.lastIdx;
      respawnCar(p.car, this.track, idx);
      p.race.respawnTo(p.car.x, p.car.y);
      p._stuckTime = 0;
      this._progressMark = null;
    },

    // --- per-tick update ----------------------------------------------------
    // dt: seconds since last frame. input: { up, down, left, right, brake,
    // respawn }. During countdown / title the input is ignored for the
    // player; AI cars still drive in demo mode.
    update(dt, input) {
      if (this.state === 'paused' || this.state === 'finished') return;
      const clamped = Math.min(Math.max(dt || 0, 0), 0.1);
      if (this.state === 'countdown') {
        this.countdownT -= clamped;
        if (this.countdownT <= 0) {
          this.countdownT = 0;
          this.state = 'racing';
          this._log('go', {});
        }
        return;
      }
      if (this.state === 'title') {
        if (this.demo) this._step(clamped, null);
        return;
      }
      if (this.state === 'racing') this._step(clamped, input || {});
    },

    _step(dt, input) {
      // Fixed-timestep substeps so physics is frame-rate independent.
      const steps = Math.max(1, Math.ceil(dt / FIXED_DT));
      const h = dt / steps;
      for (let s = 0; s < steps; s++) this._substep(h, input);
    },

    _substep(dt, input) {
      this.raceTime += dt;
      const player = this.entries[this.playerIndex];
      const playerProgress = player ? player.race.total() : 0;

      // Manual respawn (R key / button) — only while racing.
      if (input && input.respawn && this.state === 'racing') {
        this.respawnPlayer();
      }

      for (const e of this.entries) {
        if (e.finished || e.eliminated) continue;
        if (e.isPlayer) {
          if (this.state === 'racing') stepCar(e.car, input || {}, dt, this.track);
        } else if (e.ai) {
          // Lateral avoidance: a rival alongside ahead — give it room.
          this._setAvoidance(e);
          const aiInput = updateAI(e.ai, dt, this.demo ? null : playerProgress);
          stepCar(e.car, aiInput, dt, this.track);
        }
        if (e.car.speedKmh > e.topSpeedKmh) e.topSpeedKmh = e.car.speedKmh;
        if (e.car.offTrack) e.offTrackTime += dt;
      }

      // Car-car collision: circle push-apart + speed exchange, so cars
      // can no longer drive through each other.
      this._collideCars();

      // Lap machines + events.
      for (const e of this.entries) {
        if (e.finished || e.eliminated) continue;
        const ev = e.race.update(e.car.x, e.car.y, e.car.forwardSpeed, e.car.angle);
        if (ev.lap) this._onLap(e, ev.lap);
        if (ev.wrongWay && e.isPlayer) this._log('wrongWay', { carId: e.id });
      }

      // Time-attack ghost: record the player's position every tick of
      // the current lap; keep the recording of the best lap only.
      // Timestamps are LAP-RELATIVE (t - lapStart) so a lap-2/3 best lap
      // replays from the start of the lap instead of ~100 s in.
      if (this.mode === 'timeattack' && player && !player.finished && !player.eliminated) {
        this.ghost.recording.push({
          x: player.car.x, y: player.car.y, angle: player.car.angle, t: this.raceTime - player.lapStart,
        });
      }

      // Auto-respawn: stuck off-track at a crawl for a few seconds, OR
      // lap progress stalled for ~4 s (e.g. wedged off-track at speed
      // but driving away from the circuit, so the old crawl check never
      // fired). Either way the car goes back on the line.
      if (player && this.state === 'racing' && !player.finished && !player.eliminated) {
        if (player.car.offTrack && player.car.speed < 1.5) {
          player._stuckTime += dt;
          if (player._stuckTime > RESPAWN_STUCK_SECONDS) this.respawnPlayer();
        } else {
          player._stuckTime = 0;
        }
        const total = player.race.total();
        if (!this._progressMark) {
          this._progressMark = { t: this.raceTime, total };
        } else if (this.raceTime - this._progressMark.t >= 4) {
          if (total - this._progressMark.total < 8 && this.raceTime > 6) {
            this.respawnPlayer();
          }
          this._progressMark = { t: this.raceTime, total };
        }
      }

      if (this.demo) return;

      // Finish: player completes the race distance.
      if (player && !player.finished && !player.eliminated
        && player.race.laps >= this.lapsTotal) {
        this._finishCar(player);
        this._finishRace('finished');
      }
    },

    // --- car-car collision helpers ---------------------------------------
    // Circle collision between race entries: push overlapping cars apart
    // and exchange part of their closing speed along the contact normal.
    _collideCars() {
      const es = this.entries;
      const minD = COLLISION_RADIUS * 2;
      for (let i = 0; i < es.length; i++) {
        const a = es[i];
        if (a.finished || a.eliminated) continue;
        for (let j = i + 1; j < es.length; j++) {
          const b = es[j];
          if (b.finished || b.eliminated) continue;
          const dx = b.car.x - a.car.x;
          const dy = b.car.y - a.car.y;
          const d2 = dx * dx + dy * dy;
          if (d2 >= minD * minD || d2 === 0) continue;
          const d = Math.sqrt(d2);
          const nx = dx / d, ny = dy / d;
          const overlap = (minD - d) / 2;
          a.car.x -= nx * overlap; a.car.y -= ny * overlap;
          b.car.x += nx * overlap; b.car.y += ny * overlap;
          // Exchange the closing speed along the normal (damped).
          const rvx = a.car.vx - b.car.vx;
          const rvy = a.car.vy - b.car.vy;
          const vn = rvx * nx + rvy * ny;
          if (vn > 0) {
            const imp = vn * 0.6;
            a.car.vx -= imp * nx; a.car.vy -= imp * ny;
            b.car.vx += imp * nx; b.car.vy += imp * ny;
          }
          for (const e of [a, b]) {
            e.car.speed = Math.hypot(e.car.vx, e.car.vy);
            e.car.speedKmh = e.car.speed * 3.6;
          }
        }
      }
    },

    // Tell an AI entry to steer away from a rival alongside ahead.
    // A stopped/slow car ahead gets a WIDE berth (mag 0.85): the old
    // 0.45 offset left the AI riding the player's bumper and shoving it
    // instead of passing, blocking the player's reverse.
    _setAvoidance(e) {
      if (!e.ai) return;
      const fx = Math.cos(e.car.angle), fy = Math.sin(e.car.angle);
      for (const o of this.entries) {
        if (o === e || o.finished || o.eliminated) continue;
        const dx = o.car.x - e.car.x, dy = o.car.y - e.car.y;
        const fwd = dx * fx + dy * fy;
        const lat = -dx * fy + dy * fx;
        // A stopped/slow car — or one reversing toward us — gets a wide
        // berth. (A reversing player is not "slow" by speedKmh, which is
        // a magnitude, but it is closing on us; the old check let the AI
        // ride straight into it and shove it forward, which also
        // cleared the player's wrong-way flag mid-reverse.)
        const slow = (o.car.speedKmh || 0) < 12 || (o.car.forwardSpeed || 0) < -1;
        if (slow && fwd > 0 && fwd < 50 && Math.abs(lat) < 30) {
          e.ai.avoid = { side: lat > 0 ? -1 : 1, until: e.ai.time + 1.2, mag: 0.85 };
          return;
        }
        if (fwd > 0 && fwd < 60 && Math.abs(lat) < 24) {
          e.ai.avoid = { side: lat > 0 ? -1 : 1, until: e.ai.time + 0.8, mag: 0.45 };
          return;
        }
      }
    },

    _onLap(e, lapNumber) {
      const lapTime = this.raceTime - e.lapStart;
      e.lapTimes.push(lapTime);
      e.lapStart = this.raceTime;
      this._log('lap', { carId: e.id, lap: lapNumber, time: lapTime });

      // Ghost: a faster lap replaces the stored best-lap ghost.
      if (e.isPlayer && this.mode === 'timeattack') {
        if (this.ghost.bestLap == null || lapTime < this.ghost.bestLap) {
          this.ghost.bestLap = lapTime;
          this.ghost.bestLapGhost = this.ghost.recording;
        }
        this.ghost.recording = [];
      }

      // Elimination format: at most ONE car per lap number. The first
      // car to complete a new lap triggers the drop; every other car
      // completing that same lap triggers nothing — otherwise all five
      // AI are gone within seconds of lap 1 and laps 2-5 are a solo drive.
      if (this.mode === 'elimination' && lapNumber < this.lapsTotal
        && lapNumber > this._maxLapSeen) {
        this._maxLapSeen = lapNumber;
        this._eliminateLast();
      } else if (lapNumber > this._maxLapSeen) {
        this._maxLapSeen = lapNumber;
      }

      // AI cars finishing the distance are recorded; the race ends on
      // the player's result.
      if (!e.isPlayer && e.race.laps >= this.lapsTotal) {
        this._finishCar(e);
      }
    },

    _eliminateLast() {
      const active = this.entries.filter((e) => !e.finished && !e.eliminated);
      if (active.length <= 1) return;
      let last = active[0];
      for (const e of active) {
        if (e.race.total() < last.race.total()) last = e;
      }
      last.eliminated = true;
      last.eliminatedAt = this.raceTime;
      this._log('eliminated', { carId: last.id, name: last.name });
      if (last.isPlayer) this._finishRace('eliminated');
    },

    _finishCar(e) {
      e.finished = true;
      e.finishTime = this.raceTime;
      this._log('finished', { carId: e.id, time: this.raceTime });
    },

    _finishRace(status) {
      this.finishStatus = status;
      this.state = 'finished';
      this.results = this._buildResults();
      this._log('raceFinished', { status });
    },

    _buildResults() {
      const positions = this.getPositions();
      const player = this.entries[this.playerIndex];
      const bestLap = player && player.lapTimes.length
        ? Math.min(...player.lapTimes) : null;
      return {
        status: this.finishStatus,
        positions,
        finishOrder: positions.map((p) => p.id),
        lapTimes: player ? [...player.lapTimes] : [],
        bestLap,
        topSpeed: player ? player.topSpeedKmh : 0,
        offTrackTime: player ? player.offTrackTime : 0,
        raceTime: this.raceTime,
        event: this.event ? (this.event.name || this.event.id) : null,
        track: this.trackDef ? (this.trackDef.name || this.trackDef.id) : null,
      };
    },

    // --- standings ----------------------------------------------------------
    // Rank: finished cars first (by finish time), then active cars by
    // total progress, then eliminated cars by total progress.
    getPositions() {
      const rows = this.entries.map((e) => ({
        id: e.id,
        name: e.name,
        isPlayer: e.isPlayer,
        color: e.color,
        laps: e.race.laps,
        lapFraction: e.race.lapFraction(),
        totalProgress: e.race.total(),
        wrongWay: e.race.wrongWay,
        finished: e.finished,
        finishTime: e.finishTime,
        eliminated: e.eliminated,
        speedKmh: e.car.speedKmh,
      }));
      rows.sort((a, b) => {
        if (a.finished !== b.finished) return a.finished ? -1 : 1;
        if (a.finished && b.finished) return a.finishTime - b.finishTime;
        if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
        return b.totalProgress - a.totalProgress;
      });
      rows.forEach((r, i) => { r.position = i + 1; });
      return rows;
    },

    // --- snapshot for the renderer -------------------------------------------
    getSnapshot() {
      const player = this.entries[this.playerIndex];
      return {
        state: this.state,
        mode: this.mode,
        demo: this.demo,
        countdown: this.state === 'countdown'
          ? Math.ceil(this.countdownT) : 0,
        countdownT: this.countdownT,
        raceTime: this.raceTime,
        lapsTotal: this.lapsTotal === Infinity ? 0 : this.lapsTotal,
        trackWidth: this.track ? this.track.width : null,
        wrongWay: player ? player.race.wrongWay : false,
        lapTimes: player ? [...player.lapTimes] : [],
        bestLap: this.ghost.bestLap,
        topSpeed: player ? player.topSpeedKmh : 0,
        offTrackTime: player ? player.offTrackTime : 0,
        positions: this.getPositions(),
        results: this.results,
        ghost: this.ghost.bestLapGhost,
        cars: this.entries.map((e) => ({
          id: e.id,
          name: e.name,
          isPlayer: e.isPlayer,
          color: e.color,
          x: e.car.x,
          y: e.car.y,
          angle: e.car.angle,
          speedKmh: e.car.speedKmh,
          offTrack: e.car.offTrack,
          drifting: e.car.drifting,
          laps: e.race.laps,
          lapFraction: e.race.lapFraction(),
          finished: e.finished,
          eliminated: e.eliminated,
        })),
      };
    },
  };

  return game;
}
