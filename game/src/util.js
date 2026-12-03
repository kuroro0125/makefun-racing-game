// util.js — DUSKLINE GRAND PRIX
// Shared numeric helpers. Single definition: every module that needs
// wrapIndex / clamp01 / angleDiff / clamp imports them from here
// instead of redefining them locally.

export function wrapIndex(i, n) {
  return (((i % n) + n) % n);
}

export function clamp01(v) {
  if (!Number.isFinite(v)) return 0.5;
  return Math.min(1, Math.max(0, v));
}

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

// Signed shortest angular difference, in (-PI, PI].
export function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  return d;
}
