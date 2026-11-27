// Shopkeepers: rotund Bavarians. A barrel of a belly in a linen shirt, sleeves rolled, leather shorts held
// up by braces with an embroidered bar across the chest, wool knee socks, heavy shoes; a felt hat with a
// cord and a feather, a walrus moustache, a red nose and red cheeks. Each one is a little different (the
// monster id picks the shirt, the leather, the hat, the moustache, the feather or the brush).
// A shopkeeper who is a woman (the map glyph says so, from the first sight: NetHack draws female monsters
// with their own glyphs) wears a dirndl: a white blouse with puffed sleeves, a laced bodice, a full skirt,
// a bright apron tied with a bow at the side, white stockings; her hair in a braid wound round her head.
//
// And they behave like it: hands folded on the belly, rocking on the heels; now and then a pat of the
// belly; when you come close, the hands rub together. A welcome, or a goodbye, gets a little bow and a
// touch of the hat brim; a sale, a rub of the hands; when one gets angry, the face goes red and the fists
// come up and shake. world3d reads the messages and sets e.shk (greetT, rubT, angry).
//
// dwellers.js builds the body with dressBody/dressHead when o.shop; bodies.js idleBody calls shopIdle.

const PI = Math.PI;
import * as THREE from "./three.js";
import { lump, loft, knob } from "./forms.js";

const pick = (a, s, k) => a[(s * (k || 1) + (k || 0)) % a.length];
const SHIRT = ["#d9d3c3", "#c3cfd6", "#d8ccb2", "#cfd2c4", "#bcc6d2"];
const LEATHER = ["#5c3f26", "#4b3322", "#6a4b2c", "#3f2f22", "#57402e"];
const HAT = ["#3e4a34", "#4a4436", "#34403b", "#544332", "#3b3b36"];
const CORD = ["#7a2a22", "#2f4a2c", "#6a5a2e", "#7a2a22", "#283a52"];
const TASH = ["#6b5a47", "#8f6a3c", "#a29c8f", "#4a392b", "#b07a42", "#c9c3b6"];
const FEATHER = ["#d6c8a0", "#3b4f7a", "#c9a46a", "#26231f"];
const SOCK = ["#d6cfba", "#cdc4ab", "#9aa08a", "#d6cfba"];
const BODICE = ["#2f4a34", "#6a2428", "#26344e", "#2a2622", "#5a3048", "#4a3a22"];
const SKIRT = ["#3a2a2a", "#2a3248", "#4a2c2c", "#2c3a2e", "#3a3036"];
const APRON = ["#c9b8d6", "#d8c7a0", "#a8c4c0", "#e0b8b0", "#b8c8a0", "#9fb4d8"];
const HAIR = ["#6b4a2c", "#a07040", "#c9a860", "#4a3326", "#a29c8f", "#8a3a22"];

/* the colours for this one, from its seed (the monster id) */
export function shopLook(seed, fem) {
  const s = Math.abs(seed | 0);
  if (fem) return {
    fem: true, shirt: "#ddd8cc", bodice: pick(BODICE, s, 3), skirt: pick(SKIRT, s, 5), apron: pick(APRON, s, 7), hair: pick(HAIR, s, 11),
    bowRight: s % 2 === 1, flower: s % 3 !== 1,
  };
  return {
    shirt: pick(SHIRT, s), leather: pick(LEATHER, s, 3), hat: pick(HAT, s, 7), cord: pick(CORD, s, 5),
    tash: pick(TASH, s, 11), feather: pick(FEATHER, s, 13), sock: pick(SOCK, s, 17), brush: s % 3 === 2,
  };
}

/* the clothes on the body. c: { k, o, rnd, torso, rel, w, fwd, rings, mesh, L } from dweller */
export function dressBody(c) {
  const { k, torso, rel, w, rings, mesh, L, rnd } = c, look = c.look;
  const leather = k.mat(k.tone(look.leather, .04).multiplyScalar(.75), { roughness: .7 });
  const strap = k.mat(k.tone(look.leather, .04).multiplyScalar(.55), { roughness: .6 });
  const stitch = k.mat(k.tone("#d9cfae", .05).multiplyScalar(.85), { roughness: .8 });
  // where the shirt's surface is at a height: the torso's rings, interpolated
  const at = (y) => {
    let i = 0; while (i < rings.length - 2 && rings[i + 1].y < y) i++;
    const a = rings[i], b = rings[i + 1], f = Math.max(0, Math.min(1, (y - a.y) / ((b.y - a.y) || 1)));
    const L2 = (p) => (a[p] || 0) + ((b[p] || 0) - (a[p] || 0)) * f;
    return { y, z: L2("z"), rx: L2("rx"), rz: L2("rz") };
  };
  const onFront = (x, y, out, back) => { const r = at(y), q = Math.sqrt(Math.max(0, 1 - (x / (r.rx * 1.04)) ** 2)); return [x, y, r.z + (back ? -1 : 1) * (r.rz * 1.04 * q + out)]; };
  if (look.fem) return dirndl(c, at, onFront);

  // the shorts: leather from the seat up to the waist, under the belly
  const ys = [-.022, rel(.1), rel(.2), rel(.27)];
  mesh(loft(ys.map((y, q) => { const r = at(Math.max(rings[0].y, y)); const g = q === 0 ? 1.0 : 1.08; return { y, z: r.z, rx: r.rx * g, rz: r.rz * g }; }), 8, rnd, .03), leather, torso);
  // the flap in front, and its two horn buttons
  const fy = rel(.13);
  mesh(loft([{ y: rel(.02), ...pickZ(onFront(0, rel(.02), .006)), rx: w * .3, rz: .006 }, { y: rel(.24), ...pickZ(onFront(0, rel(.24), .01)), rx: w * .38, rz: .006 }], 4, rnd, .02), strap, torso);
  for (const sd of [-1, 1]) { const p = onFront(sd * w * .28, fy + rel(.08), .014); const b = mesh(knob(.009, rnd, 5), stitch, torso); b.position.set(...p); }

  // the braces: up over the belly and the shoulders, and down the back
  const top = rel(1);
  for (const sd of [-1, 1]) {
    const pts = [];
    for (const f of [.24, .4, .56, .72, .88]) { const x = sd * w * (.34 + .16 * (f - .24)); pts.push([...onFront(x, rel(f), .008), .011]); }
    pts.push([sd * w * .48, top + .012, (at(top).z || 0) + .005, .011]);
    for (const f of [.85, .55, .27]) { const x = sd * w * (.18 + .25 * (f - .27)); pts.push([...onFront(x, rel(f), .008, true), .011]); }
    pts[pts.length - 1][3] = .009;
    L(torso, pts, strap, 4);
  }
  // the bar across the chest between them, embroidered: a pale band with a sprig in the middle
  const by = rel(.7), bar = [];
  for (let q = -3; q <= 3; q++) bar.push([...onFront(q / 3 * w * .44, by, .012), .017]);
  bar[0][3] = bar[6][3] = .012;
  L(torso, bar, strap, 5);
  const em = mesh(knob(.017, rnd, 6), stitch, torso); em.position.set(...onFront(0, by, .024)); em.scale.set(1.2, 1, .5);
  for (const sd of [-1, 1]) { const f = mesh(knob(.008, rnd, 4), stitch, torso); f.position.set(...onFront(sd * w * .24, by, .025)); }
}
const pickZ = (p) => ({ x: p[0], z: p[2] });

/* the dirndl: the bodice laced over the blouse, the skirt full to mid-calf, the apron over it */
function dirndl(c, at, onFront) {
  const { k, torso, rel, w, d, mesh, L, rnd, look } = c, y0 = c.y0;
  const bod = k.mat(k.tone(look.bodice, .04).multiplyScalar(.8), { roughness: .55 });
  const skirt = k.mat(k.tone(look.skirt, .04).multiplyScalar(.75), { roughness: .9 });
  const apron = k.mat(k.tone(look.apron, .04).multiplyScalar(.85), { roughness: .5, side: THREE.DoubleSide });
  const lace = k.mat(k.tone("#d8d2c0", .04), { roughness: .5, metalness: .3 });
  const ring = (y, g, dz) => { const r = at(y); return { y, z: r.z + (dz || 0), rx: r.rx * g, rz: r.rz * g }; };
  // the bodice: from the waist to under the arms; the blouse shows above, a low square neck
  mesh(loft([ring(rel(.22), 1.07), ring(rel(.45), 1.06), ring(rel(.68), 1.06), ring(rel(.8), 1.05)], 8, rnd, .02), bod, torso);
  // its lacing, crossed up the front, and the silver hooks it runs through
  const lp = [];
  for (let q = 0; q <= 6; q++) { const f = .3 + q * .075, sd = q % 2 ? 1 : -1; lp.push([...onFront(sd * w * .13, rel(f), .02), .006]); }
  L(torso, lp, lace, 3);
  // the skirt: gathered at the waist, full over the belly, to mid-calf
  const bot = y0 + c.legH * .42, wr = at(rel(.4));
  mesh(loft([{ y: bot, z: wr.z * .6, rx: w * 1.68, rz: d * 1.95, jy: .01 }, { y: (bot + rel(.06)) / 2, z: wr.z * .7, rx: w * 1.58, rz: d * 1.85 }, { y: rel(.08), z: wr.z * .8, rx: w * 1.45, rz: d * 1.72 }, ring(rel(.24), 1.1)], 10, rnd, .03), skirt, torso);
  // the apron over it, front only, a little shorter, and its band
  const ap = [];   // two-sided cloth just over the skirt: no shadows to or from it, or it shades itself in speckles
  ap.push(mesh(loft([{ y: bot + .025, z: wr.z * .6 + .012, rx: w * 1.72, rz: d * 2.1 }, { y: (bot + rel(.06)) / 2 + .01, z: wr.z * .7 + .012, rx: w * 1.62, rz: d * 2.0 }, { y: rel(.08), z: wr.z * .8 + .01, rx: w * 1.5, rz: d * 1.86 }, ring(rel(.23), 1.15)], 8, rnd, .01, [-PI * .3, PI * .3]), apron, torso));
  ap.push(mesh(loft([ring(rel(.2), 1.13), ring(rel(.26), 1.12)], 9, rnd, .02), apron, torso));
  // the bow, tied at the side
  const sd = look.bowRight ? 1 : -1, br = at(rel(.23)), bx = sd * br.rx * 1.02, bz = br.z + br.rz * .55;
  for (const a of [-1, 1]) ap.push(L(torso, [[bx, rel(.23), bz, .012], [bx + a * .028, rel(.23) + .016, bz + .012, .02], [bx + a * .04, rel(.23), bz + .01, 0]], apron, 4));
  for (const a of [-1, 1]) ap.push(L(torso, [[bx, rel(.22), bz, .01], [bx + a * .012, rel(.1), bz + .012, .009], [bx + a * .02, rel(-.02), bz + .01, 0]], apron, 3));
  for (const m of ap) m.castShadow = m.receiveShadow = false;
}

/* the face and the hat. c: dweller's context; hd the head group, r its radius, face the face material */
export function dressHead(c, hd, r, face) {
  const { k, L, mesh, rnd } = c, look = c.look;
  const ruddy = k.mat(face.color.clone().lerp(new THREE.Color("#a8463a"), .5), { roughness: .6 });
  if (look.fem) return braids(c, hd, r, face, ruddy);
  const hair = k.mat(k.tone(look.tash, .04).multiplyScalar(.85), { roughness: .9 });
  c.parts.faceMats = [face, ruddy];
  // a red nose, red cheeks, a double chin
  const nose = mesh(knob(r * .2, rnd, 6), ruddy, hd); nose.position.set(0, -r * .2, r * 1.0); nose.scale.set(1, .95, .9);
  for (const sd of [-1, 1]) { const ch = mesh(knob(r * .22, rnd, 6), ruddy, hd); ch.position.set(sd * r * .5, -r * .34, r * .74); ch.scale.set(1, .7, .55); }
  const chin = mesh(knob(r * .5, rnd, 7), face, hd); chin.position.set(0, -r * .72, r * .38); chin.scale.set(1.25, .62, .95);
  // the moustache: a walrus's, drooping over the mouth and turned up at the ends
  for (const sd of [-1, 1]) L(hd, [[sd * r * .02, -r * .34, r * 1.04, r * .1], [sd * r * .3, -r * .42, r * .98, r * .13], [sd * r * .58, -r * .4, r * .8, r * .09], [sd * r * .74, -r * .2, r * .66, 0]], hair, 5);
  // what hair shows under the hat: a fringe round the back, sideburns
  L(hd, [[0, r * .15, -r * .62, r * .78], [0, -r * .3, -r * .72, r * .62], [0, -r * .62, -r * .5, 0]], hair, 6);
  for (const sd of [-1, 1]) L(hd, [[sd * r * .86, r * .2, -r * .05, r * .14], [sd * r * .9, -r * .2, r * .1, r * .12], [sd * r * .78, -r * .5, r * .25, 0]], hair, 4);

  // the hat: green felt, a narrow brim, the crown pinched along the top, a cord, and a feather (or a brush)
  const felt = k.mat(k.tone(look.hat, .03), { roughness: .95 }), cord = k.mat(k.tone(look.cord, .04), { roughness: .7 });
  const hat = c.parts.hat = k.grp(hd, 0, r * .6, -r * .05); hat.rotation.set(-.1, 0, .14);
  mesh(loft([{ y: -r * .02, rx: r * 1.32, rz: r * 1.24 }, { y: r * .05, rx: r * 1.28, rz: r * 1.2 }, { y: r * .1, rx: r * .9, rz: r * .86 }], 9, rnd, .04), felt, hat);
  mesh(loft([{ y: r * .05, rx: r * .86, rz: r * .82 }, { y: r * .55, rx: r * .8, rz: r * .72 }, { y: r * .86, rx: r * .58, rz: r * .36 }, { y: r * .97, rx: r * .3, rz: r * .12 }, { y: r * .99, rx: 0, rz: 0 }], 8, rnd, .04), felt, hat);
  mesh(loft([{ y: r * .08, rx: r * .9, rz: r * .86 }, { y: r * .2, rx: r * .87, rz: r * .82 }], 8, rnd, .02), cord, hat);
  if (look.brush) {   // a chamois brush at the back, pale at the tips
    const tip = k.mat(k.tone("#cfc6b0", .04), { roughness: 1 }), base = k.mat(k.tone("#3a3128", .04), { roughness: 1 });
    for (let q = 0; q < 5; q++) { const a = (q - 2) * .35; L(hat, [[r * .25, r * .15, -r * .8, r * .07], [r * .25 + Math.sin(a) * r * .3, r * .6, -r * .95 - Math.cos(a) * r * .1, r * .1], [r * .25 + Math.sin(a) * r * .55, r * 1.05, -r * 1.05, 0]], q % 2 ? tip : base, 4); }
  } else {
    const fm = k.mat(k.tone(look.feather, .04), { roughness: .6 });
    L(hat, [[r * .8, r * .14, -r * .12, r * .05], [r * .95, r * .55, -r * .48, r * .065], [r * 1.0, r * 1.0, -r * .9, r * .04], [r * .96, r * 1.32, -r * 1.25, 0]], fm, 4);
  }
}

/* her face and hair: red cheeks, a small nose, the hair drawn back and a braid wound round like a crown */
function braids(c, hd, r, face, ruddy) {
  const { k, L, mesh, rnd, look } = c;
  c.parts.faceMats = [face, ruddy];
  const hair = k.mat(k.tone(look.hair, .04).multiplyScalar(.85), { roughness: .8 }), braid = k.mat(k.tone(look.hair, .04).multiplyScalar(.7), { roughness: .8 });
  const nose = mesh(knob(r * .13, rnd, 5), face, hd); nose.position.set(0, -r * .14, r * .98);
  for (const sd of [-1, 1]) { const ch = mesh(knob(r * .2, rnd, 6), ruddy, hd); ch.position.set(sd * r * .5, -r * .3, r * .76); ch.scale.set(1, .7, .55); }
  const chin = mesh(knob(r * .42, rnd, 7), face, hd); chin.position.set(0, -r * .7, r * .36); chin.scale.set(1.2, .58, .9);
  const mouth = mesh(knob(r * .1, rnd, 5), ruddy, hd); mouth.position.set(0, -r * .44, r * .93); mouth.scale.set(1.6, .5, .5);
  // the hair, parted and drawn back over the top
  mesh(loft([{ y: r * .22, z: -r * .1, rx: r * 1.06, rz: r * 1.04 }, { y: r * .62, z: -r * .06, rx: r * .94, rz: r * .92 }, { y: r * .95, z: -r * .05, rx: r * .5, rz: r * .5 }, { y: r * 1.06, z: -r * .05, rx: 0, rz: 0 }], 8, rnd, .04), hair, hd);
  L(hd, [[0, r * .3, -r * .5, r * .9], [0, -r * .2, -r * .72, r * .7], [0, -r * .55, -r * .55, 0]], hair, 6);
  // the braid round the crown
  const bt = new THREE.Mesh(new THREE.TorusGeometry(r * .84, r * .2, 5, 11), braid); bt.position.set(0, r * .58, -r * .1); bt.rotation.x = PI / 2 - .3; bt.castShadow = true; hd.add(bt);
  if (look.flower) {   // an edelweiss tucked in it
    const fl = k.mat(k.tone("#efece2", .02), { roughness: .6 });
    const f = mesh(knob(r * .13, rnd, 5), fl, hd); f.position.set(r * .72, r * .7, r * .3); f.scale.set(1, .5, 1);
  }
}

/* a bell: 0 → 1 → 0 over u in [0, 1] */
const bell = (u) => u <= 0 || u >= 1 ? 0 : Math.sin(PI * u) ** 2;
let RED = null;

/* after idleBody's humanoid pass: the shopkeeper's own manner */
export function shopIdle(e, tt, t) {
  const p = e.parts, I = e.inner, s = e.shk ||= {}, A = p.arms, mv = !!e.anim;
  const dt = Math.min(.05, Math.max(0, t - (s.lt ?? t))); s.lt = t;
  const ease = (key, v, r) => (s[key] = (s[key] || 0) + (v - (s[key] || 0)) * Math.min(1, dt * r));
  const near = e.alert || 0;
  const ang = ease("ang", s.angry ? 1 : 0, 2.5);
  // hands on the belly; walking, they stay there and only bob
  if (A && !e.pose) for (const a of A) {
    a.userData.rz0 ??= a.rotation.z; a.rotation.z = a.userData.rz0;
    a.rotation.x = a.userData.rx + (mv ? Math.sin(tt * 15) * .05 : 0);
    const fo = a.userData.fore; if (fo) { fo.rotation.x = fo.userData.rx; if (fo.userData.hand) fo.userData.hand.rotation.z = 0; }
  }

  // rocking on the heels, content
  I.rotation.x = mv ? 0 : Math.sin(tt * 1.15 + e.phase) * .03 * (1 - ang);

  // you come close: the hands rub together (and again now and then, while you're browsing)
  if (near > .6 && !s.wasNear) s.rubT = t;
  s.wasNear = near > .6;
  if (near > .6 && t - (s.rubT ?? -99) > 7 + (e.phase % 3)) s.rubT = t;
  const ru = (t - (s.rubT ?? -99)) / 1.6, rub = A && !e.pose ? bell(Math.min(1, ru * 1.15)) : 0;
  // a pat of the belly, every so often, when there's nothing else on
  if (!s.patAt) s.patAt = t + 3 + Math.random() * 5;
  if (t > s.patAt + 1) s.patAt = t + 5 + Math.random() * 6;
  const pu = t - s.patAt, pat = pu > 0 && pu < 1 && rub < .05 && ang < .1 ? Math.max(0, Math.sin(pu * PI * 4)) * bell(pu) : 0;
  // a welcome or a goodbye: a bow from the belly, a hand to the hat brim
  const gu = (t - (s.greetT ?? -99)) / 1.5, bow = bell(gu);

  if (A && !e.pose) {
    const [R, Lf] = A;
    if (rub > .002) for (const [a, sd] of [[R, -1], [Lf, 1]]) {
      const fo = a.userData.fore, hd = fo && fo.userData.hand;
      a.rotation.z += (sd * .05 - a.rotation.z) * rub;
      a.rotation.x += -.25 * rub;
      if (fo) fo.rotation.x += (-.35 + Math.sin(t * 13 + (sd > 0 ? PI : 0)) * .16) * rub;
      if (hd) hd.rotation.z = Math.sin(t * 13) * .3 * rub;
    }
    if (pat > .002) { const fo = R.userData.fore; if (fo) fo.rotation.x -= .5 * pat; R.rotation.x -= .15 * pat; }
    if (bow > .002 && p.fem) for (const [a, sd] of [[R, -1], [Lf, 1]]) { a.rotation.z += (sd * .7 - a.rotation.z) * bow; a.rotation.x += (-.2 - a.rotation.x) * bow; const fo = a.userData.fore; if (fo) fo.rotation.x += (-.3 - fo.rotation.x) * bow; }   // a curtsy: the hands spread the skirt
    else if (bow > .002) { R.rotation.x += (-2.5 - R.rotation.x) * bow; R.rotation.z += (-.25 - R.rotation.z) * bow; const fo = R.userData.fore; if (fo) fo.rotation.x += (-1.1 - fo.rotation.x) * bow; }
    if (ang > .002) for (const [a, q] of [[R, 0], [Lf, 1]]) {   // fists up, shaking
      const fo = a.userData.fore, sh = Math.sin(t * 19 + q * 2.1) * .14;
      a.rotation.x += (-1.5 + sh - a.rotation.x) * ang;
      if (fo) fo.rotation.x += (-1.0 - fo.rotation.x) * ang;
    }
  }
  if (p.torso) {
    p.torso.rotation.x += (p.fem ? .18 : .38) * bow + .08 * ang;
    if (p.fem) I.position.y -= .035 * bow;   // the knees dip
    p.torso.scale.x = p.torso.scale.z = 1 + .05 * ang + .015 * pat;   // puffed up with it
  }
  if (p.head) { p.head.rotation.x += .25 * bow + .05 * Math.sin(t * 23) * ang; }
  if (p.hat) { const u = p.hat.userData; u.y0 ??= p.hat.position.y; p.hat.position.y = u.y0 + .012 * bow; }   // lifted a touch off the head

  // the face reddens with temper
  if (p.faceMats && (ang > .002 || s.redWas)) {
    for (const m of p.faceMats) { const c0 = m.userData.f0 ||= m.color.clone(); m.color.copy(c0).lerp(RED ||= new THREE.Color("#c2392b"), .7 * ang); }
    s.redWas = ang > .002;
  }
}
