// A bullwhip's lash: a chain of points under gravity, pinned to the tip of the handle, that drags on the
// floor behind the hero as they walk and pools where they stand. A blow takes it over: on the wind-up it is
// drawn back and up over the shoulder; on the strike it unrolls forward as a travelling loop, the part ahead
// of the loop already laid out toward the foe and the part behind still trailing back, until the loop runs
// off the end and the tip cracks. Then it is let go, still moving, and falls to the floor where physics
// takes it. The crack is the tip outrunning everything else, so that is where the flash goes (world3d).
//
// The same chain serves two more things held by one end (o.kind):
//   hose   a rubber hose: a thick, springy tube that hangs from the fist and drags its end. Swung, it comes
//          over from behind the shoulder in an arc with its end trailing and slaps down on the foe: no crack.
//   rope   a grappling hook's rope, the iron hook on its end (o.end): it dangles on a short drop from the
//          hand and swings on it like a flail's head. Cast (this.cast, set from a RH_EV_GRAPPLE event): whirled
//          at the side, thrown, the rope paying out behind it to where it lands; then, as NetHack says it went,
//          it bites (the floor, a monster being pulled in), lies there, or is pulled back over the floor.
//
// Points are kept in world space (so the lash trails the hero instead of riding along with them) and
// written into the mesh in its parent's space each frame, so the lash is disposed of with the figure.
import * as THREE from "./three.js";

const PI = Math.PI;
const ease = (k) => 1 - (1 - k) * (1 - k);

export class Lash {
  /* m: the lash's material; o.len its length, o.n points, o.anchor where on the parent it is tied */
  constructor(m, o = {}) {
    const V = THREE.Vector3;
    this.kind = o.kind || "whip";
    this.N = o.n || 20; this.L = o.len || 1; this.seg = this.L / this.N;
    this.r0 = o.r0 ?? .012; this.r1 = o.r1 ?? .004;
    this.end = o.end || null; this.endOff = o.endOff || 0;   // something hung on the end (the hook), its eye endOff up its +y
    this.tipPoint = this.kind === "whip";   // the whip's cracker ends in a frayed point; a hose or a rope is cut off square
    // how it bends: [shortest span over two links, in links; how hard that's kept] and how fast it loses its swing
    this.bend = this.kind === "hose" ? [1.82, .4] : this.kind === "rope" ? [1.45, .15] : null;
    this.grip = this.kind === "hose" ? .88 : .45;   // how much of its slide along the floor a lying link keeps (rubber slips in under the hand)
    this.damp = this.kind === "hose" ? .978 : this.kind === "rope" ? .986 : .992;
    this.anchor = o.anchor || new V(0, .12, 0);
    this.p = []; this.q = []; this.T = [];
    for (let i = 0; i <= this.N; i++) { this.p.push(new V()); this.q.push(new V()); this.T.push(new V()); }
    this.root = new V(); this.prevRoot = new V(); this.ready = false; this.t = null; this.cracked = false;
    this.v = { a: new V(), b: new V(), c: new V(), d: new V(), up: new V(0, 1, 0), inv: new THREE.Matrix4() };
    // a four-sided tube, ring per point, the tip closed
    const S = this.S = o.sides || 4, n = (this.N + 1) * S + 1, idx = [];
    for (let i = 0; i < this.N; i++) for (let s = 0; s < S; s++) {
      const a = i * S + s, b = i * S + (s + 1) % S, c = (i + 1) * S + s, d = (i + 1) * S + (s + 1) % S;
      idx.push(a, c, b, b, c, d);
    }
    for (let s = 0; s < S; s++) idx.push(this.N * S + s, n - 1, this.N * S + (s + 1) % S);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
  }

  /* lay it out from the root: down to the floor, then back along the floor behind */
  reset(floor, back) {
    let y = this.root.y, x = this.root.x, z = this.root.z;
    for (let i = 0; i <= this.N; i++) {
      this.p[i].set(x, y, z); this.q[i].copy(this.p[i]);
      if (y - this.seg > floor + .01) y -= this.seg; else { y = floor + .006; x -= back.x * this.seg; z -= back.z * this.seg; }
    }
    this.ready = true;
  }

  /* the coil's shape into T: a short drop from the handle, about two loose loops hanging in the plane of
     the hero's facing (drifting outward, so they have some depth from the front), and the last of it,
     the fall and cracker, hanging free below */
  coilAt(R, fwd) {
    const U = this.v.up, out = this.v.c2 ||= new THREE.Vector3(), r = .085, drop = .07, tail = .14;
    out.crossVectors(U, fwd).normalize().multiplyScalar(-1);   // the hand's own side, away from the body
    const L = this.L, coilLen = L - drop - tail, top = R.y - drop;
    for (let i = 0; i <= this.N; i++) {
      const a = i / this.N * L, T = this.T[i];
      if (a <= drop) { T.copy(R); T.y -= a; continue; }
      const c = Math.min(a, drop + coilLen) - drop, th = c / r, k = c / coilLen;
      T.set(R.x, top - r, R.z).addScaledVector(U, Math.cos(th) * r).addScaledVector(fwd, Math.sin(th) * r * .9).addScaledVector(out, .015 + k * .04);
      if (a > drop + coilLen) T.y -= a - drop - coilLen;   // the fall, hanging straight down
    }
  }

  /* t: seconds. S: the blow in progress, or null: { u, imp, a (end of the wind-up), fwd (unit, flat, toward
     the foe) }. floor: the floor's height under the hero. Returns the crack's position once per blow. */
  update(t, S, floor = 0, facing = null) {
    const par = this.mesh.parent; if (!par) return null;
    par.updateWorldMatrix(true, false);
    const { a: A, b: B, c: C, d: D, up: U } = this.v, R = this.root;
    R.copy(this.anchor).applyMatrix4(par.matrixWorld);
    const dt = this.t === null ? 0 : Math.min(1 / 20, Math.max(0, t - this.t)); this.t = t;
    const fwd = S ? S.fwd : facing || A.set(0, 0, 1);
    if (!this.ready || R.distanceTo(this.prevRoot) > 1.5) {   // new, or arrived somewhere: already coiled up
      this.prevRoot.copy(R); this.reset(floor, fwd);
      if (!S && this.kind === "whip") { this.coilAt(R, fwd); for (let i = 0; i <= this.N; i++) { this.p[i].copy(this.T[i]); this.q[i].copy(this.T[i]); } this.coilK = 1; this.lastBlow = -9; }
    }

    // the shape the blow wants, and how hard it holds the lash to it
    let w = 0, crack = null;
    const cw = this.cast && this.kind === "rope" ? this.castAt(t, R, floor) : null;
    if (cw !== null) { w = cw; this.coilK = 0; }
    else if (S && this.kind !== "whip") { w = this.swing(S, R, fwd); this.lastBlow = t; this.coilK = 0; }
    else if (!S && this.kind !== "whip") {   // hanging from the hand; a rope let out in a blow is taken up again
      this.coilK = 0; this.seg += (this.L / this.N - this.seg) * Math.min(1, dt * 5);
    }
    else if (S) {
      const { u, imp } = S, a = S.a ?? imp * .62;
      B.copy(fwd).multiplyScalar(-.7).addScaledVector(U, .72).normalize();   // back over the shoulder
      D.copy(fwd).addScaledVector(U, -.16).normalize();                     // out at the foe, a little down
      if (u < a) {   // drawn back: a loose curve hanging off the raised arm
        const k = ease(Math.max(0, u) / a); w = .03 + .06 * k;   // held loosely: it lags the arm and swings up after it
        for (let i = 0; i <= this.N; i++) { const s = i / this.N; this.T[i].copy(R).addScaledVector(B, s * this.L * .9).addScaledVector(U, -Math.sin(PI * s) * .12 * (1 - k * .5)); }
      } else if (u < imp) {   // the loop runs out along it: ahead of it laid out, behind it still trailing back
        const q = Math.pow((u - a) / (imp - a), 1.4); w = .3 + .7 * q * q;
        C.copy(R).addScaledVector(D, q * this.L);
        for (let i = 0; i <= this.N; i++) {
          const s = i / this.N;
          if (s <= q) this.T[i].copy(R).addScaledVector(D, s * this.L);
          else { const b = s - q; this.T[i].copy(C).addScaledVector(U, .08 * (1 - q) * Math.min(1, b * 12)).addScaledVector(B, b * this.L * (1 - .3 * q)).addScaledVector(D, -b * this.L * .15); }
        }
      } else if (u < imp + .025) {   // cracked: straight out for an instant, then let go
        w = 1 - (u - imp) / .025;
        for (let i = 0; i <= this.N; i++) this.T[i].copy(R).addScaledVector(D, i / this.N * this.L);
        if (!this.cracked) { this.cracked = true; crack = true; this.recoil = D.clone(); }
      }
      if (u < imp) this.cracked = false;
      this.lastBlow = t; this.coilK = 0;
    } else {
      this.cracked = false;
      /* not in use: gathered into a loose coil hanging from the hand. A moment after a blow it is let lie,
         then taken up again; held loosely enough to sway with the step. */
      const k = Math.min(1, Math.max(0, (t - (this.lastBlow ?? -9) - .45) / 1.1));
      this.coilK = k * k * (3 - 2 * k);
      if (this.coilK > 0) { this.coilAt(R, fwd); w = -1; }   // per point, below: gathered up from the handle end outward
    }

    // integrate: a few substeps, verlet, the root carried along with the hand
    const n = 3, h = dt / n, grav = -13 * h * h, ck = this.coilK || 0;
    if (this.recoil && w <= 0) {   // let go: the tip springs back off the crack and the lash drops
      for (let i = 1; i <= this.N; i++) { const s = i / this.N, k = s * s * .022; this.q[i].addScaledVector(this.recoil, k); this.q[i].y += .006 * s; }
      this.recoil = null;
    }
    for (let st = 0; st < n && dt > 0; st++) {
      const f = (st + 1) / n;
      for (let i = 1; i <= this.N; i++) {
        const p = this.p[i], q = this.q[i], damp = this.damp - .05 * ck;
        const vx = (p.x - q.x) * damp, vy = (p.y - q.y) * damp, vz = (p.z - q.z) * damp;
        q.copy(p); p.x += vx; p.y += vy + grav; p.z += vz;
        if (w > 0) p.lerp(this.T[i], w);
        else if (w < 0) { const g = Math.min(1, Math.max(0, (ck * 1.5 - i / this.N) / .5)); if (g > 0) p.lerp(this.T[i], .32 * g * g * g); }
      }
      this.p[0].lerpVectors(this.prevRoot, R, f); this.q[0].copy(this.p[0]);
      for (let it = 0; it < 8; it++) {
        for (let i = 0; i < this.N; i++) {   // each link keeps its length; the root doesn't move
          const p0 = this.p[i], p1 = this.p[i + 1];
          A.subVectors(p1, p0); const d = A.length() || 1e-6, e = (d - this.seg) / d;
          if (i === 0) p1.addScaledVector(A, -e); else { p0.addScaledVector(A, e * .5); p1.addScaledVector(A, -e * .5); }
        }
        for (let i = 0; i < this.N - 1; i++) {   // stiff near the handle, supple at the tip: no sharp folds
          const p0 = this.p[i], p2 = this.p[i + 2], bd = this.bend, min = this.seg * (bd ? bd[0] : 1.9 - .5 * i / this.N);
          A.subVectors(p2, p0); const d = A.length() || 1e-6;
          if (d < min) { const e = (d - min) / d * (bd ? bd[1] : .3 * (1 - .9 * ck)); if (i > 0) p0.addScaledVector(A, e * .5); p2.addScaledVector(A, -e * .5); }
        }
      }
      for (let i = 1; i <= this.N; i++) {   // the floor: it lands, and drags rather than slides
        const p = this.p[i], q = this.q[i];
        if (p.y < floor + .006) { p.y = floor + .006; q.y = Math.min(q.y, p.y); q.x = p.x - (p.x - q.x) * this.grip; q.z = p.z - (p.z - q.z) * this.grip; }
      }
    }
    this.prevRoot.copy(R);
    if (crack) crack = this.p[this.N].clone();

    // into the mesh, in its parent's space
    const pos = this.mesh.geometry.attributes.position, arr = pos.array, inv = this.v.inv.copy(par.matrixWorld).invert(), S4 = this.S;
    for (let i = 0; i <= this.N; i++) {
      const p = this.p[i], tg = A.subVectors(this.p[Math.min(this.N, i + 1)], this.p[Math.max(0, i - 1)]).normalize();
      const sd = B.crossVectors(tg, U); if (sd.lengthSq() < 1e-6) sd.set(1, 0, 0); sd.normalize();
      const nn = C.crossVectors(sd, tg).normalize(), r = this.r0 + (this.r1 - this.r0) * i / this.N;
      for (let s = 0; s < S4; s++) {
        const ang = s / S4 * PI * 2;
        D.copy(p).addScaledVector(sd, Math.cos(ang) * r).addScaledVector(nn, Math.sin(ang) * r).applyMatrix4(inv);
        arr.set([D.x, D.y, D.z], (i * S4 + s) * 3);
      }
    }
    D.copy(this.p[this.N]).addScaledVector(A.subVectors(this.p[this.N], this.p[this.N - 1]).normalize(), this.tipPoint ? .02 : 0).applyMatrix4(inv);   // the cracker: a frayed point
    arr.set([D.x, D.y, D.z], ((this.N + 1) * S4) * 3);
    if (this.end) {   // the hook: its eye on the rope's end, its shank along the rope's last link
      const e = this.end, tip = A.copy(this.p[this.N]).applyMatrix4(inv), back = B.copy(this.p[this.N - 1]).applyMatrix4(inv).sub(tip).normalize();
      e.quaternion.setFromUnitVectors(U, back); e.position.copy(tip).addScaledVector(back, -this.endOff);
    }
    pos.needsUpdate = true; this.mesh.geometry.computeVertexNormals(); this.mesh.geometry.computeBoundingSphere();
    return crack;
  }

  /* a hose or a hooked rope swung in a blow (S as for the whip): hanging, drawn back behind the shoulder as the
     arm goes up, then over the top and down onto the foe, the end trailing the hand and catching up at the
     impact. Then let go, to slap down and swing on. In the plane of up and forward: an angle of -90° hangs
     straight down, -233° is back over the shoulder, -379° out at the foe a little down; along it, lag turns each
     point further back (trailing) or on (leading). Returns the hold. */
  swing(S, R, fwd) {
    const { u, imp } = S, a = S.a ?? imp * .62, U = this.v.up, C = this.v.c, rope = this.kind === "rope";
    const len = rope ? .36 : this.L, seg = len / this.N, D2R = PI / 180;
    if (rope) this.seg += (seg - this.seg) * .25;   // the swing lets the rope out to arm's length
    let th0, lag, w;
    if (u < a) { const k = ease(Math.max(0, u) / a); th0 = (-90 - 143 * k) * D2R; lag = .5 * k; w = .03 + .05 * k; }
    else if (u < imp + .04) {   // (a hose's end overtakes the hand at the last and comes down on the foe: it slaps)
      const q = Math.min(1, (u - a) / (imp - a)); th0 = (-233 - 146 * q * q) * D2R; lag = rope ? .95 * (1 - q) : .95 - 1.75 * q * q; w = .12 + .5 * q * q;
    }
    else return 0;
    let x = R.x, y = R.y, z = R.z;
    for (let i = 0; i <= this.N; i++) {
      const s = i / this.N, th = th0 + lag * s;
      if (i) { C.copy(fwd).multiplyScalar(Math.cos(th)).addScaledVector(U, Math.sin(th)); x += C.x * seg; y += C.y * seg; z += C.z * seg; }
      this.T[i].set(x, y, z);
    }
    return w;
  }

  /* a grappling hook's cast (this.cast, absolute times: t0 the whirl starts, tr it's thrown, tl it lands, tp
     it's let go of, tb it's back in the hand; to, where it lands; fwd, flat toward it; out, the hand's own
     side; arc, how high it's thrown; ent, a monster it's pulled in by, or hit; how, RH_GRAP_*). The hook
     (the rope's end) is put where it should be and the rope strung from the hand to it, held there hard.
     Returns the hold, or null once it's over (or not yet begun). */
  castAt(t, R, floor) {
    const c = this.cast; if (t < c.t0) return null;
    const U = this.v.up, H = c.H ||= new THREE.Vector3(), f = c.fwd, sm = (k) => k * k * (3 - 2 * k);
    let sag = 0, w = 1;
    if (t >= c.tb) { c.done = true; this.cast = null; return null; }
    if (t < c.tr) {   // whirled at the hand's side, faster and wider as it goes, a little out from the body
      const u = t - c.t0, ang = -PI / 2 - PI * 2 * 2.2 * u * u / (u + .18), r = .15 + .07 * Math.min(1, u / .35);
      H.copy(R).addScaledVector(f, Math.cos(ang) * r).addScaledVector(U, Math.sin(ang) * r).addScaledVector(c.out, .07);
      (c.H0 ||= new THREE.Vector3()).copy(H); w = Math.min(1, .3 + u * 3.5);
    } else if (c.how === 6) {   // "You hook yourself!": it comes round short, back into the thrower
      const k = Math.min(1, (t - c.tr) / (c.tl - c.tr)), B = (c.B ||= new THREE.Vector3()).copy(R).addScaledVector(f, -.04).addScaledVector(U, -.12).addScaledVector(c.out, -.06);
      if (t < c.tl) H.lerpVectors(c.H0, B, sm(k)).addScaledVector(U, Math.sin(PI * k) * .25);
      else if (t < c.tp) H.copy(B);
      else { c.done = true; this.cast = null; return null; }   // and drops back to hang from the hand
      sag = .02;
    } else if (t < c.tl) {   // in flight: the rope paying out behind it
      const k = (t - c.tr) / (c.tl - c.tr);
      H.lerpVectors(c.H0, c.to, k).addScaledVector(U, Math.sin(PI * k) * c.arc); sag = .02 + .05 * k;
    } else if (t < c.tp) {   // landed, and held where it bit; or lying where it fell
      const u = t - c.tl, e = c.ent;
      if (c.how === 2 && e) H.set(e.dx, floor + .2, e.dz);                    // in a monster, which comes along with it
      else if (c.how === 3 && e) {                                            // struck it, and drops at its feet
        const k = Math.min(1, u / .14); H.set(e.dx, floor + .28, e.dz).lerp(c.to, k);
        H.y = floor + .02 + (1 - k * k) * .26; H.addScaledVector(f, -.12 * k);
      } else H.copy(c.to);
      sag = c.how === 2 || c.how === 4 ? 0 : .09;   // pulled on, it's taut; otherwise slack to the floor
      (c.Hp ||= new THREE.Vector3()).copy(H);
    } else {   // pulled back in over the floor, hopping as it snags, then up into the hand
      const k = sm((t - c.tp) / (c.tb - c.tp)), home = c.home ||= new THREE.Vector3();
      home.copy(R).addScaledVector(U, -this.L);
      H.lerpVectors(c.Hp, home, k);
      const fl = floor + .02 + Math.abs(Math.sin(k * PI * 4)) * .035 * (1 - k);
      H.y = k < .8 ? fl : fl + (home.y - fl) * sm((k - .8) / .2);
      sag = .05 * (1 - k);
    }
    // the rope, from the hand to the hook: a line that sags (never into the floor), its links as long as it is
    const L0 = R.distanceTo(H); let len = 0;
    for (let i = 0; i <= this.N; i++) {
      const s = i / this.N, T = this.T[i];
      T.lerpVectors(R, H, s); T.y -= Math.sin(PI * s) * sag * Math.max(.4, L0); if (T.y < floor + .008) T.y = floor + .008;
      if (i) len += T.distanceTo(this.T[i - 1]);
    }
    this.seg = Math.max(.004, len / this.N);
    return w;
  }
}
