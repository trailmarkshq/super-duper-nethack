// What takes over from the plants further down: water and spiders. Neither is a feature of the game, so both keep
// out of its way, the way the plants do:
//  - water comes down the walls only where the level is wet (world.seep: the same seeps the plants gather at near
//    the surface). From a joint near the top of a wall a dark wet trail runs down to the floor; now and then a bead
//    gathers at the top and runs down it (a glint, nothing more). At its foot a small dark puddle, and now and then a
//    drop falls into it out of the dark above: a thin quick streak, a few specks, and rings that only show in what
//    the puddle reflects.
//  - cobwebs only where it's dry, in a room's back corners, up where the two walls meet: an old dusty sheet slung
//    across the corner and held down along both walls, matted thick in the corner, torn and frayed at its sagging
//    edge, with threads (each a single pixel, whatever the zoom) running out over it, tying it down to the stone
//    below, and hanging from it in tails and loops that stir in the draught. Further down there are more of them,
//    bigger and older, a lower sheet under the first, and now and then something wrapped up in one. Old threads
//    sag along the tops of back walls too. Nothing on the floor and nothing across a square, so they can't be
//    taken for a web trap (that one is strung across its square: traps.js). Not in a square that holds one.
// Both on the faces the camera sees (the back walls of rooms, facing south, and the side walls), never on the low
// walls in front. Laid out from the square's seed, so a level you come back to is the same.

import { rockFace } from "./tunnels.js";
import * as THREE from "./three.js";
const sm = (t) => t * t * (3 - 2 * t);

class Buf {
  constructor(extra = {}) { this.pos = []; this.nrm = []; this.ix = []; this.uv = []; this.col = []; this.extra = {}; for (const [k, n] of Object.entries(extra)) this.extra[k] = [[], n]; }
  v(p, n) { this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]); return this.pos.length / 3 - 1; }
  x(k, ...a) { this.extra[k][0].push(...a); }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    if (this.uv.length) g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col.length) g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    for (const [k, [a, n]] of Object.entries(this.extra)) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    g.setIndex(this.ix); return g;
  }
}

/* a thread is a line a set number of pixels wide in the frame it's drawn into, however near or far: anything
   thinner than a pixel at the zoom you play at either vanishes or crawls, anything wider is a rope. Each point of a
   line is two vertices, one either side (aW.x); the vertex shader pushes them apart across the line on screen */
const RIBBON = `
attribute vec3 aDir, aW;
uniform vec2 uRes; uniform float uPxK, uTime;
varying float vSide_, vA_;
vec4 ribbon_(vec3 p, vec3 dir, float side, float hw) {
  vec4 c0 = projectionMatrix * modelViewMatrix * vec4(p, 1.0), c1 = projectionMatrix * modelViewMatrix * vec4(p + dir * 0.03, 1.0);
  vec2 d = (c1.xy / c1.w - c0.xy / c0.w) * uRes; d = dot(d, d) > 1e-12 ? normalize(d) : vec2(1.0, 0.0);
  c0.xy += vec2(-d.y, d.x) * side * hw * uPxK * 2.0 / uRes * c0.w;
  return c0;
}`;
function ribbonize(mat, U, key, vDecl, begin, fDecl = "", fCol = "", fEm = "") {
  const inner = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    inner(sh); sh.uniforms.uTime = U.uTime; sh.uniforms.uRes = U.uRes; sh.uniforms.uPxK = U.uPxK;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\n" + RIBBON + vDecl)
      .replace("#include <begin_vertex>", begin)
      .replace("#include <project_vertex>", "#include <project_vertex>\ngl_Position = ribbon_(transformed, dir_, aW.x, hw_);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vSide_, vA_;\n" + fDecl)
      .replace("#include <color_fragment>", "#include <color_fragment>\nfloat e_ = 1.0 - abs(vSide_); diffuseColor.a *= vA_ * e_ * (2.0 - e_);\n" + fCol)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(vNormal);")   // lit the same from either side
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + fEm);
  };
  mat.customProgramCacheKey = () => key;
}
// the frame's size, read as each grime mesh is drawn (the game's frame, a photo's, smooth edges' double one)
const sizeV = new THREE.Vector2();
function pxHook(world) {
  return (renderer) => {
    const U = world.grimeU, rt = renderer.getRenderTarget();
    if (rt) U.uRes.value.set(rt.width, rt.height); else { renderer.getDrawingBufferSize(sizeV); U.uRes.value.copy(sizeV); }
    U.uPxK.value = Math.max(1, Math.round(U.uRes.value.x / Math.max(1, world.rtW || U.uRes.value.x)));
  };
}

// ------------------------------------------------------------ textures
function vnoise(seed, G = 9) {
  let sd = seed; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const grid = Array.from({ length: G * G }, r);
  const f = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = sm(x - ix), fy = sm(y - iy), g = (a, b) => grid[(((b % G) + G) % G) * G + (((a % G) + G) % G)];
    const a = g(ix, iy), b = g(ix + 1, iy), c = g(ix, iy + 1), d = g(ix + 1, iy + 1); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; };
  return { f, r };
}

/* the sheet, seen flat: the corner at (0,0), one wall along u, the other along v, its free edge out about where
   u+v is 1. What shows of an old web is the dust it has caught: a thin uneven film, matted thick in the corner,
   gathered in streaks along the threads that run out from it and in sagging lines across them, stuck down along
   both walls, torn through here and there, and fraying out at the edge rather than ending in a line. Kept faint:
   it's a veil over the stone, never a white shape */
function veilTexture(seed) {
  const WS = 256, cv = document.createElement("canvas"); cv.width = cv.height = WS;
  const g = cv.getContext("2d"), im = g.createImageData(WS, WS), N = vnoise(seed), vn = N.f, r = N.r;
  // dust balls caught in it: more in the corner and out near the edge, where threads cross
  const clumps = Array.from({ length: 16 }, () => { const d = r() < .4 ? r() * .3 : .45 + r() * .35, t = .05 + r() * .9; return [d * (1 - t), d * t, .006 + r() * .01, .15 + r() * .2]; });
  const holes = Array.from({ length: 4 }, () => { const u = .15 + r() * .4, v = .15 + r() * (.5 - u); return [u, Math.max(.12, v), .03 + r() * .04]; });
  for (let py = 0; py < WS; py++) for (let px = 0; px < WS; px++) {
    const u = px / (WS - 1), v = py / (WS - 1), d = u + v, th = Math.atan2(v, u) / 1.5708, o = (py * WS + px) * 4;
    const edge = .8 + .09 * (vn(th * 5, 1.3) - .5) * 2 + .07 * (vn(th * 14 + 3, 4.1) - .5) * 2;
    let a = 0;
    if (d < edge + .12) {
      const k = Math.min(1, d / edge);
      const kb = Math.min(1, d / (edge * (.45 + .4 * vn(th * 3 + 5, 2.2)))), patch = sm(Math.max(0, Math.min(1, (vn(u * 4.5 + 2, v * 4.5 + 9) - .3) / .45))), film = (.03 + .08 * vn(u * 7 + 1, v * 7) + .08 * patch) * (1 - .4 * k),   // thick here, nearly clear there
         mat = .55 * Math.pow(1 - kb, 2.2);   // the matting a ragged lump, not a triangle
      const streak = .14 * Math.pow(vn(th * 26, d * 1.4 + 2), 2.4) * (1 - .4 * k);
      const ring = Math.abs(((d * 8.5 + .5 * vn(th * 4, 7.7)) % 1) - .5), arc = .07 * Math.exp(-((ring / .05) ** 2)) * vn(th * 9, d * 3);
      a = film + mat + streak + arc;
      a *= Math.pow(Math.max(0, Math.min(1, (edge + .06 - d) / .16)), 1.6) * (.75 + .25 * vn(th * 40, d * 20));   // frays out
      for (const [cu, cv2, cr, ca] of clumps) { const q = Math.hypot(u - cu, v - cv2) / cr; if (q < 2.5) a += ca * Math.exp(-q * q); }
      for (const [hu, hv, hr] of holes) { const q = Math.hypot(u - hu, v - hv) / hr; if (q < 1) a *= .25 + .75 * q * q; else if (q < 1.3) a *= 1.12; }
      const m = Math.min(u, v), w = u < v ? u : v, al = u < v ? v : u, spot = sm(Math.max(0, Math.min(1, (vn(al * 11, u < v ? 3 : 6) - .55) / .25)));
      a = a * (.08 + .92 * Math.min(1, sm(Math.min(1, m / .1)) + .8 * spot)) + .1 * Math.exp(-w / .025) * spot * (d < edge ? 1 : 0);   // held to the walls in places, not glued along them
    }
    im.data[o] = im.data[o + 1] = im.data[o + 2] = Math.round(255 * Math.min(.85, a * 1.15)); im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 4; t.flipY = false; return t;   // (0,0) is the corner: not flipped
}

function mats(world) {
  if (world.grimeMats) return world.grimeMats;
  const C = world.C, U = world.grimeU = { uTime: { value: 0 }, uRes: { value: new THREE.Vector2(640, 360) }, uPxK: { value: 1 } };
  // a wet trail: the stone under it darker, soft at the edges, smooth enough to catch the lamp
  const am = document.createElement("canvas"); am.width = 32; am.height = 64; const ag = am.getContext("2d"), ai = ag.createImageData(32, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 32; x++) {
    const u = Math.abs(x / 31 * 2 - 1), e = 1 - u, s = e * e * (3 - 2 * e), st = .7 + .3 * Math.sin(y * .7 + Math.sin(y * .23) * 3) * Math.sin(x * .9 + y * .1);
    const v = Math.round(255 * Math.min(1, s * st * 1.15)), o = (y * 32 + x) * 4; ai.data[o] = ai.data[o + 1] = ai.data[o + 2] = v; ai.data[o + 3] = 255;
  }
  ag.putImageData(ai, 0, 0); const at = new THREE.CanvasTexture(am); at.wrapT = THREE.RepeatWrapping;
  const trail = world.dissolve(new THREE.MeshStandardMaterial({ color: C("#050606"), roughness: .16, transparent: true, opacity: .5, alphaMap: at, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), "attr");

  /* threads: dust-pale lines. aK.x says what a line does: 0 nothing, 1 it hangs and stirs (aK.y how far, at that
     point: nothing where it's held, most at the free end; aK.z its own phase), 2 it's the wet line down a trail,
     with a bead now and then gathering at the top and running down it (aK.y how far down, aK.z its pace, aK.w phase) */
  const strand = world.dissolve(new THREE.MeshStandardMaterial({ color: C("#7a766d"), roughness: 1, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }), "attr");
  ribbonize(strand, U, "grime_strand", "attribute vec4 aK; varying float vG_;", `
    vec3 transformed = vec3(position); vec3 dir_ = aDir; float hw_ = aW.y; vSide_ = aW.x; vA_ = aW.z; vG_ = 0.0;
    if (aK.x > 0.5 && aK.x < 1.5) {   // a draught comes and goes; each thread answers it in its own time
      float ph_ = aK.z, gu_ = 0.5 + 0.5 * sin(uTime * 0.19 + ph_ * 0.37); gu_ = 0.3 + 0.7 * gu_ * gu_;
      transformed += vec3(sin(uTime * 1.05 + ph_) + 0.4 * sin(uTime * 2.6 + ph_ * 1.9), 0.15 * sin(uTime * 1.7 + ph_), 0.5 * sin(uTime * 0.8 + ph_ * 0.6)) * aK.y * gu_;
    } else if (aK.x > 1.5) {          // a bead: gathers at the top most of the time, then runs
      float c_ = fract(uTime / aK.z + aK.w), g_ = c_ < 0.72 ? -0.06 + 0.04 * c_ : -0.03 + 1.2 * pow((c_ - 0.72) / 0.28, 1.4);
      float q_ = (aK.y - g_) / 0.05; vG_ = exp(-q_ * q_) * (c_ < 0.72 ? smoothstep(0.1, 0.72, c_) * 0.6 : 1.0); hw_ += 0.35 * vG_;
    }`,
    "varying float vG_;", "diffuseColor.a = max(diffuseColor.a, vG_ * 0.85 * e_);", "totalEmissiveRadiance += vec3(0.42, 0.47, 0.52) * vG_;");

  // the sheet of an old web, the dust on it
  const veils = [97, 4111, 9001].map((sd) => world.dissolve(new THREE.MeshStandardMaterial({ color: C("#948f85"), roughness: 1, transparent: true, alphaMap: veilTexture(sd), depthWrite: false, side: THREE.DoubleSide }), "attr"));   // no two webs the same
  // something wrapped up in one, long dead
  const husk = world.dissolve(new THREE.MeshStandardMaterial({ color: C("#a49e92"), roughness: 1, vertexColors: true, flatShading: true }), "attr");

  // a puddle at the foot of a trail: dark, glassy, soft at the edge; when a drop lands its rings move what it reflects
  const pc = document.createElement("canvas"); pc.width = pc.height = 64; const pg = pc.getContext("2d"), pi = pg.createImageData(64, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const q = Math.hypot(x / 31.5 - 1, y / 31.5 - 1), v = Math.round(255 * Math.max(0, Math.min(1, (1 - q) / .45)) ** 1.3), o = (y * 64 + x) * 4;
    pi.data[o] = pi.data[o + 1] = pi.data[o + 2] = v; pi.data[o + 3] = 255;
  }
  pg.putImageData(pi, 0, 0);
  const puddle = world.dissolve(new THREE.MeshStandardMaterial({ color: C("#040506"), roughness: .04, metalness: .3, transparent: true, opacity: .85, alphaMap: new THREE.CanvasTexture(pc), depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), "attr");
  { const inner = puddle.onBeforeCompile;
    puddle.onBeforeCompile = (sh) => {
      inner(sh); sh.uniforms.uTime = U.uTime;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec3 aC, aK; varying vec3 vC_, vK_;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvC_ = aC; vK_ = aK;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uTime; varying vec3 vC_, vK_;")
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          float rip_ = 0.0;
          { float per_ = vK_.y, ts_ = fract(uTime / per_ + vK_.z) * per_ - sqrt(2.0 * vK_.x / 9.0);
            if (ts_ > 0.0 && ts_ < 1.3) {
              vec2 r_ = vWPos.xz - vC_.xz; float d_ = length(r_) + 1e-4, s_ = 0.0;
              for (int k = 0; k < 3; k++) { float fk_ = float(k), R_ = 0.22 * ts_ - 0.035 * fk_;
                if (R_ > 0.0) { float x_ = (d_ - R_) / 0.016; s_ += -x_ * exp(-x_ * x_) * (1.0 - 0.3 * fk_); } }
              s_ *= exp(-ts_ * 3.4) * 1.3; rip_ = abs(s_);
              normal = normalize((viewMatrix * vec4(normalize(vec3(r_.x / d_ * s_, 1.0, r_.y / d_ * s_)), 0.0)).xyz);
            } }`)
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.30, 0.34, 0.38) * min(rip_, 1.0) * 0.45;");
    };
    puddle.customProgramCacheKey = () => "grime_puddle"; }

  /* a drop falling into it from the dark above, and the specks it throws up: each a short streak, drawn out by its
     speed. aK: what it is (0 the drop, 1 a speck), the height it falls from, its pace, its phase. aE: the line's
     head (0) or tail (1): the tail is where it was a moment ago. position is where it lands */
  const drip = world.dissolve(new THREE.MeshStandardMaterial({ color: C("#aab6bd"), emissive: C("#232b30"), roughness: .1, transparent: true, depthWrite: false, side: THREE.DoubleSide }), "attr");
  ribbonize(drip, U, "grime_drip", "attribute vec4 aK; attribute vec3 aV; attribute float aE;", `
    float per_ = aK.z, tt_ = fract(uTime / per_ + aK.w) * per_, G_ = 9.0, tf_ = sqrt(2.0 * aK.y / G_), ts_ = tt_ - tf_;
    vec3 transformed = vec3(position); vec3 dir_ = vec3(0.0, 1.0, 0.0); float hw_ = aW.y; vSide_ = aW.x; vA_ = aW.z;
    if (aK.x < 0.5) {
      float a_ = min(tt_, tf_), b_ = max(0.0, a_ - 0.028 * aE);
      transformed.y += aK.y - 0.5 * G_ * b_ * b_;
      hw_ *= step(tt_, tf_); vA_ *= smoothstep(0.0, 0.22, tt_);   // out of the dark
    } else {
      float life_ = 2.0 * aV.y / G_, s_ = max(0.0, ts_ - 0.022 * aE);
      transformed += aV * s_ + vec3(0.0, -0.5 * G_ * s_ * s_, 0.0);
      dir_ = -(aV + vec3(0.0, -G_ * ts_, 0.0));
      hw_ *= step(0.0, ts_) * step(ts_, life_); vA_ *= 1.0 - ts_ / life_;
    }`);
  return world.grimeMats = { trail, strand, veils, husk, puddle, drip };
}

/* a point on a wall face that keeps to the face (its jitter in depth) but not its sideways drift, so what runs
   down it runs plumb */
function plumb(world, x, y, dx, dy, a, yy, o) {
  const p = world.facePoint(x, y, dx, dy, a, yy, o), q = world.facePoint(x, y, dx, dy, a, yy, o, false);
  return dy ? [q[0], p[1], p[2]] : [p[0], p[1], q[2]];
}

export function buildGrimeChunk(world, c, group, cellRng, K) {
  const g = world.growth, grim = g?.grim || 0;
  if (!g || world.soko) return;
  // and below where the plants give out it keeps getting worse: older webs, more water
  const deep = Math.max(0, Math.min(1, ((world.depthLook || 1) - 4) / 10)) * (grim > 0 ? 1 : 0);
  const dripK = (.18 + .82 * grim) * (g.surface ? .6 : 1) * (1 + .5 * deep);
  if (dripK <= 0 && grim <= 0) return;
  const M = mats(world), T = new Buf(), Pd = new Buf({ aC: 3, aK: 3 }), Vls = M.veils.map(() => new Buf()), Hk = new Buf();
  const St = new Buf({ aDir: 3, aW: 3, aK: 4 }), Dr = new Buf({ aDir: 3, aW: 3, aK: 4, aV: 3, aE: 1 });
  const floorK = (x, y) => { const k = world.kAt(x, y); return k === K.ROOM || k === K.FEAT || k === K.FOUNT; };
  const webTrap = (x, y) => world.featSym[y * world.W + x] === 66;

  /* a line through pts: hw its half width in pixels, al how much it shows, n what it faces (for the light),
     k(i, t) its aK at each point, sh how pale (0..1 on the material's colour) */
  const line = (pts, hw, al, n, k = () => [0, 0, 0, 0], sh = 1) => {
    const L = pts.length; if (L < 2) return;
    const base = St.pos.length / 3;
    for (let i = 0; i < L; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(L - 1, i + 1)], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], kk = k(i, i / (L - 1));
      for (const s of [-1, 1]) { St.v(p, n); St.x("aDir", ...d); St.x("aW", s, hw, al); St.x("aK", ...kk); St.col.push(sh, sh, sh); }
    }
    for (let i = 0; i < L - 1; i++) { const q = base + i * 2; St.ix.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
  };
  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  /* a puddle at foot (on the floor at the foot of a face looking (dx, dy)), and now and then a drop falling into it
     from the dark above top */
  const pool = (rnd, foot, dx, dy, top) => {
    // the puddle it runs into, a soft ragged half round against the wall
    const tu = dy ? [1, 0, 0] : [0, 0, 1];
    const rw = (.17 + rnd() * .1) * (1 + .35 * deep), ro = (.12 + rnd() * .08) * (1 + .35 * deep), up = [0, 1, 0], NP = 16;
    const h1 = rnd() * 6, h2 = rnd() * 6, ctr = [foot[0] + dx * ro * .45, .01, foot[2] + dy * ro * .45];
    const hgt = top + .3 + rnd() * .45, fper = 2.4 + rnd() * 4.5, fph = rnd(), falls = rnd() < .8;
    const pv = (p, uv) => { Pd.v(p, up); Pd.uv.push(...uv); Pd.x("aC", ...ctr); Pd.x("aK", falls ? hgt - .01 : 99, fper, fph); };
    const pb = Pd.pos.length / 3; pv([foot[0], .004, foot[2]], [.5, .5]);
    for (let k = 0; k <= NP; k++) {
      const f = -1.7 + 3.4 * k / NP, j = .85 + .1 * Math.sin(f * 2.3 + h1) + .07 * Math.sin(f * 5.1 + h2);
      pv([foot[0] + tu[0] * Math.sin(f) * rw * j + dx * Math.cos(f) * ro * j, .004, foot[2] + tu[2] * Math.sin(f) * rw * j + dy * Math.cos(f) * ro * j], [.5 + .5 * Math.sin(f) * j, .5 + .5 * Math.cos(f) * j]);
    }
    for (let k = 0; k < NP; k++) Pd.ix.push(pb, pb + 1 + k, pb + 2 + k);
    // and now and then a drop from the dark above falls into it, and throws up a few specks
    if (falls) {
      const dv = (kind, hw, al, vel) => { const b = Dr.pos.length / 3;
        for (const e of [0, 1]) for (const s of [-1, 1]) { Dr.v(ctr, [0, .4, .9]); Dr.x("aDir", 0, 1, 0); Dr.x("aW", s, hw, al); Dr.x("aK", kind, hgt - .01, fper, fph); Dr.x("aV", ...vel); Dr.x("aE", e); }
        Dr.ix.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); };
      dv(0, .75, .8, [0, 0, 0]);
      for (let d = 0, nd = 2 + (rnd() < .5 ? 1 : 0); d < nd; d++) {
        const f = (rnd() - .5) * 2.8, sp = .15 + rnd() * .25;
        dv(1, .6, .7, [tu[0] * Math.sin(f) * sp + dx * Math.cos(f) * sp, .9 + rnd() * .45, tu[2] * Math.sin(f) * sp + dy * Math.cos(f) * sp]);
      }
    }
  };

  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    if (!world.isWallAt(x, y) || world.lowWall(x, y)) continue;
    let fi = 0;
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0]]) {
      fi++;
      if (!floorK(x + dx, y + dy)) continue;
      const rnd = cellRng(x, y, 110 + fi), u = .2 + rnd() * .6, a = dy ? x + u : y + u;
      const ins = world.insetAt ? world.insetAt(x, y, dy ? u : (dx > 0 ? 1 : 0), dy ? 1 : u) : [0, 0];   // (kept levels: the face stands back)
      const fx = (dy ? a : x + (dx > 0 ? 1 : 0)) + ins[0], fz = (dy ? y + 1 : a) + ins[1];
      const wet = world.seep(fx + dx * .3, fz + dy * .3);
      // ---- water down the wall
      if (wet > .25 && rnd() < wet * dripK * .7) {
        const top = world.wallTop(fx - dx * .001, fz - dy * .001, false), y0 = top - .06 - rnd() * .22, ph = rnd() * 6, n = [dx, 0, dy];
        // the trail spreads as it comes down and pools a little dark at the foot
        const NR = 12, base = T.pos.length / 3, wide = 1 + .4 * deep, wl = [];
        for (let j = 0; j <= NR; j++) {
          const t = j / NR, yy = y0 * (1 - t), w = (.012 + .05 * t + .13 * t * t * t + .012 * rnd()) * wide, m = Math.sin(yy * 9 + ph) * .012 + Math.sin(yy * 23 + ph * 2) * .004;
          T.v(plumb(world, x, y, dx, dy, a + m - w, yy, .004), n); T.v(plumb(world, x, y, dx, dy, a + m + w, yy, .004), n); T.uv.push(0, yy * 1.6, 1, yy * 1.6);
          wl.push(plumb(world, x, y, dx, dy, a + m, yy, .012));
        }
        for (let j = 0; j < NR; j++) { const q = base + j * 2; T.ix.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
        // the wet line down the middle of it, and the beads that run down it now and then
        const bper = 4 + rnd() * 6, bph = rnd();
        line(wl, .6, .05, [dx * .6, .5, dy * .6 + .3], (i, t) => [2, t, bper, bph], .8);
        pool(rnd, plumb(world, x, y, dx, dy, a + Math.sin(ph) * .006, 0, 0), dx, dy, top);
      }
      // ---- old threads sagging along the top of a back wall, where it's dry
      if (grim > 0 && dy && wet < .15 && rnd() < (.25 + .2 * deep) * grim) {
        const top = world.wallTop(fx, fz - .001, false), a0 = x + .05 + rnd() * .3, a1 = a0 + .35 + rnd() * (.35 + .3 * deep), n = [0, .4, .9];
        // loops of different lengths from different points along it, held at the stone's edge; they hang deeper
        // than they're long, so they read as threads and never as a rail
        for (let s = 0, ns = 3 + Math.round(rnd() * (1 + 2 * deep)); s < ns; s++) {
          const b0 = a0 + rnd() * (a1 - a0) * .6, b1 = Math.min(a1, b0 + .12 + rnd() * .4), sag = (b1 - b0) * (.3 + rnd() * .5), ph = rnd() * 6, pts = [];
          const h0 = world.wallTop(b0, fz - .001, false) - .02, h1 = world.wallTop(b1, fz - .001, false) - .02;
          for (let k = 0; k <= 10; k++) { const t = k / 10; pts.push(world.facePoint(x, y, 0, 1, b0 + (b1 - b0) * t, h0 + (h1 - h0) * t - sag * Math.pow(4 * t * (1 - t), .85), .02 + .03 * 4 * t * (1 - t))); }
          line(pts, .7, .1 + .1 * rnd(), n, (i, t) => [1, .014 * 4 * t * (1 - t), ph, 0], .8 + rnd() * .3);
          // and now and then a tail from its lowest point, curling a little
          if (rnd() < .3 + .4 * deep) {
            const p0 = pts[4 + Math.floor(rnd() * 3)], L = .05 + rnd() * (.1 + .2 * deep), cu = (rnd() - .5) * .06, tl = [];
            for (let k = 0; k <= 6; k++) { const t = k / 6; tl.push([p0[0] + cu * t * t, p0[1] - L * t, p0[2] + .004 * k]); }
            line(tl, .7, .14, n, (i, t) => [1, .014 + .02 * t * t, ph, 0], .9);
          }
        }
      }
    }
  }

  /* a web slung across a corner where two faces meet: back(a, h) and side(a, h) are points on the two faces, a out
     from the corner and h up; corner(h) the corner itself; sx which side the second face is on (-1 west, 1 east) */
  const slung = (rnd, sx, back, side, corner, top, maxA, maxB) => {
    const out = [-sx * .7, 0, .7], nF = [-sx * .45, .45, .77];   // into the room; what it faces
    const age = grim * (.7 + .3 * rnd()) + .5 * deep, sc = Math.min(1.7, .6 + .65 * age + .25 * rnd());
    /* a sheet from the corner at height yTop out along both walls and down them; its free edge between the two
       ends sags and bellies out into the room, and the sheet sags a little between its corner and that edge */
    const sheet = (yTop, s) => {
      const C0 = corner(yTop), la = Math.min(maxA, (.35 + rnd() * .35) * s), lb = Math.min(maxB, (.35 + rnd() * .35) * s), hA = la * (.45 + rnd() * .5), hB = lb * (.45 + rnd() * .5);
      const A = back(la, yTop - hA), B = side(lb, yTop - hB), sag = (.05 + rnd() * .1) * s, bulge = (.06 + rnd() * .1) * s, belly = (.03 + rnd() * .05) * s;
      /* its free edge is held at a few points (threads tie it down there) and hangs in loops between them, each
         as heavy as the dust it has caught: scallops, not one smooth curve */
      const holds = [0]; for (let k = 0, nh = 1 + Math.floor(rnd() * 2.6); k < nh; k++) holds.push(.18 + rnd() * .64); holds.push(1); holds.sort((p, q) => p - q);
      const wts = holds.map(() => .35 + rnd() * 1.3);
      const seg = (t) => { let i = 0; while (i < holds.length - 2 && t > holds[i + 1]) i++; const L = holds[i + 1] - holds[i], u = L > 1e-3 ? (t - holds[i]) / L : 0; return wts[i] * Math.pow(4 * u * (1 - u), .8) * Math.min(1, L * 2.2); };
      const E = (t) => { const b = 4 * t * (1 - t), g = seg(t), dn = sag * (.35 * b + .9 * g), ou = bulge * (.8 * b + .35 * g); return [A[0] + (B[0] - A[0]) * t + out[0] * ou, A[1] + (B[1] - A[1]) * t - dn, A[2] + (B[2] - A[2]) * t + out[2] * ou]; };
      const wA = rnd() * 6, wB = rnd() * 6;   // where it's held along each wall wanders a little
      const P = (s2, t) => { const e = E(t), p = lerp3(C0, e, s2); p[1] -= belly * 4 * s2 * (1 - s2) * (2 * t * (1 - t) + .7 * seg(t)) - .03 * s * s2 * (1 - s2) * ((1 - t) * Math.sin(s2 * 7 + wA) + t * Math.sin(s2 * 7 + wB)); return p; };
      const Vl = Vls[Math.floor(rnd() * Vls.length)], NU = 16, NV = 8, base = Vl.pos.length / 3;
      for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) { const t = i / NU, s2 = j / NV; Vl.v(P(s2, t), nF); Vl.uv.push(s2 * (1 - t), s2 * t); }
      for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const q = base + i * (NV + 1) + j, r = q + NV + 1; Vl.ix.push(q, r, q + 1, q + 1, r, r + 1); }
      return { C0, A, B, E, P, la, lb, hA, hB, holds: holds.slice(1, -1) };
    };
    const S = sheet(top, sc), lift = [-sx * .004, .004, .006];
    /* threads over it every which way, the way a house spider leaves them: a few out from the corner, most
       from one place on it to another; none of them all the way round its edge */
    const over = (Sh, s0, t0, s1, t1, al) => { const pts = [];
      for (let j = 0; j <= 6; j++) { const f = j / 6, p = Sh.P(s0 + (s1 - s0) * f, t0 + (t1 - t0) * f); pts.push([p[0] + lift[0], p[1] + lift[1], p[2] + lift[2]]); }
      line(pts, .7, al, nF, () => [0, 0, 0, 0], .85 + .3 * rnd()); };
    for (let k = 0, nk = 2 + Math.round(rnd() * 2); k < nk; k++) over(S, rnd() * .15, rnd(), .6 + rnd() * .45, rnd(), .14 + .1 * rnd());
    for (let k = 0, nk = 4 + Math.round(rnd() * (3 + 5 * age)); k < nk; k++) over(S, rnd() * .9, rnd(), .2 + rnd() * .85, rnd(), .1 + .12 * rnd());
    for (let k = 0, nk = 1 + Math.round(rnd() * 2); k < nk; k++) { const t0 = rnd(); over(S, .97, t0, .97 + .06 * rnd(), Math.min(1, t0 + .15 + .3 * rnd()), .18 + .1 * rnd()); }
    // what ties it down: from its edge to the stone further down, and a few strung across the corner below it
    for (let k = 0, nk = S.holds.length + Math.round(rnd() * 2 * age); k < nk; k++) {
      const t = k < S.holds.length ? S.holds[k] : rnd(), e = S.E(t), onA = rnd() < .5, al = (onA ? S.la : S.lb) * (.5 + .7 * rnd()), yy = e[1] - .12 - rnd() * (.2 + .25 * age);
      const w = onA ? back(Math.min(maxA, al), yy) : side(Math.min(maxB, al), yy), pts = [];
      for (let j = 0; j <= 4; j++) { const p = lerp3(e, w, j / 4); p[1] -= .015 * Math.sin(Math.PI * j / 4); pts.push(p); }
      line(pts, .7, .16 + .12 * rnd(), nF);
    }
    for (let k = 0, nk = Math.round(rnd() * (1 + 2 * age)); k < nk; k++) {
      const y1 = top - .1 - rnd() * (.3 + .3 * age), a1 = back(Math.min(maxA, .1 + rnd() * .5 * sc), y1), b1 = side(Math.min(maxB, .1 + rnd() * .5 * sc), y1 - .1 + rnd() * .2), sag = .02 + rnd() * .06, pts = [];
      for (let j = 0; j <= 8; j++) { const t = j / 8, p = lerp3(a1, b1, t), b = 4 * t * (1 - t); pts.push([p[0] + out[0] * .05 * b, p[1] - sag * b, p[2] + out[2] * .05 * b]); }
      const ph = rnd() * 6; line(pts, .7, .13 + .1 * rnd(), nF, (i, t) => [1, .006 * 4 * t * (1 - t), ph, 0]);
    }
    // older and further down: a second sheet under the first, smaller and sagging more
    if (age > .55 && rnd() < age - .3) {
      const S2 = sheet(top - (.12 + rnd() * .2) * sc, sc * (.55 + .25 * rnd()));
      for (let k = 0; k < 3; k++) over(S2, rnd() * .3, rnd(), .5 + rnd() * .5, rnd(), .12 + .08 * rnd());
    }
    // tails and loops hanging from its edge, stirring in the draught; dust gathered at a tail's end
    for (let k = 0, nk = 1 + Math.round(rnd() * (1.5 + 3 * age)); k < nk; k++) {
      const t0 = .08 + rnd() * .84, e = S.E(t0), ph = rnd() * 6;
      if (rnd() < .65) {
        const L = (.06 + rnd() * .18) * (1 + 1.4 * deep) * sc, curl = (rnd() - .5) * .05, pts = [];
        for (let j = 0; j <= 7; j++) { const t = j / 7; pts.push([e[0] + curl * t * t, e[1] - L * t, e[2] + .01 * t]); }
        line(pts, .7, .18 + .12 * rnd(), nF, (i, t) => [1, .02 * t * t, ph, 0], .85 + .25 * rnd());
        if (rnd() < .5) { const p = pts[7]; line([[p[0], p[1] + .025, p[2]], p, [p[0], p[1] - .012, p[2]]], 1.1, .32, nF, () => [1, .02, ph, 0], 1); }
      } else {
        const t1 = Math.min(1, t0 + .12 + rnd() * .2), e1 = S.E(t1), dp = (.04 + rnd() * .1) * (1 + deep) * sc, pts = [];
        for (let j = 0; j <= 10; j++) { const t = j / 10, p = lerp3(e, e1, t); p[1] -= dp * Math.pow(4 * t * (1 - t), .8); pts.push(p); }
        line(pts, .7, .16 + .12 * rnd(), nF, (i, t) => [1, .016 * 4 * t * (1 - t), ph, 0]);
      }
    }
    // and deep down, now and then something hangs in it, wrapped up long ago
    if (deep > 0 && rnd() < .45 * deep) {
      const e = S.E(.25 + rnd() * .5), L = .04 + rnd() * .08, hl = .1 + rnd() * .06, R = .022 + rnd() * .01, tilt = (rnd() - .5) * .5;
      line([e, [e[0], e[1] - L, e[2] + .004]], .7, .3, nF);
      const top2 = [e[0], e[1] - L, e[2] + .004], NS = 6, NR = 6, base = Hk.pos.length / 3;
      for (let i = 0; i <= NR; i++) {
        const t = i / NR, rr = R * Math.pow(Math.sin(Math.PI * t), .7) * (1 + .15 * Math.sin(t * 9)), yy = top2[1] - hl * t, xo = tilt * hl * t * t;
        const shade = .75 + .25 * Math.sin(t * 14 + 1) * Math.sin(t * 5);   // bound round and round
        for (let j = 0; j < NS; j++) { const f = j / NS * Math.PI * 2; Hk.v([top2[0] + xo + Math.cos(f) * rr, yy, top2[2] + Math.sin(f) * rr], [Math.cos(f), 0, Math.sin(f)]); Hk.col.push(shade, shade * .98, shade * .93); }
      }
      for (let i = 0; i < NR; i++) for (let j = 0; j < NS; j++) { const q = base + i * NS + j, r = base + i * NS + (j + 1) % NS; Hk.ix.push(q, r, q + NS, r, r + NS, q + NS); }
    }
  };

  // ---- cobwebs in the back corners of rooms, slung across where the two walls meet at the top
  if (grim > 0) for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    if (world.kAt(x, y) !== K.ROOM || !world.isWallAt(x, y - 1) || world.lowWall(x, y - 1) || webTrap(x, y)) continue;
    for (const sx of [-1, 1]) {
      if (!world.isWallAt(x + sx, y) || !world.isWallAt(x + sx, y - 1)) continue;
      const cx = x + (sx > 0 ? 1 : 0), cz = y, rnd = cellRng(x * 2 + (sx > 0 ? 1 : 0), y, 120);
      if (world.seep(cx, cz) > .15 || rnd() > Math.min(.9, 1.1 * grim + .1 * deep)) continue;
      if ((c.fixtures || []).some((f) => f.kind === "torch" && Math.hypot(f.tip.x - cx, f.tip.z - cz) < 1.2)) continue;   // a flame would have had it
      const top = Math.min(world.wallTop(cx - sx * .2, cz - .001, false), world.wallTop(cx + sx * .001, cz + .2, false)) - .04;
      // how far it can reach along each wall: past the first square only where the wall and the room go on
      const maxA = world.isWallAt(x - sx, y - 1) && !world.lowWall(x - sx, y - 1) && world.kAt(x - sx, y) === K.ROOM ? 1.4 : .92;
      const maxB = world.isWallAt(x + sx, y + 1) && !world.lowWall(x + sx, y + 1) && world.kAt(x, y + 1) === K.ROOM ? 1.4 : .92;
      // on the stone: along the back wall (a: out from the corner), down the side wall, and the corner itself
      const O = .03, back = (al, yy) => world.facePoint(x, y - 1, 0, 1, cx - sx * al, yy, O), side = (al, yy) => world.facePoint(x + sx, y, -sx, 0, cz + al, yy, O);
      const corner = (yy) => [side(0, yy)[0], yy, back(0, yy)[2]];
      slung(rnd, sx, back, side, corner, top, maxA, maxB);
    }
  }

  // ---- the tunnels: water down the rock where it seeps, a puddle under it; webs where the air is still, in the
  // corners at the back of a dead end and the outside of a bend (thicker and more of them, deeper down)
  const corr = (x, y) => world.kAt(x, y) === K.CORR, rock = (x, y) => world.isRock(x, y);
  if (!(world.base >= 1)) for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    if (!corr(x, y) || !rock(x, y - 1)) continue;
    const rnd = cellRng(x, y, 150), ex = x + .25 + rnd() * .5;
    const face = (a, h, o) => rockFace(world, a, y, 0, -1, h, o);
    const wet = world.seep(ex, y - .3);
    if (wet > .25 && rnd() < wet * dripK * .55) {
      const top = world.rockAt(ex, y - .45)?.h ?? 1, y0 = Math.max(.35, top - .1 - rnd() * .25), ph = rnd() * 6, wl = [];
      for (let j = 0; j <= 12; j++) { const t = j / 12, yy = Math.max(.01, y0 * (1 - t)), m = Math.sin(yy * 9 + ph) * .012 + Math.sin(yy * 23 + ph * 2) * .004, f = face(ex + m, yy, .012); if (f) wl.push(f); }
      if (wl.length > 4) {
        (c.marks ||= []).push({ x: wl[0][0], y: y0, z: wl[0][2] + .012, kind: 2, nx: 0, nz: 1, size: 1 + .4 * deep, k: .9 });
        line(wl, .6, .05, [0, .5, .9], (i, t) => [2, t, 4 + rnd() * 6, rnd()], .8);
        const foot = face(ex, .02, 0) || [ex, 0, y]; pool(rnd, [foot[0], 0, Math.max(foot[2], y - .05)], 0, 1, top);
      }
    }
    if (grim <= 0 || wet > .15) continue;
    const dead = [rock(x - 1, y), rock(x + 1, y), rock(x, y + 1)].filter(Boolean).length === 3;
    for (const sx of [-1, 1]) {
      if (!rock(x + sx, y) || !rock(x + sx, y - 1)) continue;
      const r2 = cellRng(x * 2 + (sx > 0 ? 1 : 0), y, 151);
      if (r2() > Math.min(.92, (dead ? .35 : .12) + (dead ? .7 : .4) * grim + (dead ? .5 : .25) * deep)) continue;
      const cx = x + (sx > 0 ? 1 : 0), O = .03;
      const back = (al, yy) => rockFace(world, cx - sx * al, y, 0, -1, yy, O) || [cx - sx * al, yy, y - O];
      const side = (al, yy) => rockFace(world, cx, y + al, sx, 0, yy, O) || [cx - sx * O, yy, y + al];
      const corner = (yy) => [side(0, yy)[0], yy, back(0, yy)[2]];
      const top = Math.min(world.rockAt(cx - sx * .3, y - .5)?.h ?? 1, world.rockAt(cx + sx * .5, y + .3)?.h ?? 1) - .12;
      if (top < .5) continue;
      const maxA = rock(x - sx, y - 1) && corr(x - sx, y) ? 1.4 : .92, maxB = rock(x + sx, y + 1) && corr(x, y + 1) ? 1.4 : .92;
      slung(r2, sx, back, side, corner, top, maxA, maxB);
      // a dead end deep down is choked with them: another, lower and further out
      if (dead && deep > .3 && r2() < deep) slung(r2, sx, (al, yy) => back(al + .1, yy), (al, yy) => side(al + .15, yy), (yy) => corner(yy), top - .25 - r2() * .15, maxA, maxB);
    }
  }

  const hook = pxHook(world);
  if (T.ix.length) { const m = new THREE.Mesh(T.geo(), M.trail); m.receiveShadow = true; m.renderOrder = 2; group.add(m); }
  if (Pd.ix.length) { const m = new THREE.Mesh(Pd.geo(), M.puddle); m.renderOrder = 2; group.add(m); }
  Vls.forEach((Vl, i) => { if (!Vl.ix.length) return; const g2 = Vl.geo(); g2.computeVertexNormals(); const m = new THREE.Mesh(g2, M.veils[i]); m.renderOrder = 3; group.add(m); });
  if (Hk.ix.length) { const g2 = Hk.geo(); g2.computeVertexNormals(); group.add(new THREE.Mesh(g2, M.husk)); }
  if (St.ix.length) { const m = new THREE.Mesh(St.geo(), M.strand); m.renderOrder = 4; m.frustumCulled = false; m.onBeforeRender = hook; group.add(m); }
  if (Dr.ix.length) { const m = new THREE.Mesh(Dr.geo(), M.drip); m.renderOrder = 4; m.frustumCulled = false; m.onBeforeRender = hook; group.add(m); }
}
