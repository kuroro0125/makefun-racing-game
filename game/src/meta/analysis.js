// meta/analysis.js — DUSKLINE GRAND PRIX
// Post-race analysis computed from real race data: lap-time bar chart data,
// top speed, off-track time %, corner diagnosis and a consistency score.
// Diagnosis lines are computed from the recorded corner speeds, never
// canned-only: a corner only gets advice when its data says so.
// Written fresh.

export function mean(xs) {
  if (!xs.length) return 0;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function stddev(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}

// race: { lapTimes[] (ms), bestLap (ms), topSpeedKmh (km/h),
//   offTrackTime (s), raceTime (ms), cornerMinKmh {name: km/h},
//   corners [{name, dir, sharp}] } — all speeds are km/h, no legacy units.
export function analyzeRace(race) {
  const lapTimes = (race.lapTimes || []).filter((t) => isFinite(t) && t > 0);
  const best = lapTimes.length ? Math.min(...lapTimes) : (race.bestLap || null);
  const avg = lapTimes.length ? mean(lapTimes) : null;
  const sd = stddev(lapTimes);
  // Consistency: 100 when every lap is within 1% of the mean, falling off
  // as the spread grows. No laps -> no score.
  let consistency = null;
  if (lapTimes.length >= 2 && avg > 0) {
    consistency = Math.max(0, Math.min(100, Math.round(100 - (sd / avg) * 100 * 4)));
  }
  const raceSecs = (race.raceTime || 0) / 1000;
  const offTrackPct = raceSecs > 0 ? (race.offTrackTime || 0) / raceSecs * 100 : 0;
  // Top speed in km/h, straight from the race data.
  const topKmh = Math.round(race.topSpeedKmh || 0);

  const cornerNotes = [];
  const corners = race.corners || [];
  for (const c of corners) {
    // Corner min speeds are recorded in km/h by the presentation layer.
    const minKmh = race.cornerMinKmh ? race.cornerMinKmh[c.name] : undefined;
    if (minKmh === undefined) continue;
    const kmh = Math.round(minKmh);
    // Target corner speed scales with sharpness: sharper = slower is fine.
    // A corner only earns advice when the car was slow *relative* to what
    // its sharpness allows, i.e. min speed far below the straight speed.
    // And a car far ABOVE the target is not "clean" — it braked too late
    // and carried too much speed in (a 168 km/h hairpin is a mistake,
    // not a clean corner). The measured sharpness of a hairpin can read
    // low (the spline smooths it), so the NAME is the authority there:
    // anything called a hairpin (or switchback) gets the hairpin target.
    const isHairpin = /hairpin|switchback/i.test(c.name);
    const target = isHairpin ? 95 : c.sharp > 1.2 ? 95 : c.sharp > 0.8 ? 130 : 165;
    if (kmh > target * 1.6) {
      cornerNotes.push({
        corner: c.name, kmh, target,
        text: `${c.name} at ${kmh} km/h — far too fast for this corner. Brake earlier; late braking costs more than it saves.`,
        severity: 'fast',
      });
    } else if (kmh < target * 0.75) {
      cornerNotes.push({
        corner: c.name, kmh, target,
        text: `You dropped to ${kmh} km/h in ${c.name} — brake earlier and carry more speed through the ${c.dir}.`,
        severity: 'slow',
      });
    } else if (kmh < target) {
      cornerNotes.push({
        corner: c.name, kmh, target,
        text: `${c.name}: ${kmh} km/h at the apex. A later, harder brake could find a few tenths.`,
        severity: 'ok',
      });
    } else {
      cornerNotes.push({
        corner: c.name, kmh, target,
        text: `${c.name} taken at ${kmh} km/h — clean. That corner is working for you.`,
        severity: 'good',
      });
    }
  }
  if (!cornerNotes.length) {
    cornerNotes.push({
      corner: 'corners', kmh: null, target: null,
      text: 'No corner data recorded this race — stay on the racing line and the diagnosis will fill in.',
      severity: 'nodata',
    });
  }

  const summary = [];
  if (best) summary.push(`Best lap ${fmt(best)}.`);
  if (consistency !== null) {
    summary.push(consistency >= 80 ? 'Very consistent — your laps are tightly grouped.'
      : consistency >= 55 ? 'Decent consistency; one or two laps drifted off the pace.'
      : 'Laps varied a lot — focus on hitting the same braking points every lap.');
  }
  if (offTrackPct > 8) summary.push(`You spent ${offTrackPct.toFixed(1)}% of the race off the track — the grass is costing you time.`);
  else if (offTrackPct > 2) summary.push(`Off-track ${offTrackPct.toFixed(1)}% of the race — mostly clean.`);
  if (topKmh) summary.push(`Top speed ${topKmh} km/h.`);

  return {
    lapTimes, bestLap: best, avgLap: avg, lapStddev: sd,
    consistency, topSpeedKmh: topKmh,
    offTrackPct, offTrackTime: race.offTrackTime || 0,
    cornerNotes, summary: summary.join(' '),
    // Bar chart data: each lap as a fraction of the slowest lap.
    lapBars: lapTimes.map((t) => ({
      lap: lapTimes.indexOf(t) + 1,
      ms: t,
      frac: lapTimes.length ? t / Math.max(...lapTimes) : 0,
      isBest: t === best,
    })),
  };
}

function fmt(ms) {
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const f = Math.floor(ms % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(f).padStart(3, '0')}`;
}
