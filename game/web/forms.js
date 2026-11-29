// Shapes the creatures are carved from: nothing is a clean primitive. Every piece is lofted through
// uneven rings, so a body looks hewn rather than assembled. dwellers.js (people) and beasts.js (four legs)
// both build from these, plus the joints their limbs bend at.
import * as THREE from "./three.js";

const PI = Math.PI;

/* a small seeded random, so one species always gets the same chisel marks */
export function seeded(str) {
  let a = 2166136261;
  for (let i = 0; i < str.length; i++) a = Math.imul(a ^ str.charCodeAt(i), 16777619);
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

/* Detail: the same chisel at any size. A body is built at one size and scaled up for its species, so a giant
   built from the same seven sides and handful of rings as a hobbit got facets twice the size on screen: it
   looked low-resolution, not big. While a big body is built (withDetail, from mkFigure), every piece gets
   more sides and an extra ring between each pair, so its facets come out about the size of a small one's.
   Four-sided pieces stay four-sided: those are made things (golems), and square is their look. */
let DETAIL = 1;
export function withDetail(d, fn) { const was = DETAIL; DETAIL = d > 1.05 ? d : 1; try { return fn(); } finally { DETAIL = was; } }
const more = (sides) => (DETAIL > 1 && sides > 4 ? Math.round(sides * DETAIL) : sides);
const finer = (list, mid) => {   // a midpoint between each pair, so the rings come as close as the sides do
  if (DETAIL < 1.3 || list.length < 2) return list;
  const out = [];
  list.forEach((p, i) => { if (i) out.push(mid(list[i - 1], p)); out.push(p); });
  return out;
};
const midRing = (a, b) => { const m = {}; for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) m[key] = ((a[key] || 0) + (b[key] || 0)) / 2; return m; };
const midPt = (a, b) => a.map((v, i) => (v === undefined || b[i] === undefined ? v ?? b[i] : (v + b[i]) / 2));

const geoOf = (pos, idx) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
};

/* a solid lofted up through rings {y, x, z, rx, rz, jy}, bottom to top; arc [a0, a1] leaves it open */
export function loft(rings, sides, rnd, jit, arc) {
  sides = more(sides); rings = finer(rings, midRing);
  const pos = [], idx = [], open = !!arc, n = open ? sides + 1 : sides;
  for (const r of rings) for (let s = 0; s < n; s++) {
    const a = open ? arc[0] + (arc[1] - arc[0]) * s / sides : s / sides * PI * 2 + (r.rot || 0), j = 1 + (rnd() - .5) * jit * 2;
    pos.push((r.x || 0) + Math.sin(a) * r.rx * j, r.y + (rnd() - .5) * ((r.jy || 0) + jit * .25 * (r.rx + r.rz)), (r.z || 0) + Math.cos(a) * r.rz * j);
  }
  for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < sides; s++) {
    const s1 = open ? s + 1 : (s + 1) % sides, a = i * n + s, b = i * n + s1, c = (i + 1) * n + s, d = (i + 1) * n + s1;
    idx.push(a, b, c, b, d, c);
  }
  if (!open) {
    const cap = (ri, up) => {
      const r = rings[ri], ci = pos.length / 3; pos.push(r.x || 0, r.y, r.z || 0);
      for (let s = 0; s < sides; s++) { const a = ri * n + s, b = ri * n + (s + 1) % sides; up ? idx.push(ci, a, b) : idx.push(ci, b, a); }
    };
    if (rings[0].rx > 1e-4) cap(0, false);
    if (rings[rings.length - 1].rx > 1e-4) cap(rings.length - 1, true);
  }
  return geoOf(pos, idx);
}

/* a bent, tapering, uneven limb along points [x, y, z, r], base to tip (r 0 makes a point) */
export function lump(pts, sides, rnd, jit) {
  sides = more(sides); pts = finer(pts, midPt);
  const V = (p) => new THREE.Vector3(p[0], p[1], p[2]);
  const P = pts.map(V), pos = [], idx = [];
  let u = null;
  P.forEach((p, i) => {
    const t = (i === 0 ? P[1].clone().sub(P[0]) : i === P.length - 1 ? p.clone().sub(P[i - 1]) : P[i + 1].clone().sub(P[i - 1])).normalize();
    if (!u) { const ref = Math.abs(t.z) < .9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0); u = ref.clone().cross(t).normalize(); }
    else { u.sub(t.clone().multiplyScalar(u.dot(t))).normalize(); }   // carried along the bend, so it doesn't twist
    const v = t.clone().cross(u), r = pts[i][3];
    for (let s = 0; s < sides; s++) {
      const a = s / sides * PI * 2, j = r > 0 ? 1 + (rnd() - .5) * jit * 2 : 1;
      pos.push(p.x + (u.x * Math.cos(a) + v.x * Math.sin(a)) * r * j, p.y + (u.y * Math.cos(a) + v.y * Math.sin(a)) * r * j, p.z + (u.z * Math.cos(a) + v.z * Math.sin(a)) * r * j);
    }
  });
  for (let i = 0; i < P.length - 1; i++) for (let s = 0; s < sides; s++) {
    const a = i * sides + s, b = i * sides + (s + 1) % sides, c = (i + 1) * sides + s, d = (i + 1) * sides + (s + 1) % sides;
    idx.push(a, b, c, b, d, c);
  }
  const cap = (i, end) => {
    if (pts[i][3] <= 0) return;
    const ci = pos.length / 3; pos.push(P[i].x, P[i].y, P[i].z);
    for (let s = 0; s < sides; s++) { const a = i * sides + s, b = i * sides + (s + 1) % sides; end ? idx.push(ci, a, b) : idx.push(ci, b, a); }
  };
  cap(0, false); cap(P.length - 1, true);
  return geoOf(pos, idx);
}

/* a body along a midline path [x, y, z, w, h, hb]: w is the half-width (always sideways, so a bilateral
   body never twists), h the half-depth on the side the path turns away from (up, for a body lying along z;
   forward, for a neck rising), hb the other side (a deep chest, a hanging belly). w 0 makes a point. */
export function tube(pts, sides, rnd, jit) {
  sides = more(sides); pts = finer(pts, midPt);
  const P = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])), pos = [], idx = [], X = new THREE.Vector3(1, 0, 0);
  P.forEach((p, i) => {
    const t = (i === 0 ? P[1].clone().sub(P[0]) : i === P.length - 1 ? p.clone().sub(P[i - 1]) : P[i + 1].clone().sub(P[i - 1])).normalize();
    const sd = X.clone().sub(t.clone().multiplyScalar(X.dot(t))); if (sd.lengthSq() < 1e-6) sd.set(0, 0, 1); sd.normalize();
    const nn = t.clone().cross(sd), [, , , w, h, hb] = pts[i], H = h ?? w, HB = hb ?? H;
    for (let s = 0; s < sides; s++) {
      const a = s / sides * PI * 2, j = w > 0 ? 1 + (rnd() - .5) * jit * 2 : 1, c = Math.cos(a), sn = Math.sin(a);
      const rn = sn >= 0 ? H : HB;
      pos.push(p.x + (sd.x * c * w + nn.x * sn * rn) * j, p.y + (sd.y * c * w + nn.y * sn * rn) * j, p.z + (sd.z * c * w + nn.z * sn * rn) * j);
    }
  });
  for (let i = 0; i < P.length - 1; i++) for (let s = 0; s < sides; s++) {
    const a = i * sides + s, b = i * sides + (s + 1) % sides, c = (i + 1) * sides + s, d = (i + 1) * sides + (s + 1) % sides;
    idx.push(a, b, c, b, d, c);
  }
  const cap = (i, end) => {
    if (pts[i][3] <= 0) return;
    const ci = pos.length / 3; pos.push(P[i].x, P[i].y, P[i].z);
    for (let s = 0; s < sides; s++) { const a = i * sides + s, b = i * sides + (s + 1) % sides; end ? idx.push(ci, a, b) : idx.push(ci, b, a); }
  };
  cap(0, false); cap(P.length - 1, true);
  return geoOf(pos, idx);
}

/* a rough ball, to fill a joint so a bent limb shows no gap */
export function knob(r, rnd, sides) {
  return loft([{ y: -r * .95, rx: r * .25, rz: r * .25 }, { y: -r * .5, rx: r * .85, rz: r * .85 }, { y: r * .2, rx: r, rz: r }, { y: r * .8, rx: r * .6, rz: r * .6 }, { y: r, rx: 0, rz: 0 }], sides || 6, rnd, .06);
}

/* Ground shade: a figure darkens toward its feet, as if the floor took the light from under it. It is
   painted into the vertex colours (one figure, one pass) so it costs nothing per frame and reads at any
   pixel size; it keeps the eye on the head and shoulders and puts the weight on the floor. Every mesh
   that uses one of the figure's body materials gets the colours, so none goes black. */
export function groundShade(group, mats, deep) {
  const set = new Set(mats.filter((m) => m.isMeshStandardMaterial && !m.userData.clear && !m.userData.noShade));
  if (!set.size) return;
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert(), M = new THREE.Matrix4(), N = new THREE.Matrix3(), v = new THREE.Vector3(), n = new THREE.Vector3();
  let top = 0;
  const meshes = [];
  group.traverse((o) => { if (o.isMesh && set.has(o.material)) meshes.push(o); });
  for (const o of meshes) { M.multiplyMatrices(inv, o.matrixWorld); const pa = o.geometry.attributes.position; for (let i = 0; i < pa.count; i++) top = Math.max(top, v.fromBufferAttribute(pa, i).applyMatrix4(M).y); }
  if (top <= 0) return;
  const lo = deep ?? .5, sm = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  for (const o of meshes) {
    const g = o.geometry; if (g.attributes.color) continue;
    M.multiplyMatrices(inv, o.matrixWorld); N.getNormalMatrix(M);
    const pa = g.attributes.position, na = g.attributes.normal, col = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(M);
      const up = na ? n.fromBufferAttribute(na, i).applyMatrix3(N).normalize().y : 0;
      const h = sm(0, Math.min(.55, top * .62), v.y), s = (lo + (1 - lo) * h) * (.86 + .14 * (up * .5 + .5));
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = s;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  }
  for (const m of set) { m.vertexColors = true; m.needsUpdate = true; }
}
