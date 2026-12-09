/* Bounce light: light that has hit something lights what's round it. A torch on a wall warms the floor under
   it, and the floor lights the hero's legs and the wall opposite; a lit room's pale light fills the corners;
   lava reddens the walls round it. three's light probe grid (r187, LightProbeGridWebGL) does the work: a probe
   on every square looks round itself at the level as lit (six 8-pixel views), and every lit surface near it
   takes in what it saw, as indirect light.

   - What it sees: the level's own stone, props and fixtures, under the lights that stay put: lit rooms'
     fixtures and sourceless light, lava, glowing water. Not the hero's lamp, nor someone's candle, nor a flash:
     those move every turn, and their bounce would trail behind them. Nor the creatures and the hero.
   - Where: one grid over the whole map, a probe a square. It stays in the scene for good (from the warm-up behind
     the title on): every shader has the grid in it from the start, so none has to be compiled again in play.
   - When: only what changed, a little at a time, nearest the hero first. A square that comes into view (or changes)
     rebakes the probes within 2 squares of it; a light that comes, goes or changes much, the probes in its reach.
     A few milliseconds a frame at most (less while the hero walks). A new level clears it, and the bounce fades in
     once the probes round the hero are done.
   - How strong: Look > Bounce light (0 is off). The stone is dark, so true bounce is a percent or two of the
     direct light and can't be seen; the default, ×16, is for the eye: walls catch the floor's torchlight. */
import * as THREE from "./three.js";
import { LightProbeGridWebGL } from "./vendor/addons/LightProbeGridWebGL.js";
import { COLNO as W, ROWNO as H } from "./winport.js";

const LAYERS = 1, TOP = 1.6, EDGE = 4, FLOOR_DOWN = .45;
const OPT = { cubemapSize: 8, near: .04, far: 26 };
const BUDGET = { still: 4, moving: 1.5 };   // ms a frame for baking (a probe is about 0.75 ms)
const TOUCH = 2, NEAR = 10, RUN = 6;        // a changed square's reach; how near the hero must be done to fade in; probes a bake call

/* the strength, a uniform every world material shares (dissolve adds it), and the grid's soft edge. The grid
   term is scaled where three adds it, so a material without the uniform (it reads 0) takes no bounce at all */
export const bounceU = { value: 0 };
/* while the probes bake, water glows this much more (finish.js rippleWater), and lava 0.4 of it (world3d lavaMat):
   a fountain, a pool or a lava pit is a light to them, so its colour spills on the stone round it. In the picture it's 1 */
export const bakeGlowU = { value: 1 };
export const BAKE = { glow: 40 };
{
  const C = THREE.ShaderChunk;
  C.lightprobes_pars_fragment = C.lightprobes_pars_fragment.replace("bool isInsideLightProbeGrid", `uniform float uBounce;
float bounceEdge( vec3 p, vec3 lo, vec3 hi ) { vec2 d = min( p.xz - lo.xz, hi.xz - p.xz ); return smoothstep( 0.0, ${EDGE.toFixed(1)}, min( d.x, d.y ) ); }
bool isInsideLightProbeGrid`);
  /* inside the grid is a matter of where on the map, not how high. three looks half a probe spacing out along the
     normal, and with one layer that spacing is the grid's whole height: a face looking up from above knee height
     (a boulder's top, a hat, a wall top) looked 0.8 up, came out over the grid and took no bounce at all, a dark
     cap among lit faces. The lookup clamps the height anyway, so the test only needs x and z */
  const ins = "return all( greaterThanEqual( samplePos, probesMin - margin ) ) && all( lessThanEqual( samplePos, probesMax + margin ) );";
  if (C.lightprobes_pars_fragment.includes(ins)) C.lightprobes_pars_fragment = C.lightprobes_pars_fragment.replace(ins, "return all( greaterThanEqual( samplePos.xz, probesMin.xz - margin.xz ) ) && all( lessThanEqual( samplePos.xz, probesMax.xz + margin.xz ) );");
  else console.warn("[bounce] probe grid bounds test not found: high faces looking up take no bounce");
  /* a floor takes part of what the probe saw below it, not only above: a probe hangs at knee height, so lava, a
     pool's glow or a lit floor round it is under it, and a floor facing straight up would see none of it */
  const a = "irradiance += getLightProbeGridIrradiance( probesSH[ i ], probesMin[ i ], probesMax[ i ], probesResolution[ i ], probeWorldPos, probeWorldNormal );";
  if (C.lights_fragment_begin.includes(a)) C.lights_fragment_begin = C.lights_fragment_begin.replace(a, `{
				vec3 bUp_ = getLightProbeGridIrradiance( probesSH[ i ], probesMin[ i ], probesMax[ i ], probesResolution[ i ], probeWorldPos, probeWorldNormal );
				vec3 bDn_ = getLightProbeGridIrradiance( probesSH[ i ], probesMin[ i ], probesMax[ i ], probesResolution[ i ], probeWorldPos, - probeWorldNormal );
				irradiance += uBounce * bounceEdge( probeWorldPos, probesMin[ i ], probesMax[ i ] ) * mix( bUp_, bDn_, ${FLOOR_DOWN.toFixed(2)} * max( probeWorldNormal.y, 0.0 ) );
			}`);
  else console.warn("[bounce] probe grid term not found: bounce light is unscaled");
}

export function initBounce(world) {
  const g = new LightProbeGridWebGL(W, TOP, H, W, LAYERS, H);
  g.position.set(W / 2, TOP / 2, H / 2); g.updateMatrixWorld();
  world.bounce = { g, dirty: new Uint8Array(W * H), n: 0, lights: new Map(), k: 0, ready: false, ms: 0, inScene: false, per: .75 };
}

/* the grid into the scene, baked once (one probe) so it has its texture: that compiles the bake's own shaders, and
   every material compiled after it has the grid in it. Done in the warm-up, behind the title */
export function warmBounce(w) {
  const B = w.bounce; if (!B || B.inScene) return;
  bakeScene(w, () => B.g.bake(w.renderer, w.scene, { ...OPT, start: 0, count: 1 }));
  { // and the glow stand-in's shader, as a probe draws it (a probe beside one, in a scene of its own)
    const sc = new THREE.Scene(), p = new THREE.Vector3(); B.g.getProbePosition(0, 0, 0, p);
    const m = new THREE.Mesh(new THREE.BoxGeometry(.3, .3, .3), glowFor({ emissive: new THREE.Color(.1, .2, .4), emissiveIntensity: .03 })); m.position.copy(p).add(new THREE.Vector3(.6, 0, 0)); sc.add(m);
    B.g.bake(w.renderer, sc, { ...OPT, start: 0, count: 1 }); m.geometry.dispose();
  }
  w.scene.add(B.g); B.inScene = true;
  clearGrid(w);
}

/* every probe back to nothing (a new level: the last one's light is somewhere else) */
function clearGrid(w) {
  const rt = w.bounce.g._renderTarget, R = w.renderer; if (!rt) return;
  const prev = R.getRenderTarget(), cc = R.getClearColor(new THREE.Color()), ca = R.getClearAlpha();
  R.setClearColor(0x000000, 0);
  for (let i = 0; i < rt.depth; i++) { R.setRenderTarget(rt, i); R.clear(true, false, false); }
  R.setRenderTarget(prev); R.setClearColor(cc, ca);
}

export function resetBounce(w) {
  const B = w.bounce; if (!B) return;
  B.dirty.fill(0); B.n = 0; B.lights.clear(); B.k = 0; B.ready = false;
  if (B.inScene) clearGrid(w);
}

function mark(B, x0, y0, x1, y1) {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * W + x; if (!B.dirty[i]) { B.dirty[i] = 1; B.n++; } }
}
/* a square came into view or changed (world.markDirtyAround): the probes round it see something new */
export function touchBounce(w, x, y) { const B = w.bounce; if (B) mark(B, x - TOUCH, y - TOUCH, x + TOUCH + 1, y + TOUCH + 1); }

/* the lights that stay put, each by itself (not by where it is: a torch's flame wanders a hair as it flickers, and
   keyed by place it read as one light going out and another coming, over and over, so the probes round every
   torch were baked again and again, a few milliseconds every frame for good, worst in Minetown's lit streets).
   One that comes or goes, moves (a pooled light handed to another fixture), or brightens or dims by a third, marks
   the probes in its reach. A torch's flicker, or a fade a little at a time, doesn't */
function lightsChanged(w, B) {
  const seen = new Set();
  const hit = (v) => mark(B, v[0] - v[2], v[1] - v[2], v[0] + v[2], v[1] + v[2]);
  const L = (l) => {
    if (!(l.intensity > .05)) return;
    seen.add(l);
    const x = l.position.x, z = l.position.z, r = Math.min(9, l.distance || 9), o = B.lights.get(l);
    if (!o) { const v = [x, z, r, l.intensity]; B.lights.set(l, v); hit(v); return; }
    if ((x - o[0]) ** 2 + (z - o[1]) ** 2 > .25 || Math.abs(r - o[2]) > 1) { hit(o); o[0] = x; o[1] = z; o[2] = r; o[3] = l.intensity; hit(o); }
    else if (Math.abs(l.intensity - o[3]) > Math.max(l.intensity, o[3]) / 3) { o[3] = l.intensity; hit(o); }
  };
  for (const r of w.roomLights || []) L(r.L);
  for (const f of w.fixLights || []) L(f.L);
  for (const f of w.fixShadow || []) L(f.L);
  for (const [l, o] of B.lights) if (!seen.has(l)) { B.lights.delete(l); hit(o); }
}

/* the level as the probes see it: stone, props and lights that stay put; nothing that moves, nothing cut away.
   Nor the small bits that are drawn whatever the view (shadow-only stand-ins, cobweb threads and drips, flames,
   sprites, specks): they add nothing a probe could see, and each probe drew every one of them six times, which
   made a probe in a well-dressed town cost three times what it does without. In a prop, nor its little parts
   either (a door's studs and hinges, a well-head's single stones): Minetown's doors and wells came to most of
   what a probe there drew */
const skipInBake = (o) => (o.isMesh || o.isPoints || o.isSprite) &&
  (o.isSprite || o.isPoints || o.material?.colorWrite === false || o.renderOrder >= 4);
const _s = new THREE.Vector3();
function tinyPart(o) {
  if (!o.isMesh) return false;
  if (o.userData.bakeR === undefined) {   // its size in the world, once (a prop doesn't grow)
    const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
    o.getWorldScale(_s); o.userData.bakeR = g.boundingSphere.radius * Math.max(_s.x, _s.y, _s.z) * (o.isInstancedMesh ? 9 : 1);
  }
  return o.userData.bakeR < .15;
}
/* clear water and glass, to a probe, are only their glow (the colour that spills on the stone round a fountain or
   a pool): a plain glowing stand-in, emissive x intensity x the bake's boost, as the water's own shader gives
   while baking. As themselves (transmission), every face of every probe that saw one drew the whole level round it
   a second time, and needed shaders nothing had compiled: a stall the first time a probe near a well was baked */
const glowStandIns = new Map();
function glowFor(m) {
  const e = m.emissive ? m.emissive.clone().multiplyScalar((m.emissiveIntensity ?? 1) * BAKE.glow) : new THREE.Color(0, 0, 0), k = e.getHexString();
  let s = glowStandIns.get(k); if (!s) glowStandIns.set(k, s = new THREE.MeshBasicMaterial({ color: e }));
  return s;
}
function bakeScene(w, fn) {
  const keep = new Set([w.levelRoot]); for (const [, p] of w.props) if (p.group) keep.add(p.group);
  const hid = [], dim = [], swapped = [];
  for (const o of w.scene.children) if (!o.isLight && !keep.has(o) && o.visible) { o.visible = false; hid.push(o); }
  for (const r of keep) r.traverseVisible((o) => {
    if (o === r) return;
    if (skipInBake(o) || (r !== w.levelRoot && tinyPart(o))) hid.push(o);
    else if (o.isMesh && o.material?.transmission > 0) { swapped.push([o, o.material]); o.material = glowFor(o.material); }
  });
  for (const o of hid) o.visible = false;
  const off = [w.ambient, w.lampLight, w.nightLight, ...(w.candles || []).map((c) => c.L), ...(w.fxLights || [])];
  for (const l of off) if (l && l.intensity) { dim.push([l, l.intensity]); l.intensity = 0; }
  const cut = w.cutU?.value, cx = cut ? cut.x : 0; if (cut) cut.x = 0;
  const k = bounceU.value; bounceU.value = 0;   // one bounce: the probes don't see the last bake's light
  bakeGlowU.value = BAKE.glow;
  const sm = w.renderer.shadowMap;   // the shadow maps drawn for this frame still hold: don't draw them again
  Object.defineProperty(sm, "needsUpdate", { get: () => false, set: () => {}, configurable: true });
  try { fn(); } finally {
    delete sm.needsUpdate; sm.needsUpdate = false;
    bounceU.value = k; bakeGlowU.value = 1; if (cut) cut.x = cx;
    for (const [l, i] of dim) l.intensity = i;
    for (const o of hid) o.visible = true;
    for (const [o, m] of swapped) o.material = m;
  }
}

export function updateBounce(w, t, dt) {
  const B = w.bounce; if (!B) return;
  const want = w.look?.bounce ?? 16;
  B.k = B.ready ? Math.min(1, B.k + dt * 1.5) : 0;   // fades in once what's round the hero is baked
  bounceU.value = want * B.k;
  B.ms = 0;
  if (!want || !w.active || !w.P || w.trans?.mode === "out") return;
  if (!B.inScene) warmBounce(w);   // (no warm-up: ?nowarm)
  lightsChanged(w, B);
  if (!B.n) { B.ready = true; return; }

  // nearest first: the dirty probe nearest the hero, and the dirty ones after it along its row, a run at a time
  const hx = w.P.x, hy = w.P.y, D = B.dirty;
  const moving = t - (w.P.lastMoveT || -9) < .6, budget = moving ? BUDGET.moving : BUDGET.still, t0 = performance.now();
  let near = false;
  bakeScene(w, () => {
    // (not another probe when what's left of the budget won't take one: a probe in town is a few milliseconds)
    while (B.n && performance.now() - t0 < budget && !(B.ms > 0 && budget - (performance.now() - t0) < B.per * .6)) {
      let best = -1, bd = 1e9;
      for (let i = 0; i < D.length; i++) if (D[i]) { const dx = i % W - hx, dy = ((i / W) | 0) - hy, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
      // a run along the row, as long as the time left allows at what a probe has been costing (a town full of
      // buildings costs several times a cave's)
      const left = budget - (performance.now() - t0), cap = Math.max(1, Math.min(RUN, Math.floor(left / B.per)));
      let n = 1; while (n < cap && best + n < D.length && D[best + n] && (best + n) % W) n++;
      const tb = performance.now();
      B.g.bake(w.renderer, w.scene, { ...OPT, start: best, count: n });
      B.per = B.per * .7 + .3 * (performance.now() - tb) / n; B.ms = performance.now() - t0;
      for (let q = 0; q < n; q++) D[best + q] = 0;
      B.n -= n;
    }
  });
  B.ms = performance.now() - t0;
  // ready (the bounce fades in) when nothing dirty is left near the hero
  if (!B.ready) { near = false; for (let i = 0; i < D.length && !near; i++) if (D[i]) { const dx = i % W - hx, dy = ((i / W) | 0) - hy; if (dx * dx + dy * dy < NEAR * NEAR) near = true; } B.ready = !near; }
}
