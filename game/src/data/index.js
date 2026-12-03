// DUSKLINE GRAND PRIX — data index.
// Single entry point for all game data: tracks, cars, events, upgrades,
// AI drivers, and flavor text.

import { TRACKS } from './tracks.js';
import { CARS } from './cars.js';
import { EVENTS, FREE_DRIVE } from './events.js';
import { UPGRADES } from './upgrades.js';
import { AI_DRIVERS } from './ai.js';
import { TRACK_INTROS, PODIUM_LINES } from './names.js';

export const DATA = {
  tracks: TRACKS,
  cars: CARS,
  events: EVENTS,
  freeDrive: FREE_DRIVE,
  upgrades: UPGRADES,
  aiDrivers: AI_DRIVERS,
  trackIntros: TRACK_INTROS,
  podiumLines: PODIUM_LINES,
};

export { TRACKS, CARS, EVENTS, FREE_DRIVE, UPGRADES, AI_DRIVERS };
export { TRACK_INTROS, PODIUM_LINES };
