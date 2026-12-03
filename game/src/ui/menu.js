// ui/menu.js — DUSKLINE GRAND PRIX
// Menu navigation helpers: keyboard + mouse, button rendering, focus
// states. Screens own a Menu; main.js routes keys/clicks to it.
// Written fresh.

export class Menu {
  constructor(items = []) {
    // items: [{id, label, hint?, disabled?}]
    this.items = items;
    this.selected = 0;
    this.rects = new Map(); // id -> {x, y, w, h}
    this.hoverId = null;
  }

  setItems(items) {
    this.items = items;
    if (this.selected >= items.length) this.selected = Math.max(0, items.length - 1);
  }

  up() {
    if (!this.items.length) return;
    let i = this.selected;
    for (let k = 0; k < this.items.length; k++) {
      i = (i - 1 + this.items.length) % this.items.length;
      if (!this.items[i].disabled) { this.selected = i; return; }
    }
  }

  down() {
    if (!this.items.length) return;
    let i = this.selected;
    for (let k = 0; k < this.items.length; k++) {
      i = (i + 1) % this.items.length;
      if (!this.items[i].disabled) { this.selected = i; return; }
    }
  }

  current() { return this.items[this.selected] || null; }

  // Keyboard: returns the activated item id, or null.
  key(k) {
    if (k === 'ArrowUp' || k === 'w' || k === 'W') { this.up(); return null; }
    if (k === 'ArrowDown' || k === 's' || k === 'S') { this.down(); return null; }
    if (k === 'Enter' || k === ' ') {
      const cur = this.current();
      return cur && !cur.disabled ? cur.id : null;
    }
    return null;
  }

  hover(x, y) {
    this.hoverId = null;
    for (const [id, r] of this.rects) {
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        this.hoverId = id;
        const idx = this.items.findIndex((it) => it.id === id);
        if (idx >= 0 && !this.items[idx].disabled) this.selected = idx;
        return id;
      }
    }
    return null;
  }

  // Mouse click: returns the clicked item id, or null.
  click(x, y) {
    for (const [id, r] of this.rects) {
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        const item = this.items.find((it) => it.id === id);
        return item && !item.disabled ? id : null;
      }
    }
    return null;
  }

  clearRects() { this.rects.clear(); }
}

// Draw one button; registers its rect on the menu for mouse hit-testing.
// Returns the rect.
export function drawButton(ctx, menu, id, x, y, w, h, label, opts = {}) {
  const isSel = menu.items[menu.selected] && menu.items[menu.selected].id === id;
  const isHover = menu.hoverId === id;
  const item = menu.items.find((it) => it.id === id);
  const disabled = !!(item && item.disabled);
  const active = isSel || isHover;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fillStyle = disabled ? 'rgba(40, 32, 56, 0.7)'
    : active ? 'rgba(255, 122, 26, 0.92)' : 'rgba(20, 13, 36, 0.78)';
  ctx.fill();
  ctx.strokeStyle = active ? '#ffd166' : 'rgba(255, 209, 102, 0.35)';
  ctx.lineWidth = active ? 2.5 : 1.5;
  ctx.stroke();
  ctx.font = `bold ${opts.size || 19}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = disabled ? '#8a7ba3' : active ? '#1c1026' : '#f2ede4';
  // With a hint, the label rides up so the hint clears it: at the old
  // centred position the "Time Attack" hint crowded its own label.
  ctx.fillText(label, x + w / 2, y + h / 2 + (opts.hint ? -7 : 1));
  if (opts.hint) {
    ctx.font = '12px sans-serif';
    ctx.fillStyle = active ? 'rgba(28,16,38,0.75)' : 'rgba(242,237,228,0.55)';
    ctx.fillText(opts.hint, x + w / 2, y + h - 13);
  }
  ctx.restore();
  menu.rects.set(id, { x, y, w, h });
  return { x, y, w, h };
}

// Draw a vertical list of buttons centred at (cx, topY). An item may
// carry its own h (taller button for a hinted label); the rest use h.
export function drawMenuList(ctx, menu, cx, topY, w = 340, h = 52, gap = 12) {
  let y = topY;
  for (const item of menu.items) {
    const hh = item.h || h;
    drawButton(ctx, menu, item.id, cx - w / 2, y, w, hh, item.label, { hint: item.hint });
    y += hh + gap;
  }
  return y;
}
