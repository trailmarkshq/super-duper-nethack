// Humanoids as creatures of the dark: one hewn, faceted mass for the body, short thick legs, heavy bent
// arms, and an oversized head that carries what the species is (a gnome's cap, a dwarf's beard, an orc's
// tusks, a mind flayer's tentacles), tinted toward its NetHack colour so the colour still reads. The body
// stays mostly in shadow; what catches the lamp is the head. Nothing is a clean primitive: every piece is
// lofted through uneven rings, so it looks carved rather than assembled. The hero is never built this way
// (gear.js): the @ is the only peg doll.
//
// Form "dread" (the default since 2026-12-01; "dark" is the earlier one, kept switchable in lineup.html):
// the same creatures on a foundation that's cute and wrong at once. Cute: a big round head sat straight on
// the body with no neck, a soft pear of a body carrying its weight low, big eyes set wide. Wrong: the legs
// are too long and too thin for that body, knock-kneed on little pointed feet; the arms hang too long and end
// in long hands; the eyes sit deep in dark sockets with a lid that says what it means (a glare, a sleepy
// half-lid, a wide stare with a pinprick pupil); the head is cocked a little, and cocks further while it
// watches you. Hulks and made things (golems) keep more of their bulk: the pear is a small creature's shape.
//
// Same options as bodies.js humanoid() (h, bulk, hunch, head, hat, beard, tusks, ears, horns, robe,
// float, wings, tail...) and the same named parts (torso, arms, legs, head), so idle and attack motions
// work unchanged.

const PI = Math.PI;
const bare = (g) => { g.deleteAttribute("uv"); return g; };   // the same vertex layout as the lofted pieces, so they merge with them (merge.js)
const bk0 = (o) => (o.belly === true ? 1 : o.belly || 0);

import * as THREE from "./three.js";
import { seeded, loft, lump, tube, knob } from "./forms.js";
import { shopLook, dressBody, dressHead } from "./shopkeep.js";

/* How a body holds itself: shoulder, elbow and wrist angles for the [right, left] arm (x: negative raises
   it forward, the elbow folds forward the same way, a wrist droops positive), the arms' spread, and how
   far the knees give. A limb at rest is never straight unless the thing is a made thing (golems).
     hulk:   long arms hung ahead of the body, elbows out, knees soft under the weight (trolls, apes, giants)
     reach:  a zombie's: both arms up after you, the hands hanging off the wrists
     mummy:  one arm raised and clawing, the other hanging dead, one leg dragged (gait "drag")
     crouch: a gargoyle's: squatting on its heels, forearms out in front, claws ready
     claw:   a ghoul's, a gremlin's: hunched, forearms up, hands dangling like a mantis
     stiff:  a golem's: built, not grown; it barely bends */
export const POSES = {
  rest: { sh: [0, 0], el: [-.24, -.2], wr: [0, 0], out: null, kb: .14 },
  hulk: { sh: [-.34, -.28], el: [-.55, -.45], wr: [.2, .12], out: .3, kb: .32 },
  reach: { sh: [-1.08, -.82], el: [-.25, -.5], wr: [.9, .7], out: .1, kb: .22 },
  mummy: { sh: [.08, -.82], el: [-.1, -.42], wr: [.25, .65], out: .07, kb: .12, drag: 0 },
  crouch: { sh: [-.6, -.55], el: [-1.15, -1.05], wr: [.4, .35], out: .36, kb: .8 },
  claw: { sh: [-.55, -.48], el: [-.95, -.85], wr: [.55, .5], out: .2, kb: .38 },
  stiff: { sh: [0, 0], el: [-.04, -.04], wr: [0, 0], out: null, kb: .02 },
  belly: { sh: [-.35, -.35], el: [-1.25, -1.25], wr: [.2, .2], out: .6, in: .9, kb: .1 },   // elbows out round the belly, forearms folded in on it   // a shopkeeper's: the hands folded on the belly
};

/* help: { wings } from bodies.js */
export function dweller(k, o, help) {
  const { mat, grp, inner, parts } = k;
  const look = o.shop ? shopLook(o.seed ?? 0, !!o.fem) : null;   // a shopkeeper's clothes (shopkeep.js): lederhosen, or a dirndl
  if (look) o = Object.assign({}, o, { cloth: look.shirt, sleeve: true, rolled: true, pose: "belly" },
    look.fem ? { shin: "#dcd7c8", shoe: "#26201a", belly: 1.9, bulk: (o.bulk || 1) * .97 } : { thigh: look.leather, shin: look.sock, shoe: "#2e241c" });
  const rnd = seeded(JSON.stringify(o));
  const dread = help.form !== "dark";
  /* the small folk (gnomes, dwarves, hobbits) keep the stout garden-gnome body they had: short sturdy legs under
     the mass. They get the eyes and the cocked head, nothing else (o.stout) */
  const form = dread && !o.stout;
  const heavy = o.pose === "hulk" || o.pose === "stiff" || !!o.blocky || bk0(o) > 1;   // keeps its bulk: no pear, legs less spindly
  const robed = !!(o.robe || o.float);
  const waist = !!o.waist;   // only from the waist up: a centaur's (bodies.js centaur), the floor is the horse's back
  const spindly = form && !heavy && !robed && !o.snakeTail && !waist;   // up on long legs, so a little smaller overall to stand as tall as before
  const H = (o.h || .8) * (spindly ? .88 : 1), bw = o.bulk || 1, hunch = o.hunch || 0, blocky = !!o.blocky;
  const sides = blocky ? 4 : 7, jit = blocky ? .04 : look ? .035 : .09;   // tailoring is smoother than hide
  const mesh = (geo, m, parent) => { const me = new THREE.Mesh(geo, m); me.castShadow = !m.userData.clear; me.receiveShadow = true; (parent || inner).add(me); return me; };
  const L = (parent, pts, m, sd) => mesh(lump(pts, sd || (blocky ? 4 : 5), rnd, jit), m, parent);

  // ---- colour: the body sinks into the dark; the head's features carry the NetHack colour
  const darkOf = (c, amt) => k.tone(c, amt).multiplyScalar(.6);
  const sig = (c, kk) => k.C(c).lerp(k.C(k.ec), kk ?? .45);
  const flesh = o.ghost ? k.clear("#9a9a96", .3, { roughness: 1 }) : o.glass ? k.clear(k.tone(o.skin, .2), .45, o.skinOpt) : mat(darkOf(o.skin || "#3d362d"), Object.assign({ roughness: .92 }, o.skinOpt || {}));
  const cloth = o.ghost ? flesh : o.cloth ? mat(darkOf(o.cloth, .12), { roughness: .95, sheen: 1 }) : flesh;
  const face = o.ghost || o.glass ? flesh : mat(k.tone(o.skin || "#3d362d").multiplyScalar(.85), Object.assign({ roughness: .8 }, o.skinOpt || {}));
  const feat = (c, kk, mo) => mat(sig(c, kk), Object.assign({ roughness: .55 }, mo || {}));
  const bone = mat(sig("#9a917c", .15), { roughness: .5 });
  let dk = null;   // the dark of sockets, pupils and mouths: one material, so they draw as one

  // ---- proportions: a short, heavy body under a big head
  const pose = POSES[o.pose || (o.armsFwd ? "reach" : "rest")] || POSES.rest;
  const legH = robed || waist ? 0 : form ? H * Math.min(.62, (heavy ? .28 : .55) * Math.sqrt((o.legs || .42) / .42)) : H * Math.min(.24, (o.legs || .42) * .42);
  const top = waist ? H * .42 : spindly ? legH + H * .25 : H * .64, w = .12 * bw * (o.chest || 1) * (form && !heavy ? 1.06 : 1), d = .095 * bw * (form && !heavy ? 1.08 : 1), fwd = hunch * .13 * H;
  const pear = form && !heavy && !waist;
  const kb = robed || o.snakeTail || waist ? 0 : pose.kb, hipY = legH * Math.cos(kb);   // bent knees bring the hips down
  const torso = parts.torso = grp(inner, 0, hipY, 0); torso.rotation.x = hunch * .2;
  const y0 = -hipY;   // the floor, in the torso's space
  const rings = [];
  const rel = (f) => (top - legH) * f;
  if (o.float) {   // no feet and no hem: it thins to ragged wisps above its shadow
    rings.push({ y: y0 + H * .05, rx: w * .18, rz: d * .18, jy: .05 }, { y: y0 + H * .2, rx: w * .62, rz: d * .62, jy: .05 });
  } else if (robed) {
    rings.push({ y: y0 + .004, rx: w * 1.02, rz: d * 1.08, jy: .03 }, { y: y0 + H * .18, rx: w * .92, rz: d * .95 });
  } else if (pear) rings.push({ y: -.035, rx: w * .3, rz: d * .32 }, { y: rel(.1), z: .005, rx: w * .86, rz: d * .9 });   // an egg's underside: the legs come out from under it, in view
  else rings.push({ y: -.02, rx: w * .82, rz: d * .85 });
  const bk = o.belly === true ? 1 : o.belly || 0;   // 1 a paunch; 2 and more, a barrel
  if (bk > 1) rings.push({ y: rel(.14), z: .008 * bk, rx: w * (1 + .07 * bk), rz: d * (1 + .14 * bk) });
  if (pear && !robed && !o.float) {   // a pear: the weight low and round, the shoulders falling away into the head
    rings.push({ y: rel(.3), z: .01 + .015 * bk, rx: w * (1.1 + .12 * bk), rz: d * (1.1 + .25 * bk) });
    rings.push({ y: rel(.62), z: fwd * .4, rx: w * 1.0, rz: d * 1.0 });
    rings.push({ y: rel(.86), z: fwd * .7, rx: w * .8, rz: d * .84 });
    rings.push({ y: rel(1), z: fwd * .9, rx: w * .52, rz: d * .58 });
    rings.push({ y: rel(1) + H * .03, z: fwd, rx: w * .26, rz: d * .3 });
  } else {
  rings.push({ y: rel(.4), z: .015 * bk, rx: w * (bk ? 1 + .18 * bk : .97), rz: d * (bk ? 1 + .3 * bk : .95) });
  if (bk > 1) rings.push({ y: rel(.62), z: .01 * bk, rx: w * (1 + .1 * bk), rz: d * (1 + .2 * bk) });
  rings.push({ y: rel(.82), z: fwd * .6 + (bk > 1 ? .004 * bk : 0), rx: w * (bk > 1 ? 1.2 : 1.12), rz: d * (bk > 1 ? 1.15 : 1.02) });
  rings.push({ y: rel(1), z: fwd * .9, rx: w * .8, rz: d * .82 });
  rings.push({ y: rel(1) + H * .035, z: fwd, rx: w * .34, rz: d * .36 });
  }
  mesh(loft(rings, sides, rnd, jit), robed ? cloth : o.cloth ? cloth : flesh, torso);
  if (o.tunic && !robed) {   // a hem that flares over the thighs: a knight's surcoat, a hakama, a hide wrap, a dress
    const tm = o.tunicCol ? mat(darkOf(o.tunicCol, .1), { roughness: .95, sheen: 1, side: THREE.DoubleSide }) : cloth, long = o.tunic === "long";
    mesh(loft([{ y: y0 + legH * (long ? .12 : .5), z: fwd * .1, rx: w * (long ? 1.4 : 1.28), rz: d * (long ? 1.45 : 1.32), jy: o.ragged ? .03 : .008 },
      { y: rel(.12), z: fwd * .25, rx: w * 1.06, rz: d * 1.06 }, { y: rel(.32), z: fwd * .4, rx: w * 1.0, rz: d * 1.0 }], sides + 1, rnd, o.ragged ? .14 : .05, [0, PI * 2]), tm, torso);
  }
  if (o.spines) {   // a ridge of spines down the back (barbed, ice and bone devils), and spurs at the shoulders
    const sm = o.spines === "bone" ? bone : feat(o.spines === "ice" ? "#7a8288" : "#2c2721", .3, { roughness: o.spines === "ice" ? .2 : .45 });
    for (let q = 0; q < 6; q++) { const y = rel(.18 + q * .14), z = -d * (.9 + .1 * Math.sin(q)) + fwd * q / 6, l = .035 + .02 * Math.sin(q * 1.3 + 1); L(torso, [[0, y, z + .01, .016], [0, y + l * .5, z - l, 0]], sm, 4); }
    for (const sd of [-1, 1]) L(torso, [[sd * w * .85, rel(.92), fwd * .6, .018], [sd * w * 1.25, rel(.92) + .05, fwd * .4 - .02, 0]], sm, 4);
    parts.spineMat = sm;
  }
  const cx = look && { k, o, look, rnd, torso, rel, w, d, fwd, rings, mesh, L, parts, y0, legH };
  if (look) dressBody(cx);
  if (o.wrap) for (let q = 0; q < 4; q++) { const y = rel(.15 + q * .2); mesh(loft([{ y: y - .012, z: fwd * .5 * q / 3, rx: w * 1.06, rz: d * 1.06 }, { y: y + .012, z: fwd * .5 * q / 3, rx: w * 1.07, rz: d * 1.07 }], sides, rnd, .05), mat("#6e6654", { roughness: 1 }), torso); }
  if (o.cloak) { const cp = parts.cloak = grp(torso, 0, rel(1), fwd * .9); const cm = mesh(loft([{ y: y0 + .03, z: -.01, rx: w * 1.3, rz: d * 1.35, jy: .03 }, { y: rel(.7), z: fwd * .5, rx: w * 1.2, rz: d * 1.15 }, { y: rel(1) + .01, z: fwd * .9, rx: w * 1.0, rz: d * .95 }], 8, rnd, .06, [PI * .28, PI * 1.72]),
    mat(darkOf(o.cloak, .06), { side: THREE.DoubleSide, roughness: .95, sheen: 1 }), cp); cm.position.set(0, -rel(1), -fwd * .9); }

  // ---- the head: big, sunk into the shoulders, pushed forward by the hunch
  const hr = H * (form ? (heavy ? .155 : .172) : .15) * (o.headK || 1), shape = o.head || "round";
  const heads = o.twoHeads ? [-1, 1] : [0];
  /* dread: the head cocked a little to one side (which side, and how far, is the species'), and further while
     it watches you (idle, bodies.js) */
  const tilt = dread && o.pose !== "stiff" ? (rnd() < .5 ? -1 : 1) * (.07 + .07 * rnd()) : 0;
  parts.tilt = tilt * 1.6;
  parts.heads = heads.map((sd) => {
    const hd = grp(torso, sd * hr * 1.1, rel(1) + hr * (form ? .5 : .62), fwd + hr * .12 + (o.headFwd || 0));
    hd.rotation.z = sd * -.12 + (sd ? 0 : tilt); hd.userData.rz0 = hd.rotation.z;
    buildHead(hd, hr, shape);
    return hd;
  });
  parts.head = parts.heads[0];

  function buildHead(hd, r, shape) {
    const skull = shape === "skull", sq = shape === "flat" ? .78 : shape === "tentacles" ? 1.3 : 1, wk = shape === "flat" ? 1.2 : shape === "bull" ? 1.15 : 1;
    const hm = skull ? bone : face;
    const prof = [[-1, .5], [-.6, .88], [-.1, 1], [.35, .94], [.75, .66], [1, .18]];
    mesh(loft(prof.map(([f, p]) => ({ y: f * r * sq + (shape === "tentacles" ? r * .25 : 0), z: shape === "tentacles" && f > 0 ? -f * r * .25 : 0, rx: r * p * wk, rz: r * p * .95 })), 6, rnd, .1), hm, hd);
    let eyeX = r * .38, eyeY = r * .08, eyeZ = r * .93;
    if (shape === "snout" || shape === "bull") { L(hd, [[0, -r * .2, r * .55, r * (shape === "bull" ? .55 : .42)], [0, -r * .32, r * 1.2, r * (shape === "bull" ? .45 : .26)], [0, -r * .4, r * (shape === "bull" ? 1.35 : 1.55), r * (shape === "bull" ? .3 : .1)]], hm); }
    if (shape === "beak") L(hd, [[0, -r * .1, r * .6, r * .3], [0, -r * .3, r * 1.3, r * .14], [0, -r * .65, r * 1.6, 0]], feat("#5d5040", .35), 4);
    if (skull) {
      const pit = mat("#0c0a09", { roughness: 1 });
      for (const sd of [-1, 1]) {   // sockets: dark hollows set into the face, the eyes burning at the back of them
        mesh(loft([{ y: -r * .2, z: r * .66, x: sd * r * .38, rx: r * .2, rz: r * .14 }, { y: r * .02, z: r * .72, x: sd * r * .38, rx: r * .26, rz: r * .16 }, { y: r * .26, z: r * .62, x: sd * r * .36, rx: r * .16, rz: r * .12 }], 6, rnd, .1), pit, hd);
        L(hd, [[sd * r * .2, -r * .3, r * .78, r * .12], [sd * r * .62, -r * .32, r * .62, r * .14], [sd * r * .85, -r * .2, r * .2, 0]], bone, 4);   // cheekbones
      }
      mesh(loft([{ y: -r * .42, z: r * .86, rx: r * .07, rz: r * .04 }, { y: -r * .24, z: r * .9, rx: r * .05, rz: r * .04 }], 4, rnd, .05), pit, hd);   // the nose, gone
      L(hd, [[-r * .5, -r * .55, r * .2, r * .2], [-r * .3, -r * .9, r * .55, r * .22], [r * .3, -r * .9, r * .55, r * .22], [r * .5, -r * .55, r * .2, r * .2]], bone, 5);   // the jaw
      for (let q = -2; q <= 2; q++) mesh(loft([{ y: -r * .78, z: r * .74 + Math.abs(q) * -.0, x: q * r * .11, rx: r * .04, rz: r * .03 }, { y: -r * .62, x: q * r * .11, z: r * .76, rx: r * .035, rz: r * .025 }], 4, rnd, .1), bone, hd);   // teeth
      eyeY = r * .02; eyeZ = r * .7; eyeX = r * .38;
    }
    if (shape === "tentacles") for (let q = 0; q < 4; q++) {
      const x = (q - 1.5) * r * .3, cv = (q % 2 ? 1 : -1) * r * .15;
      L(hd, [[x, -r * .35, r * .7, r * .15], [x * 1.2, -r * 1.1, r * .95, r * .12], [x * 1.4 + cv, -r * 1.75, r * .8, r * .08], [x * 1.5 + cv * 2, -r * 2.2, r * .55, 0]], feat(o.skin || "#4a3e4c", .5));
    }
    if (shape === "mandibles") for (const sd of [-1, 1]) L(hd, [[sd * r * .4, -r * .45, r * .7, r * .16], [sd * r * .55, -r * .8, r * 1.15, r * .12], [sd * r * .2, -r * .95, r * 1.45, 0]], feat("#2a241d", .3, { roughness: .4 }));
    // the features that say what it is
    if (o.ears === "pointy" || o.ears === "big") { const big = o.ears === "big"; for (const sd of [-1, 1]) L(hd, [[sd * r * .8, r * .1, -r * .05, r * (big ? .32 : .2)], [sd * r * (big ? 1.5 : 1.3), r * (big ? .45 : .35), -r * .15, r * (big ? .2 : .1)], [sd * r * (big ? 2.1 : 1.65), r * (big ? .7 : .55), -r * .25, 0]], hm, 4); }
    else if (o.ears === "round") for (const sd of [-1, 1]) L(hd, [[sd * r * .7, r * .55, -r * .05, r * .26], [sd * r * .85, r * .8, -r * .05, r * .2], [sd * r * .88, r * .95, -r * .05, 0]], hm, 5);
    if (o.beard) L(hd, [[0, -r * .35, r * .55, r * .62], [0, -r * .95, r * .7, r * .55], [r * .05, -r * 1.55, r * .55, r * .3], [r * .1, -r * 1.95, r * .35, 0]], feat(o.beard === true ? "#3a3026" : o.beard, o.beardTint ?? .4, { roughness: .9 }), 6);
    if (o.tusks) for (const sd of [-1, 1]) L(hd, [[sd * r * .3, -r * .5, r * .78, r * .1], [sd * r * .4, -r * .2, r * 1.0, r * .07], [sd * r * .45, r * .05, r * 1.02, 0]], bone, 4);
    if (o.horns) { const big = o.horns === "big", hm2 = feat("#2c2721", .35, { roughness: .45 }); for (const sd of [-1, 1]) L(hd, big ? [[sd * r * .6, r * .6, 0, r * .24], [sd * r * 1.25, r * .95, -r * .1, r * .15], [sd * r * 1.55, r * 1.55, -r * .3, 0]] : [[sd * r * .42, r * .7, 0, r * .15], [sd * r * .55, r * 1.1, -r * .15, r * .08], [sd * r * .62, r * 1.35, -r * .35, 0]], hm2); }
    const hairM = o.hair ? feat(o.hair === true ? "#2e2620" : o.hair, o.hairTint ?? .35, Object.assign({ roughness: .9 }, o.hairOpt || {})) : null;
    if (o.hair) L(hd, [[0, r * .55, -r * .1, r * .98], [0, -r * .1, -r * .6, r * .82], [r * .05, -r * .9, -r * .75, r * .5], [0, -r * 1.6, -r * .7, 0]], hairM, 7);
    if (o.hair && o.hairLong) for (const sd of [-1, 0, 1]) L(hd, [[sd * r * .55, -r * .2, -r * (sd ? .35 : .7), r * .42], [sd * r * .75, -r * 1.4, -r * (sd ? .45 : .85), r * .34], [sd * r * .7, -r * 2.6, -r * (sd ? .5 : .8), r * .2], [sd * r * .6, -r * 3.3, -r * .7, 0]], hairM, 6);   // down over the shoulders and back
    if (o.hair && o.hat === "topknot") { const tk = mesh(knob(r * .32, rnd, 6), hairM, hd); tk.position.set(0, r * 1.05, -r * .3); }
    if (o.snakehair) for (let q = 0; q < 7; q++) { const a = q / 7 * PI * 2, cx = Math.sin(a), cz = Math.cos(a) * .8 - .15; L(hd, [[cx * r * .6, r * .6, cz * r, r * .12], [cx * r * 1.05, r * 1.0, cz * r * 1.3, r * .08], [cx * r * 1.35, r * 1.15, cz * r * 1.6, 0]], feat("#3a4a2a", .5), 4); }
    const hc = o.hatCol || null;
    switch (o.hat) {
      case "cone": L(hd, [[0, r * .5, -r * .05, r * 1.0], [r * .05, r * 1.25, -r * .2, r * .62], [r * .2, r * 1.95, -r * .5, r * .28], [r * .45, r * 2.45, -r * .85, 0]], feat(hc || "#4a3424", o.hatTint ?? .55), 7); break;
      case "wizard": { const m = feat(hc || "#2a2433", .55); mesh(loft([{ y: r * .55, rx: r * 1.65, rz: r * 1.6 }, { y: r * .66, rx: r * 1.6, rz: r * 1.55 }], 9, rnd, .08), m, hd); L(hd, [[0, r * .6, -r * .05, r * .85], [0, r * 1.6, -r * .3, r * .45], [r * .15, r * 2.6, -r * .75, 0]], m, 7); break; }
      case "hood": {
        const m = feat(hc || "#2f2a24", .4, { side: THREE.DoubleSide });
        // open only at the face: the opening narrows from the shoulders up to the brow
        mesh(loft([{ y: -r * 1.05, z: -r * .1, rx: r * 1.25, rz: r * 1.2, jy: .01 }, { y: -r * .3, z: -r * .02, rx: r * 1.2, rz: r * 1.18 }, { y: r * .45, z: r * .02, rx: r * 1.12, rz: r * 1.12 }], 8, rnd, .07, [PI * .22, PI * 1.78]), m, hd);
        mesh(loft([{ y: r * .45, z: r * .02, rx: r * 1.12, rz: r * 1.12 }, { y: r * .95, z: -r * .15, rx: r * .88, rz: r * .9 }, { y: r * 1.25, z: -r * .45, rx: r * .4, rz: r * .45 }, { y: r * 1.3, z: -r * 1.05, rx: 0, rz: 0 }], 8, rnd, .07), m, hd);   // the crown and its point, closed over the brow
        break;
      }
      case "cap": mesh(loft([{ y: r * .25, rx: r * 1.1, rz: r * 1.08 }, { y: r * .8, rx: r * .9, rz: r * .9 }, { y: r * 1.12, rx: 0, rz: 0 }], 7, rnd, .08), feat(hc || "#4a3a2a", .5), hd); break;
      case "crown": { const m = feat("#8f7a3c", .35, { metalness: .7, roughness: .3 }); mesh(loft([{ y: r * .7, rx: r * .82, rz: r * .8 }, { y: r * 1.0, rx: r * .86, rz: r * .84 }], 7, rnd, .04), m, hd); for (let q = 0; q < 5; q++) { const a = q / 5 * PI * 2; L(hd, [[Math.sin(a) * r * .8, r * .98, Math.cos(a) * r * .8, r * .14], [Math.sin(a) * r * .85, r * 1.35, Math.cos(a) * r * .85, 0]], m, 4); } break; }
      case "kop": { const m = feat("#1c2236", .3, { roughness: .6 }); mesh(loft([{ y: r * .45, rx: r * .9, rz: r * .9 }, { y: r * 1.6, rx: r * .78, rz: r * .78 }, { y: r * 2.0, rx: r * .4, rz: r * .4 }, { y: r * 2.05, rx: 0, rz: 0 }], 7, rnd, .06), m, hd); break; }
      case "tophat": { const m = feat(hc || "#20321e", .5); mesh(loft([{ y: r * .62, rx: r * 1.4, rz: r * 1.35 }, { y: r * .72, rx: r * 1.38, rz: r * 1.32 }], 9, rnd, .06), m, hd); mesh(loft([{ y: r * .7, rx: r * .78, rz: r * .75 }, { y: r * 1.9, rx: r * .82, rz: r * .8 }], 7, rnd, .05), m, hd); break; }
      case "halo": { const t = new THREE.Mesh(new THREE.TorusGeometry(r * .85, r * .06, 4, 14), k.lum("#efe3b0", .9)); t.position.set(0, r * 1.5, -r * .1); t.rotation.x = PI / 2 - .2; hd.add(t); break; }
    }
    // eyes: big, bright points in the NetHack colour
    const er = r * (o.eyeK || .13), ek = o.eyeGlow || 1.9;
    if (dread && !o.noEyes && !skull && !look) { deepEyes(hd, r, shape, eyeX, eyeY, eyeZ, ek, hm); if (o.grin) grin(hd, r, hm); }
    else if (o.noEyes) k.mote(hd, 0, 0, r * .8);
    else if (o.oneEye) k.eyesOn(hd, k.ec, 0, eyeY + r * .05, eyeZ, er * 1.6, ek);
    else if (o.fourEyes) { k.eyesOn(hd, k.ec, eyeX * .7, eyeY + r * .25, eyeZ * .97, er, ek); k.eyesOn(hd, k.ec, eyeX * 1.2, eyeY - r * .08, eyeZ * .88, er, ek); }
    else k.eyesOn(hd, k.ec, eyeX, eyeY, eyeZ, er, ek);
    if (look) dressHead(cx, hd, r, face);
  }

  /* Eyes set into the head: a dark socket with a rim of brow and cheek round it, the eye deep inside, and a lid
     across its top that gives the creature its look. The socket's dark is what reads at the game's zoom (two
     dark hollows with a light in each); the lid and the pupil are for when you're close.
       mood "glare":  the lid slanting down to the nose, the usual hostile look
            "heavy":  a heavy flat lid, half shut (hulks: slow, and not worried about you)
            "sleepy": the same, lower, and the eyes a little different sizes (the dead)
            "wide":   no lid, big round eyes, a big pupil (the small folk: gnomes, hobbits)
            "stare":  no lid, a pinprick pupil, too round (ghouls, gremlins: the ones that are wrong)
            "calm":   a level lid a quarter down (people)
            "blank":  no lid and no pupil (made things) */
  function eyeDark() { if (!dk) { dk = mat("#060504", { roughness: 1 }); dk.userData.noShade = true; } return dk; }
  function deepEyes(hd, r, shape, ex, ey, ez, ek, hm) {
    const mood = o.mood || (o.pose === "stiff" || blocky ? "blank" : o.armsFwd || o.pose === "mummy" ? "sleepy" : o.pose === "hulk" ? "heavy"
      : o.pose === "claw" || o.pose === "crouch" ? "stare" : H * (o.headK || 1) <= .62 && !o.tusks ? "wide" : "glare");
    const big = { wide: .26, stare: .24, glare: .21, calm: .2, heavy: .19, sleepy: .2, blank: .2 }[mood] * (o.eyeK ? o.eyeK / .13 : 1);
    const lid = { glare: .42, heavy: .5, sleepy: .58, calm: .28 }[mood] || 0, slant = mood === "glare" ? .42 : mood === "sleepy" ? -.12 : 0;
    const pupil = mood === "wide" ? .5 : mood === "stare" ? .22 : mood === "glare" || mood === "calm" ? .32 : 0;
    const sq = shape === "flat" ? .78 : 1, wk = shape === "flat" ? 1.2 : shape === "bull" ? 1.15 : 1;
    const odd = mood === "sleepy" || o.oddEye ? 1.28 : 1;
    const dark = eyeDark(), pm = dark;
    const em = k.eye(k.ec, ek), Z = new THREE.Vector3(0, 0, 1);
    const one = (x, y, er) => {
      // where the eye meets the head's surface, and which way the surface faces there
      const zs = r * .95 * Math.sqrt(Math.max(.05, 1 - (x / (r * wk)) ** 2 - (y / (r * sq)) ** 2));
      const n = new THREE.Vector3(x / (wk * wk), y / (sq * sq) * .6, zs / .9).normalize();
      const at = k.grp(hd, x, y, Math.max(zs, ez * .9)); at.quaternion.setFromUnitVectors(Z, n);
      const rim = new THREE.Mesh(bare(new THREE.TorusGeometry(er * 1.28, er * .44, 4, 10)), hm); rim.position.z = er * .1; rim.castShadow = rim.receiveShadow = true; at.add(rim);   // flagged as the face is, so they draw as one
      const pit = new THREE.Mesh(bare(new THREE.CircleGeometry(er * 1.32, 10)), dark); pit.position.z = er * .02; at.add(pit);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(er, 9, 7), em); eye.position.z = -er * .5; at.add(eye); parts.eyes.push(eye);
      if (pupil) { const pp = new THREE.Mesh(bare(new THREE.SphereGeometry(er * pupil, 6, 4)), pm); pp.position.z = er * -.08; pp.scale.z = .4; at.add(pp); }   // beside the eye, not in it, so a figure's pupils draw as one (merge.js). Body stuff: only seen while the body is (eyeshine and blinks are for the dark)
      if (lid) {   // a cap over the eye's top, cut level at the lid's line, then turned on the eye's axis for the slant
        const lg = new THREE.Group(); lg.position.z = -er * .5; lg.rotation.z = (x < 0 ? -1 : 1) * slant; at.add(lg);
        const lm = new THREE.Mesh(bare(new THREE.SphereGeometry(er * 1.1, 10, 5, 0, PI * 2, 0, Math.acos(1 - 2 * lid))), hm); lm.rotation.x = -.25; lm.castShadow = lm.receiveShadow = true; lg.add(lm);
      }
      return at;
    };
    if (o.oneEye) one(0, ey + r * .05, r * big * 1.6);
    else if (o.fourEyes) for (const sd of [-1, 1]) { one(sd * ex * .7, ey + r * .25, r * big * .8); one(sd * ex * 1.2, ey - r * .08, r * big * .8); }
    else for (const sd of [-1, 1]) one(sd * ex * 1.08, ey - r * .02 - (sd > 0 && odd > 1 ? r * .05 : 0), r * big * (sd > 0 ? odd : 1));
  }
  /* a mouth too wide for the face, a thin dark line turned up at the corners */
  function grin(hd, r, hm) {
    const pts = [];
    for (let q = 0; q <= 6; q++) {
      const f = q / 6 * 2 - 1, x = f * r * .58, y = -r * .42 + r * .14 * f * f;
      pts.push([x, y, r * .95 * Math.sqrt(Math.max(.05, 1 - (x / r) ** 2 - (y / r) ** 2)) + r * .02, r * (.05 - .025 * f * f)]);
    }
    const g = new THREE.Mesh(lump(pts, 4, rnd, 0), eyeDark()); hd.add(g);
  }

  // ---- arms: heavy, jointed at shoulder, elbow and wrist, ending in a fist or claws. arms[i] is the
  // shoulder; its userData.fore the elbow and fore.userData.hand the wrist, each with its rest angle (rx).
  const armL = H * (o.arms || .37) * (form ? 1 : .92), armM = o.bareArms ? face : o.sleeve || robed ? cloth : flesh;
  const plate = o.pauldrons ? feat(o.pauldrons === true ? "#4a4c4e" : o.pauldrons, .15, { metalness: .6, roughness: .38 }) : null;
  parts.arms = [];
  const arm = (sd, y, z, sc, rz, q) => {
    const am = grp(torso, sd * w * (pear ? .86 : 1.02), y, z);
    const r0 = (form && !heavy ? .036 * Math.pow(bw, .8) : .05 * bw) * sc, uL = armL * .47, fL = armL * .53 - r0 * .55;
    if (o.tentArms) {   // no hands: a tentacle from the shoulder, its loose end curling (Demogorgon's)
      L(am, [[0, .012, 0, r0 * 1.05], [sd * .012, -uL * .5, .01, r0 * .95], [sd * .01, -uL, .006, r0 * .8]], armM, 6);
      const fore = grp(am, sd * .01, -uL, .006);
      L(fore, [[0, .006, 0, r0 * .8], [sd * .01, -fL * .6, .02, r0 * .6], [sd * .03, -fL * 1.15, .05, r0 * .4], [sd * .05, -fL * 1.45, .12, r0 * .22], [sd * .03, -fL * 1.5, .19, r0 * .1], [0, -fL * 1.38, .2, 0]], armM, 5);
      const hand = grp(fore, sd * .03, -fL * 1.15, .05);
      am.rotation.z = sd * (rz ?? (o.armOut || .3));
      fore.userData.rx = fore.rotation.x = -.35; hand.userData.rx = hand.rotation.x = 0;
      am.userData.fore = fore; fore.userData.hand = hand;
      return am;
    }
    L(am, [[0, .012, 0, r0], [sd * .01, -uL * .5, .004, r0 * .88], [sd * .006, -uL, 0, r0 * .76]], armM, blocky ? 4 : 6);
    if (plate && q !== undefined && sc === 1) mesh(loft([{ y: -r0 * 1.3, rx: r0 * 1.55, rz: r0 * 1.45, jy: .004 }, { y: -r0 * .2, rx: r0 * 1.5, rz: r0 * 1.4 }, { y: r0 * .6, rx: r0 * 1.0, rz: r0 * .95 }, { y: r0 * .95, rx: 0, rz: 0 }], 7, rnd, .03), plate, am);   // a shoulder plate
    const fore = grp(am, sd * .006, -uL, 0);
    mesh(knob(r0 * .76, rnd, blocky ? 4 : 6), armM, fore);
    if (o.rolled) { const cf = mesh(knob(r0 * .98, rnd, 6), armM, fore); cf.scale.y = .8; }   // the sleeve rolled to the elbow
    if (look?.fem) { const pf = mesh(knob(r0 * 1.45, rnd, 7), armM, am); pf.position.y = -r0 * .3; }   // a puffed sleeve
    L(fore, [[0, .006, 0, r0 * .76], [0, -fL * .5, .005, r0 * .72], [0, -fL, 0, r0 * .66]], o.rolled ? face : armM, blocky ? 4 : 6);
    const hand = grp(fore, 0, -fL, 0);
    L(hand, form && !heavy && !o.claws ? [[0, .01, 0, r0 * .64], [0, -r0 * .8, .01, r0 * .95], [0, -r0 * 1.7, .014, r0 * .55], [0, -r0 * 2.3, .01, 0]]   // a hand too long, tapering
      : [[0, .01, 0, r0 * .64], [0, -r0 * .55, .006, r0 * (o.claws ? .8 : 1.02)], [0, -r0 * .55 - .03, .004, o.claws ? 0 : r0 * .45]], o.claws || !o.sleeve ? (o.bareArms ? face : armM) : flesh, blocky ? 4 : 6);
    if (o.claws) for (const cx of [-.4, .4]) L(hand, [[cx * r0, -r0 * .55, .01, r0 * .3], [cx * r0 * 1.3, -r0 * .55 - .065, .035, 0]], feat("#2a241e", .2, { roughness: .35 }), 4);
    const out = Array.isArray(pose.out) ? pose.out[q] : pose.out;
    am.rotation.z = sd * (rz ?? (o.armOut || out || .14));
    if (pose.in) fore.rotation.z = -sd * pose.in;
    fore.userData.rx = fore.rotation.x = pose.el[q] ?? -.2; hand.userData.rx = hand.rotation.x = pose.wr[q] ?? 0;
    am.userData.fore = fore; fore.userData.hand = hand;
    return am;
  };
  [-1, 1].forEach((sd, q) => {
    const am = arm(sd, rel(pear ? .82 : .86), fwd * .65, 1, undefined, q);
    am.userData.rx = o.armRx ?? pose.sh[q]; am.rotation.x = am.userData.rx;
    parts.arms.push(am);
  });
  if (o.extraArms) for (const [y, rz] of [[.6, .7], [.4, .95]]) for (const sd of [-1, 1]) { const am = arm(sd, rel(y), fwd * .4, .8, rz, 0); am.rotation.x = -.5; am.userData.fore.rotation.x = -.7; }
  if (o.pose === "mummy") {   // a loose end of its wrappings hangs off the reaching arm and trails
    const fo = parts.arms[1].userData.fore, st = grp(fo, 0, -armL * .2, .02);
    mesh(tube([[0, 0, 0, .016, .005], [.004, -.06, -.004, .015, .005], [-.003, -.13, .002, .012, .004], [.002, -.19, 0, 0, 0]], 4, rnd, .1), mat("#6e6654", { roughness: 1, side: THREE.DoubleSide }), st);
    parts.strips = [{ g: st, arm: parts.arms[1] }];
  }
  parts.pose = o.pose || (o.armsFwd ? "reach" : "rest");

  // ---- legs: short and thick under the mass, jointed at hip, knee and ankle. legs[i] is the hip; its
  // userData.knee the knee and knee.userData.foot the ankle, which idle keeps level with the floor.
  if (!robed && !o.snakeTail && !waist) {
    parts.legs = []; parts.kb = kb;
    // leather shorts and wool socks (a shopkeeper's), or the body's own cloth or hide
    const legM = o.legMat || (o.thigh ? mat(k.tone(o.thigh, .04).multiplyScalar(.75), { roughness: .7 }) : o.cloth && !robed ? cloth : flesh);
    const shinM = o.shin ? mat(darkOf(o.shin, .05), { roughness: 1 }) : null, shoeM = o.shoe ? mat(k.tone(o.shoe, .04), { roughness: .5 }) : null;
    for (const sd of [-1, 1]) {
      const lg = grp(inner, sd * w * (spindly ? .74 : form ? .56 : .48), hipY, 0), r0 = form ? (heavy ? .044 * bw : .033 * Math.pow(bw, .7)) : .052 * bw, fl = (o.feet || 1) * (form && !heavy ? .85 : 1), lm = legM, hl = legH * .5;
      L(lg, [[0, .02, 0, r0], [sd * .006, -hl * .55, .006, r0 * .97], [0, -hl, 0, r0 * .9]], lm, blocky ? 4 : 6);
      const kn = grp(lg, 0, -hl, 0);
      mesh(knob(r0 * .9, rnd, blocky ? 4 : 6), lm, kn);
      L(kn, form ? [[0, .004, 0, r0 * .88], [0, -hl * .45, .006, r0 * .8], [0, -hl + .03, .002, r0 * .62]] : [[0, .004, 0, r0 * .9], [0, -hl * .5, .004, r0 * .9], [0, -hl + .035, .004, r0 * .85]], shinM || lm, blocky ? 4 : 6);
      if (shinM) { const tp = mesh(knob(r0 * .98, rnd, 6), shinM, kn); tp.position.y = -.012; tp.scale.y = .7; }   // the turned-down top of the sock
      const ft = grp(kn, 0, -hl + .03, .004);
      if (form) L(ft, [[0, .004, -.02, r0 * .85], [0, -.004, .03 * fl, r0 * .95], [0, -.01, .085 * fl, 0]], shoeM || flesh, 5);   // a small foot, coming to a point
      else L(ft, [[0, 0, -.025, r0 * .8], [0, -.002, .05 * fl, r0 * .8], [0, -.01, .095 * fl, 0]], shoeM || flesh, 5);
      lg.rotation.x = -kb; kn.rotation.x = 2 * kb; ft.rotation.x = -kb;
      if (form && !heavy) { const kk = .05; lg.rotation.z = -sd * kk; kn.rotation.z = sd * kk * 2; ft.rotation.z = -sd * kk; }   // knock-kneed
      lg.userData.knee = kn; kn.userData.foot = ft;
      parts.legs.push(lg);
    }
  }
  if (o.snakeTail) {   // a serpent's body from the waist: down to the floor, then a loop lying round behind (a marilith's, Geryon's)
    const t = bw * 1.1;
    L(inner, [[0, hipY + .03, 0, .1 * t], [0, .09, .03, .1 * t], [.05, .06, -.08, .095 * t], [.16, .055, -.2, .088 * t], [.15, .05, -.38, .078 * t], [0, .045, -.47, .066 * t],
      [-.16, .04, -.38, .054 * t], [-.18, .035, -.2, .042 * t], [-.1, .03, -.08, .03 * t], [.02, .03, -.1, .018 * t], [.07, .04, -.16, 0]], flesh, 8);
  }
  if (o.tail) { const tl = parts.tail = grp(inner, 0, hipY * .9 + .05, -d * .7); L(tl, [[0, 0, 0, .04 * bw], [0, -.05, -.13, .028 * bw], [.02, -.09, -.27, .012], [.05, -.08, -.34, 0]], flesh, 5); }
  if (o.wings) parts.wings = help.wings(k, torso, w * .5, rel(.85), -d * .7, H * (o.wingK || .42), o.wingMat || mat(darkOf(o.wingCol || "#2a2420", .1), { side: THREE.DoubleSide }), o.wings === "feather" ? true : o.wings === "insect" ? "insect" : false, o.wingStyle);

  if (o.float) parts.fall = "drop";
  if (spindly) parts.strideK = .68;
  if (form) parts.shadeK = heavy ? .55 : .68;   // spindly legs shaded black vanish against the floor
  parts.crumble = !o.ghost;   // at death it falls apart into shards (world3d)
  parts.shop = !!look; parts.fem = !!look?.fem;
  parts.kind = "humanoid"; parts.float = !!o.float; parts.gait = o.gait || (o.armsFwd ? "shamble" : "walk"); parts.bobK = o.bob ?? 1; parts.swayK = o.sway ?? 1;
}
