// meta/records.js — DUSKLINE GRAND PRIX
// localStorage records: best lap per track+car, championship points,
// credits, unlocked cars/tracks/upgrades. Load/save/reset. Written fresh.

const KEY = 'duskline.records.v1';

let memoryFallback = null;

export function defaultRecords() {
  return {
    version: 1,
    credits: 500,
    bestLaps: {},       // `${trackId}:${carId}` -> ms
    championship: {},   // trackId -> points
    rivalPoints: {},    // driverId -> { name, pts } — AI rivals' championship points
    totalPoints: 0,
    unlockedCars: ['kestrel-gt'],
    unlockedTracks: ['ember-coast', 'harbor-lights', 'summit-ridge'],
    upgrades: [],       // "lineId:level" strings, e.g. "engine:2"
    racesWon: 0,
    racesRun: 0,
    fastestLapEver: null,
    nextEventIdx: 0,    // championship progress (index into EVENTS)
  };
}

function storageAvailable() {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null;
  } catch {
    return false;
  }
}

export function loadRecords() {
  if (storageAvailable()) {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaultRecords();
      const parsed = JSON.parse(raw);
      return { ...defaultRecords(), ...parsed };
    } catch {
      return defaultRecords();
    }
  }
  if (!memoryFallback) memoryFallback = defaultRecords();
  return memoryFallback;
}

export function saveRecords(records) {
  if (storageAvailable()) {
    try {
      localStorage.setItem(KEY, JSON.stringify(records));
      return true;
    } catch {
      memoryFallback = records;
      return false;
    }
  }
  memoryFallback = records;
  return false;
}

export function resetRecords() {
  const fresh = defaultRecords();
  saveRecords(fresh);
  return fresh;
}

export function bestLapKey(trackId, carId) {
  return `${trackId}:${carId}`;
}

export function getBestLap(records, trackId, carId) {
  const v = records.bestLaps[bestLapKey(trackId, carId)];
  return typeof v === 'number' ? v : null;
}

// Returns true when the lap is a new best for that track+car.
export function recordBestLap(records, trackId, carId, ms) {
  if (!ms || !isFinite(ms)) return false;
  const key = bestLapKey(trackId, carId);
  const prev = records.bestLaps[key];
  if (prev === undefined || ms < prev) {
    records.bestLaps[key] = ms;
    if (!records.fastestLapEver || ms < records.fastestLapEver) records.fastestLapEver = ms;
    saveRecords(records);
    return true;
  }
  return false;
}

export function addCredits(records, amount) {
  records.credits = Math.max(0, (records.credits || 0) + amount);
  saveRecords(records);
  return records.credits;
}

export function addChampionshipPoints(records, trackId, points) {
  records.championship[trackId] = (records.championship[trackId] || 0) + points;
  if (typeof records.totalPoints !== 'number') records.totalPoints = 0;
  records.totalPoints += points;
  saveRecords(records);
  return records.totalPoints;
}

// AI rivals score championship points on the same scale as the player
// (25/18/15/12/10/8), so the Records screen has a real standings table.
export function addRivalPoints(records, driverId, name, points) {
  if (!driverId || !points) return;
  if (!records.rivalPoints) records.rivalPoints = {};
  const row = records.rivalPoints[driverId] || { name: name || driverId, pts: 0 };
  row.name = name || row.name;
  row.pts += points;
  records.rivalPoints[driverId] = row;
  saveRecords(records);
}

export function unlockCar(records, carId) {
  if (!records.unlockedCars.includes(carId)) {
    records.unlockedCars.push(carId);
    saveRecords(records);
  }
}

// --- upgrades: lines with levels (UPGRADES table shape) ------------------
// Owned levels are stored as "lineId:level" strings, e.g. "engine:2"
// means levels 1 and 2 of the Engine line are owned.
export function upgradeLevel(records, lineId) {
  let best = 0;
  for (const u of records.upgrades || []) {
    const [line, lvl] = String(u).split(':');
    if (line === lineId) best = Math.max(best, parseInt(lvl, 10) || 0);
  }
  return best;
}

// Bonus objects (the shape applyUpgrades accepts) for every owned level.
export function ownedUpgradeBonuses(records, upgradeLines) {
  const out = [];
  for (const line of upgradeLines || []) {
    const lvl = upgradeLevel(records, line.id);
    for (let i = 0; i < lvl && i < (line.levels || []).length; i++) {
      const l = line.levels[i];
      out.push({
        topSpeedBonus: l.topSpeedBonus || 0,
        accelBonus: l.accelBonus || 0,
        gripBonus: l.gripBonus || 0,
        driftBonus: l.driftBonus || 0,
      });
    }
  }
  return out;
}

// Buy the next level of an upgrade line. Returns {ok} or {ok:false, reason}.
export function buyUpgradeLevel(records, line, level) {
  const levels = line.levels || [];
  const target = levels[level - 1];
  if (!target) return { ok: false, reason: 'no such level' };
  const owned = upgradeLevel(records, line.id);
  if (level <= owned) return { ok: false, reason: 'owned' };
  if (level > owned + 1) return { ok: false, reason: 'buy in order' };
  if ((records.credits || 0) < target.cost) return { ok: false, reason: 'not enough credits' };
  records.credits -= target.cost;
  records.upgrades.push(`${line.id}:${level}`);
  saveRecords(records);
  return { ok: true };
}
