// race.js — DUSKLINE GRAND PRIX
// Checkpoint-gated lap state machine.
//
// Gates are sample indices dividing the loop into equal sectors; gate 0 is
// the start/finish line. A lap counts ONLY when gate 0 is crossed while
// every other gate has been passed in order since the last lap — crossing
// the line alone, or teleporting across it, never counts.
//
// Also tracks wrong-way driving (sustained backward travel) and lap
// fraction (monotone progress within the current lap). Pure logic, no DOM.

import { nearestSample, nearestSampleFull, sampleAngle } from './track.js';
import { wrapIndex, angleDiff } from '../util.js';

// Make a lap state machine for one car on a track.
// gateCount: number of checkpoint gates (default 8, gate 0 = start/finish).
export function makeRace(track, gateCount = 8) {
  const n = track.points.length;
  const gates = [];
  for (let g = 0; g < gateCount; g++) {
    gates.push(Math.floor((g / gateCount) * n));
  }

  const race = {
    track,
    gates,
    gateCount,
    n,
    nextGate: 1,      // gate we expect next (gate 0 = finish line)
    laps: 0,
    progress: 0,      // forward samples travelled in the current lap
    totalProgress: 0, // forward samples travelled since race start
    lastIdx: 0,
    wrongWay: false,
    backSteps: 0,     // consecutive backward ticks (fallback path only)
    _wwTicks: 0,      // consecutive ticks a wrong-way signal has held

    // Feed one car position per tick.
    // Returns events: { lap } when a lap completes, { wrongWay: true }
    // on the tick wrong-way driving is first flagged.
    // forwardSpeed (m/s along the heading, negative = reversing) and
    // angle (radians) drive the wrong-way detector when given; without
    // them the detector falls back to sample-index steps (self-tests).
    update(x, y, forwardSpeed, angle) {
      const idx = nearestSample(track, x, y, this.lastIdx);
      let delta = idx - this.lastIdx;
      if (delta > this.n / 2) delta -= this.n;
      if (delta < -this.n / 2) delta += this.n;

      // A jump far larger than any car can drive in one tick is a
      // teleport / respawn, not travel: re-acquire the line with a full
      // scan (the windowed hint may be nowhere near the car now) and
      // count nothing.
      // (At 60 Hz even the fastest car moves only a couple of samples.)
      if (Math.abs(delta) > 16) {
        this.lastIdx = nearestSampleFull(track, x, y);
        this.backSteps = 0;
        return {};
      }

      const prevIdx = this.lastIdx;
      this.lastIdx = idx;
      const ev = {};

      // Wrong-way: sustained backward travel. Sample-index steps are
      // NOT the signal: at ~14 units/sample the car moves well under
      // one sample per tick, so nearest-sample jitter reset the old
      // 3-consecutive-steps counter before it could ever fire (observed
      // backSteps max 2 while reversing on the line for 10 s). Two
      // signals instead, each needing 30 consecutive ticks (0.5 s):
      //  (A) reversing — forwardSpeed < -0.5 m/s;
      //  (B) facing the wrong way while moving — heading opposed to the
      //      track tangent by > 2.4 rad while |forwardSpeed| > 1 m/s,
      //      which catches driving forward around the circuit the wrong
      //      way round (signal A cannot see that: the car moves forward
      //      along its own heading). Without speed/angle (self-tests)
      //      fall back to the old consecutive-backward-steps rule.
      if (typeof forwardSpeed === 'number' || typeof angle === 'number') {
        let signal = false;
        if (typeof forwardSpeed === 'number' && forwardSpeed < -0.5) signal = true;
        else if (typeof forwardSpeed === 'number' && typeof angle === 'number'
          && Math.abs(forwardSpeed) > 1
          && Math.abs(angleDiff(angle, sampleAngle(this.track, idx))) > 2.4) signal = true;
        if (signal) {
          this._wwTicks++;
          if (this._wwTicks >= 30 && !this.wrongWay) {
            this.wrongWay = true;
            ev.wrongWay = true;
          }
        } else {
          this._wwTicks = 0;
          if (typeof forwardSpeed === 'number' ? forwardSpeed > 0.5 : delta > 0) {
            this.wrongWay = false;
          }
        }
      } else if (delta < 0) {
        this.backSteps++;
        if (this.backSteps >= 3 && !this.wrongWay) {
          this.wrongWay = true;
          ev.wrongWay = true;
        }
      } else if (delta > 0) {
        this.backSteps = 0;
        this.wrongWay = false;
      }

      if (delta > 0) {
        this.progress += delta;
        this.totalProgress += delta;

        // Gate crossings: any gate whose sample lies on the forward arc
        // from prevIdx to idx was crossed this tick, in arc order.
        // (Segment crossing, not proximity: a fast car can jump clean
        // over a gate sample between ticks and still must count.)
        const crossed = [];
        for (let g = 0; g < this.gateCount; g++) {
          const rel = wrapIndex(this.gates[g] - prevIdx, this.n);
          if (rel > 0 && rel <= delta) crossed.push({ g, rel });
        }
        crossed.sort((a, b) => a.rel - b.rel);
        for (const { g } of crossed) {
          if (g === this.nextGate) {
            if (g === 0) {
              this.laps++;
              ev.lap = this.laps;
              this.nextGate = 1;
              this.progress = 0;
            } else {
              this.nextGate = (g + 1) % this.gateCount;
            }
          }
          // Crossing a gate out of order is ignored: the driver must
          // still pass the expected gate before the lap can complete.
        }
      }
      return ev;
    },

    // Fraction of the current lap completed, 0..1, monotone while the
    // car drives forward. Used for the HUD progress bar and positions.
    lapFraction() {
      return Math.min(1, Math.max(0, this.progress / this.n));
    },

    // Total race progress in samples (laps * n + progress). Positions
    // are ranked on this: more samples travelled = further ahead.
    total() {
      return this.laps * this.n + this.progress;
    },

    // Re-acquire the racing line after a respawn without counting
    // travel, gates or laps. Call after moving the car.
    respawnTo(x, y) {
      this.lastIdx = nearestSampleFull(track, x, y);
      this.backSteps = 0;
      this._wwTicks = 0;
      this.wrongWay = false;
    },

    // Reset to the start line (fresh race).
    reset() {
      this.nextGate = 1;
      this.laps = 0;
      this.progress = 0;
      this.totalProgress = 0;
      this.lastIdx = 0;
      this.wrongWay = false;
      this.backSteps = 0;
      this._wwTicks = 0;
    },
  };

  return race;
}
