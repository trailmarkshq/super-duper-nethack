// Long bodies as one carved skin over a row of joints: a snake, an eel, a worm, a naga's coils, a crocodile's back and
// tail. They were a string of separate balls ("pearls on a string", 2026-12-02); now the skin is one piece, lofted
// through uneven rings like every other body (forms.js), and each ring follows the joints either side of it, so the
// body bends smoothly wherever they turn it.
//
// The body is built lying straight along z, its front (s = 0, the snout) toward +z and its end (s = 1, the tail's
// tip) toward -z, and is posed every frame by spinePose: a heading and a pitch for each point along it, the body
// laid out from the front back along them, so it keeps its length however it bends.
//
// The joints are plain groups, the figure's own (as merge.js skinFigure uses them): anything hung on one (an eye, a
// leg, a scute, the hood) goes where that joint goes, and is merged with its like by the figure's skinning as usual.
import * as THREE from "./three.js";

const PI = Math.PI;
const sm = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
export { sm as spineSm };

/* o: L length, r the body's half-width at its widest, prof(s) -> [w, h, hb] (half-width, half-depth above and below
   its line, all times r), sh: where the head's joint is (everything in front of it is the head, and moves as one),
   nb joints, nr rings, sides, jit (the chisel), zf where the front is, lift: how high its line is off the floor
   (default: its belly on it), m the material, rnd. Returns the spine: { bones, sb (each joint's s), L, zf, at(s) } */
export function spineBody(k, o) {
  const { inner } = k, L = o.L, R = o.r, nb = o.nb || 12, sh = o.sh ?? .1, sides = o.sides || 8, jit = o.jit ?? .05, zf = o.zf ?? L / 2, rnd = o.rnd;
  const bones = [], sb = [];
  for (let i = 0; i < nb; i++) {
    const s = sh + (1 - sh) * Math.pow(i / (nb - 1), o.bunch || 1);   // (bunch > 1: closer together toward the front)
    const g = new THREE.Group(); g.rotation.order = "YXZ"; g.position.set(0, 0, zf - s * L); inner.add(g);
    bones.push(g); sb.push(s);
  }
  // the rings: closer together over the head, where the shape changes fastest
  const nr = o.nr || 34, S = [];
  for (let j = 0; j <= nr; j++) { const u = j / nr; S.push(u < .2 ? u * .6 : .12 + (u - .2) * 1.1); }
  const sMax = S[S.length - 1]; for (let j = 0; j < S.length; j++) S[j] /= sMax;
  const pos = [], idx = [], sI = [], sW = [];
  const lineY = (s) => { const [, , hb] = o.prof(s); return (o.lift ?? 0) + hb * R; };
  const weigh = (s) => {
    if (s <= sb[0]) return [0, 0, 1, 0];
    for (let i = 0; i < nb - 1; i++) if (s <= sb[i + 1]) { const f = (s - sb[i]) / (sb[i + 1] - sb[i]); return [i, i + 1, 1 - f, f]; }
    return [nb - 1, nb - 1, 1, 0];
  };
  for (const s of S) {
    const [w, h, hb] = o.prof(s), cy = o.lineY ? o.lineY(s) : lineY(s), z = zf - s * L, [i0, i1, w0, w1] = weigh(s);
    for (let q = 0; q < sides; q++) {
      const a = q / sides * PI * 2, c = Math.cos(a), sn = Math.sin(a), j = w > 0 ? 1 + (rnd() - .5) * jit * 2 : 1;
      const belly = sn < 0 ? hb * (o.flatBelly ? Math.pow(Math.abs(sn), .55) / Math.abs(sn || 1) : 1) : h;   // a flat belly: the lower half squared off
      pos.push(c * w * R * j, cy + sn * belly * R * j, z + (rnd() - .5) * jit * R * .5);
      sI.push(i0, i1, 0, 0); sW.push(w0, w1, 0, 0);
    }
  }
  for (let j = 0; j < S.length - 1; j++) for (let q = 0; q < sides; q++) {
    const a = j * sides + q, b = j * sides + (q + 1) % sides, c = (j + 1) * sides + q, d = (j + 1) * sides + (q + 1) % sides;
    idx.push(a, c, b, b, c, d);
  }
  const cap = (j, end) => {
    const s = S[j], [w] = o.prof(s); if (w <= 1e-4) return;
    const ci = pos.length / 3, [i0, i1, w0, w1] = weigh(s); pos.push(0, o.lineY ? o.lineY(s) : lineY(s), zf - s * L); sI.push(i0, i1, 0, 0); sW.push(w0, w1, 0, 0);
    for (let q = 0; q < sides; q++) { const a = j * sides + q, b = j * sides + (q + 1) % sides; end ? idx.push(ci, b, a) : idx.push(ci, a, b); }
  };
  cap(0, false); cap(S.length - 1, true);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(sI, 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sW, 4));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mesh = new THREE.SkinnedMesh(geo, o.m);
  mesh.castShadow = true; mesh.receiveShadow = true;
  inner.add(mesh); inner.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld);
  geo.computeBoundingSphere(); mesh.boundingSphere = geo.boundingSphere.clone(); mesh.boundingSphere.radius += L * .3;   // (room for it to curl)
  const sp = { bones, sb, L, zf, R, prof: o.prof, lineY: o.lineY || lineY, mesh };
  /* the joint for a point s along it, and where that point is from the joint (at the body's line, height y0) */
  sp.at = (s) => { let i = 0; while (i < nb - 1 && sb[i + 1] <= s) i++; if (s > sb[i] && i < nb - 1 && s - sb[i] > sb[i + 1] - s) i++; return [bones[i], (sb[i] - s) * L]; };
  return sp;
}

/* Lays the body along a heading th(s) (about the upright; 0 is straight ahead) and a pitch ph(s) (up from the floor)
   for each point s. The head's joint stays where it was built, the rest follows back from it, each joint its own
   distance behind the one before; then the whole is lowered so what lies flat lies on the floor, and moved across
   by `centre` of its average sideways offset (0: the head stays put, 1: the body's middle does). */
export function spinePose(sp, th, ph, centre = 0) {
  const { bones, sb, L } = sp, n = bones.length;
  let x = 0, y = 0, z = sp.zf - sb[0] * L, mx = 0;
  const P = [[x, y, z]];
  for (let i = 1; i < n; i++) {
    const s = (sb[i - 1] + sb[i]) / 2, a = th(s), b = ph ? ph(s) : 0, d = (sb[i] - sb[i - 1]) * L, cb = Math.cos(b);
    x -= Math.sin(a) * cb * d; y -= Math.sin(b) * d; z -= Math.cos(a) * cb * d;
    P.push([x, y, z]); mx += x;
  }
  const floor = y, off = centre * mx / Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    const g = bones[i];
    g.position.set(P[i][0] - off, P[i][1] - floor, P[i][2]);
    g.rotation.set(ph ? -ph(sb[i]) : 0, th(sb[i]), 0);
  }
}
