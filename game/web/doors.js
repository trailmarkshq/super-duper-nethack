// Doors. NetHack has the one door, so the variety is in the making: each door is its own planks (how many, how
// wide, a little warp and an uneven top), held by two ledges and a brace on the room side, with strap hinges and
// a ring pull on the other. The hinges' knuckles sit at the jamb and swing with it.
//
// A broken door (farlook names it so, patch 0033; a plain doorway never had a door and shows nothing) leaves what
// a door kicked in leaves: the hinge pins in the jamb with bent stubs of strap, and a splintered board still
// hanging from the top one. All of it stays in the doorway's line, off the floor: anything lying on the floor
// reads as an item.
//
// The leaf is built in its own frame: hinge at x = 0, the leaf along +x (.92 wide), its faces along z, the room on
// the side `side` (the ledges' side); world3d hangs it on the pivot, off the jamb, and swings it.

import * as THREE from "./three.js";
const WIDTH = .89, T = .075;   // (the hinge .07 off one jamb, .04 short of the other)

export function buildDoor(world, leaf, pm, H, side, broken, rnd) {
  const C = world.C, glow = { emissive: C("#b47a2e"), emissiveIntensity: .04 };
  const woods = ["#5b3b22", "#50331e", "#62432a"].map((c) => pm(c, glow)), iron = pm("#262321", { metalness: .6, roughness: .5 });
  const add = (geo, mat, px, py, pz, rz = 0, rx = 0, ry = 0, to = leaf) => { const m = world.addMesh(to, geo, mat, px, py, pz); m.rotation.set(rx, ry, rz); return m; };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const l0 = H * .2, l1 = H * .8, sz = -side * (T / 2 + .007);   // ledge heights; the strap face (away from the room)
  const knuckle = (hy) => add(new THREE.CylinderGeometry(.022, .022, .08, 8), iron, -.005, hy, 0);

  if (broken) {
    const dead = pm("#3a2616");   // split, old wood: darker, no warmth left in it
    for (const hy of [l0, l1]) { knuckle(hy); add(box(.11, .038, .012), iron, .045, hy - .012, sz, -.35 - rnd() * .35); }
    // the board left on the top hinge, hanging a little askew, its lower end split
    const piece = new THREE.Group(); leaf.add(piece); piece.position.set(.012, l1 + .02, 0); piece.rotation.z = .06 + rnd() * .1;
    const bw = .1 + rnd() * .05, bh = H * (.42 + rnd() * .18);
    add(box(bw, bh, T), dead, bw / 2, -bh / 2, 0, 0, 0, 0, piece);
    add(box(bw * .45, .05 + rnd() * .05, T * .9), dead, bw * .25, -bh - .03, 0, .1, 0, 0, piece);
    add(box(bw * .3, .03 + rnd() * .04, T * .8), dead, bw * .72, -bh - .015, 0, -.15, 0, 0, piece);
    add(box(.1, .038, .012), iron, .04, -.03, sz, 0, 0, 0, piece);   // its strap, still on it
    return;
  }

  // planks, each its own width and shade, the top edge uneven, a hair out of line
  const n = 4 + Math.floor(rnd() * 3), ws = Array.from({ length: n }, () => .8 + rnd() * .4), sum = ws.reduce((a, b) => a + b, 0);
  let cx = 0;
  for (let q = 0; q < n; q++) {
    const pw = ws[q] / sum * WIDTH, h = H * (1 - rnd() * .035);
    add(box(pw - .01, h, T + rnd() * .012), woods[Math.floor(rnd() * 3)], cx + pw / 2, h / 2, (rnd() - .5) * .01, (rnd() - .5) * .012);
    cx += pw;
  }
  // ledges and a brace on the room side, the brace rising from the hinge side
  const lz = side * (T / 2 + .014), lh = Math.min(.07, H * .12);
  add(box(WIDTH - .08, lh, .028), woods[0], WIDTH / 2, l0, lz);
  add(box(WIDTH - .08, lh, .028), woods[0], WIDTH / 2, l1, lz);
  const bx = WIDTH - .2, by = l1 - l0 - lh;
  add(box(Math.hypot(bx, by), lh * .85, .026), woods[2], WIDTH / 2, (l0 + l1) / 2, lz, Math.atan2(by, bx));
  // strap hinges on the other face, each a little longer or shorter, with a rounded end
  for (const hy of [l0, l1]) {
    const L = .56 + rnd() * .14;
    add(box(L, .042, .012), iron, L / 2 - .01, hy, sz);
    add(new THREE.CylinderGeometry(.03, .03, .012, 10), iron, L - .01, hy, sz, 0, Math.PI / 2);
    knuckle(hy);
  }
  // a ring pull on both faces, by the latch
  for (const sd of [-1, 1]) {
    add(box(.05, .07, .008), iron, WIDTH - .12, H * .5, sd * (T / 2 + .006));
    add(new THREE.TorusGeometry(.034, .008, 4, 12), iron, WIDTH - .12, H * .5 - .04, sd * (T / 2 + .014));
  }
}
