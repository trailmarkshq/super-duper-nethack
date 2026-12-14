// The way in's ruin (surface.js): what a temple has that the dungeon's walls don't. Its court's columns, fluted, on
// their steps, some whole under their capitals with a beam still across two, some broken off, one fallen and lying in
// its drums; and arches over its doorways, of wedge stones round a semicircle, with the wall built up over them where
// the wall stands high. Built per chunk with the level (world3d buildChunk), in the walls' own material (the lime
// render, the brick showing where it has come away; aWash), so it is the same stone, and it comes up out of the
// letters as the walls do (the material's "attr" dissolve reads the squares' sight by where each point is).

import * as THREE from "./three.js";

function h3(x, y, z) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* the vault over the way down: where its arches spring, and how high its side walls stand */
export const VAULT_SY = 1.0;
/* the height a column stands to (whole, or broken off), as the wall builder has it (world3d surfTop); kind 2 stands
   whole whatever its hash says */
export function pillarTop(x, y, kind = 1) { if (kind === 2) return 2.3; const q = h3(x, y, 77); return q < .55 ? 2.3 : .45 + q * .9; }
export const pillarWhole = (x, y, kind = 1) => kind === 2 || h3(x, y, 77) < .55;

class Buf {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.col = []; this.wash = []; this.idx = []; }
  /* a geometry in, moved by m, every vertex its shade (shade(x, y, z)) and its lime (wash) */
  add(g, m, shade, wash, U) {
    const p = g.attributes.position, n = g.attributes.normal, base = this.pos.length / 3, v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); this.pos.push(v.x, v.y, v.z);
      const s = shade(v.x, v.y, v.z); this.col.push(s, s * .975, s * .94); this.wash.push(wash);
      const ux = v.x + v.z * .7; this.uv.push(ux / U, v.y);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); this.nrm.push(v.x, v.y, v.z);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    g.dispose();
  }
  mesh(mat) {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("aWash", new THREE.Float32BufferAttribute(this.wash, 1));
    g.setIndex(this.idx);
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true;
    return m;
  }
}

const M4 = () => new THREE.Matrix4();
const at = (x, y, z, ry = 0, rx = 0, rz = 0) => M4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), new THREE.Vector3(1, 1, 1));

/* a column's shaft: fluted (twenty flutes), narrowing a little as it rises, from y0 to y1; broken: its top a jagged
   break. Rings at the drums' joints, a shade darker (shadeAt does that) */
function shaft(r0, r1, y0, y1, broken, rnd) {
  const SEG = 60, ROWS = Math.max(4, Math.round((y1 - y0) / .12)), g = new THREE.BufferGeometry(), pos = [], idx = [];
  const brk = Array.from({ length: SEG }, (_, i) => broken ? (rnd() * .16 + .08 * Math.sin(i / SEG * 6.283 * 2 + rnd())) : 0);
  for (let j = 0; j <= ROWS; j++) {
    const k = j / ROWS;
    for (let i = 0; i <= SEG; i++) {
      const a = i / SEG * Math.PI * 2, fl = .5 + .5 * Math.cos(a * 20), r = (r0 + (r1 - r0) * k) * (1 - .055 * fl);
      const y = y0 + (y1 - y0) * k - (j === ROWS ? brk[i % SEG] : j === ROWS - 1 ? brk[i % SEG] * .25 : 0);
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
  }
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < SEG; i++) { const a = j * (SEG + 1) + i, b = a + SEG + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  // the top: whole, a flat ring under the capital; broken, the rough face of the break, sloping
  const c = pos.length / 3; pos.push(0, y1 - (broken ? .1 : 0), 0);
  for (let i = 0; i < SEG; i++) idx.push(c, ROWS * (SEG + 1) + i + 1, ROWS * (SEG + 1) + i);
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* an arch over a doorway: wedge stones (voussoirs) round a semicircle springing at sy, the key at the top a little
   proud; and where the wall rises above, the spandrel built up to top (a broken line). Across x, depth along z, in
   the doorway's own frame (the caller turns it into the wall's line) */
function arch(B, m, sy, top, rnd, shadeAt, wash, U, o = {}) {
  const R0 = .5, R1 = .7, NV = 9, D = o.D ?? .82, miss = o.miss || (() => false);
  for (let v = 0; v < NV; v++) {
    if (miss(v)) continue;   // (a broken one: stones gone)
    const a0 = Math.PI * v / NV + .006, a1 = Math.PI * (v + 1) / NV - .006, key = v === (NV >> 1) && !o.D;
    const sh = new THREE.Shape();
    const r1 = R1 + (key ? .05 : 0) + (rnd() - .5) * .02;
    sh.moveTo(Math.cos(a0) * R0, sy + Math.sin(a0) * R0);
    sh.lineTo(Math.cos(a0) * r1, sy + Math.sin(a0) * r1);
    sh.lineTo(Math.cos(a1) * r1, sy + Math.sin(a1) * r1);
    sh.lineTo(Math.cos(a1) * R0, sy + Math.sin(a1) * R0);
    const d = D + (key ? .06 : 0) + (rnd() - .5) * (o.D ? .012 : .03);
    const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: .012, bevelSize: .012, bevelSegments: 1, curveSegments: 1 });
    g.translate(0, 0, -d / 2);
    const tone = .9 + rnd() * .14;
    B.add(g, m, (x, y, z) => shadeAt(x, y, z) * tone, wash, U);
  }
  // the spandrel: the wall over the arch, up to its broken top, between the jambs (the walls either side)
  const ys = sy + Math.sqrt(R1 * R1 - .25), ac = Math.acos(.5 / R1);
  if (top > ys + .02) {
    const sh = new THREE.Shape();
    sh.moveTo(-.5, ys); sh.lineTo(-.5, top - rnd() * .1);
    const n = 5; for (let i = 1; i < n; i++) sh.lineTo(-.5 + i / n, top - rnd() * .22);
    sh.lineTo(.5, top - rnd() * .1); sh.lineTo(.5, ys);
    sh.absarc(0, sy, R1 + .004, ac, Math.PI - ac, false);
    const g = new THREE.ExtrudeGeometry(sh, { depth: D, bevelEnabled: false, curveSegments: 10 });
    g.translate(0, 0, -D / 2);
    B.add(g, m, shadeAt, wash, U);
  }
}

/* the ruin's pieces in one chunk of the level */
export function buildRuinChunk(world, c, group) {
  const S = world.surf?.S; if (!S) return;
  const W = world.W, U = world.WALL_U || 8, B = new Buf();
  const shadeAt = (x, y, z) => (.82 + .22 * world.vn2(x * 2.3 + y * 1.7, z * 2.3 - y * 1.3)) * (y < .3 ? .9 : 1);
  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    const i = y * W + x, cx = x + .5, cz = y + .5, rnd = rng(i * 7919 + 13);
    if (S.pillar[i] || S.fallen[i]) {
      // the steps it stands on
      B.add(new THREE.BoxGeometry(.66, .1, .66), at(cx, .05, cz, (rnd() - .5) * .06), shadeAt, .85, U);
      B.add(new THREE.BoxGeometry(.54, .08, .54), at(cx, .14, cz), shadeAt, .85, U);
    }
    if (S.pillar[i]) {
      const kind = S.pillar[i], whole = pillarWhole(x, y, kind), H = pillarTop(x, y, kind), y1 = whole ? H - .22 : H;
      B.add(shaft(.2, .165, .18, y1, !whole, rnd), at(cx, 0, cz, rnd() * 6.28), shadeAt, .8, U);
      // the drums' joints: thin dark rings (a hair proud, so the shading finds them)
      for (let jy = .18 + .42; jy < y1 - .12; jy += .42 + (rnd() - .5) * .06) {
        const rr = .2 - (.035 * (jy - .18) / Math.max(.1, y1 - .18));
        B.add(new THREE.CylinderGeometry(rr * .955, rr * .955, .012, 24, 1, true), at(cx, jy, cz), () => .42, 0, U);
      }
      if (whole) {   // the capital: the cushion and the square slab on it
        B.add(new THREE.CylinderGeometry(.26, .17, .1, 28), at(cx, H - .17, cz), shadeAt, .85, U);
        B.add(new THREE.BoxGeometry(.58, .1, .58), at(cx, H - .07, cz), shadeAt, .85, U);
        // a beam still across to the next whole column along the row
        for (const [dx, dy] of [[2, 0], [0, 2]]) {   // (along the row, or down the column)
          const ox = x + dx, oy = y + dy, ok = S.pillar[oy * W + ox]; if (!(ok && pillarWhole(ox, oy, ok))) continue;
          B.add(new THREE.BoxGeometry(dx + .5 - (dy ? .04 : 0), .26, dy ? dy + .5 : .46), at(x + .5 + dx / 2, H + .13, y + .5 + dy / 2, dy ? 0 : 0, 0, (rnd() - .5) * .03), shadeAt, .85, U);
        }
      }
    }
    if (S.fallen[i]) {   // down: a stump on its steps, and its drums lying away from it across the floor, the last rolled aside
      B.add(shaft(.2, .19, .18, .42, true, rnd), at(cx, 0, cz), shadeAt, .8, U);
      const dir = Math.PI * .1 + rnd() * .3;
      for (let d = 0; d < 3; d++) {
        const L = .4 + rnd() * .06, along = .55 + d * .45 + rnd() * .05, side = (rnd() - .5) * .1 + (d === 2 ? .12 : 0);
        const px = cx + Math.cos(dir) * along - Math.sin(dir) * side, pz = cz + Math.sin(dir) * along + Math.cos(dir) * side;
        const g = shaft(.185, .18, -L / 2, L / 2, false, rnd);
        B.add(g, at(px, .18, pz, -dir + (rnd() - .5) * .3, 0, Math.PI / 2), shadeAt, .8, U);
      }
    }
    if (S.arch[i]) {
      // which way the doorway's wall runs: walls east and west of it, it faces north-south
      const ew = world.isWallAt(x - 1, y) || world.isWallAt(x + 1, y);
      const wallH = (xx, yy) => world.isWallAt(xx, yy) ? world.wallTop(xx + .5, yy + .5, world.lowWall(xx, yy)) : 0;
      const nb = ew ? Math.max(wallH(x - 1, y), wallH(x + 1, y)) : Math.max(wallH(x, y - 1), wallH(x, y + 1));
      const sh = S.shrine, portal = y === sh[3] && x > sh[0] && x < sh[2];
      // the vault's front arch: its key and the stone right of it gone, nothing built over it any more
      if (portal) arch(B, at(cx, 0, cz), VAULT_SY, 0, rnd, shadeAt, .8, U, { miss: (v) => v === 4 || v === 5 });
      else arch(B, at(cx, 0, cz, ew ? 0 : Math.PI / 2), 1.0, Math.max(1.9, Math.min(2.45, nb + .15)), rnd, shadeAt, .9, U);
    }
  }
  const sh = S.shrine, ax = (sh[0] + sh[2]) >> 1, ay = (sh[1] + sh[3]) >> 1;
  const R = new Buf();
  if (ax >= c.x0 && ax < c.x1 && ay >= c.y0 && ay < c.y1) vault(S, B, shadeAt, U);
  dress(world, S, c, B, R, shadeAt, U);
  const m = B.mesh(world.wallMat); if (m) group.add(m);
  const mr = R.mesh(world.rubbleMat); if (mr) group.add(mr);
}

/* the vault over the way down: a barrel vault from the back wall forward, ring after ring of wedge stones, each with
   the fill over it to a ragged top; the front of it has come down, its last rings missing more stones the further
   forward, so its edge is a broken one (the ivy and roots hang from it: flora.js, S.vaultEdge) */
export const VAULT_RINGS = 8, VAULT_WHOLE = 6;
export const vaultMiss = (k, v) => k < VAULT_WHOLE ? false : k === VAULT_WHOLE ? v >= 3 && v <= 5 : v >= 2 && v <= 6;
function vault(S, B, shadeAt, U) {
  const [x0, y0, x1] = S.shrine, cx = (x0 + x1 + 1) / 2, z0 = y0 + 1, L = 1 / 3, rnd = rng(4241);
  for (let k = 0; k < VAULT_RINGS; k++) {
    const zc = z0 + (k + .5) * L, top = k < VAULT_WHOLE ? 1.36 + rnd() * .1 : 0;   // (filled only to the haunches: the curve of it shows)
    arch(B, at(cx + (rnd() - .5) * .01, -(k >= VAULT_WHOLE ? .01 * (k - 5) : 0), zc), VAULT_SY, top, rnd, shadeAt, .3, U, { D: L - .012, miss: (v) => vaultMiss(k, v) });   // (older stone than the walls: the lime mostly gone)
  }
}

/* what lies about: blocks come down from the walls in heaps, drums, a broken offering table before the shrine, jars.
   Placed by hand in the plan's own squares (S.LOCAL), only those in this chunk */
/* (the vault's fallen front lies heaped either side of the way in, more of it on the right, where more came down) */
const HEAPS = [[27, 6, .45], [29, 6, .6], [30, 6, .9], [25, 10, .6], [23, 10, .5], [26, 4, .6], [32, 8, .5], [30, 3, .5], [24, 12, .4]];
const DRUMS = [[26, 8, .4], [22, 11, 1.1], [29, 8, 2.2]];
const JARS = [[26, 6], [26, 10]];
const TABLE = [30, 7];
function dress(world, S, c, B, R, shadeAt, U) {
  const [ox, oy] = S.LOCAL, inC = (x, y) => x + ox >= c.x0 && x + ox < c.x1 && y + oy >= c.y0 && y + oy < c.y1;
  for (const [lx, ly, k] of HEAPS) {
    if (!inC(lx, ly)) continue;
    const rnd = rng(lx * 131 + ly * 71), cx = lx + ox + .5, cz = ly + oy + .5, n = Math.round(5 + 6 * k);
    for (let q = 0; q < n; q++) {
      const a = rnd() * 6.28, r = rnd() * .38, sx = .14 + rnd() * .18, sy = .09 + rnd() * .1, sz = .12 + rnd() * .14, lift = q > n * .6 ? .1 + rnd() * .08 : 0;
      B.add(new THREE.BoxGeometry(sx, sy, sz), at(cx + Math.cos(a) * r, sy / 2 + lift, cz + Math.sin(a) * r, rnd() * 3, (rnd() - .5) * .5, (rnd() - .5) * .5), shadeAt, rnd() < .6 ? .8 : 0, U);
    }
  }
  for (const [lx, ly, dir] of DRUMS) {
    if (!inC(lx, ly)) continue;
    const rnd = rng(lx * 97 + ly * 53), L = .38 + rnd() * .08;
    B.add(shaft(.18, .175, -L / 2, L / 2, rnd() < .5, rnd), at(lx + ox + .5, .18, ly + oy + .5, dir, 0, Math.PI / 2), shadeAt, .8, U);
  }
  if (inC(...TABLE)) {   // the offering table: a block on a step, cracked through, its top slab slid askew
    const cx = TABLE[0] + ox + .5, cz = TABLE[1] + oy + .5;
    B.add(new THREE.BoxGeometry(.78, .08, .58), at(cx, .04, cz), shadeAt, .9, U);
    B.add(new THREE.BoxGeometry(.56, .34, .38), at(cx, .25, cz), shadeAt, .9, U);
    B.add(new THREE.BoxGeometry(.7, .07, .5), at(cx + .06, .455, cz - .03, .2, 0, .08), shadeAt, .9, U);
  }
  for (const [lx, ly] of JARS) {
    if (!inC(lx, ly)) continue;
    const rnd = rng(lx * 17 + ly * 29), cx = lx + ox + .5 + (rnd() - .5) * .3, cz = ly + oy + .5 + (rnd() - .5) * .3, H = .46 + rnd() * .1;
    // a storage jar: pointed foot, round shoulder, short neck; one on its side, broken
    const pr = [[0, 0], [.05, .02], [.12, H * .25], [.17, H * .55], [.16, H * .75], [.08, H * .88], [.065, H * .98], [.085, H]].map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(pr, 14), down = rnd() < .4, base = R.col.length, tone = .6 + .15 * rnd();
    R.add(g, at(cx, down ? .12 : 0, cz, rnd() * 6, 0, down ? Math.PI / 2 : 0), () => tone, 0, U);
    for (let q = base; q < R.col.length; q += 3) { R.col[q] *= 1.15; R.col[q + 1] *= .82; R.col[q + 2] *= .68; }
  }
}
