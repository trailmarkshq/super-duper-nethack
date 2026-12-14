// Plants: the upper dungeon is still a little alive, and it dies as you go down.
//
// Decoration only, so it follows three rules:
//  - it never stands where the game puts anything: plants grow along the foot of walls and rock,
//    never on doorways, stairs, fountains or other features, and stay low and near the edge of
//    their square, so an item, a trap glyph or an engraving in the middle is never covered;
//  - it never looks like real terrain: NetHack has real trees (and ice), so these are low, soft
//    things that hug the walls; no mushrooms, because fungi are monsters (F) here;
//  - it is built from the same per-square seed as the rest of the level, so a level you come back
//    to has grown the same way, and it dissolves into memory like the walls do.
//
// Colour stays dull: NetHack's 16 colours are the only saturated ones on screen, so the greens are
// olive and grey, and the lamp does the rest.

import { COLNO } from "./winport.js";
import { depthLook } from "./depth.js";

import * as THREE from "./three.js";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sm = (t) => t * t * (3 - 2 * t);

const LIFE = [1, .92, .65, .35, .14, .04];
const DEAD_AT = [0, .05, .2, .38, .45, .38, .22, .08];
const GRIM = [0, 0, .12, .3, .55, .8, 1];
/* how much grows, from where you are. life is green, dead is what's left of it; grim is what takes over below
   (water down the walls, cobwebs: grime.js). Where on a level it all goes is the habitat (world3d updateHabitat) */
export function growthFor(dname, depth, testDepth) {
  if (testDepth > 0) { dname = "The Dungeons of Doom"; depth = testDepth; }
  if (!(depth > 0) || /Sokoban/i.test(dname || "")) return { life: 0, dead: 0, grim: 0 };
  // plenty near the surface, thinning through 3 and 4, mostly dry stems by 5 and 6, gone by 9: read at the aged
  // depth (depth.js), so the kept first two levels come before all of it. fresh: how green it still is there
  const L = depthLook(dname, depth), d = L.aged;
  if (!/Dungeons of Doom/i.test(dname || "")) return { life: 0, dead: 0, grim: GRIM[d - 1] ?? 1 };   // the Mines and below: no plants, the grime still
  return { life: LIFE[d - 1] ?? 0, dead: DEAD_AT[d - 1] ?? 0, grim: GRIM[d - 1] ?? 1, surface: d <= 2, fresh: L.care };
}

/* moss and stain on stone, for the floor and wall builders: [r, g, b] multipliers */
export function mossTint(g, amtLive, amtDead) {
  const m = amtLive * g.life, d = amtDead * g.dead;
  return [(1 - .24 * m) * (1 - .1 * d), (1 + .03 * m) * (1 - .16 * d), (1 - .4 * m) * (1 - .26 * d)];
}

// ------------------------------------------------------------ colours (sRGB, dull)
const LIVE0 = {
  fern: ["#4f5d3a", "#5a6741", "#46533a"], shrub: ["#3f4c35", "#4a573b", "#55623f"], grass: ["#69704a", "#5e6844", "#747a50"],
  ivy: ["#46553a", "#52603f"], stem: "#3d3a2a", petal: "#d6d1c1", heart: "#bfb488",
};
/* where somebody still keeps the place and daylight comes down the window wells (depth.js care), the same plants
   are a little greener and fuller: still dull, never NetHack's green */
const FRESH = {
  fern: ["#516a37", "#5d7540", "#4a6137"], shrub: ["#425834", "#4d6439", "#58703d"], grass: ["#6b7a47", "#617343", "#77834d"],
  ivy: ["#486139", "#546d3e"], stem: "#3f402a", petal: "#dcd8c8", heart: "#c4b98a",
};
const LIVE = {};
const mixHex = (a, b, t) => "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
let liveK = -1;
function setFresh(k) {
  k = Math.round(k * 4) / 4; if (k === liveK) return; liveK = k;
  for (const key in LIVE0) LIVE[key] = Array.isArray(LIVE0[key]) ? LIVE0[key].map((h, i) => mixHex(h, FRESH[key][i], k)) : mixHex(LIVE0[key], FRESH[key], k);
}
setFresh(0);
const DEAD = {
  fern: ["#6b5b42", "#5e503b", "#766446"], shrub: ["#4d4233", "#584b38"], grass: ["#857659", "#796b50"],
  root: ["#4a3e30", "#564836", "#403a31"], stem: "#463b2e",
};
const lin = new Map();
function col(hex) { let c = lin.get(hex); if (!c) { c = new THREE.Color(hex).convertSRGBToLinear(); lin.set(hex, c); } return c; }

// ------------------------------------------------------------ geometry accumulator
class Acc {
  constructor() { this.pos = []; this.col = []; this.sw = []; this.ix = []; }
  v(x, y, z, c, s, k = 1) { this.pos.push(x, y, z); this.col.push(c.r * k, c.g * k, c.b * k); this.sw.push(s); return this.pos.length / 3 - 1; }
  t(a, b, c) { this.ix.push(a, b, c); }
  q(a, b, c, d) { this.ix.push(a, b, c, a, c, d); }
  mesh(mat) {
    if (!this.ix.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("aSway", new THREE.Float32BufferAttribute(this.sw, 1));
    g.setIndex(this.ix); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true;
    return m;
  }
}
const pick = (rnd, a) => a[Math.floor(rnd() * a.length) % a.length];

// ------------------------------------------------------------ plants
/* a fern: fronds that rise from a crown and droop, jagged at the edge. ang points away from the wall. */
function fern(A, rnd, x, z, ang, size, dead) {
  const P = dead ? DEAD : LIVE, n = dead ? 3 + Math.floor(rnd() * 3) : 5 + Math.floor(rnd() * 4);
  for (let f = 0; f < n; f++) {
    const a = ang + (rnd() - .5) * 2.6, L = size * (.75 + rnd() * .45), Hh = size * (dead ? .35 : .75) * (.7 + rnd() * .5);
    const droop = dead ? 1.25 : .9 + rnd() * .3, Wd = size * .16 * (.8 + rnd() * .4), c = col(pick(rnd, P.fern)), seg = 5;
    const ca = Math.cos(a), sa = Math.sin(a), px = -sa, pz = ca;
    let prev = null;
    for (let s = 0; s <= seg; s++) {
      const t = s / seg, r = L * t, y = Math.max(.004, Hh * t * (1.7 - droop * 1.25 * t));
      const w = Wd * Math.sin(Math.PI * Math.min(1, t * 1.08)) * (s % 2 ? 1 : .62), fold = w * .35;
      const cx = x + ca * r, cz = z + sa * r, k = .75 + .4 * t;
      const mid = A.v(cx, y + fold, cz, c, t, k);
      const l = A.v(cx + px * w, y - fold * .4, cz + pz * w, c, t, k * .85), rr = A.v(cx - px * w, y - fold * .4, cz - pz * w, c, t, k * .85);
      if (prev) { A.q(prev[0], prev[1], l, mid); A.q(prev[0], mid, rr, prev[2]); }
      prev = [mid, l, rr];
    }
  }
}

/* a shrub: a few rough clumps of leaves, or, dead, a stand of bare twigs */
const ICO = (() => { const g = new THREE.IcosahedronGeometry(1, 0); const p = g.attributes.position.array.slice(); g.dispose(); return p; })();
function clump(A, rnd, x, y, z, r, c) {
  const base = A.pos.length / 3, sq = .7 + rnd() * .25, seed = rnd() * 100;
  for (let i = 0; i < ICO.length; i += 3) {
    const vx = ICO[i], vy = ICO[i + 1], vz = ICO[i + 2];
    const f = .78 + .34 * hash(Math.round(vx * 9 + seed), Math.round(vy * 9), Math.round(vz * 9));
    const yy = Math.max(-.2 * r, vy * r * sq * f) + y;
    A.v(x + vx * r * f, Math.max(.003, yy), z + vz * r * f, c, Math.min(1, Math.max(0, yy / .3)) * .6, .8 + .35 * (vy + 1) / 2);
  }
  for (let i = 0; i < ICO.length / 3; i += 3) A.t(base + i, base + i + 1, base + i + 2);
}
function twig(A, x0, y0, z0, x1, y1, z1, r0, r1, c, s0, s1) {
  // a three-sided rod
  const d = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize();
  const u = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > .95 ? X_AX : Y_AX).normalize(), v = new THREE.Vector3().crossVectors(d, u);
  const ring = (x, y, z, r, s) => [0, 1, 2].map((q) => { const a = q * 2.094, ca = Math.cos(a) * r, sa = Math.sin(a) * r; return A.v(x + u.x * ca + v.x * sa, y + u.y * ca + v.y * sa, z + u.z * ca + v.z * sa, c, s); });
  const a = ring(x0, y0, z0, r0, s0), b = ring(x1, y1, z1, r1, s1);
  for (let q = 0; q < 3; q++) A.q(a[q], a[(q + 1) % 3], b[(q + 1) % 3], b[q]);
}
const X_AX = new THREE.Vector3(1, 0, 0), Y_AX = new THREE.Vector3(0, 1, 0);
function shrub(A, rnd, x, z, ang, size, dead) {
  if (dead) {
    const c = col(pick(rnd, DEAD.shrub)), n = 4 + Math.floor(rnd() * 4);
    for (let q = 0; q < n; q++) {
      const a = ang + (rnd() - .5) * 2.4, lean = .25 + rnd() * .5, Hh = size * (.6 + rnd() * .6);
      const ex = x + Math.cos(a) * lean * Hh * .6, ez = z + Math.sin(a) * lean * Hh * .6;
      twig(A, x, 0, z, ex, Hh, ez, .011, .003, c, 0, 1);
      const mx = (x + ex) / 2, mz = (z + ez) / 2, b = a + (rnd() < .5 ? .9 : -.9);
      twig(A, mx, Hh * .5, mz, mx + Math.cos(b) * Hh * .3, Hh * .8, mz + Math.sin(b) * Hh * .3, .006, .002, c, .5, 1);
    }
    return;
  }
  const n = 3 + Math.floor(rnd() * 3);
  for (let q = 0; q < n; q++) {
    const a = ang + (rnd() - .5) * 2.2, d = rnd() * size * .5, r = size * (.32 + rnd() * .22);
    clump(A, rnd, x + Math.cos(a) * d, r * .55 + rnd() * size * .25, z + Math.sin(a) * d, r, col(pick(rnd, LIVE.shrub)));
  }
}

/* a tuft of grass: thin blades leaning out */
function tuft(A, rnd, x, z, ang, size, dead) {
  const P = dead ? DEAD : LIVE, n = 5 + Math.floor(rnd() * 6);
  for (let q = 0; q < n; q++) {
    const a = ang + (rnd() - .5) * 3, lean = .2 + rnd() * .5, Hh = size * (.5 + rnd() * .7) * (dead ? .7 : 1), w = .011;
    const bx = x + (rnd() - .5) * .05, bz = z + (rnd() - .5) * .05, c = col(pick(rnd, P.grass));
    const tx = bx + Math.cos(a) * lean * Hh, tz = bz + Math.sin(a) * lean * Hh, ty = dead ? Hh * .55 : Hh;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    const i0 = A.v(bx + px, 0, bz + pz, c, 0, .7), i1 = A.v(bx - px, 0, bz - pz, c, 0, .7), i2 = A.v(tx, ty, tz, c, 1, 1.1);
    A.t(i0, i1, i2);
  }
}

/* a pale cave flower on a thin stem: the one bright living thing, and only near the surface */
function flower(A, rnd, x, z, size) {
  const Hh = size * (.7 + rnd() * .5), lean = (rnd() - .5) * .05, cs = col(LIVE.stem), cp = col(LIVE.petal), ch = col(LIVE.heart);
  const tx = x + lean, tz = z + (rnd() - .5) * .04;
  twig(A, x, 0, z, tx, Hh, tz, .004, .003, cs, 0, 1);
  const r = .03 + rnd() * .012, c = A.v(tx, Hh + .006, tz, ch, 1, 1.1), tilt = .5 + rnd() * .4;
  const rot = rnd() * 6;
  const ring = [];
  for (let p = 0; p < 10; p++) { const a = rot + p * Math.PI / 5, rr = p % 2 ? r * .45 : r; ring.push(A.v(tx + Math.cos(a) * rr, Hh + Math.sin(a) * rr * tilt * .4 - rr * .15, tz + Math.sin(a) * rr, cp, 1, 1.05)); }
  for (let p = 0; p < 10; p++) A.t(c, ring[p], ring[(p + 1) % 10]);
}

/* a leafy stem along a path of points [x, y, z]: (nx, nz) is the outward normal of the surface it
   lies on. Alive, leaves crowd it so it reads as a curtain of green, not a line; dead, it's a bare
   root with a few hairs. Sway is negative: wind only, nothing pushes a plant on a wall. */
function vine(A, rnd, pts, nx, nz, dead, leafK = 1) {
  const c = col(pick(rnd, dead ? DEAD.root : LIVE.ivy)), ax = -nz, az = nx, n = pts.length - 1, w0 = dead ? .014 : .009;
  let prev = null;
  for (let s = 0; s <= n; s++) {
    const t = s / n, [x, y, z] = pts[s], w = w0 * (1 - .6 * t), sw = -.15 - t * .45;
    const l = A.v(x + ax * w, y, z + az * w, c, sw), r = A.v(x - ax * w, y, z - az * w, c, sw);
    if (prev) A.q(prev[0], prev[1], r, l);
    prev = [l, r];
    if (s === 0) continue;
    const nl = dead ? (rnd() < .3 ? 1 : 0) : (rnd() < .85 * leafK ? 2 : 1);
    for (let q = 0; q < nl; q++) {
      const lc = dead ? c : col(pick(rnd, LIVE.ivy)), L = (dead ? .05 : .065 + rnd() * .04) * (1 - .3 * t);
      const a = (rnd() - .5) * 2.4 + (q ? 2.4 : -.7), ca = Math.cos(a), sa = Math.sin(a);   // the leaf's direction in the face
      const off = .012 + rnd() * .02, dy = sa - (dead ? .6 : .25);
      const D = [ax * ca + nx * .45, dy, az * ca + nz * .45], Pp = [-ax * sa, ca, -az * sa];   // along the leaf, across it
      const b = [x + nx * off, y, z + nz * off], hw = dead ? .004 : L * .36;
      const at = (f, g) => [b[0] + D[0] * L * f + Pp[0] * g, b[1] + D[1] * L * f + Pp[1] * g, b[2] + D[2] * L * f + Pp[2] * g];
      const k0 = A.v(...b, lc, sw), k1 = A.v(...at(.45, hw), lc, sw - .1, 1.1), k2 = A.v(...at(1, 0), lc, sw - .15, 1.15), k3 = A.v(...at(.45, -hw), lc, sw - .1, .9);
      A.t(k0, k1, k2); A.t(k0, k2, k3);
    }
  }
}

/* a strand hanging down a wall face: ivy with leaves while alive, a root with hairs when dead.
   (fx, fz) is the face at the top, (nx, nz) the face's outward normal, lean how far the face
   leans back per unit of height. Sway is negative: wind only, nothing pushes a wall plant. */
function strand(A, rnd, fx, top, fz, nx, nz, lean, len, dead) {
  const seg = 8, ax = -nz, az = nx, wig = rnd() * 6, pts = [];
  for (let s = 0; s <= seg; s++) {
    const t = s / seg, y = Math.max(.02, top - len * t), off = .04 - lean * y, sx = Math.sin(wig + t * 5) * .035 * t;
    pts.push([fx + ax * sx + nx * off, y, fz + az * sx + nz * off]);
  }
  vine(A, rnd, pts, nx, nz, dead);
}

/* growth on the rock beside a floor square (dx, dy toward the rock): ferns and grass rooted in the
   slope leaning out over the floor, and creepers down it. All of it stands in the rock's square. */
function rockGrowth(world, A, rnd, x, y, dx, dy, total, pAlive) {
  const south = dy, low = dy === 1;            // the south slope is kept low for the camera
  const n = Math.floor(rnd() * total * (low ? 1.6 : 3.2) + rnd() * .6);
  const ax = -dy, az = dx;                     // along the edge
  for (let q = 0; q < n; q++) {
    const u = .1 + rnd() * .8, dead = rnd() > pAlive, roll = rnd();
    const ex = x + .5 + dx * .5 + ax * (u - .5), ez = y + .5 + dy * .5 + az * (u - .5);   // on the edge
    const at = (dd) => [ex + dx * dd, ez + dy * dd];
    if (!low && roll < .38) {   // a creeper from up the slope down to the floor, over the rock
      const len = .2 + rnd() * .14, seg = 7, wig = rnd() * 6, pts = [];
      for (let s = 0; s <= seg; s++) {
        const t = s / seg, dd = len * (1 - t) - .02, [px, pz] = at(dd), sx = Math.sin(wig + t * 5) * .04 * t;
        pts.push([px + ax * sx - dx * .04, (world.rockAt(px, pz)?.h ?? 0) + .02, pz + az * sx - dy * .04]);
      }
      vine(A, rnd, pts, -dx, -dy, dead, 1.2);
      continue;
    }
    // rooted a little way up the slope; sunk slightly so nothing floats on the coarse rock mesh
    const dd = .06 + rnd() * (low ? .06 : .14), [px, pz] = at(dd), base = (world.rockAt(px, pz)?.h ?? 0) * .8;
    const away = Math.atan2(-dy, -dx), m = A.pos.length;
    if (roll < .7) fern(A, rnd, px, pz, away, low ? .2 : .24 + rnd() * .06, dead); else tuft(A, rnd, px, pz, away, low ? .12 : .15, dead);
    for (let i = m + 1; i < A.pos.length; i += 3) A.pos[i] += base;
  }
}

// ------------------------------------------------------------ material
/* the plant material: the renderer's dissolve (so plants fall into memory with the walls), plus a
   sway in the vertex shader: a little air, and a push away from the hero walking through */
export function floraMaterial(world) {
  const U = world.floraU = { uTime: { value: 0 }, uHero: { value: new THREE.Vector2(-99, -99) } };
  const mat = world.dissolve(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, flatShading: true, side: THREE.DoubleSide }), "attr");
  const inner = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    inner(sh);
    sh.uniforms.uTime = U.uTime; sh.uniforms.uHero = U.uHero;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aSway; uniform float uTime; uniform vec2 uHero;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        { float s_=abs(aSway); vec2 p_=transformed.xz;
          transformed.x+=s_*0.012*sin(uTime*1.3+p_.x*2.1+p_.y*1.7);
          transformed.z+=s_*0.009*sin(uTime*1.1+p_.x*1.3-p_.y*2.3);
          if(aSway>0.0){ vec2 d_=p_-uHero; float L_=length(d_); float k_=exp(-L_*L_*7.0)*aSway*0.09;
            transformed.xz+=d_/max(L_,0.05)*k_; transformed.y-=k_*0.35; } }`);
  };
  mat.customProgramCacheKey = () => "flora";
  return mat;
}

// ------------------------------------------------------------ placement
const hash = (x, y, z) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const DIRS = [[0, -1], [-1, 0], [1, 0], [0, 1]];   // N W E S

/* the plants for one chunk of the level, as one mesh */
export function buildFloraChunk(world, c, group, cellRng, K) {
  const g = world.growth; if (!g || (g.life <= 0 && g.dead <= 0)) return;
  setFresh(g.fresh || 0);
  const A = new Acc(), total = g.life + g.dead * .5, pAlive = g.life / Math.max(1e-6, g.life + g.dead);
  if (world.surf) {   // the way in: outdoors, under the sky (surfaceFlora)
    surfaceFlora(world, c, A, cellRng, K, pAlive);
    const m = A.mesh(world.floraMat || (world.floraMat = floraMaterial(world)));
    if (m) group.add(m);
    c.floraMesh = m || null; return;
  }
  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    const k = world.kAt(x, y); if (k !== K.ROOM && k !== K.CORR) continue;
    if (world.floraBlock[y * COLNO + x]) continue;   // something lies here: keep it in plain sight
    const rnd = cellRng(x, y, 31), corr = k === K.CORR;
    /* light and water (world.habAt): what grows, and how much. Lush where both meet: ferns, leafy clumps; thin,
       only grass; nothing where it's dark and dry */
    const hab0 = world.habAt(x + .5, y + .5); if (hab0 < .04) continue;
    const solid = DIRS.map(([dx, dy]) => world.isSolid(x + dx, y + dy));
    const nSolid = solid.filter(Boolean).length;
    // the middle of a room stays clear; corridors are tighter, so a little less
    for (let d = 0; d < 4; d++) {
      if (!solid[d]) continue;
      const [dx, dy] = DIRS[d], south = d === 3;
      const ax0 = x + .5 + dx * .38, az0 = y + .5 + dy * .38, hab = world.habAt(ax0, az0);
      let p = total * (corr ? .85 : 1) * (nSolid >= 2 ? 1.25 : 1) * Math.min(1, hab * 1.3);
      if (south) p *= .5;   // the camera's side: only low things there
      const two = !south && rnd() < total * .45 * hab;   // a crowded wall foot gets a second plant
      for (let q = two ? 2 : 1; q > 0; q--) {
      if (rnd() > p) continue;
      const dead = rnd() > pAlive, along = (rnd() - .5) * .8, inset = .1 + rnd() * .1;
      // the anchor: just off the foot of the wall, somewhere along it
      let ax = x + .5 + (dx ? dx * (.5 - inset) : along), az = y + .5 + (dy ? dy * (.5 - inset) : along);
      if (world.wallIns?.() && world.isWallAt(x + dx, y + dy)) {   // (kept levels: the wall's face stands back, and the plant with it)
        const ins = world.insetAt(x + dx, y + dy, dx ? (dx > 0 ? 0 : 1) : ax - x, dy ? (dy > 0 ? 0 : 1) : az - y); ax += ins[0]; az += ins[1];
      }
      const away = Math.atan2(-dy, -dx);   // pointing into the square, away from the wall
      const roll = rnd(), lush = hab > .55, thin = hab < .3;
      if (thin) tuft(A, rnd, ax, az, away, .11 + hab * .2, dead);   // lit but dry: a little grass, small
      else if (south) { if (roll < .6) tuft(A, rnd, ax, az, away, .13, dead); else fern(A, rnd, ax, az, away, .22, dead); }
      else if (corr) { if (roll < .5) tuft(A, rnd, ax, az, away, .15, dead); else fern(A, rnd, ax, az, away, .2 + .06 * hab, dead); }
      else if (!lush) { if (roll < .55) fern(A, rnd, ax, az, away, .2 + rnd() * .06, dead); else tuft(A, rnd, ax, az, away, .16, dead); }
      else if (roll < .5) fern(A, rnd, ax, az, away, .28 + rnd() * .1, dead);
      else if (roll < .7) shrub(A, rnd, ax, az, away, .26 + rnd() * .1, dead);
      else tuft(A, rnd, ax, az, away, .18, dead);
      if (!dead && !south && lush && g.life > .5 && rnd() < .3 * g.life) flower(A, rnd, ax + (rnd() - .5) * .14, az + (rnd() - .5) * .14, .14);
      }
      // a tunnel's walls are bare rock: things grow on its slope and creep down it to the floor
      if (world.isRock(x + dx, y + dy)) rockGrowth(world, A, rnd, x, y, dx, dy, total * Math.min(1, hab * 1.3), pAlive);
    }
  }
  // strands down the faces of the walls the camera looks at (north walls of rooms, facing south)
  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    if (!world.isWallAt(x, y) || world.lowWall(x, y)) continue;
    const rnd = cellRng(x, y, 37);
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0]]) {
      const fk = world.kAt(x + dx, y + dy); if (fk !== K.ROOM && fk !== K.CORR) continue;
      // hanging growth only where it's wet: lush ground in front of the face
      const hab = world.habAt(x + .5 + dx * .7, y + .5 + dy * .7), n = hab < .45 ? 0 : Math.floor(rnd() * (g.life * 4 + g.dead * 2) * (dy ? 1 : .6) * (hab - .3) * 1.6);
      for (let q = 0; q < n; q++) {
        const u = .08 + rnd() * .84;
        const ins = world.insetAt ? world.insetAt(x, y, dx ? (dx > 0 ? 1 : 0) : u, dy ? 1 : u) : [0, 0];   // (kept levels: the face stands back)
        const fx = (dx ? x + (dx > 0 ? 1 : 0) : x + u) + ins[0], fz = (dy ? y + 1 : y + u) + ins[1];
        const top = world.wallTop(fx - dx * .001, fz - dy * .001, false) - .03;
        const dead = rnd() > pAlive, len = top * (dead ? .35 + rnd() * .5 : .3 + rnd() * .55);
        strand(A, rnd, fx, top, fz, dx, dy, world.lean ?? .075, len, dead);
      }
    }
  }
  const m = A.mesh(world.floraMat || (world.floraMat = floraMaterial(world)));
  if (m) group.add(m);
  c.floraMesh = m || null;   // (world3d regrowFlora swaps it alone when something is put down or picked up)
}

/* The way in (surface.js): the ground outside. Grass everywhere it's ground, thick, with ferns and bushes in it and
   flowers here and there, longer the further from the path; low along the path's edges; growing up round the trees'
   feet; in the ruin, in the joints of its paving and at the feet of its walls, and down its walls from their tops,
   more on the walls that face the camera. The same plants as below, in the same light, only many more of them */
function surfaceFlora(world, c, A, cellRng, K, pAlive) {
  const S = world.surf.S, W = COLNO;
  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    const i = y * W + x, k = world.kAt(x, y), gnd = S.ground[i], rnd = cellRng(x, y, 31);
    const nearPath = DIRS.some(([dx, dy]) => world.kAt(x + dx, y + dy) === K.CORR);
    const at = (m) => [x + m + rnd() * (1 - 2 * m), y + m + rnd() * (1 - 2 * m)];
    const dead = () => rnd() > pAlive;
    if (gnd) {
      const lush = gnd === 2 ? 1 : .55, big = nearPath ? .75 : 1;
      for (let q = Math.round((12 + rnd() * 6) * lush); q > 0; q--) { const [ax, az] = at(.03); tuft(A, rnd, ax, az, rnd() * 6.28, (.15 + rnd() * .14) * big, dead()); }
      for (let q = Math.round((2 + rnd() * 2) * lush); q > 0; q--) { const [ax, az] = at(.1); fern(A, rnd, ax, az, rnd() * 6.28, (.24 + rnd() * .16) * big, dead()); }
      if (!nearPath && rnd() < .45 * lush) { const [ax, az] = at(.2); shrub(A, rnd, ax, az, rnd() * 6.28, .26 + rnd() * .14, dead()); }
      for (let q = rnd() < .5 ? 1 + (rnd() * 2 | 0) : 0; q > 0; q--) { const [ax, az] = at(.1); flower(A, rnd, ax, az, .11 + rnd() * .05); }
    } else if (k === K.CORR) {
      // the path's edges: the grass comes up to it, low, where there's ground beside
      for (const [dx, dy] of DIRS) {
        const nk = world.kAt(x + dx, y + dy); if (!(nk === K.ROOM && S.ground[(y + dy) * W + x + dx]) && nk !== K.TREE) continue;
        for (let q = 2 + (rnd() * 2 | 0); q > 0; q--) {
          const along = (rnd() - .5) * .9, inset = .4 + rnd() * .08;
          tuft(A, rnd, x + .5 + (dx ? dx * inset : along), y + .5 + (dy ? dy * inset : along), Math.atan2(-dy, -dx), .08 + rnd() * .05, dead());
        }
      }
    } else if (k === K.TREE) {
      // round a tree's foot
      for (let q = 3 + (rnd() * 3 | 0); q > 0; q--) { const a = rnd() * 6.28, r = .22 + rnd() * .26; tuft(A, rnd, x + .5 + Math.cos(a) * r, y + .5 + Math.sin(a) * r, a, .13 + rnd() * .08, dead()); }
      for (let q = 1 + (rnd() * 2 | 0); q > 0; q--) { const a = rnd() * 6.28, r = .25 + rnd() * .2; fern(A, rnd, x + .5 + Math.cos(a) * r, y + .5 + Math.sin(a) * r, a, .22 + rnd() * .12, dead()); }
      if (rnd() < .5) { const a = rnd() * 6.28, r = .3 + rnd() * .15; shrub(A, rnd, x + .5 + Math.cos(a) * r, y + .5 + Math.sin(a) * r, a, .24 + rnd() * .1, dead()); }
    } else if (k === K.ROOM || k === K.DOOR || k === K.FEAT) {
      // the ruin's paving: grass in its joints, ferns at the walls' feet
      if (k !== K.FEAT && rnd() < .55) for (let q = 1 + (rnd() * 3 | 0); q > 0; q--) { const [ax, az] = at(.06); tuft(A, rnd, ax, az, rnd() * 6.28, .08 + rnd() * .07, dead()); }
      for (const [dx, dy] of DIRS) {
        if (!world.isWallAt(x + dx, y + dy) || rnd() > (dy > 0 ? .35 : .75)) continue;
        const along = (rnd() - .5) * .8;
        let ax = x + .5 + (dx ? dx * .36 : along), az = y + .5 + (dy ? dy * .36 : along);
        if (world.wallIns?.()) { const ins = world.insetAt(x + dx, y + dy, dx ? (dx > 0 ? 0 : 1) : ax - x, dy ? (dy > 0 ? 0 : 1) : az - y); ax += ins[0]; az += ins[1]; }
        const away = Math.atan2(-dy, -dx);
        if (rnd() < .6) fern(A, rnd, ax, az, away, .22 + rnd() * .1, dead()); else tuft(A, rnd, ax, az, away, .15, dead());
      }
    }
  }
  // from the vault's broken edge: roots and ivy hanging into the way in (surface.js vaultEdge)
  for (const [ex, ey, ez] of S.vaultEdge || []) {
    if (ex < c.x0 || ex >= c.x1 || ez < c.y0 || ez >= c.y1) continue;
    const rnd = cellRng(Math.floor(ex * 7), Math.floor(ez * 7), 41);
    for (let q = 1 + (rnd() * 2 | 0); q > 0; q--) strand(A, rnd, ex + (rnd() - .5) * .12, ey, ez + .01, 0, 1, .02, ey * (.35 + rnd() * .5), rnd() > pAlive);
  }
  // down the ruin's walls from their tops: ivy, thick on the faces the camera sees
  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    if (!world.isWallAt(x, y)) continue;
    const rnd = cellRng(x, y, 37);
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) {
      const fk = world.kAt(x + dx, y + dy); if (fk === K.WALL || fk === K.STONE) continue;
      const n = Math.floor(rnd() * (dy > 0 ? 6 : dy < 0 ? 2 : 4));
      for (let q = 0; q < n; q++) {
        const u = .08 + rnd() * .84;
        const ins = world.insetAt ? world.insetAt(x, y, dx ? (dx > 0 ? 1 : 0) : u, dy ? (dy > 0 ? 1 : 0) : u) : [0, 0];
        const fx = (dx ? x + (dx > 0 ? 1 : 0) : x + u) + ins[0], fz = (dy ? y + (dy > 0 ? 1 : 0) : y + u) + ins[1];
        const top = world.wallTop(fx - dx * .001, fz - dy * .001, world.lowWall(x, y)) - .03, d = rnd() > pAlive;
        strand(A, rnd, fx, top, fz, dx, dy, world.lean ?? .075, top * (.35 + rnd() * .6), d);
      }
    }
  }
}
