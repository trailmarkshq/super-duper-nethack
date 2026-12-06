// Dragons (and the jabberwock): one carved skin from the snout to the tail's tip over a row of joints (spine.js),
// standing up on four jointed legs.
//
// 2026-12-06, user: the old dragon was "a bit too naive": an egg of a body on four straight sticks, a thin tube of a
// neck with a ball and a box for a head, the wings folded away out of sight. Now: a long wedge of a head with a heavy
// brow over deep-set eyes, horns swept back and spikes at the cheeks, teeth showing along the shut jaw; a neck that
// grows out of a deep chest and rises in an S, the head carried forward and low; a waist, haunches, and a tail as long
// as the body that runs down to the floor and lies there in a curve, a spade at its end; a ridge of spines from the
// skull to the tail; forelegs with the elbow back and hind legs with a raised heel, on splayed clawed feet; the wings
// half raised, the wrists up over the shoulders and the skin hanging down the flanks, so from the game's camera it is
// a dragon at a glance. Babies have the same body with a big head, a short tail, stubby legs and little wings.
//
// The body is built lying straight along z, its snout toward +z, and is posed every frame (dragonPose): the joints laid
// out back from the head along a pitch and heading for each point, then the body lifted to stand on its legs and the
// tail let down to the floor.
import * as THREE from "./three.js";
import { seeded, lump, knob } from "./forms.js";
import { spineBody, spineSm as sm } from "./spine.js";

const PI = Math.PI;
const bare = (g) => { g.deleteAttribute("uv"); return g; };   // the same vertex layout as the lofted pieces, so they merge (merge.js)

/* [s, half-width, depth above the line, depth below it], in units of the body's radius. s = 0 the snout, 1 the
   tail's tip. The head's underside is only the upper jaw: the lower jaw is its own piece, hinged, below it */
const PROF = [
  [0, .2, .13, .07], [.025, .3, .2, .1], [.055, .38, .3, .13], [.08, .5, .42, .17], [.105, .52, .44, .2], [.125, .4, .36, .26],
  [.15, .27, .27, .27], [.21, .29, .29, .3], [.27, .4, .38, .44], [.32, .78, .66, .8], [.4, 1, .8, .86], [.49, .98, .74, .74],
  [.56, .78, .64, .56], [.62, .86, .72, .58], [.68, .6, .52, .44], [.77, .38, .34, .3], [.87, .22, .21, .19], [.95, .11, .1, .09], [1, .03, .03, .03]];
const profile = (K, headK) => (s) => {
  let r = K[K.length - 1].slice(1);
  if (s <= K[0][0]) r = K[0].slice(1);
  else for (let i = 1; i < K.length; i++) if (s <= K[i][0]) { const a = K[i - 1], b = K[i], f = (s - a[0]) / (b[0] - a[0]); r = [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f]; break; }
  if (headK !== 1) { const k = 1 + (headK - 1) * (1 - sm(.12, .2, s)); r = r.map((v) => v * k); }   // a baby's big head
  return r;
};
const SH = .13;   // everything in front of this is the head, and moves as one

/* o: baby, skin, skinOpt, neck (longer: the jabberwock), wingK, wings (false: none) */
export function dragonBody(k, o, help) {
  const { mat, grp, parts } = k;
  const baby = !!o.baby, rnd = seeded("dragon" + JSON.stringify(o));
  const skin = mat(k.tone(o.skin || "#2e2a24", .2), Object.assign({ roughness: .55, metalness: .1 }, o.skinOpt || {}));
  const ridgeM = mat(k.tone(o.skin || "#2e2a24", .12).multiplyScalar(.62), { roughness: .5, metalness: (o.skinOpt?.metalness || 0) * .6 });
  const tooth = mat("#c2b79a", { roughness: .4 });
  const dark = mat("#070605", { roughness: 1 }); dark.userData.noShade = true;   // sockets, the mouth, the claws: one material, so they draw as one
  const horn = ridgeM, claw = dark;   // horns with the spines, in a darker shade of its own skin (a gold dragon's are dark gold)
  const L = (baby ? .78 : 1.45) * (1 + .18 * ((o.neck || 1) - 1)), R = baby ? .085 : .14, headK = baby ? 1.32 : 1;
  const prof = profile(PROF, headK), Hb = baby ? .19 : .28;   // the body's line, this high off the floor over the belly
  const sp = spineBody(k, { L, r: R, prof, sh: SH, nb: 16, nr: 52, sides: 9, jit: .05, zf: L * .36, lineY: () => 0, bunch: 1.25, m: skin, rnd });
  parts.spine = sp; parts.segs = sp.bones; parts.head = sp.bones[0]; parts.kind = "dragon";
  Object.assign(sp, { Hb, baby, neckK: o.neck || 1 });
  const M = (geo, m, parent) => { const me = new THREE.Mesh(geo, m); me.castShadow = true; me.receiveShadow = true; parent.add(me); return me; };
  const hd = sp.bones[0], onHead = (s) => (SH - s) * L;
  const at = (s) => { const [w, h, hb] = prof(s); return { w: w * R, h: h * R, hb: hb * R }; };
  dragonPose(sp, () => 0, 0, 0);   // stood up once now, so the legs can be measured against it (and a corpse lies right)

  // ---- the head: brow, deep-set eyes, horns, cheek spikes, nostrils, teeth, and the lower jaw on its hinge
  const em = k.eye(k.ec, baby ? 1.6 : 2), Z = new THREE.Vector3(0, 0, 1);
  const sE = .072, eA = at(sE), er = R * (baby ? .2 : .13);
  for (const sd of [-1, 1]) {
    const x = sd * eA.w * .78, y = eA.h * .5, z = onHead(sE);
    const g = grp(hd, x, y, z); g.quaternion.setFromUnitVectors(Z, new THREE.Vector3(sd * .9, .45, .55).normalize());
    M(bare(new THREE.CircleGeometry(er * 1.45, 9)), dark, g).position.z = er * .05;   // the socket's dark
    const eye = new THREE.Mesh(new THREE.SphereGeometry(er, 8, 6), em); eye.position.z = -er * .35; g.add(eye); parts.eyes.push(eye);
    if (!baby) {   // the lid: a hard slant down toward the snout, the brow over it
      const lg = new THREE.Group(); lg.position.z = -er * .3; lg.rotation.z = sd * -.5; g.add(lg);
      M(bare(new THREE.SphereGeometry(er * 1.25, 9, 4, 0, PI * 2, 0, Math.acos(1 - 2 * .46))), skin, lg).rotation.x = -.3;
    }
    // the brow ridge: a heavy lip from behind the eye forward over it
    M(lump([[sd * eA.w * .55, eA.h * .78, onHead(sE + .03), R * .12], [sd * eA.w * .86, eA.h * .74, onHead(sE), R * .14], [sd * eA.w * .7, eA.h * .6, onHead(sE - .03), R * .07]], 5, rnd, .08), skin, hd);
    // horns, swept back and a little out from the back of the skull; two short spikes at the jaw's corner
    const hA = at(.1), hb0 = [sd * hA.w * .55, hA.h * .82, onHead(.1)], hl = baby ? .3 : .5;
    M(lump([[...hb0, R * .2], [hb0[0] + sd * R * .25 * hl, hb0[1] + R * .55 * hl, hb0[2] - R * .55 * hl, R * .12], [hb0[0] + sd * R * .4 * hl, hb0[1] + R * .75 * hl, hb0[2] - R * 1.25 * hl, R * .055], [hb0[0] + sd * R * .42 * hl, hb0[1] + R * .7 * hl, hb0[2] - R * 1.75 * hl, 0]], 5, rnd, .04), horn, hd);
    if (!baby) for (const [dy, dz, l] of [[-.05, 0, .55], [-.25, .03, .4]]) {
      const c = [sd * at(.115).w * .95, at(.115).h * dy, onHead(.115 - dz)];
      M(lump([[...c, R * .07], [c[0] + sd * R * l * .8, c[1] - R * .05, c[2] - R * l, 0]], 4, rnd, 0), horn, hd);
    }
    M(knob(R * .07, rnd, 5), skin, hd).position.set(sd * at(.012).w * .55, at(.012).h * .7, onHead(.012));   // a nostril's rim
    if (!baby) for (let q = 0; q < 4; q++) {   // the upper teeth, showing over the lower jaw
      const s1 = .018 + q * .022, a1 = at(s1), l = R * (q === 1 ? .3 : .17);
      M(lump([[0, 0, 0, R * .055], [0, -l, R * .02, 0]], 3, rnd, 0), tooth, hd).position.set(sd * a1.w * .94, -a1.hb * .6, onHead(s1));
    }
  }
  // the lower jaw: hinged under the back of the head, it lies along the upper one when shut; a bite drops it
  const jA = at(.115), jaw = parts.jaw = grp(hd, 0, -jA.hb * .55, onHead(.115)), jl = onHead(.006) - onHead(.115);
  const jm = M(lump([[0, 0, -R * .04, R * .36], [0, -R * .06, jl * .4, R * .3], [0, -R * .05, jl * .8, R * .2], [0, -R * .02, jl, R * .1]], 7, rnd, .05), skin, jaw); jm.scale.set(.92, .42, 1);
  M(lump([[0, R * .04, R * .02, R * .32], [0, R * .03, jl * .7, R * .2], [0, R * .02, jl * .92, 0]], 5, rnd, .03), dark, jaw).scale.y = .35;   // the inside of the mouth, seen when it opens
  if (!baby) for (const sd of [-1, 1]) for (let q = 0; q < 3; q++) M(lump([[0, 0, 0, R * .045], [0, R * .14, -R * .01, 0]], 3, rnd, 0), tooth, jaw).position.set(sd * R * (.3 - q * .05), 0, jl * (.35 + q * .2));

  // ---- the spines: from behind the skull down the neck and back, biggest over the shoulders, down the tail
  for (let s1 = .15; s1 < .985; s1 += baby ? .05 : .028) {
    const [b, dz] = sp.at(s1), a1 = at(s1);
    const big = .35 + .65 * Math.sin(PI * Math.min(1, Math.max(0, (s1 - .15) / .62)) ** .8), tall = R * (baby ? .2 : .42) * big * (s1 > .7 ? 1 - (s1 - .7) * 1.6 : 1);
    M(lump([[0, 0, R * .05, R * .12 * (.6 + big * .6)], [0, tall * .55, -tall * .25, R * .05 * big], [0, tall, -tall * .7, 0]], 4, rnd, .08), ridgeM, b).position.set(0, a1.h * .9, dz);
  }
  // a spade at the tail's end
  if (!baby) { const [b, dz] = sp.at(.985); const sp1 = M(lump([[0, 0, R * .1, R * .05], [0, 0, -R * .3, R * .42], [0, 0, -R * .9, 0]], 5, rnd, .04), ridgeM, b); sp1.position.set(0, R * .02, dz); sp1.scale.set(1, .22, 1); }

  // ---- legs: measured against the body as it stands (dragonPose above)
  parts.legs = [];
  const legAt = (s1, front, sd) => {
    const [b, dz] = sp.at(s1), a1 = at(s1), x = sd * a1.w * .72, y = -a1.hb * .35;
    const lg = grp(b, x, y, dz), H = b.position.y + y - .006;   // from the shoulder (hip) to the floor
    const T = (H / .3), r = R * (front ? .5 : .58) * (baby ? 1.2 : 1);
    if (front) {   // upper arm down and back to the elbow, the forearm down and forward to the wrist
      const el = [sd * R * .2, -H * .45, -H * .12];
      M(lump([[0, 0, 0, r * 1.15], [el[0] * .5, el[1] * .5, el[2] * .4, r * .95], [...el, r * .72]], 6, rnd, .07), skin, lg);
      const kn = grp(lg, ...el); M(knob(r * .74, rnd, 6), skin, kn);
      const wr = [sd * R * .03, -H * .55 + R * .06, H * .14];
      M(lump([[0, 0, 0, r * .7], [wr[0] * .5, wr[1] * .55, wr[2] * .5, r * .56], [...wr, r * .46]], 6, rnd, .06), skin, kn);
      foot(kn, wr, sd, r, T, true); lg.userData.knee = kn;
    } else {   // a heavy thigh down and forward to the knee, the shin back to the raised heel, then down to the foot
      const kn0 = [sd * R * .28, -H * .36, H * .22];
      M(lump([[0, R * .05, -R * .1, r * 1.5], [kn0[0] * .5, kn0[1] * .45, kn0[2] * .4, r * 1.25], [...kn0, r * .8]], 7, rnd, .07), skin, lg);
      const kn = grp(lg, ...kn0); M(knob(r * .8, rnd, 6), skin, kn);
      const hk = [0, -H * .33, -H * .3];
      M(lump([[0, 0, 0, r * .74], [0, hk[1] * .5, hk[2] * .5, r * .58], [...hk, r * .5]], 6, rnd, .06), skin, kn);
      const hg = grp(kn, ...hk); M(knob(r * .5, rnd, 5), skin, hg);
      const an = [sd * R * .02, -H * .31 + R * .06, H * .1];
      M(lump([[0, 0, 0, r * .48], [...an, r * .42]], 5, rnd, .06), skin, hg);
      foot(hg, an, sd, r, T, false); lg.userData.knee = kn;
    }
    lg.userData.sd = sd; lg.userData.front = front;
    parts.legs.push(lg);
  };
  // the foot: three toes splayed forward, a hooked claw on each, and a dew claw behind
  const foot = (parent, p, sd, r, T, front) => {
    const ft = grp(parent, ...p);
    for (const a of [-.45, 0, .45]) {
      const d = [Math.sin(a + sd * .1) * R * .55, -R * .04, Math.cos(a + sd * .1) * R * .62], l = a ? .85 : 1;
      M(lump([[0, 0, 0, r * .42], [d[0] * l * .6, d[1] * .5, d[2] * l * .6, r * .32], [d[0] * l, d[1], d[2] * l, r * .22]], 4, rnd, .05), skin, ft);
      M(lump([[d[0] * l, d[1], d[2] * l, r * .2], [d[0] * l * 1.32, d[1] - R * .05, d[2] * l * 1.32, 0]], 3, rnd, 0), claw, ft);
    }
    M(lump([[0, 0, 0, r * .25], [0, -R * .03, -R * .3, 0]], 3, rnd, 0), claw, ft);
  };
  legAt(.37, true, -1); legAt(.37, true, 1); legAt(.62, false, -1); legAt(.62, false, 1);

  // ---- wings: half raised, the wrists up over the shoulders and the skin down the flanks (babies: little ones)
  if (o.wings !== false) {
    const [b, dz] = sp.at(.38), a1 = at(.38);
    const wm = mat(k.tone(o.skin || "#2e2a24", .16).multiplyScalar(.82), Object.assign({ side: THREE.DoubleSide, roughness: .7 }, o.skinOpt?.metalness ? { metalness: o.skinOpt.metalness * .5 } : {}));
    parts.wings = help.wings(k, b, a1.w * .42, a1.h * .82, dz, (baby ? .26 : .6) * (o.wingK || 1), wm, false, baby ? "folded" : "mantle");
  }
  parts.fall = "topple";
}

/* Lays the body out: from the head back along a heading th(s) and a pitch ph(s) for each point (the pitch: how
   steeply it runs down going back; the neck's is steep, the head's tips the snout down), then lifts it so the belly
   is Hb off the floor, lets the tail down onto the floor, and turns each joint along the line it now makes.
   head: the head's own heading and pitch (looking about, a bite); bob: how far the chest rises with a breath */
export function dragonPose(sp, th, headYaw = 0, headPitch = 0, bob = 0) {
  const { bones, sb, L, Hb, neckK } = sp, n = bones.length, R = sp.R;
  const nk = Math.min(1.25, .82 * (neckK || 1));
  const ph = (s) => -.28 * (1 - sm(.1, .15, s)) + nk * (sm(.1, .15, s) - sm(.25, .33, s)) + .04 * sm(.25, .33, s);
  const P = [[0, 0, sp.zf - sb[0] * L]];
  let x = 0, y = 0, z = P[0][2];
  for (let i = 1; i < n; i++) {
    const s = (sb[i - 1] + sb[i]) / 2, a = th(s), b = ph(s), d = (sb[i] - sb[i - 1]) * L, cb = Math.cos(b);
    x -= Math.sin(a) * cb * d; y -= Math.sin(b) * d; z -= Math.cos(a) * cb * d;
    P.push([x, y, z]);
  }
  // lift: the joint over the belly at Hb
  let ib = 0; while (ib < n - 1 && sb[ib] < .5) ib++;
  const lift = Hb + bob - P[ib][1];
  for (let i = 0; i < n; i++) {
    P[i][1] += lift;
    const s = sb[i], [, , hb] = sp.prof(s), floor = hb * R + .004, k = sm(.64, .88, s);
    P[i][1] = P[i][1] * (1 - k) + floor * k;   // the tail lies down on the floor
  }
  for (let i = 0; i < n; i++) {
    const g = bones[i];
    g.position.set(P[i][0], P[i][1], P[i][2]);
    if (i === 0) { const f = P[1]; g.rotation.set(.3 - headPitch, Math.atan2(P[0][0] - f[0], P[0][2] - f[2]) + headYaw, 0); continue; }   // the head: carried level, the snout tipped down a little
    const f = P[i - 1], dx = f[0] - P[i][0], dy = f[1] - P[i][1], dz = f[2] - P[i][2];
    g.rotation.set(-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0);
  }
}

export function dragonIdle(e, tt, t) {
  const p = e.parts, S = p.spine, mv = !!e.anim, ph = e.phase || 0;
  const dt = Math.min(.1, Math.max(0, t - (e.spT ?? t))); e.spT = t;
  const go = e.spGo = (e.spGo || 0) + ((mv ? 1 : 0) - (e.spGo || 0)) * Math.min(1, dt * 6);
  const P0 = e.spPh = (e.spPh ?? ph) + dt * (.5 + 9 * go);
  const lk = e.lookK || 0, look = e.lookY || 0;
  // the tail: lying in a curve to one side, its end sweeping slowly; walking, it swings after the stride
  const curl = (ph % 2 < 1 ? 1 : -1) * .9;
  const th = (s) => sm(.62, 1, s) * (curl * (1 - go * .7) + Math.sin(tt * .55 + ph - s * 4) * .22 + go * .25 * Math.sin(P0 - s * 5))
    + (Math.sin(tt * .37 + ph) * .1 * (1 - lk)) * (1 - sm(.15, .32, s));   // the neck, idly
  const breath = Math.sin(t * 1.1 + ph);
  dragonPose(S, th, look * .9 + Math.sin(tt * .45 + ph) * .22 * (1 - lk), Math.sin(tt * .3 + ph) * .06 - lk * .08, breath * .006);
  const ch = S.bones.find((b, i) => S.sb[i] >= .4); if (ch) { const k = 1 + breath * .025; ch.scale.set(k, k, 1); }   // the chest fills
  // the legs: diagonal pairs, each swinging forward with the knee folding, then back under it
  for (const lg of p.legs || []) {
    const u = lg.userData, d = (u.front === (u.sd < 0)) ? 0 : PI, sw = Math.sin(P0 + d), up = Math.max(0, Math.cos(P0 + d));
    lg.rotation.x = -.42 * sw * go;
    if (u.knee) u.knee.rotation.x = (u.front ? .55 : -.55) * up * go;
  }
  // the wings: they breathe with it, and lift and beat a little as it goes
  if (p.wings) { const f = Math.sin(tt * .7 + ph) * .05 + (mv ? Math.sin(t * 7 + ph) * .3 : 0); p.wings[0].rotation.z = -.35 + f; p.wings[1].rotation.z = .35 - f; }
}
