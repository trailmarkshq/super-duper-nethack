// Stairs. Not hewn, but knocked together: an old wooden stair, the kind that goes down to a cellar, and that
// someone once boarded over and someone else pried open again.
//
// Down: a hatch in the floor, its timber frame proud of the flags, open plank treads on two stringers going
// down into the dark (the gaps between them show the dark under), a tread or two askew, the last one split.
// Two boards are still nailed over the edge of the hatch, along its sides, out of the way down the middle;
// the one torn loose from the bottom end hangs from its top nail into the hole.
// Up: the same build, an open flight on posts with a cross brace under it, so you see through it; a board
// that was nailed across its side hangs from one nail, and a broken stub of another is left on the far side.
//
// Built in the stair's own frame (world3d turns it a quarter so the usual south-facing camera sees it side
// on): x across (+x is the camera's side), z along the flight, y up. The treads' tops are where world3d's
// STAIR table puts a figure's feet: down, tread q at z = .40 - .135q, top -.04 - .15q; up, tread q at
// z = .36 - .18q, top .16(q + 1). Anything that hangs or juts keeps out of the middle, where the figure walks.

import * as THREE from "./three.js";

export function buildStairs(world, sg, pm, sub, rnd, beside = null) {
  const C = world.C, glow = { emissive: C("#a8743a"), emissiveIntensity: .012, flatShading: true, roughness: .95 };
  // old wood goes grey: a little brown left in it, the treads paler where they're walked
  const woods = ["#433a32", "#3a332c", "#4a4036"].map((c) => pm(c, glow)), dark = pm("#2b2520", glow), iron = pm("#2a2725", { metalness: .5, roughness: .6 });
  const tread = pm("#4f463c", glow);
  const j = () => rnd() - .5;
  const add = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0, to = sg) => { const m = world.addMesh(to, new THREE.BoxGeometry(w, h, d), mat, x, y, z); m.rotation.set(rx, ry, rz); return m; };
  const nail = (x, y, z, to) => add(.016, .012, .016, iron, x, y, z, 0, 0, 0, to);
  const wood = () => woods[Math.floor(rnd() * 3)];
  /* a plank with a splintered end: the main length and two ragged teeth past it */
  const splinter = (to, w, h, L, mat) => {
    add(w * .5, h * .9, .05 + rnd() * .05, mat, -w * .22, 0, -L / 2 - .03, 0, 0, 0, to);
    add(w * .35, h * .8, .02 + rnd() * .04, mat, w * .28, 0, -L / 2 - .015, 0, .15, 0, to);
  };
  /* a beam from (z0, y0) to (z1, y1) at x */
  const beam = (x, z0, y0, z1, y1, w, h, mat) => add(w, h, Math.hypot(z1 - z0, y1 - y0) + .02, mat, x, (y0 + y1) / 2, (z0 + z1) / 2, -Math.atan2(y1 - y0, z1 - z0), j() * .02, 0);
  const stringer = (x, z0, y0, z1, y1, mat) => beam(x, z0, y0, z1, y1, .05, .11, mat);

  if (sub === "down") {
    const D = 1.6;
    // the well: dark, rough, gone to black a little way down
    const wl = pm("#36322d", { flatShading: true, roughness: 1 });
    add(.07, D, 1, wl, -.465, -D / 2, 0); add(.07, D, 1, wl, .465, -D / 2, 0); add(.86, D, .07, wl, 0, -D / 2, -.47);
    add(.86, D, .07, wl, 0, -D / 2 - .1, .47);
    // the hatch's frame: four timbers round the hole, a little proud of the floor, the ends lapped
    const fz = .46, fw = .085, frame = [pm("#342c25", glow), pm("#2e2721", glow)];   // darker than the boards: older, and trodden
    for (const s of [-1, 1]) {
      add(fw, .14, 1.0 + j() * .01, frame[(s + 1) / 2], s * fz, -.045, 0, 0, j() * .012, j() * .03);
      add(.84, .13, fw, frame[(1 - s) / 2], 0, -.05 + j() * .006, s * fz, j() * .03, j() * .012, 0);
    }
    // two stringers down into the dark, and the treads across them, open between
    const line = (z) => -.04 - .15 * (.40 - z) / .135;   // the treads' tops
    for (const s of [-1, 1]) stringer(s * .34, .44, line(.44) - .085, -.44, line(-.44) - .085, dark);
    for (let q = 0; q < 7; q++) {
      const z = .40 - q * .135, top = -.04 - q * .15, w = .74 + j() * .03;
      if (q === 6) {
        // the last one split: half still on its stringer, the other half gone down with one end
        add(w * .5, .042, .12, tread, -w * .25, top - .021, z, 0, j() * .05, j() * .03);
        add(w * .46, .04, .11, wood(), w * .26, top - .1, z - .02, .2, .3, -.35);
        continue;
      }
      // narrow, open between, a little out of true; the fourth has worked loose and dropped at one end
      const loose = q === 4;
      add(w, .042, .115 + j() * .015, q < 3 ? tread : wood(), j() * .01, top - .021 - (loose ? .012 : 0), z + j() * .01, j() * .03, j() * .07, loose ? .045 : j() * .025);
    }
    // the boards that were nailed across it. One is left, over the far end, where it's dark anyway
    const bt = .025, across = (x0, x1, z, mat, to = sg) => { const m = add(x1 - x0, bt, .11, mat, (x0 + x1) / 2, .04, z, 0, j() * .06, j() * .03, to); return m; };
    across(-.51, .51, -.43, wood());
    for (const e of [-1, 1]) for (const n of [-1, 1]) nail(e * .46, .04 + bt / 2 + .004, -.43 + n * .03);
    // on the near side, a stub of one broken off short, its end split
    const stub = new THREE.Group(); sg.add(stub); const sL = .34 + rnd() * .06;
    stub.position.set(.51 - sL / 2, .04, .2 + j() * .05); stub.rotation.set(0, Math.PI / 2 + j() * .08, j() * .03);
    const sm = woods[2]; add(.11, bt, sL, sm, 0, 0, 0, 0, 0, 0, stub); splinter(stub, .11, bt, sL, sm);
    for (const n of [-1, 1]) nail(n * .03, bt / 2 + .004, sL / 2 - .05, stub);
    // and one torn off at the near end, hanging by its far nail down the far side of the hole, flat to the wall
    const hang = new THREE.Group(); sg.add(hang); hang.position.set(-.405, .03, j() * .1); hang.rotation.set(.45 + rnd() * .2, 0, 0);
    const hL = .78, hm = wood();
    add(.02, hL, .11, hm, 0, -hL / 2 + .03, 0, 0, 0, 0, hang);
    add(.018, .05 + rnd() * .04, .05, hm, 0, -hL + .01, -.03, 0, 0, 0, hang); add(.018, .03 + rnd() * .03, .035, hm, 0, -hL + .02, .035, .2, 0, 0, hang);
    nail(-.012, 0, 0, hang);
    // the rest, pried off and dropped beside the hatch, on whichever side there's floor (the far side if
    // it can: there they hide nothing): one flat, one across it with an end up on the frame
    if (beside !== null) {
      const pile = new THREE.Group(); sg.add(pile); pile.rotation.y = beside * Math.PI / 2;
      add(.12, bt, .86 + j() * .06, wood(), -.64 + j() * .03, bt / 2 + .002, j() * .08, 0, .12 + j() * .1, 0, pile);
      const up = new THREE.Group(); pile.add(up); up.position.set(-.56, .015, .12 + j() * .1); up.rotation.set(0, .45 + j() * .15, 0);
      const pL = .7 + j() * .08, m = wood(); add(.12, bt, pL, m, 0, .02, 0, 0, 0, .14, up); splinter(up, .12, bt, pL, m);
      nail(.03, .045, pL / 2 - .05, up); nail(-.025, .03, pL / 2 - .06, up);
    }
    // bent nails left in the frame where the rest were pulled
    for (const [x, z] of [[-.46, .3], [.46, -.05], [-.46, -.2], [.46, .4]]) add(.012, .03, .012, iron, x, .04, z + j() * .04, j() * .8, 0, j() * .8);
    return;
  }

  // up: five treads on two stringers and two posts under the top, open beneath, a rail up the far side
  const line = (z) => .16 + .16 * (.36 - z) / .18;
  for (const s of [-1, 1]) {
    stringer(s * .36, .5, -.02, -.46, line(-.46) - .07, dark);
    add(.055, line(-.42) - .06, .055, wood(), s * .36, (line(-.42) - .06) / 2, -.42, 0, j() * .1, j() * .025);   // a post under the top end
  }
  add(.68, .05, .03, wood(), 0, .26, -.445, 0, 0, .55 + j() * .1);   // a cross brace between them
  for (let q = 0; q < 5; q++) {
    const z = .36 - q * .18, top = .16 * (q + 1), w = .8 + j() * .04, loose = q === 3;
    add(w, .042, .13 + j() * .015, q < 2 ? tread : wood(), j() * .02, top - .021 - (loose ? .01 : 0), z + j() * .01, j() * .03, j() * .07, loose ? -.04 : j() * .025);
  }
  // the rail: a post at the foot and one halfway, leaning a little, the rail between them and no further
  const RH = .36, rx = -.42, z0 = .44, z1 = -.14;
  add(.05, line(z0) + RH, .05, wood(), rx, (line(z0) + RH) / 2, z0, j() * .04, 0, .03);
  const mp = line(z1) + RH; add(.045, mp - line(z1) + .1, .045, wood(), rx, line(z1) - .1 + (mp - line(z1) + .1) / 2, z1, .06, 0, j() * .05);
  beam(rx, z0 + .02, line(z0) + RH - .02, z1 - .03, mp - .01, .04, .045, wood());
  // the board that was nailed across its side, hanging from its one nail
  const hang = new THREE.Group(); sg.add(hang); hang.position.set(.405, line(-.12) - .1, -.12); hang.rotation.set(-.35 - rnd() * .15, 0, 0);
  const hL = .5, hm = wood();
  add(.022, hL, .12, hm, 0, -hL / 2 + .04, 0, 0, 0, 0, hang);
  add(.02, .06 + rnd() * .04, .05, hm, 0, -hL + .02, -.03, 0, 0, 0, hang); add(.02, .03 + rnd() * .03, .035, hm, 0, -hL + .03, .035, .2, 0, 0, hang);   // its torn end
  nail(.015, 0, 0, hang);
}
