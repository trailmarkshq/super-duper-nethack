// What lies on the floor: a model for each kind of weapon and tool, and the dead.
//
// The shape follows the object's appearance (patch 0027's sdnethack_glyph_obj): "runed dagger", "bag",
// "lamp". That's what farlook calls it, and it doesn't change when you find out what it really is,
// so two things that look alike in NetHack look alike here. A corpse is the body of the species its
// glyph already shows, lying dead; it never tells its age.
//
// Everything lies on the floor, its point along +z, centred on its square, in squares. The game draws
// a square about 24 pixels wide and looks down from the south, so shapes are broad and low: nothing
// that matters is thinner than about .05.
//
//   buildWeapon(k, name) / buildTool(k, name)   true if it knows the thing; k is { add, m, rnd }
//   layCorpse(fig, plan, rnd)                   lays a figure from bodies.js out dead
import { metalOf } from "./gear.js";

import * as THREE from "./three.js";
const PI = Math.PI, TAU = PI * 2;

// ------------------------------------------------------------------ the kit
/* k.add(geo, mat, x, y, z) puts a mesh in the thing's group; k.m(color, opts) makes a material */
function tools(k) {
  const { add } = k;
  const t = {
    add, rnd: k.rnd,
    wood: (c) => k.m(c || "#523c28", { roughness: .82 }),
    steel: (c, o) => k.m(c || "#a9afb2", Object.assign({ metalness: .5, roughness: .3, flatShading: true }, o || {})),
    iron: () => k.m("#55565a", { metalness: .5, roughness: .45, flatShading: true }),
    brass: () => k.m("#8d6d30", { metalness: .55, roughness: .4 }),
    hide: (c) => k.m(c || "#4a3524", { roughness: .85 }),
    plain: (c, o) => k.m(c, Object.assign({ roughness: .8 }, o || {})),
    dark: () => k.m("#241d17", { roughness: .9 }),
    B: (x, y, z) => new THREE.BoxGeometry(x, y, z),
    Sp: (r, w, h) => new THREE.SphereGeometry(r, w || 10, h || 7),
    Cy: (a, b, h, s) => new THREE.CylinderGeometry(a, b, h, s || 8),
    Co: (r, h, s) => new THREE.ConeGeometry(r, h, s || 7),
    To: (r, w, a, b, arc) => new THREE.TorusGeometry(r, w, a || 5, b || 14, arc),
    /* a rod along z, from z0 (radius r0) to z1 (radius r1), resting on the floor */
    rod: (z0, z1, r0, mat, o) => {
      o = o || {}; const r1 = o.r1 ?? r0, geo = new THREE.CylinderGeometry(r1, r0, z1 - z0, o.s || 6);
      geo.rotateX(PI / 2); return add(geo, mat, o.x || 0, o.y ?? Math.max(r0, r1), (z0 + z1) / 2);
    },
    /* from a to b, anywhere */
    bar: (a, b, r0, r1, mat, s) => {
      const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), L = d.length() || 1e-3;
      const me = add(new THREE.CylinderGeometry(r1, r0, L, s || 6), mat, 0, 0, 0);
      me.position.copy(A).addScaledVector(d, .5); me.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return me;
    },
    /* a flat outline [[x, z], ...] of thickness th, lying at height y */
    plate: (pts, mat, th, y) => {
      const sh = new THREE.Shape(); pts.forEach(([x, z], i) => (i ? sh.lineTo(x, z) : sh.moveTo(x, z)));
      const geo = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false });
      geo.rotateX(PI / 2); geo.translate(0, th, 0);
      return add(geo, mat, 0, y || 0, 0);
    },
    /* a blade: stations [z, half width, centre x], edges near the floor and a ridge down the middle, so the two
       sides catch the light differently */
    blade: (st, mat, h, y) => {
      h = h || .03; const P = [], tri = (a, b, c) => P.push(...a, ...b, ...c);
      for (let i = 0; i < st.length - 1; i++) {
        const [z0, w0, x0 = 0] = st[i], [z1, w1, x1 = 0] = st[i + 1], e = h * .25;
        const L0 = [x0 - w0, e, z0], R0 = [x0 + w0, e, z0], T0 = [x0, w0 ? h : h * .5, z0], U0 = [x0, 0, z0];
        const L1 = [x1 - w1, e, z1], R1 = [x1 + w1, e, z1], T1 = [x1, w1 ? h : h * .5, z1], U1 = [x1, 0, z1];
        tri(L0, L1, T1); tri(L0, T1, T0); tri(T0, T1, R1); tri(T0, R1, R0);
        tri(L0, U1, L1); tri(L0, U0, U1); tri(U0, R1, U1); tri(U0, R0, R1);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.computeVertexNormals();
      return add(g, mat, 0, y || 0, 0);
    },
    /* a lying ring */
    ring: (r, w, mat, x, y, z, arc, rot) => { const geo = t.To(r, w, 5, 16, arc); geo.rotateX(PI / 2); const me = add(geo, mat, x || 0, y ?? w, z || 0); me.rotation.y = rot || 0; return me; },
    /* a coil of rope, hide or chain */
    coil: (r, w, n, mat) => { for (let i = 0; i < n; i++) t.ring(r - (i % 2) * w * .9, w, mat, (i % 2 - .5) * .02, w + i * w * 1.15, (i % 3 - 1) * .015); },
    /* a frustum chain along points [[x, y, z, r], ...]: horns, hooks */
    tube: (pts, mat, s) => { for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; t.bar(a.slice(0, 3), b.slice(0, 3), a[3], b[3], mat, s || 7); } },
  };
  return t;
}
const arcPts = (n, a0, a1, f) => Array.from({ length: n + 1 }, (_, i) => f(a0 + (a1 - a0) * i / n, i / n));

/* one mesh in place of many, in root's own space: for(meshes) group by key (a material, or all together with their
   colours painted in), so a thing with thirty parts costs a draw or two */
function bake(root, meshes, mat, paint) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), M = new THREE.Matrix4(), N = new THREE.Matrix3(), v = new THREE.Vector3(), pos = [], nor = [], col = [];
  for (const m of meshes) {
    const g = m.geometry, I = g.index, pa = g.attributes.position, na = g.attributes.normal, ca = g.attributes.color, n = I ? I.count : pa.count;
    M.multiplyMatrices(inv, m.matrixWorld); N.getNormalMatrix(M);
    const c = m.material.color, flip = M.determinant() < 0;
    for (let i = 0; i < n; i++) {
      const j = flip ? i - i % 3 + (2 - i % 3) : i, q = I ? I.getX(j) : j;
      v.fromBufferAttribute(pa, q).applyMatrix4(M); pos.push(v.x, v.y, v.z);
      if (na) v.fromBufferAttribute(na, q).applyMatrix3(N).normalize(); else v.set(0, 1, 0);
      nor.push(v.x, v.y, v.z);
      if (paint) { const on = ca && m.material.vertexColors; col.push(c.r * (on ? ca.getX(q) : 1), c.g * (on ? ca.getY(q) : 1), c.b * (on ? ca.getZ(q) : 1)); }
    }
    m.parent.remove(m); g.dispose();
  }
  const G = new THREE.BufferGeometry();
  G.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  G.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  if (paint) G.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const me = new THREE.Mesh(G, mat); me.castShadow = me.receiveShadow = true; root.add(me); return me;
}
/* a built thing: centred on its square, its lowest point on the floor, a mesh per material */
/* every weapon and tool by how it looks (NetHack's appearance names): objects.html shows them all, and world3d's
   warm-up builds one of each so none compiles its own shaders in play (an arrow's fletching is double-sided, and
   the first arrow shot used to compile a program mid-fight) */
export const WEAPON_LOOKS = ["arrow", "runed arrow", "crude arrow", "silver arrow", "bamboo arrow", "crossbow bolt", "dart", "throwing star", "boomerang", "spear", "runed spear", "crude spear", "stout spear", "silver spear", "throwing spear", "trident", "dagger", "runed dagger", "crude dagger", "silver dagger", "athame", "scalpel", "knife", "stiletto", "worm tooth", "crysknife", "axe", "double-headed axe", "short sword", "runed short sword", "crude short sword", "broad short sword", "curved sword", "silver saber", "broadsword", "runed broadsword", "long sword", "two-handed sword", "samurai sword", "long samurai sword", "vulgar polearm", "hilted polearm", "forked polearm", "single-edged polearm", "angled poleaxe", "long poleaxe", "pole cleaver", "pole sickle", "pruning hook", "hooked polearm", "pronged polearm", "beaked polearm", "broad pick", "lance", "mace", "silver mace", "morning star", "war hammer", "club", "rubber hose", "staff", "thonged club", "flail", "bullwhip", "bow", "runed bow", "crude bow", "long bow", "sling", "crossbow"];
export const TOOL_LOOKS = ["large box", "chest", "ice box", "bag", "key", "lock pick", "credit card", "candle", "brass lantern", "lamp", "expensive camera", "looking glass", "glass orb", "lenses", "blindfold", "towel", "saddle", "leash", "stethoscope", "tinning kit", "tin opener", "can of grease", "figurine", "magic marker", "land mine", "beartrap", "whistle", "flute", "horn", "harp", "bell", "bugle", "drum", "pick-axe", "grappling hook", "unicorn horn", "candelabrum", "silver bell"];

export function settleThing(group) {
  const by = new Map(), box = new THREE.Box3();
  group.updateMatrixWorld(true);
  group.traverse((m) => { if (m.isMesh) { (by.get(m.material) || by.set(m.material, []).get(m.material)).push(m); } });
  for (const [mat, ms] of by) if (ms.length > 1) bake(group, ms, mat, false);
  box.setFromObject(group);
  const c = box.getCenter(new THREE.Vector3());
  for (const o of group.children) { o.position.x -= c.x; o.position.z -= c.z; o.position.y -= Math.min(0, box.min.y); }
  return { w: box.max.x - box.min.x, d: box.max.z - box.min.z, h: box.max.y - Math.min(0, box.min.y) };
}

// ------------------------------------------------------------------ weapons
export function buildWeapon(k, n) {
  const t = tools(k);
  const crude = /crude/.test(n), runed = /runed/.test(n);
  const M = () => t.steel(metalOf(n), /silver/.test(n) ? { roughness: .2 } : crude ? { roughness: .6, metalness: .3 } : null);
  const haft = () => t.wood(runed ? "#6b5b3e" : crude ? "#4a3a2c" : "#5c442e");
  const fit = () => t.steel("#6f6a62", { roughness: .45 });
  /* a hilt: guard at z = 0, grip and pommel behind it */
  const hilt = (gw, grip, wrap) => {
    const f = fit();
    t.add(t.B(gw, .04, .045), f, 0, .022, 0);
    t.rod(-grip, 0, .024, wrap || t.dark(), { y: .026 });
    t.add(t.Sp(.034, 6, 5), f, 0, .03, -grip - .015);
  };
  /* a straight blade from the guard to z = L, hw its half width; leaf-shaped for elves, notched for orcs */
  const straight = (L, hw, h) => {
    let st = [[.01, hw * .92], [L * .8, hw * .8], [L, 0]];
    if (runed) st = [[.01, hw * .6], [L * .3, hw * .78], [L * .62, hw * 1.12], [L * .84, hw * .7], [L, 0]];
    else if (crude) st = [[.01, hw], [L * .3, hw * 1.05, .008], [L * .36, hw * .72, -.006], [L * .6, hw * 1.08, -.01], [L * .66, hw * .8, .006], [L * .86, hw * .8, .012], [L, 0, .02]];
    t.blade(st, M(), h || .032);
  };
  const pole = (z0, z1, r) => t.rod(z0, z1, r || .027, haft(), { y: .03 });

  if (/crossbow$/.test(n)) {
    const w = haft(), s = t.iron();
    t.add(t.B(.06, .06, .52), w, 0, .035, -.04); t.add(t.B(.085, .05, .16), w, 0, .03, -.24);
    t.plate([[-.26, .02], [-.2, .13], [-.08, .2], [.08, .2], [.2, .13], [.26, .02], [.22, .02], [.17, .08], [.07, .14], [-.07, .14], [-.17, .08], [-.22, .02]], s, .03, .035);
    t.bar([-.24, .06, .03], [0, .075, -.06], .009, .009, t.plain("#8f8874"), 4); t.bar([.24, .06, .03], [0, .075, -.06], .009, .009, t.plain("#8f8874"), 4);
    t.add(t.B(.03, .03, .05), s, 0, .075, -.07);
    return true;
  }
  if (/arrow$|bolt$/.test(n)) {
    const bolt = /bolt/.test(n), L = bolt ? .17 : .29, f = t.plain(runed ? "#8b8f6a" : crude ? "#3c342b" : "#9b9484", { side: THREE.DoubleSide });
    t.rod(-L, L * .8, bolt ? .022 : .018, /bamboo/.test(n) ? t.wood("#8a7a48") : haft(), { y: .03 });
    t.blade([[L * .62, .02], [L * .72, bolt ? .038 : .05], [L + .03, 0]], M(), .045, .008);
    for (const s of [-1, 1]) t.plate([[s * .01, -L], [s * .07, -L - .02], [s * .07, -L + .07], [s * .01, -L + .14]], f, .014, .03);
    return true;
  }
  if (/throwing star/.test(n)) {
    const p = []; for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, r = i % 2 ? .05 : .17; p.push([Math.sin(a) * r, Math.cos(a) * r]); }
    t.plate(p, t.steel("#8d9297"), .022); t.add(t.Cy(.026, .026, .026, 8), t.dark(), 0, .013, 0);
    return true;
  }
  if (/\bdart/.test(n)) {
    t.rod(-.1, .05, .03, t.steel("#6f7276"), { r1: .036, y: .04 }); t.rod(.05, .2, .032, M(), { r1: .004, y: .04 });
    for (const a of [0, 1, 2]) { const v = t.plate([[0, -.1], [.075, -.18], [.07, -.24], [0, -.16]], t.plain("#7c3a30", { side: THREE.DoubleSide }), .012, 0); v.position.y = .04; v.rotation.z = a * TAU / 3 + .5; }
    return true;
  }
  if (/boomerang/.test(n)) {
    t.plate([[-.27, -.14], [-.24, -.2], [-.17, -.19], [-.03, .05], [.03, .05], [.17, -.19], [.24, -.2], [.27, -.14], [.08, .17], [0, .2], [-.08, .17]], t.wood("#7a5a34"), .035);
    for (const s of [-1, 1]) t.plate([[s * .17, -.06], [s * .23, -.03], [s * .2, .02], [s * .14, -.01]], t.wood("#3c2a1a"), .006, .034);
    return true;
  }
  if (/worm tooth|crysknife/.test(n)) {
    const c = /crys/.test(n), iv = t.plain(c ? "#c9c6b4" : "#a59c80", { roughness: .35, flatShading: true });
    t.blade([[0, .06], [.12, .058, .01], [.26, .04, .035], [.36, .02, .07], [.42, 0, .1]], iv, .07);
    if (c) { t.rod(-.17, .02, .03, t.hide(), { y: .035 }); t.add(t.Sp(.04, 6, 5), iv, 0, .04, -.18); }
    else t.rod(-.07, .02, .05, t.plain("#6f6450"), { r1: .06, y: .05 });
    return true;
  }
  if (/trident/.test(n)) {
    pole(-.46, .22); const s = M();
    t.add(t.B(.24, .04, .04), s, 0, .032, .22);
    for (const x of [-.1, 0, .1]) { t.rod(.22, x ? .36 : .4, .018, s, { x, y: .032 }); t.blade([[x ? .34 : .38, .035, x], [x ? .44 : .48, 0, x]], s, .04, .015); }
    return true;
  }
  if (/\blance/.test(n)) {
    t.rod(-.3, .46, .055, t.wood("#5c4a36"), { r1: .02, y: .07 }); t.rod(-.48, -.3, .03, t.hide(), { y: .05 });
    t.rod(-.31, -.25, .11, fit(), { r1: .06, y: .11, s: 10 }); t.blade([[.44, .03], [.5, 0]], M(), .05, .04);
    for (const z of [-.1, .1, .3]) t.rod(z, z + .05, .05 - z * .04, t.plain("#7c3a30"), { r1: .048 - z * .045, y: .072 });
    return true;
  }
  if (/spear|javelin/.test(n)) {
    const stout = /stout/.test(n), thr = /throwing/.test(n), z1 = stout ? .24 : .3;
    pole(stout ? -.36 : -.47, z1, stout ? .032 : thr ? .018 : .022);
    const hw = stout ? .075 : thr ? .04 : .055, s = M();
    t.rod(z1 - .05, z1 + .03, .03, s, { y: .03 });
    if (runed) t.blade([[z1 + .01, .02], [z1 + .07, hw], [z1 + .13, hw * .6], [z1 + .22, 0]], s, .05, .006);
    else if (crude) t.blade([[z1, .03], [z1 + .04, hw * 1.15, .012], [z1 + .09, hw * .6, -.008], [z1 + .16, 0, .015]], s, .05, .006);
    else t.blade([[z1 + .01, .025], [z1 + .05, hw], [z1 + .18, 0]], s, .05, .006);
    if (thr) t.rod(-.06, .04, .026, t.hide("#6a3b2c"), { y: .03 });
    return true;
  }
  if (/polearm|poleaxe|pole cleaver|pole sickle|pruning hook/.test(n)) {
    pole(-.48, .24); const s = M(), b = t.steel("#cfd4d6", { roughness: .2 });
    t.rod(.12, .24, .032, s, { y: .03 });
    const pl = (p, m) => t.plate(p, m || s, .03, .02), tip = (z0, z1, w) => t.blade([[z0, w * .7], [z0 + .04, w], [z1, 0]], s, .05, .012);
    if (/vulgar/.test(n)) { pl([[-.04, .22], [-.15, .27], [-.1, .31], [0, .27], [.1, .31], [.15, .27], [.04, .22]]); tip(.24, .5, .07); }
    else if (/hilted/.test(n)) { pl([[-.03, .2], [-.15, .25], [-.17, .36], [-.12, .3], [0, .26], [.12, .3], [.17, .36], [.15, .25], [.03, .2]]); tip(.24, .5, .045); }
    else if (/forked/.test(n)) { for (const x of [-1, 1]) pl([[0, .2], [x * .04, .2], [x * .13, .3], [x * .12, .48], [x * .07, .34], [0, .27]]); }
    else if (/single-edged/.test(n)) { pl([[-.03, .2], [-.03, .42], [0, .5], [.07, .42], [.09, .3], [.05, .2]]); t.plate([[.05, .2], [.09, .3], [.07, .42], [0, .5], [.05, .41], [.065, .3]], b, .035, .02); }
    else if (/angled/.test(n)) { pl([[0, .18], [.15, .12], [.18, .24], [.15, .32], [0, .28]]); t.plate([[.15, .12], [.19, .24], [.15, .32], [.14, .24]], b, .035, .02); pl([[0, .2], [-.13, .17], [0, .26]]); tip(.24, .46, .035); }
    else if (/long poleaxe/.test(n)) { pl([[0, .04], [.09, -.02], [.15, .2], [.1, .42], [.02, .48], [0, .4]]); t.plate([[.09, -.02], [.16, .2], [.1, .42], [.02, .48], [.08, .36], [.12, .2]], b, .035, .02); }
    else if (/cleaver/.test(n)) { pl([[-.02, .12], [.14, .12], [.14, .4], [.02, .48], [-.02, .42]]); t.plate([[.12, .12], [.15, .12], [.15, .4], [.02, .48], [.12, .38]], b, .035, .02); }
    else if (/sickle/.test(n)) { pl([[-.03, .2], [-.03, .36], [.05, .48], [.18, .47], [.09, .41], [.05, .32], [.04, .2]]); t.plate([[.04, .2], [.05, .32], [.09, .41], [.18, .47], [.07, .44], [.02, .34]], b, .035, .02); }
    else if (/pruning/.test(n)) { pl([[-.03, .2], [-.02, .5], [.03, .36], [.12, .42], [.17, .34], [.13, .36], [.06, .28], [.04, .2]]); }
    else if (/hooked/.test(n)) { pl([[-.03, .2], [-.03, .4], [0, .5], [.05, .36], [.15, .34], [.12, .28], [.06, .27], [.05, .2]]); pl([[-.03, .24], [-.14, .22], [-.03, .3]]); }
    else if (/pronged/.test(n)) { t.add(t.B(.2, .07, .07), s, .02, .04, .26); for (const q of [-.022, .022]) pl([[.1, .25 + q * 2], [.19, .26 + q * 1.5], [.1, .28 + q * 2]]); tip(.27, .48, .03); pl([[-.06, .23], [-.17, .26], [-.06, .3]]); }
    else { pl([[0, .2], [.1, .2], [.21, .14], [.12, .28], [0, .3]]); t.add(t.B(.09, .06, .07), s, -.05, .035, .25); tip(.28, .46, .032); }   // beaked
    return true;
  }
  if (/double-headed axe|\baxe$/.test(n)) {
    const two = /double/.test(n), L = two ? .42 : .3; t.rod(-L, L, two ? .026 : .022, haft(), { r1: .026, y: .032 });
    const hd = t.steel(crude ? "#4c4a48" : "#63666a", { roughness: .42 }), ed = t.steel("#d4d8da", { roughness: .18 }), c = L - .1, sc = two ? 1.15 : 1;
    for (const s of two ? [1, -1] : [1]) {
      const P = [[-.02, -.05], [.06, -.06], [.12, -.13], [.18, -.09], [.2, 0], [.18, .09], [.12, .13], [.06, .06], [-.02, .05]], E = [[.12, -.13], [.18, -.09], [.2, 0], [.18, .09], [.12, .13], [.15, .06], [.16, 0], [.15, -.06]];
      const at = (p) => p.map(([x, z]) => [s * x * sc, c + z * sc]);
      t.plate(at(P), hd, .05, .012); t.plate(at(E), ed, .04, .017);
    }
    if (!two) t.add(t.B(.05, .05, .08), hd, -.035, .037, c);
    return true;
  }
  if (/broad pick|pick-axe/.test(n)) { pick(t, /broad/.test(n)); return true; }
  if (/samurai sword|katana|tsurugi/.test(n)) {
    const L = /long/.test(n) ? .6 : .5, c = .06, st = Array.from({ length: 7 }, (_, i) => { const u = i / 6; return [.02 + u * L, i === 6 ? 0 : .032 * (1 - u * .2), c * u * u]; });
    t.blade(st, t.steel("#c2c8ca", { roughness: .16 }), .028); t.add(t.Cy(.055, .055, .03, 10), fit(), 0, .03, 0).rotation.x = PI / 2;
    t.rod(-.2, 0, .024, t.plain("#2a2430"), { y: .028 }); for (const z of [-.05, -.1, -.15]) t.rod(z, z + .015, .027, t.plain("#8a7a50"), { y: .028 });
    return true;
  }
  if (/curved sword|scimitar|saber/.test(n)) {
    const sab = /saber/.test(n), L = .46, c = sab ? .1 : .14, w = sab ? .034 : .05;
    t.blade(Array.from({ length: 8 }, (_, i) => { const u = i / 7; return [.01 + u * L, i === 7 ? 0 : w * (sab ? 1 - u * .3 : .7 + .55 * u - .3 * u * u), c * u * u]; }), M(), .032);
    hilt(sab ? .07 : .13, .12);
    if (sab) t.ring(.07, .013, fit(), .02, .03, -.06, PI, -PI / 2);
    return true;
  }
  if (/sword/.test(n)) {
    if (/two-handed/.test(n)) { straight(.66, .05, .038); hilt(.26, .24); for (const s of [-1, 1]) t.add(t.Sp(.026, 6, 4), fit(), s * .13, .026, 0); }
    else if (/broad short/.test(n)) { straight(.32, .08, .036); hilt(.18, .11); }
    else if (/short/.test(n)) { straight(.38, .054, .036); hilt(.16, .11); }
    else if (/broadsword/.test(n)) { straight(.46, .065, .036); hilt(.2, .13); }
    else { straight(.52, .045); hilt(.2, .14); }
    return true;
  }
  if (/scalpel/.test(n)) { t.rod(-.16, .04, .018, t.steel("#9aa0a2"), { y: .022 }); t.blade([[.03, .025], [.1, .03, .008], [.17, 0, -.01]], t.steel("#dde1e2", { roughness: .15 }), .03); return true; }
  if (/stiletto/.test(n)) { t.blade([[0, .032], [.2, .026], [.36, 0]], M(), .04); hilt(.1, .11); return true; }
  if (/athame/.test(n)) { t.blade([[0, .055], [.17, .06], [.32, 0]], t.steel("#7d8286"), .034); hilt(.1, .12, t.plain("#141216", { roughness: .4 })); return true; }
  if (/knife/.test(n)) { t.blade([[.01, .045], [.17, .052, .012], [.3, 0, -.025]], M(), .032); t.rod(-.16, .02, .032, t.wood("#5e4630"), { y: .028 }); return true; }
  if (/dagger/.test(n)) { straight(.32, .052, .036); hilt(.16, .12); return true; }
  if (/morning star/.test(n)) { t.rod(-.28, .16, .026, haft(), { y: .06 }); const s = t.iron(); t.add(t.Sp(.085, 8, 6), s, 0, .085, .22); for (let i = 0; i < 9; i++) { const a = i / 8 * TAU, up = i === 8, c = t.add(t.Co(.024, .07, 4), s, up ? 0 : Math.sin(a) * .1, up ? .18 : .085, .22 + (up ? 0 : Math.cos(a) * .1)); if (!up) c.rotation.set(Math.cos(a) * PI / 2, 0, -Math.sin(a) * PI / 2); } return true; }
  if (/\bmace/.test(n)) { t.rod(-.28, .16, .026, haft(), { y: .05 }); const s = M(); t.rod(.12, .28, .05, s, { r1: .04, y: .07, s: 8 }); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, f = t.add(t.B(.016, .07, .13), s, Math.sin(a) * .06, .07 + Math.cos(a) * .06, .2); f.rotation.z = -a; } t.rod(-.28, -.14, .03, t.hide(), { y: .05 }); return true; }
  if (/war hammer/.test(n)) { t.rod(-.28, .2, .024, haft(), { y: .05 }); const s = t.iron(); t.add(t.B(.15, .09, .1), s, .05, .05, .2); t.add(t.B(.05, .11, .12), s, .13, .055, .2); const p = t.add(t.Co(.04, .13, 4), s, -.09, .05, .2); p.rotation.z = PI / 2; return true; }
  if (/thonged club|aklys|\bclub/.test(n)) {
    t.rod(-.26, .24, .03, t.wood("#5a4128"), { r1: .07, y: .07, s: 7 }); t.add(t.Sp(.07, 7, 5), t.wood("#5a4128"), 0, .07, .24);
    if (/thong|aklys/.test(n)) { t.ring(.09, .014, t.hide("#6a3b2c"), .04, .016, -.3, TAU * .8, 1); t.rod(-.26, -.2, .035, t.hide("#6a3b2c"), { y: .06 }); }
    else for (let i = 0; i < 4; i++) t.add(t.Sp(.02, 5, 4), t.wood("#3c2a1a"), Math.sin(i * 2.4) * .055, .09 + Math.cos(i * 2.4) * .03, .06 + i * .05);
    return true;
  }
  if (/rubber hose/.test(n)) { const r = t.plain("#26262a", { roughness: .5 }); t.tube(arcPts(8, 0, 1, (u) => [Math.sin(u * 5) * .08, .035, -.28 + u * .56, .034]), r, 7); return true; }
  if (/staff/.test(n)) { t.rod(-.48, .48, .027, t.wood("#5e4a34"), { r1: .024, y: .03 }); for (const z of [-.48, .42]) t.rod(z, z + .06, .032, t.iron(), { y: .03 }); t.rod(-.08, .08, .031, t.hide(), { y: .03 }); return true; }
  if (/flail/.test(n)) {
    t.rod(-.34, .04, .026, haft(), { y: .03 }); const s = t.iron();
    for (let i = 0; i < 4; i++) t.ring(.022, .009, s, .02 + i * .025, .014, .07 + i * .035);
    t.add(t.Sp(.08, 8, 6), s, .15, .08, .24); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, c = t.add(t.Co(.02, .05, 4), s, .15 + Math.sin(a) * .09, .08, .24 + Math.cos(a) * .09); c.rotation.set(Math.cos(a) * PI / 2, 0, -Math.sin(a) * PI / 2); }
    return true;
  }
  if (/whip/.test(n)) { const h = t.hide("#4a3524"); t.coil(.17, .02, 4, h); t.rod(-.1, .14, .028, t.dark(), { x: .16, y: .07 }); t.add(t.Sp(.034, 6, 5), t.dark(), .16, .07, -.11); t.tube([[-.17, .03, .05, .018], [-.2, .02, .15, .014], [-.13, .015, .24, .009], [-.02, .012, .27, .004]], h, 5); return true; }
  if (/\bsling/.test(n)) { const h = t.hide("#6a4c32"); t.plate([[-.09, -.04], [0, -.065], [.09, -.04], [.09, .04], [0, .065], [-.09, .04]], h, .025); t.tube([[-.09, .02, 0, .014], [-.18, .02, .07, .012], [-.14, .02, .18, .012], [-.03, .02, .23, .01]], h, 4); t.tube([[.09, .02, 0, .014], [.17, .02, .1, .012], [.1, .02, .2, .012], [.03, .02, .3, .01]], h, 4); return true; }
  if (/\bbow$/.test(n)) {
    const long = /long/.test(n), L = long ? .46 : .36, B = long ? .13 : .17, w = t.wood(runed ? "#7a6a45" : crude ? "#3b2d21" : long ? "#6b3a28" : "#6a4a2c");
    t.tube(arcPts(8, -1, 1, (u) => [B * (1 - u * u) - .06 - (runed && Math.abs(u) > .9 ? -.04 : 0), .03, u * L, .03 - .015 * Math.abs(u)]), w, 6);
    t.rod(-.06, .06, .036, t.hide("#4a3524"), { x: B - .06, y: .036 });
    t.bar([-.06, .03, -L], [-.06, .03, L], .009, .009, t.plain("#a09880"), 4);
    return true;
  }
  return false;
}
function pick(t, broad) {
  const s = t.iron(), e = t.steel("#9ea3a6");
  t.rod(-.34, .3, broad ? .03 : .025, t.wood(), { y: .035 });
  t.add(t.B(.09, .07, .08), s, 0, .04, .24);
  if (broad) { t.plate([[0, .19], [.16, .14], [.25, .14], [.25, .32], [.16, .3], [0, .29]], s, .04, .02); t.plate([[.22, .14], [.26, .13], [.26, .33], [.22, .32]], e, .046, .017); t.plate([[0, .2], [-.18, .22], [-.24, .18], [-.18, .28], [0, .28]], s, .04, .02); }
  else { t.tube([[0, .04, .24, .036], [.13, .04, .22, .03], [.26, .035, .14, .004]], s, 5); t.tube([[0, .04, .24, .036], [-.13, .04, .22, .03], [-.26, .035, .14, .004]], s, 5); }
}

// ------------------------------------------------------------------ tools
export function buildTool(k, n) {
  const t = tools(k), { add } = t;
  switch (n) {
    case "large box": {
      const w = t.wood("#5c442c"), d = t.wood("#3d2c1c");
      add(t.B(.56, .28, .4), w, 0, .14, 0); add(t.B(.59, .05, .43), w, 0, .3, 0);
      for (const x of [-.2, .2]) add(t.B(.06, .29, .42), d, x, .145, 0);
      for (const x of [-.2, .2]) add(t.B(.06, .06, .44), d, x, .3, 0);
      add(t.B(.56, .012, .006), d, 0, .14, .203);
      return true;
    }
    case "chest": {
      const w = t.wood("#4e361f"), b = t.iron();
      add(t.B(.54, .22, .36), w, 0, .11, 0);
      const lid = new THREE.CylinderGeometry(.18, .18, .54, 12, 1, false, 0, PI); lid.rotateZ(PI / 2); lid.rotateX(0);
      const L = add(lid, w, 0, .22, 0); L.rotation.x = -PI / 2; L.scale.set(1, 1, .8);
      for (const x of [-.22, 0, .22]) { const g = new THREE.CylinderGeometry(.19, .19, .05, 12, 1, false, 0, PI); g.rotateZ(PI / 2); const m = add(g, b, x, .22, 0); m.rotation.x = -PI / 2; m.scale.set(1, 1, .8); add(t.B(.05, .23, .375), b, x, .113, 0); }
      add(t.B(.1, .1, .03), t.brass(), 0, .2, .19);
      return true;
    }
    case "ice box": {
      const w = t.plain("#8d9aa3", { roughness: .5 }), d = t.plain("#5f6b74", { roughness: .55 });
      add(t.B(.54, .3, .4), w, 0, .15, 0); add(t.B(.57, .06, .43), t.plain("#b4c0c6", { roughness: .35 }), 0, .33, 0);
      add(t.B(.57, .05, .42), d, 0, .06, 0); add(t.B(.12, .04, .03), t.iron(), 0, .27, .215);
      for (const x of [-.18, -.04, .13]) add(t.Co(.022, .09, 5), t.plain("#c7d3d8", { roughness: .2 }), x, .255, .222).rotation.x = PI;   // a few icicles off the lid
      return true;
    }
    case "bag": {
      const c = t.plain("#5d4a33", { roughness: .95, flatShading: true }), rope = t.plain("#8a7a55");
      const pr = [[0, 0], [.17, .005], [.21, .06], [.19, .15], [.12, .22], [.06, .255], [.05, .27], [.1, .33], [.115, .345]].map(([r, y]) => new THREE.Vector2(r, y));
      const L = new THREE.LatheGeometry(pr, 9), pa = L.attributes.position;
      for (let i = 0; i < pa.count; i++) { const a = Math.atan2(pa.getX(i), pa.getZ(i)), f = 1 + .09 * Math.sin(a * 3 + 1) * (pa.getY(i) < .24 ? 1 : 1.6); pa.setX(i, pa.getX(i) * f); pa.setZ(i, pa.getZ(i) * f); }
      L.computeVertexNormals(); c.side = THREE.DoubleSide; add(L, c, 0, 0, 0).rotation.z = .12;
      const r = t.ring(.062, .018, rope, -.03, .262, 0); r.rotation.z = .12; t.tube([[-.03, .26, .06, .014], [.03, .2, .13, .012], [.02, .13, .18, .01]], rope, 5);
      return true;
    }
    case "key": { const b = t.steel("#8a7f62", { roughness: .4 }); t.ring(.075, .024, b, 0, .024, -.15); t.rod(-.08, .22, .024, b); for (const [z, w] of [[.19, .09], [.12, .06]]) add(t.B(w, .035, .04), b, w / 2 + .01, .024, z); t.rod(.2, .24, .032, b, { y: .024 }); return true; }
    case "lock pick": { const b = t.steel("#8b9094"); t.rod(-.2, -.02, .03, t.wood("#3b2d21"), { y: .03 }); t.rod(-.04, .2, .015, b, { y: .03 }); t.bar([0, .03, .19], [.06, .03, .23], .015, .012, b, 5); return true; }
    case "credit card": {   // deadpan: exactly what it says
      add(t.B(.34, .018, .22), t.plain("#7d8794", { roughness: .35 }), 0, .012, 0); add(t.B(.34, .004, .045), t.plain("#17181b", { roughness: .4 }), 0, .022, -.06);
      add(t.B(.06, .005, .05), t.plain("#a88a3c", { metalness: .6, roughness: .3 }), -.1, .0225, .02); for (let i = 0; i < 4; i++) add(t.B(.045, .006, .018), t.plain("#c9ced4"), -.11 + i * .065, .022, .075);
      return true;
    }
    case "candle": { const w = t.plain("#b5ab8c", { roughness: .5 }); add(t.Cy(.05, .056, .24, 9), w, 0, .12, 0); add(t.Cy(.085, .1, .02, 9), w, .01, .01, .01); add(t.Sp(.022, 6, 4), w, .048, .16, .02); add(t.Sp(.018, 6, 4), w, -.03, .1, .045); add(t.Cy(.008, .008, .04, 4), t.dark(), 0, .255, 0); return true; }
    case "brass lantern": {
      const b = t.brass(), gl = t.plain("#39342a", { roughness: .12, metalness: .1 });
      add(t.Cy(.11, .13, .05, 8), b, 0, .025, 0); add(t.Cy(.085, .085, .16, 8), gl, 0, .13, 0); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + .4; add(t.B(.022, .17, .022), b, Math.sin(a) * .095, .13, Math.cos(a) * .095); }
      add(t.Cy(.1, .11, .03, 8), b, 0, .22, 0); add(t.Co(.1, .08, 8), b, 0, .275, 0); const h = add(t.To(.07, .013, 5, 12), b, 0, .34, 0); h.rotation.y = .5;
      return true;
    }
    case "lamp": {   // the old kind, a spout and a handle: an oil lamp and a magic one look the same
      const b = t.brass(); const bd = add(t.Sp(.14, 12, 8), b, 0, .11, 0); bd.scale.set(1, .58, 1.1); add(t.Cy(.06, .09, .04, 10), b, 0, .02, 0);
      t.tube([[0, .11, .12, .05], [0, .13, .22, .036], [0, .18, .29, .03]], b, 7); add(t.Cy(.022, .022, .01, 6), t.dark(), 0, .19, .29);
      const h = add(t.To(.065, .017, 5, 12), b, 0, .13, -.18); h.rotation.y = PI / 2; add(t.Cy(.05, .07, .02, 8), b, 0, .19, 0); add(t.Sp(.024, 6, 5), b, 0, .215, 0);
      return true;
    }
    case "candelabrum": {
      const g = t.plain("#8a7337", { metalness: .55, roughness: .4 }); add(t.Cy(.08, .14, .05, 9), g, 0, .025, 0); add(t.Cy(.022, .03, .28, 7), g, 0, .18, 0);
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; t.tube([[0, .2, 0, .016], [Math.sin(a) * .13, .2, Math.cos(a) * .13, .016], [Math.sin(a) * .17, .28, Math.cos(a) * .17, .016]], g, 5); add(t.Cy(.034, .02, .025, 7), g, Math.sin(a) * .17, .29, Math.cos(a) * .17); }
      add(t.Cy(.034, .02, .03, 7), g, 0, .34, 0);
      return true;
    }
    case "expensive camera": {
      const b = t.plain("#1d1d20", { roughness: .45 }), s = t.steel("#a3a8ab", { roughness: .3, flatShading: false });
      add(t.B(.32, .18, .14), b, 0, .09, 0); add(t.B(.33, .04, .145), s, 0, .18, 0); add(t.B(.11, .06, .12), b, 0, .22, 0);
      const l = add(t.Cy(.07, .075, .09, 12), b, 0, .095, .1); l.rotation.x = PI / 2; const r = add(t.Cy(.055, .055, .095, 12), t.plain("#39445a", { roughness: .06, metalness: .3 }), 0, .095, .102); r.rotation.x = PI / 2;
      add(t.Cy(.022, .022, .03, 8), s, .11, .21, 0); const fl = add(t.Cy(.07, .035, .05, 10), s, -.11, .24, .04); fl.rotation.x = 1.2; add(t.Sp(.025, 6, 5), t.plain("#d9dde0", { roughness: .1 }), -.11, .245, .06);
      return true;
    }
    case "looking glass": { const f = t.brass(), o = t.ring(.15, .026, f, 0, .026, .1); o.scale.set(.85, 1, 1.1); const mm = add(t.Cy(.145, .145, .02, 18), t.steel("#c3cacf", { roughness: .04, metalness: .75, flatShading: false }), 0, .018, .1); mm.scale.set(.85, 1, 1.1); t.rod(-.3, -.05, .03, f, { r1: .022, y: .03 }); add(t.Sp(.035, 6, 5), f, 0, .035, -.3); return true; }
    case "glass orb": { const st = t.wood("#3a2a1c"); add(t.Cy(.09, .13, .05, 9), st, 0, .025, 0); add(t.Sp(.15, 18, 14), t.plain("#4d5c68", { roughness: .04, metalness: .25 }), 0, .18, 0); add(t.Sp(.05, 8, 6), t.plain("#dfe8ee", { roughness: .2, emissive: new THREE.Color(.12, .13, .15) }), -.03, .21, .02); return true; }
    case "lenses": { const f = t.steel("#6b6152"), gl = t.plain("#93a4ad", { roughness: .05, metalness: .2 }); for (const s of [-1, 1]) { t.ring(.085, .016, f, s * .11, .05, 0); add(t.Cy(.08, .08, .01, 14), gl, s * .11, .05, 0); t.bar([s * .195, .05, 0], [s * .17, .02, -.22], .013, .013, f, 5); } t.bar([-.03, .05, 0], [.03, .05, 0], .014, .014, f, 5); return true; }
    case "blindfold": { const c = t.plain("#19171a", { roughness: .95 }); t.plate([[-.2, -.06], [0, -.08], [.2, -.06], [.2, .05], [.04, .07], [0, .05], [-.04, .07], [-.2, .05]], c, .03); t.tube([[.2, .02, 0, .022], [.28, .02, .08, .018], [.24, .016, .19, .016], [.12, .016, .2, .012]], c, 4); t.tube([[-.2, .02, 0, .022], [-.28, .02, -.05, .018], [-.31, .016, .07, .012]], c, 4); return true; }
    case "towel": { const c = t.plain("#7b5d70", { roughness: 1 }), s = t.plain("#a99aa2", { roughness: 1 }); add(t.B(.4, .035, .3), c, 0, .018, 0); add(t.B(.38, .035, .17), c, .01, .05, -.05); for (const x of [-.15, -.11, .13]) { add(t.B(.022, .037, .302), s, x, .018, 0); add(t.B(.022, .037, .172), s, x, .05, -.05); } return true; }
    case "saddle": { const h = t.hide("#5a3a22"), d = t.hide("#3a2516"); const s = add(t.Sp(.16, 10, 7), h, 0, .16, 0); s.scale.set(1.05, .5, 1.35); for (const q of [-1, 1]) { const f = add(t.B(.03, .2, .24), d, q * .18, .1, 0); f.rotation.z = q * .5; t.ring(.04, .012, t.iron(), q * .27, .02, .03); } const c = add(t.B(.24, .09, .05), h, 0, .23, -.17); c.rotation.x = -.3; add(t.Cy(.025, .04, .1, 7), d, 0, .25, .15); add(t.Sp(.035, 7, 5), d, 0, .3, .15); return true; }
    case "leash": { const h = t.hide("#6a3b2c"); t.coil(.15, .02, 3, h); t.ring(.06, .018, h, .16, .02, .16); add(t.B(.05, .03, .05), t.brass(), -.16, .03, .06); return true; }
    case "stethoscope": { const r = t.plain("#23262b", { roughness: .5 }), s = t.steel("#a9afb2", { flatShading: false }); t.tube([[-.1, .02, -.24, .016], [-.1, .02, -.05, .018], [0, .02, .04, .02], [.06, .02, .12, .02], [-.02, .02, .2, .02], [-.13, .02, .22, .02]], r, 6); t.tube([[.1, .02, -.24, .016], [.1, .02, -.05, .018], [0, .02, .04, .02]], r, 6); for (const q of [-.1, .1]) add(t.Sp(.024, 6, 5), s, q, .024, -.25); add(t.Cy(.065, .07, .04, 12), s, -.17, .02, .22); return true; }
    case "tinning kit": { const s = t.steel("#85898c", { roughness: .4, flatShading: false }), d = t.iron(); add(t.B(.3, .14, .22), d, -.04, .07, 0); add(t.Cy(.07, .07, .05, 12), s, -.08, .165, 0); t.bar([.11, .1, 0], [.2, .1, 0], .016, .016, s, 5); t.bar([.2, .1, 0], [.2, .22, .05], .014, .014, s, 5); add(t.Sp(.03, 6, 5), t.wood("#6a3b2c"), .2, .23, .05); add(t.Cy(.065, .065, .12, 12), s, .17, .06, .19); return true; }
    case "tin opener": { const s = t.steel("#8d9296"), w = t.wood("#6a3b2c"); for (const q of [-1, 1]) t.rod(-.2, .03, .022, w, { x: q * .04 }).rotation.y = q * -.12; const d = add(t.Cy(.06, .06, .03, 12), s, 0, .04, .08); t.plate([[-.03, .02], [.03, .02], [.05, .17], [-.01, .2]], s, .03, .01); add(t.B(.1, .025, .03), s, .07, .05, .08); return true; }
    case "can of grease": { const s = t.steel("#7d8285", { flatShading: false, roughness: .4 }); add(t.Cy(.1, .1, .2, 14), s, 0, .1, 0); add(t.Cy(.103, .103, .1, 14), t.plain("#6d5426"), 0, .1, 0); add(t.Co(.1, .06, 14), s, 0, .23, 0); t.tube([[0, .24, 0, .02], [.03, .32, 0, .014], [.1, .37, 0, .008]], s, 6); return true; }
    case "figurine": { const s = t.plain("#79736a", { roughness: .7, flatShading: true }); add(t.Cy(.1, .115, .045, 8), s, 0, .022, 0); add(t.Co(.075, .2, 7), s, 0, .145, 0); add(t.Sp(.05, 7, 5), s, 0, .25, .01); for (const q of [-1, 1]) t.bar([q * .04, .18, 0], [q * .08, .1, .05], .018, .015, s, 5); return true; }
    case "magic marker": { t.rod(-.17, .08, .038, t.plain("#8f8a7c", { roughness: .4 }), { s: 9 }); t.rod(.06, .17, .042, t.plain("#8a2a22", { roughness: .35 }), { s: 9, y: .042 }); t.rod(-.19, -.16, .034, t.plain("#8a2a22", { roughness: .35 }), { s: 9, y: .038 }); add(t.B(.012, .02, .12), t.plain("#8a2a22"), 0, .085, .1); return true; }
    case "land mine": { const r = t.plain("#4a3a34", { metalness: .4, roughness: .55 }); add(t.Cy(.19, .21, .07, 14), r, 0, .035, 0); add(t.Cy(.11, .12, .03, 12), t.plain("#6b2a22", { roughness: .5 }), 0, .085, 0); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; add(t.Sp(.02, 5, 4), t.iron(), Math.sin(a) * .155, .075, Math.cos(a) * .155); } add(t.Cy(.03, .03, .02, 8), t.iron(), 0, .11, 0); return true; }
    case "beartrap": { const s = t.iron(); beartrap(t, s); return true; }
    case "whistle": { const s = t.steel("#8f9599", { flatShading: false, roughness: .35 }); const b = add(t.Cy(.075, .075, .08, 12), s, 0, .075, 0); b.rotation.z = PI / 2; add(t.B(.08, .05, .16), s, 0, .12, .1); add(t.B(.05, .012, .04), t.dark(), 0, .147, .06); t.ring(.04, .01, s, 0, .012, -.12); return true; }
    case "flute": { t.rod(-.28, .28, .03, t.wood("#7a5a34"), { s: 8 }); for (let i = 0; i < 6; i++) add(t.Cy(.013, .013, .01, 6), t.dark(), 0, .06, -.04 + i * .055); for (const z of [-.28, -.16, .26]) t.rod(z, z + .022, .034, t.dark(), { y: .03, s: 8 }); return true; }
    case "horn": { const h = t.plain("#8a7c60", { roughness: .5 }); const P = arcPts(7, 0, 1, (u) => [Math.sin(u * 2.1) * .2 - .1, .02 + .07 * u, -.24 + u * .42, .02 + .06 * u * u]); t.tube(P, h, 8); const e = P[7], d = P[6]; const b = t.bar(d.slice(0, 3), e.slice(0, 3), .075, .085, t.brass(), 9); b.scale.setScalar(1); add(t.Sp(.02, 6, 4), t.brass(), P[0][0], P[0][1], P[0][2]); return true; }
    case "harp": { const w = t.wood("#8a6a34"); t.tube([[-.18, .04, .26, .045], [-.2, .04, -.02, .04], [-.14, .04, -.24, .034]], w, 6); t.tube([[-.14, .04, -.24, .03], [0, .04, -.2, .028], [.1, .04, -.24, .028], [.2, .04, -.18, .03]], w, 6); t.tube([[-.18, .04, .26, .045], [.2, .04, -.18, .03]], w, 6); const st = t.plain("#c9bd92"); for (let i = 1; i < 6; i++) { const u = i / 6; t.bar([-.14 + .34 * u, .04, -.22], [-.14 + .34 * u, .04, .26 - .44 * (u * .95 + .02) - .02], .011, .011, st, 4); } return true; }
    case "bell": case "silver bell": {
      const s = /silver/.test(n) ? t.steel("#c0c5c8", { roughness: .22, flatShading: false }) : t.plain("#8a5c38", { metalness: .5, roughness: .4 });
      const pr = [[.15, 0], [.135, .02], [.1, .08], [.085, .15], [.05, .19], [0, .2]].map(([r, y]) => new THREE.Vector2(r, y)); s.side = THREE.DoubleSide;
      add(new THREE.LatheGeometry(pr, 14), s, 0, .01, 0); add(t.Cy(.022, .028, .13, 7), t.wood("#3a2a1c"), 0, .26, 0); add(t.Sp(.032, 7, 5), t.wood("#3a2a1c"), 0, .33, 0);
      return true;
    }
    case "bugle": { const b = t.brass(); t.tube([[0, .04, -.3, .016], [0, .04, .12, .02], [0, .05, .22, .035], [0, .06, .28, .09]], b, 9); const l = t.ring(.075, .018, b, .075, .03, -.06); l.scale.set(1, 1, 1.7); t.rod(-.33, -.29, .03, b, { y: .04 }); return true; }
    case "drum": { const w = t.plain("#5a3526", { roughness: .8 }), sk = t.plain("#a3957a", { roughness: .9 }), r = t.plain("#8a7a55"); add(t.Cy(.2, .18, .24, 14), w, 0, .12, 0); add(t.Cy(.195, .195, .02, 14), sk, 0, .245, 0); for (const y of [.03, .225]) t.ring(y > .1 ? .2 : .185, .018, r, 0, y, 0); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU, b = (i + .5) / 10 * TAU; t.bar([Math.sin(a) * .2, .22, Math.cos(a) * .2], [Math.sin(b) * .188, .03, Math.cos(b) * .188], .009, .009, r, 4); t.bar([Math.sin(b) * .188, .03, Math.cos(b) * .188], [Math.sin(a + TAU / 10) * .2, .22, Math.cos(a + TAU / 10) * .2], .009, .009, r, 4); } return true; }
    case "pick-axe": pick(t, false); return true;
    case "grappling hook": { const s = t.iron(), r = t.plain("#7a6a48"); t.coil(.14, .022, 3, r); t.rod(-.02, .22, .026, s, { x: .05, y: .07 }); for (let i = 0; i < 3; i++) { const a = (i - 1) * .9; t.tube([[.05, .07, .22, .024], [.05 + Math.sin(a) * .12, .08, .27 + Math.cos(a) * .03, .02], [.05 + Math.sin(a) * .18, .08, .19, .006]], s, 5); } return true; }
    case "unicorn horn": { const iv = t.plain("#c9c2ac", { roughness: .35 }), g = t.plain("#9c937a", { roughness: .5 }); t.rod(-.26, .28, .055, iv, { r1: .006, y: .055, s: 9 }); for (let i = 0; i < 6; i++) { const u = i / 7, r = .055 - .049 * u; t.rod(-.24 + u * .52, -.22 + u * .52, r + .006, g, { y: .055 - .02 * u, s: 9 }).rotation.y = .25; } return true; }
  }
  return false;
}
/* two toothed jaws, open flat */
function beartrap(t, s) {
  t.add(t.B(.46, .03, .06), s, 0, .015, 0); t.add(t.Cy(.07, .07, .02, 10), t.iron(), 0, .04, 0);
  for (const sd of [-1, 1]) {
    const P = arcPts(8, 0, PI, (a) => [Math.cos(a) * .2, .03, sd * Math.sin(a) * .19, .02]); t.tube(P, s, 5);
    for (let i = 1; i < 8; i++) { const a = i / 8 * PI, c = t.add(t.Co(.025, .075, 4), t.steel("#8d9296"), Math.cos(a) * .185, .06, sd * Math.sin(a) * .175); c.rotation.x = -sd * .25; }
  }
  for (let i = 0; i < 4; i++) t.ring(.026, .01, s, .25 + i * .04, .012, .02 + (i % 2) * .02);
}

// ------------------------------------------------------------------ the dead
/* what a figure's surface is, however it's turned: its corners, and its bulk (each part's volume, spread over its
   own faces, so a tail or a wing counts for little). Exact: Box3.setFromObject measures a turned part by the corners
   of its box, and so thinks it reaches lower than it does */
function bulk(group, I) {
  group.updateMatrixWorld(true);
  const inv = I.matrixWorld.clone().invert(), M = new THREE.Matrix4(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), pts = [], tri = [];
  const walk = (m) => {
    if (!m.visible) return;
    if (m.isMesh) {
      const pa = m.geometry.attributes.position, X = m.geometry.index, n = X ? X.count : pa.count, t0 = tri.length; let vol = 0, area = 0;
      M.multiplyMatrices(inv, m.matrixWorld);
      for (let i = 0; i < n; i += 3) {
        const at = (v, j) => v.fromBufferAttribute(pa, X ? X.getX(i + j) : i + j).applyMatrix4(M);
        at(a, 0); at(b, 1); at(c, 2); pts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        const g = [(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3];
        b.sub(a); c.sub(a); const nx = b.y * c.z - b.z * c.y, ny = b.z * c.x - b.x * c.z, nz = b.x * c.y - b.y * c.x;
        vol += (a.x * nx + a.y * ny + a.z * nz) / 6; const ar = Math.hypot(nx, ny, nz) / 2; area += ar; tri.push([...g, ar]);
      }
      for (let i = t0; i < tri.length; i++) tri[i][3] *= Math.abs(vol) / (area || 1);
    }
    for (const ch of m.children) walk(ch);
  };
  walk(I);
  const E = new THREE.Euler(), el = (q, s) => { E.set(q.x, 0, q.z); M.makeRotationFromEuler(E); if (s) M.scale(s); return M.elements; };
  return {
    // the heights under which these shares of the bulk lie
    levels(q, shares, s) {
      const e = el(q, s), L = tri.map((t) => [e[1] * t[0] + e[5] * t[1] + e[9] * t[2], t[3]]).sort((x, y) => x[0] - y[0]), T = L.reduce((k, t) => k + t[1], 0);
      let k = 0, i = 0; return shares.map((sh) => { while (i < L.length - 1 && k + L[i][1] < T * sh) k += L[i++][1]; return L[i] ? L[i][0] : 0; });
    },
    box(q, s, gy) {
      const e = el(q, s), B = new THREE.Box3();
      for (let i = 0; i < pts.length; i += 3) { a.set(pts[i], pts[i + 1], pts[i + 2]).applyMatrix4(M); a.y *= gy; B.expandByPoint(a); }
      return B;
    },
  };
}
/* the body a species leaves: the same as it was alive, but for the long worm, whose length is drawn apart from its
   head (updateWorms) and has to be laid out as one */
export function corpsePlan(pl) {
  return pl.type !== "wormhead" ? pl : { ...pl, type: "serpent", o: { ...pl.o, r: pl.o.r * .85, segs: pl.o.r < .1 ? 5 : 6, taper: .04, mouth: true, noEyes: true, wave: .4 } };
}
/* A figure lies as its kind falls (parts.fall, the same as its death in the game, so the body it leaves is how it
   fell). Its eyes are out and nothing on it glows. Returns null if there's nothing to
   lay out, else its size, how it has turned (rot), and poseAt(u):
   u = 0 as it has just fallen, 1 at rest, drawn in and centred on its square. */
export function layCorpse(fig, plan, o) {
  const { C, rnd, limit = .95, side = rnd() < .5 ? -1 : 1 } = o, I = fig.inner, parts = fig.parts, S = plan.scale || 1;
  // the light goes out of it
  const out = new THREE.MeshStandardMaterial({ color: C("#14110f"), roughness: .6 });
  const dull = o.dull ? o.dull(out) : out;
  I.traverse((m) => {
    if (!m.isMesh) return;
    if (m.material.isMeshBasicMaterial) { if (m.geometry.type === "TorusGeometry" || m.material.transparent) m.visible = false; else m.material = dull; m.castShadow = false; }
  });
  for (const e of parts.eyes) e.visible = !!parts.big;
  const ash = C("#6a655d"); for (const m of fig.bodyMats) if (m.color) m.color.lerp(ash, .3);   // gone pale
  // it goes limp: what hangs, hangs
  const r = (a) => (rnd() - .5) * a; let fall = parts.fall || "topple";
  const person = !!(parts.torso || plan.type === "player" || plan.type === "biped") && parts.kind !== "quad";   // (a centaur has a torso too, but falls like a horse)
  if (fall === "drop" && person) fall = "topple";
  for (const g of parts.arms || []) if (g?.rotation) {
    const fo = g.userData.fore, sd = Math.sign(g.position.x);
    if (person && fall === "topple" && sd) { g.rotation.x = .12 + r(.35); g.rotation.z = sd * (.2 + rnd() * .8); if (fo) fo.rotation.x = -.1 - rnd() * .25; }   // flung out and fallen to the floor beside it, not reaching up
    else { g.rotation.x += -.5 + r(.9); g.rotation.z += r(.5); }
  }
  for (const g of parts.legs || []) if (g?.rotation) { g.rotation.x += .45 + r(.9); }
  for (const g of parts.heads || (parts.head ? [parts.head] : [])) if (g?.rotation && fall !== "slump") { g.rotation.x += .25 + r(.3); g.rotation.z += -side * .25 + r(.3); g.rotation.y += r(.6); }
  if (parts.tail?.rotation) parts.tail.rotation.x += r(.4);
  if (parts.torso && parts.kind === "quad") parts.torso.rotation.x += 1.15 + r(.4);   // a centaur's upper body lies on along the horse's, as a neck would
  if (parts.segs) parts.segs.forEach((g, i) => { g.position.x += Math.sin(i * .95 + side) * (.035 + .03 * rnd()) * Math.min(1, i / 2); });   // a long thing lies in a loose curve
  /* on its side, or if it stood upright, on its back; what flew drops, what has no legs slumps. What stood tall
     can't lie like that (a robe hanging in the air, a tail under its back): it lies whichever way is really flat */
  I.rotation.set(0, 0, 0); I.position.set(0, 0, 0); I.scale.setScalar(1); fig.group.scale.y = 1;
  const B = bulk(fig.group, I), BACK = { x: -1.45, z: side * .35 }, SIDE = { x: 0, z: side * 1.42 }, OVER = { x: 1.45, z: side * .25 };
  let rot = fall === "flip" ? { x: 0, z: side * PI * .92 } : fall === "drop" ? { x: 0, z: side * .5 } : fall === "slump" ? { x: 0, z: 0 } : person ? BACK : SIDE;
  if (fall === "topple") {
    const thick = (q) => { const L = B.levels(q, [.05, .95]); return L[1] - L[0]; };
    let best = thick(rot) * .8; for (const q of [BACK, SIDE, OVER]) if (q !== rot && (person || q !== OVER)) { const k = thick(q); if (k < best) { best = k; rot = q; } }
  }
  I.rotation.set(rot.x, 0, rot.z);
  if (fall === "slump") I.scale.set(S * 1.3, S * .25, S * 1.3); else I.scale.setScalar(S);
  const gy = fall === "slump" ? 1 : .82;   // heavy things lie low: a body settles under its own weight
  let box = B.box(rot, I.scale, gy);
  if (box.isEmpty()) return null;   // nothing but light (a yellow light, which leaves no corpse, but hallucination may show one)
  const len = Math.max(box.max.x - box.min.x, box.max.z - box.min.z), sc = Math.min(1, (S > 1.25 ? Math.max(limit, 1.2) : limit) / len);
  const s0 = I.scale.clone(); I.scale.multiplyScalar(sc); box = B.box(rot, I.scale, gy);
  /* it rests on its bulk: an arm, a tail or a wing it lies on is under it, and can't hold it up off the floor */
  const c = box.getCenter(new THREE.Vector3()), rest = B.levels(rot, [fall === "slump" ? .005 : fall === "topple" ? .06 : .02], I.scale)[0] * gy, h = box.max.y - rest;
  const end = { x: -c.x, y: -rest / gy, z: -c.z, s: I.scale.clone() }, start = { x: 0, y: fall === "drop" ? -.42 : 0, z: 0, s: s0 };
  // one mesh, its colours painted in (see-through flesh stays as it was made)
  const solid = [], gone = [];
  I.traverse((m) => { if (!m.isMesh) return; if (!m.visible) gone.push(m); else if (!m.material.transparent || m.material === dull) solid.push(m); });
  for (const m of gone) m.parent.remove(m);
  if (solid.length > 1 && o.paint) bake(I, solid, o.paint(), true);
  const poseAt = (u) => {
    const L = (p, q) => p + (q - p) * u;
    I.position.set(L(start.x, end.x), L(start.y, end.y), L(start.z, end.z)); I.scale.copy(start.s).lerp(end.s, u); fig.group.scale.y = L(1, gy);
  };
  poseAt(1);
  /* laid across the view, head to one side: seen from the south, a body lying away from you looks as if it stood,
     and so does a beast on its side with its legs toward you (it looks alive, and running): they lie away. By the spine, not the box: arms flung out can be wider than the body is long */
  const yaw = (fall === "topple" && (person || rot === SIDE) ? (person && rot === SIDE ? 0 : PI / 2 * side) : box.max.z - box.min.z > box.max.x - box.min.x ? PI / 2 * side : 0) + r(.8);
  return { poseAt, yaw, rot, fall, h, w: (box.max.x - box.min.x), d: (box.max.z - box.min.z), side };
}
