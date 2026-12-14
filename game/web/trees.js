// Trees. NetHack's are fruit trees, and they are walls: you can't walk through one or see past it, a thrown
// thing stops on it with a "Thump!". So a tree here is a solid thing that fills its square: a broad, lumpy
// crown on a real trunk, its roots in the floor. Where trees stand together (a 5.0 Garden's walls are trees,
// a Ranger's forest) their crowns grow into each other and make a hedge, as walls join.
//
// No two are alike. Each grows from its square's seed (the same per-level seed as the rest of the level, so a
// level you come back to has the same trees): its form (round, tall, spreading, old), its lean, its trunk's
// bend, its roots, how its crown is heaped, its green. NetHack draws trees in its own green, so they may be
// properly green, one of the few things that are: a lit garden is the greenest place in the dungeon.
//
// What NetHack tells you about a tree shows on it, and nothing else does:
//  - kicked: the crown shakes and leaves come down; fruit falls out of it (the real items, dropping from the
//    crown to where the game put them), what "got caught in the branches" stays up there, and "the tree's
//    former occupants" pour out of the crown. No fruit hangs on a tree otherwise: you can't tell from looking
//    whether one will give fruit or bees.
//  - cut down ("You cut down the tree"): it topples away from whoever cut it, lands, and is gone, leaving only
//    a scatter of chips and leaves, since items can land on that square now.
//  - a secret door found in a hedge: the trees part for it. Blasted (a wand of digging): it bursts.
// Its crown never hides what's behind it: with you, a monster or an item on the square beyond it (north, the
// far side from the camera), the crown thins to a lace you can see through.

import * as THREE from "./three.js";
const PI = Math.PI;
const GREEN = "#4ea84a";   // NetHack's green, a tree's colour on the map
/* leaf greens (linear, as vertex colours are): one per tree, each clump of its crown a shade off it */
const NIGHT_LEAF = [[.03, .068, .024], [.034, .072, .022], [.027, .062, .027], [.038, .07, .024]];
const LEAF = [[.06, .09, .012], [.055, .085, .014], [.07, .088, .013], [.05, .088, .018], [.064, .08, .011], [.046, .08, .015]];
const BARK = ["#3a2a1c", "#41301f", "#352a20", "#3d2d22", "#33291f"];
/* neighbours, in the order of the mask bits (world3d propKey) */
export const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const hash3 = (x, y, z, s) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 19.3) * 43758.5453; return v - Math.floor(v); };

/* a cylinder from a to b (Vector3s), r0 at a, r1 at b */
function limb(parent, a, b, r0, r1, mat, segs = 6) {
  const d = new THREE.Vector3().subVectors(b, a), L = d.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, L, segs), mat);
  m.position.copy(a).addScaledVector(d, .5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}
/* blobs of leaves, merged into one mesh: each a lumpy icosahedron, shaded light on top and dark beneath */
function crownMesh(blobs, base, seed) {
  const pos = [], col = [];
  for (const [q, b] of blobs.entries()) {
    const ico = new THREE.IcosahedronGeometry(1, 2), pa = ico.attributes.position;
    const tint = .86 + .28 * hash3(q, seed, 1, 3), hue = (hash3(q, seed, 2, 5) - .5) * .06;
    for (let v = 0; v < pa.count; v++) {
      const x = pa.getX(v), y = pa.getY(v), z = pa.getZ(v);
      const n = .6 * hash3(Math.round(x * 2.5), Math.round(y * 2.5), Math.round(z * 2.5), seed + q * 7) + .4 * hash3(Math.round(x * 6), Math.round(y * 6), Math.round(z * 6), seed + q * 3);   // lumps (by position, so shared corners move together)
      const f = .76 + .48 * n, px = b.x + x * b.r * f, py = b.y + y * b.r * f * .86, pz = b.z + z * b.r * f;
      pos.push(px, py, pz);
      // light on top, dark beneath, and dark in the crown's depths, between the clumps
      const deep = Math.min(1, Math.hypot(px - b.cx, (py - b.cy) * 1.2, pz - b.cz) / (b.cr * .8));
      const lt = (.5 + .5 * (y * .5 + .5)) * (.35 + .65 * deep * deep) * (.85 + .3 * hash3(Math.round(x * 4), Math.round(y * 4), Math.round(z * 4), seed + q)) * tint * 1.5;
      col.push((base[0] + hue) * lt, base[1] * lt, (base[2] - hue * .5) * lt);
    }
    ico.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
/* the shade under a crown: soft, broken into dapples */
let dappleTex = null;
function dapple() {
  if (dappleTex) return dappleTex;
  const s = 128, c = document.createElement("canvas"); c.width = c.height = s;
  const g = c.getContext("2d"), gr = g.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(.55, "rgba(255,255,255,.75)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
  g.globalCompositeOperation = "destination-out";
  let r = 7;
  for (let k = 0; k < 70; k++) {
    r = (r * 16807) % 2147483647; const x = (r % 1000) / 1000 * s; r = (r * 16807) % 2147483647; const y = (r % 1000) / 1000 * s; r = (r * 16807) % 2147483647; const rr = 2 + (r % 100) / 100 * 6;
    const d = g.createRadialGradient(x, y, 0, x, y, rr); d.addColorStop(0, "rgba(0,0,0,.85)"); d.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = d; g.beginPath(); g.arc(x, y, rr, 0, PI * 2); g.fill();
  }
  // the texture's alpha is what an alphaMap reads as green: copy it there
  const im = g.getImageData(0, 0, s, s); for (let i = 0; i < im.data.length; i += 4) { const a = im.data[i + 3]; im.data[i] = im.data[i + 1] = im.data[i + 2] = a; im.data[i + 3] = 255; }
  g.globalCompositeOperation = "copy"; g.putImageData(im, 0, 0);
  return (dappleTex = new THREE.CanvasTexture(c));
}

/* grow the tree at (x, y). w: the world; g: the prop's group on the square; mask: which neighbours are trees;
   R: the square's random stream; fruit: what was caught in its branches before it was rebuilt */
export function buildTree(w, g, p, pm, x, y, mask, R, fruit) {
  const C = w.C, pick = (a) => a[(R() * a.length) | 0];
  const form = pick(["round", "round", "round", "tall", "spread", "spread", "old"]);
  const big = .9 + R() * .2, row = mask & 15;   // row: trees beside it, east-west or north-south
  // tall enough to fork above head height, so from the camera the trunk shows under the crown
  const H = (form === "tall" ? .95 : form === "spread" ? .78 : form === "old" ? .8 : .86) * (.92 + R() * .16);
  const reach = (form === "tall" ? .17 : form === "spread" ? .34 : form === "old" ? .3 : .26) * big;   // how far its boughs go out
  const rise = form === "tall" ? 1.5 : form === "spread" ? .5 : form === "old" ? .6 : .85;           // and how steeply
  const la = (form === "old" ? .12 + R() * .1 : R() * .07), ld = R() * PI * 2;
  const bark = pm(pick(BARK), { flatShading: true, roughness: .95 });
  const leafCol = w.surf ? NIGHT_LEAF[(R() * NIGHT_LEAF.length) | 0] : LEAF[(R() * LEAF.length) | 0];   // (the way in: deeper, cooler, under the moon)
  const leaf = pm("#ffffff", { vertexColors: true, flatShading: true, roughness: .8, emissive: C(GREEN), emissiveIntensity: .02 });
  // the crown thins (a dither lace, as things dissolve here) when something stands beyond it; the trunk doesn't
  const thinU = { value: 0 }, ob = leaf.onBeforeCompile, ok = leaf.customProgramCacheKey;
  leaf.onBeforeCompile = (sh, r) => {
    ob(sh, r); sh.uniforms.uThin = thinU;
    sh.fragmentShader = sh.fragmentShader.replace("void main() {", "uniform float uThin;\nvoid main() {")
      .replace("if(vis_ < bay8", "vis_*=1.0-0.82*uThin*smoothstep(0.55,0.9,vWPos.y);\nif(vis_ < bay8");
  };
  leaf.customProgramCacheKey = () => ok() + "_thin";

  const root = new THREE.Group(); g.add(root);
  // the trunk: three pieces, bent, leaning; a flare where it meets the ground
  const V = (a, b, c) => new THREE.Vector3(a, b, c);
  const top = V(Math.sin(ld) * la * H, H, Math.cos(ld) * la * H);
  const bend = (R() - .5) * .08, mid = V(top.x * .4 + bend, H * .5, top.z * .4 - bend);
  const r0 = (form === "old" ? .1 : .068) * big, r1 = r0 * .66, r2 = r0 * .46;
  limb(root, V(0, -.04, 0), V(0, .1, 0), r0 * 1.7, r0, bark);
  limb(root, V(0, .08, 0), mid, r0, r1, bark);
  limb(root, mid, top, r1, r2, bark);
  // roots: into the floor, splayed
  const nr = 3 + ((R() * 3) | 0);
  for (let k = 0; k < nr; k++) { const a = k / nr * PI * 2 + R() * .8, L = (.16 + R() * .12) * big; limb(root, V(0, .07, 0), V(Math.cos(a) * L, -.03, Math.sin(a) * L), r0 * .55, .006, bark, 4); }

  // the crown: not one heap but a few clusters of leaves, each at the end of a bough, with gaps between them
  // where the boughs show. Boughs leave the trunk at different heights below the fork.
  const crown = new THREE.Group(); crown.position.copy(top); root.add(crown);
  const blobs = [], down = top.clone().normalize();   // along the trunk, back toward the ground
  const cluster = (c, r0c, n) => {
    blobs.push({ x: c.x, y: c.y, z: c.z, r: r0c, cx: c.x, cy: c.y, cz: c.z, cr: r0c * 1.5 });
    for (let k = 0; k < n; k++) {
      const a = R() * PI * 2, d = r0c * (.55 + R() * .35);
      blobs.push({ x: c.x + Math.cos(a) * d, y: c.y + (R() - .4) * r0c * .7, z: c.z + Math.sin(a) * d, r: r0c * (.6 + R() * .2), cx: c.x, cy: c.y, cz: c.z, cr: r0c * 1.5 });
    }
  };
  const nbr = form === "old" ? 3 : form === "tall" ? 4 : 3 + ((R() * 2) | 0), a0 = R() * PI * 2;
  const bare = form === "old" ? (R() * nbr) | 0 : -1;
  for (let k = 0; k < nbr; k++) {
    const a = a0 + k / nbr * PI * 2 + (R() - .5) * .9, L = reach * (.8 + R() * .45), h0 = H * (.04 + R() * .2);
    const st = down.clone().multiplyScalar(-h0 / Math.max(.01, down.y));
    const kink = V(st.x + Math.cos(a) * L * .5 + (R() - .5) * .04, st.y + L * rise * .5 + .03, st.z + Math.sin(a) * L * .5 + (R() - .5) * .04);
    const tip = V(st.x + Math.cos(a) * L, st.y + L * rise + .07, st.z + Math.sin(a) * L);
    if (k === bare) { tip.multiplyScalar(1.25); limb(crown, st, kink, r2 * .9, r2 * .55, bark, 5); limb(crown, kink, tip, r2 * .55, .004, bark, 4); continue; }
    limb(crown, st, kink, r2 * .9, r2 * .6, bark, 5); limb(crown, kink, tip, r2 * .6, r2 * .3, bark, 5);
    cluster(tip, (form === "spread" ? .2 : form === "tall" ? .16 : .18) * big * (.9 + R() * .25), 1 + ((R() * 3) | 0));
  }
  { // the leader, straight on up: the highest cluster
    const tip = V((R() - .5) * .06, (form === "tall" ? .42 : .26) + R() * .1, (R() - .5) * .06);
    limb(crown, V(0, -.02, 0), tip, r2, r2 * .35, bark, 5);
    cluster(tip, (form === "tall" ? .19 : .2) * big, 2 + ((R() * 2) | 0));
  }
  // toward the trees beside it, a cluster on a thin bough, so a row's crowns meet (with gaps, as hedges have)
  let cyS = 0; for (const b of blobs) cyS += b.y; const cy = cyS / blobs.length;
  for (let b = 0; b < 8; b++) if (mask & (1 << b)) {
    const [dx, dy] = N8[b], diag = b >= 4, r = (diag ? .12 : .16) * (.85 + R() * .3);
    const c = V(dx * .46 - top.x, cy + (R() - .5) * .18, dy * .46 - top.z);
    limb(crown, V(0, -.04, 0), c.clone().multiplyScalar(.85), r2 * .6, r2 * .25, bark, 4);
    blobs.push({ x: c.x, y: c.y, z: c.z, r, cx: c.x, cy: c.y, cz: c.z, cr: r * 1.4 });
  }
  let cr = 0; for (const b of blobs) cr = Math.max(cr, Math.hypot(b.x, b.z) + b.r * .5);
  // two halves, split across the row's line, so a door found in the row can part them
  const ax = row & 3 ? "x" : "z", halves = [[], []];
  for (const b of blobs) halves[b[ax] + top[ax] < 0 ? 0 : 1].push(b);
  const parts = halves.map((hb, q) => { const m = new THREE.Mesh(crownMesh(hb.length ? hb : [{ x: 0, y: cy, z: 0, r: .01, cx: 0, cy, cz: 0, cr: .01 }], leafCol, (x * 31 + y * 17 + q) % 997), leaf); m.castShadow = true; m.receiveShadow = true; crown.add(m); return m; });

  // the shade beneath
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), w.dissolve(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, alphaMap: dapple(), opacity: .42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), "uni", p.uSelf));
  shade.rotation.set(-PI / 2, 0, R() * PI * 2); shade.position.set(top.x * .6, .014, top.z * .6); shade.renderOrder = 2; g.add(shade);

  // lying down (cut), the crown touches the floor at this angle from upright
  const hc = Math.hypot(top.y + cy, Math.hypot(top.x, top.z));
  p.tree = { root, crown, parts, ax, blobs, top, cy, cr, thinU, shade, leafCol, ph: x * .55 + y * .35, fruit: [], lie: Math.acos(Math.min(.95, cr * .7 / hc)), lastT: 0 };
  for (const hex of fruit || []) catchFruit(w, p, 1, hex, pm, R);
}

/* each frame it's in sight: it stirs in the level's draught, shakes when kicked, thins when something's beyond
   it, and now and then lets a leaf go. occ: how much stands on the far side of it (0..1) */
export function tickTree(w, p, t, occ, calm) {
  const T = p.tree; if (!T) return;
  const dt = Math.min(.1, Math.max(0, t - T.lastT)); T.lastT = t;
  const wv = w.windU.value, s1 = Math.sin(t * .8 - T.ph), sway = calm ? .3 : 1;
  let rx = (wv.y * (.016 + .012 * s1) + .005 * Math.sin(t * 1.9 + T.ph * 1.7)) * sway;
  let rz = (-wv.x * (.016 + .012 * s1) + .005 * Math.sin(t * 1.3 + T.ph)) * sway;
  if (T.shake) {
    const u = t - T.shake.t0;
    if (u > 1.4) T.shake = null;
    else if (u > 0) { const a = T.shake.a * Math.exp(-u * 4.5) * (calm ? .3 : 1); rx += a * Math.sin(u * 29); rz += a * Math.cos(u * 23 + 1); }
  }
  T.crown.rotation.set(rx, 0, rz);
  T.shade.position.x = T.top.x * .6 + rz * -.6; T.shade.position.z = T.top.z * .6 + rx * .6;
  T.thinU.value += (occ - T.thinU.value) * Math.min(1, dt * 5);
  if (!calm && Math.random() < dt / 22) leaves(w, p, 1, false);
}
export function shakeTree(w, p, t, a, n) {
  if (!p.tree) return;
  p.tree.shake = { t0: t, a };
  if (n) leaves(w, p, n, true);
}
/* where in the world the crown is (its heart, or a point on it) */
export function crownAt(p, out = new THREE.Vector3()) {
  const T = p.tree; T.crown.updateWorldMatrix(true, false);
  return out.set(0, T.cy, 0).applyMatrix4(T.crown.matrixWorld);
}
function crownPoint(p, R = Math.random) {
  const T = p.tree, b = T.blobs[(R() * Math.min(T.blobs.length, 7)) | 0];
  const a = R() * PI * 2, e = (R() - .3) * 1.2, v = new THREE.Vector3(b.x + Math.cos(a) * Math.cos(e) * b.r, b.y + Math.sin(e) * b.r * .8, b.z + Math.sin(a) * Math.cos(e) * b.r);
  T.crown.updateWorldMatrix(true, false);
  return v.applyMatrix4(T.crown.matrixWorld);
}
/* leaves let go: a burst (kicked, felled) flies off and flutters down; one on its own just drifts down */
export function leaves(w, p, n, burst) {
  const BL = w.bitList; if (!BL || !p.tree) return;
  const R = Math.random, c = p.tree.leafCol;
  for (let k = 0; k < n; k++) {
    const v = crownPoint(p), dark = .45 + R() * .45;
    const o = { x: v.x, y: v.y, z: v.z, g: .3 + R() * .2, drag: burst ? 2.6 : 3, age: 0, life: burst ? 1.6 + R() * 1.4 : 3 + R() * 2, c: [c[0] * 2.2 * dark, c[1] * 2.2 * dark, c[2] * 2.2 * dark], add: false, sz: 2 };
    if (burst) Object.assign(o, { vx: (R() - .5) * 1.6, vy: .3 + R() * .8, vz: (R() - .5) * 1.6 });
    else { const wv = w.windU.value; Object.assign(o, { vx: 0, vy: 0, vz: 0, sw: (R() < .5 ? -1 : 1) * (3 + R() * 3), cx: v.x + wv.x * .05 + .03, cz: v.z + wv.y * .05 }); }
    BL.push(o);
  }
}
/* chips of wood: a felled tree's, a blasted one's */
function chips(w, x, z, n, spread) {
  const BL = w.bitList; if (!BL) return;
  const R = Math.random;
  for (let k = 0; k < n; k++) { const a = R() * PI * 2, s = (.3 + R()) * spread, l = .5 + R() * .4; BL.push({ x: x + (R() - .5) * .1, y: .1 + R() * .2, z: z + (R() - .5) * .1, vx: Math.cos(a) * s, vy: .6 + R() * 1.2, vz: Math.sin(a) * s, g: 3.2, drag: .8, age: 0, life: 2.5 + R() * 2, c: [.3 * l, .22 * l, .14 * l], add: false, sz: R() < .3 ? 2 : 1 }); }
}
/* fruit caught in the branches: a few, on the side of the crown you can see, in the fruit's own colour */
export function catchFruit(w, p, n, hex, pm, R = Math.random) {
  const T = p.tree; if (!T) return;
  for (let k = 0; k < Math.min(n, 6); k++) {
    const front = T.blobs.filter((b) => b.z > -.05 && b.y > T.cy * .6), b = (front.length ? front : T.blobs)[(R() * (front.length || T.blobs.length)) | 0];
    const d = new THREE.Vector3(R() - .5, .15 + R() * .5, .35 + R() * .6).normalize();
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(.042, 0), pm(hex, { roughness: .5, emissive: w.C(hex), emissiveIntensity: .12, flatShading: true }));
    m.position.set(b.x + d.x * b.r * .86, b.y + d.y * b.r * .76, b.z + d.z * b.r * .86); m.castShadow = true;
    T.crown.add(m); T.fruit.push(hex);
  }
}

/* the tree goes. how: "fall" (cut down; dir is the way it falls), "part" (a door found in the row), "burst"
   (blasted through), or "fade". The group is the world's to drop once done(). */
export function fellTree(w, p, how, dir, t) {
  const T = p.tree; if (!T) return null;
  const f = { p, how, t0: t, v0: p.uSelf.value, dir, landed: false };
  if (how === "burst") {
    const c = crownAt(p); leaves(w, p, 26, true); chips(w, c.x, c.z, 14, 1.4); w.puff?.(Math.floor(c.x), Math.floor(c.z), .8, 1);
  } else if (how === "part") leaves(w, p, 10, true);
  else if (how === "fall") { const g = p.group.position; chips(w, g.x, g.z, 10, .6); }
  return f;
}
/* one frame of a going tree; true while it's still going */
export function tickFelled(w, f, t, calm) {
  const T = f.p.tree, u = t - f.t0, U = f.p.uSelf;
  if (f.how === "fall") {
    const D = calm ? .5 : 1.05, k = Math.min(1, u / D);
    let a = T.lie * Math.pow(k, 2.3);
    if (u >= D) {
      if (!f.landed) {   // it lands: the crown thrashes, leaves fly, dust goes up where it hit
        f.landed = true; T.shake = { t0: t, a: .1 };
        const c = crownAt(f.p); leaves(w, f.p, 22, true); w.puff?.(Math.floor(c.x), Math.floor(c.z), 1.1, 1);
      }
      const v = u - D; a = T.lie - (calm ? 0 : .09 * Math.exp(-v * 6) * Math.abs(Math.sin(v * 13)));
      if (v > 1.5) U.value = f.v0 * Math.max(0, 1 - (v - 1.5) / 1.1);
      if (v > 2.6) return false;
    }
    T.root.quaternion.setFromAxisAngle(new THREE.Vector3(f.dir[1], 0, -f.dir[0]), a);
    if (T.shake) { const s = t - T.shake.t0, q = T.shake.a * Math.exp(-s * 6); T.crown.rotation.set(q * Math.sin(s * 30), 0, q * Math.cos(s * 25)); }
    return true;
  }
  if (f.how === "part") {
    const k = Math.min(1, u / (calm ? .5 : .95)), s = k * k * (3 - 2 * k);
    T.parts.forEach((m, q) => { m.position[T.ax] = (q ? 1 : -1) * s * .3; m.scale.setScalar(1 - s * .75); });
    T.root.position.y = -s * .5; U.value = f.v0 * (1 - s);
    return k < 1;
  }
  if (f.how === "burst") {
    const k = Math.min(1, u / .35);
    T.crown.scale.setScalar(1 + .25 * k); U.value = f.v0 * (1 - k);
    return k < 1;
  }
  const k = Math.min(1, u / .4); U.value = f.v0 * (1 - k); return k < 1;
}
