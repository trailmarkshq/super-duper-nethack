// What lights a lit room. NetHack says which squares are lit and nothing about why; here the why hangs on the
// walls. Torches in iron brackets in the dungeon; on the first level, which was somebody's basement, the strip
// lights (basement.js decides where those hang and registers the whole ones here).
//
// The game's light, not ours:
//  - a fixture burns only while NetHack has the floor in front of it lit. A room that goes dark puts its lights
//    out; one lit by a scroll lights them (a tube stutters on, a torch catches). Dark rooms keep theirs, dead: the
//    darkness has a reason, and it tells you nothing the game doesn't (you see it only on walls you've seen).
//  - in a room with burning fixtures they are its light: the sourceless room light (world3d roomLights) drops to a
//    dim fill, so the corners stay readable but the pools round the fixtures carry the room.
//  - no shadow without a light you can see. The sourceless light casts none; the fixtures of the room you're in
//    do (up to SH of them: the ones nearest its middle, so they don't change as you walk about), and when you
//    go into another room they hand over, fading, never popping.
//  - only the flame and its own pool move; the room's light never wavers. A faulty tube is the exception, and it
//    takes its own pool with it.
// Only on the faces the camera sees (back walls facing south, side walls), never on the low walls in front.
// Look > "Lit rooms lit by torches and strip lights" off: the old light, sourceless with its shadows, no torches.

import * as THREE from "./three.js";
const SH = 3, POOL = 8;   // shadowed fixture lights; unshadowed ones
const TORCH = { col: "#ff9450", I: 4.6, dist: 4.6, decay: 1.55 }, TUBE = { col: "#cfe2db", I: 4, dist: 4.8, decay: 1.4 };
/* daylight down a window well (basement.js wellsFor): warm, soft, out over the patch of floor it falls on */
const WIN = { col: "#ffdcae", I: 3.6, dist: 5.2, decay: 1.35 };
/* the second level's strip lights (still kept, depth.js care): warm white tubes, not the cold ones further down */
const TUBE_KEPT = { col: "#f4e4c8", I: 4, dist: 4.8, decay: 1.4 };
const FLOOR = new Set([2, 7, 11]);   // K.ROOM, K.FEAT, K.FOUNT
const DOOR = 4, STAIRS = 26, LADDER = 27;

// an integer hash that mixes properly (neighbouring inputs give unrelated outputs)
const hash = (a, b, c) => {
  let h = Math.imul(a | 0, 0x9E3779B1) ^ Math.imul((b | 0) + 0x632BE5AB, 0x85EBCA77) ^ Math.imul((c | 0) + 0x1B873593, 0xC2B2AE3D);
  h ^= h >>> 16; h = Math.imul(h, 0x7FEB352D); h ^= h >>> 15; h = Math.imul(h, 0x846CA68B); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

/* parts merged into one mesh with vertex colours */
class Merge {
  constructor() { this.p = []; this.n = []; this.c = []; }
  add(geo, m, col) {
    const g = geo.index ? geo.toNonIndexed() : geo; g.applyMatrix4(m);
    const P = g.attributes.position.array, Nn = g.attributes.normal.array;
    for (let i = 0; i < P.length; i += 3) { this.p.push(P[i], P[i + 1], P[i + 2]); this.n.push(Nn[i], Nn[i + 1], Nn[i + 2]); this.c.push(col.r, col.g, col.b); }
    if (g !== geo) g.dispose(); geo.dispose();
  }
  mesh(mat) {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    // the torch never shadows its own flame's light (it sits right under it)
    const m = new THREE.Mesh(g, mat); m.castShadow = false; m.receiveShadow = true; return m;
  }
}

/* a patch laid on a wall face, following its lean and its stones (facePoint), a0..a1 along, h0..h1 up, o out */
class Patches {
  constructor() { this.p = []; this.n = []; this.u = []; this.ix = []; }
  add(world, x, y, dx, dy, a0, a1, h0, h1, o, nu = 3, nv = 6) {
    const b = this.p.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const p = world.facePoint(x, y, dx, dy, a0 + (a1 - a0) * i / nu, h0 + (h1 - h0) * j / nv, o, true);
      this.p.push(p[0], p[1], p[2]); this.n.push(dx, 0, dy); this.u.push(i / nu, j / nv);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = b + j * (nu + 1) + i, r = q + nu + 1; this.ix.push(q, q + 1, r, q + 1, r + 1, r); }
  }
  geo() {
    if (!this.ix.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(this.u, 2)); g.setIndex(this.ix);
    return g;
  }
}

/* a flame drawn, not stacked blobs: a camera-facing card whose fragment shader shapes a teardrop that leans
   and licks upward on noise; white-yellow at the root, orange, a red edge, gone at the tip */
const FLAME_VS = `varying vec2 vUv; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(0.0,0.0,0.0,1.0);
  vec2 sc = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz)); mv.xy += position.xy * sc; gl_Position = projectionMatrix * mv; }`;
const FLAME_FS = `uniform float uTime, uA, uSeed; varying vec2 vUv;
  float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h1(i), h1(i+vec2(1.0,0.0)), f.x), mix(h1(i+vec2(0.0,1.0)), h1(i+vec2(1.0,1.0)), f.x), f.y); }
  void main(){
    float t = uTime + uSeed, y = vUv.y;
    float sway = (n2(vec2(t*1.7, uSeed)) - 0.5) * 0.5 * y * y + (n2(vec2(t*6.0, uSeed+3.0)) - 0.5) * 0.12 * y;
    float x = vUv.x - 0.5 - sway;
    float top = 0.72 + 0.28 * n2(vec2(t*3.3, uSeed+7.0));
    // broad at the root, round-bottomed, narrowing to a ragged top
    float w = 0.42 * smoothstep(0.0, 0.14, y) * pow(max(0.0, 1.0 - y / top), 0.5);
    float turb = n2(vec2(vUv.x*5.0, y*4.0 - t*5.0)) * 0.6 + n2(vec2(vUv.x*11.0, y*9.0 - t*9.0)) * 0.4;
    // tongues: the upper flame splits and licks
    float tongues = abs(sin(x * 14.0 + t * 2.3 + n2(vec2(y*3.0 - t*4.0, uSeed)) * 3.0)) * smoothstep(0.35, 0.9, y) * 0.55;
    float m = 1.0 - abs(x) / max(w, 0.001) - (turb - 0.5) * 0.9 * y - tongues;
    if (m <= 0.0) discard;
    vec3 col = mix(vec3(0.78,0.22,0.06), vec3(1.0,0.55,0.18), smoothstep(0.05,0.45,m));
    col = mix(col, vec3(1.0,0.93,0.72), smoothstep(0.5,0.92,m) * (1.0 - 0.7*y));
    float a = smoothstep(0.0, 0.22, m) * uA;
    gl_FragColor = vec4(col * a, a);
  }`;
/* embers: now and then one lifts off the flame, drifts up and goes out */
const EMBER_VS = `attribute float aSeed; uniform float uTime, uA; varying float vA;
  void main(){
    float cyc = uTime * (0.35 + 0.3 * fract(aSeed * 7.13)) + aSeed;
    float life = fract(cyc), on = step(fract(sin(floor(cyc) * 12.9898 + aSeed * 78.233) * 43758.5453), 0.3);
    vec3 p = position + vec3(sin(aSeed * 40.0 + life * 5.0) * 0.05 * life, life * 0.55, cos(aSeed * 31.0 + life * 4.0) * 0.05 * life);
    vA = uA * on * (1.0 - life) * smoothstep(0.0, 0.08, life);
    vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = 1.6;
  }`;
const EMBER_FS = `varying float vA; void main(){ if (vA < 0.02) discard; gl_FragColor = vec4(vec3(1.0,0.62,0.25) * vA, vA); }`;

export function setFixtureReach(on) { reachOn = !!on; }
export function initFixtureLights(world) {
  world.fixShadow = []; world.fixLights = [];
  for (let k = 0; k < SH; k++) {
    const L = new THREE.PointLight(0xffffff, 0, 4, 1.6);
    L.castShadow = false; L.shadow.autoUpdate = false; L.shadow.mapSize.set(512, 512); L.shadow.camera.near = .05; L.shadow.camera.far = 9; L.shadow.bias = -.003; L.shadow.normalBias = .02;
    world.scene.add(L); world.fixShadow.push({ L, f: null });
  }
  for (let k = 0; k < POOL; k++) { const L = new THREE.PointLight(0xffffff, 0, 3, 2); world.scene.add(L); world.fixLights.push({ L, f: null }); }
  world.fixU = { uTime: { value: 0 } };
}

/* the toggle: which lights cast shadows (a change recompiles the lit materials once) */
export function setFixtureMode(world, on) {
  world.roomLights?.forEach((rl, k) => { rl.L.castShadow = !on && k < 2; });
  world.fixShadow?.forEach((s) => { s.L.castShadow = !!on; });
  if (world.fixMats) for (const m of [world.fixMats.iron, world.fixMats.soot]) m.visible = !!on;
  if (world.zones) world.assignRoomLights();
}

function mats(world) {
  if (world.fixMats) return world.fixMats;
  const C = world.C, on = world.look?.fixtures !== false;
  const tex = (fn) => {
    const c = document.createElement("canvas"); c.width = 32; c.height = 64; const g = c.getContext("2d"), im = g.createImageData(32, 64);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 32; x++) { const a = Math.max(0, Math.min(1, fn((x + .5) / 32, 1 - (y + .5) / 64))), o = (y * 32 + x) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = a * 255; im.data[o + 3] = 255; }
    g.putImageData(im, 0, 0); return new THREE.CanvasTexture(c);
  };
  // soot: years of smoke up the stone over a torch, darkest just above the flame, spreading and thinning as it climbs
  const sootTex = tex((u, v) => {
    const spread = .3 + .7 * v, e = Math.max(0, 1 - Math.abs(u - .5) * 2 / spread);
    const nz = .78 + .22 * Math.sin(u * 30 + v * 9) * Math.sin(v * 23 + u * 7);
    return Math.pow(e, 1.2) * Math.pow(1 - v, .8) * Math.min(1, v / .1) * nz * 1.5;
  });
  // the band of light a strip light throws down the wall under it: bright right under the tube, fading to the floor
  const bandTex = tex((u, v) => Math.pow(v, 1.8) * (1 - Math.pow(Math.abs(u - .5) * 2, 3)) * Math.min(1, (1 - v) / .05));
  const iron = world.dissolve(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, metalness: .35, flatShading: true }), "attr");
  const soot = world.dissolve(new THREE.MeshStandardMaterial({ color: C("#000000"), roughness: 1, transparent: true, opacity: .85, alphaMap: sootTex, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), "attr");
  iron.visible = soot.visible = on;
  return world.fixMats = { iron, soot, bandTex };
}

/* what this level's lights are */
export function fixtureKind(world) { return world.care > .9 ? "window" : world.base >= 1 ? "tube" : "torch"; }   // (Dlvl 1: windows; 2 and 3: strip lights; 4: torches, and a few strip lights left over)

/* a window well's daylight, registered by basement.js: it lights while NetHack has the floor in front lit */
/* pos: the opening, where its shadows come from. bpos: the patch of floor the sun falls on, which lights the room
   back up, the walls round the window most (an unshadowed pool light, BOUNCE of the window's own) */
const BOUNCE = .4;
/* Look > Long light reach (a test, 2026-12-03): past a torch's 4.6 its light is gone, and with it every shadow; the
   far side of a room was lit only by the shadowless fill. With the switch on, the fixtures reach 1.9 times as far,
   falling off a little faster (REACH_DECAY) so the pool round each looks the same close to: the far side gets a
   weak light of its own, from somewhere, with shadows (a torch: about 3.5 times as much at four squares, still some
   at six). The shadow maps follow a light's reach by themselves. The pool lights without shadows reach further
   through walls too: that's the thing to watch */
let reachOn = false;
const REACH = () => reachOn ? 1.9 : 1, REACH_DECAY = .25;
export function addWindow(world, c, i, pos, id, bpos) {
  (c.fixtures ||= []).push({ kind: "window", id: "w" + id, i, pos: new THREE.Vector3(...pos), bpos: new THREE.Vector3(...bpos), on: 0, want: 0, k: 0, sh: 0, start: -9, ph: 0 });
}

/* a surface that gives light (a tube, a window's pane): the same program as the tubes', so nothing compiles in play */
export function glowMat(world, col, emis) {
  return world.dissolve(new THREE.MeshStandardMaterial({ color: world.C(col), roughness: .35, emissive: world.C(emis), emissiveIntensity: 0 }), "attr");
}

/* called by basement.js for each whole strip light: its middle, the way it runs (t) and out from the wall (n) */
export function addTube(world, c, group, i, pos, t, n) {
  const C = world.C, F = mats(world), mat = glowMat(world, "#9a978e", world.care > 0 ? "#f6ead4" : "#dceae4");
  c.own.push(mat);
  const geo = new THREE.CylinderGeometry(.017, .017, .56, 6); geo.rotateZ(Math.PI / 2);
  const m = new THREE.Mesh(geo, mat), basis = new THREE.Matrix4().makeBasis(t, new THREE.Vector3(0, 1, 0), n);
  m.quaternion.setFromRotationMatrix(basis); m.position.set(pos[0], pos[1], pos[2]); group.add(m);
  // the band of light down the wall under it, laid on the stone
  const W = world.W, dx = Math.round(n.x), dy = Math.round(n.z), x = i % W - dx, y = ((i / W) | 0) - dy, a = dy ? pos[0] : pos[2];
  const Pt = new Patches(); Pt.add(world, x, y, dx, dy, a - .42, a + .42, .02, pos[1] - .03, .008, 4, 8);
  const bm = new THREE.MeshBasicMaterial({ color: C(world.care > 0 ? "#c2b49c" : "#a3bdb4"), alphaMap: F.bandTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  c.own.push(bm);
  const band = new THREE.Mesh(Pt.geo(), bm); band.renderOrder = 6; band.visible = false; group.add(band);
  (c.fixtures ||= []).push({ kind: "tube", id: "u" + Math.round(pos[0] * 100) + "," + Math.round(pos[2] * 100), i, band, pos: new THREE.Vector3(pos[0] + n.x * .1, pos[1] - .07, pos[2] + n.z * .1), mat, on: 0, want: 0, k: 0, sh: 0, start: -9,
    faulty: hash(x, y, 7) < .18 * (1 - (world.care || 0)), ph: hash(x, y, 9) * 50 });
}

/* torches along the walls. With intent first: a pair flanking a door (most doors), one over the stairs; then,
   along the rest of each wall line, one every few squares (laid in world units from the line's own seed,
   never one per square), off the corners and clear of the doors' pairs. At a hand's height. */
export function buildFixtureChunk(world, c, group, cellRng, K) {
  c.fixtures ||= [];
  world.fixGen = (world.fixGen || 0) + 1;
  if (fixtureKind(world) !== "torch") return;
  const M = new Merge(), C = world.C, F = mats(world), V = (x, y, z) => new THREE.Vector3(x, y, z), W = world.W, soot = new Patches();
  const face = (x, y, dx, dy) => world.isWallAt(x, y) && !world.lowWall(x, y) && FLOOR.has(world.kAt(x + dx, y + dy));
  const IRON = C("#3a3835"), IRON2 = C("#2c2b29"), WOOD = C("#4a3626"), HEAD = C("#231d18");
  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0]]) {
      if (!face(x, y, dx, dy)) continue;
      const along = (q) => dy ? [x + q, y] : [x, y + q], A = dy ? x : y;
      const isDoor = (q) => { const [ax, ay] = along(q); return world.kAt(ax, ay) === DOOR; };
      const line = dy ? y * 3 + 1 : x * 3 + (dx > 0 ? 2 : 0);
      let p = null;
      // a door's pair: on the squares either side of it, clear of its dressed stones
      for (const q of [-1, 1]) if (p === null && isDoor(q)) { const [ax, ay] = along(q); if (hash(ax, ay, 31) < .78) p = q < 0 ? A + .56 : A + .44; }
      // over the stairs (a back wall right behind them)
      if (p === null && dy && ![-2, -1, 1, 2].some(isDoor)) {
        const ty = world.typ[(y + 1) * W + x]; if ((ty === STAIRS || ty === LADDER) && world.kAt(x, y + 1) === 7) p = A + .5;
      }
      // the rest: the slot whose spot falls in this square
      if (p === null) {
        if ([-2, -1, 1, 2].some(isDoor)) continue;
        if (![-1, 1].every((q) => { const [ax, ay] = along(q); return face(ax, ay, dx, dy); })) continue;
        const S = dy ? 3.3 : 2.6, off = hash(line, 11, 3) * S;
        let k = Math.floor((A + .5 - off) / S), hit = false;
        for (const kk of [k - 1, k, k + 1]) { const q = off + kk * S + (hash(line, kk, 5) - .5) * .9; if (Math.floor(q) === A) { k = kk; p = Math.min(A + .72, Math.max(A + .28, q)); hit = true; } }
        if (!hit || hash(line, k, 13) > .85) continue;
      }
      const h = .6 + hash(x, y, 17) * .05, base = world.facePoint(x, y, dx, dy, p, h, 0, true);
      const t = dy ? V(1, 0, 0) : V(0, 0, dx > 0 ? -1 : 1), n = V(dx, 0, dy), up = V(0, 1, 0);
      const fr = new THREE.Matrix4().makeBasis(t, up, n).setPosition(base[0], base[1], base[2]);
      const at = (a, b, cc) => fr.clone().multiply(new THREE.Matrix4().makeTranslation(a, b, cc));
      M.add(new THREE.BoxGeometry(.055, .13, .02), at(0, 0, .008), IRON2);                       // the plate, on the stone
      M.add(new THREE.BoxGeometry(.018, .018, .1), at(0, -.035, .055), IRON);                     // the arm
      M.add(new THREE.CylinderGeometry(.03, .022, .04, 7, 1, true), at(0, -.02, .1), IRON);       // the cup it sits in
      const lean = .3 + (hash(x, y, 19) - .5) * .1, stick = at(0, -.02, .1).multiply(new THREE.Matrix4().makeRotationX(lean));
      M.add(new THREE.CylinderGeometry(.016, .012, .24, 6).translate(0, .06, 0), stick, WOOD);
      M.add(new THREE.CylinderGeometry(.027, .022, .06, 7).translate(0, .19, 0), stick, HEAD);    // its head, charred
      const tip = V(0, .22, 0).applyMatrix4(stick);
      // soot up the stone above it
      const sw = .15 + hash(x, y, 29) * .05, top = world.wallTop(base[0] - dx * .01, base[2] - dy * .01, false) - .03;
      if (top > tip.y + .14) soot.add(world, x, y, dx, dy, p - sw, p + sw, tip.y + .08, Math.min(top, tip.y + .7), .01);
      // the flame and its embers
      const fm = new THREE.ShaderMaterial({ uniforms: { uTime: world.fixU.uTime, uA: { value: 0 }, uSeed: { value: hash(x, y, 23) * 40 } }, vertexShader: FLAME_VS, fragmentShader: FLAME_FS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const flame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, .5, 0), fm);
      flame.position.copy(tip).add(V(0, -.02, 0)); flame.scale.set(.19, .27, 1); flame.renderOrder = 7; flame.visible = false; flame.frustumCulled = false; group.add(flame); c.own.push(fm);
      // the air round it glows a little (what the eye does with a flame in the dark)
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: world.blobTex(), color: C("#ff8a40"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
      glow.position.copy(tip).add(V(0, .08, 0)); glow.scale.setScalar(.5); glow.renderOrder = 7; glow.visible = false; group.add(glow); c.own.push(glow.material);
      const eg = new THREE.BufferGeometry(), NE = 3;
      eg.setAttribute("position", new THREE.Float32BufferAttribute(Array.from({ length: NE }, () => [tip.x, tip.y + .05, tip.z]).flat(), 3));
      eg.setAttribute("aSeed", new THREE.Float32BufferAttribute(Array.from({ length: NE }, (_, e) => hash(x, y, 40 + e) * 9), 1));
      const em = new THREE.ShaderMaterial({ uniforms: { uTime: world.fixU.uTime, uA: { value: 0 } }, vertexShader: EMBER_VS, fragmentShader: EMBER_FS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const embers = new THREE.Points(eg, em); embers.renderOrder = 7; embers.visible = false; embers.frustumCulled = false; group.add(embers); c.own.push(em);
      const i = (y + dy) * W + (x + dx);
      c.fixtures.push({ kind: "torch", id: "t" + Math.round(tip.x * 100) + "," + Math.round(tip.z * 100), i, tip, n, flame, embers, glow, pos: tip.clone().add(V(n.x * .03, .08, n.z * .03)), on: 0, want: 0, k: 0, sh: 0, start: -9, ph: hash(x, y, 23) * 50 });
    }
  }
  const m = M.mesh(F.iron); if (m) group.add(m);
  const sg = soot.geo(); if (sg) { const sm = new THREE.Mesh(sg, F.soot); sm.renderOrder = 2; sm.receiveShadow = true; group.add(sm); }
}

/* rooms (floor joined edge to edge, doors not included), for whose fixtures throw shadows */
function rooms(world) {
  const N = world.cls.length, W = world.W, id = world.fixRoom = new Int32Array(N); let r = 0;
  for (let s = 0; s < N; s++) {
    if (id[s] || !FLOOR.has(world.cls[s])) continue;
    r++; const st = [s]; id[s] = r;
    while (st.length) {
      const i = st.pop(), x = i % W;
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        if (j < 0 || j >= N || id[j] || !FLOOR.has(world.cls[j])) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === W - 1)) continue;
        id[j] = r; st.push(j);
      }
    }
  }
}

/* every frame: which burn, how they move, which get a real light, which of those throw shadows */
export function updateFixtures(world, t, dt, hx, hz, reduceMotion) {
  world.fixU.uTime.value = t;
  const all = [];
  for (const c of world.chunks) if (c.group && c.fixtures) for (const f of c.fixtures) all.push(f);
  if (world.fixRoomGen !== world.fixGen || !world.fixRoom) { rooms(world); world.fixRoomGen = world.fixGen; }
  const enabled = world.look?.fixtures !== false, vis = world.visCur, n2 = world.vn2;
  // a new level: nothing carries over (the old level's torches are gone, its rooms numbered differently)
  const lvl = world.where ? world.where.dnum + ":" + world.where.dlevel : "";
  if (lvl !== world.fixLevel) { world.fixLevel = lvl; world.fixHeroRoom = 0; world.fixMem = new Map(); for (const s of [...world.fixShadow, ...world.fixLights]) { s.f = null; s.L.intensity = 0; } }
  /* a chunk rebuilt (a square come into view at its edge, an object picked up off a square plants keep clear of)
     makes its fixtures anew. They're the same torches: they carry on as they were, burning, with their light and
     their shadow, rather than going out and catching again (which was a flicker across the room) */
  const mem = world.fixMem ||= new Map();
  for (const f of all) if (!f.known) {
    f.known = true; const o = mem.get(f.id);
    if (o && o !== f) {
      f.on = o.on; f.want = o.want; f.k = o.k; f.sh = o.sh; f.start = o.start;
      for (const s of world.fixShadow) if (s.f === o) { s.f = f; s.drawn = f; }
    }
    mem.set(f.id, f);
  }
  for (const f of all) {
    const want = enabled && world.lit[f.i] ? 1 : 0;
    if (want && !f.want) f.start = t;            // just lit: it catches (a torch) or stutters on (a tube)
    f.want = want;
    let on;
    if (!want) on = Math.max(0, f.on - dt * (f.kind === "tube" ? 20 : f.kind === "window" ? 1.2 : 2.5));
    else if (f.kind === "window") on = Math.min(1, f.on + dt * 1.2);
    else if (f.kind === "tube") {
      const s = t - f.start;
      on = s > 1.1 || reduceMotion ? 1 : (s < .08 || (s > .22 && s < .3) || (s > .4 && s < .62 && hash(Math.floor(s * 30), f.ph | 0, 3) < .5) ? .15 : 1);
      if (f.faulty && !reduceMotion) { const cyc = (t + f.ph) % 7.3; if (cyc < .5 && hash(Math.floor((t + f.ph) * 22), 1, 5) < .55) on = .1; }   // a faulty one: now and then it stutters, its pool with it
    } else on = Math.min(1, f.on + dt * 1.8);
    f.on = on;
    f.v = vis[f.i] || 0;
    f.fl = reduceMotion ? 1 : .84 + .1 * n2(t * 8.5 + f.ph, 2.1) + .06 * n2(t * 21 + f.ph, 5.7);
    const a = f.on * f.v;
    if (f.kind === "torch") {
      const show = a > .02; f.flame.visible = f.embers.visible = f.glow.visible = show;
      if (show) { f.flame.material.uniforms.uA.value = a; f.embers.material.uniforms.uA.value = reduceMotion ? 0 : a; f.glow.material.opacity = .2 * a * f.fl; }
    } else if (f.kind === "tube") {
      f.mat.emissiveIntensity = 1.3 * f.on * (f.v > .02 ? 1 : 0);
      f.band.visible = a > .02; f.band.material.opacity = .2 * a;
    }
  }
  // shadows: the fixtures of the room you're in (kept while you're in a doorway or a corridor), the ones nearest
  // its middle. A light hands its shadow over only once it's free: the old one fades out first.
  const hr = world.fixRoom[Math.floor(hz) * world.W + Math.floor(hx)] || 0;
  if (hr) world.fixHeroRoom = hr;
  /* (by want, not by how bright it is this instant: a faulty tube's stutter used to hand its shadow away and back,
     the room's light shifting for a second after every flicker) */
  const room = world.fixHeroRoom || 0, mine = all.filter((f) => enabled && f.want && world.fixRoom[f.i] === room);
  if (mine.length > SH) {
    let cx = 0, cz = 0; for (const f of mine) { cx += f.pos.x; cz += f.pos.z; } cx /= mine.length; cz /= mine.length;
    mine.sort((a, b) => Math.hypot(a.pos.x - cx, a.pos.z - cz) - Math.hypot(b.pos.x - cx, b.pos.z - cz)); mine.length = SH;
  }
  const live = new Set(all);
  /* a fixture gone from the scene: its chunk rebuilt (an object picked up, a square seen). If the rebuilt one is
     there, the shadow goes on with it as it was; if the chunk isn't back yet, the light holds where it is a moment
     (gone: a fraction of a second) rather than going out and fading back in once it is */
  for (const s of world.fixShadow) if (s.f && !live.has(s.f)) {
    const nf = all.find((f) => f.id === s.f.id);
    if (nf) { if (!world.fixShadow.some((q) => q.f === nf)) { nf.sh = s.f.sh; s.f = nf; s.drawn = nf; } else s.f = null; }
    else if ((s.gone ??= t) < t - .3) { s.f = null; s.gone = undefined; }
  } else if (s.f) s.gone = undefined;
  for (const s of world.fixShadow) if (s.f && live.has(s.f) && !mine.includes(s.f) && s.f.sh < .01) s.f = null;
  for (const f of mine) if (!world.fixShadow.some((s) => s.f === f)) { const s = world.fixShadow.find((q) => !q.f); if (s) { s.f = f; f.sh = 0; } }
  for (const f of all) {
    const held = world.fixShadow.some((s) => s.f === f);
    if (!held) { f.sh = 0; continue; }
    f.sh += ((mine.includes(f) ? 1 : 0) - f.sh) * Math.min(1, dt * 2.5);
  }
  // the unshadowed pool: the rest that burn where you can see, nearest first; a light being handed over shares
  // between the two (shadowed sh, unshadowed 1 - sh), so the total never jumps
  /* only the room you're in (or last were, while in its doorway or the corridor beyond): the pool's lights cast no
     shadow, so they shone through walls, and another room's torches seen through a doorway lit the corridor you
     walked, on and off as its squares came into sight and went. Other rooms keep their sourceless light (below) */
  const ours = (f) => !room || world.fixRoom[f.i] === room;
  const cand = all.filter((f) => f.on > .05 && f.v > .3 && (f.sh < .99 || f.kind === "window") && ours(f)).sort((a, b) => Math.hypot(a.pos.x - hx, a.pos.z - hz) - Math.hypot(b.pos.x - hx, b.pos.z - hz)).slice(0, POOL);
  for (const f of all) f.k += ((cand.includes(f) ? 1 : 0) - f.k) * Math.min(1, dt * 3);
  const lit = all.filter((f) => f.k > .01 && (f.sh < .99 || f.kind === "window")).sort((a, b) => b.k - a.k).slice(0, POOL);
  const dip = 1 - .75 * (world.dipK || 0);
  const put = (L, f, amt, keepPos) => {
    const P = f.kind === "tube" ? (world.care > 0 ? TUBE_KEPT : TUBE) : f.kind === "window" ? WIN : TORCH;
    L.color.set(P.col); L.distance = P.dist * REACH(); L.decay = P.decay + (REACH() > 1 ? REACH_DECAY : 0);
    // a torch's light shivers a little with its flame, so its shadows are alive
    if (keepPos) { /* its shadow map isn't redrawn this frame: the light stays where the map was drawn from */ }
    else if (f.kind === "torch" && !reduceMotion) L.position.set(f.pos.x + (n2(t * 5 + f.ph, 1.3) - .5) * .03, f.pos.y + (n2(t * 6 + f.ph, 4.1) - .5) * .02, f.pos.z + (n2(t * 5 + f.ph, 7.7) - .5) * .03);
    else L.position.copy(f.pos);
    L.intensity = P.I * amt * f.on * (f.kind === "torch" ? f.fl : 1) * dip;
  };
  /* the shadow maps are redrawn a few at a time, not all every frame: each is the room within the torch's reach
     drawn six times over, and in a room full of monsters (every figure is a few dozen parts) that was most of the
     frame. Redrawn each frame: one in turn, one just given a torch, and the one nearest you while you move (your
     own shadow is the one you'd see lag). The rest keep last frame's, a frame or two old */
  const moved = world.fixHeroAt !== hx + "," + hz; world.fixHeroAt = hx + "," + hz;
  let near = null, nd = 1e9; for (const s of world.fixShadow) if (s.f) { const d = Math.hypot(s.f.pos.x - hx, s.f.pos.z - hz); if (d < nd) { nd = d; near = s; } }
  const act = world.fixShadow.filter((s) => s.f), rr = act.length ? act[(world.fixShRR = ((world.fixShRR || 0) + 1) % 997) % act.length] : null;
  world.fixShadow.forEach((s) => {
    if (!s.f) { s.L.intensity = 0; s.drawn = null; return; }
    const redraw = s.drawn !== s.f || s === rr || (moved && s === near);
    put(s.L, s.f, s.f.sh, !redraw);
    if (redraw) { s.L.shadow.needsUpdate = true; s.drawn = s.f; }
  });
  world.fixLights.forEach((s, j) => {
    const f = lit[j]; s.f = f || null;
    if (!f) { s.L.intensity = 0; return; }
    if (f.kind !== "window") { put(s.L, f, f.k * (1 - f.sh)); return; }
    // a window's pool light is its bounce off the floor, and its direct light too while it has no shadow of its own
    put(s.L, f, f.k * (BOUNCE + (1 - BOUNCE) * (1 - f.sh))); s.L.position.lerpVectors(f.bpos, f.pos, 1 - f.sh);
    s.L.distance = WIN.dist * .8 * REACH();
  });
  // each lit zone: how far its sourceless light gives way to the fixtures burning in its room (a zone is a cut of
  // the lit area, a big room has several; the room decides)
  const burning = new Set(); if (enabled) for (const f of all) if (f.on > .5 && ours(f)) burning.add(world.fixRoom[f.i]);
  for (const z of world.zones || []) {
    let has = false; if (burning.size) for (const i of z.cells) if (burning.has(world.fixRoom[i])) { has = true; break; }
    // a zone just cut (the lit area re-read) starts where it is, not at nothing: that was the room's sourceless light
    // jumping to full and fading back
    z.fixK = z.fixK === undefined ? (has ? 1 : 0) : z.fixK + ((has ? 1 : 0) - z.fixK) * Math.min(1, dt * 2);
  }
}
