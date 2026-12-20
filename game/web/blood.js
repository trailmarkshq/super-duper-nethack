/* Blood on the floor (2026-12-09). The drops thrown off a blow the hero lands (and sees land) fly through the air
   (world3d bleed, the fight bits) and each leaves its own mark where it comes down, so the stain on the floor is
   the spray itself, carried a square or two on from the one hit, wherever the drops went:
     a drop that comes down steep and slow  a round spot; a big one throws a crown of tiny spines round it
     one that comes in fast and low        a long ellipse along its way, a tail on the far end and often a
                                           little satellite drop beyond (how real spatter shows its direction)
   How they're thrown (launches) goes by the weapon family (motions.js) and the way the blow went:
     slash   cast off sideways across the blow, fast and low: a line of long drops
     thrust  straight on behind the target in a narrow fan
     smash   a wide burst, many, higher and rounder (clubs, maces, hammers, flails, staffs)
     chop    fewer, heavier drops ahead (axes)
     whip    thin, fast, very low flicks to the side
     fist    a few, slow
   and every hit drips straight down where the one hit stands, so a long fight leaves a dark patch there and a
   fight that moves leaves a trail.

   Strict NetHack (strict-gameplay memory): the marks say only what the game already told. Each hit leaves a
   fixed amount, set by the weapon and the size of the one hit (both visible), never by the damage or by how hurt
   it is, which NetHack doesn't show. No stain for a blow the hero didn't see (blind, or out of sight). What bleeds
   follows NetHack's has_blood (mondata.h): no blood from undead but vampires, golems but flesh ones, blobs,
   jellies, puddings, fungi, vortices, lights, elementals. Insects and spiders have pale ichor. Hallucinating, the
   floor's shader turns every stain a nonsense colour (what it is would tell what was hit).

   How it's drawn: one stain map for the level, read by the floor's shader ("world" mode in world3d's dissolve),
   so no meshes and no new programs in play. Its left half is the colour (A = how much), the right half how wet
   (R), which makes the floor glossy there. Painted on 2D canvases in tile units (S pixels a square) and sent up a
   row at a time (DataTexture updateRanges), only the rows a stain touches. Stains dry by the game's turn (patch
   0041): wet and red for a few turns, then darkening to brown; dry ones are baked into one canvas and leave the
   list that's redrawn. Each level keeps its stains while the game runs (not yet across a save).

   The elements leave their marks in the same map (marks.js: frost, scorch, lightning burns), and use two more
   channels of its wet half: G glitter (frost; the floor's shader twinkles it) and B glow (embers; it burns, and
   flickers). A mark can grow in (rec.grow seconds, each op or piece of one with its own `when` 0..1): redrawn
   each frame till it's done. Only the part of the map a stain touches is redrawn and sent up. */
import * as THREE from "./three.js";

const S = 24;   // stain pixels a square (the floor itself has 32)
const WET_HOLD = 6, WET_GONE = 45;   // turns: glossy, then dull
const DRY_FROM = 12, DRY_BY = 320;   // turns: red to brown; after DRY_BY it's baked
// sRGB: fresh, dried
const PAL = [
  [[66, 11, 9], [34, 16, 12]],      // blood
  [[100, 94, 38], [54, 50, 24]],    // ichor
  [[16, 18, 22], [24, 26, 30]],     // water dampness
  [[16, 12, 10], [28, 24, 21]],     // scorch / lightning char
  [[178, 206, 236], [135, 165, 198]], // frost / rime
  [[58, 66, 26], [38, 42, 24]],     // acid etch
];

const FAMILY = {
  slash: "slash", great: "great", mslash: "slash",
  thrust: "thrust", reach: "thrust", mthrust: "thrust",
  chop: "chop",
  smash: "smash", flail: "smash", staff: "smash", bash: "smash", msmash: "smash", slam: "smash", butt: "smash",
  whip: "whip",
  // a monster's own blows (motions.js monMotion, forBody): claws rake drops off to the side, teeth and hugs mostly
  // drip, stings and beaks drive a fan straight on, a kick or a rearing stamp bursts
  claw: "slash", bite: "fist", pounce: "fist", hug: "fist", coil: "fist", peck: "thrust", sting: "thrust", tent: "thrust",
  mkick: "smash", rear: "smash", lunge: "fist",
  goo: "goo",   // (a jelly's or a blob's, whatever hit it: a few thick globs)
};

/* what this creature bleeds: 0 blood, 1 ichor, 2 its own goo (a blob, a jelly, a pudding: in its own colour,
   gooPal), -1 nothing. m is its MONS row ([name, class, size, flags, colour, ...]), mat what world3d's sfxMat
   says it's made of */
export function bloodOf(m, mat) {
  if (!m) return 0;
  const [n, c] = m;
  if (/^(flesh golem)$/.test(n)) return 0;
  if (/vampire/.test(n)) return 0;
  if (n === "stalker") return 0;
  if (c === "b" || c === "j" || c === "P") return 2;
  if ("Z M W L ' F v y E".split(" ").includes(c) || c === " ") return -1;
  if (/skeleton|ghost|shade/.test(n)) return -1;
  if (mat === "metal" || mat === "stone" || mat === "wood" || mat === "soft" || mat === "air" || mat === "goo" || mat === "bone") return -1;
  if (mat === "chitin") return 1;
  return 0;
}

/* a goo's colours from its own (NetHack's colour for it, as "#rrggbb"): fresh a little darker than it shows,
   dried darker still and duller */
export function gooPal(hex) {
  const n = parseInt(String(hex).replace("#", ""), 16) || 0x888888, c = [(n >> 16) & 255, (n >> 8) & 255, n & 255], l = (c[0] + c[1] + c[2]) / 3;
  return [c.map((v) => Math.round((v * .75 + l * .25) * .42)), c.map((v) => Math.round((v * .5 + l * .5) * .26))];
}

/* blows that draw no blood: a touch (a nymph's hands, a lich's cold), being engulfed, an explosion, anything odd */
export const NO_BLOOD = new Set(["touch", "engulf", "burst", "lunge"]);

const sm = (t) => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

/* the wall atlas (wallFace): each map square has room for its four faces, two by two, each a square wide and
   WALL_T high (above that the marks are cut off: a drop doesn't fly that high). Faces: 0 north (its normal -z), 1
   east (+x), 2 south (+z), 3 west (-x). Along a face runs world z (east, west faces) or x (north, south); down it,
   from the top. The shaders (world3d wallStainGLSL) find the same place from the fragment's position and normal */
export const WALL_T = 1.3, WALL_CELL = [2, 2 * WALL_T];
export function wallFace(cx, cz, f) { return [cx * WALL_CELL[0] + (f & 1), cz * WALL_CELL[1] + (f >> 1) * WALL_T]; }

export class Stains {
  /* a stain map wu by hu units (squares on the floor; on the walls, the atlas's), S pixels a unit; wet: a second
     half that says how wet (the floor's gloss) */
  constructor(wu, hu, S = 24, wet = true) {
    this.S = S; this.hasWet = wet;
    const w = Math.ceil(wu * S), h = Math.ceil(hu * S); this.w = w; this.h = h;
    const cv = () => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
    this.colC = cv(); this.dryC = cv();
    this.col = this.colC.getContext("2d", { willReadFrequently: true });
    this.dry = this.dryC.getContext("2d", { willReadFrequently: true });   // (on the CPU like the others: copying a GPU canvas into them was a read-back every flush)
    if (wet) { this.wetC = cv(); this.wet = this.wetC.getContext("2d", { willReadFrequently: true }); this.fxC = cv(); this.fx = this.fxC.getContext("2d", { willReadFrequently: true }); }
    this.tw = wet ? w * 2 : w;
    this.data = new Uint8Array(this.tw * h * 4);
    const t = this.tex = new THREE.DataTexture(this.data, this.tw, h, THREE.RGBAFormat);
    t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
    this.levels = new Map();   // ledger -> every stain made there
    this.list = []; this.live = []; this.turn = 0; this.game = null; this.ledger = null;
    this.dirty = null;   // [row0, row1) fallback or per-tile-row mask
    this.dirtyBand = new Uint8Array(Math.ceil(h / S)); this.dirtyAny = false;
    this.dirtyX = new Float32Array(this.dirtyBand.length * 2);   // each band's columns to redraw, [x0, x1) in pixels
    this.growing = [];   // marks still growing in (animate)
  }

  /* a new game (another hero, or the turn went back): the stains of the last one go */
  setGame(key, turn) {
    const old = (this.game != null && key !== this.game) || turn < this.turn - 1;
    this.game = key;
    if (old) { this.levels.clear(); this.turn = turn; if (this.ledger != null) this.level(this.ledger); }
    return old;
  }
  /* arriving on a level: its own stains, as dry as they've got since */
  level(ledger) {
    this.ledger = ledger;
    let L = this.levels.get(ledger); if (!L) this.levels.set(ledger, (L = []));
    this.list = L; this.live = []; this.growing = [];
    this.dry.clearRect(0, 0, this.w, this.h);
    for (const s of L) {
      if (s.fade > 0 && this.turn - s.t >= s.fade) continue;
      if (!s.fade && this.turn - s.t >= DRY_BY) this.draw(this.dry, s, 1, 0);
      else this.live.push(s);
    }
    this.redrawAll();
  }
  redrawAll() { this.dirtyBand.fill(1); this.dirtyAny = true; this.flush(true); }

  /* the turn moved: the live stains dry a step (redrawn only when it shows: a few steps of wet and of colour) */
  tick(turn) {
    if (!Number.isFinite(turn) || turn === this.turn) return;
    this.turn = turn;
    if (!this.live.length) return;
    const keep = [];
    for (const s of this.live) {
      const st = this.stage(s);
      if (st !== s.st) { s.st = st; this.mark(s); }
      if (s.fade > 0) {
        if (turn - s.t >= s.fade) { const j = this.list.indexOf(s); if (j >= 0) this.list.splice(j, 1); continue; }
        keep.push(s);
      } else if (turn - s.t >= DRY_BY) this.draw(this.dry, s, 1, 0);
      else keep.push(s);
    }
    this.live = keep;
    this.flush();
  }
  ages(s) {
    const a = Math.max(0, this.turn - s.t);
    const wh = s.wetHold ?? WET_HOLD, wg = s.wetGone ?? WET_GONE;
    const w = wg <= wh ? 0 : 1 - sm((a - wh) / (wg - wh));
    let al = s.fade > 0 ? 1 - sm((a - (s.hold ?? 0)) / Math.max(1, s.fade - (s.hold ?? 0))) : 1;
    if (s.inDur) al *= sm((a - (s.inAt || 0)) / s.inDur);   // (one that comes on later: frost's melt water)
    return [sm((a - DRY_FROM) / (DRY_BY - DRY_FROM)), w, al];
  }
  stage(s) {
    const [d, w, al] = this.ages(s);
    if (s.fade > 0 || s.inDur) return Math.round(al * (s.fxk ? 16 : 10)) * 8 + (this.hasWet ? Math.round(w * 6) : 0);
    return Math.round(d * 14) * 8 + (this.hasWet ? Math.round(w * 6) : 0);
  }
  mark(s) {
    const S = this.S, b0 = Math.max(0, Math.floor((s.bb[1] * S - 2) / S)), b1 = Math.min(this.dirtyBand.length, Math.ceil((s.bb[3] * S + 2) / S));
    const x0 = Math.max(0, Math.floor(s.bb[0] * S - 3)), x1 = Math.min(this.w, Math.ceil(s.bb[2] * S + 3)), X = this.dirtyX;
    if (x1 <= x0) return;
    for (let b = b0; b < b1; b++) {
      if (!this.dirtyBand[b]) { this.dirtyBand[b] = 1; X[b * 2] = x0; X[b * 2 + 1] = x1; }
      else { X[b * 2] = Math.min(X[b * 2], x0); X[b * 2 + 1] = Math.max(X[b * 2 + 1], x1); }
    }
    if (b1 > b0) this.dirtyAny = true;
  }
  /* the marks growing in: how far each has got (rec.prog), redrawn this frame */
  animate() {
    if (!this.growing.length) return;
    const t = performance.now() / 1000;
    this.growing = this.growing.filter((s) => {
      const p = Math.max(0, (t - s.grow0) / s.grow), q = Math.min(1, p), st = Math.round(q * 24);
      if (st !== s.gst) { s.gst = st; s.prog = q; this.mark(s); }
      if (p >= 1) { s.prog = 1; return false; }
      return true;
    });
  }

  /* the part marked: the baked dry stains, the live ones over them, into the texture (one upload per row of each
     band, only the columns it touches). The wet half: R how wet, G glitter, B glow (from the fx canvas, drawn
     additively, so read back premultiplied) */
  flush(all) {
    this.animate();
    if (!this.dirtyAny) return;
    this.dirtyAny = false;
    const S = this.S, w = this.w, C = this.col, Wt = this.wet, Fx = this.fx, D = this.data, rw = this.tw * 4, hw = w * 4;
    const bands = [];
    if (all) {
      this.dirtyBand.fill(0);
      bands.push([0, this.h, 0, w]);
    } else {
      const db = this.dirtyBand, X = this.dirtyX;
      let b = 0;
      while (b < db.length) {
        if (!db[b]) { b++; continue; }
        const start = b; let x0 = X[b * 2], x1 = X[b * 2 + 1];
        while (b < db.length && db[b]) { db[b] = 0; x0 = Math.min(x0, X[b * 2]); x1 = Math.max(x1, X[b * 2 + 1]); b++; }
        bands.push([Math.max(0, start * S - 2), Math.min(this.h, b * S + 2), x0, x1]);
      }
    }
    if (!bands.length) return;
    for (const [r0, r1, x0, x1] of bands) {
      const h = r1 - r0, ww = x1 - x0; if (h <= 0 || ww <= 0) continue;
      const clip = (g) => { g.clearRect(x0, r0, ww, h); g.save(); g.beginPath(); g.rect(x0, r0, ww, h); g.clip(); };
      clip(C); C.drawImage(this.dryC, x0, r0, ww, h, x0, r0, ww, h);
      if (Wt) { clip(Wt); clip(Fx); Fx.globalCompositeOperation = "lighter"; }
      const X0 = (x0 - 2) / S, X1 = (x1 + 2) / S, Y0 = (r0 - 2) / S, Y1 = (r1 + 2) / S;
      for (const s of this.live) {
        if (s.bb[3] < Y0 || s.bb[1] > Y1 || s.bb[2] < X0 || s.bb[0] > X1) continue;
        const [d, wt, al] = this.ages(s);
        if (al <= .01) continue;
        if (!s.noCol) this.draw(C, s, d, 0, al);
        if (Wt && wt > 0 && al > .05 && !s.noCol) this.draw(Wt, s, 0, wt * al, 1);
        if (Fx && s.fxk && (s.fxk[1] || (s.prog ?? 1) >= 1)) this.draw(Fx, s, 0, 0, al, s.fxk);   // (glitter once it's grown)
      }
      C.restore(); if (Wt) { Wt.restore(); Fx.globalCompositeOperation = "source-over"; Fx.restore(); }
      const ci = C.getImageData(x0, r0, ww, h).data, wi = Wt ? Wt.getImageData(x0, r0, ww, h).data : null, fi = Wt ? Fx.getImageData(x0, r0, ww, h).data : null, ow = ww * 4;
      for (let y = 0; y < h; y++) {
        const o = (r0 + y) * rw + x0 * 4;
        D.set(ci.subarray(y * ow, (y + 1) * ow), o);
        if (wi) for (let x = 0; x < ww; x++) {
          const i = y * ow + x * 4, p = o + hw + x * 4, fa = fi[i + 3] / 255;
          D[p] = wi[i + 3]; D[p + 1] = fi[i + 1] * fa; D[p + 2] = fi[i + 2] * fa; D[p + 3] = 255;
        }
        if (!all) { this.tex.addUpdateRange(o, ow); if (wi) this.tex.addUpdateRange(o + hw, ow); }   // (three sends each range up as a piece of one row)
      }
    }
    if (all) this.tex.clearUpdateRanges();
    this.tex.needsUpdate = true;
  }

  /* one stain onto a canvas: in its colour d (0 fresh, 1 dried), or (wet > 0) in white at that strength, or (rgb, a
     mark's glitter and glow: [g, b]) into the fx canvas. Ops: 0 an ellipse, 1 a stroke (a centre line with a width at
     each point), 2 a line, 3 a soft ellipse (fading out to its edge), 4 many lines of one width in one stroke
     [4, a, width, (x0, y0, x1, y1, when)...], 5 many dots in one fill [5, a, (x, y, r, when)...]. A mark growing in
     (s.prog < 1) draws only what has come (its `when`s) */
  draw(ctx, s, d, wet, fadeA = 1, fx = null) {
    if (s.noCol && !fx) return;
    const P = s.pal || PAL[s.k] || PAL[0], sh = s.sh, S = this.S;
    let rgb, am = 1;
    if (fx) rgb = [0, Math.round(255 * fx[0]), Math.round(255 * (fx[1] || 0))];
    else if (wet > 0) { rgb = [255, 255, 255]; am = wet; }
    else { const c = (i) => Math.min(255, Math.round((P[0][i] + (P[1][i] - P[0][i]) * d) * sh)); rgb = [c(0), c(1), c(2)]; }
    const css = (a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
    ctx.fillStyle = ctx.strokeStyle = css(am);
    if (s.clip) { ctx.save(); ctx.beginPath(); ctx.rect(s.clip[0] * S, s.clip[1] * S, s.clip[2] * S, s.clip[3] * S); ctx.clip(); }
    const ka = (s.pal && s.goo ? .6 : 1) * fadeA;   // (a jelly's goo: see-through)
    const pr = s.prog ?? 1, W = s.when;
    for (let i = 0; i < s.ops.length; i++) {
      const op = s.ops[i];
      if (W && W[i] > pr) continue;
      ctx.globalAlpha = Math.min(1, op[1] * ka);
      const t = op[0];
      if (t === 2) {
        ctx.beginPath(); ctx.lineCap = "round"; ctx.lineWidth = Math.max(.8, op[6] * S);
        ctx.moveTo(op[2] * S, op[3] * S); ctx.lineTo(op[4] * S, op[5] * S); ctx.stroke();
        continue;
      }
      if (t === 4) {
        ctx.beginPath(); ctx.lineCap = "round"; ctx.lineWidth = Math.max(.8, op[2] * S);
        for (let k = 3; k < op.length; k += 5) { if (op[k + 4] > pr) continue; ctx.moveTo(op[k] * S, op[k + 1] * S); ctx.lineTo(op[k + 2] * S, op[k + 3] * S); }
        ctx.stroke(); continue;
      }
      if (t === 5) {
        ctx.beginPath();
        for (let k = 2; k < op.length; k += 4) { if (op[k + 3] > pr) continue; const x = op[k] * S, y = op[k + 1] * S, r = Math.max(.5, op[k + 2] * S); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }
        ctx.fill(); continue;
      }
      if (t === 3) {   // (a soft blot in this colour, drawn once and stamped: a gradient made each time costs)
        ctx.save(); ctx.globalAlpha = Math.min(1, op[1] * ka * am); ctx.translate(op[2] * S, op[3] * S); ctx.rotate(op[6]); ctx.scale(Math.max(.5, op[4] * S), Math.max(.5, op[5] * S));
        ctx.drawImage(softSprite(rgb), -1, -1, 2, 2); ctx.restore();
        continue;
      }
      ctx.beginPath();
      if (t === 0) ctx.ellipse(op[2] * S, op[3] * S, Math.max(.5, op[4] * S), Math.max(.5, op[5] * S), op[6], 0, Math.PI * 2);
      else {   // a stroke: a centre line with a width at each point, as one shape with round ends
        const n = (op.length - 2) / 3, L = [], Rr = [];
        for (let i = 0; i < n; i++) {
          const x = op[2 + i * 3], y = op[3 + i * 3], wd = op[4 + i * 3];
          const a = op[2 + Math.max(0, i - 1) * 3], b = op[3 + Math.max(0, i - 1) * 3], c2 = op[2 + Math.min(n - 1, i + 1) * 3], e = op[3 + Math.min(n - 1, i + 1) * 3];
          let tx = c2 - a, ty = e - b; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
          L.push([(x - ty * wd / 2) * S, (y + tx * wd / 2) * S]); Rr.push([(x + ty * wd / 2) * S, (y - tx * wd / 2) * S]);
        }
        ctx.moveTo(L[0][0], L[0][1]); for (const p of L) ctx.lineTo(p[0], p[1]);
        for (let i = Rr.length - 1; i >= 0; i--) ctx.lineTo(Rr[i][0], Rr[i][1]);
        ctx.closePath();
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (s.clip) ctx.restore();
  }

  /* one blow's stain: a record its drops add to as they come down (splat). Kept from its first drop. pal: its own
     colours (a jelly's), [[fresh], [dried]] in sRGB */
  begin(k, pal = null, opts = null) {
    return Object.assign({ t: this.turn, k, pal, goo: k === 2 && !!pal, sh: .9 + .2 * Math.random(), ops: [], bb: [Infinity, Infinity, -Infinity, -Infinity], st: -1, kept: false }, opts || {});
  }
  /* the record took ops from n0 on: its bounds grow, it's kept (from its first), and its rows go up this frame */
  took(rec, n0) {
    const ops = rec.ops; if (ops.length === n0) return;
    const bb = rec.bb;
    for (let i = n0; i < ops.length; i++) opBox(ops[i], bb);
    if (!rec.kept) {
      rec.kept = true; rec.st = this.stage(rec);
      this.list.push(rec); if (this.list.length > 1500) this.list.splice(0, this.list.length - 1500);   // (the oldest go from the record only; the baked picture keeps them till the level is left)
      this.live.push(rec);
      if (rec.grow && rec.prog == null) { rec.grow0 = performance.now() / 1000; rec.prog = 0; rec.gst = -1; this.growing.push(rec); }
    }
    this.mark(rec);   // (sent up once a frame, flush)
  }

  /* does a fresh wet blood/ichor/goo stain cover (x, z)? Returns { k, pal } for tracking footprints */
  hasFreshStain(x, z) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i];
      if (!s.prints && (s.fade > 0 || s.k > 2)) continue;
      if (x < s.bb[0] || z < s.bb[1] || x > s.bb[2] || z > s.bb[3]) continue;
      if (s.prints) { if (this.ages(s)[s.prints.by ?? 2] > .45) return s.prints; continue; }   // (frost, ash: a mark's own prints)
      if (this.ages(s)[1] > .28) return { k: s.k, pal: s.pal };
    }
    return null;
  }

  /* damp or bloody footprints left behind a step */
  addFootprint(x, z, ang, side, k, pal = null, alpha = .55) {
    const opts = k === 2 && !pal ? { wetHold: 0, wetGone: 0, hold: 6, fade: 24, sh: 1 } : { wetHold: 0, wetGone: 0, hold: 18, fade: 90 };
    const rec = this.begin(k, pal, opts);
    const sx = -Math.sin(ang) * side * .065, sz = Math.cos(ang) * side * .065;
    const fx = Math.cos(ang), fz = Math.sin(ang);
    rec.ops.push([0, alpha, x + sx + fx * .03, z + sz + fz * .03, .042, .024, ang]);
    rec.ops.push([0, alpha * .85, x + sx - fx * .045, z + sz - fz * .045, .024, .022, ang]);
    this.took(rec, 0);
  }

  /* an acid etch stamped onto the floor (a beam's or a hit's; fire, frost and lightning are marks.js's) */
  addFloorEffect(kind, x, z, r = .42, R = Math.random) {
    const cfg = kind === 8 ? { k: 5, wetHold: 3, wetGone: 16, hold: 20, fade: 120, al: .48 } : null;
    if (!cfg) return;
    const rec = this.begin(cfg.k, null, cfg);
    const n = kind === 6 ? 7 : 5;
    rec.ops.push([0, cfg.al, x, z, r * (.42 + .18 * R()), r * (.35 + .18 * R()), R() * 6.28]);
    for (let i = 0; i < n; i++) {
      const a = R() * 6.283, d = r * (.2 + .5 * R()), rr = r * (.1 + .18 * R());
      if (kind === 6 || kind === 3) {
        const l = r * (.35 + .45 * R());
        rec.ops.push([2, cfg.al * .8, x + Math.cos(a) * d * .4, z + Math.sin(a) * d * .4, x + Math.cos(a) * l, z + Math.sin(a) * l, .025 + .02 * R()]);
      } else {
        rec.ops.push([0, cfg.al * .75, x + Math.cos(a) * d, z + Math.sin(a) * d, rr * 1.4, rr, a]);
      }
    }
    this.took(rec, 0);
  }

  /* a drop came down at (x, z) (squares) going (vx, vy, vz) (squares a second), r its size (half its width on the
     floor, in squares). Its mark: the steeper it came, the rounder; the faster and lower, the longer, with a tail
     and maybe a satellite on along its way; a big steep one a scalloped rim. goo (a jelly's): thick, no tail, it
     smears back the way it came */
  splat(rec, x, z, vx, vy, vz, r, goo = false, R = Math.random) {
    const n0 = rec.ops.length, vh = Math.hypot(vx, vz), dx = vh > 1e-4 ? vx / vh : 1, dz = vh > 1e-4 ? vz / vh : 0;
    this.mark1(rec.ops, x, z, dx, dz, vh, vy, r, goo, R);
    this.took(rec, n0);
  }
  /* the shape of one landing, into ops: (x, y) where (in units), (dx, dy) its way across the surface (unit), vs its
     speed across it, vn its speed into it, r its size. run: down a wall, a big one runs (+y is down there) */
  mark1(ops, x, y, dx, dy, vs, vn, r, goo, R, run = false) {
    const ang = Math.atan2(dy, dx);
    const sinA = Math.abs(vn) / Math.max(1e-4, Math.hypot(vs, vn)), e = Math.min(goo ? 1.8 : 5, 1 / Math.max(.2, sinA));
    const w = r * (1 + .25 * Math.min(1, (vs * vs + vn * vn) / 16));   // (a harder landing spreads a little wider)
    const el = (px, py, a, b, an, al = .93) => ops.push([0, al, px, py, a, b, an]);
    const L = w * e, cx = x + dx * (L - w) * .35, cy = y + dy * (L - w) * .35;
    el(cx, cy, L, w * (e > 1.5 ? .92 : 1), ang);
    if (goo) {   // thick: a second lobe, and a smear back the way it came
      el(cx - dx * w * .7 + (R() - .5) * w * .5, cy - dy * w * .7 + (R() - .5) * w * .5, w * .8, w * .65, ang + (R() - .5), .85);
      ops.push([1, .6, cx - dx * w * .3, cy - dy * w * .3, w * 1.1, cx - dx * w * 1.6, cy - dy * w * 1.6, w * .7, cx - dx * w * 2.6, cy - dy * w * 2.6, w * .2]);
    } else if (e > 1.45) {   // the tail: thinning on along its way from the far end, and the satellite beyond it
      const t0 = L * .75, tl = L * (.5 + .4 * R());
      ops.push([1, .9, cx + dx * t0, cy + dy * t0, w * .7, cx + dx * (t0 + tl * .5), cy + dy * (t0 + tl * .5), w * .35, cx + dx * (t0 + tl), cy + dy * (t0 + tl), w * .08]);
      if (R() < .6) { const d = t0 + tl + w * (1 + 2 * R()); el(cx + dx * d, cy + dy * d, w * .38 * 1.4, w * .38, ang); }
    } else if (w > .045 && R() < .7) {   // a scalloped edge: a few tiny beads right at its rim (spines further out read as a cartoon star)
      const m = 3 + (R() * 4 | 0);
      for (let i = 0; i < m; i++) { const a = R() * 6.283, d = w * (.95 + .3 * R()), rr = w * (.1 + .1 * R()); el(x + Math.cos(a) * d, y + Math.sin(a) * d, rr * 1.5, rr, a); }
    }
    if (run && w > .028 && R() < (goo ? .9 : .75)) {   // on a wall: it runs, thinning, a bead gathering at the end
      const len = (.1 + .3 * R()) * Math.min(2, w / .04) * (goo ? .6 : 1), wb = (R() - .5) * .03;
      ops.push([1, .88, x, y, w * .6, x + wb * .5, y + len * .5, w * .4, x + wb, y + len, w * .25]);
      el(x + wb, y + len + w * .1, w * .3, w * .36, Math.PI / 2, .9);
    }
  }

  /* (the wall atlas) a drop struck face f of wall square (cx, cz), at `along` (0..1 along it) and height y, going
     va along the face, vy up, vn into it. Its mark goes on that face, and where it spills past an end onto the
     next square's same face too, if that's a wall as well (solid(x, z)): each face its own record, cut to it */
  wallSplat(rec, cx, cz, f, along, y, va, vy, vn, r, solid, R = Math.random) {
    const local = [], vs = Math.hypot(va, vy), dx = vs > 1e-4 ? va / vs : 0, dy = vs > 1e-4 ? -vy / vs : 1;
    this.mark1(local, along, WALL_T - y, dx, dy, vs, vn, r, !!rec.pal, R, true);
    const xf = f === 1 || f === 3;   // along runs world z
    for (const sh of [0, -1, 1]) {
      const qx = cx + (xf ? 0 : sh), qz = cz + (xf ? sh : 0);
      if (sh && !solid(qx, qz)) continue;
      if (sh < 0 && along > .3 || sh > 0 && along < .7) continue;   // (only an end it could reach)
      const [u0, v0] = wallFace(qx, qz, f), key = qx + "," + qz + "," + f;
      const W = (rec.walls ||= new Map());
      let wr = W.get(key); if (!wr) { wr = Object.assign(this.begin(rec.k, rec.pal), { t: rec.t, sh: rec.sh, clip: [u0, v0, 1, WALL_T] }); W.set(key, wr); }
      const n0 = wr.ops.length, ox = u0 - sh, oy = v0;
      for (const op of local) { const o = op.slice(); if (o[0] === 0) { o[2] += ox; o[3] += oy; } else for (let k = 2; k < o.length; k += 3) { o[k] += ox; o[k + 1] += oy; } wr.ops.push(o); }
      this.took(wr, n0);
    }
  }
}

/* a soft round blot in a colour, fading out to its edge (Stains.draw's op 3), drawn once a colour */
const SOFT = new Map();
function softSprite(rgb) {
  const key = rgb.join(",");
  let c = SOFT.get(key); if (c) return c;
  if (SOFT.size > 96) SOFT.clear();
  const N = 48; c = document.createElement("canvas"); c.width = c.height = N;
  const g = c.getContext("2d", { willReadFrequently: true }), gr = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);   // (on the CPU, as the maps are: a GPU canvas drawn into them is a read-back each time)
  gr.addColorStop(0, `rgba(${key},1)`); gr.addColorStop(.45, `rgba(${key},.72)`); gr.addColorStop(1, `rgba(${key},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, N, N);
  SOFT.set(key, c); return c;
}

/* grow bb ([x0, y0, x1, y1]) round one op (Stains.draw's kinds) */
export function opBox(op, bb) {
  const t = op[0], ext = (x, y, q) => { if (x - q < bb[0]) bb[0] = x - q; if (y - q < bb[1]) bb[1] = y - q; if (x + q > bb[2]) bb[2] = x + q; if (y + q > bb[3]) bb[3] = y + q; };
  if (t === 0 || t === 3) ext(op[2], op[3], Math.max(op[4], op[5]));
  else if (t === 2) { ext(op[2], op[3], op[6]); ext(op[4], op[5], op[6]); }
  else if (t === 4) for (let k = 3; k < op.length; k += 5) { ext(op[k], op[k + 1], op[2]); ext(op[k + 2], op[k + 3], op[2]); }
  else if (t === 5) for (let k = 2; k < op.length; k += 4) ext(op[k], op[k + 1], op[k + 2]);
  else for (let k = 2; k < op.length; k += 3) ext(op[k], op[k + 1], op[k + 2]);
  return bb;
}

/* the drops a blow throws: [vx, vy, vz, r] each, squares a second and the size of its mark. (ux, uz) the way the
   blow went, side which way a blade swept (+1/-1), K the size of the one hit (bigger, more and bigger drops), far
   how much further they carry (a missile's). The number goes by the weapon and the size, never by the damage */
export function launches(mo, ux, uz, side, K, far = 1, R = Math.random) {
  const fam = FAMILY[mo] || "fist", vx = -uz * side, vz = ux * side, out = [];
  const add = (n, dirX, dirZ, spread, s0, s1, u0, u1, r0, r1, wide = 0) => {
    const base = Math.atan2(dirZ, dirX);
    for (let i = 0; i < n; i++) {
      const a = wide && R() < wide ? R() * 6.283 : base + (R() - .5) * spread, q = R();
      const sp = s0 + (s1 - s0) * R() * (1 - .6 * q), r = 2.1 * (r0 + (r1 - r0) * q * q) * K;   // mostly small; the big ones slower. (2.1: true to scale they'd be specks a texel wide, gone at play zoom)
      out.push([Math.cos(a) * sp * far, (u0 + (u1 - u0) * R()) * (far > 1 ? .75 : 1), Math.sin(a) * sp * far, r]);   // (far: a missile's momentum, flatter and further)
    }
  };
  const N = (n) => Math.round(n * (.6 + .5 * K) * (.85 + .3 * R()));
  if (fam === "slash" || fam === "great") {
    const g = fam === "great" ? 1.3 : 1;
    add(N(15 * g), vx + ux * .55, vz + uz * .55, .55, 2.2 * g, 5.5 * g, .15, .9, .012, .05);   // cast off across the blow
    add(N(4), ux, uz, .9, .6, 2, .4, 1.2, .015, .05);
  } else if (fam === "thrust") add(N(12), ux, uz, .45, 1.6, 6.5, .1, .7, .012, .045);
  else if (fam === "smash") add(N(26), ux, uz, 2.8, .7, 3.6, .6, 2.2, .014, .065, .25);
  else if (fam === "chop") add(N(13), ux, uz, 1.1, 1, 3.2, .5, 1.6, .02, .07);
  else if (fam === "whip") { add(N(11), vx + ux * .3, vz + uz * .3, .4, 3, 6.5, .1, .5, .01, .03); }
  else if (fam === "goo") add(N(7), ux, uz, 1.8, .5, 2.2, .3, 1.1, .016, .042);
  else add(N(7), ux, uz, 1.4, .6, 2.4, .25, .9, .009, .036);   // (lower and smaller: a crowd of same-size round spots reads as polka dots)
  // drips, straight down at its feet
  const nd = 1 + (R() < .6 ? 1 : 0) + (R() < .3 ? 1 : 0);
  for (let i = 0; i < nd; i++) { const a = R() * 6.283, sp = .05 + R() * .25; out.push([Math.cos(a) * sp, -.2, Math.sin(a) * sp, (.012 + .03 * R() * R()) * K]); }
  return out;
}
