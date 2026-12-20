// Monster bodies: low-poly figures built from a few parametric plans.
//
// The species comes from the glyph NetHack is already drawing (patch 0008's
// sdnethack_glyph_mon), so a body never tells more than the map does. Bodies
// carry no gear: a dwarf shows no pick-axe it may not have. Flesh is dull
// and dark; NetHack's colour for the monster sits in its eyes (and lightly
// in its skin), because those 16 colours are the only saturated ones.
//
//   mkFigure(ctx, type, eyeCol, opts)  builds { group, inner, parts, ... }
//   planOf(mnum, ch)                   picks { type, o, scale } for a species
//   idleBody(e, tt, t)                 per-frame life for the generic plans

import { MONS } from "./symnames.js";

import { buildHero, fedora } from "./gear.js";
import { dweller, writhe } from "./dwellers.js";
import { shopIdle } from "./shopkeep.js";
import { beast, riderArm } from "./beasts.js";
import { withDetail, lump, tube } from "./forms.js";
import { remains } from "./remains.js";
import { paintSkin, coatOf } from "./skin.js";
import { serpentBody, serpentIdle, crocBody, crocIdle, lizardBody } from "./scaly.js";
import { dragonBody, dragonIdle } from "./dragons.js";
/* which bodies to build, flipped by lineup.html to compare: humanoids "dread" or "dark" (dwellers.js) or the
   earlier "current" (humanoid() below); four legs "beast" (beasts.js) or the earlier "old" (quad() below); and the
   ground shade painted under every monster (forms.js) */
export const BODY = { style: "dread", quad: "beast", dragon: "new", cat: "new", lizard: "new", shade: true, skin: true };   // dragon: "old" brings back the first one (before 2026-12-06), for comparison; cat: "old" the prototype kitten for every cat   // skin: creases, coats, finishes, thin parts (skin.js); off, the ground shade alone
import * as THREE from "./three.js";
import { eyeMaterial, clothMaterial } from "./finish.js";
const UP = new THREE.Vector3(0, 1, 0);
const PI = Math.PI;

// ------------------------------------------------------------------ kit
function makeKit(ctx, type, eyeCol, o) {
  const { C, dissolve } = ctx;
  const group = new THREE.Group(), inner = new THREE.Group(); group.add(inner);
  const self = type === "player" ? 1 : 0;
  const uSelf = { value: self, rim: self ? undefined : { value: new THREE.Vector3() }, piece: { value: new THREE.Vector4(0, 0, 0, 0) } }, eyeSelf = { value: self }, bodyMats = [], parts = { eyes: [], eyeMats: [] };
  const ec = eyeCol || "#a8a69d";
  const col = (c) => (c && c.isColor ? c.clone() : C(c));
  const k = {
    C, inner, parts, ec,
    /* a dull colour, pulled a little toward the monster's NetHack colour */
    tone: (base, amt) => col(base).lerp(C(ec).multiplyScalar(.5), amt === undefined ? (o.tint ?? .09) : amt),
    mat: (color, mo) => {
      // cloth with a nap (mo.sheen): velvet's soft bright rim where it turns away (r187's sheen, finish.js)
      const m = dissolve(mo && mo.sheen ? clothMaterial(C, col(color), { sheen: mo.sheen, mat: Object.assign({ roughness: .86, flatShading: true }, mo, { sheen: mo.sheen }) })
        : new THREE.MeshStandardMaterial(Object.assign({ color: col(color), roughness: .86, flatShading: true }, mo || {})), "uni", uSelf);
      bodyMats.push(m); return m; },
    /* see-through flesh: jellies, ghosts, glass */
    clear: (color, op, mo) => { const m = dissolve(new THREE.MeshStandardMaterial(Object.assign({ color: col(color), roughness: .25, transparent: true, opacity: op, depthWrite: false, flatShading: false }, mo || {})), "uni", uSelf); bodyMats.push(m); m.userData.clear = true; return m; },
    /* something that gives its own light: it belongs with the eyes, which show in the dark too */
    glow: (color, kk, op) => { const m = dissolve(new THREE.MeshBasicMaterial({ color: col(color).multiplyScalar(kk || 1), transparent: op !== undefined, opacity: op ?? 1, depthWrite: op === undefined }), "uni", eyeSelf); m.userData.base = m.color.clone(); parts.eyeMats.push(m); return m; },
    /* light the body itself gives (a vortex's fire, a sphere, a halo): unlit like the eyes, but it comes and goes
       with the body. Not with the eyes: what infravision or the dark shows of a creature is its eyes (2026-12-02: a
       fire vortex sensed in the dark showed its whole whirl hanging there before it came into sight) */
    lum: (color, kk, op) => { const m = dissolve(new THREE.MeshBasicMaterial({ color: col(color).multiplyScalar(kk || 1), transparent: op !== undefined, opacity: op ?? 1, depthWrite: op === undefined }), "uni", uSelf); m.userData.base = m.color.clone(); return m; },
    part: (geo, m, x, y, z, parent) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = !m.userData.clear; me.receiveShadow = true; (parent || inner).add(me); return me; },
    grp: (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x || 0, y || 0, z || 0); (parent || inner).add(g); return g; },
    /* a tapered rod from a to b, both in the parent's space */
    limb: (parent, a, b, r0, r1, m, seg) => {
      const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), d = Bv.clone().sub(A), L = d.length() || 1e-3;
      const me = k.part(new THREE.CylinderGeometry(r1, r0, L, seg || 5), m, 0, 0, 0, parent);
      me.position.copy(A).addScaledVector(d, .5); me.quaternion.setFromUnitVectors(UP, d.normalize()); return me;
    },
    /* a lower jaw hinged at p0 (near the back of the mouth) running to p1 (the chin), in the head's space: it lies
       inside the muzzle when shut, and a bite drops it open (motions.js accentBody). Behind it, inside the head,
       the dark of the mouth, seen only when it's open. The first one made is the one that bites. */
    jaw: (parent, p0, p1, r0, r1, m) => {
      const g = k.grp(parent, p0[0], p0[1], p0[2]), d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], L = Math.hypot(...d);
      k.limb(g, [0, 0, 0], d, r0, r1, m, 5);
      const dm = k.mat("#120c0a", { roughness: .6 }); dm.userData.noShade = true;
      const mo = k.part(new THREE.SphereGeometry(1, 6, 4), dm, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2 + r0 * .55, (p0[2] + p1[2]) / 2, parent);
      mo.scale.set(r0 * .8, r0 * .6, L * .42); mo.castShadow = false;
      mo.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(d[0], d[1], d[2]).normalize());
      parts.jaw ||= g; return g;
    },
    /* eyes: they glow as before, and throw your lamp back at you (r187's retroreflection, finish.js) */
    eye: (color, kk) => { if (self) return k.glow(color, kk);   // not the hero's own: they'd catch the lamp they carry
      const m = dissolve(eyeMaterial(C, col(color).multiplyScalar(kk || 1)), "uni", eyeSelf); m.userData.base = m.color.clone(); parts.eyeMats.push(m); return m; },
    eyesOn: (parent, color, x, y, z, r, kk) => {
      const em = k.eye(color, kk), g = new THREE.SphereGeometry(r, 6, 4);
      const pts = x === 0 ? [0] : [-x, x];
      for (const px of pts) { const me = new THREE.Mesh(g, em); me.position.set(px, y, z); parent.add(me); parts.eyes.push(me); }
    },
    /* the eyeless still have something warm about them for infravision to find: one dull mote */
    mote: (parent, x, y, z) => { const me = new THREE.Mesh(new THREE.SphereGeometry(.012, 5, 3), k.glow(ec, .55)); me.position.set(x, y, z); parent.add(me); parts.eyes.push(me); },
    Sp: (r, w, h) => new THREE.SphereGeometry(r, w || 8, h || 6),
    Cy: (a, b, h, s) => new THREE.CylinderGeometry(a, b, h, s || 6),
    Co: (r, h, s) => new THREE.ConeGeometry(r, h, s || 6),
    B: (x, y, z) => new THREE.BoxGeometry(x, y, z),
    Do: (r) => new THREE.DodecahedronGeometry(r, 0),
    To: (r, t, a, b, arc) => new THREE.TorusGeometry(r, t, a || 5, b || 12, arc),
  };
  return { k, group, inner, uSelf, eyeSelf, bodyMats, parts };
}

const wave = (t, f, ph) => Math.sin(t * f + (ph || 0));

// ------------------------------------------------------------------ plans
/* the classic hand-made ones from the prototype, kept as they were */
function classic(k, type, o = {}) {
  const { part, Sp, Cy, Co, B, mat, inner, parts, ec } = k;
  const eyes = (col, x, y, z, r, kk) => k.eyesOn(inner, col, x, y, z, r, kk);
  switch (type) {
    case "biped": {
      const cloak = mat("#38322b");
      part(Co(.24, .7, 7), cloak, 0, .35, 0); part(Sp(.12, 7, 5), cloak, 0, .74, .01);
      part(Co(.1, .18, 6), cloak, 0, .86, -.03).rotation.x = -.5;
      eyes(ec, .04, .76, .11, .014, 1.6); return true;
    }
    case "newt": {
      const s = mat(k.tone("#3b3529"));
      part(Sp(.07), s, 0, .055, 0).scale.set(.9, .55, 2); part(Sp(.05), s, 0, .07, .15).scale.set(1, .7, 1.2);
      part(Co(.03, .2, 5), s, 0, .045, -.22).rotation.x = -PI / 2;
      for (const [x, z] of [[-.08, .07], [.08, .07], [-.08, -.07], [.08, -.07]]) part(B(.06, .02, .025), s, x, .03, z);
      eyes(ec, .028, .095, .19, .012, 1.3); parts.fall = "flip"; return true;
    }
    case "gridbug": {
      const c = mat("#30293a");
      part(Sp(.08, 7, 5), c, 0, .09, 0).scale.set(1, .6, 1.1);
      for (const a of [.785, 2.356, 3.927, 5.498]) { const l = part(B(.018, .018, .22), c, Math.sin(a) * .1, .05, Math.cos(a) * .1); l.rotation.y = a; }
      eyes(ec, .025, .12, .075, .014, 1.5); parts.fall = "flip"; return true;
    }
    case "feye": {
      const fl = mat("#5f5852", { flatShading: false, roughness: .5 });
      part(Sp(.2, 14, 10), fl, 0, .55, 0);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(.203, 16, 8, 0, PI * 2, 0, .62), k.glow(ec, 1.7)); iris.rotation.x = PI / 2; iris.position.y = .55; inner.add(iris);
      const pm = k.glow("#000000"); const pupil = new THREE.Mesh(new THREE.SphereGeometry(.206, 12, 6, 0, PI * 2, 0, .24), pm); pupil.rotation.x = PI / 2; pupil.position.y = .55; inner.add(pupil);
      parts.eyes.push(iris, pupil); parts.big = true; parts.watch = true; parts.fall = "drop"; return true;
    }
    case "bat": batBody(k, o); return true;
    case "bee": {
      /* not an ant with wings: a bee is round and furry where an ant is lean and polished. A fuzzy thorax, a
         short waist, a fat abdomen in bands of amber and black hanging down behind with the sting at its tip,
         big dark eyes on the sides of the head, elbowed feelers, two pairs of clear wings on the back that blur
         as it hangs in the air, and its legs dangling under it. A queen is longer in the abdomen */
      const queen = !!o.queen;
      const fuzz = mat(k.tone("#5a4020", .15), { roughness: 1, flatShading: true }), amber = mat(k.tone("#b0821c", .2), { roughness: .55 });
      const blk = mat("#15120f", { roughness: .45, metalness: .15 }), eyeM = mat("#0c0b0a", { roughness: .12, metalness: .4 });
      inner.scale.setScalar(1.25);
      const th = part(Sp(.07, 8, 6), fuzz, 0, .2, .06); th.scale.set(1, .95, 1.05);
      for (let q = 0; q < 9; q++) {   // tufts on the thorax, so it reads furry, not shiny
        const a = q / 9 * PI * 2, tf = part(Sp(.026, 4, 3), fuzz, Math.cos(a) * .055, .2 + Math.sin(a) * .05, .06 + Math.sin(a * 2) * .02);
        tf.scale.set(1, 1, .7);
      }
      const hd = part(Sp(.045, 7, 5), blk, 0, .2, .145); hd.scale.set(1.15, 1, .8);
      for (const sd of [-1, 1]) part(Sp(.03, 6, 4), eyeM, sd * .038, .21, .145).scale.set(.6, 1.2, .9);   // the compound eyes
      part(Sp(.02, 5, 4), blk, 0, .2, -.01);   // the waist
      const ab = k.grp(inner, 0, .2, -.02); ab.rotation.x = .38; parts.gaster = ab;   // the abdomen, hanging down behind
      const bands = queen ? [.06, .072, .075, .07, .06, .046, .03] : [.064, .074, .07, .056, .038];
      bands.forEach((r, q) => part(Sp(r, 8, 5), q % 2 ? blk : amber, 0, 0, -.035 - q * .042, ab).scale.set(1, .88, .7));
      part(Co(.01, .05, 4), blk, 0, 0, -.035 - bands.length * .042, ab).rotation.x = -PI / 2;   // the sting
      parts.bwings = [];
      const wm = k.clear("#c9d2d6", .3, { side: THREE.DoubleSide, roughness: .1 });
      for (const sd of [-1, 1]) for (const [len, back] of [[.17, .1], [.11, .45]]) {
        const w = k.grp(inner, sd * .03, .26, .07); w.rotation.set(0, sd * back, 0);
        const m = part(Sp(1, 7, 3), wm, sd * len * .5, 0, -len * .08, w); m.scale.set(len * .5, .004, len * .22); m.castShadow = false;
        w.userData.sd = sd; parts.bwings.push(w);
      }
      for (const sd of [-1, 1]) {
        const an = k.grp(inner, sd * .02, .23, .18); an.rotation.set(-.5, sd * .35, 0); parts["ant" + sd] = an;   // feelers: a stalk, an elbow, a whip
        part(B(.008, .008, .06), blk, 0, 0, .03, an); part(B(.007, .007, .07), blk, 0, .025, .075, an).rotation.x = -.8;
        for (const [z, a] of [[.09, .5], [.06, 0], [.03, -.5]]) {   // legs hanging under it, the back pair longest
          const leg = k.grp(inner, sd * .03, .16, z); leg.rotation.y = a * sd * -.4;
          k.limb(leg, [0, 0, 0], [sd * .05, -.05, 0], .008, .007, blk, 4);
          k.limb(leg, [sd * .05, -.05, 0], [sd * .06, -.12 - (z < .05 ? .03 : 0), -.03], .007, .005, blk, 4);
          parts["leg" + sd + z] = leg;
        }
      }
      eyes(ec, .03, .215, .17, .01, 1.4); parts.fall = "drop"; return true;
    }
    case "ant": {
      const c = mat(k.tone(o.fire ? "#612814" : "#1b2133", .1), { roughness: .38, metalness: .25 });
      inner.scale.setScalar(1.25);
      part(Sp(.068, 8, 6), c, 0, .15, .2).scale.set(o.soldier ? 1.48 : 1, o.soldier ? 1.16 : .85, 1.1);
      part(Sp(.058, 7, 5), c, 0, .15, .07).scale.set(.9, .8, 1.5);
      part(Sp(.025, 6, 4), c, 0, .15, -.03);
      const g = part(Sp(.105, 9, 7), c, 0, .17, -.15); g.scale.set(1, .85, 1.45); parts.gaster = g;
      part(Co(.016, .09, 5), c, 0, .13, -.3).rotation.x = -PI / 2 - .4;
      for (const sd of [-1, 1]) {
        const reach = o.soldier ? .073 : .046;
        const hinge = [sd * reach, .13, .266 + reach];
        k.limb(inner, [sd * reach * .68,.14,.225], hinge, reach * .35, reach * .23, c, 5);
        k.limb(inner, hinge, [sd * .009,.143,hinge[2] + .023], reach * .23, .002, c, 5);
        const an = k.grp(inner, sd * .03, .2, .24);
        part(B(.01, .01, .17), c, 0, 0, .08, an); an.rotation.set(-.7, sd * .45, 0); parts["ant" + sd] = an;
        for (const [z, a] of [[.11, .55], [.07, 0], [.03, -.55]]) {
          const leg = k.grp(inner, sd * .04, .15, z);
          k.limb(leg, [0,0,0], [sd*.095,.043,0], .012,.009,c,5);
          k.limb(leg, [sd*.095,.043,0], [sd*.18,-.145,0], .01,.003,c,5);
          leg.rotation.set(0, -a * sd, 0); parts["leg" + sd + z] = leg;
        }
      }
      eyes(ec, .045, .17, .24, .016, 1.8); parts.fall = "flip"; return true;
    }
    case "gzombie": {
      const r = mat("#363126");
      part(Cy(.035, .03, .22, 5), r, -.055, .11, 0); part(Cy(.035, .03, .22, 5), r, .055, .11, 0);
      part(Cy(.1, .12, .3), r, 0, .36, .03).rotation.x = .35;
      part(Sp(.085, 7, 5), r, 0, .57, .11);
      const hat = part(Co(.07, .17, 6), mat("#3f2c1f"), .01, .68, .09); hat.rotation.z = .35; hat.rotation.x = -.2;
      for (const x of [-.11, .11]) part(Cy(.025, .022, .26, 5), r, x, .45, .17).rotation.x = PI / 2 - .15;
      eyes(ec, .03, .585, .185, .013, 1.5); return true;
    }
  }
  return false;
}

/* heads for anything with a neck: features are placed around the head's centre, facing +z */
function head(k, parent, o, hr, skin) {
  const { part, Sp, Co, Cy, B, mat, grp } = k;
  const hd = grp(parent, 0, 0, 0);
  const shape = o.head || "round";
  let eyeY = hr * .15, eyeZ = hr * .82, eyeX = hr * .38;
  if (shape === "skull") { part(Sp(hr, 7, 5), mat("#8a8272", { roughness: .7 }), 0, 0, 0, hd).scale.set(.9, 1.05, 1); part(B(hr * 1.1, hr * .4, hr * .8), mat("#7d7566"), 0, -hr * .7, hr * .15, hd); }
  else if (shape === "beak" || shape === "bird") { part(Sp(hr, 7, 5), skin, 0, 0, 0, hd); part(Co(hr * .4, hr * 1.4, 5), mat("#5d5040", { roughness: .5 }), 0, -hr * .15, hr * 1.2, hd).rotation.x = PI / 2 + .25; }
  else if (shape === "bull") { part(Sp(hr, 7, 5), skin, 0, 0, 0, hd).scale.set(1, .95, 1.1); part(B(hr * 1.1, hr * .9, hr * .9), skin, 0, -hr * .35, hr * .85, hd); eyeX = hr * .55; eyeZ = hr * .7; o.horns = o.horns || "big"; }
  else if (shape === "snout") { part(Sp(hr, 7, 5), skin, 0, 0, 0, hd); part(Co(hr * .5, hr * 1.3, 5), skin, 0, -hr * .25, hr * 1.05, hd).rotation.x = PI / 2; k.jaw(hd, [0, -hr * .48, hr * .45], [0, -hr * .5, hr * 1.45], hr * .3, hr * .1, skin); }
  else if (shape === "tentacles") {
    part(Sp(hr, 7, 5), skin, 0, 0, 0, hd).scale.set(1, 1.15, 1.05);
    for (let q = 0; q < 4; q++) { const x = (q - 1.5) * hr * .32; k.limb(hd, [x, -hr * .35, hr * .8], [x * 1.3, -hr * 2.1, hr * 1.05], hr * .14, hr * .06, skin, 4); }
  }
  else if (shape === "flat") { part(Sp(hr, 7, 5), skin, 0, 0, 0, hd).scale.set(1.2, .8, 1); eyeX = hr * .5; }
  else if (shape === "mandibles") {
    part(Sp(hr, 7, 5), skin, 0, 0, 0, hd).scale.set(1.15, .95, 1);
    for (const sd of [-1, 1]) { const m = part(Co(hr * .18, hr * 1.1, 4), mat("#2a241d", { roughness: .4 }), sd * hr * .35, -hr * .5, hr * 1.05, hd); m.rotation.set(PI / 2 + .3, 0, -sd * .5); }
  }
  else part(Sp(hr, 7, 5), skin, 0, 0, 0, hd);
  // around the head
  if (o.ears === "pointy" || o.ears === "big") { const L = o.ears === "big" ? 1.9 : 1.1; for (const sd of [-1, 1]) { const e = part(Co(hr * .22, hr * L, 4), skin, sd * hr * .95, hr * .2, -hr * .05, hd); e.rotation.z = -sd * 1.15; } }
  else if (o.ears === "round") for (const sd of [-1, 1]) part(Sp(hr * .28, 5, 4), skin, sd * hr * .75, hr * .7, 0, hd);
  if (o.beard) part(Co(hr * .75, hr * 1.7, 6), mat(o.beard === true ? "#3a3026" : o.beard), 0, -hr * 1.1, hr * .42, hd).rotation.x = PI + .25;
  if (o.tusks) for (const sd of [-1, 1]) part(Co(hr * .1, hr * .45, 4), mat("#9d9580", { roughness: .5 }), sd * hr * .32, -hr * .45, hr * .82, hd);
  if (o.horns) {
    const hm = mat("#2c2721", { roughness: .5 }), big = o.horns === "big";
    for (const sd of [-1, 1]) { const h = part(Co(hr * (big ? .2 : .13), hr * (big ? 1.4 : .7), 5), hm, sd * hr * (big ? .75 : .45), hr * .85, 0, hd); h.rotation.z = -sd * (big ? .9 : .3); h.rotation.x = big ? -.2 : -.3; }
  }
  if (o.hair) { const hm = mat(o.hair === true ? "#2e2620" : o.hair); part(Co(hr * 1.05, hr * 2.6, 7), hm, 0, -hr * .7, -hr * .35, hd).rotation.x = .12; part(Sp(hr * 1.06, 7, 5, ), hm, 0, hr * .12, -hr * .08, hd); }
  if (o.snakehair) { const hm = mat("#3a4a2a"); for (let q = 0; q < 7; q++) { const a = q / 7 * PI * 2; const s = part(Co(hr * .12, hr * .9, 4), hm, Math.sin(a) * hr * .7, hr * .65, Math.cos(a) * hr * .6 - hr * .1, hd); s.rotation.set(Math.cos(a) * .9, 0, -Math.sin(a) * .9); } }
  switch (o.hat) {
    case "cone": { const h = part(Co(hr * .82, hr * 2, 6), mat(o.hatCol || "#3f2c1f"), hr * .1, hr * 1.25, -hr * .05, hd); h.rotation.z = .35; h.rotation.x = -.2; break; }
    case "wizard": { const hm = mat(o.hatCol || "#2a2433"); part(Cy(hr * 1.5, hr * 1.5, hr * .08, 10), hm, 0, hr * .75, 0, hd); const h = part(Co(hr * .8, hr * 2.6, 7), hm, 0, hr * 2, -hr * .1, hd); h.rotation.x = -.25; break; }
    case "hood": { const hm = mat(o.hatCol || "#2f2a24"); part(Sp(hr * 1.22, 7, 5), hm, 0, hr * .1, -hr * .12, hd); part(Co(hr * .8, hr * 1.4, 6), hm, 0, hr * .5, -hr * .9, hd).rotation.x = -1.1; eyeZ = hr * .95; break; }
    case "cap": part(new THREE.SphereGeometry(hr * 1.08, 8, 4, 0, PI * 2, 0, PI / 2), mat(o.hatCol || "#3a3128"), 0, hr * .12, 0, hd); break;
    case "kop": { const hm = mat("#1c2236", { roughness: .6 }); part(Cy(hr * .78, hr * .95, hr * 1.5, 8), hm, 0, hr * 1.2, -hr * .05, hd); part(Sp(hr * .78, 8, 4), hm, 0, hr * 1.95, -hr * .05, hd).scale.y = .6; part(Sp(hr * .2, 5, 3), mat("#c9ad5c", { metalness: .7, roughness: .3 }), 0, hr * 1.2, hr * .8, hd); break; }
    case "fedora": fedora(k, hd, hr, o.hatCol); break;
    case "tophat": { const hm = mat(o.hatCol || "#20321e"); part(Cy(hr * 1.25, hr * 1.25, hr * .1, 10), hm, 0, hr * .75, 0, hd); part(Cy(hr * .7, hr * .75, hr * 1.2, 8), hm, 0, hr * 1.4, 0, hd); break; }
    case "crown": { const cm = mat("#8f7a3c", { metalness: .75, roughness: .3 }); part(new THREE.CylinderGeometry(hr * .78, hr * .7, hr * .45, 7, 1, true), cm, 0, hr * .85, 0, hd); for (let q = 0; q < 7; q++) { const a = q / 7 * PI * 2; part(Co(hr * .12, hr * .38, 3), cm, Math.sin(a) * hr * .74, hr * 1.25, Math.cos(a) * hr * .74, hd); } break; }
    case "halo": part(k.To(hr * .85, hr * .06, 4, 16), k.lum("#efe3b0", .9), 0, hr * 1.5, -hr * .1, hd).rotation.x = PI / 2 - .2; break;
  }
  // eyes
  const er = hr * (o.eyeK || .16), ek = o.eyeGlow || 1.6;
  if (o.noEyes) k.mote(hd, 0, 0, hr * .7);
  else if (o.oneEye) k.eyesOn(hd, k.ec, 0, eyeY + hr * .05, eyeZ, er * 1.7, ek);
  else if (o.fourEyes) { k.eyesOn(hd, k.ec, eyeX * .7, eyeY + hr * .25, eyeZ * .95, er, ek); k.eyesOn(hd, k.ec, eyeX * 1.2, eyeY - hr * .05, eyeZ * .85, er, ek); }
  else k.eyesOn(hd, k.ec, eyeX, eyeY, eyeZ, er, ek);
  return hd;
}

/* wings, folded back or spread: membrane (bat, demon, dragon) or feathered (angel, bird). Each side is a group the
   idle motion rolls (rotation.z) to flap; how it's held (style) sits on a group inside, so a flap moves the held pose.
     style "spread" (the default): out to the side and back; "folded": laid back along the flanks, the way a
     dragon on the ground carries them; "raised": up behind the shoulders, a balrog's
   A membrane wing is built like a bat's or a dragon's: an arm bone out to the wrist, three finger bones fanning
   back from it, and skin between them that sags in a scallop between each pair of tips. A plain paddle read as
   a board seen from above. */
function wings(k, parent, x, y, z, span, m, feather, style) {
  const out = [];
  const bm = feather ? null : k.mat(m.color.clone().multiplyScalar(.7), { roughness: .6 });   // the bones, darker than the skin
  for (const sd of [-1, 1]) {
    const w = k.grp(parent, sd * x, y, z), hold = k.grp(w, 0, 0, 0);
    if (feather === "insect") {   // a fly's: two clear, veined blades laid back over the body (Baalzebub)
      const cm = k.clear("#3a3c36", .38, { side: THREE.DoubleSide, roughness: .15 });
      for (const [a, l] of [[2.6, 1], [2.85, .8]]) { const b = k.part(k.Sp(span * .5 * l, 8, 3), cm, sd * Math.sin(a) * span * .45 * l, 0, Math.cos(a) * span * .45 * l, hold); b.scale.set(.3, .04, 1); b.rotation.y = sd * a; }
    } else if (feather) {
      k.part(k.B(span * .9, .015, span * .32), m, sd * span * .45, 0, 0, hold);
      k.part(k.B(span * .6, .015, span * .3), m, sd * span * .35, -.01, -span * .2, hold);
    } else {
      const V = (a, b, c) => [sd * a * span, b * span, c * span];
      const root = [0, 0, 0], wrist = V(.42, .3, -.12), heel = V(.05, -.28, -.42);
      const tips = [V(1.0, .16, -.22), V(.86, -.16, -.55), V(.5, -.3, -.66)];
      const r0 = Math.max(.006, span * .035);
      k.limb(hold, root, wrist, r0, r0 * .8, bm, 4);
      for (const t of tips) k.limb(hold, wrist, t, r0 * .7, r0 * .25, bm, 4);
      k.part(k.Co(r0 * .9, span * .12, 4), bm, ...V(.42, .36, -.1), hold).rotation.z = -sd * .5;   // the thumb's hook at the wrist
      // the skin: a fan from the wrist, sagging toward it between the tips (the scallops), down to the heel
      const sag = (a, b, kk) => a.map((v, i) => (v + b[i]) / 2 * (1 - kk) + wrist[i] * kk + (i === 1 ? span * .07 : 0));   // and billows a little, so the lamp doesn't lie flat on it
      const rim = [tips[0], sag(tips[0], tips[1], .3), tips[1], sag(tips[1], tips[2], .3), tips[2], sag(tips[2], heel, .22), heel, sag(heel, root, .1), root];
      const pos = [];
      for (let i = 0; i < rim.length - 1; i++) pos.push(...wrist, ...(sd > 0 ? rim[i] : rim[i + 1]), ...(sd > 0 ? rim[i + 1] : rim[i]));
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
      g.userData.thin = 1;   // a membrane: the lamp comes through it (skin.js)
      k.part(g, m, 0, 0, 0, hold);
    }
    // (rotation.y = sd * a swings the wing's span toward the tail; the roll is applied first, about the shoulder)
    if (style === "folded") hold.rotation.set(0, sd * 1.35, -sd * .3);
    else if (style === "mantle") hold.rotation.set(-.1, sd * 1.12, sd * .3);   // a dragon's, half raised: the wrist up over the shoulder, the skin down the flank
    else if (style === "raised") hold.rotation.set(0, sd * .35, sd * .8);
    w.rotation.y = -sd * .5; w.rotation.z = sd * .35;
    out.push(w);
  }
  return out;
}

/* anything that stands like a person: tall or squat, hunched, robed, floating, blocky, winged */
function humanoid(k, o) {
  const { part, Sp, Cy, Co, B, mat, grp, inner, parts } = k;
  const H = o.h || .8, bw = o.bulk || 1, hunch = o.hunch || 0;
  const skin = o.ghost ? k.clear("#9a9a96", .3, { roughness: 1 }) : o.glass ? k.clear(k.tone(o.skin, .2), .45, o.skinOpt) : mat(k.tone(o.skin || "#3d362d"), o.skinOpt);
  const cloth = o.ghost || !o.cloth ? skin : mat(k.tone(o.cloth, .1));
  const float = !!o.float, robe = !!(o.robe || float), blocky = !!o.blocky;
  const legL = float ? H * .3 : H * (o.legs || .42), hipY = legL + (float ? H * .14 : 0);
  const torsoH = H * (o.torso || .36), shW = .1 * bw, hipW = .065 * bw, armL = H * (o.arms || .37);
  const rod = (p, a, b, r0, r1, m) => blocky ? (() => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d); const me = part(B(r0 * 2, L, r0 * 2), m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, p); me.quaternion.setFromUnitVectors(UP, new THREE.Vector3(...d).normalize()); return me; })() : k.limb(p, a, b, r0, r1, m);
  // legs
  if (!robe) {
    parts.legs = [];
    for (const sd of [-1, 1]) {
      const lg = grp(inner, sd * hipW * .75, hipY, 0);
      rod(lg, [0, 0, 0], [0, -legL + .02, 0], .034 * bw, .027 * bw, cloth === skin ? skin : (o.legMat || cloth));
      part(B(.05 * bw, .025, .085 * (o.feet || 1)), skin, 0, -legL + .012, .02, lg);
      parts.legs.push(lg);
    }
  } else {
    const r = part(Co(hipW * 2.3 + (float ? .02 : 0), hipY + .04, 7, ), cloth, 0, (hipY + .04) / 2 + (float ? H * .06 : 0), 0);
    if (float) { r.scale.set(1, 1, .85); parts.hem = r; }
  }
  // torso, pivoting at the hips so it can hunch
  const torso = parts.torso = grp(inner, 0, hipY, 0); torso.rotation.x = hunch;
  if (blocky) part(B(shW * 2.1, torsoH, shW * 1.3), cloth, 0, torsoH / 2, 0, torso);
  else { const tb = part(Cy(shW, hipW * 1.15, torsoH, 7), cloth, 0, torsoH / 2, 0, torso); tb.scale.z = .72 * (o.chest || 1); }
  if (o.belly) part(Sp(hipW * 1.5, 7, 5), cloth, 0, torsoH * .35, hipW * .55, torso).scale.set(1.1, 1, 1);
  if (o.wrap) { const wm = mat("#6e6654"); for (let q = 0; q < 4; q++) part(Cy(shW * 1.02 - q * .006, shW * 1.02 - q * .006, .012, 7), wm, 0, torsoH * (.2 + q * .2), 0, torso).scale.z = .74; }
  if (o.collar) part(new THREE.CylinderGeometry(shW * 1.5, shW * .9, torsoH * .5, 7, 1, true), mat("#1b1716", { side: THREE.DoubleSide }), 0, torsoH * 1.02, -.01, torso);
  if (o.cloak) { const ch = torsoH + hipY * .8; part(new THREE.CylinderGeometry(shW * 1.05, shW * 1.6, ch, 8, 1, true, PI * .25, PI * 1.5), mat(k.tone(o.cloak, .06), { side: THREE.DoubleSide }), 0, torsoH - ch / 2 + .01, -.012, torso); }   // open at the front
  // head, on a short neck
  const hr = H * .085 * (o.headK || 1);
  const neck = grp(torso, 0, torsoH + hr * (o.neckK || .9), (o.headFwd || 0) + hunch * .04);
  const heads = o.twoHeads ? [-1, 1] : [0];
  parts.heads = heads.map((sd) => { const h = head(k, neck, o, hr, skin); h.position.x = sd * hr * 1.15; h.rotation.z = sd * -.12; return h; });
  parts.head = parts.heads[0];
  // arms
  parts.arms = [];
  for (const sd of [-1, 1]) {
    const am = grp(torso, sd * (shW + .018 * bw), torsoH * .9, 0);
    rod(am, [0, 0, 0], [0, -armL, 0], .028 * bw, .022 * bw, o.sleeve ? cloth : skin);
    if (o.claws) part(Co(.02 * bw, .06, 4), mat("#2a241e"), 0, -armL - .03, .01, am).rotation.x = PI;
    else part(blocky ? B(.05 * bw, .05 * bw, .05 * bw) : Sp(.027 * bw, 5, 4), skin, 0, -armL, 0, am);
    am.rotation.z = sd * (o.armOut || .12);
    am.userData.rx = o.armsFwd ? -1.35 : (o.armRx || 0); am.rotation.x = am.userData.rx;
    parts.arms.push(am);
  }
  if (o.extraArms) for (const y of [.62, .38]) for (const sd of [-1, 1]) { const am = grp(torso, sd * (shW + .01), torsoH * y, .01); rod(am, [0, 0, 0], [0, -armL * .9, 0], .022 * bw, .018 * bw, skin); am.rotation.set(-.5, 0, sd * (.6 + y)); }
  if (o.wings) parts.wings = wings(k, torso, shW * .6, torsoH * .85, -shW * .6, H * (o.wingK || .42), o.wingMat || mat(k.tone(o.wingCol || "#2a2420", .08), { side: THREE.DoubleSide }), o.wings === "feather");
  if (o.tail) { parts.tail = grp(inner, 0, hipY * .9, -hipW); k.limb(parts.tail, [0, 0, 0], [0, -hipY * .6, -H * .3], .025 * bw, .008, skin, 4); }
  if (o.snakeTail) { // a serpent's body where the legs would be
    const sm = skin; parts.segs = [];
    for (let q = 0; q < 6; q++) { const r = .085 * bw * (1 - q * .1); const m = part(Sp(r, 7, 5), sm, 0, r * .7, -q * r * 1.5 + .02); m.scale.set(1, .7, 1.4); parts.segs.push(m); }
  }
  if (float) parts.fall = "drop";
  parts.kind = "humanoid"; parts.float = float; parts.gait = o.gait || (o.armsFwd ? "shamble" : "walk"); parts.bobK = o.bob ?? 1; parts.swayK = o.sway ?? 1;
}

/* four legs: from rats to horses to mastodons */
function quad(k, o) {
  const { part, Sp, Co, Cy, B, mat, grp, inner, parts } = k;
  const L = o.len || 1, Hl = o.leg || .26, G = o.girth || 1, y = Hl + .05 * G;
  const f = mat(k.tone(o.fur || "#322b25"), o.furOpt);
  const body = part(Sp(.13 * G, 8, 6), f, 0, y, 0); body.scale.set(.85, .8 * (o.deep || 1), 1.9 * L); parts.body = body;
  if (o.hump) part(Sp(.11 * G, 7, 5), f, 0, y + .08 * G, .12 * L).scale.set(.9, .8, 1.2);
  // neck and head
  const nk = o.neck || 0, hk = o.headK || 1;
  const hx = 0, hy = y + .09 * G + nk * .3, hz = .25 * L * Math.max(1, G * .9) + .02 + nk * .06;
  if (nk > .05) k.limb(inner, [0, y + .03, .2 * L * G], [hx, hy - .02, hz - .03], .055 * G, .04 * G * hk, f);
  const hd = parts.head = grp(inner, hx, hy, hz);
  part(Sp(.085 * hk, 7, 5), f, 0, 0, 0, hd);
  if (o.snout !== 0) {
    const sl = .14 * hk * (o.snout || 1), sz = .1 * hk * (.7 + .3 * (o.snout || 1));
    part(Co(.045 * hk, sl, 5), f, 0, -.02 * hk, sz, hd).rotation.x = PI / 2;
    if (o.horn !== "tusks") k.jaw(hd, [0, -.045 * hk, .03 * hk], [0, -.048 * hk, sz + sl * .38], .028 * hk, .01 * hk, f);
  }
  const er = .028 * hk;
  if (o.ears === "round") for (const sd of [-1, 1]) part(Sp(er * 1.2, 5, 4), f, sd * .05 * hk, .07 * hk, -.01, hd);
  else if (o.ears === "big") for (const sd of [-1, 1]) { const e = part(Sp(.09 * hk, 6, 4), f, sd * .085 * hk, .01, -.03, hd); e.scale.set(.25, 1.1, 1); }
  else if (o.ears === "floppy") for (const sd of [-1, 1]) { const e = part(B(.025 * hk, .08 * hk, .045 * hk), f, sd * .075 * hk, -.01, -.01, hd); e.rotation.z = sd * .3; }
  else if (o.ears !== "none") { part(Co(er, .09 * hk, 4), f, -.045 * hk, .09 * hk, -.01, hd); part(Co(er, .09 * hk, 4), f, .045 * hk, .09 * hk, -.01, hd); }
  const horn = mat("#9a917c", { roughness: .45 });
  if (o.horn === "uni") { const h = part(Co(.016 * hk, .2 * hk, 5), mat(o.hornCol || "#cfc6ad", { roughness: .35 }), 0, .085 * hk, .07 * hk, hd); h.rotation.x = .75; }
  if (o.horn === "nose") { const h = part(Co(.03 * hk, .13 * hk, 5), horn, 0, .02 * hk, .19 * hk, hd); h.rotation.x = .5; }
  if (o.horn === "two") for (const sd of [-1, 1]) { const h = part(Co(.018 * hk, .13 * hk, 4), horn, sd * .055 * hk, .07 * hk, .01, hd); h.rotation.set(-.3, 0, -sd * .8); }
  if (o.horn === "tusks") {
    for (const sd of [-1, 1]) { k.limb(hd, [sd * .04 * hk, -.05 * hk, .1 * hk], [sd * .06 * hk, -.14 * hk, .24 * hk], .014 * hk, .006 * hk, horn, 4); }
    const tr = grp(hd, 0, -.03 * hk, .14 * hk); parts.trunk = tr;
    k.limb(tr, [0, 0, 0], [0, -.12 * hk, .07 * hk], .028 * hk, .02 * hk, f); k.limb(tr, [0, -.12 * hk, .07 * hk], [0, -.24 * hk, .05 * hk], .02 * hk, .014 * hk, f);
  }
  if (o.mane) { const mm = mat(k.tone(o.maneCol || "#1d1915", .05)); for (let q = 0; q < 4; q++) { const tq = q / 3; part(B(.012, .05, .045), mm, 0, y + .1 + (hy - y - .05) * tq, .2 * L + (hz - .2 * L) * tq - .03, inner).rotation.x = -.6; } }
  if (o.antennae) for (const sd of [-1, 1]) { const a = grp(hd, sd * .03, .06, .05); k.limb(a, [0, 0, 0], [sd * .06, .14, .1], .006, .004, f, 4); part(Sp(.018, 5, 3), f, sd * .06, .14, .1, a).scale.set(1, .4, 1.6); parts["ant" + sd] = a; }
  k.eyesOn(hd, k.ec, .038 * hk, .02 * hk, .065 * hk, .016 * hk, o.eyeGlow || 1.9);
  // legs: front pair under the chest, back pair under the haunch
  parts.legs = [];
  for (const [sd, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const lg = grp(inner, sd * .07 * G, y - .03, z * .16 * L * Math.max(1, G * .9));
    k.limb(lg, [0, 0, 0], [0, -y + .03 + .01, 0], .022 * G * (o.legK || 1), .018 * G * (o.legK || 1), f, 5);
    if (o.hooves) part(Cy(.022 * G, .025 * G, .03, 5), mat("#1e1a16"), 0, -y + .045, 0, lg);
    parts.legs.push(lg);
  }
  // tail
  const tm = o.tailCol ? mat(o.tailCol) : f;
  const tail = parts.tail = grp(inner, 0, y + .04, -.22 * L * Math.max(1, G * .9));
  switch (o.tail || "brush") {
    case "brush": part(Co(.04, .22, 5), tm, 0, -.02, -.08, tail).rotation.x = -2.2; break;
    case "bushy": part(Sp(.05, 6, 4), tm, 0, -.06, -.12, tail).scale.set(1, 1, 2.6); tail.rotation.x = .35; break;
    case "thin": k.limb(tail, [0, 0, 0], [0, -y + .02, -.32 * L], .012, .004, tm, 4); break;
    case "long": k.limb(tail, [0, 0, 0], [0, -y * .6, -.25], .02, .012, tm, 4); part(Co(.035, .16, 5), tm, 0, -y * .65, -.28, tail).rotation.x = -2.6; break;
    case "stub": part(Sp(.03, 5, 4), tm, 0, 0, -.02, tail); break;
    case "paddle": k.limb(tail, [0, 0, 0], [0, -.05, -.22], .02, .012, tm, 4); part(B(.07, .01, .06), tm, 0, -.05, -.25, tail); break;
  }
  parts.kind = "quad"; parts.y = y;
}

/* birds: the cockatrice's chicken stance with a lizard's tail, or a raven on the wing */
function bird(k, o) {
  const { part, Sp, Co, B, mat, grp, inner, parts } = k;
  const f = mat(k.tone(o.fur || "#3a3328")), fly = !!o.fly, y = fly ? .48 : .2;
  const body = part(Sp(.09, 8, 6), f, 0, y, 0); body.scale.set(.85, .85, 1.35);
  const hd = parts.head = grp(inner, 0, y + (fly ? .02 : .14), fly ? .13 : .1);
  if (!fly) k.limb(inner, [0, y + .04, .06], [0, y + .12, .1], .035, .025, f);
  part(Sp(.05, 7, 5), f, 0, 0, 0, hd);
  part(Co(.018, .07, 4), mat("#6a5a3c", { roughness: .45 }), 0, -.008, .065, hd).rotation.x = PI / 2;
  if (o.comb) part(B(.01, .04, .05), mat("#4a2a22"), 0, .05, .0, hd);
  k.eyesOn(hd, k.ec, .03, .012, .035, .011, 1.7);
  if (fly) parts.wings = wings(k, inner, .05, y + .02, 0, .2, mat(k.tone("#24201c"), { side: THREE.DoubleSide }), true);
  else { for (const sd of [-1, 1]) { const w = part(Sp(.06, 6, 4), f, sd * .07, y + .01, -.01); w.scale.set(.3, .75, 1.3); }
    parts.legs = [];
    for (const sd of [-1, 1]) { const lg = grp(inner, sd * .035, y - .05, 0); k.limb(lg, [0, 0, 0], [0, -y + .06, .01], .01, .008, mat("#4a3e2a"), 4); part(B(.04, .01, .05), mat("#4a3e2a"), 0, -y + .055, .02, lg); parts.legs.push(lg); } }
  const tail = parts.tail = grp(inner, 0, y, -.11);
  if (o.lizardTail) { k.limb(tail, [0, 0, 0], [0, -y + .03, -.22], .03, .008, mat(k.tone("#3b3a2b")), 5); }
  else part(B(.06, .01, .1), f, 0, .01, -.04, tail).rotation.x = -.35;
  if (fly) parts.fall = "drop";
  parts.kind = "bird"; parts.fly = fly; parts.y = y;
}

/* Legs fan out from the thorax. Each bends up from a short hip, folds
   over a heavy knee and tapers right down to the point touching the floor. */
function crawler(k, o) {
  const { part, Sp, mat, grp, inner, parts } = k;
  const spider = o.kind === "spider", centipede = o.kind === "centipede";
  const c = mat(k.tone(o.shell || (spider ? "#222027" : "#262220")), { roughness: .45, metalness: .15 });
  const rnd = mulberry(73);
  const legPair = (z, y, len, a, r, root = inner) => {
    const arch = len * .27;
    for (const sd of [-1, 1]) {
      const lg = grp(root, sd * .036, root === inner ? y : 0, z);
      const path = [[0, 0, 1.45], [.22, -.009, 1.24], [.55, arch * .94, 1.04],
        [.61, arch, 1.17], [.68, arch * .81, .84], [.93, -.63 * y, .59], [1, -y + .002, .22]];
      part(lump(path.map(([x, h, w]) => [sd * len * x, h, 0, r * w]), 4, rnd, .04), c, 0, 0, 0, lg);
      lg.rotation.set(0, sd * a, 0, "YZX"); parts.legs.push(lg);
    }
  };
  parts.legs = [];
  parts.fall = "flip"; parts.kind = "crawler";
  if (o.kind === "scorpion") { scorpionBody(k, c, legPair); return; }

  const joint = mat(k.tone(centipede ? "#995326" : spider ? "#52443e" : "#4b4033", .06), { roughness: .51 });
  const arch = (g, m, path, sides = 5) => part(lump(path, sides, rnd, .035), m, 0, 0, 0, g);
  const shell = (g, path) => part(tube(path, 10, rnd, .032), c, 0, 0, 0, g);
  if (centipede) {
    // The leg roots and feelers ride on the moving segments. Two long
    // trailing legs bracket the last, smallest plate.
    parts.segs = [];
    for (let i = 0; i < 10; i++) {
      const seg = grp(inner, 0, .037, .2 - .045 * i), w = .046 + .008 * Math.sin(i * .51) - .002 * i;
      parts.segs.push(seg);
      part(Sp(w, 8, 5), i ? c : joint, 0, 0, 0, seg).scale.set(1, .65, .81);
      if (i) part(Sp(w, 8, 4), joint, 0, -.003, .015, seg).scale.set(.94, .6, .5);
      legPair(0, .037, .081 - .002 * i, -.39 + .097 * i, .007, seg);
    }
    const head = parts.head = parts.segs[0];
    for (const d of [-1, 1]) {
      arch(head, joint, [[d * .018, .01, .024, .008], [d * .048, .051, .071, .005], [d * .09, .038, .122, .002]]);
      arch(parts.segs[9], joint, [[d * .012, 0, 0, .01], [d * .044, -.014, -.064, .007], [d * .062, .021, -.103, 0]]);
    }
    k.eyesOn(head, k.ec, .021, .014, .031, .01, 1.6);
  } else if (spider) {
    // A low, hard face almost level with the floor. The abdomen hangs
    // behind it on a narrow waist, its highest point well to the rear.
    const hd = parts.head = grp(inner, 0, .079, .054);
    shell(hd, [[0, .006, -.083, .024], [0, .009, -.04, .058, .047], [0, .004, .016, .068, .042],
      [0, -.002, .061, .049, .035], [0, -.01, .073, .026, .019]]);
    const ab = parts.gaster = grp(inner, 0, .115, -.108);
    const size = o.giant ? 1.06 : .87;
    ab.scale.set(size, .89, size);
    shell(ab, [[0, .042, -.153, .012], [0, .062, -.115, .054, .068], [0, .051, -.061, .083, .102],
      [0, .014, .009, .088, .088], [0, -.004, .069, .048, .057], [0, -.022, .119, .02, .019]]);
    for (const d of [-1, 1]) {
      arch(ab, c, [[d * .019, .032, -.123, .014], [d * .022, 0, -.149, .009], [d * .016, -.019, -.164, 0]]);
      // A pair of heavy hooked jaws inside the slender palps.
      arch(hd, c, [[d * .044, -.005, .039, .014], [d * .069, -.021, .075, .01],
        [d * .065, -.049, .115, .007], [d * .049, -.052, .145, 0]]);
      arch(hd, joint, [[d * .022, -.009, .058, .021], [d * .028, -.024, .086, .017],
        [d * .023, -.047, .099, .01], [d * .009, -.067, .078, 0]]);
      arch(hd, c, [[d * .009, .022, .047, .009], [d * .045, .027, .022, .012],
        [d * .052, .017, -.026, .003]]);
    }
    // Thin distal segments. Each knee stands at a different height
    // and the two foremost legs reach out beyond the jaws.
    const span = [[.099, -1.04, .296, .138], [.069, -.37, .268, .174],
      [.04, .31, .245, .145], [.016, 1.02, .302, .178]];
    for (const [z, a, reach, archY] of span) for (const d of [-1, 1]) {
      const leg = grp(inner, d * .034, .079, z);
      const len = reach * (.94 + .1 * rnd()), y = archY * (.91 + .15 * rnd());
      leg.rotation.set(0, d * (a + .16 * (rnd() - .5)), 0, "YZX");
      const x = d * len, r = o.giant ? .013 : .011;
      arch(leg, c, [[0, 0, 0, r * 1.25], [x * .17, .01, 0, r], [x * .48, y * .91, 0, r * .81],
        [x * .54, y, 0, r], [x * .596, y * .91, 0, r * .78], [x * .81, .018, -.002, r * .57],
        [x * .946, -.049, .005, r * .46], [x, -.078, .011, .001]], 4);
      // A spur breaks the silhouette at the knee. Bristles angle
      // down the outside of the shin on the larger species.
      arch(leg, joint, [[x * .5, y * .947, 0, r * .72], [x * .55, y + .001, 0, r * .89],
        [x * .602, y + .021, -.003, 0]], 4);
      if (o.giant) for (let i = 0; i < 3; i++) {
        const t = .2 + .26 * i, sx = x * (.596 + .214 * t), sy = y * .91 * (1 - t) + .018 * t;
        arch(leg, c, [[sx, sy, 0, .0045], [sx + d * .02, sy - .009, -.017 * i, 0]], 4);
      }
      parts.legs.push(leg);
    }
    k.eyesOn(hd, k.ec, .014, .022, .07, .0095, 1.32);
    k.eyesOn(hd, k.ec, .034, .019, .064, .006, 1.14);
    k.eyesOn(hd, k.ec, .024, .032, .046, .0045, 1.02);
  } else {
    // A beetle's two wing cases meet at a deep seam behind the collar.
    shell(inner, [[0, .076, -.211, .031], [0, .082, -.161, .122, .082, .05],
      [0, .079, -.06, .145, .11, .059], [0, .081, .059, .12, .09, .055]]);
    for (const d of [-1, 1]) {
      const plate = grp(inner, d * .069, .1, -.076);
      shell(plate, [[-d * .043, -.008, -.146, .017], [-d * .015, .019, -.105, .06, .051],
        [d * .003, .034, -.038, .081, .076], [0, .037, .056, .077, .081], [-d * .005, .032, .132, .062, .069]]);
    }
    shell(inner, [[0, .117, .048, .12, .079], [0, .12, .086, .134, .085], [0, .096, .151, .093, .06]]);
    const hd = parts.head = grp(inner, 0, .088, .17);
    part(Sp(.078, 9, 6), c, 0, 0, 0, hd).scale.set(1.12, .76, 1);
    for (const d of [-1, 1]) {
      arch(hd, joint, [[d * .042, -.008, .039, .026], [d * .064, -.02, .092, .022],
        [d * .061, -.012, .127, .014], [d * .022, .009, .16, 0]], 6);
      arch(hd, c, [[d * .065, .014, .008, .009], [d * .142, .077, .045, .006], [d * .155, .071, .102, .011]]);
    }
    for (const [z, a] of [[.113, -.69], [.015, .01], [-.088, .7]]) legPair(z, .072, .23, a, .017);
    k.eyesOn(hd, k.ec, .059, .018, .051, .016, 1.7);
  }
}

/* A bat: a small furred body slung under its wings, a pug face, tall ears. The wings are built as a bat's are: an arm
   out to the wrist (parts.wings, the shoulder joints), then a hand (parts.hands) of three long fingers with the skin
   stretched between them, its trailing edge scalloped between the finger tips. The skin is a thin sheet: the lamp
   behind it shows through red (skin.js). In flight the arm beats and the hand folds back on each upstroke (idleBody).
   o.vamp: a vampire bat's nose-leaf and fangs. o.fur: its colour. */
function batBody(k, o) {
  const { part, Sp, Co, mat, grp, inner, parts } = k;
  const fur = mat(k.tone(o.fur || "#2c2420", .06), { roughness: 1 }), skinM = mat(k.tone(o.wing || "#211a17", .04), { roughness: .7, side: THREE.DoubleSide });
  const bd = grp(inner, 0, .52, 0); parts.batBody = bd;
  part(Sp(.042, 8, 6), fur, 0, 0, 0, bd).scale.set(1, .92, 1.45);   // the body
  const hd = parts.head = grp(bd, 0, .014, .062);
  part(Sp(.032, 8, 6), fur, 0, 0, 0, hd).scale.set(1.05, .95, 1);
  part(Sp(.017, 6, 4), fur, 0, -.008, .026, hd).scale.set(1.1, .8, .9);   // the snout, short and blunt
  for (const sd of [-1, 1]) {   // the ears, tall and wide
    const ear = grp(hd, sd * .017, .02, -.004); ear.rotation.z = -sd * .28;
    const e = part(Co(.016, .055, 4), fur, 0, .026, 0, ear); e.scale.z = .45;
  }
  if (o.vamp) {
    part(Co(.008, .022, 4), fur, 0, .006, .04, hd).rotation.x = -.25;   // the nose-leaf
    const fang = mat("#d8d0bf", { roughness: .3 }); fang.userData.noShade = true;
    for (const sd of [-1, 1]) part(Co(.003, .012, 3), fang, sd * .007, -.022, .03, hd).rotation.x = PI;
  }
  k.eyesOn(hd, k.ec, .014, .008, .027, .0065, 1.6);
  for (const sd of [-1, 1]) { const l = k.limb(bd, [sd * .015, -.02, -.04], [sd * .022, -.03, -.085], .004, .003, fur, 3); l.castShadow = false; }   // the feet, trailing
  // the wings: the inner skin on the arm (shoulder, elbow, wrist, back to the flank), the outer on the hand
  const sheet = (pts, tris) => {
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts.flat(), 3)); g.setIndex(tris); g.computeVertexNormals(); g.userData.thin = true; return g;
  };
  parts.wings = []; parts.hands = [];
  for (const sd of [-1, 1]) {
    const sh = grp(bd, sd * .03, .012, .008);
    const E = [sd * .065, .004, -.012], W = [sd * .13, .01, .02];
    k.limb(sh, [0, 0, 0], E, .006, .005, fur, 4); k.limb(sh, E, W, .005, .004, fur, 4);
    const inner_ = part(sheet([[0, 0, 0], E, W, [sd * .11, -.004, -.1], [sd * .055, -.006, -.1], [0, -.01, -.075]], [0, 1, 5, 1, 4, 5, 1, 2, 4, 2, 3, 4]), skinM, 0, 0, 0, sh);
    inner_.castShadow = true;
    const hand = grp(sh, ...W);
    const T1 = [sd * .1, .006, .06], T2 = [sd * .155, -.002, -.025], T3 = [sd * .09, -.006, -.12];
    for (const T of [T1, T2, T3]) k.limb(hand, [0, 0, 0], T, .003, .0015, fur, 3);
    const m12 = [sd * .11, .002, .004], m23 = [sd * .1, -.004, -.065], m3b = [sd * -.01, -.008, -.12];   // the scallops between the tips, pulled in
    part(sheet([[0, 0, 0], T1, m12, T2, m23, T3, m3b], [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6]), skinM, 0, 0, 0, hand);
    parts.wings.push(sh); parts.hands.push(hand);
  }
  parts.fly = true; parts.fall = "drop";
}

/* A scorpion, built as one: a flat head-shield, a back of overlapping plates widening and narrowing again, and from its
   end the tail, five segments each on its own joint, arched up over the back to the bulb and the hooked sting held
   forward over the head. In front the pincers, the big thing about it: an arm in two parts, a swollen hand and two
   fingers, the outer one on a joint that opens and snaps shut (parts.chelae). Four pairs of legs, splayed. NetHack's
   scorpion claws twice and stings: accentBody pinches with the pincers in turn and whips the tail over. */
function scorpionBody(k, c, legPair) {
  const { part, Sp, Co, grp, inner, parts } = k;
  part(Sp(.05, 8, 5), c, 0, .062, .075).scale.set(1.05, .42, 1.05);   // the head-shield
  for (let i = 0; i < 6; i++) {   // the plates of the back, each overlapping the next
    const z = .03 - i * .036, w = .052 + .012 * Math.sin(PI * (i + 1) / 7);
    part(Sp(.05, 8, 5), c, 0, .064 - i * .002, z).scale.set(w / .05, .42, .5);
  }
  // the tail: each segment on the joint of the one before, curling up and over (+x lifts a segment that points back)
  parts.tailJ = [];
  let par = inner, at = [0, .062, -.18];
  const segs = [[.05, .022, .95], [.048, .021, .62], [.048, .02, .6], [.05, .019, .58], [.054, .018, .5]];
  for (const [L, r, a] of segs) {
    const j = grp(par, ...at); j.rotation.x = j.userData.rx = a; parts.tailJ.push(j);
    k.limb(j, [0, 0, 0], [0, 0, -L], r, r * .88, c, 6); part(Sp(r * 1.02, 6, 4), c, 0, 0, 0, j);
    par = j; at = [0, 0, -L];
  }
  const tel = grp(par, ...at); tel.rotation.x = .35;
  part(Sp(.024, 7, 5), c, 0, 0, -.022, tel).scale.set(.85, .8, 1.25);   // the bulb
  const sting = part(Co(.008, .045, 4), k.mat("#1a1512", { roughness: .3 }), 0, -.012, -.05, tel); sting.rotation.x = -PI / 2 - .7;   // the sting, hooked down
  // the pincers
  parts.chelae = [];
  for (const sd of [-1, 1]) {
    const arm = grp(inner, sd * .034, .062, .11); arm.rotation.y = sd * .35; arm.userData.rx = 0;
    k.limb(arm, [0, 0, 0], [sd * .03, .012, .045], .011, .01, c, 5);
    const el = grp(arm, sd * .03, .012, .045); el.rotation.y = -sd * .75;
    part(Sp(.012, 5, 4), c, 0, 0, 0, el);
    k.limb(el, [0, 0, 0], [0, 0, .05], .011, .014, c, 5);
    part(Sp(.028, 7, 5), c, 0, 0, .075, el).scale.set(.95, .7, 1.3);   // the hand
    const fx = part(Co(.009, .055, 4), c, -sd * .008, 0, .125, el); fx.rotation.set(PI / 2, 0, sd * .12);   // the fixed finger
    const mv = grp(el, sd * .01, 0, .1); mv.rotation.y = mv.userData.ry = sd * .18;   // the moving finger, a little open
    part(Co(.008, .052, 4), c, 0, 0, .024, mv).rotation.x = PI / 2;
    parts.chelae.push({ arm, el, finger: mv, sd });
  }
  for (const [z, a] of [[.085, .75], [.055, .3], [.025, -.15], [-.005, -.55]]) legPair(z, .055, .15, a, .008);
  k.eyesOn(inner, k.ec, .011, .086, .095, .0075, 1.6);   // the two on top of the head
  k.eyesOn(inner, k.ec, .034, .07, .112, .005, 1.2);     // and the small ones at its front corners
}

/* a body that is mostly length: snakes, worms, eels, nagas, the long worm's tail */
/* snakes, eels, worms, nagas, the couatl: one bending body each (scaly.js) */
function serpent(k, o) { serpentBody(k, o, { wings }); }

/* the long worm's head: blunt, eyeless, the mouth a dark slit under the front. Its body is drawn apart from it,
   one length laid through the squares of its tail to a blunt front (World3D.updateWorms); this is only the mouth */
function wormHead(k, o) {
  const { part, Sp, mat, parts } = k;
  const R = o.r || .15;
  // the body's own front end is the head (it runs on to a blunt cap there): here only the mouth under it
  const m = part(Sp(R * .4, 9, 5), mat("#120d0b"), 0, R * .3, R * 1.02); m.scale.set(1, .38, .5);
  parts.segs = []; parts.kind = "serpent"; parts.wave = .25; parts.worm = R;
}

/* in the water: fish, jellyfish, the kraken */
function swimmer(k, o) {
  const { part, Sp, Co, B, mat, grp, inner, parts } = k;
  if (o.kind === "jelly" || o.kind === "kraken") {
    const jm = o.kind === "jelly" ? k.clear(k.tone("#6a7480", .3), .55) : mat(k.tone("#3a2a2a"));
    const r = o.kind === "jelly" ? .12 : .16;
    part(new THREE.SphereGeometry(r, 10, 6, 0, PI * 2, 0, PI / 2), jm, 0, .18, 0).scale.y = o.kind === "kraken" ? 1.5 : 1;
    parts.tents = [];
    const nt = o.kind === "jelly" ? 6 : 8;
    for (let q = 0; q < nt; q++) { const a = q / nt * PI * 2, tg = grp(inner, Math.sin(a) * r * .7, .19, Math.cos(a) * r * .7); const L = o.kind === "jelly" ? .17 : .3; k.limb(tg, [0, 0, 0], [Math.sin(a) * L * (o.kind === "kraken" ? .9 : .1), -.17, Math.cos(a) * L * (o.kind === "kraken" ? .9 : .1)], .012 * (o.kind === "kraken" ? 2.2 : 1), .004, jm, 4); parts.tents.push(tg); }
    if (o.kind === "kraken") k.eyesOn(inner, k.ec, .07, .24, .13, .02, 1.6); else k.mote(inner, 0, .22, 0);
  } else if (o.kind === "shark") {
    shark(k, o);
  } else {
    const f = mat(k.tone(o.skin || "#2c3034"), { roughness: .4, metalness: .15 });
    const b = part(Sp(.08, 8, 6), f, 0, .1, 0); b.scale.set(.7, 1, 2);
    const tail = parts.tail = grp(inner, 0, .1, -.15);
    const tf = part(Co(.07, .1, 3), f, 0, 0, -.03, tail); tf.rotation.x = -PI / 2; tf.scale.set(.2, 1, 1.3);
    const fin = part(Co(.04, o.kind === "shark" ? .12 : .06, 3), f, 0, .17, -.02); fin.scale.z = .25; fin.rotation.x = -.3;
    if (o.kind === "piranha") part(B(.06, .01, .03), mat("#8a8270"), 0, .07, .14);
    k.eyesOn(inner, k.ec, .045, .12, .1, .011, 1.6);
  }
  parts.kind = "swimmer"; parts.fall = parts.tents ? "slump" : "flip";   // (belly up, or if it has no bones, in a heap)
}

/* a shark (2026-12-17; it was the piranha's egg with a bigger fin, and read as a tuna). It lies low: the water is
   at -.12 (World3D.buildLiquidChunk) and this is drawn 1.8 times over, so only the ridge of its back and the fin
   break the surface, and the rest is a shape under the water. Long and narrow, deepest a third of the way back,
   the snout running on to a point over an underslung mouth; the tall dorsal fin swept back, long pectorals,
   the tail's upper lobe far longer than the lower. Dark above and dull pale below, five gill slits a side,
   small eyes. */
function shark(k, o) {
  const { part, grp, inner, parts, mat } = k;
  const YC = -.085, LH = .27, WX = .052, WY = .058;
  const prof = (t) => t > .3 ? Math.sqrt(Math.max(0, 1 - ((t - .3) / .7) ** 2)) * (1 - .25 * Math.max(0, t - .7) / .3) : .1 + .9 * Math.sin(Math.min(1, (t + 1) / 1.3) * PI / 2) ** 1.4;
  const geo = new THREE.SphereGeometry(1, 14, 12); geo.rotateX(PI / 2);
  const pa = geo.attributes.position, cl = new Float32Array(pa.count * 3);
  for (let v = 0; v < pa.count; v++) {
    const x = pa.getX(v), y = pa.getY(v), t = pa.getZ(v), r = Math.hypot(x, y), f = prof(t);
    let nx = r > 1e-6 ? x / r : 0, ny = r > 1e-6 ? y / r : 0;
    let px = nx * f * WX, py = ny * f * WY * (ny < 0 ? .72 : 1) + WY * .35 * Math.max(0, t - .55) / .45;   // a flat belly; the snout lifted over the mouth
    pa.setXYZ(v, px, py, t * LH);
    const belly = Math.max(0, Math.min(1, -ny * 1.8 + .1)), c = .9 + .5 * belly;
    cl[v * 3] = c; cl[v * 3 + 1] = c; cl[v * 3 + 2] = c * (1 + .03 * belly);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(cl, 3)); geo.computeVertexNormals();
  const skin = mat(k.tone(o.skin || "#3a3e42", .12), { roughness: .5, metalness: .05, vertexColors: true }), fin = mat(k.tone(o.skin || "#3a3e42", .12).multiplyScalar(.85), { roughness: .55 });
  part(geo, skin, 0, YC, 0);
  // fins: flat shapes, drawn in (back, up) and stood in the body's long plane
  const blade = (pts, th) => { const sh = new THREE.Shape(); pts.forEach(([a, b], q) => q ? sh.lineTo(a, b) : sh.moveTo(a, b)); const g = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false, curveSegments: 4 }); g.translate(0, 0, -th / 2); g.rotateY(-PI / 2); return g; };
  const dorsal = part(blade([[.035, 0], [.005, .03], [-.022, .072], [-.03, .066], [-.024, .03], [-.03, 0]], .007), fin, 0, YC + WY * .93, .02);
  dorsal.rotation.x = .04;
  part(blade([[.01, 0], [-.008, .022], [-.016, .018], [-.014, 0]], .005), fin, 0, YC + WY * .45, -.16);   // the second dorsal, small, far back
  for (const sd of [-1, 1]) {   // pectorals: long, swept back, angled down and out
    const pf = grp(inner, sd * WX * .7, YC - WY * .35, .09);
    const g = blade([[.03, 0], [-.005, .012], [-.05, .07], [-.058, .064], [-.03, .01], [-.02, 0]], .005);
    const m = part(g, fin, 0, 0, 0, pf); m.rotation.set(0, 0, -sd * (PI / 2 + .45));
    // the gill slits, five, just ahead of them
    const gm = mat("#0c0e10", { roughness: .8 });
    for (let q = 0; q < 5; q++) { const zq = .135 - q * .011, s_ = part(new THREE.BoxGeometry(.003, .024 - q * .002, .004), gm, sd * WX * prof(zq / LH) * .97, YC + .002, zq); s_.rotation.set(-.15, 0, sd * .15); s_.castShadow = false; }
  }
  // the mouth: a dark crescent set back under the snout
  const mo = part(new THREE.TorusGeometry(.024, .0045, 3, 10, PI), mat("#0d0b0a", { roughness: .7 }), 0, YC - WY * .5, .19);
  mo.rotation.set(PI / 2 + .35, 0, PI); mo.castShadow = false;
  // the tail: on its own joint (it sweeps), the upper lobe long and raked up, the lower short
  const tail = parts.tail = grp(inner, 0, YC + .004, -LH * .92);
  part(blade([[.012, .004], [-.02, .03], [-.075, .085], [-.084, .08], [-.045, .025], [-.03, .002], [-.05, -.038], [-.058, -.036], [-.035, -.006], [.012, -.008]], .006), fin, 0, 0, 0, tail);
  k.eyesOn(inner, k.ec, WX * .82, YC + WY * .22, .175, .0065, 1.1);
}

/* dragons and their kin: four legs, a long neck and tail, wings for the grown */
function dragon(k, o) {
  const { part, Sp, Co, B, mat, grp, inner, parts } = k;
  const sc = mat(k.tone(o.skin || "#2e2a24", .24), Object.assign({ roughness: .55, metalness: .1 }, o.skinOpt || {})), baby = !!o.baby;
  const y = baby ? .18 : .3, bl = baby ? .14 : .2;
  part(Sp(bl, 9, 7), sc, 0, y, 0).scale.set(.85, .8, 1.6);
  parts.legs = [];
  for (const [sd, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const lg = grp(inner, sd * bl * .6, y - .04, z * bl * .9);
    k.limb(lg, [0, 0, 0], [sd * .02, -y + .05, .02], .04 * (bl / .2), .03 * (bl / .2), sc, 5);
    part(B(.06 * bl / .2, .02, .08 * bl / .2), sc, sd * .02, -y + .04, .04, lg); parts.legs.push(lg);
  }
  // neck in three bones, head at the end
  const nk = parts.neck = grp(inner, 0, y + bl * .3, bl * 1.1); const L = (baby ? .1 : .16) * (o.neck || 1);
  k.limb(nk, [0, 0, 0], [0, L, L * .6], .07 * bl / .2, .05 * bl / .2, sc);
  k.limb(nk, [0, L, L * .6], [0, L * 1.9, L * 1.2], .05 * bl / .2, .04 * bl / .2, sc);
  const hd = parts.head = grp(nk, 0, L * 1.9, L * 1.25);
  part(Sp(.06 * bl / .2, 7, 5), sc, 0, 0, 0, hd).scale.set(1, .85, 1.3);
  part(B(.06 * bl / .2, .04 * bl / .2, .1 * bl / .2), sc, 0, -.015, .08 * bl / .2, hd);
  k.jaw(hd, [0, -.03 * bl / .2, .02 * bl / .2], [0, -.034 * bl / .2, .125 * bl / .2], .022 * bl / .2, .012 * bl / .2, sc);
  for (const sd of [-1, 1]) { const h = part(Co(.012 * bl / .2, .09 * bl / .2, 4), mat("#1f1b17", { roughness: .4 }), sd * .03 * bl / .2, .04, -.04, hd); h.rotation.x = -1.1; }
  k.eyesOn(hd, k.ec, .03 * bl / .2, .02, .055 * bl / .2, .011 * bl / .2, 2);
  // spines down the back, and the tail
  for (let q = 0; q < 4; q++) part(Co(.015, .05, 3), sc, 0, y + bl * .78 - q * .01, bl * .9 - q * bl * .55).rotation.x = -.4;
  const tl = parts.tail = grp(inner, 0, y, -bl * 1.4);
  k.limb(tl, [0, 0, 0], [0, -y * .5, -.2], .06 * bl / .2, .035 * bl / .2, sc); k.limb(tl, [0, -y * .5, -.2], [.05, -y + .03, -.42], .035 * bl / .2, .008, sc);
  if (!baby && o.wings !== false) parts.wings = wings(k, inner, bl * .4, y + bl * .7, bl * .2, .42 * (o.wingK || 1),
    mat(k.tone(o.skin || "#2e2a24", .18).multiplyScalar(.8), Object.assign({ side: THREE.DoubleSide, roughness: .7 }, o.skinOpt?.metalness ? { metalness: o.skinOpt.metalness * .5 } : {})), false, "folded");
  parts.kind = "dragon";
}

/* fungi and lichens: no eyes, no limbs, only growth */
function fungus(k, o) {
  const { part, Sp, Co, Cy, B, mat, grp, inner, parts } = k;
  const rnd = mulberry(o.seed || 7);
  const fl = mat(k.tone(o.flesh || "#4a463a", o.tint ?? .3), { roughness: 1 });
  if (o.kind === "lichen") {
    for (let q = 0; q < 9; q++) { const a = rnd() * PI * 2, d = rnd() * .14; part(Sp(.05 + rnd() * .04, 6, 4), fl, Math.sin(a) * d, .02, Math.cos(a) * d).scale.y = .45; }
    for (let q = 0; q < 6; q++) { const a = rnd() * PI * 2, d = .05 + rnd() * .1; const fr = part(Co(.012, .06, 3), fl, Math.sin(a) * d, .05, Math.cos(a) * d); fr.rotation.set(rnd() - .5, 0, rnd() - .5); }
    parts.pulse = inner;
  } else if (o.kind === "mold") {
    part(Sp(.15, 8, 5), fl, 0, .02, 0).scale.set(1, .5, 1);
    for (let q = 0; q < 16; q++) { const a = rnd() * PI * 2, d = rnd() * .13; part(Sp(.025 + rnd() * .02, 5, 3), fl, Math.sin(a) * d, .06 + (0.13 - d) * .3, Math.cos(a) * d); }
    parts.pulse = inner;
  } else { // a mushroom: the shrieker, the violet fungus
    const st = mat(k.tone("#6b6455", .15), { roughness: .9 });
    part(Cy(.035, .05, .26, 7), st, 0, .13, 0);
    const cap = parts.cap = grp(inner, 0, .26, 0);
    part(new THREE.SphereGeometry(.15, 10, 5, 0, PI * 2, 0, PI / 2), fl, 0, 0, 0, cap).scale.y = .6;
    part(Cy(.15, .12, .015, 10), mat("#2b261e"), 0, -.005, 0, cap);
    if (o.tendrils) { parts.tents = []; for (let q = 0; q < 5; q++) { const a = q / 5 * PI * 2, tg = grp(cap, Math.sin(a) * .11, -.01, Math.cos(a) * .11); k.limb(tg, [0, 0, 0], [Math.sin(a) * .07, -.2, Math.cos(a) * .07], .01, .004, fl, 4); parts.tents.push(tg); } }
  }
  k.mote(inner, 0, o.kind === "mushroom" ? .2 : .05, .05);
  parts.kind = "fungus"; parts.fall = "slump";
}

/* blobs, jellies, oozes, puddings, the gelatinous cube */
function blob(k, o) {
  const { part, Sp, B, mat, grp, inner, parts } = k;
  const tint = k.tone(o.flesh || "#2e2b26", o.pudding ? .008 : o.clear ? .4 : .22);   // (a black pudding is black: not lifted toward its letter's grey)
  const b = o.clear ? k.clear(tint, o.clear, { roughness: .15 }) : mat(tint, { flatShading: false, roughness: .45 });
  if (o.kind === "cube") {
    parts.body = part(B(.62, .62, .62), b, 0, .31, 0);
    const junk = mat("#3a332a"); const rnd = mulberry(3);
    for (let q = 0; q < 5; q++) part(q % 2 ? k.Do(.04) : B(.05, .02, .09), junk, (rnd() - .5) * .4, .12 + rnd() * .35, (rnd() - .5) * .4).rotation.set(rnd() * 3, rnd() * 3, 0);
    parts.squash = [1, 1, 1];
  } else if (o.kind === "puddle") {
    parts.body = part(Sp(.26, 10, 6), b, 0, .04, 0); parts.body.scale.set(1.2, .28, 1.1); parts.squash = [1.2, .28, 1.1];
    part(Sp(.12, 8, 5), b, .1, .06, -.08).scale.set(1, .5, 1);
  } else if (o.kind === "drop") {
    parts.body = part(Sp(.12, 9, 7), b, 0, .1, 0); parts.body.scale.set(1, .85, 1); parts.squash = [1, .85, 1];
    part(k.Co(.07, .12, 8), b, 0, .2, -.01);
  } else {
    parts.body = part(Sp(.2, 10, 7), b, 0, .14, 0); parts.body.scale.set(1.1, .65, 1.1); parts.squash = [1.1, .65, 1.1];
  }
  if (o.noEyes) k.mote(inner, 0, .12, .1); else k.eyesOn(inner, k.ec, .06, .2, .17, .014, 1.5);
  parts.kind = "blob"; parts.quiver = o.quiver || 1; parts.fall = "slump";
}

/* floating spheres and lights; the gas spore is a grey one that waits to burst */
function orb(k, o) {
  const { part, Sp, mat, grp, inner, parts } = k;
  const y = .5, r = o.r || .14;
  const core = parts.core = grp(inner, 0, y, 0);
  if (o.kind === "spore") {
    const m = mat("#55534c", { roughness: .9 });
    part(new THREE.IcosahedronGeometry(r * 1.2, 1), m, 0, 0, 0, core);
    for (let q = 0; q < 10; q++) { const a = q * 2.4, b = (q / 10) * PI; part(Sp(.02, 4, 3), m, Math.sin(b) * Math.cos(a) * r * 1.25, Math.cos(b) * r * 1.25, Math.sin(b) * Math.sin(a) * r * 1.25, core); }
    k.mote(core, 0, 0, r * 1.15);
  } else if (o.kind === "light") {
    part(Sp(r * 1.25, 10, 8), k.lum(k.ec, o.dark ? .25 : 1.15, .35), 0, 0, 0, core);
    part(Sp(r * .7, 8, 6), k.lum(k.ec, o.dark ? .4 : 1.9), 0, 0, 0, core);
  } else { // elemental spheres: a skin over a glowing heart
    part(Sp(r, 10, 8), k.clear("#3a3a40", .45), 0, 0, 0, core);
    part(Sp(r * .62, 8, 6), k.lum(k.ec, 1.4), 0, 0, 0, core);
    k.eyesOn(core, k.ec, r * .35, r * .25, r * .9, r * .1, 2);
  }
  parts.kind = "orb"; parts.fall = "drop"; parts.big = o.kind === "light";
}

/* whirling air, dust, fire, steam, fog; the elementals that are made of them */
function vortex(k, o) {
  const { part, Sp, Co, mat, grp, inner, parts } = k;
  const H = o.h || .8;
  parts.rings = [];
  if (o.kind === "fog") {
    const fm = k.clear(k.tone("#8a8a86", .25), .32, { roughness: 1 });
    const rnd = mulberry(11);
    for (let q = 0; q < 7; q++) { const g = grp(inner, (rnd() - .5) * .35, .15 + rnd() * .3, (rnd() - .5) * .35); part(Sp(.12 + rnd() * .08, 7, 5), fm, 0, 0, 0, g); parts.rings.push(g); }
  } else if (o.kind === "flame") {
    const fm = k.lum(k.ec, 1.3, .8), cm = k.lum("#f5d9a0", 1.1, .9);
    for (let q = 0; q < 6; q++) { const a = q / 6 * PI * 2; const g = grp(inner, Math.sin(a) * .12, 0, Math.cos(a) * .12); part(Co(.08, H * (.5 + (q % 3) * .15), 5), fm, 0, H * .3, 0, g); parts.rings.push(g); }
    part(Co(.1, H * .6, 6), cm, 0, H * .28, 0);
  } else if (o.kind === "water") {
    const wm = k.clear(k.tone("#304860", .3), .5, { roughness: .1 });
    for (let q = 0; q < 4; q++) { const g = grp(inner, 0, H * (.12 + q * .2), 0); part(Sp(.24 - q * .03, 9, 6), wm, 0, 0, 0, g).scale.y = .7; parts.rings.push(g); }
  } else {
    const glowing = o.kind === "fire" || o.kind === "energy";
    const rm = glowing ? k.lum(k.ec, o.kind === "energy" ? 1.3 : 1.1, .55) : k.clear(k.tone(o.col || "#6e6658", .35), .4, { roughness: 1, side: THREE.DoubleSide });
    for (let q = 0; q < 5; q++) { const g = grp(inner, 0, .08 + q * H * .17, 0); const r = .08 + q * .055; part(k.To(r, .025 + q * .006, 4, 14), rm, 0, 0, 0, g).rotation.x = PI / 2; parts.rings.push(g); }
  }
  k.mote(inner, 0, H * .4, 0);   // (all a whirl shows in the dark: its warmth)
  parts.kind = "vortex"; parts.fall = "drop"; parts.spin = o.spin || 1;
}

/* odd ones: piercers, trappers, mimics, xorns */
function odd(k, o) {
  const { part, Sp, Co, Cy, B, mat, grp, inner, parts } = k;
  switch (o.kind) {
    case "piercer": {
      const m = mat(k.tone(o.stone || "#5d574e", .1), o.stoneOpt || { roughness: 1 });
      const c = part(Co(.12, .42, 7), m, 0, .21, 0); parts.body = c;
      k.eyesOn(inner, k.ec, 0, .1, .1, .016, 1.7); parts.fall = "topple"; break;
    }
    case "rug": {
      const m = mat(k.tone("#2a2622", .1), { roughness: 1 });
      const g = new THREE.IcosahedronGeometry(.45, 1), pa = g.attributes.position;
      for (let v = 0; v < pa.count; v++) pa.setY(v, pa.getY(v) * .09 + Math.sin(pa.getX(v) * 18) * .012);
      g.computeVertexNormals(); parts.body = part(g, m, 0, .04, 0);
      k.mote(inner, 0, .08, .2); parts.fall = "slump"; break;
    }
    case "mimic": { // what it pretends to be, almost: a chest that has teeth
      const m = mat(k.tone("#4a3a28", .1), { roughness: .8 });
      parts.body = part(B(.38, .24, .28), m, 0, .12, 0);
      const lid = parts.lid = grp(inner, 0, .24, -.14); part(B(.39, .08, .29), m, 0, .04, .145, lid);
      const tm = mat("#b8ae94", { roughness: .5 }); for (let q = 0; q < 6; q++) part(Co(.014, .04, 3), tm, -.15 + q * .06, .225, .135).rotation.x = PI;
      k.eyesOn(inner, k.ec, .07, .2, .15, .014, 1.5); parts.fall = "slump"; break;
    }
    case "xorn": { // a barrel of stone: three legs, three arms, a mouth on top
      const m = mat(k.tone("#4f4a40", .12), { roughness: .9 });
      part(Cy(.17, .19, .42, 9), m, 0, .3, 0);
      part(Cy(.07, .07, .01, 8), mat("#120f0c"), 0, .515, 0);
      parts.legs = []; parts.arms = [];
      for (let q = 0; q < 3; q++) {
        const a = q / 3 * PI * 2;
        const lg = grp(inner, Math.sin(a) * .12, .1, Math.cos(a) * .12); k.limb(lg, [0, 0, 0], [Math.sin(a) * .06, -.1, Math.cos(a) * .06], .03, .03, m); parts.legs.push(lg);
        const am = grp(inner, Math.sin(a + PI / 3) * .17, .48, Math.cos(a + PI / 3) * .17); k.limb(am, [0, 0, 0], [Math.sin(a + PI / 3) * .1, .06, Math.cos(a + PI / 3) * .1], .022, .015, m); parts.arms.push(am);
        k.eyesOn(inner, k.ec, 0, .44, 0, .014, 1.6); parts.eyes[parts.eyes.length - 1].position.set(Math.sin(a) * .175, .44, Math.cos(a) * .175);
      }
      break;
    }
  }
  parts.kind = "odd";
}

function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* a centaur: a horse's body with a person rising out of its chest. The person is one of the creatures of the dark
   from the waist up (dwellers.js, o.waist): the big head with its deep eyes, broad shoulders, long arms. It was a
   peg of a torso with a small old-style head on it, lost against the horse (2026-12-02). Plains centaurs wear their
   hair long, forest centaurs a hood of leaves and bark, mountain centaurs are bearded and shaggy */
function centaur(k, o) {
  const p = k.parts;
  if (BODY.quad === "old") {
    quad(k, Object.assign({ len: 1.25, leg: .38, girth: 1.25, neck: 0, headK: .01, snout: 0, ears: "none", tail: "long", hooves: true }, o));
    p.head.visible = false; p.eyes.splice(0, 2);
  } else beast(k, Object.assign({ form: "horse", len: 1.2, leg: .38, girth: 1.2, rider: true, tail: "long", mane: true, maneCol: "#1a1410", hooves: true }, o));
  if (BODY.style === "current") {
    const up = k.grp(k.inner, 0, p.y + .06, (p.front || .22) * .85);
    const skin = k.mat(k.tone("#4a3e32"));
    k.part(k.Cy(.085, .07, .26, 7), skin, 0, .13, 0, up).scale.z = .75;
    const hd = head(k, up, Object.assign({ hair: "#2a221b" }, o.human || {}), .07, skin); hd.position.y = .33;
    p.arms = [-1, 1].map((sd) => riderArm(k, up, sd, skin));
    p.torso = up; p.head = hd; p.kind = "quad";
    return;
  }
  const up = k.grp(k.inner, 0, p.y + .1, (p.front || .22) * .78);
  up.rotation.x = .08;   // leaning a little forward, over the forelegs
  const sub = { eyes: p.eyes, eyeMats: p.eyeMats };
  const who = { plains: { hair: "#2a2018", hairLong: true }, forest: { hair: "#16180f", hairLong: true, ears: "pointy", skin: "#4e4434" }, mountain: { hair: "#4a4640", beard: "#4a4640", hairTint: .15, beardTint: .15, bulk: 1.15 } }[o.kind] || { hair: "#2a2018", hairLong: true };
  dweller(Object.assign({}, k, { inner: up, parts: sub }), Object.assign({ h: .74, waist: true, bulk: 1.1, chest: 1.1, arms: .42, headK: .74, skin: "#5c4a3a", skinOpt: { roughness: .7 }, mood: "glare", bareArms: true }, who, o.human || {}), { wings, form: BODY.style });
  p.torso = sub.torso; p.head = sub.head; p.heads = sub.heads; p.tilt = sub.tilt; p.arms = sub.arms;
  p.kind = "quad";
}

// ------------------------------------------------------------------ build
/* ctx: { C, dissolve } from the renderer */
export function mkFigure(ctx, type, eyeCol, o) {
  o = o || {};
  const fig = makeKit(ctx, type, eyeCol, o), k = fig.k;
  withDetail(o.detail || 1, () => build(k, type, o));
  if (o.lift) k.inner.position.y += o.lift;
  /* the skin (skin.js): ground shade, creases, the coat's markings, its finish, thin parts. Kept by species, so a
     body seen before (every one, after the title's warm-up) is painted from what was worked out then */
  if (type !== "player" && BODY.shade) paintSkin(ctx, fig, BODY.skin ? o : Object.assign({ plain: true }, o), type + JSON.stringify(o) + (o.coat ? JSON.stringify(o.coat) : "") + "|" + (o.detail || 1) + BODY.style + BODY.quad + BODY.dragon + BODY.skin);
  return { group: fig.group, inner: fig.inner, uSelf: fig.uSelf, eyeSelf: fig.eyeSelf, bodyMats: fig.bodyMats, parts: fig.parts };
}
function build(k, type, o) {
  if (type === "player") buildHero(k, o.gear, o.lamp);
  else if (type === "kitten" || type === "snake" || (type === "jackal" && BODY.quad === "old")) legacy(k, type);
  else if (type === "jackal") beast(k, JACKAL);
  else if (type === "humanoid" && o.remains && BODY.style === "dread") remains(k, o);   // vampires: hooded, starved faces (remains.js)
  else if (!classic(k, type, o)) switch (type) {
    case "humanoid": if (BODY.style === "current") humanoid(k, o); else dweller(k, o, { wings, form: BODY.style }); break;
    case "quad": if (BODY.quad === "old") quad(k, o); else beast(k, o); break;
    case "bird": bird(k, o); break;
    case "crawler": crawler(k, o); break;
    case "serpent": serpent(k, o); break;
    case "wormhead": wormHead(k, o); break;
    case "swimmer": swimmer(k, o); break;
    case "dragon": if (BODY.dragon === "old") dragon(k, o); else dragonBody(k, o, { wings }); break;
    case "fungus": fungus(k, o); break;
    case "blob": blob(k, o); break;
    case "orb": orb(k, o); break;
    case "vortex": vortex(k, o); break;
    case "odd": odd(k, o); break;
    case "centaur": centaur(k, o); break;
    case "croc": if (o.form) lizardBody(k, o); else crocBody(k, o); break;
    default: classic(k, "biped");
  }
}

const JACKAL = { form: "dog", temper: "cur", lean: true, stoop: .6, leg: .29, girth: .85, snout: 1.25, snoutW: .8, ears: "pointy", tail: "tuck", fur: "#4a3a26" };
/* the kitten and the prototype's jackal and snake: tuned by hand, kept exactly */
function legacy(k, type) {
  const { part, Sp, Cy, Co, B, mat, inner, parts, ec } = k;
  const eyes = (col, x, y, z, r, kk) => k.eyesOn(inner, col, x, y, z, r, kk);
  switch (type) {
    case "kitten": {
      const f = mat("#5c4b3b");
      part(Sp(.12), f, 0, .17, 0).scale.set(1, .8, 1.55);
      const head = k.grp(inner, 0, .28, .17); parts.head = head;
      part(Sp(.085), f, 0, 0, 0, head);
      parts.ears = [part(Co(.03, .07, 4), f, -.045, .08, -.01, head), part(Co(.03, .07, 4), f, .045, .08, -.01, head)];
      const t = part(Cy(.014, .02, .24, 5), f, 0, .26, -.2); t.rotation.x = -.6; parts.tail = t;
      for (const [x, z] of [[-.06, .1], [.06, .1], [-.06, -.1], [.06, -.1]]) part(Cy(.02, .02, .12, 5), f, x, .06, z);
      eyes(ec === "#f1efe6" ? "#ffdca6" : ec, .035, .29, .245, .014, 1.15);
      for (const e of parts.eyes) { e.position.sub(head.position); head.add(e); }
      break;
    }
    case "jackal": {
      const f = mat(k.tone("#322b25"));
      part(Sp(.13), f, 0, .31, 0).scale.set(.85, .8, 1.9);
      const head = k.grp(inner, 0, .4, .27); parts.head = head;
      part(Sp(.085), f, 0, 0, 0, head);
      part(Co(.045, .14, 5), f, 0, -.02, .1, head).rotation.x = PI / 2;
      part(Co(.028, .09, 4), f, -.045, .09, -.01, head); part(Co(.028, .09, 4), f, .045, .09, -.01, head);
      parts.legs = [];
      for (const [x, z] of [[-.07, .16], [.07, .16], [-.07, -.16], [.07, -.16]]) { const lg = k.grp(inner, x, .26, z); part(Cy(.022, .018, .26, 5), f, 0, -.13, 0, lg); parts.legs.push(lg); }
      parts.tail = part(Co(.04, .22, 5), f, 0, .3, -.3); parts.tail.rotation.x = -2.2;
      k.eyesOn(head, ec, .038, .02, .065, .016, 1.9); parts.kind = "quad"; break;
    }
    case "snake": {
      const s = mat(k.tone("#2f2d24"));
      parts.segs = [];
      for (let q = 0; q < 6; q++) { const m = part(Sp(.06 - q * .006), s, 0, .05, .2 - q * .09); m.scale.set(1, .7, 1.4); parts.segs.push(m); }
      eyes(ec, .03, .08, .25, .012, 1.4); parts.kind = "serpent"; parts.wave = 1; break;
    }
  }
}

// ------------------------------------------------------------------ life
/* idle and walking motion for the parametric plans; tt is the (stop-motion) clock */
export function idleBody(e, tt, t) {
  const p = e.parts, I = e.inner, ph = e.phase, mv = !!e.anim;
  switch (e.type) {
    case "biped": I.rotation.z = wave(tt, .9, ph) * .03; return;
    case "feye": I.position.y = wave(tt, 1.3, ph) * .05; return;
    case "gzombie": I.rotation.z = wave(tt, .9, ph) * .09; I.rotation.x = wave(tt, .6, ph) * .04; return;
    case "gridbug": I.rotation.y = wave(tt, 13, ph) * .18 * (wave(tt, .7, ph) > .3 ? 1 : 0); return;
    case "newt": I.rotation.y = wave(tt, .5, ph) * .2; return;
    case "bat": {   // the wingbeat: the arm sweeps down and up, the hand folding back on the way up; it flutters about where it is
      const F = p.beat || 17, s = Math.sin(t * F + ph), c = Math.cos(t * F + ph);
      if (p.wings) p.wings.forEach((w, q) => { const sd = q ? 1 : -1; w.rotation.z = sd * (.2 + .75 * s); w.rotation.x = -.15 * c; });
      if (p.hands) p.hands.forEach((h, q) => { const sd = q ? 1 : -1; h.rotation.y = sd * .9 * Math.max(0, c); h.rotation.z = sd * .35 * Math.max(0, c); });
      if (p.batBody) { p.batBody.position.y = .52 - .018 * s; p.batBody.rotation.x = .12 + .08 * c; }
      I.position.y = wave(t, 2.3, ph) * .07; I.position.x = wave(t, 3.1, ph * 1.7) * .035;
      if (p.head) p.head.rotation.y = e.lookY || 0;
      return;
    }
    case "bee": {   // it hangs in the air on a blur of wings, bobbing and drifting, its abdomen pumping
      I.userData.y0 ??= I.position.y;
      I.position.y = I.userData.y0 + wave(tt, 1.9, ph) * .03; I.rotation.z = wave(tt, 1.3, ph) * .06;
      if (p.bwings) for (const w of p.bwings) w.rotation.z = w.userData.sd * (.25 + .55 * Math.sin(t * 95 + w.userData.sd));
      if (p.gaster) p.gaster.rotation.x = .38 + .06 * wave(tt, 3.2, ph);
      if (p["ant-1"]) { p["ant-1"].rotation.x = -.5 + .15 * Math.sin(tt * 7); p.ant1.rotation.x = -.5 + .15 * Math.cos(tt * 6); }
      for (const sd of [-1, 1]) for (const z of [.09, .06, .03]) { const l = p["leg" + sd + z]; if (l) l.rotation.x = .1 * Math.sin(tt * 2 + z * 40 + sd); }
      return;
    }
    case "ant": {
      const tw = wave(tt, 5, ph) > .2 ? 1 : 0;
      if (p["ant-1"]) { p["ant-1"].rotation.x = -.7 + tw * .35 * Math.sin(tt * 31); p.ant1.rotation.x = -.7 + tw * .35 * Math.cos(tt * 27); }
      if (p.gaster) p.gaster.scale.y = .85 + .06 * wave(tt, 4, ph);
      for (const sd of [-1, 1]) for (const z of [.11, .07, .03]) { const l = p["leg" + sd + z]; if (l) l.rotation.x = mv ? Math.sin(tt * 30 + z * 60 + sd) * .35 : 0; }
      return;
    }
  }
  switch (p.kind) {
    case "humanoid": {
      // breathing: slow, and quicker and deeper when it has you in sight and close (e.alert, world3d)
      const al = e.alert || 0;
      e.breath = (e.breath || 0) + (t - (e.breathT ?? t)) * (1.7 + 1.6 * al); e.breathT = t;
      const bw = p.still ? 0 : Math.sin(e.breath + ph) * (p.pose === "crouch" || p.pose === "stiff" ? .3 : 1);   // stone and clay hardly breathe
      if (p.torso) { const u = p.torso.userData; u.rx0 ??= p.torso.rotation.x; p.torso.scale.y = 1 + (.025 + .02 * al) * bw; p.torso.rotation.x = u.rx0 - (.03 + .02 * al) * bw; }
      const sh = p.gait === "shamble", drag = p.gait === "drag", lope = p.gait === "lope", hulk = p.pose === "hulk";
      const ph0 = tt * (drag ? 8 : sh ? 11 : lope ? 12 : 15), sw = mv ? Math.sin(ph0) : 0;
      const dt = Math.min(.05, Math.max(0, t - (e.limbT ?? t))); e.limbT = t;
      /* legs: the hip swings, the knee folds as the foot comes through, the foot stays level with the floor
         (it tips its toe as it lifts). A mummy drags its first leg stiff behind it. */
      if (p.legs) p.legs.forEach((l, q) => {
        const kn = l.userData.knee, kb = p.kb || 0, dragged = drag && q === 0;
        const s = mv ? Math.sin(ph0 + q * PI) : 0, c = mv ? Math.cos(ph0 + q * PI) : 1, lift = mv && !dragged ? Math.max(0, -c) : 0;
        const hip = -kb + s * (dragged ? .14 : sh ? .35 : .5) * (p.strideK ?? 1);   // long legs swing less for the same step
        l.rotation.x = hip;
        if (kn) { const knee = 2 * kb + lift * (sh ? .7 : 1.05); kn.rotation.x = knee; const ft = kn.userData.foot; if (ft) ft.rotation.x = -(hip + knee) + .3 * lift + (dragged ? .3 : 0); }
      });
      /* arms: the shoulder swings, the elbow bends on the forward swing, and the forearm hangs on a spring:
         it trails what the shoulder did last frame (attacks included), so a blow has weight behind it and a
         stop has a little follow-through. Elbows don't bend backward. */
      if (p.arms) p.arms.forEach((a, q) => {
        const fo = a.userData.fore, prev = a.rotation.x;
        const amp = hulk ? 1.35 : drag ? (q ? .2 : .55) : 1;
        a.rotation.x = a.userData.rx + (sh ? wave(tt, 1.1, ph + q * 2) * .12 : sw * (q ? .4 : -.4) * amp);
        if (!fo) return;
        const u = fo.userData, vel = dt > 0 ? (prev - (u.pa ?? prev)) / dt : 0; u.pa = prev;
        const tgt = Math.max(-.9, Math.min(.9, -vel * .06));
        if (dt > 0) { u.ev = (u.ev || 0) + ((tgt - (u.ea || 0)) * 160 - (u.ev || 0) * 15) * dt; u.ea = (u.ea || 0) + u.ev * dt; }
        const flex = sh ? 0 : -.3 * amp * Math.max(0, q ? -sw : sw);
        fo.rotation.x = Math.min(.03, u.rx + (u.ea || 0) + flex);
        const hd = u.hand; if (hd) hd.rotation.x = hd.userData.rx + (u.ea || 0) * .7 + (sh || drag ? wave(tt, 1.7, ph + q) * .08 : 0);
      });
      /* the weight of a step: the hips dip as the feet spread (twice a stride, so the planted foot stays on
         the floor), the body shifts over the foot it stands on, and the shoulders turn against the hips.
         Per species: a hobbit bounces, a dwarf rolls side to side, a gnome toddles (bobK, swayK) */
      const hipA = (drag ? .14 : sh ? .35 : .5) * (p.strideK ?? 1);
      if (p.legs && !p.float) { const u = I.userData; u.y0 ??= I.position.y; I.position.y = u.y0 - (p.legs[0].position.y || 0) * (1 - Math.cos(hipA * sw)) * (p.bobK ?? 1) * (lope ? 1.4 : 1); }
      if (p.torso) { const u = p.torso.userData; u.ry0 ??= p.torso.rotation.y; p.torso.rotation.y = u.ry0 + (hulk ? sw * .12 : sh || drag ? 0 : -sw * .08); }   // a hulk's shoulders roll with the step instead
      if (lope && p.torso && mv) p.torso.rotation.x += .07 * Math.abs(Math.sin(ph0));   // and it leans into each stride
      if (p.strips) for (const st of p.strips) {   // a loose wrapping hangs straight down, and trails behind on the move
        const fo = st.arm.userData.fore;
        st.g.rotation.x = -((p.torso ? p.torso.rotation.x : 0) + st.arm.rotation.x + fo.rotation.x) + .5 * (e.dragF || 0) + wave(tt, 1.3, ph) * .12;
        st.g.rotation.z = wave(tt, .9, ph + 1) * .1 - st.arm.rotation.z;
      }
      if (drag) I.rotation.z = (mv ? Math.sin(ph0) * .08 : 0) + wave(tt, .6, ph) * .03;   // the lurch onto the good leg
      else if (sh) I.rotation.z = wave(tt, .9, ph) * .08;
      else if (p.float) { I.position.y = wave(tt, 1.4, ph) * .04; if (p.hem) p.hem.rotation.y = wave(tt, 2, ph) * .2; }
      else I.rotation.z = (p.still ? 0 : wave(tt, .8, ph) * .02) + sw * (hulk ? .06 : .035) * (p.swayK ?? 1);
      // the heads watch: e.lookY is where the hero is, against the body (world3d); idle, they wander
      if (p.heads) for (const h of p.heads) { h.rotation.y = (e.lookY || 0) + (p.still ? 0 : wave(tt, .37, ph + h.position.x * 9) * .35 * (1 - .85 * (e.lookK || 0))); h.rotation.x = (e.lookX || 0) - .04 * bw;
        if (p.tilt) { const u = h.userData; u.tk = (u.tk || 0) + ((e.lookK || 0) - (u.tk || 0)) * Math.min(1, dt * 1.2); h.rotation.z = (u.rz0 || 0) + p.tilt * u.tk; } }   // the head cocks, slowly, while it watches you
      if (p.cloak) { p.cloak.rotation.x = .1 * (e.dragF || 0) - .02 * bw; p.cloak.rotation.z = -.08 * (e.dragS || 0); }
      if (p.wings) { const f = wave(tt, 1.4, ph) * .12 + (mv ? wave(t, 9, ph) * .25 : 0); p.wings[0].rotation.z = -.35 + f; p.wings[1].rotation.z = .35 - f; }
      if (p.tail) { p.tail.rotation.y = wave(tt, 1.6, ph) * .4 - .5 * (e.dragS || 0); p.tail.rotation.x = .25 * (e.dragF || 0); }
      if (p.segs) p.segs.forEach((s, q) => { s.position.x = Math.sin(tt * 2 + ph - q * .8) * .03 * q / 3; });
      if (p.coils) writhe(e, tt);   // Medusa's snakes, a mind flayer's feelers
      if (p.shop) shopIdle(e, tt, t);
      return;
    }
    case "quad": {
      /* a trot: diagonal pairs together. Each leg swings from the shoulder or hip, and as it comes through
         the knee (front) or hock (hind) folds and lifts the foot. A horse nods with its stride. */
      const F = p.gaitF || 16, A = p.gaitA ?? .45, ph0 = tt * F;
      if (p.legs) p.legs.forEach((l, q) => {
        const d = (q === 0 || q === 3) ? 0 : PI, s = mv ? Math.sin(ph0 + d) : 0, c = mv ? Math.cos(ph0 + d) : 1;
        l.rotation.x = A * s;
        const kn = l.userData.knee; if (kn) kn.rotation.x = mv ? (l.userData.front ? p.gaitK : p.gaitH) * Math.max(0, -c) : 0;
      });
      const al = e.alert || 0;   // a hunter closing on you: the head sinks lower, the hackles rise
      if (p.neck) p.neck.rotation.x = (p.neck.userData.rx || 0) + (p.hackles ? .25 * al : 0) + (mv ? Math.sin(ph0 * 2) * (p.form === "horse" ? .06 : .03) : wave(tt, .5, ph) * .03);
      if (p.hackles) p.hackles.scale.y = .9 + .8 * al + .05 * wave(tt, 3, ph);
      if (p.head) { p.head.rotation.x = (p.head.userData.rx || 0) + wave(tt, .8, ph) * .15 * (1 - .7 * (e.lookK || 0)); p.head.rotation.y = e.lookY || 0; }
      if (p.tail) { p.tail.rotation.y = wave(tt, 2.1 * (p.tailWag > 1 ? 1.6 : 1), ph) * .35 * (p.tailWag ?? 1) - .5 * (e.dragS || 0); p.tail.rotation.x = .3 * (e.dragF || 0); }
      if (p.trunk) p.trunk.rotation.x = wave(tt, .9, ph) * .3;
      if (p.arms) p.arms.forEach((a, q) => { a.rotation.x = (a.userData.rx || 0) + wave(tt, 1.1, ph + q * 2) * .15; });   // (a centaur's)
      if (p.tilt && p.head) { const u = p.head.userData; u.tk = (u.tk || 0) + ((e.lookK || 0) - (u.tk || 0)) * .02; p.head.rotation.z = (u.rz0 || 0) + p.tilt * u.tk; }   // its head cocks while it watches you, as the dread folk's do
      if (p["ant-1"]) { p["ant-1"].rotation.x = wave(tt, 3, ph) * .3; p.ant1.rotation.x = wave(tt, 3.4, ph) * .3; }
      return;
    }
    case "bird": {
      if (p.fly) { const f = wave(t, 16, ph); p.wings[0].rotation.z = -.35 + f * .6; p.wings[1].rotation.z = .35 - f * .6; I.position.y = wave(t, 2.1, ph) * .06; }
      else { if (p.head) p.head.position.z = .1 + (wave(tt, 3, ph) > .6 ? .03 : 0); if (p.legs) p.legs.forEach((l, q) => { l.rotation.x = mv ? Math.sin(tt * 18) * (q ? -.6 : .6) : 0; }); }
      if (p.tail) p.tail.rotation.y = wave(tt, 1.5, ph) * .3;
      if (p.head) p.head.rotation.y = e.lookY || 0;
      return;
    }
    case "crawler": {
      // Adjacent pairs step out of phase. Lift each foot on the return
      // stroke and leave the opposite one planted.
      if (p.legs) p.legs.forEach((l, q) => {
        const side = q % 2 ? 1 : -1, step = tt * 24 - (q >> 1) * (p.segs ? 1 : PI);
        l.rotation.x = mv ? side * Math.cos(step) * .24 : 0;
        l.rotation.z = mv ? side * Math.max(0, side * Math.sin(step)) * .19 : 0;
      });
      if (p.segs) p.segs.forEach((s, q) => { s.position.x = Math.sin(tt * 4 + ph - q * .9) * .015; });
      if (p.tail) p.tail.rotation.x = wave(tt, 1.2, ph) * .1;
      // A waiting spider holds perfectly still between brief tests
      // of the ground with one foreleg. No breathing bob.
      if (p.gaster && !mv) {
        const beat = wave(tt, .73, ph), side = beat < 0 ? 0 : 1;
        const lift = Math.max(0, 35 * Math.abs(beat) - 34);
        p.legs[side].rotation.z = (side ? 1 : -1) * .125 * lift * lift;
      }
      if (p.tailJ) p.tailJ.forEach((j, q) => { j.rotation.x = j.userData.rx + wave(tt, 1.1, ph - q * .5) * .05 + .06 * (e.alert || 0); j.rotation.y = wave(tt, .7, ph - q * .4) * .05; });   // the tail sways, and arches more as it closes on you
      if (p.chelae) p.chelae.forEach((C) => { C.finger.rotation.y = C.finger.userData.ry * (1 + 1.6 * Math.max(0, wave(tt, .8, ph + C.sd * 1.3))); C.arm.rotation.x = -.15 * (e.alert || 0); });   // the pincers work
      return;
    }
    case "croc": crocIdle(e, tt, t); return;
    case "serpent": {
      if (p.spine) { serpentIdle(e, tt, t); return; }
      const w = p.wave ?? 1;
      if (p.segs) p.segs.forEach((s, q) => { s.position.x = Math.sin(tt * 2 + ph - q * .8) * .05 * w * q / 3; });
      if (p.head) p.head.rotation.y = wave(tt, .7, ph) * .3 * (1 - .7 * (e.lookK || 0)) + (e.lookY || 0);
      if (p.wings) { const f = wave(t, 8, ph); p.wings[0].rotation.z = -.35 + f * .5; p.wings[1].rotation.z = .35 - f * .5; }
      return;
    }
    case "swimmer": {
      if (p.tail) p.tail.rotation.y = wave(tt, 4, ph) * .4;
      if (p.tents) p.tents.forEach((g, q) => { g.rotation.x = wave(tt, 1.3, ph + q) * .25; g.rotation.z = wave(tt, 1.1, ph + q * 2) * .25; });
      I.position.y = wave(tt, 1.2, ph) * .02;
      return;
    }
    case "dragon": {
      if (p.spine) { dragonIdle(e, tt, t); return; }
      if (p.neck) p.neck.rotation.x = wave(tt, .5, ph) * .08;
      if (p.head) p.head.rotation.y = wave(tt, .4, ph) * .3 * (1 - .7 * (e.lookK || 0)) + (e.lookY || 0);
      if (p.tail) p.tail.rotation.y = wave(tt, .9, ph) * .3;
      if (p.wings) { const f = wave(tt, .7, ph) * .08 + (mv ? wave(t, 7, ph) * .4 : 0); p.wings[0].rotation.z = -.35 + f; p.wings[1].rotation.z = .35 - f; }
      if (p.legs) p.legs.forEach((l, q) => { l.rotation.x = mv ? Math.sin(tt * 12) * ((q === 0 || q === 3) ? .35 : -.35) : 0; });
      return;
    }
    case "fungus": {
      if (p.pulse) p.pulse.scale.y = 1 + .05 * wave(tt, .6, ph);
      if (p.cap) p.cap.rotation.z = wave(tt, 9, ph) * .03 * (wave(tt, .5, ph) > .7 ? 1 : 0);
      if (p.tents) p.tents.forEach((g, q) => { g.rotation.x = wave(tt, 1.1, ph + q) * .35; });
      return;
    }
    case "blob": {
      const q = p.quiver, b = Math.sin(tt * 1.6 * q + ph) * .06, s = p.squash;
      if (p.body && s) p.body.scale.set(s[0] + b, s[1] - b * (s[1] / .65), s[2] + b);
      return;
    }
    case "orb": if (p.core) { p.core.position.y = .5 + wave(tt, 1.3, ph) * .05; p.core.rotation.y = tt * .4; } return;
    case "vortex": if (p.rings) p.rings.forEach((g, q) => { g.rotation.y = tt * (2.5 + q * .8) * p.spin; g.position.x = Math.sin(tt * 1.3 + q) * .03; if (g.children[0]?.geometry?.type === "ConeGeometry") g.scale.y = .85 + .25 * Math.abs(Math.sin(t * 9 + q * 1.9)); }); return;
    case "odd": {
      if (p.lid) p.lid.rotation.x = -Math.max(0, wave(tt, .5, ph) - .8) * 2.2;
      if (p.body && p.body.geometry.type === "IcosahedronGeometry") p.body.rotation.y = wave(tt, .3, ph) * .1, p.body.scale.y = 1 + .15 * wave(tt, 1.1, ph);
      if (p.arms) p.arms.forEach((a, q) => { a.rotation.x = wave(tt, 1.3, ph + q * 2) * .3; });
      return;
    }
  }
}

// ------------------------------------------------------------------ species
const SZ = [.6, .78, 1, 1.25, 1.5, 1.6, 1.7, 1.78];
const has = (flags, f) => flags.split(" ").includes(f);

/* body plan for a species: mnum indexes NetHack's mons[]; ch is the map letter as a fallback */
export function planOf(mnum, ch) {
  const m = mnum >= 0 ? MONS[mnum] : null;
  if (!m) return classPlan(ch);
  const [name, c, size, flags] = m;
  const p = speciesPlan(name, c, size, flags) || classPlan(c);
  if (c === "V") p.o.remains = { name, c };
  if (p.scale === undefined) p.scale = SZ[size] / SZ[p.native ?? 2];
  if (has(flags, "NOEYES") && p.o) p.o.noEyes = p.o.noEyes ?? true;
  /* the bigger it's drawn, the finer it's carved (forms.js withDetail), so its facets stay the size of everyone
     else's. Not enumerable: it isn't part of what the species looks like (its chisel seed, the shader warm-up key) */
  if (p.o && p.scale > 1.1) Object.defineProperty(p.o, "detail", { value: Math.min(1.9, p.scale * (p.o.bulk > 1.2 ? 1.1 : 1)), enumerable: false, configurable: true });
  if (p.lift) p.o.lift = p.lift;
  // its coat and what its skin is made of (skin.js); not enumerable, like detail
  if (p.o) Object.defineProperty(p.o, "coat", { value: coatOf(name, c, p.type, p.o), enumerable: false, configurable: true });
  return p;
}

/* what the prototype did: one body per class letter */
function classPlan(ch) {
  const P = { a: "ant", s: "ant", x: "gridbug", d: "jackal", f: "kitten", q: "jackal", r: "jackal", u: "jackal", C: "biped",
    ":": "newt", S: "snake", w: "snake", N: "snake", ";": "snake", "~": "snake", e: "feye", F: "blob", b: "blob", j: "blob",
    P: "blob", v: "blob", E: "blob", y: "blob", B: "bat", Z: "gzombie", G: "gzombie", M: "gzombie" };
  const S = { H: 1.7, D: 1.9, T: 1.35, O: 1.4, Y: 1.2, C: 1.3, "&": 1.5, U: 1.4, X: 1.1, A: 1.15, q: 1.3, u: 1.25, r: .6, G: .85, h: .82, k: .8, i: .7, l: .6, F: .8, c: .8, n: .95, "@": 1 };
  const t = P[ch] || "biped";
  return { type: t === "blob" ? "blob" : t, o: {}, scale: S[ch] || 1 };
}

const H = (o, native, extra) => Object.assign({ type: "humanoid", o, native: native ?? 2 }, extra);
const Q = (o, native, extra) => Object.assign({ type: "quad", o, native: native ?? 1 }, extra);

function speciesPlan(n, c, size, flags) {
  const golemMat = { straw: ["#7d6e3e", {}], paper: ["#a9a596", {}], rope: ["#5e4a30", {}], gold: ["#8f7a3c", { metalness: .75, roughness: .3 }], leather: ["#4a3424", {}],
    wood: ["#4f3b26", {}], flesh: ["#5a3a34", {}], clay: ["#6a5440", {}], stone: ["#5d5951", {}], glass: ["#7d8a90", { roughness: .1, metalness: .2 }], iron: ["#46484b", { metalness: .7, roughness: .4 }] };
  switch (c) {
    case "a":
      if (/beetle/.test(n)) return { type: "crawler", o: { kind: "beetle" }, native: 3 };
      if (/bee/.test(n)) return { type: "bee", o: { queen: n === "queen bee" }, native: 0, scale: n === "queen bee" ? 1.25 : .85, lift: .25 };
      return { type: "ant", o: { soldier: n === "soldier ant", fire: n === "fire ant" }, native: 0, scale: n === "soldier ant" ? 1.12 : 1 };
    case "b":
      if (n === "gelatinous cube") return { type: "blob", o: { kind: "cube", clear: .4 }, native: 3, scale: 1 };
      return { type: "blob", o: { kind: n === "acid blob" ? "drop" : "blob", quiver: n === "quivering blob" ? 6 : 1 }, native: 1 };
    case "c": return { type: "bird", o: { lizardTail: true, comb: true }, native: 1, scale: n === "chickatrice" ? .7 : 1 };
    case "d": {
      if (n === "jackal" && BODY.quad === "old") return { type: "jackal", o: {}, scale: 1 };
      /* the hero's dogs are friendly shapes; everything else in d is a different animal: a fox, the curs,
         the hunters. Same body, told apart by stance, ears, tail and face. */
      const young = /pup|cub|little/.test(n), sc = SZ[size] / SZ[1];
      if (/^(little dog|dog|large dog)$/.test(n)) {
        const lit = n === "little dog", big = n === "large dog";
        return Q({ form: "dog", temper: "pet", leg: lit ? .22 : big ? .3 : .27, girth: big ? 1.12 : lit ? .95 : 1, headK: lit ? 1.18 : 1, snout: lit ? .72 : big ? .95 : .85, jowl: big,
          ears: "floppy", tail: lit ? "curl" : "brush", fur: lit ? "#3a3026" : big ? "#2e2822" : "#322b25" }, 1, { scale: sc * (lit ? .9 : 1) });
      }
      if (n === "fox") return Q({ form: "dog", temper: "wild", leg: .19, girth: .8, snout: 1.35, snoutW: .75, ears: "big", tail: "fox", fur: "#5c3520" }, 1, { scale: sc });
      if (n === "dingo") return Q({ form: "dog", temper: "wild", leg: .28, girth: .95, snout: 1.05, ears: "pointy", tail: "brush", fur: "#5a4428" }, 1, { scale: sc });
      if (/jackal|coyote/.test(n)) return Q({ form: "dog", temper: "cur", lean: true, stoop: .6, leg: .29, girth: .85, snout: 1.25, snoutW: .8, ears: "pointy", tail: "tuck",
        fur: n === "coyote" ? "#4e473a" : "#4a3a26" }, 1, { scale: n === "coyote" ? 1.08 : 1 });
      const hound = /hell hound/.test(n), warg = n === "warg", winter = /winter/.test(n);
      return Q({ form: "dog", temper: "hunter", lean: true, stoop: .9, len: 1.1, leg: .3, girth: warg ? 1.35 : 1.12, headK: warg ? 1.12 : young ? 1.12 : 1, snout: 1.15, ears: "pointy", tail: "low",
        mane: !young, hackleK: hound ? 1.7 : warg ? 1.3 : 1, fur: winter ? "#7a7a74" : hound ? "#1a1412" : warg ? "#26221e" : /were/.test(n) ? "#2e2a26" : "#3e3a34", eyeGlow: hound ? 2.6 : 2.2 }, 1,
        { scale: sc * (young ? .8 : 1) * (warg ? .95 : 1) });
    }
    case "e":
      if (n === "floating eye") return { type: "feye", o: {}, scale: 1 };
      if (n === "gas spore") return { type: "orb", o: { kind: "spore", r: .15 }, native: 1 };
      return { type: "orb", o: { kind: "sphere", r: .12 }, native: 1 };
    case "f": {
      /* one cat, grown: the small ones all head and eyes and paws (a kitten most of all), the big ones longer and
         heavier with smaller, rounder ears and the tail carried low. Lovable first: round eyes always, never slits. */
      if (BODY.cat === "old") return { type: "kitten", o: {}, native: 1, scale: n === "kitten" ? 1 : /jaguar|panther|tiger|displacer/.test(n) ? 1.7 : 1.2 };
      const C = (o, sc) => Q(Object.assign({ form: "cat", ears: "cat", tail: "up" }, o), 1, { scale: sc });
      switch (n) {
        case "kitten": return C({ len: .8, leg: .115, girth: .92, headK: 1.4, eyeK: 1.15, pupils: true, fur: "#5c4b3b" }, 1);
        case "housecat": return C({ len: .95, leg: .15, girth: 1, headK: 1.16, eyeK: 1.05, pupils: true, fur: "#4c4036" }, 1.12);
        case "large cat": return C({ len: 1, leg: .165, girth: 1.1, headK: 1.1, pupils: true, fur: "#3e3630" }, 1.3);
        case "lynx": return C({ len: .92, leg: .2, girth: 1.06, headK: 1.08, ears: "tufted", ruff: true, tail: "bob", fur: "#6a5a44" }, 1.35);
        case "jaguar": return C({ len: 1.1, leg: .165, girth: 1.32, headK: 1.12, ears: "round", tail: "cat", fur: "#7a5a2e" }, 1.55);
        case "panther": return C({ len: 1.14, leg: .18, girth: 1.16, headK: 1.04, ears: "round", tail: "cat", fur: "#16130f", furOpt: { roughness: .55 } }, 1.6);
        case "tiger": return C({ len: 1.2, leg: .18, girth: 1.3, headK: 1.08, ears: "round", ruff: true, tail: "cat", fur: "#8a4e1e" }, 1.8);
        case "displacer beast": return C({ len: 1.15, leg: .19, girth: 1.12, headK: 1.02, ears: "round", tail: "cat", tentacles: true, fur: "#1c1e26", furOpt: { roughness: .5 } }, 1.65);
      }
      return C({ len: 1, leg: .2, girth: 1.1, headK: 1.1, fur: "#4a3e34" }, 1.3);
    }
    case "g":
      if (n === "gremlin") return H({ h: .55, hunch: .3, ears: "big", headK: 1.5, skin: "#2e3328", skinOpt: { roughness: .45 }, claws: true, pose: "claw", grin: true }, 1, { scale: .8 });   // wet: it came out of the water
      return H({ h: .8, hunch: .55, legs: .55, horns: "small", skin: "#55524b", skinOpt: { roughness: 1 }, claws: true, pose: "crouch", wings: /winged/.test(n) ? "bat" : null, wingCol: "#4a4741" });
    case "h":
      if (n === "hobbit") return H({ h: .66, bulk: .95, legs: .38, feet: 1.6, head: "round", hair: "#3a2c1e", bob: 1.9, sway: .8, mood: "wide", stout: true }, 1, { scale: .85 });
      if (/dwarf/.test(n)) return H({ h: .62, bulk: 1.35, legs: .34, beard: n === "dwarf king" ? "#5a4a38" : true, hat: n === "dwarf king" ? "crown" : "cap", headK: 1.15, bob: .6, sway: 2, stout: true }, 1, { scale: .9 });
      if (n === "bugbear") return H({ h: .85, bulk: 1.3, hunch: .25, ears: "round", skin: "#3d3122", belly: true, claws: true, pose: "hulk" }, 3, { scale: 1.05 });
      return H({ h: .85, bulk: .9, robe: true, cloth: "#201b28", pose: "reach", head: "tentacles", skin: "#4a3e4c", headK: 1.1, eyeFit: .02 }, 2, { scale: n === "master mind flayer" ? 1.1 : 1 });
    case "i":
      if (n === "homunculus") return H({ h: .5, hunch: .2, ears: "pointy", wings: "bat", skin: "#2c3a2a" }, 0, { scale: .7 });
      if (n === "imp" || n === "quasit") return H({ h: .5, hunch: .2, horns: "small", tail: true, ears: "pointy", skin: "#3e2a26", wings: n === "quasit" ? "bat" : null }, 0, { scale: .75 });
      if (n === "tengu") return H({ h: .7, head: "beak", skin: "#3b2e28", cloth: "#2a2020", wings: "feather", wingK: .3 }, 1, { scale: .85 });
      if (n === "lemure") return H({ h: .7, hunch: .5, legs: .2, bulk: 1.3, skin: "#4a3a30", skinOpt: { flatShading: false, roughness: .4 }, head: "flat" }, 2);
      return H({ h: .55, hunch: .45, claws: true, skin: "#3a2e2a", pose: "claw", grin: true }, 1, { scale: .7 });   // manes
    case "j": return { type: "blob", o: { kind: "blob", clear: .5, quiver: .6 }, native: 2, scale: 1.05 };
    case "k": return H({ h: .6, hunch: .3, head: "snout", ears: "pointy", tail: true, skin: "#3a3226", hat: n === "kobold lord" ? "cap" : n === "kobold shaman" ? "hood" : null }, 1, { scale: n === "large kobold" ? .9 : .82 });
    case "l": return H({ h: .45, bulk: .9, hat: "tophat", beard: "#5a3a22", skin: "#3a3328", cloth: "#22301e", mood: "wide", grin: true }, 0, { scale: .7 });
    case "m": return { type: "odd", o: { kind: "mimic" }, native: 2, scale: n === "small mimic" ? 1 : n === "large mimic" ? 1.25 : 1.5 };
    /* slight and barefoot-light, bare arms, hair to the waist: not the human doll in a nightgown. Water nymphs wet,
       wood nymphs leaf-dark, mountain nymphs pale as rock dust */
    case "n": {
      const water = n === "water nymph", mount = n === "mountain nymph";
      return H({ h: .86, bulk: .66, hair: water ? "#1a262e" : mount ? "#5a544a" : "#22301c", hairLong: true, hairOpt: water ? { roughness: .3 } : undefined,
        skin: water ? "#4e5452" : "#5a4c40", skinOpt: water ? { roughness: .35 } : undefined, robe: true, bareArms: true, cloth: water ? "#2c3a40" : mount ? "#4a463e" : "#2c3426", sway: 1.6, mood: "calm" }, 2, { scale: .95 });
    }
    case "o": {
      const gob = n === "goblin", hob = n === "hobgoblin", uruk = n === "Uruk-hai", shaman = n === "orc shaman";
      return H({ h: gob ? .6 : .8, bulk: gob ? .95 : 1.2, hunch: .3, tusks: !gob, ears: "pointy", head: "flat", skin: "#33301f", hat: shaman ? "hood" : n === "orc-captain" ? "cap" : null }, gob ? 1 : 2, { scale: uruk ? 1.1 : hob ? .95 : undefined });
    }
    case "p": return { type: "odd", o: { kind: "piercer", stone: n === "iron piercer" ? "#46484b" : n === "glass piercer" ? "#7d8a90" : "#5d574e", stoneOpt: n === "rock piercer" ? { roughness: 1 } : { metalness: .5, roughness: .3 } }, native: 1 };
    case "q": {
      if (n === "mumak" || n === "mastodon") return Q({ len: 1.05, leg: .34, girth: 1.5, legK: 1.6, neck: 0, headK: 1.3, snout: 0, ears: "big", tail: "thin", horn: "tusks", fur: n === "mastodon" ? "#3a2e22" : "#3f3c38" }, 3, { scale: 1 });
      if (n === "rothe") return Q({ len: 1, leg: .2, girth: 1.4, headK: 1.15, ears: "round", horn: "two", tail: "stub", hump: true, fur: "#3a2e24" }, 3, { scale: 1.1 });
      if (n === "titanothere" || n === "baluchitherium") return Q({ len: 1.05, leg: .32, girth: 1.45, legK: 1.5, neck: n === "baluchitherium" ? .7 : 0, headK: 1.2, ears: "round", horn: n === "titanothere" ? "nose" : null, tail: "thin", fur: "#3e3a34" }, 3, { scale: 1 });
      if (n === "wumpus") return Q({ len: .9, leg: .2, girth: 1.7, headK: 1.4, snout: 1.6, ears: "big", tail: "stub", fur: "#2e3426" }, 3, { scale: 1.1 });
      return Q({ len: 1.1, leg: .32, girth: 1.2, headK: 1.3, snout: 1.4, ears: "round", tail: "brush", hump: true, fur: "#3a3226" }, 3, { scale: 1.2 });  // leocrotta
    }
    case "r": {
      if (n === "rock mole") return Q({ len: .9, leg: .08, girth: 1, ears: "none", snout: 1.2, snoutTip: .4, tail: "stub", fur: "#2b2620", headK: .9 }, 1, { scale: .9 });
      if (n === "woodchuck") return Q({ len: .85, leg: .1, girth: 1.15, ears: "round", snout: .6, tail: "bushy", fur: "#3a2e22" }, 1, { scale: .85 });
      return Q({ form: "rat", len: 1, leg: .08, girth: 1, ears: "round", snout: 1.1, snoutTip: .35, headK: 1.05, tail: "rat", tailCol: "#4a3c36", fur: n === "rabid rat" ? "#3a2a24" : "#2e2822" }, 0, { scale: n === "giant rat" ? .78 : .66 });
    }
    case "s":
      if (n === "centipede") return { type: "crawler", o: { kind: "centipede" }, native: 0, scale: 1.1 };
      if (/scorpi/i.test(n)) return { type: "crawler", o: { kind: "scorpion" }, native: 1, scale: n === "Scorpius" ? 1.5 : 1.2 };
      return { type: "crawler", o: { kind: "spider", giant: n === "giant spider" }, native: 0, scale: n === "giant spider" ? 1.6 : .85 };
    case "t": return { type: "odd", o: { kind: "rug" }, native: 4, scale: n === "trapper" ? 1.05 : 1 };
    case "u": {
      const uni = /unicorn/.test(n), pony = n === "pony";
      return Q({ form: "horse", len: pony ? 1.05 : 1.2, leg: pony ? .3 : .4, girth: pony ? 1.2 : 1.15, neck: pony ? .6 : .8, headK: pony ? .92 : 1.05, tail: "long", mane: true, hooves: true, horn: uni ? "uni" : null,
        fur: n === "white unicorn" ? "#7a7870" : n === "black unicorn" ? "#1c1a18" : n === "gray unicorn" ? "#4c4a46" : "#3b2c20", maneCol: uni ? null : "#1a1410" }, 3, { scale: pony ? .9 : n === "warhorse" ? 1.12 : 1.02 });
    }
    case "v": {
      if (n === "fog cloud") return { type: "vortex", o: { kind: "fog" }, native: 4, scale: 1 };
      if (n === "steam vortex") return { type: "vortex", o: { kind: "fog" }, native: 4, scale: 1 };
      const kind = n === "fire vortex" ? "fire" : n === "energy vortex" ? "energy" : "air";
      return { type: "vortex", o: { kind, col: n === "dust vortex" ? "#6e5e46" : n === "ice vortex" ? "#7a8a96" : "#6e6658" }, native: 4, scale: 1 };
    }
    case "w": {
      const purple = /purple/.test(n), baby = /baby/.test(n);
      if (/long worm/.test(n)) return { type: "wormhead", o: { r: baby ? .09 : .15, skin: "#4a4236", skinOpt: { flatShading: false, roughness: .4 } }, native: baby ? 3 : 7, scale: 1 };
      return { type: "serpent", o: { r: baby ? .07 : .13, segs: baby ? 5 : 6, taper: .04, mouth: purple, noEyes: true, skin: purple ? "#3a2c3a" : "#4a4236", skinOpt: { flatShading: false, roughness: .5 }, wave: .4 }, native: baby ? 3 : 7, scale: baby ? 1 : 1.1 };
    }
    case "x":
      if (n === "grid bug") return { type: "gridbug", o: {}, scale: 1 };
      return { type: "bird", o: { fly: true, fur: "#2a2620" }, native: 0, scale: .8 };   // xan: a stinging thing on the wing
    case "y": return { type: "orb", o: { kind: "light", r: .12, dark: n === "black light" }, native: 1 };
    case "z": return H({ h: .9, bulk: 1.5, hunch: .4, claws: true, head: "snout", skin: "#3a3226", pose: "hulk" }, 3, { scale: 1.2 });
    case "A":
      if (n === "couatl") return { type: "serpent", o: { r: .055, lenK: 14, wings: true, fly: true, skin: "#3a4030" }, native: 3, scale: 1.2 };
      if (n === "ki-rin") return Q({ form: "horse", len: 1.2, leg: .38, girth: 1.1, neck: .7, tail: "long", mane: true, hooves: true, horn: "uni", fur: "#5a4e30", maneCol: "#3a3020" }, 3, { scale: 1 });
      return H({ h: .85, robe: true, cloth: "#57544c", skin: "#6a5e50", wings: "feather", wingCol: "#6a675e", wingK: .5, hat: n === "Angel" ? "halo" : null }, 2, { scale: n === "Archon" ? 1.25 : 1.05 });
    case "B":
      if (n === "raven") return { type: "bird", o: { fly: true, fur: "#1b1918" }, native: 1, scale: 1 };
      return { type: "bat", o: n === "vampire bat" ? { vamp: true, fur: "#2a1a18", wing: "#1e1412" } : n === "giant bat" ? { fur: "#3a2e24", wing: "#2a211b" } : {}, native: 0, scale: n === "bat" ? 1 : n === "giant bat" ? 1.35 : 1.25 };
    case "C": return { type: "centaur", o: { kind: n.split(" ")[0], fur: n === "forest centaur" ? "#2f2a1e" : n === "mountain centaur" ? "#3a3530" : "#4a3a28" }, native: 3, scale: 1.05 };
    case "D": {
      /* one body, told apart by what the scales are made of rather than by their hue (NetHack's colour is in
         the eyes and lightly in the skin): a black dragon is dark and wet-glossy, silver and gold are metal,
         white is chalky, gray is stone-dull. Under the lamp the difference is in how the light sits on them */
      const baby = /baby/.test(n), kind = n.replace(/^baby /, "").replace(/ dragon$/, "");
      const DRAGON = { gray: ["#4a4946", { roughness: .95, metalness: 0 }], silver: ["#8e9296", { roughness: .3, metalness: .5 }], gold: ["#6e5628", { roughness: .32, metalness: .75 }],
        red: ["#3e1c16", { roughness: .45 }], white: ["#8c8a84", { roughness: 1, metalness: 0 }], orange: ["#4e2a14", { roughness: .55 }], black: ["#141414", { roughness: .16, metalness: .2 }],
        blue: ["#1c2638", { roughness: .3, metalness: .25 }], green: ["#1e2e1c", { roughness: .4 }], yellow: ["#4e4420", { roughness: .7 }], Chromatic: ["#2e2440", { roughness: .2, metalness: .5 }], Ixoth: ["#3e1c16", { roughness: .3, metalness: .2 }] };
      const [skin, skinOpt] = DRAGON[kind] || ["#2e2a24", {}];
      return { type: "dragon", o: { baby, skin, skinOpt }, native: baby ? 4 : 7, scale: baby ? 1 : n === "Chromatic Dragon" || n === "Ixoth" ? 1.3 : 1.15 };
    }
    case "E":
      if (n === "stalker") return H({ h: .85, bulk: .9, skin: "#3a3a3a" }, 3, { scale: 1 });
      if (n === "air elemental") return { type: "vortex", o: { kind: "air", h: 1, col: "#7a7c80", spin: 1.6 }, native: 4, scale: 1.25 };
      if (n === "fire elemental") return { type: "vortex", o: { kind: "flame", h: 1 }, native: 4, scale: 1.1 };
      if (n === "water elemental") return { type: "vortex", o: { kind: "water", h: 1 }, native: 4, scale: 1.2 };
      return H({ h: .9, bulk: 1.7, blocky: true, skin: "#4a443a", hunch: .2, headK: .8, skinOpt: { roughness: 1 }, pose: "stiff" }, 4, { scale: 1.35 });   // earth
    case "F": {
      if (n === "lichen") return { type: "fungus", o: { kind: "lichen", flesh: "#5a5a46", seed: 3 }, native: 1, scale: 1 };
      if (/mold/.test(n)) return { type: "fungus", o: { kind: "mold", seed: n.length }, native: 1, scale: 1 };
      return { type: "fungus", o: { kind: "mushroom", tendrils: n === "violet fungus" }, native: 1, scale: 1 };
    }
    case "G": {
      const king = n === "gnome king", wiz = n === "gnomish wizard";
      return H({ h: .55, bulk: 1.05, beard: n !== "gnome" || null, hat: king ? "crown" : wiz ? "wizard" : "cone", headK: 1.2, skin: "#3a3226", bob: 1.3, sway: 1.5, mood: "wide", stout: true }, 1, { scale: king ? .82 : .76 });
    }
    case "H": {
      const o = { h: .9, bulk: 1.45, hunch: .1, skin: "#4a3c30", belly: /hill|ettin|Cyclops/.test(n), pose: "hulk" };
      if (n === "ettin") o.twoHeads = true;
      if (n === "Cyclops") o.oneEye = true;
      if (n === "minotaur") { o.head = "bull"; o.horns = "ox"; o.skin = "#2e2620"; o.bulk = 1.48; o.headK = 1.14; o.hunch = .33; o.headFwd = .052; }
      /* told apart by what they're made of: stone dull, frost glassy, fire scorched, storm wet. The beard was
         where the NetHack colour went, but on a body this size it read as a coloured bib: it stays the beard's
         own colour now, and the colour is in the eyes */
      o.beardTint = .1; o.hairTint = .1; o.skinOpt = { roughness: 1 };
      if (/stone/.test(n)) { o.skin = "#55524b"; o.skinOpt = { roughness: 1 }; }
      if (/frost/.test(n)) { o.skin = "#5e646a"; o.skinOpt = { roughness: .28, metalness: .1 }; o.beard = "#8a8e90"; }
      if (/fire|Surtur/.test(n)) { o.skin = "#4a2a22"; o.skinOpt = { roughness: .95 }; o.beard = "#5a2416"; }
      if (n === "titan") { o.robe = true; o.cloth = "#4a4438"; o.hair = "#2e2a24"; o.hairLong = true; o.skinOpt = { roughness: .6 }; }
      if (/storm/.test(n)) { o.hair = "#2a2c30"; o.hairLong = true; o.skinOpt = { roughness: .4 }; }
      if (n === "minotaur") o.skinOpt = { roughness: .9 };
      if (n !== "minotaur" && !o.hair) o.beard = o.beard || "#3a3026";
      return H(o, 4, { scale: n === "minotaur" ? 1.35 : n === "titan" || /Surtur|storm/.test(n) ? 1.7 : 1.6 });
    }
    case "J": return { type: "dragon", o: { neck: 1.8, wingK: .7, skin: "#33302a" }, native: 3, scale: 1.05 };
    case "K": return H({ h: .82, bulk: 1.05, hat: "kop", cloth: "#1c2236", belly: n !== "Keystone Kop" }, 2, { scale: 1 });
    case "L": return H({ h: .82, robe: true, cloth: "#262226", head: "skull", hat: /master|arch/.test(n) ? "crown" : "hood", hatCol: "#211d21", eyeGlow: 2.4, bulk: .9 }, 2);
    case "M": {
      const race = n.replace(" mummy", "");
      const s = { kobold: .8, gnome: .76, orc: .95, dwarf: .88, elf: 1, human: 1, ettin: 1.5, giant: 1.6 }[race] || 1;
      return H({ h: .82, bulk: race === "dwarf" ? 1.3 : 1, hunch: .25, pose: "mummy", gait: "drag", wrap: true, skin: "#6a6250", skinOpt: { roughness: 1 }, twoHeads: race === "ettin", stout: race === "gnome" || race === "dwarf" }, 2, { scale: s });
    }
    case "N": {
      const hatch = /hatchling/.test(n);
      return { type: "serpent", o: { r: hatch ? .06 : .09, segs: 7, rise: 2, face: true, hair: hatch ? null : "#2a2420", skin: n.startsWith("red") ? "#3e2622" : n.startsWith("golden") ? "#4a4028" : n.startsWith("guardian") ? "#2e3a28" : "#222020" }, native: 4, scale: hatch ? .9 : 1.25 };
    }
    case "O": return H({ h: .9, bulk: 1.6, hunch: .2, belly: true, tusks: n !== "ogre", skin: "#463a2a", hat: n === "ogre king" ? "crown" : null, pose: "hulk" }, 3, { scale: n === "ogre" ? 1.3 : 1.4 });
    case "P": return { type: "blob", o: { kind: "puddle", pudding: n === "black pudding", quiver: .4, flesh: n === "green slime" ? "#2e3a22" : n === "black pudding" ? "#080c12" : "#33291f" }, native: 2, scale: n === "black pudding" ? 1.15 : 1 };
    case "Q": return H({ h: .8, bulk: .95, cloak: "#5a5850", hair: n === "genetic engineer" ? "#2a2420" : null }, 2);
    case "R": return Q({ len: 1, leg: .16, girth: 1.25, antennae: true, tail: n === "rust monster" ? "paddle" : "thin", ears: "none", snout: .5, fur: n === "rust monster" ? "#4a3324" : "#2e2a36" }, 2, { scale: 1.2 });
    case "S": {
      const cobra = n === "cobra", py = n === "python";
      return { type: "serpent", o: { r: py ? .085 : n === "garter snake" ? .045 : .06, lenK: py ? 12 : n === "garter snake" ? 16 : 15, rise: cobra ? 2 : 0, hood: cobra, viper: n === "pit viper" || n === "water moccasin",
        skin: n === "garter snake" ? "#2c3424" : n === "water moccasin" ? "#262420" : "#2f2d24" }, native: 1, scale: py ? 1.2 : n === "garter snake" ? .8 : 1 };
    }
    case "T": return H({ h: .92, bulk: 1.25, hunch: .5, arms: .52, claws: true, ears: "pointy", head: "snout", pose: "hulk", gait: "lope", skin: n === "ice troll" ? "#4a5258" : n === "rock troll" ? "#4a4640" : n === "water troll" ? "#2a3a3a" : "#33362a",
      skinOpt: n === "water troll" ? { roughness: .4 } : n === "rock troll" ? { roughness: 1 } : undefined }, 3, { scale: n === "Olog-hai" ? 1.4 : 1.3 });
    case "U": return H({ h: .92, bulk: 1.7, hunch: .35, claws: true, head: "mandibles", fourEyes: true, pose: "hulk", skin: "#2a241e", skinOpt: { roughness: .5, metalness: .15 } }, 3, { scale: 1.3 });
    case "V": return H({ h: .84, bulk: 1, collar: true, cloak: "#1b1716", cloth: "#221c1e", skin: "#6a625c", hair: "#151212", eyeGlow: 2.2 }, 2, { scale: n === "Vlad the Impaler" ? 1.08 : 1 });
    case "W":
      if (n === "barrow wight") return H({ h: .8, bulk: .9, hunch: .2, head: "skull", hat: "hood", hatCol: "#2a2a26", cloth: "#2e2c28", robe: true }, 2);
      return H({ h: .85, float: true, cloth: "#1a1818", hat: "hood", hatCol: "#141212", head: "skull", sleeve: true, eyeGlow: 2.6, skin: "#141212" }, 2, { scale: n === "Nazgul" ? 1.08 : 1 });
    case "X": return { type: "odd", o: { kind: "xorn" }, native: 2, scale: 1.05 };
    case "Y": {
      if (n === "monkey") return H({ h: .5, hunch: .6, arms: .5, legs: .3, tail: true, ears: "round", skin: "#3a2e22", pose: "hulk" }, 1, { scale: .75 });
      if (n === "owlbear") return H({ h: .9, bulk: 1.7, hunch: .3, head: "beak", ears: "round", belly: true, claws: true, skin: "#3a2e22" }, 3, { scale: 1.3 });
      const white = n === "yeti";
      return H({ h: .85, bulk: 1.45, hunch: .5, arms: .55, legs: .36, claws: n !== "ape", ears: "round", pose: "hulk", gait: "lope", skin: white ? "#7a7a74" : n === "sasquatch" ? "#3a2c20" : "#2e2620", skinOpt: { roughness: 1 } }, 3, { scale: n === "ape" ? 1.05 : n === "sasquatch" ? 1.4 : 1.2 });
    }
    case "Z": {
      if (n === "skeleton") return H({ h: .82, bulk: .6, head: "skull", skin: "#8a8272", skinOpt: { roughness: .7 }, armsFwd: false, gait: "shamble" });
      if (n === "ghoul") return H({ h: .7, bulk: .8, hunch: .55, claws: true, skin: "#3c3a30", skinOpt: { roughness: .38 }, pose: "claw", gait: "shamble", ears: "pointy", grin: true, oddEye: true }, 1);   // wet from what it eats
      const race = n.replace(" zombie", "");
      const o = { h: .8, armsFwd: true, skin: "#3a3628", skinOpt: { roughness: 1 }, hunch: .12, beardTint: .08, hatTint: .15 };   // dried out (the beard and cap faded too: NetHack's colour is in the eyes)
      if (race === "gnome") Object.assign(o, { h: .55, bulk: 1.05, headK: 1.2, stout: true, hat: "cone", hatCol: "#4a3a2c", beard: "#5a574c" });   // a gnome still: short and stout, its cap gone dull, the beard grey
      if (race === "kobold") Object.assign(o, { h: .6, head: "snout", ears: "pointy" });
      if (race === "dwarf") Object.assign(o, { h: .62, bulk: 1.3, beard: "#3a342a", stout: true });
      if (race === "orc") Object.assign(o, { tusks: true, hunch: .3, bulk: 1.15 });
      if (race === "elf") Object.assign(o, { ears: "pointy", bulk: .85 });
      if (race === "ettin") Object.assign(o, { twoHeads: true, bulk: 1.4 });
      if (race === "giant") Object.assign(o, { bulk: 1.45 });
      return H(o, 2, { scale: { kobold: .82, gnome: .78, dwarf: .9, ettin: 1.5, giant: 1.6 }[race] || 1 });
    }
    case "'": {
      const mt = n.replace(" golem", ""), gm = golemMat[mt] || golemMat.clay;
      if (mt === "glass") return H({ h: .9, bulk: 1.3, blocky: true, glass: true, skin: gm[0], skinOpt: gm[1], pose: "stiff" }, 3, { scale: 1.25 });
      if (mt === "paper" || mt === "straw" || mt === "rope") return H({ h: .85, bulk: .85, skin: gm[0], skinOpt: gm[1], blocky: mt === "paper" }, 3, { scale: 1.15 });
      return H({ h: .9, bulk: 1.4, blocky: true, skin: gm[0], skinOpt: Object.assign({ roughness: 1 }, gm[1]), headK: .85, pose: mt === "flesh" ? "hulk" : "stiff" }, 3, { scale: mt === "iron" || mt === "stone" ? 1.35 : 1.25 });
    }
    case "@": return humanPlan(n);
    case " ":
      return H({ h: .82, float: true, ghost: true, hat: null, noEyes: false, eyeGlow: 1.2 }, 2);
    case "&": {
      if (n === "djinni") return H({ h: .85, float: true, bulk: 1.2, cloth: "#2e3440", skin: "#3a4048", hat: null, beard: "#1f2226" }, 2, { scale: 1.05 });
      if (n === "mail daemon") return H({ h: .82, horns: "small", hat: "cap", hatCol: "#20283a", cloth: "#20283a", tail: true, skin: "#3e2622" }, 2);   // in uniform, with a delivery
      if (/^(Death|Pestilence|Famine)$/.test(n)) return H({ h: .9, float: true, cloth: "#151314", hat: "hood", hatCol: "#100e0f", head: "skull", eyeGlow: 2.6 }, 2, { scale: 1.12 });
      /* Each demon gets one idea of its own, so they stop being one brown body with the horns swapped. Wings only
         on the ones NetHack lets fly: a wing on the map says "this crosses water and pits" */
      const fly = has(flags, "FLY"), hide = { roughness: .5 };   // wet hide: the lamp slides on it
      if (n === "marilith") return H({ h: .86, bulk: .85, legs: .2, snakeTail: true, extraArms: true, hair: "#1c1612", hairLong: true, skin: "#3e2a26", skinOpt: hide }, 3, { scale: 1.2 });
      if (n === "vrock") return H({ h: .9, head: "beak", wings: "feather", wingCol: "#2a2620", hunch: .45, claws: true, skin: "#3a3428", pose: "claw", spines: true }, 3, { scale: 1.25 });
      if (n === "Juiblex") return { type: "blob", o: { kind: "puddle", quiver: .5, flesh: "#2e3a22" }, native: 2, scale: 1.6 };
      if (n === "water demon") return H({ h: .82, head: "snout", claws: true, skin: "#28343a", skinOpt: { roughness: .3 }, tail: true, horns: "small" }, 2);
      if (/incubus|succubus/.test(n)) return H({ h: .84, bulk: .8, horns: "small", wings: "bat", hair: "#1e1414", hairLong: n === "succubus", skin: "#4a3430", skinOpt: hide }, 2);
      if (n === "hezrou" || n === "nalfeshnee") return H({ h: .9, bulk: 1.7, hunch: .3, head: n === "hezrou" ? "flat" : "snout", tusks: n === "nalfeshnee", belly: true, claws: true, skin: "#33302a", skinOpt: n === "hezrou" ? { roughness: .35 } : undefined, pose: "hulk" }, 3, { scale: 1.3 });
      if (n === "bone devil") return H({ h: .95, bulk: .68, head: "skull", tail: true, spines: "bone", claws: true, pose: "claw", skin: "#6e6656", skinOpt: { roughness: .6 } }, 3, { scale: 1.25 });
      if (n === "sandestin") return H({ h: .8, bulk: 1, skin: "#4a4438", skinOpt: { flatShading: false, roughness: .3 } }, 2);
      const look = {
        "horned devil": { bulk: 1.15, hunch: .4, horns: "big", pose: "claw" },
        erinys: { h: .98, bulk: .7, hunch: .1, horns: null, hair: "#1c1414", hairLong: true, pose: "claw", tail: false },   // gaunt, pursuing
        "barbed devil": { bulk: 1.05, hunch: .3, horns: "small", spines: true, pose: "crouch" },
        "ice devil": { h: .95, bulk: 1.1, hunch: .25, head: "mandibles", horns: null, spines: "ice", skin: "#5a6066", skinOpt: { roughness: .22, metalness: .1 } },
        "pit fiend": { bulk: 1.7, hunch: .3, horns: "big", pose: "hulk", skin: "#3a1e18" },
        balrog: { bulk: 1.6, hunch: .2, horns: "big", wingK: .75, wingStyle: "raised", pose: "hulk", skin: "#2a1612", skinOpt: { roughness: 1 } },   // charred
        Yeenoghu: { h: .98, bulk: .95, hunch: .4, head: "snout", ears: "pointy", horns: null, hair: "#2a221a", pose: "claw" },   // a gnoll lord
        Orcus: { bulk: 1.5, belly: 2, hunch: .25, head: "bull", horns: "big", pose: "hulk" },   // bloated, ram-headed
        Geryon: { snakeTail: true, legs: .2, horns: "big", bulk: 1.3, hunch: .1 },
        Dispater: { h: .98, bulk: 1, hunch: 0, robe: true, cloth: "#1e1414", horns: "big", tail: false, claws: false },   // an iron-city lord: upright, robed
        Baalzebub: { bulk: 1.2, hunch: .35, head: "mandibles", fourEyes: true, horns: null, wings: "insect", wingK: .5, wingStyle: "folded", tail: false },   // lord of flies
        Asmodeus: { h: 1, bulk: 1.05, hunch: 0, robe: true, cloth: "#24161a", horns: "big", hat: "crown", tail: false, claws: false },   // the first of them: upright, crowned
        Demogorgon: { twoHeads: true, head: "snout", horns: null, tentArms: true, claws: false, bulk: 1.4, hunch: .3, tail: true },   // two baboon heads, tentacles for arms
      }[n] || { bulk: 1.3, horns: "big", pose: "hulk" };   // Minion of Huhetotl, Nalzok
      return H(Object.assign({ h: .9, horns: "small", wings: fly ? "bat" : null, wingK: .55, tail: true, claws: true, skin: "#3a2a24", skinOpt: hide, eyeGlow: 2.2 },
        /Minion|Nalzok/.test(n) ? { skin: "#3a1e18" } : {}, look, fly && look.wings === undefined ? { wings: "bat" } : {}), 3, { scale: SZ[size] / SZ[3] * 1.2 });
    }
    case ";": {
      if (/eel/.test(n)) return { type: "serpent", o: { r: .07, lenK: 13, skin: "#2a3234", skinOpt: { flatShading: false, roughness: .3 }, wave: 1.4 }, native: 4, scale: 1.3 };
      if (n === "jellyfish") return { type: "swimmer", o: { kind: "jelly" }, native: 1, scale: 1 };
      if (n === "kraken") return { type: "swimmer", o: { kind: "kraken" }, native: 4, scale: 1.5 };
      return { type: "swimmer", o: { kind: n === "shark" ? "shark" : "piranha", skin: n === "shark" ? "#3a3e42" : "#3a2e2a" }, native: 1, scale: n === "shark" ? 1.8 : .9 };
    }
    case ":": {
      if (/crocodile/.test(n)) return { type: "croc", o: { baby: n !== "crocodile" }, native: 3, scale: n === "crocodile" ? 1.2 : .7 };
      if (BODY.lizard === "old") return { type: "newt", o: {}, native: 0, scale: n === "newt" ? 1 : n === "salamander" ? 1.8 : n === "iguana" ? 1.35 : 1.2 };
      const LZ = { newt: ["newt", "#4a4426", 1.05], gecko: ["gecko", "#4e5034", 1.12], iguana: ["iguana", "#3e4a2c", 1.3], lizard: ["lizard", "#3e3a28", 1.22], chameleon: ["chameleon", "#3a4630", 1.2], salamander: ["salamander", "#4a1e14", 1.65] }[n] || ["lizard", "#3e3a28", 1.1];   // (at their first size, 2026-12-06, they were lost against the floor)
      return { type: "croc", o: { form: LZ[0], skin: LZ[1] }, native: 0, scale: LZ[2] };
    }
    case "~": return { type: "serpent", o: { r: .13, lenK: 5.5, noEyes: true, skin: "#4a4236", skinOpt: { flatShading: false, roughness: .5 }, wave: .3 }, native: 7, scale: 1 };
  }
  return null;
}

/* the @ crowd: one person, dressed for a hundred jobs */
function humanPlan(n) {
  const o = { h: .82, bulk: 1, skin: "#4a3e32", cloth: "#36302a", mood: "calm" };
  if (/elf|Elvenking/i.test(n)) Object.assign(o, { bulk: .82, ears: "pointy", cloth: "#2a3226", hair: "#3a3428", h: .86 });
  if (n === "Elvenking") o.hat = "crown";
  if (/^were/.test(n)) Object.assign(o, { hunch: .15, hair: "#2a221c", cloth: "#33302a" });
  if (/shopkeeper/.test(n)) Object.assign(o, { shop: true, belly: 2.4, bulk: 1.16, skin: "#5e4a3a", headK: 1.06 });   // a rotund Bavarian (shopkeep.js)
  /* what tells them apart is the outline, not a hat's colour: plate on the shoulders for the ones in armour, a hem
     for a surcoat or a hakama or a dress, a robe to the floor, bare arms, a hunch, long hair */
  if (/watch|guard|soldier|sergeant|lieutenant|captain/.test(n)) Object.assign(o, { cloth: "#2c2e30", hat: "cap", hatCol: "#3a3c3e", bulk: 1.1, pauldrons: true });
  if (/priest|abbot|acolyte|Arch Priest|Oracle|monk|Grand Master|roshi/.test(n)) Object.assign(o, { robe: true, cloth: "#2e2a24", hat: /priest/.test(n) ? "hood" : null });
  if (/monk|Grand Master|abbot|roshi/.test(n)) Object.assign(o, { robe: false, tunic: "long", tunicCol: "#4a3a24", bareArms: true });   // a habit girt short, arms bare: they fight with their hands
  if (n === "Oracle") Object.assign(o, { hat: "hood", hatCol: "#6a675e", cloth: "#5a574e" });
  if (/wizard|Wizard of Yendor|apprentice|Neferet|Thoth/.test(n)) Object.assign(o, { robe: true, cloth: "#2a2433", hat: "wizard" });
  if (n === "Wizard of Yendor") o.eyeGlow = 2.4;
  if (n === "nurse") Object.assign(o, { scrubs: true, cloth: "#58706b", sleeve: true, rolled: true, tunic: "top", hat: "scrubcap", hatCol: "#5e7470", hair: "#2a221c", shoe: "#3c3c3a", bulk: .9 });   // a hospital's: drab washed scrubs, top and trousers alike, a tied cap with a red cross on it (dwellers.js)
  if (/healer|Hippocrates/.test(n)) Object.assign(o, { cloth: "#6a6a64", tunic: "long", tunicCol: "#6e6e68", hair: "#2e2a24" });   // a long coat
  if (/barbarian|chieftain/.test(n)) Object.assign(o, { bulk: 1.3, hair: "#2a1e16", hairLong: true, cloth: null, tunic: true, tunicCol: "#3a2c20", ragged: true });   // bare to the waist, a hide kilt
  if (/caveman|neanderthal|Karnov/.test(n)) Object.assign(o, { bulk: 1.25, hunch: .25, pose: "hulk", hair: "#2a1e16", beard: "#2a1e16", beardTint: .2, cloth: "#4a3826", tunic: true, ragged: true });
  if (/knight|King Arthur|page/.test(n)) Object.assign(o, { cloth: "#3a3c3e", hat: "cap", hatCol: "#4a4c4e", pauldrons: n !== "page", tunic: true, tunicCol: "#34302c" });   // a surcoat over mail
  if (/valkyrie|warrior|Norn/.test(n)) Object.assign(o, { hair: "#5a4a2a", hairLong: true, hat: "cap", hatCol: "#4a4c4e", pauldrons: true });
  if (/samurai|Lord Sato|Ashikaga/.test(n)) Object.assign(o, { cloth: "#2a2226", tunic: "long", tunicCol: "#22222a", hair: "#151214", hat: "topknot", pauldrons: "#2e2626" });   // hakama, lacquered shoulder plates
  if (n === "ninja") Object.assign(o, { cloth: "#151214", hat: "hood", hatCol: "#151214", bulk: .9 });
  if (/rogue|thug|Master of Thieves|Master Assassin/.test(n)) Object.assign(o, { cloak: "#1e1c1a", hat: "hood", hatCol: "#1e1c1a" });
  if (/ranger|hunter|Orion|Pelias/.test(n)) Object.assign(o, { cloak: "#262c22", hat: "hood", hatCol: "#262c22" });
  if (/archeologist|Carnarvon|student/.test(n)) Object.assign(o, { hat: "fedora", hatCol: "#4a3c2a", cloth: "#4a3e2e" });
  if (/tourist|Twoflower|guide/.test(n)) Object.assign(o, { belly: true, cloth: "#4a3a48", hat: "tophat", hatCol: "#5a5040" });   // the shirt is louder in person
  if (n === "Medusa") Object.assign(o, { snakehair: true, robe: true, cloth: "#2a3226", skin: "#3a4a30", eyeFit: 0 });
  if (n === "Croesus") Object.assign(o, { hat: "crown", belly: true, cloth: "#3a3020" });
  if (n === "Dark One" || n === "Master Kaen") Object.assign(o, { robe: true, cloth: "#151314", hat: "hood", hatCol: "#151314" });
  if (n === "prisoner") Object.assign(o, { cloth: "#4a463c", hunch: .2 });
  if (n === "doppelganger") Object.assign(o, { skin: "#4a4a44", skinOpt: { flatShading: false, roughness: .3 } });
  if (n === "human" && !o.hat) o.hat = "hood";
  return H(o, 2, { scale: n === "Medusa" ? 1.15 : /Orion|Norn/.test(n) ? 1.4 : 1 });
}
