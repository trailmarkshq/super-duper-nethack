// The first level was somebody's basement. A building went up on top of the old dungeon and its people came
// down here: they ran their pipes and conduit across the ancient stone, fixed a sink to it, patched it with
// concrete where it gave, put up an exit sign and strip lights that have long gone dark, and wrote on the walls.
// The stone is still the dungeon's own (world3d draws it as everywhere else); this is only what was fixed to it.
// Further down (later) the building gives out, and so does all of this.
//
// Since 2026-12-03 (depth.js) the first two levels are still kept, island-style: lime render, pointed paving,
// daylight down window wells (wellsFor), and none of the services, strip lights or writing. All of this is the
// third level, given up on, and a little of it (a few lights, a few marks) is left on the fourth (world.base .35).
//
// What keeps it from looking like a tile set: nothing is laid out by the square. Everything runs along a wall
// in world units, from noise and hashes over that line, so pipes run for a stretch and stop, jog up or down,
// sag between brackets set at uneven spacing; graffiti gathers where people stood (doors, stairs, corners)
// and leaves long stretches bare; paint and paper follow the stone's own waviness.
//
// The rules the plants keep (flora.js) hold here too:
//  - nothing on the floor: it all hangs on the walls, so nothing can be taken for an item, a trap or an
//    engraving. Graffiti is on walls only (engravings are on the floor and matter), never Elbereth, no
//    arrows, and only NetHack's own joke lines (engrave.txt), never the ones that hint at anything;
//  - colour stays dull: NetHack's 16 colours are the only saturated ones, so paint is faded and grimed;
//  - no light of its own: the strip lights and the exit sign are dead. Warm light only comes from NetHack's;
//  - built from the level's seed, so a level you come back to is the same, and it falls into memory with the
//    walls (the renderer's dissolve).

import { COLNO, ROWNO } from "./winport.js";
import { addTube, glowMat, addWindow } from "./fixtures.js";
import { depthLook } from "./depth.js";

import * as THREE from "./three.js";
const sm = (t) => t * t * (3 - 2 * t);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* how much of the basement there is here: 1 on the first level of the main dungeon, nothing anywhere else
   (the test: what lies below comes once this is right). testDepth: the Look panel's preview. */
export function basementFor(dname, depth, testDepth) {
  const L = depthLook(dname, depth, testDepth);
  return !L.main ? 0 : L.depth <= 3 ? 1 : L.depth === 4 ? .35 : 0;   // B1 and B2 still kept (world.care), B3 given up on, and a little of it left on the fourth
}

// ------------------------------------------------------------ small noise (seeded, as flora.js)
const hash = (x, y, z) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
/* smooth noise along a line: n1(a, seed) in 0..1 */
const n1 = (a, s) => { const i = Math.floor(a), f = sm(a - i); return hash(i, s, 3) * (1 - f) + hash(i + 1, s, 3) * f; };
function vnP(x, y, p) { const m = (q) => ((q % p) + p) % p, xi = Math.floor(x), yi = Math.floor(y), u = sm(x - xi), v = sm(y - yi); const a = hash(m(xi), m(yi), 5), b = hash(m(xi + 1), m(yi), 5), c = hash(m(xi), m(yi + 1), 5), d = hash(m(xi + 1), m(yi + 1), 5); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function fbmP(x, y, o, p) { let s = 0, a = .5, f = 1, n = 0; for (let i = 0; i < o; i++) { s += a * vnP(x * f, y * f, p * f); n += a; a *= .5; f *= 2; } return s / n; }
const lin = new Map();
function col(hex) { let c = lin.get(hex); if (!c) { c = new THREE.Color(hex).convertSRGBToLinear(); lin.set(hex, c); } return c; }

/* the brick texture's mean brightness (as stored), so the decal's mortar shading averages out to its own colour */
function wallLuma(t) {
  const im = t?.image; if (!im || !im.getContext) return .2;
  const d = im.getContext("2d").getImageData(0, 0, im.width, im.height).data; let s = 0;
  const L = (c) => c / 255;   // raw, as the shader reads it (a plain sampler doesn't decode sRGB)
  for (let i = 0; i < d.length; i += 16) s += .3 * L(d[i]) + .59 * L(d[i + 1]) + .11 * L(d[i + 2]);
  return Math.max(.02, s / (d.length / 16));
}
/* the materials, made once and kept on the world */
export function basementMats(world) {
  if (world.bmats) return world.bmats;
  const fix = world.dissolve(new THREE.MeshStandardMaterial({ roughness: .7, metalness: .03, vertexColors: true, flatShading: true }), "attr");
  fix.customProgramCacheKey = () => "bm_fix";
  /* decals: a soft edge (spray paint, chalk, stain) drawn as a stipple, the dissolve's own way of fading,
     so there's no sorting of see-through things and it stays crisp at the pixel size */
  const atlas = graffitiAtlas();
  /* and paint lies on the stone, not on a sticker: the decal reads the wall's own normal map and brick texture
     at the wall's own coordinates (wuv: along the wall, up it; buildWallChunk's uv), so the joints and the
     stones' faces light the same through it, and the mortar lines stay dark under the paint */
  const wm = world.wallMat, wallMap = wm.map;
  /* alphaToCoverage: with smooth edges on (multisampling) the paint's alpha becomes how many of the pixel's four
     samples it covers, so its edge gets the same in-between shades as every other edge (world.msU = 1). Without it
     the coverage does nothing and the edge is cut by the dither as before. It stays on either way: switching it
     would build a new shader in play */
  /* depthWrite off: paint has no thickness. Written, each letter stood a hair proud of the wall in the depth the
     contact shadows and ambient occlusion read (world3d aoMat), and threw a little drop shadow away from the lamp
     (2026-12-16). Drawn after the walls (renderOrder, Dc.mesh) so a wall drawn later can't paint over it */
  const decal = world.dissolve(new THREE.MeshStandardMaterial({ map: atlas.tex, normalMap: wm.normalMap, roughness: .85, alphaToCoverage: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), "attr");
  const avg = wallLuma(wallMap);
  { const inner = decal.onBeforeCompile;
    decal.onBeforeCompile = (sh) => {
      inner(sh);
      sh.uniforms.wallMap = { value: wallMap }; sh.uniforms.wallAvg = { value: avg }; sh.uniforms.uMS = world.msU; sh.uniforms.uRender = world.renderU;
      sh.vertexShader = "attribute vec2 wuv;\nattribute float wk;\nvarying vec2 vWuv;\nvarying float vWk;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvWuv = wuv; vWk = wk;");
      sh.fragmentShader = "varying vec2 vWuv;\nvarying float vWk;\nuniform sampler2D wallMap;\nuniform float wallAvg;\nuniform float uMS;\nuniform vec4 uRender;\n" + sh.fragmentShader
        .replace("#include <normalmap_pars_fragment>", THREE.ShaderChunk.normalmap_pars_fragment.replace(/vNormalMapUv/g, "vWuv"))
        .replace("#include <normal_fragment_maps>", THREE.ShaderChunk.normal_fragment_maps.replace(/vNormalMapUv/g, "vWuv").replace("mapN.xy *= normalScale;", "mapN.xy *= normalScale * vWk * (1.0 - uRender.x);"))
        .replace("#include <alphatest_fragment>", `if(uMS>0.5){ diffuseColor.a=clamp((diffuseColor.a-0.08)/0.9,0.0,1.0); if(diffuseColor.a<0.01) discard; }
          else if(diffuseColor.a<bay8(gl_FragCoord.xy*0.5+7.0)*0.9+0.08) discard;
          { vec3 wl_=texture2D(wallMap,vWuv).rgb; float k_=dot(wl_,vec3(.3,.59,.11))/wallAvg; diffuseColor.rgb*=clamp(mix(1.0,k_,.55*vWk*(1.0-uRender.x)),.35,1.15); }`);   /* (on the kept levels' render there are no bricks under the paint) */
    };
    decal.customProgramCacheKey = () => "bm_decal4"; }
  world.SURF?.push({ m: decal, n: wm.normalMap });   // the relief toggle turns it off here too
  return world.bmats = { fix, decal, atlas };
}

// ------------------------------------------------------------ graffiti: one atlas, drawn once
const CW = 256, CH = 128, COLS = 4, ROWS = 8;
const INK = { ochre: "#857a5c", red: "#7a4e47", blue: "#626f7c", teal: "#5c6f68", white: "#bab5a8", soot: "#22201d", violet: "#6b6676", chalk: "#aeaa9e" };
/* NetHack's own wall-writing (engrave.txt), only the jokes: no Elbereth, no trap engravings, nothing that
   points a way or names a danger */
const LINES = ["Kilroy was here", "Frodo lives", "We apologize for the inconvenience.", "Please don't feed the animals.", "For a good time call 8?7-5309",
  "BAD WOLF", "Two thumbs up!", "Hello, World!", "As if!", "Arooo!  Werewolves of Yendor!", "Madam, in Eden, I'm Adam.", "notary sojak", "See you next Wednesday", "Owlbreath"];
const HAND = '"Marker Felt", "Segoe Print", "Chalkboard SE", "Comic Sans MS", cursive';
const BLOCK = '"Arial Black", "Helvetica Neue", Helvetica, Arial, sans-serif';

function graffitiAtlas() {
  const cv = document.createElement("canvas"); cv.width = CW * COLS; cv.height = CH * ROWS;
  const g = cv.getContext("2d"), R = mulberry32(90210), list = [];
  let n = 0;
  const cell = (kind, w, h, draw, extra) => {
    const cx = (n % COLS) * CW, cy = Math.floor(n / COLS) * CH; n++;
    g.save(); g.beginPath(); g.rect(cx + 4, cy + 4, CW - 8, CH - 8); g.clip(); g.translate(cx, cy);
    draw(g, R); g.restore();
    list.push(Object.assign({ kind, w, h, u0: (cx + 4) / cv.width, u1: (cx + CW - 4) / cv.width, v0: 1 - (cy + CH - 4) / cv.height, v1: 1 - (cy + 4) / cv.height }, extra));
  };
  const pick = (a) => a[Math.floor(R() * a.length) % a.length];
  // tags: a quick hand, one colour, a few drips
  for (let q = 0; q < 6; q++) cell("tag", .8, .4, (g, R) => tag(g, R, pick([INK.ochre, INK.red, INK.blue, INK.soot, INK.teal, INK.violet, INK.white])));
  // throw-ups: round bubble letters, filled and outlined; some half rolled over in grey where someone cleaned up
  for (let q = 0; q < 4; q++) cell("throw", .86, .43, (g, R) => throwUp(g, R, q));
  // the lines, in marker or chalk
  for (let q = 0; q < 8; q++) { const t = LINES[(q * 5 + 3) % LINES.length]; cell("line", .82, .41, (g, R) => line(g, R, t, pick([INK.soot, INK.white, INK.red, INK.blue]))); }
  cell("line", .82, .41, (g, R) => kilroy(g, R));
  // tally marks, scratched in: someone counting
  for (let q = 0; q < 2; q++) cell("tally", .6, .3, (g, R) => tally(g, R));
  // a notice taped to the wall, its text long gone to grey; an evacuation plan with the plan worn off
  for (let q = 0; q < 2; q++) cell("notice", .3, .42, (g, R) => notice(g, R));
  cell("plan", .5, .36, (g, R) => plan(g, R));
  // the level painted on the wall, stencilled; B3 is somebody's hand
  for (const t of ["B1", "B2", "B3"]) cell("stencil", .46, .23, (g, R) => stencil(g, R, t), { text: t });
  // the exit sign's face and a rust stain
  cell("exit", .3, .15, (g, R) => exitFace(g, R));
  cell("rust", .1, .5, (g, R) => rust(g, R));
  // concrete patches where the old wall gave and somebody filled it
  for (let q = 0; q < 2; q++) cell("patch", .7, .42, (g, R) => patch(g, R));
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const by = {}; for (const e of list) (by[e.kind] ||= []).push(e);
  return { tex, list, by };
}
function drip(g, x, y, len, w, c) { g.strokeStyle = c; g.lineWidth = w; g.lineCap = "round"; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - .5) * .8, y + len); g.stroke(); g.fillStyle = c; g.beginPath(); g.arc(x, y + len, w * .75, 0, 7); g.fill(); }
function spray(g, c, w) { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = "round"; g.shadowColor = c; g.shadowBlur = w * .9; }
function tag(g, R, c) {
  const L = 4 + Math.floor(R() * 3), x0 = 22 + R() * 14, span = CW - 44 - x0, base = 84 + R() * 10, pts = [];
  for (let l = 0; l < L; l++) {
    const lx = x0 + span * l / L, k = 2 + Math.floor(R() * 3);
    for (let q = 0; q < k; q++) pts.push([lx + R() * span / L * 1.1, base - 18 - R() * 52 * (q % 2 ? 1 : .35) + (l === 0 && q === 1 ? -16 : 0)]);
  }
  spray(g, c, 6 + R() * 3); g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) { const m = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]; g.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]); }
  g.stroke();
  g.beginPath(); g.moveTo(x0 - 6, base + 8); g.bezierCurveTo(x0 + span * .3, base + 18, x0 + span * .7, base - 2, x0 + span + 8, base + 6); g.lineWidth = 3.5; g.stroke();   // the swash under it (no arrowhead)
  g.shadowBlur = 0;
  for (let q = 0; q < 2 + R() * 3; q++) { const p = pts[Math.floor(R() * pts.length)]; drip(g, p[0], p[1] + 3, 8 + R() * 26, 2.2, c); }
}
/* throw-ups: bubble letters drawn by hand, not set in a font. Only round ones (o, c, u, s and an 8), each a
   fat stroke along its own centre line, so the counters close down to slits and nothing has a corner; sized,
   tilted and bounced a little each, every one outlined and laid over the one before, with a shine and a drop
   shadow. No word in it: all o's in a row read as clocks, real letters read as a font. */
const BUB = {   // centre lines in a box -1..1 (y down)
  o: (g) => { g.ellipse(0, 0, .5, .62, 0, 0, 7); },
  c: (g) => { g.ellipse(.05, 0, .52, .62, 0, .75, 5.55); },
  u: (g) => { g.moveTo(-.5, -.66); g.lineTo(-.5, .05); g.bezierCurveTo(-.5, .8, .5, .8, .5, .05); g.lineTo(.5, -.66); },
  s: (g) => { g.moveTo(.62, -.62); g.bezierCurveTo(.3, -.85, -.6, -.8, -.5, -.3); g.bezierCurveTo(-.42, .02, .52, -.08, .5, .32); g.bezierCurveTo(.48, .8, -.4, .82, -.66, .55); },   // open ends, or it closes into an 8
  8: (g) => { g.ellipse(0, -.38, .32, .3, 0, 0, 7); g.moveTo(.42, .3); g.ellipse(0, .3, .42, .36, 0, 0, 7); },
};
const BUB_WORDS = ["sucs", "oc8s", "cusu", "s8co"];
function throwUp(g, R, q) {
  const fills = [INK.ochre, INK.white, INK.teal, INK.red], fill = fills[q % 4], out = q % 4 === 1 ? INK.red : INK.soot;
  const word = BUB_WORDS[q % 4], n = word.length, S = 32, step = (CW - 92) / (n - 1);
  const ls = [...word].map((ch, i) => ({ ch, x: 46 + i * step + (R() - .5) * 8, y: CH / 2 + 4 + (R() - .5) * 14, s: S * (.88 + R() * .28), r: (R() - .5) * .45 }));
  const path = (l) => { g.save(); g.translate(l.x, l.y); g.rotate(l.r); g.scale(l.s, l.s); g.beginPath(); BUB[l.ch](g); g.restore(); };
  g.lineJoin = g.lineCap = "round";
  // the drop shadow first, all of it, down and to the right
  g.save(); g.translate(5, 6); g.strokeStyle = "rgba(20,18,16,.55)"; for (const l of ls) { path(l); g.lineWidth = l.s * .86; g.stroke(); } g.restore();
  for (const l of ls) {   // then each letter, outline and fill, over the one before
    path(l); g.strokeStyle = out; g.lineWidth = l.s * .86; g.stroke();
    path(l); g.strokeStyle = fill; g.lineWidth = l.s * .6; g.stroke();
    g.save(); g.translate(l.x - l.s * .28, l.y - l.s * .4); g.rotate(l.r - .6);   // the shine, a quick tick top left
    g.strokeStyle = "rgba(235,230,215,.6)"; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, l.s * .22, Math.PI * 1.05, Math.PI * 1.6); g.stroke(); g.restore();
  }
  for (let k = 0; k < 1 + R() * 3; k++) { const l = ls[Math.floor(R() * n)]; drip(g, l.x + (R() - .5) * l.s * .5, l.y + l.s * .62, 6 + R() * 20, 2.4, fill); }
  if (q >= 2) { // rolled over: a grey patch of newer paint across part of it, its edge ragged
    g.fillStyle = "#77746c"; g.beginPath(); const x = 196 + R() * 22; g.moveTo(x, 0);   // over the last letter only: three stay clear
    for (let y = 0; y <= CH; y += 8) g.lineTo(x + (R() - .5) * 10, y);
    g.lineTo(CW, CH); g.lineTo(CW, 0); g.fill();
  }
}
function line(g, R, t, c) {
  g.fillStyle = c; g.textBaseline = "middle"; g.textAlign = "center";
  const words = t.split(" "), lines = t.length > 16 ? [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ")] : [t];
  g.translate(CW / 2, CH / 2); g.rotate((R() - .5) * .12);
  const fs = lines.length > 1 ? 30 : 38; g.font = `${fs}px ${HAND}`;
  let wmax = 0; for (const l of lines) wmax = Math.max(wmax, g.measureText(l).width);
  const k = Math.min(1, (CW - 30) / wmax); g.scale(k, k);
  if (c === INK.white) { g.globalAlpha = .85; }
  lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * fs * 1.1));
  g.globalAlpha = 1;
}
function kilroy(g, R) {
  const c = INK.soot; g.strokeStyle = c; g.fillStyle = c; g.lineWidth = 4; g.lineCap = "round";
  g.beginPath(); g.moveTo(40, 70); g.lineTo(216, 70); g.stroke();                       // the wall he looks over
  g.beginPath(); g.arc(128, 70, 30, Math.PI, 0); g.stroke();                            // his head
  for (const ex of [116, 140]) { g.beginPath(); g.arc(ex, 56, 4, 0, 7); g.fill(); }
  g.beginPath(); g.moveTo(126, 60); g.quadraticCurveTo(122, 92, 132, 94); g.quadraticCurveTo(140, 92, 132, 64); g.stroke();   // the nose over the wall
  for (const hx of [82, 174]) for (let f = 0; f < 3; f++) { g.beginPath(); g.arc(hx + f * 7 - 7, 70, 3.5, Math.PI, 0); g.stroke(); }
  g.font = `22px ${HAND}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("Kilroy was here", 128, 108);
}
function tally(g, R) {
  g.strokeStyle = INK.chalk; g.lineWidth = 3; g.lineCap = "round"; g.globalAlpha = .9;
  const groups = 3 + Math.floor(R() * 4); let x = 22;
  for (let q = 0; q < groups; q++) {
    const y0 = 34 + (R() - .5) * 8, last = q === groups - 1 ? 1 + Math.floor(R() * 4) : 5;
    for (let s = 0; s < Math.min(4, last); s++) { g.beginPath(); g.moveTo(x + s * 10 + (R() - .5) * 2, y0); g.lineTo(x + s * 10 + (R() - .5) * 4, y0 + 52 + (R() - .5) * 6); g.stroke(); }
    if (last === 5) { g.beginPath(); g.moveTo(x - 6, y0 + 40); g.lineTo(x + 38, y0 + 10); g.stroke(); }
    x += 52;
  }
  g.globalAlpha = 1;
}
function notice(g, R) {
  // the cell is stretched to the decal's .3 x .42, so the sheet fills it; its lines are drawn thin to come out even
  g.fillStyle = "#a39d8c"; g.fillRect(22, 8, 212, 112);
  g.fillStyle = "#958f80"; g.beginPath(); g.moveTo(234, 120); g.lineTo(196, 120); g.lineTo(234, 104); g.fill();   // a corner curling off
  g.fillStyle = "#3a3733"; g.fillRect(40, 16, 176, 7);                                                              // the heading
  g.fillStyle = "#857f72";
  for (let l = 0; l < 9; l++) g.fillRect(40, 32 + l * 9.5, 176 * (.45 + R() * .55), 2.2);                           // the text, gone to grey
  g.fillStyle = "rgba(196,186,150,.75)"; for (const x of [34, 206]) g.fillRect(x, 4, 18, 9);                       // tape
}
function plan(g, R) {
  g.fillStyle = "#4a4741"; g.fillRect(28, 8, 200, 112);   // the frame
  g.fillStyle = "#9d988a"; g.fillRect(34, 14, 188, 100);
  g.fillStyle = "#6c4a40"; g.fillRect(34, 14, 188, 12);   // its title bar, red once
  g.strokeStyle = "rgba(70,66,60,.35)"; g.lineWidth = 2;
  for (let q = 0; q < 5; q++) { const x = 44 + R() * 120, y = 34 + R() * 50; g.strokeRect(x, y, 20 + R() * 40, 14 + R() * 24); }
  g.fillStyle = "rgba(185,180,165,.85)"; for (let q = 0; q < 7; q++) { g.beginPath(); g.ellipse(50 + R() * 160, 40 + R() * 60, 20 + R() * 30, 10 + R() * 18, R(), 0, 7); g.fill(); }   // rubbed away
}
function stencil(g, R, t) {
  const hand = t === "B3";
  g.textAlign = "center"; g.textBaseline = "middle";
  if (hand) {   // sprayed freehand by someone who went on counting
    spray(g, INK.white, 7); g.font = `bold 84px ${HAND}`; g.fillStyle = INK.white; g.shadowColor = INK.white; g.shadowBlur = 6;
    g.translate(CW / 2, CH / 2 + 4); g.rotate(-.06); g.fillText(t, 0, 0); g.shadowBlur = 0;
    drip(g, 8, 30, 22, 2.2, INK.white); drip(g, -30, 28, 14, 2.2, INK.white);
    return;
  }
  g.font = `900 96px ${BLOCK}`; g.fillStyle = INK.white; g.shadowColor = INK.white; g.shadowBlur = 5;   // the overspray round a stencil
  g.fillText(t, CW / 2, CH / 2 + 4); g.shadowBlur = 0;
  g.globalCompositeOperation = "destination-out";   // the stencil's bridges
  g.fillRect(0, CH / 2 + 1, CW, 5);
  g.fillRect(CW / 2 - 38, 0, 4, CH);
  g.globalCompositeOperation = "source-over";
  g.fillStyle = "rgba(60,56,50,.55)"; for (let q = 0; q < 30; q++) g.fillRect(R() * CW, R() * CH, 2 + R() * 10, 2 + R() * 6);   // worn
}
function exitFace(g, R) {
  g.fillStyle = "#4d6656"; g.fillRect(8, 8, CW - 16, CH - 16);   // its green, dead and dusty
  g.fillStyle = "#c4c1b5";
  g.fillRect(170, 22, 50, 84); g.fillStyle = "#4d6656"; g.fillRect(178, 30, 34, 76);   // the doorway
  g.fillStyle = "#c4c1b5"; g.strokeStyle = "#c4c1b5"; g.lineCap = "round";
  g.beginPath(); g.arc(122, 30, 10, 0, 7); g.fill();   // the running figure
  g.lineWidth = 12; g.beginPath(); g.moveTo(116, 46); g.lineTo(104, 76); g.stroke();
  g.lineWidth = 9; g.beginPath(); g.moveTo(104, 76); g.lineTo(124, 90); g.lineTo(122, 108); g.moveTo(104, 76); g.lineTo(88, 96); g.lineTo(70, 98);
  g.moveTo(114, 50); g.lineTo(136, 62); g.lineTo(150, 54); g.moveTo(114, 50); g.lineTo(94, 58); g.lineTo(84, 74); g.stroke();
  g.fillStyle = "rgba(40,40,36,.35)"; for (let q = 0; q < 40; q++) g.fillRect(R() * CW, R() * CH, 2 + R() * 6, 2 + R() * 4);   // dust
}
function rust(g, R) {
  const gr = g.createLinearGradient(0, 0, 0, CH);
  gr.addColorStop(0, "rgba(96,58,34,.95)"); gr.addColorStop(.35, "rgba(92,60,38,.6)"); gr.addColorStop(1, "rgba(90,62,40,0)");
  g.fillStyle = gr;
  for (let q = 0; q < 5; q++) { const x = 80 + R() * 90, w = 8 + R() * 22; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + w, 0); g.lineTo(x + w * .6 + (R() - .5) * 10, CH * (.6 + R() * .4)); g.lineTo(x + w * .3, CH * (.5 + R() * .5)); g.fill(); }
}

function patch(g, R) {   // a concrete repair: a ragged patch of grey, trowelled, with a hairline crack
  const pts = [], n = 14;
  for (let q = 0; q < n; q++) { const a = q / n * Math.PI * 2, r = .78 + R() * .22; pts.push([128 + Math.cos(a) * 112 * r, 64 + Math.sin(a) * 54 * r]); }
  g.fillStyle = "#5f5c56"; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x + 3, y + 3) : g.moveTo(x + 3, y + 3)); g.closePath(); g.fill();   // its edge, in shadow
  g.fillStyle = "#86837b"; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill();
  g.save(); g.clip();
  for (let q = 0; q < 9; q++) { g.strokeStyle = R() < .5 ? "rgba(150,146,136,.5)" : "rgba(92,89,83,.45)"; g.lineWidth = 3 + R() * 4; g.beginPath(); g.arc(30 + R() * 200, 20 + R() * 90, 30 + R() * 50, R() * 6, R() * 6 + 1.4); g.stroke(); }   // the trowel's arcs
  for (let y = 0; y < CH; y += 2) for (let x = 0; x < CW; x += 2) if (R() < .06) { g.fillStyle = R() < .5 ? "rgba(60,58,54,.5)" : "rgba(160,156,146,.4)"; g.fillRect(x, y, 2, 2); }
  g.strokeStyle = "rgba(45,43,40,.8)"; g.lineWidth = 1.5; g.beginPath(); let x = 40 + R() * 60, y = 30 + R() * 30; g.moveTo(x, y);
  for (let q = 0; q < 8; q++) { x += 12 + R() * 14; y += (R() - .4) * 14; g.lineTo(x, y); }
  g.stroke(); g.restore();
}

// ------------------------------------------------------------ geometry
class Fx {   // fixtures: triangles with normals and a colour per vertex
  constructor() { this.pos = []; this.nrm = []; this.col = []; }
  add(geo, m, c) {
    const g = geo.index ? geo.toNonIndexed() : geo; if (g !== geo) geo.dispose();
    g.applyMatrix4(m);
    const P = g.attributes.position.array, Nn = g.attributes.normal.array;
    for (let i = 0; i < P.length; i++) { this.pos.push(P[i]); this.nrm.push(Nn[i]); }
    for (let i = 0; i < P.length / 3; i++) this.col.push(c.r, c.g, c.b);
    g.dispose();
  }
  mesh(mat) {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; return m;
  }
}
/* how much of the wall shows through: paint and stains take all of it; paper on the wall some; the exit
   sign is its own box and a concrete patch filled the joints, so none */
const RELIEF = { notice: .45, plan: .45, exit: 0, patch: 0 };
class Dc {   // decals: each a small grid that follows the wall's surface
  constructor(U) { this.U = U; this.pos = []; this.nrm = []; this.uv = []; this.wuv = []; this.wk = []; this.ix = []; }
  grid(pt, n, e, NU = 8, NV = 4) {   // pt(u, v) -> [x, y, z] for u, v in 0..1 (left to right, bottom to top)
    const b = this.pos.length / 3;
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU, v = j / NV, p = pt(u, v);
      this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], .02, n[1]); this.uv.push(e.u0 + (e.u1 - e.u0) * u, e.v0 + (e.v1 - e.v0) * v);
      this.wuv.push((n[0] !== 0 ? p[2] : p[0]) / this.U, p[1]);   // where on the wall's own texture this is (buildWallChunk's uv)
      this.wk.push(RELIEF[e.kind] ?? 1);
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const q = b + j * (NU + 1) + i; this.ix.push(q, q + 1, q + NU + 2, q, q + NU + 2, q + NU + 1); }
  }
  mesh(mat) {
    if (!this.ix.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("wuv", new THREE.Float32BufferAttribute(this.wuv, 2));
    g.setAttribute("wk", new THREE.Float32BufferAttribute(this.wk, 1));
    g.setIndex(this.ix);
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.renderOrder = 1; return m;
  }
}
const V = (x, y, z) => new THREE.Vector3(x, y, z), Y = V(0, 1, 0);
const M4 = () => new THREE.Matrix4();
const cyl = (r, L, seg = 7) => new THREE.CylinderGeometry(r, r, L, seg, 1);
/* a cylinder from a to b */
function rod(F, a, b, r, c, seg = 7) {
  a = V(...a); b = V(...b);
  const d = b.clone().sub(a), L = d.length(); if (L < 1e-4) return;
  const m = M4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize())); m.setPosition(a.clone().add(b).multiplyScalar(.5));
  F.add(cyl(r, L, seg), m, c);
}
/* a box between two points (its length along them), w wide sideways and t thick */
function bar(F, a, b, w, t, c, side) {
  a = V(...a); b = V(...b);
  const d = b.clone().sub(a), L = d.length(); if (L < 1e-4) return;
  const z = d.normalize(), x = side.clone().normalize(), y = new THREE.Vector3().crossVectors(z, x).normalize(), x2 = new THREE.Vector3().crossVectors(y, z);
  const m = M4().makeBasis(x2, y, z); m.setPosition(a.clone().add(b).multiplyScalar(.5));
  F.add(new THREE.BoxGeometry(w, t, L), m, c);
}

// ------------------------------------------------------------ window wells
/* On the kept levels (depth.js care) some rooms have a window high in the back wall, barred, onto a light well:
   daylight comes down it and falls across the floor in front (world3d draws the beam in the air and the patch it
   lights, updateWells). From the engine's layout, so a window never moves or appears as more is seen; one at most
   per stretch of back wall, inside one square, off the doors. It gives light only while NetHack has the floor in
   front of it lit and in sight: a dark room's window is grimed over, or it's night up there. */
export function wellsFor(world, cellRng) {
  const care = world.care || 0;
  if (world.wellsLay === world.lay && world.wellsCare === care) return world.wells;
  for (const w of world.wells || []) w.mat?.dispose();
  world.wellsLay = world.lay; world.wellsCare = care; world.wells = [];
  if (!(care > .9) || !world.lay) return world.wells;   // (only the first level has windows: the second is lit by its strip lights)
  const face = (x, y) => world.trueWall(x, y) && !world.trueLowWall(x, y) && world.trueRoom(x, y + 1);
  for (let y = 0; y < ROWNO - 2; y++) for (let x = 0; x < COLNO; x++) {
    if (!face(x, y) || face(x - 1, y)) continue;
    let x1 = x; while (face(x1 + 1, y)) x1++;
    const n = x1 - x + 1; if (n < 3) continue;
    // the room's light: a window every few squares along its back wall, off the ends (a corner, a door)
    const r = cellRng(5, y * COLNO + x, 307), kept = care > .5;
    for (let X = x + 1 + Math.floor(r() * Math.min(2, n - 2)); X <= x1 - 1; X += 2 + Math.floor(r() * 2)) {
      if (r() > care + .15) continue;
      if (!world.trueRoom(X, y + 1) || !world.trueRoom(X, y + 2)) continue;   // room for its light to fall
      const a = X + .5 + (r() - .5) * .3, hw = .28;
      const top = Math.min(world.wallTop(a - hw - .05, y + .98, false, false, true), world.wallTop(a, y + .98, false, false, true), world.wallTop(a + hw + .05, y + .98, false, false, true));
      if (top < 1.0) continue;
      // (the first level's taller walls: the extra is above the window, which stays where it was)
      const y1 = Math.min(top, 1.15) - (kept ? .17 : .08), y0 = y1 - .27, fz = world.facePoint(X, y, 0, 1, a, (y0 + y1) / 2, 0, false)[2];
      world.wells.push({ x: X, y, a, hw, y0, y1, fz, k: 0, mat: null });
    }
  }
  return world.wells;
}
/* whether a0..a1 along a back wall line, h0..h1 up, comes near a window (pipes, lights and marks keep clear) */
function nearWell(world, L, a0, a1, h0 = 0, h1 = 2) {
  if (!L.dy || !world.wells) return false;
  for (const w of world.wells) if (w.y === L.y && a1 > w.a - w.hw - .12 && a0 < w.a + w.hw + .12 && h1 > w.y0 - .1 && h0 < w.y1 + .12) return true;
  return false;
}

// ------------------------------------------------------------ the walls, line by line
const P = { pipe: "#4e4f4b", gas: "#5e5640", cond: "#575651", clamp: "#383734", house: "#6f6d66", tube: "#97948b", cap: "#4a4843", plate: "#86837a", box: "#4d4c47", sign: "#8c8a80", cage: "#2f2e2c", glass: "#434646", };
const inb = (x, y) => x >= 0 && y >= 0 && x < COLNO && y < ROWNO;
const room = (K, k) => k === K.ROOM || k === K.FEAT || k === K.FOUNT;

/* A line of wall: every open face along one row (faces looking south, at the north walls of rooms) or one
   column (faces looking east or west). a runs along it in world units. Everything on it is decided from the
   line and a, never from the square, so it reads the same however much of the wall is known. */
function lineOf(world, cellRng, dx, dy, x, y) {
  const id = dy ? y : x, key = dy ? 0 : dx > 0 ? 1 : 2, r = cellRng(key, id, 141), s = Math.floor(r() * 1e6);
  // the services: [radius, out, base height, colour, how often present, how long its runs, sag]
  const svc = [];
  if (r() < .75) svc.push({ r: .03, h: .86 + r() * .08, c: P.pipe, th: .38 + r() * .12, f: .13 + r() * .08, sag: .018 + r() * .02, step: .07 + r() * .06, s: s + 1 });
  if (r() < .45) svc.push({ r: .018, h: .7 + r() * .1, c: P.gas, th: .5 + r() * .1, f: .17 + r() * .1, sag: .012, step: .05 + r() * .05, s: s + 2 });
  if (r() < .6) svc.push({ r: .011, h: .55 + r() * .12, c: P.cond, th: .45 + r() * .1, f: .2 + r() * .1, sag: .006, step: .1 + r() * .1, s: s + 3, cond: true });
  return { id, key, s, svc, x, y, dx, dy };
}
/* a service's height at a (before sag): flat stretches at a few levels, jogging between them */
function svcH(v, a) {
  const k = Math.floor(a / 2.7 + hash(v.s, 1, 9) * 3), lv = Math.round((hash(k, v.s, 11) - .5) * 2.4);
  return v.h + lv * v.step * .5;
}
/* where the brackets are along a service: about one a metre, unevenly */
function brackets(v, a0, a1) {
  const out = [], sp = .85;
  for (let k = Math.floor(a0 / sp) - 1; k <= Math.ceil(a1 / sp) + 1; k++) { const p = k * sp + hash(k, v.s, 13) * .5; if (p >= a0 && p < a1) out.push(p); }
  return out;
}
function sagAt(v, a) {
  const sp = .85, k0 = Math.floor(a / sp) + 1;
  let lo = -1e9, hi = 1e9;
  for (let k = k0 - 2; k <= k0 + 1; k++) { const p = k * sp + hash(k, v.s, 13) * .5; if (p <= a && p > lo) lo = p; if (p > a && p < hi) hi = p; }
  return hi - lo > 0 && hi < 1e8 && lo > -1e8 ? v.sag * Math.sin(Math.PI * (a - lo) / (hi - lo)) * (hi - lo) / 1.1 : 0;
}

export function buildBasementChunk(world, c, group, cellRng, K, TYP) {
  const amt = world.base || 0; if (amt <= 0) return;
  const care = world.care || 0;
  wellsFor(world, cellRng);
  const mats = basementMats(world), A = mats.atlas, F = new Fx(), D = new Dc(world.WALL_U);
  const kAt = (x, y) => world.kAt(x, y);
  const wallFace = (x, y, dx, dy) => world.isWallAt(x, y) && !world.lowWall(x, y) && room(K, kAt(x + dx, y + dy));
  /* the wall square holding position a on the line (x, y fixed by the line) */
  const cellAt = (L, a) => L.dy ? [Math.floor(a), L.y] : [L.x, Math.floor(a)];
  const openAt = (L, a) => { const [x, y] = cellAt(L, a); return wallFace(x, y, L.dx, L.dy); };
  const topAt = (L, a) => { const [x, y] = cellAt(L, a), p = world.facePoint(x, y, L.dx, L.dy, a, 0, -.002, false); return world.wallTop(p[0], p[2], false); };
  const fp = (L, a, h, o, wob) => { const [x, y] = cellAt(L, a); return world.facePoint(x, y, L.dx, L.dy, a, h, o, wob); };
  const C = (h) => col(h);
  /* what lies near (doors, stairs and corners draw people, and their marks, to them), and whether a wall is
     there: asked of the level as it is (the engine's layout), not of what the hero has seen: what goes
     on a wall is decided by these, so it's the same from the first look and doesn't change or move as more of the
     room comes into view. It's drawn once the squares it's on are shown */
  const tFace = (x, y, dx, dy) => world.trueWall(x, y) && !world.trueLowWall(x, y) && world.trueRoom(x + dx, y + dy);
  const tOpenAt = (L, a) => { const [x, y] = cellAt(L, a); return tFace(x, y, L.dx, L.dy); };
  const tTopAt = (L, a) => { const [x, y] = cellAt(L, a), p = world.facePoint(x, y, L.dx, L.dy, a, 0, -.002, false); return world.wallTop(p[0], p[2], false, false, true); };
  const tHotAt = (L, a) => {
    const [x, y] = cellAt(L, a); let h = 0;
    for (let q = -2; q <= 2; q++) {
      const [qx, qy] = L.dy ? [x + q, y] : [x, y + q];
      if (world.trueDoor(qx, qy)) h = Math.max(h, 1 - Math.abs(q) * .3);
      if (!world.trueWall(qx, qy) || !world.trueRoom(qx + L.dx, qy + L.dy)) h = Math.max(h, .45 - Math.abs(q) * .15);   // the line ends: a corner
    }
    for (let r = 1; r <= 3; r++) for (let q = -2; q <= 2; q++) {
      const [qx, qy] = L.dy ? [x + q, y + r] : [x + r * L.dx, y + q];
      if (inb(qx, qy) && world.trueStairs(qx, qy)) h = Math.max(h, .9 - r * .15);
    }
    return h;
  };
  /* the mark in slot k of a wall line (layer 0, or 1 over it near doors and stairs), or null: from the line and
     the layout alone, so any square can ask about its neighbours' */
  const SL = 1.27, LETTERS = { tag: 1, throw: 1, line: 1 }, GRAFFITI = { tag: 1, throw: 1, line: 1, tally: 1 };
  const markAt = (L, k, layer) => {
    const so = hash(L.key, L.id, 81) * SL, r = mulberry32((k * 7919 + layer * 104729 + L.s) | 0); r(); r();
    const ctr = so + k * SL + SL * (.2 + r() * .6);
    const hot = tHotAt(L, ctr), wild = n1(ctr * .35, L.s + 9);
    /* a baseline along every wall, not only where people pass (hot: doors and stairs): the second level (kept, but
       not well) a little over the third, whose own wear (pipes, rust, patches) does the rest */
    const base = care > .9 ? .12 : care > 0 ? .56 : .42;
    const p = layer ? hot * .45 : clamp(base + hot * .75 + (wild - .5) * .7, 0, .9);
    if (r() > p * amt) return null;
    const kind = pickW(r, { tag: 4, throw: 1.2 * (1 - hot * .5), line: 2.2, tally: .7 + hot, notice: .8, plan: .2, patch: layer ? 0 : 1.1 * (1 - hot) });
    // the kept levels: lime over all of it on the first; on the second they don't keep up: most of the writing shows,
    // and some of the patching
    if (care > 0 && (GRAFFITI[kind] || kind === "patch") && (care > .9 || hash(k + 31, L.s, 83 + layer) < (kind === "patch" ? .5 : .1))) return null;
    const set = A.by[kind], e = set[Math.floor(r() * set.length) % set.length];
    const w = e.w * (.75 + r() * .45), hh = e.h * w / e.w, a0 = ctr - w / 2, a1 = ctr + w / 2;
    if (!tOpenAt(L, a0 + .02) || !tOpenAt(L, a1 - .02)) return null;
    const top = Math.min(tTopAt(L, a0), tTopAt(L, ctr), tTopAt(L, a1)) - .05;
    const want = kind === "notice" || kind === "plan" ? .5 + r() * .12 : kind === "patch" ? .1 + r() * .4 : kind === "tally" ? .25 + r() * .3 : .12 + r() * .48;
    const h0 = Math.min(want, top - hh); if (h0 < .03) return null;
    if (nearWell(world, L, a0, a1, h0, h0 + hh)) return null;
    return { kind, e, ctr, a0, a1, h0, h1: h0 + hh, o: kind === "patch" ? .012 : .016 + layer * .004 };
  };
  /* writing is never half covered by another mark (that left a lone letter showing): where two would overlap and
     either has letters in it, the one in the later slot (or the upper layer) isn't painted. A patch of concrete
     lies under everything and covers nothing */
  const covered = (L, m, k, layer) => {
    if (m.kind === "patch") return false;
    for (let kk = k - 2; kk <= k + 2; kk++) for (let ll = 0; ll < 2; ll++) {
      if (!(ll < layer || (ll === layer && kk < k))) continue;
      const o = markAt(L, kk, ll); if (!o || o.kind === "patch") continue;
      if (!(LETTERS[m.kind] || LETTERS[o.kind])) continue;
      if (o.a0 < m.a1 + .03 && m.a0 < o.a1 + .03 && o.h0 < m.h1 + .03 && m.h0 < o.h1 + .03) return true;
    }
    return false;
  };
  /* a decal on the wall from a0 to a1 along it, h0 to h1 high, following the stone (left to right as you face it) */
  const decal = (L, e, a0, a1, h0, h1, o = .014) => {
    const flip = L.dy ? false : L.dx > 0;   // facing east, left to right as you face it runs north (falling z)
    D.grid((u, v) => fp(L, flip ? a1 - (a1 - a0) * u : a0 + (a1 - a0) * u, h0 + (h1 - h0) * v, o, true), [L.dx, L.dy], e, Math.max(2, Math.round((a1 - a0) * 10)), Math.max(2, Math.round((h1 - h0) * 8)));
  };
  // where the way out is: the up stairs, and the wall the exit sign hangs on (the nearest full wall north of them)
  let up = null;
  for (let y = c.y0 - 5; y < c.y1 + 5 && !up; y++) for (let x = c.x0 - 3; x < c.x1 + 3; x++) {
    if (!inb(x, y)) continue;
    const i = y * COLNO + x; if (world.cls[i] === K.FEAT && world.typ[i] === TYP.STAIRS && world.propKey(i) === "stairs:up") { up = [x, y]; break; }
  }
  let signAt = null;
  if (up && care <= 0 && amt >= 1) for (let yy = up[1] - 1; yy >= up[1] - 5; yy--) {
    if (wallFace(up[0], yy, 0, 1)) { signAt = [up[0], yy]; break; }
    if (world.isWallAt(up[0], yy)) break;
  }

  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    if (!world.isWallAt(x, y) || world.lowWall(x, y)) continue;
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0]]) {
      if (!wallFace(x, y, dx, dy)) continue;
      const L = lineOf(world, cellRng, dx, dy, x, y), side = dy ? V(1, 0, 0) : V(0, 0, 1);
      const A0 = dy ? x : y, A1 = A0 + 1;
      // the line goes on past this square either way, or stops here at a corner or a door
      const goesLo = openAt(L, A0 - .5), goesHi = openAt(L, A1 + .5);
      const lo = goesLo ? A0 : A0 + .1, hi = goesHi ? A1 : A1 - .1;

      // ---- pipes and conduit, run along the line in short straight pieces (so they can sag and jog)
      for (const v of care > .9 ? [] : L.svc) {   // (the first level: the services are out of sight; the second has fewer)
        const out = .035 + v.r, here = (a) => n1(a * v.f, v.s) > v.th + .3 * (1 - amt) + .12 * care && topAt(L, a) > svcH(v, a) + .07 && !nearWell(world, L, a, a);
        const at = (a) => fp(L, a, svcH(v, a) - sagAt(v, a), out, false);
        const ST = .1, pts = [];
        for (let a = lo; a < hi + 1e-6; a = Math.min(hi, Math.floor(a / ST + 1e-6) * ST + ST)) { pts.push(a); if (a >= hi) break; }
        for (let q = 0; q < pts.length - 1; q++) {
          const a = pts[q], b = pts[q + 1], ha = here(a), hb = here(b);
          if (ha && hb) rod(F, at(a), at(b), v.r, C(v.c));
          else if (ha !== hb) { const e = ha ? a : b; rod(F, at(e), fp(L, e, svcH(v, e) - sagAt(v, e), -.03, false), v.r, C(v.c)); }   // the run goes into the stone
        }
        // the ends of the wall: into the stone
        if (!goesLo && here(lo)) rod(F, at(lo), fp(L, lo, svcH(v, lo), -.03, false), v.r, C(v.c));
        if (!goesHi && here(hi)) rod(F, at(hi), fp(L, hi, svcH(v, hi), -.03, false), v.r, C(v.c));
        for (const p of brackets(v, A0, A1)) {
          if (p < lo || p > hi || !here(p)) continue;
          const h = svcH(v, p) - sagAt(v, p);
          bar(F, fp(L, p, h, -.02, false), fp(L, p, h, out, false), .03, v.r * 2.6, C(P.clamp), side);
          if (!v.cond && hash(Math.round(p * 10), v.s, 17) < .12 * (1 - .75 * care)) { const e = A.by.rust[0], w = .08 + hash(Math.round(p * 10), v.s, 19) * .05; decal(L, e, p - w / 2, p + w / 2, h - .45, h - .02); }   // rust run down from a bracket
        }
        // conduit: now and then a box, and a drop down the wall to nothing in particular
        if (v.cond) for (let k = Math.floor(A0 / 1.9); k <= Math.ceil(A1 / 1.9); k++) {
          const p = k * 1.9 + hash(k, v.s, 23) * 1.2; if (p < lo + .1 || p > hi - .1 || !here(p) || hash(k, v.s, 29) > .45) continue;
          const h = svcH(v, p) - sagAt(v, p), hb = h - .12 - hash(k, v.s, 31) * .25;
          bar(F, fp(L, p, hb - .045, .025, false), fp(L, p, hb + .045, .025, false), .09, .05, C(P.box), side);
          if (hb < h - .06) rod(F, fp(L, p, hb + .045, out, false), fp(L, p, h, out, false), v.r, C(P.cond));
        }
      }

      // ---- beside a door: a light switch for lights long dead, its conduit up the wall
      for (const [door, a] of [[kAt(...(dy ? [x - 1, y] : [x, y - 1])) === K.DOOR, A0 + .38 + hash(x, y, 41) * .05], [kAt(...(dy ? [x + 1, y] : [x, y + 1])) === K.DOOR, A1 - .38 - hash(x, y, 43) * .05]]) {
        if (!door || care > .9) continue;
        const h = .44 + hash(x, y, 47) * .06, top = Math.min(topAt(L, a) - .05, 1.02);
        bar(F, fp(L, a, h - .055, .03, false), fp(L, a, h + .055, .03, false), .075, .05, C(P.plate), side);
        rod(F, fp(L, a, h + .055, .04, false), fp(L, a, top, .04, false), .01, C(P.cond));
      }

      // ---- a strip light: whole, its tube gone, or hanging from one end. Uneven, and not many. A whole one works.
      for (let k = Math.floor(A0 / 2.9); k <= Math.ceil(A1 / 2.9); k++) {
        const p = k * 2.9 + .5 + hash(k, L.s, 51) * 1.9; if (care > .9 || p < A0 || p >= A1 || hash(k, L.s, 53) > .86 * amt) continue;
        if (nearWell(world, L, p - .4, p + .4)) continue;
        if (!tOpenAt(L, p - .4) || !tOpenAt(L, p + .4) || tTopAt(L, p - .35) < .95 || tTopAt(L, p + .35) < .95) continue;
        if (!openAt(L, p - .4) || !openAt(L, p + .4)) continue;   // (drawn once its wall is shown)
        const v = hash(k, L.s, 57), hang = v < .07 * (1 - care) ? (hash(k, L.s, 59) < .5 ? -1 : 1) * (.35 + v) : 0, h = .78 + hash(k, L.s, 61) * .06;
        // in the face's own frame: along (as you face it), up, out
        const fl = L.dy ? 1 : L.dx > 0 ? -1 : 1, t = L.dy ? V(1, 0, 0) : V(0, 0, fl), n = V(L.dx, 0, L.dy);
        const piv = hang ? p + (hang < 0 ? -.31 : .31) * (L.dy ? 1 : fl) : p, [px, , pz] = fp(L, piv, h, 0, false);
        const m0 = M4().makeBasis(t, Y, n); m0.setPosition(px, h, pz); if (hang) m0.multiply(M4().makeRotationZ(hang * (L.dy ? 1 : 1)));
        const dA = (p - piv) * (L.dy ? 1 : fl), loc = (a, b, cc) => m0.clone().multiply(M4().makeTranslation(a, b, cc));
        F.add(new THREE.BoxGeometry(.62, .045, .05), loc(dA, 0, .045), C(P.house));
        for (const e of [-.3, .3]) F.add(new THREE.BoxGeometry(.03, .05, .06), loc(dA + e, -.03, .07), C(P.cap));
        if (hang) { const tm = loc(dA, -.04, .085); tm.multiply(M4().makeRotationZ(Math.PI / 2)); F.add(cyl(.016, .58, 6), tm, C(P.tube)); }
        // a whole one still works: it burns while NetHack has the room lit (fixtures.js)
        else if (v > .13 * (1 - care)) addTube(world, c, group, (y + L.dy) * COLNO + (x + L.dx), V(0, -.04, .085).applyMatrix4(m0).toArray(), t, n);
      }

      // ---- a window onto a light well: a concrete surround, a sill, bars, and the pane (its light: world3d updateWells)
      if (dy === 1) for (const w of world.wells || []) {
        if (w.y !== y || w.x !== x) continue;
        const a0 = w.a - w.hw, a1 = w.a + w.hw, side = V(1, 0, 0), CON = C("#77746c");
        bar(F, fp(L, a0 - .07, w.y1 + .035, .02, false), fp(L, a1 + .07, w.y1 + .035, .02, false), .07, .04, CON, side);   // lintel
        bar(F, fp(L, a0 - .06, w.y0 - .025, .045, false), fp(L, a1 + .06, w.y0 - .025, .045, false), .05, .09, CON, side);   // sill, out over the wall
        for (const e of [a0 - .03, a1 + .03]) bar(F, fp(L, e, w.y0 - .01, .018, false), fp(L, e, w.y1 + .015, .018, false), .04, .04, CON, V(0, 0, 1));
        for (const f of [-.5, 0, .5]) rod(F, fp(L, w.a + f * w.hw, w.y0, .03, false), fp(L, w.a + f * w.hw, w.y1, .03, false), .011, C(P.cage), 6);
        rod(F, fp(L, a0, (w.y0 + w.y1) / 2, .03, false), fp(L, a1, (w.y0 + w.y1) / 2, .03, false), .008, C(P.cage), 6);
        w.mat ||= glowMat(world, "#33302b", "#ffe8c6");
        const pos = [], NU = 3, NV = 2;
        for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) pos.push(...fp(L, a0 + (a1 - a0) * i / NU, w.y0 + (w.y1 - w.y0) * j / NV, .008, false));
        const ix = []; for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const q = j * (NU + 1) + i; ix.push(q, q + 1, q + NU + 2, q, q + NU + 2, q + NU + 1); }
        const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); pg.setIndex(ix); pg.computeVertexNormals();
        const pm = new THREE.Mesh(pg, w.mat); pm.receiveShadow = true; group.add(pm);
        /* its light comes from the opening itself, just inside the bars (in front of them: bars a hand from a light would
           throw shadows a stride wide), so what stands in the room throws its shadow away from the window */
        addWindow(world, c, (w.y + 1) * COLNO + w.x, fp(L, w.a, (w.y0 + w.y1) / 2, .2, false), Math.round(w.a * 100) + "," + w.y, fp(L, w.a + .1, .45, 1.15, false));
      }

      // ---- the exit sign over the way up, and the level's number stencilled beside it
      if (signAt && signAt[0] === x && signAt[1] === y && dy === 1) {
        const a = x + .5 + (hash(x, y, 71) - .5) * .2, h = Math.min(.98, topAt(L, a) - .12);
        bar(F, fp(L, a - .17, h, .04, false), fp(L, a + .17, h, .04, false), .07, .16, C(P.sign), V(0, 0, 1));
        { const e = A.by.exit[0], o = .078; D.grid((u, vv) => { const q = fp(L, a - .15 + .3 * u, h - .065 + .13 * vv, o, false); return q; }, [0, 1], e, 2, 2); }
        const st = A.by.stencil.find((e) => e.text === "B" + (world.depthReal || 1));
        if (st) { const sa = a + (hash(x, y, 73) < .5 ? -.42 : .42) + (hash(x, y, 75) - .5) * .1, sh = .38 + hash(x, y, 77) * .14; decal(L, st, sa - .21, sa + .21, sh, sh + .21); }
      }

      // ---- marks on the wall: in slots along the line that don't keep step with the squares; most of them
      // round doors, stairs and corners, a few anywhere, long stretches with nothing
      const so = hash(L.key, L.id, 81) * SL;
      for (let k = Math.floor((A0 - so) / SL) - 1; k <= Math.ceil((A1 - so) / SL); k++) {
        for (let layer = 0; layer < 2; layer++) {
          const m = markAt(L, k, layer); if (!m || m.ctr < A0 || m.ctr >= A1) continue;   // this square holds it
          if (covered(L, m, k, layer)) continue;
          if (!openAt(L, m.a0 + .02) || !openAt(L, m.a1 - .02)) continue;   // drawn once the wall it's on is shown
          decal(L, m.e, m.a0, m.a1, m.h0, m.h1, m.o);
        }
      }
    }
  }

  // ---- sinks: their pipes go up the wall behind them to whatever runs along it
  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    const i = y * COLNO + x; if (world.cls[i] !== K.FEAT || world.typ[i] !== TYP.SINK || !wallFace(x, y - 1, 0, 1)) continue;
    const L = lineOf(world, cellRng, 0, 1, x, y - 1), main = L.svc.find((v) => !v.cond);
    for (const a of [x + .39, x + .61]) {
      const top = main && n1(a * main.f, main.s) > main.th ? svcH(main, a) - sagAt(main, a) : Math.min(.98, world.wallTop(a, y - .002, false) - .06);
      rod(F, fp(L, a, .66, .04, false), fp(L, a, top, .04, false), .012, C(P.pipe));
      bar(F, fp(L, a, .8, -.02, false), fp(L, a, .8, .05, false), .03, .03, C(P.clamp), V(1, 0, 0));
      if (!(main && n1(a * main.f, main.s) > main.th)) rod(F, fp(L, a, top, .04, false), fp(L, a, top, -.03, false), .012, C(P.pipe));
    }
    rod(F, [x + .5, .3, y + .4], fp(L, x + .5, .3, -.03, false), .02, C(P.pipe));   // the waste, from behind the pedestal into the wall
  }

  if (care <= .9) corridors(world, c, F, cellRng, K, C, amt, care);
  const fm = F.mesh(mats.fix); if (fm) group.add(fm);
  const dm = D.mesh(mats.decal); if (dm) group.add(dm);
}
const pickW = (rnd, ws) => { let tot = 0; for (const k in ws) tot += ws[k]; let r = rnd() * tot; for (const k in ws) { r -= ws[k]; if (r <= 0) return k; } return Object.keys(ws)[0]; };

/* tunnels: the rock stays the rock. Along some straight stretches a conduit follows the tunnel wall, clamped
   into it, sagging between clamps; now and then a dead bulkhead light in its cage. */
function corridors(world, c, F, cellRng, K, C, amt = 1, care = 0) {
  // which way it runs, from the level as it is (the engine's layout), so a run doesn't change as more is seen
  const open = (x, y) => world.trueOpen(x, y);
  const dir = (x, y) => {
    if (world.kAt(x, y) !== K.CORR || !world.trueCorr(x, y)) return 0;
    const e = open(x + 1, y), w = open(x - 1, y), n = open(x, y - 1), s = open(x, y + 1);
    return (e || w) && !n && !s ? 1 : (n || s) && !e && !w ? 2 : 0;   // 1 east-west, 2 north-south, 0 a bend or crossing
  };
  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    const k = dir(x, y); if (!k) continue;
    const ew = k === 1, sx = ew ? 0 : -1, sz = ew ? -1 : 0;   // the far side: north (or west), the one the camera sees
    if (!world.isRock(x + sx, y + sz)) continue;
    const s = Math.floor(cellRng(ew ? 3 : 4, ew ? y : x, 151)() * 1e6), along = ew ? x : y;
    const here = (a) => n1(a * .16, s) > .52 + .3 * (1 - amt) + .12 * care;
    // the side at height h: d out from the corridor's edge where the rock gets that high (and a clear .07 off it)
    const at = (a, h) => {
      const px = ew ? a : x + .5 + sx * .5, pz = ew ? y + .5 + sz * .5 : a;
      let d = 0; for (; d < .6; d += .01) if (world.rockSurf(ew ? a : px + sx * d, ew ? pz + sz * d : a, d, 0) >= h) break;
      d = Math.max(0, d - .09);
      return ew ? [a, h, y + .5 + sz * (.5 + d)] : [x + .5 + sx * (.5 + d), h, a];
    };
    const h = .5 + (hash(s, 1, 2) - .5) * .08, sp = .9, sag = (a) => { const k0 = Math.floor(a / sp), f = a / sp - k0; return .02 * Math.sin(Math.PI * f); };
    const pts = []; for (let q = 0; q <= 5; q++) pts.push(along + q / 5);
    for (let q = 0; q < 5; q++) {
      const a = pts[q], b = pts[q + 1];
      if (here(a) && here(b)) rod(F, at(a, h - sag(a)), at(b, h - sag(b)), .011, C(P.cond), 6);
    }
    for (let kk = Math.floor(along / sp); kk <= along / sp + 1; kk++) {
      const p = kk * sp; if (p < along || p >= along + 1 || !here(p)) continue;
      const q = at(p, h), back = ew ? [q[0], q[1], q[2] + sz * .14] : [q[0] + sx * .14, q[1], q[2]];
      bar(F, back, q, .03, .03, C(P.clamp), ew ? V(1, 0, 0) : V(0, 0, 1));
    }
    if (hash(x, y, 157 + s % 7) < .07) { // a bulkhead light, dead in its cage, bolted into the rock
      const lh = .42, q = at(ew ? x + .5 : y + .5, lh), cx = ew ? x + .5 : q[0], cz = ew ? q[2] : y + .5;
      const out = ew ? V(0, 0, -sz) : V(-sx, 0, 0), m = M4().makeBasis(new THREE.Vector3().crossVectors(Y, out), Y, out); m.setPosition(cx, lh, cz);
      F.add(new THREE.BoxGeometry(.16, .1, .16), m.clone().multiply(M4().makeTranslation(0, 0, -.06)), C(P.box));
      const gm = m.clone(); gm.multiply(M4().makeTranslation(0, 0, .03)); gm.multiply(M4().makeScale(1, .6, .5)); F.add(new THREE.SphereGeometry(.06, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), gm, C(P.glass));
      for (const e of [-.04, 0, .04]) { const bm = m.clone(); bm.multiply(M4().makeTranslation(e, 0, .05)); F.add(new THREE.BoxGeometry(.008, .085, .008), bm, C(P.cage)); }
    }
  }
}
