// The unbreathing (since 2026-12-16 only vampires come here: bodies.js planOf). Keep the humanoid joints so looking, walking, blows and
// falls all use the same animation as the living.
import { seeded, loft, lump } from "./forms.js";
import { surface, grainUVs } from "./surfaces.js";

const sides = [-1, 1];
export function remains(k, o) {
  const { name, c } = o.remains, rnd = seeded(name);
  const { grp, part, parts: p } = k;
  const root = grp(k.inner);
  root.scale.setScalar(o.h / .85);
  const profile = (g, m, rings, n = 8, j = .045) => part(loft(rings.map(([y, rx, rz, z = 0, jy = 0, x = 0]) =>
    ({ y, rx, rz, z, jy, x })), n, rnd, j), m, 0, 0, 0, g);
  const bend = (g, m, pts, n = 4) => part(lump(pts, n, rnd, .055), m, 0, 0, 0, g);
  const box = (g, m, x, y, z, w, h, d) => part(k.B(w, h, d), m, x, y, z, g);
  const surf = (...args) => surface(k, o, ...args);
  const dark = k.mat("#100f14", { roughness: 1 });
  const t = { ...k, profile, bend, box, surf, rnd, dark, name };
  const made = c === "'", ghoul = name === "ghoul", mummy = c === "M", zombie = !!o.dead;
  const shamble = zombie || ghoul, robed = o.float || o.robe;
  const bulk = o.twoHeads ? 1.4 : o.bulk || 1, hip = made ? .32 : .36;
  const torso = grp(root, 0, hip, 0);
  torso.rotation.x = ghoul ? .56 : zombie ? o.hunch + .12 : mummy ? .17 : 0;
  Object.assign(p, { kind: "humanoid", torso, heads: [], arms: [], still: true, float: !!o.float,
    fall: o.float ? "drop" : "topple", crumble: !o.ghost, shadeK: .62, tilt: made ? 0 : .13,
    pose: o.pose || (zombie ? "reach" : "rest"), gait: shamble ? "shamble" : mummy ? "drag" : "walk",
    kb: ghoul ? .36 : zombie ? .23 : .09, strideK: made ? .73 : 1 });
  if (!robed) p.legs = [];
  const art = dead(t, o);
  art.body(torso);
  for (const s of o.twoHeads ? sides : [0]) {
    const h = grp(torso, s * .091, made ? .394 : .356, made ? .066 : shamble ? .095 : .042);
    if (s) h.scale.setScalar(.86);
    h.rotation.z = h.userData.rz0 = s * -.15 + (zombie ? -.24 : mummy ? .09 : 0);
    p.heads.push(h);
    art.head(h);
  }
  p.head = p.heads[0];
  for (const s of sides) {
    if (p.legs) {
      const length = (hip - .044) / (2 * Math.cos(p.kb));
      const leg = grp(root, s * .068 * bulk, hip, 0);
      const knee = leg.userData.knee = grp(leg, 0, -length, 0);
      const foot = knee.userData.foot = grp(knee, 0, -length, 0);
      leg.rotation.x = foot.rotation.x = -p.kb;
      knee.rotation.x = 2 * p.kb;
      p.legs.push(leg);
      art.leg(leg, knee, foot, length, s);
    }
    const len = made ? .19 : ghoul || name === "Famine" ? .203 : .157;
    const a = grp(torso, s * (made ? .19 : .137) * bulk, made ? .29 : .237, 0);
    const elbow = a.userData.fore = grp(a, 0, -len, 0);
    const hand = elbow.userData.hand = grp(elbow, 0, -len, 0);
    a.rotation.z = s * (robed ? .42 : made ? .13 : .19);
    a.rotation.x = a.userData.rx = shamble || mummy ? (s < 0 ? -1.32 : -.53) :
      robed ? (s < 0 ? -.65 : -.14) : c === "V" && s > 0 ? -.52 : -.08;
    elbow.rotation.x = elbow.userData.rx = made ? -.16 : robed ? -.52 : -.32;
    hand.rotation.x = hand.userData.rx = shamble || mummy ? .49 : .12;
    p.arms.push(a);
    art.arm(a, elbow, hand, len, s);
  }
  grainUVs(root);
}

function dead(t, o) {
  const { name, profile, bend, box, surf, part, grp, dark, rnd } = t;
  const { c } = o.remains, race = name.split(" ")[0];
  const mummy = c === "M", vamp = c === "V", lich = c === "L", death = name === "Death", demi = name === "demilich";
  const hunger = name === "Famine", plague = name === "Pestilence", ghoul = name === "ghoul";
  const boneOnly = name === "skeleton", wight = name === "barrow wight", empty = (c === "W" && !wight) || o.ghost;
  const crown = o.hat === "crown" || name === "Nazgul", regent = name === "arch-lich" || name === "Vlad the Impaler";
  const robed = o.robe || o.float, hollow = boneOnly || robed;
  const bulk = o.twoHeads ? 1.4 : o.bulk || 1;
  const bone = surf("hide", death ? "#e6e3d5" : "#b5aa92", .94, 0, .24);
  const skin = hollow ? bone : mummy ? dark : surf("hide", vamp ? "#30292e" : ghoul ? "#5c6767" : "#666955", ghoul ? .46 : vamp ? .58 : .92);   // (a vampire's: dark, bloodless, a little waxy)
  const linen = mummy && surf("linen", "#a89879"), stain = mummy && surf("linen", "#817456");
  const ghost = o.ghost && t.clear(name === "shade" ? "#484656" : "#b0bfbd", name === "shade" ? .59 : .36, { flatShading: true });
  const cloth = ghost || surf("linen", plague ? "#454734" : hunger ? "#483d33" : wight ? "#414546" :
    death ? "#161720" : demi ? "#412831" : lich ? "#34313e" : vamp ? "#221d28" : "#24252f");
  const trim = ghost || surf("metal", wight ? "#648079" : "#9e8050", .58, .42);
  const lining = vamp ? surf("linen", "#682934") : ghost || surf("linen", "#494955");
  const handMat = ghost || (mummy ? linen : skin);

  // Uneven, overlapping turns. The loose end hangs from the wrist in idleBody.
  function wrap(g, y, x, z, height, angle, m = linen) {
    const band = profile(g, m, [[-height / 2, x, z, 0, .009], [height / 2, x * .96, z, 0, .009]], 8, .019);
    band.position.y = y;
    band.rotation.z = angle;
  }
  function ribs(g, w, depth) {
    bend(g, bone, [[0, -.03, -.035, .024], [0, .18, -.06, .02], [0, .29, 0, .028]]);
    for (const s of sides) {
      bend(g, bone, [[0, .24, .052, .016], [s * w, .256, 0, .024], [s * w * 1.18, .23, -.005, .018]]);
      for (let i = 0; i < 5; i++) {
        const y = .234 - i * .033, x = s * w * (1 - .034 * i * i);
        bend(g, bone, [[0, y, -.05, .014], [x * .8, y, -.054, .012], [x, y - .008, .013, .012],
          [x * .7, y - .019, depth, .011], [s * (.008 + i * .005), y - .025, depth + .015, .006]]);
      }
    }
    bend(g, bone, [[0, .24, depth, .013], [0, .138, depth + .012, .009]]);
  }
  function head(h) {
    const hood = empty || vamp || (!crown && robed && !hunger && !wight && !demi);   // (every vampire goes hooded)
    if (name === "shade") {
      for (const s of sides) bend(h, ghost, [[s * .058, .044, -.016, .054], [s * .135, .128, -.057, .022], [s * .172, .197, -.132, .002]]);
    }
    if (hood) {
      // Overhanging cowl with a deep recess and two trailing cheeks.
      profile(h, cloth, [[-.112, .142, .119, -.032, .054], [.058, .125, .138, -.012], [.126, .079, .092, -.023], [death ? .243 : .16, .014, .021, -.085]], 9);
      profile(h, ghost || dark, [[-.113, .027, .047, .061], [-.028, .094, .061, .072], [.06, .091, .065, .071], [.096, .025, .04, .068]]);
      for (const s of sides) bend(h, cloth, [[0, .099, .107, .019], [s * .088, .063, .11, .025],
        [s * .106, -.035, .089, .023], [s * .137, -.166, .071, .005]]);
    }
    const face = grp(h, 0, demi ? .056 : 0, hood ? .065 : 0);
    if (demi) {
      // A skull hanging clear of its robes, with the broken halo behind it.
      part(t.To(.154, .009, 4, 14, 5.11), trim, 0, .056, -.057, h).rotation.z = -.98;
    }
    if (hood) face.scale.setScalar(death ? .96 : vamp ? .92 : .79);
    if (vamp) {
      /* Sunk in the hood: a long, starved face, narrower than the skull it hangs from. The brow and the
         cheekbones take what light gets in; under them the cheeks fall in, the sockets go deep, and the
         only white is two thin fangs. No mouth, no lips, no teeth but those */
      face.position.z = .066;   // (in front of the hood's dark, set back under its brow)
      profile(face, skin, [[-.118, .013, .015, .046], [-.094, .029, .032, .043], [-.056, .033, .038, .04],
        [-.016, .05, .05, .034], [.02, .056, .053, .027], [.058, .05, .05, .014], [.09, .028, .032, 0]], 9, .01);
      for (const s of sides) {
        const cheek = part(t.Do(1), dark, s * .035, -.054, .066, face);   // fallen in under the cheekbone
        cheek.scale.set(.01, .022, .01); cheek.rotation.z = s * -.2;
        const socket = part(t.Do(1), dark, s * .024, .014, .07, face);
        socket.scale.set(.018, .014, .015); socket.rotation.z = s * .3;
        bend(face, bone, [[s * .011, -.076, .07, .0045], [s * .01, -.098, .073, 0]], 4);   // a fang
      }
    } else if (!empty) {
      // Keep the outline of the jaw continuous below the sockets.
      profile(face, skin, [[-.099, .027, .035, .031], [-.052, .052, .053, .031],
        [-.013, .086, .084, .007], [.055, .092, .096], [.091, .064, .073], [.103, .025, .037]]);
      if (!mummy) {
        for (const s of sides) {
          const socket = part(t.Do(1), dark, .04 * s, .009, .079, face);
          socket.scale.set(.036, .034, .023);
          socket.rotation.z = s * .27;
          bend(face, skin, [[.009 * s, .027, .096, .011], [.073 * s, .047, .068, .019], [.084 * s, .033, .016, .009]]);
          if (ghoul || race === "elf" || race === "orc" || race === "kobold")
            bend(face, skin, [[s * .066, .006, 0, .026], [s * .143, .069, -.034, .001]]);
          if (race === "orc") bend(face, bone, [[s * .044, -.079, .085, .012], [s * .055, -.025, .117, .001]]);
          if (ghoul) bend(face, bone, [[s * .032, -.034, .074, .012], [s * .033, -.088, .093, 0]]);
        }
        if (plague || race === "kobold") bend(face, skin, [[0, .024, .073, plague ? .049 : .018],
          [0, -.024, plague ? .18 : .117, plague ? .031 : .016], [0, -.068, plague ? .224 : .102, .002]]);
        else if (hollow) part(t.Co(.018, .04, 4), dark, 0, -.023, .091, face);
      } else {
        profile(face, linen, [[.04, .095, .106], [.082, .093, .098], [.111, .053, .054]], 9, .023);
        wrap(face, .061, .106, .111, .061, -.145);
        if (race === "elf" || race === "orc" || race === "kobold")
          for (const s of sides) bend(face, linen, [[s * .072, 0, 0, .026], [s * .14, .048, -.025, .002]]);
        if (race === "orc") for (const s of sides) bend(face, bone, [[s * .051, -.064, .094, .013], [s * .065, -.011, .127, .001]]);
        wrap(face, -.047, .098, .114, .059, .2);
        wrap(face, -.087, .078, .105, .04, -.19, stain);
      }
    }
    if (vamp) t.eyesOn(face, t.ec, .025, .013, .079, .0105, o.eyeGlow || 2.8);   // at the back of the sockets, burning: they carry its colour (red, a lord's blue)
    else t.eyesOn(face, t.ec, .04, .009, empty ? .125 : .101, empty ? .011 : .009, o.eyeGlow || 2);
    if ((crown || regent || wight) && !vamp) {   // (no crown over a vampire's hood: Vlad is told by his mantle)
      wrap(h, .073, .112, .116, .036, 0, trim);
      const tall = regent || name === "Nazgul";
      for (let i = 0; i < 7; i++) {
        const a = i * Math.PI * 2 / 7, x = Math.sin(a), z = Math.cos(a);
        bend(h, trim, [[x * .096, .067, z * .1, .022], [x * .134, (tall ? .21 : .126) - .028 * (i % 2), z * .122, .001]]);
      }
    }
    if (race === "gnome") profile(h, mummy ? linen : cloth, [[.056, .118, .12], [.159, .065, .067, -.032], [.204, .003, .006, -.135]]);
    if (race === "dwarf" || o.beard) bend(h, mummy ? linen : cloth, [[0, -.065, .038, .069], [.009, -.16, .077, .049], [-.025, -.222, .076, .001]]);
    if (hunger) for (const s of sides) bend(h, bone, [[s * .069, .032, 0, .025], [s * .14, .11, -.011, .02], [s * .12, .236, -.069, .002]]);
  }

  function body(g) {
    if (robed || vamp) {
      const hem = grp(g, 0, 0, vamp ? -.138 : 0);
      if (o.float) t.parts.hem = hem;
      if (name === "ghost") {
        hem.scale.set(.63, .83, 1.15);
        hem.rotation.x = .45;
      }
      const bottom = o.float ? -.196 : -.303;
      profile(hem, cloth, [[bottom, .198, vamp ? .071 : .145, -.08, .092],
        [-.066, .119, .093, -.029], [.132, .098, .086], [.248, .158, .108]], 12);
      for (let i = 0; i < 9; i++) {
        const a = (i + .5) * Math.PI * 2 / 9, x = Math.sin(a), z = Math.cos(a);
        bend(hem, i % 3 ? cloth : lining, [[x * .078, .079, z * .067, .032], [x * .145, -.138, z * .103 - .043, .038],
          [x * .209, bottom - rnd() * .054, z * .128 - .104, .001]]);
      }
      if (death || (regent && vamp)) {
        for (const s of sides) {
          const mantle = grp(g, s * .135, .241, vamp ? -.153 : -.044);
          mantle.rotation.z = s * .24;
          profile(mantle, vamp ? lining : cloth, [[-.42, .146, .104, -.034, .23], [0, .112, .135], [.064, .055, .078]], 8);
        }
      }
      if (hunger) ribs(g, .155, .108);
      else {
        profile(g, cloth, [[.145, .173, .126, -.019, .097], [.243, .211, .135, -.021], [.313, .084, .076, -.019]], 10);
        for (const s of sides) {
          if (!vamp) bend(g, cloth, [[0, .17, .107, .018], [s * .147, .26, -.019, .049], [s * .245, .277, -.097, .003]]);   // (a vampire has no collar: the hood is the shape)
          if (plague) for (let i = 0; i < 6; i++)
            part(t.Do(.022 + rnd() * .027), trim, s * (.105 + rnd() * .1), .257 + rnd() * .046, rnd() * .087, g);
        }
        if (wight) for (let i = 0; i < 4; i++) wrap(g, .124 - i * .055, .155 - i * .008, .114, .051, -.045, trim);
        if (crown || wight || lich) {   // (not on a vampire: a gold V under that face read as a grin)
          for (const s of sides) bend(g, trim, [[s * .137, .273, .014, .009], [s * .08, .217, .104, .007], [0, .18, .13, .007]]);
          box(g, trim, 0, .177, .133, .036, .036, .014).rotation.z = .785;
        }
      }
    }
    if (!robed || hunger) bend(g, skin, [[0, .21, 0, .048], [0, .324, o.dead || ghoul ? .094 : .041, .044]]);
    if (boneOnly) {
      ribs(g, .122, .069);
      profile(g, bone, [[-.032, .056, .042], [.017, .107, .062], [.052, .092, .052]], 7);
    } else if (!robed) {
      const m = mummy ? linen : vamp ? cloth : skin;
      const chest = grp(g);
      chest.scale.x = bulk;
      profile(chest, m, [[-.045, .099, .067], [.068, .072, .058], [.191, .127, .094], [.243, .136, .081], [.279, .064, .041]]);
      if (mummy) {
        for (let j = 0; j < 6; j++) {
          const r = [.109, .103, .105, .122, .143, .147][j];
          wrap(chest, -.009 + .047 * j, r, r * .75, .062, j % 2 ? .17 : -.12, j === 1 || j === 4 ? stain : linen);
        }
      } else {
        profile(chest, cloth, [[-.115, .138, .1, -.012, .097], [.024, .111, .081], [.066, .09, .071]]);
        if (!vamp) {
          // A rag still attached to one shoulder, the other side pulled open.
          bend(chest, cloth, [[.093, .242, -.057, .054], [.102, .215, .05, .053], [.008, .089, .064, .036], [-.06, .035, .029, .017]]);
          box(chest, dark, -.047, .158, .077, .092, .104, .018).rotation.z = .22;
          for (let j = 0; j < 3; j++) bend(chest, bone, [[-.096, .2 - j * .028, .047, .012], [-.071, .19 - j * .028, .093, .01], [-.016, .182 - j * .028, .096, .005]]);
        }
      }
    }
  }

  function limb(g, len, radius, m, bare) {
    if (bare) {
      bend(g, bone, [[0, .013, 0, .024], [0, -len * .52, -.007, .014], [0, -len, 0, .023]]);
      return;
    }
    profile(g, m, [[-len - .013, radius * .68, radius * .7], [-len * .4, radius, radius], [.012, radius * .9, radius]]);
    if (mummy) for (let i = 0; i < 3; i++)
      wrap(g, -len * (i + .5) / 3, radius * 1.09, radius * 1.09, len * .34, i % 2 ? -.24 : .13, i === 1 ? stain : linen);
  }
  function leg(g, knee, foot, len, s) {
    const m = vamp ? cloth : handMat;
    limb(g, len, .054 * bulk, m, boneOnly);
    limb(knee, len, .043 * bulk, m, boneOnly || (o.dead && s === -1));
    bend(foot, m, [[0, .008, -.014, .031], [0, -.015, .026, .032], [0, -.021, .09, .018]]);
  }
  function arm(g, elbow, hand, len, s) {
    const sleeve = (robed && !hunger) || vamp;
    limb(g, len, sleeve ? .062 : .041 * bulk, sleeve ? cloth : handMat, boneOnly || hunger);
    if (sleeve && !vamp) {
      profile(elbow, cloth, [[-len, .077, .081, 0, .085], [-.062, .052, .056], [.016, .056, .056]]);
      if (lich) wrap(elbow, -len * .77, .076, .078, .02, 0, trim);
    } else limb(elbow, len, .037 * bulk, vamp ? cloth : handMat, boneOnly || hunger || (o.dead && s === 1));
    if (mummy && s === -1) {
      const strip = grp(elbow, 0, -len * .7, .035);
      t.parts.strips = [{ arm: g, g: strip }];
      box(strip, linen, 0, -.081, 0, .037, .174, .008).rotation.z = .13;
    }
    bend(hand, handMat, [[0, .021, 0, .022], [0, -.041, 0, .032]]);
    for (let j = -1; j <= 1; j++) {
      const y = (ghoul || hunger || empty ? -.147 : -.106) + Math.abs(j) * .019;
      bend(hand, handMat, [[j * .018, -.032, 0, .011], [j * .031, y * .78, .017, .008], [j * .035 - s * .015, y, .048, .001]]);
    }
    bend(hand, handMat, [[-s * .015, -.013, .01, .012], [-s * .046, -.042, .032, .004]]);
  }
  return { head, body, arm, leg };
}
