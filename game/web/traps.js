// Traps you've found that have a shape of their own: pits, holes, trap doors and webs.
//
// NetHack tells you what a found trap is, so its shape may; one that hasn't been found isn't on the map and
// isn't here. The ^ on the floor stays and still names it: the model only has to say what would happen to
// you there. Traps with no honest shape (a plate, a nozzle) have no model.
//
// Pits and holes are real: the floor's shader leaves out what's inside their outline (PIT_GLSL, the same
// outline as pitV), and what's built here goes down below it.

import * as THREE from "./three.js";
const TAU = Math.PI * 2;

/* the symbols (defsym.h) that have a model, and which. Every other found trap on the floor is a sunk piece of it, so
   you see this bit of floor wasn't what it looked like. Its ^ stays where the floor was, and says
   which trap; its shape says only what sort of thing is under it:
     plate  something sprung: a slab that gives under you
     board  loose planks (the squeaky board)
     vent   a grate over the dark (gas, rust, fire)
     rune   an eight-sided slab with signs cut round it, with a little of the marker's own light in them
   (Not 71, the vibrating square, nor 72-73, a trapped door or chest: not the floor's) */
export const TRAP_KIND = { 59: "pit", 60: "spiked", 61: "hole", 62: "door", 66: "web" };
for (const [k, l] of Object.entries({ plate: [49, 50, 51, 53, 54, 55], board: [52], vent: [56, 57, 58], rune: [63, 64, 65, 67, 68, 69, 70] })) for (const s of l) TRAP_KIND[s] = k;
/* how much of the floor is left out: 0 none, 2 inside the ragged outline, 3 inside the hatch, 4 inside the plate's
   notched square, 5 inside the eight-sided one, 6 the notched square with no sunk floor under it */
export const TRAP_CUT = { pit: 2, spiked: 2, hole: 2, door: 3, web: 0, plate: 4, rune: 5, board: 6, vent: 6 };
/* half the opening, how deep its piece of floor has sunk, where the corners are notched, and how wide its worn rim is */
export const PLATE = { h: .31, d: .1, n: .22, rim: .04 };
/* the sunk ones, and how far down you stand on them */
export const SUNK = { plate: PLATE.d, rune: PLATE.d, board: .035, vent: .04 };
export const PIT = { r: .425, depth: .7, stand: .42, hx: .33, hz: .33 };

/* the outline, per square: a broken edge, straight from corner to corner, never round. Nine corners, each a little
   off its place (by angle) and nearer or further out. The same in the shader (PIT_GLSL) */
const PN = 9, pitSeed = (cx, cy) => (cx * 1.7 + cy * 2.3) % TAU;
const pitJ = (k, s) => .3 + .3 * Math.sin(k * 2.4 + s * 1.7);
function pitV(k, s) {
  k = (k % PN + PN) % PN;
  const a = TAU * (k + pitJ(k, s)) / PN, r = PIT.r * (1 + .15 * Math.sin(k * 3.9 + s * 2.3 + .7));
  return [Math.cos(a) * r, Math.sin(a) * r];
}
export const PIT_GLSL = `
float plateD_(vec2 q,float g){   // how far inside a framed trap's opening
  vec2 a=abs(q); float m=${PLATE.h.toFixed(3)}-max(a.x,a.y);
  return g<0.82?min(m,(${(PLATE.h * Math.SQRT2).toFixed(4)}-a.x-a.y)*0.7071):min(m,length(max(vec2(${PLATE.n.toFixed(3)})-a,0.0)));
}
vec2 pitV_(float k,float s){ k=mod(k,9.0); float a=6.2831853*(k+0.3+0.3*sin(k*2.4+s*1.7))/9.0;
  return vec2(cos(a),sin(a))*${PIT.r.toFixed(3)}*(1.0+0.15*sin(k*3.9+s*2.3+0.7)); }
bool pitIn_(vec2 w,vec2 cc,float g){
  vec2 q=w-cc-0.5;
  if(g>0.796&&g<0.87) return plateD_(q,g)>0.0;
  if(g>0.86) return abs(q.x)<${PIT.hx.toFixed(3)}&&abs(q.y)<${PIT.hz.toFixed(3)};
  float s=mod(cc.x*1.7+cc.y*2.3,6.2831853), u=mod(atan(q.y,q.x)+6.2831853,6.2831853)*9.0/6.2831853, k=floor(u);
  if(u-k<0.3+0.3*sin(mod(k,9.0)*2.4+s*1.7)) k+=8.0;
  vec2 P=pitV_(k,s), Q=pitV_(k+1.0,s);
  return (Q.x-P.x)*(q.y-P.y)-(Q.y-P.y)*(q.x-P.x)>0.0;
}
`;

/* triangles from rings of points [x, y, z], each joined to the next, seen from inside; colours per point */
function rings(R, cols, cap) {
  const pos = [], col = [], n = R[0].length;
  const tri = (a, b, c, ca, cb, cc) => { pos.push(...a, ...c, ...b); col.push(...ca, ...cc, ...cb); };
  for (let j = 0; j + 1 < R.length; j++) for (let i = 0; i < n; i++) {
    const k = (i + 1) % n;
    tri(R[j][i], R[j][k], R[j + 1][i], cols[j][i], cols[j][k], cols[j + 1][i]);
    tri(R[j][k], R[j + 1][k], R[j + 1][i], cols[j][k], cols[j + 1][k], cols[j + 1][i]);
  }
  if (cap) {
    const L = R[R.length - 1], LC = cols[cols.length - 1];
    for (let i = 0; i < n; i++) tri(L[i], L[(i + 1) % n], cap[0], LC[i], LC[(i + 1) % n], cap[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals(); return g;
}
/* strips facing south, one per segment [x0, y0, z0, x1, y1, z1, width]: strands */
function strands(S) {
  const pos = [], nor = [];
  for (const [x0, y0, z0, x1, y1, z1, w] of S) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, ox = -dy / L * w / 2, oy = dx / L * w / 2;
    const a = [x0 + ox, y0 + oy, z0], b = [x1 + ox, y1 + oy, z1], c = [x1 - ox, y1 - oy, z1], d = [x0 - ox, y0 - oy, z0];
    for (const p of [a, d, c, a, c, b]) { pos.push(...p); nor.push(0, .45, .893); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/* builds a trap in group g (its square's middle, on the floor). pm(colour, opts) makes a material, rnd is the
   square's own; ground: "slab" (a room's paving, which breaks), "dirt" (a corridor's) or "gravel" (Sokoban's), which
   crumble. Returns a tick or null. */
export function buildTrap(g, pm, kind, x, y, rnd, ground, sym, colour) {
  const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.receiveShadow = true; g.add(m); return m; };
  const vc = () => pm("#ffffff", { vertexColors: true, flatShading: true, roughness: 1, metalness: .96 });   // "metal" only so black stays black: otherwise the sheen every stone has greys the dark down there
  if (kind === "web") return buildWeb(g, pm, rnd);
  if (SUNK[kind]) return buildSunk(add, pm, vc, kind, rnd, ground, sym, colour);
  if (kind === "door") { buildHatch(g, pm, add, vc, rnd); return null; }

  const hole = kind === "hole", slab = ground === "slab", s = pitSeed(x, y), SUB = 3, N = PN * SUB, edge = [];
  for (let k = 0; k < PN; k++) { const P = pitV(k, s), Q = pitV(k + 1, s); for (let i = 0; i < SUB; i++) edge.push([P[0] + (Q[0] - P[0]) * i / SUB, P[1] + (Q[1] - P[1]) * i / SUB]); }
  /* down the side, [height, how far out, colour, roughness of the face]. Paving: the thickness of the slabs, cut
     clean; then the earth has fallen away from under them, so their edge hangs over shadow. Bare ground: a lip that
     has slid in, then the earth. Darker the deeper; a hole never ends */
  const ST = [.2, .192, .18], EA = ground === "dirt" ? [.07, .058, .048] : [.165, .138, .112], LIP = ground === "gravel" ? [.085, .085, .085] : [.022, .02, .018], K_ = [0, 0, 0];
  const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const rows = slab
    ? [[.003, 1.004, ST, 0], [-.135, .995, mul(ST, .75), .012], [-.14, 1.1, K_, 0], [-.27, 1.09, mul(EA, .12), .05], [-.36, 1.04, mul(EA, hole ? .1 : .42), .06], [-.5, .98, mul(EA, hole ? .015 : .22), .07]]
    : [[.003, 1.004, LIP, 0], [-.05, .93, mul(LIP, .9), .02], [-.13, .9, mul(LIP, .4), .03], [-.17, .95, mul(EA, .08), .03], [-.34, .93, mul(EA, hole ? .1 : .26), .06], [-.5, .9, mul(EA, hole ? .015 : .14), .07]];
  rows.push(...(hole ? [[-.75, .95, K_, .05], [-1.7, .9, K_, 0]] : [[-PIT.depth + .06, .8, mul(EA, .09), .04], [-PIT.depth, .66, mul(EA, .05), .02]]));
  const R = [], K = [];
  for (const [ry, rk, c, j] of rows) {
    R.push(edge.map(([ex, ez]) => { const q = rk + (rnd() - .5) * j * 2; return [ex * q, ry + (rnd() - .5) * j, ez * q]; }));
    K.push(edge.map((_, i) => mul(c, (i % SUB ? 1 : .72) * (.75 + .5 * rnd()))));
  }
  add(rings(R, K, hole ? null : [[0, -PIT.depth, 0], mul(EA, .06)]), vc(), 0, 0, 0);

  if (slab) {
    // cracks run out from the corners of the break into the paving round it
    const C = [], n0 = Math.floor(rnd() * 2);
    for (let k = n0; k < PN; k += 2) {
      const [vx, vz] = pitV(k, s), L = Math.hypot(vx, vz), a = Math.atan2(vz, vx) + (rnd() - .5) * .5; let px = vx, pz = vz, aa = a, w = .05 + rnd() * .02;
      if (L < PIT.r * .95) continue;
      for (let j = 0, m = 2 + Math.floor(rnd() * 2); j < m; j++) {
        const l = .07 + rnd() * .09, qx = px + Math.cos(aa) * l, qz = pz + Math.sin(aa) * l, w1 = j === m - 1 ? 0 : w * .65;
        C.push([px, pz, qx, qz, w, w1, aa]); px = qx; pz = qz; w = w1; aa = a + (rnd() - .5) * 1.5;
      }
    }
    const pos = [];
    for (const [ax, az, bx, bz, w0, w1, aa] of C) {
      const ox = -Math.sin(aa) / 2, oz = Math.cos(aa) / 2, p = [[ax + ox * w0, az + oz * w0], [ax - ox * w0, az - oz * w0], [bx - ox * w1, bz - oz * w1], [bx + ox * w1, bz + oz * w1]];
      for (const q of [0, 2, 1, 0, 3, 2]) pos.push(p[q][0], .006, p[q][1]);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
    add(geo, pm("#17181a", { roughness: 1, side: THREE.DoubleSide }), 0, 0, 0);
  }
  /* what broke off: a slab's corner still hanging on the edge, tipped in; crumbs on the floor; the rest at the bottom */
  const st = pm(slab ? "#463f36" : ground === "gravel" ? "#48433b" : "#2a231d", { flatShading: true, roughness: 1 });
  const shard = (w, t, d) => {   // a flat piece of broken stone: five or six uneven corners
    const n = 5 + Math.floor(rnd() * 2), pts = []; for (let i = 0; i < n; i++) { const a = (i + rnd() * .5) / n * TAU, r = .8 + rnd() * .35; pts.push([Math.cos(a) * w / 2 * r, Math.sin(a) * d / 2 * r]); }
    const pos = [], T = (a, b, c) => pos.push(...a, ...b, ...c);
    for (let i = 0; i < n; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % n]; T([0, t / 2, 0], [bx, t / 2, bz], [ax, t / 2, az]); T([ax, t / 2, az], [bx, t / 2, bz], [ax, -t / 2, az]); T([bx, t / 2, bz], [bx, -t / 2, bz], [ax, -t / 2, az]); T([0, -t / 2, 0], [ax, -t / 2, az], [bx, -t / 2, bz]); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals(); return geo;
  };
  if (slab) {
    const k = Math.floor(rnd() * PN), P = pitV(k, s), Q = pitV(k + 1, s), mx = (P[0] + Q[0]) / 2, mz = (P[1] + Q[1]) / 2, a = Math.atan2(mz, mx);
    const m = add(shard(.24, .1, .2), st, mx * .93, -.07, mz * .93); m.rotation.set(0, -a, 0); m.rotateZ(.5 + rnd() * .2); m.castShadow = true;
  }
  for (let i = 0, n = 3 + Math.floor(rnd() * 3); i < n; i++) {   // (unevenly: two sides of the edge, not all round it)
    const a = (i & 1 ? s : s + 2.4) + (rnd() - .5) * 1.1, r = .46 + rnd() * .12, w = .04 + rnd() * .05;
    const m = add(new THREE.IcosahedronGeometry(w, 0), st, Math.cos(a) * r, w * .4, Math.sin(a) * r); m.rotation.set(rnd() * 3, rnd() * 3, 0); m.scale.y = .7; m.castShadow = true;
  }
  if (hole) return null;
  for (let i = 0, n = slab ? 4 : 3; i < n; i++) {
    const a = rnd() * TAU, r = .06 + rnd() * .17, m = add(slab ? shard(.17 + rnd() * .1, .08, .14 + rnd() * .08) : new THREE.IcosahedronGeometry(.05 + rnd() * .05, 0), st, Math.cos(a) * r, -PIT.depth + .05 + rnd() * .05, Math.sin(a) * r - .06);
    m.rotation.set((rnd() - .5) * 1.1, rnd() * 3, (rnd() - .5) * 1.1);
  }
  if (kind === "spiked") {
    const sp = pm("#a39b89", { flatShading: true, roughness: .6, metalness: .15 });
    const at = [[0, -.02]]; for (let i = 0; i < 6; i++) at.push([Math.cos(i / 6 * TAU + s) * .24, Math.sin(i / 6 * TAU + s) * .22 - .03]);
    for (const [sx, sz] of at) {
      const h = .5 + rnd() * .13, m = add(new THREE.ConeGeometry(.062, h, 5), sp, sx + (rnd() - .5) * .05, -PIT.depth + h / 2, sz + (rnd() - .5) * .05);
      m.rotation.set((rnd() - .5) * .25, rnd() * 3, (rnd() - .5) * .25); m.castShadow = true;
    }
  }
  return null;
}

/* a sunk trap: a worn rim level with the floor, the cut sides, and what gives way: a piece of the floor itself (its
   own second layer, see buildFloorChunk), planks, or a grate. Small and plain on purpose: raised kerbs, ledges and
   carving round a deeper, wider opening looked like a foot bath */
function buildSunk(add, pm, vc, kind, rnd, ground, sym, colour) {
  const { h, n, d, rim } = PLATE, eight = kind === "rune", open = kind === "board" || kind === "vent", B = THREE.BoxGeometry;
  const outline = eight
    ? (k) => [...Array(8)].map((_, i) => { const a = (i + .5) / 8 * TAU, R = (h - k) / Math.cos(TAU / 16); return [Math.cos(a) * R, Math.sin(a) * R]; })
    : (k) => [[0, 0], [1, 0], [1, 1], [0, 1]].flatMap(([i, j]) => { const a = h - k, b = n - k, sx = i ? 1 : -1, sz = j ? 1 : -1; const p = [[sx * a, sz * b], [sx * b, sz * b], [sx * b, sz * a]]; return i === j ? p : p.reverse(); });
  const ring = (k, y, j = 0) => outline(k).map(([a, b]) => [a + (rnd() - .5) * j, y, b + (rnd() - .5) * j]), tone = ground === "slab" ? [1, .97, .92] : ground === "gravel" ? [.8, .75, .66] : [.66, .55, .44];
  const c = (v) => outline(0).map(() => { const q = v * (.85 + .3 * rnd()); return [q * tone[0], q * tone[1], q * tone[2]]; });
  add(rings([ring(0, .005), ring(0, -d - .03), ...(open ? [ring(0, -.5)] : [])], [c(.13), c(.02), ...(open ? [c(0)] : [])], open ? [[0, -.5, 0], [0, 0, 0]] : null), vc(), 0, 0, 0);
  const st = ground === "dirt" ? .03 : .055;
  add(rings([ring(-rim, .004, .02), ring(0, .006)], [c(st), c(st * .75)]), pm("#ffffff", { vertexColors: true, flatShading: true, roughness: 1 }), 0, 0, 0);
  const iron = open && pm(sym === 57 ? "#472c1e" : "#2f2e2b", { metalness: .35, roughness: .6, flatShading: true });
  if (kind === "vent") {   // a grate, level with the floor, over the dark
    for (let i = -1; i <= 1; i++) add(new B(.055, .04, 2 * h - .01), iron, i * .145, -.035, 0).castShadow = true;
    add(new B(2 * h - .01, .035, .055), iron, 0, -.04, 0);
  } else if (kind === "board") {   // loose planks, one sprung at an end
    const wd = ["#3f2c1b", "#332416", "#392a1c"].map((q) => pm(q, { flatShading: true, roughness: .9 })), up = Math.floor(rnd() * 3);
    for (let i = 0; i < 3; i++) {
      const m = add(new B(2 * (i === 1 ? h : n) - .02, .04, .17), wd[i], 0, -SUNK.board - .02, (i - 1) * .2); m.castShadow = true;
      if (i === up) { m.position.y += .03; m.rotation.z = .12; m.rotation.y = .03; }
    }
  }
  if (!eight) return null;
  // a few signs cut round it, flat on the slab, holding a little of the marker's light
  const pos = [], bar = (x0, z0, x1, z1, wd) => { const dx = x1 - x0, dz = z1 - z0, q = Math.hypot(dx, dz) || 1, ox = -dz / q * wd / 2, oz = dx / q * wd / 2, p = [[x0 + ox, z0 + oz], [x0 - ox, z0 - oz], [x1 - ox, z1 - oz], [x1 + ox, z1 + oz]]; for (const k of [0, 2, 1, 0, 3, 2]) pos.push(p[k][0], 0, p[k][1]); };
  const G = [[[0, -1, 0, 1]], [[-1, 1, 0, -1], [0, -1, 1, 1]], [[0, -1, 0, 1], [0, -.1, 1, -.9]], [[-.8, -1, -.8, 1], [.8, -1, .8, 1]], [[-1, -1, 1, 1], [1, -1, 0, 0]], [[0, -1, 0, 1], [-.9, 0, .9, 0]]];
  for (let i = 0; i < 5; i++) {
    const a = (i + .25) / 5 * TAU, ca = Math.cos(a), sa = Math.sin(a), q = G[Math.floor(rnd() * G.length)], R = .215, e = .05;
    for (const [x0, y0, x1, y1] of q) { const P = (u, v) => [ca * (R - v * e) - sa * u * e, sa * (R - v * e) + ca * u * e], A = P(x0, y0), Z = P(x1, y1); bar(A[0], A[1], Z[0], Z[1], .04); }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
  const mat = pm("#0b0b0d", { emissive: colour, emissiveIntensity: .45, roughness: 1, side: THREE.DoubleSide }); add(geo, mat, 0, -d + .006, 0);
  const ph = rnd() * 6;
  return (t) => { mat.emissiveIntensity = .45 + .12 * Math.sin(t * 1.25 + ph); };
}

/* a trap door: a timber frame set in the floor, a shaft going down, and its leaf hanging open on one hinge side */
function buildHatch(g, pm, add, vc, rnd) {
  const hx = PIT.hx, hz = PIT.hz, sq = (k) => [[-hx * k, -hz * k], [hx * k, -hz * k], [hx * k, hz * k], [-hx * k, hz * k]];
  const rows = [[.004, 1.01, .12], [-.16, 1.01, .07], [-.45, 1, .012], [-1.1, 1, 0], [-1.7, 1, 0]];
  add(rings(rows.map(([y, k]) => sq(k).map(([a, b]) => [a, y, b])), rows.map(([, , v]) => sq(1).map(() => [v, v * .84, v * .68]))), vc(), 0, 0, 0);
  const wood = pm("#4d3823", { flatShading: true, roughness: .9 }), wood2 = pm("#5c4329", { flatShading: true, roughness: .9 }), iron = pm("#3b3a39", { metalness: .5, roughness: .5, flatShading: true });
  const B = THREE.BoxGeometry;
  for (const s of [-1, 1]) {
    add(new B(.09, .06, hz * 2 + .18), wood, s * (hx + .045), .02, 0).castShadow = true;
    add(new B(hx * 2, .06, .09), wood, 0, .02, s * (hz + .045)).castShadow = true;
  }
  const leaf = new THREE.Group(); leaf.position.set(-hx + .01, .0, 0); leaf.rotation.z = -.95 - rnd() * .15; g.add(leaf);   // hinged on the west side, its planks to the light
  const on = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.receiveShadow = m.castShadow = true; leaf.add(m); };
  for (let i = 0; i < 4; i++) on(new B(hx * 2 - .04, .035, hz / 2 - .02), i & 1 ? wood : wood2, hx, -.02, -hz + hz / 4 + i * hz / 2);
  for (const z of [-.19, .19]) on(new B(hx * 2 - .1, .02, .055), iron, hx - .02, .008, z);
  on(new THREE.TorusGeometry(.055, .016, 4, 8).rotateX(Math.PI / 2), iron, hx * 1.72, .012, 0);
}

/* a web: an orb strung across the square, leaning back so it faces the camera, its long lines made fast to the
   floor in front and up out of sight behind. Few, wide threads: finer ones turn to noise at this pixel size */
function buildWeb(g, pm, rnd) {
  const S = [], n = 9, sp = [], a0 = rnd() * .3 + .15, cy = .5, W = .05;
  for (let i = 0; i < n; i++) {
    const a = a0 + (i + (rnd() - .5) * .25) / n * TAU, L = .56 * (.92 + .16 * rnd());
    sp.push([Math.cos(a), Math.sin(a), L]);
    S.push([0, cy, 0, Math.cos(a) * L, cy + Math.sin(a) * L, 0, W * .8]);
  }
  for (const k of [.28, .57, .86]) for (let i = 0; i < n; i++) {
    const [c0, s0, L0] = sp[i], [c1, s1, L1] = sp[(i + 1) % n];
    if (k > .5 && rnd() < .06) continue;   // here and there it's torn
    const x0 = c0 * L0 * k, y0 = cy + s0 * L0 * k, x1 = c1 * L1 * k, y1 = cy + s1 * L1 * k, sag = .88;   // each thread sags toward the middle
    const mx = (x0 + x1) / 2 * sag, my = cy + ((y0 + y1) / 2 - cy) * sag;
    S.push([x0, y0, .004, mx, my, .004, W], [mx, my, .004, x1, y1, .004, W]);
  }
  const mat = pm("#50545a", { roughness: 1, side: THREE.DoubleSide });
  const web = new THREE.Mesh(strands(S), mat); web.position.set(0, .06, .2); web.rotation.x = -.5; g.add(web);
  // what holds it: two lines to the floor in front, two up and back into the dark (in the web's own plane)
  const T = new THREE.Mesh(strands([[-.36, .16, 0, -.5, -.1, 0, W * .8], [.36, .16, 0, .5, -.1, 0, W * .8], [-.38, .86, 0, -.5, 1.5, 0, W * .8], [.38, .86, 0, .5, 1.5, 0, W * .8]]), mat);
  T.position.copy(web.position); T.rotation.x = web.rotation.x; g.add(T);
  const ph = rnd() * 6;
  return (t) => { web.rotation.x = -.5 + Math.sin(t * .9 + ph) * .02; web.position.x = Math.sin(t * .6 + ph * 2) * .006; };
}
