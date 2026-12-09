// Light running along a blade's edge.
//
// A sharpened edge is a thin, rounded strip of polished steel: like a wire, it throws a light back at you from
// one point along its length, the point where the angle between the light, the edge and your eye is right. As the
// blade turns in a swing or sways at rest, that point slides along the edge, and runs off the end when the angle
// is lost. So the glint here is placed where it would be: for each light near the hero (the lamp you carry, a
// torch, a lit room, a candle), the place along the edge where the half-vector between light and eye stands square
// to it, and then only if the edge's bevel faces that way. No light, no glint. A blade's flat face can flash too,
// for the moment it turns to mirror a light at you.
//
// Artifacts hold their glint a little longer and wider; their steel has a faint sheen of its own (gear.js).
//
// gear.js's buildWeapon records the edges (parts.blades); world3d.js and wardrobe.html call bladeGlints each frame.

import * as THREE from "./three.js";

let TEX = null;
function starTex() {
  if (TEX) return TEX;
  const S = 32, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"), m = S / 2;
  const gr = g.createRadialGradient(m, m, 0, m, m, m * .28); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const ray = (a, len, w) => { g.save(); g.translate(m, m); g.rotate(a); const lg = g.createLinearGradient(-len, 0, len, 0); lg.addColorStop(0, "rgba(255,255,255,0)"); lg.addColorStop(.5, "rgba(255,255,255,1)"); lg.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = lg; g.fillRect(-len, -w / 2, len * 2, w); g.restore(); };
  ray(0, m, 2); ray(Math.PI / 2, m, 2);
  return (TEX = new THREE.CanvasTexture(c));
}

/* An edge for buildWeapon to record. pts: the edge as a polyline in the weapon group's space; n: the blade's face
   normal there; out: which side of the polyline the edge faces (+1: tangent × n, -1 the other way); art. */
export function edgeOf(obj, pts, n, out, art) {
  return { obj, pts: pts.map((p) => new THREE.Vector3(...p)), n: new THREE.Vector3(...n).normalize(), out, art: !!art, s: 0, at: new THREE.Vector3(), sp: null };
}
/* a flat face that can flash: its centre and normal */
export function faceOf(obj, c, n, art) {
  return { obj, face: new THREE.Vector3(...c), n: new THREE.Vector3(...n).normalize(), art: !!art, s: 0, at: new THREE.Vector3(), sp: null };
}

const W = [], A = new THREE.Vector3(), B = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3(), E = new THREE.Vector3();
const L = new THREE.Vector3(), V = new THREE.Vector3(), H = new THREE.Vector3(), Q = new THREE.Vector3(), best = new THREE.Vector3(), col = new THREE.Color();
const nm = new THREE.Matrix3();
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* how much light a light throws on a point: three's own falloff, saturated (the lamp in your hand and a lit room's
   high light both count; neither should blow the glint out) */
function lightAt(Lt, p) {
  if (!(Lt.intensity > .01) || !Lt.visible) return 0;
  const d = Lt.position.distanceTo(p);
  const win = Lt.distance > 0 ? Math.max(0, 1 - (d / Lt.distance) ** 4) ** 2 : 1;
  return 1 - Math.exp(-Lt.intensity * win / Math.max(.25, d) ** Lt.decay / 4);
}

/* the glints of one figure's blades. lights: point lights to try; cam: the camera; k: 0..1 how much they may show;
   rtH: the picture's height in its own pixels, so a glint is never smaller than a few of them when you're far off */
export function bladeGlints(blades, lights, cam, dt, k, rtH) {
  if (!blades || !blades.length) return;
  for (const b of blades) {
    b.obj.updateWorldMatrix(true, false);
    const M = b.obj.matrixWorld; nm.getNormalMatrix(M);
    N.copy(b.n).applyMatrix3(nm).normalize();
    let top = 0, topC = null;
    for (const Lt of lights) {
      if (!(Lt.intensity > .01)) continue;
      if (b.face) {   // a flat face mirroring the light at you: only right at the angle
        A.copy(b.face).applyMatrix4(M);
        const e = lightAt(Lt, A); if (e < .02) continue;
        L.copy(Lt.position).sub(A).normalize(); V.copy(cam.position).sub(A).normalize(); H.copy(L).add(V).normalize();
        const s = e * ss(.985, .998, Math.abs(H.dot(N)));
        if (s > top) { top = s; topC = Lt.color; best.copy(A); }
        continue;
      }
      // sample the edge; where the half-vector crosses square to it is where it shines
      W.length = 0;
      for (let i = 0; i < b.pts.length - 1; i++) {
        A.copy(b.pts[i]).applyMatrix4(M); B.copy(b.pts[i + 1]).applyMatrix4(M); T.copy(B).sub(A); const len = T.length(); if (len < 1e-5) continue; T.divideScalar(len);
        const steps = 4;
        for (let j = 0; j <= steps; j++) {
          if (i > 0 && j === 0) continue;
          Q.copy(A).addScaledVector(T, len * j / steps);
          L.copy(Lt.position).sub(Q).normalize(); V.copy(cam.position).sub(Q).normalize(); H.copy(L).add(V).normalize();
          E.crossVectors(T, N).multiplyScalar(b.out);   // the edge's outward side, in the blade's plane
          // where the half-vector points round the edge: from the face (0) to straight out of the edge (pi/2)
          const hn = H.dot(N), he = H.dot(E), phi = Math.atan2(he, Math.abs(hn));
          W.push({ x: Q.x, y: Q.y, z: Q.z, f: H.dot(T), bev: ss(.9, 1.15, phi) * (1 - ss(1.7, 1.95, phi)) });
        }
      }
      for (let i = 0; i < W.length - 1; i++) {
        const p = W[i], q = W[i + 1];
        if (p.f * q.f > 0) continue;
        const u = p.f === q.f ? .5 : p.f / (p.f - q.f);
        Q.set(p.x + (q.x - p.x) * u, p.y + (q.y - p.y) * u, p.z + (q.z - p.z) * u);
        const s = lightAt(Lt, Q) * (p.bev + (q.bev - p.bev) * u);
        if (s > top) { top = s; topC = Lt.color; best.copy(Q); }
      }
    }
    /* a glint is a moment: it flares as the light first catches the edge, then, while the angle holds (a blade at
       rest under a steady lamp), settles to a faint gleam. A turn, a swing or a torch's flicker catches it again.
       An artifact flares a little longer and keeps more of its gleam. */
    const goal = top * k;
    b.avg = (b.avg || 0) + (goal - (b.avg || 0)) * Math.min(1, dt * (goal > (b.avg || 0) ? (b.art ? 1 : 1.7) : 6));
    const want = Math.max(0, goal - b.avg) + goal * (b.art ? .3 : .12), rate = want > b.s ? 28 : b.art ? 3.5 : 9;
    b.s += (want - b.s) * Math.min(1, dt * rate);
    if (top > .02) b.at.copy(best);
    if (!b.sp) {
      b.sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
      b.sp.renderOrder = 6; b.sp.raycast = () => {}; b.obj.add(b.sp);
    }
    const on = b.s > .01; b.sp.visible = on; if (!on) continue;
    if (topC) col.copy(topC); const mx = Math.max(col.r, col.g, col.b, 1e-3); col.multiplyScalar(1 / mx).lerp(WHITE, .55);
    b.sp.material.color.copy(col).multiplyScalar(2.6);
    b.sp.material.opacity = Math.min(1, b.s * 1.15);
    Q.copy(b.at).addScaledVector(V.copy(cam.position).sub(b.at).normalize(), .05);   // just in front of the steel, not half inside it
    b.obj.worldToLocal(b.sp.position.copy(Q));
    b.obj.getWorldScale(A);
    const wpp = rtH ? 2 * cam.position.distanceTo(b.at) * Math.tan(cam.fov * Math.PI / 360) / rtH : 0;   // a picture pixel, there
    b.sp.scale.setScalar(Math.max(b.art ? .19 : .14, wpp * (b.art ? 9 : 7)) * (.65 + .35 * b.s) / A.x);
    b.sp.material.rotation = b.face ? .4 : 0;
  }
}
const WHITE = new THREE.Color(1, 1, 1);
