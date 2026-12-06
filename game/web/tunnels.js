// The tunnels between rooms: raw rock the diggers left. Plants gave them life near the surface; below that they
// were bare, every stretch the same. So, things in keeping with somebody having dug them, a long time ago:
//  - the rock itself (in its shader): broad stretches of it a different grey, laid down in beds; stretches where
//    it was cut by hand, pick marks in rows; and what was left on it: soot above an old torch bracket, the dark
//    of water coming down it, and deeper, gouges something dragged down it.
//  - timber where the rock was bad: a lone beam across between the walls, its ends set into the rock.
//    Solid, thin (a beam, not a ceiling), near the edge of a square.
//  - an empty iron bracket now and then, a charred stub in it.
//  - near the surface, roots coming down the rock; deep down the timber is old and grey, chains are bolted to the rock, and the gouges.
// The tunnel's shape (bends worn back, hollows) is the rock mesh's (world3d rockAt). Water and webs: grime.js.
// Never on the floor of a square, never across it but as a thin line; laid out from the level's seed.

import * as THREE from "./three.js";
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const MK = 16;   // marks on the rock the shader knows about at a time: the nearest

const ROCK_GLSL = `
uniform vec4 uMkA[${MK}]; uniform vec4 uMkB[${MK}]; uniform int uMkN;
float tn_h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tn_n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(tn_h(i), tn_h(i + vec2(1.0, 0.0)), f.x), mix(tn_h(i + vec2(0.0, 1.0)), tn_h(i + vec2(1.0, 1.0)), f.x), f.y); }
float tn_seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
`;
const ROCK_MAIN = `
{ vec3 nw_ = normalize((vec4(normal, 0.0) * viewMatrix).xyz), P_ = vWPos;
  float face_ = 1.0 - smoothstep(0.5, 0.85, abs(nw_.y));
  // not one stone: broad stretches a different grey, and beds laid down in it, tilted a little, wandering
  float reg_ = smoothstep(0.35, 0.65, tn_n(P_.xz * 0.16 + 3.1));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.84, 0.88, 0.96), reg_);
  float bed_ = P_.y * 19.0 + 3.0 * sin(P_.x * 0.31 + P_.z * 0.23) + 2.2 * tn_n(P_.xz * 0.8 + 1.7) + 0.9 * tn_n(vec2(P_.x + P_.z, P_.y) * 6.0);
  float bf_ = fract(bed_ / 6.2832), bi_ = floor(bed_ / 6.2832), shade_ = tn_h(vec2(bi_, 3.7));
  float part_ = (1.0 - smoothstep(0.0, 0.07, min(bf_, 1.0 - bf_))) * (0.6 + 0.4 * tn_n(P_.xz * 2.5 + bi_));   // the partings between beds
  diffuseColor.rgb *= 1.0 + face_ * (0.34 * (shade_ - 0.5) - 0.55 * part_);
  // where it was cut by hand: the face is all pick facets, shallow scoops side by side in staggered rows, each
  // catching the light across it (a tilt of the normal), the ridges between them dark
  vec2 th_ = vec2(-nw_.z, nw_.x); th_ = dot(th_, th_) > 1e-4 ? normalize(th_) : vec2(1.0, 0.0);
  float work_ = smoothstep(0.42, 0.6, tn_n(P_.xz * 0.45 + 7.7)) * face_ * smoothstep(0.04, 0.14, P_.y);
  if (work_ > 0.01) {
    vec2 q_ = vec2(dot(P_.xz, th_) / 0.24, P_.y / 0.17); q_.x += 0.5 * floor(q_.y) + 0.3 * tn_h(vec2(floor(q_.y), 1.0));
    vec2 ci_ = floor(q_), f_ = fract(q_) - 0.5; f_.y += 0.12 * (tn_h(ci_ + 2.0) - 0.5);
    vec2 g_ = f_ * vec2(1.0, 1.3) * (0.7 + 0.6 * tn_h(ci_ + 5.0));
    vec3 tilt_ = vec3(th_.x, 0.0, th_.y) * (-g_.x) + vec3(0.0, 1.0, 0.0) * (-g_.y);
    normal = normalize(normal + work_ * 0.9 * (viewMatrix * vec4(tilt_, 0.0)).xyz);
    float ridge_ = smoothstep(0.36, 0.5, max(abs(f_.x), abs(f_.y) * 1.1));
    diffuseColor.rgb *= 1.0 - work_ * 0.35 * ridge_;
  }
  // what was left on it (uMkA: x, top, z, kind; uMkB: the way it faces x, z, size, how much)
  for (int i = 0; i < ${MK}; i++) {
    if (i >= uMkN) break;
    vec4 A_ = uMkA[i], B_ = uMkB[i];
    vec2 rl_ = P_.xz - A_.xz; float al_ = dot(rl_, vec2(-B_.y, B_.x)), dp_ = dot(rl_, B_.xy), dh_ = P_.y - A_.y;
    if (abs(al_) > 0.7 || dp_ > 0.15 || dp_ < -0.9) continue;
    if (A_.w < 1.5) {          // soot, up the rock over where a torch burned
      float wd_ = (0.05 + 0.3 * clamp(dh_, 0.0, 1.0)) * B_.z;
      float s_ = (1.0 - smoothstep(0.25, 1.0, abs(al_ + 0.025 * sin(P_.y * 11.0)) / wd_)) * smoothstep(-0.03, 0.05, dh_) * (1.0 - smoothstep(0.15, 0.7 * B_.z, dh_));
      diffuseColor.rgb *= 1.0 - 0.85 * s_ * B_.w;
    } else if (A_.w < 2.5) {   // water down it from a seep: the stone darker, and wet
      float k_ = clamp(-dh_ / max(A_.y, 0.1), 0.0, 1.0), wd_ = (0.02 + 0.05 * k_ + 0.1 * k_ * k_ * k_) * B_.z;
      float ax_ = al_ + 0.02 * sin(P_.y * 9.0 + A_.x * 3.0) + 0.006 * sin(P_.y * 23.0 + A_.z);
      float s_ = (1.0 - smoothstep(0.35, 1.0, abs(ax_) / wd_)) * smoothstep(0.0, 0.06, -dh_);
      diffuseColor.rgb *= 1.0 - 0.62 * s_ * B_.w; roughnessFactor = mix(roughnessFactor, 0.2, s_ * B_.w);
    } else {                   // gouges: three or four, dragged down the rock together
      float ca_ = cos(B_.z), sa_ = sin(B_.z); vec2 lp_ = vec2(ca_ * al_ + sa_ * dh_, -sa_ * al_ + ca_ * dh_);
      float g_ = 0.0, li_ = 0.0;
      for (int k = 0; k < 4; k++) { float fk_ = float(k), bw_ = 0.004 * fk_ * (3.0 - fk_);
        vec2 o_ = vec2(fk_ * 0.05 - 0.075, 0.02 * fk_ * (3.0 - fk_));
        float ds_ = tn_seg(lp_ + vec2(bw_ * sin(lp_.y * 9.0), 0.0), o_ + vec2(0.0, 0.17), o_ - vec2(0.02, 0.2 - 0.03 * fk_));
        g_ = max(g_, 1.0 - smoothstep(0.006, 0.014, ds_)); li_ = max(li_, smoothstep(0.012, 0.016, ds_) * (1.0 - smoothstep(0.016, 0.026, ds_))); }
      diffuseColor.rgb *= 1.0 - B_.w * (0.65 * g_ - 0.2 * li_);
    }
  }
}
`;

export function initTunnels(world) {
  const U = world.tunU = {
    uMkA: { value: Array.from({ length: MK }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uMkB: { value: Array.from({ length: MK }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uMkN: { value: 0 }, last: -9,
  };
  const m = world.rockMat, inner = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh) => {
    inner(sh); sh.uniforms.uMkA = U.uMkA; sh.uniforms.uMkB = U.uMkB; sh.uniforms.uMkN = U.uMkN;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\n" + ROCK_GLSL)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + ROCK_MAIN);
  };
  m.customProgramCacheKey = () => key() + "_tun";
  m.needsUpdate = true;
}

/* the marks nearest the hero go to the shader, a few times a second */
export function updateTunnels(world, t, hx, hz) {
  const U = world.tunU; if (!U || !world.chunks) return;
  if (t - U.last < .4 && t >= U.last) return;
  U.last = t;
  const all = [];
  for (const c of world.chunks) if (c.group && c.marks) for (const m of c.marks) all.push(m);
  all.sort((a, b) => Math.hypot(a.x - hx, a.z - hz) - Math.hypot(b.x - hx, b.z - hz));
  const n = Math.min(MK, all.length);
  for (let i = 0; i < n; i++) { const m = all[i]; U.uMkA.value[i].set(m.x, m.y, m.z, m.kind); U.uMkB.value[i].set(m.nx, m.nz, m.size, m.k); }
  U.uMkN.value = n;
}

// ------------------------------------------------------------ geometry
class Merge {
  constructor() { this.p = []; this.n = []; this.c = []; }
  add(geo, m, col) {
    const g = geo.index ? geo.toNonIndexed() : geo; g.applyMatrix4(m);
    const P = g.attributes.position.array, Nn = g.attributes.normal.array;
    for (let i = 0; i < P.length; i += 3) { this.p.push(P[i], P[i + 1], P[i + 2]); this.n.push(Nn[i], Nn[i + 1], Nn[i + 2]); this.c.push(col.r, col.g, col.b); }
    if (g !== geo) g.dispose(); geo.dispose();
  }
  mesh(mat) {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; return m;
  }
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
/* a squared timber from a to b, w wide and h deep, turned by roll about its length */
function beam(M, a, b, w, h, col, roll = 0) {
  const A = V(...a), B = V(...b), dir = B.clone().sub(A), len = dir.length(); dir.normalize();
  const up0 = Math.abs(dir.y) > .9 ? V(1, 0, 0) : V(0, 1, 0), side = V().crossVectors(dir, up0).normalize(), up = V().crossVectors(side, dir).normalize();
  const m = new THREE.Matrix4().makeBasis(side, dir, up).multiply(new THREE.Matrix4().makeRotationY(roll)).setPosition(A.clone().add(B).multiplyScalar(.5));
  M.add(new THREE.BoxGeometry(w, len, h), m, col);
}
/* a tapering round thing through pts (roots), radius r0 to r1 */
function tube(M, pts, r0, r1, col) {
  const p = [], ix = [], S = 4;
  for (let i = 0; i < pts.length; i++) {
    const a = V(...pts[Math.max(0, i - 1)]), b = V(...pts[Math.min(pts.length - 1, i + 1)]), d = b.sub(a).normalize();
    const s = V().crossVectors(d, Math.abs(d.y) > .9 ? V(1, 0, 0) : V(0, 1, 0)).normalize(), u = V().crossVectors(s, d), r = r0 + (r1 - r0) * i / (pts.length - 1);
    for (let k = 0; k < S; k++) { const f = k / S * Math.PI * 2, o = s.clone().multiplyScalar(Math.cos(f) * r).add(u.clone().multiplyScalar(Math.sin(f) * r)); p.push(pts[i][0] + o.x, pts[i][1] + o.y, pts[i][2] + o.z); }
  }
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < S; k++) { const a = i * S + k, b = i * S + (k + 1) % S; ix.push(a, b, a + S, b, b + S, a + S); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals();
  M.add(g, new THREE.Matrix4(), col);
}

function mats(world) {
  if (world.tunMats) return world.tunMats;
  const wood = world.dissolve(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, flatShading: true }), "attr");
  const iron = world.dissolve(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, metalness: .35, flatShading: true }), "attr");
  wood.userData.sinkWith = iron.userData.sinkWith = true;   // set in the rock: in a photograph they go where it comes down (world dissolve)
  return world.tunMats = { wood, iron };
}

/* a point on the rock face: from (ex, ez) on the floor's edge, in (nx, nz) to where the rock stands h high, then
   out o; with the mesh's own wobble */
export function rockFace(world, ex, ez, nx, nz, h, o = .02, reach = 1.1, lay = false) {
  let lo = 0, hi = reach;
  if ((world.rockAt(ex + nx * hi, ez + nz * hi, lay)?.h ?? 0) < h) return null;
  for (let i = 0; i < 14; i++) { const t = (lo + hi) / 2; if ((world.rockAt(ex + nx * t, ez + nz * t, lay)?.h ?? 0) >= h) hi = t; else lo = t; }
  const px = ex + nx * hi, pz = ez + nz * hi, [jx, jz] = hi > .02 ? world.rockJit(px, pz) : [0, 0];
  return [px + jx - nx * o, h, pz + jz - nz * o];
}

export function buildTunnelChunk(world, c, group, cellRng, K) {
  c.marks = [];
  if (world.soko || world.base >= 1) return;
  const g = world.growth || {}, depth = world.depthLook || 1, deep = clamp01((depth - 4) / 10), grim = g.grim || 0;
  const C = world.C;
  const corr = (x, y) => world.kAt(x, y) === K.CORR, rock = (x, y) => world.isRock(x, y), open = (x, y) => world.floorish(x, y);
  const door = (x, y) => world.kAt(x, y) === K.DOOR;
  // worked stretches (timbered, pick-marked) come and go along a level
  const lr = cellRng(0, 0, 977), o1 = lr() * 50, o2 = lr() * 50;
  const vn = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, s = (t) => t * t * (3 - 2 * t), h = (a, b) => { let q = Math.imul(a + 7919, 374761393) ^ Math.imul(b + 104729, 668265263); q = Math.imul(q ^ (q >>> 13), 1274126177); return ((q ^ (q >>> 16)) >>> 0) / 4294967296; };
    const a = h(ix, iy), b = h(ix + 1, iy), cc = h(ix, iy + 1), d = h(ix + 1, iy + 1), u = s(fx), v = s(fy); return a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v; };
  const worked = (x, y) => vn(x * .22 + o1, y * .22 + o2);
  /* where the timber goes is decided by the level as it is (the engine's layout), not by what the hero has seen
     of it, so a beam is the same from the first look and never jumps a square as the tunnel round it comes into
     view. It's only drawn where the tunnel is shown, against rock that's drawn */
  const tCorr = (x, y) => world.trueCorr(x, y), tRock = (x, y) => world.trueRock(x, y), tOpen = (x, y) => world.trueOpen(x, y), tDoor = (x, y) => world.trueDoor(x, y);
  // which way a corridor square runs: 1 east-west (rock north and south), 2 north-south, 0 neither
  const runs = (x, y) => {
    if (!tCorr(x, y)) return 0;
    if (tRock(x, y - 1) && tRock(x, y + 1) && tOpen(x - 1, y) && tOpen(x + 1, y)) return 1;
    if (tRock(x - 1, y) && tRock(x + 1, y) && tOpen(x, y - 1) && tOpen(x, y + 1)) return 2;
    return 0;
  };
  // a set of timber here? Near a doorway, likely; along a worked stretch, every few squares; never two side by side
  const wantSet = (x, y) => {
    const r = runs(x, y); if (!r) return 0;
    const rnd = cellRng(x, y, 141), p = rnd(), mouth = r === 1 ? tDoor(x - 1, y) || tDoor(x + 1, y) : tDoor(x, y - 1) || tDoor(x, y + 1);
    const w = worked(x, y), want = (mouth ? .65 : w > .55 ? .34 : w > .42 ? .12 : .02) * (r === 2 ? 1.4 : 1);
    return p < want ? r : 0;
  };

  const M = mats(world), Wd = new Merge(), Fe = new Merge();
  const age = clamp01(.25 + .75 * deep);
  const woodC = (rnd) => { const k = .75 + .4 * rnd(); return new THREE.Color().lerpColors(C("#5b4532"), C("#45413b"), age * (.6 + .4 * rnd())).multiplyScalar(k); };
  const IRON = C("#3a3835"), IRON2 = C("#2c2b29"), RUST = C("#4a3326"), CHAR = C("#1e1914");

  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    if (!corr(x, y)) continue;
    const rnd = cellRng(x, y, 142), r = runs(x, y);

    // ---- a lone beam across the tunnel, its ends set into the rock either side. Only where the rock stands high
    // enough right beside the tunnel on both sides to hold it, so never hanging in the air. In practice that's the
    // tunnels running north-south: on one running east-west the south side is kept low for the camera
    const set = wantSet(x, y);
    if (set && !(set === 1 ? wantSet(x - 1, y) : wantSet(x, y - 1))) {
      // its own numbers, all drawn up front, so nothing else on the square shifts with it
      const br = cellRng(x, y, 143), side = br(), jig = br(), H0 = 1.12 - br() * .06, tilt = (br() - .5) * .05, wc = woodC(br), roll = (br() - .5) * .3;
      const ew = set === 1, a = (ew ? x : y) + (side < .5 ? .12 : .88) + (jig - .5) * .06, IN = -.07;   // IN: how far into the rock
      // set against the rock as it will be once the tunnel round it is all seen (it's only ever lower than what's drawn
      // till then, so the ends stay in the rock), so it doesn't slip or go as more comes into view
      const R = .4, ends = (H) => ew ? [rockFace(world, a, y, 0, -1, H, IN, R, true), rockFace(world, a, y + 1, 0, 1, H, IN, R, true)]
        : [rockFace(world, x, a, -1, 0, H, IN, R, true), rockFace(world, x + 1, a, 1, 0, H, IN, R, true)];
      for (let H = H0; H >= .98; H -= .04) {
        const [e0, e1] = ends(H);
        if (!e0 || !e1) continue;
        beam(Wd, [e0[0], H + tilt, e0[2]], [e1[0], H - tilt, e1[2]], .06, .065, wc, roll);
        break;
      }
    }

    // ---- on the north face (the one the camera sees full on): a bracket, chains, gouges, roots
    if (!rock(x, y - 1)) continue;
    const ex = x + .25 + rnd() * .5, ez = y, n = [0, -1];
    const at = (h, o) => rockFace(world, ex, ez, n[0], n[1], h, o);
    // an empty torch bracket, now and then, and the soot over it
    if (rnd() < (worked(x, y) > .45 ? .09 : .04)) {
      const h = .55 + rnd() * .08, b = at(h, 0);
      if (b) {
        const fr = new THREE.Matrix4().makeBasis(V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)).setPosition(b[0], b[1], b[2]), T = (a, bb, cc) => fr.clone().multiply(new THREE.Matrix4().makeTranslation(a, bb, cc));
        Fe.add(new THREE.BoxGeometry(.055, .13, .02), T(0, 0, .008), rnd() < .5 ? RUST : IRON2);
        Fe.add(new THREE.BoxGeometry(.018, .018, .1), T(0, -.035, .055), IRON);
        Fe.add(new THREE.CylinderGeometry(.03, .022, .04, 7, 1, true), T(0, -.02, .1), IRON);
        if (rnd() < .5) Fe.add(new THREE.CylinderGeometry(.016, .014, .07, 6), T(0, .0, .1).multiply(new THREE.Matrix4().makeRotationX(.25)), CHAR);   // a charred stub
        c.marks.push({ x: b[0], y: h + .08, z: b[2], kind: 1, nx: 0, nz: 1, size: .8 + rnd() * .4, k: .9 });
      }
    }
    // deep down: chains bolted to the rock
    if (deep > 0 && rnd() < .06 * deep + (r === 1 ? .02 : 0) * deep) {
      const h0 = .8 + rnd() * .2, b0 = at(h0, .015);
      if (b0) {
        Fe.add(new THREE.CylinderGeometry(.018, .018, .03, 6).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(b0[0], b0[1], b0[2] + .01), IRON2);
        const loose = rnd() < .55, pts = [];
        if (loose) { const L = .45 + rnd() * .3; for (let k = 0; k <= 12; k++) { const t = k / 12, f = at(Math.max(.1, h0 - L * t), .02 + .03 * t) || b0; pts.push([b0[0] + (rnd() - .5) * .005, h0 - L * t, f[2]]); } }
        else {
          const b1 = rockFace(world, ex + .35, ez, 0, -1, h0 - .05 + rnd() * .1, .015);
          if (b1) { Fe.add(new THREE.CylinderGeometry(.018, .018, .03, 6).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(b1[0], b1[1], b1[2] + .01), IRON2);
            const sag = .2 + rnd() * .15; for (let k = 0; k <= 12; k++) { const t = k / 12, p = [b0[0] + (b1[0] - b0[0]) * t, b0[1] + (b1[1] - b0[1]) * t - sag * 4 * t * (1 - t), 0], f = at(Math.max(.1, p[1]), .02); p[2] = Math.max(b0[2], b1[2], f ? f[2] : 0) + .02 * 4 * t * (1 - t); pts.push(p); } }
        }
        for (let k = 0; k < pts.length - 1; k++) {
          const a = V(...pts[k]), bb = V(...pts[k + 1]), d = bb.clone().sub(a), mid = a.clone().add(bb).multiplyScalar(.5);
          const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), k % 2 ? Math.PI / 2 : 0));
          Fe.add(new THREE.TorusGeometry(.017, .0055, 4, 8).scale(1, 1.35, 1), new THREE.Matrix4().compose(mid, q, V(1, 1, 1)), k % 3 ? IRON : RUST);
        }
        if (loose && pts.length && rnd() < .6) { const e = pts[pts.length - 1]; Fe.add(new THREE.TorusGeometry(.04, .009, 5, 10), new THREE.Matrix4().makeRotationY(rnd()).setPosition(e[0], e[1] - .035, e[2] + .01), IRON2); }   // a cuff
      }
    }
    // deep down: something dragged its claws down the rock
    if (deep > .3 && rnd() < .05 * deep) { const b = at(.6 + rnd() * .2, 0); if (b) c.marks.push({ x: b[0], y: b[1], z: b[2], kind: 3, nx: 0, nz: 1, size: (rnd() - .5) * .5, k: .85 }); }
    // near the surface: roots come down through the rock from above
    const pRoot = depth <= 7 ? (g.dead || 0) * .5 + (g.life || 0) * .15 + .08 * (depth >= 3 && depth <= 6 ? 1 : 0) : 0;
    if (rnd() < pRoot) {
      const top = world.rockAt(ex, ez - .5)?.h ?? 1.2, rc = C(rnd() < .5 ? "#4a3e30" : "#3e352b");
      for (let k = 0, nk = 1 + Math.floor(rnd() * 3); k < nk; k++) {
        const ux = ex + (rnd() - .5) * .3, L = .35 + rnd() * (top - .5), w = rnd() * 6, pts = [];
        for (let j = 0; j <= 8; j++) { const t = j / 8, h = top - .05 - L * t, f = rockFace(world, ux + Math.sin(w + t * 4) * .04 * t, ez, 0, -1, Math.max(.05, h), .015 + .01 * t); if (f) pts.push(f); }
        if (pts.length > 2) tube(Wd, pts, .016 - .004 * k, .003, rc);
      }
    }
  }
  const wm = Wd.mesh(M.wood); if (wm) group.add(wm);
  const fm = Fe.mesh(M.iron); if (fm) { fm.castShadow = false; group.add(fm); }
}
