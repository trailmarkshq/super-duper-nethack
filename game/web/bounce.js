/* Bounce light: light that has hit something lights what's round it. A torch on a wall warms the floor under
   it, and the floor lights the hero's legs and the wall opposite; a lit room's pale light fills the corners;
   lava reddens the walls round it. three's light probe grid (r187, LightProbeGridWebGL) does the work: a probe
   on every square looks round itself at the level as lit (six 8-pixel views), and every lit surface near it
   takes in what it saw, as indirect light.

   - What it sees: the level's own stone, props and fixtures, under the lights that stay put: lit rooms'
     fixtures and sourceless light, lava, glowing water. Not the hero's lamp, nor someone's candle, nor a flash:
     those move every turn, and their bounce would trail behind them. Nor the creatures and the hero.
   - Where: a grid 32 squares wide (the whole map's depth) centred on the hero, one probe a square, re-centred
     when the hero has walked 6 squares from its middle. It fades out over its last 4 squares.
   - When: a few probes a frame (more while the hero stands still, most on arriving), into a second grid; when
     that one is done it takes over in one frame. It rebakes when the lights or the built level change.
   - How strong: Look > Bounce light (0 is off). The stone is dark, so true bounce is a percent or two of the
     direct light and can't be seen; the default, ×16, is for the eye: walls catch the floor's torchlight. */
import * as THREE from "./three.js";
import { LightProbeGridWebGL } from "./vendor/addons/LightProbeGridWebGL.js";
import { COLNO as W, ROWNO as H } from "./winport.js";

const GW = Math.min(32, W), LAYERS = 1, TOP = 1.6, RECENTRE = 6, EDGE = 4;
const OPT = { cubemapSize: 8, near: .04, far: 26 };
const PER = { arrive: 20, still: 10, moving: 4 };   // probes a frame (about 0.75 ms each)

/* the strength, a uniform every world material shares (dissolve adds it), and the grid's soft edge. The grid
   term is scaled where three adds it, so a material without the uniform (it reads 0) takes no bounce at all */
export const bounceU = { value: 0 };
{
  const C = THREE.ShaderChunk;
  C.lightprobes_pars_fragment = C.lightprobes_pars_fragment.replace("bool isInsideLightProbeGrid", `uniform float uBounce;
float bounceEdge( vec3 p, vec3 lo, vec3 hi ) { vec2 d = min( p.xz - lo.xz, hi.xz - p.xz ); return smoothstep( 0.0, ${EDGE.toFixed(1)}, min( d.x, d.y ) ); }
bool isInsideLightProbeGrid`);
  const a = "irradiance += getLightProbeGridIrradiance(";
  if (C.lights_fragment_begin.includes(a)) C.lights_fragment_begin = C.lights_fragment_begin.replace(a, "irradiance += uBounce * bounceEdge( probeWorldPos, probesMin[ i ], probesMax[ i ] ) * getLightProbeGridIrradiance(");
  else console.warn("[bounce] probe grid term not found: bounce light is unscaled");
}

export function initBounce(world) {
  const mk = () => new LightProbeGridWebGL(GW, TOP, H, GW, LAYERS, H);
  world.bounce = { grids: [mk(), mk()], live: null, job: null, dirty: true, sig: "", level: null, k: 0, want: 1, cx: null, ms: 0 };
}

/* what the bake depends on, coarsely: the lights that stay put (where, how bright to a quarter) and the level's
   built chunks. A torch's flicker doesn't count */
function signature(w) {
  let s = "";
  const L = (l) => { if (l.intensity > .05) s += `${Math.round(l.position.x * 4)},${Math.round(l.position.y * 4)},${Math.round(l.position.z * 4)},${Math.round(l.intensity * 4)};`; };
  for (const r of w.roomLights || []) L(r.L);
  for (const f of w.fixLights || []) L(f.L);
  for (const f of w.fixShadow || []) L(f.L);
  s += "|"; for (const c of w.chunks || []) s += (c.group ? c.group.id : 0) + ",";
  return s;
}

/* the level as the probes see it: stone, props and lights that stay put; nothing that moves, nothing cut away */
function bakeScene(w, fn) {
  const keep = new Set([w.levelRoot]); for (const [, p] of w.props) if (p.group) keep.add(p.group);
  const hid = [], dim = [];
  for (const o of w.scene.children) if (!o.isLight && !keep.has(o) && o.visible) { o.visible = false; hid.push(o); }
  const off = [w.ambient, w.lampLight, w.nightLight, ...(w.candles || []).map((c) => c.L), ...(w.fxLights || [])];
  for (const l of off) if (l && l.intensity) { dim.push([l, l.intensity]); l.intensity = 0; }
  const cut = w.cutU?.value, cx = cut ? cut.x : 0; if (cut) cut.x = 0;
  const k = bounceU.value; bounceU.value = 0;   // one bounce: the probes don't see the last bake's light
  const sm = w.renderer.shadowMap;   // the shadow maps drawn for this frame still hold: don't draw them again
  Object.defineProperty(sm, "needsUpdate", { get: () => false, set: () => {}, configurable: true });
  try { fn(); } finally {
    delete sm.needsUpdate; sm.needsUpdate = false;
    bounceU.value = k; if (cut) cut.x = cx;
    for (const [l, i] of dim) l.intensity = i;
    for (const o of hid) o.visible = true;
  }
}

export function updateBounce(w, t, dt) {
  const B = w.bounce; if (!B) return;
  const want = w.look?.bounce ?? 16;
  // a new level: what was baked is somewhere else
  if (B.level !== w.ledger) { B.level = w.ledger; B.job = null; B.dirty = true; B.cx = null; B.k = 0; B.arriving = true; }
  const ready = !!(B.live && B.live.texture);
  B.k = ready ? Math.min(1, B.k + dt * 1.5) : 0;   // a grid fades in when it first arrives
  bounceU.value = want * B.k;
  if (!want || !w.active || !w.P || w.trans) return;

  const px = w.P.x + .5, cx = Math.max(GW / 2, Math.min(W - GW / 2, Math.round(px)));
  if (B.cx === null || Math.abs(px - B.cx) > RECENTRE) { if (!B.job || Math.abs(px - B.job.cx) > RECENTRE) { B.job = null; B.dirty = true; } B.want = cx; }
  const sig = signature(w); if (sig !== B.sig) { B.sig = sig; B.dirty = true; }
  if (!B.job && B.dirty) {
    const g = B.grids[0] === B.live ? B.grids[1] : B.grids[0];
    g.position.set(B.want ?? cx, TOP / 2, H / 2); g.updateMatrixWorld();
    B.job = { g, i: 0, n: GW * LAYERS * H, cx: B.want ?? cx }; B.dirty = false;
  }
  const J = B.job; if (!J) return;
  const moving = t - (w.P.lastMoveT || -9) < .6;
  const per = B.arriving ? PER.arrive : moving ? PER.moving : PER.still;
  const count = Math.min(per, J.n - J.i), t0 = performance.now();
  bakeScene(w, () => J.g.bake(w.renderer, w.scene, { ...OPT, start: J.i, count }));
  B.ms = performance.now() - t0;
  J.i += count;
  if (J.i >= J.n) {   // done: it takes over
    if (B.live) w.scene.remove(B.live);
    w.scene.add(J.g); B.live = J.g; B.cx = J.cx; B.job = null; B.arriving = false;
  }
}
