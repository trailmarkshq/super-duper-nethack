// Fountains, the Roman way. Underground there's no head of water to throw jets, so a fountain here is what
// people really find below ground: a spring. Water rises on its own through the rock, wells up in a basin and
// spills over where the kerb is worn lowest. NetHack's fountains belong to the nymphs (quaff or dip and a water
// nymph may come, or water moccasins, or a water demon), so a spring is also a little shrine to them, as the
// Romans built nymphaea over their springs: a worn upright stone behind it with a niche and a carved face.
//
// Three places dress it their own way:
//  - spring    anywhere in the dungeon: a ring of hewn kerbstones, the water welling up in the middle,
//              spilling through a notch on to the floor; the nymphs' stone at the back
//  - basement  the same spring on the first level, with a pipe somebody dropped into it (basement.js)
//  - castalia  the Oracle's: Delphi had the Castalian spring. A marble basin, water from a lion's mouth in
//              a stele behind it
//  - well      a town's: a public well-head of dressed stone under a timber frame, a bucket on its rope.
//              In the town the orcs sacked, the frame is broken and the bucket gone
// Each still reads as a fountain (the glyph names it), works as one, and leaves the square's front free:
// whoever stands on it stands in the water (or at the well), and is never hidden.

import * as THREE from "./three.js";
import { waterMaterial, rippleWater } from "./finish.js";
const BLUE = "#4a6be0";

/* where a spring's nymph stone stands (radians in x/z, map +y is +z): its back to a wall when there is one
   beside the square, the way a spring house is built into the rock: the north wall first (the stone stays at
   the back, the basin open to the camera), then east or west, then the south one. Free standing, at the back */
const DIRS = [[-Math.PI / 2, 0, -1], [0, 1, 0], [Math.PI, -1, 0], [Math.PI / 2, 0, 1]];
export function springBack(world, x, y) {
  for (const [a, dx, dy] of DIRS) if (world.isSolid(x + dx, y + dy)) return a;
  return -Math.PI / 2;
}
/* which way it spills: away from its stone, give or take, and never into a wall: water runs out where there's
   floor to run on. The floor's puddles lean the same way (world3d's buildFloorChunk); it takes the fountain's
   own rng first, so the two always agree */
export function springNotch(world, x, y, rnd) {
  const back = springBack(world, x, y), a0 = back + Math.PI + (rnd() - .5) * 1.5;
  for (const da of [0, Math.PI / 2, -Math.PI / 2]) {
    const a = a0 + da, dx = Math.round(Math.cos(a)), dy = Math.round(Math.sin(a));
    if (!world.isSolid(x + dx, y + dy)) return a;
  }
  return a0;
}
/* how wet a fountain leaves the floor round it: [amount, reach on the spill side, reach elsewhere] */
export const FOUNT_WET = { spring: [.42, 2.3, 1.1], basement: [.42, 2.3, 1.1], well: [.28, 1.4, 1.4], castalia: [.14, 1.2, 1.2] };

/* where a figure on the square stands: [x, y, z] from the square's middle */
export const FOUNT_STAND = { spring: [0, 0, .06], basement: [0, 0, .06], castalia: [0, 0, 0], well: [0, 0, .34] };

/* a water surface (geo, flat in xz, its own y on the mesh) moving: rings from each source [x, z, k], a boil
   (source k < 0: water welling up there, a slow dome and rings running out), a little cross-chop */
function surf(geo, srcs, amp, tt) {
  const pa = geo.attributes.position, a = pa.array;
  for (let v = 0; v < pa.count; v++) {
    const px = a[v * 3], pz = a[v * 3 + 2]; let h = 0;
    for (const [sx, sz, k] of srcs) {
      const d = Math.hypot(px - sx, pz - sz);
      if (k < 0) h += -k * (1.4 * Math.exp(-d * d * 60) * (.7 + .3 * Math.sin(tt * 2.1)) + .5 * Math.sin(d * 38 - tt * 4.5) * Math.exp(-d * 4));
      else h += k * Math.sin(d * 46 - tt * 9 + k * 13) * Math.exp(-d * 6);
    }
    a[v * 3 + 1] = amp * (h + .2 * Math.sin(px * 17 + tt * 1.3) * Math.sin(pz * 15 - tt * 1.1));
  }
  pa.needsUpdate = true; geo.computeVertexNormals();
}
const flatRing = (r0, r1, seg, rings) => { const g = new THREE.RingGeometry(r0, r1, seg, rings); g.rotateX(-Math.PI / 2); return g; };

export function buildFountain(world, g, p, pm, x, y, kind, rnd, reduceMotion) {
  const C = world.C, life = world.growth?.life || 0, seed = x * 13 + y * 71;
  /* clear water you see the stones through (finish.js), moving with the rings the surface makes, glowing the
     nymphs' blue; while the bounce light bakes, that glow is a light, and the blue spills on the stone round it */
  const water = pm.wrap && world.look?.glass !== false
    ? rippleWater(pm.wrap(waterMaterial(C, { depth: .14, tint: "#6fb0c4", clear: .35, glow: "#5a8ee8", glowK: .08 })), .8, 1)
    : pm("#1b2633", { roughness: .26, metalness: .2, emissive: C(BLUE), emissiveIntensity: .035 });
  const dropMat = pm("#7d8a96", { roughness: .08, metalness: .1, emissive: C(BLUE), emissiveIntensity: .05 });
  const add = (geo, mat, px, py, pz) => world.addMesh(g, geo, mat, px, py, pz);
  const box = (w, h, d, mat, px, py, pz, ry = 0, rx = 0, rz = 0, wseed = 0, lich = life) => {
    const m = add(world.weather(new THREE.BoxGeometry(w, h, d), -h / 2, h / 2, seed + wseed, lich), mat, px, py, pz);
    m.rotation.set(rx, ry, rz); return m;
  };
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3();
  const waders = (cx, cz) => { const out = []; for (const e of [world.P, ...world.ents]) if (e && e.x === x && e.y === y && !e.dead && !e.gone) out.push([(e.stX || 0) - cx, (e.stZ || 0) - cz, 1.6]); return out; };
  const tickers = [];

  if (kind === "spring" || kind === "basement") {
    const stone = pm("#69645b", { roughness: 1, flatShading: true, vertexColors: true });
    // the kerb: hewn stones in a ring, each its own height and set a little out of true; one worn low (the notch)
    // on the near side, where the water spills; the stone at the back stands up as the nymphs' stone
    const N = 11, Rm = .39, notchA = springNotch(world, x, y, rnd), backA = springBack(world, x, y), backK = Math.round(((backA - notchA) / (Math.PI * 2) * N % N + N) % N);
    const chord = 2 * Rm * Math.sin(Math.PI / N) * 1.04;
    for (let k = 0; k < N; k++) {
      const a = notchA + k * Math.PI * 2 / N, cx = Math.cos(a) * Rm, cz = Math.sin(a) * Rm;
      if (k === backK) continue;
      const h = k === 0 ? .11 : .19 + (rnd() - .5) * .06, rr = 1 + (rnd() - .5) * .07;   // hewn, not turned: each its own size, set a little out of line
      box(chord * (.9 + rnd() * .2), h, .11 + rnd() * .04, stone, cx * rr, h / 2 - .01, cz * rr, -(a + Math.PI / 2) + (rnd() - .5) * .22, (rnd() - .5) * .1, (rnd() - .5) * .1, k);
    }
    // the nymphs' stone: an upright slab at the back with a niche, and a worn face above it
    // (set square to the wall it backs on, in the gap the missing kerbstone leaves; lower when it's the south
    // wall, between us and the water)
    let seep = null;
    { const a = backA, cx = Math.cos(a) * (Rm + .01), cz = Math.sin(a) * (Rm + .01), ry = -(a + Math.PI / 2);
      const st = new THREE.Group(); st.position.set(cx, 0, cz); st.rotation.y = ry; g.add(st);
      if (a === Math.PI / 2) st.scale.y = .62;
      const sm = (geo, mat, px, py, pz) => world.addMesh(st, geo, mat, px, py, pz);
      // (in the group's frame +z points into the ring: the face looks in, at the water)
      const lean = (rnd() - .5) * .08;
      const slab = sm(world.weather(new THREE.BoxGeometry(.3, .56, .12), -.28, .28, seed + 51, life), stone, 0, .28, 0); slab.rotation.z = lean;
      sm(world.weather(new THREE.BoxGeometry(.31, .05, .13), -.025, .025, seed + 53, life), stone, 0, .575, .005).rotation.z = lean;   // its cap
      const dark = pm("#141312", { roughness: 1 });
      sm(new THREE.BoxGeometry(.13, .12, .02), dark, 0, .22, .055);                                                                       // the niche
      const face = sm(world.weather(new THREE.SphereGeometry(.06, 7, 5), -.06, .06, seed + 57, life * 1.4), stone, 0, .42, .06); face.scale.set(1, 1.2, .45);
      for (const ex of [-.022, .022]) sm(new THREE.BoxGeometry(.016, .008, .01), dark, ex, .435, .085);                                   // its eyes, worn shallow
      sm(new THREE.BoxGeometry(.02, .006, .01), dark, 0, .39, .085);
      /* and the spring shows in the stone too: water seeps out of the foot of the niche and trickles down the
         slab's face into the basin, leaving the stone under it dark and wet. Not a spout (there's no head of
         water down here, and a spout is Delphi's lion): a thin run, a few beads sliding down it, rings where
         it drips in */
      const wet = sm(new THREE.BoxGeometry(.04, .06, .004), pm("#22231f", { roughness: .15, metalness: .1 }), 0, .135, .0615); wet.castShadow = false;
      sm(new THREE.BoxGeometry(.11, .008, .012), dropMat, 0, .163, .055).castShadow = false;   // a film of water on the niche's sill
      const beads = new THREE.InstancedMesh(new THREE.BoxGeometry(.012, .022, .01), dropMat, 5); beads.castShadow = false; beads.frustumCulled = false; st.add(beads);
      const sn = Math.sin(ry), cs = Math.cos(ry), ys = st.scale.y;
      seep = { beads, x: cx + sn * .085, z: cz + cs * .085, ys };   // where it drips in, in the fountain's own frame
    }
    // the water: nearly to the brim, welling in the middle
    const ws = flatRing(.004, .345, 32, 9), wm = add(ws, water, 0, .115, 0); wm.castShadow = false;
    // spilling through the notch: drops running over the worn stone, down its face, and out across the floor
    const nx = Math.cos(notchA), nz = Math.sin(notchA), tx = -nz, tz = nx, NS = 3, ND = 4;
    // the overflow wets the stone below the notch (inside the square: the next one stays plain floor)
    const film = add(new THREE.CircleGeometry(.13, 14).rotateX(-Math.PI / 2), pm("#2b2d2f", { roughness: .2, metalness: .1 }), nx * .47, .004, nz * .47); film.scale.set(1, 1, .7); film.rotation.y = -notchA; film.castShadow = false;
    const drops = new THREE.InstancedMesh(new THREE.BoxGeometry(.02, .04, .02), dropMat, NS * ND); drops.castShadow = false; drops.frustumCulled = false; g.add(drops);
    tickers.push((tt) => {
      surf(ws, [[0, 0, -1], [seep.x, seep.z, .35], ...waders(0, 0)], .01, tt);
      for (let d = 0; d < 5; d++) {   // beads down the slab's face, gathering speed, then the drip into the water
        const u = (d / 5 + tt * .55 + (d % 2) * .07) % 1, yy = .162 - .047 * u * u * (1 + u) / 2, zz = .066 + .004 * Math.sin(u * 9 + d);
        const sc = u > .85 ? 1 - (u - .85) / .15 : 1;
        V.set(.004 * Math.sin(u * 7 + d * 2), yy, zz); S.set(sc, sc * (1 + u), sc); M4.compose(V, Q.identity(), S); seep.beads.setMatrixAt(d, M4);
      }
      seep.beads.instanceMatrix.needsUpdate = true;
      let n = 0;
      for (let s = 0; s < NS; s++) for (let d = 0; d < ND; d++) {
        const u = (d / ND + tt * .9 + s * .29) % 1, off = (s - 1) * .045;
        let r, yy, sy = 1, sc = .8;
        if (u < .5) { const q = u / .5; r = .33 + .12 * q; yy = .115 - .005 * q; sc = .55; sy = .5; }        // a sheet over the worn lip
        else { const q = (u - .5) / .5; r = .45 + .03 * q; yy = .11 * (1 - q * q) + .004; sc = .6 * (1 - .6 * q); sy = 1 + 1.4 * q; }   // down its face, into the wet
        V.set(nx * r + tx * off * (1 + (r - .33) * 2), yy, nz * r + tz * off * (1 + (r - .33) * 2)); S.set(sc, sy * sc + .001, sc); M4.compose(V, Q.identity(), S); drops.setMatrixAt(n++, M4);
      }
      drops.instanceMatrix.needsUpdate = true;
    });
    if (kind === "basement") { // the basement's people dropped a pipe into it and drew from it; cut off now, still clamped to the stone
      const iron = pm("#4e4f4b", { roughness: .7, metalness: .05 }), a = backA + .5, cx = Math.cos(a) * .27, cz = Math.sin(a) * .27;
      add(new THREE.CylinderGeometry(.022, .022, 1.25, 7), iron, cx, .5, cz);
      const el = add(new THREE.CylinderGeometry(.022, .022, .16, 7), iron, cx + Math.cos(a) * .08, 1.12, cz + Math.sin(a) * .08);
      el.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));   // bent over and cut off
      add(new THREE.BoxGeometry(.06, .035, .06), pm("#383734", { roughness: .8 }), cx, .62, cz);
    }
  } else if (kind === "castalia") {
    // Delphi's spring: a marble basin, a low stele behind it, water from a lion's mouth. The four stand round
    // the Oracle: each turns its back to the room and its basin to her, so the steles never hide her
    const op = world.oraclePos;
    if (op && (op[0] !== x || op[1] !== y)) g.rotation.y = Math.atan2(op[0] - x, op[1] - y);
    const marble = pm("#8a857b", { roughness: .55, flatShading: true, vertexColors: true }), lich = .35 + life * .5;   // old marble: gone grey, stained low down
    const BW = .84, BD = .5, BH = .24, T = .07, bz = .07;
    box(BW, BH, T, marble, 0, BH / 2, bz + BD / 2 - T / 2, 0, 0, 0, 1, lich);
    box(BW, BH, T, marble, 0, BH / 2, bz - BD / 2 + T / 2, 0, 0, 0, 2, lich);
    for (const sx of [-1, 1]) box(T, BH, BD - 2 * T, marble, sx * (BW / 2 - T / 2), BH / 2, bz, 0, 0, 0, 3 + sx, lich);
    box(BW + .04, .03, .05, marble, 0, BH + .015, bz + BD / 2 - .02, 0, 0, 0, 6, lich);                       // the lip's moulding (front)
    box(BW + .04, .04, .07, marble, 0, .02, bz + BD / 2 - .02, 0, 0, 0, 7, lich);                             // and its foot
    // the stele, a pediment on it, the lion
    const sz = -.38;
    box(.66, .5, .09, marble, 0, .25, sz, 0, 0, 0, 9, lich);
    box(.72, .05, .12, marble, 0, .525, sz + .01, 0, 0, 0, 10, lich);
    { const sh = new THREE.Shape(); sh.moveTo(-.37, 0); sh.lineTo(.37, 0); sh.lineTo(0, .12); sh.closePath();
      const pg = new THREE.ExtrudeGeometry(sh, { depth: .1, bevelEnabled: false }); pg.translate(0, 0, -.05);
      add(world.weather(pg, 0, .12, seed + 11, lich), marble, 0, .55, sz + .01); }
    const lion = new THREE.Group(); lion.position.set(0, .34, sz + .06); g.add(lion);
    const lm = (geo, px, py, pz) => world.addMesh(lion, world.weather(geo, -.1, .1, seed + 13, lich), marble, px, py, pz);
    lm(new THREE.IcosahedronGeometry(.11, 0), 0, 0, -.02).scale.set(1.1, 1, .45);                             // the mane
    lm(new THREE.SphereGeometry(.07, 7, 5), 0, -.005, .03).scale.set(1, 1, .8);                                // the face
    lm(new THREE.BoxGeometry(.06, .045, .06), 0, -.035, .075);                                                 // the muzzle
    for (const ex of [-.045, .045]) lm(new THREE.ConeGeometry(.022, .04, 4), ex, .06, .02);                  // ears
    const dark = pm("#121110", { roughness: 1 });
    for (const ex of [-.025, .025]) world.addMesh(lion, new THREE.BoxGeometry(.016, .01, .01), dark, ex, .02, .085);
    world.addMesh(lion, new THREE.BoxGeometry(.026, .014, .014), dark, 0, -.055, .105);                       // the mouth
    // the water: the basin's surface, and the stream from the mouth arcing down into it
    const ws = new THREE.PlaneGeometry(BW - 2 * T, BD - 2 * T, 14, 8); ws.rotateX(-Math.PI / 2);
    const wm = add(ws, water, 0, .2, bz); wm.castShadow = false;
    const ND = 9, drops = new THREE.InstancedMesh(new THREE.BoxGeometry(.018, .04, .018), dropMat, ND); drops.castShadow = false; drops.frustumCulled = false; g.add(drops);
    const mz = sz + .06 + .12, land = [0, -.04 - bz];
    tickers.push((tt) => {
      surf(ws, [[land[0], land[1], 1.2], ...waders(0, bz)], .008, tt);
      for (let d = 0; d < ND; d++) {
        const u = (d / ND + tt * 1.7) % 1, zz = mz + .19 * u, yy = .285 - .08 * u * u;
        V.set(0, yy, zz); S.set(.9, 1 + 1.4 * u, .9); M4.compose(V, Q.identity(), S); drops.setMatrixAt(d, M4);
      }
      drops.instanceMatrix.needsUpdate = true;
    });
  } else { // well
    const dressed = pm("#66625a", { roughness: .95, flatShading: true, vertexColors: true }), wz = -.12, sacked = world.townSacked;
    // the well-head: three courses of dressed stone, each laid half over the one below, a cap of flat slabs
    const N = 10, Rm = .285, chord = 2 * Rm * Math.sin(Math.PI / N) * 1.03;
    for (let c = 0; c < 3; c++) for (let k = 0; k < N; k++) {
      const a = (k + (c & 1) * .5) * Math.PI * 2 / N, h = .125;
      box(chord, h - .006, .09, dressed, Math.cos(a) * Rm, c * .13 + h / 2, wz + Math.sin(a) * Rm, -(a + Math.PI / 2), 0, 0, c * 20 + k, 0);
    }
    for (let k = 0; k < N; k++) { const a = (k + .25) * Math.PI * 2 / N; box(chord * 1.12, .045, .14, dressed, Math.cos(a) * (Rm + .015), .41, wz + Math.sin(a) * (Rm + .015), -(a + Math.PI / 2), 0, 0, 70 + k, .5); }   // worn by hands and buckets, a little green in the joints
    const ws = flatRing(.004, .24, 24, 6), wm = add(ws, water, 0, .2, wz); wm.castShadow = false;
    add(new THREE.CylinderGeometry(.24, .24, .19, 16, 1, true), pm("#0e0e0f", { roughness: 1, side: THREE.BackSide }), 0, .3, wz);   // the dark of the shaft
    const wood = pm("#4e3a26", { roughness: .9, flatShading: true });
    if (!sacked) {
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(.065, 1.08, .065), wood, sx * .39, .54, wz);
      add(new THREE.BoxGeometry(.86, .07, .07), wood, 0, 1.06, wz);
      const pul = add(new THREE.CylinderGeometry(.045, .045, .03, 10), pm("#3a3735", { roughness: .6, metalness: .4 }), 0, .99, wz); pul.rotation.x = Math.PI / 2;
      add(new THREE.CylinderGeometry(.006, .006, .38, 4), pm("#6d604a", { roughness: 1 }), 0, .76, wz);    // the rope
      const bucket = add(new THREE.CylinderGeometry(.07, .058, .1, 9), wood, 0, .52, wz);
      add(new THREE.CylinderGeometry(.072, .072, .015, 9, 1, true), pm("#2f2c2a", { metalness: .5, roughness: .5, side: THREE.DoubleSide }), 0, .54, wz);
      // now and then a drip off the bucket rings the water far below
      const st = { next: 1 + rnd() * 3, hit: -9 }, drop = add(new THREE.SphereGeometry(.012, 5, 4), dropMat, 0, .46, wz); drop.castShadow = false;
      tickers.push((tt) => {
        const age = tt - st.hit;
        if (age > st.next) { st.hit = tt; st.next = 2 + rnd() * 4; }
        const k = Math.min(1, (tt - st.hit) / .35); drop.position.y = .46 - .26 * k * k; drop.visible = k < 1;
        surf(ws, k >= 1 ? [[0, 0, Math.max(0, 1 - (age - .35) * .5)], ...waders(0, wz)] : waders(0, wz), .006, tt);
      });
    } else { // the orcs had the frame down: one post snapped, the other leaning, no bucket
      const a = add(new THREE.BoxGeometry(.065, .5, .065), wood, -.39, .25, wz); a.rotation.z = .08;
      const b = add(new THREE.BoxGeometry(.065, .9, .065), wood, .45, .42, wz + .05); b.rotation.z = -.35;
      tickers.push((tt) => surf(ws, waders(0, wz), .006, tt));
    }
  }
  p.tick = (t) => { const tt = t * (reduceMotion ? .35 : 1); for (const f of tickers) f(tt); };
  p.tick(0);
}
