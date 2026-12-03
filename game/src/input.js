// input.js — DUSKLINE GRAND PRIX
// Keyboard + pointer input and menu actions. One job: turn player
// input into game actions. main.js installs it once with the game
// context (installInput); the bindings below are set before boot, so
// no event can fire before they exist.

import { unlockCar, upgradeLevel, buyUpgradeLevel } from './meta/records.js';

// Game context, supplied by main.js via installInput().
let S, menus, sound, canvas, W, H, startRace, quitToTitle, currentCarDef, priceOf;

export function installInput(deps) {
  S = deps.S; menus = deps.menus; sound = deps.sound; canvas = deps.canvas;
  W = deps.W; H = deps.H;
  startRace = deps.startRace; quitToTitle = deps.quitToTitle;
  currentCarDef = deps.currentCarDef; priceOf = deps.priceOf;
  return { readInput };
}

// ------------------------------------------------------------ input
function readInput() {
  const k = S.keys;
  return {
    up: !!(k.ArrowUp || k.KeyW),
    down: !!(k.ArrowDown || k.KeyS),
    left: !!(k.ArrowLeft || k.KeyA),
    right: !!(k.ArrowRight || k.KeyD),
    drift: !!k.Space,
    autopilot: false,
  };
}

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
}

window.addEventListener('keydown', (e) => {
  sound.ensure();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) { S.keys[e.code] = true; return; }
  S.keys[e.code] = true;
  const code = e.code;

  if (code === 'KeyM') {
    S.muted = !S.muted;
    sound.setMuted(S.muted);
    return;
  }

  if (S.phase === 'racing' || S.phase === 'countdown') {
    if (code === 'KeyP' || code === 'Escape') {
      S.driver.pause();
      S.phase = 'paused';
      menus.pause.selected = 0;
      return;
    }
    if (code === 'KeyR' && S.phase === 'racing') {
      S.driver.respawn();
      return;
    }
  } else if (S.phase === 'paused') {
    if (code === 'KeyP' || code === 'Escape') { S.driver.resume(); S.phase = 'racing'; return; }
    const id = menus.pause.key(keyName(e));
    if (id) activatePause(id);
    return;
  } else if (S.phase === 'title') {
    const id = menus.title.key(keyName(e));
    if (id) { sound.select(); activateTitle(id); }
    return;
  } else if (S.phase === 'select') {
    if (code === 'Escape') { S.phase = 'title'; menus.title.selected = 0; return; }
    if (code === 'ArrowLeft' || code === 'ArrowRight') {
      S.selectMsg = '';
      if (e.shiftKey) {
        S.carIdx = (S.carIdx + (code === 'ArrowRight' ? 1 : -1) + S.cars.length) % S.cars.length;
      } else {
        S.trackIdx = (S.trackIdx + (code === 'ArrowRight' ? 1 : -1) + S.tracks.length) % S.tracks.length;
      }
      sound.click();
      return;
    }
    if (code === 'ArrowUp' || code === 'ArrowDown') {
      S.selectMsg = '';
      S.carIdx = (S.carIdx + (code === 'ArrowDown' ? 1 : -1) + S.cars.length) % S.cars.length;
      sound.click();
      return;
    }
    const id = menus.select.key(keyName(e));
    if (id === 'race') { sound.select(); startRace(S.mode); }
    else if (id === 'back') { sound.back(); S.phase = 'title'; }
    return;
  } else if (S.phase === 'garage') {
    if (code === 'Escape') { S.phase = 'title'; menus.title.selected = 0; return; }
    if (code === 'ArrowLeft' || code === 'ArrowRight') {
      S.carIdx = (S.carIdx + (code === 'ArrowRight' ? 1 : -1) + S.cars.length) % S.cars.length;
      sound.click();
      return;
    }
    // Upgrade-line selection lives on W/S (and Tab), NOT on the arrows:
    // ArrowUp/Down must stay free for the menu, or selection can never
    // leave "Buy / Select Car" by keyboard.
    if (code === 'KeyW' || code === 'KeyS') {
      S.upgradeIdx = (S.upgradeIdx + (code === 'KeyS' ? 1 : -1) + S.upgrades.length) % S.upgrades.length;
      sound.click();
      return;
    }
    if (code === 'Tab') {
      e.preventDefault();
      S.upgradeIdx = (S.upgradeIdx + (e.shiftKey ? -1 : 1) + S.upgrades.length) % S.upgrades.length;
      sound.click();
      return;
    }
    const id = menus.garage.key(keyName(e));
    if (id) activateGarage(id);
    return;
  } else if (S.phase === 'results') {
    const id = menus.results.key(keyName(e));
    if (id) activateResults(id);
    return;
  } else if (S.phase === 'records') {
    if (code === 'Escape') { S.phase = 'title'; menus.title.selected = 0; return; }
    const id = menus.records.key(keyName(e));
    if (id === 'back') { sound.back(); S.phase = 'title'; menus.title.selected = 0; }
    return;
  }
});

function keyName(e) {
  if (e.code === 'ArrowUp') return 'ArrowUp';
  if (e.code === 'ArrowDown') return 'ArrowDown';
  if (e.code === 'Enter') return 'Enter';
  if (e.code === 'Space') return ' ';
  return e.key;
}

window.addEventListener('keyup', (e) => { S.keys[e.code] = false; });
window.addEventListener('pointerdown', (e) => {
  sound.ensure();
  const p = canvasPos(e);
  S.mouse = p;
  // Select-screen track/car cards are clickable (not keyboard-only).
  if (S.phase === 'select') {
    for (const [id, r] of menus.select.rects) {
      if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) {
        if (id.startsWith('track:')) {
          S.trackIdx = parseInt(id.slice(6), 10) || 0;
          S.selectMsg = '';
          sound.click();
          return;
        }
        if (id.startsWith('car:')) {
          S.carIdx = parseInt(id.slice(4), 10) || 0;
          S.selectMsg = '';
          sound.click();
          return;
        }
      }
    }
  }
  const menu = activeMenu();
  if (menu) {
    const id = menu.click(p.x, p.y);
    if (id) { sound.select(); activateMenuAction(S.phase, id); }
  }
});
window.addEventListener('pointermove', (e) => {
  const p = canvasPos(e);
  S.mouse = p;
  const menu = activeMenu();
  if (menu) menu.hover(p.x, p.y);
});

function activeMenu() {
  if (S.phase === 'title') return menus.title;
  if (S.phase === 'select') return menus.select;
  if (S.phase === 'garage') return menus.garage;
  if (S.phase === 'paused') return menus.pause;
  if (S.phase === 'results') return menus.results;
  if (S.phase === 'records') return menus.records;
  return null;
}

function activateMenuAction(phase, id) {
  if (phase === 'title') activateTitle(id);
  else if (phase === 'select') {
    if (id === 'race') startRace(S.mode);
    else if (id === 'back') { S.phase = 'title'; menus.title.selected = 0; }
  } else if (phase === 'garage') activateGarage(id);
  else if (phase === 'paused') activatePause(id);
  else if (phase === 'results') activateResults(id);
  else if (phase === 'records' && id === 'back') { S.phase = 'title'; menus.title.selected = 0; }
}

function activateTitle(id) {
  if (id === 'garage') { S.phase = 'garage'; S.shopMsg = ''; return; }
  if (id === 'records') { S.phase = 'records'; return; }
  S.mode = id;
  if (id === 'championship') { startRace('championship'); return; }
  S.phase = 'select';
  menus.select.selected = 0;
}

function activateGarage(id) {
  if (id === 'back') { sound.back(); S.phase = 'title'; menus.title.selected = 0; return; }
  if (id === 'buy-car') {
    const car = currentCarDef();
    const price = priceOf(car);
    if (S.records.unlockedCars.includes(car.id)) {
      S.shopMsg = `${car.name} is already yours — selected.`;
      sound.select();
    } else if (S.records.credits >= price) {
      S.records.credits -= price;
      unlockCar(S.records, car.id);
      S.shopMsg = `${car.name} unlocked! Welcome to the garage.`;
      sound.fanfare();
    } else {
      S.shopMsg = `Not enough credits — ${car.name} costs ${price}. Race to earn more.`;
      sound.back();
    }
    return;
  }
  if (id === 'buy-upgrade') {
    const line = S.upgrades[S.upgradeIdx];
    if (!line) return;
    const nextLevel = upgradeLevel(S.records, line.id) + 1;
    const res = buyUpgradeLevel(S.records, line, nextLevel);
    if (res.ok) { S.shopMsg = `${line.name} Lv.${nextLevel} installed — upgrades apply to all your cars.`; sound.select(); }
    else if (res.reason === 'owned') { S.shopMsg = `${line.name} is already maxed.`; sound.click(); }
    else if (res.reason === 'buy in order') { S.shopMsg = `Buy the earlier ${line.name} levels first.`; sound.back(); }
    else if (res.reason === 'no such level') { S.shopMsg = `${line.name} is already maxed.`; sound.click(); }
    else { S.shopMsg = `Not enough credits for ${line.name} Lv.${nextLevel}.`; sound.back(); }
  }
}

function activatePause(id) {
  if (id === 'resume') { sound.click(); S.driver.resume(); S.phase = 'racing'; }
  else if (id === 'restart') { sound.select(); startRace(S.mode, S.mode === 'championship' ? { eventIdx: S.champEventIdx } : undefined); }
  else if (id === 'quit') { sound.back(); quitToTitle(); }
}

function activateResults(id) {
  // Championship: Race Again replays the SAME event; Next Event moves on.
  if (id === 'again') { sound.select(); startRace(S.mode, S.mode === 'championship' ? { eventIdx: S.champEventIdx } : undefined); }
  else if (id === 'next') { sound.select(); startRace('championship', { eventIdx: S.records.nextEventIdx }); }
  else if (id === 'garage') { sound.select(); S.phase = 'garage'; }
  else if (id === 'title') { sound.back(); quitToTitle(); }
}
