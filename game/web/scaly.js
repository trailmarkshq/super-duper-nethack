// Snakes, eels, worms, nagas and the crocodile: the long bodies, built on one bending skin each (spine.js).
//
// Snakes (2026-12-02, user: "more snake like and not pearls on a string ... a snaky body that's moving a bit snaky"):
// a flat wedge of a head on a narrow neck, a body that thickens to its middle and runs out into a long fine tail,
// the belly flat on the floor. It lies in a loose S, and a wave runs down it, slow while it waits, quick when it
// goes; its tongue flicks now and then, more often while it watches you. A cobra holds its front up, hood spread,
// swaying; a naga likewise, with a face. Vipers have the broad head.
//
// The crocodile (it was a newt, scaled up): a long low flat-headed body on four short legs set out to the sides, a
// tail as long again, deep and flattened side to side, two rows of scutes down the back joining into one ridge down
// the tail, eyes and nostrils on top of the head, and teeth showing along the closed jaw. It lies with its jaws
// open in the dark, as they bask, and shuts them when it notices you. Walking, the body swings side to side with
// the stride, and the tail sweeps after.
import * as THREE from "./three.js";
import { seeded, lump, knob } from "./forms.js";
import { spineBody, spinePose, spineSm as sm } from "./spine.js";

const PI = Math.PI;
/* a profile: [s, w, h, hb] key points (half-width, depth above and below the line, in units of the body's radius),
   read off between them */
const profile = (K) => (s) => {
  if (s <= K[0][0]) return K[0].slice(1);
  for (let i = 1; i < K.length; i++) if (s <= K[i][0]) { const a = K[i - 1], b = K[i], f = (s - a[0]) / (b[0] - a[0]); return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f]; }
  return K[K.length - 1].slice(1);
};

/* the body behind the head, the same for all of them: thickening to its middle, then the long fine tail */
const BODY = [[.14, .66, .52, .48], [.3, .94, .7, .62], [.5, 1, .72, .64], [.7, .8, .6, .52], [.85, .48, .4, .36], [.95, .2, .2, .18], [1, .04, .05, .05]];
const SNAKE_HEAD = (vip) => [[0, .3, .16, .14], [.02, .6, .32, .25], [.05, .78 * vip, .4, .3], [.08, .84 * vip, .42, .33], [.105, .56, .42, .4]];
const BLUNT_HEAD = [[0, .45, .42, .42], [.025, .78, .64, .6], [.07, .92, .72, .66], [.105, .9, .7, .64]];

/* o: r (the old body's radius), lenK (its length in radii), rise (cobras, nagas), hood, face, hair, mouth, noEyes,
   viper, blunt, wings, fly, wave */
export function serpentBody(k, o, help) {
  const { mat, grp, inner, parts } = k;
  const rnd = seeded("serpent" + JSON.stringify(o));
  const s = mat(k.tone(o.skin || "#2f2d24"), Object.assign({ roughness: .62 }, o.skinOpt || {}));
  const r0 = o.r || .06, blunt = !!(o.blunt || o.face || o.noEyes), L = r0 * (o.lenK || (o.face ? 11 : blunt ? 8.5 : 15));
  const R = r0 * (blunt ? 1 : .92), sh = .1;
  const prof = profile([...(blunt ? BLUNT_HEAD : SNAKE_HEAD(o.viper ? 1.22 : 1)), ...BODY]);
  const sp = spineBody(k, { L, r: R, prof, sh, nb: Math.max(o.rise ? 14 : 11, Math.round(L / (R * 1.6))), bunch: o.rise ? 1.55 : 1.15, nr: 44, sides: 8, jit: .05, zf: L * (o.rise ? .3 : .45), flatBelly: true, m: s, rnd });
  parts.spine = sp; parts.segs = sp.bones; parts.head = sp.bones[0];
  const hd = sp.bones[0], line = sp.lineY, onHead = (s1) => (sh - s1) * L;
  if (o.rise) parts.rise = { sR: o.face ? .5 : .42, phi: o.face ? 1.4 : 1.3 };
  // the head: eyes at its sides, a lower jaw that drops for a bite, a tongue
  if (o.face) {   // a naga's: a head that is almost a person's, on the end of the risen body
    const fh = parts.face = grp(hd, 0, line(.03) + R * 1.15, onHead(.06));
    k.part(new THREE.SphereGeometry(R * 1.15, 8, 6), s, 0, 0, 0, fh).scale.set(.9, 1.1, 1);
    if (o.hair) k.part(new THREE.ConeGeometry(R * 1.15, R * 2.8, 6), mat(o.hair), 0, -R * .5, -R * .55, fh).rotation.x = .2;
    k.eyesOn(fh, k.ec, R * .42, R * .2, R * 1.0, R * .17, 1.7);
  } else if (o.noEyes) k.mote(hd, 0, line(.03), onHead(.0) + R * .3);
  else {
    const se = .045, [we, he] = prof(se);
    k.eyesOn(hd, k.ec, we * R * .8, line(se) + he * R * .45, onHead(se), Math.max(.0055, R * .15), 1.5);
  }
  if (o.mouth) { const m = k.part(new THREE.TorusGeometry(R * .55, R * .16, 4, 10), mat("#1c1512"), 0, line(0), onHead(0) + R * .05, hd); m.castShadow = false; }
  if (!blunt) {
    const [, , hb0] = prof(.09);
    k.jaw(hd, [0, line(.09) - hb0 * R * .5, onHead(.095)], [0, line(.01) - R * .06, onHead(.012)], R * .32, R * .12, s);
    // the tongue: a thin fork that flicks out from the front of the mouth (idle: serpentIdle)
    const tg = parts.tongue = grp(hd, 0, line(0) - R * .05, onHead(0) - R * .05), tm = mat("#5e1a1c", { roughness: .45 }), tl = Math.max(.035, L * .065);
    for (const sd of [-1, 0, 1]) tg.add(Object.assign(new THREE.Mesh(lump(sd ? [[0, 0, tl * .55, .0035], [sd * tl * .14, 0, tl, 0]] : [[0, 0, 0, .004], [0, 0, tl * .58, .0035]], 3, rnd, 0), tm), { castShadow: false }));
    tg.visible = false;
  }
  if (o.hood) {   // spread at the top of the raised neck, flat to the front
    const [b, dz] = sp.at(.16), [, hh] = prof(.16);
    const h = k.part(new THREE.SphereGeometry(R, 10, 6), s, 0, line(.16) + hh * R * .5, dz - R * .3, b); h.scale.set(2.6, .3, 2.7);
  }
  if (o.wings) { const [b, dz] = sp.at(.24); parts.wings = help.wings(k, b, R, line(.24) + R, dz, .22, mat(k.tone("#2a2a22"), { side: THREE.DoubleSide }), true); }
  if (o.fly) { inner.position.y = .3; parts.fall = "drop"; }
  parts.kind = "serpent"; parts.wave = o.wave ?? 1;
}

/* each frame: the wave along it, the front raised and swaying (cobras, nagas), the head turned to what it watches,
   the tongue */
export function serpentIdle(e, tt, t) {
  const p = e.parts, S = p.spine, mv = !!e.anim, ph = e.phase || 0;
  const dt = Math.min(.1, Math.max(0, t - (e.spT ?? t))); e.spT = t;
  const go = e.spGo = (e.spGo || 0) + ((mv ? 1 : 0) - (e.spGo || 0)) * Math.min(1, dt * 5);
  const w = p.wave ?? 1;
  const P0 = e.spPh = (e.spPh ?? ph * 3) + dt * (1.1 + 9 * go) * (w > 1.2 ? 1.25 : 1);
  const A = (.5 + .22 * go) * Math.min(1.3, w), lam = .86, rise = p.rise, sR = rise ? rise.sR : 0, h0 = S.sb[0];
  const lk = e.lookK || 0, look = e.lookY || 0;
  const wander = Math.sin(tt * .7 + ph) * .28 * (1 - .75 * lk);
  const sway = rise ? Math.sin(tt * .95 + ph) * .2 * (1 - .5 * lk) : 0;   // a raised front sways as one
  const th = (s) => {
    const env = (.28 + .72 * sm(.06, .36, s)) * (rise ? sm(sR * .85, sR + .16, s) : 1) * (1 - .45 * sm(.86, 1, s));
    const front = 1 - sm(h0, h0 + .2, s);
    return A * env * Math.sin(2 * PI * s / lam - P0) + (look + wander) * front + (rise ? sway * (1 - sm(sR * .55, sR, s)) : 0);
  };
  const pitch = rise ? (s) => rise.phi * sm(sR, sR * .72, s) * sm(h0 * .75, h0 * 1.5, s) : null;
  spinePose(S, th, pitch, rise ? .15 : .5);
  if (p.tongue) {   // a flick: out, a flutter, back in; more often while it watches you
    if (e.tgAt === undefined || t > e.tgAt + .6) e.tgAt = t + (lk > .3 ? .5 : 1.6) + Math.random() * (lk > .3 ? 1.5 : 3.5);
    const u = (t - e.tgAt) / .45, x = u > 0 && u < 1 ? Math.sin(PI * Math.min(1, u * 1.25)) : 0;
    p.tongue.visible = x > .05;
    if (x > .05) { p.tongue.scale.set(1, 1, x); p.tongue.rotation.x = Math.sin(u * 38) * .3 * x + .12; }
  }
}

/* ------------------------------------------------------------------ the crocodile */
const CROC = [[0, .34, .13, .1], [.03, .42, .17, .11], [.07, .38, .16, .11], [.12, .48, .2, .12], [.17, .64, .3, .14], [.205, .74, .42, .17],
  [.235, .7, .44, .3], [.28, .92, .5, .42], [.38, 1.05, .52, .46], [.47, .96, .5, .44], [.53, .72, .5, .4], [.62, .5, .56, .38],
  [.75, .32, .5, .3], [.88, .17, .38, .21], [1, .03, .1, .06]];
export function crocBody(k, o) {
  const { mat, grp, parts } = k;
  const rnd = seeded("croc" + JSON.stringify(o));
  const s = mat(k.tone(o.skin || "#2e3226", .07), { roughness: .55 });
  const ridge = mat(k.tone("#262a20", .05), { roughness: .8 });
  const tooth = mat("#b3a98e", { roughness: .45 });
  const L = 1, R = .1, sh = .215, jawT = R * .17;
  const prof = profile(CROC);
  const lineY = (s1) => .028 + prof(s1)[2] * R + jawT * (1 - sm(.2, .27, s1));
  const sp = spineBody(k, { L, r: R, prof, sh, nb: 12, nr: 44, sides: 8, jit: .06, zf: L * .42, lineY, flatBelly: true, m: s, rnd });
  parts.spine = sp; parts.segs = sp.bones; parts.head = sp.bones[0];
  const hd = sp.bones[0], onHead = (s1) => (sh - s1) * L, P = (pts) => pts;
  const M = (geo, m, parent) => { const me = new THREE.Mesh(geo, m); me.castShadow = true; me.receiveShadow = true; parent.add(me); return me; };
  // ---- the head: eyes and nostrils up on top, teeth down the side of the shut jaw, the lower jaw on its hinge
  for (const sd of [-1, 1]) {
    const se = .175, [we, he] = prof(se), x = sd * we * R * .42, y = lineY(se) + he * R * .9;
    M(knob(R * .2, rnd, 6), s, hd).position.set(x, y, onHead(se));
  }
  k.eyesOn(hd, k.ec, prof(.175)[0] * R * .42, lineY(.175) + prof(.175)[1] * R * .9 + R * .1, onHead(.175) + R * .1, R * .1, 1.7);
  M(knob(R * .17, rnd, 5), s, hd).position.set(0, lineY(.025) + prof(.025)[1] * R * .7, onHead(.025));   // the nostrils' knob
  for (const sd of [-1, 1]) for (let q = 0; q < 7; q++) {   // the upper teeth, showing over the lower jaw
    const s1 = .025 + q * .024, [w1, , hb1] = prof(s1), l = R * (q === 1 || q === 4 ? .22 : .14);
    M(lump(P([[0, 0, 0, R * .045], [0, -l, R * .01, 0]]), 3, rnd, 0), tooth, hd).position.set(sd * w1 * R * .9, lineY(s1) - hb1 * R * .7, onHead(s1));
  }
  const jaw = parts.jaw = grp(hd, 0, lineY(.2) - prof(.2)[2] * R, onHead(.2));
  const jl = onHead(.012) - onHead(.2);
  const jm = M(lump(P([[0, 0, -R * .05, R * .62], [0, -R * .05, jl * .35, R * .5], [0, -R * .04, jl * .8, R * .36], [0, -R * .02, jl, R * .18]]), 6, rnd, .05), s, jaw); jm.scale.y = .32;
  for (const sd of [-1, 1]) for (let q = 0; q < 5; q++) M(lump(P([[0, 0, 0, R * .04], [0, R * .12, -R * .01, 0]]), 3, rnd, 0), tooth, jaw).position.set(sd * R * (.42 - q * .045), -R * .02, jl * (.25 + q * .16));
  const dk = mat("#1c0f0c", { roughness: .7 }); dk.userData.noShade = true;
  M(lump(P([[0, 0, R * .05, R * .45], [0, R * .02, jl * .7, R * .26], [0, 0, jl * .9, 0]]), 5, rnd, .04), dk, jaw).scale.y = .35;   // the inside of the mouth, seen when it gapes
  // ---- the scutes: two rows down the back, one ridge down the tail
  for (let s1 = .25; s1 < .96; s1 += .033) {
    const [w1, h1] = prof(s1), [b, dz] = sp.at(s1), tail = s1 > .55, top = lineY(s1) + h1 * R * .86;
    const tall = R * (tail ? .14 + .14 * Math.sin(PI * Math.min(1, (s1 - .55) / .42)) : .13);
    for (const sd of tail ? [0] : [-1, 1]) M(lump(P([[0, 0, 0, R * (tail ? .1 : .13)], [0, tall, -R * .02, 0]]), 4, rnd, .1), ridge, b).position.set(sd * w1 * R * .34, top, dz);
  }
  // ---- legs: out to the sides, elbow up, the foot flat on the floor with its toes spread
  parts.legs = [];
  for (const [s1, front] of [[.3, true], [.5, false]]) for (const sd of [-1, 1]) {
    const [b, dz] = sp.at(s1), [w1] = prof(s1), y = lineY(s1) - R * .05, x = sd * w1 * R * .78, k2 = front ? 1 : 1.18;
    const lg = grp(b, x, y, dz), up = R * .38 * k2, out = sd * R * .95 * k2;
    M(lump(P([[0, 0, 0, up], [out * .55, R * .12, front ? R * .05 : -R * .05, up * .85], [out, R * .02, front ? R * .1 : -R * .12, up * .7]]), 6, rnd, .06), s, lg);
    const kn = grp(lg, out, R * .02, front ? R * .1 : -R * .12);
    M(knob(up * .7, rnd, 6), s, kn);
    M(lump(P([[0, 0, 0, up * .68], [sd * R * .08, -y * .55, R * .05, up * .55], [sd * R * .12, -y + R * .06, R * .08, up * .45]]), 6, rnd, .06), s, kn);
    const ft = grp(kn, sd * R * .12, -y + R * .04, R * .08);
    for (const a of [-.55, 0, .55]) M(lump(P([[0, 0, 0, R * .13], [Math.sin(a + sd * (front ? .2 : .5)) * R * .5, -R * .03, Math.cos(a + sd * (front ? .2 : .5)) * R * .5 * (front ? 1 : .8), 0]]), 4, rnd, .05), s, ft);
    lg.userData.sd = sd; lg.userData.front = front; lg.userData.knee = kn;
    parts.legs.push(lg);
  }
  parts.kind = "croc"; parts.fall = "flip"; parts.shadeK = .6;
}

/* The small lizards, on the crocodile's spine: a short head, a slender body, a tail as long again, legs sprawled out
   to the side with the elbow up. o.form, one idea each: a newt blunt and smooth; a gecko's flat head and big eyes,
   pads on its toes; an iguana's crest of spines and its dewlap; a lizard plain and slender; a chameleon's casque,
   turret eyes, tall flat body and its tail curled at the tip; a salamander's embers along the back. */
const LIZARD = [[0, .3, .14, .1], [.025, .55, .32, .24], [.06, .72, .48, .34], [.09, .78, .52, .36], [.12, .56, .4, .3], [.16, .66, .46, .36],
  [.23, .9, .56, .46], [.31, .96, .56, .48], [.38, .86, .5, .42], [.44, .6, .44, .34], [.56, .38, .34, .26], [.72, .22, .22, .16], [.88, .11, .11, .08], [1, .02, .03, .02]];
export function lizardBody(k, o) {
  const { mat, grp, parts } = k, f = o.form || "lizard";
  const rnd = seeded("lizard" + f);
  const wet = f === "newt" || f === "salamander";
  const s = mat(k.tone(o.skin || "#3a3a2a", .08), { roughness: wet ? .32 : .6 });
  const L = f === "iguana" ? 1.15 : 1, R = .085 * (f === "gecko" ? 1.05 : 1), sh = .13;
  const tall = f === "chameleon" ? 1.35 : 1, wide = f === "chameleon" ? .75 : f === "gecko" ? 1.08 : 1, hk = f === "gecko" ? 1.18 : f === "newt" ? 1.08 : 1;
  const prof0 = profile(LIZARD), prof = (x) => { const [w, h, hb] = prof0(x), H = x < sh ? hk : 1; return [w * wide * H, h * tall * H, hb * H]; };
  const lineY = (s1) => .012 + prof(s1)[2] * R * .5;   // low: the belly nearly on the floor, the legs sprawled out round it
  const sp = spineBody(k, { L: L * .5, r: R * .5, prof, sh, nb: 12, nr: 40, sides: 8, jit: .05, zf: L * .5 * .4, lineY, flatBelly: true, m: s, rnd });
  parts.spine = sp; parts.segs = sp.bones; parts.head = sp.bones[0];
  const hd = sp.bones[0], r = R * .5, Ln = L * .5, onHead = (s1) => (sh - s1) * Ln;
  const M = (geo, m, parent) => { const me = new THREE.Mesh(geo, m); me.castShadow = true; me.receiveShadow = true; parent.add(me); return me; };
  // eyes on the sides of the head, up high; a gecko's and a chameleon's big and standing out
  const se = .075, [we, he] = prof(se), big = f === "gecko" ? 1.6 : f === "chameleon" ? 1.5 : f === "newt" ? 1.3 : 1;
  const ex = we * r * .72, ey = lineY(se) * .5 + he * r * .55;
  if (f === "chameleon") for (const sd of [-1, 1]) M(knob(r * .32, rnd, 6), s, hd).position.set(sd * ex, ey, onHead(se));   // the turrets
  else if (big > 1) for (const sd of [-1, 1]) M(knob(r * .26, rnd, 6), s, hd).position.set(sd * ex, ey, onHead(se));
  k.eyesOn(hd, k.ec, ex * (f === "chameleon" ? 1.25 : 1.05), ey + r * .05, onHead(se) + r * .07, r * .21 * big, 2.2);   // big enough to find: in the dark a small lizard is two lights low on the floor
  if (f === "chameleon") M(lump([[0, 0, 0, r * .3], [0, r * .45, -r * .55, r * .14], [0, r * .4, -r * .9, 0]], 4, rnd, .04), s, hd).position.set(0, lineY(.06) + prof(.06)[1] * r * .7, onHead(.06));   // the casque
  if (f === "iguana") { const dw = M(lump([[0, 0, 0, r * .25], [0, -r * .5, -r * .2, r * .2], [0, -r * .3, -r * .55, 0]], 4, rnd, .04), s, hd); dw.position.set(0, lineY(.09) - prof(.09)[2] * r * .6, onHead(.09)); dw.scale.x = .35; }   // the dewlap
  if (f === "iguana" || f === "lizard") {   // a forked tongue, flicked out now and then (lizardIdle)
    const tg = parts.tongue = grp(hd, 0, lineY(0) * .9, onHead(0) - r * .1); tg.scale.setScalar(.001);
    const tm = mat("#5a2a2c", { roughness: .4 }); tm.userData.noShade = true;
    for (const sd of [-1, 1]) M(lump([[0, 0, 0, r * .04], [sd * r * .06, 0, r * .55, r * .02], [sd * r * .14, 0, r * .75, 0]], 3, rnd, 0), tm, tg);
  }
  // the back: an iguana's crest; a salamander's embers (light of its own: it is a fire creature)
  for (let s1 = .16; s1 < (f === "iguana" ? .7 : .5); s1 += .035) {
    const [w1, h1] = prof(s1), [b, dz] = sp.at(s1), top = lineY(s1) + h1 * r * .9;
    if (f === "iguana") M(lump([[0, 0, 0, r * .1], [0, r * (.55 - .5 * Math.max(0, s1 - .3)), -r * .05, 0]], 3, rnd, .05), s, b).position.set(0, top, dz);
    if (f === "salamander" && ((s1 * 100) | 0) % 7 < 4) for (const sd of [-1, 1]) M(knob(r * .13, rnd, 5), k.lum("#ff6a1e", 1.4), b).position.set(sd * w1 * r * .45, top - r * .08, dz);
  }
  if (f === "chameleon") {   // the tail curled at its tip
    const [b, dz] = sp.at(.9), [w1] = prof(.9);
    M(lump([[0, lineY(.9), 0, w1 * r * .9], [0, lineY(.9) + r * .5, -r * .45, w1 * r * .7], [0, lineY(.9) + r * .9, -r * .05, w1 * r * .5], [0, lineY(.9) + r * .55, r * .25, 0]], 5, rnd, .04), s, b).position.z = dz;
  }
  // legs: out to the sides, elbow up, the foot flat on the floor with its toes spread (a gecko's tipped with pads)
  parts.legs = [];
  for (const [s1, front] of [[.2, true], [.4, false]]) for (const sd of [-1, 1]) {
    const [b, dz] = sp.at(s1), [w1] = prof(s1), y = lineY(s1) - r * .05, x = sd * w1 * r * .7, k2 = front ? 1 : 1.12;
    const lg = grp(b, x, y, dz), up = r * .26 * k2, out = sd * r * 1.05 * k2;
    M(lump([[0, 0, 0, up], [out * .55, r * .2, front ? r * .06 : -r * .06, up * .8], [out, r * .1, front ? r * .12 : -r * .14, up * .7]], 5, rnd, .05), s, lg);
    const kn = grp(lg, out, r * .1, front ? r * .12 : -r * .14);
    M(knob(up * .7, rnd, 5), s, kn);
    M(lump([[0, 0, 0, up * .66], [sd * r * .1, -y * .55, r * .05, up * .5], [sd * r * .14, -y + r * .05, r * .08, up * .42]], 5, rnd, .05), s, kn);
    const ft = grp(kn, sd * r * .14, -y + r * .04, r * .08);
    for (const a of [-.7, -.2, .3, .8]) {
      const tx = Math.sin(a + sd * (front ? .2 : .5)) * r * .55, tz = Math.cos(a + sd * (front ? .2 : .5)) * r * .55 * (front ? 1 : .8);
      M(lump([[0, 0, 0, r * .09], [tx, -r * .02, tz, r * .03]], 3, rnd, .04), s, ft);
      if (f === "gecko") M(knob(r * .085, rnd, 4), s, ft).position.set(tx, -r * .03, tz);
    }
    lg.userData.sd = sd; lg.userData.front = front; lg.userData.knee = kn; lg.userData.h = y;
    parts.legs.push(lg);
  }
  /* propped up on its forelegs, the head and chest raised off the floor, looking about (higher while it watches you):
     a head held up breaks its outline against the floor, where a body flat on the stone was lost */
  parts.prop = f === "chameleon" ? .3 : f === "newt" ? .42 : .52;
  parts.kind = "croc"; parts.fall = "flip"; parts.shadeK = .6;
}

export function crocIdle(e, tt, t) {
  const p = e.parts, S = p.spine, mv = !!e.anim, ph = e.phase || 0;
  const dt = Math.min(.1, Math.max(0, t - (e.spT ?? t))); e.spT = t;
  const go = e.spGo = (e.spGo || 0) + ((mv ? 1 : 0) - (e.spGo || 0)) * Math.min(1, dt * 6);
  const P0 = e.spPh = (e.spPh ?? ph) + dt * (.6 + 10 * go);
  const lk = e.lookK || 0, look = e.lookY || 0, h0 = S.sb[0];
  const lazy = Math.sin(tt * .45 + ph) * .16 * (1 - go);   // the tail, idly
  const th = (s) => go * .3 * Math.sin(P0 - 2 * PI * s * .85) * sm(.16, .3, s)   // the trunk swinging with the stride, the tail after it
    + lazy * sm(.5, .9, s) + (look * .8 + Math.sin(tt * .5 + ph) * .12 * (1 - lk)) * (1 - sm(h0, h0 + .14, s));
  const lift = p.prop ? p.prop * (.72 + .28 * lk + .06 * Math.sin(tt * .6 + ph)) * (1 - .25 * go) : 0;
  spinePose(S, th, lift ? (s) => lift * sm(.12, .17, s) * (1 - sm(.27, .38, s)) : null, .45);
  // the legs: diagonal pairs, each swinging forward with its elbow raised, then back flat on the floor
  for (const lg of p.legs || []) {
    const u = lg.userData, d = (u.front === (u.sd < 0)) ? 0 : PI, sw = Math.sin(P0 + d), up = Math.max(0, Math.cos(P0 + d));
    lg.rotation.y = -u.sd * .5 * sw * go; lg.rotation.z = u.sd * .45 * up * go;
    if (u.knee) u.knee.rotation.z = -u.sd * .35 * up * go;
    if (lift && u.h) {   // the legs under a raised chest: kept upright, and straightened (stretched) down to the floor
      const b = lg.parent; lg.rotation.x = -b.rotation.x;
      if (u.knee) u.knee.scale.y = 1 + Math.max(0, b.position.y) / u.h;
    }
  }
  // the jaws: open in the dark as it basks, shut when it notices you or moves
  if (p.jaw) {
    if (e.gapeAt === undefined) e.gapeAt = t + 1 + Math.random() * 6;
    if (t > e.gapeAt + 9) e.gapeAt = t + 4 + Math.random() * 8;
    const open = t > e.gapeAt && t < e.gapeAt + 7 && !mv && (e.alert || 0) < .3 && lk < .5 ? .55 : 0;
    e.gape = (e.gape || 0) + (open - (e.gape || 0)) * Math.min(1, dt * (open ? .9 : 5));
    p.jaw.rotation.x = e.gape;
  }
  // a lizard's tongue: out and back, quick, every few seconds while it watches
  if (p.tongue) {
    if (!(e.flickAt > t - 3)) e.flickAt = t + 1.5 + Math.random() * 4;
    const u = (t - e.flickAt) / .35, out = u > 0 && u < 1 ? Math.sin(PI * u) : 0;
    p.tongue.scale.setScalar(Math.max(.001, out));
  }
}
