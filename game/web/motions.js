import { solveLegs } from "./gear.js";
/* How a blow is struck.

   Patch 0012 tells the view what kind of attack each melee hit or miss was: the attack type
   (bite, claw, sting, weapon...) and, for a weapon, its skill (dagger, long sword, mace...). Each
   kind gets a motion: a wind-up, a strike that lands on the moment of impact, a short hold, and a
   recovery. The hero's motions move the cone's arms and the weapon in them; a monster's move its
   whole body (bodies carry no gear, so a goblin's sword is in how it moves, not in its hand).

   A motion is three poses, rest, wind-up (W) and strike (S), over channels (beats below, at poseAt):
     ax, az   the striking arm's pitch (negative raises it forward and up) and its sideways swing
     wr       the wrist: the weapon turning in the hand (positive tips it toward the target)
     tw       the torso's twist          lean, roll   the whole body's tilt forward and sideways
     fwd, side, up   the body's shift toward the target, across it, and up
     sq       squash at the moment of impact (scale y down, x and z out)
     foot, fy a kick: the leading foot forward, and lifted  bal   both arms out to the sides, for balance
   Nothing here touches game state; it only reads the record's packed style. */

// the record's last int (patch 0012)
export const AT = { CLAW: 1, BITE: 2, KICK: 3, BUTT: 4, TUCH: 5, STNG: 6, HUGS: 7, SPIT: 10, ENGL: 11, BREA: 12, EXPL: 13, BOOM: 14, GAZE: 15, TENT: 16, WEAP: 254, MAGC: 255 };
export function unpack(style) {
  return { at: style & 255, skill: (style >>> 8) & 255, thing: !!(style & (1 << 16)), martial: !!(style & (1 << 17)), two: !!(style & (1 << 18)) };
}

// weapon skills (include/skills.h) by how they're swung
const SKILL_FAMILY = {
  1: "thrust", 2: "thrust", 3: "chop", 4: "chop", 5: "thrust", 6: "slash", 7: "slash", 8: "great", 9: "slash",
  10: "smash", 11: "smash", 12: "smash", 13: "flail", 14: "smash", 15: "staff", 16: "reach", 17: "reach", 18: "reach",
  19: "reach", 20: "bash", 21: "bash", 22: "bash", 23: "thrust", 24: "thrust", 25: "bash", 26: "whip", 27: "thrust",
};

/* ------------------------------------------------------------------ the motions
   imp: seconds from the start to the impact; dur: the whole motion. Poses not given are rest. */
const M = {
  // ---- the hero, armed
  slash:  { imp: .15, dur: .4,  W: { ax: -2.3, az: -.7, wr: -.2, tw: .5, lean: -.07, fwd: -.04 },  S: { ax: -1.3, az: .8, wr: 2.2, tw: -.5, lean: .14, fwd: .3 } },
  great:  { imp: .2,  dur: .5,  W: { ax: -2.7, az: -.5, wr: -.3, tw: .65, lean: -.12, fwd: -.06, up: .03 }, S: { ax: -1.15, az: .95, wr: 2.1, tw: -.6, lean: .2, fwd: .34, sq: .08 } },
  // a blow lands with the weapon level at the foe, not still raised: checked side on in wardrobe.html
  // (wardrobe.turn(Math.PI / 2), wardrobe.imp = 1). Thrust and reach keep the point level wind-up and strike
  // alike, so the blow is driven straight in and never reads as a chop. The whip's lash hangs from the grip,
  // so it lands with little wrist: flung out forward, not hanging at the hero's side.
  thrust: { imp: .13, dur: .36, W: { ax: -1.05, az: -.15, wr: 2.1, tw: .3, lean: -.06, fwd: -.09 }, S: { ax: -1.6, az: .1, wr: 2.4, tw: -.18, lean: .16, fwd: .42 } },
  reach:  { imp: .19, dur: .48, W: { ax: -1.0, az: -.1, wr: 2.3, tw: .4, lean: -.1, fwd: -.15 },  S: { ax: -1.6, az: .05, wr: 2.45, tw: -.12, lean: .2, fwd: .52 } },
  chop:   { imp: .17, dur: .42, W: { ax: -2.9, az: -.2, wr: -.3, lean: -.12, up: .05, fwd: -.03 }, S: { ax: -.5, az: .2, wr: 1.0, lean: .24, fwd: .3, sq: .12 } },
  smash:  { imp: .17, dur: .42, W: { ax: -2.8, az: -.35, wr: -.3, tw: .25, lean: -.1, up: .04 },  S: { ax: -.55, az: .3, wr: .95, tw: -.15, lean: .22, fwd: .3, sq: .1 } },
  flail:  { imp: .19, dur: .45, W: { ax: -2.6, az: -.9, wr: -.2, tw: .55, lean: -.06 },           S: { ax: -1.1, az: .9, wr: 1.4, tw: -.55, lean: .18, fwd: .3, sq: .07 } },
  staff:  { imp: .15, dur: .42, W: { ax: -1.3, az: -.9, wr: 1.0, tw: .85, lean: -.04 },            S: { ax: -1.25, az: .9, wr: 1.75, tw: -.85, lean: .12, fwd: .28 } },
  // the whip: drawn back high over the shoulder, the arm thrown forward and stopped dead so the loop runs on
  // down the lash (lash.js) and cracks at the foe; the arm finishes low
  whip:   { imp: .27, dur: .62, W: { ax: -3.0, az: -.35, wr: -.6, tw: .45, lean: -.12, fwd: -.08 }, S: { ax: -1.0, az: .12, wr: .3, tw: -.25, lean: .14, fwd: .14 } },
  // a grappling hook cast (lash.js castAt): the arm held up a long while as the hook whirls, then thrown out at the spot
  grapple: { imp: .62, dur: 1.0, ant: .84, W: { ax: -3.0, az: -.55, wr: -.5, tw: .45, lean: -.1, fwd: -.06 }, S: { ax: -1.45, az: .1, wr: .35, tw: -.3, lean: .16, fwd: .14 } },
  // and a heave on its rope: reached out along it, then hauled back with the weight thrown onto the heels
  tug:    { imp: .14, dur: .5, ant: .5, W: { ax: -1.5, lean: .12, fwd: .08 }, S: { ax: -.4, az: .25, tw: .35, lean: -.26, fwd: -.14, sq: -.05 }, ov: .1 },
  bash:   { imp: .13, dur: .36, W: { ax: -2.0, az: -.3, wr: -.2, tw: .2, lean: -.06 },            S: { ax: -.8, az: .3, wr: .85, tw: -.15, lean: .14, fwd: .26 } },
  // ---- the hero, empty-handed
  punch:  { imp: .09, dur: .3,  W: { ax: -.55, az: -.1, tw: .35, lean: -.04, fwd: -.04 },         S: { ax: -1.6, az: .05, tw: -.35, lean: .12, fwd: .3 } },
  /* a kick: the weight gathered onto the back foot, crouched, the arms coming out for balance; then the body thrown
     back as the foot shoots out from under the hem at shin height, a little hop off the standing foot */
  kick:   { imp: .22, dur: .5, ant: .84, W: { lean: .26, fwd: -.16, sq: .22, foot: -.06, fy: .18, bal: .55, roll: -.05 }, S: { lean: -.58, fwd: .36, up: .1, sq: -.18, foot: .64, bal: 1.15, roll: .08 }, ov: .05 },   // (a long, low gather and a whip-crack strike: ant)
  // ---- monsters: the whole body
  bite:   { imp: .11, dur: .33,  W: { lean: -.14, fwd: -.07 },                                      S: { lean: .28, fwd: .36, up: -.02 } },
  claw:   { imp: .12, dur: .34, W: { roll: -.22, side: -.06, lean: -.05 },                         S: { roll: .26, side: .08, lean: .12, fwd: .3 } },
  mkick:  { imp: .12, dur: .36, W: { lean: -.22, up: .06, fwd: -.05 },                             S: { lean: .06, fwd: .26, up: .02 } },
  butt:   { imp: .13, dur: .4,  W: { lean: .3, fwd: -.14 },                                        S: { lean: .34, fwd: .46, sq: .12 } },
  touch:  { imp: .16, dur: .42, W: { lean: -.03, fwd: .03 },                                       S: { lean: .1, fwd: .24 } },
  sting:  { imp: .14, dur: .4,  W: { lean: -.28, up: .12, fwd: -.05 },                             S: { lean: .36, up: .02, fwd: .32 } },
  hug:    { imp: .13, dur: .46, W: { lean: -.06, fwd: -.04, sq: -.06 },                            S: { lean: .1, fwd: .4, sq: .14 } },
  tent:   { imp: .12, dur: .4,  W: { roll: .16, lean: -.08 },                                      S: { roll: -.16, lean: .2, fwd: .32 } },
  engulf: { imp: .15, dur: .45, W: { sq: -.1, up: .04, fwd: -.04 },                               S: { sq: .18, fwd: .5 } },
  mslash: { imp: .14, dur: .38, W: { roll: -.26, lean: -.08, side: -.05 },                         S: { roll: .3, lean: .16, side: .07, fwd: .32 } },
  mthrust:{ imp: .12, dur: .34, W: { lean: -.08, fwd: -.08 },                                      S: { lean: .16, fwd: .42 } },
  msmash: { imp: .15, dur: .4,  W: { lean: -.18, up: .1 },                                         S: { lean: .3, fwd: .3, sq: .12 } },
  lunge:  { imp: .11, dur: .28, W: { fwd: -.03 },                                                  S: { fwd: .3, lean: .08 } },
  // ---- magic (patch 0017): a spell is gathered, rising, and loosed; "point" is a curse with no magic in it
  cast:   { imp: .32, dur: .7,  W: { up: .07, lean: -.14, sq: -.05 },                              S: { lean: .12, fwd: .18, up: .02 } },
  point:  { imp: .18, dur: .45, W: { lean: -.06, fwd: -.02 },                                      S: { lean: .08, fwd: .12 } },
  hcast:  { imp: .28, dur: .62, W: { ax: -2.75, az: -.2, wr: 0, tw: .2, lean: -.1, up: .03 },      S: { ax: -1.45, az: .1, wr: .4, tw: -.15, lean: .12, fwd: .2 } },
  // ---- a yellow light, a sphere: it swells and shivers, and bursts at the impact (world3d hides it there)
  burst:  { imp: .42, dur: .46, W: { up: .04 },                                                    S: { up: .1 }, ov: 0, raw: true },
  // ---- by body (forBody): the same attack, struck the way that body would strike it
  // a four-legged thing crouches, then springs: off the ground, stretched out, forepaws first
  pounce: { imp: .16, dur: .46, W: { lean: -.12, fwd: -.1, sq: .14, up: -.01 },                   S: { lean: .2, fwd: .5, up: .07, sq: -.12 } },
  // a bird draws its head up and back, then drives the beak down
  tsting: { imp: .15, dur: .44, W: { lean: -.05, fwd: -.05 },                                      S: { lean: .05, fwd: .16 } },   // a scorpion's: the body stays flat, the tail does it
  pinch:  { imp: .11, dur: .34, W: { lean: -.08, fwd: -.05, up: .01 },                             S: { lean: .1, fwd: .3 } },
  peck:   { imp: .09, dur: .3,  W: { lean: -.22, fwd: -.05, up: .02 },                             S: { lean: .42, fwd: .22, sq: .06 } },
  // a spider, an ant: the front of it rears up off the floor, then comes down on you
  rear:   { imp: .16, dur: .44, W: { lean: -.42, up: .05, fwd: -.06 },                             S: { lean: .2, fwd: .34, sq: .1 } },
  // a snake bunches itself up, then shoots out at full length
  coil:   { imp: .15, dur: .42, W: { sq: .18, lean: -.15, fwd: -.12 },                             S: { sq: -.16, lean: .25, fwd: .5 } },
  // a hulk: both fists up over its head and down together, the whole weight behind them
  slam:   { imp: .2,  dur: .55, W: { lean: -.2, up: .05, sq: -.08 },                               S: { lean: .34, fwd: .28, sq: .18, up: -.02 }, ov: .1 },
};
export const MOTIONS = M;

/* which motion: the hero's from the weapon's skill (or fists, or feet); a monster's from its attack type */
export function heroMotion(style, rnd = Math.random) {
  const s = unpack(style);
  if (s.at === AT.KICK) return "kick";   // a kick (patch 0044): your own foot, whatever you are
  if (s.at && s.at !== AT.WEAP) return monMotion(style);   // polymorphed: you bite as the thing you are
  if (s.skill) return s.two && SKILL_FAMILY[s.skill] === "slash" ? "great" : SKILL_FAMILY[s.skill] || "bash";
  if (s.thing) return "bash";
  return s.martial && rnd() < .4 ? "kick" : "punch";
}
/* the same attack by a different body: a dog doesn't bite the way a person does (accentBody moves its limbs) */
export function forBody(mo, P, type) {
  if (!P) return mo;
  const k = P.kind;
  if ((mo === "bite" || mo === "claw") && (k === "quad" || type === "kitten")) return "pounce";
  if ((mo === "bite" || mo === "claw") && (k === "bird" || type === "bat")) return "peck";
  if (mo === "claw" && P.chelae) return "pinch";   // a scorpion's pincers
  if (mo === "sting" && P.tailJ) return "tsting";   // and its tail
  if ((mo === "bite" || mo === "claw") && (k === "crawler" || type === "ant")) return "rear";
  if (mo === "bite" && k === "serpent") return "coil";
  if (k === "humanoid" && P.pose === "hulk" && (mo === "claw" || mo === "msmash" || mo === "mslash")) return "slam";
  return mo;
}
export function monMotion(style) {
  const s = unpack(style);
  switch (s.at) {
    case AT.BITE: return "bite";
    case AT.CLAW: return s.skill ? weaponBody(s.skill) : "claw";
    case AT.KICK: return "mkick";
    case AT.BUTT: return "butt";
    case AT.TUCH: return "touch";
    case AT.STNG: return "sting";
    case AT.HUGS: return "hug";
    case AT.TENT: return "tent";
    case AT.ENGL: return "engulf";
    case AT.WEAP: return s.skill ? weaponBody(s.skill) : "msmash";
    case AT.EXPL: return "burst";
    default: return "lunge";
  }
}
function weaponBody(skill) {
  const f = SKILL_FAMILY[skill];
  return f === "thrust" || f === "reach" ? "mthrust" : f === "slash" || f === "great" || f === "staff" || f === "flail" || f === "whip" ? "mslash" : "msmash";
}

/* the wardrobe has no engine: the motion from a weapon's name, through gear.js's weaponKind */
const KIND_MOTION = {
  horn: "thrust", pick: "chop", crossbow: "bash", bow: "bash", sling: "bash", whip: "whip", hose: "whip", grapnel: "flail", lance: "reach", trident: "reach",
  spear: "reach", polearm: "reach", staff: "staff", axe2: "chop", axe: "chop", flail: "flail", mstar: "smash", mace: "smash",
  hammer: "smash", club: "smash", dagger: "thrust", great: "great", curved: "slash", short: "thrust", long: "slash",
};
export const motionForKind = (kind, martial, rnd = Math.random) => !kind ? (martial && rnd() < .4 ? "kick" : "punch") : KIND_MOTION[kind] || "bash";

/* ------------------------------------------------------------------ the beats
   A blow in four beats, the way an animator would time it, rather than two poses eased in and out:
     anticipation  eased out into the wind-up and slowing at its top, long enough to be seen coming
     (freeze)      a creature of the dark holds there, quite still, its eyes brightening, before it strikes (o.fz)
     strike        accelerating hard into the impact, then a short hold on it
     follow-through  past the strike: the swing carries on, the body's weight goes on over its feet, a squash
                   rebounds into a stretch
     settle        back to rest with a little dip past it, the way a body finds its balance again
   o: { fz: seconds of freeze, fast: a strike quicker than it should be (after a freeze), chain: a combo's next
   blow, wound up from wherever the last one left it (o.from, a pose) in half the time }. The motions' imp and
   dur above are the old two-beat numbers; the beats stretch them (IMP_K, DUR_K) so the anticipation is longer
   while the strike itself stays as quick. */
const ease = (k) => 1 - (1 - k) * (1 - k), easeIn = (k) => k * k, sm = (k) => k * k * (3 - 2 * k);
const HOLD = .045, IMP_K = 1.3, DUR_K = 1.25, ANT = .72, FT = .09;
const ZERO = {};
const CH = ["ax", "az", "wr", "tw", "lean", "roll", "fwd", "side", "up", "sq", "foot", "fy", "bal"];
const ROT = new Set(["ax", "az", "wr", "tw", "lean", "roll", "bal"]);
const NO = {};
/* when each beat falls, in seconds from the start */
export function timing(m, o) {
  o = o || NO;
  const D = M[m] || M.lunge;
  if (D.raw) return { ant: D.imp * .62, fz: 0, strike: D.imp * .38, imp: D.imp, ft: 0, dur: D.dur };
  const A0 = D.ant ?? ANT, i0 = D.imp * IMP_K, ant = i0 * A0 * (o.chain ? .5 : 1), strike = i0 * (1 - A0) * (o.fast ? .6 : 1), fz = o.fz || 0;
  const imp = ant + fz + strike, dur = Math.max(imp + HOLD + FT + .16, imp + (D.dur * DUR_K - i0));
  return { ant, fz, strike, imp, ft: FT, dur };
}
/* the follow-through pose: on past the strike in the direction it was going */
const thru = (D) => {
  if (D.O) return D.O;
  const ov = D.ov ?? .22, O = {};
  for (const c of CH) {
    const w = D.W[c] || 0, st = D.S[c] || 0;
    O[c] = ROT.has(c) ? st + (st - w) * ov : c === "sq" ? -st * .6 : c === "fwd" ? st * (1 + ov * .3) : st;
  }
  return (D.O = O);
};
/* back to rest from the follow-through: 1 to 0 with a small dip below on the way */
const settle = (k) => (1 - sm(k)) * (.8 * Math.cos(Math.PI * 1.6 * k) + .2);
/* the pose u seconds into motion m: a fresh object of channels, plus lk (the limb's beat: -1 at the top of the
   wind-up, +1 at the impact, on past it in the follow-through and back to 0) and fz (0..1 through a freeze) */
export function poseAt(m, u, o) {
  o = o || NO;
  const D = M[m] || M.lunge, T = timing(m, o), out = { fz: 0 };
  let A, B, k, lk;
  if (D.raw) {   // as it always was: two poses, eased
    const a = T.ant;
    if (u < a) { A = ZERO; B = D.W; k = ease(Math.max(0, u) / a); lk = -k; }
    else if (u < T.imp) { A = D.W; B = D.S; k = easeIn((u - a) / (T.imp - a)); lk = -1 + 2 * k; }
    else { A = D.S; B = ZERO; k = sm(Math.min(1, (u - T.imp) / Math.max(.01, T.dur - T.imp))); lk = 1 - k; }
  } else {
    const ov = D.ov ?? .22, s0 = T.ant + T.fz, h = T.imp + HOLD, f = h + T.ft;
    if (u < T.ant) { A = o.from || ZERO; B = D.W; k = ease(Math.max(0, u) / T.ant); lk = -k; }
    else if (u < s0) { A = D.W; B = D.W; k = 0; lk = -1; out.fz = (u - T.ant) / T.fz; }
    else if (u < T.imp) { A = D.W; B = D.S; k = easeIn((u - s0) / T.strike); lk = -1 + 2 * k; }
    else if (u < h) { A = D.S; B = D.S; k = 0; lk = 1; }
    else if (u < f) { A = D.S; B = thru(D); k = ease((u - h) / T.ft); lk = 1 + ov * k; }
    else { const d = settle(Math.min(1, (u - f) / Math.max(.01, T.dur - f))); A = ZERO; B = thru(D); k = d; lk = (1 + ov) * d; }
  }
  for (const c of CH) { const x = A[c] || 0, y = B[c] || 0; out[c] = x + (y - x) * k; }
  out.lk = lk;
  return out;
}

/* ------------------------------------------------------------------ monsters' limbs
   The whole body moves with the motion's pose; on top of it, the limb the attack belongs to: the head
   in a bite, an arm or a forepaw in a claw (alternating blow to blow), a leg in a kick, the tail or the
   abdomen in a sting, the tentacles, both arms in a hug. A serpent rears back before it strikes.
   The idle animation sets most of these limbs every frame and leaves some alone; nudge() copes with
   both, so an accent never accumulates. */
function nudge(o, ax, amt) {
  const u = o.userData, ka = "rhAcc" + ax, kl = "rhLeft" + ax;
  if (u[kl] !== undefined && o.rotation[ax] === u[kl]) o.rotation[ax] -= u[ka] || 0;   // the idle didn't touch it: lift last frame's accent
  o.rotation[ax] += amt; u[ka] = amt; u[kl] = o.rotation[ax];
}
const add0 = (now, o, ax, amt) => { if (!o) return; const n = now.find((x) => x[0] === o && x[1] === ax); if (n) n[2] += amt; else now.push([o, ax, amt]); };
export function accentBody(e) {
  const P = e.parts, was = e.accents || [], now = [];
  const p = e.pose, mo = e.lunge && e.lunge.motion, side = (e.lunge && e.lunge.side) || 0;
  if (p && mo) {
    const lk = p.lk, s = Math.max(0, lk), w = Math.min(0, lk), add = (o, ax, amt) => add0(now, o, ax, amt);   // (one entry per joint and axis: nudge lifts each once)
    const arms = P.arms && P.arms.length ? P.arms : null, legs = P.legs && P.legs.length ? P.legs : null, quad = P.kind === "quad" || P.kind === "dragon";
    switch (mo) {
      case "bite": case "butt":
        add(P.head, "x", .35 * w + (mo === "butt" ? .55 : .45) * s);
        if (mo === "bite" && P.jaw) add(P.jaw, "x", -.75 * w);   // the mouth gapes as the head draws back, and snaps shut on the bite
        if (P.kind === "serpent" || P.kind === "dragon") add(e.group, "x", .22 * w);   // rears back, then strikes down
        break;
      case "claw": case "mslash": case "msmash": case "mthrust":
        /* bodies carry no gear, so the arm alone tells the blow. Each lands below shoulder height, at the foe:
           a smash is raised overhead and brought down, a claw raised and raked down, a slash drawn out to the
           side and swept across, a thrust drawn back and jabbed straight. (x: up and forward is negative;
           at the wind-up top -w is 1, at the impact s is 1.) */
        if (arms) {
          const q = side % arms.length, A = arms[q], out = arms.length > 1 ? (q ? 1 : -1) : 1;
          const [wx, sx, wz, sz] = mo === "msmash" ? [-2.7, -.75, 0, 0] : mo === "claw" ? [-2.1, -.7, 0, 0] : mo === "mslash" ? [-2.0, -.95, .65, -.45] : [.6, -1.55, 0, 0];
          add(A, "x", -wx * w + sx * s);
          if (wz || sz) add(A, "z", out * (-wz * w + sz * s));
          /* the elbow: folded back in the wind-up, thrown open into the blow (a thrust folds furthest) */
          const F = A.userData.fore; if (F) add(F, "x", (mo === "mthrust" ? 1.3 : .8) * w - (F.userData.rx || 0) * .85 * s);
        } else if (legs && quad) { const lg = legs[side % 2]; add(lg, "x", .5 * w - 1.0 * s); add(lg.userData.knee, "x", -1.1 * w); }   // a forepaw, the knee folded back to strike
        break;
      case "mkick":
        if (legs) {
          const lg = quad ? legs[2 + side % 2] || legs[0] : legs[side % legs.length];
          quad ? add(lg, "x", -.3 * w + .9 * s) : add(lg, "x", .45 * w - 1.0 * s);
          add(lg.userData.knee, "x", -.9 * w);   // cocked, then snapped out straight
        }
        break;
      case "sting": case "tsting":
        if (P.tailJ) P.tailJ.forEach((j, q) => add(j, "x", q ? .1 * w - .14 * s : .2 * w + .85 * s));   // cocked back, then the whole arch thrown forward from its root, the sting coming down over the head
        else { add(P.tail, "x", .5 * w - .9 * s); add(P.gaster, "x", -.5 * w + .8 * s); }
        break;
      case "pinch":   // one pincer at a time: raised and opened wide, then driven forward and snapped shut
        if (P.chelae) { const C = P.chelae[side % 2]; add(C.arm, "x", .7 * w + .2 * s); add(C.arm, "y", C.sd * (.35 * w + .2 * s)); add(C.el, "y", C.sd * (-.5 * w + .45 * s)); add(C.finger, "y", C.sd * (-.9 * w) - C.finger.userData.ry * s); }
        break;
      case "tent":
        if (P.tents) P.tents.forEach((g, q) => add(g, "x", (-.3 * w + .7 * s) * (q % 2 ? 1 : .8)));
        break;
      case "hug":
        if (arms) arms.forEach((a, q) => { add(a, "x", -.4 * w - 1.1 * s); add(a, "z", (q ? 1 : -1) * .5 * w); add(a.userData.fore, "x", -.9 * s); });
        break;
      case "cast":   // both arms raised to gather it, then thrown forward; a beast lifts its head
        if (arms) arms.forEach((a, q) => { const F = a.userData.fore; add(a, "x", 2.8 * w - 1.35 * s); add(a, "z", (arms.length > 1 ? (q ? 1 : -1) : 1) * (-.35 * w)); if (F) add(F, "x", .6 * w - (F.userData.rx || 0) * .8 * s); });
        else add(P.head, "x", .45 * w + .3 * s);
        break;
      case "point":
        if (arms) { add(arms[0], "x", .3 * w - 1.5 * s); const F = arms[0].userData.fore; if (F) add(F, "x", -(F.userData.rx || 0) * s); }
        break;
      case "pounce":   // forepaws reach out ahead of the spring, the hind legs drive back; the head and jaw bite
        if (legs) { legs.forEach((lg, q) => add(lg, "x", q < 2 ? .45 * w - .95 * s : -.35 * w + .6 * s)); }
        add(P.head, "x", .3 * w + .35 * s);
        if (P.jaw) add(P.jaw, "x", -.8 * w);
        break;
      case "peck":   // the head up and back, then driven down with the beak
        add(P.head, "x", .7 * w + .9 * s); if (P.jaw) add(P.jaw, "x", -.5 * w);
        break;
      case "rear":
        add(P.head, "x", .25 * w + .3 * s); if (P.jaw) add(P.jaw, "x", -.6 * w);
        break;
      case "coil":   // reared back on itself, then out
        add(e.group, "x", .25 * w); add(P.head, "x", .4 * w + .3 * s); if (P.jaw) add(P.jaw, "x", -.9 * w);
        break;
      case "slam":   // both fists up over the head together, and down together
        if (arms) arms.forEach((a, q) => { const F = a.userData.fore; add(a, "x", 2.5 * w - .7 * s); add(a, "z", (arms.length > 1 ? (q ? 1 : -1) : 1) * -.2 * w); if (F) add(F, "x", (F.userData.rx || 0) * (w - .85 * s)); });   // (the forearms straightened up over the head, fists high)
        add(P.head, "x", -.2 * w + .2 * s);
        break;
    }
    /* a freeze before the strike (a creature of the dark's, o.fz): the head cocks over, slowly, and snaps
       straight as it strikes */
    if (p.fz > 0 && P.heads) for (const h of P.heads) add(h, "z", (P.tilt || .15) * 2.2 * (p.fz * p.fz * (3 - 2 * p.fz)));
  }
  /* struck: the head thrown back (and a little to the side the blow came from), the arms flung out with it */
  if (e.flinchA) {
    const a = e.flinchA, arms = P.arms && P.arms.length ? P.arms : null;
    if (P.head) { add0(now, P.head, "x", -.55 * a); add0(now, P.head, "z", (e.flinchS || 0) * .3 * a); }
    if (arms && P.kind === "humanoid") arms.forEach((A, q) => add0(now, A, "z", (q ? 1 : -1) * .35 * Math.max(0, a)));
  }
  for (const [o, ax, amt] of now) nudge(o, ax, amt);
  for (const [o, ax] of was) if (!now.some((n) => n[0] === o && n[1] === ax)) nudge(o, ax, 0);
  e.accents = now.length ? now : null;
}
/* the whip's lash (lash.js) takes its shape from where the blow is: null unless motion m is a whip (or a flail, for a
   grappling hook's rope), u seconds in */
export const whipAt = (m, u, fwd) => { if (m !== "whip" && m !== "flail") return null; const T = timing(m); return u >= 0 && u < T.dur ? { u, imp: T.imp, a: T.ant, fwd } : null; };
export const impactOf = (m, o) => timing(m, o).imp;
export const durOf = (m, o) => timing(m, o).dur;

/* the hero's arms, torso and feet, after pegIdle has set its own idle values. side 0 is the weapon arm,
   1 the other (an off-hand weapon, or a free fist). Two-handed weapons bring the other arm along. */
export function poseHero(e, p, side) {
  const P = e.parts, arms = P.arms; if (!arms) return;
  const A = arms[side] || arms[0], O = arms[1 - side], mir = side ? -1 : 1;
  A.rotation.x = p.ax; A.rotation.z = p.az * mir;
  if (O && side === 0 && P.twoHand) { O.rotation.x = p.ax * .92; O.rotation.z = -p.az * .6; }
  e.inner.rotation.y = p.tw * mir;
  const w = side === 0 && P.weapon;
  if (w) { if (w.userData.rx0 === undefined) w.userData.rx0 = w.rotation.x; w.rotation.x = w.userData.rx0 + p.wr; }
  if (p.bal && O) { A.rotation.z += -p.bal * (side ? -1 : 1); O.rotation.z = p.bal * (side ? -1 : 1); O.rotation.x = -.2 * p.bal; }   // (arms[0] is on the -x side: out is -z)
  if (P.feet && (p.foot || p.fy)) { const f = P.feet[0]; f.position.z = .02 + p.foot; f.position.y = Math.max(0, p.foot) * .42 + (p.fy || 0); solveLegs(P); }
}
/* after a motion, give the channels pegIdle doesn't set back their rest */
export function unposeHero(e) {
  const P = e.parts; if (!P.arms) return;
  for (const a of P.arms) a.rotation.z = 0;
  if (P.fores) P.fores.forEach((f, q) => { if (!P.hangs?.[q]) f.rotation.x = 0; });
  e.inner.rotation.y = 0;
  if (P.weapon && P.weapon.userData.rx0 !== undefined) P.weapon.rotation.x = P.weapon.userData.rx0;
}

/* ------------------------------------------------------------------ being struck
   A hit: the body snaps over the way the blow pushed it and springs back, a little squashed; the head is thrown
   back (accentBody, from e.flinchA). A miss: it ducks, crouching and tilting aside the way it slipped the blow.
   f: { x, z: the push in the world, k: how far, duck: a miss }; kk seconds since the contact; face the body's
   facing. Nothing here says how hard: only that it hit or missed, which NetHack has already said. */
export function flinchAt(f, kk, face) {
  if (kk <= 0 || kk > .7) return null;
  const a = kk < .05 ? kk / .05 : Math.exp(-(kk - .05) * 7) * Math.cos((kk - .05) * 15);
  const c = Math.cos(face), sn = Math.sin(face), bx = f.x * c - f.z * sn, bz = f.x * sn + f.z * c;
  return { lean: bz * f.k * a, roll: -bx * f.k * a, sq: (f.duck ? .14 : .06) * Math.max(0, a), a: f.duck ? 0 : a, s: -bx };
}

/* a monster's attacks laid out as the game times them (world3d's blow events), for the preview pages: each
   attack by its body, the next blow chained from the last one's follow-through, a creature of the dark
   freezing before its first (always here, so it can be seen; in play only sometimes) */
export function blowSeq(attacks, P, type) {
  const seq = [];
  let at = 0;
  for (const a of attacks || []) {
    const mo = forBody(monMotion(a), P, type), prev = seq[seq.length - 1];
    if (prev) at = prev.t0 + impactOf(prev.mo, prev.o) + .08;
    const o = prev ? { chain: true, from: poseAt(prev.mo, at - prev.t0, prev.o) } : P?.tilt ? { fz: .16, fast: true } : null;
    seq.push({ mo, t0: at, o });
  }
  return seq;
}
