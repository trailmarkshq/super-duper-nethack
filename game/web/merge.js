/* Fewer draw calls for things built from many little parts. A door is a dozen planks and its ironwork, a well-head
   forty stones, a figure thirty pieces, and each part was its own mesh: its own draw call in every view, and six
   more for every bounce-light probe that sees it. Minetown's doors and wells alone came to most of what was drawn.

   mergeStatic(root, live) puts together, under each parent, the sibling meshes that share a material (and their
   shadow flags, draw order and vertex layout) into one mesh, in that parent's frame. So whatever moves as a group
   (a door's leaf on its pivot, a figure's forearm at its elbow) still moves: its parts are merged with each other,
   never with what's outside it. Left as they are:
   - anything in `live`: parts something else holds and moves or changes on its own (a well's falling drip, a
     tree's fruit, the eyes whose colour follows alignment),
   - instanced, skinned, morphing or hidden meshes, ones with their own render hooks or children, mirrored ones
     (their faces would turn inside out),
   - lone meshes (nothing to gain).
   The vertex layout is part of the key, so a merged mesh compiles to the same shader program as its parts did:
   no new compiles in play. */
import * as THREE from "./three.js";

const _m = new THREE.Matrix4();

function layout(g) {
  const a = g.attributes, ks = Object.keys(a).sort();
  return ks.map((k) => `${k}${a[k].itemSize}${a[k].normalized ? "n" : ""}`).join(",");
}

function mergeable(o, live) {
  if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.visible || live.has(o)) return false;
  if (o.children.length || Array.isArray(o.material) || o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  const g = o.geometry; if (!g || g.morphAttributes?.position || !g.attributes.position) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  for (const k in g.attributes) if (g.attributes[k].isInterleavedBufferAttribute) return false;
  o.updateMatrix();
  return o.matrix.determinant() > 0;
}

/* the parts as one geometry in their parent's frame */
function mergeGeos(meshes) {
  const geos = meshes.map((m) => { const g = m.geometry.clone(); g.applyMatrix4(_m.copy(m.matrix)); return g; });
  let nv = 0, ni = 0;
  for (const g of geos) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  for (const k of Object.keys(geos[0].attributes)) {
    const a0 = geos[0].attributes[k], arr = new a0.array.constructor(nv * a0.itemSize);
    let off = 0; for (const g of geos) { arr.set(g.attributes[k].array, off); off += g.attributes[k].array.length; }
    out.setAttribute(k, new THREE.BufferAttribute(arr, a0.itemSize, a0.normalized));
  }
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let io = 0, vo = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    if (g.index) { const s = g.index.array; for (let q = 0; q < s.length; q++) idx[io++] = s[q] + vo; }
    else for (let q = 0; q < n; q++) idx[io++] = q + vo;
    vo += n; g.dispose();
  }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
}

/* returns how many meshes were taken away */
export function mergeStatic(root, live = new Set()) {
  let saved = 0;
  const parents = []; root.traverse((o) => { if (o.children.length > 1) parents.push(o); });
  for (const par of parents) {
    const buckets = new Map();
    for (const o of par.children) {
      if (!mergeable(o, live)) continue;
      const k = `${o.material.uuid}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${o.renderOrder}|${o.layers.mask}|${o.frustumCulled ? 1 : 0}|${o.geometry.index ? "i" : "n"}|${layout(o.geometry)}`;
      let b = buckets.get(k); if (!b) buckets.set(k, b = []); b.push(o);
    }
    for (const b of buckets.values()) {
      if (b.length < 2) continue;
      const m = new THREE.Mesh(mergeGeos(b), b[0].material);
      m.castShadow = b[0].castShadow; m.receiveShadow = b[0].receiveShadow; m.renderOrder = b[0].renderOrder;
      m.layers.mask = b[0].layers.mask; m.frustumCulled = b[0].frustumCulled; m.userData.merged = b.length;
      const at = par.children.indexOf(b[0]);
      for (const o of b) { par.remove(o); o.geometry.dispose(); }
      par.children.splice(Math.min(at, par.children.length), 0, m); m.parent = par;
      saved += b.length - 1;
    }
  }
  return saved;
}

/* the Object3Ds an object's own bookkeeping holds (a prop's or a figure's fields, a few levels down): those are
   the parts something reaches for later, so they stay as they are */
export function heldParts(obj, skip, depth = 3, out = new Set(), seen = new Set()) {
  if (!obj || typeof obj !== "object" || seen.has(obj) || depth < 0) return out;
  seen.add(obj);
  if (obj.isObject3D) { if (obj !== skip) out.add(obj); return out; }
  if (ArrayBuffer.isView(obj) || obj.isMaterial || obj.isBufferGeometry || obj.isTexture) return out;
  const vals = obj instanceof Map || obj instanceof Set ? [...obj.values()] : Array.isArray(obj) ? obj : Object.values(obj);
  for (const v of vals) if (v && typeof v === "object") heldParts(v, skip, depth - 1, out, seen);
  return out;
}

/* the parts an animation moves on its own: run the tick at a few times and see what changed (where it is, how
   it's turned or scaled, whether it shows, its vertices) */
export function movedParts(root, tick, times = [0, .23, .71, 1.37, 2.9, 4.4, 6.1]) {
  const out = new Set(); if (!tick) return out;
  const snap = () => { const s = new Map(); root.traverse((o) => { if (o.isMesh) s.set(o, [o.position.x, o.position.y, o.position.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w, o.scale.x, o.scale.y, o.scale.z, o.visible ? 1 : 0, o.geometry?.attributes.position?.version ?? 0].join()); }); return s; };
  let a = snap();
  for (const t of times) { try { tick(t); } catch { return null; } const b = snap(); for (const [o, v] of b) if (a.get(o) !== v) out.add(o); a = b; }
  return out;
}

/* A figure as a few skinned meshes. Its pieces hang from joints (torso, head, upper arm, forearm, hand, thigh, shin,
   foot), each of which moves on its own, so merging can't cross a joint and a gnome stayed 17 draw calls. Skinned,
   every piece of one material, whatever joint it's on, is one mesh: each vertex follows its joint, and the joints
   are the figure's own groups, used as the skeleton's bones as they are. Every motion, pose and state goes on
   turning those groups exactly as before; the GPU puts the pieces where their joints are.
   Left out (merged per joint by mergeStatic instead):
   - what `live` holds (eyes, wings, a hand, motes: things moved or swapped on their own),
   - whatever's under a group that's hidden or shown at times (`hide`: feet and legs when riding, the stun stars, the
     lamp), or hidden now,
   - see-through pieces (sorted one by one against what's behind them).
   Returns how many meshes were taken away. */
const _inv = new THREE.Matrix4(), _rel = new THREE.Matrix4(), _nm = new THREE.Matrix3(), _v = new THREE.Vector3();
export function skinFigure(inner, live = new Set(), hide = new Set()) {
  inner.updateMatrixWorld(true);
  _inv.copy(inner.matrixWorld).invert();
  const cand = [];
  const walk = (o, ok) => {
    for (const c of o.children) {
      const okc = ok && c.visible && !hide.has(c);   // (a held group is a joint like any other: only held meshes stay out)
      if (c.isMesh) { if (okc && mergeable(c, live) && !c.material.transparent && !c.isSkinnedMesh) cand.push(c); }
      else walk(c, okc);
    }
  };
  walk(inner, true);
  const buckets = new Map();
  for (const o of cand) {
    const k = `${o.material.uuid}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${o.renderOrder}|${o.layers.mask}|${layout(o.geometry)}`;
    let b = buckets.get(k); if (!b) buckets.set(k, b = []); b.push(o);
  }
  const use = [...buckets.values()].filter((b) => b.length > 1 && new Set(b.map((o) => o.parent)).size > 1);
  if (!use.length) return 0;
  const bones = [], bi = new Map();
  for (const b of use) for (const o of b) if (!bi.has(o.parent)) { bi.set(o.parent, bones.length); bones.push(o.parent); }
  const skeleton = new THREE.Skeleton(bones);   // the inverses from where the joints are now: the pose it's built in
  let saved = 0;
  for (const b of use) {
    let nv = 0, ni = 0;
    for (const o of b) { const g = o.geometry; nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const keys = Object.keys(b[0].geometry.attributes), arrs = {};
    for (const k of keys) { const a = b[0].geometry.attributes[k]; arrs[k] = new Float32Array(nv * a.itemSize); }
    const sIdx = new Uint16Array(nv * 4), sW = new Float32Array(nv * 4), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0;
    for (const o of b) {
      const g = o.geometry, n = g.attributes.position.count, j = bi.get(o.parent);
      _rel.multiplyMatrices(_inv, o.matrixWorld); _nm.getNormalMatrix(_rel);
      const flip = _rel.determinant() < 0;
      for (const k of keys) {
        const a = g.attributes[k], s = a.itemSize, out = arrs[k];
        for (let q = 0; q < n; q++) {
          if (k === "position") { _v.fromBufferAttribute(a, q).applyMatrix4(_rel); out[(vo + q) * 3] = _v.x; out[(vo + q) * 3 + 1] = _v.y; out[(vo + q) * 3 + 2] = _v.z; }
          else if (k === "normal") { _v.fromBufferAttribute(a, q).applyMatrix3(_nm).normalize(); out[(vo + q) * 3] = _v.x; out[(vo + q) * 3 + 1] = _v.y; out[(vo + q) * 3 + 2] = _v.z; }
          else for (let c = 0; c < s; c++) out[(vo + q) * s + c] = a.getComponent(q, c);
        }
      }
      for (let q = 0; q < n; q++) { sIdx[(vo + q) * 4] = j; sW[(vo + q) * 4] = 1; }
      const tri = (a0, a1, a2) => { idx[io++] = a0 + vo; if (flip) { idx[io++] = a2 + vo; idx[io++] = a1 + vo; } else { idx[io++] = a1 + vo; idx[io++] = a2 + vo; } };
      if (g.index) { const s = g.index.array; for (let q = 0; q + 2 < s.length; q += 3) tri(s[q], s[q + 1], s[q + 2]); }
      else for (let q = 0; q + 2 < n; q += 3) tri(q, q + 1, q + 2);
      vo += n;
    }
    const geo = new THREE.BufferGeometry();
    for (const k of keys) { const a = b[0].geometry.attributes[k]; geo.setAttribute(k, new THREE.BufferAttribute(arrs[k], a.itemSize, a.normalized)); }
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(sIdx, 4));
    geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sW, 4));
    geo.setIndex(new THREE.BufferAttribute(idx.subarray(0, io), 1));
    const m = new THREE.SkinnedMesh(geo, b[0].material);
    m.castShadow = b[0].castShadow; m.receiveShadow = b[0].receiveShadow; m.renderOrder = b[0].renderOrder; m.layers.mask = b[0].layers.mask;
    m.userData.skinned = b.length;
    inner.add(m); m.updateMatrixWorld(true);
    m.bind(skeleton, m.matrixWorld);
    // its bounds in the pose it's built in, with room for a limb's swing (a figure's culled as one)
    geo.computeBoundingSphere(); m.boundingSphere = geo.boundingSphere.clone(); m.boundingSphere.radius += .25;
    for (const o of b) { o.parent.remove(o); o.geometry.dispose(); }
    saved += b.length - 1;
  }
  return saved;
}
