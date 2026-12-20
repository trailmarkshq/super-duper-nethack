/* The hero acts out what NetHack says they did, in their own body: a kick and how it went, a meal, a rest.

   Only what the game has already said. A kick's outcome is NetHack's (patch 0044: it held, it crashed open,
   it hurt); a meal's taste is in its messages ("This newt corpse tastes terrible!"); a rest is a counted '.' or
   's' the player typed. The timing is ours: NetHack eats a five-turn meal in one go, and here the hero sits
   down and eats it.

   How it's animated (2026-12-14, second pass). The doll is a cone with stubs for arms and feet under the hem, so
   it acts the way Pingu or a Weeble does: the whole body is the limb. It leans, squashes, stretches, hops and
   snaps; the head nods and turns; the arms and feet only help. Each act is a few authored key poses and the
   timing between them (track(): per channel, eased in, out, overshooting or held), not formulas: a snap into a
   pose, a hold on it, a slow settle. What hangs off the body (the hood's point, a cloak) trails it on a spring
   (overlap()). Every act is laid over the idle (gear.js pegIdle) and any blow (motions.js poseHero), after them,
   each frame, and lets go the moment the hero is needed (a step, a blow, a hurt): a sitting one gets up.

     jar      the door held, or something solid took it: bounced back off it, ringing like a struck bell, a
              shake of the head
     through  a door that gave: the weight crashes on through after the foot, and straightens up
     ouch     "Ouch! That hurts!": frozen in the kick a beat, then straight up clutching the foot, hopping
     strain   "Dumb move! You strain a muscle.": the kick goes on further than a leg goes, arms wheeling, then
              doubled over the pulled muscle
     whiff    "You kick at empty space.": carried on past it, and the balance found again
     eat      quick, on your feet, matter-of-fact: the head goes forward and back for each bite, the arms left
              alone (off the floor: a brief stoop, and a wary look about after); how it tasted, quietly: a
              settle, the face turned away, hunched with a retch, a lean back
     rest     plopped down, a long sigh, the lamp set on the floor beside them; nodding off and jerking awake.
              Searching, they look about instead, in quick turns and held looks. They stay sat until they do
              something else
   Keys' channels (a pose is any of them; what a track doesn't name, it leaves alone):
     lean (forward +), roll, up, fwd, side: the whole body          sq: squash (+) or stretch (-), keeping volume
     fat: rounder in the middle   tw: the body turned about its axis   hx, hz: the head nodded (down +), tilted
     hy: the head turned (absolute)   a0 a1, o0 o1, f0 f1: each arm raised (forward -), out to the side, the
     forearm folded (absolute; arm 0 the weapon arm); bal: both out; aE/oE/fE, aO/oO/fO: the eating hand, the
     other   ft, fty: the kicking foot out and up   seat, crouch: sat on the floor, crouched over it
     eye: open 1, shut 0, wide >1   lamp: the lamp set down (0..1) */
import * as THREE from "./three.js";
import { solveLegs } from "./gear.js";

const PI = Math.PI, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const sm = (k) => { k = clamp(k); return k * k * (3 - 2 * k); };
const decay = (u, r) => Math.exp(-u * r);
export const KICK = { THING: 0, AIR: 1, STRAIN: 2, OUCH: 3, HOLDS: 4, BROKEN: 5, SHATTER: 6, BOOM: 7, SPLASH: 8 };
const V = new THREE.Vector3(), V2 = new THREE.Vector3();
const reduceMotion = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ------------------------------------------------------------------ tracks
   keys: [time, { channel: value }, ease]: each channel goes from its last key to this one with this key's ease.
     io    eased both ends, the default          out   fast away, slowing into the pose (a snap)
     in    slow away, hitting the pose hard (a drop, a landing)   back  past the pose and back (overshoot)
     lin   even                                  hold  stays put, then jumps (a cut) */
const EASE = {
  io: sm, lin: (k) => k, out: (k) => 1 - (1 - k) ** 3, in: (k) => k * k * k, hold: (k) => (k >= 1 ? 1 : 0),
  back: (k) => { const c = 2.2; k -= 1; return 1 + (c + 1) * k * k * k + c * k * k; },
};
const REST0 = { eye: 1 };
function track(keys) {
  const C = {};
  for (const [t, P, e = "io"] of keys) for (const c in P) (C[c] ||= []).push([t, P[c], e]);
  for (const c in C) { const K = C[c].sort((a, b) => a[0] - b[0]); if (K[0][0] > 0) K.unshift([0, REST0[c] ?? 0, "io"]); }
  C.len = Math.max(...keys.map((k) => k[0]));
  return C;
}
function sample(C, u, out = {}) {
  for (const c in C) {
    if (c === "len") continue;
    const K = C[c]; let v = K[K.length - 1][1];
    for (let i = 1; i < K.length; i++) if (u < K[i][0]) { const a = K[i - 1], b = K[i]; v = a[1] + (b[1] - a[1]) * EASE[b[2]](clamp((u - a[0]) / Math.max(1e-4, b[0] - a[0]))); break; }
    out[c] = v;
  }
  return out;
}
const ABS = /^(?:[aof][01EO]|bal|hy|ft|fty|seat|crouch|eye|lamp|tw|fat)$/;
/* lay one pose over another: absolute channels taken over, the rest added */
function over(P, Q, w = 1) { for (const c in Q) P[c] = ABS.test(c) ? (P[c] ?? (REST0[c] ?? 0)) + (Q[c] - (P[c] ?? (REST0[c] ?? 0))) * w : (P[c] || 0) + Q[c] * w; return P; }

/* the pose at the moment the kick lands (motions.js "kick" at its impact): the acts that follow it start here */
const KICKED = { lean: -.58, fwd: .36, up: .1, sq: -.18, ft: .64, fty: .27, bal: 1.15, roll: .08 };

/* ---- the kick's aftermaths */
const JAR = track([
  [0, KICKED, "lin"],
  [.07, { lean: -.7, fwd: .1, up: .03, sq: .12, ft: .3, fty: .1, bal: 1.25, roll: 0 }, "out"],   // bounced back off it
  [.34, { lean: -.18, fwd: -.06, up: 0, sq: 0, ft: .04, fty: 0, bal: .4 }, "io"],
  [.7, { lean: 0, fwd: 0, ft: 0, bal: 0 }, "io"],
]);
const THROUGH = track([
  [0, KICKED, "lin"],
  [.09, { lean: .32, fwd: .3, up: 0, sq: .22, ft: .42, fty: 0, bal: .75, roll: 0 }, "out"],   // the weight crashes on through after the foot
  [.32, { lean: .05, fwd: .16, sq: -.1, up: .03, bal: .25, ft: .14 }, "io"],   // and straightens up, rather pleased
  [.5, { sq: -.06 }, "io"],
  [.75, { lean: 0, fwd: 0, sq: 0, up: 0, ft: 0, bal: 0 }, "io"],
]);
const OUCH = track([
  [0, KICKED, "lin"],
  [.24, { lean: -.5, up: .08, sq: -.14, ft: .62, fty: .26, bal: 1.1, roll: .06, eye: 1 }, "io"],   // frozen in it a beat: the news travelling up the leg
  [.34, { lean: .28, fwd: .1, up: .3, sq: -.28, ft: .27, fty: .2, bal: 0, a0: -.8, a1: -.8, o0: -.12, o1: -.12, hx: .42, eye: .08, roll: .14 }, "out"],   // YOW: straight up, clutching the foot
  [.5, { up: 0, sq: .24, side: .02 }, "in"], [.63, { up: .2, sq: -.1, roll: -.14, side: .1 }, "out"],   // and hopping about, a squash on each landing
  [.78, { up: 0, sq: .2 }, "in"], [.9, { up: .17, sq: -.08, roll: .14, side: -.05 }, "out"],
  [1.04, { up: 0, sq: .17 }, "in"], [1.15, { up: .12, sq: -.05, roll: -.1, side: .06 }, "out"],
  [1.28, { up: 0, sq: .12 }, "in"],
  [1.6, { lean: .12, fwd: 0, sq: 0, roll: 0, side: 0, ft: .06, fty: .06, a0: -.3, a1: -.3, o0: 0, o1: 0, hx: .2, eye: .6 }, "io"],
  [1.95, { lean: 0, ft: 0, fty: 0, a0: 0, a1: 0, hx: 0, eye: 1 }, "io"],
]);
const OUCH_DUST = [.5, .78, 1.04, 1.28];
const STRAIN = track([
  [0, KICKED, "lin"],
  [.16, { lean: -.7, fwd: .44, up: .12, sq: -.24, ft: .76, fty: .36, roll: .14 }, "out"],   // further than a leg goes
  [.3, { lean: -.3, roll: -.22, up: .02, ft: .42, fty: .1 }, "io"],   // and the balance gone: rocking, arms wheeling
  [.44, { lean: -.62, roll: .22, ft: .5, fty: .16 }, "io"],
  [.58, { lean: -.22, roll: -.12, ft: .2, fty: .05 }, "io"],
  [.72, { lean: .44, fwd: .05, sq: .22, up: 0, roll: .05, ft: .05, fty: 0, a0: .5, o0: .28, a1: -.2, o1: .4, hx: .38, eye: .12, bal: 0 }, "in"],   // SPROING: doubled over the pulled muscle
  [1.1, { lean: .38, sq: .17, eye: .12 }, "io"],
  [1.5, { lean: .12, sq: .04, roll: .08, a0: .25, hx: .15, eye: .7 }, "io"],
  [1.9, { lean: 0, sq: 0, roll: 0, fwd: 0, a0: 0, o0: 0, a1: 0, o1: 0, hx: 0, eye: 1, ft: 0 }, "io"],
]);
const WHIFF = track([
  [0, KICKED, "lin"],
  [.14, { lean: -.7, fwd: .42, ft: .72, fty: .32, roll: -.1 }, "out"],   // carried on past where it should have met something
  [.34, { lean: -.12, fwd: .12, roll: .17, ft: .1, fty: 0, bal: .65, up: 0, sq: .07 }, "io"],
  [.5, { roll: -.1, lean: .06, bal: .3, sq: -.02 }, "io"],
  [.66, { roll: .04, lean: 0, bal: 0, fwd: 0, sq: 0 }, "io"],
  [.82, { roll: 0 }, "io"],
]);

/* ---- sitting down and getting up */
const PLOP = [   // up a touch, gathering the robe, then down onto the floor all at once, squashed, and a little rebound
  [.1, { sq: -.07, up: .02, lean: .04 }, "out"],
  [.26, { seat: 1, sq: .26, up: 0, lean: -.06 }, "in"],
  [.38, { sq: -.07 }, "out"], [.5, { sq: .03 }, "io"], [.6, { sq: 0 }, "io"],
];
const STAND = track([[0, { seat: 1, sq: 0 }], [.1, { seat: 1, sq: .13 }, "io"], [.24, { seat: 0, sq: -.13, up: .05 }, "out"], [.36, { sq: .04, up: 0 }, "in"], [.44, { sq: 0 }, "io"]]);
const STARTLE = track([[0, { seat: 1, eye: 1 }], [.09, { seat: 0, sq: -.22, up: .09, eye: 1.4 }, "out"], [.3, { sq: .06, up: 0, eye: 1.25 }, "in"], [.6, { sq: 0, eye: 1 }, "io"]]);

/* ---- the meal: quick, on your feet, matter-of-fact (2026-12-14: the user found the comic versions grating; the
   kick works because it isn't a joke). The food goes up into the dark of the face and is gone, a still moment, the
   hand down. Off the floor: a stoop over it. Then how it tasted, quietly. */
const GULP_T = .4;
const GULP = track([   // a bite: the head goes quickly forward and comes back. The arms stay as they are (2026-12-14: a raised
  [.09, { hx: .26, lean: .04 }, "out"],   //   arm read static and unreal; no food in the hand either)
  [.17, { hx: .26, lean: .04 }, "hold"],
  [.34, { hx: 0, lean: 0 }, "io"],
]);
const SLURP = track([   // off the floor: a brief stoop over it, head down, and up again; arms left alone
  [.14, { lean: .42, sq: .06, hx: .3 }, "io"],
  [.24, { lean: .42, hx: .3 }, "hold"],
  [.4, { lean: 0, sq: 0, hx: 0 }, "io"],
]);
/* how it tasted: in the body, quietly. Nothing to laugh at: hunger down here is serious */
const TASTE = {
  good: track([[.3, { sq: .03, lean: .03, hx: .04 }, "io"], [.7, { sq: 0, lean: 0, hx: 0 }, "io"]]),   // a slow settle, like a breath out
  goodFloor: track([   // off the floor, in the open: a look to one side, then the other
    [.18, { hy: .5 }, "io"], [.5, { hy: .5 }, "hold"], [.68, { hy: -.42 }, "io"], [1.0, { hy: -.42 }, "hold"], [1.2, { hy: 0 }, "io"],
  ]),
  bad: track([[.12, { hx: -.12, lean: -.06, eye: .3 }, "io"], [.3, { hy: .42, hx: -.04 }, "io"], [.8, { hy: .42, hx: -.04, eye: .3 }, "hold"], [1.05, { hy: 0, hx: 0, lean: 0, eye: 1 }, "io"]]),   // a small recoil, the face turned away, held
  rotten: track([   // hunched over; one retch; slowly straightening
    [.25, { lean: .28, sq: .08, hx: .25, eye: .2 }, "io"],
    [.5, { lean: .38, sq: .13 }, "in"], [.64, { lean: .26, sq: .07 }, "out"],
    [1.1, { lean: .22, sq: .06, hx: .2 }, "io"],
    [1.55, { lean: 0, sq: 0, hx: 0, eye: 1 }, "io"],
  ]),
  full: track([[.4, { lean: -.06, sq: .03, eye: .7 }, "io"], [1.0, { lean: -.06 }, "hold"], [1.35, { lean: 0, sq: 0, eye: 1 }, "io"]]),   // a slight lean back
};
TASTE.choke = TASTE.rotten;
const tasteKey = (A) => { const T = TASTE[A.taste] ? A.taste : "good"; return T === "good" && A.floor ? "goodFloor" : T; };

/* ---- the rest */
const REST = track([
  ...PLOP,
  [.6, { a0: -.4, a1: -.4, o0: .2, o1: .2, f0: -.55, f1: -.55 }, "io"],
  [.5, { lamp: 0 }, "io"], [1.0, { lamp: 1 }, "io"],   // the lamp set down on the floor beside them
  [1.2, { sq: -.08, lean: -.13, hx: -.1 }, "io"],   // a long breath in
  [1.95, { sq: .11, lean: -.02, hx: .13 }, "io"],   // and out: everything drops
  [2.5, { sq: .05, hx: .08, lean: -.04 }, "io"],
]);
const DOZE_T = 5.2, DOZE = track([   // the head goes, slower and then faster; at the bottom it jerks up, eyes wide; and again
  [4.0, { hx: .62, lean: .1, sq: .05, eye: .05 }, "in"],
  [4.07, { hx: -.18, lean: -.06, up: .04, sq: -.1, eye: 1.3 }, "out"],
  [4.5, { hx: 0, lean: 0, up: 0, sq: 0, eye: 1 }, "io"],
]);
const LOOK_T = 4.4, LOOK = track([   // quick turns and held looks: that way, the other way, up
  [0, { hy: 0 }], [.18, { hy: .85, lean: .08 }, "out"], [1.1, { hy: .85 }, "hold"], [1.3, { hy: -.85 }, "out"], [2.3, { hy: -.85 }, "hold"],
  [2.45, { hy: .2, hx: -.18 }, "out"], [3.3, { hy: .2, hx: -.18 }, "hold"], [3.5, { hy: 0, hx: 0, lean: 0 }, "io"],
]);

/* ------------------------------------------------------------------ acts */
const KICK_ACTS = new Set(["jar", "through", "ouch", "strain", "whiff"]);
const SEATED = new Set(["rest"]);
export function startAct(w, e, kind, t, o = {}) {
  const was = e.act;
  if (was && was.kind === kind && (SEATED.has(kind) || kind === "eat") && was.end === undefined) { Object.assign(was, o); return was; }
  if (was) endAct(e, was);
  if (KICK_ACTS.has(kind) && e.lunge?.motion === "kick") e.lunge = null;   // the act takes over from the kick at its impact (KICKED)
  const A = e.act = Object.assign({ kind, t0: t }, o);
  if (SEATED.has(kind) || kind === "eat") seat(w, e, A);   // (a meal faces out too: the hood and the gulp are the show)
  return A;
}
/* which way to sit: out into the room, facing the camera if there's room to (a wall at the back to lean on) */
function seat(w, e, A) {
  const open = (dx, dy) => !w.isSolid(e.x + dx, e.y + dy);
  const dirs = [[0, 1], [1, 0], [-1, 0], [0, -1]];
  const d = dirs.find(([dx, dy]) => open(dx, dy) && !open(-dx, -dy)) || dirs.find(([dx, dy]) => open(dx, dy)) || [0, 1];
  A.faceT = Math.atan2(d[0], d[1]); A.wall = !open(-d[0], -d[1]);
  e.faceT = A.faceT;
}
export function endAct(e, A = e.act) {
  if (!A) return;
  const p = e.parts;
  if (A.morsel) { A.morsel.parent?.remove(A.morsel); A.morsel.geometry.dispose(); A.morsel.material.dispose(); A.morsel = null; }
  if (p.arms) p.arms.forEach((a) => { a.rotation.z = 0; });
  if (p.fores) p.fores.forEach((f, q) => { if (!p.hangs?.[q]) f.rotation.x = 0; });
  if (p.feet) p.feet.forEach((f) => { f.rotation.x = 0; });
  if (p.eyes) for (const o of p.eyes) o.scale.x = 1;
  if (e.inner) { e.inner.rotation.y = 0; e.inner.scale.set(1, 1, 1); }
  unsink(e);
  lampHome(e);
  if (e.act === A) e.act = null;
}

/* every frame, for the hero */
export function heroAct(w, e, t, dt) {
  const A = e.act; if (!A) return;
  // the hero is needed: a step, a blow, a hurt, the stairs. A sitting act gets up; the rest just stop
  const busy = (e.anim && !(A.kind === "ouch" || A.kind === "strain")) || (e.lunge && e.lunge.t0 > A.t0 + .05 && t >= e.lunge.t0) || w.trans || w.grave || w.fallT !== undefined;
  if (busy && A.end === undefined) A.end = t;
  if (reduceMotion && !SEATED.has(A.kind)) { endAct(e, A); return; }   // (the hops and wobbles are motion for its own sake)
  const u = t - A.t0; if (u < 0) return;
  const D = DEFS[A.kind]; if (!D) { endAct(e, A); return; }
  let P;
  if (A.end === undefined) {
    P = D.pose(w, e, A, u);
    if (u > D.dur(A)) { if (SEATED.has(A.kind)) A.end = t; else { done(w, e, A); return; } }
  }
  if (A.end !== undefined) {
    /* ending: the pose it had then lets go, and a sitter gets up (STAND), or jumps up (STARTLE: "You stop...") */
    const v = t - A.end, F = A.frozen ||= D.pose(w, e, A, A.end - A.t0), S = sample(A.startle ? STARTLE : STAND, v);
    const sat = Math.max(F.seat || 0, F.crouch || 0), f = 1 - sm(v / (A.startle ? .12 : .24));
    P = {};
    for (const c in F) P[c] = ABS.test(c) ? (REST0[c] ?? 0) + (F[c] - (REST0[c] ?? 0)) * f : F[c] * f;
    if (F.seat) P.seat = F.seat * S.seat;
    if (F.crouch) P.crouch = F.crouch * S.seat;
    P.sq = (P.sq || 0) + S.sq * (A.startle ? Math.max(sat, .5) : sat); P.up = (P.up || 0) + S.up * (A.startle ? Math.max(sat, .5) : sat);
    if (A.startle) P.eye = S.eye;
    if (v > (A.startle ? STARTLE.len : sat > .01 ? STAND.len : .25)) { done(w, e, A); return; }
  }
  pose(w, e, A, P, dt);
}
function done(w, e, A) { if (A.held) w.dropItem(A.held); endAct(e, A); }

/* ------------------------------------------------------------------ a pose onto the doll */
function pose(w, e, A, P, dt) {
  const g = e.group, p = e.parts, I = e.inner;
  // the eating hand and the other one
  if (A.hand !== undefined) for (const c of ["a", "o", "f"]) {
    if (P[c + "E"] !== undefined) { P[c + A.hand] = P[c + "E"]; delete P[c + "E"]; }
    if (P[c + "O"] !== undefined) { P[c + (1 - A.hand)] = P[c + "O"]; delete P[c + "O"]; }
  }
  const seatK = P.seat || 0, crouchK = P.crouch || 0;
  if (seatK > 0) sitBody(e, A, seatK);
  else if (crouchK > 0) crouchBody(e, crouchK);
  else if (e.sunk) unsink(e);
  const fx = Math.sin(e.face), fz = Math.cos(e.face), v = (c) => P[c] || 0;
  g.rotation.x += v("lean"); g.rotation.z += v("roll"); g.position.y += v("up");
  g.position.x += fx * v("fwd") + fz * v("side"); g.position.z += fz * v("fwd") - fx * v("side");
  const sq = v("sq"); g.scale.y *= 1 - sq; g.scale.x *= 1 + sq * .5; g.scale.z *= 1 + sq * .5;
  if (P.fat !== undefined) I.scale.set(1 + .15 * P.fat, 1 - .02 * P.fat, 1 + .15 * P.fat);
  if (P.tw !== undefined) I.rotation.y = P.tw;
  if (p.head) { p.head.rotation.x += v("hx"); p.head.rotation.z += v("hz"); if (P.hy !== undefined) p.head.rotation.y = P.hy; }
  const lampHand = lampInHand(e);
  if (p.arms) p.arms.forEach((a, q) => {
    if (q === 1 && lampHand && P.lamp !== undefined) return;   // (the lamp's arm: setLamp)
    if (P["a" + q] !== undefined) a.rotation.x = P["a" + q];
    const o = P["o" + q] ?? P.bal; if (o !== undefined) a.rotation.z = (q ? 1 : -1) * o;   // (arm 0 is on the -x side: out is -z)
    const fo = p.fores?.[q]; if (fo && P["f" + q] !== undefined) fo.rotation.x = P["f" + q];
  });
  if (p.feet && (P.ft !== undefined || P.fty !== undefined)) { const f = p.feet[0]; f.position.z = .02 + v("ft") + (seatK ? .26 * seatK : 0); f.position.y = v("fty") + (seatK ? .02 * seatK : 0); solveLegs(p); }
  if (p.eyes && P.eye !== undefined) for (const o of p.eyes) { if (P.eye < 1) { o.scale.y = Math.min(o.scale.y, Math.max(.08, P.eye)); o.scale.x = 1; } else { o.scale.y *= P.eye; o.scale.x = P.eye; } }
  if (P.lamp !== undefined) setLamp(e, P.lamp, seatK);
  else lampToHand(e);
}

/* the body down onto the floor, the way a peg doll can: the robe settles and spreads (the body cone shorter and
   broader), the head and arms come down with its top, the feet stick out in front from under the hem; against a
   wall if there's one at the back. Legs that show (a shirt) bend instead: the hips go down, the knees come up */
function sitBody(e, A, k) {
  const g = e.group, p = e.parts;
  sink(e, k, .3);
  if (A.wall) { const fx = Math.sin(e.face), fz = Math.cos(e.face); g.position.x -= fx * .14 * k; g.position.z -= fz * .14 * k; g.rotation.x -= .12 * k; }
  if (p.feet) { p.feet.forEach((f, q) => { f.position.z += (.26 + .02 * q) * k; f.position.x += (q ? .02 : -.02) * k; f.position.y += .02 * k; f.rotation.x = -.6 * k; }); solveLegs(p); }
}
function crouchBody(e, k) {
  const p = e.parts;
  sink(e, k, .26);
  if (p.feet) { p.feet.forEach((f, q) => { f.position.z += (.04 + .03 * q) * k; f.position.x += (q ? .03 : -.03) * k; }); solveLegs(p); }
}
const SINKS = ["head", "cape"];
function sink(e, k, d) {
  const p = e.parts, I = e.inner;
  if (p.legs2) { I.position.y -= .15 * k; e.sunk = true; return; }
  const H = .68, drop = H * d * k;
  if (p.torso) { p.torso.scale.y *= 1 - d * k; p.torso.scale.x *= 1 + .16 * k; p.torso.scale.z *= 1 + .16 * k; }
  for (const n of SINKS) { const o = p[n]; if (!o) continue; const h = o.userData.home0 ??= o.position.y; o.position.y = h - drop; }
  if (p.cape) p.cape.scale.y = 1 - drop / .62;   // (a cloak hangs shorter from lower shoulders)
  if (p.arms) p.arms.forEach((a) => { const h = a.userData.home0 ??= a.position.y; a.position.y = h - drop; });
  if (p.pivot && !lampInHand(e)) { const pv = p.pivot, h = pv.userData.belt0 ??= pv.position.y; pv.position.y = h - drop * .6; }   // (a lamp on the belt comes down with the belt)
  e.sunk = true;
}
function unsink(e) {
  if (!e.sunk) return; e.sunk = false;
  const p = e.parts;
  for (const n of SINKS) { const o = p[n]; if (o && o.userData.home0 !== undefined) o.position.y = o.userData.home0; }
  if (p.cape) p.cape.scale.y = 1;
  if (p.arms) p.arms.forEach((a) => { if (a.userData.home0 !== undefined) a.position.y = a.userData.home0; });
  if (p.pivot && p.pivot.userData.belt0 !== undefined && !lampInHand(e)) p.pivot.position.y = p.pivot.userData.belt0;
}

/* ------------------------------------------------------------------ each act's pose at u seconds in */
const DEFS = {
  jar: {
    dur: () => JAR.len,
    pose(w, e, A, u) {
      const P = sample(JAR, u), r = Math.max(0, u - .07);
      if (u > .07) { P.roll = (P.roll || 0) + .09 * Math.sin(r * 32) * decay(r, 6); P.sq = (P.sq || 0) + .04 * Math.sin(r * 38) * decay(r, 7); }   // ringing like a struck bell
      if (u > .42) { const s = u - .42; P.hy = .35 * Math.sin(s * 22) * decay(s, 5); }   // a shake of the head
      return P;
    },
  },
  through: { dur: () => THROUGH.len, pose: (w, e, A, u) => sample(THROUGH, u) },
  whiff: { dur: () => WHIFF.len, pose: (w, e, A, u) => sample(WHIFF, u) },
  ouch: {
    dur: () => OUCH.len,
    pose(w, e, A, u) {
      const P = sample(OUCH, u);
      for (const q of OUCH_DUST) if (u >= q && !(A.dust > q)) { A.dust = q; grit(w, e.dx, e.dz, 4, [.5, .48, .44], .55); }   // a little floor dust off each landing
      return P;
    },
  },
  strain: {
    dur: () => STRAIN.len,
    pose(w, e, A, u) {
      const P = sample(STRAIN, u), wk = sm((u - .14) / .08) * (1 - sm((u - .6) / .1));
      if (wk > 0) { const s = u * 17; P.a0 = (P.a0 || 0) * (1 - wk) - (s % (PI * 2)) * wk; P.a1 = (P.a1 || 0) * (1 - wk) - ((s + PI) % (PI * 2)) * wk; P.o0 = .5 * wk + (P.o0 ?? P.bal ?? 0) * (1 - wk); P.o1 = .5 * wk + (P.o1 ?? P.bal ?? 0) * (1 - wk); }   // arms wheeling
      return P;
    },
  },
  eat: {
    dur: (A) => A.lead + A.n * GULP_T + (A.stopped ? 0 : TASTE[tasteKey(A)].len + .1),
    pose(w, e, A, u) {
      const T = tasteKey(A), m = u - A.lead, n = A.n;
      let P = {}, gk = -1, ga = 0;
      if (m >= 0) { gk = Math.min(n - 1, Math.floor(m / GULP_T)); ga = m - gk * GULP_T; }
      if (gk >= 0 && (gk < n - 1 || ga < GULP_T)) P = sample(A.floor ? SLURP : GULP, Math.min(ga, GULP_T));
      // the food: gone into the hood at the snap; a corpse on the floor goes down in slurps, the last one all of it
      const snapAt = A.floor ? .2 : .12, eaten = gk < 0 ? 0 : gk + (ga >= snapAt ? 1 : 0);
      if (A.morsel) {   // (a bite off it each gulp, the last of it at the last): it leaves the hand at the top and pops into the hood
        const M = A.morsel; M.visible = eaten < n; M.scale.setScalar(Math.max(.4, 1 - eaten / n));
        const k = !A.floor && gk >= 0 && ga > .1 && ga < snapAt ? sm((ga - .1) / (snapAt - .1)) : 0;
        if (k > 0 && e.parts.head) {
          const hd = e.parts.head; M.position.set(0, .045, .015); M.updateMatrixWorld(); M.getWorldPosition(V);
          const mouth = hd.localToWorld(V2.set(0, -.01, .09)), at = V.lerp(mouth, k);
          M.position.copy(M.parent.worldToLocal(at));
        } else M.position.set(0, .045, .015);
      }
      if (A.held) {
        const g = A.held.group, h0 = A.heldY ??= g.position.y, s0 = 1 - eaten / n;
        const lift = gk >= 0 && ga > .16 && ga < .34 ? Math.sin(PI * (ga - .16) / .18) : 0;
        if (eaten >= n && gk === n - 1) { const k = clamp((ga - snapAt) / .12); g.scale.setScalar(Math.max(.001, (1 / n) * (1 - k))); g.position.y = h0 + .2 * k; }
        else { g.scale.setScalar(Math.max(.001, s0)); g.position.y = h0 + .05 * lift; }
      }
      // how it tasted
      const after = m - n * GULP_T;
      if (after > 0 && !A.stopped) {
        over(P, sample(TASTE[T], after));
      }
      return P;
    },
  },
  rest: {
    dur: () => Infinity,
    pose(w, e, A, u) {
      const P = sample(REST, u);
      if (u > 2.5) P.sq += .03 * Math.sin((u - 2.5) * 1.4);   // breathing, slow and deep
      if (A.search) { if (u > 1) over(P, sample(LOOK, (u - 1) % LOOK_T)); }
      else if (u > 3) over(P, sample(DOZE, (u - 3) % DOZE_T));
      return P;
    },
  },
};

/* ------------------------------------------------------------------ what hangs off the body trails it
   The hood's point and a cloak swing on a spring driven by how fast the body leans and rises: they lag behind a
   snap and flop past a stop. Only while something is moving the body (an act, a blow); then it settles out. */
export function overlap(e, dt, on) {
  const S = e.ovl ||= { x: 0, v: 0, lean: 0, up: 0 }, g = e.group, p = e.parts;
  if (!(dt > 0)) return;
  const dl = (g.rotation.x - S.lean) / dt, du = (g.position.y - S.up) / dt; S.lean = g.rotation.x; S.up = g.position.y;
  const drive = on ? clamp(-dl * .9 + du * 2.2, -14, 14) : 0;
  S.v += (-S.x * 160 - S.v * 9 + drive * 12) * dt; S.x += S.v * dt; S.x = clamp(S.x, -.9, .9);
  if (Math.abs(S.x) < 1e-4 && !on) return;
  if (p.hoodTip) p.hoodTip.rotation.x += S.x;
  if (p.cape) p.cape.rotation.x = Math.max(0, -S.x * .14);   // (the cloth cape, cloak.js: it trails on its own)
}

/* the food in the hand: a small lump in its colour, at the mitten's tip */
export function morselFor(e, A, color) {
  const hand = e.parts.hands?.[A.hand ?? 0]; if (!hand) return;
  const c = new THREE.Color(color || "#8a6a44").multiplyScalar(.8);
  const m = new THREE.Mesh(new THREE.DodecahedronGeometry(.042, 0), new THREE.MeshStandardMaterial({ color: c, roughness: .8 }));
  m.position.set(0, .045, .015); m.scale.setScalar(1); m.castShadow = false;
  hand.add(m); A.morsel = m;
  A.crumbC = [c.r * .9, c.g * .9, c.b * .9];
}

/* the lamp in a hand follows that hand; set down (rest), it goes to the floor beside them, the arm reaching down
   with it and coming back to the lap. While a blow flings the arms out (a kick's balance) it goes with its hand
   too; otherwise it hangs where it was built to (world3d, every frame there's no act) */
export function lampWithHand(e, on) { if (on) lampToHand(e); else lampHome(e); }
function lampInHand(e) { return !!(e.parts.pivot && e.parts.lamp && !e.parts.lampOnBelt && e.parts.hangs && !e.parts.hangs[1]); }
function setLamp(e, k, seatK) {
  const p = e.parts; if (!lampInHand(e)) return;
  const pv = p.pivot, h = pv.userData.home || (pv.userData.home = pv.position.clone());
  pv.position.set(h.x + .1 * k, h.y + (.17 - h.y) * k, h.z + .1 * k);
  const a = p.arms[1], reach = Math.sin(PI * clamp(k));   // (reaching down with it, then back to the lap)
  a.rotation.x = -.4 * seatK + .55 * reach; a.rotation.z = .2 * seatK + .2 * reach;
  if (p.fores?.[1]) p.fores[1].rotation.x = -.55 * seatK * (1 - reach);
}
function lampToHand(e) {
  const p = e.parts; if (!lampInHand(e) || !p.hands?.[1]) return;
  const pv = p.pivot; pv.userData.home ||= pv.position.clone();
  p.hands[1].getWorldPosition(V); pv.parent.worldToLocal(V);
  pv.position.set(V.x, V.y - .02, V.z);
}
function lampHome(e) {
  const pv = e.parts?.pivot; if (!pv?.userData.home) return;
  pv.position.copy(pv.userData.home);
}

/* ------------------------------------------------------------------ what NetHack says about a meal */
export function tasteOf(s) {
  if (/^You choke over /.test(s)) return "choke";
  if (/Rotten food!|^Ulch.*(?:rotten|tainted)|^You feel (?:rather light headed|deathly sick)/.test(s)) return "rotten";
  if (/having a hard time getting all of it down|^You're finally finished\./.test(s)) return "full";
  if (/tastes terrible|^Ulch|^Blecch|^Yak|is (?:very )?(?:bitter|stale|disgusting)|^You feel guilty|^Bleah|tastes like (?:a )?(?:rotten|slime)/.test(s)) return "bad";
  if (/is delicious|^Yum|hit the spot|^Delicious!|tastes (?:okay|great|good)|^Core dumped|is (?:bland|okay)|^You finish eating|^That (?:food|meal) really/.test(s)) return "good";
  return null;
}
const RANK = { good: 1, bad: 2, full: 3, rotten: 4, choke: 5 };
export function tasted(A, s) { const T = tasteOf(s); if (T && (RANK[T] || 0) > (RANK[A.taste] || 0)) A.taste = T; return T; }

/* ------------------------------------------------------------------ the kick lands
   The hero's foot meets the square at impact (motions.js "kick"); what happens there is NetHack's outcome. */
export function kickFx(w, x, y, oc, at, imp) {
  const P = w.P, hit = at + imp;
  w.kickImpAt = hit;
  const dx = x - P.x, dy = y - P.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uz = dy / L;
  const fx = P.x + .5 + ux * .55, fz = P.y + .5 + uz * .55;   // where the foot lands: the near side of the square
  const p = w.propAt(x, y), door = p && p.key.startsWith("door") ? p : null;
  const sd = Math.random() < .5 ? -1 : 1;
  switch (oc) {
    case KICK.HOLDS:   // it held: the door jumps in its frame, dust sifts off the lintel, and you come off it
      w.stopAt(hit, .09);
      w.later(hit, () => { grit(w, fx, fz, 7, [.5, .46, .4], 1); if (door) door.rattle = w.clock(); lintelDust(w, x, y, ux, uz, 14); startAct(w, P, "jar", w.clock()); });
      break;
    case KICK.BROKEN: case KICK.SHATTER: case KICK.BOOM: {   // it gave
      w.stopAt(hit, oc === KICK.BROKEN ? .12 : .15);
      const leaf = door ? tearLeaf(w, door) : null;
      w.later(hit, () => {
        const t = w.clock();
        if (leaf) (oc === KICK.BROKEN ? flingLeaf : burstLeaf)(w, leaf, ux, uz, t, oc === KICK.BOOM);
        splinters(w, x + .5 - ux * .4, y + .5 - uz * .4, ux, uz, oc === KICK.BROKEN ? 16 : 34, oc === KICK.BOOM);
        lintelDust(w, x, y, ux, uz, 22);
        w.puff(x, y, oc === KICK.BOOM ? 1.3 : oc === KICK.SHATTER ? .85 : .55, 1);
        if (oc === KICK.BOOM) { w.flash(x + .5, .5, y + .5, "#ffc27a", 2.4, .35, 1); w.flash(x + .5, .5, y + .5, "#fff1d6", 1, .12, 1); }
        w.punch = { t, k: oc === KICK.BROKEN ? .4 : .55, x: x + .5, z: y + .5 };
        startAct(w, P, oc === KICK.BOOM ? "jar" : "through", t);
      });
      break;
    }
    case KICK.OUCH:   // stone: no give at all
      w.stopAt(hit, .1);
      w.later(hit, () => { grit(w, fx, fz, 6, [.52, .5, .47], .8); startAct(w, P, "ouch", w.clock(), { sd }); });
      break;
    case KICK.STRAIN: w.later(hit, () => startAct(w, P, "strain", w.clock())); break;
    case KICK.AIR: w.later(hit, () => startAct(w, P, "whiff", w.clock())); break;
    case KICK.SPLASH: w.later(hit, () => { splash(w, x + .5 - ux * .3, y + .5 - uz * .3, ux, uz); startAct(w, P, "whiff", w.clock()); }); break;
    default: w.stopAt(hit, .05); w.later(hit, () => { grit(w, fx, fz, 6, [.5, .46, .4], .7); startAct(w, P, "jar", w.clock()); });
  }
}
/* grit off the floor where something struck it */
function grit(w, x, z, n, c, sp = 1) {
  const L = w.bitList; if (!L) return; const R = Math.random;
  for (let q = 0; q < n; q++) { const a = R() * PI * 2, v = (.3 + R() * .8) * sp; L.push({ x, y: .04, z, vx: Math.cos(a) * v, vy: .5 + R() * 1.1 * sp, vz: Math.sin(a) * v, g: 7, drag: 1.2, life: .45 + R() * .35, age: 0, c: c.map((q2) => q2 * (.85 + R() * .3)), add: false, sz: R() < .6 ? 1 : 2 }); }
}
/* dust shaken off the top of a doorway: it sifts down, slowly, along the lintel */
function lintelDust(w, x, y, ux, uz, n) {
  const L = w.bitList; if (!L) return; const R = Math.random, horiz = Math.abs(uz) > Math.abs(ux);
  for (let q = 0; q < n; q++) {
    const s = (R() - .5) * .8;
    L.push({ x: x + .5 + (horiz ? s : (R() - .5) * .2), y: .9 + R() * .12, z: y + .5 + (horiz ? (R() - .5) * .2 : s), vx: (R() - .5) * .1 + ux * .15, vy: -.05 - R() * .15, vz: (R() - .5) * .1 + uz * .15, g: .9, drag: 2.2, life: .9 + R() * .9, age: 0, c: [.62, .6, .56], add: false, sz: 1 });
  }
}
/* splinters of the door: pale where they broke, dark where they were painted by years of hands */
function splinters(w, x, z, ux, uz, n, boom) {
  const L = w.bitList; if (!L) return; const R = Math.random;
  for (let q = 0; q < n; q++) {
    const a = boom ? R() * PI * 2 : Math.atan2(uz, ux) + (R() - .5) * 1.8, v = (boom ? 2.4 : 1.6) * (.4 + R());
    const pale = R() < .4, c = pale ? [.62, .5, .34] : [.3, .21, .13];
    L.push({ x, y: .25 + R() * .55, z, vx: Math.cos(a) * v, vy: .4 + R() * 1.6, vz: Math.sin(a) * v, g: 8, drag: .8, life: .8 + R() * .6, age: 0, c, add: false, sz: R() < .5 ? 2 : 1 });
  }
}
/* water kicked up out of a pool */
export function splash(w, x, z, ux, uz) {
  const L = w.bitList; if (!L) return; const R = Math.random;
  for (let q = 0; q < 26; q++) { const a = Math.atan2(uz, ux) + (R() - .5) * 2.2, v = .6 + R() * 1.4; L.push({ x, y: .05, z, vx: Math.cos(a) * v, vy: 1 + R() * 1.8, vz: Math.sin(a) * v, g: 8, drag: .6, life: .5 + R() * .4, age: 0, c: [.75, .82, .9], add: true, sz: R() < .5 ? 1 : 2 }); }
}

/* the leaf of a door that gave: taken off the frame now (the frame is rebuilt as a broken door), held where it
   was until the foot arrives. It turns about its own middle, not the hinge */
function tearLeaf(w, door) {
  const pv = door.pivot; if (!pv) return null;
  door.pivot = null;   // the frame's swing no longer moves it
  const box = new THREE.Box3().setFromObject(pv), c = box.getCenter(new THREE.Vector3());
  const h = new THREE.Group(); h.position.copy(c); w.scene.add(h); h.attach(pv);
  return { h, pv, uSelf: door.uSelf, mats: matsOf(pv), half: (box.max.y - box.min.y) / 2 };
}
function matsOf(o) { const m = new Set(); o.traverse((q) => { if (q.isMesh) (Array.isArray(q.material) ? q.material : [q.material]).forEach((x) => m.add(x)); }); return [...m]; }
/* crashed open: torn off its hinges, it falls flat into the room, slaps down, lies a moment, and is gone */
function flingLeaf(w, leaf, ux, uz, t) {
  const ax = new THREE.Vector3(uz, 0, -ux).normalize();   // falls forward, away from you
  (w.debris ||= []).push({ ...leaf, t0: t, vx: ux * 2.4, vy: 1.1, vz: uz * 2.4, ax, turn: 0, spin: (Math.random() - .5) * 1.2, land: null });
}
/* shattered: it goes to pieces where it stands, the planks flying */
function burstLeaf(w, leaf, ux, uz, t, boom) {
  const R = Math.random, base = leaf.h.position.clone(), mat = leaf.mats[0];
  w.scene.remove(leaf.h); leaf.h.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  for (let q = 0; q < (boom ? 7 : 5); q++) {
    const g = new THREE.Mesh(new THREE.BoxGeometry(.13 + R() * .06, .3 + R() * .4, .045), mat);
    const h = new THREE.Group(); h.add(g); h.position.set(base.x + (R() - .5) * .5, .2 + R() * .6, base.z + (R() - .5) * .5); h.rotation.set(R() * PI, R() * PI, R() * PI); w.scene.add(h);
    const a = (boom ? R() * PI * 2 : Math.atan2(uz, ux) + (R() - .5) * 1.4), v = (boom ? 2.6 : 1.8) * (.5 + R() * .7);
    (w.debris ||= []).push({ h, pv: g, plank: true, uSelf: leaf.uSelf, half: .03, t0: t, vx: Math.cos(a) * v, vy: .8 + R() * 1.6, vz: Math.sin(a) * v, ax: new THREE.Vector3(R() - .5, R() - .5, R() - .5).normalize(), w: 6 + R() * 8, land: null });
  }
}
/* every frame: what's flying falls, lands, lies a moment and goes */
export function updateDebris(w, t, dt) {
  const D = w.debris; if (!D?.length) return;
  w.debris = D.filter((d) => {
    const u = t - d.t0;
    if (!d.land) {
      d.vy -= 9.8 * dt; d.h.position.x += d.vx * dt; d.h.position.y += d.vy * dt; d.h.position.z += d.vz * dt;
      if (d.plank) d.h.rotateOnWorldAxis(d.ax, d.w * dt);
      else {   // the leaf: turning flat as it falls, a little twist
        const want = Math.min(PI / 2, d.turn + 4.2 * dt), step = want - d.turn; d.turn = want;
        d.h.rotateOnWorldAxis(d.ax, step); d.h.rotateOnWorldAxis(UPV, d.spin * dt);
      }
      const floor = d.plank ? .03 : (d.turn >= PI / 2 - .01 ? .05 : d.half * Math.cos(d.turn) + .03);
      if (d.h.position.y <= floor || w.isSolid(Math.floor(d.h.position.x), Math.floor(d.h.position.z))) {
        if (w.isSolid(Math.floor(d.h.position.x), Math.floor(d.h.position.z))) { d.h.position.x -= d.vx * dt * 2; d.h.position.z -= d.vz * dt * 2; }
        d.h.position.y = Math.max(d.h.position.y, floor);
        if (!d.plank && d.turn < PI / 2 - .01) d.h.rotateOnWorldAxis(d.ax, PI / 2 - d.turn), d.turn = PI / 2;
        d.land = t;
        const fx = d.h.position.x, fz = d.h.position.z;
        if (!d.plank) { w.puff(Math.floor(fx), Math.floor(fz), .8, 0); grit(w, fx, fz, 12, [.55, .52, .48], 1.2); w.stopAt(t, .04); }
        else grit(w, fx, fz, 2, [.4, .3, .2], .5);
      }
      return true;
    }
    const lu = t - d.land, lie = d.plank ? .45 : .6, go = .4;
    if (lu < .12 && !d.plank) d.h.position.y = .05 + Math.sin(PI * lu / .12) * .025;   // a little bounce off the floor
    if (lu > lie && d.uSelf) d.uSelf.value = 1 - clamp((lu - lie) / go);   // gone the way things go out of sight here
    if (lu > lie + go || u > 6) { w.scene.remove(d.h); d.h.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); return false; }
    return true;
  });
}
const UPV = new THREE.Vector3(0, 1, 0);
