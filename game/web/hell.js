// Gehennom. NetHack tells you each level's temperature as you arrive: "It is hot here. You smell smoke..." on
// most of it, "It is cold here." on the frozen mazes, nothing in the Valley or Juiblex's swamp (patch 0046 hands
// the view the flag). So the heat and the cold are the game's own information, and the look follows them:
//  - hot: the fire is behind the masonry. Its joints burn a deep red low on the wall, where the heat comes up
//    from below, stretches of wall hotter than others, breathing slowly like coals; the stone round a hot joint
//    scorched. Here and there a crack at the foot of the wall breathes smoke, yellow brimstone crusted round its
//    mouth. Ash comes down through the lamplight, embers go up off the hot walls, water steams.
//  - cold: rime on the walls, thickest in the joints and up high; the air pale.
//  - temperate (the Valley, the swamp): neither. The heat starts after the Valley.
//  - the Valley of the Dead has its own look, from what the game says there ("The odor of burnt flesh and decay
//    pervades the air."; Moloch's shrine, three morgues, the dead of every role). Nobody built anything with its
//    dead: they lie where they fell or were thrown, drifted up in the ash at the foot of the walls where things
//    collect (corners, by the graves, a stretch here and there; long runs of wall bare), and a stray bone lies out on
//    the floor, more near a drift. Real shapes (long bones, skulls, ribs), sooty and dull: a pale thing on the floor
//    reads as an item, so they read by their shape and the lamp on them, never in the middle of a square. The walls
//    are the old masonry, sooted. A low charnel smoke lies in the valley, ash comes down, a thread of smoke goes up
//    off Moloch's altar, and the floor is grey with ash.
// The glow is deep red, never the lamp's amber, and lights nothing but itself: the lamp stays the only warm light
// that falls on things. Never on the floor (lava is the floor that burns; ice is the floor that's cold).

import * as THREE from "./three.js";

const MV = 8;   // vents the wall shader knows about at a time: the nearest

const WALL_GLSL = `
uniform vec4 uHell; uniform sampler2D tMortar; uniform vec4 uVent[${MV}]; uniform int uVentN;
`;
// after the wall's colour is worked out (and before its light): scorch, brimstone, rime; hg_ is the glow
const WALL_COLOR = `
float hg_ = 0.0, hs_ = 0.0;
if (uHell.x > 0.01 || uHell.y > 0.01 || uHell.w > 0.5) {
  vec3 hn_ = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
  float face_ = 1.0 - smoothstep(0.55, 0.8, abs(hn_.y));
  float mo_ = texture2D(tMortar, vMapUv).r;   // 1 in a joint, falling off into the stone
  if (uHell.w > 0.5) diffuseColor.rgb *= 0.8;   // the Valley: the old wall, sooted
  if (uHell.x > 0.01) {
    // stretches of wall hotter than others; how high the heat gets through goes with it
    float rg_ = wn_(vec3(vWPos.x * 0.45, 0.0, vWPos.z * 0.45) + 4.1);
    float y_h = vWPos.y + (wn_(vWPos * vec3(3.0, 0.0, 3.0)) - 0.5) * 0.18;
    float hv_ = 0.3 + 0.7 * (1.0 - smoothstep(0.0, 0.55, y_h));   // brightest at the foot, dimmer up the face
    hv_ *= smoothstep(0.32, 0.6, rg_);   // and some stretches cold
    // the vents: a ragged crack up from the foot, brimstone crusted round its mouth
    float cr_ = 0.0, su_ = 0.0;
    for (int i = 0; i < ${MV}; i++) {
      if (i >= uVentN) break;
      vec4 V_ = uVent[i]; vec2 rl_ = vWPos.xz - V_.xy;
      float dp_ = dot(rl_, V_.zw); if (dp_ > 0.12 || dp_ < -0.3) continue;
      float al_ = dot(rl_, vec2(-V_.w, V_.z)), y_ = vWPos.y;
      if (abs(al_) > 0.5 || y_ > 0.6) continue;
      float wig_ = al_ + 0.035 * sin(y_ * 17.0 + V_.x) + 0.018 * sin(y_ * 43.0 + V_.y);
      cr_ = max(cr_, (1.0 - smoothstep(0.006, 0.022 - 0.012 * y_, abs(wig_))) * (1.0 - smoothstep(0.14, 0.42, y_)));
      float ring_ = length(vec2(al_, (y_ - 0.1) * 1.25));
      su_ = max(su_, (1.0 - smoothstep(0.1, 0.34, ring_ + (wn_(vWPos * 23.0) - 0.5) * 0.12)) * smoothstep(0.02, 0.06, ring_));
      hv_ = max(hv_, 1.0 - smoothstep(0.08, 0.5, ring_));
    }
    float br_ = 0.78 + 0.22 * sin(uHell.z * (0.45 + 0.4 * rg_) + rg_ * 31.0 + vWPos.x * 0.6 - vWPos.z * 0.45);   // breathing, slow, each stretch its own
    // a joint leaks the fire in stretches, not all along: where the mortar has burnt out
    float leak_ = smoothstep(0.3, 0.55, wn_(vWPos * vec3(4.2, 6.5, 4.2) + 2.7) * 0.75 + wn_(vWPos * 17.0) * 0.25);
    float soft_ = texture2D(tMortar, vMapUv, 3.0).r;   // the joints, blurred: the heat soaking into the stone round them
    float core_ = smoothstep(0.22, 0.9, mo_) * leak_, halo_ = smoothstep(0.15, 0.7, soft_) * (0.35 + 0.65 * leak_);
    hs_ = hv_ * hv_ * face_ * uHell.x * smoothstep(0.45, 0.8, wn_(vWPos * vec3(2.3, 3.5, 2.3) + 9.1));   // the stone itself, dull red, here and there where it's hottest
    hg_ = (core_ * 1.6 + 0.3 * halo_) * hv_ * br_ * face_;
    hg_ = max(hg_, cr_ * (0.85 + 0.15 * br_) * face_ * 1.4);
    hg_ *= uHell.x;
    // the stone by a hot joint scorched, soot up the face over it; brimstone round a vent's mouth
    diffuseColor.rgb *= 1.0 - uHell.x * face_ * (0.4 * hv_ * (1.0 - core_) + 0.25 * (1.0 - smoothstep(0.0, 0.9, vWPos.y)) * (1.0 - hv_));
    su_ *= uHell.x * face_ * (1.0 - cr_);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.22, 0.035) * (0.55 + 0.9 * wn_(vWPos * 47.0)), su_ * 0.85);
  }
  if (uHell.y > 0.01) {   // rime: in the joints first, then over the stone, more up high, the tops white
    float fn_ = wn_(vWPos * vec3(7.0, 9.0, 7.0)) * 0.55 + wn_(vWPos * 31.0) * 0.3 + wn_(vWPos * 90.0) * 0.15;
    // a fine film over the stone, thicker up high and on the tops; the joints rimed white
    float fr_ = smoothstep(0.45, 1.0, fn_ + smoothstep(0.3, 1.1, vWPos.y) * 0.18 + (1.0 - face_) * 0.12) * 0.55 + smoothstep(0.3, 0.85, mo_) * 0.45 * smoothstep(0.35, 0.6, fn_);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.38, 0.4) * (0.85 + 0.3 * wn_(vWPos * 90.0)), fr_ * uHell.y);
    hg_ = -fr_ * uHell.y;   // (a sign for the roughness below: frost is smooth, it glints)
  }
}
`;
const WALL_ROUGH = `
if (hg_ < 0.0) roughnessFactor = mix(roughnessFactor, 0.6, -hg_);
`;
// the joints' own light: deep red, hotter (toward orange) where it burns most
const WALL_GLOW = `
if (hg_ > 0.001) { float k_ = clamp(hg_, 0.0, 1.6);
  totalEmissiveRadiance += mix(vec3(0.30, 0.012, 0.004), mix(vec3(1.0, 0.17, 0.03), vec3(1.0, 0.42, 0.1), smoothstep(1.0, 1.5, k_)), smoothstep(0.3, 1.1, k_)) * k_ * 1.7; }
if (hs_ > 0.001) totalEmissiveRadiance += vec3(0.16, 0.012, 0.003) * hs_ * (0.8 + 0.2 * sin(uHell.z * 0.5 + vWPos.x * 0.8 + vWPos.z * 0.6));
`;

export function initHell(world) {
  const U = world.hellU = {
    uHell: { value: new THREE.Vector4(0, 0, 0, 0) },   // x hot, y cold, z the clock
    uVent: { value: Array.from({ length: MV }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uVentN: { value: 0 },
    tMortar: { value: world.mortarTex },
  };
  const m = world.wallMat, ob = m.onBeforeCompile, ck = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    ob(sh, r); Object.assign(sh.uniforms, U);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + WALL_GLSL)
      .replace("#include <roughnessmap_fragment>", WALL_COLOR + "\n#include <roughnessmap_fragment>\n" + WALL_ROUGH)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + WALL_GLOW);
  };
  m.customProgramCacheKey = () => ck() + "_hell";
  world.hell = { hot: 0, cold: 0, vents: [], ventT: -9, ventAt: -1, smoke: null, steamT: 0 };
}

/* the level's temperature (patch 0046), in Gehennom only: anywhere else it's the dungeon's own air */
export function hellFor(world) {
  const w = world.where || {}, H = world.hell; if (!H) return;
  const inHell = /Gehennom/i.test(w.dname || "");
  H.hot = inHell && w.temp > 0 ? 1 : 0; H.cold = inHell && w.temp < 0 ? 1 : 0;
  H.valley = inHell && w.dlevel === 1 ? 1 : 0;   // the Valley is always Gehennom's first level
  world.hellU.uHell.value.set(H.hot, H.cold, 0, H.valley);
  H.vents = []; H.ventAt = -1; world.hellU.uVentN.value = 0;
  if (H.smoke) for (const q of H.smoke) { q.age = q.life + 1; q.sp.visible = false; }
}

/* the air: [density, height, drift, -, tint r g b, vapour, lit room keeps, dust] (world3d airFor), or null */
export function hellAir(world) {
  const H = world.hell;
  if (H?.hot) return [1.6, 1.3, .55, 0, .2, .13, .11, 1, 1, 1];    // smoke, brown-black, lit from below where it's hot
  if (H?.cold) return [1.2, 1.1, .4, 0, .42, .47, .55, .6, 1, .3];   // pale and still
  if (H?.valley) return [2.3, .75, .3, 0, .34, .3, .27, 1, 1, .8];   // charnel smoke, lying low in the valley
  return null;
}

/* a wall face open to a floor square: the vents are some of them, picked from the level's seed */
function ventsNear(world, K, ux, uy, seed) {
  const { W, cls } = world, out = [], Hh = cls.length / W;
  for (let y = Math.max(0, uy - 8); y <= Math.min(Hh - 1, uy + 8); y++) for (let x = Math.max(0, ux - 10); x <= Math.min(W - 1, ux + 10); x++) {
    if (cls[y * W + x] !== K.WALL) continue;
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const fx = x + dx, fy = y + dy; if (fx < 0 || fy < 0 || fx >= W || fy >= Hh) continue;
      const k = cls[fy * W + fx]; if (k !== K.ROOM && k !== K.CORR && k !== K.DOOR) continue;
      if (hash(x, y, dx * 3 + dy + 7, seed) > .07) continue;
      const along = .25 + .5 * hash(x, y, 91, seed);
      // the face, just proud of the wall, and its normal into the floor square
      const vx = dx ? x + .5 + dx * .5 : x + along, vz = dy ? y + .5 + dy * .5 : y + along;
      out.push({ x: vx, z: vz, nx: dx, nz: dy, wall: y * W + x, floor: fy * W + fx, d: Math.hypot(vx - ux - .5, vz - uy - .5), next: 0 });
    }
  }
  return out.sort((a, b) => a.d - b.d);
}
function hash(x, y, z, s) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683) ^ Math.imul(s | 0, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }

/* every frame */
export function updateHell(world, K, dt, t, seed, reduceMotion) {
  const H = world.hell; if (!H) return;
  const U = world.hellU; U.uHell.value.z = t * (reduceMotion ? .3 : 1);
  if (!H.hot && !H.cold && !H.valley) return;
  const { W, cls, visNow } = world, R = Math.random, ux = world.ux, uy = world.uy, BL = world.bitList, slow = reduceMotion ? .3 : 1;
  if (ux == null || !visNow) return;
  // the hero's lamp: what falls through it shows, what's out of it doesn't
  const lampK = (x, z) => Math.max(0, 1 - Math.hypot(x - ux - .5, z - uy - .5) / 4.2);
  const seen = (x, z) => { const cx = Math.floor(x), cz = Math.floor(z); return cx >= 0 && cz >= 0 && cx < W && cz * W + cx < cls.length && visNow[cz * W + cx]; };
  const open = (i) => { const k = cls[i]; return k === K.ROOM || k === K.CORR || k === K.DOOR; };

  if (!H.smoke) {
    H.smoke = [];
    for (let k = 0; k < 48; k++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: world.blobTex(), color: 0x2b2623, transparent: true, opacity: 0, depthWrite: false }));
      sp.visible = false; sp.renderOrder = 5; world.entRoot.add(sp); H.smoke.push({ sp, age: 9, life: 1 });
    }
    H.lit = new THREE.Color("#7a2a12"); H.dark = new THREE.Color("#262120"); H.steam = new THREE.Color("#8d8c89"); H.pyre = new THREE.Color("#3a3430");
  }
  // kind: 0 smoke out of a vent, 1 steam off water, 2 a thread of smoke off an altar
  const puff = (x, z, nx, nz, kind) => {
    const q = H.smoke.find((s) => s.age >= s.life); if (!q) return;
    q.age = 0; q.life = kind === 1 ? 2.2 + R() * 1.4 : kind === 2 ? 4.5 + R() * 2 : 2.6 + R() * 2; q.x = x + nx * .05; q.z = z + nz * .05; q.y = kind === 1 ? -.02 : kind === 2 ? .32 : .06 + R() * .08;
    q.vx = nx * (.12 + R() * .1) + (kind === 2 ? (R() - .5) * .04 : 0); q.vz = nz * (.12 + R() * .1) + (kind === 2 ? (R() - .5) * .04 : 0); q.s0 = kind === 1 ? .2 : kind === 2 ? .09 + R() * .05 : .16 + R() * .08; q.rot = R() * 6; q.kind = kind; q.k = lampK(x, z);
    q.sp.visible = true;
  };

  if (H.hot) {
    // the vents: the nearest few in the shader, re-picked as the hero moves
    const at = uy * W + ux;
    if (at !== H.ventAt || t - H.ventT > 2) {
      const old = new Map(H.vents.map((v) => [v.wall * 4 + v.nx + 2 * v.nz, v]));   // (a vent keeps its puffing as the hero moves)
      H.vents = ventsNear(world, K, ux, uy, seed).map((v) => { const o = old.get(v.wall * 4 + v.nx + 2 * v.nz); if (o) o.d = v.d; return o || v; });
      H.ventAt = at; H.ventT = t;
      const A = U.uVent.value; let n = 0;
      for (const v of H.vents) { if (n >= MV) break; A[n++].set(v.x, v.z, v.nx, v.nz); }
      U.uVentN.value = n;
    }
    for (const v of H.vents) {
      if (v.d > 7) break;
      if (!visNow[v.floor]) continue;
      if (t >= v.next) { puff(v.x, v.z, v.nx, v.nz, 0); if (R() < .3) puff(v.x, v.z, v.nx, v.nz, 0); v.next = t + (.7 + R() * 1.6) / slow;
        if (BL && R() < .5) BL.push({ c: [2.2, .55, .16], add: true, sz: 1, age: 0, tw: 8 + R() * 10, ph: R() * 9, drag: .7, g: -.05, x: v.x + v.nx * .04, y: .08 + R() * .1, z: v.z + v.nz * .04, vx: v.nx * (.15 + R() * .2) + (R() - .5) * .1, vy: .35 + R() * .5, vz: v.nz * (.15 + R() * .2) + (R() - .5) * .1, life: 1 + R() * 1.4 }); }
    }
    // water on a hot level steams
    H.steamT += dt * slow;
    if (H.steamT > .35) {
      H.steamT = 0;
      for (let k = 0; k < 3; k++) {
        const x = ux + ((R() * 13) | 0) - 6, z = uy + ((R() * 11) | 0) - 5;
        if (x >= 0 && z >= 0 && x < W && z * W + x < cls.length && cls[z * W + x] === K.POOL && visNow[z * W + x]) { puff(x + .2 + R() * .6, z + .2 + R() * .6, 0, 0, 1); break; }
      }
    }
    // embers off the hot walls close by, now and then
    if (BL && !reduceMotion && R() < dt * 1.6) {
      const x = ux + ((R() * 9) | 0) - 4, z = uy + ((R() * 7) | 0) - 3;
      if (x >= 0 && z >= 0 && x < W && z * W + x < cls.length && cls[z * W + x] === K.WALL) {
        for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
          const fi = (z + dy) * W + x + dx; if (fi < 0 || fi >= cls.length || !visNow[fi] || !open(fi)) continue;
          const fx = dx ? x + .5 + dx * .52 : x + R(), fz = dy ? z + .5 + dy * .52 : z + R();
          BL.push({ c: [2.2, .6, .18], add: true, sz: 1, age: 0, tw: 9 + R() * 12, ph: R() * 9, drag: .6, g: -.04, x: fx, y: .05 + R() * .15, z: fz, vx: dx * .12 + (R() - .5) * .15, vy: .3 + R() * .45, vz: dy * .12 + (R() - .5) * .15, life: .9 + R() * 1.2 });
          break;
        }
      }
    }
  }

  if (H.valley) {
    // Moloch's altar in sight: a steady column of smoke going up off it, as off a burnt offering
    if (!(t - (H.altT || 0) < .5)) {
      H.altT = t; H.altars = [];
      for (let y = Math.max(0, uy - 9); y <= uy + 9; y++) for (let x = Math.max(0, ux - 12); x <= Math.min(W - 1, ux + 12); x++) {
        const i = y * W + x; if (i < cls.length && world.typ[i] === 32 && visNow[i]) H.altars.push(i);   // (TYP.ALTAR)
      }
    }
    for (const i of H.altars) if (R() < dt * 5 * slow) puff(i % W + .5 + (R() - .5) * .2, ((i / W) | 0) + .42 + (R() - .5) * .1, 0, 0, 2);
  }

  // smoke and steam climb, spread, and fade; a vent's smoke goes from lit red at the crack to grey
  for (const q of H.smoke) {
    if (q.age >= q.life) { if (q.sp.visible) q.sp.visible = false; continue; }
    q.age += dt * slow; const u = q.age / q.life, dr = Math.max(0, 1 - 1.2 * dt);
    q.vx *= dr; q.vz *= dr; q.x += q.vx * dt * slow; q.z += q.vz * dt * slow; q.y += dt * slow * (q.kind === 1 ? .4 : q.kind === 2 ? .38 : .32) * (1 - .4 * u);
    if (q.kind === 2) { q.x += Math.sin(t * 1.3 + q.rot) * .03 * dt * u; }
    q.sp.position.set(q.x, q.y, q.z); q.sp.scale.setScalar(q.s0 * (1 + (q.kind === 2 ? 5 : 2.6) * u));
    const c = q.sp.material.color;
    if (q.kind === 1) c.copy(H.steam); else if (q.kind === 2) c.copy(H.pyre); else c.copy(H.lit).lerp(H.dark, Math.min(1, u * 3));
    q.sp.material.rotation = q.rot + u * .8;
    q.sp.material.opacity = (q.kind === 1 ? .3 : q.kind === 2 ? .5 : .5) * Math.min(1, u * 5) * (1 - u) * (1 - u) * (q.kind === 1 ? .35 + .65 * q.k : .45 + .55 * q.k);
  }
  // ash: flakes coming down through the lamplight, grey (fewer in the Valley; none where it's cold)
  if (BL && !reduceMotion && !H.cold && R() < dt * (H.hot ? 6 : 3)) {
    const a = R() * 6.283, r = Math.sqrt(R()) * 3.6, x = ux + .5 + Math.cos(a) * r, z = uy + .5 + Math.sin(a) * r;
    if (seen(x, z)) { const v = (.06 + .06 * R()) * (.25 + .75 * lampK(x, z)), fall = .12 + R() * .1, y = 1 + R() * .5;   // (unlit: grey that reads as grey in the dark, warmed by the lamp)
      BL.push({ c: [v, v * .86, v * .74], add: false, sz: 1, age: 0, drag: .2, g: 0, x, y, z, vx: (R() - .5) * .12, vy: -fall, vz: (R() - .5) * .12, life: y / fall }); }
  }
}

/* ---------------- the Valley's dead (built per chunk with the level: world3d buildChunk) ---------------- */
const BONE = { long: null, skull: null, sock: null, rib: null };
function boneShapes() {
  if (BONE.long) return BONE;
  // a long bone: the shaft, a hair narrower in the middle, and the knuckled ends (two knobs side by side)
  const sh = new THREE.CylinderGeometry(.019, .021, 1, 6, 1, true); sh.rotateZ(Math.PI / 2);
  const kn = (x, z) => { const k = new THREE.SphereGeometry(.03, 6, 4); k.scale(1, .85, 1); k.translate(x, 0, z); return k; };
  BONE.long = [sh, kn(-.5, -.012), kn(-.5, .014), kn(.5, -.014), kn(.5, .012)];
  // a skull: the cranium (long front to back), the face narrower under it; the sockets and the nose dark, set in
  const cr = new THREE.SphereGeometry(.068, 9, 7); cr.scale(.86, .8, 1);
  const fc = new THREE.SphereGeometry(.05, 7, 5); fc.scale(.95, .85, .7); fc.translate(0, -.03, .045);
  BONE.skull = [cr, fc];
  const so = (x) => { const g = new THREE.SphereGeometry(.017, 5, 4); g.translate(x, -.012, .077); return g; };
  const no = new THREE.SphereGeometry(.009, 4, 3); no.translate(0, -.042, .084);
  BONE.sock = [so(-.024), so(.024), no];
  // a rib: a thin flattened arc
  const rb = new THREE.TorusGeometry(.12, .008, 3, 9, 2.1); rb.scale(1, 1, 2.2); rb.rotateX(Math.PI / 2);
  BONE.rib = [rb];
  return BONE;
}
class Pile {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.idx = []; this.v = new THREE.Vector3(); }
  add(g, m, c) {
    const p = g.attributes.position, n = g.attributes.normal, base = this.pos.length / 3, v = this.v, nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); this.nrm.push(v.x, v.y, v.z);
      const k = typeof c === "function" ? c(i) : c; this.col.push(k[0], k[1], k[2]);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
  }
  mesh(mat) {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true;
    return m;
  }
}
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V3 = new THREE.Vector3(), S3 = new THREE.Vector3();
const place = (x, y, z, rx, ry, rz, sx = 1, sy = 1, sz = 1) => M4.compose(V3.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, "YXZ")), S3.set(sx, sy, sz)).clone();

/* a smooth field over the level (0..1), from its seed: where the dead lie thick */
function field(x, y, s, sc) {
  const fx = x / sc, fy = y / sc, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
  const a = hash(ix, iy, 5, s), b = hash(ix + 1, iy, 5, s), c = hash(ix, iy + 1, 5, s), d = hash(ix + 1, iy + 1, 5, s);
  const ux = tx * tx * (3 - 2 * tx), uy = ty * ty * (3 - 2 * ty);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}

export function buildValleyChunk(world, c, group, cellRng, K, seed) {
  if (!world.hell?.valley) return;
  const B = boneShapes(), P = new Pile(), W = world.W;
  const open = (x, y) => { const k = world.kAt(x, y); return k === K.ROOM || k === K.CORR; };
  const wallAt = (x, y) => world.kAt(x, y) === K.WALL;
  const graveNear = (x, y) => { for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const xx = x + i, yy = y + j; if (xx >= 0 && yy >= 0 && xx < W && world.typ[yy * W + xx] === 31) return 1; } return 0; };
  // a bone's colour: old bone, sooty and dull, some browner, now and then a paler one
  const boneC = (rnd) => { const r = rnd(), v = r < .06 ? .14 + rnd() * .04 : .05 + rnd() * .06, br = .8 + rnd() * .14; return [v, v * br, v * br * (.8 + rnd() * .08)]; };
  const dark = [.028, .024, .02];
  const longBone = (x, y, z, ry, rx, len, cc) => {   // (the shaft one long, stretched to len; the knobs moved out to its ends)
    const m = place(x, y, z, rx, ry, 0);
    P.add(B.long[0], m.clone().multiply(new THREE.Matrix4().makeScale(len, 1, 1)), cc);
    for (let k = 1; k < 5; k++) { const sg = k < 3 ? -.5 : .5; P.add(B.long[k], m.clone().multiply(new THREE.Matrix4().makeTranslation(sg * len - sg, 0, 0)), cc); }
  };
  const skull = (x, y, z, ry, rx, rz, cc) => { const m = place(x, y, z, rx, ry, rz); for (const g of B.skull) P.add(g, m, cc); for (const g of B.sock) P.add(g, m, dark); };
  const rib = (x, y, z, ry, rx, cc) => P.add(B.rib[0], place(x, y, z, rx, ry, 0), cc);
  const one = (rnd, x, y, z, lean, kind) => {   // kind: 0 long bone, 1 skull, 2 rib
    const cc = boneC(rnd), ry = rnd() * 6.283;
    if (kind === 1) skull(x, y + .045, z, ry, (rnd() - .5) * .6 + lean, (rnd() - .5) * .9, cc);
    else if (kind === 2) rib(x, y + .01, z, ry, (rnd() - .5) * .3 + lean * .5, cc);
    else longBone(x, y + .018, z, ry, (rnd() - .5) * .25 + lean, .2 + rnd() * .13, cc);
  };
  const kindOf = (rnd) => { const r = rnd(); return r < .58 ? 0 : r < .78 ? 1 : 2; };

  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    if (!open(x, y)) continue;
    const walls = [[0, -1], [1, 0], [0, 1], [-1, 0]].filter(([dx, dy]) => wallAt(x + dx, y + dy));
    const corner = walls.length >= 2 ? 1 : 0, gr = graveNear(x, y);
    const thick = field(x, y, seed, 4.5) * .75 + field(x, y, seed + 7, 1.7) * .25;
    let spill = 0;
    // drifts against the walls: how thick at each point along the foot is a field over the level, not the square,
    // so a drift runs on past a square's edge and thins out in the middle of one; most of the wall bare
    for (const [dx, dy] of walls) {
      const rnd = cellRng(x, y, 61 + dx * 3 + dy);
      const tu = dy ? [1, 0] : [0, 1], fx = x + .5 + dx * .5, fz = y + .5 + dy * .5;   // the foot of the wall
      const dens = (a) => { const wx = fx + tu[0] * a, wz = fz + tu[1] * a;
        return Math.max(0, Math.min(1, (field(wx, wz, seed, 2.3) * .5 + field(wx, wz, seed + 3, 7) * .5 - .6) * 3.6 + corner * .1 + gr * .4)); };
      for (let q = 0; q < 13; q++) {
        const a = rnd() - .5, D = dens(a); if (rnd() > D) continue;
        spill = Math.max(spill, D);
        const depth = .1 + .26 * D, d = Math.pow(rnd(), 1.6) * depth;
        const h = (.03 + .11 * D) * (1 - d / depth) * rnd();   // piled on each other, highest against the wall
        const lean = d < .04 && D > .5 && rnd() < .3 ? .55 + rnd() * .5 : 0;
        one(rnd, fx + tu[0] * a - dx * (d + .03), h + (lean ? .07 : 0), fz + tu[1] * a - dy * (d + .03), lean, kindOf(rnd));
      }
    }
    // strays on the floor, more near a drift: flat, half in the ash, off the middle of the square
    const rnd = cellRng(x, y, 67), p = .03 + .28 * spill + .12 * gr;
    let ns = rnd() < p ? 1 + (rnd() < .3 ? 1 : 0) : 0;
    while (ns-- > 0) {
      const a = rnd() * 6.283, r = .3 + rnd() * .14, px = x + .5 + Math.cos(a) * r, pz = y + .5 + Math.sin(a) * r * .9;
      const kind = rnd() < .12 ? 1 : rnd() < .7 ? 0 : 2;
      one(rnd, px, kind === 1 ? -.02 : -.012, pz, 0, kind);
    }
  }
  if (!world.boneMat) world.boneMat = world.dissolve(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .72, vertexColors: true }), "attr");
  const m = P.mesh(world.boneMat); if (m) group.add(m);
}
