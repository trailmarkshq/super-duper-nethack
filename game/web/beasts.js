// Four legs, as creatures of the dark: one lofted body with a real topline (a horse's withers and dipped
// back, a dog's deep chest and tucked waist), a neck that comes forward out of the shoulders instead of
// standing on the barrel, a head with a face (a horse's long flat one, a dog's skull and blunt muzzle
// with a stop between), and legs jointed where the animal bends: the foreleg at the knee, the hind leg at
// the hock, which points backward. That backward hock is most of what makes an animal read as one.
// A dog's and a horse's bend above that too, at the elbow and the stifle (legs[i].userData.mid): straight
// in the gait, but without them nothing can sit or lie down (restBeast).
//
// Same options as the earlier quad() (len, leg, girth, legK, neck, headK, snout, ears, tail, horn, hump,
// mane, hooves, antennae, fur, eyeGlow) plus form: "horse" | "dog" | "generic". Same named parts (body,
// head, legs, tail, trunk; legs[i].userData.knee is the knee or hock), so idle, attacks and the pet's
// sitting work unchanged. legs: front right, front left, hind right, hind left.

import * as THREE from "./three.js";
import { seeded, tube, lump, knob, loft } from "./forms.js";

const PI = Math.PI;

/* the topline and belly, rump to breast: [z (of the body's half-length), y offset, width, top, belly] */
const PROFILE = {
  horse: { zs: .25, w: .085, h: .1, rings: [[-1.13, -.045, .3, .35, .3], [-1.06, .015, .74, .86, .9], [-.85, .04, .92, .98, 1.0], [-.45, .0, .9, .86, 1.02], [0, -.01, 1.0, .88, 1.14], [.6, .03, .9, 1.02, 1.16], [.95, .02, .72, .88, .95], [1.1, -.005, .3, .38, .36]] },   // a rounded croup, the withers up
  dog: { zs: .2, w: .072, h: .085, rings: [[-1.12, .025, .3, .3, .3], [-1.0, .025, .8, .82, .86], [-.5, .032, .7, .8, .56], [0, .012, .84, .86, .86], [.55, .0, .95, .9, 1.25], [.95, -.01, .7, .76, 1.0], [1.1, -.02, .3, .35, .4]] },
  // a rat: short, narrow at the shoulders and broad, high at the haunches, the back arched over them
  rat: { zs: .17, w: .1, h: .095, rings: [[-1.12, -.01, .35, .35, .3], [-.92, .012, .92, .98, .95], [-.45, .03, 1.08, 1.15, 1.08], [.1, .012, .92, .95, .95], [.6, -.014, .7, .72, .76], [.95, -.032, .48, .5, .52], [1.1, -.04, .24, .24, .24]] },
  /* a cat: long and supple, the back level, the rump a little higher and rounder than the shoulders, a deep but
     narrow chest, no tuck to speak of */
  cat: { zs: .19, w: .08, h: .09, rings: [[-1.12, .034, .38, .36, .34], [-.95, .038, .88, .94, .84], [-.55, .03, .84, .88, .66], [-.1, .018, .82, .84, .74], [.45, .006, .86, .88, .86], [.88, .0, .72, .8, .72], [1.1, -.008, .34, .4, .36]] },
  generic: { zs: .24, w: .09, h: .09, rings: [[-1.1, 0, .3, .3, .3], [-.9, 0, .86, .9, .95], [-.3, 0, 1, 1, 1.05], [.35, 0, 1, 1, 1.05], [.85, 0, .85, .9, .95], [1.1, 0, .3, .3, .3]] },
};
/* how a form moves: steps per second (radians), how far the legs swing, how far the knee and hock fold */
const GAIT = { horse: [11, .38, 1.15, .85], dog: [15, .45, 1.0, .8], cat: [12, .38, 1.05, .9], generic: [16, .42, .7, .55], rat: [18, .36, .7, .55] };

export function beast(k, o) {
  const { mat, grp, inner, parts } = k;
  const rnd = seeded("beast" + JSON.stringify(o));
  const mesh = (geo, m, parent) => { const me = new THREE.Mesh(geo, m); me.castShadow = !m.userData.clear; me.receiveShadow = true; (parent || inner).add(me); return me; };
  const T = (parent, pts, m, sides) => mesh(tube(pts, sides || 7, rnd, .06), m, parent);
  const Lm = (parent, pts, m, sides) => mesh(lump(pts, sides || 5, rnd, .07), m, parent);
  const form = PROFILE[o.form] ? o.form : "generic", P = PROFILE[form], horse = form === "horse", dog = form === "dog", cat = form === "cat";
  const L = o.len || 1, hl = o.leg || .26, G = o.girth || 1, lk = o.legK || 1, column = lk >= 1.45;
  const fur = mat(k.tone(o.fur || "#322b25"), Object.assign({ roughness: .92 }, o.furOpt || {}));
  const hornM = mat(k.tone(o.hornCol || "#9a917c", .05), { roughness: .4 });
  const wet = mat("#100d0b", { roughness: .26 });   // a nose: the lamp finds it
  const hoofM = mat("#1a1612", { roughness: .5 });

  // ---- the body
  const zs = P.zs * L * (form === "generic" ? Math.max(1, G * .9) : 1), bw = P.w * G, bh = P.h * G;
  const belly = Math.max(...P.rings.map((r) => r[4])) * bh;
  const y0 = hl + belly * .9;
  const hump = o.hump ? 1 : 0, stoop = o.stoop || 0;
  /* temper (dogs): "pet" is the hero's dog, "wild" a fox or dingo minding its own business, "cur" a jackal
     or coyote, lean and hungry, "hunter" a wolf, warg or hell hound. The mean ones stand with their
     shoulders over their hips, a waist drawn in, the head carried low and the eyes up at you. */
  const temper = dog ? o.temper || "pet" : null, mean = temper === "cur" || temper === "hunter", hunter = temper === "hunter";
  /* a cat's body has twice the rings: its coat is painted per vertex (skin.js), and a tabby's or a tiger's stripes need
     the rings to be closer than the stripes are */
  const rings = !cat ? P.rings : P.rings.flatMap((r, i) => i ? [P.rings[i - 1].map((v, j) => (v + r[j]) / 2), r] : [r]);
  const ringsAbs = rings.map(([zf, dy, w, h, hb]) => {
    const hu = hump * Math.max(0, 1 - Math.abs(zf - .5) / .6) * .45;
    const tuck = o.lean && zf < 0 && zf > -.8 ? .78 : 1;
    return [0, y0 + dy * G + stoop * zf * .022, zf * zs, w * bw * (o.lean ? .9 : 1), h * bh * (1 + hu), hb * bh * tuck];
  });
  parts.body = T(inner, ringsAbs, fur, cat ? 10 : 8);
  parts.y = y0; parts.front = zs; parts.form = form;
  [parts.gaitF, parts.gaitA, parts.gaitK, parts.gaitH] = GAIT[form];
  if (hl < .14) parts.gaitF *= 1.4;   // short legs patter

  // ---- neck and head
  const nk = o.neck ?? (horse ? .8 : dog ? .5 : 0), hk = o.headK || 1;
  if (!o.rider) {
    let hd;
    if (horse) {
      const nkG = grp(inner, 0, y0 + .04 * G, .5 * zs); parts.neck = nkG;
      const a = .62 + .45 * nk;   // a long neck rises further: up from the withers, the head carried well above the back
      const pts = [[0, -.04, -.03, .058 * G, .064 * G, .1 * G], [0, .09 * a, .06 * a, .05 * G, .052 * G, .066 * G], [0, .18 * a, .12 * a, .041 * G, .042 * G, .05 * G], [0, .25 * a, .17 * a, .034 * G, .034 * G, .038 * G], [0, .28 * a, .19 * a, .03 * G, .028 * G, .03 * G]];   // about fifty degrees up
      T(nkG, pts, fur, 7);
      if (o.mane) {   // a crest of mane along the top of the neck, a forelock over the brow
        const mm = mat(k.tone(o.maneCol || "#1d1915", .05), { roughness: .95 });
        T(nkG, [[0, .0, -.085 * G, .012, .02, .008], [0, .09 * a + .03, .06 * a - .05, .013, .028, .01], [0, .18 * a + .03, .12 * a - .04, .012, .026, .009], [0, .25 * a + .025, .17 * a - .03, .01, .02, .008], [0, .29 * a + .01, .185 * a - .015, 0, 0, 0]], mm, 5);
        parts.maneM = mm;
      }
      hd = grp(nkG, 0, .275 * a, .185 * a);
      // a long, flat face: the jaw deep at the cheek, narrowing a little to a broad, blunt muzzle
      const s = hk * 1.28;
      T(hd, [[0, .03 * s, -.04 * s, .03 * s, .03 * s, .03 * s], [0, .0, .01 * s, .044 * s, .045 * s, .064 * s], [0, -.06 * s, .075 * s, .036 * s, .033 * s, .042 * s], [0, -.115 * s, .135 * s, .031 * s, .029 * s, .034 * s], [0, -.142 * s, .172 * s, .032 * s, .028 * s, .032 * s], [0, -.156 * s, .192 * s, .024 * s, .02 * s, .022 * s]], fur, 7);
      for (const sd of [-1, 1]) {
        Lm(hd, [[sd * .022 * s, .035 * s, -.035 * s, .013 * s], [sd * .03 * s, .075 * s, -.04 * s, .008 * s], [sd * .033 * s, .095 * s, -.038 * s, 0]], fur, 4);
        mesh(knob(.008 * s, rnd, 4), wet, hd).position.set(sd * .016 * s, -.15 * s, .196 * s);   // nostrils
      }
      if (o.mane) Lm(hd, [[0, .045 * s, -.02 * s, .014], [0, .03 * s, .02 * s, .01], [0, .005 * s, .04 * s, 0]], parts.maneM, 4);
      if (o.horn === "uni") Lm(hd, [[0, .04 * s, .0, .013 * s], [0, .085 * s, .09 * s, .006 * s], [0, .1 * s, .14 * s, 0]], mat(o.hornCol || "#cfc6ad", { roughness: .3 }), 5);
      k.jaw(hd, [0, -.045 * s, .035 * s], [0, -.162 * s, .178 * s], .026 * s, .015 * s, fur);
      k.eyesOn(hd, k.ec, .043 * s, .0, .015 * s, .014 * s, o.eyeGlow || 1.9);
      hd.rotation.x = .22; hd.userData.rx = .22;   // carried angled down from the poll, as a horse does
    } else if (cat) {
      hd = catHead(k, o, inner, { y0, zs, G, T, Lm, mesh, rnd, fur, wet });
    } else if (dog) {
      const nkG = grp(inner, 0, y0 + .03 * G + stoop * .018, .72 * zs); parts.neck = nkG;
      const a = .6 + .5 * nk;
      T(nkG, [[0, -.02, -.02, .052 * G, .052 * G, .068 * G], [0, .07 * a, .035 * a, .045 * G, .042 * G, .048 * G], [0, .125 * a, .06 * a, .04 * G, .038 * G, .042 * G]], fur, 7);
      if (o.mane) T(nkG, [[0, -.035, -.03, .068 * G, .068 * G, .082 * G], [0, .05 * a, .02 * a, .064 * G, .062 * G, .072 * G], [0, .11 * a, .05 * a, .044 * G, .044 * G, .048 * G]], mat(k.tone(o.fur || "#322b25").multiplyScalar(1.15), { roughness: 1 }), 7);   // a wolf's ruff
      hd = grp(nkG, 0, .13 * a, .065 * a);
      // a skull, a stop, a muzzle: length by snout, width by snoutW, a big dog's jowls hang deeper
      const s = hk * 1.3, sn = o.snout || 1, mw = o.snoutW || 1, jw = o.jowl ? 1.3 : hunter ? 1.12 : 1;
      T(hd, [[0, .01 * s, -.055 * s, 0, 0, 0], [0, .016 * s, -.042 * s, .036 * s, .036 * s, .03 * s], [0, .012 * s, -.005 * s, .05 * s, .048 * s, .042 * s], [0, .002 * s, .032 * s, .042 * s, .036 * s, .036 * s],
        [0, -.012 * s, .055 * s, .028 * s * mw, .024 * s, .028 * s * jw], [0, -.018 * s, .1 * s * sn, .023 * s * mw, .02 * s, .02 * s * jw], [0, -.02 * s, .122 * s * sn, .017 * s * mw, .016 * s, .016 * s * jw], [0, -.02 * s, .13 * s * sn, 0, 0, 0]], fur, 7);
      mesh(knob(.014 * s * Math.min(1, mw * 1.1), rnd, 5), wet, hd).position.set(0, -.008 * s, .124 * s * sn);
      k.jaw(hd, [0, -.03 * s, .035 * s], [0, -.034 * s, .117 * s * sn], .02 * s * mw, .009 * s * mw, fur);
      for (const sd of [-1, 1]) {
        if (o.ears === "floppy") T(hd, [[sd * .04 * s, .03 * s, -.012 * s, .007 * s, .02 * s, .02 * s], [sd * .055 * s, -.005 * s, -.006 * s, .006 * s, .024 * s, .024 * s], [sd * .058 * s, -.042 * s * jw, 0, .004 * s, .017 * s, .017 * s], [sd * .056 * s, -.058 * s * jw, 0, 0, 0, 0]], fur, 5);
        else if (mean) Lm(hd, [[sd * .03 * s, .036 * s, -.02 * s, .017 * s], [sd * .047 * s, .064 * s, -.05 * s, .008 * s], [sd * .052 * s, .072 * s, -.078 * s, 0]], fur, 4);   // pinned back
        else if (o.ears === "big") Lm(hd, [[sd * .03 * s, .04 * s, -.012 * s, .023 * s], [sd * .048 * s, .095 * s, -.02 * s, .011 * s], [sd * .055 * s, .128 * s, -.022 * s, 0]], fur, 4);   // a fox's, tall and wide
        else Lm(hd, [[sd * .03 * s, .04 * s, -.014 * s, .017 * s], [sd * .042 * s, .08 * s, -.022 * s, .008 * s], [sd * .046 * s, .102 * s, -.024 * s, 0]], fur, 4);
      }
      if (mean) {   // the lip drawn back off the fangs
        const fang = mat("#d6cdb8", { roughness: .35 }); fang.userData.noShade = true;
        const fl = hunter ? 1.35 : 1;
        for (const sd of [-1, 1]) {
          Lm(hd, [[sd * .013 * s * mw, -.026 * s, .098 * s * sn, .0055 * s * fl], [sd * .012 * s * mw, -.045 * s * fl, .1 * s * sn, 0]], fang, 4);
          Lm(hd, [[sd * .011 * s * mw, -.036 * s, .085 * s * sn, .004 * s * fl], [sd * .012 * s * mw, -.024 * s, .088 * s * sn, 0]], fang, 4);
        }
      }
      k.eyesOn(hd, k.ec, .025 * s, .024 * s, .04 * s, .014 * s, o.eyeGlow || 1.9);
      if (mean) for (const e of parts.eyes.slice(-2)) { e.scale.set(1.45, .55, 1); e.rotation.z = Math.sign(e.position.x) * .45; }   // slit and slanted
      if (mean) {
        nkG.rotation.x = nkG.userData.rx = hunter ? 1.0 : .8;    // the head comes down below the shoulders
        hd.rotation.x = hd.userData.rx = hunter ? -.85 : -.65;   // and looks up at you from there
      }
      // hackles: a ridge of fur along the shoulders that stands up as it closes on you (idle, e.alert)
      if (mean) {
        const hg = grp(inner, 0, y0 + bh * .82 + stoop * .012, 0), hm = mat(k.tone(o.fur || "#322b25").multiplyScalar(.75), { roughness: 1 }), hkK = o.hackleK || 1;
        for (let i = 0; i < 7; i++) {
          const z = zs * (.62 - i * .13), ht = (.042 + .016 * (i < 3 ? 1 : 0)) * G * hkK * (1 - i / 9);
          Lm(hg, [[(rnd() - .5) * .01, -.012, z, .013 * G], [(rnd() - .5) * .012, ht, z - .025, 0]], hm, 4);
        }
        parts.hackles = hg;
      }
        } else {
      // any other beast: a rounded skull pushed out of the chest, a snout by length and tip
      const hr = .085 * hk, sn = o.snout ?? 1, tip = o.snoutTip ?? .8;
      const hy = y0 + .05 * G + nk * .3, hz = zs * 1.02 + .01 + nk * .06;
      if (nk > .05) { const nkG = grp(inner, 0, y0 + .03, .7 * zs); parts.neck = nkG; T(nkG, [[0, 0, 0, .055 * G, .055 * G, .06 * G], [0, hy - y0 - .03, hz - .7 * zs, .042 * G * hk, .04 * G * hk, .042 * G * hk]], fur, 7); }
      hd = grp(inner, 0, hy, hz);
      const pts = [[0, .0, -hr * .9, 0, 0, 0], [0, .006, -hr * .62, hr * .78, hr * .78, hr * .7], [0, 0, 0, hr, hr * .92, hr * .86], [0, -.01 * hk, hr * .55, hr * .8, hr * .7, hr * .74]];
      if (sn > 0) pts.push([0, -hr * .25, hr * (.62 + .55 * sn), hr * .5, hr * .42, hr * .44], [0, -hr * .32, hr * (.7 + .78 * sn), hr * .5 * tip, hr * .4 * tip, hr * .4 * tip], [0, -hr * .34, hr * (.72 + .84 * sn), 0, 0, 0]);
      else pts.push([0, -.01 * hk, hr * .8, 0, 0, 0]);
      T(hd, pts, fur, 7);
      if (sn > 0 && o.horn !== "tusks") mesh(knob(hr * .2 * Math.max(.6, tip), rnd, 5), wet, hd).position.set(0, -hr * .3, hr * (.7 + .8 * sn));
      if (sn > 0 && o.horn !== "tusks") k.jaw(hd, [0, -hr * .42, hr * .35], [0, -hr * .48, hr * (.66 + .78 * sn)], hr * .3, hr * .16, fur);
      if (o.ears === "round") for (const sd of [-1, 1]) { const e = mesh(knob(hr * .3, rnd, 5), fur, hd); e.position.set(sd * hr * .62, hr * .72, -hr * .15); e.scale.set(1, 1, .45); }
      else if (o.ears === "big") for (const sd of [-1, 1]) T(hd, [[sd * hr * .8, hr * .5, -hr * .2, hr * .06, hr * .4, hr * .4], [sd * hr * 1.15, hr * .05, -hr * .25, hr * .05, hr * .62, hr * .62], [sd * hr * 1.2, -hr * .5, -hr * .2, hr * .04, hr * .42, hr * .42], [sd * hr * 1.18, -hr * .8, -hr * .15, 0, 0, 0]], fur, 6);
      else if (o.ears === "pointy") for (const sd of [-1, 1]) Lm(hd, [[sd * hr * .45, hr * .7, -hr * .1, hr * .22], [sd * hr * .55, hr * 1.15, -hr * .15, 0]], fur, 4);
      if (o.horn === "nose") Lm(hd, [[0, hr * .1, hr * (.9 + .4 * sn), hr * .3], [0, hr * .55, hr * (1.1 + .4 * sn), hr * .15], [0, hr * 1.0, hr * (1.0 + .4 * sn), 0]], hornM, 5);
      if (o.horn === "two") for (const sd of [-1, 1]) Lm(hd, [[sd * hr * .5, hr * .7, -hr * .05, hr * .18], [sd * hr * 1.1, hr * .9, -hr * .1, hr * .12], [sd * hr * 1.45, hr * 1.25, hr * .1, hr * .06], [sd * hr * 1.4, hr * 1.5, hr * .35, 0]], hornM, 5);
      if (o.horn === "tusks") {
        for (const sd of [-1, 1]) Lm(hd, [[sd * hr * .45, -hr * .55, hr * 1.0, hr * .16], [sd * hr * .7, -hr * 1.5, hr * 1.9, hr * .1], [sd * hr * .5, -hr * 1.7, hr * 2.7, 0]], hornM, 5);
        const tr = grp(hd, 0, -hr * .3, hr * 1.4); parts.trunk = tr;
        Lm(tr, [[0, 0, 0, hr * .32], [0, -hr * 1.3, hr * .7, hr * .24], [0, -hr * 2.6, hr * .65, hr * .18], [0, -hr * 3.0, hr * .8, 0]], fur, 6);
      }
      if (o.antennae) for (const sd of [-1, 1]) { const a = grp(hd, sd * .03, .06, .05); k.limb(a, [0, 0, 0], [sd * .06, .14, .1], .006, .004, fur, 4); mesh(knob(.016, rnd, 5), fur, a).position.set(sd * .06, .14, .1); parts["ant" + sd] = a; }
      k.eyesOn(hd, k.ec, hr * .45, hr * .24, hr * .78, .016 * hk, o.eyeGlow || 1.9);
    }
    parts.head = hd;
    hd.userData.rx ??= 0;
  } else parts.head = grp(inner, 0, y0, zs);   // a centaur's rider stands where the horse's head would be

  // ---- legs: jointed where the animal bends; feet under the body
  parts.legs = [];
  const fz = (horse ? .6 : dog || cat ? .62 : .7) * zs, bz = -.78 * zs;
  const r1 = (horse ? .046 : dog ? .04 : cat ? .036 : .036) * G * lk, r2 = (horse ? .02 : dog ? .02 : cat ? .019 : .018) * G * lk;
  for (const [sd, front] of [[-1, 1], [1, 1], [-1, 0], [1, 0]]) {
    const yt = y0 + (front ? .01 : .03) * G, x = sd * bw * (front ? .6 : .66);
    const lg = grp(inner, x, yt, front ? fz : bz);
    const jH = column ? hl * .5 : front ? hl * (horse ? .44 : .36) : hl * (horse ? .4 : .34);   // knee or hock height
    const up = yt - jH;
    let jz = 0, mid = null;
    if (dog || horse || cat) {
      jz = front ? 0 : -hl * (horse ? .15 : .2);
      const my = -up * (front ? .44 : .4), mz = front ? -.006 : .03 * G;   // the elbow points back, the stifle forward
      const ra = front ? r1 * .82 : r1 * 1.05;
      mid = grp(lg, 0, my, mz);
      Lm(lg, front ? [[0, .0, .012, r1], [0, my * .5, .006, r1 * .9], [0, my, mz, ra]] : [[0, .01, .015, r1 * 1.3], [0, my, mz, ra]], fur, 6);   // the shoulder and upper arm; the thigh
      mesh(knob(ra * .98, rnd, 6), fur, mid);
      Lm(mid, [[0, 0, 0, ra], [0, -up - my, jz - mz, r2 * (front ? 1.05 : 1.12)]], fur, 6);   // the forearm; the gaskin down to the hock
      lg.userData.mid = mid;
    } else if (front || column) Lm(lg, [[0, .0, .012, r1], [0, -up * .45, .014, r1 * .82], [0, -up, 0, r2 * 1.05]], fur, 6);
    else { jz = -hl * (horse ? .15 : .2); Lm(lg, [[0, .01, .015, r1 * 1.3], [0, -up * .4, .03 * G, r1 * 1.05], [0, -up, jz, r2 * 1.12]], fur, 6); }   // thigh to stifle, gaskin down to the hock
    const kn = mid ? grp(mid, 0, -up - mid.position.y, jz - mid.position.z) : grp(lg, 0, -up, jz);
    lg.userData.foot = [-jH, front || column ? .004 : .012, r2];
    mesh(knob(r2 * 1.1, rnd, 5), fur, kn);
    const ftz = front || column ? .004 : .012;
    Lm(kn, [[0, 0, 0, r2 * 1.02], [0, -jH * .55, ftz * .6, r2 * .82], [0, -jH + .03, ftz, r2 * .86]], fur, 5);
    if (o.hooves) mesh(loft([{ y: -jH, z: ftz + .006, rx: r2 * 1.3, rz: r2 * 1.45 }, { y: -jH + .032, z: ftz + .002, rx: r2 * 1.02, rz: r2 * 1.08 }], 6, rnd, .04), hoofM, kn);
    else if (cat) { const pw = mesh(knob(r2 * 1.5, rnd, 6), fur, kn); pw.position.set(0, -jH + r2 * .75, ftz + r2 * .55); pw.scale.set(1.05, .62, 1.2); }   // round soft paws, a little big: a cat walks on them
    else { const pw = mesh(knob(r2 * 1.2, rnd, 5), fur, kn); pw.position.set(0, -jH + r2 * .7, ftz + r2 * .5); pw.scale.set(1, .6, 1.35); }
    lg.userData.knee = kn; lg.userData.front = !!front;
    parts.legs.push(lg);
  }

  // ---- tail
  const tm = o.tailCol ? mat(o.tailCol) : o.tail === "long" && parts.maneM ? parts.maneM : fur;
  const tail = parts.tail = grp(inner, 0, y0 + bh * .7, -1.02 * zs);
  switch (o.tail || "brush") {
    case "brush": T(tail, [[0, 0, 0, .02, .02, .02], [0, .015, -.06, .024, .026, .022], [0, -.01, -.13, .022, .024, .02], [0, -.05, -.19, .013, .014, .013], [0, -.07, -.215, 0, 0, 0]], tm, 6); break;
    case "fox": {   // long, full, carried out behind, with a pale tip
      T(tail, [[0, 0, 0, .02, .02, .02], [0, -.012, -.06, .04, .045, .04], [0, -.03, -.15, .058, .062, .058], [0, -.048, -.24, .05, .053, .05], [0, -.058, -.29, .034, .034, .034], [0, -.062, -.315, 0, 0, 0]], tm, 7);
      const tip = mat(k.tone("#a49a88", .02), { roughness: 1 }); mesh(knob(.036, rnd, 6), tip, tail).position.set(0, -.058, -.292); break;
    }
    case "low": T(tail, [[0, 0, 0, .022, .022, .022], [0, -.04, -.05, .034, .04, .034], [0, -.12, -.08, .04, .043, .04], [0, -.2, -.085, .03, .032, .03], [0, -.25, -.078, 0, 0, 0]], tm, 6); break;   // a wolf's: hung low, full
    case "tuck": Lm(tail, [[0, 0, 0, .016], [0, -.05, -.04, .019], [0, -.12, -.045, .015], [0, -.17, -.015, .009], [0, -.19, .01, 0]], tm, 5); break;   // a cur's, drawn in
    case "curl": Lm(tail, [[0, 0, 0, .017], [0, .055, -.03, .02], [0, .095, -.002, .018], [0, .088, .035, .012], [0, .068, .045, 0]], tm, 5); break;   // a little dog's, up over its back
    case "bushy": T(tail, [[0, 0, 0, .02, .02, .02], [0, -.01, -.06, .035, .04, .035], [0, -.04, -.14, .045, .05, .045], [0, -.07, -.21, .03, .032, .03], [0, -.085, -.25, 0, 0, 0]], tm, 6); break;
    case "rat": {   // bare and as long as the rat: down off the rump to the floor, then trailing along it in a lazy S
      const g = -(y0 + bh * .7) + .012, l = L * 1.05;
      Lm(tail, [[0, 0, 0, .017], [0, g * .45, -.07 * l, .013], [0, g * .92, -.17 * l, .01], [.025, g, -.3 * l, .008], [-.012, g, -.44 * l, .005], [.02, g, -.56 * l, .002], [.03, g, -.62 * l, 0]], tm, 5);
      break;
    }
    case "thin": Lm(tail, [[0, 0, 0, .012], [0, -y0 * .35, -.16 * L, .008], [0, -y0 + .02, -.32 * L, .003]], tm, 4); break;
    case "long":   // a short dock, then the hair falling from it
      T(tail, [[0, 0, 0, .022, .022, .022], [0, -.02, -.055, .026, .03, .026], [0, -.12, -.09, .03, .034, .03], [0, -.25, -.095, .022, .024, .022], [0, -.33, -.085, 0, 0, 0]], tm, 6); break;
    case "stub": mesh(knob(.03, rnd, 5), tm, tail); break;
    /* a cat's: "up" carried high with the tip turned over (a contented cat, a pet); "cat" long and low, the end
       curving up off the floor (the big cats); "bob" a lynx's short one with a dark tip */
    case "up": { const r = .017 * G; Lm(tail, [[0, 0, 0, r], [0, .045, -.045, r * .95], [0, .12, -.075, r * .9], [0, .19, -.065, r * .82], [0, .235, -.03, r * .7], [0, .245, -.002, r * .5], [0, .236, .014, 0]], tm, 5); break; }
    case "cat": { const g = -(y0 + bh * .7), r = .02 * G; Lm(tail, [[0, 0, 0, r], [0, g * .2, -.07 * L, r * .95], [0, g * .55, -.13 * L, r * .88], [0, g * .82, -.19 * L, r * .8], [0, g * .9, -.26 * L, r * .74], [0, g * .78, -.32 * L, r * .66], [0, g * .6, -.35 * L, 0]], tm, 5); break; }
    case "bob": { Lm(tail, [[0, 0, 0, .021 * G], [0, .012, -.04, .019 * G], [0, .004, -.07, .012 * G], [0, -.002, -.08, 0]], tm, 5); mesh(knob(.012 * G, rnd, 5), mat(k.tone("#1a1512", .02), { roughness: 1 }), tail).position.set(0, .002, -.074); break; }
    case "paddle": Lm(tail, [[0, 0, 0, .02], [0, -.05, -.22, .012]], tm, 4); mesh(loft([{ y: -.005, rx: .035, rz: .03 }, { y: .005, rx: .035, rz: .03 }], 6, rnd, .1), tm, tail).position.set(0, -.05, -.25); break;
  }
  parts.rig = { fz, bz, yF: y0 + .01 * G, yB: y0 + .03 * G, bh, drop: y0 - belly - .008, hang: /low|tuck|long/.test(o.tail) ? (o.tail === "tuck" ? .8 : 1.15) : o.tail === "up" ? -1.45 : o.tail === "cat" ? .5 : 0, wrap: o.tail === "up" };   // (a cat's raised tail comes down behind it, onto the floor, when it sits)
  parts.tailWag = mean ? .25 : cat ? (o.tail === "up" ? .55 : .7) : temper === "pet" ? 1.4 : o.tail === "rat" ? .35 : 1;   // a cat's swishes slowly   // a rat's tail only stirs
  parts.kind = "quad";
}

/* A cat's head, meant to be loved: a round skull wider than it is long, full cheeks, a short muzzle with the two soft
   whisker pads and a small nose, big round eyes set to the front, and the ears: tall triangles for the small cats,
   set wide and a little outward; small rounded ones for the big cats; a lynx's with tufts. o.eyeK: eye size; o.ruff:
   cheek ruffs (a tiger's, a lynx's). A short neck carries it level, a little above the back. */
function catHead(k, o, inner, c) {
  const { grp, mat } = k, { y0, zs, G, T, Lm, mesh, rnd, fur, wet } = c, parts = k.parts;
  const nkG = grp(inner, 0, y0 + .028 * G, .74 * zs); parts.neck = nkG;
  const a = .62 + .5 * (o.neck ?? .45);
  T(nkG, [[0, -.025, -.03, .044 * G, .044 * G, .046 * G], [0, .055 * a, .028 * a, .039 * G, .037 * G, .04 * G], [0, .095 * a, .05 * a, .035 * G, .033 * G, .035 * G]], fur, 7);
  const hd = grp(nkG, 0, .1 * a, .058 * a);
  /* the big cats' muzzle is longer and broader (mz, mw): without it a tiger's round head and round ears made a bear */
  const s = (o.headK || 1) * 1.3, big = o.ears === "round", mz = big ? 1.32 : 1, mw = big ? 1.18 : 1;
  parts.bigCat = big;
  if (big) { hd.scale.set(1, .9, 1); nkG.rotation.x = nkG.userData.rx = .35; hd.rotation.x = hd.userData.rx = -.3; }   // a big cat's skull is flatter, and carried lower, out in front of the shoulders
  T(hd, [[0, .012 * s, -.05 * s, 0, 0, 0], [0, .014 * s, -.04 * s, .034 * s, .034 * s, .028 * s], [0, .01 * s, -.016 * s, .05 * s, .046 * s, .04 * s], [0, 0, .01 * s, .054 * s, .04 * s, .044 * s],
    [0, -.011 * s, .032 * s * mz, .04 * s * mw, .028 * s, .033 * s], [0, -.017 * s, .047 * s * mz, .026 * s * mw, .018 * s, .022 * s], [0, -.019 * s, .055 * s * mz, 0, 0, 0]], fur, 8);
  for (const sd of [-1, 1]) {
    const wp = mesh(knob(.0125 * s * mw, rnd, 6), fur, hd); wp.position.set(sd * .0105 * s * mw, -.021 * s, .043 * s * mz); wp.scale.set(1, .8, .95);   // the whisker pads
    if (o.ruff) Lm(hd, [[sd * .036 * s, -.012 * s, .006 * s, .017 * s], [sd * .05 * s, -.034 * s, -.004 * s, .008 * s], [sd * .056 * s, -.05 * s, -.01 * s, 0]], fur, 5);   // cheek ruffs: pointed tufts below the cheeks
  }
  const nose = mat(k.tone(o.noseCol || "#4a2c2a", .02), { roughness: .32 }); nose.userData.noShade = true;
  mesh(knob(.0078 * s * mw, rnd, 5), nose, hd).position.set(0, -.009 * s, .051 * s * mz);
  k.jaw(hd, [0, -.028 * s, .012 * s], [0, -.031 * s, .043 * s * mz], .015 * s * mw, .009 * s * mw, fur);
  // the ears, each its own joint (world3d catMood lays them back)
  parts.ears = [];
  const inM = mat(k.tone("#3a2622", .04), { roughness: .9 });
  for (const sd of [-1, 1]) {
    const round = o.ears === "round";
    const eg = grp(hd, sd * (round ? .043 : .03) * s, (round ? .026 : .036) * s, (round ? -.026 : -.018) * s); eg.rotation.z = -sd * (round ? .75 : .22);
    if (o.ears === "tufted") eg.scale.setScalar(1.25);
    if (round) { const e = mesh(knob(.0135 * s, rnd, 6), fur, eg); e.position.y = .005 * s; e.scale.set(1.1, .9, .4); }
    else {
      Lm(eg, [[0, 0, 0, .019 * s], [0, .028 * s, .002 * s, .011 * s], [0, .05 * s, .004 * s, 0]], fur, 4); eg.scale.z = .55;
      Lm(eg, [[0, .004 * s, .008 * s, .011 * s], [0, .038 * s, .01 * s, 0]], inM, 4);
      if (o.ears === "tufted") Lm(eg, [[0, .046 * s, .004 * s, .0035 * s], [0, .078 * s, .0, 0]], mat("#141110", { roughness: 1 }), 4);
    }
    parts.ears.push(eg);
  }
  const er = .0112 * s * (o.eyeK || 1), ec = k.ec === "#f1efe6" ? "#ffd49a" : k.ec;   // a white-eyed cat's are warm amber, as the first kitten's were
  const ez = .036 * s * (1 + (mz - 1) * .45), ey = .007 * s * (big ? 1.6 : 1);
  k.eyesOn(hd, ec, .021 * s, ey, ez, er, o.eyeGlow || 1.5);
  if (o.pupils) {   // the small cats: big round pupils, which is most of what makes a kitten's face (never slits)
    const pm = k.glow("#050404");
    for (const sd of [-1, 1]) { const pu = new THREE.Mesh(new THREE.SphereGeometry(er * .74, 6, 4), pm); pu.position.set(sd * .021 * s, ey, ez + er * .36); hd.add(pu); parts.eyes.push(pu); }
  }
  // the displacer beast's two tentacles from the shoulders, each ending in a barbed pad, hanging over its back
  if (o.tentacles) {
    parts.tents = [];
    for (const sd of [-1, 1]) {
      const tg = grp(inner, sd * .045 * G, y0 + .06 * G, .5 * zs); tg.rotation.z = sd * .25;
      Lm(tg, [[0, 0, 0, .016 * G], [sd * .035, .07, -.03, .013 * G], [sd * .06, .13, .03, .011 * G], [sd * .075, .15, .12, .009 * G], [sd * .08, .12, .2, .007 * G]], fur, 5);   // up off the shoulder, over, and forward past the head
      const pad = mesh(knob(.024 * G, rnd, 5), fur, tg); pad.position.set(sd * .08, .11, .225); pad.scale.set(1.3, .5, 1.5);
      for (const q of [-1, 1]) Lm(tg, [[sd * .08 + q * .02, .11, .225, .006], [sd * .08 + q * .05, .11, .245, 0]], mat("#c9c0aa", { roughness: .4 }), 3);
      parts.tents.push(tg);
    }
  }
  return hd;
}

/* a centaur's arms: shoulder and elbow, like a dweller's */
export function riderArm(k, parent, sd, m) {
  const am = k.grp(parent, sd * .1, .24, 0);
  k.limb(am, [0, 0, 0], [sd * .005, -.11, 0], .024, .019, m);
  const fore = k.grp(am, sd * .005, -.11, 0);
  k.part(new THREE.SphereGeometry(.02, 5, 4), m, 0, 0, 0, fore);
  k.limb(fore, [0, 0, 0], [0, -.11, .005], .019, .016, m);
  k.part(new THREE.SphereGeometry(.022, 5, 4), m, 0, -.12, .006, fore);
  am.rotation.z = sd * .15; am.userData.rx = 0; am.userData.fore = fore; fore.userData.rx = fore.rotation.x = -.4;
  return am;
}

/* Resting: sit 0..1 (a dog sits, a horse rests a hind leg), then lie 0..1. The body tips up about the shoulder, which
   stays over the forefeet, until the rump is on the floor; lying, it comes down flat onto its belly. Then each leg
   is worked out back from its foot: the paw on the floor, hip and shoulder where the body put them, and the stifle
   (forward) or the elbow (backward) wherever that leaves it. w: how much of it (a leg that has begun to walk walks). */
const ang = (y, z) => Math.atan2(-z, -y), mixA = (a, b, k) => a + (b - a) * k;   // a segment's angle about x: 0 hangs straight down, - is forward
export function restBeast(e, sit, lie, w = 1) {
  const p = e.parts, I = e.inner, rig = p.rig, base = e.baseScale || 1, dog = p.form === "dog" || p.form === "cat", horse = p.form === "horse";   // (a cat sits and lies as a dog does)
  if (!rig) return;
  if (!dog && !horse) { I.position.y = -rig.drop * .92 * lie * base; return; }   // the rest only settle down onto their legs
  const s = sit * (1 - lie), { fz, bz, yF, yB, bh } = rig;
  const a1 = dog ? Math.asin(Math.min(.92, Math.max(.2, (yF * .95 + yB - yF - bh * 1.2) / (fz - bz)))) : 0, al = a1 * s;   // until the hips are a rump's height off the floor
  const ca = Math.cos(al), sa = Math.sin(al), Sy = yF * (1 - .05 * (dog ? s : 0)) - rig.drop * lie, Sz = fz;
  const oy = Sy - (yF * ca + fz * sa), oz = Sz - (-yF * sa + fz * ca);
  I.rotation.x = -al; I.position.y = oy * base; I.position.z = oz * base;
  for (const [q, l] of p.legs.entries()) {
    const u = l.userData, m = u.mid, kn = u.knee; if (!m) continue;
    const front = u.front, [fy, fzz, r2] = u.foot, jH = -fy, yt = l.position.y, hz0 = l.position.z;
    const hy = oy + yt * ca + hz0 * sa, hz = oz - yt * sa + hz0 * ca;   // the hip, or the shoulder
    const stand = [jH, hz0 + m.position.z + kn.position.z, 0];
    const l1 = Math.hypot(m.position.y, m.position.z), l2 = Math.hypot(kn.position.y, kn.position.z);
    const hind = (a) => {   // the thigh laid forward at an angle, the hock on the floor as far behind the stifle as the gaskin reaches, the foot flat
      const ay = r2 * 1.25 + jH * .1, sy = hy - l1 * Math.cos(a), sz = hz - l1 * Math.sin(a); return [ay, sz - Math.sqrt(Math.max(0, l2 * l2 - (sy - ay) * (sy - ay))), -1.47];
    };
    const flat = (fwd) => [r2 * 1.25 + jH * .1, hz + (fwd < 0 ? .015 : jH * .9), fwd * 1.47];   // the foot along the floor: forward (-) or folded back under (+)
    const st = dog ? (front ? [jH, hz + .055, -.1] : hind(-1.8)) : q === 3 ? [jH + .035, stand[1] + .03, .5] : stand;   // a horse rests one hind leg on its toe
    const li = dog ? (front ? [r2 * 1.25 + jH * .08, hz + jH * .55, -1.49] : hind(-1.4)) : front ? flat(1) : hind(-1.4);
    const T = [0, 1, 2].map((i) => mixA(mixA(stand[i], st[i], sit), li[i], lie));
    const dy = T[0] - hy, dz = T[1] - hz, d = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 1e-4, Math.hypot(dy, dz)));
    const th = ang(dy, dz), A = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
    const t1 = th + (front ? A : -A), my = hy - l1 * Math.cos(t1), mz = hz - l1 * Math.sin(t1), t2 = ang(hy + (dy / Math.hypot(dy, dz)) * d - my, hz + (dz / Math.hypot(dy, dz)) * d - mz);
    const R1 = t1 - ang(m.position.y, m.position.z), R2 = t2 - ang(kn.position.y, kn.position.z), R3 = T[2];
    l.rotation.x = mixA(l.rotation.x, R1 + al, w); m.rotation.x = mixA(0, R2 - R1, w); kn.rotation.x = mixA(kn.rotation.x, R3 - R2, w);
  }
  if (p.neck) p.neck.rotation.x += .5 * al + (dog ? Math.max(0, .5 - (p.neck.userData.rx || 0)) * lie : .12 * s + .3 * lie);   // the head stays level; lying, the neck comes down
  if (p.head) p.head.rotation.x += .42 * al - (dog ? .35 * lie * (p.neck?.userData.rx ? 0 : 1) : .1 * lie);
  const cat = p.form === "cat";
  if (p.tail) p.tail.rotation.x += al * 1.12 + rig.hang * Math.max(dog ? s * .95 : 0, lie * (cat ? 1.2 : .75));
  if (p.tail && rig.wrap) p.tail.rotation.y += 1.2 * lie;   // and lying, a small cat wraps it round itself (a big cat's lies out behind)
}
