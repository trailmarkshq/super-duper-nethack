// Skin: what a monster's surface does once its body is built (mkFigure, bodies.js). All of it is painted into the
// vertex colours or set on the materials once, when the body is made, so none of it costs anything per frame, none
// of it needs uvs (which would keep a figure's pieces from merging, merge.js), and none of it crawls as the body
// moves: at the game's pixel size a fine texture or a normal map turns to noise, so everything here is big shapes.
//
//   ground shade  darker toward the feet, as if the floor took the light from under it (what forms.js did alone)
//   creases       darker where the body folds in on itself or one part meets another: under the chin, the
//                 armpits, between the legs, round the eye sockets, where a leg leaves the body. It's what makes
//                 the pieces one creature rather than parts stuck together
//   coat          the species' markings, as big two-tone shapes that read at ten pixels tall: a jackal's dark
//                 saddle, a cat's stripes, a newt's spots, a snake's diamonds, a dog's patches, a spider's
//                 chevrons, the pale throat and belly most animals have
//   finish        what the skin is made of, which the lamp shows: wet (a slick moving glint), chitin (a hard
//                 clear coat), scale, fur (a soft bright rim, r187's sheen), dead (chalky, no shine at all)
//   thin parts    ears, wing membranes and fingertips let the lamp through, red, when it's behind them (the
//                 alpha of the vertex colour carries how thin; world3d's dissolve shader does the light)
import * as THREE from "./three.js";
import { seeded } from "./forms.js";

const sm = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const fract = (x) => x - Math.floor(x);
/* a small smooth 3D noise, seeded by the species, for patches and wobbling stripes */
function noise3(seed) {
  const h = (x, y, z) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453);
  return (x, y, z) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), fx = x - X, fy = y - Y, fz = z - Z;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
    const L = (a, b, t) => a + (b - a) * t;
    return L(L(L(h(X, Y, Z), h(X + 1, Y, Z), u), L(h(X, Y + 1, Z), h(X + 1, Y + 1, Z), u), v),
      L(L(h(X, Y, Z + 1), h(X + 1, Y, Z + 1), u), L(h(X, Y + 1, Z + 1), h(X + 1, Y + 1, Z + 1), u), v), w);
  };
}

/* ------------------------------------------------------------------ finishes
   rough: roughness; sheen/clear: r187 physical extras; trans: how much a thin part lets the lamp through; dull: pulled
   toward grey (the dead) */
const FIN = {
  skin:   { trans: 1 },
  fur:    { rough: 1, sheen: .3, trans: .75 },
  feather:{ rough: .95, sheen: .3, trans: .4 },
  wet:    { rough: .3, trans: .9 },
  scale:  { rough: .55, clear: .45, clearRough: .45, trans: .3 },
  chitin: { rough: .5, clear: 1, clearRough: .22, trans: .15, dark: .85 },
  dead:   { rough: 1, trans: 0, dull: .35 },
};

/* ------------------------------------------------------------------ coats
   Each pattern gives, for a point on the coat, how dark (d) and how pale (p) it is there, 0..1. U is the point in the
   body's own frame: x across (-1..1), y up (0 at the feet, 1 at the top), z along (0 the tail end, 1 the head end),
   n its normal, N a noise. pale: the colour the pale marks go toward; dark how dark the dark ones go. */
const band = (x, w) => sm(w, w * .45, Math.abs(fract(x) - .5) * 2);   // 1 in a stripe w wide (of 1), soft edged
const PAT = {
  /* pale beneath: the throat, chest and belly (nearly every animal; on its own for rats, bats, lizards) */
  belly: (U, n) => U.leg ? { p: 0 } : ({ p: sm(-.05, -.6, n.y) * sm(.75, .4, U.y) + sm(.35, .85, n.z) * sm(.62, .85, U.z) * sm(.2, .45, U.y) * sm(.75, .4, Math.abs(U.x)) * .8 }),
  /* a dark back, sharp along its lower edge (a jackal's black saddle), over a pale belly */
  saddle: (U, n, N) => { const b = PAT.belly(U, n); return { p: b.p, d: sm(-.2, .2, n.y + (N(U.x * 3, U.y * 3, U.z * 5) - .5) * .5) * sm(.08, .22, U.z) * sm(.97, .8, U.z) * sm(.3, .55, U.y) * (U.leg ? .5 : 1) }; },
  /* a pale front: the chest and throat of an ape or an owlbear standing up, or a fox's bib */
  bib: (U, n) => ({ p: Math.max(PAT.belly(U, n).p, sm(.35, .8, n.z) * sm(.45, .6, U.y) * sm(.92, .8, U.y) * sm(.55, .3, Math.abs(U.x))) }),
  /* stripes round the body, wobbling, on the back and flanks (a tabby, a tiger) */
  stripes: (U, n, N, a) => { const w = N(U.x * 2, U.y * 4, U.z * 3) - .5; return { p: PAT.belly(U, n).p, d: band(U.z * (a.n || 7) + U.y * .9 + Math.abs(U.x) * .5 + w * .7, a.w || .32) * sm(-.35, .1, n.y) * sm(.1, .3, U.y) }; },
  /* round spots on the back: a newt's, a jaguar's, a gecko's. pale: they're pale spots (a newt), else dark */
  spots: (U, n, N, a, P) => {
    const s = a.s || 10, x = P.x * s, y = P.y * s, z = P.z * s, X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    let best = 9;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const cx = X + i + N(X + i, Y + j, Z + k + 31) , cy = Y + j + N(X + i + 7, Y + j, Z + k), cz = Z + k + N(X + i, Y + j + 5, Z + k);
      if (N(X + i + 3, Y + j + 3, Z + k + 3) < (a.fill ?? .55)) best = Math.min(best, Math.hypot(x - cx, y - cy, z - cz));
    }
    const sp = sm(a.r || .38, (a.r || .38) * .6, best) * sm(-.3, .2, n.y) * sm(.05, .2, U.y);
    return a.pale ? { p: Math.max(sp, PAT.belly(U, n).p * .7) } : { d: sp, p: PAT.belly(U, n).p };
  },
  /* pale patches anywhere (a dog that's somebody's: piebald), low and irregular */
  patches: (U, n, N, a, P) => ({ p: sm(.56, .62, N(P.x * 9 + 3, P.y * 9, P.z * 9)) * (a.k ?? 1) }),
  /* rings all the way round (a coral snake, a centipede's segments, a bee) */
  bands: (U, n, N, a) => ({ d: band(U.z * (a.n || 9), a.w || .4), p: a.belly ? PAT.belly(U, n).p : 0 }),
  /* diamonds down the back of a snake, pale between */
  diamonds: (U, n, N, a) => { const f = Math.abs(fract(U.z * (a.n || 11)) - .5) * 2, dm = sm(.12, .05, Math.abs(U.x) * 1.6 - (1 - f) * .55) * sm(-.1, .35, n.y); return { d: dm, p: PAT.belly(U, n).p }; },
  /* chevrons on a spider's abdomen, pale, pointing forward (the back half of it, on top) */
  chevrons: (U, n, N, a) => ({ p: band(U.z * 5 + Math.abs(U.x) * 2.2, .28) * sm(.5, .3, U.z) * sm(.2, .6, n.y) * sm(.6, .3, Math.abs(U.x)) }),
  /* pale lower legs (a pony's socks) and a blaze down the face, over the belly */
  socks: (U, n) => ({ p: Math.max(PAT.belly(U, n).p, U.leg ? sm(.26, .16, U.y) * .9 : 0, sm(.85, .95, U.z) * sm(.3, .1, Math.abs(U.x)) * sm(.4, .8, n.z) * sm(.5, .7, U.y)) }),
};

/* the species' coat and finish. name: NetHack's; cls its letter; type and o the body plan's */
export function coatOf(name, cls, type, o) {
  const N = (re) => re.test(name);
  let fin = "skin", pat = null, a = {};
  switch (cls) {
    case "d":
      fin = "fur";
      if (N(/jackal|coyote/)) { pat = "saddle"; a = { dark: .32 }; }
      else if (N(/fox/)) { pat = "bib"; a = { pale: "#e8dccb" }; }
      else if (N(/wolf|warg|werewolf|wolf/)) { pat = "saddle"; a = { dark: .7 }; }
      else if (N(/dog|dingo/)) { pat = N(/large/) ? "saddle" : "patches"; a = { pale: "#e2d8c6", dark: .7 }; }
      else pat = "belly";
      break;
    case "f":
      fin = "fur";
      if (N(/tiger/)) { pat = "stripes"; a = { n: 8, w: .32, dark: .2 }; }
      else if (N(/jaguar|lynx/)) { pat = "spots"; a = { s: 16, r: .3, fill: .6, dark: .45 }; }
      else if (N(/panther/)) pat = null;
      else { pat = "stripes"; a = { n: 7, w: .36, dark: .62 }; }   // a tabby
      break;
    case "r": fin = "fur"; pat = "belly"; break;
    case "u": fin = "fur"; pat = N(/pony/) ? "socks" : "belly"; break;
    case "q": fin = "fur"; pat = N(/rothe/) ? "saddle" : "belly"; a = { dark: .65 }; break;
    case "Y": fin = "fur"; pat = N(/yeti|sasquatch/) ? null : "bib"; break;
    case "B": fin = type === "bat" || N(/bat/) ? "fur" : "feather"; pat = "belly"; break;
    case ":":
      if (N(/newt/)) { fin = "wet"; pat = "spots"; a = { s: 22, r: .32, fill: .45, pale: "#d89a3a", flank: .8 }; }
      else if (N(/crocodile/)) { fin = "scale"; pat = "bands"; a = { n: 7, w: .3, belly: true, dark: .6 }; }
      else if (N(/gecko/)) { fin = "scale"; pat = "spots"; a = { s: 18, r: .34, fill: .5, pale: "#c8b98e", flank: .85 }; }
      else { fin = "scale"; pat = "bands"; a = { n: 6, w: .28, belly: true, dark: .7, flank: .85 }; }   // (flank: a lizard's pale edge low along its sides, so it parts from the floor it lies on)
      break;
    case "S":
      fin = "scale";
      if (N(/cobra/)) { pat = "belly"; }
      else if (N(/python/)) { pat = "spots"; a = { s: 9, r: .45, fill: .7, dark: .5 }; }
      else if (N(/water moccasin/)) { pat = "bands"; a = { n: 10, w: .4, dark: .6 }; }
      else { pat = "diamonds"; a = { n: 12, dark: .5 }; }
      break;
    case "s":
      fin = "chitin";
      if (N(/spider/)) { pat = "chevrons"; a = { pale: "#b3a58a" }; }
      else if (N(/centipede/)) { pat = "bands"; a = { n: 12, w: .35, dark: .6 }; }
      break;
    case "a": fin = "chitin"; if (N(/killer bee|queen bee/)) { pat = "bands"; a = { n: 5, w: .45, dark: .4 }; } break;
    case "x": fin = "chitin"; break;
    case "D": fin = "scale"; pat = "belly"; a = { pale: "#cdbf9a" }; break;
    case "N": fin = "scale"; pat = "belly"; break;
    case "w": fin = "wet"; pat = "bands"; a = { n: 14, w: .2, dark: .8 }; break;
    case ";": fin = "wet"; pat = "belly"; break;
    case "F": fin = "dead"; break;
    case "Z": case "M": case "V": fin = "dead"; break;
    case "L": fin = "dead"; break;
  }
  return { fin, pat, a };
}

/* ------------------------------------------------------------------ the pass
   group: the figure, built (bodies.js mkFigure); mats its body materials; parts its parts; o the plan's options.
   ctx.dissolve wraps a material that replaces another (a coat that becomes a physical one). Returns nothing: the
   geometry gets a 4-wide colour (rgb the paint, a = 1 - how much light comes through) and the materials vertexColors. */
const KEPT = new Map();   // ck -> the colours worked out for that body, mesh by mesh
export function paintSkin(ctx, fig, o, ck) {
  const { group, bodyMats, parts } = fig;
  const set = new Set(bodyMats.filter((m) => m.isMeshStandardMaterial && !m.userData.clear && !m.userData.noShade));
  if (!set.size) return;
  const plain = !!o.plain, coat = (!plain && o.coat) || { fin: "skin", pat: null, a: {} }, fin = FIN[coat.fin] || FIN.skin, deep = o.shadeK ?? parts.shadeK ?? .5;
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert(), M = new THREE.Matrix4(), Nm = new THREE.Matrix3(), v = new THREE.Vector3(), nv = new THREE.Vector3();
  /* every opaque mesh is something that shades its neighbours; the body's own are the ones painted */
  const recv = [], occ = [];
  group.traverse((m) => {
    if (!m.isMesh || !m.geometry?.attributes.position || m.material.transparent || !m.visible) return;
    occ.push(m); if (set.has(m.material)) recv.push(m);
  });
  /* all their points and normals in the figure's frame */
  let n = 0; for (const m of occ) n += m.geometry.attributes.position.count;
  const PX = new Float32Array(n * 3), NX = new Float32Array(n * 3), OWN = new Int32Array(n), base = new Map();
  let top = 0, at = 0;
  occ.forEach((m, mi) => {
    M.multiplyMatrices(inv, m.matrixWorld); Nm.getNormalMatrix(M);
    const g = m.geometry, pa = g.attributes.position, na = g.attributes.normal; base.set(m, at);
    for (let i = 0; i < pa.count; i++, at++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(M); PX[at * 3] = v.x; PX[at * 3 + 1] = v.y; PX[at * 3 + 2] = v.z;
      if (na) { nv.fromBufferAttribute(na, i).applyMatrix3(Nm).normalize(); NX[at * 3] = nv.x; NX[at * 3 + 1] = nv.y; NX[at * 3 + 2] = nv.z; }
      OWN[at] = mi;
      if (set.has(m.material)) top = Math.max(top, v.y);
    }
  });
  if (top <= 0) return;
  /* the coat: the commonest of the body's materials (not cloth) */
  const count = new Map(); for (const m of recv) count.set(m.material, (count.get(m.material) || 0) + m.geometry.attributes.position.count);
  let coatM = null, cn = 0; for (const [m, c] of count) if (c > cn && !(m.isMeshPhysicalMaterial && m.sheen > 0)) { coatM = m; cn = c; }
  const kept = ck && KEPT.get(ck);
  if (kept && kept.length === recv.length && recv.every((m, i) => kept[i] === null || kept[i].length === m.geometry.attributes.position.count * 4)) {
    recv.forEach((m, i) => { if (kept[i] && !(m.geometry.attributes.color?.itemSize === 4)) m.geometry.setAttribute("color", new THREE.BufferAttribute(kept[i], 4)); });
    for (const m of set) { m.vertexColors = true; m.needsUpdate = true; }
    if (coatM && !plain) finish(ctx, fig, coatM, coat.fin, fin);
    return;
  }
  /* a grid of them, R across, to find each one's neighbours */
  const R = Math.min(.09, Math.max(.022, top * .085)), inR = 1 / R, cells = new Map();
  const key = (x, y, z) => ((Math.floor(x * inR) + 512) * 1024 + (Math.floor(y * inR) + 512)) * 1024 + (Math.floor(z * inR) + 512);
  for (let i = 0; i < n; i++) { const kk = key(PX[i * 3], PX[i * 3 + 1], PX[i * 3 + 2]); let c = cells.get(kk); if (!c) cells.set(kk, (c = [])); c.push(i); }
  const thinMax = .014 * Math.max(.5, top / .8);   // (an ear's edge, a wing; not a leg)
  /* creases: of the points near this one, how many lie out in front of it (over its surface, not behind it). On an
     open, rounded surface none do; in a fold, or where one part comes out of another, many do. thin: how close the
     surface's other side is, straight through */
  const crease = (i, out) => {
    const px = PX[i * 3], py = PX[i * 3 + 1], pz = PX[i * 3 + 2], nx = NX[i * 3], ny = NX[i * 3 + 1], nz = NX[i * 3 + 2];
    const cx = Math.floor(px * inR), cy = Math.floor(py * inR), cz = Math.floor(pz * inR);
    let sw = 0, so = 0, th = 9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const L = cells.get(((cx + a + 512) * 1024 + (cy + b + 512)) * 1024 + (cz + c + 512)); if (!L) continue;
      for (const j of L) {
        if (j === i) continue;
        const dx = PX[j * 3] - px, dy = PX[j * 3 + 1] - py, dz = PX[j * 3 + 2] - pz, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > R * R || d2 < 1e-10) continue;
        const d = Math.sqrt(d2), w = (1 - d / R) ** 2, h = (dx * nx + dy * ny + dz * nz) / d;
        sw += w; so += w * Math.max(0, h - .2);
        if (h < -.6 && NX[j * 3] * nx + NX[j * 3 + 1] * ny + NX[j * 3 + 2] * nz < -.3) th = Math.min(th, -h * d);   // straight behind, facing the other way
      }
    }
    out[0] = sw > 0 ? so / sw : 0; out[1] = th;
  };
  /* the coat's own frame, from the extent of the coat material */
  const humanoid = parts.kind === "humanoid";
  const PATF = coat.pat && (!humanoid || coat.pat === "bib") ? PAT[coat.pat] : null, ca = coat.a || {}, Nz = noise3(seeded(coat.pat || "x")() * 100);
  let x0 = 9, x1 = -9, y0 = 9, y1 = -9, z0 = 9, z1 = -9;
  for (const m of recv) if (m.material === coatM) { const b = base.get(m); for (let i = 0; i < m.geometry.attributes.position.count; i++) { const q = (b + i) * 3; x0 = Math.min(x0, PX[q]); x1 = Math.max(x1, PX[q]); y0 = Math.min(y0, PX[q + 1]); y1 = Math.max(y1, PX[q + 1]); z0 = Math.min(z0, PX[q + 2]); z1 = Math.max(z1, PX[q + 2]); } }
  const hx = Math.max(1e-3, (x1 - x0) / 2), cxm = (x0 + x1) / 2, U = { x: 0, y: 0, z: 0 }, P = { x: 0, y: 0, z: 0 }, Nn = { x: 0, y: 0, z: 0 };
  /* the coat's two colours, as multipliers of its own */
  let paleMul = [1.6, 1.5, 1.35], darkMul = [ca.dark ?? .55, (ca.dark ?? .55) * .96, (ca.dark ?? .55) * .92];
  if (coatM) {
    const c = coatM.color, pale = ctx.C(ca.pale || "#cbbfaa"), lc = c.clone().lerp(pale, .3);
    paleMul = [lc.r / Math.max(.004, c.r), lc.g / Math.max(.004, c.g), lc.b / Math.max(.004, c.b)].map((x) => Math.min(1.9, Math.max(1, x)));
  }
  const legOf = new Set(); for (const L of parts.legs || []) L.traverse?.((x) => { if (x.isMesh) legOf.add(x); });
  const trans = fin.trans, tmp = [0, 0], keep = [];
  for (const m of recv) {
    const g = m.geometry; if (g.attributes.color && g.attributes.color.itemSize === 4) { keep.push(null); continue; }   // (one geometry shared by two meshes: painted once)
    const b = base.get(m), cnt = g.attributes.position.count, col = new Float32Array(cnt * 4), old = g.attributes.color;
    /* (not the rims and lids round the eyes: thin, but a lamp coming through them reads as red eyes) */
    const eyeBit = g.type === "TorusGeometry" || g.type === "SphereGeometry";
    const isCoat = m.material === coatM, lets = trans > 0 && !eyeBit && (isCoat || (humanoid && m.material.roughness >= .75 && !m.material.isMeshPhysicalMaterial)), sheet = !!g.userData.thin;
    for (let i = 0; i < cnt; i++) {
      const q = b + i, x = PX[q * 3], y = PX[q * 3 + 1], z = PX[q * 3 + 2], ny = NX[q * 3 + 1];
      const hgt = sm(0, Math.min(.55, top * .62), y);
      let s = (deep + (1 - deep) * hgt) * (.86 + .14 * (ny * .5 + .5));   // the ground shade (as forms.js had it)
      if (!plain) { crease(q, tmp); s *= 1 - .5 * sm(.04, .42, tmp[0]); } else tmp[1] = 9;   // the creases
      let r = s, gg = s, bb = s;
      if (PATF && isCoat) {
        U.leg = legOf.has(m); U.x = (x - cxm) / hx; U.y = (y - y0) / Math.max(1e-3, y1 - y0); U.z = (z - z0) / Math.max(1e-3, z1 - z0);
        P.x = x; P.y = y; P.z = z; Nn.x = NX[q * 3]; Nn.y = ny; Nn.z = NX[q * 3 + 2];
        const k = PATF(U, Nn, Nz, ca, P);
        if (ca.flank && !U.leg) k.p = Math.max(k.p || 0, ca.flank * sm(.2, -.02, ny) * sm(-.62, -.34, ny));   // pale low along the sides
        const d = Math.min(1, k.d || 0), p = Math.min(1, k.p || 0) * (1 - d);
        r *= (1 + (darkMul[0] - 1) * d) * (1 + (paleMul[0] - 1) * p); gg *= (1 + (darkMul[1] - 1) * d) * (1 + (paleMul[1] - 1) * p); bb *= (1 + (darkMul[2] - 1) * d) * (1 + (paleMul[2] - 1) * p);
      }
      if (old) { const o3 = old.itemSize; r *= old.array[i * o3]; gg *= old.array[i * o3 + 1]; bb *= old.array[i * o3 + 2]; }
      const thin = !lets || plain ? 0 : sheet ? 1 : sm(thinMax, thinMax * .3, tmp[1]);
      col[i * 4] = r; col[i * 4 + 1] = gg; col[i * 4 + 2] = bb; col[i * 4 + 3] = 1 - thin * trans;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 4)); keep.push(col);
  }
  if (ck) KEPT.set(ck, keep);
  for (const m of set) { m.vertexColors = true; m.needsUpdate = true; }
  if (coatM && !plain) finish(ctx, fig, coatM, coat.fin, fin);
}

/* the coat's material made of what the species is made of; a physical one (sheen, a clear coat) replaces it */
function finish(ctx, fig, m, name, F) {
  if (F.rough !== undefined) m.roughness = F.rough;
  if (F.dull) { const l = m.color.r * .3 + m.color.g * .55 + m.color.b * .15; m.color.lerp(new THREE.Color(l, l, l * .96), F.dull); }
  if (F.dark) m.color.multiplyScalar(F.dark);
  if (!F.sheen && !F.clear) return;
  const p = new THREE.MeshPhysicalMaterial({ color: m.color.clone(), roughness: m.roughness, metalness: m.metalness, flatShading: m.flatShading, vertexColors: true, side: m.side });
  if (F.sheen) { p.sheen = F.sheen; p.sheenRoughness = .45; p.sheenColor = m.color.clone().lerp(new THREE.Color(1, 1, 1), .15).multiplyScalar(1.15); }
  if (F.clear) { p.clearcoat = F.clear; p.clearcoatRoughness = F.clearRough ?? .3; }
  p.userData = Object.assign({}, m.userData);
  ctx.dissolve(p, "uni", fig.uSelf);
  fig.group.traverse((o) => { if (o.material === m) o.material = p; });
  const i = fig.bodyMats.indexOf(m); if (i >= 0) fig.bodyMats[i] = p;
  m.dispose();
}

/* ------------------------------------------------------------------ thin parts, in the shader
   The vertex colour's alpha says how much of the lamp a point lets through (1 - a). Where a light is behind it (on
   the far side of the surface, or straight beyond it as you look) the point glows with that light, reddened, as an
   ear does held up to a lamp. Opaque materials don't use alpha otherwise; it's put back to 1 here. For world3d's
   dissolve() (its body materials) and, on its own, the preview pages (thinOnly). */
/* A creature's own white balance. The lamp is a deep orange (linear 1, .47, .13), and lit by it alone every body
   came out the same copper whatever its colour: a grey wolf, a brown rothe and a blue ant all one hue. On bodies,
   each light's colour is pushed part of the way to white, keeping its brightness (WBK: 0 none, 1 white), so the
   room stays lamplit while what's in it keeps its own colours. Per light, so a cool fixture doesn't turn them blue. */
export const WBK = { value: .6 };
export function thinPatch(sh) {
  sh.uniforms.uWBk = WBK;
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", "#include <common>\nuniform float uWBk;\nvec3 wb_(vec3 c){ float l=dot(c,vec3(0.2126,0.7152,0.0722)); return c*pow(vec3(l)/max(c,vec3(l*0.02+1e-5)),vec3(uWBk)); }")
    .replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replace("getPointLightInfo( pointLight, geometryPosition, directLight );", "getPointLightInfo( pointLight, geometryPosition, directLight ); directLight.color = wb_( directLight.color );"))
    .replace("#include <color_fragment>", `#include <color_fragment>
      #ifdef USE_COLOR_ALPHA
        float thin_ = 1.0 - vColor.a; diffuseColor.a /= max(vColor.a, 0.001);
      #endif`)
    .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
      #if defined( USE_COLOR_ALPHA ) && NUM_POINT_LIGHTS > 0
        if (thin_ > 0.001) { vec3 tr_ = vec3(0.0);
          for (int i_ = 0; i_ < NUM_POINT_LIGHTS; i_++) {
            vec3 lv_ = pointLights[i_].position - geometryPosition; float ld_ = length(lv_); vec3 L_ = lv_ / max(ld_, 1e-4);
            float at_ = getDistanceAttenuation(ld_, pointLights[i_].distance, pointLights[i_].decay);
            tr_ += wb_(pointLights[i_].color) * at_ * (0.6 * clamp(dot(-geometryNormal, L_), 0.0, 1.0) + 0.9 * pow(clamp(dot(geometryViewDir, -L_), 0.0, 1.0), 3.0));
          }
          reflectedLight.directDiffuse += tr_ * thin_ * diffuseColor.rgb * vec3(1.7, 0.55, 0.35);
        }
      #endif`);
}
export function thinOnly(m) {
  if (!m.isMeshStandardMaterial) return m;
  m.onBeforeCompile = thinPatch; m.customProgramCacheKey = () => "thin";
  return m;
}
