/* What the elements leave on the floor and the walls (2026-12-15), painted into blood.js's stain maps.
   (These replace the round blots each square of a beam used to get.) A beam leaves one continuous mark along its
   path. Each square draws its own part, but the shapes follow noise fixed to the floor, so the squares join up.
   Each mark grows in for a moment after the beam has passed, and then has a life of its own, counted in game turns:

   frost (cold)   Rime: a frosted band of tiny crystals and needles along the beam, with fern-like feathers
                  growing out of its edges at the 60° of ice. It glitters (the floor's shader twinkles it as the
                  eye moves, only where light falls). In a few turns it melts: the rime thins and leaves dark
                  melt water in its shape. That water is glossy, then dries and is gone. Stepping through it,
                  rime or water, leaves damp prints.
   fire           Scorch: a brown toasted halo, black soot at the core with flame tongues licking on the way the
                  beam went, pale ash flecks that scuff away (and leave sooty prints), and embers that glow and
                  flicker for a few turns before they go dark. The soot stays.
   lightning      Burns branching out of a jagged core, as a strike leaves on stone (Lichtenberg figures). The
                  hot lines glow for a turn. The core is fused glassy and catches the light. The burns stay.

   The same patterns, laid out in a circle, mark the floor under a body a beam hit, and the 3×3 of a fiery or
   frosty explosion (cut to the squares NetHack drew). Where a beam bounces they go on the wall. There soot rises in
   a plume, and frost blooms. Strict NetHack: the marks go only where the beam was seen. */
import { opBox } from "./blood.js";

/* sRGB [fresh, aged] */
const RIME = [[202, 216, 234], [194, 208, 228]];
const SOOT = [[13, 11, 10], [36, 33, 31]];
const TOAST = [[66, 50, 38], [78, 66, 54]];
const ASH = [[164, 158, 150], [150, 146, 140]];
const BURN = [[11, 10, 13], [30, 28, 30]];
const SCORCH = [[40, 32, 27], [58, 53, 49]];

const KEEP = { wetHold: 0, wetGone: 0 };   // (a dry mark: no gloss)

/* smooth noise, -1..1, fixed to the floor (so a mark's squares join up) */
function hh(i, j) { let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295 * 2 - 1; }
export function vn(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return (hh(xi, zi) * (1 - u) + hh(xi + 1, zi) * u) * (1 - v) + (hh(xi, zi + 1) * (1 - u) + hh(xi + 1, zi + 1) * u) * v;
}
const gauss = (R) => (R() + R() + R() - 1.5) / .75;   // (about -2..2, mostly near 0)

/* one record's worth: its kind, colours, life, and its ops (blood.js Stains.draw) */
class Layer {
  constructor(k, pal, opts) { this.k = k; this.pal = pal; this.opts = opts; this.ops = []; this.when = []; this.lines = new Map(); this.dots = new Map(); }
  op(o, w = 0) { this.ops.push(o); this.when.push(Math.min(1, w)); }
  soft(a, x, y, rx, ry, ang, w = 0) { this.op([3, a, x, y, rx, ry, ang], w); }
  el(a, x, y, rx, ry, ang, w = 0) { this.op([0, a, x, y, rx, ry, ang], w); }
  stroke(a, pts, w = 0) { this.op([1, a, ...pts], w); }
  /* lines and dots go into batches by their alpha and width (one stroke, one fill each), each piece its own `when` */
  line(a, wd, x0, y0, x1, y1, w = 0) {
    const key = Math.round(a * 20) + "|" + Math.round(wd * 400);
    let o = this.lines.get(key); if (!o) { o = [4, Math.round(a * 20) / 20, Math.round(wd * 400) / 400]; this.lines.set(key, o); this.op(o); }
    o.push(x0, y0, x1, y1, Math.min(1, w));
  }
  dot(a, x, y, r, w = 0) {
    const key = Math.round(a * 20);
    let o = this.dots.get(key); if (!o) { o = [5, key / 20]; this.dots.set(key, o); this.op(o); }
    o.push(x, y, r, Math.min(1, w));
  }
}

/* the layers into the stain map: a record each (cut to clip, [x, y, w, h] in its units, if given), growing in over
   grow seconds */
export function stamp(st, layers, grow = 0, clip = null) {
  for (const L of layers) {
    let ops = L.ops, when = L.when;
    if (clip) {
      const [cx, cy, cw, ch] = clip, keep = [], kw = [];
      ops.forEach((o, i) => { const b = opBox(o, [Infinity, Infinity, -Infinity, -Infinity]); if (b[2] >= cx && b[0] <= cx + cw && b[3] >= cy && b[1] <= cy + ch) { keep.push(o); kw.push(when[i]); } });
      ops = keep; when = kw;
    }
    if (!ops.length) continue;
    const rec = st.begin(L.k, L.pal, Object.assign({ sh: 1 }, L.opts));
    rec.ops = ops;
    if (grow > 0) { rec.when = when; rec.grow = grow; }
    if (clip) rec.clip = clip;
    st.took(rec, 0);
  }
}

/* ---------------- frost ---------------- */
function frostLayers(wall) {
  return {
    melt: new Layer(2, null, wall ? { ...KEEP, hold: 10, fade: 40, inAt: 3, inDur: 8 } : { wetHold: 12, wetGone: 44, hold: 16, fade: 64, inAt: 3, inDur: 8, prints: { k: 2, pal: null, by: 1 } }),
    haze: new Layer(4, RIME, { ...KEEP, hold: 5, fade: 24, fxk: [.25, 0] }),
    rime: new Layer(4, RIME, { ...KEEP, hold: 8, fade: 30, fxk: [1, 0], prints: wall ? null : { k: 2, pal: null, by: 2 }, sh: .94 }),
  };
}
/* a feather of rime: a stem of short steps, bending a little, with side branches at the 60° of ice, alternately left
   and right and shorter toward its tip. w0 when it starts, wk how fast it grows (when a unit of length) */
function feather(L, x, y, a, len, wd, w0, wk, R, depth = 0) {
  const step = .034; let d = 0, side = R() < .5 ? 1 : -1;
  const bend = (R() - .5) * 1.8;
  while (d < len) {
    const k = d / len, nx = x + Math.cos(a) * step, ny = y + Math.sin(a) * step;
    L.line((depth ? .38 : .54) * (1 - .35 * k), wd * (depth ? .75 : 1) * (1 - .3 * k), x, y, nx, ny, w0 + d * wk);
    if (depth < 2 && d > step && R() < (depth ? .45 : .8)) {
      const bl = (len - d) * (.3 + .35 * R());
      if (bl > .03) feather(L, nx, ny, a + side * Math.PI / 3 * (.85 + .3 * R()), bl, wd, w0 + d * wk, wk, R, depth + 1);
      side = -side;
    }
    x = nx; y = ny; d += step; a += bend * step * (1 - k);
  }
  if (!depth && R() < .6) L.dot(.6, x, y, .016, w0 + d * wk);   // (a bead of rime at the tip)
}
/* crystals in the rime: grains and the odd needle, at (x, y), q how far out from its middle (0..1+) */
function crystal(L, x, y, q, w, R) {
  const a = Math.max(.12, .16 + .27 * (1 - Math.min(1, q)) + .22 * R());
  if (R() < .6) L.dot(a, x, y, .009 + .02 * R() * R(), w);
  else { const an = (R() * 6 | 0) * Math.PI / 3 + R() * .2, l = .025 + .045 * R(); L.line(a * .9, .024, x - Math.cos(an) * l / 2, y - Math.sin(an) * l / 2, x + Math.cos(an) * l / 2, y + Math.sin(an) * l / 2, w); }
}
/* a beam's frost across one square: centre (cx, cy), going (ux, uy), half its length across the square */
function frostBand(cx, cy, ux, uy, half, R) {
  const F = frostLayers(false), { melt, haze, rime } = F, nx = -uy, ny = ux, ang = Math.atan2(uy, ux);
  const at = (s) => { const px = cx + ux * s, py = cy + uy * s, o = .07 * vn(px * 1.3 + 7.1, py * 1.3 + 3.7); return [px + nx * o, py + ny * o, .19 + .1 * vn(px * 2.3 + 1.9, py * 2.3 + 5.3)]; };
  for (let s = -half; s <= half + 1e-6; s += .09) {
    const [x, y, w] = at(s);
    melt.soft(.42, x, y, .13, w * 1.35, ang);
    haze.soft(.13, x, y, .12, w * 1.05, ang, .05);
    haze.soft(.1, x, y, .1, w * .5, ang, 0);
  }
  const n = Math.round(120 * half);
  for (let i = 0; i < n; i++) {
    const s = (R() * 2 - 1) * half, [x, y, w] = at(s), q = Math.max(-1.4, Math.min(1.4, gauss(R) * .5));
    crystal(rime, x + nx * q * w, y + ny * q * w, Math.abs(q), Math.abs(q) * .4, R);
  }
  for (const side of [1, -1]) {
    const m = Math.round(4 * half * (.8 + .5 * R()));
    for (let i = 0; i < m; i++) {
      const s = (R() * 2 - 1) * half, [x, y, w] = at(s), q0 = .3 + .5 * R();
      const len = (.1 + .22 * R()) * (.6 + 1.6 * (w - .16));
      const a = Math.atan2(ny * side, nx * side) + (R() - .5) * 1.2;
      feather(rime, x + nx * side * q0 * w, y + ny * side * q0 * w, a, len, .03, .3, 1.8, R);
    }
  }
  // where it gathered: ice flowers along the way (spaced by the floor's own noise, so not one a square)
  for (let s = -half; s < half; s += .25) {
    const [x, y, w] = at(s + .12), g = vn(x * 1.7 + 11.3, y * 1.7 + 4.1);
    if (g > -.05 && R() < .7) { const o = (R() - .5) * w; flower(F, x + nx * o, y + ny * o, .17 + .22 * g + .07 * R(), R, .1, false); }
  }
  return [melt, haze, rime];
}
/* an ice flower: rime gathered round a point (cx, cy), r its reach, feathers out from it all round, into frost
   layers F. w0 when it starts growing */
function flower(F, cx, cy, r, R, w0 = 0, melt = true) {
  const { haze, rime } = F;
  if (melt) F.melt.soft(.45, cx, cy, r * .95, r * .9, R() * 3);
  haze.soft(.18, cx, cy, r * .7, r * .65, R() * 3, w0 + .05);
  for (let i = 0; i < 4; i++) { const a = R() * 6.28, d = r * .35 * R(); haze.soft(.12, cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * .4, r * .32, a, w0 + .1); }
  const n = Math.round(240 * r * r + 20), sx = .75 + .5 * R(), sy = 1.75 - sx, ra = R() * 3;   // (the grains in an uneven blot)
  for (let i = 0; i < n; i++) { const a = R() * 6.283, q = Math.min(1.3, Math.abs(gauss(R)) * .5), px = Math.cos(a) * q * r * .7 * sx, py = Math.sin(a) * q * r * .7 * sy; crystal(rime, cx + px * Math.cos(ra) - py * Math.sin(ra), cy + px * Math.sin(ra) + py * Math.cos(ra), q, w0 + q * .3, R); }
  // a few feathers, uneven, leaning one way (a star of even ones reads as a snowflake stuck on)
  const m = Math.round(4 + 8 * r + R() * 3), lean = R() * 6.283;
  for (let i = 0; i < m; i++) {
    const a = R() * 6.283, q0 = r * (.15 + .3 * R()), len = r * (.25 + .6 * R() * R()) * (1 + .45 * Math.cos(a - lean));
    feather(rime, cx + Math.cos(a) * q0, cy + Math.sin(a) * q0, a + (R() - .5) * .9, len, .028, w0 + .2, .7 / Math.max(.3, r), R);
  }
}
/* frost round a point: r its reach */
function frostPatch(cx, cy, r, R, wall = false) {
  const F = frostLayers(wall);
  flower(F, cx, cy, r, R);
  return [F.melt, F.haze, F.rime];
}
/* a field of frost (a frosty explosion): ice flowers scattered round (cx, cy) within r, a thin rime between them */
function frostField(cx, cy, r, R) {
  const F = frostLayers(false);
  F.melt.soft(.35, cx, cy, r * .9, r * .85, R() * 3);
  F.haze.soft(.1, cx, cy, r * .85, r * .8, R() * 3, .1);
  flower(F, cx + (R() - .5) * .2, cy + (R() - .5) * .2, .42 + .1 * R(), R, 0, false);
  const n = 6 + (R() * 3 | 0);
  for (let i = 0; i < n; i++) {
    const a = (i + R() * .8) / n * 6.283, d = r * (.35 + .4 * Math.sqrt(R()));
    flower(F, cx + Math.cos(a) * d, cy + Math.sin(a) * d, .2 + .16 * R(), R, .15 + .4 * d / r, false);
  }
  for (let i = 0; i < Math.round(120 * r); i++) { const a = R() * 6.283, q = Math.sqrt(R()); crystal(F.rime, cx + Math.cos(a) * q * r * .85, cy + Math.sin(a) * q * r * .85, q, .1 + .5 * q, R); }
  return [F.melt, F.haze, F.rime];
}

/* ---------------- fire ---------------- */
function fireLayers(wall) {
  return {
    toast: new Layer(3, TOAST, { ...KEEP }),
    soot: new Layer(3, SOOT, { ...KEEP }),
    ash: new Layer(3, ASH, { ...KEEP, hold: 25, fade: 90, prints: wall ? null : { k: 3, pal: SOOT, by: 2 } }),
    ember: new Layer(3, null, { ...KEEP, noCol: true, hold: 0, fade: 3, fxk: [0, 1] }),
  };
}
/* a flame's tongue burnt in: a tapered stroke from (x, y), on along (dx, dy) and curling out to side (sx, sy) */
function tongue(L, x, y, dx, dy, sx, sy, len, wd, a, w) {
  L.stroke(a, [x, y, wd, x + dx * len * .5 + sx * len * .22, y + dy * len * .5 + sy * len * .22, wd * .6, x + dx * len + sx * len * .4, y + dy * len + sy * len * .4, wd * .1], w);
}
function fireBand(cx, cy, ux, uy, half, R) {
  const { toast, soot, ash, ember } = fireLayers(false), nx = -uy, ny = ux, ang = Math.atan2(uy, ux);
  const at = (s) => { const px = cx + ux * s, py = cy + uy * s, o = .06 * vn(px * 1.2 + 2.3, py * 1.2 + 8.1); return [px + nx * o, py + ny * o, .19 + .11 * vn(px * 2.1 + 4.4, py * 2.1 + .7)]; };
  for (let s = -half; s <= half + 1e-6; s += .09) {
    const [x, y, w] = at(s);
    const b = vn(x * 3.1 + 5.5, y * 3.1 + 1.7);   // (heat discolours it in blotches)
    toast.soft(.3 + .2 * b, x + nx * b * .08, y + ny * b * .08, .15, w * (2 + .7 * b), ang, .2);
    soot.soft(.62, x, y, .12, w * 1.2, ang, 0);
    soot.soft(.55, x, y, .1, w * .6, ang, 0);
    ember.soft(.4, x, y, .09, w * .5, ang, 0);
  }
  const n = Math.round(26 * half);
  for (let i = 0; i < n; i++) {   // the flames licked on the way it went, and out
    const s = (R() * 2 - 1) * half, [x, y, w] = at(s), side = R() < .5 ? 1 : -1, q = side * w * (.1 + .75 * R());
    tongue(soot, x + nx * q, y + ny * q, ux, uy, nx * side, ny * side, .16 + .26 * R(), .07 + .06 * R(), .3 + .25 * R(), .3 + .4 * Math.abs(q) / w);
  }
  for (let i = 0; i < Math.round(60 * half); i++) {   // char, and the embers in it
    const s = (R() * 2 - 1) * half, [x, y, w] = at(s), q = gauss(R) * .4 * w;
    soot.dot(.7, x + nx * q, y + ny * q, .01 + .025 * R() * R());
    if (R() < .3) ember.dot(.5 + .5 * R(), x + nx * q * 1.1, y + ny * q * 1.1, .01 + .03 * R() * R());
  }
  for (let i = 0; i < Math.round(50 * half); i++) {   // ash
    const s = (R() * 2 - 1) * half, [x, y, w] = at(s), q = gauss(R) * .5 * w;
    if (R() < .65) ash.dot(.5 + .35 * R(), x + nx * q, y + ny * q, .008 + .016 * R(), .4);
    else { const a = R() * 6.28, l = .02 + .035 * R(); ash.line(.5, .022, x + nx * q, y + ny * q, x + nx * q + Math.cos(a) * l, y + ny * q + Math.sin(a) * l, .4); }
  }
  return [toast, soot, ash, ember];
}
/* scorch round a point: a blast, the soot thrown out in streaks all round. up: on a wall, soot rises (-y) */
function firePatch(cx, cy, r, R, wall = false) {
  const { toast, soot, ash, ember } = fireLayers(wall);
  toast.soft(.34, cx, cy, r * 1.15, r * 1.05, R() * 3, .25);
  soot.soft(.7, cx, cy, r * .55, r * .5, R() * 3);
  for (let i = 0; i < 4; i++) { const a = R() * 6.28, d = r * .3 * R(); soot.soft(.35, cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * .35, r * .28, a, .1); }
  if (wall) {   // the plume: soot carried up the wall, widening and thinning as it goes
    for (let k = 1; k <= 7; k++) { const h = k / 7, y = cy - r * 2.2 * h; soot.soft(.5 * (1 - h * .75), cx + (R() - .5) * r * .2 * h, y, r * (.35 + .5 * h), r * (.4 + .2 * h), Math.PI / 2, .2 + .6 * h); }
    for (let i = 0; i < 6; i++) { const x = cx + (R() - .5) * r * .8, l = r * (1 + 1.2 * R()); tongue(soot, x, cy - r * .2, 0, -1, (R() - .5), 0, l, .04 + .03 * R(), .3, .3); }
  }
  const m = Math.round(22 * r + 6);
  for (let i = 0; i < m; i++) {   // streaks thrown out
    const a = R() * 6.283, d = r * (.25 + .25 * R()), dx = Math.cos(a), dy = Math.sin(a), s = R() < .5 ? 1 : -1;
    tongue(soot, cx + dx * d, cy + dy * d, dx, dy, -dy * s * .3, dx * s * .3, r * (.3 + .55 * R()), .05 + .04 * R(), .35 + .25 * R(), .25 + .5 * R());
  }
  for (let i = 0; i < Math.round(80 * r + 10); i++) {
    const a = R() * 6.283, d = Math.abs(gauss(R)) * r * .4, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    soot.dot(.65, x, y, .008 + .02 * R() * R());
    if (!wall && R() < .5) ember.dot(.6 + .4 * R(), x, y, .009 + .022 * R());
    if (!wall && R() < .5) ash.dot(.5 + .3 * R(), x + (R() - .5) * .05, y + (R() - .5) * .05, .006 + .012 * R(), .4);
  }
  if (!wall) ember.soft(.5, cx, cy, r * .4, r * .36, 0);
  return [toast, soot, ash, ember];
}

/* a fiery explosion's scorch over its squares: blotches of soot, streaks thrown out from its middle */
function fireField(cx, cy, r, R) {
  const { toast, soot, ash, ember } = fireLayers(false);
  toast.soft(.38, cx, cy, r * 1.15, r * 1.1, R() * 3, .2);
  soot.soft(.72, cx, cy, r * .42, r * .4, R() * 3);
  for (let i = 0; i < 7; i++) { const a = R() * 6.28, d = r * .55 * Math.sqrt(R()); soot.soft(.3 + .2 * R(), cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * (.22 + .2 * R()), r * (.18 + .15 * R()), a, .1 + .3 * d / r); }
  for (let i = 0; i < 34; i++) {
    const a = R() * 6.283, d = r * (.2 + .3 * R()), dx = Math.cos(a), dy = Math.sin(a), s = R() < .5 ? 1 : -1;
    tongue(soot, cx + dx * d, cy + dy * d, dx, dy, -dy * s * .25, dx * s * .25, r * (.35 + .45 * R()), .06 + .05 * R(), .3 + .25 * R(), .2 + .6 * R());
  }
  for (let i = 0; i < 150; i++) {
    const a = R() * 6.283, d = Math.abs(gauss(R)) * r * .45, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    soot.dot(.6, x, y, .01 + .025 * R() * R());
    if (R() < .25) ember.dot(.5 + .5 * R(), x, y, .01 + .03 * R() * R());
    if (R() < .4) ash.dot(.45 + .35 * R(), x + (R() - .5) * .06, y + (R() - .5) * .06, .008 + .015 * R(), .4);
  }
  ember.soft(.45, cx, cy, r * .45, r * .42, 0);
  return [toast, soot, ash, ember];
}

/* ---------------- lightning ---------------- */
function boltLayers() {
  return {
    scorch: new Layer(3, SCORCH, { ...KEEP }),
    burn: new Layer(3, BURN, { wetHold: 220, wetGone: 320 }),   // (the core, fused glassy: it catches the light)
    fern: new Layer(3, BURN, { ...KEEP }),
    hot: new Layer(3, null, { ...KEEP, noCol: true, hold: 0, fade: 2, fxk: [0, 1] }),
  };
}
/* a branch of a Lichtenberg figure: a random walk out from (x, y), thinning; it forks as it goes */
function branch(L, hot, x, y, a, len, wd, w0, R, depth = 0) {
  const step = .03; let d = 0;
  while (d < len) {
    a += (R() - .5) * .85;
    const nx = x + Math.cos(a) * step, ny = y + Math.sin(a) * step, k = d / len, ww = wd * (1 - .55 * k);
    L.line(.9 - .35 * k, Math.max(.012, ww), x, y, nx, ny, w0 + d * 1.5);
    if (depth < 2) hot.line(.9 - .5 * k, Math.max(.02, ww * 1.6), x, y, nx, ny, w0 + d * 1.5);
    if (depth < 4 && R() < .26) branch(L, hot, nx, ny, a + (R() < .5 ? 1 : -1) * (.45 + .6 * R()), (len - d) * (.45 + .3 * R()), ww * .75, w0 + d * 1.5, R, depth + 1);
    x = nx; y = ny; d += step;
  }
}
function boltBand(cx, cy, ux, uy, half, R) {
  const { scorch, burn, fern, hot } = boltLayers(), nx = -uy, ny = ux, ang = Math.atan2(uy, ux);
  // the core: jagged, through points fixed where it crosses into the next square (so the squares join up)
  const off = (s) => { const px = cx + ux * s, py = cy + uy * s; return .09 * vn(px * 3.7 + 1.3, py * 3.7 + 9.9); };
  const pts = [[-half, off(-half)]], m = 3 + (R() * 3 | 0);
  for (let i = 1; i <= m; i++) pts.push([-half + 2 * half * (i - .3 + .6 * R()) / (m + 1), (R() - .5) * .16]);
  pts.push([half, off(half)]);
  const P = pts.map(([s, o]) => [cx + ux * s + nx * o, cy + uy * s + ny * o]);
  for (let i = 0; i + 1 < P.length; i++) {
    const [x0, y0] = P[i], [x1, y1] = P[i + 1];
    burn.line(.95, .05, x0, y0, x1, y1, 0); hot.line(1, .08, x0, y0, x1, y1, 0);
    scorch.soft(.5, (x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) * .7, .15, Math.atan2(y1 - y0, x1 - x0));
  }
  // the ferns off it, both ways
  const nb = 4 + (R() * 4 | 0);
  for (let i = 0; i < nb; i++) {
    const j = R() * (P.length - 1), i0 = Math.floor(j), f = j - i0, [x0, y0] = P[i0], [x1, y1] = P[Math.min(P.length - 1, i0 + 1)];
    const side = R() < .5 ? 1 : -1, a = Math.atan2(ny * side, nx * side) + (R() - .5) * 1.2 + (R() - .5) * .6 * Math.sign(ux + uy);
    branch(fern, hot, x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, a, .18 + .32 * R(), .04, 0, R);
  }
  return [scorch, burn, fern, hot];
}
function boltPatch(cx, cy, r, R) {
  const { scorch, burn, fern, hot } = boltLayers();
  scorch.soft(.4, cx, cy, r * .45, r * .4, R() * 3);
  burn.dot(.9, cx, cy, r * .09);
  const n = 6 + (R() * 4 | 0);
  for (let i = 0; i < n; i++) branch(fern, hot, cx, cy, (i + R() * .7) / n * 6.283, r * (.7 + .6 * R()), .038, 0, R);
  return [scorch, burn, fern, hot];
}

/* ---------------- where they go ---------------- */
const GROW = { 2: .3, 3: .7, 6: .14 };
/* a beam (fx: 2 fire, 3 cold, 6 lightning) across square (x, y), going (ux, uy) */
export function beamMark(st, fx, x, y, ux, uy, R = Math.random) {
  const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
  const half = (Math.abs(ux) > .3 && Math.abs(uy) > .3 ? .7071 : .5) + .04;
  const L = fx === 3 ? frostBand(x + .5, y + .5, ux, uy, half, R) : fx === 2 ? fireBand(x + .5, y + .5, ux, uy, half, R) : fx === 6 ? boltBand(x + .5, y + .5, ux, uy, half - .04, R) : null;
  if (L) stamp(st, L, GROW[fx]);
}
/* round a point on the floor (cx, cz): under a body a beam hit, r its reach. clip: only this square [x, y, 1, 1] */
export function patchMark(st, fx, cx, cz, r, clip = null, R = Math.random) {
  const L = fx === 3 ? frostPatch(cx, cz, r, R) : fx === 2 ? firePatch(cx, cz, r, R) : fx === 6 ? boltPatch(cx, cz, r, R) : null;
  if (L) stamp(st, L, GROW[fx] * (1 + r * .4), clip);
}
/* an explosion (fx 21 fiery, 22 frosty) over the squares NetHack drew of it: one pattern round its middle, cut to
   each square drawn (and to the floor: ok(x, y)) */
export function blastMark(st, fx, cells, ok, R = Math.random) {
  const kind = fx === 21 ? 2 : fx === 22 ? 3 : 0; if (!kind || !cells.length) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of cells) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, r = Math.max(.5, (Math.max(x1 - x0, y1 - y0) + 1) * .5 * .66);   // (inside its squares: cut at their edge, it'd show a straight line)
  const L = kind === 3 ? frostField(cx, cy, r, R) : fireField(cx, cy, r, R);
  for (const [x, y] of cells) if (ok(x, y)) stamp(st, L, GROW[kind] * 1.6, [x, y, 1, 1]);
}
/* on a wall where a beam bounced: face f of wall square (cx, cz) (blood.js wallFace), at height y (from the floor);
   u0, v0 the face's corner in the wall atlas, T its height */
export function wallMark(st, fx, u0, v0, T, y = .5, R = Math.random) {
  const x = u0 + .5 + (R() - .5) * .12, yy = v0 + (T - y), clip = [u0, v0, 1, T];
  const L = fx === 3 ? frostPatch(x, yy, .34, R, true) : fx === 2 ? firePatch(x, yy, .3, R, true) : fx === 6 ? boltPatch(x, yy, .38, R) : null;
  if (!L) return;
  stamp(st, L.filter((l) => !l.opts.noCol && !l.opts.fxk?.[1]), GROW[fx], clip);   // (no glow nor glitter on the walls)
}
