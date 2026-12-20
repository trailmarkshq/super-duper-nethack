// Photo mode (F9, or Photo beside Look): the moment stops, the interface goes, and the camera is yours.
//
// The picture is still drawn by world3d (draw), from the world as it stands: only what the hero has seen is ever
// built, so a free camera shows nothing the map doesn't. What's added here is a camera that goes anywhere, a lens
// with a plane of focus that tilts, one extra light, film and paper, and the setups: classic photographs that work
// out their own framing from what is in sight (where the walls are, who's near, which way the room lies open).
//
// Everything a photograph changes in the world (lights, fog, which way the subject faces) is put on just before
// it's drawn and taken off again just after (apply returns the undo), so the game carries on as it was.
//
// The bodies are simple, and made to be read from above at some distance. What suits them: outlines (against light,
// in profile), long lenses, shallow focus (a miniature is meant to be a simple model), hard light from one side, air.
// What doesn't: flat light from the front, close up. So the setups stay with the first lot, and the camera keeps its
// distance (NEAR_FRAC: how much of the frame's height a body may fill) unless "Keep your distance" is off.

import * as THREE from "./three.js";
import { bounceU } from "./bounce.js";
const D = Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const fovOf = (mm) => 2 * Math.atan(12 / mm);   // a 24 mm high negative
const NEAR_FRAC = .44;
/* the aperture: an f-number, and the blur it makes as a real lens would: a point at depth z, with the lens focused at
   fd, spreads over (f^2 / N) (1/fd - 1/z) of a 24 mm negative, f the focal length. So a long lens blurs far more than
   a short one at the same f-number, and focusing close more than far. LENS_U: millimetres in a square, at the scale the
   world is photographed at (a model's, not life's: life's would need f/0.1 for a miniature). The slider is in stops
   from f/1 (fst 0) to f/128 (fst 14, where nothing blurs); a setup gives its f-number as f */
const LENS_U = 70, FST_MAX = 14;
const fNum = (fst) => 2 ** (fst / 2);
const FSTOPS = [1, 1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22, 32, 45, 64, 90, 128];
const fmtF = (fst) => { const r = Math.round(fst); if (Math.abs(fst - r) < .01) return "f/" + FSTOPS[r]; const n = fNum(fst); return "f/" + (n < 10 ? n.toFixed(1) : Math.round(n)); };
// Nor do they get more pixels than they have in play: coming closer, the picture's pixels grow instead (wantPx), so a
// body is about BODY_PX of them tall wherever the camera stands, until the picture is down to MIN_ROWS of them.
const BODY_PX = 72, MIN_ROWS = 110;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const FILMS = [["none", "As lit"], ["silver", "Silver"], ["noir", "Noir"], ["tin", "Tintype"], ["cyan", "Cyanotype"], ["bleach", "Bleach bypass"], ["chrome", "Slide"], ["wood", "Woodcut"], ["sixteen", "Sixteen colours"], ["ascii", "Letters"]];
const ASPECTS = [["film", "As played"], ["1.7778", "16:9"], ["1.5", "3:2"], ["1.25", "5:4"], ["1", "Square"], ["0.8", "4:5"], ["0.5625", "9:16"]];
const STAMP = "SUPER-DUPER NETHACK \u00b7 TRAILMARKS HQ";   // on a bordered print (render)
const BORDERS = [["none", "None"], ["white", "White"], ["black", "Black"], ["caption", "White, with a line"]];
/* what's round the stage: NetHack's map remembers a place once seen (walls, floor, doors, what lay there), not who was in it */
const AROUND = [["none", "Nothing"], ["letters", "Letters"], ["mem", "Memory"], ["whole", "As seen"]], REACH = 40;
const BOKEH = [["round", "Round"], ["blades", "Six blades"], ["cat", "Cat's eye"], ["ana", "Anamorphic"]];
const SHUTTERS = [["once", "Instant"], ["long", "Long exposure"], ["zoom", "Zoom burst"], ["twist", "Twist"], ["pan", "Pan"]];

/* the light a setup brings (Light as it is leaves them as the game has them) */
const LIGHTK = ["lamp", "room", "fill", "key", "az", "el", "lr", "tone", "shaft", "flash"];
/* what a photograph starts from: the scene as the game lights it */
const BASE = {
  yaw: 0, pitch: 54 * D, dist: 12, roll: 0, lens: 50, sx: 0, sy: 0, near: true, cut: true, cutGap: .9,
  fst: FST_MAX, foc: 0, ft: 0, fs: 0,
  lamp: 1, room: 1, fill: 1, key: 0, az: 180, el: 25, lr: 2.2, tone: .15, haze: 0, fog: 1, shaft: 0,
  film: "none", exp: 0, con: 0, sat: 0, warm: 0, vig: .5, grain: .6, hal: .6, px: 3, ss: false, chunk: false,
  around: "mem", reach: REACH, mk: null, stone: false, dust: true, turn: null, aspect: "film", border: "none", shutter: "once", stamp: true, asis: false, bokeh: "round", flash: false, moment: true,
};

/* ---------------------------------------------------------------- the setups
   Each says how it would photograph the subject: c is what's known (see context), and the answer is the part of the
   state it decides; the rest is BASE. Yaw is where the camera stands (0 is south, as the game's). Variants (v) are
   other ways of doing the same one. "why" keeps a setup off the sheet when the scene has nothing for it. */
const side = (v) => (v & 1 ? -1 : 1);
const SETUPS = [
  { id: "played", name: "As played", n: 1, make: (c) => ({ ...c.game }) },
  {
    id: "silhouette", name: "Against the light", n: 4, make(c, v) {
      const yaw = c.yawFor({ pitch: 7 * D, back: 1.6, room: 2.2, pref: c.front }, 0);
      return { yaw, pitch: 7 * D, lens: 85, ...c.fit(.36, 85), sx: side(v) * .12, sy: -.2, turn: v === 2 ? yaw + Math.PI : yaw + side(v) * Math.PI / 2,
        // a fire behind them, low (or, the other two, the cold of an opening onto the dark)
        lamp: 0, room: .15, fill: .08, key: 1.3, az: 180, el: 9, lr: 1.6, tone: v < 2 ? .92 : .04, haze: .38, fog: .5, shaft: .4, f: 11, vig: .75, meter: .62, con: .22 };
    },
  },
  {
    id: "rim", name: "Edge of light", n: 2, make(c, v) {
      const yaw = c.yawFor({ pitch: 14 * D, room: 1.6, pref: c.front }, 0);
      return { yaw, pitch: 14 * D, lens: 105, ...c.fit(.36, 105), sx: side(v) * .3, sy: -.14, turn: yaw + side(v) * 50 * D,
        // two lights: their own lamp warm on the face, and a cold edge from high behind, picking out the outline
        lamp: .9, room: .25, fill: .15, key: 1.5, az: side(v) * -135, el: 52, lr: 1.8, tone: 0, haze: .08, fog: .5, shaft: .12, f: 8, vig: .8, meter: .54, con: .2 };
    },
  },
  {
    id: "long", name: "Long lens", n: 3, make(c, v) {
      // along the line that stacks the most behind the subject
      const pitch = [10, 7, 15][v] * D, lens = [300, 600, 200][v], yaw = c.yawFor({ pitch, stack: 1.4, back: .5, cut: 2, pref: 0 }, v);
      return { yaw, pitch, lens, ...c.frame([3.0, 2.4, 4.4][v], lens), tgt: c.group(yaw), sy: -.1, cutGap: 1.1, haze: .22, fog: .5, f: [32, 64, 22][v], vig: .4, meter: .6, con: .1 };   // stopped down: a long lens blurs a lot at any f-number
    },
  },
  {
    id: "mini", name: "Miniature", n: 4, make(c, v) {   // tilt-shift: a level band, a slanted one, from higher up, and a narrow one far out
      const pitch = [40, 36, 62, 48][v] * D, lens = 135, yaw = v === 1 ? 25 * D : 0;
      return { yaw, pitch, lens, ...c.plan(pitch, lens, [8, 7, 9, 13][v]), cut: false, f: [2, 2, 2, 1.4][v], ft: [-50, -50, -40, -55][v],   // (tilted away from the floor, so it's sharp only where the two cross: toward it, it would all come into focus)
        fs: v === 1 ? 34 : 0,
        lamp: 1.1, room: 1.1, fill: 1.9, fog: .25, hal: .3, sat: .4, con: .12, vig: .25, grain: .2, meter: .64, around: "whole" };
    },
  },
  {
    id: "standoff", name: "Stand-off", n: 2, why: (c) => c.foe, make(c, v) {   // the two of them side on, low, a long way off
      const a = c.sub, b = c.foe, yaw = c.best([c.line + Math.PI / 2, c.line - Math.PI / 2], 5 * D, v), gap = Math.hypot(a.x - b.x, a.z - b.z);
      return { yaw, pitch: 5 * D, lens: 135, ...c.frame(Math.max(1.7, (gap + 1.6) / c.asp), 135), tgt: c.mid, turn: c.line, sy: -.26, cutGap: 1,
        // one light straight down on the ground between them, as through a hole in the roof
        lamp: .35, room: .2, fill: .2, key: 2.2, az: 0, el: 80, lr: 2.4, tone: .55, haze: .3, fog: .5, shaft: .5, f: 22, vig: .75, meter: .6, con: .18 };
    },
  },
  {
    id: "shoulder", name: "Over the shoulder", n: 2, why: (c) => c.foe || c.sub.kind === "hero", make(c, v) {   // focus on the other one
      if (!c.foe) c = { ...c, ...c.ahead(3) };   // nobody there: on what they're looking toward
      const a = c.sub, gap = Math.hypot(a.x - c.foe.x, a.z - c.foe.z), behind = 2.3, off = Math.asin(Math.min(.62, .7 / gap)), yaw = c.best([c.line + Math.PI + off, c.line + Math.PI - off], 8 * D, v, c.foe, gap + behind), sd = wrap(yaw - c.line - Math.PI) > 0 ? 1 : -1;
      return { yaw, pitch: 8 * D, lens: 55, dist: gap + behind, tgt: { x: c.foe.x, y: (c.foe.y || 0) + c.foe.h * .55, z: c.foe.z }, focusOn: c.foe, near: false, sx: sd * -.12, cutGap: gap + .5,
        f: 5.6, lamp: 1, room: .8, fill: .6, fog: .3, vig: .7, meter: .6 };
    },
  },
  {
    id: "low", name: "From the floor", n: 2, make(c, v) {   // a wide lens low down: they loom
      const yaw = c.yawFor({ pitch: -2 * D, back: .6, room: 1.8, pref: c.front + side(v) * .5 }, 0);
      return { yaw, pitch: -6 * D, lens: 28, ...c.fit(.44, 28), tgt: { x: c.sub.x, y: c.sub.y + c.sub.h * .62, z: c.sub.z }, sx: side(v) * .16, sy: .02, turn: yaw + side(v) * 30 * D,
        // lit from below, as by a torch dropped at their feet: the light that makes anything loom
        lamp: .3, room: .4, fill: .2, key: 1.7, az: side(v) * 22, el: -5, lr: 1.1, tone: .95, haze: .12, fog: .6, shaft: 0, f: 11, vig: .75, meter: .6, con: .14 };
    },
  },
  {
    id: "dutch", name: "Off level", n: 2, make(c, v) {
      const yaw = c.yawFor({ pitch: 16 * D, pref: c.front + side(v) * .6 }, 0);
      return { yaw, pitch: 16 * D, roll: side(v) * 15, lens: 35, ...c.fit(.3, 35), tgt: c.foe ? c.mid : undefined, sx: side(v) * .2, sy: -.06,
        // a cold light high to one side and in front, as from a crooked opening onto the dark
        lamp: .9, room: .4, fill: .2, key: 1.4, az: side(v) * 58, el: 55, lr: 2.2, tone: .18, haze: .15, fog: .8, f: 11, vig: .8, meter: .6, con: .2 };
    },
  },
  {
    id: "chiaro", name: "One hard light", n: 2, make(c, v) {
      const yaw = c.yawFor({ pitch: 11 * D, pref: c.front }, 0);
      return { yaw, pitch: 11 * D, lens: 105, ...c.fit(.38, 105), sx: side(v) * .26, sy: -.12, turn: yaw + side(v) * 35 * D,
        lamp: .12, room: .03, fill: .04, key: 2.6, az: side(v) * 82, el: 32, lr: 1.5, tone: .8, haze: 0, fog: .25, f: 11, vig: .9, meter: .56, con: .3, sat: -.15 };
    },
  },
  {
    id: "shadows", name: "Long shadows", n: 2, make(c, v) {
      const pitch = 40 * D, yaw = c.yawFor({ pitch, pref: 0, front: .8, back: .8, room: 2.2 }, 0);
      return { yaw, pitch, lens: 70, ...c.frame(5.2, 70), tgt: { x: c.sub.x + Math.sin(yaw) * .9, y: .1, z: c.sub.z + Math.cos(yaw) * .9 }, turn: yaw + side(v) * Math.PI / 2,
        // a low sun's raking light from the side: the shadows run across the floor, not at us
        lamp: 0, room: .1, fill: .15, key: 2.6, az: side(v) * 100, el: 8, lr: 2.6, tone: .8, haze: .05, fog: .3, f: 16, vig: .6, meter: .6, con: .25 };
    },
  },
  {
    id: "noir", name: "Noir", n: 2, make(c, v) {
      const yaw = c.yawFor({ pitch: 9 * D, back: .8, room: 1.8, pref: c.front + side(v) * .4 }, 0);
      return { yaw, pitch: 9 * D, roll: side(v) * 5, lens: 60, ...c.fit(.36, 60), sx: side(v) * .34, sy: -.16, turn: yaw + side(v) * 60 * D,
        // a hard light high and to the side in front, as through a window: half the face, and a beam in the smoke
        lamp: .4, room: .1, fill: .1, key: 2.2, az: side(v) * 55, el: 48, lr: 2.2, tone: .5, haze: .25, fog: .5, shaft: .3, f: 16, film: "noir", vig: .85, grain: .8, meter: .5 };
    },
  },
  {
    id: "flash", name: "Flash", n: 2, make(c, v) {   // a hard light from the camera: everything near it bleached flat, the rest dropping to black, a hard shadow behind
      const pitch = [12, 32][v] * D, yaw = c.yawFor({ pitch, pref: c.front }, 0);
      return { yaw, pitch, lens: 28, ...c.fit(.5, 28), sx: side(v) * .08, sy: -.06, flash: true,   // close, on a wide lens: the light falls off fast behind
        lamp: .15, room: .04, fill: 0, key: 2.4, tone: .3, haze: 0, fog: .15, shaft: 0, f: 8, around: "mem", mk: .14, vig: .3, con: .3, sat: .12, meter: .64 };
    },
  },
  {
    id: "door", name: "Through the doorway", n: 2, why: (c) => c.doors.length, make(c, v) {   // from the next room or the corridor, the subject framed in a doorway
      // the second: another doorway, or with only the one, closer to it on a wider lens
      const d0 = c.doors[v % c.doors.length], d = v && c.doors.length === 1 ? { ...d0, b: Math.max(1.2, d0.b * .6) } : d0, yaw = Math.atan2(d.ux, d.uz), far = d.d + d.b, lens = clamp(24 * d.b / 1.6, 24, 85);
      const ty = c.sub.y + c.sub.h * .5, pitch = Math.asin(clamp((.8 - ty) / far, -.3, .3));   // the camera at a body's height, under the wall's top, so the doorway frames
      return { yaw, pitch, lens, dist: far, near: false, cut: false, focusOn: c.sub, sy: -.04, f: 4, lamp: 1, room: 1, fill: .8, fog: .25, haze: 0, vig: .55, meter: .6, con: .14 };
    },
  },
  {
    id: "alone", name: "Alone", n: 2, make(c, v) {   // almost all of the frame is the dark, and what's remembered
      const pitch = [24, 34][v] * D, yaw = c.yawFor({ pitch, pref: 0, cut: 6 }, 0);
      return { yaw, pitch, lens: 28, ...c.fit(.1, 28), sx: side(v) * .32, sy: -.3, cutGap: 5, fog: 1, haze: 0, room: .9, vig: .8, around: v ? "whole" : "mem", stone: !!v, mk: .6, f: 16, meter: .62 };
    },
  },
  {
    id: "place", name: "The whole place", n: 3, make(c, v) {   // all that's known of the level, as a model on a table
      const pitch = [48, 35.26, 60][v] * D, lens = [200, 200, 135][v], yaw = v === 1 ? 45 * D : v === 2 ? -20 * D : 0;
      return { yaw, pitch, lens, ...c.level(yaw, pitch, lens), cut: false, around: v === 2 ? "mem" : "whole", stone: v !== 2, mk: 1, reach: REACH, f: [11, 0, 8][v], focusOn: c.sub, near: false, fog: .25, lamp: 1.2, room: .45, fill: 1.4, hal: .4, sat: .2, con: .1, vig: .35, grain: .25, meter: .6 };
    },
  },
  {
    id: "above", name: "From above", n: 2, make: (c, v) => ({ yaw: 0, pitch: 89 * D, lens: 200, ...c.plan(89 * D, 200, [9, 18][v]), cut: false, vig: [.8, .4][v], fog: .4, around: "whole", meter: .62 }),
  },
  {
    id: "iso", name: "Isometric", n: 2, make: (c, v) => ({ yaw: side(v) * 45 * D, pitch: 35.26 * D, lens: 600, ...c.plan(35 * D, 600, 8), cutGap: 1.5, stone: true, fog: .2, lamp: 1.2, room: 1.3, fill: 1.6, vig: .2, grain: .25, meter: .64, con: .06 }),
  },
];

/* ---------------------------------------------------------------- the controls */
const pct = (v) => Math.round(v * 100) + "%", deg = (v) => Math.round(v) + "°";
const CTL = [
  ["Camera", [
    ["lens", "Lens", Math.log(14), Math.log(600), .01, (v) => Math.round(v) + "mm"],   // (a log slider: the subject keeps its size as the lens changes)
    ["roll", "Roll", -45, 45, 1, deg], ["sx", "Shift", -.8, .8, .01, pct], ["sy", "Rise", -.8, .8, .01, pct],
    ["turn", "Turn subject", -180, 180, 5, deg], ["near", "Keep your distance"], ["cut", "Walls give way"],
  ]],
  ["Focus", [["fst", "Aperture", 0, FST_MAX, 1 / 3, fmtF], ["bokeh", "Bokeh", BOKEH], ["foc", "Nearer, further", -6, 6, .05, (v) => v.toFixed(1)], ["ft", "Tilt", -80, 80, 1, deg], ["fs", "Swing", -80, 80, 1, deg]]],
  ["Around", [["around", "Out of sight", AROUND], ["reach", "Reach", 2, REACH, 1, (v) => (v >= REACH ? "all" : v + "")], ["mk", "Its light", 0, 2, .02, pct], ["stone", "Stone where nothing's known"]]],
  ["Light", [
    ["asis", "Light as it is (the setup's own off)"], ["flash", "Extra light on the camera (a flash)"],
    ["lamp", "Lamp", 0, 2, .02, pct], ["room", "Room", 0, 2, .02, pct], ["fill", "Dark", 0, 3, .02, pct],
    ["key", "Extra light", 0, 4, .05, pct], ["az", "from", -180, 180, 2, deg], ["el", "height", -5, 85, 1, deg], ["lr", "distance", .5, 6, .05, (v) => v.toFixed(1)], ["tone", "colour", 0, 1, .02, (v) => (v < .35 ? "cold" : v > .65 ? "warm" : "pale")],
    ["fog", "Fog", 0, 2, .02, pct], ["haze", "Haze", 0, 2, .02, pct], ["shaft", "Beams", 0, 2, .02, pct],
  ]],
  ["Print", [
    ["film", "Film", FILMS], ["exp", "Exposure", -3, 4, .05, (v) => (v > 0 ? "+" : "") + v.toFixed(1)], ["con", "Contrast", -.6, .8, .02, pct], ["sat", "Colour", -1, 1, .02, pct], ["warm", "Warmth", -1, 1, .02, pct],
    ["vig", "Vignette", 0, 1, .02, pct], ["grain", "Grain", 0, 1, .02, pct], ["hal", "Halation", 0, 1, .02, pct], ["px", "Pixel size", 1, 12, 1, (v) => v + "px"], ["chunk", "Bigger pixels close up"],
    ["aspect", "Frame", ASPECTS], ["border", "Border", BORDERS], ["moment", "What happened, on the line"], ["stamp", "Studio stamp on the border"], ["shutter", "Shutter", SHUTTERS], ["dust", "Dust"], ["ss", "Smooth edges"],
  ]],
];

/* ---------------------------------------------------------------- shaders */
const VS = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`;
/* the lens: focus on a plane that may lean (tilt) or turn (swing), and the beams thrown by the extra light */
const LENS = `
  uniform sampler2D tIn,tDepth; uniform mat4 uInvProj; uniform vec2 uRes; uniform float uAp,uMaxR,uFd,uExp,uShaft; uniform vec3 uN,uLs,uShC; uniform int uBok; varying vec2 vUv;
  /* the bokeh: how far q (from a blurred point to the pixel it spreads onto) is in its shape, 1 at the edge of one of
     radius 1. at: where the point is in the frame, from the middle (the cat's eye is cut off toward the edges) */
  float bok(vec2 q,float r,vec2 at){
    if(uBok==1){ float a=atan(q.y,q.x)+0.26, s=1.0471976; return length(q)*cos(mod(a,s)-s*0.5)/cos(s*0.5); }   // six blades
    if(uBok==2){ vec2 v=at*0.95*r; return max(length(q),length(q+v)); }   // cat's eye: two discs overlapping, more apart toward the edges
    if(uBok==3) return length(vec2(q.x*1.8,q.y));   // anamorphic: tall ovals
    return length(q);
  }
  vec3 vpos(vec2 uv){ vec4 v=uInvProj*vec4(uv*2.0-1.0,min(texture2D(tDepth,uv).x,0.99999)*2.0-1.0,1.0); return v.xyz/v.w; }
  float hh(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
  float coc(vec2 uv,out float z){ vec3 P=vpos(uv); z=-P.z; vec3 r=P/z; float inv=-dot(uN,r)/(uN.z*uFd); return clamp(uAp*uFd*(inv-1.0/z),-uMaxR,uMaxR); }   // + is beyond the plane of focus, - is before it
  void main(){
    vec2 px=floor(vUv*uRes), uv=(px+0.5)/uRes; vec3 c=texture2D(tIn,uv).rgb;
    if(uAp>0.0){
      /* two layers: what's nearer than this pixel spreads over it, covering as much of it as its own disc does (ka); the
         rest is averaged. In one average the black (infinitely far, so blurred the most) outvoted what stood before it,
         and everything out of focus ended in a hard edge against the dark */
      float z0, c0=coc(uv,z0), a0=hh(px)*6.2831853; vec3 sum=c, nr=vec3(0.0); float ws=1.0, ka=0.0;
      for(int i=0;i<72;i++){   // (closer together toward the middle, each counting for the ring it stands for: a small blur is smooth too)
        float ru=(float(i)+0.5)/72.0, rr=ru*uMaxR, a=a0+float(i)*2.3999632; vec2 suv=uv+vec2(cos(a),sin(a))*rr/uRes;
        if(suv.x<0.0||suv.y<0.0||suv.x>1.0||suv.y>1.0) continue;
        suv=(floor(suv*uRes)+0.5)/uRes; float z, cs=abs(coc(suv,z)); bool near_=z<z0-0.05; if(z>z0+0.05) cs=abs(c0);   // what's behind shows through by as much as what's in front is blurred: never over what's sharp
        float m=bok(vec2(-cos(a),-sin(a))*rr,cs,vec2((suv.x-0.5)*uRes.x/uRes.y,suv.y-0.5)); float w=smoothstep(m-0.8,m+0.8,cs)*2.0*ru; vec3 s=texture2D(tIn,suv).rgb; s=min(s,vec3(6.0));
        if(near_){ w*=smoothstep(0.7,1.8,cs)*uMaxR*uMaxR/(72.0*max(cs*cs,1.0)); nr+=s*w; ka+=w; } else { sum+=s*w; ws+=w; }
      }
      c=sum/ws; if(ka>0.0) c=mix(c,nr/ka,min(ka,1.0));
    }
    if(uShaft>0.0){
      vec2 d=(uLs.xy-uv)/28.0; float j=hh(px+3.7), acc=0.0, asp=uRes.x/uRes.y;
      for(int i=0;i<28;i++){ vec2 p=uv+d*(float(i)+j); if(p.x<0.0||p.y<0.0||p.x>1.0||p.y>1.0) continue;
        float dz=texture2D(tDepth,p).x, z=dz>=0.99999?1e4:-vpos(p).z; vec2 q=p-uLs.xy; q.x*=asp; acc+=step(uLs.z-0.15,z)*exp(-dot(q,q)*16.0); }
      float z1=texture2D(tDepth,uv).x>=0.99999?1e4:-vpos(uv).z; c+=uShC*uShaft*acc/28.0*mix(0.18,1.0,smoothstep(uLs.z-0.5,uLs.z,z1));   // (what stands before the light stays dark)
    }
    gl_FragColor=vec4(c*uExp,1.0);
  }`;
/* the film and the print */
const DEVELOP = `
  uniform sampler2D tIn; uniform vec2 uRes; uniform float uCon,uSat,uWarm,uVig,uGrain; uniform vec2 uSeed; uniform int uFilm; uniform vec3 uPal[16]; varying vec2 vUv;
  float hh(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
  float b2(vec2 a){a=floor(a);return fract(dot(a,vec2(0.5,a.y*0.75)));}
  float b4(vec2 a){return b2(0.5*a)*0.25+b2(a);}
  float S(float x,float k){ x=clamp(x,0.0,1.0); return mix(x,x*x*(3.0-2.0*x),k); }
  void main(){
    vec2 px=floor(vUv*uRes); vec3 c=texture2D(tIn,(px+0.5)/uRes).rgb; float l;
    vec2 q=vUv-0.5; q.x*=uRes.x/uRes.y*0.75; c*=1.0-uVig*smoothstep(0.28,0.85,length(q));
    c*=mix(vec3(1.0),uWarm>0.0?vec3(1.08,1.0,0.84):vec3(0.86,0.98,1.12),abs(uWarm));
    c=clamp((c-0.36)*(1.0+uCon)+0.36,0.0,1.0);
    l=dot(c,vec3(0.299,0.587,0.114)); c=clamp(mix(vec3(l),c,1.0+uSat),0.0,1.0); l=dot(c,vec3(0.299,0.587,0.114));
    if(uFilm==1){ c=vec3(S(l*1.06,0.35))*vec3(1.0,0.995,0.98); }
    else if(uFilm==2){ float n=S(S(dot(c,vec3(0.2,0.5,0.3))*1.25,1.0),0.7); c=vec3(n)*vec3(0.98,0.99,1.0); }
    else if(uFilm==3){ float n=S(dot(c,vec3(0.15,0.5,0.35))*1.15,0.4)*0.86+0.03; n*=1.0-0.55*smoothstep(0.3,0.62,length(q)); n-=0.06*smoothstep(0.985,1.0,hh(floor(px/2.0)+9.0)); c=mix(vec3(0.07,0.05,0.04),vec3(0.86,0.77,0.64),clamp(n,0.0,1.0)); }
    else if(uFilm==4){ float n=S(l*1.15,0.5); c=n<0.5?mix(vec3(0.02,0.07,0.17),vec3(0.16,0.38,0.60),n*2.0):mix(vec3(0.16,0.38,0.60),vec3(0.93,0.94,0.90),n*2.0-1.0); }
    else if(uFilm==5){ vec3 b=vec3(l); vec3 o=mix(2.0*c*b,1.0-2.0*(1.0-c)*(1.0-b),step(0.5,l)); c=mix(mix(c,b,0.45),o,0.55); }
    else if(uFilm==6){ c=mix(vec3(l),c,1.35); c=vec3(S(c.r*1.04,0.55),S(c.g,0.5),S(c.b*0.97,0.5)); c+=vec3(-0.006,0.002,0.018)*(1.0-l); }
    else if(uFilm==7){ // cut with a graver: lines that thicken with the light, crossed where it's bright
      float n=S(l*0.92,0.35), a=fract((px.x+px.y)/4.0), b=fract((px.x-px.y)/6.0);
      float ink=step(a,n*1.5-0.06)*step(0.07,n); ink=max(ink,step(b,n*1.7-0.75)); ink=max(ink,step(0.72,n)); c=mix(vec3(0.045,0.042,0.04),vec3(0.86,0.82,0.74),ink); }
    else if(uFilm==8){ vec3 t=c*1.15+(b4(px)-0.47)*0.2; float bd=9.0; vec3 bc=vec3(0.0); for(int i=0;i<16;i++){ vec3 p=uPal[i]; vec3 e=t-p; float dd=dot(e,e*vec3(0.9,1.3,0.7)), sp=max(p.r,max(p.g,p.b))-min(p.r,min(p.g,p.b))-max(t.r,max(t.g,t.b))+min(t.r,min(t.g,t.b))-0.08; dd+=1.8*pow(max(sp,0.0),2.0); if(dd<bd){ bd=dd; bc=p; } } c=bc; }
    if(uFilm>0&&uFilm<7) c+=(hh(px+uSeed)-0.5)*uGrain*0.07;
    gl_FragColor=vec4(clamp(c,0.0,1.0),1.0);
  }`;
/* the print in letters: a character for each patch by how light it is, in its own colour */
const ASCII = `
  uniform sampler2D tIn,tRamp; uniform vec2 uCells; uniform float uN; varying vec2 vUv;
  void main(){
    vec2 cell=floor(vUv*uCells), f=fract(vUv*uCells); vec3 c=vec3(0.0);
    for(int y=0;y<3;y++) for(int x=0;x<3;x++) c+=texture2D(tIn,(cell+(vec2(float(x),float(y))+0.5)/3.0)/uCells).rgb;
    c/=9.0; float l=dot(c,vec3(0.299,0.587,0.114)), m=0.0;
    for(int i=0;i<12;i++){ float a=float(i)*0.5236; m+=dot(texture2D(tIn,(cell+0.5+vec2(cos(a)*7.0,sin(a)*4.0))/uCells).rgb,vec3(0.299,0.587,0.114)); }
    l=clamp(l+1.1*(l-m/12.0),0.0,1.0); float k=floor(clamp(pow(l,0.8)*1.15,0.0,0.999)*uN);   // what stands out from round it does so more
    float g=texture2D(tRamp,vec2((k+f.x)/uN,1.0-f.y)).r; vec3 ink=c/max(l,0.04)*clamp(l*1.5+0.16,0.0,1.0);
    gl_FragColor=vec4(mix(vec3(0.012,0.012,0.018)+c*(0.1+0.3*l),min(ink,1.0),g),1.0);
  }`;
const COPY = `uniform sampler2D tIn; uniform float uK; varying vec2 vUv; void main(){ gl_FragColor=vec4(texture2D(tIn,vUv).rgb,uK); }`;

// ================================================================ Photo
export class Photo {
  constructor(world, clock) {
    this.w = world; this.clock = clock; this.on = false; this.s = { ...BASE }; this.tgt = new THREE.Vector3(); this.fp = new THREE.Vector3();
    this.keys = new Set(); this.drag = null; this.grid = false; this.hidden = false; this.need = 0; this.live = false; this.thumbs = [];
    this.variants = {}; this.setup = "played";
    addEventListener("keydown", (e) => this.key(e), true);
    addEventListener("keyup", (e) => { if (this.on) { this.keys.delete(e.key); } }, true);
    addEventListener("blur", () => this.keys.clear());
    document.querySelector("#photoBtn")?.addEventListener("click", (e) => { e.currentTarget.blur(); this.playing ? this.pause() : this.open(); });
    this.playing = false;   // a setup being played in (play)
    world.canvas.addEventListener("pointermove", (e) => {   // played in: the right button held turns the camera
      if (!this.playing || !(e.buttons & 2)) return; const F = this.fol;
      if (F.chase) F.side -= e.movementX * .005; else this.s.yaw = wrap(this.s.yaw - e.movementX * .005);
      this.s.pitch = clamp(this.s.pitch + e.movementY * .005, 3 * D, 89 * D);
    });
  }
  /* what's remembered stands in the picture */
  get stands() { const a = this.keep?.around || "mem"; return a === "mem" || a === "whole"; }
  /* time stopped: world3d draws this and nothing moves */
  get still() { return this.on && !this.live; }
  redraw() { this.need = Math.max(this.need, 2); this.exposed = false; }

  // ---------------------------------------------------------------- in and out
  open() {
    const w = this.w; if (this.on || !w.ok || !w.active && !w.port?.ended || w.trans || w.fin || !w.lampReach) return;
    this.clock.hold(); this.on = true; this.live = false; this.hidden = false; this.keys.clear(); this.exposed = false;
    try { const m = this.momentNow(); this.moment = m ? "\u201c" + m.said + "\u201d" + (m.how ? " " + m.how : "") : ""; } catch (e) { this.moment = ""; console.warn("[photo] moment", e); }   // what just happened (the line under a caption print)
    this.gameAsp = w.cam.aspect;
    this.game = { yaw: w.camYaw, pitch: clamp(w.camTilt, 5 * D, 89 * D), dist: w.camDist, lens: w.look.lens, tgt: { x: w.camLook.x, y: .25, z: w.camLook.z }, px: w.look.px, ss: w.look.ss, grain: w.look.grain, hal: w.look.hal, around: w.mem3U.value ? "mem" : w.look.mem ? "letters" : "none", mk: w.mem3U.value ? w.memL / 6 : null, stone: false, near: false, cut: false };
    if ((w.overview || 0) > .05) Object.assign(this.game, { pitch: w.look.tilt * D, dist: w.ownDist(1), tgt: { x: w.P.dx, y: .25, z: w.P.dz } });   // from the map: as it would be close to
    this.old = { fov: w.cam.fov, near: w.cam.near };
    this.init();
    document.body.classList.add("photo"); this.el.hidden = false;
    if (w.pointer) { w.pointer = null; w.updateTip(); } w.hideActs?.();
    this.sharpen(true);
    this.keep = this.keep || { aspect: "film", border: "none", shutter: "once" };
    this.subs = this.subjects(); this.subI = 0; this.variants = {};
    this.px = 0; this.use("played"); w.resize(); this.startThumbs();
    document.activeElement?.blur?.();
  }
  close() {
    if (!this.on) return;
    this.dropRock(); this.playing = false;
    const w = this.w; this.on = false; this.live = false; this.thumbQ = null; this.run = null;
    for (const q of w.fixShadow || []) q.drawn = null;   // the torches' shadows as the game has them again (photo drew its own into their maps)
    this.shDone = this.shSig = this.lastKeySl = null;
    this.moves = null;
    document.body.classList.remove("photo"); this.el.hidden = true; for (const k of ["left", "top", "width", "height", "inset"]) w.canvas.style[k] = "";
    w.cam.fov = this.old.fov; w.cam.near = this.old.near; w.cam.updateProjectionMatrix();
    this.sharpen(false); this.clock.go(); w.resize();
  }
  toggle() { this.playing ? this.pause() : this.on ? this.close() : this.open(); }
  dropRock() { if (this.rock) { this.w.scene.remove(this.rock); this.rock.geometry.dispose(); this.rock = this.unk = null; } }

  // ---------------------------------------------------------------- playing in a photograph
  /* t: the game goes on, seen as the setup on the table sees it (its lens, light and film, with whatever you changed),
     the camera following the hero. What's shown is what play shows: the interface is back, memory is the game's own
     (no "as seen"), and NetHack's marks and fades stay. F9 stops the moment again, in photo mode.
     Over the shoulder the camera comes round behind the hero as they turn, the arrows
     stay the compass, as in play. "The whole place" keeps all that's known in the frame; the rest keep their
     side and distance. */
  play() {
    const w = this.w; if (!this.on || this.playing || this.run || w.fin || w.trans || w.port?.ended || !w.active) return;
    if (this.setup === "played") { this.close(); return; }   // that's the game itself
    this.subs = this.subjects();
    if (this.sub.kind !== "hero") { this.subI = 0; if (!this.use(this.setup)) this.use("shoulder"); if (this.metering) this.meter(); }
    const s = this.s, P = w.P.group.position, d = [this.tgt.x - P.x, this.tgt.z - P.z], keep = Math.hypot(...d) < 1.2 ? 1 : 0, chase = this.setup === "shoulder";
    this.fol = { chase, whole: this.setup === "place", off: [d[0] * keep, this.tgt.y, d[1] * keep], dist: s.dist, k: 1, head: w.P.face || 0, side: 0, gx: w.P.x, gy: w.P.y, subT: 0, t: performance.now() };
    s.turn = null; s.roll = chase ? 0 : s.roll; if (!this.fol.whole && !["mini", "above"].includes(this.setup)) s.cut = true;
    if (chase) { s.pitch = Math.max(s.pitch, 16 * D); s.lens = 38; this.fol.dist = 4; s.sx = .14; s.sy = -.08; s.cutGap = 2.7; s.near = false; s.fst = Math.max(s.fst, 2 * Math.log2(11)); }
    this.dropRock(); this.thumbQ = null; this.moves = null; this.keys.clear(); this.drag = null; this.metering = null; this.exposed = false;
    this.playing = true; document.body.classList.remove("photo"); this.el.hidden = true;
    for (const k of ["left", "top", "width", "height", "inset"]) w.canvas.style[k] = "";
    this.sharpen(false); for (const q of w.fixShadow || []) q.drawn = null;
    this.live = true; this.clock.go(); w.resize();
  }
  /* and out of it, to the same setup in photo mode, the moment stopped */
  pause() {
    const w = this.w; if (!this.playing || w.trans || w.fin) return;
    this.playing = false; this.live = false; this.clock.hold(); this.keys.clear();
    document.body.classList.add("photo"); this.el.hidden = false; if (w.pointer) { w.pointer = null; w.updateTip(); } w.hideActs?.();
    try { const m = this.momentNow(); this.moment = m ? "\u201c" + m.said + "\u201d" + (m.how ? " " + m.how : "") : ""; } catch { this.moment = ""; }
    this.sharpen(true); this.subs = this.subjects(); this.subI = 0;
    this.home = { s: { ...this.s }, tgt: this.tgt.clone(), fp: this.fp.clone() };
    this.px = 0; this.fitPx(true); this.sync(); this.mark(); this.startThumbs(); this.redraw(); this.note("Esc: back to the game's own view");
  }
  scroll(dy) { this.fol.k = clamp(this.fol.k * (1 + clamp(dy, -120, 120) * .0016), .35, 4); }
  follow() {
    const w = this.w, F = this.fol, s = this.s, P = w.P, p = P.group.position, t = performance.now(), dt = Math.min(.05, (t - F.t) / 1000), ease = (k) => 1 - Math.exp(-dt * k); F.t = t;
    if (t - F.subT > 400) { F.subT = t; this.subs = this.subjects(); this.subI = 0; if (F.whole) F.lv = this.context().level(s.yaw, s.pitch, s.lens); }
    for (const q of this.subs) if (q.e) { q.x = q.e.group.position.x; q.z = q.e.group.position.z; }
    if (P.x !== F.gx || P.y !== F.gy) {   // a step: the camera comes round behind them
      const dx = P.x - F.gx, dz = P.y - F.gy; F.gx = P.x; F.gy = P.y; if (Math.hypot(dx, dz) < 3) { F.head = Math.atan2(dx, dz); F.side = 0; }
    }
    let gx = p.x + F.off[0], gy = F.off[1], gz = p.z + F.off[2], dist = F.dist * F.k;
    if (F.chase) {
      s.yaw = wrap(s.yaw + wrap(F.head + Math.PI + F.side - s.yaw) * ease(5));
      gx = p.x - Math.sin(s.yaw) * 1.5; gz = p.z - Math.cos(s.yaw) * 1.5; gy = .6;
    } else if (F.lv) { gx = F.lv.tgt.x; gz = F.lv.tgt.z; dist = F.lv.dist * F.k; }
    const e = Math.hypot(gx - this.tgt.x, gz - this.tgt.z) > 9 && !F.whole ? 1 : ease(F.chase ? 14 : F.whole ? 3 : 7);   // (another level, a teleport: there at once)
    this.tgt.x += (gx - this.tgt.x) * e; this.tgt.y += (gy - this.tgt.y) * e; this.tgt.z += (gz - this.tgt.z) * e; s.dist += (dist - s.dist) * ease(8);
    let f = { x: p.x, y: .5, z: p.z };
    if (F.chase) { let b = 7; f = { x: p.x - Math.sin(s.yaw) * 1.5, y: .5, z: p.z - Math.cos(s.yaw) * 1.5 }; for (const q of this.subs) if (q.kind === "ent" && !q.e.pet) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < b && (q.x - p.x) * -Math.sin(s.yaw) + (q.z - p.z) * -Math.cos(s.yaw) > 0) { b = d; f = { x: q.x, y: .5, z: q.z }; } } }
    const ef = e === 1 ? 1 : ease(6); this.fp.x += (f.x - this.fp.x) * ef; this.fp.y += (f.y - this.fp.y) * ef; this.fp.z += (f.z - this.fp.z) * ef;
  }
  /* finer shadows while we're here */
  sharpen(on) {
    for (const L of [this.w.lampLight, ...this.w.roomLights.slice(0, 2).map((r) => r.L)]) {
      L.shadow.mapSize.set(on ? 1024 : 512, on ? 1024 : 512); L.shadow.map?.dispose(); L.shadow.map = null;
    }
  }

  // ---------------------------------------------------------------- what's there to photograph
  subjects() {
    const w = this.w, P = w.P, out = [], box = new THREE.Box3(), bp = new THREE.Box3();
    /* a body's foot and height, from what shows of it (the overview draws them as pieces on a board: see pieces) */
    const body = (e, lo, hi) => {
      e.group.updateWorldMatrix(true, true); box.makeEmpty();
      e.inner.traverseVisible((o) => { if (!o.isMesh || !o.geometry) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); if (o.geometry.boundingBox) box.union(bp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); });
      if (box.isEmpty()) return { x: e.group.position.x, z: e.group.position.z, y: e.group.position.y, h: .5 };
      const y = Math.max(e.group.position.y, box.min.y); return { x: e.group.position.x, z: e.group.position.z, y, h: clamp(box.max.y - y, lo, hi) };
    };
    const near = (x, z) => Math.hypot(x - P.dx, z - P.dz);
    if (w.active && P.group.visible) out.push({ kind: "hero", e: P, name: w.port?.globals?.()?.svp?.plname || "you", ...body(P, .6, 1.3), d: 0 });
    for (const e of w.ents) if (e.vis > .4 && !e.dead && !e.gone && e.group.visible) out.push({ kind: "ent", e, name: w.describeCell(e.x, e.y)?.name || "someone", ...body(e, .2, 2.6), d: near(e.dx, e.dz) });
    const things = [], taken = new Set(out.flatMap((q) => [q.e.y * 80 + q.e.x, Math.floor(q.z) * 80 + Math.floor(q.x)]));
    for (const [i, p] of w.props) if (!taken.has(i) && w.visCur[i] > .5 && p.group && !/^door/.test(p.key || "")) things.push({ kind: "prop", name: w.describeCell(i % 80, (i / 80) | 0)?.name || (p.key || "").split(":")[0], x: i % 80 + .5, z: ((i / 80) | 0) + .5, y: 0, h: .7, d: 0 });
    for (const [i, it] of w.items) if (w.visCur[i] > .5 && it.group.visible) things.push({ kind: "item", name: w.describeCell(i % 80, (i / 80) | 0)?.name || "a thing", x: it.group.position.x, z: it.group.position.z, y: 0, h: .5, d: 0 });
    for (const q of things) q.d = near(q.x, q.z);
    things.sort((a, b) => a.d - b.d);
    const [hero, ...rest] = out[0]?.kind === "hero" ? out : [null, ...out];
    rest.sort((a, b) => a.d - b.d);
    const all = [...(hero ? [hero] : []), ...rest, ...things.slice(0, 12)];
    return all.length ? all : [{ kind: "spot", name: "here", x: w.camLook.x, z: w.camLook.z, y: 0, h: 1, d: 0 }];
  }
  get sub() { return this.subs[this.subI] || this.subs[0]; }

  /* how much stands in the way of looking at (x, y, z) from yaw and pitch: wall and rock up to the height of the line,
     what's close counting most. Beyond `cut` squares off the walls give way. */
  blocked(x, y, z, yaw, pitch, cut) {
    const w = this.w, sx = Math.sin(yaw), sz = Math.cos(yaw), tn = Math.tan(pitch); let b = 0;
    for (let s = .35; s < cut; s += .2) {
      const cx = Math.floor(x + sx * s), cy = Math.floor(z + sz * s), ry = y + s * tn;
      const top = w.isSolid(cx, cy) ? (w.lowWall(cx, cy) ? .42 : 1.25) : 0;
      if (top > ry) b += .2 * (s < 1.4 ? 2 : 1);
      for (const q of [-1.3, -.7, .7, 1.3]) {   // and to either side, where it would stand at the picture's edge
        const ax = Math.floor(x + sx * s + sz * q), ay = Math.floor(z + sz * s - sx * q);
        if ((w.isSolid(ax, ay) ? (w.lowWall(ax, ay) ? .42 : 1.25) : 0) > ry) b += .05;
      }
    }
    return b;
  }
  /* and things: a body, a fountain, a sink between the camera and the subject */
  before(o, yaw, but) {
    let k = 0; const sx = Math.sin(yaw), sz = Math.cos(yaw);
    for (const q of this.subs) if (q !== o && q !== but && (q.kind !== "item" || /boulder/.test(q.name))) { const dx = q.x - o.x, dz = q.z - o.z, al = dx * sx + dz * sz, lat = Math.abs(dx * sz - dz * sx); if (al > .15 && al < 6 && lat < .8) k += (1 - lat / .8) * clamp(q.h / Math.max(.3, o.h || .8) * 1.1, .2, 2); }   // (a big thing before a small subject hides more of it)
    return k;
  }
  /* what's behind the subject from there: open known ground counts, the unknown doesn't */
  behind(x, z, yaw, len) {
    const w = this.w, sx = -Math.sin(yaw), sz = -Math.cos(yaw); let k = 0, wall = 0;
    for (let s = .6; s < len; s += .5) { const cx = Math.floor(x + sx * s), cy = Math.floor(z + sz * s); if (cx < 0 || cy < 0 || cx >= 80 || cy >= 21) break; if (w.floorish(cx, cy) && (w.visCur[cy * 80 + cx] > .4 || this.stands && w.memCur[cy * 80 + cx] > .5)) k += .5; else if (w.isSolid(cx, cy)) { wall = 1; break; } else break; }
    return k / len + .25 * wall;
  }
  context() {
    const w = this.w, sub = this.sub, self = this, asp = this.aspect();
    let foe = null;   // the other one in the picture: the nearest body to the subject
    for (const q of this.subs) if (q !== sub && q.e) { const d = Math.hypot(q.x - sub.x, q.z - sub.z); const dd = d + (q.e.pet ? 8 : 0); if (d < 7 && d > .6 && (!foe || dd < foe.dd) && this.clear(sub.x, sub.z, q.x, q.z)) foe = Object.assign(q, { dd }); }
    if (!sub.e) foe = null;
    const line = foe ? Math.atan2(foe.x - sub.x, foe.z - sub.z) : 0;
    const mid = foe ? { x: (sub.x + foe.x) / 2, y: (sub.y + foe.y) / 2 + .4 * Math.max(sub.h, foe.h), z: (sub.z + foe.z) / 2 } : null;
    const fig = Math.max(.5, sub.h);
    return {
      sub, foe, line, mid, asp, game: this.game,
      ahead: (k) => { const f = sub.e?.face || 0; return { line: f, foe: { x: sub.x + Math.sin(f) * k, y: 0, z: sub.z + Math.cos(f) * k, h: .9 } }; }, front: 0, low: { x: sub.x, y: .12, z: sub.z }, doors: this.doorViews(sub),
      fit: (frac, lens) => ({ dist: fig / (2 * Math.tan(fovOf(lens) / 2) * Math.min(frac, 1)) }),
      room: this.room(sub),
      /* the room the subject is in, whole if it isn't too big: how far off, and aimed between its middle and the subject */
      plan(pitch, lens, max) {
        const r = this.room, h = clamp((r.d + .6) * Math.sin(pitch) + 1.3 * Math.cos(pitch), 3.6, max), wd = (r.w + 1) / asp, big = Math.max(h, Math.min(wd, max)) * 1.08, k = clamp(1.4 - big / max, .25, .9);
        return { dist: big / (2 * Math.tan(fovOf(lens) / 2)), tgt: { x: sub.x + (r.x - sub.x) * k, y: .25, z: sub.z + (r.z - sub.z) * k } };
      },
      /* everything known, to fill the frame */
      level: (yaw, pitch, lens) => {
        const cs = Math.cos(yaw), sn = Math.sin(yaw), sp = Math.sin(pitch); let x0 = 1e3, x1 = -1e3, y0 = 1e3, y1 = -1e3;
        for (let i = 0; i < w.memCur.length; i++) if (w.memCur[i] > .5 || w.visCur[i] > .5) { const x = i % 80 + .5, z = ((i / 80) | 0) + .5, a = x * cs - z * sn, b = (x * sn + z * cs); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
        const a = (x0 + x1) / 2, b = (y0 + y1) / 2, h = Math.max((x1 - x0 + 3) / asp, (y1 - y0 + 2) * sp + 1.4);
        return { dist: h / (2 * Math.tan(fovOf(lens) / 2)), tgt: { x: a * cs + b * sn, y: .25, z: -a * sn + b * cs } };
      },
      frame: (h, lens) => ({ dist: h / (2 * Math.tan(fovOf(lens) / 2)) }),
      /* the subject, drawn a little toward whoever else stands along the view */
      group: (yaw) => { const a = { x: sub.x, y: sub.y + sub.h * .45, z: sub.z }; if (foe) { a.x += (foe.x - sub.x) * .4; a.z += (foe.z - sub.z) * .4; } return a; },
      best: (ys, pitch, v, o = mid || sub, len = 2) => ys.map((yw) => [self.blocked(o.x, .4, o.z, yw, pitch, len) + (len > 2 ? 0 : 1.5 * (self.before(sub, yw, foe) + (foe ? self.before(foe, yw, sub) : 0))) + .15 * Math.abs(wrap(yw)), yw]).sort((a, b) => a[0] - b[0])[v % ys.length][1],
      /* the best place to stand: near `pref`, with little in the way, and (back) ground behind or (stack) others in line; v: the next best */
      yawFor: ({ pitch, pref = null, room = 0, back = 0, stack = 0, front = 0, cut = 1.4 }, v = 0) => {
        const cand = [];
        for (let k = 0; k < 48; k++) {
          const yaw = k / 48 * 2 * Math.PI; let sc = -3 * self.blocked(sub.x, sub.y + sub.h * .5, sub.z, yaw, Math.max(0, pitch), cut);
          sc -= 2 * self.before(sub, yaw);
          if (pref !== null) sc -= .5 * Math.abs(wrap(yaw - pref));
          if (back) sc += back * self.behind(sub.x, sub.z, yaw, 6);
          if (room) { let q = .4; while (q < room && !self.w.isSolid(Math.floor(sub.x - Math.sin(yaw) * q), Math.floor(sub.z - Math.cos(yaw) * q))) q += .1; sc -= 1.6 * (1 - q / room); }   // space for a light behind
          if (front) sc += front * self.behind(sub.x, sub.z, yaw + Math.PI, 4);
          if (stack) for (const q of self.subs) if (q !== sub && q.d < 16) { const dx = q.x - sub.x, dz = q.z - sub.z, d = Math.hypot(dx, dz); if (d < .5 || d > 9) continue; const al = Math.abs(wrap(Math.atan2(dx, dz) - (yaw + Math.PI))); if (al < .3) sc += stack * (q.e ? 1 : .4) * (1 - al / .3) * (al * d < .35 ? .5 : 1); }
          cand.push([sc, yaw]);
        }
        cand.sort((a, b) => b[0] - a[0]);
        const picks = [];
        for (const [, y] of cand) { if (picks.every((p) => Math.abs(wrap(p - y)) > 40 * D)) picks.push(y); if (picks.length > v) break; }
        return wrap(picks[Math.min(v, picks.length - 1)]);
      },
    };
  }
  /* the ground in sight round the subject: its middle, width and depth */
  room(sub) {
    const w = this.w, sx = Math.floor(sub.x), sy = Math.floor(sub.z); let x0 = sx, x1 = sx, y0 = sy, y1 = sy;
    for (let y = Math.max(0, sy - 7); y <= Math.min(20, sy + 7); y++) for (let x = Math.max(0, sx - 10); x <= Math.min(79, sx + 10); x++) if (w.floorish(x, y) && w.kAt(x, y) !== 4 && w.visCur[y * 80 + x] > .5) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { x: (x0 + x1 + 1) / 2, z: (y0 + y1 + 1) / 2, w: x1 - x0 + 1, d: y1 - y0 + 1 };
  }
  /* doorways to photograph the subject through: open (not shut), in a full-height wall (a low one, on the camera's side,
     frames nothing), in sight of the subject, with room beyond for the camera (a corridor, the next room). Best first:
     square on to the wall, a few squares from the subject, the camera well back */
  doorViews(sub) {
    const w = this.w, out = [], sx = Math.floor(sub.x), sz = Math.floor(sub.z);
    for (let y = sz - 7; y <= sz + 7; y++) for (let x = sx - 7; x <= sx + 7; x++) {
      if (w.kAt(x, y) !== 4 || w.doorState[y * 80 + x] === 2 || !(w.memCur[y * 80 + x] > .5 || w.visCur[y * 80 + x] > .5)) continue;
      const hz = w.isWallAt(x - 1, y) && w.isWallAt(x + 1, y), vt = w.isWallAt(x, y - 1) && w.isWallAt(x, y + 1); if (!hz && !vt) continue;
      if (hz && (w.lowWall(x - 1, y) || w.lowWall(x + 1, y)) || vt && (w.lowWall(x, y - 1) || w.lowWall(x, y + 1))) continue;   // both jambs full height
      const Dx = x + .5, Dz = y + .5, d = Math.hypot(Dx - sub.x, Dz - sub.z); if (d < 1.5 || d > 7) continue;
      const ux = (Dx - sub.x) / d, uz = (Dz - sub.z) / d, sq = Math.abs(hz ? uz : ux); if (sq < .55) continue;
      if (!this.clear(sub.x, sub.z, Dx, Dz)) continue;
      let b = .6; while (b < 3.2) { const cx = Math.floor(Dx + ux * (b + .2)), cz = Math.floor(Dz + uz * (b + .2)); if (w.isSolid(cx, cz) || !w.floorish(cx, cz) || (cx === x && cz === y ? false : w.kAt(cx, cz) === 4 && w.doorState[cz * 80 + cx] === 2)) break; b += .2; }
      if (b < 1.4) continue;
      out.push({ x: Dx, z: Dz, ux, uz, d, b, sc: 2 * sq + .5 * b - .3 * Math.abs(d - 3.5) });
    }
    return out.sort((a, b) => b.sc - a.sc).slice(0, 3);
  }
  clear(x0, z0, x1, z1) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / .2);
    for (let k = 1; k < n; k++) { const x = Math.floor(x0 + (x1 - x0) * k / n), y = Math.floor(z0 + (z1 - z0) * k / n); if (this.w.isSolid(x, y) || !this.w.floorish(x, y)) return false; if (this.w.doorState[y * 80 + x] === 2 && this.w.kAt(x, y) === 4) return false; }
    return true;
  }

  // ---------------------------------------------------------------- choosing a setup
  use(id, v = this.variants[id] || 0, quiet) {
    const S = SETUPS.find((q) => q.id === id), c = this.context(); if (!S || (S.why && !S.why(c))) return false;
    const m = S.make(c, v % S.n); this.variants[id] = v % S.n; this.setup = id;
    const { tgt, focusOn, meter, ...rest } = m, s = this.s = { ...BASE, px: this.game.px, ss: this.game.ss, hal: this.game.hal, grain: this.game.grain, ...rest, ...(this.keep || {}) };
    this.px0 = rest.px ?? this.game.px;
    const a = tgt || { x: this.sub.x, y: (this.sub.y || 0) + this.sub.h * .5, z: this.sub.z };
    this.tgt.set(a.x, a.y, a.z); const f = focusOn || this.sub; this.fp.set(f.x, (f.y || 0) + f.h * .55, f.z);
    s.az = wrap(s.az * D + s.yaw) / D;   // the light stays where it's put when the camera moves on
    s.fst = rest.f ? clamp(2 * Math.log2(rest.f), 0, FST_MAX) : FST_MAX; delete s.f;   // the setup's f-number (none: nothing blurs)
    if (s.key > 0 && !s.flash) {   // a light needs room: where the wall's close on its side, it goes to the other side (mirrored about the view)
      const room = () => { const p = this.lightPos(); return Math.hypot(p.x - this.fp.x, p.z - this.fp.z); }, r0 = room(), az0 = s.az;
      if (r0 < s.lr * .75) { s.az = wrap(2 * s.yaw - s.az * D) / D; if (room() < r0 + .3) s.az = az0; }
    }
    this.own = Object.fromEntries(LIGHTK.map((k) => [k, s[k]]));   // the setup's own light, for when Light as it is goes off again
    if (s.asis) for (const k of LIGHTK) s[k] = BASE[k];
    if (s.mk === null) s.mk = clamp(.15 + .45 * Math.max(s.room, s.fill * .5), .15, 1);   // memory is as dim as the rest of it
    this.home = { s, tgt: this.tgt.clone(), fp: this.fp.clone() };
    this.metering = meter ? { to: meter, n: 3 } : null;
    s.cap = BODY_PX; if (id === "played") s.cap = Math.max(BODY_PX, this.tallest() / s.px);   // as played is as played, however close that was
    this.home.s = { ...s };
    if (!quiet) { this.fitPx(true); this.sync(); this.mark(); }
    this.redraw(); return true;
  }
  reset() { this.s = { ...this.home.s, ...this.keep }; for (const k of LIGHTK) this.s[k] = this.s.asis ? BASE[k] : this.own[k]; this.tgt.copy(this.home.tgt); this.fp.copy(this.home.fp); this.s.cap = this.home.s.cap ?? BODY_PX; this.px = 0; this.fitPx(true); this.sync(); this.redraw(); }
  nextSubject(d) { this.subs = this.subjects(); this.subI = (this.subI + d + this.subs.length) % this.subs.length; this.use(this.setup) || this.use("played"); this.startThumbs(); this.note(this.sub.name); }
  step(d) { const av = this.available(), i = av.findIndex((q) => q.id === this.setup); this.use(av[(i + d + av.length) % av.length].id); }
  variant() { const S = SETUPS.find((q) => q.id === this.setup); this.use(this.setup, ((this.variants[this.setup] || 0) + 1) % S.n); this.redoThumb(this.setup); }
  available() { const c = this.context(); return SETUPS.filter((q) => !q.why || q.why(c)); }

  // ---------------------------------------------------------------- the frame
  /* how tall, in screen pixels of the whole window, the biggest body in the picture is drawn; one that's out of focus,
     or at the edge, or isn't the subject, counts for less, and if there's nobody, what's at the middle of it counts */
  /* how far the plane of focus is, along the view, from the state alone (apply has it as this.fd once the camera is set) */
  focusDist() {
    const s = this.s, cp = Math.cos(s.pitch), sp = Math.sin(s.pitch), sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
    const d = (this.fp.x - this.tgt.x) * -sy * cp + (this.fp.y - this.tgt.y) * -sp + (this.fp.z - this.tgt.z) * -cy * cp + s.dist;
    return Math.max(.3, Math.max(.3, d) + s.foc);
  }
  /* the blur's size, as a part of the frame's height, of a point at infinity (it's that times 1 - fd/z nearer) */
  blurK(fd) { const s = this.s, n = fNum(s.fst); return s.fst >= FST_MAX - .01 ? 0 : s.lens * s.lens / (24 * n * LENS_U * fd); }
  tallest() {
    this.fence(); const s = this.s, asp = this.aspect(), fh = innerWidth / innerHeight > asp ? innerHeight : innerWidth / asp, tan = Math.tan(fovOf(s.lens) / 2);
    const cp = Math.cos(s.pitch), sp = Math.sin(s.pitch), sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), cx = this.tgt.x + sy * cp * s.dist, cyy = this.tgt.y + sp * s.dist, cz = this.tgt.z + cy * cp * s.dist;
    const deep = (x, y, z) => -((x - cx) * sy * cp + (y - cyy) * sp + (z - cz) * cy * cp), fd = this.focusDist();
    let best = 0, any = false;
    for (const q of this.subs) {
      const h = clamp(q.h, .4, 1.6), x = q.x, y = (q.y || 0) + q.h * .5, z = q.z, d = deep(x, y, z); if (d < .25) continue;
      const nx = ((x - cx) * cy - (z - cz) * sy) / (d * tan * asp) + s.sx, ny = ((y - cyy) * cp - (x - cx) * sy * sp - (z - cz) * cy * sp) / (d * tan) + s.sy, k = h / (d * tan);   // k: in half heights of the frame
      if (Math.abs(nx) > 1 + k * .35 / asp || Math.abs(ny) > 1 + k * .35) continue;
      const f = k / 2, blur = this.blurK(fd) * Math.abs(1 - fd / d); any = true; best = Math.max(best, f * clamp(1 - blur / Math.min(f * .1, .03), 0, 1) * (q === this.sub ? 1 : .7 * clamp(1.6 - .9 * Math.max(Math.abs(nx), Math.abs(ny)), .4, 1)));
    }
    if (!any) best = 1 / (s.dist * tan * 2);
    return best * fh;
  }
  wantPx(force) {
    const s = this.s; if (!s.chunk) return s.px;
    const asp = this.aspect(), fh = innerWidth / innerHeight > asp ? innerHeight : innerWidth / asp, raw = Math.min(this.tallest() / (s.cap || BODY_PX), Math.max(s.px, fh / MIN_ROWS));
    if (!force && this.px && Math.abs(raw - this.px) < .65) return Math.max(s.px, this.px);   // not back and forth at the edge of a size
    return Math.max(s.px, Math.round(raw));
  }
  /* true if the picture's size in pixels had to change */
  fitPx(force) {
    const px = this.wantPx(force); if (px === this.px && this.s.ss === this.lastSS) return false;
    this.px = px; this.lastSS = this.s.ss; this.w.resize(); this.sync(); return true;
  }
  aspect() { if (this.playing) return this.w.cam.aspect; const a = this.s.aspect || this.keep?.aspect; return a === "film" || !a ? this.gameAsp || 2.39 : +a; }
  layout() {
    const asp = this.aspect(), W = innerWidth, H = innerHeight, fit = (bw, bh) => (bw / bh > asp ? [Math.round(bh * asp), Math.round(bh)] : [Math.round(bw), Math.round(bw / asp)]);
    const [fw, fh] = fit(W, H);
    const panel = this.hidden || W < 900 ? 0 : 268, strip = this.hidden ? 0 : 92, pad = this.s.border === "none" || this.hidden && this.s.border === "none" ? 0 : 18;
    const [vw, vh] = this.ex || fit(W - panel - 2 * pad, H - strip - 2 * pad);
    const st = this.w.canvas.style;
    if (!this.ex) {
      st.inset = "auto"; st.left = Math.round((W - panel - vw) / 2) + "px"; st.top = Math.round((H - strip - vh) / 2) + "px"; st.width = vw + "px"; st.height = vh + "px";
      const f = this.el.querySelector(".frame"); f.style.cssText = `left:${st.left};top:${st.top};width:${vw}px;height:${vh}px`; f.className = "frame " + this.s.border + (this.grid ? " thirds" : "");
      const mo = this.s.border === "caption" && this.s.moment ? this.moment : ""; f.classList.toggle("two", !!mo);
      f.querySelector(".line").textContent = this.s.border === "caption" ? (mo ? mo + "\n" : "") + this.caption() : "";
      f.querySelector(".stamp").textContent = this.s.stamp && this.s.border !== "none" ? STAMP : "";
    }
    return { w: vw, h: vh, fw, fh };
  }
  /* the sizes changed: our own buffers follow */
  sized() {
    const w = this.w, a = w.rtW, b = w.rtH; if (!this.hdrA) return;
    this.hdrA.setSize(a, b); this.hdrB.setSize(a, b); this.dev.setSize(a, b); this.acc.setSize(a, b);
    this.lens.uniforms.uRes.value.set(a, b); this.film.uniforms.uRes.value.set(a, b);
    this.lens.uniforms.tDepth.value = w.rt.depthTexture;
    this.redraw();
  }
  init() {
    if (this.hdrA) return;
    const w = this.w, RT = (o) => new THREE.WebGLRenderTarget(4, 4, Object.assign({ minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, depthBuffer: false }, o));
    this.hdrA = w.makeRT(4, 4, false); this.hdrB = w.makeRT(4, 4, false); this.dev = RT(); this.acc = RT({ type: w.rt.texture.type }); this.tiny = RT({ minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.tiny.setSize(64, 36);
    const mat = (fs, u, o) => new THREE.ShaderMaterial(Object.assign({ vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false }, o)), U = (value) => ({ value });
    this.lens = mat(LENS, { tIn: U(this.hdrA.texture), tDepth: U(w.rt.depthTexture), uInvProj: U(new THREE.Matrix4()), uRes: U(new THREE.Vector2()), uAp: U(0), uBok: U(0), uMaxR: U(1), uFd: U(5), uExp: U(1), uShaft: U(0), uN: U(new THREE.Vector3(0, 0, 1)), uLs: U(new THREE.Vector3()), uShC: U(new THREE.Color()) });
    const pal = ["#0a0a0c", "#d44a3d", "#4ea84a", "#b47a2e", "#4a6be0", "#b24cba", "#3fb3b6", "#a8a69d", "#5a5852", "#e8862e", "#82dd6f", "#efd54e", "#7b95ff", "#e07ce8", "#7fe0e2", "#f1efe6"].map((h) => { const c = new THREE.Color(h); return new THREE.Vector3(c.r, c.g, c.b); });
    this.film = mat(DEVELOP, { tIn: U(w.postRT.texture), uRes: U(new THREE.Vector2()), uCon: U(0), uSat: U(0), uWarm: U(0), uVig: U(0), uGrain: U(0), uSeed: U(new THREE.Vector2()), uFilm: U(0), uPal: U(pal) });
    const RAMP = " .`:-+=<%&#$@", N = RAMP.length, cv = document.createElement("canvas"); cv.width = N * 24; cv.height = 40;
    { const g = cv.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, cv.width, 40); g.fillStyle = "#fff"; g.font = '500 32px "IBM Plex Mono", ui-monospace, Menlo, monospace'; g.textAlign = "center"; g.textBaseline = "middle"; [...RAMP].forEach((ch, i) => g.fillText(ch, i * 24 + 12, 21)); }
    const ramp = new THREE.CanvasTexture(cv); ramp.flipY = false; ramp.minFilter = THREE.LinearFilter; ramp.generateMipmaps = false;
    this.ascii = mat(ASCII, { tIn: U(this.dev.texture), tRamp: U(ramp), uCells: U(new THREE.Vector2()), uN: U(N) });
    this.copy = mat(COPY, { tIn: U(this.dev.texture), uK: U(1) }); this.add = mat(COPY, { tIn: U(this.dev.texture), uK: U(1) }, { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.lens); this.qs = new THREE.Scene(); this.qs.add(this.quad);
    this.buildUI();
  }
  pass(mat, target) { const r = this.w.renderer; this.quad.material = mat; r.setRenderTarget(target); r.render(this.qs, this.w.postCam); }

  // ---------------------------------------------------------------- putting the photograph on, and taking it off
  apply() {
    const w = this.w, s = this.s, cam = w.cam, pm = w.postMat.uniforms, undo = [];
    const set = (o, k, v) => { const was = o[k]; o[k] = v; undo.push(() => { o[k] = was; }); };
    const setV = (o, ...v) => { const was = o.clone(); v.length === 1 ? o.copy(v[0]) : o.set(...v); undo.push(() => o.copy(was)); };
    // ---- the camera
    this.fence();
    const cp = Math.cos(s.pitch), dist = s.dist;
    cam.fov = fovOf(s.lens) / D; cam.near = clamp(dist * .03, .04, 2); cam.far = dist * 2 + 70; cam.updateProjectionMatrix();
    cam.position.set(this.tgt.x + Math.sin(s.yaw) * cp * dist, this.tgt.y + Math.sin(s.pitch) * dist, this.tgt.z + Math.cos(s.yaw) * cp * dist);
    cam.rotation.set(-s.pitch, s.yaw, 0, "YXZ"); if (s.roll) cam.rotateZ(s.roll * D);
    cam.projectionMatrix.elements[8] = -s.sx; cam.projectionMatrix.elements[9] = -s.sy; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.updateMatrixWorld(true); undo.push(() => cam.rotation.set(0, 0, 0, "XYZ"));
    { const v = this.fp.clone().applyMatrix4(cam.matrixWorldInverse); this.sd = Math.max(.3, -v.z); this.fd = Math.max(.3, this.sd + s.foc); }
    // ---- nothing that belongs to playing
    const pl = this.playing;   // (played in: the game's own marks, memory, letters and fades stay)
    if (!pl) for (const o of [w.hoverMark, w.posMark, w.dirRing, w.heroRing]) if (o) set(o, "visible", false);
    set(w, "overview", 0); set(pm.uOvw, "value", clamp(1 - 2 * s.vig, 0, 1)); set(w.glyphMat.uniforms.uOv, "value", 0); set(w.glyphMat.uniforms.uYaw, "value", s.yaw); if (!pl) { set(w.glyphMat.uniforms.uOn, "value", s.around === "letters" ? 1 : 0); set(pm.uFade, "value", 0); } set(w.glyphMat.uniforms.uTop, "value", 0);
    set(pm.uGrain, "value", s.film === "none" ? s.grain : s.grain * .4); set(pm.uHal, "value", s.hal); set(pm.uSteps, "value", this.thumbing ? 24 : pl ? pm.uSteps.value : 64); set(pm.uPost, "value", s.film === "none" ? pm.uPost.value : 0);
    const air = pm.uAir.value; set(air, "x", w.air[0] * s.fog); set(pm.uHaze, "value", s.haze); set(pm.uFar, "value", dist + 7);
    set(w.dustMat.uniforms.uDust, "value", s.dust ? w.air[9] : 0); setV(w.dustMat.uniforms.uC.value, this.tgt.x, this.tgt.z);
    // ---- which way the subject faces
    const sub = this.sub;
    if (s.turn !== null && sub.e && !(sub.e === w.P && w.steed)) {
      const e = sub.e; set(e.group.rotation, "y", s.turn); if (e.parts?.head && this.still) set(e.parts.head.rotation, "y", clamp(e.parts.head.rotation.y, -.25, .25));
      if (e === w.P && !w.lampDrop && !w.grave) { e.group.updateMatrixWorld(true); const v = new THREE.Vector3(); e.parts.lamp.getWorldPosition(v); setV(w.lampLight.position, v); }
    }
    // ---- the light that's there
    set(w.lampLight, "intensity", w.lampLight.intensity * s.lamp); set(w, "lampLevel", w.lampLevel * s.lamp);
    if (s.lamp !== 1 && w.P.parts.bulbMat) { const b = w.P.parts.bulbMat.color; setV(b, b.clone().multiplyScalar(Math.max(.1, Math.min(1.3, s.lamp)))); if (w.bloom) set(w.bloom.material, "opacity", w.bloom.material.opacity * Math.min(1.4, s.lamp)); }
    set(w.nightLight, "intensity", w.nightLight.intensity * s.fill); set(w.ambient, "intensity", w.ambient.intensity * (.25 + .75 * s.fill));
    for (const rl of w.roomLights) set(rl.L, "intensity", rl.L.intensity * s.room);
    for (const q of [...(w.fixShadow || []), ...(w.fixLights || [])]) set(q.L, "intensity", q.L.intensity * s.room);   // the torches too: they carry the rooms (fixtures.js)
    set(bounceU, "value", bounceU.value * Math.min(1, s.room));   // and their light off the walls (bounce.js), baked from them
    set(pm.uFogDark, "value", s.room < .5 ? 1 : pm.uFogDark.value);
    /* the torches' shadow maps are drawn by the game a few at a time (fixtures.js), and not at all while the clock is
       stopped: so the photograph's own changes (the subject turned, the scene let move) would show the old shadows */
    this.keySl = null; this.shNow = [s.turn, this.sub?.name, pl ? "play" : this.live ? performance.now() : 0].join();   // (played in, the game keeps its torches' shadows itself)
    if (!pl && this.shNow !== this.shDone && w.fixShadow) { for (const q of w.fixShadow) if (q.f) { q.L.shadow.needsUpdate = true; q.drawn = null; } }
    // ---- and ours
    const col = this.lightColour(); this.lightAt = null;
    if (s.key > 0) {
      /* a flash: on the camera, a hand's width over the lens (pulled in short of a wall), falling off as light does (the
         square of the distance) and as bright on the subject at any distance: what's behind drops to black */
      const fr = s.flash ? Math.max(.4, cam.position.distanceTo(this.fp) - .05) : 0;
      const p = this.lightAt = s.flash ? this.lightPos(s.yaw / D, s.pitch / D, fr).add(new THREE.Vector3(0, .12, 0)) : this.lightPos(), rl = this.borrow(set, setV), L = rl.L;
      const fd2 = s.flash ? p.distanceTo(this.fp) : 0;
      setV(L.position, p); setV(L.color, col); set(L, "intensity", s.flash ? 5 * s.key * Math.max(1, fd2 * fd2 / 2.2) : 5 * s.key); set(L, "distance", s.flash ? fd2 + 10 : 9 + 2 * s.lr); set(L, "decay", s.flash ? 2 : 1.5);
      if (this.keySl) { const sg = this.shNow + "|" + p.toArray().map((v) => v.toFixed(3)) + "|" + L.distance; if (pl || sg !== this.shSig || this.keySl !== this.lastKeySl) L.shadow.needsUpdate = true; this.shSig = sg; }   // its map only when it moved, or the scene did
      setV(pm.uPh.value, p.x, p.y, p.z, s.key * .5); if (this.sub.e) setV(pm.uPhSub.value, this.sub.x, this.sub.z, (this.sub.y || 0) + this.sub.h, .2);   // the subject shades the lit air (world post: phSub_) setV(pm.uPhC.value, col); set(pm.uPhR, "value", 3.2); set(pm.uPhZ, "value", this.sd);
      for (const e of [w.P, ...w.ents]) if (e.uSelf?.rim) { const d = Math.hypot(e.dx - p.x, e.dz - p.z), k = .5 * Math.min(1.6, s.key) * Math.max(0, 1 - d / 8); setV(e.uSelf.rim.value, col.r * k, col.g * k, col.b * k); }
    } else for (const e of w.ents) if (e.uSelf?.rim) { const r = e.uSelf.rim.value; setV(r, r.clone().multiplyScalar(Math.max(s.lamp, s.fill * .5))); }
    setV(w.rimL.value, (this.lightAt || (w.lampLevel > .5 ? w.lampLight.position : w.nightLight.position)).clone().applyMatrix4(cam.matrixWorldInverse));
    if (this.lastKeySl && this.lastKeySl !== this.keySl) this.lastKeySl.L.shadow.needsUpdate = true;   // given back to its torch: its own shadow again
    this.lastKeySl = this.keySl; this.shDone = this.shNow;
    this.memory(undo, set);
    // ---- walls in the way
    setV(w.cutU.value, s.cut ? Math.max(0, dist - s.cutGap) : 0, .5);
    if (s.cut) for (const [, p] of w.props) if (p.pivot && p.group?.visible) { const z = -new THREE.Vector3(p.i % 80 + .5, .4, ((p.i / 80) | 0) + .5).applyMatrix4(cam.matrixWorldInverse).z; if (z < dist - .3) set(p.group, "visible", false); }
    if (s.cut) for (const q of this.subs) if (q !== this.sub && q.e && Math.hypot(q.x - cam.position.x, q.z - cam.position.z) < .75) set(q.e.group, "visible", false);   // and a body it would stand inside
    // ---- focus and dust out of focus
    const A = this.blurK(this.fd); setV(w.dustMat.uniforms.uBk.value, A * w.renderer.domElement.height, this.fd, .05 * w.renderer.domElement.height);
    set(w.dustMat.uniforms.uPx, "value", Math.max(1, Math.round(w.renderer.domElement.height / 270)));
    return () => { while (undo.length) undo.pop()(); };
  }
  /* what's out of sight, for this photograph only. Nothing here isn't on the map: the level is built in 3D as it's
     discovered, and dissolves where it isn't seen. "Memory" lets it stand in memory's own light, as Sokoban
     does in play; "as seen" says it's in sight, so the lamp, the lit rooms and the air fall on it. Reach: how far
     from the camera's target, before it comes apart. Creatures aren't remembered, so there are none out there. */
  memory(undo, set) {
    if (this.playing) return;   // the game's own memory: what's in sight and what's only remembered must read apart
    const w = this.w, s = this.s, d = w.visData, mode = w.swal ? "none" : s.around, R = s.reach;
    set(w.mem3U, "value", mode === "mem" || mode === "whole" ? 1 : 0); set(w.memLU, "value", 6 * s.mk);
    const rocky = !w.swal && !/planes/i.test(w.where?.dname || ""), stone = s.stone && rocky;
    if (rocky && !this.rock) {
      const K = this.unk = new Uint8Array(w.memCur.length); this.rock = w.unknownStone(K); w.scene.add(this.rock);
      const un = K.slice();   // it thins out away from what's known, raggedly, rather than ending in a straight edge
      for (let i = 0; i < K.length; i++) if (un[i]) {
        const x = i % 80, y = (i / 80) | 0; let near = 9;
        for (let dy = -6; dy <= 6; dy++) for (let dx = -8; dx <= 8; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < 80 && Y < 21 && !un[Y * 80 + X]) near = Math.min(near, Math.hypot(dx, dy)); }
        K[i] = Math.max(1, 255 * clamp(1 - (near - 2 + 1.6 * Math.sin(x * 1.7 + y * 2.3) * Math.sin(y * 1.1 - x * .6)) / 4.5, 0, 1) * clamp(Math.min(x, 79 - x, y, 20 - y) / 2.2, 0, 1));
      }
    }
    if (this.rock) set(this.rock, "visible", rocky);
    set(w.sinkU, "value", rocky && !s.cut ? 1 : 0);   // the rock comes down to the ground where it stops being drawn (world dissolve, "rock"); not when walls give way: then it's cut open like the rest (sunk by the cut, it reshaped with every turn of the camera)
    const was = d.slice(), x0 = this.tgt.x, z0 = this.tgt.z, e = w.cam.matrixWorldInverse.elements, nearZ = s.cut ? this.sd - s.cutGap : -1, at = (i) => {
      let m = w.memCur[i];
      if (stone && this.unk[i]) { m = this.unk[i] / 255; if (m && nearZ > 0) { const x = i % 80 + .5, z = ((i / 80) | 0) + .5; m *= clamp((-(e[2] * x + e[6] * .5 + e[10] * z + e[14]) - nearZ + .5) / 3, 0, 1); } }   // the mass of it thins out toward the camera: cut like a wall, it would show that it's hollow if (R >= REACH || !m) return m;
      const u = clamp((R - Math.hypot(i % 80 + .5 - x0, ((i / 80) | 0) + .5 - z0)) / (R * .5), 0, 1); return m * u * u * (3 - 2 * u);
    };
    for (let i = 0; i < w.memCur.length; i++) {
      const st = stone && this.unk[i], m = mode === "none" && !st ? 0 : at(i); d[i * 4 + 2] = m * 255;
      if (mode === "whole") d[i * 4] = Math.max(w.visCur[i], (st ? .4 : .62) * m) * 255;   // (mostly lit, and a little of memory's own light: there are more rooms than lights)
      else if (st && mode !== "mem") d[i * 4] = m * 255;
    }
    /* the tunnels' rock. NetHack never remembers stone (it's drawn blank), so out of sight the rock would come apart
       right at the tunnel's edge and stand as thin see-through fins. In memory, the rock the hero has seen stands as
       what's remembered does; and in any mode, the stone just behind rock that's drawn is drawn as much, fading
       over a square or two, so the rock is a mass that comes apart further out, like a wall's far side */
    if (this.rock) {
      const stand0 = mode === "mem" || mode === "whole", cls = w.cls, n = w.memCur.length, sh = this.rockShown ||= new Float32Array(n);
      const put = (i, m) => { if (m * 255 <= d[i * 4 + 2] && (stand0 || m * 255 <= d[i * 4])) return; d[i * 4 + 2] = Math.max(d[i * 4 + 2], m * 255); if (mode === "whole") d[i * 4] = Math.max(d[i * 4], .4 * m * 255); else if (!stand0) d[i * 4] = Math.max(d[i * 4], m * 255); };
      const toCam = (x, y) => nearZ > 0 ? clamp((-(e[2] * (x + .5) + e[6] * .5 + e[10] * (y + .5) + e[14]) - nearZ + .5) / 3, 0, 1) : 1;   // thinning out toward the camera, as the stone does
      if (stand0) for (let i = 0; i < n; i++) if (w.isRock(i % 80, (i / 80) | 0)) { const x = i % 80, y = (i / 80) | 0, u = R >= REACH ? 1 : clamp((R - Math.hypot(x + .5 - x0, y + .5 - z0)) / (R * .5), 0, 1); put(i, u * u * (3 - 2 * u) * toCam(x, y)); }
      for (let i = 0; i < n; i++) sh[i] = w.isRock(i % 80, (i / 80) | 0) ? Math.max(d[i * 4], stand0 ? d[i * 4 + 2] : 0) / 255 : 0;
      for (let i = 0; i < n; i++) {
        if (cls[i] !== 0 && cls[i] !== 255) continue;
        const x = i % 80, y = (i / 80) | 0; let m = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if ((dx || dy) && X >= 0 && Y >= 0 && X < 80 && Y < 21) m = Math.max(m, sh[Y * 80 + X] * clamp(1 - (Math.hypot(dx, dy) - 1) / 1.4, 0, 1)); }
        if (m) m *= toCam(x, y);
        if (m > .01) put(i, m);
      }
    }
    w.visTex.needsUpdate = true; undo.push(() => { d.set(was); w.visTex.needsUpdate = true; });
    const stand = mode === "mem" || mode === "whole", v = (i) => Math.max(w.visCur[i], stand ? at(i) : 0);
    for (const [, p] of w.props) set(p.uSelf, "value", v(p.i));
    for (const p of w.plugs || []) { set(p.uSelf, "value", v(p.i)); set(p.group, "visible", p.uSelf.value > .01); }
    const t = this.clock.now();
    for (const [i, it] of w.items) if (!(it.appearAt > t) && !it.roll) { const k = v(i); set(it.uSelf, "value", k); set(it.group, "visible", k > .01); if (it.blob) set(it.blob.material, "opacity", .8 * k); }
  }
  /* on the map, above the floor, and (unless told otherwise) no closer than the bodies can stand */
  fence() {
    const s = this.s; this.tgt.x = clamp(this.tgt.x, -2, 82); this.tgt.z = clamp(this.tgt.z, -2, 23); this.tgt.y = clamp(this.tgt.y, -.2, 6);
    s.pitch = clamp(s.pitch, -35 * D, 89.5 * D); s.lens = clamp(s.lens, 14, 600);
    let min = .4; if (s.near) { const h = clamp(this.sub.h, .5, 1.4); min = h / (2 * Math.tan(fovOf(s.lens) / 2) * NEAR_FRAC); }
    s.dist = clamp(s.dist, min, 400);
    if (this.tgt.y + Math.sin(s.pitch) * s.dist < .07) s.pitch = Math.asin(clamp((.07 - this.tgt.y) / s.dist, -1, 1));
  }
  lightColour() { const c = this.w.C(this.s.tone < .5 ? "#93a3c4" : "#d8d2c3"), k = this.s.tone < .5 ? this.s.tone * 2 : this.s.tone * 2 - 1; return c.lerp(this.w.C(this.s.tone < .5 ? "#d8d2c3" : "#ffac60"), k); }
  /* round the subject, but never in or behind a wall */
  lightPos(az = this.s.az, el = this.s.el, lr = this.s.lr) {
    const w = this.w, a = az * D, e = el * D, o = this.fp; let hx = Math.sin(a) * Math.cos(e), hz = Math.cos(a) * Math.cos(e), r = lr;
    for (let q = .3; q < r; q += .1) { const x = Math.floor(o.x + hx * q), z = Math.floor(o.z + hz * q), y = o.y + Math.sin(e) * q; if ((w.isSolid(x, z) && y < (w.lowWall(x, z) ? .5 : 1.4)) || w.kAt(x, z) === 4) { r = Math.max(.35, q - .2); break; } }   // (a doorway too: a light out in the corridor lights the room only through it)
    if (r < .9) return new THREE.Vector3(o.x + hx * r, Math.max(.08, o.y + Math.max(Math.sin(e) * r, .9 - r)), o.z + hz * r);   // no room there: it goes up instead
    return new THREE.Vector3(o.x + hx * r, Math.max(.08, o.y + Math.sin(e) * r), o.z + hz * r);
  }
  /* a light with a shadow, lent by the rooms: one that isn't in use, else the one further from here; if its room is
     in the picture, a light without a shadow stands in for it */
  borrow(set, setV) {
    const w = this.w;
    if (w.look?.fixtures !== false && w.fixShadow?.length) {
      /* while torches carry the rooms (fixtures.js) the room lights cast no shadow, and which do can't change without
         recompiling every lit material: so it's one of the torches' shadowed lights, the one furthest from here, and
         if a torch was using it an unshadowed light stands in for that torch */
      const far = (q) => (q.f ? Math.hypot(q.f.pos.x - this.tgt.x, q.f.pos.z - this.tgt.z) : 1e9), sl = w.fixShadow.reduce((a, b) => (far(b) > far(a) ? b : a));
      if (sl.f && sl.L.intensity > 0) { const sp = w.fixLights.find((q) => q.L.intensity === 0); if (sp) { setV(sp.L.position, sl.L.position); setV(sp.L.color, sl.L.color); set(sp.L, "distance", sl.L.distance); set(sp.L, "decay", sl.L.decay); set(sp.L, "intensity", sl.L.intensity); } }
      sl.drawn = null; this.keySl = sl;   // drawn from here now: the game draws it again for its torch when it next can
      return sl;
    }
    const R = this.w.roomLights, d = (r) => (r.zone && r.level > .03 ? Math.hypot(r.zone.cx - this.tgt.x, r.zone.cz - this.tgt.z) : 1e3);
    const rl = d(R[1]) >= d(R[0]) ? R[1] : R[0];
    if (d(rl) < 1e3) { const sp = R.slice(2).find((r) => d(r) === 1e3); if (sp) { setV(sp.L.position, rl.L.position); set(sp.L, "distance", rl.L.distance); set(sp.L, "decay", rl.L.decay); set(sp.L, "intensity", rl.L.intensity); } }
    return rl;
  }

  // ---------------------------------------------------------------- drawing
  /* called by the world in place of its own draw; and by stillFrame */
  draw() {
    if (this.playing) {
      const w = this.w; if (w.fin || w.grave || w.port?.ended || w.port?.endShown) { this.close(); w.draw(0, this.clock.now()); return; }   // the end is the game's own to show
      this.follow(); this.shot(); if (w.look.expo !== false) w.meterTick(this.clock.now(), w.postMat.uniforms.uFade.value); return;
    }
    if (this.live) { this.fly(); } if (!this.run) this.fitPx(); this.shot(); if (this.run) this.runStep(); }
  shot(into) {
    const undo = this.apply();
    try { this.outTo = into; this.w.draw(0, this.clock.now()); } finally { undo(); }
  }
  /* world.draw has drawn the scene (and its depth) into rt and set the post's uniforms: the rest is ours */
  develop() {
    const w = this.w, s = this.s, r = w.renderer, pm = w.postMat.uniforms, lu = this.lens.uniforms, cam = w.cam;
    pm.uStage.value = 1; r.setRenderTarget(this.hdrA); r.render(w.postScene, w.postCam);
    lu.uInvProj.value.copy(cam.projectionMatrixInverse); lu.tDepth.value = w.rt.depthTexture; lu.uExp.value = 2 ** s.exp;
    /* the plane of focus goes through what's focused on, wherever in the frame that is: tilted, it would otherwise turn
       about the middle of the picture, and leave a subject off the middle out of focus */
    const ta = s.ft * D, tb = s.fs * D, N = lu.uN.value.set(Math.sin(tb) * Math.cos(ta), Math.sin(ta), Math.cos(ta) * Math.cos(tb)), F = this.fp.clone().applyMatrix4(cam.matrixWorldInverse);
    const fd = lu.uFd.value = Math.max(.3, -N.dot(F) / N.z + s.foc);
    lu.uAp.value = this.blurK(fd) * w.rtH; lu.uBok.value = Math.max(0, BOKEH.findIndex((b) => b[0] === s.bokeh)); lu.uMaxR.value = Math.max(1, Math.min(lu.uAp.value, .05 * w.rtH));
    lu.uShaft.value = 0;
    if (s.shaft > 0 && (this.lightAt || w.lampLevel > .1)) {
      const p = (this.lightAt || w.lampLight.position).clone().applyMatrix4(cam.matrixWorldInverse);
      if (p.z < -.1) { const z = -p.z; p.applyMatrix4(cam.projectionMatrix); lu.uLs.value.set(p.x * .5 + .5, p.y * .5 + .5, z); const off = Math.max(Math.abs(p.x), Math.abs(p.y)); lu.uShaft.value = s.shaft * .55 * (this.lightAt ? Math.min(2, s.key) : w.lampLevel) * clamp(1.5 - off, 0, 1); lu.uShC.value.copy(this.lightAt ? this.lightColour() : w.C("#ffb066")); }
    }
    this.pass(this.lens, this.hdrB);
    pm.uStage.value = 2; pm.tPre.value = this.hdrB.texture; r.setRenderTarget(w.postRT); r.render(w.postScene, w.postCam); pm.uStage.value = 0;
    const fu = this.film.uniforms; fu.uCon.value = s.con; fu.uSat.value = s.sat; fu.uWarm.value = s.warm; fu.uVig.value = Math.max(0, s.vig - .5) * 1.5; fu.uGrain.value = s.grain; fu.uSeed.value.copy(pm.uSeed.value); fu.uFilm.value = FILMS.findIndex((f) => f[0] === s.film) === 9 ? 0 : FILMS.findIndex((f) => f[0] === s.film);
    this.pass(this.film, this.dev);
    this.present(this.dev.texture);
  }
  present(tex) {
    const w = this.w, s = this.s, r = w.renderer, H = r.domElement.height, W = r.domElement.width;
    if (s.film === "ascii") { const ch = Math.max(8, Math.round(H / 62)), u = this.ascii.uniforms; u.tIn.value = tex; u.uCells.value.set(Math.round(W / (ch * .6)), Math.round(H / ch)); this.pass(this.ascii, null); return; }
    const was = w.upMat.uniforms.tIn.value; w.upMat.uniforms.tIn.value = tex; r.setRenderTarget(null); r.render(w.upScene, w.postCam); w.upMat.uniforms.tIn.value = was;
    if (s.dust && s.film !== "wood" && s.film !== "sixteen") { r.autoClear = false; r.render(w.dustScene, w.cam); r.autoClear = true; }
  }
  stillFrame() {
    this.fly();
    if (this.need && !this.run) this.fitPx();
    if (this.metering && this.need) this.meter();
    if (this.run) { this.runStep(); return; }
    if (this.thumbQ?.length) { this.thumb(); this.shot(); this.need = 0; return; }
    if (this.exposed) return;
    if (this.need > 0) { this.need--; this.shot(); }
  }
  /* the light meter: of what isn't black, the brightest fifteenth comes out at `to` or above */
  meter() {
    const r = this.w.renderer, m = this.metering, buf = this.mbuf ||= new Uint8Array(64 * 36 * 4);
    for (let n = 0; n < m.n; n++) {
      this.shot(); this.copy.uniforms.tIn.value = this.w.postRT.texture; this.pass(this.copy, this.tiny); r.readRenderTargetPixels(this.tiny, 0, 0, 64, 36, buf); r.setRenderTarget(null);
      const l = []; for (let i = 0; i < buf.length; i += 4) l.push(Math.max(.299 * buf[i] + .587 * buf[i + 1] + .114 * buf[i + 2], .78 * Math.max(buf[i], buf[i + 1], buf[i + 2])));   // (lamplight is bright though little of it is green)
      l.sort((a, b) => a - b); const i0 = Math.min(l.findIndex((q) => q > 14), l.length - 60), lit = i0 < 0 ? l : l.slice(i0), hi = Math.max(.05, lit[Math.floor(lit.length * .93)] / 255), e = clamp(2.2 * Math.log2(m.to / hi), -1.2, 1.2) * .8;
      this.s.exp = clamp(this.s.exp + e, -1.5, 2.4); if (Math.abs(e) < .08) break;
    }
    this.metering = null; this.home.s.exp = this.s.exp; this.sync();
  }

  // ---------------------------------------------------------------- exposures that take time
  /* many frames on one negative: time running, or the camera moving, while the shutter is open */
  expose(done) {
    const k = this.s.shutter; if (k === "once") { done(); return; }
    this.run = { k, n: 0, N: k === "long" ? 120 : 64, done, s: { ...this.s }, live: this.live };
    const r = this.w.renderer; r.setRenderTarget(this.acc); r.setClearColor(0x000000, 0); r.clear(); r.setClearColor(new THREE.Color(.0016, .0016, .0024), 1); r.setRenderTarget(null);
    this.note("Exposing"); if (k === "long") this.setLive(true);
  }
  runStep() {
    const R = this.run; if (!R) return;
    const u = R.n / (R.N - 1), k = Math.max(0, (u - .35) / .65);   // (the camera holds still for a third of it, so the middle stays sharp)
    if (R.k !== "long") {
      Object.assign(this.s, R.s);
      if (R.k === "zoom") this.s.lens = R.s.lens * (1 + .3 * k); else if (R.k === "twist") this.s.roll = R.s.roll + 14 * k; else if (R.k === "pan") this.s.sx = R.s.sx + .35 * k;
      this.shot();
    }
    this.add.uniforms.tIn.value = this.dev.texture; this.add.uniforms.uK.value = 1 / R.N; const ac = this.w.renderer.autoClear; this.w.renderer.autoClear = false; this.pass(this.add, this.acc); this.w.renderer.autoClear = ac;
    if (++R.n < R.N) return;
    this.run = null; Object.assign(this.s, R.s); if (R.k === "long" && !R.live) this.setLive(false);
    this.exposed = true; this.w.renderer.setRenderTarget(null); const undo = this.apply(); this.present(this.acc.texture); undo(); R.done();
  }
  setLive(on) { this.live = on; if (on) this.clock.go(); else this.clock.hold(); this.sync(); this.redraw(); }
  stepTime() { if (this.live) this.setLive(false); this.clock.step(1 / 15); this.live = true; try { this.w.tick(); } finally { this.live = false; } this.subs = this.refresh(); this.redraw(); }
  /* the same subject, where it is now */
  refresh() { const e = this.sub.e, all = this.subjects(), i = all.findIndex((q) => q.e && q.e === e); if (i >= 0) this.subI = i; else this.subI = Math.min(this.subI, all.length - 1); return all; }

  // ---------------------------------------------------------------- taking it
  caption() {
    const w = this.w, st = w.port?.status || {}, wh = w.where, name = (st[0]?.text || "").trim(), turn = parseInt(st[16]?.text, 10);
    const where = !wh ? "" : /Dungeons of Doom/.test(wh.dname) ? `dungeon level ${wh.depth}` : `${wh.dname.replace(/^The /, "the ")}, level ${wh.depth}`;
    return [name, where, turn ? `turn ${turn}` : ""].filter(Boolean).join(", ");
  }
  /* what just happened, in the game's own words: the messages of the move the photograph stops (taken when it opens).
     A kill is the moment if there was one, with what did it, which NetHack's "You kill the jackal!" doesn't say: a
     missile or a beam named in the same move ("The dagger hits the jackal."), a kick, else what's in your hands (the
     inventory says: gear.js) or your bare hands. A death is the blow and "You die...". Else the last thing said */
  momentNow() {
    const w = this.w, DULL = /^(You see here|You see no objects|There is a|There are|Things that are here|You have a little trouble|Never mind|Unknown command|You read:|Hello|Welcome|Be careful|Restoring|Saving|--More--)/;
    const ms = (w.port?.messages || []).map((m) => String(m.text || "").trim()).filter((t) => t && !DULL.test(t) && !/\?\s*\[/.test(t)); if (!ms.length) return null;
    const die = ms.findIndex((t) => /\bYou die\.\.\./.test(t)); if (die >= 0) return { said: (die > 0 ? ms[die - 1] + " " : "") + ms[die] };
    const k = ms.findLastIndex((t) => /^You (kill|destroy)\b/.test(t)); if (k < 0) return { said: ms[ms.length - 1] };
    /* only the blow that did it: the message just before (a pet's fight earlier in the move isn't how) */
    const prev = k > 0 ? ms[k - 1] : "", shot = prev.match(/^(?:The|Your) ((?:[a-z-]+ ){0,3}?[a-z-]+) (?:hits|strikes|blasts|burns|freezes|shocks|zaps) (?:the |it\b|[A-Z])/);
    let how = "";
    if (shot) how = "with " + (/^[aeiou]/.test(shot[1]) ? "an " : "a ") + shot[1];
    else if (/^You kick\b/.test(prev)) how = "with a kick";
    else if (!prev || /^You (hit|smite|strike|bash|whack|thrust|slash)\b/.test(prev)) { const wep = w.gear?.wep?.n; how = wep ? "with " + (/^[aeiou]/.test(wep) ? "an " : "a ") + wep : "with your bare hands"; }
    return { said: ms[k], how };
  }
  /* the picture at print size: its own pixels, each a whole number of the file's */
  async render() {
    const w = this.w, s = this.s, k = Math.max(1, Math.round(2880 / Math.max(w.rtW, w.rtH)));
    this.ex = [w.rtW * k, w.rtH * k]; let cv;
    const keepAcc = this.exposed;
    try {
      w.renderer.setSize(this.ex[0], this.ex[1], false); w.upMat.uniforms.uScale.value.set(k, k); w.dustMat.uniforms.uScr.value.set(...this.ex);
      if (keepAcc) { const undo = this.apply(); this.present(this.acc.texture); undo(); } else this.shot();
      const mo = s.border === "caption" && s.moment ? this.moment : "";
      cv = document.createElement("canvas"); const b = s.border === "none" ? 0 : Math.round(Math.min(...this.ex) * .045), foot = s.border === "caption" ? Math.round(b * (mo ? 3.1 : 2.1)) : b;
      cv.width = this.ex[0] + 2 * b; cv.height = this.ex[1] + b + foot; const g = cv.getContext("2d");
      g.fillStyle = s.border === "black" ? "#000" : "#efece4"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(w.renderer.domElement, b, b);
      if (s.border === "caption") { g.font = `italic ${Math.round(b * .62)}px "IM Fell English", Georgia, serif`; g.fillStyle = "#4a463f"; g.textAlign = "center"; g.textBaseline = "middle"; if (mo) { g.fillText(mo, cv.width / 2, b + this.ex[1] + foot * .3, this.ex[0]); g.font = `italic ${Math.round(b * .44)}px "IM Fell English", Georgia, serif`; g.fillStyle = "#6e695f"; g.fillText(this.caption(), cv.width / 2, b + this.ex[1] + foot * .58, this.ex[0]); } else g.fillText(this.caption(), cv.width / 2, b + this.ex[1] + foot / 2, this.ex[0]); }
      // the studio's stamp, small in the border's bottom right, as a darkroom stamps its prints (under the line, on a caption print)
      if (s.stamp && s.border !== "none") {
        g.font = `500 ${Math.round(b * .2)}px "IBM Plex Mono", Menlo, monospace`; g.fillStyle = s.border === "black" ? "#5a5650" : "#a29d92"; g.textAlign = "right"; g.textBaseline = "middle";
        if ("letterSpacing" in g) g.letterSpacing = `${Math.round(b * .05)}px`;
        g.fillText(STAMP, cv.width - b, s.border === "caption" ? b + this.ex[1] + foot * (mo ? .88 : .86) : b + this.ex[1] + b / 2);
      }
    } finally { this.ex = null; const acc = this.exposed; w.resize(); if (acc) { this.exposed = false; } this.redraw(); }
    return new Promise((res) => cv.toBlob(res, "image/png"));
  }
  take(how) {
    if (this.run) return;
    const go = async () => {
      const blob = await this.render(); this.flashFrame();
      const st = this.w.port?.status || {}, who = ((st[0]?.text || "hero").split(" the ")[0]).trim().replace(/[^\w-]+/g, "_"), turn = parseInt(st[16]?.text, 10) || 0;
      if (how === "copy") {
        try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); this.note("Copied"); } catch { this.note("The browser didn't allow copying"); }
        return;
      }
      const a = document.createElement("a"); a.download = `super-duper-nethack-${who}-T${turn}-${this.setup}-${Date.now().toString(36)}.png`; a.href = URL.createObjectURL(blob); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      this.note("Saved");
    };
    this.exposed ? go() : this.expose(go);
  }
  flashFrame() { const f = this.el.querySelector(".frame"); f.classList.remove("snap"); void f.offsetWidth; f.classList.add("snap"); }

  // ---------------------------------------------------------------- moving about
  /* for filming (a trailer): o turns the camera round what it looks at, p pushes in toward it (Shift: the other way
     round, or out). Each eases in, holds its speed, and eases out to a stop at a second press; the two run on their
     own, so they go together (a turn while pushing in). The same key the other way eases out first, then turns back */
  glide(kind, dir) {
    const ms = this.moves ||= {}, m = ms[kind];
    if (m && m.want && m.dir === dir) { m.want = 0; m.next = null; return; }   // the same again: ease out
    if (m && m.v > 0 && m.dir !== dir) { m.want = 0; m.next = dir; return; }   // the other way: ease out, then back
    ms[kind] = { dir, v: m ? m.v : 0, want: 1, next: null }; this.flyT = performance.now(); this.redraw();
  }
  glideStep(dt) {
    const EASE = 1.5, s = this.s;
    for (const kind of ["orbit", "push"]) {
      const m = this.moves[kind]; if (!m) continue;
      m.v = clamp(m.v + (m.want ? dt : -dt) / EASE, 0, 1);
      const k = m.v * m.v * (3 - 2 * m.v);   // smoothstep: no jolt at either end
      if (kind === "orbit") s.yaw = wrap(s.yaw + m.dir * .32 * k * dt);   // about 18 degrees a second
      else s.dist = Math.max(.3, s.dist * Math.exp(-m.dir * .16 * k * dt));   // about a sixth of the way a second
      if (!m.want && m.v <= 0) { delete this.moves[kind]; if (m.next) this.glide(kind, m.next); }
    }
    this.sync(); this.redraw();
  }
  fly() {
    const t = performance.now(), dt = Math.min(.05, (t - (this.flyT || t)) / 1000); this.flyT = t;
    if (this.moves && Object.keys(this.moves).length && !this.run) this.glideStep(dt);
    if (!this.keys.size || this.run) return;
    const s = this.s, K = this.keys, v = s.dist * 2 * Math.tan(fovOf(s.lens) / 2) * .6 * dt, r = (a, b) => (K.has(a) ? 1 : 0) - (K.has(b) ? 1 : 0);
    const ax = r("ArrowRight", "ArrowLeft"), az = r("ArrowDown", "ArrowUp"), ay = r("PageUp", "PageDown"), ro = r("x", "z"), le = r("=", "-");
    if (!(ax || az || ay || ro || le)) return;
    this.tgt.x += (Math.cos(s.yaw) * ax + Math.sin(s.yaw) * az) * v; this.tgt.z += (-Math.sin(s.yaw) * ax + Math.cos(s.yaw) * az) * v; this.tgt.y += ay * v * .7;
    if (ro) s.roll = clamp(s.roll + ro * 30 * dt, -45, 45); if (le) this.zoomLens(s.lens * Math.exp(le * dt * 1.2));
    this.sync(); this.redraw();
  }
  /* a longer or shorter lens, stepping back or in so the subject keeps its size */
  zoomLens(mm) { const s = this.s, a = s.dist * Math.tan(fovOf(s.lens) / 2); s.lens = clamp(mm, 14, 600); s.dist = a / Math.tan(fovOf(s.lens) / 2); }
  key(e) {
    if (e.key === "F9") { e.preventDefault(); e.stopImmediatePropagation(); this.toggle(); return; }
    if (!this.on || this.playing) return;   // (played in, the keys are the game's)
    if (e.metaKey || e.ctrlKey || e.altKey) { if (!e.metaKey) e.stopImmediatePropagation(); return; }
    e.stopImmediatePropagation();
    const field = e.target.closest?.("#photo input[type=range], #photo select"), slide = field && /^(Arrow|Page|Home|End)/.test(e.key);
    if (slide) return;   // a slider or a list has its own use for these
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (/^(Arrow|PageUp|PageDown)/.test(k) || "zx-=".includes(k)) { e.preventDefault(); this.keys.add(k); return; }
    if ((k === "o" || k === "p") && !e.repeat) { e.preventDefault(); this.glide(k === "o" ? "orbit" : "push", e.shiftKey ? -1 : 1); return; }
    const act = { Escape: () => (this.hidden ? this.hide(false) : this.close()), Tab: () => this.nextSubject(e.shiftKey ? -1 : 1), ",": () => this.step(-1), ".": () => this.step(1), v: () => this.variant(), " ": () => this.setLive(!this.live), n: () => this.stepTime(), g: () => { this.grid = !this.grid; this.w.resize(); }, h: () => this.hide(!this.hidden), r: () => this.reset(), t: () => this.play(), s: () => this.take("save"), Enter: () => this.take("save"), c: () => this.take("copy") }[k];
    if (act) { e.preventDefault(); if (!e.repeat || k === "n") act(); }
  }
  hide(on) { this.hidden = on; this.el.classList.toggle("bare", on); this.w.resize(); }
  pointer(el) {
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("pointerdown", (e) => { el.setPointerCapture(e.pointerId); document.activeElement?.blur?.(); this.drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, b: e.button || (e.shiftKey ? 2 : e.altKey ? 1 : 0) }; });
    el.addEventListener("pointermove", (e) => {
      const d = this.drag; if (!d || this.run) return; const dx = e.clientX - d.x, dy = e.clientY - d.y, s = this.s; d.x = e.clientX; d.y = e.clientY; if (!dx && !dy) return;
      if (Math.hypot(d.x - d.x0, d.y - d.y0) > 4) d.moved = true; if (!d.moved) return;
      const H = this.w.canvas.clientHeight || 600;
      if (d.b === 2) { // slide across the picture
        const k = s.dist * 2 * Math.tan(fovOf(s.lens) / 2) / H, sp = Math.sin(s.pitch), cp = Math.cos(s.pitch), sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
        this.tgt.x += (-cy * dx - sy * sp * dy) * k; this.tgt.z += (sy * dx - cy * sp * dy) * k; this.tgt.y += cp * dy * k;
      } else if (d.b === 1) { // look about from where you stand
        const px = this.tgt.x + Math.sin(s.yaw) * Math.cos(s.pitch) * s.dist, py = this.tgt.y + Math.sin(s.pitch) * s.dist, pz = this.tgt.z + Math.cos(s.yaw) * Math.cos(s.pitch) * s.dist, f = fovOf(s.lens) / H;
        s.yaw += dx * f; s.pitch = clamp(s.pitch + dy * f, -35 * D, 89.5 * D);
        this.tgt.set(px - Math.sin(s.yaw) * Math.cos(s.pitch) * s.dist, py - Math.sin(s.pitch) * s.dist, pz - Math.cos(s.yaw) * Math.cos(s.pitch) * s.dist);
      } else { s.yaw -= dx * .005; s.pitch += dy * .005; }   // round the subject
      this.redraw();
    });
    el.addEventListener("pointerup", (e) => { const d = this.drag; this.drag = null; if (d && !d.moved) this.focusAt(e.clientX, e.clientY); });
    el.addEventListener("wheel", (e) => { e.preventDefault(); if (this.run) return; if (e.altKey || e.shiftKey) this.zoomLens(this.s.lens * Math.exp(-(e.deltaY || e.deltaX) * .002)); else this.s.dist *= 1 + clamp(e.deltaY, -120, 120) * .0016 * (e.ctrlKey ? 4 : 1); this.sync(); this.redraw(); }, { passive: false });
  }
  /* a click: focus there, on the body nearest the pointer, else on the floor */
  focusAt(cx, cy) {
    const w = this.w, undo = this.apply(), r = w.canvas.getBoundingClientRect(); let best = null, v = new THREE.Vector3();
    for (const q of this.subs) { v.set(q.x, (q.y || 0) + q.h * .5, q.z).project(w.cam); if (v.z > 1) continue; const d = Math.hypot(r.left + (v.x + 1) / 2 * r.width - cx, r.top + (1 - v.y) / 2 * r.height - cy); if (d < 46 && (!best || d < best.d)) best = { d, q }; }
    const cell = best ? null : w.cellAt(cx, cy), hit = cell && w.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()); undo();
    if (best) { this.fp.set(best.q.x, (best.q.y || 0) + best.q.h * .55, best.q.z); this.note("Focus: " + best.q.name); } else if (hit) { this.fp.copy(hit); this.note("Focus"); } else return;
    this.s.foc = 0; this.sync(); this.redraw();
  }

  // ---------------------------------------------------------------- the contact sheet
  startThumbs() { const av = this.available(); this.drawStrip(av); this.thumbQ = av.map((q) => q.id); }
  redoThumb(id) { (this.thumbQ ||= []).push(id); }
  thumb() {
    const id = this.thumbQ.shift(), cv = this.el.querySelector(`.strip [data-setup="${id}"] canvas`); if (!cv) return;
    const keep = { s: this.s, tgt: this.tgt.clone(), fp: this.fp.clone(), home: this.home, setup: this.setup, m: this.metering, v: this.variants[id], own: this.own };
    try {
      this.thumbing = true;
      if (this.use(id, this.variants[id] || 0, true)) { if (this.metering) { this.metering.n = 2; const sy = this.sync; this.sync = () => {}; this.meter(); this.sync = sy; } this.shot(); cv.getContext("2d").drawImage(this.w.renderer.domElement, 0, 0, cv.width, cv.height); }
    } catch (e) { console.warn("[photo] thumb", id, e); } finally {
      this.thumbing = false; delete this.sync; this.s = keep.s; this.tgt.copy(keep.tgt); this.fp.copy(keep.fp); this.home = keep.home; this.setup = keep.setup; this.metering = keep.m; this.own = keep.own;
    }
  }
  drawStrip(av) {
    const st = this.el.querySelector(".strip"), asp = this.aspect(), th = 54, tw = Math.round(clamp(th * asp, 34, 132));
    st.innerHTML = av.map((q) => `<button data-setup="${q.id}"><canvas width="${tw * 2}" height="${th * 2}" style="width:${tw}px;height:${th}px"></canvas><span>${esc(q.name)}</span></button>`).join("");
    this.mark();
  }
  mark() { for (const b of this.el.querySelectorAll(".strip button")) { const on = b.dataset.setup === this.setup; if (on && !b.classList.contains("on")) b.scrollIntoView({ block: "nearest", inline: "nearest" }); b.classList.toggle("on", on); } const S = SETUPS.find((q) => q.id === this.setup), h = this.el.querySelector(".ttl"); if (S && h) h.innerHTML = `${esc(S.name)}${S.n > 1 ? ` <small>${(this.variants[S.id] || 0) + 1}/${S.n}</small>` : ""}`; const sb = this.el.querySelector(".subj"); if (sb) sb.textContent = this.sub.name; }

  // ---------------------------------------------------------------- the panel
  buildUI() {
    const el = this.el = document.createElement("div"); el.id = "photo"; el.hidden = true;
    let h = `<div class="stage"></div><div class="frame"><div class="line"></div><div class="stamp"></div></div><div class="note" aria-live="polite"></div><aside class="panel" aria-label="Photo mode"><div class="hd"><span class="ttl"></span><button data-do="variant"><kbd>v</kbd>another</button></div><div class="hd sub"><span class="subj"></span><button data-do="subject"><kbd>Tab</kbd>next</button></div>`;
    CTL.forEach(([name, rows], i) => {
      h += `<details${i === 0 || i === 2 ? " open" : ""}><summary>${name}</summary><div class="ctl">`;
      for (const [k, label, a, b, st] of rows) {
        if (Array.isArray(a)) h += `<label for="ph_${k}">${label}</label><select id="ph_${k}" data-k="${k}">${a.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select><output></output>`;
        else if (a === undefined) h += `<label class="chk" for="ph_${k}"><input id="ph_${k}" data-k="${k}" type="checkbox"> ${label}</label>`;
        else h += `<label for="ph_${k}">${label}</label><input id="ph_${k}" data-k="${k}" type="range" min="${a}" max="${b}" step="${st}"><output></output>`;
      }
      h += `</div></details>`;
    });
    h += `<div class="acts"><button data-do="play"><kbd>t</kbd>play like this</button><span></span><button data-do="save"><kbd>s</kbd>save</button><button data-do="copy"><kbd>c</kbd>copy</button><button data-do="live"><kbd>Space</kbd><span class="lv">let it move</span></button><button data-do="tick"><kbd>n</kbd>a moment on</button><button data-do="reset"><kbd>r</kbd>undo changes</button><button data-do="hide"><kbd>h</kbd>hide</button><button data-do="close"><kbd>Esc</kbd>back</button></div>`
      + `<p class="help">drag: round &middot; Shift+drag: across &middot; Alt+drag: look about &middot; wheel: nearer &middot; Shift+wheel: lens &middot; arrows, PgUp PgDn: move &middot; click: focus &middot; <kbd>,</kbd> <kbd>.</kbd> setups &middot; <kbd>g</kbd> thirds &middot; <kbd>o</kbd> turn round it, <kbd>p</kbd> push in (Shift: the other way; again: ease to a stop)</p></aside><div class="strip"></div>`;
    el.innerHTML = h; document.body.appendChild(el);
    this.pointer(el.querySelector(".stage"));
    const ctl = new Map(CTL.flatMap(([, r]) => r.map((x) => [x[0], x])));
    el.addEventListener("input", (e) => {
      const k = e.target.dataset?.k; if (!k) return; const s = this.s, c = ctl.get(k);
      if (e.target.type === "checkbox") s[k] = e.target.checked; else if (Array.isArray(c[2])) s[k] = e.target.value;
      else if (k === "lens") this.zoomLens(Math.exp(+e.target.value)); else if (k === "turn") s.turn = s.yaw + e.target.value * D; else if (k === "az") s.az = wrap(e.target.value * D + s.yaw) / D; else s[k] = +e.target.value;
      if (["aspect", "border", "stamp", "shutter", "around", "reach", "stone", "chunk", "asis", "bokeh", "moment"].includes(k)) { this.keep[k] = s[k]; e.target.blur(); }
      if (k === "asis") for (const q of LIGHTK) s[q] = s.asis ? BASE[q] : this.own[q];   // on: the game's light; off: the setup's again
      if (k === "flash" && s.flash && !s.key) s.key = 2.4;   // a flash that fires
      if (k === "moment") this.layout();
      if (k === "film") e.target.blur();
      if (k === "px") { s.chunk = this.keep.chunk = false; this.keep.px = s.px; }   // your own size, from here on
      if (k === "chunk" && s.chunk) { delete this.keep.px; s.px = this.px0; }   // back to the setup's
      if (["px", "ss", "chunk"].includes(k)) this.fitPx(true);
      if (["aspect", "border", "stamp"].includes(k)) this.w.resize();
      if (k === "aspect") this.startThumbs();
      this.sync(); this.redraw();
    });
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-do]"), t = e.target.closest("[data-setup]");
      if (t) { t.blur(); t.dataset.setup === this.setup ? this.variant() : this.use(t.dataset.setup); return; }
      if (!b) return; b.blur();
      ({ play: () => this.play(), variant: () => this.variant(), subject: () => this.nextSubject(1), save: () => this.take("save"), copy: () => this.take("copy"), live: () => this.setLive(!this.live), tick: () => this.stepTime(), reset: () => this.reset(), hide: () => this.hide(true), close: () => this.close() })[b.dataset.do]?.();
    });
    addEventListener("resize", () => { if (this.on && !this.playing) this.startThumbs(); });
  }
  /* the panel shows what the state is */
  sync() {
    if (!this.el) return; const s = this.s;
    for (const [, rows] of CTL) for (const [k, , a, , , fmt] of rows) {
      const i = this.el.querySelector("#ph_" + k); if (!i) continue;
      if (a === undefined) { i.checked = !!s[k]; continue; }
      if (Array.isArray(a)) { i.value = s[k]; continue; }
      const v = k === "turn" ? (s.turn === null ? wrap((this.sub.e?.group.rotation.y || 0) - s.yaw) : wrap(s.turn - s.yaw)) / D : k === "px" ? this.px || s.px : k === "az" ? wrap(s.az * D - s.yaw) / D : s[k];
      if (document.activeElement !== i) i.value = k === "lens" ? Math.log(v) : v; const o = i.nextElementSibling; if (o) o.textContent = fmt(v);
    }
    for (const k of LIGHTK) { const off = !!s.asis || (s.flash && ["az", "el", "lr"].includes(k)), i = this.el.querySelector("#ph_" + k); if (i) { i.disabled = off; i.previousElementSibling?.classList.toggle("off", off); i.closest("label.chk")?.classList.toggle("off", off); } }
    const lv = this.el.querySelector(".lv"); if (lv) lv.textContent = this.live ? "stop it" : "let it move";
  }
  note(t) { const n = this.el.querySelector(".note"); n.textContent = t; n.classList.add("on"); clearTimeout(this.noteTO); this.noteTO = setTimeout(() => n.classList.remove("on"), 1500); }
}
