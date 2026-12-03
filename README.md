[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/kuroro0125/makefun-racing-game/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/kuroro0125/makefun-racing-game/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

# DUSKLINE GRAND PRIX

A top-down 2D canvas racer under one sunset. Chase the sunset, own the dusk.

Vanilla JavaScript (ES modules, no build step), no libraries, no network.
Open `game/index.html` in a browser — or serve the `game/` folder with any
static server — and drive.

## What's inside

- **3 tracks** — Ember Coast, Harbor Lights, Summit Ridge. Each is a
  Catmull-Rom circuit with kerbed corners, a checkered start/finish line,
  and its own dusk theme, trackside trees, stands and floodlights.
- **6 cars** — Kestrel GT, Comet S, Badger Rally, Heron EV, Foxfire and
  Dune Runner, each with its own silhouette, top speed, acceleration, grip
  and drift character.
- **12 events + Free Drive** — Sprint, Grand Prix, Time Attack and
  Elimination on every track, chained into a Championship, plus an open
  Free Drive mode.
- **5 AI drivers** — Mina Sol, Rook Tanaka, Pip Okafor, June Park and
  Old Man Ferris, each with a skill and aggression rating and a favourite car.
- **Garage** — buy cars with race credits and tune them through 4 upgrade
  lines (Engine, Tires, Aero, Brakes), 4 levels each.
- **HUD** — lap counter, speed in km/h, position, race timer, best/last lap,
  lap-progress bar, live minimap, wrong-way banner, countdown 3-2-1-GO and
  checkpoint toasts. All of it stays off the road.
- **Race feel** — drift smoke, skid marks, speed lines, checkpoint flashes,
  finish confetti, and a synthesized WebAudio soundscape (engine hum that
  follows your speed, skid noise, chimes, countdown beeps, finish fanfare
  and a title bass loop). No audio files.
- **Meta** — best laps per track + car, championship points, credits and
  unlocks in localStorage; post-race analysis with a lap-time chart,
  consistency score and corner diagnosis computed from your real corner
  speeds; a time-attack ghost that replays your best lap as a translucent car.

## How to play

Pick **Championship** to run the event chain and chase the title, or jump
straight into a **Single Race**, a **Time Attack** (beat your ghost), a
**Free Drive** (no traffic, no timer), or the **Garage** to spend credits.
Win races to earn credits, buy faster cars, and upgrade the one you love.

## Controls

| Key | Action |
| --- | --- |
| ↑ / W | Accelerate |
| ↓ / S | Brake / reverse |
| ← → / A D | Steer |
| Space | Drift |
| R | Respawn on track |
| P | Pause |
| M | Mute |
| Enter | Select (menus) |
| Esc | Pause / resume (in a race) · Back to title (in menus) |

Mouse works in the menus too.

## Preview scenes

`game/index.html?shot=title` · `?shot=race` · `?shot=garage` ·
`?shot=results` — each drives the real game into that state for screenshots.
`?selftest=1` runs the engine self-tests in the browser and prints
PASS/FAIL on screen and to the console. Add `?seed=7` for deterministic
previews.

## Hand-in

`node main.ts` (or `MAKEFUN_OUTPUT_DIR=/tmp/out-racing node main.ts`)
copies `game/` and `screenshots/` to the output directory and writes
`dossier.json` there via `vendor/makefun-game.ts`, then verifies the
dossier reproduces byte-for-byte from the output tree.
