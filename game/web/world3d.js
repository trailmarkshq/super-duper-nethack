// The lamplight renderer, driven by the real NetHack map.
//
// Ported from prototype/lamplight.html (which stays untouched as the
// reference).  What changed on the way:
//  - the level is no longer hand-built: terrain comes from the engine's
//    lastseentyp (what the hero has seen), vision from viz_array, light from
//    levl.lit, all through the read-only sdnethack_view() snapshot (patch 0005);
//  - everything on top of the terrain (monsters, objects, traps, door state,
//    stair direction, remembered things) comes from the glyphs the window
//    port receives, so the 3D view never knows more than the tty map does;
//  - geometry is built in chunks and rebuilt as the hero discovers squares;
//  - the game rules, monsters, items and messages of the prototype are gone:
//    NetHack owns all of that now.
// Monster identity and combat events have no hook yet (phase 3), so monsters
// are matched between turns by glyph and distance, and there is no hit juice.

import { COLNO as W, ROWNO as H } from "./winport.js";
import { CMAP_NAMES, OBJ_CLASS_NAMES, MON_CLASS_NAMES, MONS } from "./symnames.js";
import { mkFigure, planOf, idleBody } from "./bodies.js";
import { restBeast } from "./beasts.js";
import { growthFor, mossTint, buildFloraChunk } from "./flora.js";
import { depthLook, washFor, wallFullFor } from "./depth.js";
import { basementFor, buildBasementChunk, wellsFor } from "./basement.js";
import { buildFountain, FOUNT_STAND, FOUNT_WET, springNotch } from "./fountains.js";
import { buildDoor } from "./doors.js";
import { buildStairs } from "./stairs.js";
import { buildGrimeChunk } from "./grime.js";
import { initTunnels, buildTunnelChunk, updateTunnels } from "./tunnels.js";
import { initHell, hellFor, hellAir, updateHell, buildValleyChunk } from "./hell.js";
import { initLava, updateLavaMask, buildLavaWallChunk, isLavaWall, lavaWallTop } from "./lava.js";
import { mergeStatic, heldParts, movedParts, skinFigure } from "./merge.js";
import { bladeGlints } from "./glint.js";
import { Stains, bloodOf, launches, NO_BLOOD, gooPal, WALL_T, WALL_CELL, wallFace } from "./blood.js";
import { beamMark, patchMark, blastMark, wallMark } from "./marks.js";
const NOMERGE = typeof location !== "undefined" && /[?&]nomerge\b/.test(location.search);   // A/B: every part its own mesh, as before
import { initBounce, updateBounce, bounceU, bakeGlowU, warmBounce, resetBounce, touchBounce } from "./bounce.js";
import { potionMaterial, glassMaterial, liquidMaterial, waterMaterial, rippleWater, waterT, CAUSTIC_GLSL } from "./finish.js";
import { initFixtureLights, buildFixtureChunk, updateFixtures, setFixtureMode, setFixtureReach } from "./fixtures.js";
import { parseGear, gearKey, heroIdle, twoHands } from "./gear.js";
import { buildWeapon, buildTool, settleThing, layCorpse, corpsePlan, WEAPON_LOOKS, TOOL_LOOKS } from "./objects.js";
import { isSwallowSym, whirls, insideUniforms, buildFlesh, INSIDE_GLSL } from "./swallow.js";
import { TRAP_KIND, TRAP_CUT, SUNK, PIT, PLATE, PIT_GLSL, buildTrap } from "./traps.js";
import { roleOf, heroStreaks, setAlignment } from "./roles.js";
import { readCond, isDown, noStep } from "./states.js";
import { startAct, heroAct, endAct, tasted, kickFx, updateDebris, lampWithHand, overlap, splash } from "./acts.js";
import { Tape } from "./tape.js";
import { Photo } from "./photo.js";
import { Surface, surfaceMap } from "./surface.js";
import { buildRuinChunk, VAULT_SY } from "./ruin.js";
const SURF_LEDGER = -2;   // the surface's own ledger (the way in): NetHack's first level is a new one after it
import { N8, buildTree, tickTree, shakeTree, catchFruit, crownAt, fellTree, tickFelled } from "./trees.js";
/* the killcam: the last two moves replayed after you die (deathScene). On hold (2026-11-20): the user isn't
   sure they love it. Set true to bring it back; the code is all still here. */
const KILLCAM = false;
/* the closest you can scroll in: as close as a fight brings you (FIGHT_ZOOM in frame). Nearer, the simple bodies
   are seen too well (their facets, joins and flat tops show), and bigger pixels don't hide that */
const ZOOM_MIN = .8;
/* camera float (camFloat): how far it drifts, in the picture's own pixels, across and up; and how much more when it's tense */
const FLOAT_PX = [2.2, 1.4], FLOAT_TENSE = 1.3;   // (2026-12-10: up from [1.4, .9], to see it stronger)
const METER_TO = .72, METER_MIN = -.9;   // metered light (meterTick): where the bright end of the picture should sit, and how far down it may go
const LEAN_FLOOR = .86;   // the tension lean never takes the camera nearer than this of the default view (a fight's is .8)
/* the scroll wheel goes a little nearer than that (2026-11-26, user: "just a bit further"); ZOOM_MIN still sets
   the floors the camera's own lean-ins are measured from */
const ZOOM_IN = .7;
/* the default view fits a number of squares to the window (frame's base), so a big monitor showed the same few
   squares, much bigger: the simple bodies are made to be seen from further off, and what's fine on a laptop was
   too close on a 1440p monitor (the user, 2026-12-21). Above VIEW_REF_H points tall, every distance the camera
   keeps (the default view, a fight's close-in, the lean, the nearest you can scroll) grows with the window's
   height, so a square stays about the size it is on a laptop. Not when recording (rec.html's framing) */
const VIEW_REF_H = 960;
const TOP_THING = .66, TOP_MON = .76, TOP_FIG = .8;   // the overview's letters: things' as big as the remembered ones, creatures' a little bigger since a figure stands on them, and the figures sized to match
/* how long a monster takes from square to square, by its species' speed (MONS[6]; 12 is a man's): NetHack has no
   clock but the turn, so this isn't real time, only the character of it. A dog (18) takes two quick steps while you
   take one; a slug's one step every fourth turn takes the longest that still reads as a step. */
const stepDur = (spd) => Math.min(.7, Math.max(.11, .24 * Math.pow(12 / Math.max(1, spd), .75)));
const PIECE_Y = 2.8;   // how high the overview's pieces are lifted (toward the eye, so they don't shift on screen): over walls and trees, with their letters between
import { thinPatch } from "./skin.js";
import { engravingTexture } from "./engravings.js";
import { heroMotion, monMotion, forBody, impactOf, durOf, poseAt, poseHero, unposeHero, accentBody, whipAt, flinchAt, timing } from "./motions.js";

import * as THREE from "./three.js";
// the Look settings players see (index.html); the rest is tuning, shown on localhost only, and players get its defaults
const LOOK_PLAYER = new Set(["v", "memo", "px", "grain", "mark", "fig", "film", "blood", "acts", "ss", "tilt", "lens", "run", "cineC", "nudge", "breathe", "float", "jolt", "edge"]);
// (the light loop's skip of lights that add nothing, and r128's light falloff: three.js)
const N = W * H;
const idx = (x, y) => y * W + x;
const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
/* NetHack draws a female monster with her own glyph: male and female runs for the plain, tame, detected and
   ridden monsters (display.h glyph_offsets), each NUMMONS long, with one "remembered unseen" glyph between */
const isUnder = (o, p) => { for (let q = o; q; q = q.parent) if (q === p) return true; return false; };
const femGlyph = (g) => { const N = MONS.length; return (g >= N && g < 2 * N) || (g >= 3 * N && g < 4 * N) || (g >= 5 * N + 1 && g < 6 * N + 1) || (g >= 8 * N + 1 && g < 9 * N + 1); };
const ORTHO = [[0, -1], [-1, 0], [1, 0], [0, 1]];
const D8 = [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];   // the four sides, then the corners
/* how far (px, pz) is from the segment a-b */
function segDist(px, pz, ax, az, bx, bz) {
  const ux = bx - ax, uz = bz - az, l2 = ux * ux + uz * uz, t = l2 ? Math.min(1, Math.max(0, ((px - ax) * ux + (pz - az) * uz) / l2)) : 0;
  return Math.hypot(px - ax - ux * t, pz - az - uz * t);
}
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const BOOT = performance.now();
/* the world's clock. A hit-stop freezes it for a few hundredths of a second, so a blow lands with weight. */
/* It can also run slow (the killcam's last blow): virtual time = _aV + (real - _aR) * _rate. */
let _sAcc = 0, _sEnd = -1, _sFrz = 0, _aR = 0, _aV = 0, _rate = 1;
const DIRKEY = { "-1,-1": "7", "0,-1": "8", "1,-1": "9", "-1,0": "4", "1,0": "6", "-1,1": "1", "0,1": "2", "1,1": "3" };   // number_pad
const realT = () => (performance.now() - BOOT) / 1000, vt = (r) => _aV + (r - _aR) * _rate;
let _hold = null;   // photo mode: the clock stopped at this moment
const now = () => { if (_hold !== null) return _hold; const r = realT(); return r < _sEnd ? _sFrz : vt(r) - _sAcc; };
function hitStop(d) { if (reduceMotion) return; const r = realT(); if (r < _sEnd) return; _sFrz = vt(r) - _sAcc; _sEnd = r + d; _sAcc += d * _rate; }
/* photo mode stops the clock, lets it on a little (step), and lets it go again from the moment it stood at */
const clock = {
  now,
  hold() { if (_hold === null) _hold = now(); },
  step(d) { if (_hold !== null) _hold += d; },
  go() { if (_hold === null) return; const r = realT(); _aV = _hold + _sAcc; _aR = r; _sEnd = -1; _hold = null; },
};
function setRate(k) { const r = realT(); _aV = vt(r); _aR = r; _rate = k; }
// blows: the struck thing is shoved back at the moment of contact, a miss is a visible dodge
const IMPACT = .09;
/* turns and keys (2026-12-11): an exchange is played in about EXCH_S seconds at most (drainEvents, tempo), and the next
   command waits till the last of it is SETTLE_LEAD from played (settle), never more than SETTLE_MAX */
const EXCH_S = .95, EAGER = .65, SETTLE_LEAD = .18, SETTLE_MAX = 1200;
const STOP_MOTION = false;   // hostiles in held poses and few frames (see updateEnt)
// sdnethack_events() types (include/extern.h, patch 0006)
const EV = { HIT: 1, MISS: 2, DIE: 3, SHOT: 4, SHOT_MISS: 5, FLY_START: 6, FLY_STEP: 7, FLY_CHANGE: 8, FLY_END: 9, CAST: 10, MAGIC: 11, WAND: 12, BREAK: 13, TELE: 14, SHIELD: 15, KICK: 16, GRAPPLE: 17 };
const GRAP = { NOTHING: 0, SNAG: 1, PULL: 2, HIT: 3, YANK: 4, SLICE: 5, SELF: 6 };   // how a grappling hook's cast went (0045)
/* kept levels (depth.js care): the walls stand back from the rooms they face by this much, the room's floor running
   on to their foot, so they read as walls and not as blocks of masonry a whole square thick (2026-12-03: the thick
   white walls read as a prison) */
const WALL_INSET = .22, ZERO2 = [0, 0];
const TELE_OUT = .16, TELE_GAP = .34, TELE_IN = .4;   // a teleport: drawn in to nothing, gone a beat, back out of the air (teleport())
const WAND = { ZAP: 0, TOOK: 1 }, FLY_BACK = -13;
const CAST = { FIZZLE: 0, CURSE: 1, ASTRAY: 2, SELF: 3, AT: 4 };
/* how long a monster's blow takes, by its size (MZ_TINY .. MZ_GIGANTIC): a newt snaps, a troll heaves */
const SIZE_K = [.85, .92, 1, 1.22, 1.42, 1.5, 1.55, 1.6];
// tmp_at() styles (include/display.h): BEAM and ALL keep every square, the rest show one at a time
const DISP_BEAM = -1, DISP_ALL = -2, DISP_TETHER = -3;
/* what is in flight, from its symbol: a thrown or fired object, a ray, a dig or camera flash, a blast */
function flyKind(sym) {
  if (sym === SYM_BOULDER) return "roll";   // a boulder set rolling (a rolling boulder trap): it rolls along the ground
  if (isObjSym(sym) || sym === 80 || sym === 81) return "missile";
  if (sym >= 74 && sym <= 77) return "ray";
  if (sym === 78 || sym === 79) return "spark";
  if (sym >= 96 && sym <= 104) return "blast";
  return null;   // e.g. getpos() marking valid squares: leave NetHack's glyphs alone
}
const $ = (s) => document.querySelector(s);

// ------------------------------------------------------------ engine facts
// glyph_info flags (include/display.h)
const MG = { HERO: 0x1, CORPSE: 0x2, INVIS: 0x4, DETECT: 0x8, PET: 0x10, STATUE: 0x40, NOTHING: 0x400, UNEXPL: 0x800 };
// symbol index ranges (include/hack.h SYM_OFF_*): cmap 0..104, object classes, monster classes, warnings
const SYM_O = 105, SYM_M = 123, SYM_W = 184, SYM_X = 190;
const WARN_Y = .42, INTO_DUR = .55;   // a warning's height over the floor; how long one sense takes to gather into the next (handOver)
const SYM_BOULDER = SYM_X + 2;   // 5.0 gives boulders their own "other" symbol, not the rock class
const isObjSym = (s) => (s >= SYM_O && s < SYM_M) || s === SYM_BOULDER;
const VIS = { COULD: 1, IN_SIGHT: 2, TEMP_LIT: 4 };
// level typ (include/rm.h) -> what we build
/* the masonry's texture runs WALL_U units along a wall before it repeats (brickTex) */
const WALL_U = 8;
/* the floor's own pixels a square (paintFloor). 48 since 2026-12-15 (was 32): a square is ~40-70 of the picture's
   pixels across at play zooms, so at 32 the floor was stretched soft. Painting is per pixel, so ~2x the work */
const FLOOR_PX = 48;
/* a floor wanted at once (a level's first build, a chunk's first floor) is painted first at FLOOR_PX_FAST, as fast as
   the floor always was, and again at FLOOR_PX a slice a frame after (buildFloorChunk), swapped in when done */
const FLOOR_PX_FAST = 32;
/* a chunk's first floor while walking (a part of the map nothing was known of comes into view) is painted coarser
   still, and the full floor follows a slice a frame: at FLOOR_PX_FAST that first floor was about 70ms in one frame,
   a hitch on the step that showed it (2026-12-21, profiled: "the occasional little freeze on actions") */
const FLOOR_PX_STEP = 16;
const K = { STONE: 0, WALL: 1, ROOM: 2, CORR: 3, DOOR: 4, POOL: 5, LAVA: 6, FEAT: 7, TREE: 8, BARS: 9, ICE: 10, FOUNT: 11 };
const TYP_K = new Uint8Array(128);
for (let t = 1; t <= 12; t++) TYP_K[t] = K.WALL;
Object.assign(TYP_K, {
  13: K.TREE, 14: K.WALL /* SDOOR looks like wall */, 15: K.STONE /* SCORR looks like rock */,
  16: K.POOL, 17: K.POOL, 18: K.POOL, 19: K.POOL, 20: K.LAVA, 21: K.LAVA, 22: K.BARS, 23: K.DOOR,
  24: K.CORR, 25: K.ROOM, 26: K.FEAT, 27: K.FEAT, 28: K.FOUNT, 29: K.FEAT, 30: K.FEAT, 31: K.FEAT,
  32: K.FEAT, 33: K.ICE, 34: K.ROOM, 35: K.ROOM, 36: K.ROOM,
});
// an altar's table: where its middle is (z), its top, its slab (w, d); and the step before it: how high, and where you stand
const ALTAR = { z: -.26, top: .5, w: .88, d: .38, sy: .07, sz: .23 };
/* the stone an altar is cut from, by its glyph (patch 0026): not known, unaligned, chaotic, neutral, lawful, high.
   NetHack matches the aligned ones with the unicorns (black, grey, white); unaligned is red and a high altar magenta,
   here as a cast in the stone. [step, table, hollow, roughness] */
const ALTAR_STONE = [["#443f38", "#524c44", "#2b2722", .95], ["#37241f", "#4c2c25", "#1f1210", .95], ["#232226", "#26252a", "#0e0d10", .55], ["#443f38", "#524c44", "#2b2722", .95], ["#5f5b54", "#827d74", "#4a463f", .85], ["#342a3a", "#43324b", "#1c1421", .8]];
// a throne: its seat (how high, and where on it you sit), and the dais before it (how high, and where you stand)
const THRONE = { seat: .36, z: -.04, back: -.36, sy: .06, sz: .3 };
const TYP = { VWALL: 1, TLWALL: 10, TRWALL: 11, STAIRS: 26, LADDER: 27, THRONE: 29, SINK: 30, GRAVE: 31, ALTAR: 32 };
const isUpSym = (s) => s === 25 || s === 27 || s === 29 || s === 31;
const isDownSym = (s) => s === 26 || s === 28 || s === 30 || s === 32;
// cmap symbols that keep a glyph on the floor even while seen: traps, engravings, webs, clouds, zaps
const SEEN_GLYPH_CMAP = new Set([21, 24, 47, 86, 87]);
for (let s = 49; s <= 104; s++) SEEN_GLYPH_CMAP.add(s);

/* NetHack's own colours, the only saturated colours on screen (index = CLR_*) */
const PAL = { gray: "#a8a69d", dgray: "#5a5852", red: "#d44a3d", green: "#4ea84a", brown: "#b47a2e", blue: "#4a6be0", magenta: "#b24cba", cyan: "#3fb3b6", orange: "#e8862e", yellow: "#efd54e", white: "#f1efe6" };
const NHC = [PAL.dgray, PAL.red, PAL.green, PAL.brown, PAL.blue, PAL.magenta, PAL.cyan, PAL.gray,
  PAL.gray, PAL.orange, "#82dd6f", PAL.yellow, "#7b95ff", "#e07ce8", "#7fe0e2", PAL.white];
const TRAP_COL = { 63: 5, 64: 5, 65: 13, 68: 12, 69: 12, 70: 10 };   // the colours of the traps whose plate holds a little of their marker's light (defsym.h)
const nhc = (c) => NHC[c >= 0 && c < 16 ? c : 7];

// ------------------------------------------------------------ noise
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
let R = mulberry32(1987);
function h3(x, y, z) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
const sm = (t) => t * t * (3 - 2 * t);
/* the way along a stair or ladder: p = 0 is where a figure stands on it, larger p is further into
   it (down into the well, up the flight), tread by tread, then straight on out of sight.
   Offsets are from the square's middle; the treads run east (see syncProps). */
const STAIR = {
  "stairs:down": { n: 4, v: 2, at: (s) => [-.40 + .135 * s, -.04 - .15 * s], vy: -.3 },   // seven treads, s = 2 is the one stood on
  "stairs:up": { n: 2, v: 2, at: (s) => [-.36 + .18 * s, .16 * (s + 1)], vy: .32 },        // five treads
  "ladder:down": { n: 0, v: 4, at: () => [0, 0], vy: -.34 },
  "ladder:up": { n: 0, v: 4, at: () => [0, 0], vy: .34 },
};
const TREAD_T = .17, CLIMB_T = .18;
const stairDur = (key) => STAIR[key].n * TREAD_T + STAIR[key].v * CLIMB_T;
/* where a figure is τ seconds along the way in: [dx, dy, hop] */
function stairPose(key, tau) {
  const S = STAIR[key], s0 = key.startsWith("stairs") ? 2 : 0;
  if (tau <= 0) return [...S.at(s0), 0];
  if (tau < S.n * TREAD_T) {
    const u = tau / TREAD_T, f = u - Math.floor(u), p = Math.floor(u) + sm(f);
    return [...S.at(s0 + p), Math.sin(Math.PI * f) * .05];
  }
  const [x, y] = S.at(s0 + S.n), v = (tau - S.n * TREAD_T) / CLIMB_T;
  return [x, y + S.vy * v, 0];
}
function vn3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = sm(x - xi), v = sm(y - yi), w = sm(z - zi);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(h3(xi, yi, zi), h3(xi + 1, yi, zi), u), L(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u), v),
    L(L(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u), L(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u), v), w);
}
function vn2(x, y) { const xi = Math.floor(x), yi = Math.floor(y), u = sm(x - xi), v = sm(y - yi); const a = h3(xi, yi, 7), b = h3(xi + 1, yi, 7), c = h3(xi, yi + 1, 7), d = h3(xi + 1, yi + 1, 7); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function fbm2(x, y, o) { let s = 0, a = .5, f = 1, n = 0; for (let i = 0; i < o; i++) { s += a * vn2(x * f, y * f); n += a; a *= .5; f *= 2.03; } return s / n; }
function vn2p(x, y, p) { const xi = Math.floor(x), yi = Math.floor(y), u = sm(x - xi), v = sm(y - yi), m = (q) => ((q % p) + p) % p; const a = h3(m(xi), m(yi), 7), b = h3(m(xi + 1), m(yi), 7), c = h3(m(xi), m(yi + 1), 7), d = h3(m(xi + 1), m(yi + 1), 7); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function fbmP(x, y, o, p) { let s = 0, a = .5, f = 1, n = 0; for (let i = 0; i < o; i++) { s += a * vn2p(x * f, y * f, p * f); n += a; a *= .5; f *= 2; } return s / n; }
function vn2q(x, y, px, py) { const xi = Math.floor(x), yi = Math.floor(y), u = sm(x - xi), v = sm(y - yi), mx = (q) => ((q % px) + px) % px, my = (q) => ((q % py) + py) % py; const a = h3(mx(xi), my(yi), 7), b = h3(mx(xi + 1), my(yi), 7), c = h3(mx(xi), my(yi + 1), 7), d = h3(mx(xi + 1), my(yi + 1), 7); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function fbmQ(x, y, o, px, py) { let s = 0, a = .5, f = 1, n = 0; for (let i = 0; i < o; i++) { s += a * vn2q(x * f, y * f, px * f, py * f); n += a; a *= .5; f *= 2; } return s / n; }
/* height field -> tangent-space normal map; `m` pixels of margin are read but not written */
function heightToNormal(hgt, w, h, strength, wrap, m = 0) {
  const ow = w - 2 * m, oh = h - 2 * m;
  const cv = document.createElement("canvas"); cv.width = ow; cv.height = oh; const ctx = cv.getContext("2d"), im = ctx.createImageData(ow, oh), d = im.data;
  if (!wrap && m >= 1) {   // (a margin all round: every neighbour is there, so no bounds to check; the floor's, per pixel)
    for (let y = 0; y < oh; y++) for (let x = 0, c = (y + m) * w + m, i = y * ow * 4; x < ow; x++, c++, i += 4) {
      const nx = (hgt[c - 1] - hgt[c + 1]) * strength, ny = (hgt[c + w] - hgt[c - w]) * strength, l = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      d[i] = (nx * l * .5 + .5) * 255; d[i + 1] = (ny * l * .5 + .5) * 255; d[i + 2] = (l * .5 + .5) * 255; d[i + 3] = 255;
    }
    ctx.putImageData(im, 0, 0); return new THREE.CanvasTexture(cv);
  }
  const Hs = (x, y) => { if (wrap) { x = (x + w) % w; y = (y + h) % h; } else { x = x < 0 ? 0 : x >= w ? w - 1 : x; y = y < 0 ? 0 : y >= h ? h - 1 : y; } return hgt[y * w + x]; };
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const sx = x + m, sy = y + m;
    const nx = (Hs(sx - 1, sy) - Hs(sx + 1, sy)) * strength, ny = (Hs(sx, sy + 1) - Hs(sx, sy - 1)) * strength, l = Math.hypot(nx, ny, 1), i = (y * ow + x) * 4;
    d[i] = (nx / l * .5 + .5) * 255; d[i + 1] = (ny / l * .5 + .5) * 255; d[i + 2] = (1 / l * .5 + .5) * 255; d[i + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(cv); if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
/* what shiny things reflect. Without an environment, metal and water mirror nothing, and nothing is black: a sword
   or a pool went pitch dark wherever its angle missed the lamp's own highlight. This is a made-up dungeon around
   everything, prefiltered once by PMREM: near-black floor, the rough stone walls warm where a lamp would catch them,
   a dark vault overhead, and a few soft lamp-coloured patches (and one cold one) so smooth metal finds a glint at
   most angles. It's the same everywhere and doesn't follow the lamp, so it is kept dim. */
function dungeonEnv(renderer) {
  const lin = (h) => new THREE.Color(h).convertSRGBToLinear();
  const floor = lin("#0b0907"), wall = lin("#3a2c20"), vault = lin("#0d0e12"), warm = lin("#ffb066"), cold = lin("#8e99b0");
  const spots = [[.55, .35, .45, warm, 1.6], [-.75, .25, -.2, warm, .9], [.1, .55, -.85, warm, .7], [-.3, .7, .65, cold, .45]]
    .map(([x, y, z, c, k]) => ({ v: new THREE.Vector3(x, y, z).normalize(), c, k }));
  const geo = new THREE.SphereGeometry(10, 96, 48), pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const d = new THREE.Vector3(), c = new THREE.Color(), rnd = mulberry32(4207);
  const bumps = Array.from({ length: 40 }, () => new THREE.Vector3(rnd() - .5, (rnd() - .5) * .5, rnd() - .5).normalize());
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    const band = Math.exp(-(((d.y - .08) / .32) ** 2));   // the walls, round the horizon
    let stone = 0; for (const b of bumps) stone += Math.max(0, d.dot(b) - .9) * 4;   // uneven, blocky stone
    c.copy(d.y < 0 ? floor : vault).lerp(wall, Math.min(1, band * (.7 + .5 * Math.min(1, stone))));
    for (const s of spots) { const a = Math.max(0, d.dot(s.v)) ** 40 * s.k; c.r += s.c.r * a; c.g += s.c.g * a; c.b += s.c.b * a; }
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const scene = new THREE.Scene(), mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  scene.add(new THREE.Mesh(geo, mat));
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(scene, .02);
  pm.dispose(); geo.dispose(); mat.dispose();
  return rt.texture;
}

// geometry randomness is seeded per square, so rebuilding a chunk never moves a pebble
let levelSeed = 1;
const cellRng = (x, y, salt) => mulberry32((Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663) ^ Math.imul(salt + 1, 83492791) ^ levelSeed) | 0);

// ================================================================ World3D
export class World3D {
  constructor(canvas) {
    this.canvas = canvas; this.WALL_U = WALL_U; this.W = W; this.vn2 = vn2;
    this.ok = !!THREE;
    if (!this.ok) return;
    try { this.init(); } catch (e) { console.error(e); this.ok = false; }
  }

  attach(port) { this.port = this.livePort = port; }
  setModule(M) {
    // the picture reads the engine through the tape, which keeps the last stretch of play for the killcam
    // the killcam's recording (tape.js); off while the killcam is on hold
    if (KILLCAM) { this.tape = new Tape(N); this.M = this.tape.wrap(M); } else this.M = M;
    if (typeof M._sdnethack_view === "function") this.snapPtr = M._malloc(N * 4);
    if (typeof M._sdnethack_under === "function") this.underPtr = M._malloc(7 * 4 * 128);
    else console.warn("sdnethack_view() missing: rebuild with game/scripts/build.sh");
    if (typeof M._sdnethack_events === "function") { this.evPtr = M._malloc(128 * 8 * 4); this.monPtr = M._malloc(256 * 2 * 4); }
    if (typeof M._sdnethack_steps === "function") this.stepPtr = M._malloc(256 * 3 * 4);   // each monster's steps in a turn (patch 0038)
    if (typeof M._sdnethack_where === "function") this.wherePtr = M._malloc(6 * 4);
    if (typeof M._sdnethack_delphi === "function") this.delphiPtr = M._malloc(4 * 4);
    if (typeof M._sdnethack_worms === "function") this.wormPtr = M._malloc(64 * 4 * 4);
    else console.warn("sdnethack_events() missing: rebuild with game/scripts/build.sh");
  }
  markRow(y) { this.rowsDirty.add(y); }
  setInventory(items) {
    this.invNow = items;
    // the hero carries a light only if the inventory says so: "(lit)" on a lamp, lantern or candle
    const lit = items.some((it) => /\b(lamp|lantern|candles?)\b.*\(lit\)/i.test(it.text || ""));
    const has = items.some((it) => /\b(lamp|lantern|candles?)\b/i.test(it.text || ""));
    this.lampCarried = has; this.lampOn = lit;
    // what the hero wears and wields, read from the same lines (so only what you know)
    const gear = parseGear(items); Object.assign(gear, this.whoGear());
    const key = gearKey(gear, has);
    if (key !== this.gearKeyNow) { this.gearKeyNow = key; this.gear = gear; this.dressHero(); }
  }
  /* rebuild the hero's body for new gear, keeping where they are and how they face */
  dressHero() {
    const P = this.P; if (!P) return;
    /* getting dressed is a moment: what went on or came off settles with a little give, metal with a glint,
       cloth with a shake of dust (not on the first dressing, nor a redress that changes no clothes) */
    const prev = this.dressedGear, g = this.gear || {}; this.dressedGear = g;
    if (prev) {
      const keys = ["suit", "cloak", "helm", "shield", "gloves", "boots", "shirt"], nm = (v) => v ? String(v.n || v) : "";
      const on = keys.filter((k) => g[k] && nm(g[k]) !== nm(prev[k])).map((k) => nm(g[k])), off = keys.filter((k) => prev[k] && !g[k]);
      if (on.length || off.length) {
        P.dressT = now();
        if (on.some((n) => /mail|plate|helm|gauntlet|shield|iron|steel|mithril|bronze|splint|banded|dented|visored|plumed|crested|etched|shoes/.test(n))) {
          this.flash(P.dx, .5, P.dz, "#eef0f2", .7, .18, .8); this.sparkle(P.dx, .5, P.dz, 8, "crackle", .3);
        } else { this.sparkle(P.dx, .25, P.dz, 12, "spray", .32); if (!reduceMotion) this.puff(P.x, P.y, .22, 0); }
      }
    }
    const fig = this.mkFigure("player", null, { gear: this.gear, lamp: this.lampCarried });
    this.entRoot.remove(P.group); P.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    Object.assign(P, { group: fig.group, inner: fig.inner, uSelf: fig.uSelf, eyeSelf: fig.eyeSelf, bodyMats: fig.bodyMats, parts: fig.parts });
    P.uSelf.value = 1; P.eyeSelf.value = 1;
    if (this.align) setAlignment(P.parts, this.align);
    P.group.rotation.order = "YXZ"; P.group.position.set(P.dx, 0, P.dz); P.group.rotation.y = P.face; P.posed = false;
    this.entRoot.add(P.group);
    if (this.bloom) P.parts.lamp.add(this.bloom);
  }

  // ---------------------------------------------------------------- setup
  init() {
    const S = this;
    const canvas = this.canvas;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    renderer.setPixelRatio(1);
    renderer.transmissionNear = NOMERGE ? 0 : 1.2;   // what glass and clear water see through them: only what's near (three.js)
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setClearColor(new THREE.Color(0.0016, 0.0016, 0.0024), 1);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // the post pass grades and gamma-encodes itself (r128's default)
    const halfOK = renderer.extensions.has("EXT_color_buffer_float");
    const makeRT = (w, h, depth, samples = 0) => {
      const t = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, format: THREE.RGBAFormat, type: halfOK ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: !!depth, samples });
      if (depth) { t.depthTexture = new THREE.DepthTexture(w, h); t.depthTexture.type = THREE.UnsignedIntType; }
      return t;
    };
    this.renderer = renderer; this.makeRT = makeRT;
    this.rt = makeRT(4, 4, true); this.aoRT = makeRT(4, 4, false);
    // the finished low-res picture (already graded and gamma-encoded), before it is scaled up to the screen
    this.postRT = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, depthBuffer: false });
    const scene = this.scene = new THREE.Scene();
    const cam = this.cam = new THREE.PerspectiveCamera(32, 1, 0.5, 120);
    const C = this.C = (hex) => new THREE.Color(hex).convertSRGBToLinear();

    // ---- engine state, per square
    this.typ = new Uint8Array(N); this.cls = new Uint8Array(N).fill(255); this.way = new Uint8Array(N);
    this.vis = new Uint8Array(N); this.lit = new Uint8Array(N);
    this.featSym = new Int16Array(N).fill(-1); this.doorState = new Int8Array(N);
    this.visNow = new Uint8Array(N); this.memTgt = new Uint8Array(N);
    this.visCur = new Float32Array(N); this.memCur = new Float32Array(N);
    this.hole = new Uint8Array(N); this.floraBlock = new Uint8Array(N);
    this.flyCells = new Set(); this.flights = [];   // squares NetHack is drawing something in flight on
    this.seenStone = new Uint8Array(N);   // stone the hero has actually had in sight: only that is built as rock
    this.stoneSeen = new Uint8Array(N);   // NetHack's own record of it (levl.seenv), which outlives leaving the level
    this.rowsDirty = new Set(); for (let y = 0; y < H; y++) this.rowsDirty.add(y);
    this.ledger = -1; this.ux = 0; this.uy = 0; this.active = false;
    this.lampCarried = false; this.lampOn = false; this.lightRadius = 1;
    this.hp = 1; this.hpmax = 1;

    /* per-cell visibility texture: R = seen now (animated), G = hole (1) or open air (.39: floor, corridor, door...), B = remembered, A = lit */
    this.visData = new Uint8Array(N * 4);
    const visTex = this.visTex = new THREE.DataTexture(this.visData, W, H, THREE.RGBAFormat);
    visTex.magFilter = visTex.minFilter = THREE.LinearFilter; visTex.needsUpdate = true;
    const gridV = this.gridV = new THREE.Vector2(W, H);
    /* blood on the floor (blood.js): one stain map for the level, read by the floor's shader. uStain: x shown (Look
       "Blood"), y hallucinating, z that turn's nonsense-colour phase */
    this.stains = new Stains(W, H, 32); const stainU = this.stainU = { value: new THREE.Vector3(1, 0, 0) };
    const fxTU = this.fxTU = { value: 0 };   // (the clock the marks' glitter and embers go by: marks.js)
    // and on the walls: an atlas of every square's four faces (blood.js wallFace), read by the wall and rock shaders
    this.wallStains = new Stains(W * WALL_CELL[0], H * WALL_CELL[1], 20, false);
    /* per-cell fog texture: R = the fog parts here (things on the floor), G = a lit room's light spilling out (computeSpill), B = NetHack's own
       cloud (128 cloud, 255 poison cloud), A = vapour rising (fountain, water, altar) */
    this.fogData = new Uint8Array(N * 4); this.parted = new Float32Array(N);
    const fogTex = this.fogTex = new THREE.DataTexture(this.fogData, W, H, THREE.RGBAFormat);
    fogTex.magFilter = fogTex.minFilter = THREE.LinearFilter; fogTex.needsUpdate = true;
    /* per-cell air, the local half of airFor (updateAir): R = dust hanging in the air (the motes), G = how much fog
       collects here (x2: dead ends, dark rooms, doorways and water thicken it; a corridor with a draught thins it),
       B = dust thrown up (puffs) */
    this.airData = new Uint8Array(N * 4); for (let i = 0; i < N; i++) this.airData[i * 4 + 1] = 128;
    const airTex = this.airTex = new THREE.DataTexture(this.airData, W, H, THREE.RGBAFormat);
    airTex.magFilter = airTex.minFilter = THREE.LinearFilter; airTex.needsUpdate = true;
    this.pool = new Float32Array(N).fill(1); this.puffV = new Float32Array(N); this.puffTmp = new Float32Array(N);
    this.walked = new Float32Array(N).fill(-1); this.boulderAt = new Uint8Array(N);
    this.windU = { value: new THREE.Vector2(1, 0) };   // the level's draught: fog and motes go with it
    this.air = [.5, .9, 1, 0, 1, 1, 1, 1, 1, 1];   // density, height, drift, (unused), tint rgb, vapour, how much of the density a lit room in sight keeps, dust

    /* Dissolve: anything not currently seen falls apart pixel by pixel */
    const DIS = `
uniform sampler2D tVis; uniform vec2 uGrid,uCut; uniform float uMem3,uMemL; varying vec3 vWPos;
float cutK(){   // photo mode: walls and rock that stand between the camera and the subject come apart (uCut: how far off that ends, over how much)
  if(uCut.x<=0.0||vWPos.y<0.05) return 1.0;
  return smoothstep(uCut.x-uCut.y,uCut.x,-(viewMatrix*vec4(vWPos,1.0)).z);
}
float bay2(vec2 a){a=floor(a);return fract(dot(a,vec2(0.5,a.y*0.75)));}
float bay4(vec2 a){return bay2(0.5*a)*0.25+bay2(a);}
float bay8(vec2 a){return bay4(0.5*a)*0.25+bay2(a);}
float dh_(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float dn_(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(dh_(i),dh_(i+vec2(1.0,0.0)),f.x),mix(dh_(i+vec2(0.0,1.0)),dh_(i+vec2(1.0,1.0)),f.x),f.y);}
float softVis(vec2 p,float w,float b,float warp){
  vec2 q=p+(vec2(dn_(p*1.9),dn_(p*1.9+17.0))-0.5)*warp;
  vec4 t_=texture2D(tVis,q/uGrid); float v=max(t_.r,uMem3*t_.b);   // (where memory is drawn in 3D, Sokoban, what's remembered stands too)
  v+=(dn_(p*5.3+3.0)-0.5)*v*(1.0-v)*1.4;
  return clamp((v-0.5+b)/w+0.5,0.0,1.0);
}
float memK(){ return uMem3*(1.0-smoothstep(0.15,0.85,texture2D(tVis,vWPos.xz/uGrid).r)); }
`;
    /* rim light: a monster's edges catch the lamp on the side that faces it, so its outline separates from the dark */
    const rimL = this.rimL = { value: new THREE.Vector3() }, NO_RIM = { value: new THREE.Vector3() }, NO_PIECE = { value: new THREE.Vector4(0, 0, 0, 0) };   // (a bare Vector4 has w = 1: the overview's light, always on)
    /* Sokoban is mapped from the start and meant to be seen whole: there what you remember stands in 3D too, but
       as memory, not sight. It's lit by nothing of the moment (no lamp, no shadows, nothing stirring): a dim, cool,
       still light from above, like a garden at dusk. What comes into sight warms into the lamp's light as ever. */
    const cutU = this.cutU = { value: new THREE.Vector2(0, 1) };
    const mem3U = this.mem3U = { value: 0 }, memLU = this.memLU = { value: 3 };
    /* (clear water and glass are white underneath, all their colour from what's seen through them: remembered, they
       take the colour of their depth instead, or a moat out of sight came out white) */
    const MEMC = `vec3 dl_=normalize((viewMatrix*vec4(0.35,1.0,-0.45,0.0)).xyz); float nd_=max(dot(normal,dl_),0.0);
      vec3 mb_=diffuseColor.rgb;
      #ifdef USE_TRANSMISSION
        mb_=attenuationColor*0.22;
      #endif
      float edge_=smoothstep(0.24,0.85,length(fwidth(nonPerturbedNormal)));
      float rim_=pow(1.0-clamp(abs(dot(nonPerturbedNormal,normalize(vViewPosition))),0.0,1.0),3.0);
      vec3 mc_=(mb_*(0.14+0.30*nd_)*vec3(0.68,0.80,1.0)+vec3(0.022,0.030,0.044)*(edge_*0.75+rim_*0.35))*uMemL;`;
    const MEMLOOK = (std) => std
      ? `if(mk_>0.001){ ${MEMC} gl_FragColor.rgb=mix(gl_FragColor.rgb,mc_,mk_); }`
      : `{ float mk_=memK(); if(mk_>0.001){ float l_=dot(gl_FragColor.rgb,vec3(0.3,0.59,0.11)); gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(l_)*vec3(0.5,0.57,0.7)*0.5,mk_); } }`;
    /* shiny things reflect the made-up dungeon (dungeonEnv): anything metallic or smooth (blades, armour, coins,
       water, glass, wet hide), and the floor and walls, whose roughness maps carry puddles and damp streaks. It only
       ever adds reflection, never the env's soft fill light (so matte stone looks as it did), and only where there's
       light to reflect: near the lamp, in a lit room in sight, a little in the hero's own faint light. A puddle in
       the dark stays dark; one at your feet mirrors the lamplit room. */
    const envTex = this.envTex = dungeonEnv(renderer);
    this.envI = 2;   // how strongly (1 is the env's own brightness); much past 3 and pools go hazy and pink
    const envU = this.envU = { uEnvLamp: { value: new THREE.Vector3() }, uEnvLampK: { value: 0 }, uEnvReach: { value: 4 }, uEnvNight: { value: new THREE.Vector3() }, uEnvNightK: { value: 0 } };
    const ENV_LIT = `
      { vec4 ev_=texture2D(tVis,vWPos.xz/uGrid);
        float lk_=uEnvLampK*pow(clamp(1.0-length(vWPos-uEnvLamp)/uEnvReach,0.0,1.0),1.5);
        float nk_=uEnvNightK*pow(clamp(1.0-length(vWPos-uEnvNight)/3.2,0.0,1.0),1.5);
        float el_=clamp(lk_*1.3+ev_.a*ev_.r*0.8+nk_*0.6,0.0,1.2);
        vec3 envTint_=vec3(1.0);
        #if NUM_LIGHT_PROBE_GRIDS > 0
          float irrM_=max(irradiance.r,max(irradiance.g,irradiance.b));
          if(irrM_>0.002) envTint_=mix(vec3(1.0),clamp(irradiance/irrM_,0.18,1.35),clamp(irrM_*2.2,0.0,0.75));
        #endif
        vec3 lampTint_=mix(vec3(0.84,0.9,1.0),vec3(1.12,0.88,0.68),clamp(lk_*1.6/(lk_*1.6+ev_.a*ev_.r*0.8+0.05),0.0,1.0));
        envTint_=mix(envTint_,lampTint_,clamp(lk_*0.65,0.0,0.65));
        radiance*=el_*envTint_; iblIrradiance=vec3(0.0);
        #ifdef CLEARCOAT
          clearcoatRadiance*=el_*envTint_;
        #endif
      }`;
    const sinkU = this.sinkU = { value: 0 };
    const dissolve = this.dissolve = (mat, mode, uSelf) => {
      const rim = mode === "uni" && mat.isMeshStandardMaterial, well = mode === "uni" && !!uSelf.well;
      if (mat.isMeshStandardMaterial && !mat.envMap && (mat.metalness > .05 || mat.roughness < .45 || mat.roughnessMap || mode === "world")) { mat.envMap = envTex; mat.envMapIntensity = this.envI; }
      mat.onBeforeCompile = (sh) => {
        const sinkWith = !!mat.userData.sinkWith;   // set in the rock (a tunnel's timber and iron): goes when the rock comes down in a photograph
        if (sinkWith) sh.uniforms.uSink = sinkU;
        if (mode === "rock") {
          /* photographs (sinkU): where the rock stops being drawn (out of sight, or the camera's cut) it comes down to
             the ground rather than being cut off: it's a surface, so cut it would be a hollow to look in by */
          sh.uniforms.uSink = sinkU;
          sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform sampler2D tVis; uniform vec2 uGrid,uCut; uniform float uMem3,uSink;")
            .replace("#include <begin_vertex>", `#include <begin_vertex>
              if(uSink>0.0){ vec3 sw_=(modelMatrix*vec4(transformed,1.0)).xyz; float sv_=1.0;
                for(int k_=0;k_<5;k_++){ vec2 o_=k_==0?vec2(0.0):vec2(k_<3?-0.55:0.55,(k_&1)==1?-0.55:0.55);   // the least drawn close by: a thin ridge comes down as one, not one slope of it
                  vec4 st_=texture2D(tVis,(sw_.xz+o_)/uGrid); sv_=min(sv_,max(st_.r,uMem3*st_.b)); }
                float sk_=smoothstep(0.4,0.95,sv_);   // down before it starts to come apart (softVis, below .66)
                transformed.y*=mix(1.0,sk_,uSink); }`);
        }
        if (mode === "world") { sh.uniforms.tStain = { value: this.stains.tex }; sh.uniforms.uStain = stainU; sh.uniforms.uFxT = fxTU; }
        sh.uniforms.uBounce = bounceU; sh.uniforms.tVis = { value: visTex }; sh.uniforms.uGrid = { value: gridV }; sh.uniforms.uMem3 = mem3U; sh.uniforms.uMemL = memLU; sh.uniforms.uCut = cutU;
        if (mat.envMap) {
          Object.assign(sh.uniforms, envU);
          sh.fragmentShader = sh.fragmentShader
            .replace("#include <common>", "#include <common>\nuniform vec3 uEnvLamp,uEnvNight; uniform float uEnvLampK,uEnvReach,uEnvNightK;")
            .replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\n" + ENV_LIT);
        }
        if (mode === "uni" || mode === "body") sh.uniforms.uSelf = uSelf;
        if (well) sh.uniforms.uWell = { value: uSelf.well };
        if (rim) {
          sh.uniforms.uRim = uSelf.rim || NO_RIM; sh.uniforms.uRimL = rimL; sh.uniforms.uPiece = uSelf.piece || NO_PIECE;
          thinPatch(sh);   // a monster's ears and wings let the lamp through (skin.js)
          sh.fragmentShader = sh.fragmentShader
            .replace("#include <common>", "#include <common>\nuniform vec3 uRim,uRimL; uniform vec4 uPiece;")
            .replace("#include <dithering_fragment>", `#include <dithering_fragment>
              { vec3 V_=normalize(vViewPosition); float fr_=pow(1.0-clamp(abs(dot(normal,V_)),0.0,1.0),2.2);
                float sd_=clamp(dot(normal,normalize(uRimL+vViewPosition))+0.3,0.0,1.0); gl_FragColor.rgb+=uRim*fr_*sd_; }
              if(uPiece.a>0.001){   // in the overview, a piece on a board: lit by the board, not the room (see pieces)
                float kl_=max(dot(normal,normalize(vec3(-0.35,0.6,0.72))),0.0); vec3 al_=mix(diffuseColor.rgb*1.8+0.05,uPiece.rgb,0.14);
                gl_FragColor.rgb=mix(gl_FragColor.rgb,max(gl_FragColor.rgb,al_*(0.3+1.2*kl_*kl_)),uPiece.a); }`);
        }
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
          .replace("#include <project_vertex>", "#include <project_vertex>\nvWPos=(modelMatrix*vec4(transformed,1.0)).xyz;");
        const pre = mode === "world" ? "vec2 cc_=floor(vWPos.xz); vec4 vv_=texture2D(tVis,(cc_+0.5)/uGrid); if(uCut.x>0.0&&vv_.g<0.03&&-(viewMatrix*vec4(vWPos,1.0)).z<uCut.x-uCut.y*bay8(gl_FragCoord.xy)) discard; bool lo_=vWPos.y<-0.03; if(lo_){ if(vv_.g<0.796||vv_.g>0.845||!pitIn_(vWPos.xz,cc_,vv_.g)) discard; } else if(vv_.g>0.5&&(vv_.g>0.94||pitIn_(vWPos.xz,cc_,vv_.g))) discard; float vis_=softVis(vWPos.xz,0.8,0.1,0.55);"
          : mode === "rock" ? "float vis_=softVis(vWPos.xz,0.6,0.14,0.4)*mix(cutK(),1.0,uSink);"   // (sunk instead, in a photograph)
          : mode === "attr" ? "float vis_=softVis(vWPos.xz,0.34,0.08-0.07*clamp(vWPos.y,0.0,1.4),0.16)*cutK();" + (sinkWith ? " if(uSink>0.0){ float sv_=1.0; for(int k_=0;k_<5;k_++){ vec2 o_=k_==0?vec2(0.0):vec2(k_<3?-0.55:0.55,(k_&1)==1?-0.55:0.55); vec4 st_=texture2D(tVis,(vWPos.xz+o_)/uGrid); sv_=min(sv_,max(st_.r,uMem3*st_.b)); } vis_*=smoothstep(0.8,0.95,sv_); }" : "")   // (set in the rock: gone where the rock comes down, sinkU)
          : mode === "body" ? "float vis_=softVis(vWPos.xz,0.34,0.1,0.16)*uSelf;"
          : "float vis_=uSelf;" + (well ? " if(vWPos.y<-0.02&&cameraPosition.y>0.1){ vec2 ho_=mix(cameraPosition.xz,vWPos.xz,cameraPosition.y/(cameraPosition.y-vWPos.y)); if(floor(ho_)!=uWell) discard; }" : "");   // a hole is seen through its own opening, whether or not the floor round it is drawn
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\n" + DIS + (mode === "world" ? PIT_GLSL + "uniform sampler2D tStain; uniform vec3 uStain; uniform float uFxT;\n" : "") + (mode === "rock" || sinkWith ? "uniform float uSink;\n" : "") + (mode === "uni" || mode === "body" ? "uniform float uSelf;\n" : "") + (well ? "uniform vec2 uWell;\n" : ""))
          .replace("void main() {", "void main() {\n" + pre + "\nif(vis_ < bay8(gl_FragCoord.xy)+0.002) discard;\n")
          .replace("#include <dithering_fragment>", "#include <dithering_fragment>\n" + MEMLOOK(mat.isMeshStandardMaterial));
        // what's only remembered is lit by nothing of the moment, so none of the lights are worked out for it
        if (mat.isMeshStandardMaterial) sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          float mk_=memK(); if(mk_>0.999){ ${MEMC} gl_FragColor=vec4(mc_,diffuseColor.a); return; }`);
        if (mode === "world") sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
          if(lo_){ float ld_=plateD_(vWPos.xz-cc_-0.5,vv_.g); diffuseColor.rgb*=0.6*mix(0.25,1.0,smoothstep(0.0,0.11,ld_)); }   // a sunk plate: dark along the foot of its sides
          // blood (blood.js): the colour from the map's left half, how wet from its right (R; G glitter, B glow: marks.js); hallucinating, any colour
          vec2 su_=vec2(vWPos.x/uGrid.x*0.5,vWPos.z/uGrid.y); vec4 bl_=texture2D(tStain,su_); vec3 wx_=texture2D(tStain,su_+vec2(0.5,0.0)).rgb*uStain.x; float bw_=wx_.r;
          if(uStain.y>0.5){ float h_=fract(dot(floor(vWPos.xz*2.0),vec2(0.137,0.311))+uStain.z); bl_.rgb=0.04+0.22*(0.5+0.5*cos(6.2832*(h_+vec3(0.0,0.33,0.67)))); }
          if(!lo_) diffuseColor.rgb=mix(diffuseColor.rgb,bl_.rgb,bl_.a*uStain.x); else { bw_=0.0; wx_=vec3(0.0); }
          if(wx_.g>0.02){   // frost glitters: a fine grain of crystals, one now and then catching the light as the eye moves (only where light falls)
            vec2 gc_=floor(vWPos.xz*44.0); float gh_=fract(sin(dot(gc_,vec2(12.9898,78.233)))*43758.5453);
            float gp_=fract(gh_*13.7+dot(floor(cameraPosition.xz*4.0),vec2(0.371,0.533))+uFxT*(0.06+0.14*gh_));
            diffuseColor.rgb+=vec3(2.3,2.5,2.9)*step(0.78,gh_)*pow(max(0.0,sin(gp_*6.2832)),20.0)*wx_.g; }`)
          .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          if(wx_.b>0.01){ float fl_=0.72+0.28*sin(uFxT*9.0+dot(vWPos.xz,vec2(31.0,17.0)))*sin(uFxT*4.3+vWPos.x*13.0-vWPos.z*7.0);   // embers: they burn, and flicker
            totalEmissiveRadiance+=vec3(1.0,0.34,0.08)*wx_.b*wx_.b*fl_*2.6; }`)
          .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,0.10,bw_*0.92);");
      };
      mat.customProgramCacheKey = () => "dis_" + mode + (mat.userData.sinkWith ? "_sink" : "") + (rim ? "_rim" : "") + (well ? "_well" : "") + (mat.envMap ? "_env" : "");
      return mat;
    };
    this.SURF = [];  // materials with relief maps, for the toggle

    // ---- shared wall/rock materials (per chunk geometry uses these)
    R = mulberry32(1987);
    const bt = this.brickTex(), rk = this.rockTex(); this.mortarTex = bt.mortar;
    this.wallMat = dissolve(new THREE.MeshStandardMaterial({ map: bt.map, normalMap: bt.normal, roughnessMap: bt.rough, color: C("#c4bcb0"), roughness: 1, vertexColors: true }), "attr");
    /* lime render (depth.js washFor): on the kept levels the walls are plastered and whitewashed, island-style: the
       brick's colour and relief go under it, the surface is hand-trowelled (a soft unevenness of its own), matte, with
       a darker painted band along the foot (uRender.y). Further down only stained remnants of it hold, flaking (aWash,
       per vertex from buildWallChunk, is how much could still hold there; the flaking is worked out per pixel) */
    /* the third level (washFor started): somebody began to whitewash and gave up. Whole stretches painted, from the
       floor up as high as the brush reached that day (a ragged line), then bare brick or rock to the next */
    const STARTED_GLSL = `float startedK_(vec3 p,float n){
            float rg=wn_(vec3(p.x*0.31,0.0,p.z*0.31)+7.1)+(n-0.5)*0.05;
            float hl=0.45+0.5*wn_(vec3(p.x*0.9,0.0,p.z*0.9)+2.3)+(wn_(p*vec3(23.0,7.0,23.0))-0.5)*0.06;
            return smoothstep(0.47,0.49,rg)*(1.0-smoothstep(hl-0.012,hl+0.012,p.y)); }`;
    this.washU = { value: C("#9c9a94") }; this.renderU = { value: new THREE.Vector4(0, 0, 0, 0) }; this.rockWashU = { value: new THREE.Vector4(0, 0, 0, 0) }; this.strataU = { value: new THREE.Vector4(0, 0, 0, 0) };
    { const ob = this.wallMat.onBeforeCompile, wu = this.washU, ru = this.renderU, su = this.strataU;
      this.wallMat.onBeforeCompile = (sh, r) => { ob(sh, r); sh.uniforms.uWashC = wu; sh.uniforms.uRender = ru; sh.uniforms.uStrata = su;
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aWash; varying float vWash;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWash=aWash;");
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
          uniform vec3 uWashC; uniform vec4 uRender, uStrata; varying float vWash;
          float wh_(vec3 p){ p=fract(p*0.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
          float wn_(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
            return mix(mix(mix(wh_(i),wh_(i+vec3(1,0,0)),f.x),mix(wh_(i+vec3(0,1,0)),wh_(i+vec3(1,1,0)),f.x),f.y),
                       mix(mix(wh_(i+vec3(0,0,1)),wh_(i+vec3(1,0,1)),f.x),mix(wh_(i+vec3(0,1,1)),wh_(i+vec3(1,1,1)),f.x),f.y),f.z); }
          ${STARTED_GLSL}`)
          .replace("#include <color_fragment>", `#include <color_fragment>
          float cov_=0.0, off_=0.0, rim_=0.0;
          if(vWash>0.004){
            float n_=wn_(vWPos*vec3(4.3,6.1,4.3))*0.5+wn_(vWPos*13.0+3.7)*0.35+wn_(vWPos*37.0)*0.15;
            float th_=vWash*1.08-0.04;
            cov_=smoothstep(n_-0.018,n_+0.018,th_);
            if(uRender.z>0.5) cov_*=startedK_(vWPos,n_);
            vec3 fn_=normalize(cross(dFdx(vWPos),dFdy(vWPos)));
            if(uRender.x>0.5&&uRender.w<1.5&&abs(fn_.y)<0.6){   // the plaster come away here and there on the faces, the brick behind it (uRender.w: how rarely)
              float sp_=wn_(vWPos*vec3(1.9,2.6,1.9)+5.3)*0.62+wn_(vWPos*vec3(6.5,8.0,6.5)+1.7)*0.26+wn_(vWPos*29.0)*0.12;
              sp_+=(1.0-smoothstep(0.0,0.55,vWPos.y))*0.07;   // most low down, where the damp rises
              off_=smoothstep(uRender.w,uRender.w+0.012,sp_); rim_=smoothstep(uRender.w-0.035,uRender.w,sp_)*(1.0-off_);
              cov_*=1.0-off_;
            }
            float ed_=mix(smoothstep(0.0,0.06,abs(th_-n_)),1.0,uRender.x);   // a remnant's broken edge, a hair darker
            float vl_=dot(vColor.rgb,vec3(0.33));
            float sh_=mix(mix(1.0,vl_,0.55),mix(1.0,vl_,0.3),uRender.x);   // the wall's shade low down, its mottle (less on render)
            float tr_=1.0+uRender.x*(wn_(vWPos*vec3(1.7,2.3,1.7))-0.5)*0.08;   // hand-laid: lighter and darker over a hand's width
            vec3 wc_=uWashC*sh_*tr_*mix(0.86,1.0,ed_);
            float pl_=uRender.y*(1.0-smoothstep(0.1,0.115,vWPos.y+(wn_(vWPos*vec3(9.0,0.0,9.0))-0.5)*0.008));   // the painted band at the foot
            wc_=mix(wc_,wc_*vec3(0.42,0.44,0.47),pl_);
            diffuseColor.rgb=mix(diffuseColor.rgb,wc_*mix(vec3(1.0),vColor.rgb/max(vl_,0.05),0.35*(1.0-uRender.x)),cov_);
            diffuseColor.rgb*=1.0-0.16*rim_;   // the broken edge dirty
            diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.42,1.1,0.86),off_);   // the brick behind: older, warmer brick than the dungeon's grey stone
          }
          if(cov_<0.95 && (uStrata.x>0.01 || uStrata.y>0.01)){
            float bare_=1.0-cov_;
            if(uStrata.x>0.01 && uStrata.w>0.05){   // deep damp masonry: pale mineral efflorescence seeping from courses
              float jn_=abs(fract(vWPos.y*4.0)-0.5);
              float eff_=smoothstep(0.58,0.82,wn_(vWPos*vec3(2.4,1.2,2.4)+8.3))*(1.0-smoothstep(0.0,0.22,jn_));
              diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*1.45+vec3(0.04,0.042,0.045),eff_*uStrata.x*uStrata.w*0.55*bare_);
            }
            if(uStrata.y>0.01){   // Gehennom / Vlad: dark blistered volcanic basalt and crevice soot
              float ash_=smoothstep(0.42,0.75,wn_(vWPos*vec3(4.5,3.2,4.5)+1.9))*(1.0-smoothstep(0.0,0.55,vWPos.y));
              vec3 bas_=diffuseColor.rgb*vec3(0.48,0.38,0.36)*(1.0-0.25*ash_);
              diffuseColor.rgb=mix(diffuseColor.rgb,bas_,uStrata.y*0.75*bare_);
            }
          }`)
          .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,0.9,cov_*uRender.x);\nroughnessFactor=mix(roughnessFactor,0.96,uStrata.y*0.4*(1.0-cov_));")
          .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          if(cov_*uRender.x>0.001){   // the render hides the stones' relief; its own is soft and broad
            float h_=wn_(vWPos*vec3(3.1,4.2,3.1))*0.7+wn_(vWPos*11.0)*0.3-off_*0.9;   // (and a lip where it broke off)
            vec3 sx_=dFdx(-vViewPosition), sy_=dFdy(-vViewPosition), N_=nonPerturbedNormal;
            vec3 r1_=cross(sy_,N_), r2_=cross(N_,sx_); float det_=dot(sx_,r1_);
            vec3 gr_=sign(det_)*(dFdx(h_)*r1_+dFdy(h_)*r2_);
            vec3 pn_=normalize(abs(det_)*N_-gr_*0.012);
            normal=normalize(mix(normal,pn_,cov_*uRender.x));
          }`);
      };
      const ck = this.wallMat.customProgramCacheKey; this.wallMat.customProgramCacheKey = () => ck() + "_wash";
    }
    this.rubbleMat = dissolve(new THREE.MeshStandardMaterial({ color: C("#8f877b"), roughness: 1, flatShading: true, vertexColors: true }), "attr");
    this.rockMat = dissolve(new THREE.MeshStandardMaterial({ map: rk.map, normalMap: rk.normal, normalScale: new THREE.Vector2(.45, .45), color: C("#bdb4a6"), roughness: 1, flatShading: true, vertexColors: true }), "rock");
    /* the tunnels' rock, limewashed on the kept levels, Santorini-style: the hewn shape and its pick marks stay, it
       only turns white (rockWashU x: how much holds, worn low down; y: the third level's start that went nowhere) */
    /* the rock's foot takes the tunnel floor's own colour, and turns its face up to the light as the floor does, so
       where the rock comes down gently (a bend's worn inside, a low slope) it runs into the floor with no line; where
       it stands up steep the blend is a hair wide and the edge stays. The colour: the average of the tunnel floor's
       sides over the level's floor chunks (paintFloor keeps each chunk's in c.footSum; footSet), linear */
    this.rockFootU = { value: new THREE.Vector4(0, 0, 0, 0) };
    { const rm = this.rockMat, ob = rm.onBeforeCompile, wu = this.washU, rw = this.rockWashU, fu = this.rockFootU;
      rm.onBeforeCompile = (sh, r) => { ob(sh, r); sh.uniforms.uWashC = wu; sh.uniforms.uRockW = rw; sh.uniforms.uFoot = fu;
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
          uniform vec3 uWashC; uniform vec4 uRockW; uniform vec4 uFoot;
          float wh_(vec3 p){ p=fract(p*0.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
          float wn_(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
            return mix(mix(mix(wh_(i),wh_(i+vec3(1,0,0)),f.x),mix(wh_(i+vec3(0,1,0)),wh_(i+vec3(1,1,0)),f.x),f.y),
                       mix(mix(wh_(i+vec3(0,0,1)),wh_(i+vec3(1,0,1)),f.x),mix(wh_(i+vec3(0,1,1)),wh_(i+vec3(1,1,1)),f.x),f.y),f.z); }
          ${STARTED_GLSL}`)
          .replace("#include <color_fragment>", `#include <color_fragment>
          if(uRockW.x>0.004){
            float n_=wn_(vWPos*vec3(4.3,6.1,4.3))*0.5+wn_(vWPos*13.0+3.7)*0.35+wn_(vWPos*37.0)*0.15;
            float th_=uRockW.x*(0.62+0.38*smoothstep(0.0,0.28,vWPos.y))*1.08-0.04;
            float cv_=smoothstep(n_-0.018,n_+0.018,th_);
            if(uRockW.y>0.5) cv_=startedK_(vWPos,n_);
            float vl_=dot(vColor.rgb,vec3(0.33));
            diffuseColor.rgb=mix(diffuseColor.rgb,uWashC*mix(1.0,vl_,0.45)*(0.95+0.1*wn_(vWPos*2.1)),cv_);
          }`)
          .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          if(uFoot.w>0.5){
            float fk_=1.0-smoothstep(0.0,0.18,vWPos.y+(wn_(vWPos*vec3(7.0,0.0,7.0))-0.5)*0.07);
            diffuseColor.rgb=mix(diffuseColor.rgb,uFoot.rgb,fk_*0.92);
            normal=normalize(mix(normal,normalize((viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz),fk_*0.85));
          }`);
      };
      const ck = rm.customProgramCacheKey; rm.customProgramCacheKey = () => ck() + "_wash";
    }
    initTunnels(this);   // strata, pick marks, and what's left on the rock (tunnels.js)
    /* blood on the walls and the tunnels' rock (blood.js wallSplat): the face this fragment is on, from its own
       normal (the one facing the camera), the square it belongs to (a step in behind it), how far along and down;
       before the light's worked out and before the remembered look takes over, so a remembered wall keeps it */
    { const WS = this.wallStains, wsU = { value: WS.tex }, wgU = { value: new THREE.Vector2(WS.w / WS.S, WS.h / WS.S) };
      const GL = `{ vec3 gn_=normalize(cross(dFdx(vWPos),dFdy(vWPos))); if(dot(gn_,cameraPosition-vWPos)<0.0) gn_=-gn_;
          float tv_=${WALL_T.toFixed(3)}-vWPos.y;
          if(abs(gn_.y)<0.6&&uStain.x>0.5&&tv_>0.0){
            bool ax_=abs(gn_.x)>abs(gn_.z); vec2 nn_=ax_?vec2(sign(gn_.x),0.0):vec2(0.0,sign(gn_.z));
            vec2 cl_=floor(vWPos.xz-nn_*0.35);
            float fi_=ax_?(gn_.x>0.0?1.0:3.0):(gn_.z>0.0?2.0:0.0);
            float al_=clamp(ax_?vWPos.z-cl_.y:vWPos.x-cl_.x,0.0,1.0);
            vec2 wu_=vec2(cl_.x*${WALL_CELL[0].toFixed(1)}+mod(fi_,2.0)+al_, cl_.y*${WALL_CELL[1].toFixed(3)}+floor(fi_*0.5)*${WALL_T.toFixed(3)}+tv_);
            vec4 ws_=texture2D(tWallStain,wu_/uWGrid);
            if(uStain.y>0.5){ float h_=fract(dot(floor(vWPos.xz*2.0+vWPos.y*3.0),vec2(0.137,0.311))+uStain.z); ws_.rgb=0.04+0.22*(0.5+0.5*cos(6.2832*(h_+vec3(0.0,0.33,0.67)))); }
            diffuseColor.rgb=mix(diffuseColor.rgb,ws_.rgb,ws_.a);
          } }`;
      for (const m of [this.wallMat, this.rockMat]) {
        const ob = m.onBeforeCompile, ck = m.customProgramCacheKey;
        m.onBeforeCompile = (sh, r) => { ob(sh, r); sh.uniforms.tWallStain = wsU; sh.uniforms.uWGrid = wgU; sh.uniforms.uStain = stainU;
          sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D tWallStain; uniform vec2 uWGrid; uniform vec3 uStain;")
            .replace("#include <normal_fragment_maps>", GL + "\n#include <normal_fragment_maps>"); };
        m.customProgramCacheKey = () => ck() + "_blood";
      }
    }
    initHell(this);   // Gehennom's heat behind the masonry, or its frost (hell.js)
    this.casterMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.waterMatOld = dissolve(new THREE.MeshStandardMaterial({ color: C("#0d1a2e"), roughness: .12, metalness: .25, emissive: C(PAL.blue), emissiveIntensity: .3 }), "rock");
    /* water you can see into (finish.js): it bends and tints the basin under it, ripples move on it. The basin is
       built under each pool (buildLiquidChunk). Look > Glass & water off: the old dark surface, for comparing */
    this.waterMat = rippleWater(dissolve(waterMaterial(C, { depth: .45, tint: "#86bdb4", clear: .62, glow: "#4aa3a8", glowK: .014 }), "rock"), 2.2);
    /* the bed: the light that reaches it through the moving surface gathers in bright crawling lines (caustics),
       on what the lamp and the lights put there, under the water only */
    this.basinMat = dissolve(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .92, vertexColors: true }), "rock");
    { const bm = this.basinMat, prev = bm.onBeforeCompile;
      bm.onBeforeCompile = (sh) => {
        prev(sh); sh.uniforms.uWaterT = waterT;
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
          uniform float uWaterT;${CAUSTIC_GLSL}`)
          .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
          { float uw_ = smoothstep(-0.1, -0.16, vWPos.y); reflectedLight.directDiffuse *= mix(1.0, 0.45 + 2.4 * causL(vWPos.xz * 3.1, uWaterT * 0.55), uw_); }`);
      };
      bm.customProgramCacheKey = () => "basin_dis_rock";
    }
    this.lavaMat = dissolve(new THREE.MeshStandardMaterial({ color: C("#2a0a04"), roughness: .92, emissive: C("#e0542e"), emissiveIntensity: 1.1 }), "rock");
    /* lava moves: a dark crust in plates that drift and turn slowly, molten light in the cracks between them,
       each plate's cracks breathing on their own, the plates standing up from the cracks, and a chilled glassy rim
       along the bank (lava.js; see updateLava for the bubbles, embers and smoke). While the bounce light bakes it
       glows ~16 times brighter (bakeGlowU, bounce.js): to the probes it's a fire, and the walls round it go red.
       On screen it's as it was. Walls of lava stand as walls (lava.js) */
    initLava(this, bakeGlowU);
    this.SURF.push({ m: this.wallMat, n: bt.normal }, { m: this.rockMat, n: rk.normal });

    // ---- chunks of the level, rebuilt as squares are discovered
    this.CW = 10; this.CH = 7;
    this.chunks = [];
    for (let cy = 0; cy < H; cy += this.CH) for (let cx = 0; cx < W; cx += this.CW)
      this.chunks.push({ x0: cx, y0: cy, x1: Math.min(W, cx + this.CW), y1: Math.min(H, cy + this.CH), group: null, dirty: false, own: [] });
    this.levelRoot = new THREE.Group(); scene.add(this.levelRoot);

    // ---- props (doors, stairs, fountains...) keyed by square
    this.props = new Map();
    // ---- monsters and objects
    this.entRoot = new THREE.Group(); scene.add(this.entRoot);
    this.pieceQ = new THREE.Quaternion(); this.pieceX = new THREE.Vector3(1, 0, 0);
    this.ents = []; this.items = new Map(); this.entsDirty = true;

    this.initGlyphLayer();
    this.initLights();
    this.initDust(); this.initBits();
    this.initPost();

    // ---- the hero
    this.P = this.makeEnt("player", 40, 10);
    this.P.vis = 1; this.P.uSelf.value = 1; this.P.eyeSelf.value = 1;

    this.camTarget = new THREE.Vector3(W / 2, 0, H / 2);
    this.camLook = new THREE.Vector3(); this.tmpV = new THREE.Vector3();
    this.fpCam = new THREE.PerspectiveCamera(); this.fpV = new THREE.Vector3();
    this.msU = { value: 0 };   // 1 while the scene is multisampled (smooth edges): see-through edges go to coverage (basement.js decal)
    this.aaMode = "msaa";   // how "smooth edges" smooths them (resize): "msaa", or "2x" for the old way
    this.camYaw = 0; this.zoom = 1; this.tension = 0;
    this.lampLevel = 0; this.lastT = now(); this.lastGrain = 0; this.lastMoveT = 0;

    this.initLook();
    this.initPointer();
    this.photo = new Photo(this, clock);
    addEventListener("resize", () => this.resize());
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (this.photo.playing) { this.photo.scroll(e.deltaY); return; }
      this.takeCamera();
      this.zoom = Math.min(this.zoomMax || 2, Math.max(Math.min(ZOOM_IN, this.zoom), this.zoom * (1 + e.deltaY * .0012)));
    }, { passive: false });
    this.resize();
    requestAnimationFrame(() => this.frame());
  }

  /* You scroll: whatever the camera was doing by itself (coming in on a fight, on a stopped travel, sinking into a new
     level, leaning in) stops where it is. What you see now becomes your own zoom, the scroll goes on from there, and
     nothing is eased back to or finished. It's yours until the fight is over (see camFree in frame). */
  takeCamera() {
    const t = now(); this.wheelT = t;
    if (!this.camAuto || this.trans?.mode === "out" || this.kc) return;
    // the zoom that gives the distance the camera is at now, with nothing pulling
    let lo = .3, hi = this.zoomMax || 2;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (this.ownDist(m) < this.camDist) lo = m; else hi = m; }
    this.zoom = Math.max(ZOOM_MIN * .72, (lo + hi) / 2);
    if (this.fightK > .001 || this.haltK > .001) this.camFree = { t, quiet: t };
    this.fightK = this.haltK = this.fkH = 0; this.fkUp = false; this.halt = this.punch = null;
    this.leanK = 0; this.leanOff = true; this.arrFree = this.arriveT; this.finFree = this.fin;
    // the angle and the aim come round by themselves, quickly, from where they are
    this.camFrom = { t, tilt: this.camTilt, x: this.camLook.x, z: this.camLook.z, ov: this.overview || 0, d: null };
  }
  viewK() { return this.rec ? 1 : Math.max(1, innerHeight / VIEW_REF_H); }   // (VIEW_REF_H)
  /* how far off the camera is at zoom z, when nothing pulls at it but the lean (frame's own sums) */
  ownDist(z, lean = 1) {
    const cam = this.cam, tanh = Math.tan(cam.fov * Math.PI / 360), asp = cam.aspect, ov = sm(Math.min(1, Math.max(0, (z - 1.5) / (this.zoomMax - 1.5))));
    const tilt = (this.look.tilt * (1 - ov) + 86 * ov) * Math.PI / 180, fit = Math.max((W + 1) / (asp * 2 * tanh), (H + 4) / (2 * tanh));
    const n = Math.min(z, Math.max(z * lean, Math.min(z, LEAN_FLOOR), ZOOM_MIN * .72)) * Math.max(10 * Math.sin(tilt) / (2 * tanh), (asp < 1 ? 9 : 17) / (asp * 2 * tanh)) * this.viewK();
    return n + (fit * 1.02 - n) * ov;
  }

  /* the masonry, one long run of it: WALL_U units of wall along and one up (buildWallChunk's uv divides by
     WALL_U), so a wall goes a long way before it repeats; once a square, it brought the grid back. Plain regular
     courses a quarter high, each stone its own length, no joint over another. Hand-laid, not machined: each
     stone's face is a little out of true (leaning a touch either way, bellied), now and then one stands a little
     proud of its neighbours or has settled back, and the arrises are worn, not ruled. Only in the relief (normal
     map) and a hair of shade: a stone that stands out catches a little more light. */
  brickTex() {
    const SW = 128 * WALL_U, s = 128, c = document.createElement("canvas"); c.width = SW; c.height = s; const g = c.getContext("2d");
    const im = g.createImageData(SW, s), D = im.data, hgt = new Float32Array(SW * s), sid = new Int32Array(SW * s).fill(-1);
    const rows = 4, rh = s / rows;
    for (let i = 0; i < SW * s; i++) { const n = (fbmQ((i % SW) / 8, ((i / SW) | 0) / 8, 2, SW / 8, 16) - .5) * 14;
      D[i * 4] = 42 + n; D[i * 4 + 1] = 38 + n; D[i * 4 + 2] = 34 + n; D[i * 4 + 3] = 255; }
    // the courses, each laid from a start of its own right round the run, so it joins up where it wraps; a joint
    // never sits right over the one below or above (stacked joints split a wall)
    const stones = [], joints = Array.from({ length: rows }, () => []);
    const near = (r, jx) => r >= 0 && r < rows && joints[r].some((q) => Math.abs((((jx - q) % SW) + SW * 1.5) % SW - SW / 2) < 7);
    for (let r = 0; r < rows; r++) {
      const st = Math.round(R() * 30), end = st + SW;
      let x = st;
      while (x < end - 1) {
        let w = 34 + R() * 30;
        for (let tries = 0; tries < 4 && (near(r - 1, x + w) || near(r + 1, x + w)); tries++) w += 9;
        if (x + w > end - 14) w = end - x;
        joints[r].push(x + w);
        const pr = R(), proud = pr < .12 ? .16 + R() * .16 : pr > .93 ? -.12 - R() * .08 : (R() - .5) * .06;
        stones.push({ x0: x, x1: x + w, y0: r * rh, y1: (r + 1) * rh, v: 76 + R() * 36, tilt: (R() - .5) * .3, tiltY: (R() - .5) * .22, belly: R() * .16, proud });
        x += w;
      }
    }
    stones.forEach((t, id) => {
      const xa = Math.round(t.x0), xb = Math.round(t.x1), w = xb - xa, h = t.y1 - t.y0;
      for (let py = Math.round(t.y0); py < Math.round(t.y1); py++) for (let qx = xa; qx < xb; qx++) {
        const px = ((qx % SW) + SW) % SW, i = py * SW + px;
        // worn edges: the stone's outline wanders a pixel or two, more at the corners
        const wear = (fbmQ(px / 4, py / 4, 2, SW / 4, 32) - .5) * 3.2;
        const e = Math.min(qx - xa - 1, xb - 1 - qx - 1, py - t.y0 - 1, t.y1 - 1 - py - 1) + wear; if (e < 0) continue;
        const u = (qx - xa) / w, v = (py - t.y0) / h, bev = sm(Math.min(1, (e + .5) / 3.5)), f = fbmQ(px / 8, py / 8, 3, SW / 8, 16);
        hgt[i] = .3 + (.7 + t.proud) * bev + (f - .5) * .35 + t.tilt * u + t.tiltY * v + t.belly * Math.sin(Math.PI * u) * Math.sin(Math.PI * v); sid[i] = id;
        const sh = t.v * (.82 + .18 * bev) * (1 + .35 * t.proud);
        D[i * 4] = sh; D[i * 4 + 1] = sh - 4; D[i * 4 + 2] = sh - 11;
      }
    });
    for (let i = 0; i < SW * s; i++) { const n = (R() - .5) * 22; D[i * 4] += n; D[i * 4 + 1] += n; D[i * 4 + 2] += n; hgt[i] += n * .0015; }
    /* damp: water seeps down the wall in streaks and sweats on some stones, so the masonry glistens where the
       lamp catches it and the highlights slide as it swings. Wet is darker and smoother; dry stays matte. */
    const rc = document.createElement("canvas"); rc.width = SW; rc.height = s; const rg = rc.getContext("2d"), ri = rg.createImageData(SW, s);
    const sweat = stones.map(() => R() < .2 ? .5 + R() * .5 : 0);
    for (let y = 0; y < s; y++) for (let x = 0; x < SW; x++) {
      const streak = Math.pow(Math.max(0, fbmQ(x / 4, y / 32, 3, SW / 4, 4) - .52) / .48, .8) * (.55 + .45 * fbmQ(x / 8 + 4, y / 8, 2, SW / 8, 16));
      const i = y * SW + x, brick = (sid[i] >= 0 ? sweat[sid[i]] : 0) * (hgt[i] > .75 ? 1 : .4);
      const wet = Math.min(1, streak * 1.4 + brick * .7), o = i * 4;
      D[o] *= 1 - .3 * wet; D[o + 1] *= 1 - .28 * wet; D[o + 2] *= 1 - .24 * wet;
      const r = Math.round(255 * (.9 - .62 * wet)); ri.data[o] = ri.data[o + 1] = ri.data[o + 2] = r; ri.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0); rg.putImageData(ri, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    const rough = new THREE.CanvasTexture(rc); rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
    /* the joints between the stones, 1 in the mortar and falling off into the stone round it: Gehennom's heat
       shows through them (hell.js) */
    const mo = new Float32Array(SW * s), mo2 = new Float32Array(SW * s);
    for (let i = 0; i < SW * s; i++) mo[i] = sid[i] < 0 ? 1 : 0;
    for (let pass = 0; pass < 2; pass++) for (const [a, b, dx, dy] of [[mo, mo2, 1, 0], [mo2, mo, 0, 1]]) {
      for (let y = 0; y < s; y++) for (let x = 0; x < SW; x++) { let v = 0; for (let k = -2; k <= 2; k++) v += a[((y + dy * k + s) % s) * SW + (x + dx * k + SW) % SW] * (k ? (Math.abs(k) === 1 ? .24 : .1) : .32); b[y * SW + x] = v; }
    }
    const md = new Uint8Array(SW * s * 4);
    for (let i = 0; i < SW * s; i++) { const v = Math.round(255 * Math.max(sid[i] < 0 ? .55 + .45 * mo[i] : 0, Math.min(1, mo[i] * 1.2))); md[i * 4] = md[i * 4 + 1] = md[i * 4 + 2] = v; md[i * 4 + 3] = 255; }
    const mortar = new THREE.DataTexture(md, SW, s, THREE.RGBAFormat); mortar.wrapS = mortar.wrapT = THREE.RepeatWrapping;
    mortar.magFilter = THREE.LinearFilter; mortar.minFilter = THREE.LinearMipmapLinearFilter; mortar.generateMipmaps = true; mortar.needsUpdate = true;
    return { map: t, normal: heightToNormal(hgt, SW, s, 1.6, true), rough, mortar };
  }
  rockTex() {
    const s = 128, c = document.createElement("canvas"); c.width = c.height = s; const g = c.getContext("2d"); const im = g.createImageData(s, s);
    const hgt = new Float32Array(s * s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const f = fbmP(x / 16, y / 16, 5, 8), nz = R() - .5; const v = 50 + f * 70 + nz * 16; const i = (y * s + x) * 4; im.data[i] = v; im.data[i + 1] = v * .94; im.data[i + 2] = v * .86; im.data[i + 3] = 255; hgt[y * s + x] = f * 2.2; }
    /* the tunnels were dug by hand: pick marks, short grooves in runs of a few side by side, nearly all at the one
       slant of the same swing, some places worked over twice; the groove dark and a hair lighter at its lip */
    const cutB = new Float32Array(s * s), lipB = new Float32Array(s * s);
    for (let q = 0; q < 34; q++) {
      const cx = R() * s, cy = R() * s, a = -.85 + (R() - .5) * .5 + (R() < .15 ? 1.4 : 0), ca = Math.cos(a), sa = Math.sin(a);
      const n = 3 + Math.floor(R() * 4), len = 9 + R() * 13, sp = 2.6 + R() * 1.4, dep = .35 + R() * .35;
      for (let k = 0; k < n; k++) {
        const ox = cx - sa * (k - n / 2) * sp + (R() - .5) * 2, oy = cy + ca * (k - n / 2) * sp + (R() - .5) * 2, L = len * (.7 + R() * .5);
        for (let t = -2; t <= L + 2; t += .5) for (let w = -2; w <= 2; w += .5) {
          const px = Math.round(ox + ca * t - sa * w), py = Math.round(oy + sa * t + ca * w), X = ((px % s) + s) % s, Y = ((py % s) + s) % s, j = Y * s + X;
          const end = Math.min(1, Math.max(0, Math.min(t, L - t) / 3)), aw = Math.abs(w);
          if (aw < 1) cutB[j] = Math.max(cutB[j], end * (1 - aw * .6) * dep);   // a groove, then a little lip
          else if (aw < 1.6) lipB[j] = Math.max(lipB[j], end * .25 * dep);
        }
      }
    }
    for (let j = 0; j < s * s; j++) {
      const c_ = cutB[j], l_ = c_ > 0 ? 0 : lipB[j]; if (!c_ && !l_) continue;
      hgt[j] += -c_ * .25 + l_ * .12;
      const o = j * 4, k_ = 1 - .3 * c_ + .1 * l_; im.data[o] *= k_; im.data[o + 1] *= k_; im.data[o + 2] *= k_;
    }
    g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    return { map: t, normal: heightToNormal(hgt, s, s, 3, true) };
  }

  // ------------------------------------------------------------- terrain
  kAt(x, y) { return inb(x, y) ? this.cls[idx(x, y)] : K.STONE; }
  isWallAt(x, y) { return this.kAt(x, y) === K.WALL; }
  /* rock is only where the hero has seen stone (or off the map). Unknown squares stay open, so a
     corridor you haven't reached yet doesn't look like a dead end. */
  isRock(x, y) { if (!inb(x, y)) return true; const i = idx(x, y); return this.cls[i] === K.STONE && this.seenStone[i] === 1; }
  /* what darkens the floor's edges: walls and seen rock, never the unknown */
  isSolid(x, y) { return !inb(x, y) || this.isWallAt(x, y) || this.isRock(x, y); }
  floorish(x, y) { const k = this.kAt(x, y); return k >= 2 && k !== 255; }
  /* walls on the camera's side of a room are drawn low, so you can see in */
  lowWall(x, y) {
    const fl = (xx, yy) => { const k = this.kAt(xx, yy); return k >= 2 && k !== K.CORR && k !== 255; };
    if (fl(x, y - 1)) return true;
    const t = this.typ[idx(x, y)];
    if (t === TYP.VWALL || t === TYP.TLWALL || t === TYP.TRWALL || t === 14) return false;
    return fl(x - 1, y - 1) || fl(x + 1, y - 1);
  }
  /* features that stand proud of a wall: corners and door jambs */
  bumpAt(cx, cy) {
    if (!this.isWallAt(cx, cy)) return null;
    const t = this.typ[idx(cx, cy)];
    if (t >= 3 && t <= 11) return [.17, .62];
    for (const [dx, dy] of ORTHO) if (this.kAt(cx + dx, cy + dy) === K.DOOR) return [.1, .5];
    return null;
  }
  /* the top of a wall: one continuous, broken line, never a row of identical blocks */
  wallTop(wx, wz, low, built, bare) {   // bare: without the corners and jambs standing proud (they follow what's seen)
    if (this.surf) return this.surfTop(wx, wz, low);
    const kept = (this.care || 0) > .5; if (kept) built = true;   // the kept levels (depth.js): walls looked after, tops whole
    const n = fbm2(wx * .5 + 3, wz * .5 + 7, 3), ru = built ? 0 : this.ruin || 0;
    const crumble = sm(Math.min(1, Math.max(0, (n - .54 + .16 * ru) / (.18 - .04 * ru)))) * (built ? .1 : 1);   // a town's houses are kept up
    const brick = h3(Math.floor(wx / .4), Math.floor(wz / .4), 21), brick2 = h3(Math.floor(wx / .4 + .5), Math.floor(wz / .4 + .5), 23);
    let h = low ? .34 : this.wallFull || 1.15;   // (wallFull: the first level's walls stand a fifth taller, depth.js)
    h -= crumble * (low ? .1 + .06 * ru : .46 + .34 * ru);   // in the Mines whole stretches have come down to a third
    if (!kept && brick > .7 - .22 * ru) h -= (low ? .05 : .11 + .1 * ru) * (built ? .3 : 1);   // and stones are gone from the top course
    if (!kept && brick2 > .86 - .2 * ru) h -= low ? .04 : .08 + .08 * ru;
    if (ru) { const b3 = h3(Math.floor(wx / .27 + .3), Math.floor(wz / .27 + .6), 25); if (b3 > 1 - .25 * ru) h -= low ? .04 : .09; }
    const fx = Math.floor(wx), fz = Math.floor(wz);
    if (!bare) for (let cy = fz - 1; cy <= fz + 1; cy++) for (let cx = fx - 1; cx <= fx + 1; cx++) {
      const b = this.bumpAt(cx, cy); if (!b) continue;
      const d = Math.max(Math.abs(wx - cx - .5), Math.abs(wz - cy - .5));
      if (d < b[1]) h += b[0] * sm(1 - d / b[1]) * (low ? .6 : 1);
    }
    return h;
  }

  /* a town's layout from the engine (patch 0016): which squares are streets, inside a building, its walls
     and its doors. Worked out from the level as it is, so it's the same from the first look and nothing changes
     as the town is explored; it only ever dresses squares the hero sees. Read on arriving, then now and then
     (a wall dug through, a door broken). */
  readTown() {
    const M = this.M, nb = new Uint8Array(N);
    let n = 0;
    if (M && typeof M._sdnethack_town === "function") {
      this.townPtr ||= M._malloc(N);
      n = M._sdnethack_town(this.townPtr);
      if (n) for (let i = 0; i < N; i++) nb[i] = M.getValue(this.townPtr + i, "i8");
    }
    this.townSacked = n < 0;   // Orcish Town: what houses still stand have lost their shutters
    const old = this.town;
    for (let i = 0; i < N; i++) if ((old ? old[i] : 0) !== nb[i]) { this.markDirtyAround(i % W, (i / W) | 0); this.propsDirty = true; }   // (a town's fountains are wells)
    this.town = nb;
  }

  /* the level's layout from the engine (patch 0034): each square's type as the level is, secrets kept (a secret
     corridor reads as stone, a secret door as wall). Dressing that's placed by what's round it (a timber across a
     tunnel, a mark on a wall near a door) asks this instead of the hero's map, so it's decided once and never moves
     as more comes into view. Only squares already shown are dressed. Read with the town's layout */
  readLayout() {
    const M = this.M;
    if (!(M && typeof M._sdnethack_layout === "function")) { this.lay = null; return; }
    this.layPtr ||= M._malloc(N);
    if (!M._sdnethack_layout(this.layPtr)) { this.lay = null; return; }
    const nb = new Uint8Array(N), old = this.lay; for (let i = 0; i < N; i++) nb[i] = M.getValue(this.layPtr + i, "i8") & 255;
    if (old && old.ledger === this.ledger) for (let i = 0; i < N; i++) if (old[i] !== nb[i]) this.markDirtyAround(i % W, (i / W) | 0);   // dug through, a wall fallen
    nb.ledger = this.ledger; this.lay = nb;
    /* a new level's layout: the plants' habitat reads it (the window wells), and on arrival it was worked out a moment
       before the layout came, so the first chunks grew without the windows' light and the plants popped in at the
       first pause, steps later. Worked out again now, before anything is built */
    if ((!old || old.ledger !== this.ledger) && this.habitat) this.updateHabitat();
  }
  /* the layout's answers, falling back to the hero's map where there's no layout (the review pages) */
  layTyp(x, y) { return inb(x, y) && this.lay ? this.lay[idx(x, y)] : -1; }
  trueRock(x, y) { const t = this.layTyp(x, y); return t < 0 ? this.isRock(x, y) : t === 0; }
  trueWall(x, y) { const t = this.layTyp(x, y); return t < 0 ? this.isWallAt(x, y) : t >= 1 && t <= 12; }
  trueCorr(x, y) { const t = this.layTyp(x, y); return t < 0 ? this.kAt(x, y) === K.CORR : t === 24; }
  trueDoor(x, y) { const t = this.layTyp(x, y); return t < 0 ? this.kAt(x, y) === K.DOOR : t === 23; }
  trueFloorish(x, y) { const t = this.layTyp(x, y); return t < 0 ? this.floorish(x, y) : t === 13 || t >= 16; }   // as floorish: anything not rock or wall
  trueOpen(x, y) { const t = this.layTyp(x, y); return t < 0 ? this.floorish(x, y) : t >= 16 && t !== 21; }   // not rock, wall or tree (lava walls aren't open)
  trueRoom(x, y) { const t = this.layTyp(x, y); return t < 0 ? [K.ROOM, K.FEAT, K.FOUNT].includes(this.kAt(x, y)) : t >= 25 && t <= 32; }   // floor, stairs, furniture
  /* the walls' set-back (WALL_INSET): only where they're kept (Dlvl 1-2, the white walls) */
  wallIns() { return (this.care || 0) > .5 && !this.soko ? WALL_INSET : 0; }
  /* where a wall's corner point (grid point px, pz) goes: back from the room squares that touch it, on whichever
     axes they lie (a straight run: straight back; a room's inside corner: back on both, mitred; a doorway's jamb:
     only back from the room, the jamb itself staying put). Rooms only, not doorways or corridors, and from the
     layout, so a wall never moves as more of the room is seen. Cached for the layout */
  insetCorner(px, pz) {
    const I = this.wallIns(); if (!I) return ZERO2;
    const key = this.lay ? px * 64 + pz : -1;
    if (this.lay && this.insC?.lay === this.lay && this.insC.I === I) { const v = this.insC.m.get(key); if (v) return v; }
    else if (this.lay) this.insC = { lay: this.lay, I, m: new Map() };
    let sx = 0, sz = 0;
    if (this.trueRoom(px, pz)) { sx++; sz++; } if (this.trueRoom(px - 1, pz)) { sx--; sz++; }
    if (this.trueRoom(px, pz - 1)) { sx++; sz--; } if (this.trueRoom(px - 1, pz - 1)) { sx--; sz--; }
    const v = [-Math.sign(sx) * I, -Math.sign(sz) * I];
    if (this.lay) this.insC.m.set(key, v);
    return v;
  }
  /* the set-back at (u, v) in wall square (x, y): its four corners' (insetCorner), blended across the square, so
     the face goes straight back and the stone behind it gives way evenly (never folds) */
  insetAt(x, y, u, v) {
    if (!this.wallIns()) return ZERO2;
    const a = this.insetCorner(x, y), b = this.insetCorner(x + 1, y), c = this.insetCorner(x, y + 1), d = this.insetCorner(x + 1, y + 1);
    return [(a[0] * (1 - u) + b[0] * u) * (1 - v) + (c[0] * (1 - u) + d[0] * u) * v, (a[1] * (1 - u) + b[1] * u) * (1 - v) + (c[1] * (1 - u) + d[1] * u) * v];
  }
  /* lowWall, from the layout: a wall with floor to its north (the camera's side of a room) is drawn low */
  trueLowWall(x, y) {
    if (!this.lay) return this.lowWall(x, y);
    const fl = (xx, yy) => { const t = this.layTyp(xx, yy); return t === 13 || (t >= 16 && t !== 24); };
    if (fl(x, y - 1)) return true;
    const t = this.layTyp(x, y);
    if (t === 1 || t === 10 || t === 11) return false;
    return fl(x - 1, y - 1) || fl(x + 1, y - 1);
  }
  trueStairs(x, y) { const t = this.layTyp(x, y); return t < 0 ? this.typ[idx(x, y)] === TYP.STAIRS && this.cls[idx(x, y)] === K.FEAT : t === TYP.STAIRS || t === TYP.LADDER; }

  markDirtyAround(x, y) {
    for (const c of this.chunks) if (x >= c.x0 - 2 && x < c.x1 + 2 && y >= c.y0 - 2 && y < c.y1 + 2) c.dirty = true;
    // and the bounce light round it is baked again. Not for rock nobody has seen (a new level's first look at the map
    // reads every square as changed: that queued every probe on the level, seconds of baking after each arrival);
    // rock that comes into sight is marked then (poll: seenStone)
    const i = y * W + x;
    if (this.cls[i] !== K.STONE || this.seenStone[i] || this.stoneSeen?.[i]) touchBounce(this, x, y);
  }

  /* where water comes through: a few seeps per level, patches a few squares across, from a noise field of the
     level's own (levelSeed). Plants gather at them near the surface; deeper, water runs down the walls there
     (grime.js), and spiders keep away from them */
  seep(wx, wz) {
    const o = (levelSeed % 997) * .61;
    return sm(Math.min(1, Math.max(0, (fbm2(wx * .21 + o, wz * .21 - o * .7, 3) - .57) / .12)));
  }
  /* how well things grow on a square: plants need light and water together. Light: a lit room (NetHack's own,
     remembered), and on the first two levels the daylight down the up stairs. Water: a fountain, pool, moat or
     sink within a few squares, or a seep. Lit and wet is lush; lit and dry, a few tufts; dark and wet, only moss;
     dark and dry, nothing. Read smoothly between squares (habAt), so there's no square's edge in it */
  updateHabitat() {
    const hab = this.habitat ||= new Float32Array(N), wet = [], up = [], shallow = !!this.growth?.surface, wells = this.base ? wellsFor(this, cellRng) : [];
    for (let i = 0; i < N; i++) {
      const k = this.cls[i];
      if (k === K.FOUNT || k === K.POOL || k === K.FEAT && this.typ[i] === TYP.SINK) wet.push([i % W + .5, ((i / W) | 0) + .5]);
      if (k === K.FEAT && (this.typ[i] === TYP.STAIRS || this.typ[i] === TYP.LADDER) && this.way[i] === 1) up.push([i % W + .5, ((i / W) | 0) + .5]);
    }
    for (let i = 0; i < N; i++) {
      const x = i % W + .5, y = ((i / W) | 0) + .5;
      let L = this.litEver?.[i] ? 1 - .75 * (this.care || 0) : 0, Wt = this.seep(x, y);   // (kept levels: weeded, but for what grows in the windows' light)
      if (shallow) for (const [ux, uy] of up) L = Math.max(L, 1 - Math.hypot(x - ux, y - uy) / 4);
      for (const [wx, wy] of wet) Wt = Math.max(Wt, 1 - Math.hypot(x - wx, y - wy) / 3.5);
      // a window well (basement.js wellsFor): daylight, and the rain that comes down it, along the wall below and
      // out across the floor where its light falls
      for (const w of wells) { const d = Math.hypot((x - w.a) * .8, y - (w.y + 1.6)); L = Math.max(L, 1 - d / 3.2); Wt = Math.max(Wt, .75 * (1 - Math.hypot(x - w.a, y - w.y - .6) / 2.6)); }
      const dry = shallow ? .55 : .3;   // near the surface rain finds its way down everywhere, a little
      hab[i] = L > 0 ? L * (dry + (1 - dry) * Wt) + (1 - L) * .4 * Wt : .4 * Wt;
    }
    for (const c of this.chunks) {
      let sig = "";
      for (let y = c.y0 - 2; y < c.y1 + 2; y++) for (let x = c.x0 - 2; x < c.x1 + 2; x++) sig += inb(x, y) ? Math.round(hab[idx(x, y)] * 7) : 0;
      // (that only moves moss and plants a little: rebuilt once the hero stands still, not mid-step. See rebuildChunks)
      if (sig !== c.habSig) { if (c.habSig !== undefined) c.habDirty = true; c.habSig = sig; }
    }
  }
  habAt(wx, wz) {
    const hab = this.habitat; if (!hab) return 1;
    const fx = wx - .5, fz = wz - .5, x0 = Math.floor(fx), z0 = Math.floor(fz), u = fx - x0, v = fz - z0;
    const H = (x, z) => inb(x, z) ? hab[idx(x, z)] : 0;
    return (H(x0, z0) * (1 - u) + H(x0 + 1, z0) * u) * (1 - v) + (H(x0, z0 + 1) * (1 - u) + H(x0 + 1, z0 + 1) * u) * v;
  }

  /* a room's floor wears where people cross it: between its doors, and to its stairs, altar, throne or fountain.
     Only what the hero knows: doors they've seen (a secret door is wall until found) and features they've seen.
     Each room's places are joined by the shortest tree, so four doors give three paths, not six. Not in Sokoban's
     garden nor a town. The chunks a path reaches rebuild their floors when what reaches them changes */
  updateWear() {
    const segs = [];
    if (!this.soko && !(this.town && this.town.some((v) => v))) {
      const room = (i) => { const k = this.cls[i]; return k === K.ROOM || k === K.FEAT || k === K.FOUNT; };
      const goal = (i) => this.cls[i] === K.FOUNT || this.cls[i] === K.FEAT && [TYP.STAIRS, TYP.LADDER, TYP.ALTAR, TYP.THRONE].includes(this.typ[i]);
      const seen = new Uint8Array(N);
      for (let i0 = 0; i0 < N; i0++) {
        if (seen[i0] || !room(i0)) continue;
        const st = [i0], ends = new Map(); seen[i0] = 1; let size = 0;
        while (st.length) {
          const i = st.pop(), x = i % W, y = (i / W) | 0; size++;
          if (goal(i)) ends.set(i, [x + .5, y + .5]);
          for (const [dx, dy] of ORTHO) {
            if (!inb(x + dx, y + dy)) continue; const j = idx(x + dx, y + dy);
            if (this.cls[j] === K.DOOR) ends.set(j, [x + dx + .5, y + dy + .5]);
            else if (!seen[j] && room(j)) { seen[j] = 1; st.push(j); }
          }
        }
        const P = [...ends.values()]; if (P.length < 2 || size < 6) continue;
        const inT = [0], out = P.map((_, q) => q).slice(1);
        while (out.length) {
          let best = 1e9, bi = 0, bo = 0;
          for (const a of inT) for (let o = 0; o < out.length; o++) { const d = Math.hypot(P[a][0] - P[out[o]][0], P[a][1] - P[out[o]][1]); if (d < best) { best = d; bi = a; bo = o; } }
          const bq = out.splice(bo, 1)[0]; inT.push(bq); segs.push([P[bi][0], P[bi][1], P[bq][0], P[bq][1]]);
        }
      }
    }
    this.wearSegs = segs;
    for (const c of this.chunks) {
      const mine = segs.filter((g) => Math.max(g[0], g[2]) > c.x0 - 1.2 && Math.min(g[0], g[2]) < c.x1 + 1.2 && Math.max(g[1], g[3]) > c.y0 - 1.2 && Math.min(g[1], g[3]) < c.y1 + 1.2);
      const sig = mine.map((g) => g.join(",")).join(";");
      if (sig !== (c.wearSig || "")) { c.wearSig = sig; c.wear = mine; c.dirty = true; }
    }
  }

  /* all: the floor too (a new level); a rebuild keeps the floor for buildFloorChunk to reuse if nothing it
     reads has changed */
  disposeChunk(c, all = true) {
    if (all) { this.floorJobs?.delete(c); this.dropFloor(c); }
    if (!c.group) return;
    this.levelRoot.remove(c.group);
    c.group.traverse((o) => { if (o.geometry && o !== c.floor?.mesh) o.geometry.dispose(); });
    for (const r of c.own) r.dispose();
    c.own = []; c.group = null; c.fixtures = [];
  }

  buildChunk(c) {
    this.disposeChunk(c, false);
    c.dirty = false; c.habDirty = false; c.floraDirty = false;
    const g = new THREE.Group();
    let any = false;
    for (let y = c.y0; y < c.y1 && !any; y++) for (let x = c.x0; x < c.x1; x++) if (this.cls[idx(x, y)] !== K.STONE) { any = true; break; }
    // rock can rise in a chunk with no known squares if a corridor runs along its edge
    if (!any) for (let y = c.y0 - 2; y < c.y1 + 2 && !any; y++) for (let x = c.x0 - 2; x < c.x1 + 2; x++) if (this.floorish(x, y)) { any = true; break; }
    if (!any) { this.disposeChunk(c); return; }   // nothing known here any more (amnesia): the kept floor goes too
    this.buildFloorChunk(c, g);
    this.buildWallChunk(c, g);
    this.buildRockChunk(c, g);
    this.buildLiquidChunk(c, g);
    buildFloraChunk(this, c, g, cellRng, K);
    c.fixtures = [];
    if (this.base) buildBasementChunk(this, c, g, cellRng, K, TYP);
    buildFixtureChunk(this, c, g, cellRng, K);
    buildTunnelChunk(this, c, g, cellRng, K);
    buildGrimeChunk(this, c, g, cellRng, K);   // after the torches: a cobweb doesn't last by a flame
    if (this.surf) buildRuinChunk(this, c, g);   // the way in's ruin: its columns and arches
    buildValleyChunk(this, c, g, cellRng, K, levelSeed);   // the Valley's dead (hell.js)
    c.group = g; this.levelRoot.add(g);
  }

  /* ---------------- floor: one continuous surface, not tiles ---------------- */
  buildFloorChunk(c, group) {
    const { x0, y0, x1, y1 } = c;
    let anyFloor = false;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (this.floorish(x, y)) anyFloor = true;
    // (a set-back wall, wallIns: the room's floor runs on to its foot, here even if the room is in the next chunk)
    if (!anyFloor && this.wallIns()) for (let y = y0; y < y1 && !anyFloor; y++) for (let x = x0; x < x1; x++) if (this.isWallAt(x, y) && D8.some(([dx, dy]) => this.trueRoom(x + dx, y + dy) && this.floorish(x + dx, y + dy))) { anyFloor = true; break; }
    /* everything the floor reads: each square's kind and whether it's open, one square round the chunk (the
       shading at its edges), fountains two out, the town's paving, the plants' state. The same as last time
       (the chunk was rebuilt for rock or a wall a square or two off): the floor it made is reused, as it was */
    let key = "";
    if (anyFloor) {
      const kk = [], gw = this.growth, sp = [];
      for (let y = y0 - 2; y < y1 + 2; y++) for (let x = x0 - 2; x < x1 + 2; x++) {
        const edge = y < y0 - 1 || y > y1 || x < x0 - 1 || x > x1;
        if (inb(x, y)) { const ty = this.typ[idx(x, y)]; if (ty === TYP.ALTAR || ty === TYP.THRONE || ty === TYP.GRAVE) sp.push(x + ":" + y + ":" + ty); }
        if (edge) { kk.push(this.kAt(x, y) === K.FOUNT ? 1 : 0); continue; }
        kk.push(this.kAt(x, y), this.isSolid(x, y) ? 1 : 0, this.town && inb(x, y) ? this.town[idx(x, y)] || 0 : 0);
      }
      key = kk.join(",") + (this.surf ? "|S" : "") + "|" + (gw ? gw.life + "/" + gw.dead : "") + "|" + this.ruin + "|" + !!this.soko + "|" + !!this.delphi + "|" + !!this.base + "|" + (this.care || 0) + "|" + (this.strataU?.value.x.toFixed(2) || 0) + "/" + (this.strataU?.value.y.toFixed(2) || 0) + (this.hell?.valley ? "V" : "") + "|" + sp.join(";") + "|" + (this.wallIns() && this.lay ? "L" : "") + "|" + (c.wearSig || "") + "|" + (gw && (gw.life > 0 || gw.dead > 0) ? c.habSig || "" : "");   // (which fountain it is: fountKind; the worn paths: updateWear)
    }
    const jobs = this.floorJobs ||= new Map();
    const fine = () => { if (c.floor?.lo) { const j = jobs.get(c); if (!j || j.key !== key) jobs.set(c, { key, it: this.paintFloor(c, key) }); } else jobs.delete(c); };   // (a quick floor: its fine one on its way)
    if (c.floor && c.floor.key === key && key) { fine(); group.add(c.floor.mesh); c.floorMat = c.floor.mesh.material; this.footSet(); return; }
    /* only the plants' habitat changed (light found nearby): that only tints the moss, so retint those pixels of the
       floor already painted rather than paint it again (a full floor is 20-60ms, which was a hitch on a step) */
    const base = (s) => s.slice(0, s.lastIndexOf("|"));
    if (c.floor?.moss && key && base(c.floor.key) === base(key)) {
      const { idx: mi, rgb, ml, cv } = c.floor.moss, CP = c.floor.cp, gro = this.growth, cw = cv.width, ctx = cv.getContext("2d"), img = ctx.getImageData(0, 0, cw, cv.height), d = img.data;
      for (let q = 0; q < mi.length; q++) {
        const p = mi[q], wx = x0 + (p % cw + .5) / CP, wz = y0 + (((p / cw) | 0) + .5) / CP, mL = ml[q];
        const hb = Math.min(1, this.habAt(wx, wz) * 1.4), tt = mossTint(gro, mL * hb, mL * .8 * hb);
        d[p * 4] = Math.min(255, rgb[q * 3] * tt[0]); d[p * 4 + 1] = Math.min(255, rgb[q * 3 + 1] * tt[1]); d[p * 4 + 2] = Math.min(255, rgb[q * 3 + 2] * tt[2]);
      }
      ctx.putImageData(img, 0, 0); c.floor.res[0].needsUpdate = true; c.floor.key = key; fine();
      group.add(c.floor.mesh); c.floorMat = c.floor.mesh.material; return;
    }
    if (!anyFloor) { jobs.delete(c); this.dropFloor(c); return; }
    /* a floor already showing whose squares changed (one more seen as you walk): keep showing it, and paint the new
       one a slice a frame (rebuildChunks), swapping it in when done. Painted at once it took 20-60ms, a hitch on
       every step that showed a square. A chunk's first floor, and a level's first build, are painted at once */
    if (c.floor && this.builtOnce) {
      group.add(c.floor.mesh); c.floorMat = c.floor.mesh.material;
      const j = jobs.get(c); if (!j || j.key !== key) jobs.set(c, { key, it: this.paintFloor(c, key) });
      return;
    }
    jobs.delete(c); this.dropFloor(c);
    const it = this.paintFloor(c, key, this.builtOnce ? FLOOR_PX_STEP : FLOOR_PX_FAST); let r; while (!(r = it.next()).done);
    this.installFloor(c, r.value, group);
    fine();
  }
  dropFloor(c) { if (c.floor) { c.floor.mesh.parent?.remove(c.floor.mesh); c.floor.mesh.geometry.dispose(); for (const r of c.floor.res) r.dispose(); c.floor = null; c.floorMat = null; } }
  installFloor(c, f, group = c.group) { if (c.floor !== f) this.dropFloor(c); c.floor = f; c.floorMat = f.mesh.material; group?.add(f.mesh); this.footSet(); }
  /* every few frames, a slice of the floors waiting to be painted (buildFloorChunk), nearest first */
  pumpFloors(budget) {
    if (!this.floorJobs?.size) return;
    const t0 = performance.now(), ux = this.ux + .5, uy = this.uy + .5;
    const q = [...this.floorJobs].sort(([a], [b]) => Math.hypot((a.x0 + a.x1) / 2 - ux, (a.y0 + a.y1) / 2 - uy) - Math.hypot((b.x0 + b.x1) / 2 - ux, (b.y0 + b.y1) / 2 - uy));
    for (const [c, j] of q) {
      while (performance.now() - t0 < budget) { const r = j.it.next(); if (r.done) { this.floorJobs.delete(c); this.installFloor(c, r.value); break; } }
      if (performance.now() - t0 >= budget) return;
    }
  }
  /* the floor's painting, a slice of rows at a time (a generator): returns what installFloor puts in place */
  *paintFloor(c, key, CP = FLOOR_PX) {
    const footAcc = [0, 0, 0, 0];   // this chunk's tunnel sides (rockFootU, footSet)
    const { x0, y0, x1, y1 } = c, SLICE = Math.round(16 * 32 / CP);   // (rows a slice: about the same work a slice whatever the size)
    const cw = (x1 - x0) * CP, ch = (y1 - y0) * CP, mw = cw + 2, mh = ch + 2;
    const cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
    const ctx = cv.getContext("2d"), img = ctx.createImageData(cw, ch), d = img.data;
    const fh = new Float32Array(mw * mh).fill(.5), rg = new Uint8Array(cw * ch).fill(235);
    const mIdx = [], mRgb = [], mL_ = [];   // the moss pixels, untinted, for a retint (above)
    /* the fountains near enough to wet this chunk's floor: what they spill gathers in the floor's own hollows,
       as more of the puddles found everywhere (below), mostly out of a spring's worn notch */
    const founts = [], specials = [], care = this.care || 0, deep = this.strataU?.value.x || 0, hell = this.strataU?.value.y || 0;
    for (let y = y0 - 2; y < y1 + 2; y++) for (let x = x0 - 2; x < x1 + 2; x++) {
      if (this.kAt(x, y) === K.FOUNT) {
        const kind = this.fountKind(idx(x, y)), [amt, rSpill, rElse] = FOUNT_WET[kind], spills = rSpill !== rElse;
        const a = spills ? springNotch(this, x, y, cellRng(x, y, 67)) : 0;
        founts.push([x + .5, y + .5, amt, rSpill, rElse, Math.cos(a), Math.sin(a), spills]);
      }
      if (inb(x, y)) {
        const ty = this.typ[idx(x, y)];
        if (ty === TYP.ALTAR || ty === TYP.THRONE || ty === TYP.GRAVE) specials.push([x + .5, y + .5, ty === TYP.ALTAR ? 1 : ty === TYP.THRONE ? 2 : 3]);
      }
    }
    // open or not, per square: looked up once for the chunk and its border (the shading below asks for every pixel)
    const SB = 2, sw = x1 - x0 + 2 * SB, open = new Uint8Array(sw * (y1 - y0 + 2 * SB));
    for (let y = y0 - SB; y < y1 + SB; y++) for (let x = x0 - SB; x < x1 + SB; x++) open[(y - y0 + SB) * sw + (x - x0 + SB)] = this.isSolid(x, y) ? 0 : 1;
    const fl = (x, y) => open[(y - y0 + SB) * sw + (x - x0 + SB)] === 1;
    const gro = this.growth && (this.growth.life > 0 || this.growth.dead > 0) ? this.growth : null;
    /* a corridor is a path: the line feet take through each square runs to the middle of every side it opens onto
       (cutting a corner only where neither side runs that way), packed and a little lower, grit kicked to the edges */
    const walkK = (x, y) => { const k = this.kAt(x, y); if (this.surf && inb(x, y) && this.surf.S.ground[idx(x, y)]) return false; return k === K.CORR || k === K.DOOR || k === K.ROOM || k === K.FEAT || k === K.FOUNT || k === K.ICE; };
    const cmask = new Map(), corrMask = (x, y) => {
      const q = x * 512 + y; let m = cmask.get(q); if (m !== undefined) return m;
      m = 0; for (let b = 0; b < 8; b++) { const [dx, dy] = D8[b]; if (!walkK(x + dx, y + dy)) continue;
        if (b >= 4 && (walkK(x + dx, y) || walkK(x, y + dy))) continue; m |= 1 << b; }
      cmask.set(q, m); return m;
    };
    const wear = c.wear || [];   // the worn paths across rooms that reach this chunk (updateWear)
    /* a town (patch 0016): its streets are cobbled, the paving giving out raggedly into the cave floor; inside
       a house the floor is boards */
    const town = this.town && this.town.some((v) => v) ? this.town : null;
    const paved = (x, y) => { if (!inb(x, y)) return 0; const t = town[idx(x, y)]; return t === 1 || t === 3 || t === 4 ? 1 : 0; };
    const street = (wx, wz) => {
      const fx = wx - .5, fz = wz - .5, x0_ = Math.floor(fx), z0_ = Math.floor(fz), u = sm(fx - x0_), v = sm(fz - z0_);
      const a = paved(x0_, z0_), b = paved(x0_ + 1, z0_), c = paved(x0_, z0_ + 1), d = paved(x0_ + 1, z0_ + 1);
      const m = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
      return sm(Math.min(1, Math.max(0, (m + (fbm2(wx * 2.6 + 9, wz * 2.6 + 4, 3) - .5) * .7 - .4) / .2)));
    };
    /* kept levels: the walls stand back from the rooms (WALL_INSET), and the room's floor runs on to their foot: a
       wall square's pixels within the set-back of a room beside it (or, at a room's inside corner, diagonally) are
       that room's floor. Only where that floor is known */
    const INS = this.wallIns();
    const freedOf = (wx, wz, x, y) => {
      for (const [dx, dy] of ORTHO) {
        const qx = x + dx, qy = y + dy; if (!this.trueRoom(qx, qy) || !this.floorish(qx, qy)) continue;
        if ((dx > 0 ? qx - wx : dx < 0 ? wx - qx - 1 : dy > 0 ? qy - wz : wz - qy - 1) < INS) return [qx, qy];
      }
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const qx = x + dx, qy = y + dy; if (!this.trueRoom(qx, qy) || !this.floorish(qx, qy)) continue;
        const cpx = dx > 0 ? x + 1 : x, cpz = dy > 0 ? y + 1 : y, c = this.insetCorner(cpx, cpz);
        if (c[0] && c[1] && Math.abs(wx - cpx) < INS && Math.abs(wz - cpz) < INS) return [qx, qy];
      }
      return null;
    };
    const eI = (xx, yy, rx, ry) => INS && this.isWallAt(xx, yy) && this.trueRoom(rx, ry) ? INS : 0;   // how far back that wall's face stands
    /* the floor's slow noise (the warps of slab rows and paths, the grime, puddles, moss patches, worn paths, the
       plants' light) on a coarse grid, GS points a square, blended per pixel: it changes over a quarter square or
       more, so the picture is the same, and painting costs about half (2026-12-16, for FLOOR_PX 48). The fine noise,
       the seams, cracks and pebbles stay per pixel */
    const GS = 12, gx0 = x0 - 2 / GS, gz0 = y0 - 2 / GS, GW = (x1 - x0) * GS + 5, GH = (y1 - y0) * GS + 5;   // (a point beyond the pixels' own margin)
    const grid0 = (f) => { const a = new Float32Array(GW * GH); for (let j = 0, q = 0; j < GH; j++) { const z = gz0 + j / GS; for (let i = 0; i < GW; i++, q++) a[q] = f(gx0 + i / GS, z); } return a; };
    const grid = (f) => { let a = null; return () => a || (a = grid0(f)); };   // (made the first time a pixel asks)
    const gRW1 = grid((x, z) => fbm2(x * 1.7 + 5, z * 1.7, 2)), gRW2 = grid((x, z) => fbm2(x * 1.7, z * 1.7 + 9, 2));
    const gCW1 = grid((x, z) => fbm2(x * 1.3 + 2, z * 1.3 + 5, 2)), gCW2 = grid((x, z) => fbm2(x * 1.3 + 8, z * 1.3 + 1, 2));
    const gMac = grid((x, z) => fbm2(x * .27 + 31, z * .27 + 17, 3)), gMacB = grid((x, z) => fbm2(x * .5, z * .5 + 40, 2)), gWet = grid((x, z) => fbm2(x * .42 + 71, z * .42 + 3, 3));
    const gFW = founts.length ? grid((x, z) => fbm2(x * 1.25 + 19, z * 1.25 + 41, 2)) : null, gFV = founts.length ? grid((x, z) => vn2(x * 1.7 + 5, z * 1.7 + 9)) : null;
    const gWear = wear.length ? grid((x, z) => {
      const qx = x + (fbm2(x * 1.1 + 7, z * 1.1, 2) - .5) * .34, qz = z + (fbm2(x * 1.1, z * 1.1 + 13, 2) - .5) * .34;
      let dw = 9; for (const g of wear) dw = Math.min(dw, segDist(qx, qz, g[0], g[1], g[2], g[3]));
      return (1 - sm(Math.min(1, dw / (.24 + .14 * vn2(x * .9 + 3, z * .9))))) * .85;
    }) : null;
    const gPatch = gro ? grid((x, z) => fbm2(x * 1.1 + 13, z * 1.1 + 5, 3)) : null, gHab = gro ? grid((x, z) => this.habAt(x, z)) : null;
    let go = 0, g00 = 0, g10 = 0, g01 = 0, g11 = 0;
    const G = (g) => { const a = g(); return a[go] * g00 + a[go + 1] * g10 + a[go + GW] * g01 + a[go + GW + 1] * g11; };
    /* each square's walls round it, looked up once (the shading at their foot asks for every pixel): bits 0-7 open
       W E N S NW NE SW SE, and how far back each side's wall face stands */
    const QW = x1 - x0 + 6, sqI = new Map(), sqOf = (x, y) => {
      const key = (y - y0 + 3) * QW + (x - x0 + 3); let q = sqI.get(key); if (q) return q;
      const m = (fl(x - 1, y) ? 1 : 0) | (fl(x + 1, y) ? 2 : 0) | (fl(x, y - 1) ? 4 : 0) | (fl(x, y + 1) ? 8 : 0) | (fl(x - 1, y - 1) ? 16 : 0) | (fl(x + 1, y - 1) ? 32 : 0) | (fl(x - 1, y + 1) ? 64 : 0) | (fl(x + 1, y + 1) ? 128 : 0);
      q = { m, e: [m & 1 ? 0 : eI(x - 1, y, x, y), m & 2 ? 0 : eI(x + 1, y, x, y), m & 4 ? 0 : eI(x, y - 1, x, y), m & 8 ? 0 : eI(x, y + 1, x, y)] };
      sqI.set(key, q); return q;
    };
    /* lava beside (known): the stone at its edge baked, dark and cracked, a ragged band of it */
    let lavaNear = false;
    for (let y = y0 - 1; y <= y1 && !lavaNear; y++) for (let x = x0 - 1; x <= x1; x++) if (this.kAt(x, y) === K.LAVA) { lavaNear = true; break; }
    const lavaSq = new Map(), lavaD = (wx, wz, cx, cy) => {
      const key = cy * W + cx; let has = lavaSq.get(key);
      if (has === undefined) { has = false; for (let qy = cy - 1; qy <= cy + 1 && !has; qy++) for (let qx = cx - 1; qx <= cx + 1; qx++) if (this.kAt(qx, qy) === K.LAVA) { has = true; break; } lavaSq.set(key, has); }
      if (!has) return 9;   // (no lava beside this square: most of them)
      let d = 9;
      for (let qy = cy - 1; qy <= cy + 1; qy++) for (let qx = cx - 1; qx <= cx + 1; qx++) if (this.kAt(qx, qy) === K.LAVA) d = Math.min(d, Math.hypot(Math.max(qx - wx, 0, wx - qx - 1), Math.max(qy - wz, 0, wz - qy - 1)));
      return d;
    };
    for (let py = -1; py <= ch; py++) {
      if (py % SLICE === SLICE - 1) yield;
      const wz = y0 + (py + .5) / CP, cy0 = Math.floor(wz);
      for (let px = -1; px <= cw; px++) {
        const wx = x0 + (px + .5) / CP; let cx = Math.floor(wx), cy = cy0, k = this.kAt(cx, cy);
        if (INS && k === K.WALL) { const q = freedOf(wx, wz, cx, cy); if (q) { cx = q[0]; cy = q[1]; k = this.kAt(cx, cy); } }
        const inner = px >= 0 && py >= 0 && px < cw && py < ch, hi = (py + 1) * mw + (px + 1), i = (py * cw + px) * 4, ri = py * cw + px;
        if (!(k >= 2 && k !== 255) || k === K.POOL || k === K.LAVA) {
          if (inner) { d[i] = 4; d[i + 1] = 4; d[i + 2] = 5; d[i + 3] = 255; }
          continue;
        }
        { const gx = (wx - gx0) * GS, gz = (wz - gz0) * GS, gi = gx | 0, gj = gz | 0, fu = gx - gi, fv = gz - gj; go = gj * GW + gi; g00 = (1 - fu) * (1 - fv); g10 = fu * (1 - fv); g01 = (1 - fu) * fv; g11 = fu * fv; }
        const n = fbm2(wx * 3.1, wz * 3.1, 4), fine = vn2(wx * 22, wz * 22);
        let r, gg, b, hh, rough = 235, seamK = 1, footW = 0;
        const gnd = this.surf && (k === K.ROOM || k === K.TREE) ? this.surf.S.ground[idx(cx, cy)] || (k === K.TREE ? 2 : 0) : 0;
        if (gnd) {
          /* the way in (surface): the ground outside, under the grass. Dark loam, greener where the grass is thick, the
             last of the leaves lying in it; where a wall came down (gnd 1), its grit and chips of stone */
          const gr = fbm2(wx * 1.9 + 41, wz * 1.9 + 7, 3), gk = sm(Math.min(1, Math.max(0, (gr - .34) / .3))) * (gnd === 2 ? 1 : .55);
          const loam = .095 + n * .08 + (fine - .5) * .05;
          r = loam; gg = loam * .9; b = loam * .68;
          r += (.07 - r) * gk * .85; gg += (.115 - gg) * gk * .85; b += (.045 - b) * gk * .85;
          const lf = vn2(wx * 13 + 5, wz * 13 + 9); if (lf > .74) { const q = Math.min(1, (lf - .74) * 5); r += q * .1; gg += q * .055; b += q * .015; }   // dead leaves
          hh = .34 + n * .26 + (fine - .5) * .16 + gk * .08;
          if (gnd === 1) { const peb = vn2(wx * 10 + 3, wz * 10 + 11); if (peb > .72) { const q = (peb - .72) * 3.5; r += (.32 - r) * q; gg += (.31 - gg) * q; b += (.29 - b) * q; hh += q * .5; } }
          rough = 250;
        } else if (k === K.CORR) {
          let dP = 9;
          { const m = corrMask(cx, cy), ccx = cx + .5, ccz = cy + .5;
            const qx = wx + (G(gCW1) - .5) * .22, qz = wz + (G(gCW2) - .5) * .22;
            if (!m) dP = Math.hypot(qx - ccx, qz - ccz);
            for (let bb = 0; bb < 8; bb++) if (m & (1 << bb)) dP = Math.min(dP, segDist(qx, qz, ccx, ccz, ccx + D8[bb][0] * .5, ccz + D8[bb][1] * .5)); }
          const tk = 1 - sm(Math.min(1, Math.max(0, (dP - .07) / .25))), edge = sm(Math.min(1, Math.max(0, (dP - .2) / .2)));
          footW = dP > .38 ? 1 : 0;   // the tunnel's sides, where the rock comes down to it (rockFootU)
          let v = .17 + n * .17 + (fine - .5) * .06 * (1 - .5 * tk);
          const peb = vn2(wx * 9 + 3, wz * 9 + 11), pt = .7 + .18 * tk - .08 * edge; if (peb > pt) v += (peb - pt) * .8;
          v *= 1 - .12 * tk;
          r = v; gg = v * .9; b = v * .78;
          hh = .3 + n * .3 * (1 - .4 * tk) + (peb > pt ? (peb - pt) * 2.4 : 0) + (fine - .5) * .1 * (1 - .6 * tk) + .22 * sm(Math.min(1, dP / .5));
          rough = Math.round(255 * (.93 - .2 * tk));
          if (this.surf) { r = v * 1.02; gg = v * .86; b = v * .66; }   // the way in: a track trodden in the earth, its grit kicked to the edges
          else if (care > 0 && !this.soko) {
            /* kept levels: a pebble path down the tunnel, island-style (chochlaki), set in lime: river pebbles on end,
               light and dark, packed tight; either side of it packed lime earth. On the second level worn, pebbles out */
            const g = .062; let f1 = 9, f2 = 9, id = 0;
            const gx = Math.floor(wx / g), gz = Math.floor(wz / g);
            for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
              const qx2 = gx + ox, qz2 = gz + oz, px2 = (qx2 + .15 + .7 * h3(qx2, qz2, 131)) * g, pz2 = (qz2 + .15 + .7 * h3(qx2, qz2, 137)) * g;
              const dd = Math.hypot((wx - px2) * (1 + .5 * h3(qx2, qz2, 139)), wz - pz2);
              if (dd < f1) { f2 = f1; f1 = dd; id = h3(qx2, qz2, 141); } else if (dd < f2) f2 = dd;
            }
            const edge = sm(Math.min(1, (f2 - f1) / .016)), dome = Math.max(0, 1 - f1 / (g * .7));
            const onPath = 1 - sm(Math.min(1, Math.max(0, (dP - .26) / .06))), lost = (care < .9 || this.surf) && vn2(wx * 2.3 + 5, wz * 2.3 + 1) > (this.surf ? .6 : .62 + .3 * care) ? 1 : 0;
            const dark = id < .38, pv = (dark ? .17 + id * .12 : .44 + (id - .38) * .18) * (.55 + .45 * edge);
            const lime = this.surf ? .13 + (n - .5) * .07 + (fine - .5) * .05 : .36 + (n - .5) * .08 + (fine - .5) * .04;   // (the way in: earth either side, not lime)
            const mortar = (this.surf ? .2 : .38) + (fine - .5) * .04, pav = lost ? lime * .92 : mortar + (pv - mortar) * edge;
            const vv = lime + (pav - lime) * onPath;
            r += (vv * .99 - r) * care; gg += (vv * .97 - gg) * care; b += (vv * .92 - b) * care;
            hh += ((.3 + (lost ? 0 : .35 * dome * edge * onPath) + (n - .5) * .08) - hh) * care;
            rough = Math.round(rough + (255 * (.8 - .12 * onPath * edge) - rough) * care);
          }
        } else if (k === K.DOOR && !this.soko) {
          /* a doorway's sill: one long stone across the opening, the same stone as the floor (a paler step reads as
             something lying there), its middle worn down by every foot that went through */
          const wl = (xx, yy) => this.isWallAt(xx, yy) || this.kAt(xx, yy) === K.TREE, horiz = wl(cx - 1, cy) || wl(cx + 1, cy);
          const fa = horiz ? wx - cx : wz - cy, fc = horiz ? wz - cy : wx - cx;   // along the opening, across it
          const seam = seamK = sm(Math.min(1, Math.min(fc, 1 - fc) / .04));
          const dip = Math.sin(Math.PI * Math.min(1, Math.max(0, fa))) ** 1.5 * Math.sin(Math.PI * Math.min(1, Math.max(0, fc))) ** .7;
          const v = (.31 + h3(cx, cy, 9) * .06 + (n - .5) * .11 + (fine - .5) * .04) * (.42 + .58 * seam) * (1 - .05 * dip);
          hh = .22 + .55 * seam + (n - .5) * .12 + (fine - .5) * .05 * (1 - dip) - .2 * dip;
          r = v; gg = v * .955; b = v * .9;
          rough = Math.round(255 * (.84 - .26 * dip));
        } else {
          const qx = wx + (G(gRW1) - .5) * .35, qz = wz + (G(gRW2) - .5) * .35;
          const sc_ = 1 + .32 * deep;
          const rowH = .74 * sc_, row = Math.floor(qz / rowH), off = h3(row, 3, 1) * .9 * sc_, slabW = (.9 + h3(row, 5, 2) * .55) * sc_;
          const col = Math.floor((qx + off) / slabW), fu = (qx + off) / slabW - col, fv = qz / rowH - row;
          const e = Math.min(Math.min(fu, 1 - fu) * slabW, Math.min(fv, 1 - fv) * rowH);
          // (kept levels, depth.js care: island paving, the joints pointed with lime, wider and white; no chips, no cracks)
          const kp = this.soko || k === K.ICE ? 0 : care;
          let seam = sm(Math.min(1, e / (.04 + .012 * kp)));
          { // a corner knocked off here and there: an angular chip, dark and low like the joint
            const cid = (fu < .5 ? 0 : 1) + (fv < .5 ? 0 : 2), cr = !kp && h3(col * 4 + cid, row, 63) > .62 ? .05 + .08 * h3(col, row * 4 + cid, 65) : 0;
            if (cr) { const dc = Math.min(fu, 1 - fu) * slabW + Math.min(fv, 1 - fv) * rowH; seam = Math.min(seam, sm(Math.min(1, Math.max(0, (dc - cr) / .03 + .5)))); }
          }
          seamK = seam;
          let v = .31 + h3(col, row, 9) * .08 * (1 - .4 * kp) + (n - .5) * .13 * (1 - .5 * kp) + (fine - .5) * .045;
          const grout = .45 + (fine - .5) * .05 + (n - .5) * .05;
          v *= (.42 + .58 * seam) * (1 - kp) + kp;
          hh = .22 + .55 * seam + (n - .5) * .2 * (1 - .5 * kp) + (fine - .5) * .07 + h3(col, row, 11) * .07 - kp * .12 * (1 - seam);
          if (!kp && Math.abs(vn2(wx * 4.3, wz * 4.3) - .5) < .012 && h3(col, row, 4) > .55) { v *= .55; hh -= .25; }
          r = v; gg = v * .955; b = v * .9;
          if (kp) { const sl = v * .95, j = (1 - seam) * kp; r = sl + (grout - sl) * j; gg = sl * .97 + (grout * .985 - sl * .97) * j; b = sl * .92 + (grout * .95 - sl * .92) * j; }   // a warm grey stone
          rough = Math.round(255 * (.78 + h3(col, row, 13) * .16 + (1 - seam) * .06));
          /* where people cross the room (updateWear), worn: smoother and a touch darker, the slabs' edges and their
             tilt worn down. Elsewhere each slab sits a little out of level, so the lamp finds an edge here and there */
          let wk = 0;
          if (wear.length && k === K.ROOM && !this.soko) {
            wk = G(gWear);
          }
          if (!this.soko) hh += ((fu - .5) * (h3(col, row, 59) - .5) + (fv - .5) * (h3(col, row, 61) - .5)) * .24 * (1 - .6 * wk);
          if (wk > 0) { r *= 1 - .07 * wk; gg *= 1 - .07 * wk; b *= 1 - .07 * wk; hh += (.5 - hh) * .3 * wk; rough = Math.round(rough - 255 * .24 * wk); }
          if ((this.ruin || this.surf) && !this.soko) { // the Mines: slabs heaved askew, and here and there one gone, bare earth and grit where it lay
            const ru = this.surf ? .5 : this.ruin;   // (the way in's ruin, too)
            hh += ((fu - .5) * (h3(col, row, 59) - .5) + (fv - .5) * (h3(col, row, 61) - .5)) * .5 * ru;
            if (h3(col, row, 57) < .08 + .22 * ru) {
              const peb = vn2(wx * 9 + 3, wz * 9 + 11);
              const ev = (.13 + n * .13 + (fine - .5) * .06 + (peb > .7 ? (peb - .7) * .6 : 0)) * (.55 + .45 * seam);
              r = ev; gg = ev * .9; b = ev * .76; hh = .08 + n * .2 + (peb > .7 ? (peb - .7) * 1.4 : 0); rough = 245; seamK = 1;
            }
          }
          if (k === K.ICE) { r *= .8; gg *= 1.02; b *= 1.25; rough = 50; hh = .5 + (hh - .5) * .3; }
          else if (this.soko) { // Sokoban: fine pale gravel, raked (the rake lines are drawn by the floor's shader, see gardenMat)
            const gr = vn2(wx * 38, wz * 38), gr2 = vn2(wx * 85 + 7, wz * 85 + 3);
            const v = .39 + (gr - .5) * .07 + (gr2 - .5) * .07 + (n - .5) * .05;
            r = v; gg = v * .985; b = v * .95; hh = .5 + (gr - .5) * .22 + (gr2 - .5) * .2; rough = 246; seamK = 1;
          } else {
            if (this.hell?.valley) { const l_ = (r + gg + b) / 3; r = (l_ * .8 + r * .2) * .9; gg = (l_ * .8 + gg * .2) * .87; b = (l_ * .8 + b * .2) * .83; }   // the Valley: grey with ash (hell.js)
            else if (hell > 0) { r *= 1 - .38 * hell; gg *= 1 - .45 * hell; b *= 1 - .46 * hell; }
            for (const [sx, sz, sk] of specials) {
              const dx_ = wx - sx, dz_ = wz - sz;
              if (sk === 1) {   // around a seen altar: subtle ceremonial border and worn polish underfoot
                const rd = Math.hypot(dx_, dz_);
                if (rd < 1.85) {
                  const ring = Math.exp(-(((rd - 1.48) / .14) ** 2)), pad = 1 - sm(Math.min(1, Math.max(0, (rd - .7) / .55)));
                  const f_ = 1 - .14 * ring + .06 * pad; r *= f_; gg *= f_; b *= f_;
                  rough = Math.round(rough * (1 - .22 * pad));
                }
              } else if (sk === 3) {   // a grave (buildGrave): the paving taken up and never put back, the earth sunk in the hole
                const qx = Math.abs(dx_) - .27 + .09, qz = Math.abs(dz_ - .1) - .39 + .09;
                const sd = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - .09 + (vn2(wx * 8 + 5, wz * 8 + 2) - .5) * .08;
                if (sd < .3) {
                  const clod = vn2(wx * 26 + 1, wz * 26 + 8), spill = sd > 0 && sd < .03 + .16 * sm(Math.max(0, vn2(wx * 6 + 3, wz * 6 + 9) * 1.6 - .5)) * vn2(wx * 13 + 7, wz * 13 + 1) * 1.4;
                  if (sd < 0 || spill) {   // bare earth, near black, clotted; lowest in the middle where it's settled
                    const ev = (.075 + n * .04 + (fine - .5) * .03 + (clod > .62 ? (clod - .62) * .2 : 0)) * (sd < 0 ? 1 : 1.15);
                    r = ev; gg = ev * .85; b = ev * .72; rough = 250; seamK = 1;
                    hh = sd < 0 ? .05 + .14 * sm(Math.min(1, Math.max(0, 1 + sd / .16))) + (clod - .5) * .1 : hh * .7 + .08;
                  } else {   // the slabs' broken edges round it: tipped down into the hole, chipped, dirt in every crack
                    const lip = 1 - sm(Math.min(1, sd / .09)), dirt = (1 - sm(Math.min(1, sd / .3))) * (.5 + .5 * clod);
                    const f_ = (1 - .45 * lip) * (1 - .3 * dirt); r *= f_; gg *= f_ * .97; b *= f_ * .92;
                    hh -= .2 * lip; seamK *= 1 - .6 * lip;
                  }
                }
              } else if (dz_ > -.6 && dz_ < 2.4 && Math.abs(dx_) < .9) {   // before a seen throne: a worn stone runner
                const ed = Math.abs(Math.abs(dx_) - .68), br = Math.exp(-((ed / .08) ** 2)) * (1 - sm(Math.min(1, Math.max(0, (dz_ - 1.7) / .6))));
                const cen = (1 - sm(Math.min(1, Math.max(0, (Math.abs(dx_) - .42) / .24)))) * (1 - sm(Math.min(1, Math.max(0, (dz_ - 1.7) / .6))));
                r *= 1 - .16 * br - .06 * cen; gg *= 1 - .16 * br - .06 * cen; b *= 1 - .16 * br - .06 * cen;
                rough = Math.round(rough * (1 - .18 * cen));
              }
            }
          }
        }
        let cobK = 0;
        if (town && k !== K.ICE) {
          const tl = town[idx(cx, cy)];
          if (tl === 2) { // boards, running east-west, every one its own length and shade
            const bw = .2, row = Math.floor(wz / bw), fv = wz / bw - row, off = h3(row, 7, 3) * 3, len = 1.1 + h3(row, 9, 4) * 1.2;
            const col = Math.floor((wx + off) / len), fu = (wx + off) / len - col;
            const e = Math.min(Math.min(fv, 1 - fv) * bw, Math.min(fu, 1 - fu) * len), gap = sm(Math.min(1, e / .012));
            const grain = fbm2(wx * 1.4 + row * 7, wz * 30, 3) - .5;
            let v = (.2 + h3(col, row, 5) * .06 + grain * .05) * (.35 + .65 * gap);
            r = v * 1.0; gg = v * .93; b = v * .84; hh = .3 + .4 * gap + grain * .08; rough = Math.round(255 * (.82 + .1 * (1 - gap))); seamK = gap;
          } else {
            const st = street(wx, wz);
            cobK = st;
            if (st > 0) { // cobbles: rounded stones, each its own shade, packed in dark grit
              const g = .17; let f1 = 9, f2 = 9, id = 0;
              const gx = Math.floor(wx / g), gz = Math.floor(wz / g);
              for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
                const qx = gx + ox, qz = gz + oz, px2 = (qx + .2 + .6 * h3(qx, qz, 31)) * g, pz2 = (qz + .2 + .6 * h3(qx, qz, 37)) * g;
                const dd = Math.hypot(wx - px2, wz - pz2);
                if (dd < f1) { f2 = f1; f1 = dd; id = h3(qx, qz, 41); } else if (dd < f2) f2 = dd;
              }
              const edge = sm(Math.min(1, (f2 - f1) / .035)), dome = Math.max(0, 1 - f1 / (g * .75));
              let v = (.27 + id * .1 + (fine - .5) * .05) * (.3 + .7 * edge);
              const cr = v, cg = v * .97, cb = v * .93, ch_ = .2 + .45 * edge + .2 * dome, cro = Math.round(255 * (.7 + .2 * (1 - edge)));
              r += (cr - r) * st; gg += (cg - gg) * st; b += (cb - b) * st; hh += (ch_ - hh) * st; rough = Math.round(rough + (cro - rough) * st); seamK += (edge - seamK) * st;
            }
          }
        }
        { // large-scale grime, so no two stretches of floor look the same
          // (where the place is still kept, depth.js care: swept, so paler and more even)
          const mac = (.76 + .48 * G(gMac)) * (1 - .25 * care) + .25 * care; r *= mac; gg *= mac; b *= mac * (.97 + .06 * G(gMacB));
          let bias = 0;
          for (const [fx2, fz2, amt, rS, rE, nx, nz, spills] of founts) {
            const dx = wx - fx2, dz = wz - fz2, df = Math.hypot(dx, dz);
            const toward = spills && df > .01 ? Math.max(0, (dx * nx + dz * nz) / df) : 0, reach = rE + (rS - rE) * toward * toward;
            const k = 1 - df / (reach * (.85 + .3 * G(gFV)));   // a ragged edge, not a ring
            if (k > 0) bias = Math.max(bias, amt * sm(Math.min(1, k * 1.6)));
          }
          let wet = sm(Math.min(1, Math.max(0, (G(gWet) - .6) / .07)));
          // near a fountain, puddles of their own on a finer noise: several small ones in the floor's dips, more and
          // closer together near the source, whatever the level's own puddles happen to be doing here
          if (bias > 0) wet = Math.max(wet, sm(Math.min(1, Math.max(0, (G(gFW) - .66 + bias) / .07))));
          wet *= 1 - .8 * care;   // (kept: swept and dry, but round a fountain)
          if (bias > 0) wet = Math.max(wet, sm(Math.min(1, Math.max(0, (G(gFW) - .66 + bias) / .07))) * care);
          if (wet > 0 && !this.soko) { r *= 1 - .4 * wet; gg *= 1 - .38 * wet; b *= 1 - .3 * wet; hh += (.45 - hh) * wet * .75 * (1 - cobK); rough = Math.min(rough, Math.round(255 * (.86 - .7 * wet * (1 - .7 * cobK)))); }   // wet cobbles would glitter
        }
        if (lavaNear) {
          const ld = lavaD(wx, wz, cx, cy) + (n - .5) * .22 + (fine - .5) * .05;
          if (ld < .6) {
            const q = 1 - sm(Math.min(1, Math.max(0, ld / .6))), cr = Math.abs(vn2(wx * 6.5 + 3, wz * 6.5 + 1) - .5) < .02 * q ? .55 : 1;   // and crazed by the heat
            r *= (1 - .6 * q) * cr; gg *= (1 - .68 * q) * cr; b *= (1 - .72 * q) * cr; hh -= .08 * q + (cr < 1 ? .15 : 0); rough = Math.round(rough + (250 - rough) * q);
          }
        }
        fh[hi] = hh;
        if (!inner) continue;
        const fx = wx - cx, fz = wz - cy; let ao = 1;
        const sq = sqOf(cx, cy), sm_ = sq.m, se = sq.e;
        if (!(sm_ & 1)) ao *= .45 + .55 * sm(Math.min(1, Math.max(0, fx + se[0]) / .45));
        if (!(sm_ & 2)) ao *= .45 + .55 * sm(Math.min(1, Math.max(0, 1 - fx + se[1]) / .45));
        if (!(sm_ & 4)) ao *= .45 + .55 * sm(Math.min(1, Math.max(0, fz + se[2]) / .45));
        if (!(sm_ & 8)) ao *= .45 + .55 * sm(Math.min(1, Math.max(0, 1 - fz + se[3]) / .45));
        // an inside corner: the diagonal closed, both sides open
        const corner = (bit, a, b, ux, uy) => { if (!(sm_ & bit) && (sm_ & a) && (sm_ & b)) ao *= .55 + .45 * sm(Math.min(1, Math.sqrt(ux * ux + uy * uy) / .5)); };
        corner(16, 1, 4, fx, fz); corner(32, 2, 4, 1 - fx, fz); corner(64, 1, 8, fx, 1 - fz); corner(128, 2, 8, 1 - fx, 1 - fz);
        if (gro) { // moss creeps out from the foot of the walls and lives in the seams between slabs
          const patch = G(gPatch), edge = Math.min(1, (1 - ao) * 1.8);
          let mL = sm(Math.min(1, Math.max(0, (patch - .7 + edge * .45) / .1)));
          if (k !== K.CORR) mL = Math.max(mL, (1 - seamK) * sm(Math.min(1, Math.max(0, (patch - .42) / .16))) * (1 - care));   // (kept: the joints are pointed, nothing grows in them)
          mL *= 1 - .75 * care;   // (kept levels: scrubbed)
          if (mL > .002) { mIdx.push(ri); mRgb.push(r * 255 * ao, gg * 255 * ao, b * 255 * ao); mL_.push(mL); }
          const hb = Math.min(1, G(gHab) * 1.4), tt = mossTint(gro, mL * hb, mL * .8 * hb); r *= tt[0]; gg *= tt[1]; b *= tt[2];
        }
        d[i] = Math.min(255, r * 255 * ao); d[i + 1] = Math.min(255, gg * 255 * ao); d[i + 2] = Math.min(255, b * 255 * ao); d[i + 3] = 255;
        if (footW && (px & 3) === 0 && (py & 3) === 0) { const fa = footAcc; fa[0] += d[i]; fa[1] += d[i + 1]; fa[2] += d[i + 2]; fa[3]++; }
        rg[ri] = rough;
      }
    }
    ctx.putImageData(img, 0, 0);
    c.footSum = footAcc;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const nTex = heightToNormal(fh, mw, mh, 2.2 * CP / 32, false, 1); nTex.anisotropy = 4;   // (slopes from neighbouring pixels: finer pixels, smaller steps)
    const rcv = document.createElement("canvas"); rcv.width = cw; rcv.height = ch;
    const rctx = rcv.getContext("2d"), rim = rctx.createImageData(cw, ch);
    for (let i = 0; i < cw * ch; i++) { const q = rg[i]; rim.data[i * 4] = q; rim.data[i * 4 + 1] = q; rim.data[i * 4 + 2] = q; rim.data[i * 4 + 3] = 255; }
    rctx.putImageData(rim, 0, 0);
    const rTex = new THREE.CanvasTexture(rcv);
    const relief = this.look.relief;
    const mat = this.dissolve(new THREE.MeshStandardMaterial({ map: tex, normalMap: relief ? nTex : null, roughnessMap: relief ? rTex : null, roughness: 1 }), "world");
    mat.userData.surf = { n: nTex, r: rTex };
    if (this.soko) this.gardenMat(mat);
    const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0); geo.rotateX(-Math.PI / 2); geo.translate((x0 + x1) / 2, 0, (y0 + y1) / 2);
    { // a second layer under the floor, drawn only where a found trap's plate has sunk (the shader leaves out the rest)
      const ia = geo.index.array, n = geo.attributes.position.count, two = (a, dy) => { const b = new Float32Array(a.array.length * 2); b.set(a.array); b.set(a.array, a.array.length); if (dy) for (let v = n; v < 2 * n; v++) b[v * 3 + 1] -= PLATE.d; return new THREE.BufferAttribute(b, a.itemSize); };
      for (const k of ["position", "normal", "uv"]) geo.setAttribute(k, two(geo.attributes[k], k === "position"));
      geo.setIndex([...ia, ...Array.from(ia, (v) => v + n)]);
    }
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true;
    const f = { key, mesh: m, res: [tex, nTex, rTex, mat], cp: CP, lo: CP < FLOOR_PX };   // kept across rebuilds (disposeChunk), see the key in buildFloorChunk
    if (gro && mIdx.length) f.moss = { idx: Int32Array.from(mIdx), rgb: Float32Array.from(mRgb), ml: Float32Array.from(mL_), cv };
    return f;
  }

  /* ---------------- walls: masonry for rooms, raw rock for corridors ---------------- */
  buildWallChunk(c, group) {
    const { x0, y0, x1, y1 } = c;
    const mk = () => ({ pos: [], uv: [], col: [], idx: [], nrm: [] });
    const M = mk(), RB = mk(), WA = [], washAmt = this.washAmt || 0, washTop = this.washTop || 0, washFull = !!this.washFull, keptWall = (this.care || 0) > .5;
    let faceRoom = false;   // (the face being built looks into a room: only those were whitewashed)
    /* the wall's normals come from its shape (the positions either side of each vertex), not from the triangles
       of the one square: each square is its own grid, so computeVertexNormals left a crease in the shading at
       every square's and chunk's edge where the stone runs on unbroken */
    const nrmOf = (A0, A1, B0, B1, ox, oy, oz) => {
      const ax = A1[0] - A0[0], ay = A1[1] - A0[1], az = A1[2] - A0[2], bx = B1[0] - B0[0], by = B1[1] - B0[1], bz = B1[2] - B0[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      if (nx * ox + ny * oy + nz * oz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const l = Math.hypot(nx, ny, nz) || 1; M.nrm.push(nx / l, ny / l, nz / l);
    };
    const ru = this.ruin || 0, NS = ru ? 10 : 6, LEAN = .075, CHAMF = .06;
    const gro = this.growth && (this.growth.life > 0 || this.growth.dead > 0) ? this.growth : null;
    const casters = [], town = this.town;
    // a town's timber (door frames, lintels, shutters) and its fitted stone (sills, the dark of a window)
    const WB = { pos: [], nrm: [], col: [] }, SB = { pos: [], nrm: [], col: [] }, bo = this.tmpO || (this.tmpO = new THREE.Object3D()), TILT = Math.atan(LEAN);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (!this.isWallAt(x, y)) continue;
      if (this.surf?.S.pillar[idx(x, y)]) continue;   // the way in's columns are their own (ruin.js)
      const low = this.lowWall(x, y), bt = !!(town && town[idx(x, y)] === 3), rw = bt ? 0 : ru;
      const sideOpen = (dx, dy) => !this.isWallAt(x + dx, y + dy);
      const sideDiff = (dx, dy) => this.isWallAt(x + dx, y + dy) && this.lowWall(x + dx, y + dy) !== low && low === false;
      const eW = sideOpen(-1, 0), eE = sideOpen(1, 0), eN = sideOpen(0, -1), eS = sideOpen(0, 1);
      const IC = this.wallIns() ? [this.insetCorner(x, y), this.insetCorner(x + 1, y), this.insetCorner(x, y + 1), this.insetCorner(x + 1, y + 1)] : null;
      /* in the Mines, stretches of wall lean out over the floor (a smooth field, so neighbours stay joined) and
         stones are missing from the faces: dark gaps a stone deep, laid in courses */
      const leanAt = (wx, wz) => rw ? 1 + 2.6 * rw * sm(Math.min(1, Math.max(0, (fbm2(wx * .33 + 19, wz * .33 + 5, 2) - .55) / .15))) : 1;
      const gapAt = (s, yy, f) => {
        if (!rw || yy < .06) return 0;
        const course = Math.floor(yy / .25), blk = Math.floor((s + (course & 1) * .21) / .42);
        return h3(blk, course, 77 + f) > 1 - .2 * rw * (.6 + .4 * Math.min(1, yy / .6)) ? 1 : 0;
      };
      const place = (u, v, yy) => {
        let ox = 0, oz = 0; const k = LEAN * yy * leanAt(x + u, y + v);
        const onW = eW && u < 1e-6, onE = eE && u > 1 - 1e-6, onN = eN && v < 1e-6, onS = eS && v > 1 - 1e-6;
        /* the batter: a point on the wall's edge leans away from the open ground it touches. Worked out from the
           point, not the square: at an inside corner the corner square touches open ground only at its one corner,
           and its two neighbours each leaned their own way, so the faces came apart up the corner (a slot into
           the wall). Now every square sharing the point moves it alike */
        const bu = u < 1e-6 ? 0 : u > 1 - 1e-6 ? 1 : -1, bv = v < 1e-6 ? 0 : v > 1 - 1e-6 ? 1 : -1;
        if (bu >= 0 || bv >= 0) {
          let sx = 0, sz = 0;
          for (const cx of bu < 0 ? [x] : [x + bu - 1, x + bu]) for (const cz of bv < 0 ? [y] : [y + bv - 1, y + bv]) {
            if (this.isWallAt(cx, cz)) continue;
            sx += cx + .5 - (x + u); sz += cz + .5 - (y + v);
          }
          if (Math.abs(sx) > 1e-6) ox -= Math.sign(sx) * k; if (Math.abs(sz) > 1e-6) oz -= Math.sign(sz) * k;
        }
        if ((onW || onE) && (onN || onS)) { ox += onW ? CHAMF : -CHAMF; oz += onN ? CHAMF : -CHAMF; }
        if (IC) { ox += (IC[0][0] * (1 - u) + IC[1][0] * u) * (1 - v) + (IC[2][0] * (1 - u) + IC[3][0] * u) * v; oz += (IC[0][1] * (1 - u) + IC[1][1] * u) * (1 - v) + (IC[2][1] * (1 - u) + IC[3][1] * u) * v; }   // set back from the room (insetAt)
        const wx = x + u, wz = y + v, f = 2.0, a = .03;
        const jx = (vn3(wx * f, yy * f, wz * f) - .5) * 2 * a, jz = (vn3(wx * f + 17.3, yy * f, wz * f) - .5) * 2 * a;
        return [wx + ox + jx, yy, wz + oz + jz];
      };
      const tint = (px, py, pz, top, gap) => {
        let b = (.62 + .5 * vn3(px * 1.1, py * 1.1, pz * 1.1)) * (.68 + .5 * fbm2(px * .23 + 11, pz * .23, 2));
        if (gap) b *= .3;
        b *= .42 + .58 * Math.min(1, py / .5);
        if (top) b *= .8;
        let tr = 1, tg = 1, tb = 1;
        if (gro) { // moss on the stone: more low down and on the tops, where water sits
          const mn = fbm2(px * 1.3 + py * .8 + 50, pz * 1.3 - py * .6 + 20, 3);
          const m = sm(Math.min(1, Math.max(0, (mn - .53 + (top ? .12 : 0) + (.4 - py) * .16) / .12)));
          const hb = Math.min(1, this.habAt(px, pz) * 1.4); [tr, tg, tb] = mossTint(gro, m * hb, m * .7 * hb);
        }
        M.col.push(b * (py < .3 ? .93 : 1) * tr, b * .97 * tg, b * .92 * tb);
        // limewash (washU): on the faces, not the tops nor a missing stone's hollow; it lets go low down, where the
        // damp rises and boots and mops knock it, and where water comes through
        let wa = 0;
        if (washAmt > 0 && !gap && (washTop || (!top && faceRoom))) wa = top || washFull ? washAmt : washAmt * (.45 + .55 * sm(Math.min(1, py / .32))) * (1 - .2 * this.seep(px, pz));
        WA.push(wa);
      };
      const base = M.pos.length / 3, TW = NS + 3, tg = new Array(TW * TW);
      /* kept levels (depth.js): the plaster turns over the wall's top edges, round, not cut square. The top's rim comes
         down RND, its next row a little, and the faces stop where the rim starts; the normals (nrmOf) round it off */
      const RND = keptWall ? (low ? .06 : .1) : 0;
      /* by where the point is, not by which square asks: every square sharing a point (an inside corner's above
         all, where the corner square faces no room but its neighbours do) lowers it the same, so the tops and faces
         stay joined. Down RND on the edge of open ground, a little a step in from it */
      const rimW = (wx, wz) => {
        if (!RND) return 0;
        let d = 9;
        for (let cz = Math.floor(wz) - 1; cz <= Math.floor(wz) + 1; cz++) for (let cx = Math.floor(wx) - 1; cx <= Math.floor(wx) + 1; cx++) {
          if (this.isWallAt(cx, cz)) continue;
          const ex = Math.max(cx - wx, 0, wx - cx - 1), ez = Math.max(cz - wz, 0, wz - cz - 1); d = Math.min(d, Math.hypot(ex, ez));
        }
        return d < 1e-4 ? RND : d < 1 / NS + 1e-4 ? RND * .3 : 0;
      };
      const rimOf = (i, j) => rimW(x + i / NS, y + j / NS);
      const tp = (i, j) => { const q = (j + 1) * TW + i + 1; return tg[q] || (tg[q] = place(i / NS, j / NS, this.wallTop(x + i / NS, y + j / NS, low, bt) - rimOf(i, j))); };
      for (let j = 0; j <= NS; j++) for (let i = 0; i <= NS; i++) {
        const p = tp(i, j);
        M.pos.push(p[0], p[1], p[2]); M.uv.push(p[0] / WALL_U, p[2]); tint(p[0], p[1], p[2], true);
        nrmOf(tp(i - 1, j), tp(i + 1, j), tp(i, j - 1), tp(i, j + 1), 0, 1, 0);
      }
      for (let j = 0; j < NS; j++) for (let i = 0; i < NS; i++) { const q = base + j * (NS + 1) + i; M.idx.push(q, q + NS + 1, q + 1, q + 1, q + NS + 1, q + NS + 2); }
      const side = (dx, dy) => {
        if (!(sideOpen(dx, dy) || sideDiff(dx, dy))) return;
        const mrows = rw && !low ? 11 : 7, b0 = M.pos.length / 3, fi = dx ? (dx > 0 ? 1 : 2) : (dy > 0 ? 3 : 4);
        { const nk = this.kAt(x + dx, y + dy); faceRoom = nk === K.ROOM || nk === K.FEAT || nk === K.FOUNT; }
        const uvOf = (t) => dx === -1 ? [0, t] : dx === 1 ? [1, 1 - t] : dy === -1 ? [1 - t, 0] : [t, 1];
        /* a point on this face by its column ti and row j (either may run a step past the square, into the
           next one's columns: the same stone, so the same point), with a missing stone's gap pushed in */
        const FW = NS + 3, fg = new Array(FW * (mrows + 1));
        const fp = (ti, j) => { const q = j * FW + ti + 1; return fg[q] || (fg[q] = fp0(ti, j)); };
        const fp0 = (ti, j) => {
          const [u, v] = uvOf(ti / NS), top = this.wallTop(x + u, y + v, low, bt) - rimW(x + u, y + v), yy = top * j / mrows, p = place(u, v, yy);
          const gp = j > 0 && j < mrows && ((ti % NS) + NS) % NS !== 0 ? gapAt(dx ? y + v : x + u, yy, fi) : 0;
          if (gp) { p[0] -= dx * .07; p[2] -= dy * .07; }
          p.gp = gp; return p;
        };
        for (let i = 0; i <= NS; i++) {
          for (let j = 0; j <= mrows; j++) {
            const p = fp(i, j);
            M.pos.push(p[0], p[1], p[2]); M.uv.push((dx !== 0 ? p[2] : p[0]) / WALL_U, p[1]); tint(p[0], p[1], p[2], false, p.gp);
            nrmOf(fp(i - 1, j), fp(i + 1, j), fp(i, Math.max(0, j - 1)), fp(i, Math.min(mrows, j + 1)), dx, 0, dy);
          }
        }
        for (let i = 0; i < NS; i++) for (let j = 0; j < mrows; j++) { const q = b0 + i * (mrows + 1) + j, r = q + mrows + 1; M.idx.push(q, r, q + 1, q + 1, r, r + 1); }
      };
      side(-1, 0); side(1, 0); side(0, -1); side(0, 1);
      /* a door's opening is built: dressed stones either side of it, long and short in turn, each turning the
         corner into the jamb. Not in a town (its houses have timber frames) nor the Mines (their walls lean) */
      if (!town?.[idx(x, y)] && !ru) for (const [ex, ey] of ORTHO) {
        const dX = x + ex, dY = y + ey; if (this.kAt(dX, dY) !== K.DOOR) continue;
        const wl = (xx, yy) => this.isWallAt(xx, yy) || this.kAt(xx, yy) === K.TREE;
        if ((ey === 0) !== (wl(dX - 1, dY) || wl(dX + 1, dY))) continue;   // the door must be in this wall's line
        this.quoins(SB, bo, x, y, ex, ey, low, TILT);
      }
      if (bt && !low) for (const [dx, dy] of ORTHO) if (sideOpen(dx, dy) && town[idx(x + dx, y + dy)] !== 2) this.townWindow(WB, SB, bo, x, y, dx, dy, LEAN, TILT);
      /* room light belongs to its room: walls are drawn low for the camera, but for the light they reach the ceiling */
      const cy0 = low ? .46 : 1.2, T = .36;
      const add = (sx, sz, cx, cz) => { const bg = new THREE.BoxGeometry(sx, 7 - cy0, sz).toNonIndexed(); bg.translate(cx, (7 + cy0) / 2, cz); casters.push(...bg.attributes.position.array); bg.dispose(); };
      add(T, T, x + .5, y + .5);
      if (this.isWallAt(x - 1, y)) add(.5, T, x + .25, y + .5); if (this.isWallAt(x + 1, y)) add(.5, T, x + .75, y + .5);
      if (this.isWallAt(x, y - 1)) add(T, .5, x + .5, y + .25); if (this.isWallAt(x, y + 1)) add(T, .5, x + .5, y + .75);
    }
    /* rubble where walls meet the floor, more of it under the broken places */
    const pebble = (rnd, px, pz, r) => {
      const gg = new THREE.IcosahedronGeometry(r, 0), pp = gg.attributes.position, sq = .5 + rnd() * .35, rot = rnd() * 6;
      for (let i = 0; i < pp.count; i++) {
        const vx = pp.getX(i) * (1 + (rnd() - .5) * .5), vy = pp.getY(i) * sq, vz = pp.getZ(i) * (1 + (rnd() - .5) * .5);
        const co = Math.cos(rot), sn = Math.sin(rot); const rx = vx * co - vz * sn, rz = vx * sn + vz * co;
        RB.pos.push(px + rx, Math.max(0, vy + r * sq * .55), pz + rz); RB.uv.push(px + rx, pz + rz);
        const b = .3 + rnd() * .2; RB.col.push(b, b * .96, b * .9);
      }
      gg.dispose();
    };
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = this.cls[idx(x, y)]; if (k !== K.ROOM && k !== K.CORR) continue;
      const rnd = cellRng(x, y, 1);
      for (const [dx, dy] of ORTHO) {
        const nk = this.kAt(x + dx, y + dy), rock = this.isRock(x + dx, y + dy); if (!(nk === K.WALL || rock)) continue;
        const brk = rock ? .3 : sm(Math.min(1, Math.max(0, (fbm2((x + dx + .5) * .5 + 3, (y + dy + .5) * .5 + 7, 3) - .5) / .2)));
        const wr = nk === K.WALL && !(town && town[idx(x + dx, y + dy)] === 3) ? ru : 0;
        const n = (this.care || 0) > .5 ? 0 : Math.floor(rnd() * 2.2 + brk * 4 * (1 + wr));   // (kept levels: swept)
        for (let q = 0; q < n; q++) {
          const along = (rnd() - .5) * .9, inw = .38 - rnd() * .22 * (1 + brk);
          const px = x + .5 + (dx ? dx * inw : along), pz = y + .5 + (dy ? dy * inw : along);
          pebble(rnd, px, pz, .03 + rnd() * .05 + (rnd() < brk * .3 ? .05 : 0));
        }
        /* the Mines: dressed stones come down from the broken places and lie where they fell, against the foot of
           the wall, as dark as the wall (a pale block on the floor reads as something lying there) */
        if (wr) {
          const nb = Math.floor(rnd() * (.6 + 2.2 * brk) * wr * 1.6);
          for (let q = 0; q < nb; q++) {
            const along = (rnd() - .5) * .8, inw = .5 - .07 - rnd() * .16, sx = .14 + rnd() * .1, sy = .08 + rnd() * .05, sz = .1 + rnd() * .06;
            const px = x + .5 + (dx ? dx * inw : along), pz = y + .5 + (dy ? dy * inw : along);
            this.pushBox(SB, bo, px, sy * .42, pz, sx, sy, sz, (rnd() - .5) * .5, rnd() * 3.1, (rnd() - .5) * .5, .34 + rnd() * .14);
          }
        }
      }
    }
    if (M.pos.length) {
      const gg = new THREE.BufferGeometry();
      gg.setAttribute("position", new THREE.Float32BufferAttribute(M.pos, 3));
      gg.setAttribute("uv", new THREE.Float32BufferAttribute(M.uv, 2));
      gg.setAttribute("color", new THREE.Float32BufferAttribute(M.col, 3));
      gg.setAttribute("normal", new THREE.Float32BufferAttribute(M.nrm, 3));
      gg.setAttribute("aWash", new THREE.Float32BufferAttribute(WA, 1));
      gg.setIndex(M.idx);
      const m = new THREE.Mesh(gg, this.wallMat); m.castShadow = m.receiveShadow = true; group.add(m);
    }
    if (town) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (town[idx(x, y)] === 4 && this.kAt(x, y) === K.DOOR) this.townDoor(WB, SB, bo, x, y);
    if (RB.pos.length) {
      const gg = new THREE.BufferGeometry();
      gg.setAttribute("position", new THREE.Float32BufferAttribute(RB.pos, 3));
      gg.setAttribute("uv", new THREE.Float32BufferAttribute(RB.uv, 2));
      gg.setAttribute("color", new THREE.Float32BufferAttribute(RB.col, 3));
      gg.computeVertexNormals();
      const m = new THREE.Mesh(gg, this.rubbleMat); m.castShadow = m.receiveShadow = true; group.add(m);
    }
    if (WB.pos.length) {
      const gg = new THREE.BufferGeometry();
      gg.setAttribute("position", new THREE.Float32BufferAttribute(WB.pos, 3));
      gg.setAttribute("normal", new THREE.Float32BufferAttribute(WB.nrm, 3));
      gg.setAttribute("color", new THREE.Float32BufferAttribute(WB.col, 3));
      if (!this.woodMat) this.woodMat = this.dissolve(new THREE.MeshStandardMaterial({ color: this.C("#3e352d"), roughness: .9, vertexColors: true, flatShading: true }), "attr");
      const m = new THREE.Mesh(gg, this.woodMat); m.castShadow = m.receiveShadow = true; group.add(m);
    }
    if (SB.pos.length) {
      const gg = new THREE.BufferGeometry();
      gg.setAttribute("position", new THREE.Float32BufferAttribute(SB.pos, 3));
      gg.setAttribute("normal", new THREE.Float32BufferAttribute(SB.nrm, 3));
      gg.setAttribute("color", new THREE.Float32BufferAttribute(SB.col, 3));
      const m = new THREE.Mesh(gg, this.rubbleMat); m.castShadow = m.receiveShadow = true; group.add(m);
    }
    if (casters.length) {
      const gg = new THREE.BufferGeometry(); gg.setAttribute("position", new THREE.Float32BufferAttribute(casters, 3));
      const m = new THREE.Mesh(gg, this.casterMat); m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; group.add(m);
    }
  }

  /* one oriented box into a buffer: centre, size, rotation (Euler) and a grey level for its vertices */
  pushBox(B, o, cx, cy, cz, sx, sy, sz, rx, ry, rz, b, warm) {
    o.position.set(cx, cy, cz); o.rotation.set(rx, ry, rz); o.updateMatrix();
    const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed(); g.applyMatrix4(o.matrix);
    const P = g.attributes.position.array, Nn = g.attributes.normal.array;
    for (let i = 0; i < P.length; i++) { B.pos.push(P[i]); B.nrm.push(Nn[i]); }
    for (let i = 0; i < P.length / 3; i++) B.col.push(b, b * (warm ? .95 : .98), b * (warm ? .9 : .95));
    g.dispose();
  }
  /* a shuttered window in a house's outside wall, now and then: the dark of the room behind, a stone sill, a
     timber lintel and two shutters, folded back against the wall or one swung half shut. Never at a corner or
     beside a door. Faces lean in with the stone (LEAN). In a sacked town the shutters are gone. */
  townWindow(WB, SB, o, x, y, dx, dy, LEAN, TILT) {
    const alongX = dy !== 0, town = this.town;
    const prev = alongX ? [x - 1, y] : [x, y - 1], next = alongX ? [x + 1, y] : [x, y + 1];
    const wallRun = (q) => this.isWallAt(q[0], q[1]) && town[idx(q[0], q[1])] === 3 && !this.isWallAt(q[0] + dx, q[1] + dy);
    if (!wallRun(prev) || !wallRun(next)) return;
    if (ORTHO.some(([ex, ey]) => this.kAt(x + ex, y + ey) === K.DOOR)) return;
    if (h3(x * 4 + dx + 2, y * 4 + dy + 2, 91 + levelSeed) > .42) return;
    const rnd = cellRng(x * 4 + dx + 2, y * 4 + dy + 2, 91);
    const base = (sv, h) => dx === -1 ? [x + LEAN * h, y + sv] : dx === 1 ? [x + 1 - LEAN * h, y + sv] : dy === -1 ? [x + sv, y + LEAN * h] : [x + sv, y + 1 - LEAN * h];
    const box = (B, s0, s1, h0, h1, out, D, b, warm) => {
      const sc = (s0 + s1) / 2, hc = (h0 + h1) / 2, [bx, bz] = base(sc, hc);
      const rx = alongX ? (dy === -1 ? TILT : -TILT) : 0, rz = alongX ? 0 : (dx === -1 ? -TILT : TILT);
      this.pushBox(B, o, bx + dx * out, hc, bz + dy * out, alongX ? s1 - s0 : D, h1 - h0, alongX ? D : s1 - s0, rx, 0, rz, b, warm);
    };
    const w0 = .33 + (rnd() - .5) * .06, w1 = 1 - w0, h0 = .44, h1 = .76, wood = () => 1.35 + rnd() * .4;
    box(SB, w0, w1, h0, h1, .03, .025, .012);                 // the dark of the room
    box(SB, w0 - .05, w1 + .05, h0 - .05, h0, .03, .1, .5);   // sill
    box(WB, w0 - .06, w1 + .06, h1, h1 + .05, .04, .06, wood(), true);   // lintel
    if (this.townSacked) return;
    // shutters folded back flat against the stone, either side; now and then one half-closed, at an angle
    const sw = (w1 - w0) / 2;
    box(WB, w0 - sw - .015, w0 - .015, h0 + .01, h1 - .01, .055, .03, wood(), true);
    if (rnd() < .2) {
      // hinged at the window's edge, swung out from the wall by th: centre half a shutter along that line
      const [hx, hz] = base(w1 + .015, (h0 + h1) / 2), th = .7 + rnd() * .5, c = Math.cos(th) * sw / 2, sn = Math.sin(th) * sw / 2;
      if (alongX) this.pushBox(WB, o, hx + c, (h0 + h1) / 2, hz + dy * (.04 + sn), sw, h1 - h0 - .02, .025, 0, -Math.atan2(Math.sin(th) * dy, Math.cos(th)), 0, wood(), true);
      else this.pushBox(WB, o, hx + dx * (.04 + sn), (h0 + h1) / 2, hz + c, .025, h1 - h0 - .02, sw, 0, Math.atan2(Math.sin(th) * dx, Math.cos(th)), 0, wood(), true);
    } else box(WB, w1 + .015, w1 + sw + .015, h0 + .01, h1 - .01, .055, .03, wood(), true);
  }
  /* the dressed stones (quoins) at one side of a door's opening: wall square (x, y), the door at (x+ex, y+ey).
     On each open face across the wall's line, from the floor to the top: a long stone on the face with a short one
     round the corner in the jamb, then the other way round. Rigid, so on the plain leaning face, stood off the
     stone's waviness; only a shade lighter than the wall (pale stone blows out white in a lit room) */
  quoins(SB, o, x, y, ex, ey, low, TILT) {
    const rnd = cellRng(x * 4 + ex + 2, y * 4 + ey + 2, 95);
    const stone = (nx, nz, a, hc, L, h, b) => {
      const p = this.facePoint(x, y, nx, nz, a, hc, -.012, false), alongX = nz !== 0, D = .09;
      const rx = alongX ? (nz === -1 ? TILT : -TILT) : 0, rz = alongX ? 0 : (nx === -1 ? -TILT : TILT);
      this.pushBox(SB, o, p[0], hc, p[2], alongX ? L - .014 : D, h - .014, alongX ? D : L - .014, rx, 0, rz, b);
    };
    for (const f of [-1, 1]) {
      const nx = ey === 0 ? 0 : f, nz = ey === 0 ? f : 0;
      if (this.isWallAt(x + nx, y + nz)) continue;
      const a = ey === 0 ? x + (ex > 0 ? 1 : 0) : y + (ey > 0 ? 1 : 0), s = ey === 0 ? ex : ey;   // the corner along the face; toward the door
      const bj = ey === 0 ? y + (f > 0 ? 1 : 0) : x + (f > 0 ? 1 : 0);                            // the corner along the jamb
      const top = this.wallTop(ey === 0 ? a : bj, ey === 0 ? bj : a, low, false);
      let y0 = .02, q = (rnd() * 2) | 0;
      while (y0 < top - .07) {
        const h = Math.min(.19 + rnd() * .06, top - .015 - y0); if (h < .06) break;
        const long = (q++ & 1) === 0, L = long ? .3 + rnd() * .05 : .17 + rnd() * .03, Lj = long ? .15 + rnd() * .03 : .27 + rnd() * .04, b = .15 + rnd() * .04;
        stone(nx, nz, a - s * L / 2, y0 + h / 2, L, h, b);
        stone(ex, ey, bj - f * Lj / 2, y0 + h / 2, Lj, h, b);
        y0 += h;
      }
    }
  }
  /* a house's door: a timber frame around it, posts against the stone either side and a lintel over a tall
     one. (A doorstep was tried: any pale slab on the floor reads as something lying there.) */
  townDoor(WB, SB, o, x, y) {
    const horiz = this.isWallAt(x - 1, y) || this.isWallAt(x + 1, y);
    const nbr = horiz ? [x - 1, y] : [x, y - 1];
    const low = this.isWallAt(nbr[0], nbr[1]) ? this.lowWall(nbr[0], nbr[1]) : this.lowWall(horiz ? x + 1 : x, horiz ? y : y + 1);
    const top = low ? .46 : 1.0, PW = .08, DEP = .2, rnd = cellRng(x, y, 93), wood = () => 1.2 + rnd() * .35;
    if (horiz) {
      this.pushBox(WB, o, x + PW / 2, top / 2, y + .5, PW, top, DEP, 0, 0, 0, wood(), true);
      this.pushBox(WB, o, x + 1 - PW / 2, top / 2, y + .5, PW, top, DEP, 0, 0, 0, wood(), true);
      if (!low) this.pushBox(WB, o, x + .5, top + .04, y + .5, 1.0, .08, DEP + .02, 0, 0, 0, wood(), true);
    } else {
      this.pushBox(WB, o, x + .5, top / 2, y + PW / 2, DEP, top, PW, 0, 0, 0, wood(), true);
      this.pushBox(WB, o, x + .5, top / 2, y + 1 - PW / 2, DEP, top, PW, 0, 0, 0, wood(), true);
      if (!low) this.pushBox(WB, o, x + .5, top + .04, y + .5, DEP + .02, .08, 1.0, 0, 0, 0, wood(), true);
    }
  }

  /* a point on the open face of wall square (x, y) that looks toward (x+dx, y+dy): a, how far along it in world
     units (x for a face looking north or south, z for one looking east or west), at height yy, o out from the stone.
     wobble: with the stone's own small waviness (for paint and paper on it), else on the plain leaning face (for
     anything rigid fixed to it, which then stands off it by the wobble's .03). The same lean as buildWallChunk's. */
  facePoint(x, y, dx, dy, a, yy, o = 0, wobble = true) {
    const LEAN = .075, k = LEAN * yy;
    const wx = dy ? a : x + (dx > 0 ? 1 : 0), wz = dy ? y + (dy > 0 ? 1 : 0) : a;
    let px = wx - dx * k + dx * o, pz = wz - dy * k + dy * o;
    if (this.wallIns()) { const q = this.insetAt(x, y, wx - x, wz - y); px += q[0]; pz += q[1]; }   // (kept levels: set back from the room)
    if (wobble) { const f = 2.0, j = .03; px += (vn3(wx * f, yy * f, wz * f) - .5) * 2 * j; pz += (vn3(wx * f + 17.3, yy * f, wz * f) - .5) * 2 * j; }
    return [px, yy, pz];
  }

  /* raw rock: one carved surface that rises out of the corridor floor and falls away into the dark */
  /* the height of the rock at (px, pz), d from the nearest floor; south: how far it lies to the
     floor's south (the camera's side, kept low). Plants use it to sit on the tunnel walls. */
  rockSurf(px, pz, d, south) {
    const plateau = 1.28 + .5 * fbm2(px * .8, pz * .8, 3) + (vn2(px * 4.2, pz * 4.2) - .5) * .2;
    const lowF = 1 - .66 * sm(Math.min(1, Math.max(0, (south - .2) / .6)));
    return sm(Math.min(1, d / .36)) * plateau * lowF;
  }
  /* the rock at (px, pz), as the tunnels' rock mesh has it: d from the nearest floor, de that worn back (where a
     tunnel turns round the rock its edge is worn off, and here and there the face stands back from the floor),
     south as for rockSurf, h its height, (qx, qz) the floor it's nearest. null well away from any floor. Anything
     set on the rock (plants, timber, webs, drips) asks this, so it sits on what's drawn */
  rockAt(px, pz, lay) {   // lay: the rock as it will be once all round it is seen (the layout's floors), not as drawn now
    const fl = lay ? (x, y) => this.trueFloorish(x, y) : (x, y) => this.floorish(x, y), rk = lay ? (x, y) => this.trueRock(x, y) : (x, y) => this.isRock(x, y);
    const wl = lay ? (x, y) => this.trueWall(x, y) : (x, y) => this.isWallAt(x, y);
    let d = 9, qx = px, qz = pz, wt = 9, dwl = 9;
    for (let cz = Math.floor(pz) - 2; cz <= Math.floor(pz) + 2; cz++) for (let cx = Math.floor(px) - 2; cx <= Math.floor(px) + 2; cx++) {
      const isF = fl(cx, cz); if (!isF && !wl(cx, cz)) continue;
      const nx = Math.min(Math.max(px, cx), cx + 1), nz = Math.min(Math.max(pz, cz), cz + 1), dd = Math.hypot(px - nx, pz - nz);
      if (isF) { if (dd < d) { d = dd; qx = nx; qz = nz; } continue; }
      // a room's wall: where a tunnel comes up to a room the rock comes down onto the wall's top and rises away from it,
      // never standing over the wall with its end open to look in by (a low wall, on the camera's side, most of all)
      if (dd < 1.2) { const t = this.wallTop(nx, nz, this.lowWall(cx, cz), !!(this.town && this.town[idx(cx, cz)] === 3), true) - .03 + dd * 1.1; if (t < wt) wt = t; if (dd < dwl) dwl = dd; }
    }
    if (d > 1.5) return null;
    const south = d > 1e-3 ? (pz - qz) / d : 0;
    let de = d;
    // the inside of a bend: the rock's corner between the two ways is worn back on the slant
    const gx0 = Math.round(px), gz0 = Math.round(pz);
    for (let gz = gz0 - 1; gz <= gz0 + 1; gz++) for (let gx = gx0 - 1; gx <= gx0 + 1; gx++) {
      if (Math.abs(px - gx) > 1 || Math.abs(pz - gz) > 1) continue;
      let nf = 0, rx = 0, rz = 0, nr = 0;
      for (const [cx, cz] of [[gx - 1, gz - 1], [gx, gz - 1], [gx - 1, gz], [gx, gz]]) { if (fl(cx, cz)) nf++; else if (rk(cx, cz)) { nr++; rx = cx; rz = cz; } }
      if (nf !== 3 || nr !== 1) continue;
      const bx = rx + .5 - gx, bz = rz + .5 - gz, r = ((px - gx) * bx + (pz - gz) * bz) * 1.4142, cut = .2 + .16 * h3(gx, gz, 61);
      de = Math.min(de, Math.max(0, r * .8 - cut));
    }
    // hollows: stretches where the face stands back from the floor
    const o = ((levelSeed >>> 0) % 991) * .37, hol = sm(Math.min(1, Math.max(0, (fbm2(px * .6 + o, pz * .6 - o, 2) - .54) / .14))) * .24;
    de = Math.max(0, de - hol);
    return { d, de, south, qx, qz, h: Math.min(this.rockSurf(px, pz, de, south), wt), onWall: dwl < 1e-3 };
  }
  /* the mesh's own wobble, so what's set on the rock can follow it */
  rockJit(px, pz) { return [(vn2(px * 3 + 5, pz * 3) - .5) * .16, (vn2(px * 3, pz * 3 + 9) - .5) * .16]; }
  /* one of the rock mesh's points away from the floor, as buildRockChunk puts it: its height and wobble, and d as
     rockAt's. photo.js's stone (unknownStone) meets the rock on these same points, so the two close up. null where
     the rock mesh has none (well away from any floor) */
  rockVert(px, pz) {
    const ra = this.rockAt(px, pz); if (!ra) return null;
    const rise = sm(Math.min(1, ra.de / .36)), [jx, jz] = ra.d > .02 && !ra.onWall ? this.rockJit(px, pz) : [0, 0];   // (held to the wall's face where it meets one)
    let h = ra.h + (ra.de > 0 ? (vn2(px * 7, pz * 7) - .5) * .06 * rise : 0);
    h = Math.max(h, .012);   // worn back to the floor (a bend's inside, a hollow): a hair over it, so the rock wins over the floor's plane (which runs under all, painted near black on stone) and the two don't fight as the camera turns
    return { h, jx, jz, d: ra.d };
  }
  footSet() {
    const a = [0, 0, 0, 0]; for (const c of this.chunks || []) if (c.floor && c.footSum) for (let k = 0; k < 4; k++) a[k] += c.footSum[k];
    if (a[3] < 8) { this.rockFootU.value.w = 0; return; }
    const lin = (v) => { v /= 255 * a[3]; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
    this.rockFootU.value.set(lin(a[0]), lin(a[1]), lin(a[2]), 1);
  }
  buildRockChunk(c, group) {
    const S = 5, i0 = c.x0 * S, i1 = c.x1 * S, j0 = c.y0 * S, j1 = c.y1 * S, NX = i1 - i0, NZ = j1 - j0;
    const floorish0 = (x, y) => this.floorish(x, y);
    const rock0 = (x, y) => this.isRock(x, y);
    const vid = new Int32Array((NX + 1) * (NZ + 1)).fill(-1);
    const pos = [], uv = [], col = [], ix = [];
    const gro = this.growth && (this.growth.life > 0 || this.growth.dead > 0) ? this.growth : null;
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) {
      const px = (i0 + i) / S, pz = (j0 + j) / S;
      const cxs = [Math.floor(px - 1e-3), Math.floor(px + 1e-3)], czs = [Math.floor(pz - 1e-3), Math.floor(pz + 1e-3)];
      let touchRock = false, touchFloor = false;
      for (const cx of cxs) for (const cz of czs) { if (rock0(cx, cz)) touchRock = true; if (floorish0(cx, cz)) touchFloor = true; }
      if (!touchRock) continue;
      let d = 0, hgt = 0, jx = 0, jz = 0;
      if (!touchFloor) { const rv = this.rockVert(px, pz); if (!rv) continue; ({ d, jx, jz } = rv); hgt = rv.h; }
      vid[j * (NX + 1) + i] = pos.length / 3;
      pos.push(px + jx, hgt, pz + jz); uv.push((px + jx) * .8 + hgt * .35, (pz + jz) * .8 + hgt * .55);
      let b = (.55 + .5 * vn3(px * 1.4, hgt * 1.4, pz * 1.4)) * (1 - .85 * sm(Math.min(1, Math.max(0, (d - .55) / .9))));
      b *= .55 + .45 * Math.min(1, hgt / .35);
      let tr = 1, tg = 1, tb = 1;
      if (gro) { // moss on the rock too: thickest on the lower slope, where the tunnel's damp collects
        const mn = fbm2(px * 1.2 + 31, pz * 1.2 + 9, 3), low = 1 - sm(Math.min(1, d / .9));
        const m = sm(Math.min(1, Math.max(0, (mn - .62 + low * .3) / .12)));
        const hb = Math.min(1, this.habAt(px, pz) * 1.4); [tr, tg, tb] = mossTint(gro, m * hb, m * .7 * hb);
      }
      col.push(b * tr, b * .95 * tg, b * .88 * tb);
    }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const a = vid[j * (NX + 1) + i], b = vid[j * (NX + 1) + i + 1], cc = vid[(j + 1) * (NX + 1) + i], d = vid[(j + 1) * (NX + 1) + i + 1];
      if (a < 0 || b < 0 || cc < 0 || d < 0) continue;
      ix.push(a, cc, b, b, cc, d);
    }
    if (!ix.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(ix); g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.rockMat); m.castShadow = m.receiveShadow = true; group.add(m);
  }

  /* for photographs only (see photo.js): stone wherever nothing is known, so that what's known is hollowed out of
     something. The same stone everywhere unknown, so it says nothing about what's really there. out: which squares.
     It also carries on the tunnels' rock: that mesh is only a face toward the tunnel and stops a square and a half
     from the floor, an open lip seen from the side. So it covers all the stone the rock mesh doesn't, seen or not,
     meets the rock on the rock's own points (the same grid: rockVert) and holds the rock's top out from it before it
     settles to its own. What shows of it is up to photo.js (the sight texture), as for everything else. */
  unknownStone(out) {
    const S = 5, NX = W * S, NZ = H * S, NV = (NX + 1) * (NZ + 1), vid = new Int32Array(NV).fill(-1), onR = new Uint8Array(NV), pos = [], uv = [], col = [], ix = [];
    for (let i = 0; i < N; i++) out[i] = (this.cls[i] === K.STONE || this.cls[i] === 255) && !this.seenStone[i] ? 1 : 0;
    const un = (x, y) => !inb(x, y) || out[idx(x, y)] === 1, stoneSq = (x, y) => !inb(x, y) || this.cls[idx(x, y)] === K.STONE || this.cls[idx(x, y)] === 255;
    const rockB = (px, pz, h, d) => (.55 + .5 * vn3(px * 1.4, h * 1.4, pz * 1.4)) * (1 - .85 * sm(Math.min(1, Math.max(0, (d - .55) / .9)))) * (.55 + .45 * Math.min(1, h / .35));   // as buildRockChunk shades it
    const put = (v, x, h, z, b) => { vid[v] = pos.length / 3; pos.push(x, h, z); uv.push(x * .8 + h * .35, z * .8 + h * .55); col.push(b * .9, b * .96, b * 1.08); };
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) {
      const v = j * (NX + 1) + i, px = i / S, pz = j / S, X0 = Math.floor(px - 1e-3), X1 = Math.floor(px + 1e-3), Z0 = Math.floor(pz - 1e-3), Z1 = Math.floor(pz + 1e-3);
      let touch = false, onRock = false, onFloor = false;
      for (const cx of [X0, X1]) for (const cz of [Z0, Z1]) { if (stoneSq(cx, cz)) touch = true; if (this.isRock(cx, cz)) onRock = true; if (this.floorish(cx, cz)) onFloor = true; }
      if (!touch) continue;
      // one of the rock mesh's own points: the same, exactly
      if (onRock) {
        if (onFloor) { onR[v] = 1; put(v, px, 0, pz, rockB(px, pz, 0, 0)); continue; }
        const rv = this.rockVert(px, pz);
        if (rv) { onR[v] = 1; put(v, px + rv.jx, rv.h, pz + rv.jz, rockB(px, pz, rv.h, rv.d)); continue; }
      }
      let d = 4, qz = pz, dw = 4, dr = 4, dwl = 4, wt = 9;
      for (let cz = Z0 - 3; cz <= Z1 + 3; cz++) for (let cx = X0 - 3; cx <= X1 + 3; cx++) {
        if (un(cx, cz)) continue;
        const nx = Math.min(Math.max(px, cx), cx + 1), nz = Math.min(Math.max(pz, cz), cz + 1), dd = Math.hypot(px - nx, pz - nz);
        if (this.floorish(cx, cz)) { if (dd < d) { d = dd; qz = nz; } } else {
          if (dd < dw) dw = dd; if (dd < dr && this.isRock(cx, cz)) dr = dd;
          if (dd < 1.2 && this.isWallAt(cx, cz)) { const t = this.wallTop(nx, nz, this.lowWall(cx, cz), !!(this.town && this.town[idx(cx, cz)] === 3)) + dd * 1.1; if (t < wt) { wt = t; dwl = dd; } }
        }
      }
      const near = Math.min(d, dw), so = d > 1e-3 && d < 4 ? (pz - qz) / d : 0, up = sm(Math.min(1, Math.max(0, (near - .3) / 2.4)));
      const south = 1 - .66 * sm(Math.min(1, Math.max(0, (so - .2) / .6))) * (1 - sm(Math.min(1, Math.max(0, (d - 1.4) / 1.6))));
      const top = .86 + .42 * up + .55 * fbm2(px * .55, pz * .55, 3) * (.35 + .65 * up) + (vn2(px * 4.2, pz * 4.2) - .5) * .18;
      let h = sm(Math.min(1, (d < .02 ? 0 : d) / .36)) * top * south;   // it banks up from open ground, and stays under the tops of walls
      const kr = d > .02 && d < 4 ? 1 - sm(Math.min(1, dr / 1.6)) : 0;   // near a tunnel's rock: its top held out, and its shade
      if (kr > 0) h = Math.max(h, this.rockSurf(px, pz, 1, so) * kr);
      if (wt < h) h = wt;   // beside a wall no higher than the wall's top (a low one, on the camera's side, most of all), rising away from it: never a gap over the wall to see in by
      const jx = near > .02 ? (vn2(px * 3 + 5, pz * 3) - .5) * .16 : 0, jz = near > .02 ? (vn2(px * 3, pz * 3 + 9) - .5) * .16 : 0;
      const bf = (.5 + .5 * vn3(px * 1.4, h * 1.4, pz * 1.4)) * (.62 - .3 * up) * (.5 + .5 * Math.min(1, h / .35));
      put(v, px + jx, h, pz + jz, bf + (rockB(px, pz, h, d) - bf) * kr);
    }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      if (!stoneSq(Math.floor(i / S), Math.floor(j / S))) continue;
      const va = j * (NX + 1) + i, vb = va + 1, vc = va + NX + 1, vd = vc + 1;
      if (onR[va] && onR[vb] && onR[vc] && onR[vd]) continue;   // the rock mesh has this bit
      const a = vid[va], b = vid[vb], c = vid[vc], d = vid[vd];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue; ix.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(ix); g.computeVertexNormals(); const m = new THREE.Mesh(g, this.rockMat); m.receiveShadow = true; m.visible = false; return m;
  }

  /* water and lava: a surface sunk below the floor */
  buildLiquidChunk(c, group) {
    const sets = { [K.POOL]: [], [K.LAVA]: [] };
    for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
      const k = this.cls[idx(x, y)]; if (!sets[k] || k === K.LAVA && isLavaWall(this, x, y)) continue;   // (a wall of lava stands: lava.js)
      const yy = -.12;
      sets[k].push(x, yy, y, x, yy, y + 1, x + 1, yy, y, x + 1, yy, y, x, yy, y + 1, x + 1, yy, y + 1);
    }
    const clear = this.look?.glass !== false;
    for (const k of [K.POOL, K.LAVA]) {
      if (!sets[k].length) continue;
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(sets[k], 3)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, k === K.POOL ? (clear ? this.waterMat : this.waterMatOld) : this.lavaMat); m.receiveShadow = true; group.add(m);
    }
    if (clear && sets[K.POOL].length) this.buildBasin(c, group);
    buildLavaWallChunk(this, c, group, K);
    if (this.lavaS) this.lavaS.dirty = true;   // (the bank mask: worked out again if the lava known has changed)
  }
  /* under the water, its bed: a bowl in the hole the floor leaves, from the floor's edge down (deeper in the middle
     of a wide pool), silt and stones, green where it's shallow. One surface across neighbouring pool squares */
  buildBasin(c, group) {
    const pool = (x, y) => this.kAt(x, y) === K.POOL, S = 6, pos = [], col = [], C = this.C;
    const SILT = C("#4a4537"), STONE = C("#5c574d"), WEED = C("#34442f"), DEEP = C("#262a26"), tmp = new THREE.Color();
    const depthAt = (px, pz) => {
      const x = Math.floor(px), y = Math.floor(pz); let d = 9;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy || pool(x + dx, y + dy)) continue;
        const qx = Math.min(Math.max(px, x + dx), x + dx + 1), qz = Math.min(Math.max(pz, y + dy), y + dy + 1);
        d = Math.min(d, Math.hypot(px - qx, pz - qz));
      }
      const deep = .34 + .16 * fbm2(px * .7 + 3, pz * .7 + 8, 2) + Math.min(.2, Math.max(0, d - 1) * .12);
      return { h: -deep * sm(Math.min(1, d / .38)) - (vn2(px * 9, pz * 9) - .5) * .03, d };
    };
    for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
      if (!pool(x, y)) continue;
      const P = [];
      for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) {
        const px = x + i / S, pz = y + j / S, { h, d } = depthAt(px, pz), n = vn2(px * 5.3 + 1, pz * 5.3 + 7);
        tmp.copy(SILT).lerp(STONE, n > .62 ? .8 : n * .4).lerp(WEED, Math.max(0, 1 - d / .3) * .7).lerp(DEEP, Math.min(1, -h / .5) * .55);
        P.push([px, h, pz, tmp.r, tmp.g, tmp.b]);
      }
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
        const a = P[j * (S + 1) + i], b = P[j * (S + 1) + i + 1], cc = P[(j + 1) * (S + 1) + i], d = P[(j + 1) * (S + 1) + i + 1];
        for (const v of [a, cc, b, b, cc, d]) { pos.push(v[0], v[1], v[2]); col.push(v[3], v[4], v[5]); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.basinMat); m.receiveShadow = true; group.add(m);
  }

  // ----------------------------------------------------------- props
  propMat(color, o, uSelf) { return this.dissolve(new THREE.MeshStandardMaterial(Object.assign({ color: this.C(color), roughness: .85 }, o || {})), "uni", uSelf); }
  addMesh(parent, geo, mat, x, y, z) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; }

  propKey(i) {
    const k = this.cls[i], x = i % W, y = (i / W) | 0, fs = this.featSym[i];
    // an engraving seen (its glyph, kept as the square's feature): scratches, by what it's made with once that's been said
    if ((fs === 21 || fs === 24) && (k === K.ROOM || k === K.CORR || k === K.ICE) && !this.surf) return "engr:" + (this.engrKnown?.get(this.ledger + ":" + x + "," + y) || "dust");
    { // a found trap with a shape of its own (traps.js). One a boulder just filled stays open while it falls in
      const tk = TRAP_KIND[fs] || this.pitHold?.get(i)?.kind || (this.garden && this.gHoles.has(i) ? (this.gHoles.get(i) === 1 ? "hole" : "pit") : null);
      if (tk && (k === K.ROOM || k === K.CORR || k === K.ICE || SUNK[tk] && k === K.DOOR && !this.doorState[i] || tk === "web" && (k === K.DOOR && !this.doorState[i] || k === K.FEAT))) return "trap:" + tk;
    }
    { const bk = this.bridgeKey(i); if (bk) return bk; }   // the Castle's drawbridge (buildBridge)
    switch (k) {
      case K.DOOR: {
        // a doorway has nothing to hang; a broken door (farlook's word for it, patch 0033) what's left on its hinges
        if (this.doorState[i] === 0 && this.way[i] !== 3) return null;
        const wl = (xx, yy) => this.isWallAt(xx, yy) || this.kAt(xx, yy) === K.TREE;   // a door found in a hedge hangs in its line
        const horiz = wl(x - 1, y) || wl(x + 1, y);
        return "door:" + (horiz ? "h" : "v") + (this.doorState[i] === 0 ? ":broken" : "");
      }
      case K.FOUNT: return "fountain:" + this.fountKind(i);
      case K.TREE: return "tree:" + N8.reduce((m, [dx, dy], b) => m | (this.kAt(x + dx, y + dy) === K.TREE ? 1 << b : 0), 0);   // which neighbours are trees: their crowns join
      case K.BARS: {
        /* bars stand in a wall's line. Walls, doors or more bars beside them say which line; with
           none seen yet, open floor says it (floor north or south means the line runs east-west).
           The direction is in the key, so the bars turn once the hero sees what's beside them. */
        const wl = (dx, dy) => { const kk = this.kAt(x + dx, y + dy); return kk === K.WALL || kk === K.BARS || kk === K.DOOR; };
        const fl = (dx, dy) => { const kk = this.kAt(x + dx, y + dy); return kk === K.ROOM || kk === K.CORR || kk === K.FEAT || kk === K.FOUNT; };
        const h = wl(-1, 0) || wl(1, 0), v = wl(0, -1) || wl(0, 1);
        const horiz = h !== v ? h : (fl(0, -1) || fl(0, 1)) ? true : (fl(-1, 0) || fl(1, 0)) ? false : true;
        return "bars:" + (horiz ? "h" : "v");
      }
      case K.FEAT: {
        const t = this.typ[i];
        // which way remembered stairs go comes with the terrain (patch 0024: what #terrain shows, even with
        // things lying on them), else from their glyph; failing both (an old engine), guess from how the
        // hero arrived (you come down onto up stairs, and start the game on them)
        const wy = this.way[i];
        const up = wy ? wy === 1 : isUpSym(fs) || (!isDownSym(fs) && this.cameDown);
        if (t === TYP.STAIRS) return up ? "stairs:up" : "stairs:down";
        if (t === TYP.LADDER) return up ? "ladder:up" : "ladder:down";
        if (t === TYP.ALTAR) return "altar:" + (ALTAR_STONE[this.way[i]] ? this.way[i] : 0);
        if (t === TYP.THRONE) return "throne";
        if (t === TYP.SINK) return "sink";
        if (t === TYP.GRAVE) return "grave";
        return null;
      }
    }
    return null;
  }

  syncProps() {
    const C = this.C;
    for (let i = 0; i < N; i++) {
      const key = this.propKey(i); let cur = this.props.get(i);
      this.hole[i] = (key === "stairs:down" || this.cls[i] === K.POOL || this.cls[i] === K.LAVA) ? 1 : key?.startsWith("trap:") ? TRAP_CUT[key.slice(5)] : 0;
      if (cur && cur.key === key) continue;
      let fruit = null;
      if (cur && cur.tree) {
        if (key && key.startsWith("tree")) fruit = cur.tree.fruit;   // a neighbour came into view: regrown, joined to it
        else if (this.treeGoes(cur, i)) { this.props.delete(i); cur = null; }
      }
      if (cur) { this.scene.remove(cur.group); cur.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.userData.ownMap) o.material.map.dispose(); o.material.dispose(); } }); this.props.delete(i); }
      if (!key) continue;
      this.props.set(i, this.makeProp(key, i, fruit));
    }
  }

  /* a prop (door, fountain, stairs, trap, altar, throne, sink, grave, tree, bars) for the square i, in the scene. Also
     how the warm-up makes one of every kind behind the title (warmGroup), so no prop's shader waits for play */
  makeProp(key, i, fruit = null) {
    {
      const x = i % W, y = (i / W) | 0, uSelf = { value: this.visCur[i], well: key === "stairs:down" || key === "ladder:down" || key.startsWith("trap:") ? new THREE.Vector2(x, y) : null };
      const g = new THREE.Group(); g.position.set(x + .5, 0, y + .5); this.scene.add(g);
      const p = { key, group: g, uSelf, i };
      const pm = (col, o) => this.propMat(col, o, uSelf);
      pm.wrap = (mat) => this.dissolve(mat, "uni", uSelf);   // (a ready-made material: fountains.js's water)
      const [kind, sub] = key.split(":");
      if (kind === "door") {
        // the door hangs on the jamb and swings into the room (doors.js builds the leaf); what's left of a broken one hangs still
        const horiz = sub === "h", broken = key.endsWith(":broken");
        const roomAt = (dx, dy) => { const kk = this.kAt(x + dx, y + dy); return kk === K.ROOM || kk === K.FEAT || kk === K.FOUNT; };
        const pivot = new THREE.Group(), leaf = new THREE.Group(); g.add(pivot); pivot.add(leaf);
        const hgt = horiz && roomAt(0, -1) ? .42 : .96;
        /* the hinge stands .07 off the jamb and the door comes to rest at about 80 degrees (its knock about 84): the
           leaf, its straps and knuckles clear the plinth and the dressed stones, and a dark wedge stays between
           the open door and the wall, so the two don't run together */
        const OPEN = 1.4;
        if (!horiz) { pivot.position.set(0, 0, -.43); leaf.rotation.y = -Math.PI / 2; p.ang = roomAt(-1, 0) ? -OPEN : OPEN; }
        else { pivot.position.set(-.43, 0, 0); p.ang = roomAt(0, -1) ? OPEN : -OPEN; }
        buildDoor(this, leaf, pm, hgt, horiz ? (roomAt(0, -1) ? -1 : 1) : (roomAt(-1, 0) ? 1 : -1), broken, cellRng(x, y, 97));
        if (!broken) { p.pivot = pivot; p.k = this.doorState[i] === 1 ? 1 : 0; }
      } else if (kind === "fountain") {
        buildFountain(this, g, p, pm, x, y, sub, cellRng(x, y, 67), reduceMotion);   // fountains.js
      } else if (kind === "stairs") {
        // built running north, then turned a quarter so the usual south-facing camera sees them
        // side on: up stairs climb to the east, down stairs drop east into their pit
        // an old wooden stair, once boarded over (stairs.js)
        const sg = new THREE.Group(); sg.rotation.y = -Math.PI / 2; g.add(sg);
        // the boards pried off a hatch lie beside it, on plain floor: behind it if they can, where they hide nothing
        const floorAt = (dx, dy) => { const t = this.layTyp(x + dx, y + dy); return t < 0 ? this.kAt(x + dx, y + dy) === K.ROOM : t === 25; };   // from the layout: they don't move as more is seen
        const beside = sub !== "down" ? null : floorAt(0, -1) ? 0 : floorAt(-1, 0) ? 1 : floorAt(1, 0) ? 3 : floorAt(0, 1) ? 2 : null;
        buildStairs(this, sg, pm, sub, cellRng(x, y, 89), beside);
      } else if (kind === "ladder") {
        const wd = pm("#4e3a26", { flatShading: true });
        const lean = new THREE.Group(); g.add(lean); lean.rotation.x = sub === "up" ? -.25 : .25; lean.position.y = sub === "up" ? 0 : -.6;
        for (const sx of [-.2, .2]) this.addMesh(lean, new THREE.BoxGeometry(.04, 1.3, .04), wd, sx, .65, 0);
        for (let q = 0; q < 5; q++) this.addMesh(lean, new THREE.BoxGeometry(.4, .03, .03), wd, 0, .15 + q * .24, 0);
      } else if (kind === "trap") {
        const tick = buildTrap(g, pm, sub, x, y, cellRng(x, y, 83), this.soko ? "gravel" : this.cls[i] === K.CORR || this.ruin ? "dirt" : "slab", this.featSym[i], this.C(nhc(TRAP_COL[this.featSym[i]] ?? 7)));
        if (tick && !reduceMotion) p.tick = tick;
      } else if (kind === "altar") {
        this.buildAltar(g, pm, x, y, ALTAR_STONE[+sub]);
      } else if (kind === "throne") {
        this.buildThrone(g, pm);
      } else if (kind === "sink") {
        this.buildSink(g, p, pm, x, y);
      } else if (kind === "bridge") {
        this.buildBridge(g, p, pm, x, y, +sub);
      } else if (kind === "grave") {
        this.buildGrave(g, pm, i);
      } else if (kind === "engr") {   // engravings.js: cut out hard, a hair above the floor
        // (no depth written: a scratch has no height, and written, the contact shadows gave every stroke a drop shadow; drawn after the floor)
        const mat = pm("#ffffff", { map: engravingTexture(x, y, sub), alphaTest: .4, roughness: .92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
        mat.userData.ownMap = true;
        const m = new THREE.Mesh(this.engrGeo ||= new THREE.PlaneGeometry(.92, .92).rotateX(-Math.PI / 2), mat);
        m.position.y = .004; m.receiveShadow = true; m.renderOrder = 1; g.add(m);
      } else if (kind === "tree") {
        buildTree(this, g, p, pm, x, y, +sub, cellRng(x, y, 61), fruit);   // trees.js
        p.pm = pm; p.tick = (t) => tickTree(this, p, t, this.treeOcc(x, y), reduceMotion);
      } else if (kind === "bars") {
        const ir = pm("#3d3f42", { metalness: .7, roughness: .45 });
        const horiz = sub === "h";
        for (let q = -2; q <= 2; q++) this.addMesh(g, new THREE.CylinderGeometry(.025, .025, 1.1, 5), ir, horiz ? q * .2 : 0, .55, horiz ? 0 : q * .2);
        this.addMesh(g, new THREE.BoxGeometry(horiz ? 1 : .06, .06, horiz ? .06 : 1), ir, 0, 1.08, 0);
      }
      /* its many little parts as a few meshes (merge.js): a door's planks and ironwork, a well-head's stones. What
         the prop's own fields hold, and whatever its animation moves, stays apart */
      if (!NOMERGE) { const mv = movedParts(g, p.tick); if (mv) { const live = heldParts(p, g); for (const o of mv) live.add(o); mergeStatic(g, live); } }
      return p;
    }
  }

  /* lava in sight bubbles: a glowing dome swells on the surface and bursts, throwing a few embers and a
     breath of smoke; smoke also rises off it all the time, lit orange from below and going grey as it climbs.
     Only lava the hero can see now does this, so it shows nothing NetHack doesn't. */
  updateLava(dt, t) {
    if (!this.lava) {
      const C = this.C, MAXB = 28, MAXS = 48;
      const bm = new THREE.MeshStandardMaterial({ color: C("#2a0a04"), roughness: .5, emissive: C("#ff6a2a"), emissiveIntensity: 1.5 });
      const bub = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), bm, MAXB);
      bub.frustumCulled = false; bub.castShadow = false; this.entRoot.add(bub);
      const smoke = [];
      for (let k = 0; k < MAXS; k++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blobTex(), color: C("#2b2623"), transparent: true, opacity: 0, depthWrite: false }));
        sp.visible = false; sp.renderOrder = 5; this.entRoot.add(sp); smoke.push({ sp, age: 9, life: 1 });
      }
      this.lava = { bub, bubs: [], MAXB, smoke, cells: [], M4: new THREE.Matrix4(), V: new THREE.Vector3(), S: new THREE.Vector3(), Q: new THREE.Quaternion(), hot: C("#b2532a"), cold: C("#2b2623"), cT: 0 };
    }
    const L = this.lava, R = Math.random, slow = reduceMotion ? .3 : 1;
    if (!(t - L.cT < .25)) { L.cT = t; L.cells.length = 0; L.walls = []; for (let i = 0; i < N; i++) if (this.cls[i] === K.LAVA && this.visNow[i]) (this.typ[i] === 21 ? L.walls : L.cells).push(i); updateLavaMask(this, K); }
    const n = L.cells.length, pick = () => { const i = L.cells[(R() * n) | 0]; return [i % W + .1 + R() * .8, ((i / W) | 0) + .1 + R() * .8]; };
    const emb = (x, z, k) => { const BL = this.bitList; if (!BL) return; for (let j = 0; j < k; j++) BL.push({ c: [2.4, 1.0, .35], add: true, sz: 1, age: 0, tw: 9 + R() * 12, ph: R() * 9, cx: x, cz: z, drag: .6, g: .25, x: x + (R() - .5) * .06, y: -.08, z: z + (R() - .5) * .06, vx: (R() - .5) * .5, vy: .5 + R() * .9, vz: (R() - .5) * .5, life: .7 + R() * 1.1 }); };
    const puffSmoke = (x, z, big, y0 = -.06) => { const s_ = L.smoke.find((q) => q.age >= q.life); if (!s_) return; s_.age = 0; s_.life = (2.4 + R() * 1.8) * (big ? 1.2 : 1); s_.x = x; s_.z = z; s_.y = y0; s_.s0 = big ? .35 : .22; s_.rot = R() * 6; s_.sp.visible = true; };
    if (n) {
      const w = Math.min(n, 12) * dt * slow;   // the more lava in sight, the more goes on, up to a point
      if (L.bubs.length < L.MAXB && R() < w * .45) { const [x, z] = pick(); L.bubs.push({ x, z, age: 0, life: .8 + R() * 1.2, r: .035 + R() * .05 }); }
      if (R() < w * .55) { const [x, z] = pick(); puffSmoke(x, z, false); }
      if (R() < w * .12) { const [x, z] = pick(); emb(x, z, 1); }
    }
    // walls of lava smoke off their tops, and now and then spit an ember
    if (L.walls?.length) {
      const nw = L.walls.length, w = Math.min(nw, 10) * dt * slow;
      if (R() < w * .35) { const i = L.walls[(R() * nw) | 0], x = i % W, z = (i / W) | 0; puffSmoke(x + .15 + R() * .7, z + .15 + R() * .7, false, lavaWallTop(this, x, z) - .04); }
      if (R() < w * .08) { const i = L.walls[(R() * nw) | 0], x = i % W, z = (i / W) | 0, BL = this.bitList, y0 = lavaWallTop(this, x, z); if (BL) BL.push({ c: [2.4, 1.0, .35], add: true, sz: 1, age: 0, tw: 9 + R() * 12, ph: R() * 9, cx: x + .5, cz: z + .5, drag: .6, g: .25, x: x + .2 + R() * .6, y: y0, z: z + .2 + R() * .6, vx: (R() - .5) * .4, vy: .4 + R() * .6, vz: (R() - .5) * .4, life: .7 + R() * .9 }); }
    }
    if (!reduceMotion && (this.strataU?.value.z || 0) > .5 && !this.hell?.hot && !this.hell?.cold && R() < dt * .9 && this.P) {
      const gx = this.ux + ((R() * 11) | 0) - 5, gz = this.uy + ((R() * 9) | 0) - 4;
      if (inb(gx, gz) && this.visNow[idx(gx, gz)] && this.cls[idx(gx, gz)] >= 2) emb(gx + R(), gz + R(), 1);
    }
    // bubbles swell, then burst
    let m = 0;
    for (let k = L.bubs.length - 1; k >= 0; k--) {
      const b = L.bubs[k]; b.age += dt * slow;
      if (b.age >= b.life) { emb(b.x, b.z, 3 + ((R() * 4) | 0)); puffSmoke(b.x, b.z, true); L.bubs.splice(k, 1); continue; }
      const u = b.age / b.life, r = b.r * (.2 + .8 * Math.sqrt(u)) * (u > .9 ? 1 + (u - .9) * 3 : 1);
      L.V.set(b.x, -.125, b.z); L.S.set(r, r * (.5 + .5 * u), r); L.M4.compose(L.V, L.Q, L.S); L.bub.setMatrixAt(m++, L.M4);
    }
    L.S.set(0, 0, 0); L.M4.compose(L.V, L.Q, L.S); for (let k = m; k < L.MAXB; k++) L.bub.setMatrixAt(k, L.M4);
    L.bub.instanceMatrix.needsUpdate = true; L.bub.count = L.MAXB;
    // smoke climbs, spreads, drifts with the level's draught, and goes from lit-from-below to grey
    const wv = this.windU.value;
    for (const q of L.smoke) {
      if (q.age >= q.life) { if (q.sp.visible) q.sp.visible = false; continue; }
      q.age += dt * slow; const u = q.age / q.life;
      q.y += dt * slow * (.45 - .2 * u); q.x += wv.x * dt * slow * .12 * u; q.z += wv.y * dt * slow * .12 * u;
      q.sp.position.set(q.x, q.y, q.z); q.sp.scale.setScalar(q.s0 * (1 + 2.2 * u));
      q.sp.material.color.copy(L.hot).lerp(L.cold, Math.min(1, u * 2.2)); q.sp.material.rotation = q.rot + u;
      q.sp.material.opacity = .42 * Math.min(1, u * 5) * (1 - u) * (1 - u);
    }
  }
  /* weather a stone: vertex colours darkening toward the ground (splash and damp), mottled, with lichen
     where the level is alive. y0..y1 is the height range in the geometry's own frame. */
  weather(geo, y0, y1, seed, lichen) {
    const pa = geo.attributes.position, c = new Float32Array(pa.count * 3);
    for (let v = 0; v < pa.count; v++) {
      const x = pa.getX(v), y = pa.getY(v), z = pa.getZ(v), u = Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
      const n = hq(seed + Math.round(x * 30) * 7.1 + Math.round(y * 30) * 3.7 + Math.round(z * 30) * 1.3);
      let k = (.62 + .38 * sm(Math.min(1, u * 1.6))) * (.86 + .22 * n);
      const li = lichen * Math.max(0, n - .55) * 2.2 * (1 - u * .5);
      c[v * 3] = k * (1 - .22 * li); c[v * 3 + 1] = k * (1 + .04 * li); c[v * 3 + 2] = k * (1 - .3 * li);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(c, 3));
    return geo;
  }
  /* which fountain this is (fountains.js): a town's well, the Oracle's spring at Delphi (the four in her own
     room, readDelphi: so from the first sight of them, not only once she's been seen), the basement's spring on
     the first level, or a spring */
  fountKind(i) {
    if (this.town && this.town.some((v) => v)) return "well";
    const d = this.delphi, x = i % W, y = (i / W) | 0;
    if (d && x >= d[0] && x <= d[2] && y >= d[1] && y <= d[3]) return "castalia";
    return this.base >= 1 ? "basement" : "spring";
  }
  /* the Oracle's room on her level (patch 0035), as built: its floor's corners, and its middle, where she sits
     and the springs turn their basins (fountains.js). null anywhere else. */
  readDelphi() {
    const M = this.M, p = this.delphiPtr; this.delphi = this.oraclePos = null;
    if (!p || !M._sdnethack_delphi(p)) return;
    const d = this.delphi = [0, 4, 8, 12].map((o) => M.getValue(p + o, "i32"));
    this.oraclePos = [(d[0] + d[2]) >> 1, (d[1] + d[3]) >> 1];
  }
  /* an altar: a horned table of hewn stone at the back (north) of a low step. Whoever is on the square stands on
     the step in front of it (ALTAR.sy, ALTAR.sz), and what lies on the square lies on the slab (setOnProp). */
  buildAltar(g, pm, x, y, [cStep, cStone, cPan, rough]) {
    const life = this.growth?.life || 0, seed = x * 17 + y * 53;
    const step = pm(cStep, { roughness: 1, flatShading: true, vertexColors: true }), stone = pm(cStone, { roughness: rough, flatShading: true, vertexColors: true });
    // a block out of true: each corner moved by a hash of where it is, so the faces stay joined
    const block = (w, h, d, mat, px, py, pz, sh, out = .014) => {
      const geo = new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w / .16)), Math.max(1, Math.round(h / .14)), Math.max(1, Math.round(d / .14))), pa = geo.attributes.position;
      for (let v = 0; v < pa.count; v++) {
        const a = pa.getX(v), b = pa.getY(v), c = pa.getZ(v), j = (k) => (h3(Math.round(a * 50) + seed, Math.round(b * 50) + k * 31, Math.round(c * 50) + sh) - .5) * 2 * out;
        pa.setXYZ(v, a + j(1), b + j(2) * .5, c + j(3));
      }
      geo.computeVertexNormals();
      return this.addMesh(g, this.weather(geo, -h / 2 - .1, h / 2, seed + sh, life), mat, px, py, pz);
    };
    const Z = ALTAR.z, T = ALTAR.top;
    block(.9, ALTAR.sy, .88, step, 0, ALTAR.sy / 2, 0, 1, .025);                     // the step you stand on
    block(.74, .07, .34, stone, 0, ALTAR.sy + .03, Z, 2);                              // the table's foot
    block(.6, T - .1 - ALTAR.sy, .24, stone, 0, (T - .1 + ALTAR.sy) / 2, Z, 3);        // its body
    block(.72, .05, .31, stone, 0, T - .11, Z, 4);                                     // a moulding under the slab
    block(ALTAR.w, .09, ALTAR.d, stone, 0, T - .045, Z, 5);                            // the slab
    const pan = this.addMesh(g, new THREE.PlaneGeometry(ALTAR.w - .2, ALTAR.d - .15), pm(cPan, { roughness: 1 }), 0, T + .008, Z); pan.rotation.x = -Math.PI / 2; pan.castShadow = false;   // its worn hollow
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {                              // a horn at each corner
      const h = this.addMesh(g, this.weather(new THREE.ConeGeometry(.06, .15, 4), -.2, .075, seed + sx + sz * 3, life), stone, sx * (ALTAR.w / 2 - .05), T + .07, Z + sz * (ALTAR.d / 2 - .05));
      h.rotation.y = Math.PI / 4;
    }
  }
  /* crossing an altar's table (coming onto it from behind), a figure goes up and over it: how high its feet are */
  altarLift(wx, wz) {
    for (const o of [0, .3]) {   // in the altar's square, or about to step in from the north
      const cx = Math.floor(wx), cz = Math.floor(wz + o);
      if (cx < 0 || cz < 0 || cx >= W || cz >= H || this.props.get(idx(cx, cz))?.key.split(":")[0] !== "altar") continue;
      const ex = Math.abs(wx - cx - .5) - ALTAR.w / 2, ez = Math.abs(wz - cz - .5 - ALTAR.z) - ALTAR.d / 2;
      return (ALTAR.top + .02 - ALTAR.sy) * (1 - sm(Math.min(1, Math.max(0, ex / .2)))) * (1 - sm(Math.min(1, Math.max(0, ez / .2))));
    }
    return 0;
  }
  /* a throne: a gilded seat with arms and a crested back on a low dais, facing the camera's side (south). Whoever
     stops on the square sits down on it; what lies there lies on the dais in front (setOnProp). */
  buildThrone(g, pm) {
    const C = this.C, B = THREE.BoxGeometry, T = THRONE;
    const au = pm("#5f4b1e", { metalness: .4, roughness: .66, flatShading: true, emissive: C(PAL.yellow), emissiveIntensity: .03 }), dk = pm("#3f3114", { metalness: .5, roughness: .55, flatShading: true });
    const cloth = pm("#3a1417", { roughness: 1 }), st = pm("#443f38", { roughness: 1, flatShading: true });
    this.addMesh(g, new B(.92, T.sy, .9), st, 0, T.sy / 2, 0);
    this.addMesh(g, new B(.56, T.seat - T.sy - .05, .42), dk, 0, (T.seat - .05 + T.sy) / 2, -.12);      // the seat's box
    this.addMesh(g, new B(.6, .04, .46), au, 0, T.seat - .04, -.12);
    this.addMesh(g, new B(.44, .03, .38), cloth, 0, T.seat - .01, -.11);                                // a worn cushion
    this.addMesh(g, new B(.56, .66, .07), au, 0, T.seat + .25, T.back);                               // the back: low enough to see past
    this.addMesh(g, new B(.4, .44, .02), cloth, 0, T.seat + .25, T.back + .04);
    this.addMesh(g, new THREE.OctahedronGeometry(.13, 0), au, 0, T.seat + .6, T.back).scale.set(1.3, 1, .5);   // a crest
    for (const sx of [-1, 1]) {
      this.addMesh(g, new B(.08, .95, .1), au, sx * .29, T.sy + .475, T.back);                       // posts, and a knob on each
      this.addMesh(g, new THREE.OctahedronGeometry(.07, 0), au, sx * .29, T.sy + 1.0, T.back);
      this.addMesh(g, new B(.08, .22, .08), dk, sx * .29, T.seat + .07, .05);                           // arms
      this.addMesh(g, new B(.1, .05, .46), au, sx * .29, T.seat + .2, -.11);
      this.addMesh(g, new THREE.OctahedronGeometry(.06, 0), au, sx * .29, T.seat + .21, .13);
    }
  }
  /* coming onto a throne from behind, a figure goes round its back rather than through it: how far to the side */
  throneSide(wx, wz) {
    for (const o of [0, .3]) {
      const cx = Math.floor(wx), cz = Math.floor(wz + o);
      if (cx < 0 || cz < 0 || cx >= W || cz >= H || this.props.get(idx(cx, cz))?.key !== "throne") continue;
      const rx = wx - cx - .5, ex = Math.abs(rx) - .35, ez = Math.abs(wz - cz - .5 - THRONE.back) - .06;
      const f = (1 - sm(Math.min(1, Math.max(0, ex / .2)))) * (1 - sm(Math.min(1, Math.max(0, ez / .24))));
      return f * (rx < 0 ? -1 : 1) * Math.max(0, .6 - Math.abs(rx));
    }
    return 0;
  }
  /* in a pit you stand in it: how far down, by how far in over the edge */
  pitDrop(wx, wz) {
    const cx = Math.floor(wx), cz = Math.floor(wz), key = inb(cx, cz) ? this.props.get(idx(cx, cz))?.key : null;
    if (key?.startsWith("trap:") && SUNK[key.slice(5)]) return -SUNK[key.slice(5)] * (1 - sm(Math.min(1, Math.max(0, (Math.max(Math.abs(wx - cx - .5), Math.abs(wz - cz - .5)) - PLATE.h + .06) / .13))));
    if (key !== "trap:pit" && key !== "trap:spiked") return 0;
    return -PIT.stand * (1 - sm(Math.min(1, Math.max(0, (Math.hypot(wx - cx - .5, wz - cz - .5) - .14) / .22))));
  }
  /* what lies on an altar's square lies on the slab, to one side, so whoever stands before it doesn't hide it.
     A statue is too big for that: it stands on the step. On a throne's square it lies on the dais, in front. */
  setOnProp(it, on) {
    const gp = it.group.position, gr = it.group.rotation, cx = it.x + .5, cz = it.y + .5;
    if (it.floorAt === undefined) it.floorAt = [gp.x, gp.y, gp.z, gr.y];
    it.onProp = on;
    const [fx, fy, fz, fr] = it.floorAt;
    if (!on) { gp.set(fx, fy, fz); gr.y = fr; return; }
    if (SUNK[on]) { gp.set(fx, fy - SUNK[on], fz); return; }
    if (on === "pit") { gp.set(cx + (fx - cx) * .5, fy - PIT.depth + .1, cz - .13 + (fz - cz) * .4); return; }
    if (on === "throne") { gp.set(it.kind === "statue" ? cx : cx + (cellRng(it.x, it.y, 23)() < .5 ? -.28 : .28), THRONE.sy, cz + .32); return; }
    if (it.kind === "statue") { gp.set(cx, ALTAR.sy, cz + ALTAR.sz); return; }
    const side = cellRng(it.x, it.y, 23)() < .5 ? -1 : 1, long = it.kind === "corpse" || it.kind === "weapon", L = it.size ? Math.max(it.size.w, it.size.d) : 0;
    gp.set(cx + side * Math.max(0, Math.min(long ? .16 : .24, .46 - L / 2)), ALTAR.top, cz + ALTAR.z);
    if (long && !it.lie) gr.y = Math.PI / 2 * side + (fr % 1 - .5) * .3;   // laid along the slab, near enough
  }
  /* a sink, played straight: an enamelled pedestal basin gone grey with grime, a splashback with two taps, a
     rust ring round the drain, a little standing water. The tap drips, slowly and not quite regularly: a bead
     swells at the spout, lets go, and rings the water. */
  buildSink(g, p, pm, x, y) {
    const side = THREE.DoubleSide;
    const enamel = pm("#86827a", { roughness: .38, side, vertexColors: true }), iron = pm("#5d5c57", { metalness: .6, roughness: .45 });
    const ped = new THREE.LatheGeometry([[.1, 0], [.12, 0], [.12, .03], [.075, .07], [.058, .28], [.07, .33], [.1, .355], [.0, .355]].map(([r, h]) => new THREE.Vector2(r, h)), 12);
    this.addMesh(g, this.weather(ped, 0, .4, x * 7 + y * 3, 0), enamel, 0, 0, 0);
    const bowl = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    this.weather(bowl, -1, 0, x * 5 + y, 0);
    const bw = this.addMesh(g, bowl, enamel, 0, .53, 0); bw.scale.set(.3, .16, .23);
    const rim = this.addMesh(g, this.weather(new THREE.TorusGeometry(1, .07, 5, 22), -1, 1, x + y * 9, 0), enamel, 0, .53, 0); rim.rotation.x = Math.PI / 2; rim.scale.set(.3, .23, .3);
    this.addMesh(g, this.weather(new THREE.BoxGeometry(.52, .16, .035), -.2, .08, x * 3 + y, 0), enamel, 0, .6, -.245);   // splashback
    for (const sx of [-.11, .11]) {                                                                 // the taps
      this.addMesh(g, new THREE.CylinderGeometry(.018, .022, .06, 6), iron, sx, .565, -.21);
      const h = this.addMesh(g, new THREE.BoxGeometry(.07, .012, .012), iron, sx, .6, -.21); h.rotation.y = sx > 0 ? .5 : -.3;
    }
    this.addMesh(g, new THREE.CylinderGeometry(.016, .016, .12, 6), iron, 0, .6, -.17).rotation.x = Math.PI / 2;   // the spout
    this.addMesh(g, new THREE.CylinderGeometry(.017, .014, .04, 6), iron, 0, .58, -.115);
    const wb = -.03;   // where the water stands, a little forward of the drain
    const rust = this.addMesh(g, new THREE.RingGeometry(.018, .07, 14, 1), pm("#4e3220", { roughness: 1 }), 0, .375, wb); rust.rotation.x = -Math.PI / 2; rust.castShadow = false;
    const drain = this.addMesh(g, new THREE.CircleGeometry(.018, 8), pm("#0b0b0c", { roughness: 1 }), 0, .376, wb); drain.rotation.x = -Math.PI / 2;
    const wgeo = new THREE.CircleGeometry(.11, 20, 0, Math.PI * 2); wgeo.rotateX(-Math.PI / 2);
    const wat = this.addMesh(g, wgeo, pm("#1b2633", { roughness: .1, metalness: .2, transparent: true, opacity: .8 }), 0, .382, wb); wat.castShadow = false;
    const drop = this.addMesh(g, new THREE.SphereGeometry(.014, 6, 4), pm("#8fa3b8", { roughness: .05, metalness: .1 }), 0, .56, -.115); drop.castShadow = false;
    const st = { next: 1 + Math.random() * 2, swell: 0, fall: -1, hit: -9 };
    p.tick = (t) => {
      const dtt = Math.min(.05, t - (st.last ?? t)) * (reduceMotion ? .35 : 1); st.last = t;
      if (st.fall < 0) {   // swelling at the spout
        st.swell += dtt / st.next; const k = Math.min(1, st.swell);
        drop.scale.setScalar(.25 + .75 * k); drop.position.set(0, .56 - .008 * k, -.115);
        if (k >= 1) { st.fall = 0; st.vy = 0; }
      } else {             // falling
        st.vy -= 9.8 * dtt; drop.position.y += st.vy * dtt * .55; drop.scale.set(.85, 1.3, .85);
        if (drop.position.y <= .385) { st.hit = t; st.fall = -1; st.swell = 0; st.next = 1.8 + Math.random() * 2.6; drop.position.y = .56; }
      }
      const age = t - st.hit, pa = wgeo.attributes.position, a = pa.array;
      if (age < 2.5) {
        for (let v = 0; v < pa.count; v++) {
          const d = Math.hypot(a[v * 3], a[v * 3 + 2] - (-.115 - wb)), front = age * .22;
          a[v * 3 + 1] = .004 * Math.exp(-age * 2.2) * Math.sin(d * 90 - age * 16) * Math.exp(-Math.abs(d - front) * 30);
        }
        pa.needsUpdate = true; wgeo.computeVertexNormals();
      }
    };
  }
  /* Your grave. You die: you go down on your back (states.js, as if knocked out), lie a moment, and sink as
     the earth heaves up into a mound over you; then the headstone comes up out of the floor at your head,
     shedding earth. The same stone as the dungeon's own graves (buildGrave), so the next one to come by
     will find you among them. */
  dig(t) {
    /* the stone stands at the north end like every grave here (never in a wall, and its face to you); the hero
       turned to face you as they fell (fallDown), so they lie with their head under it */
    const P = this.P;
    // on stairs, a fountain, an altar (anything standing on the square) there's no digging: you lie where you fell
    if (this.props.get(idx(P.x, P.y))) { this.grave = { g: new THREE.Group(), none: true, t0: t }; return; }
    const g = new THREE.Group(); g.position.set(P.dx, 0, P.dz); this.scene.add(g);
    const uSelf = { value: 1 };
    this.buildGrave(g, (col, o) => this.propMat(col, o, uSelf), idx(P.x, P.y), true);
    const { stone, mound } = g.userData.grave;
    this.grave = { g, t0: t, stone, mound, tufts: [], ms: mound.scale.clone(), shed: 0, lampAt: new THREE.Vector3(P.dx + .12, .5, P.dz + .4) };
    // new: the stone fresh cut and pale, leaning back a little to take the light on its face, no grass yet
    stone.children[0].material.color.copy(this.C("#a39e94")); stone.rotation.x = -.24;
    stone.userData.y0 = stone.position.y; stone.position.y = -.6; mound.scale.set(.001, .001, .001);
  }
  tendGrave(P, t) {
    if (this.grave.none) return;
    const G = this.grave, el = t - G.t0, sm = (a, b) => { const k = Math.min(1, Math.max(0, (el - a) / (b - a))); return k * k * (3 - 2 * k); };
    const sink = sm(1.6, 3.6), heave = sm(1.7, 3.4), rise = sm(2.9, 4.6);
    P.inner.position.y -= .3 * sink;
    G.buried = sink >= 1;
    G.mound.scale.set(G.ms.x * (.4 + .6 * heave), G.ms.y * heave * (1 + .25 * Math.sin(Math.PI * heave)), G.ms.z * (.5 + .5 * heave));
    G.stone.position.y = G.stone.userData.y0 - .6 * (1 - rise);
    if (rise >= 1) for (const o of G.tufts) o.visible = true;
    // earth thrown off as the stone comes up, and as the mound heaves
    if (!reduceMotion && this.bitList && ((rise > 0 && rise < .9) || (heave > .05 && heave < .8)) && t > G.shed) {
      G.shed = t + .05;
      const a = Math.random() * Math.PI * 2, sp = .3 + Math.random() * .5, v = .22 + Math.random() * .12, up = rise > 0 && rise < .9;
      const ox = 0, oz = up ? -.3 : 0;
      this.bitList.push({ x: G.g.position.x + ox + Math.cos(a) * .12, y: .05, z: G.g.position.z + oz + Math.sin(a) * .12, vx: Math.cos(a) * sp, vy: .6 + Math.random() * 1.1, vz: Math.sin(a) * sp, g: 7, drag: 1.4, life: .5 + Math.random() * .4, age: 0, c: [v * 1.3, v, v * .75], add: false, sz: Math.random() < .5 ? 1 : 2 });
    }
  }

  /* a grave, old, and let alone a long time. The paving was taken up for it and never put back right: the earth
     lies in a hole in the floor, sunk in the middle the way an old grave settles, with a lip of spoil, clods
     strewn on the slabs and the broken edges of the paving tipped up round it. Over it a heavy headstone, sunk
     to the shoulder at one corner and leaning, its top worn round, or squared, or snapped off (the piece lies in
     the dirt), runoff streaking its face dark from the top. The epitaph is cut lines only (NetHack reads it to
     you when you stand on it). On the living upper levels grass has taken it; further down nothing grows.
     fresh: your own (dig): a clean stone over a heap of loose earth, nothing round it yet. */
  buildGrave(g, pm, i, fresh = false) {
    const r = (k) => hq(i * 5.17 + k) - .5, seed = i * 13 + 7;
    const gro = this.growth || { life: 0, dead: 0 }, life = gro.life || 0;
    const st = pm("#3f3c38", { flatShading: true, roughness: .97, vertexColors: true }), cut = pm("#121110", { roughness: 1 });
    const form = fresh ? 0 : Math.floor(hq(i * 2.31 + 4) * 3);   // 0 round, 1 shouldered, 2 snapped off
    const w = .2 + r(6) * .04, h = .34 + r(7) * .08, d = .095, sink = fresh ? .06 : .1 + (r(8) + .5) * .06;
    const tops = Array.from({ length: 9 }, (_, k) => hq(seed + k * 3.3));
    const topAt = (x) => {
      const u = x / w;
      if (form === 0) return h + w * Math.sqrt(Math.max(0, 1 - u * u));
      if (form === 1) return h + .05 + .09 * Math.max(0, 1 - u * u * 1.6);
      const f = (u + 1) * 4, k = Math.min(7, Math.floor(f)), t = f - k;   // a break: jagged, low on one side
      return h * (.52 + .2 * (u * (r(9) > 0 ? 1 : -1) + 1) * .5) + .06 * (tops[k] * (1 - t) + tops[k + 1] * t);
    };
    const geo = new THREE.BoxGeometry(2 * w, 1, d, 8, 12, 2), pa = geo.attributes.position;
    for (let v = 0; v < pa.count; v++) {
      const x = pa.getX(v), y = pa.getY(v) + .5, z = pa.getZ(v), top = topAt(x) + sink;
      const yy = y * top - sink, edge = Math.max(Math.abs(x) / w, y) > .97 || Math.abs(z) > d * .45;
      const j = (k, a) => (h3(Math.round(x * 60) + seed, Math.round(y * 60) + k * 31, Math.round(z * 60)) - .5) * 2 * a;
      const chip = fresh ? 0 : edge ? .014 : .004;   // worn at the edges, the corners knocked off
      pa.setXYZ(v, x + j(1, chip), yy + j(2, chip * .7) * (yy > 0 ? 1 : 0), z + j(3, chip * .8));
    }
    geo.computeVertexNormals();
    const y1 = h + w;
    this.weather(geo, -sink, y1, i * 3.1, fresh ? 0 : .35 + life);
    if (!fresh) {   // runoff: dark streaks from the top, down the face, fading as they go
      const c = geo.attributes.color.array;
      for (let v = 0; v < pa.count; v++) {
        const x = pa.getX(v), y = pa.getY(v), s = hq(seed + Math.round(x * 28) * 5.3), u = Math.max(0, y) / y1;
        const streak = Math.max(0, s - .45) / .55 * (.35 + .65 * u), top = sm(Math.min(1, Math.max(0, (u - .78) / .22)));
        const k = (1 - .5 * streak) * (1 - .25 * top);
        c[v * 3] *= k; c[v * 3 + 1] *= k * (1 + .05 * top * life); c[v * 3 + 2] *= k;
      }
    }
    const stone = new THREE.Group(); stone.position.set(r(1) * .08, 0, -.3); g.add(stone);
    if (fresh) stone.rotation.set(-.08, r(3) * .2, r(4) * .1);
    else stone.rotation.set(-.2 + (r(2) + .5) * .38, r(3) * .3, r(4) * .28);   // back, or tipping over the grave
    this.addMesh(stone, geo, st, 0, 0, 0);
    const lines = [[.36, .14], [.29, .25], [.235, .19], [.18, .22], [.125, .16]];
    for (const [ly, lw] of lines) {
      if (form === 2 && ly > h * .5) continue;   // gone with the top
      if (!fresh && hq(i * 1.7 + ly * 13) < .3) continue;   // worn away
      this.addMesh(stone, new THREE.BoxGeometry(lw * (.8 + .3 * hq(i + ly * 9)), .014, .01), cut, (hq(i + ly * 5) - .5) * .02, ly, d / 2 + .001);
    }
    // the earth: a heap when it's new; old, it's settled into the hole, low in the middle with a lip of spoil
    const mg = new THREE.SphereGeometry(1, 16, 8), ma = mg.attributes.position;
    for (let v = 0; v < ma.count; v++) {
      let x = ma.getX(v), y = ma.getY(v), z = ma.getZ(v);
      const f = 1 + .12 * (hq(i * 3.3 + Math.round(x * 40) * 7.1 + Math.round(y * 40) * 3.7 + Math.round(z * 40) * 1.3) - .5);
      if (!fresh) {   // settled: low in the middle, the lip higher, and squared to the hole it lies in
        const rr = Math.hypot(x, z); if (y > 0) y *= .22 + .78 * rr * rr;
        if (rr > 1e-4) { const cx = x / rr, cz = z / rr, q = 1 / Math.pow(cx ** 4 + cz ** 4, .25); x *= q; z *= q; }
      }
      ma.setXYZ(v, x * f, y * f, z * f);
    }
    mg.computeVertexNormals();
    const earth = pm(fresh ? "#3a2c20" : life > .15 ? "#231b14" : "#1b1612", { roughness: 1, flatShading: true });
    const mound = this.addMesh(g, mg, earth, r(5) * .03, fresh ? -.015 : -.004, .1);
    if (fresh) mound.scale.set(.27, .075, .36); else mound.scale.set(.24, .05, .35);
    const loose = [];
    if (!fresh) {
      // the paving, broken where it was lifted: its edges tipped up round the hole, half in the dirt
      const slab = pm("#3c3934", { flatShading: true, roughness: .95 }), n = 4 + Math.floor(hq(i * 4.1) * 3);
      for (let k = 0; k < n; k++) {
        const a = (k + .5 + r(60 + k) * .6) / n * Math.PI * 2, rad = .05 + .04 * (r(70 + k) + .5), sh = new THREE.Shape();
        for (let q = 0; q < 5; q++) { const b = q / 5 * Math.PI * 2 + r(80 + k * 5 + q) * .8, rq = rad * (.6 + .6 * (r(90 + k * 5 + q) + .5)); q ? sh.lineTo(Math.cos(b) * rq * 1.4, Math.sin(b) * rq) : sh.moveTo(Math.cos(b) * rq * 1.4, Math.sin(b) * rq); }
        const sg = new THREE.ExtrudeGeometry(sh, { depth: .022, bevelEnabled: false }); sg.rotateX(-Math.PI / 2);
        const ex = Math.cos(a) * .3, ez = .1 + Math.sin(a) * .41, m = this.addMesh(g, sg, slab, ex, -.008, ez);
        m.rotation.set(Math.sin(a) * (.18 + .2 * (r(100 + k) + .5)), a + r(110 + k), -Math.cos(a) * (.18 + .2 * (r(120 + k) + .5)));   // the inner edge sunk, the outer lifted
        m.castShadow = false; loose.push(m);
      }
      // the snapped-off top, face up in the dirt at the stone's foot
      if (form === 2) {
        const pg = new THREE.CylinderGeometry(w * .8, w * .85, .07, 7, 1, false, 0, Math.PI); pg.scale(1, 1, .55);
        const m = this.addMesh(g, this.weather(pg, -.035, .035, seed + 9, .3 + life), st, r(130) * .1 + .06, .01, -.08 + r(131) * .06);
        m.rotation.set(.12, r(132) * 1.2 + .3, .1); loose.push(m);
      }
      // clods thrown on the slabs
      const nc = 4 + Math.floor(hq(i * 6.7) * 4);
      for (let k = 0; k < nc; k++) {
        const a = r(140 + k) * 6.28, rr = .3 + .16 * (r(150 + k) + .5), s = .012 + .016 * (r(160 + k) + .5);
        const m = this.addMesh(g, new THREE.DodecahedronGeometry(s, 0), earth, Math.cos(a) * rr * .85, s * .3, .1 + Math.sin(a) * rr * 1.2);
        m.scale.y = .6; m.castShadow = false; loose.push(m);
      }
    }
    const tufts = [];
    if (!fresh && (gro.life > .15 || gro.dead > .15)) {
      const tuft = pm(gro.life > .15 ? "#4a5236" : "#5d5240", { flatShading: true, roughness: 1 }), n = Math.round(2 + 4 * Math.max(gro.life, gro.dead * .6));
      for (let k = 0; k < n; k++) {
        const a = r(10 + k) * 6.2, rr = .55 + .4 * (r(20 + k) + .5), tx = Math.cos(a) * .25 * rr, tz = .1 + Math.sin(a) * .36 * rr, ty = .02 * Math.sqrt(Math.max(0, 1 - rr * rr));
        for (let b = 0; b < 3; b++) { const m = this.addMesh(g, new THREE.ConeGeometry(.012, .06 + .03 * (r(30 + k * 3 + b) + .5), 3), tuft, tx + (b - 1) * .014, ty + .03, tz + r(40 + b) * .02); m.rotation.set(r(50 + b) * .7, 0, (b - 1) * .4); m.castShadow = false; tufts.push(m); }
      }
    }
    g.userData.grave = { stone, mound, tufts, loose };
  }

  /* the drawbridge (the Castle's): NetHack keeps it as two squares, the bridge's own in the moat (DRAWBRIDGE_UP over
     the water, or DRAWBRIDGE_DOWN) and the wall square it shuts (DBWALL, a doorway once it's down). It's built on
     the bridge's square, hinged at the foot of that wall: a deck of heavy black timber on three cross beams, iron
     straps and studs across it, an iron shoe on its far end, and a chain from each far corner up into a slot in the
     wall either side of the gate. Raised, it stands shut against the gate, its underside and beams to the moat,
     the chains wound in; lowered, it lies across the water onto the far bank, the chains run out taut. When it
     goes up or down (NetHack's "You see a drawbridge going up!") it swings on the hinge, slowly, the chains paying
     out or winding in through their slots, and comes down with a jolt that throws up grit.
     d: which way the wall is from the bridge (ORTHO's order). */
  bridgeKey(i) {
    const x = i % W, y = (i / W) | 0, ty = this.typ[i], fs = this.featSym[i];
    const down = ty === 34 || fs === 42 || fs === 43, up = ty === 19 || this.cls[i] === K.POOL;
    if (!down && !up) return null;
    for (let d = 0; d < 4; d++) {
      const [dx, dy] = ORTHO[d]; if (!inb(x + dx, y + dy)) continue;
      const j = idx(x + dx, y + dy), t2 = this.typ[j], f2 = this.featSym[j];
      if (t2 === 12 || f2 === 44 || f2 === 45 || down && t2 === 23) return "bridge:" + d;
    }
    return null;
  }
  buildBridge(g, p, pm, x, y, d) {
    const [dx, dy] = ORTHO[d], wi = idx(x + dx, y + dy), R = cellRng(x, y, 91), L = 1.04, HW = .44;
    const isDown = () => this.typ[i0] === 34 || this.typ[wi] === 23 || (this.typ[wi] !== 12 && (this.featSym[i0] === 42 || this.featSym[i0] === 43));
    const i0 = idx(x, y), hgt = this.lowWall(x + dx, y + dy) ? .42 : .96;
    // the hinge: at the foot of the wall's face, its local +z out across the moat
    const pivot = new THREE.Group(); pivot.position.set(dx * .46, .015, dy * .46); pivot.rotation.y = Math.atan2(-dx, -dy); g.add(pivot);
    const leaf = new THREE.Group(); pivot.add(leaf);
    const wood = pm("#2a2119", { flatShading: true, roughness: .93, vertexColors: true }), beamM = pm("#1c1610", { flatShading: true, roughness: .95 });
    const iron = pm("#222326", { metalness: .55, roughness: .62, flatShading: true }), slot = pm("#060505", { roughness: 1 });
    const tone = (geo, k, wetAt) => {   // each timber its own shade, dark and wet toward the ends (where it meets the water and the wall)
      const pa = geo.attributes.position, c = new Float32Array(pa.count * 3);
      for (let v = 0; v < pa.count; v++) { const z = pa.getZ(v) + (wetAt || 0), wet = Math.max(0, 1 - Math.min(z, L - z) / .22); const n = .9 + .2 * h3(Math.round(pa.getX(v) * 40), Math.round(z * 40), d * 7 + 3), q = k * n * (1 - .35 * wet); c[v * 3] = q; c[v * 3 + 1] = q * .97; c[v * 3 + 2] = q * .92; }
      geo.setAttribute("color", new THREE.BufferAttribute(c, 3)); return geo;
    };
    // the deck: six planks along it (upright, like a door's boards, when it's raised), worn, a little warped
    const PW = HW * 2 / 6;
    for (let q = 0; q < 6; q++) {
      const len = L - .02 - R() * .04, geo = new THREE.BoxGeometry(PW - .008, .05, len, 1, 1, 4);
      geo.translate(0, -.025, len / 2);
      const m = this.addMesh(leaf, tone(geo, .78 + .3 * R()), wood, -HW + PW * (q + .5), (R() - .5) * .008, 0);
      m.rotation.z = (R() - .5) * .03;
    }
    for (const z of [.14, .52, .9]) this.addMesh(leaf, new THREE.BoxGeometry(HW * 2 - .04, .055, .085), beamM, 0, -.075, z);   // cross beams under it
    for (const z of [.3, .74]) {   // iron straps over it, studded
      this.addMesh(leaf, new THREE.BoxGeometry(HW * 2 - .02, .008, .036), iron, 0, .003, z);
      for (let q = 0; q < 6; q++) this.addMesh(leaf, new THREE.BoxGeometry(.012, .01, .012), iron, -HW + PW * (q + .5), .008, z);
    }
    this.addMesh(leaf, new THREE.BoxGeometry(HW * 2, .035, .03), iron, 0, -.02, L - .015);   // the iron shoe on its far end
    const CX = HW - .05, CZ = L - .08;
    for (const sd of [-1, 1]) {
      this.addMesh(leaf, new THREE.BoxGeometry(.07, .01, .07), iron, sd * CX, .005, CZ);   // the chain's plate, and its ring
      const ring = this.addMesh(leaf, new THREE.TorusGeometry(.022, .006, 4, 8), iron, sd * CX, .02, CZ); ring.rotation.y = Math.PI / 2;
      this.addMesh(pivot, new THREE.CylinderGeometry(.028, .028, .14, 6).rotateZ(Math.PI / 2), iron, sd * (HW - .14), 0, 0);   // the hinge's knuckles
      this.addMesh(pivot, new THREE.BoxGeometry(.075, .07, .03), slot, sd * (HW + .14), hgt - .12, -.03);   // the slot in the wall the chain runs into
    }
    // the chains: one mesh for both, its links laid along again whenever the deck moves (and only then)
    const lg = new THREE.TorusGeometry(.017, .0055, 3, 7).toNonIndexed(), P0 = lg.attributes.position.array, N0 = lg.attributes.normal.array, S = .03, MAXL = 52;
    const cpos = new Float32Array(MAXL * 2 * P0.length), cnrm = new Float32Array(MAXL * 2 * P0.length);
    const cg = new THREE.BufferGeometry(); cg.setAttribute("position", new THREE.BufferAttribute(cpos, 3)); cg.setAttribute("normal", new THREE.BufferAttribute(cnrm, 3));
    cg.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .5, .5), 1.6);
    const chain = this.addMesh(pivot, cg, iron, 0, 0, 0); chain.castShadow = true;
    const mx = new THREE.Matrix4(), nm = new THREE.Matrix3(), ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();
    const lay = (ang) => {
      const c = Math.cos(ang), s = Math.sin(ang); let o = 0;
      for (const sd of [-1, 1]) {
        const ex = sd * CX, ey = .02 * c - CZ * s, ez = .02 * s + CZ * c, axx = sd * (HW + .14), ayy = hgt - .12, azz = -.03;   // the deck's ring (turned with it) to the wall's slot
        ax.set(axx - ex, ayy - ey, azz - ez); const D = ax.length(); ax.normalize();
        ay.crossVectors(ax, up); if (ay.lengthSq() < 1e-6) ay.set(1, 0, 0); ay.normalize(); az.crossVectors(ax, ay);
        const n = Math.min(MAXL, Math.max(0, Math.floor(D / S)));
        for (let q = 0; q < MAXL; q++, o += P0.length) {
          if (q >= n) { cpos.fill(0, o, o + P0.length); continue; }   // wound in, in the wall
          const t_ = (q + .5) * S, tw = q % 2;
          mx.makeBasis(ax, tw ? ay : az, tw ? az : ay).scale(v.set(1.5, 1, 1)).setPosition(ex + ax.x * t_, ey + ax.y * t_, ez + ax.z * t_);
          nm.getNormalMatrix(mx);
          for (let w = 0; w < P0.length; w += 3) {
            v.set(P0[w], P0[w + 1], P0[w + 2]).applyMatrix4(mx); cpos[o + w] = v.x; cpos[o + w + 1] = v.y; cpos[o + w + 2] = v.z;
            v.set(N0[w], N0[w + 1], N0[w + 2]).applyMatrix3(nm).normalize(); cnrm[o + w] = v.x; cnrm[o + w + 1] = v.y; cnrm[o + w + 2] = v.z;
          }
        }
      }
      cg.attributes.position.needsUpdate = cg.attributes.normal.needsUpdate = true;
    };
    const UP = -Math.PI / 2, DUR = .85;   // a quarter turn in that long: quick enough for the drawbridge squish (open, close, open...) to keep pace with the game
    const st = p.bridge = { leaf, chain, ang: isDown() ? 0 : UP, laid: null, jolt: -9 };
    const set = (a) => { leaf.rotation.x = a; if (st.laid === null || Math.abs(a - st.laid) > 1e-4) { lay(a); st.laid = a; } };
    set(st.ang);
    p.tick = (t) => {
      const target = isDown() ? 0 : UP, dtt = Math.min(.1, t - (st.t ?? t)); st.t = t;
      if (st.ang !== target) {
        if (reduceMotion) st.ang = target;
        else {
          const k = Math.abs(st.ang - UP) / (Math.PI / 2), sp = (Math.PI / 2) / DUR * (target === 0 ? .55 + 1.1 * k * k : 1);   // coming down it gathers speed as it falls past upright
          st.ang += Math.sign(target - st.ang) * Math.min(Math.abs(target - st.ang), sp * dtt);
          if (st.ang === target && target === 0) {   // down: a jolt, grit thrown up along its far end
            st.jolt = t;
            if (this.bitList && this.visNow[i0]) for (let q = 0; q < 14; q++) { const a = Math.random() * Math.PI * 2, s_ = .2 + Math.random() * .4, gx = x + .5 - dx * .55 + (dy ? (Math.random() - .5) * .9 : 0), gz = y + .5 - dy * .55 + (dx ? (Math.random() - .5) * .9 : 0);
              this.bitList.push({ x: gx, y: .04, z: gz, vx: Math.cos(a) * s_, vy: .5 + Math.random() * .8, vz: Math.sin(a) * s_, g: 7, drag: 1.6, life: .4 + Math.random() * .4, age: 0, c: [.2, .17, .13], add: false, sz: Math.random() < .5 ? 1 : 2 }); }
          }
        }
      }
      const j = t - st.jolt, jolt = j >= 0 && j < .6 ? -.035 * Math.exp(-j * 7) * Math.cos(j * 38) : 0;
      set(st.ang + jolt);
    };
  }

  // ----------------------------------------------------- memory layer
  /* what you remember is ASCII: one glyph atlas, one tiny data texture of which glyph goes where */
  initGlyphLayer() {
    // AP pixels = one map square; each atlas slot is 1.5 squares wide so one glyph's glow never reaches the next
    const AP = 64, SLOT = AP * 1.5;
    this.atlasCv = document.createElement("canvas"); this.atlasCv.width = 16 * SLOT; this.atlasCv.height = 6 * SLOT;
    this.atlasTex = new THREE.CanvasTexture(this.atlasCv); this.atlasTex.flipY = false;
    this.atlasTex.minFilter = THREE.LinearFilter; this.atlasTex.generateMipmaps = false;
    this.drawAtlas = () => {
      const g = this.atlasCv.getContext("2d");
      g.clearRect(0, 0, this.atlasCv.width, this.atlasCv.height);
      g.font = `500 ${Math.round(AP * .74)}px "IBM Plex Mono", ui-monospace, Menlo, monospace`;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillStyle = "#fff"; g.shadowColor = "#fff"; g.shadowBlur = AP * .24;
      for (let c = 0; c < 96; c++) g.fillText(String.fromCharCode(c + 32), (c % 16 + .5) * SLOT, (Math.floor(c / 16) + .5) * SLOT + .03 * AP);
      this.atlasTex.needsUpdate = true;
    };
    this.drawAtlas();
    if (document.fonts && document.fonts.load) document.fonts.load('500 30px "IBM Plex Mono"').then(() => this.drawAtlas()).catch(() => {});
    this.glyphData = new Uint8Array(N * 4);
    this.glyphTex = new THREE.DataTexture(this.glyphData, W, H, THREE.RGBAFormat);
    this.glyphTex.magFilter = this.glyphTex.minFilter = THREE.NearestFilter; this.glyphTex.needsUpdate = true;
    // the palette in sRGB bytes, decoded in the shader as the prototype did
    const pd = new Uint8Array(16 * 4);
    NHC.forEach((hex, k) => { const c = new THREE.Color(hex); pd[k * 4] = c.r * 255; pd[k * 4 + 1] = c.g * 255; pd[k * 4 + 2] = c.b * 255; pd[k * 4 + 3] = 255; });
    const palTex = new THREE.DataTexture(pd, 16, 1, THREE.RGBAFormat); palTex.magFilter = palTex.minFilter = THREE.NearestFilter; palTex.needsUpdate = true;
    this.glyphMat = new THREE.ShaderMaterial({
      uniforms: { tAtlas: { value: this.atlasTex }, tGlyphD: { value: this.glyphTex }, tPal: { value: palTex }, tVis: { value: this.visTex }, uGrid: { value: this.gridV }, uMem3: this.mem3U, uTime: { value: 0 }, uPlayer: { value: new THREE.Vector2() }, uOn: { value: 1 }, uTop: { value: 0 }, uCorrupt: { value: 0 }, uYaw: { value: 0 }, uOv: { value: 0 } },
      vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `
        uniform sampler2D tAtlas,tGlyphD,tPal,tVis; uniform vec2 uGrid,uPlayer; uniform float uTime,uOn,uCorrupt,uYaw,uOv,uMem3,uTop;
        varying vec3 vW;
        float hh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        void main(){
          vec2 cell=floor(vW.xz);
          vec4 gd=texture2D(tGlyphD,(cell+0.5)/uGrid);
          if(gd.b<0.1) discard;
          vec4 v=texture2D(tVis,(cell+0.5)/uGrid);
          float am=v.b*(1.0-v.r)*uOn*mix(1.0,step(0.9,gd.b)*(1.0-uTop),uMem3);   // over memory in 3D: boulders, traps, items keep their glyphs
          float ai=step(0.9,gd.b)*v.r*mix(0.4,1.0,step(0.97,gd.b))*(1.0-uTop);   // seen objects, traps, engravings: their glyph stays, in full colour (quieter under a body: mode 240)
          float a=max(am,ai);
          if(a<0.002) discard;
          float tick=floor(mod(uTime,600.0)*7.0);
          float glitch=uCorrupt*step(0.8,hh(cell+tick*0.37));
          a*=1.0-0.7*glitch*step(0.5,hh(cell*2.3+tick));
          vec2 f=fract(vW.xz)-0.5;
          float cs=cos(uYaw), sn=sin(uYaw);
          vec2 q=vec2(cs*f.x-sn*f.y, sn*f.x+cs*f.y);     // keep remembered text upright for the camera
          q.x+=(hh(cell*1.7+tick)-0.5)*0.9*glitch;
          if(abs(q.x)>0.5||abs(q.y)>0.5) discard;
          float code=floor(gd.r*255.0+0.5);
          vec2 ac=vec2(mod(code,16.0),floor(code/16.0));
          float g=texture2D(tAtlas,(ac+q/1.5+0.5)/vec2(16.0,6.0)).a;
          g*=smoothstep(0.5,0.36,max(abs(q.x),abs(q.y)));   // the glow thins out before the square's edge
          vec3 pc=texture2D(tPal,vec2((floor(gd.g*255.0+0.5)+0.5)/16.0,0.5)).rgb;
          vec3 col=pow(pc,vec3(2.2));
          col=max(col,vec3(0.32*uMem3));   // over memory in 3D a dark glyph (a pit's black ^) would sink into the ground: it keeps some light
          float d=length(cell+0.5-uPlayer);
          float fade=mix(mix(1.0,0.4,smoothstep(5.0,20.0,d)),1.0,uOv);   // the overview shows the whole level evenly
          float breathe=0.93+0.07*sin(uTime*1.25+hh(cell)*6.283);
          float l=dot(col,vec3(0.3,0.59,0.11));
          vec3 memCol=mix(col,vec3(l)*vec3(0.85,0.95,1.12),0.22)*(0.62+0.3*uOv)*(1.0+0.5*uMem3)*breathe;
          float k=ai/(am+ai+1e-4);
          col=mix(memCol,col*0.95,k);
          gl_FragColor=vec4(col,g*a*mix(fade,0.9,k));
        }`,
      transparent: true, depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(W, H); geo.rotateX(-Math.PI / 2); geo.translate(W / 2, .014, H / 2);
    const m = new THREE.Mesh(geo, this.glyphMat); m.renderOrder = 5; m.userData.inside = true; this.scene.add(m);
    this.initTopLetters();
  }

  /* one map row from the window port: glyph layer, door state, stair direction */
  updateRow(y) {
    const row = (this.surf ? this.surf.S.cells : this.port.map)[y], gd = this.glyphData;
    let props = false;
    for (let x = 0; x < W; x++) {
      const i = idx(x, y), o = i * 4;
      let c = row[x], mode = 0, code = 0, col = 7;
      const u = this.under?.get(i);
      if (u && !(c && !(c.flags & MG.HERO) && isObjSym(c.sym))) c = u;   // what lies under a monster or the hero
      if (this.flyCells.has(i)) { gd[o] = 0; gd[o + 1] = 7; gd[o + 2] = 0; gd[o + 3] = 255; continue; }   // drawn in 3D instead
      if (c && c.ch !== " " && !(c.flags & (MG.UNEXPL | MG.NOTHING | MG.HERO)) && !(isSwallowSym(c.sym) && this.swal && !this.swal.letters)) {   // (the wall is drawn instead, see swallow.js)
        const cc = c.ch.charCodeAt(0);
        code = cc >= 32 && cc < 128 ? cc - 32 : 31;  // '?' for anything outside ASCII
        col = c.color >= 0 && c.color < 16 ? c.color : 7;
        const s = c.sym;
        if (c.flags & (MG.INVIS | MG.STATUE)) mode = 255;
        else if (isObjSym(s)) mode = (c.flags & MG.CORPSE) ? 240 : 255;
        else if (s >= 0 && s < SYM_O && SEEN_GLYPH_CMAP.has(s)) mode = (s === 21 || s === 24) && !this.surf ? 128 : TRAP_KIND[s] && !SUNK[TRAP_KIND[s]] ? 240 : 255;   // an engraving is drawn as scratches (engravings.js): no letter in sight; quieter over a trap model
        else mode = 128;
      }
      if (c && c.sym >= 0 && c.sym < SYM_O) {
        if (this.featSym[i] !== c.sym) { const was = this.featSym[i]; this.featSym[i] = c.sym; props = true; this.trapChange(i, was, c.sym); }
        let ds = c.sym === 12 ? 0 : (c.sym === 13 || c.sym === 14) ? 1 : (c.sym === 15 || c.sym === 16) ? 2 : -1;
        /* the door's glyph here may be only the memory under whoever stands on it (a monster that just came through,
           the door you kicked in). Nothing stands in a shut doorway: a monster there has it open, and you or an
           item there means an open doorway, until the door's own glyph shows again */
        const top = row[x];
        if (ds === 2 && top && top !== c) ds = top.sym >= SYM_M && top.sym < SYM_W && !(top.flags & MG.HERO) ? 1 : (top.flags & MG.HERO) || isObjSym(top.sym) ? 0 : 2;
        if (ds >= 0 && this.doorState[i] !== ds) {
          if (this.doorState[i] === 2 && ds === 0 && this.visNow[i]) {   // a shut door broken in
            if (!(this.kickImpAt > now())) this.puff(x, y, .7, 1);   // (kicked in: the dust comes with the foot, acts.js)
            const o = { ...this.sfxXZ(null, x, y), shatter: (this.port?.messages || []).slice(-3).some((m) => /shatters to pieces/.test(m.text)) }, w0 = this.kickImpAt;
            if (this.sfx) { if (w0 > now()) this.later(w0, () => this.sfx.door("crash", o)); else this.sfx.door("crash", o); }   // (when the foot gets there)
          }
          this.doorState[i] = ds; props = true;
        }
      } else if (c && this.doorState[i] === 2 && this.cls[i] === K.DOOR && c.sym >= SYM_M && c.sym < SYM_W && !(c.flags & MG.HERO)) {
        this.doorState[i] = 1; props = true;   // a monster in a shut doorway: it opened it
      } else if (c && this.doorState[i] === 2 && this.cls[i] === K.DOOR && ((row[x]?.flags & MG.HERO) || isObjSym(c.sym))) {
        /* a door is known only by its glyph, and while something else is drawn on the square (the hero, an item,
           a boulder) that glyph can't say it was broken. Nothing of the sort can be in a shut doorway, so it isn't
           shut: an open doorway until the door's own glyph shows again */
        this.doorState[i] = 0; props = true;
      }
      gd[o] = code; gd[o + 1] = col; gd[o + 2] = mode; gd[o + 3] = 255;
      this.memTgt[i] = mode > 0 || this.cls[i] !== K.STONE ? 1 : 0;
    }
    this.glyphTex.needsUpdate = true;
    if (props) this.propsDirty = true;
    this.entsDirty = true;
  }

  // ----------------------------------------------------------- lights
  initLights() {
    const C = this.C, scene = this.scene;
    scene.add(this.ambient = new THREE.AmbientLight(C("#2a2f3a"), .5));
    const lamp = this.lampLight = new THREE.PointLight(C("#ffb066"), 0, 4, 2);
    lamp.castShadow = true; lamp.shadow.mapSize.set(512, 512); lamp.shadow.camera.near = .04; lamp.shadow.camera.far = 9; lamp.shadow.bias = -.003; lamp.shadow.normalBias = .02;
    scene.add(lamp);
    /* the hero's aura: a faint, cool glow that's there for mood, not for seeing. It never shows more than
       NetHack lets you see: only squares the hero has seen are built, and sight still decides what dissolves. */
    this.nightLight = new THREE.PointLight(C("#8e99b0"), 0, 3.6, 1.6); scene.add(this.nightLight);
    /* lights someone else carries (a gnome's candle in the Mines, a lamp lying lit on the floor, a fire
       elemental): NetHack lights squares round them, and here a small warm light stands where it is. A real light
       source, so it may be warm like the lamp. Always in the scene, dark until needed. */
    this.candles = [0, 1, 2].map(() => { const L = new THREE.PointLight(C("#ff9c4e"), 0, 3.3, 2); scene.add(L); return { L, k: 0, src: null, ph: Math.random() * 9, flame: null }; });
    // light from things in flight: a ray's head, a blast. Always in the scene, dark until needed.
    this.fxLights = [0, 1].map(() => { const L = new THREE.PointLight(C("#ffffff"), 0, 4.5, 1.8); scene.add(L); return L; });
    /* lit rooms: pale, high, sourceless light. A small pool of lights follows the lit areas near you. */
    this.roomLights = [];
    for (let k = 0; k < 4; k++) {
      const L = new THREE.PointLight(C("#8c9eb5"), 0, 10, .65);
      L.castShadow = k < 2; L.shadow.mapSize.set(512, 512); L.shadow.camera.near = .1; L.shadow.camera.far = 22; L.shadow.bias = -.003; L.shadow.normalBias = .03;
      scene.add(L); this.roomLights.push({ L, zone: null, level: 0 });
    }
    this.zones = [];
    initFixtureLights(this);   // what lights a lit room: torches, strip lights (fixtures.js)
    initBounce(this);   // light off lit surfaces onto what's round them (bounce.js)
  }

  /* lit areas, cut into room-sized zones: one light each */
  computeZones() {
    const seen = new Uint8Array(N), zones = [];
    for (let s = 0; s < N; s++) {
      if (seen[s] || !this.lit[s] || !(this.cls[s] >= 2 && this.cls[s] !== 255)) continue;
      const stack = [s], cells = []; seen[s] = 1;
      while (stack.length) {
        const i = stack.pop(); cells.push(i);
        const x = i % W, y = (i / W) | 0;
        for (const [dx, dy] of ORTHO) {
          const nx = x + dx, ny = y + dy; if (!inb(nx, ny)) continue;
          const j = idx(nx, ny); if (seen[j] || !this.lit[j] || !(this.cls[j] >= 2 && this.cls[j] !== 255)) continue;
          seen[j] = 1; stack.push(j);
        }
      }
      const tiles = new Map();
      for (const i of cells) { const x = i % W, y = (i / W) | 0, key = ((x / 14) | 0) + "," + ((y / 9) | 0); if (!tiles.has(key)) tiles.set(key, []); tiles.get(key).push(i); }
      for (const [key, tc] of tiles) {
        // the box is the floor's: a door sits in the wall line, and a light placed from it ends up over the wall
        const fl = tc.filter((i) => this.cls[i] !== K.DOOR), box = fl.length ? fl : tc;
        let x0 = W, y0 = H, x1 = 0, y1 = 0;
        for (const i of box) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
        zones.push({ id: s + ":" + key, cells: new Set(tc), x0, y0, x1, y1, cx: (x0 + x1 + 1) / 2, cz: (y0 + y1 + 1) / 2, hd: Math.hypot(x1 - x0, y1 - y0) / 2 });
      }
    }
    this.zones = zones;
    this.assignRoomLights();
  }
  assignRoomLights() {
    const ux = this.ux, uy = this.uy, hi = idx(ux, uy);
    /* the nearest zones get the lights, but a zone that has one keeps it until another is clearly nearer (a step
       back and forth by a doorway swapped them every step), and a light let go fades out before it's given to
       another zone (handed over at once, the room it left went dark in a frame) */
    const held = new Set(this.roomLights.filter((rl) => rl.zone && !rl.leaving).map((rl) => rl.zone.id));
    const dist = (z) => (z.cells.has(hi) ? -1 : Math.hypot(z.cx - ux - .5, z.cz - uy - .5)) - (held.has(z.id) ? 3 : 0);
    const ranked = this.zones.slice().sort((a, b) => dist(a) - dist(b)).slice(0, this.roomLights.length);
    const want = new Set(ranked.map((z) => z.id)), byId = new Map(this.zones.map((z) => [z.id, z]));
    /* keep lights that still have their zone. A zone's id changes when more of the same room comes into view; its
       light follows it at full strength rather than fading up again */
    for (const rl of this.roomLights) if (rl.zone && !rl.leaving && !want.has(rl.zone.id)) {
      const old = rl.zone;
      const next = ranked.find((z) => want.has(z.id) && !this.roomLights.some((q) => q.zone?.id === z.id) && [...old.cells].some((i) => z.cells.has(i)));
      if (next) rl.zone = next; else rl.leaving = true;   // fades out where it is (frame), then it's free
    }
    for (const rl of this.roomLights) if (rl.zone) {
      const z = byId.get(rl.zone.id) || rl.zone; rl.zone = z;
      if (rl.leaving && want.has(z.id)) rl.leaving = false;   // wanted again before it went out: it comes back up
      if (!rl.leaving) want.delete(z.id);
    }
    for (const z of ranked) {
      if (!want.has(z.id)) continue;
      // the shadow-casting lights go to the nearest zones first
      const free = this.roomLights.find((rl) => !rl.zone);
      if (!free) break;
      free.zone = z; free.level = 0; free.leaving = false;
    }
    for (const rl of this.roomLights) {
      if (!rl.zone) continue;
      const z = rl.zone;
      if (this.look?.cineL) { /* still sourceless, but it comes from somewhere: the room's north-west, falling off across it.
           Well inside the floor, never over the walls: from there their crumbling tops shadow most of the room. And low,
           not high: from overhead, everyone's shadow hides under their feet; from here it falls across the floor. */
        const w = z.x1 - z.x0 + 1, d = z.y1 - z.y0 + 1, inset = (n) => Math.min(n / 2, Math.max(.9, n * .28));
        rl.L.position.set(z.x0 + inset(w), 2.0, z.y0 + inset(d)); rl.L.distance = z.hd * 2.8 + 8; rl.L.decay = 1.3;
      } else { rl.L.position.set(z.cx, 5.2, z.cz); rl.L.distance = z.hd * 1.7 + 6; rl.L.decay = .65; }
    }
  }

  /* dust motes: only seen where light falls on them (the lamp's warm reach, a lit room in sight, the hero's own faint
     night light), only over squares the hero knows, and as many as the air's dust (airTex R) calls for: thin dust shows
     fewer motes, not dimmer ones. Fog or dust, not both: damp air holds dust down, so where the fog is thick there are
     none, and they belong to the clear places (lit rooms, the Mines). They hang nearly still, wandering a little and
     sinking very slowly; they don't ride the draught. Drawn last, over the finished picture, snapped to its pixels
     and hidden behind what's nearer. */
  initDust() {
    const DUST = 3200, BX = 20, BY = 1.7, dustGeo = new THREE.BufferGeometry();
    const p = new Float32Array(DUST * 3), s = new Float32Array(DUST); for (let i = 0; i < DUST; i++) { p[i * 3] = Math.random() * BX; p[i * 3 + 1] = Math.random() * BY; p[i * 3 + 2] = Math.random() * BX; s[i] = Math.random(); }
    dustGeo.setAttribute("position", new THREE.BufferAttribute(p, 3)); dustGeo.setAttribute("aSeed", new THREE.BufferAttribute(s, 1));
    this.dustMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uLamp: { value: new THREE.Vector3() }, uOn: { value: 1 }, uR: { value: 3 }, uPx: { value: 1 }, uScr: { value: new THREE.Vector2(1, 1) }, uSub: this.subU ||= { value: new THREE.Vector2() }, tDepth: { value: null },
        uC: { value: new THREE.Vector2() }, uNight: { value: new THREE.Vector3() }, uNightK: { value: 0 }, uDust: { value: 1 }, uFogD: { value: 1 }, uLitKeep: { value: 1 }, uBk: { value: new THREE.Vector3(0, 1, 0) }, tAir: { value: this.airTex }, tVis: { value: this.visTex }, uGrid: { value: this.gridV } },
      vertexShader: `attribute float aSeed; uniform vec3 uBk; uniform float uTime,uOn,uR,uPx,uNightK,uDust,uFogD,uLitKeep; uniform vec2 uScr,uC,uGrid,uSub; uniform vec3 uLamp,uNight; uniform sampler2D tAir,tVis;
        varying float vB,vS; varying vec3 vN, vC;
        void main(){
          vec3 p=position;
          p.x+=sin(uTime*0.05+aSeed*40.0)*0.07+sin(uTime*0.13+aSeed*13.0)*0.02;
          p.z+=cos(uTime*0.04+aSeed*17.0)*0.07+cos(uTime*0.11+aSeed*29.0)*0.02;
          p.y=mod(p.y+sin(uTime*0.06+aSeed*9.0)*0.05-uTime*0.0025*(0.3+aSeed),${BY.toFixed(1)})+0.03;
          vec3 w=vec3(uC.x+mod(p.x-uC.x+${(BX / 2).toFixed(1)},${BX.toFixed(1)})-${(BX / 2).toFixed(1)}, p.y, uC.y+mod(p.z-uC.y+${(BX / 2).toFixed(1)},${BX.toFixed(1)})-${(BX / 2).toFixed(1)});
          vec2 uv=w.xz/uGrid; vec4 vv=texture2D(tVis,uv), ar=texture2D(tAir,uv);
          float kn=smoothstep(0.42,0.85,max(vv.r,vv.b))*smoothstep(0.12,0.36,vv.g);
          float lk=uOn*pow(clamp(1.0-distance(w,uLamp)/uR,0.0,1.0),1.6);
          float nk=uNightK*pow(clamp(1.0-distance(w,uNight)/2.6,0.0,1.0),2.0)*0.45;
          float lr=vv.a*vv.r*0.5;
          float fogHere=uFogD*ar.g*2.0*mix(1.0,uLitKeep,vv.a*vv.r);   // what the fog volume has here
          float dust=ar.r*2.125*uDust*clamp(1.0-fogHere/1.1,0.0,1.0);
          float tw=0.55+0.45*sin(uTime*(0.4+0.8*aSeed)+aSeed*30.0);
          vB=clamp(dust*(lk+nk+lr),0.0,1.0)*0.85*tw*kn*step(aSeed,clamp(dust*0.4,0.0,1.0));
          vC=(vec3(1.0,0.62,0.3)*lk+vec3(0.62,0.68,0.8)*(nk+lr))/max(lk+nk+lr,1e-3);
          vec4 cp=projectionMatrix*viewMatrix*vec4(w,1.0);
          vS=1.0; if(uBk.x>0.0){ vS=clamp(2.0*uBk.x*abs(1.0-uBk.y/max(cp.w,0.05)),uPx,uBk.z)/uPx; vB*=max(1.0/vS,0.12); }   // photo mode: out of focus, a mote is a disc
          gl_PointSize=uPx*vS;
          vec2 sp=(cp.xy/cp.w*0.5+0.5)*uScr; sp=(floor(sp/uPx)+0.5)*uPx;
          vN=vec3(sp/uScr,cp.z/cp.w*0.5+0.5);
          sp-=uSub*uPx;   // drawn where the picture shows it (steady pixels), tested against the depth where it was drawn
          gl_Position=vec4((sp/uScr*2.0-1.0)*cp.w,cp.z,cp.w);
        }`,
      fragmentShader: `uniform sampler2D tDepth; varying float vB,vS; varying vec3 vN, vC;
        void main(){ if(vB<0.01) discard; if(vS>1.6){ vec2 q_=gl_PointCoord-0.5; if(dot(q_,q_)>0.25) discard; } if(vN.z>texture2D(tDepth,vN.xy).x+0.00002) discard;
          gl_FragColor=vec4(pow(vC*vB*0.5,vec3(1.0/2.2))*0.75,1.0); }`,
      depthTest: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const dust = new THREE.Points(dustGeo, this.dustMat); dust.frustumCulled = false;
    this.dustScene = new THREE.Scene(); this.dustScene.add(dust);
  }

  /* ---------------- post: low resolution, grain, vignette, fog, halation, AO ---------------- */
  /* the daylight down Dlvl 1's up stair (updateWells): motes turning slowly in it, sinking, and a few midges looping
     fast that catch it now and then. In the dust's pass (a game pixel each, tested against the scene's depth), placed
     along the beam from its opening; nothing outside it */
  initBeamMotes() {
    const NM = 160, geo = new THREE.BufferGeometry(), p = new Float32Array(NM * 3), s = new Float32Array(NM);
    for (let i = 0; i < NM; i++) { p[i * 3] = Math.random() * 2 - 1; p[i * 3 + 1] = Math.random() * 2 - 1; p[i * 3 + 2] = Math.random(); s[i] = Math.random(); }
    geo.setAttribute("position", new THREE.BufferAttribute(p, 3)); geo.setAttribute("aSeed", new THREE.BufferAttribute(s, 1));
    const du = this.dustMat.uniforms, pu = this.postMat.uniforms;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: du.uTime, uPx: du.uPx, uScr: du.uScr, uSub: du.uSub, tDepth: du.tDepth, uHatch: pu.uHatch, uHatchY: pu.uHatchY },
      vertexShader: `attribute float aSeed; uniform float uTime,uPx,uHatchY; uniform vec4 uHatch; uniform vec2 uScr,uSub; varying float vB; varying vec3 vN;
        const vec3 HD=vec3(-0.287,-0.954,0.087);
        void main(){
          vec3 q=position; float midge=step(0.965,aSeed);
          q.x+=sin(uTime*0.11+aSeed*31.0)*0.22+sin(uTime*0.29+aSeed*7.0)*0.06; q.y+=cos(uTime*0.09+aSeed*17.0)*0.22;
          q.z=fract(q.z-uTime*0.01*(0.3+aSeed)+midge*0.25*sin(uTime*0.3+aSeed*9.0));
          vec2 o=uHatch.xy+q.xy*vec2(uHatch.z,uHatch.z*0.8);
          vec3 w=vec3(o.x,uHatchY,o.y)+HD*(q.z*uHatchY/0.954);
          float a=uTime*(4.0+aSeed*5.0)+aSeed*50.0;   // a midge: small quick loops, wandering
          w+=midge*vec3(cos(a)*0.07+sin(a*0.31)*0.06,sin(a*1.27)*0.05,sin(a)*0.07);
          float edge=smoothstep(1.1,0.55,abs(q.x))*smoothstep(1.1,0.55,abs(q.y))*smoothstep(0.02,0.15,w.y)*smoothstep(uHatchY,uHatchY-0.6,w.y);
          float tw=0.5+0.5*sin(uTime*(0.6+1.4*aSeed)+aSeed*40.0), glint=pow(0.5+0.5*sin(uTime*7.0+aSeed*70.0),8.0);
          vB=uHatch.w*edge*mix((0.3+0.7*tw)*0.75,0.35+1.8*glint,midge);
          vec4 cp=projectionMatrix*viewMatrix*vec4(w,1.0);
          gl_PointSize=uPx;
          vec2 sp=(cp.xy/cp.w*0.5+0.5)*uScr; sp=(floor(sp/uPx)+0.5)*uPx;
          vN=vec3(sp/uScr,cp.z/cp.w*0.5+0.5); sp-=uSub*uPx;
          gl_Position=vec4((sp/uScr*2.0-1.0)*cp.w,cp.z,cp.w);
        }`,
      fragmentShader: `uniform sampler2D tDepth; varying float vB; varying vec3 vN;
        void main(){ if(vB<0.01) discard; if(vN.z>texture2D(tDepth,vN.xy).x+0.00002) discard; gl_FragColor=vec4(pow(vec3(1.0,0.9,0.72)*vB*0.6,vec3(1.0/2.2)),1.0); }`,
      depthTest: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Points(geo, mat); m.frustumCulled = false; this.dustScene.add(m);
  }
  initPost() {
    const rt = this.rt, aoRT = this.aoRT;
    this.postMat = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: rt.depthTexture }, tVis: { value: this.visTex }, uGrid: { value: this.gridV }, uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() }, uLamp: { value: new THREE.Vector3() }, uLampK: { value: 0 }, uReach: { value: 4 }, uNight: { value: new THREE.Vector3() }, uNightK: { value: 0 }, tFog: { value: this.fogTex }, uAir: { value: new THREE.Vector4(.5, .9, 1, 0) }, uAirTint: { value: new THREE.Vector3(1, 1, 1) }, uAirSrc: { value: 1 }, uLitKeep: { value: 1 }, tAir: { value: this.airTex }, uDrift: { value: new THREE.Vector3() }, uIn: { value: new THREE.Vector4(0, 0, 0, 0) }, uInB: { value: new THREE.Vector4(0, 0, 0, 0) }, uInD: { value: new THREE.Vector3(0, 1, 0) }, uInCol: { value: new THREE.Color() }, uInA: { value: 0 }, uInFog: { value: 1 }, uFog: { value: 1 }, uFogDark: { value: 1 }, uCand: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 0, 0)) }, uShaft: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) }, uShaftB: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) }, uHatch: { value: new THREE.Vector4(0, 0, 0, 0) }, uHatchY: { value: 2.3 },
        tScene: { value: rt.texture }, tAO: { value: aoRT.texture }, uAO: { value: 1 }, uRes: { value: new THREE.Vector2(4, 4) }, uTime: { value: 0 }, uGrain: { value: .6 }, uOvw: { value: 0 }, uPost: { value: 0 }, uSeed: { value: new THREE.Vector2() }, uDrain: { value: 0 }, uVig: { value: 0 }, uPulse: { value: 0 }, uFlash: { value: new THREE.Vector3() }, uHal: { value: 0 }, tHal: { value: null }, uSS: { value: 0 }, uGrade: { value: 0 }, uFade: { value: 0 }, uHallu: { value: 0 }, tPre: { value: null }, uStage: { value: 0 }, uHaze: { value: 0 }, uPh: { value: new THREE.Vector4(0, 0, 0, 0) }, uPhSub: { value: new THREE.Vector4(0, 0, 0, 0) }, uPhC: { value: new THREE.Color(0, 0, 0) }, uPhR: { value: 4 }, uPhZ: { value: 0 }, uFar: { value: 1e4 }, uSteps: { value: 24 }, uFogPass: { value: 0 }, uFogLo: { value: 0 }, tFogLo: { value: null }, uVal: { value: 0 }, uHero: { value: new THREE.Vector2(.5, .5) }, uExpo: { value: 1 }, uSatK: { value: 0 }, uHeat: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
      fragmentShader: `
        uniform sampler2D tDepth,tVis; uniform vec2 uGrid; uniform mat4 uInvProj,uCamWorld; uniform vec3 uCamPos,uLamp,uNight; uniform float uLampK,uReach,uFog,uFogDark,uNightK,uLitKeep; uniform vec4 uCand[3],uShaft[4],uShaftB[4],uHatch; uniform float uHatchY; uniform sampler2D tAir; uniform vec3 uDrift; uniform sampler2D tFog; uniform vec4 uAir; uniform vec3 uAirTint; uniform float uAirSrc;
        uniform sampler2D tPre,tFogLo; uniform float uStage,uHaze,uPhR,uPhZ,uFar,uFogPass,uFogLo; uniform int uSteps; uniform vec4 uPh,uPhSub; uniform vec3 uPhC;   // photo mode: in two stages (its lens comes between), air to catch the light, and its light
        /* the photograph's light in the air knows nothing of shadows, so round the light the lit air lay over the floor and
           filled the subject's shadow in (a disc with none, the shadow carrying on only beyond it). The subject is what
           stands nearest it: as a column (uPhSub: x, z, height, radius) it shades the air behind it */
        float segD_(vec3 p1,vec3 q1,vec3 p2,vec3 q2){ vec3 d1=q1-p1,d2=q2-p2,r=p1-p2; float a=dot(d1,d1),e=dot(d2,d2),f=dot(d2,r),c=dot(d1,r),b=dot(d1,d2),dn=a*e-b*b;
          float s=dn>1e-6?clamp((b*f-c*e)/dn,0.0,1.0):0.0, t=(b*s+f)/e; if(t<0.0){t=0.0;s=clamp(-c/a,0.0,1.0);} else if(t>1.0){t=1.0;s=clamp((b-c)/a,0.0,1.0);} return length(p1+d1*s-p2-d2*t); }
        float phSub_(vec3 p){ if(uPhSub.w<=0.0) return 1.0; return smoothstep(uPhSub.w*0.5,uPhSub.w*1.6,segD_(p,uPh.xyz,vec3(uPhSub.x,0.0,uPhSub.y),vec3(uPhSub.x,uPhSub.z,uPhSub.y))); }
        uniform sampler2D tScene,tAO,tHal; uniform vec2 uRes,uSeed; uniform float uOvw,uTime,uGrain,uPost,uAO,uDrain,uVig,uPulse,uHal,uSS,uGrade,uFade,uHallu,uVal,uExpo,uSatK,uHeat; uniform vec2 uHero; uniform vec3 uFlash; varying vec2 vUv;
        float hh(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
        float b2(vec2 a){a=floor(a);return fract(dot(a,vec2(0.5,a.y*0.75)));}
        float b4(vec2 a){return b2(0.5*a)*0.25+b2(a);}
        float vnz(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hh(i),hh(i+vec2(1.0,0.0)),f.x),mix(hh(i+vec2(0.0,1.0)),hh(i+vec2(1.0,1.0)),f.x),f.y);}
        float h3(vec3 p){p=fract(p*0.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
        float vn3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
          return mix(mix(mix(h3(i),h3(i+vec3(1.0,0.0,0.0)),f.x),mix(h3(i+vec3(0.0,1.0,0.0)),h3(i+vec3(1.0,1.0,0.0)),f.x),f.y),
                     mix(mix(h3(i+vec3(0.0,0.0,1.0)),h3(i+vec3(1.0,0.0,1.0)),f.x),mix(h3(i+vec3(0.0,1.0,1.0)),h3(i+vec3(1.0,1.0,1.0)),f.x),f.y),f.z);}
        ${INSIDE_GLSL}
        /* daylight down a window well (basement.js wellsFor, updateWells): uShaft x along the wall, z the wall's face, w
           half the window's width, k how much; uShaftB its bottom and top. A point is in the light if, followed back
           up the way the light came, it reaches the window; the bars' shadows sharp near it and softer further off */
        const vec3 SD_=vec3(0.1,-0.6,0.794);
        float shaftAt(vec3 p,float barK){
          float s=0.0;
          for(int q=0;q<4;q++){ vec4 a=uShaft[q]; if(a.z<0.003) continue; vec4 b=uShaftB[q];
            float t=(p.z-a.y)/SD_.z; if(t<0.0||p.y<-0.02) continue;
            vec3 o=p-SD_*t; float u=o.x-a.x, pe=0.02+0.07*t;
            float m=smoothstep(a.w+pe,a.w-pe,abs(u))*smoothstep(b.x-pe,b.x+pe,o.y)*smoothstep(b.y+pe,b.y-pe,o.y);
            float bf=abs(fract((u+a.w)/a.w*2.0+0.5)-0.5)*a.w*0.5;   // distance to the nearest bar (at -w/2, 0, w/2)
            float bm=mix(0.35,1.0,smoothstep(0.004,0.016+0.05*t,bf));
            float hb=abs(o.y-(b.x+b.y)*0.5); bm*=mix(0.45,1.0,smoothstep(0.003,0.012+0.04*t,hb));
            s+=a.z*m*mix(1.0,bm,barK)*exp(-t*0.35); }
          return s;
        }
        /* daylight down the first level's up stair (updateWells): the way out is open to the sky. uHatch x, z the opening
           (uHatchY up), z its half width, w how much. Slanting down to the west, as the flight climbs east */
        const vec3 HD_=vec3(-0.287,-0.954,0.087);
        float hatchAt(vec3 p){
          if(uHatch.w<0.003||p.y>uHatchY||p.y<-0.02) return 0.0;
          float t=(uHatchY-p.y)/0.954; vec3 o=p-HD_*t; float pe=0.03+0.05*t;
          vec2 d=abs(o.xz-uHatch.xy);
          return uHatch.w*smoothstep(uHatch.z+pe,uHatch.z-pe,d.x)*smoothstep(uHatch.z*0.8+pe,uHatch.z*0.8-pe,d.y);
        }
        #define FOG_STEPS 72
        #define FOG_TOP 2.0
        /* the fog's density at a point. uAir: x density, y height, z drift speed (w unused). f is the fog
           texel there (see fogData). */
        float caus(vec2 q,float t){   // tileable water caustic (after Dave Hoskins' and joltz0r's): bright lines that wander
          vec2 p=mod(q*6.28318,6.28318)-250.0, i=p; float c=1.0, inten=0.005;
          for(int n=0;n<4;n++){ float t2=t*(1.0-(3.5/float(n+1))); i=p+vec2(cos(t2-i.x)+sin(t2+i.y),sin(t2-i.y)+cos(t2+i.x));
            c+=1.0/length(vec2(p.x/(sin(i.x+t2)/inten),p.y/(cos(i.y+t2)/inten))); }
          c/=4.0; c=1.17-pow(c,1.4); return clamp(pow(abs(c),8.0),0.0,1.5);
        }
        float fogD(vec3 p,vec4 f,vec4 ar){
          vec2 wd=uDrift.xy;                                                    // the level's draught carries it along (summed per frame: see updateFog)
          vec3 pw=p-vec3(wd.x,0.0,wd.y);
          vec3 q=pw*vec3(0.42,1.9,0.42);
          q.xz+=(vec2(vn3(q*0.55+vec3(0.0,uTime*0.05,0.0)),vn3(q*0.55+vec3(5.2,3.1-uTime*0.05,1.7)))-0.5)*1.3;   // and it rolls as it goes, never the same shape twice
          float n=vn3(q+vec3(0.0,uTime*0.03,0.0))*0.6+vn3(q*2.6+vec3(-0.09*uDrift.z,uTime*0.05,4.1))*0.4;
          float top=(0.12+0.34*vnz(pw.xz*0.18+vec2(uTime*0.012,1.7)))*uAir.y;
          float h=exp(-max(p.y,0.0)/top);
          float d=h*(smoothstep(0.38,0.74,n)*4.5+0.06)*uAir.x*ar.g*2.0;          // where it collects, and where a draught thins it
          if(f.a>0.01){                                                         // vapour rising
            float ns=vn3(p*vec3(1.1,0.8,1.1)+vec3(0.0,-uTime*0.35,0.0));
            d+=uAirSrc*f.a*exp(-max(p.y,0.0)/(0.35+1.0*f.a))*(0.8+4.0*ns*ns)*1.6;
          }
          d+=f.g*0.55*exp(-max(p.y,0.0)/1.1)*min(uAir.x,1.0)*(0.5+vn3(p*vec3(0.9,0.6,0.9)+vec3(uTime*0.05,0.0,0.0)));   // dust in a lit room's light, where it spills out
          return d*(1.0-0.88*f.r);                                              // parted around what lies there
        }
        /* dust thrown up (a wall dug through, a boulder, a door broken in, a blast, a death): it rises, hangs and
           settles as it thins (B falls; its height with it). Parted around things like the fog. */
        float puffD(vec3 p,vec4 f,vec4 ar){
          if(ar.b<0.004) return 0.0;
          float n=vn3(p*vec3(1.7,1.3,1.7)+vec3(0.0,-uTime*0.3,uTime*0.1));
          return ar.b*4.2*exp(-max(p.y,0.0)/(0.2+1.0*ar.b))*(0.35+1.3*n)*(1.0-0.88*f.r);
        }
        float fogSight(vec2 a,vec2 b){
          vec2 d=b-a; if(dot(d,d)<0.45) return 1.0;
          float s=smoothstep(0.08,0.28,texture2D(tVis,(a+d*0.25)/uGrid).g);
          s*=smoothstep(0.08,0.28,texture2D(tVis,(a+d*0.50)/uGrid).g);
          s*=smoothstep(0.08,0.28,texture2D(tVis,(a+d*0.75)/uGrid).g);
          return s;
        }
        /* the fog for one pixel at px (of uRes): what it adds (rgb) and how much of what's behind still shows (a) */
        vec4 fogAt(vec2 px){
            /* fog as a volume: the ray from the eye to what this pixel shows is marched through a low layer
               of drifting 3D noise. Each step absorbs what's behind it and adds the light that's there:
               the lamp's warmth (so the lantern has a halo in the air) and, in a lit room in sight, a cool
               glow. The layer only exists over squares the hero has seen or remembers. */
            float dz=texture2D(tDepth,(px+0.5)/uRes).x;
            vec4 v=uInvProj*vec4(((px+0.5)/uRes)*2.0-1.0,min(dz,0.99999)*2.0-1.0,1.0); v/=v.w;
            vec3 P=(uCamWorld*vec4(v.xyz,1.0)).xyz;
            bool ok=true;
            if(dz>=0.99999){ vec3 dir=normalize(P-uCamPos); ok=dir.y<-1e-3; if(ok) P=uCamPos+dir*(-uCamPos.y/dir.y);
              else if(uHaze>0.0){ ok=true; float e_=dir.y>1e-3?max(FOG_TOP-0.01-uCamPos.y,0.0)/dir.y:24.0; ok=uCamPos.y<FOG_TOP; P=uCamPos+dir*e_; } if(ok&&uHaze>0.0) P=uCamPos+dir*min(length(P-uCamPos),uFar); }   // (hazy air is seen against nothing too)
            float pk_=0.0; if(P.y<-0.2&&dz<0.99999){ float pg_=texture2D(tVis,(floor(P.xz)+0.5)/uGrid).g; pk_=step(0.76,pg_)*(1.0-step(0.9,pg_)); }   // down a pit or a hole: the fog lies thinner over it, so it stays the darkest thing there
            if(P.y<-0.02) P=uCamPos+(P-uCamPos)*((uCamPos.y+0.02)/max(uCamPos.y-P.y,1e-3));   // it lies on the floor: what's down a hole or a stair is dark, not hazy
            if(ok && P.y<FOG_TOP){
              vec3 rd=P-uCamPos; float RL=length(rd); vec3 dn=rd/RL;
              float s0=clamp((uCamPos.y-FOG_TOP)/max(uCamPos.y-P.y,1e-3),0.0,1.0), len=RL*(1.0-s0);
              float ds=len/float(uSteps), T=1.0; vec3 acc=vec3(0.0);
              vec3 p=uCamPos+rd*s0+dn*ds*hh(px+fract(uTime*3.7)*97.0);
              vec2 midXZ=mix(p.xz,P.xz,0.5);
              float lampSight=uLampK>0.01 && dot(midXZ-uLamp.xz,midXZ-uLamp.xz)<(uReach+1.0)*(uReach+1.0)?fogSight(midXZ,uLamp.xz):1.0;
              float candSight[3];
              for(int q=0;q<3;q++){ candSight[q]=uCand[q].w>0.01 && dot(midXZ-uCand[q].xz,midXZ-uCand[q].xz)<9.0?fogSight(midXZ,uCand[q].xz):1.0; }
              for(int k=0;k<FOG_STEPS;k++){
                if(k>=uSteps) break;
                vec4 vv=texture2D(tVis,p.xz/uGrid), fg=texture2D(tFog,p.xz/uGrid);
                vec4 ar=texture2D(tAir,p.xz/uGrid);
                float kn_=smoothstep(0.42,0.85,max(vv.r,vv.b))*smoothstep(0.12,0.36,vv.g), sg=fogD(p,fg,ar)*mix(1.0,uLitKeep,vv.a*vv.r)*kn_, cl0_=uPhZ>0.0?smoothstep(uPhZ*0.35,uPhZ*0.85,dot(p-uCamPos,-uCamWorld[2].xyz)):1.0, pd=puffD(p,fg,ar)*kn_; sg*=cl0_;   // (a photograph's air is clear before the subject) over open squares the hero knows, never in the rock
                // NetHack's own clouds (gas regions, a fog cloud's trail): billows over the squares that have one, their edges
                // wobbling about the square's edge and their tops lumpy. The colour is the square's own (grey vapour or green
                // poison is information, never blended). One only remembered (NetHack doesn't redraw a cloud that clears out
                // of sight) is a thin low haze: its # on the floor says it was there, not that it still is.
                vec4 fc=texture2D(tFog,(floor(p.xz)+0.5)/uGrid); float cd=0.0, cb_=fc.b, cl_=1.0;
                if(p.y<2.1 && texture2D(tFog,p.xz/uGrid).b>0.004){
                  vec2 q_=p.xz-0.5, f_=fract(q_), b_=floor(q_)+0.5; f_=f_*f_*(3.0-2.0*f_);
                  float r00=texture2D(tFog,b_/uGrid).b, r10=texture2D(tFog,(b_+vec2(1.0,0.0))/uGrid).b;
                  float r01=texture2D(tFog,(b_+vec2(0.0,1.0))/uGrid).b, r11=texture2D(tFog,(b_+1.0)/uGrid).b;
                  float c00=step(0.1,r00), c10=step(0.1,r10), c01=step(0.1,r01), c11=step(0.1,r11);
                  if(cb_<0.1) cb_=max(max(r00,r10),max(r01,r11));   // spilt over the edge: the colour of the cloud it came from
                  float m_=mix(mix(c00,c10,f_.x),mix(c01,c11,f_.x),f_.y);
                  vec3 dr_=vec3(uTime*0.22,uTime*0.09,uTime*0.05);
                  float n_=vn3(p*vec3(1.3,1.0,1.3)+dr_), n2_=vn3(p*vec3(3.1,2.6,3.1)-dr_*1.7);
                  float sh_=smoothstep(0.3,0.8,m_+(n_-0.5)*0.75+(n2_-0.5)*0.25);
                  float now_=smoothstep(0.3,0.7,vv.r), top_=mix(0.45+0.25*n_,0.85+0.9*n_,now_)*mix(0.55,1.0,sh_);
                  float in_=clamp((top_-p.y)/0.55,0.0,1.0);
                  cd=sh_*in_*in_*(3.0-2.0*in_)*(0.35+2.1*n_*n2_+0.7*n_)*mix(0.15,1.0,now_);
                  cl_=0.45+0.75*smoothstep(0.0,top_,p.y)*(0.55+0.45*n2_);   // lit from above, darker in its folds
                }
                if(uHaze>0.0) sg+=uHaze*kn_*(0.3+0.9*vn3(p*vec3(0.7,0.9,0.7)+vec3(uDrift.x,-uTime*0.04,uDrift.y)))*smoothstep(FOG_TOP,0.5,p.y);
                float ins=0.0, il=1.0; if(uIn.w>0.003) ins=insideD(p,il); sg*=uInFog; pd*=uInFog; cd*=uInFog;
                float shd_=0.0; if(uShaft[0].z+uShaft[1].z+uShaft[2].z+uShaft[3].z>0.003){ shd_=shaftAt(p,0.25)*kn_; if(shd_>0.0) shd_*=0.75*(0.45+1.1*vn3(p*vec3(5.0,3.0,5.0)+vec3(0.0,-uTime*0.06,uTime*0.04))); }   // dust turning in the daylight
                if(uHatch.w>0.003){ float hs_=hatchAt(p)*kn_; if(hs_>0.0) shd_+=hs_*0.9*(0.45+1.1*vn3(p*vec3(5.0,3.0,5.0)+vec3(0.0,-uTime*0.05,uTime*0.03))); }
                float tot=sg+pd+cd+ins+shd_;
                if(tot>0.002){
                  float dl=length(p-uLamp), lk=uLampK*pow(clamp(1.0-dl/uReach,0.0,1.0),2.0)*lampSight;
                  float dn2=length(p-uNight), nk=uNightK*pow(clamp(1.0-dn2/3.2,0.0,1.0),2.0);   // the dark's own faint light around the hero
                  float ck=0.0; for(int q=0;q<3;q++){ if(uCand[q].w>0.01) ck+=uCand[q].w*pow(clamp(1.0-length(p-uCand[q].xyz)/2.3,0.0,1.0),2.0)*candSight[q]; }   // someone else's candle: a small warm halo in the fog
                  lk+=ck*0.8;
                  vec3 Lf=(vec3(1.0,0.55,0.22)*lk*0.75+vec3(0.32,0.36,0.46)*nk*0.35+vec3(0.40,0.46,0.56)*vv.a*vv.r*mix(0.55,0.3,uFogDark)+uPhC*uPh.w*phSub_(p)*pow(clamp(1.0-length(p-uPh.xyz)/uPhR,0.0,1.0),2.0)*mix(0.1,1.0,smoothstep(uPhZ-0.5,uPhZ+0.5,dot(p-uCamPos,-uCamWorld[2].xyz)))+vec3(0.40,0.46,0.56)*fg.g*0.9+vec3(0.006,0.006,0.008)*(1.0-uFogDark))*uAirTint*(1.0+1.6*fg.a);   // vapour catches the light
                  vec3 cc=cb_>0.75?vec3(0.22,0.72,0.16):vec3(0.39,0.38,0.34);
                  vec3 Lc=cc*cl_*(0.3+lk*0.7+nk*0.3+vv.a*vv.r*0.5);
                  vec3 Li=(Lf*sg+Lf*vec3(2.6,2.45,2.25)*pd+Lc*cd+uInCol*il*(0.42+lk*0.7+nk*0.9)*ins+vec3(0.85,0.76,0.6)*2.4*shd_)/tot;   // thrown-up dust scatters the light far more than fog
                  float al=1.0-exp(-tot*ds);
                  acc+=T*al*Li; T*=1.0-al;
                  if(T<0.03) break;
                }
                p+=dn*ds;
              }
              acc*=1.0-0.8*pk_; T=mix(T,1.0,0.8*pk_);
              return vec4(acc,T);
            }
            return vec4(0.0,0.0,0.0,1.0);
        }
        void main(){
          if(uFogPass>0.5){ gl_FragColor=uFog>0.5?fogAt(floor(vUv*uRes)):vec4(0.0,0.0,0.0,1.0); return; }   // the fog alone, at the game's own grain
          vec2 px=floor(vUv*uRes);
          vec3 c;
          if(uStage>1.5) c=texture2D(tPre,(px+0.5)/uRes).rgb; else {
          float dz=texture2D(tDepth,(px+0.5)/uRes).x;
          vec3 P=vec3(0.0); vec2 shim_=vec2(0.0);
          if(dz<0.99999){
            vec4 v=uInvProj*vec4(((px+0.5)/uRes)*2.0-1.0,dz*2.0-1.0,1.0); v/=v.w;
            P=(uCamWorld*vec4(v.xyz,1.0)).xyz;
            if(uHeat>0.5 && uOvw<0.5 && P.y<1.4){
              float lv0_=texture2D(tVis,(floor(P.xz)+0.5)/uGrid).g;
              float lv1_=texture2D(tVis,(floor(P.xz+vec2(0.0,0.55))+0.5)/uGrid).g;
              float isL_=max(step(0.45,lv0_)*step(lv0_,0.52), step(0.45,lv1_)*step(lv1_,0.52)*smoothstep(0.02,0.2,P.y));
              float heat_=isL_*(1.0-smoothstep(0.0,1.4,max(P.y,0.0)));
              if(heat_>0.002) shim_=vec2(sin(P.z*9.0-uTime*3.8+P.x*4.0),cos(P.x*8.0-uTime*3.1)*0.6)*heat_*0.45;
            }
          }
          if(uSS>0.5){ // the scene was drawn at 2x: each big pixel is the average of its four, so edges get an in-between shade
            vec2 r2=uRes*2.0, b=px*2.0+0.5+shim_*2.0;
            c=0.25*(texture2D(tScene,b/r2).rgb+texture2D(tScene,(b+vec2(1.0,0.0))/r2).rgb+texture2D(tScene,(b+vec2(0.0,1.0))/r2).rgb+texture2D(tScene,(b+vec2(1.0,1.0))/r2).rgb);
          } else c=texture2D(tScene,(px+0.5+shim_)/uRes).rgb;
          float fogA=0.0; vec3 fogL=vec3(0.0);
          if(uAO>0.5){
            float zc=texture2D(tAO,(px+0.5)/uRes).g, s=0.0, ws=0.0;
            for(int j=0;j<4;j++) for(int i=0;i<4;i++){
              vec4 t=texture2D(tAO,(px+vec2(float(i)-2.0,float(j)-2.0)+0.5)/uRes);
              float w=exp(-abs(t.g-zc)*3.0); s+=t.r*w; ws+=w;
            }
            c*=s/max(ws,1e-4);
          }
          float cauK=0.0, fogT=1.0; vec3 cauC=vec3(0.0);
          if(dz<0.99999){
              float wet=texture2D(tAir,P.xz/uGrid).a;
              if(wet>0.01 && P.y<1.6){
                vec4 vv=texture2D(tVis,P.xz/uGrid);
                float lk=uLampK*pow(clamp(1.0-length(P-uLamp)/uReach,0.0,1.0),1.5), nk=uNightK*pow(clamp(1.0-length(P-uNight)/3.2,0.0,1.0),1.5);
                float L=clamp(lk*1.3+vv.a*vv.r*0.8+nk*0.6,0.0,1.2)*smoothstep(0.3,0.7,max(vv.r,lk));
                if(L>0.01){
                  vec2 q=(P.xz+vec2(0.0,P.y*0.8))*0.42;   // up a wall, the pattern climbs it
                  float ca=caus(q,uTime*0.22)*0.7+caus(q*1.7+3.1,uTime*0.17)*0.45;
                  cauK=ca*wet*L*mix(1.4,0.8,smoothstep(0.05,0.4,P.y)); cauC=c;   // added after the fog, which would bury it
                }
              }
              if(uShaft[0].z+uShaft[1].z+uShaft[2].z+uShaft[3].z>0.003){ float sk_=shaftAt(P+vec3(0.0,0.015,0.0),1.0); if(sk_>0.001) c*=1.0+sk_*vec3(1.55,1.4,1.15); }   // where the daylight falls
              if(uHatch.w>0.003){ float hk_=hatchAt(P+vec3(0.0,0.015,0.0)); if(hk_>0.001) c=c*(1.0+hk_*vec3(1.9,1.75,1.45))+hk_*vec3(0.05,0.045,0.035); }
          }
          if(uIn.z>0.001){   // swallowed: what's outside goes dark, from the hero's feet outward
            c*=1.0-uIn.z*smoothstep(0.3,0.75,length(P.xz-uIn.xy));
          }
          if(uFog>0.5){
            /* far out, where the pixels are finer than the game's own, the fog was marched at the game's own grain
               (fogPass, draw) and is only looked up here: it's soft, and marching it for every fine pixel cost most
               of the frame */
            vec4 F_=uFogLo>0.5?texture2D(tFogLo,vUv):fogAt(px);
            c=c*max(F_.a,0.38)+F_.rgb;   // never thicker than this: what's under it stays readable
            fogT=max(F_.a,0.38);
          }
          c+=cauC*cauK*3.5*mix(1.0,fogT,0.4);
          if(uHal>0.001){   // halation: the blurred glow of the bright warm parts (haloPass), as film's red layer gives
            float hal=texture2D(tHal,(px+0.5)/uRes).r*8.7;
            c+=vec3(1.0,0.3,0.1)*hal*0.32*uHal;
          }
          }
          if(uStage>0.5&&uStage<1.5){ gl_FragColor=vec4(min(c,vec3(60.0)),1.0); return; }
          c*=uExpo;   // metered light (Look): the camera's exposure, never above 1 (see meterTick)
          if(uVal>0.0){
            /* the room's light (Look): it falls away a little from where the hero is (the story is there), and the
               brightest things roll off instead of clipping, so a window or a lit whitewashed wall keeps its tone.
               Very hot light (a beam's core, a flash) still goes to white */
            vec2 hq=(vUv-uHero)*vec2(uRes.x/uRes.y,1.0);
            c*=1.0-uVal*0.14*(1.0-uOvw)*smoothstep(0.35,1.0,length(hq));
            float m=max(c.r,max(c.g,c.b)), kn=0.55;
            if(m>kn){ float mm=kn+(1.0-kn)*(1.0-exp(-(m-kn)/(1.0-kn))); c=mix(c,mix(c*(mm/m),vec3(mm),smoothstep(1.4,5.0,m)),uVal); }
          }
          vec2 q=vUv-0.5; q.x*=uRes.x/uRes.y;
          float vig=1.0-smoothstep(0.32-uVig*0.14,1.05-uVig*0.42,length(q)*1.05);
          c*=mix(mix(0.4,0.85,uOvw)-uVig*0.28,1.0,vig);   // the overview's edges are as much of the level as its middle
          c*=1.0-uPulse*0.4*(1.0-vig);
          c+=uFlash*(0.55+0.45*vig);
          c=pow(max(c,0.0),vec3(1.0/2.2));
          c=min(c,vec3(1.0));   // the screen's white. A highlight in a puddle or on a blade can be many times it, and the
                                // grade's S-curve below turns over past 1.5 and goes negative: hot spots came out black
          float l=dot(c,vec3(0.299,0.587,0.114));
          float sat_=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
          c=mix(c,vec3(l)*vec3(0.96,0.98,1.03),uDrain*(1.0-smoothstep(0.18,0.45,sat_)));
          c=mix(c,c*vec3(0.9,0.97,1.1),(1.0-smoothstep(0.0,0.35,l))*0.6);
          if(uSatK>0.0){ float l2=dot(c,vec3(0.299,0.587,0.114)); c=clamp(mix(vec3(l2),c,1.0+uSatK),0.0,1.0); }   // and the colours a little fuller, as a photograph's
          if(uGrade>0.0){ // an opinion: deeper blacks, a hotter lamp pool, the midtones left alone
            vec3 g=c*c*(3.0-2.0*c); c=mix(c,g,0.38*uGrade);
            c=max(c-0.014*uGrade,0.0)*(1.0+0.03*uGrade);
          }
          if(uHallu>0.0){ /* hallucinating: the one time colour runs free. Bands of hue drift across the picture,
               the light keeps its shape (everything is coloured by its own brightness) */
            float ph=uTime*0.11+vUv.x*0.9-vUv.y*0.6+0.18*sin(uTime*0.43+vUv.y*5.0+vUv.x*2.0);
            vec3 tint=0.55+0.45*cos(6.2832*(ph+vec3(0.0,0.33,0.67)));
            float lh=dot(c,vec3(0.299,0.587,0.114));
            vec3 hc=mix(c*tint*1.5,vec3(lh)*tint*1.9,0.55);
            c=mix(c,hc,uHallu*0.62);
          }
          c*=1.0-uFade;
          float n=hh(px+uSeed)-0.5;
          c+=n*uGrain*0.075*(0.3+0.7*(1.0-l));
          if(uPost>0.5){ float s=18.0; c=floor(c*s+b4(px))/s; }
          c=max(c,vec3(0.012,0.012,0.018));
          gl_FragColor=vec4(c,1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.initBeamMotes();
    this.postScene = new THREE.Scene(); this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
    /* Up to the screen. Each big pixel stays one solid colour; only the one screen pixel where two meet is
       blended ("sharp bilinear"), so pixels are all the same width even when the screen isn't an exact multiple. */
    this.upMat = new THREE.ShaderMaterial({
      uniforms: { tIn: { value: this.postRT.texture }, uRes: { value: new THREE.Vector2(4, 4) }, uScale: { value: new THREE.Vector2(1, 1) }, uSub: this.subU ||= { value: new THREE.Vector2() } },   // (shared with the dust and bits, made first: initDust)
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
      /* uSub: steady pixels (see the camera): the picture was drawn from a camera put on its own pixel grid, and
         this is what that took off, in its pixels; read that much further along, and it moves smoothly */
      fragmentShader: `uniform sampler2D tIn; uniform vec2 uRes,uScale,uSub; varying vec2 vUv;
        void main(){
          vec2 t=vUv*uRes+uSub, f=fract(t)-0.5, edge=0.5-0.5/uScale;
          vec2 q=floor(t)+0.5+(f-clamp(f,-edge,edge))*uScale;
          gl_FragColor=texture2D(tIn,q/uRes);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.upScene = new THREE.Scene(); this.upScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.upMat));
    this.aoMat = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: rt.depthTexture }, uRes: { value: new THREE.Vector2(4, 4) }, uInvProj: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uLightV: { value: new THREE.Vector3(0, 1, 0) }, uCShK: { value: 0 }, uProjScale: { value: 1 }, uRadius: { value: .5 }, uStrength: { value: 2.4 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
      fragmentShader: `
        uniform sampler2D tDepth; uniform vec2 uRes; uniform mat4 uInvProj,uProj; uniform vec3 uLightV; uniform float uProjScale,uRadius,uStrength,uCShK; varying vec2 vUv;
        vec3 vpos(vec2 uv){ float d=texture2D(tDepth,uv).x; vec4 v=uInvProj*vec4(uv*2.0-1.0,d*2.0-1.0,1.0); return v.xyz/v.w; }
        float b2(vec2 a){a=floor(a);return fract(dot(a,vec2(0.5,a.y*0.75)));}
        float b4(vec2 a){return b2(0.5*a)*0.25+b2(a);}
        void main(){
          vec2 px=floor(vUv*uRes), uv=(px+0.5)/uRes;
          float d=texture2D(tDepth,uv).x;
          if(d>=0.99999){ gl_FragColor=vec4(1.0,1e4,0.0,1.0); return; }
          vec3 P=vpos(uv); vec2 e=1.0/uRes;
          vec3 Pr=vpos(uv+vec2(e.x,0.0)),Pl=vpos(uv-vec2(e.x,0.0)),Pu=vpos(uv+vec2(0.0,e.y)),Pd=vpos(uv-vec2(0.0,e.y));
          vec3 dx=abs(Pr.z-P.z)<abs(P.z-Pl.z)?Pr-P:P-Pl;
          vec3 dy=abs(Pu.z-P.z)<abs(P.z-Pd.z)?Pu-P:P-Pd;
          vec3 N=normalize(cross(dx,dy)); if(dot(N,-P)<0.0) N=-N;
          float rpx=clamp(uRadius*uProjScale/(-P.z),2.0,48.0);
          float a0=b4(px)*6.2831853, occ=0.0;
          for(int i=0;i<12;i++){
            float fi=(float(i)+0.5)/12.0, a=a0+float(i)*2.3999632;
            vec2 suv=uv+vec2(cos(a),sin(a))*sqrt(fi)*rpx/uRes;
            if(suv.x<0.0||suv.y<0.0||suv.x>1.0||suv.y>1.0) continue;
            vec3 v=vpos(suv)-P; float vv=dot(v,v);
            float f=max(0.0,1.0-vv/(uRadius*uRadius));
            occ+=f*max(0.0,dot(v,N)*inversesqrt(vv+1e-5)-0.12);
          }
          float csh=0.0;
          if(uCShK>0.01 && -P.z<20.0){
            vec3 Ldir=normalize(uLightV-P);
            if(dot(N,Ldir)>0.06){
              vec3 Qe=P+Ldir*0.24;
              vec4 qce=uProj*vec4(Qe,1.0);
              vec2 uvE=qce.xy/qce.w*0.5+0.5;
              float jit=b4(px+3.0)*0.22;
              for(int i=0;i<3;i++){
                float f=(float(i)+0.4)/3.0+jit;
                vec2 quv=mix(uv,uvE,f);
                if(quv.x<0.0||quv.y<0.0||quv.x>1.0||quv.y>1.0) break;
                float qd=texture2D(tDepth,quv).x;
                if(qd<0.99999){
                  float qz=-uProj[3][2]/(qd*2.0-1.0+uProj[2][2]);
                  float dz=qz-mix(P.z,Qe.z,f);
                  csh=max(csh,smoothstep(0.012,0.032,dz)*(1.0-smoothstep(0.14,0.24,dz)));
                }
              }
            }
          }
          float aoOut=clamp(1.0-uStrength*occ/12.0,0.0,1.0)*(1.0-0.44*uCShK*csh);
          gl_FragColor=vec4(aoOut,-P.z,0.0,1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.aoScene = new THREE.Scene(); this.aoScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.aoMat));
  }

  // -------------------------------------------------------- figures
  /* dark forms, classic-coloured eyes.  One body plan per monster class for now. */
  /* bodies live in bodies.js; this renderer lends them its colour space and dissolve shader */
  /* a figure, its pieces merged within each joint (merge.js): a townsman was 23 draw calls and the hero 68, in every
     view and again in each shadow that falls on them. What the figure's own record holds (joints, eyes, wings,
     weapon, lamp, a hood's tip) stays as it is, so every motion still has its part */
  mkFigure(type, eyeCol, o) {
    const f = mkFigure(this, type, eyeCol, o);
    if (!NOMERGE && f?.inner) {
      const live = heldParts(f, f.group, 4), P = f.parts || {}, hide = new Set();
      // the groups something shows and hides as it goes (states.js riding and stunned, the hero's lamp): what's
      // under them can't go into one mesh with the rest of the body
      for (const k of ["feet", "legs2", "stars", "lamp", "pivot", "weapon", "shieldG"]) for (const g of [P[k]].flat()) if (g?.isObject3D) hide.add(g);
      if (P.phantom?.g) hide.add(P.phantom.g);
      for (const g of hide) live.delete(g);   // (a held group is still a joint: only its being hidden matters here)
      skinFigure(f.inner, live, hide);
      mergeStatic(f.inner, live);
    }
    return f;
  }

  /* every shader a level can need, compiled once as the game starts. Otherwise each one compiled the moment the first
     thing using it came into sight (a creature, an item, the tunnel rock), and on a step into a new room that froze
     the game for a fraction of a second to a second or two. One body of each kind, one item of each class, a
     stairway's well, the rock: drawn nowhere, compiled, and kept, so their shaders stay when the last real one goes
     (three drops a shader nothing uses any more, and the next of that kind compiled it all over again) */
  /* Shaders are compiled when something is first drawn, and a frame waits for that: on arriving, the first
     sight of every kind of body, item and surface held the picture up for a moment. So they're all compiled in
     the warm-up, behind the title, while the engine loads (warmUp, from main.js: the gears turn till it's done):
     a stand-in of every body, item and prop, a stand-in room and tunnel built as a level is, and the bounce
     light's grid, which every shader has in it from then on. If the warm-up was skipped (?nowarm), warmShaders
     does the bodies and items at once on arriving, as before */
  async warmUp() {
    if (this.warmKeep || this.warming || /[?&]nowarm/.test(location.search)) return;
    this.warming = true;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));   // the gears are up first
    const t0 = performance.now(), mark = (m) => performance.mark("warm:" + m);
    try {
      mark("start");
      warmBounce(this);
      mark("bounce");
      const g = this.warmGroup();
      mark("stand-ins");
      for (const s of this.standIn()) g.add(s);
      mark("room");
      const t1 = performance.now();
      /* Compiled a few stand-ins at a time, with a breath for the loading screen now and then. The browser's GPU
         process both compiles shaders and draws the page, so while it compiles nothing on screen moves, not even
         the gears (they turn on the compositor, which needs it too). On a Mac all 111 programs take a second or
         two; on a Windows PC Direct3D's compiler can take ten times that, and in one go the gears stood still
         for most of it (the user's first play on PC, 2026-12-21: "it wasn't a great first play experience").
         So: a batch, wait till it's compiled, and after every BREATH_EVERY ms of that, wait for the page to be
         drawn again and let the gears turn for BREATH_MS. And the world isn't drawn meanwhile (tick): a draw
         finishes each new shader on the spot. Measured on a slow GPU (SwiftShader, standing in for a weak PC):
         ready in 14-17 s instead of 15-26, longest still picture 4-5 s instead of 6-16; on an M2 about 0.7 s
         slower (3.8 s instead of 3.1). The world's own first frames, which compiled its full-screen passes and
         froze the start for seconds, now come last, behind the gears. */
      /* (a batch size that grew while batches went quickly was tried: the page ran ahead of a slow GPU, and the
         freezes grew back) */
      const BATCH = 4, BREATH_EVERY = 400, BREATH_MS = 120;
      const parts = [...g.children], bin = new THREE.Group();
      bin.position.set(0, -500, 0);   // out of every camera: compiled, never drawn
      this.scene.add(bin);
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));   // (a frame that has really been drawn)
      const compile = async (sc, cam) => { if (this.renderer.compileAsync) await this.renderer.compileAsync(sc, cam); else this.renderer.compile(sc, cam); };
      // the full-screen passes (the picture's own look, ambient occlusion, the upscale) and the motes first
      for (const [sc, cam] of [[this.postScene, this.postCam], [this.upScene, this.postCam], [this.aoScene, this.postCam], [this.dustScene, this.cam]]) if (sc) await compile(sc, cam);
      mark("passes");
      let since = performance.now(), breaths = 0;
      let batches = 0;
      for (let i = 0; i < parts.length;) {
        const take = parts.slice(i, i + BATCH); i += take.length;
        for (const o of take) bin.add(o);
        await compile(this.scene, this.cam);
        bin.clear();   // (compiled: the programs stay, held by the materials warmKeep keeps)
        mark("batch " + ++batches);
        if (performance.now() - since > BREATH_EVERY) { await frame(); await new Promise((r) => setTimeout(r, BREATH_MS)); breaths++; since = performance.now(); }
      }
      this.scene.remove(bin);
      /* and the first real frames while the gears are still up: whatever only a draw compiles is done here, behind
         the title, not on the first step */
      this.warming = false;
      await frame(); await new Promise((r) => setTimeout(r, BREATH_MS)); await frame();
      mark("done");
      this.warmMs = performance.now() - t0;
      console.log(`[world3d] warmed behind the title: ${this.renderer.info.programs.length} programs, ${(t1 - t0).toFixed(0)}ms building, ${(performance.now() - t1).toFixed(0)}ms compiling in ${batches} batches, ${breaths} breaths`);
    } catch (e) { console.warn("[world3d] warm-up:", e); }
    this.warming = false;
  }
  warmShaders() {
    if (this.warmKeep || this.warming || /[?&]nowarm/.test(location.search)) return;
    const t0 = performance.now(), g = this.warmGroup();
    g.position.set(0, -500, 0);
    this.scene.add(g);
    this.renderer.compile(this.scene, this.cam);
    this.scene.remove(g);
    this.warmMs = performance.now() - t0;
    console.log(`[world3d] shaders warmed: ${this.renderer.info.programs.length} programs, ${this.warmMs.toFixed(0)}ms`);
  }
  /* a stand-in of every kind of body, item and prop (kept: a shader goes when the last thing using it does) */
  warmGroup() {
    const g = new THREE.Group(), keep = this.warmKeep = [];
    const put = (o) => { if (o) { g.add(o); keep.push(o); } };
    const tryPut = (f) => { try { put(f()); } catch (e) { /* a sample that wants more than a stand-in: skip it */ } };
    /* a stand-in shape: with a colour on each corner (a shader differs with and without), one or many of it */
    const box = (mat, many) => { const geo = new THREE.BoxGeometry(.1, .1, .1); geo.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3)); return many ? new THREE.InstancedMesh(geo, mat, 1) : new THREE.Mesh(geo, mat); };
    put(box(this.rockMat));
    const plans = new Set();
    for (let i = 0; i < MONS.length; i++) {
      const p = planOf(i, MONS[i][1]), k = p.type + JSON.stringify(p.o || {}) + (p.o?.coat ? JSON.stringify(p.o.coat) : "") + (p.o?.detail || "");   // (each coat once: its paint is kept, skin.js)
      if (plans.has(k)) continue; plans.add(k);
      tryPut(() => this.mkFigure(p.type, "#888888", p.o).group);
    }
    for (const sp of [planOf(MONS.findIndex((r) => r[0] === "gnome lord"), "G"), planOf(MONS.findIndex((r) => r[0] === "jackal"), "d")]) tryPut(() => { const f = this.mkFigure(sp.type, "#888888", sp.o); const mm = this.mindMat(); f.group.traverse((o) => { if (o.isMesh) o.material = mm; }); return f.group; });   // a mind's form (mindBody), skinned and not
    const item = (c) => { const it = this.mkItemMesh(Object.assign({ color: 7, flags: 0, glyph: -1 }, c), 0, 0); if (it?.shine) { it.shine.parent?.remove(it.shine); put(it.shine); } return it?.group; };   // (it puts itself among the things on the floor; put() moves it here)
    for (let cls = 2; cls <= 16; cls++) tryPut(() => item({ sym: SYM_O + cls }));
    // and every weapon and tool by its look: their parts' materials differ (a fletching seen from both sides...)
    for (const n of WEAPON_LOOKS) tryPut(() => item({ sym: SYM_O + 2, looks: n }));
    for (const n of TOOL_LOOKS) tryPut(() => item({ sym: SYM_O + 6, looks: n }));
    // (no corpse or statue: they're bodies, warmed above, and they'd ask NetHack for a species before it's ready)
    // a stairway down or a trap: its well (the dark going down) in the shader
    const well = { value: 1, well: new THREE.Vector2(0, 0) };
    for (const o of [{}, { flatShading: true }, { vertexColors: true, flatShading: true }, { roughness: .3 }]) put(box(this.propMat("#888888", o, well)));
    put(box(this.propMat("#888888", { roughness: .08, metalness: .1 }, { value: 1 }), true));   // a fountain's drops
    put(box(rippleWater(this.dissolve(waterMaterial(this.C, {}), "uni", { value: 1, well: null }), 1, 1)));   // and its water (fountains.js)
    /* and one of every prop, made as the level makes them (makeProp): their materials differ in ways a sample box
       doesn't (a well's shaft seen from inside, a bucket's band from both sides, a trap's in the dark of its well),
       and the first of each to come into view compiled its own shaders, in play and in the bounce probes' bakes */
    const keys = ["door:h", "door:v", "door:h:broken", "fountain:spring", "fountain:basement", "fountain:well", "fountain:castalia",
      "stairs:up", "stairs:down", "ladder:up", "ladder:down", "throne", "sink", "grave", "bridge:0", "engr:dust", "tree:0", "tree:255", "bars:h",
      ...Object.keys(ALTAR_STONE).map((k) => "altar:" + k), ...[...new Set(Object.values(TRAP_KIND))].map((k) => "trap:" + k)];
    for (const k of keys) tryPut(() => this.makeProp(k, 0).group);
    return g;
  }
  /* a room and a tunnel, built as a level's chunks are (once as the basement, once deeper down), so the level's own
     surfaces are compiled before the first level is: walls, floors, rock, water, plants, fittings, timber, grime.
     Only before a game: the map is put back to nothing after (newLevel would anyway) */
  standIn() {
    if (this.ledger >= 0 || this.active) return [];
    const MAP = [
      "rrrrrrrrrrrrrrrrrrrr",
      "ra---------brrrrrrrr",
      "r|..{....s.|rrrrrrrr",
      "r|.....}...|rrrrrrrr",
      "r|...<.....+####rrrr",
      "r|....T....|rrr#rrrr",
      "rc---------drrr#rrrr",
      "rrrrrrrrrrrrrrr#rrrr",
      "rrrrrrrrrrrrrrr#rrrr",
      "rrrrrrra-------+brrr",
      "rrrrrrr|........|rrr",
      "rrrrrrr|...>....|rrr",
      "rrrrrrrc--------drrr",
      "rrrrrrrrrrrrrrrrrrrr",
    ];
    const T = { r: 0, a: 3, b: 4, c: 5, d: 6, "-": 2, "|": 1, "+": 23, "#": 24, ".": 25, "<": 26, ">": 26, "{": 28, s: 30, "}": 16, T: 13 };
    const was = { base: this.base, depthLook: this.depthLook, lay: this.lay, growth: this.growth, habitat: this.habitat, care: this.care, washAmt: this.washAmt, washTop: this.washTop, washFull: this.washFull };
    const out = [], lay = new Uint8Array(N);
    const fill = () => {
      for (let y = 0; y < MAP.length; y++) for (let x = 0; x < MAP[y].length; x++) {
        const i = idx(x, y), ty = T[MAP[y][x]] ?? 0;
        this.typ[i] = ty; this.cls[i] = TYP_K[ty] ?? K.STONE; lay[i] = ty;
        this.vis[i] = VIS.COULD | VIS.IN_SIGHT; this.visNow[i] = 1;
        this.seenStone[i] = this.stoneSeen[i] = ty === 0 ? 1 : 0;
        this.lit[i] = x <= 11 && y <= 6 ? 1 : 0;   // the room above is lit, the one below dark
      }
    };
    try {
      for (const pass of [{ base: 1, depth: 1 }, { base: 0, depth: 8 }]) {
        fill(); this.lay = lay; this.base = pass.base; this.depthLook = pass.depth; this.growth = growthFor("The Dungeons of Doom", pass.depth, 0); this.habitat = null;
        this.care = pass.base; this.washAmt = pass.base ? 1 : 0; this.washTop = pass.base; this.washFull = !!pass.base;   // (the kept look: lime render, window wells)
        try { this.updateHabitat?.(); } catch (e) { /* (plants want their habitat: without, fewer) */ }
        for (const [x0, y0] of [[0, 0], [10, 0], [0, 7], [10, 7]]) {
          const c = { x0, y0, x1: x0 + this.CW, y1: y0 + this.CH, group: null, dirty: false, own: [] };
          try { this.buildChunk(c); } catch (e) { console.warn("[world3d] stand-in chunk:", e); }
          this.floorJobs?.delete(c);
          if (c.group) { this.levelRoot.remove(c.group); out.push(c.group); this.warmKeep.push(c); }   // kept, never disposed
        }
      }
    } finally {
      this.cls.fill(255); this.typ.fill(0); this.vis.fill(0); this.visNow.fill(0); this.lit.fill(0); this.seenStone.fill(0); this.stoneSeen.fill(0);
      this.lay = was.lay; this.base = was.base; this.depthLook = was.depthLook; this.growth = was.growth; this.habitat = was.habitat;
      this.care = was.care; this.washAmt = was.washAmt; this.washTop = was.washTop; this.washFull = was.washFull; this.wells = []; this.wellsLay = undefined;   // (the stand-in's window panes stay with its kept chunks)
    }
    return out;
  }
  /* the species the glyph shows, or -1: a glyph NetHack is already drawing, so nothing new is learnt */
  speciesOf(glyph) {
    const M = this.M;
    if (!this.monsOK) this.monsOK = !!(M && M._sdnethack_glyph_mon && M._sdnethack_nummons && M._sdnethack_nummons() === MONS.length);   // (only a yes is kept: asked too early, every monster after came out a stand-in body)
    return this.monsOK ? M._sdnethack_glyph_mon(glyph) : -1;
  }

  makeEnt(type, x, y, eyeCol, o) {
    const fig = this.mkFigure(type, eyeCol, o);
    const e = Object.assign(fig, { type, x, y, dx: x + .5, dz: y + .5, hop: 0, face: Math.PI * 0.15, faceT: 0, anim: null, hurtT: -9, vis: type === "player" ? 1 : 0, phase: Math.random() * 10, lastMoveT: 0 });
    e.faceT = e.face; e.group.rotation.order = "YXZ"; e.group.position.set(e.dx, 0, e.dz); this.entRoot.add(e.group); return e;
  }
  /* a step from where it is to (nx, ny): a curve that keeps the speed it already has (so a run, or a key held
     down, flows from square to square instead of stopping dead on each) and settles at the end. A fresh step sets
     off briskly. The hero takes .2 s; a monster's pace goes by its species' speed (stepDur): a fast one snaps
     across, a slow one rises late and takes its time. rush: a step left over from the turn before, hurried
     through. delay holds a monster back a moment, so after a turn they don't all set off on the same frame. */
  moveEnt(e, nx, ny, delay = 0, rush = false) {
    const t = now(), tx = nx + .5, tz = ny + .5;
    let vx = 0, vz = 0;
    if (e.anim) { const v = this.animVel(e.anim, t); vx = v[0]; vz = v[1]; }
    const isP = e === this.P, spd = isP ? 12 : this.speedOf(e);
    const dur = isP ? .2 : rush ? .1 : stepDur(spd);
    const L = Math.hypot(tx - e.dx, tz - e.dz), sp = Math.hypot(vx, vz);
    if (sp < .5 * L / dur && L > 0) { const k = (isP ? .9 : Math.min(1.45, Math.max(.35, .2 + .052 * spd))) * L / dur; vx = (tx - e.dx) / L * k; vz = (tz - e.dz) / L * k; }   // from still: a brisk start
    if (e.anim && delay) delay = 0;   // already on the move: no waiting mid-stride
    e.anim = { fx: e.dx, fz: e.dz, vx, vz, tx, tz, t0: t + delay, dur, made: t };
    if (nx !== e.x || ny !== e.y) e.faceT = Math.atan2(nx - e.x, ny - e.y);
    if (isP && (nx !== e.x || ny !== e.y)) for (const o of this.ents) if (o !== e) this.hurry(o);   // you move on: nobody's still finishing last turn's step
    if (e === this.P && this.sfx && (nx !== e.x || ny !== e.y) && !this.trans) {
      this.sfx.space(this.openAt(nx, ny));   // the room's size, for the reverb (the style frames' steps come from the feet: heroFeet)
      if (Math.max(Math.abs(nx - e.x), Math.abs(ny - e.y)) <= 1) {   // air and tap: a tap per square walked (not a teleport or a hurtle)
        const c = this.heroCond; this.sfx.tap({ surf: this.surfAt(nx, ny), cap: c?.cap, lev: !!(c && (c.lev || c.fly)), in: .06 }); this.heroStepped = true;
      }
    }
    if (!this.surf && !this.heroCond?.blind && this.stains && (e.x !== nx || e.y !== ny) && cheb(e.x, e.y, nx, ny) === 1 && (isP || cheb(nx, ny, this.ux, this.uy) <= 5)) {
      const fly = isP ? (this.heroCond?.lev || this.heroCond?.fly) : (!e.seen || e.leaving || e.wormTail || e.type === "orb" || e.type === "vortex" || e.type === "swimmer" || e.type === "serpent");
      if (!fly) {
        const ox = e.x, oy = e.y, ok = this.kAt(ox, oy);
        if (ok === K.POOL || ok === K.FOUNT) e.wetFeet = { left: 4, k: 2, pal: null };
        else if (this.stains.live.length) { const st = this.stains.hasFreshStain(ox + .5, oy + .5); if (st) e.wetFeet = { left: 4, k: st.k, pal: st.pal }; }
        if (e.wetFeet && e.wetFeet.left > 0) {
          const dk = this.kAt(nx, ny);
          if ((dk === K.ROOM || dk === K.CORR || dk === K.DOOR || dk === K.FEAT) && (isP || this.visNow[idx(nx, ny)])) {
            const ang = Math.atan2(ny - oy, nx - ox), wf = e.wetFeet, al = .28 + .07 * wf.left;
            this.stains.addFootprint(ox + .5 + (nx - ox) * .35, oy + .5 + (ny - oy) * .35, ang, wf.left % 2 ? 1 : -1, wf.k, wf.pal, al);
            this.stains.addFootprint(ox + .5 + (nx - ox) * .78, oy + .5 + (ny - oy) * .78, ang, wf.left % 2 ? -1 : 1, wf.k, wf.pal, al * .85);
          }
          if (--e.wetFeet.left <= 0) e.wetFeet = null;
        }
      }
    }
    e.x = nx; e.y = ny; e.lastMoveT = now();
  }
  /* Hermite step: from (fx, fz) leaving at (vx, vz), to (tx, tz) arriving still. k in 0..1 */
  animAt(a, k) {
    const k2 = k * k, k3 = k2 * k, h00 = 2 * k3 - 3 * k2 + 1, h10 = (k3 - 2 * k2 + k) * a.dur, h01 = -2 * k3 + 3 * k2;
    return [h00 * a.fx + h10 * a.vx + h01 * a.tx, h00 * a.fz + h10 * a.vz + h01 * a.tz];
  }
  animVel(a, t) {
    const k = Math.min(1, Math.max(0, (t - a.t0) / a.dur)), k2 = k * k;
    if (t < a.t0) return [0, 0];
    const d00 = (6 * k2 - 6 * k) / a.dur, d10 = 3 * k2 - 4 * k + 1, d01 = (-6 * k2 + 6 * k) / a.dur;
    return [d00 * a.fx + d10 * a.vx + d01 * a.tx, d00 * a.fz + d10 * a.vz + d01 * a.tz];
  }
  speedOf(e) { const s = MONS[this.speciesOf(e.glyph)]?.[6]; return s > 0 ? s : s === 0 ? 3 : 12; }   // (one that never moves itself, pushed: heavily)
  /* a walk of several squares in one turn (a fast monster, patch 0038): each step in turn, the next setting off
     before the last settles, so it flows; e.x, e.y is where the game has it, the end, from the start */
  walkEnt(e, path, delay) {
    if (e.path?.length) { path = [...e.path.map(([x, y]) => [x, y, true]), ...path]; e.x = e.walkAt[0]; e.y = e.walkAt[1]; }   // what's left of the last walk: hurried, then on
    const [x0, y0, r0] = path[0];
    this.moveEnt(e, x0, y0, delay, !!r0); e.walkAt = [x0, y0];
    e.path = path.length > 1 ? path.slice(1) : null;
    const end = path[path.length - 1]; e.x = end[0]; e.y = end[1];
  }
  walkOn(e, t) {   // per frame: the next square of a walk, once this step is most of the way
    const a = e.anim; if (a && (t - a.t0) / a.dur < .72) return;
    const [nx, ny, r] = e.path.shift(), ex = e.x, ey = e.y;
    e.x = e.walkAt[0]; e.y = e.walkAt[1]; this.moveEnt(e, nx, ny, 0, !!r); e.walkAt = [nx, ny];
    e.x = ex; e.y = ey; if (!e.path.length) e.path = null;
  }
  /* the turn has moved on and this one's step is still under way: it finishes within r seconds, on the same
     curve, so the picture is never behind the game (a slow one's long step, cut short by your next move) */
  hurry(e, r = .12) {
    const a = e.anim, t = now(); if (!a || t - (a.made ?? -9) < .05) return;   // (not a step this same turn set off)
    if (a.t0 > t) a.t0 = t;
    const k = (t - a.t0) / a.dur; if (k >= 1 || (1 - k) * a.dur <= r) return;
    const nd = r / (1 - k), s = a.dur / nd; a.vx *= s; a.vz *= s; a.dur = nd; a.t0 = t - k * nd;
    if (e.path) for (const p of e.path) p[2] = true;
  }
  /* hauled to nx,ny from at (a grappling hook pulled it in, or yanked the hero there): no step of its own, an even
     slide that starts slow and comes in fast */
  dragEnt(e, nx, ny, at, dur) {
    e.path = null; this.moveEnt(e, nx, ny, Math.max(0, at - now()));
    Object.assign(e.anim, { vx: 0, vz: 0, dur, t0: Math.max(now(), at) });
    e.x = nx; e.y = ny;
  }
  snapEnt(e, nx, ny) { e.anim = null; e.path = null; e.x = nx; e.y = ny; e.dx = nx + .5; e.dz = ny + .5; e.lastMoveT = now(); }


  /* monsters from the map, matched between turns by the engine's m_id (sdnethack_mons), or by
     glyph and distance when there's none */
  syncEntities() {
    const map = this.port.map, cands = [], M = this.M, ids = new Map();
    if (this.monPtr) { const n = M._sdnethack_mons(this.monPtr, 256); for (let k = 0; k < n; k++) { const xy = M.getValue(this.monPtr + k * 8, "i32"); ids.set(idx(xy & 255, xy >> 8), M.getValue(this.monPtr + k * 8 + 4, "i32")); } }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = map[y][x]; if (!c) continue;
      if (c.flags & MG.HERO || (x === this.ux && y === this.uy)) continue;
      if (!(c.sym >= SYM_M && c.sym < SYM_W) || (c.flags & (MG.DETECT | MG.INVIS | MG.STATUE))) continue;
      const blind = !!this.heroCond?.blind, i = idx(x, y), seen = !blind && !!this.visNow[i], shine = !blind && !seen && !!(this.vis[i] & VIS.COULD);
      if ((seen || shine) && (c.flags & MG.PET)) this.lastPet = MONS[this.speciesOf(c.glyph)]?.[0] || this.lastPet;
      if (seen || shine) cands.push({ x, y, glyph: c.glyph, ch: c.ch, color: c.color, pet: !!(c.flags & MG.PET), seen, shine, taken: false, mid: ids.get(i) || 0 });
    }
    // the squares each stepped through this turn, in order (patch 0038)
    const steps = new Map();
    if (this.stepPtr) { const n = M._sdnethack_steps(this.stepPtr, 256); for (let k = 0; k < n; k++) { const g = (q) => M.getValue(this.stepPtr + (k * 3 + q) * 4, "i32"), id = g(0), to = g(2); if (!steps.has(id)) steps.set(id, []); steps.get(id).push([g(1), to & 255, to >> 8]); } }
    const routeOf = (e, c) => {   // from where we last drew it to where it is now, square by square, or null
      const st = c.mid && steps.get(c.mid); if (!st) return null;
      let at = e.x | (e.y << 8); const path = [];
      for (const [from, x, y] of st) if (from === at) { path.push([x, y]); at = x | (y << 8); }
      return path.length && at === (c.x | (c.y << 8)) && path.every((p, q) => cheb(p[0], p[1], q ? path[q - 1][0] : e.x, q ? path[q - 1][1] : e.y) === 1) ? path : null;
    };
    const live = this.ents.filter((e) => !e.leaving), pairs = [], done = new Set(), movers = [];
    const take = (e, c, far) => {
      done.add(e); c.taken = true; e.pet = c.pet;
      if (e.grab && now() > e.grab.at + 1) e.grab = null;   // (it never came: whatever moves it next is its own move)
      if (e.grab && (e.x !== c.x || e.y !== c.y)) { const g = e.grab; e.grab = null; this.dragEnt(e, c.x, c.y, g.at, g.dur); }   // pulled in on a grappling hook
      else if (e.x !== c.x || e.y !== c.y) { const route = !e.tele && routeOf(e, c); if (route) movers.push([e, route]); else if (cheb(e.x, e.y, c.x, c.y) <= far && !e.tele) movers.push([e, [[c.x, c.y]]]); else this.snapEnt(e, c.x, c.y); }
      e.seen = c.seen; e.shine = c.shine;
      if (e.tele && e.tele.in == null && e.tele.out != null) e.tele.in = e.tele.out + TELE_GAP;   // seen go, and it's still in sight after all
    };
    // the same monster: it may have walked up to a few squares (a fast one), anything further is a jump
    for (const c of cands) if (c.mid) {
      const e = live.find((o) => o.mid === c.mid && !done.has(o));
      if (e && (e.glyph === c.glyph || this.speciesOf(e.glyph) === this.speciesOf(c.glyph))) { e.glyph = c.glyph; take(e, c, 3); }
      // the same monster in another shape: grown up, polymorphed, or (hallucinating) something else every turn.
      // It changes where it stands
      else if (e && !e.dead && !e.dying) { const n = this.morphEnt(e, c, this.heroCond?.hallu ? "hallu" : (e.pet || c.pet) && this.port.messages.some((m) => / (?:grows up into|becomes) /.test(m.text)) ? "grow" : "poly"); live[live.indexOf(e)] = n; take(n, c, 3); }
    }
    for (const e of live) if (!done.has(e) && !e.mid) for (const c of cands) if (!c.taken && !c.mid && c.glyph === e.glyph) { const d = cheb(e.x, e.y, c.x, c.y); if (d <= 3) pairs.push([d, e, c]); }
    pairs.sort((a, b) => a[0] - b[0]);
    for (const [, e, c] of pairs) if (!done.has(e) && !c.taken) take(e, c, 1);
    if (this.heroCond?.hallu) for (const e of live) {   // hallucinating, one we can't name changes shape where it was
      if (done.has(e) || e.dead || e.dying || e.leaving) continue;
      const c = cands.find((q) => !q.taken && cheb(e.x, e.y, q.x, q.y) <= 1);
      if (c) { const n = this.morphEnt(e, c, "hallu"); live[live.indexOf(e)] = n; take(n, c, 1); }
    }
    // they set off one after another, the nearest first, rippling out from the hero; never long after the turn
    movers.sort((a, b) => cheb(a[0].x, a[0].y, this.ux, this.uy) - cheb(b[0].x, b[0].y, this.ux, this.uy));
    movers.forEach(([e, path], n) => this.walkEnt(e, path, Math.min(.2, n * .05) + .03 * hq(e.phase * 7 + n)));
    if (movers.length) { const mv = new Set(movers.map((m) => m[0])); for (const e of live) if (!mv.has(e)) this.hurry(e); }   // a turn went by: whoever is still mid-step catches up
    const t = now();
    for (const e of live) if (!done.has(e)) {
      if (e.dying === undefined && this.flyCells.has(idx(e.x, e.y))) continue;   // a beam drawn over it hides its glyph, not it: it stands there in it
      if (e.dying !== undefined) { e.dead = true; e.deathT = e.dying; e.leaving = e.dying; }   // it falls where it died
      else { e.leaving = t; e.seen = false; e.shine = false; (this.rungGone ||= []).push({ k: "ent", x: e.x, y: e.y, o: e }); }
    }
    for (const c of cands) {
      if (c.taken) continue;
      const ec = nhc(c.color);
      const pl = planOf(this.speciesOf(c.glyph), c.ch);
      const e = this.makeEnt(pl.type, c.x, c.y, ec, pl.o?.shop ? Object.assign({}, pl.o, { seed: c.mid, fem: femGlyph(c.glyph) }) : pl.o);   // each shopkeeper their own person
      e.glyph = c.glyph; e.ch = c.ch; e.pet = c.pet; e.seen = c.seen; e.shine = c.shine; e.mid = c.mid;
      e.size = MONS[this.speciesOf(c.glyph)]?.[2] ?? 2; e.col = ec;
      e.baseScale = pl.scale; e.inner.scale.multiplyScalar(pl.scale);
      if (c.ch === "~" && this.wormPtr) { e.inner.visible = false; e.wormTail = true; }   // the worm's one body runs through it (updateWorms)
      e.face = e.faceT = Math.atan2(this.ux - c.x, this.uy - c.y);
      this.ents.push(e); e.born = now(); this.beesOut(e);
      (this.rungBorn ||= []).push({ k: "ent", x: c.x, y: c.y, o: e });
    }
    // one seen arriving that wasn't seen go: it comes out of the air where it lands
    if (this.telePend?.length) {
      for (const p of this.telePend) { const e = this.ents.find((o) => o.mid === p.mid && !o.leaving && !o.dead); if (e && !e.tele) { e.tele = { ox: null, oy: null, out: null, in: p.in, lx: p.lx, ly: p.ly }; p.done = true; } }
      this.telePend = this.telePend.filter((p) => !p.done && t - p.t < 1);
    }
  }

  /* minds: monsters the map shows that the hero doesn't see: sensed by telepathy (blind, or an amulet's reach),
     or found by detection. NetHack names what each is (its letter says the species), so each is shown as it is:
     its own body as a mind's form (mindBody), light with no substance, a pale rim along its outline in its own
     colour, faint light rising through it, its mind a bright point at its eyes; hovering a little, breathing,
     turning to the way it goes. Seen through walls, as telepathy is. A mind that moves to a square next to it is
     the same mind, gliding there. Its body comes a moment after its light (a couple a frame: a blindfold put on
     in a crowded level doesn't stall), and the form fades out zoomed out, where NetHack's letters say it */
  syncMinds() {
    const map = this.port.map, blind = !!this.heroCond?.blind, want = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = map[y][x]; if (!c || (c.flags & (MG.HERO | MG.STATUE)) || !(c.sym >= SYM_M && c.sym < SYM_W)) continue;   // (a statue shows as its monster's letter: it has no mind)
      const i = idx(x, y);
      if ((c.flags & MG.DETECT) || blind || (!this.visNow[i] && !(this.vis[i] & VIS.COULD))) want.push({ x, y, i, c });
    }
    const minds = this.minds ||= [], keep = new Set();
    for (const w of want) {   // the mind already there, else one that was next to it
      let m = minds.find((q) => !keep.has(q) && !q.gone && q.i === w.i);
      if (!m) m = minds.find((q) => !keep.has(q) && !q.gone && !want.some((v) => v.i === q.i) && cheb(q.x, q.y, w.x, w.y) <= 2);
      if (!m) { m = this.mkMind(w.x, w.y); (this.rungBorn ||= []).push({ k: "mind", x: w.x, y: w.y, o: m }); }
      if ((m.x !== w.x || m.y !== w.y) && m.body) m.faceT = Math.atan2(w.x - m.x, w.y - m.y);
      m.x = w.x; m.y = w.y; m.i = w.i; m.tint = nhc(w.c.color); m.glyph = w.c.glyph; m.ch = w.c.ch; keep.add(m);
    }
    for (const m of minds) if (!keep.has(m) && !m.gone) { m.gone = now(); (this.rungGone ||= []).push({ k: "mind", x: m.x, y: m.y, o: m }); }
  }
  /* warnings: the least the hero can know of a monster, that something is there and how bad it is (0..5, NetHack's
     own colour for each). No eyes and no shape, since the game gives neither: a low smear of cold light hanging over
     the digit, wider and stronger with the level; at 4 and 5 it beats like a heart. Felt, not seen: through walls,
     as minds are. Like a mind, one that moves a square or two is the same one, drifting there. */
  syncWarns() {
    const map = this.port.map, want = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = map[y][x]; if (!c || !(c.sym >= SYM_W && c.sym < SYM_X)) continue;
      want.push({ x, y, i: idx(x, y), lv: c.sym - SYM_W, col: c.color });
    }
    const ws = this.warns ||= [], keep = new Set();
    for (const w of want) {
      let m = ws.find((q) => !keep.has(q) && !q.gone && q.i === w.i);
      if (!m) m = ws.find((q) => !keep.has(q) && !q.gone && !want.some((v) => v.i === q.i) && cheb(q.x, q.y, w.x, w.y) <= 2);
      if (!m) { m = this.mkWarn(w.x, w.y); (this.rungBorn ||= []).push({ k: "warn", x: w.x, y: w.y, o: m }); }
      m.x = w.x; m.y = w.y; m.i = w.i; m.lv = w.lv; m.tint = nhc(w.col); keep.add(m);
    }
    for (const m of ws) if (!keep.has(m) && !m.gone) { m.gone = now(); (this.rungGone ||= []).push({ k: "warn", x: m.x, y: m.y, o: m }); }
  }
  mkWarn(x, y) {
    const haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blobTex(), color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    const heart = new THREE.Sprite(haze.material.clone());
    haze.renderOrder = heart.renderOrder = 8; this.entRoot.add(haze); this.entRoot.add(heart);
    const m = { x, y, i: idx(x, y), lv: 0, haze, heart, px: x + .5, pz: y + .5, yNow: WARN_Y, k: 0, ph: Math.random() * 9 };
    this.warns.push(m); return m;
  }
  dropWarn(m) { this.entRoot.remove(m.haze); this.entRoot.remove(m.heart); m.haze.material.dispose(); m.heart.material.dispose(); }
  updateWarns(t, dt) {
    if (!this.warns?.length) return;
    const tc = this.tmpWC ||= new THREE.Color(), at = this.tmpWV ||= new THREE.Vector3();
    this.warns = this.warns.filter((m) => {
      const u = m.into ? this.intoK(m, t) : -1;
      if (u < 0) { const tk = m.gone ? 0 : 1; m.k += (tk - m.k) * Math.min(1, dt * (tk ? 1.6 : 3)); }
      if (u >= 1 || (u < 0 && m.gone && m.k < .02)) { this.dropWarn(m); return false; }
      const L = m.lv || 0;
      let y = WARN_Y;
      if (u < 0) { const e = Math.min(1, dt * 3); m.px += (m.x + .5 - m.px) * e; m.pz += (m.y + .5 - m.pz) * e; }
      else { this.intoAt(m, t, u, at); m.px = at.x; m.pz = at.z; y = at.y; }
      m.yNow = y;
      let br = 1;   // 0..3 breathe slowly; 4 and 5 beat, lub-dub, 5 the faster
      if (!reduceMotion) {
        if (L >= 4) { const P = L === 5 ? 1.15 : 1.6, f = ((t + m.ph) / P) % 1, b = Math.exp(-((f / .06) ** 2)) + .6 * Math.exp(-(((f - .22) / .06) ** 2)); br = .72 + .5 * b; }
        else br = .86 + .14 * Math.sin(t * 1.25 + m.ph);
      }
      const sh = u < 0 ? 1 : 1 - .85 * u, kk = u < 0 ? m.k : m.k0 * (1 - u), lit = u < 0 ? 1 : 1 + .8 * u;
      const s = (.8 + .2 * L) * sh, op = .07 + .05 * L;
      tc.copy(this.C(m.tint || "#ffffff"));
      m.haze.position.set(m.px, y, m.pz); m.haze.scale.set(1.35 * s, .95 * s, 1); m.haze.material.color.copy(tc).multiplyScalar(.9); m.haze.material.opacity = op * br * kk;
      m.heart.position.set(m.px, y - .04 * sh, m.pz); m.heart.scale.set(.55 * s, .4 * s, 1); m.heart.material.color.copy(tc); m.heart.material.opacity = Math.min(1, op * 1.5 * br * kk * lit);
      return true;
    });
  }
  /* the senses hand a creature on to each other: a warning, a mind, eyes in the dark, a body in the light. When one
     goes and another comes up within two squares in the same turn, it's taken as the same creature: what went
     gathers into what came (into its eyes, if a body), and what came starts where the last was. A body that came out
     of a warning or a mind walks in from that square at its own pace, instead of appearing on its own. Pairs go
     nearest first; only between different senses (each sense follows its own) */
  handOver() {
    const G = this.rungGone || [], B = this.rungBorn || []; this.rungGone = []; this.rungBorn = [];
    if (!G.length || !B.length) return;
    const pairs = [];
    for (const b of B) for (const g of G) {
      if (g.k === b.k) continue;
      if ((g.k === "ent" && (g.o.tele || g.o.wormTail || g.o.dead)) || (b.k === "ent" && (b.o.tele || b.o.wormTail))) continue;
      const d = cheb(g.x, g.y, b.x, b.y); if (d <= 2) pairs.push([d, g, b]);
    }
    pairs.sort((a, b) => a[0] - b[0]);
    const used = new Set(), t = now();
    for (const [d, g, b] of pairs) {
      if (used.has(g) || used.has(b)) continue;
      used.add(g); used.add(b);
      const go = g.o, bo = b.o, fx = g.k === "ent" ? go.dx : go.px, fz = g.k === "ent" ? go.dz : go.pz;
      if (b.k === "ent") {
        if (d >= 1) {   // out of the dark, from where it was sensed
          const path = []; let x = g.x, y = g.y;
          while (x !== b.x || y !== b.y) { x += Math.sign(b.x - x); y += Math.sign(b.y - y); path.push([x, y]); }
          this.snapEnt(bo, g.x, g.y); bo.group.position.set(bo.dx, bo.group.position.y, bo.dz);
          bo.face = bo.faceT = Math.atan2(b.x - g.x, b.y - g.y);
          this.walkEnt(bo, path, 0);
        }
      } else {
        bo.px = fx; bo.pz = fz; bo.k = Math.max(bo.k, .35);
        if (g.k === "ent" && d >= 1) {   // a body going out of sight walks off into the dark as it fades, the way its mind goes
          const path = []; let x = g.x, y = g.y;
          while (x !== b.x || y !== b.y) { x += Math.sign(b.x - x); y += Math.sign(b.y - y); path.push([x, y]); }
          this.walkEnt(go, path, 0);
        }
      }
      if (g.k !== "ent") { go.into = { o: bo, k: b.k, t }; go.k0 = go.k; go.sx = go.px; go.sy = go.yNow ?? .5; go.sz = go.pz; }
    }
  }
  intoK(m, t) { return Math.min(1, (t - m.into.t) / INTO_DUR); }
  /* where something gathering into another is at u (0..1): from where it was to the other's eyes, or its glow */
  intoAt(m, t, u, out) {
    const o = m.into.o;
    if (m.into.k === "ent") this.eyeAt(o, out); else out.set(o.px, o.yNow ?? .5, o.pz);
    const e = u * u * (3 - 2 * u);
    return out.set(m.sx + (out.x - m.sx) * e, m.sy + (out.y - m.sy) * e, m.sz + (out.z - m.sz) * e);
  }
  eyeAt(e, out) {
    const ey = e.parts?.eyes;
    if (!ey?.length) return out.set(e.group.position.x, .45, e.group.position.z);
    const v = this.tmpEV ||= new THREE.Vector3(); out.set(0, 0, 0);
    for (const o of ey) out.add(o.getWorldPosition(v));
    return out.multiplyScalar(1 / ey.length);   // (entRoot sits at the world's origin)
  }
  mkMind(x, y) {
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blobTex(), color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    const core = new THREE.Sprite(glow.material.clone());
    glow.renderOrder = core.renderOrder = 8; this.entRoot.add(glow); this.entRoot.add(core);
    const m = { x, y, i: idx(x, y), glow, core, px: x + .5, pz: y + .5, k: 0, ph: Math.random() * 9, born: now(), body: null, bodyKey: "" };
    m.face = m.faceT = Math.atan2(this.ux - x, this.uy - y);
    this.minds.push(m); return m;
  }
  /* a mind's form: the creature's own body (mkFigure, as a seen one is made), every surface of it drawn in light
     only (mindMat: additive, a rim along its outline, a faint fill with bands of light rising through it), seen
     through anything; no lights, sprites, shadows of its own */
  mindBody(glyph, ch) {
    const sp = this.speciesOf(glyph), pl = planOf(sp, ch);
    const f = this.mkFigure(pl.type, "#ffffff", pl.o?.shop ? Object.assign({}, pl.o, { seed: 1 }) : pl.o);
    if (!f?.group) return null;
    f.inner.scale.multiplyScalar(pl.scale || 1);
    const mat = this.mindMat();
    f.group.traverse((o) => {
      if (o.isLight || o.isSprite || o.isPoints || o.isLine) { o.visible = false; return; }
      if (o.isMesh) { o.material = mat; o.castShadow = o.receiveShadow = false; o.renderOrder = 8; }
    });
    f.group.rotation.order = "YXZ";
    f.mat = mat; return f;
  }
  mindMat() {
    const m = new THREE.MeshStandardMaterial({ color: 0x000000, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
    const U = m.userData.u = { uMC: { value: new THREE.Color() }, uMK: { value: 0 }, uMT: this.mindT ||= { value: 0 } };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vMY;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvMY=(modelMatrix*vec4(transformed,1.0)).y;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uMC; uniform float uMK,uMT; varying float vMY;")
        .replace("#include <dithering_fragment>", `#include <dithering_fragment>
          { float nv_=abs(dot(normalize(normal),normalize(vViewPosition))), rim_=pow(1.0-nv_,2.0);
            float rise_=0.5+0.5*sin(vMY*28.0-uMT*2.2);   // light rising through it
            gl_FragColor=vec4(uMC*((0.07+0.09*rise_*rise_)+rim_*1.15)*uMK,1.0); }`);
    };
    m.customProgramCacheKey = () => "mindForm";
    return m;
  }
  dropMindBody(m) { if (!m.body) return; this.entRoot.remove(m.body.group); m.body.mat.dispose(); m.body = null; }
  updateMinds(t, dt) {
    if (!this.minds?.length) return;
    const pale = this.mindC ||= new THREE.Color("#c9d4ff"), tc = this.tmpMC ||= new THREE.Color();
    const at = this.tmpMV ||= new THREE.Vector3();
    if (this.mindT) this.mindT.value = t % 1000;
    let builds = 2;   // bodies made this frame, nearest first
    const want = this.minds.filter((m) => !m.gone && !m.into && m.glyph != null && m.bodyKey !== m.glyph + ":" + m.ch);
    if (want.length > 1) want.sort((a, b) => cheb(a.x, a.y, this.ux, this.uy) - cheb(b.x, b.y, this.ux, this.uy));
    for (const m of want) {
      if (builds-- <= 0) break;
      const key = m.glyph + ":" + m.ch, sp = this.speciesOf(m.glyph);
      if (m.body && this.speciesOf(+m.bodyKey.split(":")[0]) === sp) { m.bodyKey = key; continue; }   // (the same creature: its letter's colour or flags changed)
      this.dropMindBody(m); m.bodyKey = key;
      if (m.ch === "~" || sp < 0) continue;   // a worm's tail: its mind is the head's
      try { m.body = this.mindBody(m.glyph, m.ch); } catch (e) { m.body = null; }
      if (m.body) { m.body.group.position.set(m.px, 0, m.pz); m.bk = 0; this.entRoot.add(m.body.group); }
    }
    const ov = this.overview || 0;
    this.minds = this.minds.filter((m) => {
      const u = m.into ? this.intoK(m, t) : -1;   // gathering into what it became (handOver)
      if (u < 0) { const tk = m.gone ? 0 : 1; m.k += (tk - m.k) * Math.min(1, dt * (tk ? 2.5 : 4)); }
      if (u >= 1 || (u < 0 && m.gone && m.k < .02)) { this.entRoot.remove(m.glow); this.entRoot.remove(m.core); m.glow.material.dispose(); m.core.material.dispose(); this.dropMindBody(m); return false; }
      const br = reduceMotion ? .8 : .72 + .28 * Math.sin(t * 1.6 + m.ph);
      let y = .5 + (reduceMotion ? 0 : .04 * Math.sin(t * .9 + m.ph));
      if (u < 0) { const e = Math.min(1, dt * 5); m.px += (m.x + .5 - m.px) * e; m.pz += (m.y + .5 - m.pz) * e; }
      else { this.intoAt(m, t, u, at); m.px = at.x; m.pz = at.z; y = at.y; }
      m.yNow = y;
      const sh = u < 0 ? 1 : 1 - .85 * u, kk = u < 0 ? m.k : m.k0 * (1 - u), lit = u < 0 ? 1 : 1 + .8 * u;
      tc.copy(pale).lerp(this.C(m.tint || "#ffffff"), .3);
      const B = m.body;
      if (B) {   // its form: where its light is, over the floor, hovering; it comes in a moment after the light
        m.bk = Math.min(1, (m.bk || 0) + dt * 1.6);
        if (!reduceMotion) { let df = m.faceT - m.face; df = Math.atan2(Math.sin(df), Math.cos(df)); m.face += df * Math.min(1, dt * 6); } else m.face = m.faceT;
        const hov = .05 + (reduceMotion ? 0 : .025 * Math.sin(t * 1.3 + m.ph)), bre = reduceMotion ? 0 : .018 * Math.sin(t * 1.6 + m.ph);
        B.group.position.set(m.px, hov, m.pz); B.group.rotation.y = m.face;
        B.group.scale.set(1 - bre * .5, 1 + bre, 1 - bre * .5).multiplyScalar(this.look.fig || 1);
        const bk = m.bk * m.bk * (u < 0 ? m.k : m.k0 * (1 - u) * (1 - u)) * (1 - ov);
        B.group.visible = bk > .005;
        const ct = this.tmpMC2 ||= new THREE.Color(); ct.copy(pale).lerp(this.C(m.tint || "#ffffff"), .5);
        B.mat.userData.u.uMC.value.copy(ct); B.mat.userData.u.uMK.value = (.5 + .12 * br) * bk;
        // its mind: a bright point at its eyes, the glow round it smaller now there's a body to show
        if (u < 0) { this.eyeAt(B, at); y = at.y; m.yNow = y; }
        const gk = 1 - .65 * m.bk * (1 - ov);
        m.glow.position.set(m.px, y, m.pz); m.glow.scale.setScalar((.95 + .1 * br) * sh * (1 - .55 * m.bk)); m.glow.material.color.copy(tc).multiplyScalar(.9); m.glow.material.opacity = .42 * br * kk * gk;
        m.core.position.set(m.px, y, m.pz); m.core.scale.setScalar(.2 * (1 - .5 * Math.max(0, u)) * (1 - .45 * m.bk)); m.core.material.color.copy(tc).multiplyScalar(2); m.core.material.opacity = Math.min(1, .85 * br * kk * lit);
        return true;
      }
      m.glow.position.set(m.px, y, m.pz); m.glow.scale.setScalar((.95 + .1 * br) * sh); m.glow.material.color.copy(tc).multiplyScalar(.9); m.glow.material.opacity = .42 * br * kk;
      m.core.position.set(m.px, y, m.pz); m.core.scale.setScalar(.2 * (1 - .5 * Math.max(0, u))); m.core.material.color.copy(tc).multiplyScalar(2); m.core.material.opacity = Math.min(1, .85 * br * kk * lit);
      return true;
    });
  }
  /* invisible: you can't see yourself, and the body is all but gone (a shimmer where it moves); the lamp you
     carry hangs in the air on its own. Seeing invisible, you see yourself, glassy. */
  ghostHero(t, dt) {
    const P = this.P, you = this.you || 0, inv = you & 1, see = you & 2;
    const tg = !inv || this.heroCond?.blind ? 1 : see ? .38 : .05;
    P.ghostK = (P.ghostK ?? 1) + (tg - (P.ghostK ?? 1)) * Math.min(1, dt * 3);
    const g = P.ghostK; if (g > .999 && P.ghostWas === undefined) return;
    if (P.ghostMats?.fig !== P.bodyMats) {   // which materials are the body (not the lamp): found again after every redress
      const lamp = new Set(); P.parts.pivot?.traverse((o) => { if (o.material) lamp.add(o.material); });
      P.ghostMats = P.bodyMats.filter((m) => !lamp.has(m)); P.ghostMats.fig = P.bodyMats;
      for (const m of P.ghostMats) { m.userData.op0 ??= m.opacity; m.userData.tr0 ??= m.transparent; m.userData.dw0 ??= m.depthWrite; }
    }
    const shimmer = inv && !see && !reduceMotion ? .05 * Math.max(0, Math.sin(t * 9 + P.dx * 3) * Math.sin(t * 5.3)) + (P.anim ? .06 : 0) : 0;
    for (const m of P.ghostMats) {
      const ghost = g < .999;
      if (m.transparent !== (ghost || m.userData.tr0)) { m.transparent = ghost || m.userData.tr0; m.needsUpdate = true; }
      m.opacity = m.userData.op0 * Math.min(1, g + shimmer); m.depthWrite = ghost ? false : m.userData.dw0;
    }
    if (P.parts.eyeMats) for (const m of P.parts.eyeMats) { m.transparent = true; m.opacity = Math.min(1, g * 1.4 + shimmer); }
    const cs = g > .5;
    if (P.ghostCS !== cs) { P.ghostCS = cs; const lamp = P.parts.pivot; P.inner.traverse((o) => { if (o.isMesh && !(lamp && isUnder(o, lamp))) o.castShadow = cs; }); }
    P.ghostWas = g < .999 ? g : undefined;
  }

  /* the same monster in another shape (hallucination): the new body takes the old one's place and motion, with
     a pop, as if it had always been that */
  morphEnt(e, c, kind) {
    const pl = planOf(this.speciesOf(c.glyph), c.ch), ec = nhc(c.color);
    const n = this.makeEnt(pl.type, e.x, e.y, ec, pl.o?.shop ? Object.assign({}, pl.o, { seed: c.mid, fem: femGlyph(c.glyph) }) : pl.o);
    Object.assign(n, { glyph: c.glyph, ch: c.ch, pet: c.pet, seen: c.seen, shine: c.shine, mid: c.mid, size: MONS[this.speciesOf(c.glyph)]?.[2] ?? 2, col: ec,
      baseScale: pl.scale, face: e.face, faceT: e.faceT, anim: e.anim, path: e.path, walkAt: e.walkAt, dx: e.dx, dz: e.dz, lastMoveT: e.lastMoveT, vis: e.vis, popT: now() });
    n.inner.scale.multiplyScalar(pl.scale);
    if (c.ch === "~" && this.wormPtr) { n.inner.visible = false; n.wormTail = true; }
    this.dropEnt(e); e.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.ents[this.ents.indexOf(e)] = n;
    if (kind === "grow" && n.vis > .1) {   // your pet grows up: it swells out of its old size, motes rising off it, and time holds a beat
      const t = now(); n.popT = undefined; n.grow = { t0: t + .12, from: Math.min(1, (e.baseScale || 1) / (pl.scale || 1)) };
      this.stopAt(t + .1, .22);
      this.sparkle(n.dx, .3, n.dz, 22, "rise", .34, true); this.flash(n.dx, .45, n.dz, "#eef0e6", 1.3, .5, .55);
      if (!reduceMotion) this.puff(n.x, n.y, .3, 0);
    } else if (kind === "poly" && n.vis > .1) { this.sparkle(n.dx, .35, n.dz, 16, "spray", .3, true); this.flash(n.dx, .45, n.dz, "#e6ecf2", 1.1, .4, .5); }
    else if (n.vis > .3 && !reduceMotion) this.sparkle(n.dx, .35, n.dz, 5, "spray", .25);
    return n;
  }

  /* objects you can see lie on the floor as small things that catch the light */
  syncItems() {
    const map = this.port.map, under = this.under || new Map(), goneB = [], newB = [];
    for (let i = 0; i < N; i++) {
      const x = i % W, y = (i / W) | 0;
      let c = map[y][x];
      if (this.flyCells.has(i)) continue;   // a missile passing over, not something lying there
      // under a monster or the hero, what the hero remembers lying there (NetHack's own map memory)
      if (under.has(i) && !(c && !(c.flags & MG.HERO) && isObjSym(c.sym))) c = under.get(i);
      let key = null;
      if (c && !(c.flags & MG.HERO) && (isObjSym(c.sym) || (c.flags & MG.STATUE))) key = c.glyph + "|" + c.flags;
      const cur = this.items.get(i);
      if (cur && cur.key === key) continue;
      if (cur) {
        this.items.delete(i);
        if (cur.kind === "boulder") goneB.push(cur);
        else if (!key && x === this.ux && y === this.uy && this.floorMealNow()) { if (this.mealHold) this.dropItem(this.mealHold.it); this.mealHold = { it: cur, t: now() }; }   // eaten: it stays till the hero has eaten it (acts.js)
        else this.dropItem(cur);
      }
      if (!key) continue;
      const it = this.mkItemMesh(c, x, y); it.key = key; it.i = i; it.born = now(); this.fruitFall(it);
      if (it.kind === "boulder") newB.push(it);
      // what a monster drops as it dies (its corpse, its gear) shows once it has fallen
      const fell = this.ents.find((e) => e.dead && e.x === x && e.y === y && now() - e.deathT < 1);
      if (fell) it.appearAt = fell.deathT + (fell.pet ? 1.5 : .75);
      /* the one that died left a body: it falls as it will lie, and the body is there in its place */
      if (fell && it.lie && !fell.body) { fell.body = it; it.settleAt = it.appearAt = fell.deathT + IMPACT + (fell.pet ? .9 : .46); fell.faceT = it.lie.yaw; }
      this.items.set(i, it);
    }
    // the same boulder redrawn where it was (its glyph or flags changed): keep the stone it was, unmoved
    for (let k = newB.length - 1; k >= 0; k--) {
      const nb = newB[k], j = goneB.findIndex((ob) => ob.x === nb.x && ob.y === nb.y);
      if (j < 0) continue;
      const ob = goneB.splice(j, 1)[0]; this.dropItem(nb); ob.key = nb.key; this.items.set(nb.i, ob); newB.splice(k, 1);
    }
    /* pushed: only the boulder the hero has just stepped in behind, and only on along the hero's step. It's the
       same stone, so it keeps its shape and rolls there. With no boulder there after (it plugged a hole or a
       trap door, filled a pit, sank in water or lava) it rolls in and sinks out of sight. Anything else (Sokoban
       is full of boulders side by side) just shows as NetHack draws it. */
    /* set rolling (pushed onto a rolling boulder trap, or launched by one): NetHack draws it as a thing in flight,
       a square at a time. The stone that was at the start rolls the whole way, to where it stops, or into the pit
       or hole it fills on the way. This comes first: pushed onto the trap, the hero steps in behind it too. */
    const st = this.uStep;
    if (this.rollsDone?.length) {
      for (const R of this.rollsDone) {
        if (now() - R.t > 1.5) continue;
        const j = goneB.findIndex((ob) => ob.x === R.fx && ob.y === R.fy); if (j < 0) continue;   // not a stone we were showing
        /* NetHack only shows the squares of its way the hero can see (a pushed boulder hides its own way on), but
           the map shows where it ended up: on along its way (the hero's push, or its own steps), the first square
           where a boulder now lies or a pit or hole has just closed, short of a wall */
        let dx = Math.sign(R.tx - R.fx), dy = Math.sign(R.ty - R.fy);
        if (!dx && !dy && st && now() - st.t < 1.5 && this.ux === R.fx && this.uy === R.fy) { dx = Math.sign(R.fx - st.fx); dy = Math.sign(R.fy - st.fy); }
        if (!dx && !dy) continue;
        let tx = R.fx, ty = R.fy, end = null;
        for (let q = 1; q < 40; q++) {
          const x = R.fx + dx * q, y = R.fy + dy * q; if (!inb(x, y)) break;
          const ci = idx(x, y), c = this.cls[ci], tg = this.trapGone?.get(ci);
          if (newB.some((nb) => nb.x === x && nb.y === y)) { tx = x; ty = y; end = "rest"; break; }
          if (tg !== undefined && now() - tg < 1.5) { tx = x; ty = y; end = "plug"; break; }
          if (c === K.WALL || c === K.STONE || c === K.TREE || c === K.BARS) break;
          tx = x; ty = y;
        }
        if (tx === R.fx && ty === R.fy) continue;
        const ob = goneB.splice(j, 1)[0];
        const k = end === "rest" ? newB.findIndex((nb) => nb.x === tx && nb.y === ty) : -1;
        if (k >= 0) { const nb = newB.splice(k, 1)[0]; this.dropItem(nb); this.rollBoulder(ob, tx, ty, false); ob.key = nb.key; this.items.set(nb.i, ob); continue; }
        const ti = idx(tx, ty), tg = this.trapGone?.get(ti), filled = tg !== undefined && now() - tg < 1.5;
        const mode = filled ? "plug" : (this.cls[ti] === K.POOL || this.cls[ti] === K.LAVA) ? "sink" : "vanish";
        this.rollBoulder(ob, tx, ty, mode); (this.sunkB ||= []).push(ob);
      }
      this.rollsDone = null;
    }
    if (st && now() - st.t < 1) {
      const j = goneB.findIndex((ob) => ob.x === this.ux && ob.y === this.uy);
      if (j >= 0) {
        const ob = goneB.splice(j, 1)[0], tx = ob.x + (ob.x - st.fx), ty = ob.y + (ob.y - st.fy);
        const k = newB.findIndex((nb) => nb.x === tx && nb.y === ty);
        if (k >= 0) { const nb = newB.splice(k, 1)[0]; this.dropItem(nb); this.rollBoulder(ob, tx, ty, false); ob.key = nb.key; this.items.set(nb.i, ob); }
        else if (inb(tx, ty)) {
          /* where it went: a hole, trap door or pit it filled (the trap is gone from the map: it plugs it, and stays
             there set in the ground), water or lava it sank in, or else away (a teleport trap: it's simply gone) */
          const ti = idx(tx, ty), tg = this.trapGone?.get(ti), filled = tg !== undefined && now() - tg < 1.5;
          const mode = filled ? "plug" : (this.cls[ti] === K.POOL || this.cls[ti] === K.LAVA) ? "sink" : "vanish";
          this.rollBoulder(ob, tx, ty, mode); (this.sunkB ||= []).push(ob);
        }
        else goneB.push(ob);
      }
    }
    // in Sokoban, a boulder first seen sits in the rings raked round it
    if (this.garden) for (const nb of newB) this.gardenRing(nb);
    for (const ob of goneB) this.dropItem(ob);
  }
  /* a pushed boulder that isn't there after: into a hole or a pit it rolls over the edge, drops, lands with a thud
     that throws up gravel and dust, and stays, its top just showing, set in the ground (it plugs it: NetHack says so).
     Into water or lava it sinks out of sight; through a teleport trap it's simply gone. */
  settleBoulder(it, t, dt, occ, visCur) {
    const R_ = it.roll, G = it.group, mode = R_.sink;
    this.boulderMotion(it, t, dt, occ);
    const v = this.itemVis(it, t, visCur);
    if (mode === "plug") {
      const D = .87, gA = 8, tf = Math.sqrt(2 * D / gA), tau = t - R_.t0 - R_.dur * (1 - Math.pow(.327 / R_.dist, 1 / 1.4));   // it drops as it goes over the edge, however far it rolled
      if (tau > 0) {
        let y;
        if (tau < tf) y = -.5 * gA * tau * tau;
        else { const s_ = tau - tf; y = -D + .05 * Math.exp(-s_ * 9) * Math.sin(s_ * 26); if (!it.landed) { it.landed = true; this.plugLanded(it, R_); } }
        G.position.y += y;
        if (it.rock && R_.q0) it.rock.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(R_.ax, .45 * Math.min(1, tau / tf)));   // it tips in, still turning
      }
      it.uSelf.value = v; G.visible = v > .01;
      if (it.landed && tau > tf + .8) { (this.plugs ||= []).push(it); it.roll = null; return false; }   // set in the ground now
      return true;
    }
    const u = (t - R_.t0 - R_.dur) / .4;
    if (mode === "vanish") it.uSelf.value = v * Math.max(0, 1 - Math.max(0, u) * 1.4);
    else { if (u > 0) G.position.y = -.9 * u * u; it.uSelf.value = v * Math.max(0, 1 - Math.max(0, u - .6) / .4); }
    G.visible = it.uSelf.value > .01;
    if (u >= 1) { this.dropItem(it); return false; }
    return true;
  }
  plugLanded(it, R_) {
    const x = it.x, y = it.y, cx = x + .5, cz = y + .5, Rn = Math.random, seen = this.visCur[it.i] > .5;
    this.puff(x, y, 1.1, 1);
    if (seen && this.bitList) for (let k = 0; k < 20; k++) {   // gravel thrown up round the rim
      const a = Rn() * 6.283, sp = .4 + Rn() * 1.3, v = .4 + Rn() * .18;
      this.bitList.push({ x: cx + Math.cos(a) * .4, y: .04, z: cz + Math.sin(a) * .4, vx: Math.cos(a) * sp, vy: .9 + Rn() * 1.7, vz: Math.sin(a) * sp, g: 8, drag: 1.2, life: .4 + Rn() * .4, age: 0, c: [v, v * .97, v * .92], add: false, sz: Rn() < .35 ? 1 : 2 });
    }
    if (seen && !this.shake) this.shake = { at: now(), T: .62, dx: 0, dz: 1 };   // the thud: the picture jolts down a pixel or two
    if (this.pitHold?.delete(it.i)) this.propsDirty = true;
    if (this.garden) { this.propsDirty = true; this.garden.plugs.set(it.i, 1); this.gHoles.delete(it.i); this.gardenDirty(x, y, x + 1, y + 1); }
    this.plugLook(it);
  }
  // down in the hole it took the earth's colour: what shows of it is a dark, dirty stone set in the ground
  plugLook(it) {
    it.group.traverse((o) => { if (o.material?.color && !o.userData.dirt) { o.userData.dirt = 1; o.material.color.multiply(new THREE.Color(.72, .68, .62)); } });
  }

  /* ---------------- Sokoban: a dry garden ----------------
     Sokoban's boulders sit in raked gravel, the way stones do in a dry garden, as if whoever lives here tried. The
     rake lines run east-west and waver; here and there a stroke stops short. Round each boulder where it first sat
     the lines turn into rings. A pushed boulder ploughs a furrow, so by the end the garden shows the puzzle you
     solved; a hole is a dark gap, and a plugged one a patch of packed earth with the stone's top showing. The
     lines are drawn by the floor's shader (sharp at any zoom); a small mask texture holds furrows, holes and plugs.
     All kept per level, for coming back. */
  /* how what's remembered is drawn (Look: Memory): as letters on the floor, or built, as what's in sight is but in
     memory's own still light (as Sokoban is anyway, unless told not to); or not at all. What the map shows by its letter
     alone (things, traps, what's written in the dust, an unseen monster's I) keeps its letter either way. */
  setMemory() {
    const L = this.look, built = L.memo === "built"; L.mem = L.memo !== "none";
    this.mem3U.value = built || this.soko && L.mem3d !== false ? 1 : 0;
    this.memL = this.soko ? 3 : 3.4;
    this.glyphMat.uniforms.uOn.value = L.mem ? 1 : 0;
  }
  enterGarden(ledger) {
    if (this.plugs) for (const p of this.plugs) this.dropItem(p);
    this.plugs = []; this.gHoles = new Map(); this.gClear = []; this.trapGone = new Map(); this.pitHold = new Map();
    this.soko = /sokoban/i.test(this.where?.dname || "");
    this.setMemory();
    if (!this.soko) { this.garden = null; return; }
    this.gardenSetup();
    const GS = this.gardens ||= new Map();
    if (!GS.has(ledger)) GS.set(ledger, { rings: [], ringAt: new Set(), touched: new Set(), furrows: [], plugs: new Map() });
    this.garden = GS.get(ledger);
    this.gardenRingsSync();
    this.gMaskData.fill(0); this.gardenDirty(0, 0, W, H);
    for (const [i] of this.garden.plugs) {
      const x = i % W, y = (i / W) | 0, p = this.mkItemMesh({ glyph: 0, sym: SYM_BOULDER, color: 7, flags: 0, ch: "0" }, x, y);
      p.i = i; p.x = x; p.y = y; p.group.position.y = -.87; this.plugLook(p); this.plugs.push(p);
    }
  }
  gardenSetup() {
    if (this.gU) return;
    const S = this.gS = 16, data = this.gMaskData = new Uint8Array(W * S * H * S * 4);
    const tex = this.gMask = new THREE.DataTexture(data, W * S, H * S, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    this.gU = { tGarden: { value: tex }, uRing: { value: Array.from({ length: 48 }, () => new THREE.Vector2(-99, -99)) }, uRingN: { value: 0 } };
  }
  gardenMat(mat) {
    const prev = mat.onBeforeCompile, U = this.gU;
    mat.onBeforeCompile = (sh, r) => {
      prev(sh, r);
      sh.uniforms.tGarden = U.tGarden; sh.uniforms.uRing = U.uRing; sh.uniforms.uRingN = U.uRingN;
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
        uniform sampler2D tGarden; uniform vec2 uRing[48]; uniform int uRingN;
        float gh1_(float n){ return fract(sin(n*91.345)*47453.5453); }
        float rakeH(vec2 p){
          float zz=p.y+0.05*sin(p.x*1.1+p.y*0.6)+0.025*sin(p.x*3.3+1.3)+0.01*sin(p.x*8.7+p.y*2.1);   // raked by hand: it wavers
          float ph=zz/0.16, band=floor(ph/5.0);                                                      // five tines to a stroke
          float h=0.5+0.5*cos(6.2832*ph);
          float hb=gh1_(band+3.7), stopX=4.0+72.0*gh1_(band*1.3+11.0);                               // the odd stroke stops short
          float a=hb>0.78?(hb>0.89?smoothstep(stopX-0.5,stopX+0.3,p.x):1.0-smoothstep(stopX-0.3,stopX+0.5,p.x)):1.0;
          a=mix(0.3,1.0,a);
          float best=9.0;
          for(int k=0;k<48;k++){ if(k>=uRingN) break; best=min(best,length(p-uRing[k])); }
          float w=1.0-smoothstep(0.88,1.02,best);                                                    // round a stone, rings
          float hr=0.5+0.5*cos(6.2832*(best-0.56)/0.16);
          return mix(h*a,hr,w);
        }
        float gardenH(vec3 m,float rk){ return (1.0-max(max(m.r,m.b),m.g))*rk*0.017-m.r*0.014+m.r*(1.0-m.r)*0.05-m.b*0.003; }   // a furrow: pressed down, gravel shouldered up either side`)
        .replace("#include <map_fragment>", `#include <map_fragment>
        vec2 gp_=vWPos.xz, gex_=vec2(0.02,0.0), gez_=vec2(0.0,0.02);
        vec3 gm_=texture2D(tGarden,gp_/uGrid).rgb;
        float gr_=rakeH(gp_), g0_=gardenH(gm_,gr_);
        float gx_=(gardenH(texture2D(tGarden,(gp_+gex_)/uGrid).rgb,rakeH(gp_+gex_))-g0_)/0.02;
        float gz_=(gardenH(texture2D(tGarden,(gp_+gez_)/uGrid).rgb,rakeH(gp_+gez_))-g0_)/0.02;
        float gamp_=1.0-max(max(gm_.r,gm_.b),gm_.g);
        diffuseColor.rgb*=mix(1.0,0.85+0.25*gr_,gamp_);                        // ridges catch the light, troughs keep a little shade
        diffuseColor.rgb*=1.0-0.16*smoothstep(0.5,1.0,gm_.r)+0.12*gm_.r*(1.0-gm_.r);   // a furrow: the gravel pressed down and darker, its shoulders loose and pale
        diffuseColor.rgb*=mix(vec3(1.0),vec3(0.8,0.74,0.66),gm_.b);           // packed earth round a plugged hole`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        normal=normalize(normal+(viewMatrix*vec4(-gx_,0.0,-gz_,0.0)).xyz);`);
    };
    mat.customProgramCacheKey = () => "dis_world_garden";
  }
  gardenRingsSync() {
    const A = this.gU.uRing.value, R_ = this.garden.rings;
    for (let k = 0; k < 48; k++) if (k < R_.length) A[k].set(R_[k][0], R_[k][1]); else A[k].set(-99, -99);
    this.gU.uRingN.value = Math.min(48, R_.length);
  }
  gardenRing(nb) {
    const g = this.garden, i = nb.i;
    if (g.ringAt.has(i) || g.touched.has(i) || g.rings.length >= 48) return;
    g.ringAt.add(i); g.rings.push([nb.x + .5 + (hq(i * 3 + 1) - .5) * .08, nb.y + .5 + (hq(i * 7 + 2) - .5) * .08]);
    this.gardenRingsSync();
  }
  trapChange(i, was, now_) {
    const hole = (s) => s >= 59 && s <= 62;   // pit, spiked pit, hole, trap door
    if (hole(was) && !hole(now_)) { this.trapGone?.set(i, now()); (this.pitHold ||= new Map()).set(i, { kind: TRAP_KIND[was], until: now() + 1.6 }); if (this.garden && this.gHoles.has(i)) this.gClear.push({ i, at: now() + 1.6 }); }
    if (this.garden && hole(now_) && this.gHoles.get(i) !== (now_ >= 61 ? 1 : .85)) {   // a pit is a hollow; a hole goes down out of sight
      this.gHoles.set(i, now_ >= 61 ? 1 : .85); const x = i % W, y = (i / W) | 0; this.gardenDirty(x, y, x + 1, y + 1);
    }
  }
  gardenDirty(x0, y0, x1, y1) {
    const d = this.gDirty;
    if (!d) this.gDirty = [x0, y0, x1, y1];
    else { d[0] = Math.min(d[0], x0); d[1] = Math.min(d[1], y0); d[2] = Math.max(d[2], x1); d[3] = Math.max(d[3], y1); }
  }
  gardenFlush() {
    const d = this.gDirty, g = this.garden; if (!d || !g) return; this.gDirty = null;
    const S = this.gS, D = this.gMaskData, cx0 = Math.max(0, d[0]), cy0 = Math.max(0, d[1]), cx1 = Math.min(W, d[2]), cy1 = Math.min(H, d[3]);
    const fs = g.furrows.filter((f) => Math.min(f[0], f[2]) - 1 < cx1 && Math.max(f[0], f[2]) + 1 > cx0 && Math.min(f[1], f[3]) - 1 < cy1 && Math.max(f[1], f[3]) + 1 > cy0);
    const cl = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
    for (let py = cy0 * S; py < cy1 * S; py++) for (let px = cx0 * S; px < cx1 * S; px++) {
      const wx = (px + .5) / S, wz = (py + .5) / S, cx = Math.floor(wx), cy = Math.floor(wz), ci = idx(cx, cy);
      let fr = 0;
      for (const f of fs) {
        const ex = f[2] - f[0], ez = f[3] - f[1], L2 = ex * ex + ez * ez, u = L2 ? cl(((wx - f[0]) * ex + (wz - f[1]) * ez) / L2) : 0;
        const dd = Math.hypot(wx - f[0] - ex * u, wz - f[1] - ez * u);
        fr = Math.max(fr, 1 - sm(cl((dd - .24) / .16)));
      }
      const ddx = wx - cx - .5, ddz = wz - cy - .5, dd = Math.hypot(ddx, ddz), ang = Math.atan2(ddz, ddx);
      let hole = 0, plug = 0;
      const hs = this.gHoles.get(ci);
      if (hs) { const r = .44 * (1 + .07 * Math.sin(ang * 5 + ci) + .04 * Math.sin(ang * 11 + ci * 3)); hole = hs * (1 - sm(cl((dd - r + .03) / .06))); }
      if (g.plugs.has(ci)) plug = 1 - sm(cl((dd - .38) / .14));
      const o = (py * W * S + px) * 4; D[o] = fr * 255; D[o + 1] = hole * 255; D[o + 2] = plug * 255; D[o + 3] = 255;
    }
    this.gMask.needsUpdate = true;
  }

  /* pushed, it rolls: over by as far as it went, easing out like something heavy coming to rest, with a
     little bump as its uneven sides come round. Someone squeezed in beside it props it up and back. */
  boulderMotion(it, t, dt, occ) {
    const G = it.group; if (!it.base) it.base = [G.position.x, G.position.z];
    let px = it.base[0], pz = it.base[1], py = 0;
    if (it.roll) {
      const R_ = it.roll, k = Math.min(1, Math.max(0, (t - R_.t0) / R_.dur)), e_ = 1 - Math.pow(1 - k, R_.sink === "plug" ? 1.4 : 2.4);   // into a hole it doesn't slow: it goes over the edge   // (the frame's clock can lag the push's by a moment: never run backwards)
      px = R_.fx + (px - R_.fx) * e_; pz = R_.fz + (pz - R_.fz) * e_; py = Math.abs(Math.sin(e_ * Math.PI * 2.2)) * .025 * (1 - k);
      if (it.rock && R_.q0) it.rock.quaternion.copy(R_.q0).premultiply(new THREE.Quaternion().setFromAxisAngle(R_.ax, e_ * R_.dist / .46));
      if (R_.furrow && !R_.fDone) { const F = R_.furrow; F[2] = px; F[3] = pz; this.gardenDirty(Math.floor(Math.min(F[0], px) - .6), Math.floor(Math.min(F[1], pz) - .6), Math.ceil(Math.max(F[0], px) + .6), Math.ceil(Math.max(F[1], pz) + .6)); if (k >= 1) R_.fDone = true; }
      if (k >= 1 && !R_.sink) it.roll = null;
    }
    it.sqz = (it.sqz || 0) + ((occ.has(it.i) ? 1 : 0) - (it.sqz || 0)) * Math.min(1, dt * 8);
    G.position.set(px, py + .07 * it.sqz, pz - .26 * it.sqz); G.rotation.x = -.22 * it.sqz;
  }
  rollBoulder(ob, tx, ty, sink) {
    const G = ob.group, dx = tx - ob.x, dz = ty - ob.y, L = Math.hypot(dx, dz) || 1, ry = G.rotation.y;
    const ax = new THREE.Vector3(dz / L, 0, -dx / L).applyAxisAngle(new THREE.Vector3(0, 1, 0), -ry);   // the roll's axis, in the stone's own frame
    const dur = (sink === "plug" ? .36 : .42) * (1 + .55 * (L - 1));   // set rolling, it goes on at about that pace
    ob.roll = { t0: now(), dur, fx: G.position.x, fz: G.position.z, dist: L, ax, q0: ob.rock ? ob.rock.quaternion.clone() : null, sink, dx: dx / L, dz: dz / L };
    this.sfx?.boulder({ ...this.sfxXZ(null, ob.x, ob.y), dist: L });
    if (this.garden) {   // it ploughs a furrow through the raking as it goes
      const f = [ob.x + .5, ob.y + .5, ob.x + .5, ob.y + .5]; this.garden.furrows.push(f); ob.roll.furrow = f;
      this.garden.touched.add(ob.i); this.garden.touched.add(idx(tx, ty));
    }
    ob.fromI = ob.i; ob.carryTo = now() + dur + .5; ob.base = [tx + .5, ty + .5]; ob.i = idx(tx, ty); ob.x = tx; ob.y = ty;
  }
  /* how much of an item shows. A boulder blocks sight, so the square a pushed one rolls into was out of view
     and only fades in once it's there: until it has, the stone stays as seen as the square it came from */
  itemVis(it, t, visCur) {
    let v = it.appearAt > t ? 0 : visCur[it.i];
    if (this.mem3U.value) v = Math.max(v, this.memCur[it.i] * this.mem3U.value);
    return it.fromI !== undefined && (it.roll || t < it.carryTo) ? Math.max(v, visCur[it.fromI] ?? 0) : v;
  }
  dropItem(it) {
    this.entRoot.remove(it.group); it.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    if (it.shine) { this.entRoot.remove(it.shine); it.shine.material.dispose(); }
  }

  /* NetHack keeps, in its map memory, the object under each monster it draws (and under the hero);
     the terminal can't show both in one square, but the floor here can */
  /* film framing: what the hero stands on, in NetHack's own words ("You see here a statue of a newt"),
     for as long as they stand there and the map still remembers something under them (patch 0010) */
  updateHere() {
    const el = this.hereEl || (this.hereEl = document.querySelector("#here")); if (!el || !this.port) return;
    const i = idx(this.ux, this.uy), u = this.under && this.under.get(i), hp = this.herePending;
    if (hp && (hp.i0 !== i || now() - hp.t > .25)) { this.hereNote = { i, text: hp.text }; this.herePending = null; }
    for (const m of this.port.messages) {
      const r = /^You (?:see|feel) here (.+?)\.?$/.exec(m.text);
      const d = !r && /^You drop (.+?)\.$/.exec(m.text);
      if (r) this.hereNote = { i, text: r[1] };
      else if (d && !/,| and /.test(d[1])) this.hereNote = { i, text: d[1] };
      else if (/^There (?:are|is) (?:several|many) (?:objects|things) here|^Things that are here/.test(m.text)) this.hereNote = { i, text: "several things" };
      else if (/^[a-zA-Z$] - /.test(m.text) && this.hereNote && this.hereNote.i === i) this.hereNote = null;   // picked something up: the old count is stale
    }
    if (this.hereNote && this.hereNote.i !== i && !u) this.hereNote = null;
    const cls = u && u.sym >= SYM_O && u.sym < SYM_M ? (OBJ_CLASS_NAMES[u.sym - SYM_O] || "").replace(/\s*\(.*\)$/, "").replace("useful item", "tool") : u && u.sym === SYM_BOULDER ? "boulder" : "";
    const text = !u ? "" : this.hereNote && this.hereNote.i === i ? this.hereNote.text : cls;
    const key = u ? i + ":" + u.glyph + ":" + text : "";
    if (key === this.hereKey) return; this.hereKey = key;
    if (!u) { el.hidden = true; return; }
    el.innerHTML = "";
    const g = document.createElement("span"); g.className = "g"; g.textContent = u.ch; g.style.color = NHC[u.color] || NHC[7];
    const s = document.createElement("small"); s.textContent = "here";
    const n = document.createElement("span"); n.textContent = text || "something";
    el.append(g, s, n); el.hidden = false;
  }
  /* the air of this place, as [density, height, drift, (unused), tint r, g, b, vapour]: fog is a place, not a
     filter. Only from what the hero knows: the dungeon's name and depth (the status line, #overview), and
     what #overview has recognised (patch 0015: the Big Room, a town in the Mines). */
  /* dust thrown up at (x, y): amt at the centre, falling off over r squares; it spreads and settles in updateAir */
  puff(x, y, amt, r) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const i = idx(xx, yy); this.puffV[i] = Math.min(1.5, this.puffV[i] + amt / (1 + Math.max(Math.abs(dx), Math.abs(dy))));
    }
  }
  /* where fog collects, from what the hero knows of the level (NetHack's lastseentyp: unseen squares are rock).
     Still air holds it: dead ends and dark rooms. Air moves through doorways and along a corridor open at both ends,
     so a doorway streams it and a through corridor is thinner. Water breathes it out. */
  computePool() {
    const cls = this.cls, raw = this.poolTmp || (this.poolTmp = new Float32Array(N)), pool = this.pool;
    const OPEN = this.OPENK || (this.OPENK = new Set([K.ROOM, K.CORR, K.DOOR, K.POOL, K.FOUNT, K.ICE, K.FEAT]));
    const open = (x, y) => x >= 0 && y >= 0 && x < W && y < H && OPEN.has(cls[idx(x, y)]);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = idx(x, y), k = cls[i];
      let v = 1;
      if (k === K.CORR) { let n = 0; for (const [dx, dy] of ORTHO) if (open(x + dx, y + dy)) n++; v = n <= 1 ? 2.0 : n === 2 ? .8 : 1; }
      else if (k === K.DOOR) v = 1.35;
      else if (k === K.ROOM || k === K.FEAT) v = this.lit[i] ? 1 : 1.45;
      raw[i] = v;
    }
    for (let i = 0; i < N; i++) { const k = cls[i]; if (k !== K.POOL && k !== K.FOUNT && k !== K.ICE) continue;
      const x = i % W, y = (i / W) | 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const xx = x + dx, yy = y + dy; if (!open(xx, yy)) continue;
        const j = idx(xx, yy); raw[j] = Math.max(raw[j], 1 + 1.1 * (1 - Math.max(Math.abs(dx), Math.abs(dy)) / 4)); }
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = idx(x, y); if (!open(x, y)) { pool[i] = 1; continue; }
      let s = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && open(x + dx, y + dy)) { s += raw[idx(x + dx, y + dy)]; n++; }
      pool[i] = Math.min(2, n ? raw[i] * .55 + s / n * .45 : raw[i]);
    }
    /* where the place is still kept (depth.js care) the air is clear: the fog is what lies below, and it only
       comes up the way down, breathing out round the down stairs (those the hero knows) and lying in the dead
       ends. Everywhere else a trace of it */
    const care = this.care || 0;
    this.stairBreath = null;
    if (care > 0) {
      const dn = [];
      for (let i = 0; i < N; i++) if (cls[i] === K.FEAT && /^(stairs|ladder):down$/.test(this.propKey(i) || "")) dn.push([i % W + .5, ((i / W) | 0) + .5]);
      this.stairBreath = new Set(dn.map(([x, y]) => idx(Math.floor(x), Math.floor(y))));
      for (let i = 0; i < N; i++) {
        if (pool[i] === 1 && !OPEN.has(cls[i])) continue;
        const x = i % W + .5, y = ((i / W) | 0) + .5;
        let m = .05;
        for (const [sx, sy] of dn) { const d = Math.hypot(x - sx, y - sy), b = Math.max(0, 1 - d / 6.5); m = Math.max(m, .05 + 1.15 * b * b); }
        if (raw[i] >= 2) m = Math.max(m, .3);
        pool[i] = Math.min(2, pool[i] * (1 - care * (1 - m)));
      }
    }
    /* near water, for the caustics (airTex A): light off water ripples over it and the floor and walls round it,
       fading over two squares. A fountain's basin is small, so its light is too. Ice doesn't move; lava isn't water. */
    const wet = this.wet || (this.wet = new Float32Array(N)); wet.fill(0);
    for (let i = 0; i < N; i++) { const k = cls[i]; if (k !== K.POOL && k !== K.FOUNT) continue;
      const x = i % W, y = (i / W) | 0, fo = k === K.FOUNT, rr = fo ? 1 : 2;
      for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy)), j = idx(xx, yy); wet[j] = Math.max(wet[j], (fo ? .55 : 1) * (1 - d * (fo ? .45 : .34))); }
    }
  }
  /* the air texture, every frame: dust hanging (more in a room nobody has walked through; stirred when someone does,
     then clearing slowly), where fog collects, and dust thrown up spreading and settling */
  updateAir(dt, t) {
    const ad = this.airData, pf = this.puffV, tmp = this.puffTmp, cls = this.cls, wk = this.walked, P = this.P;
    if (this.poolDirty || !(t - (this.poolT || 0) < 1)) { this.poolDirty = false; this.poolT = t; this.computePool(); }
    let any = false; for (let i = 0; i < N; i++) if (pf[i] > .002) { any = true; break; }
    if (any) {
      const decay = Math.exp(-dt / 2.6), spread = Math.min(.5, dt * 1.6);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = idx(x, y); let sm_ = 0, n = 0;
        for (const [dx, dy] of ORTHO) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; sm_ += pf[idx(xx, yy)]; n++; }
        const v = (pf[i] + (sm_ / n - pf[i]) * spread) * decay; tmp[i] = v < .002 ? 0 : v;
      }
      pf.set(tmp);
    }
    if (this.active) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = P.x + dx, y = P.y + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = idx(x, y); if (wk[i] < 0) wk[i] = t;
    }
    for (let i = 0; i < N; i++) {
      const k = cls[i], room = k === K.ROOM || k === K.FEAT;
      let dust = room ? 1 : .5;
      if (room && wk[i] >= 0) { const a = t - wk[i]; dust *= 1 - .65 * sm(Math.min(1, a / 25)) + .7 * Math.max(0, 1 - a / 3); }
      dust += 1.6 * pf[i];
      ad[i * 4] = Math.min(255, dust * 120); ad[i * 4 + 1] = Math.min(255, this.pool[i] * 127.5); ad[i * 4 + 2] = Math.min(255, pf[i] * 170); ad[i * 4 + 3] = this.wet ? this.wet[i] * 255 : 0;
    }
    this.airTex.needsUpdate = true;
  }
  airFor() {
    // [density, height, drift, -, tint r g b, vapour, lit room keeps, dust]
    const w = this.where || {}, n = w.dname || "", d = w.depth || 1, k = this.levelKnown || 0;
    if (this.surf) return [.35, .45, .5, 0, .8, .88, 1.05, 0, .4, .35];   // the way in: outdoors at night, a thin mist low on the ground
    if (/Sokoban/.test(n)) return [0, 1, 1, 0, 1, 1, 1, 0, 1, 0];                          // perfectly still and clear
    if (/Elemental Planes/.test(n)) return [0, 1, 1, 0, 1, 1, 1, .5, 1, 0];               // its clouds are real ones
    if (/Gnomish Mines/.test(n)) return k & 4 ? [.12, .8, .5, 0, 1.05, .95, .85, 1, 1, .7]  // a town: swept, incense at the altar
      : [2.4 * (.8 + .35 * (this.ruin || .55)), .62, .35, 0, .92, .84, .72, .6, .5, .9];   // the dungeon falling apart: a heavy fog lying low, grey-brown, deeper further down (and a town is out of it)
    if (/Gehennom/.test(n)) return hellAir(this) || [1.9, 1.6, .7, 0, .16, .13, .13, 1, 1, 1];   // heavy and black, never clears; hot: smoke, cold: pale (hell.js)
    if (/Vlad/.test(n)) return [1.3, 1.3, .6, 0, .3, .28, .3, 1, 1, .6];
    if (/Ludios/.test(n)) return [.4, 1, .8, 0, 1, 1, 1, 1, 1, .5];
    if (k & 1) return [1.6, 1.8, .55, 0, .8, .8, .82, 1, 1, .5];                              // the Big Room: fog is all there is
    if (/Tutorial/.test(n)) return [.6, 1, 1, 0, 1, 1, 1, 1, 1, .8];
    if (/Quest/.test(n)) return [1.1, 1.1, 1, 0, 1, 1, 1, 1, 1, 1];
    // the Dungeons: there from the first level, thickening with depth. A lit room in sight keeps the haze it had
    // when the Dungeons started at 0.5 x 0.9 (the user likes that milky look; ask before changing it). The haze in
    // a column goes with density x height, so the hold covers both.
    const g = Math.min(1, Math.max(0, ((this.depthLook || d) - 1) / 14)), dd = 1.5 + .6 * g, hh = 1.45 + .3 * g;   // (the aged depth: depth.js)
    return [dd, hh, 1, 0, 1, 1, 1, 1, Math.min(1, (.5 + .7 * g) * (.9 + .3 * g) / (dd * hh)), 1];
  }
  /* the fog texture, every frame: where it parts, NetHack's clouds and the vapours */
  /* the window wells' daylight (basement.js wellsFor): a window gives light while NetHack has the floor in front of
     it lit and the hero can see it, coming and going softly; its pane glows with it. The three nearest the hero go
     to the post pass (uShaft), which draws the beam in the air and lights what it falls on */
  updateWells(dt) {
    const pu = this.postMat?.uniforms; if (!pu) return;
    const ws = this.base && this.care ? this.wells || [] : [], on = [];
    for (const w of ws) {
      const xa = Math.floor(w.a), i1 = idx(xa, w.y + 1), i2 = inb(xa, w.y + 2) ? idx(xa, w.y + 2) : i1;
      const want = (this.lit[i1] || this.lit[i2]) && Math.max(this.visCur[i1] || 0, this.visCur[i2] || 0) > .5 ? 1 : 0;
      w.k += (want - w.k) * Math.min(1, dt * 1.6);
      if (w.mat) w.mat.emissiveIntensity = 1.7 * w.k;
      if (w.k > .005) on.push(w);
    }
    on.sort((a, b) => Math.hypot(a.a - this.ux, a.y - this.uy) - Math.hypot(b.a - this.ux, b.y - this.uy));
    /* the first level's up stair is the way out, open to the day: light comes down it, motes and
       a midge or two turning in it (initBeamMotes) */
    {
      const wh = this.where, top = wh && wh.dnum === 0 && wh.dlevel === 1;
      if (top && this.hatchI == null && (this.hatchI === undefined || (this.frameN || 0) % 15 === 0)) { this.hatchI = null; for (const [i, p] of this.props) if (p.key === "stairs:up") { this.hatchI = i; break; } }
      const hi = top ? this.hatchI : null, want = hi != null && (this.visCur[hi] || 0) > .5 ? 1 : 0;
      this.hatchK = (this.hatchK || 0) + (want - (this.hatchK || 0)) * Math.min(1, dt * 1.2);
      if (hi == null && this.hatchK < .005) pu.uHatch.value.set(0, 0, 0, 0);
      else {
        if (hi != null) this.hatchAt = [hi % W + .5, ((hi / W) | 0) + .5];
        const [cx, cz] = this.hatchAt, Y = pu.uHatchY.value;
        // the opening over the flight's top (east), placed so the light lands on the flight and the floor west of it
        pu.uHatch.value.set(cx - .05 + .301 * Y, cz - .091 * Y, .36, this.hatchK * .9);
      }
    }
    for (let q = 0; q < 4; q++) {
      const w = on[q];
      if (w) { pu.uShaft.value[q].set(w.a, w.fz, w.k, w.hw); pu.uShaftB.value[q].set(w.y0, w.y1, 0, 0); }
      else pu.uShaft.value[q].set(0, 0, 0, 0);
    }
  }
  updateFog(dt, t) {
    this.updateWells(dt);
    const map = this.port?.map, fd = this.fogData, pa = this.parted; if (!map || !fd) return;
    const want = this.partWant || (this.partWant = new Float32Array(N));
    if (this.M?._sdnethack_known && this.where && !(t - (this.knownT || 0) < 1)) {
      this.knownT = t; const key = this.where.dnum + ":" + this.where.dlevel;
      (this.knownBy ||= new Map()).set(key, (this.knownBy.get(key) || 0) | this.M._sdnethack_known());
      this.levelKnown = this.knownBy.get(key);
    }
    const tg = this.airFor(), A = this.air, ka = Math.min(1, dt * 1.2);
    for (let j = 0; j < 10; j++) A[j] += ((tg[j] ?? 1) - A[j]) * ka;
    const pu = this.postMat?.uniforms;
    /* the draught moves the fog by speed x time, summed a frame at a time: a level's drift speed or direction
       can change (the Mines, a town, a new level's draught) and the fog only changes pace. Multiplying the
       clock by an easing speed instead sent it rushing across the screen. */
    if (pu) { const D = pu.uDrift.value, wv = this.windU.value; D.x += wv.x * .3 * A[2] * dt; D.y += wv.y * .3 * A[2] * dt; D.z += A[2] * dt; }
    if (pu) { pu.uAir.value.set(A[0] * (1 - .7 * (this.overview || 0)), A[1], A[2], A[3]); pu.uAirTint.value.set(A[4], A[5], A[6]); pu.uAirSrc.value = A[7]; pu.uLitKeep.value = A[8]; }
    // while the hero takes the stairs the map is already the new level's; the old one's fog stays as it was
    const leaving = this.trans?.mode === "out";
    if (!leaving) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = idx(x, y), c = map[y]?.[x], s = c ? c.sym : -1;
      let part = 0, src = 0, cloud = 0;
      // a boulder turning up on a square already in plain sight (pushed, dropped): it lands in a puff of dust
      const bo = s === SYM_BOULDER ? 1 : 0;
      if (bo && !this.boulderAt[i] && this.visCur[i] > .95) this.puff(x, y, .5, 1);
      this.boulderAt[i] = bo;
      if (s >= SYM_O && s < SYM_M || s === SYM_BOULDER) part = .85;
      else if (s >= SYM_M && s < SYM_W) {
        if (c.flags & MG.HERO) part = .55;
        else { const sz = MONS[this.speciesOf(c.glyph)]?.[2] ?? 2; part = sz <= 1 ? .9 : sz === 2 ? .65 : .4; }   // a newt must not drown in it
      } else if (s >= SYM_W && s < SYM_X) part = .6;
      else if (s >= 25 && s <= 36) part = s === 33 ? .3 : .7;                         // stairs, ladders, altar, grave, throne, sink
      else if (s === 47) cloud = 128;
      else if (s === 86) cloud = 255;
      else if (s >= 0 && s < SYM_O && SEEN_GLYPH_CMAP.has(s)) part = .8;               // traps, engravings, webs
      if (this.under && this.under.has(i)) part = Math.max(part, .85);
      if (s === 37) src = 1; else if (s === 33) src = .6; else if (s === 34) src = .22; else if (this.cls[i] === K.POOL || s === 38 || s === 48) src = .5;
      if (this.stairBreath && this.stairBreath.has(i)) src = Math.max(src, .85);   // the kept levels' only fog: what's below, coming up the stairs (computePool)
      want[i] = part;
      fd[i * 4 + 2] = cloud; fd[i * 4 + 3] = src * 255;
    }
    // the parting reaches into the squares around, so the air between the eye and the thing is clear too
    // and nothing changes colour under it (an item's colour is information)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = idx(x, y); let m = want[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < W && yy < H) m = Math.max(m, want[idx(xx, yy)] * .7);
      }
      pa[i] += (m - pa[i]) * Math.min(1, dt * 4); fd[i * 4] = pa[i] * 255;
    }
    if (!(t - (this.spillAt || 0) < .2)) { this.spillAt = t; this.computeSpill(); }
    const sT = this.spillT, sC = this.spillC || (this.spillC = new Float32Array(N)), ks = Math.min(1, dt * 2.5);
    if (sT) for (let i = 0; i < N; i++) { const v = sC[i] + (sT[i] - sC[i]) * ks; sC[i] = v; fd[i * 4 + 1] = v * 255; }
    this.fogTex.needsUpdate = true;
  }
  /* a lit room's light leaks out: through its doorways (open, broken or none) into the dark beyond, a pale
     wedge in the air that narrows and fades. Traced on the map from the room's light, so walls and shut doors
     stop it. It only shows in fog, and fog only lies over squares the hero has seen, so it never shows a place
     NetHack hasn't. */
  computeSpill() {
    const T = this.spillT || (this.spillT = new Float32Array(N)); T.fill(0);
    const zl = new Map(); for (const rl of this.roomLights) if (rl.zone) zl.set(rl.zone.id, rl.L.position);
    const pass = (x, y) => {
      if (!inb(x, y)) return false; const i = idx(x, y), k = this.cls[i];
      return k === K.DOOR ? this.doorState[i] !== 2 : k >= 2 && k !== 255 && k !== K.TREE && k !== K.BARS;
    };
    const R_ = 7;
    for (const z of this.zones) {
      if (Math.hypot(z.cx - this.ux, z.cz - this.uy) > 30) continue;
      const lp = zl.get(z.id), lx = lp ? lp.x : z.cx, lz = lp ? lp.z : z.cz;
      for (let y = Math.max(0, z.y0 - R_); y <= Math.min(H - 1, z.y1 + R_); y++) for (let x = Math.max(0, z.x0 - R_); x <= Math.min(W - 1, z.x1 + R_); x++) {
        const i = idx(x, y); if (z.cells.has(i) || this.lit[i] || !pass(x, y)) continue;
        // march from the light to this square; it has to leave the room through open squares
        const tx = x + .5, tz = y + .5, dx = tx - lx, dz = tz - lz, L = Math.hypot(dx, dz), n = Math.ceil(L * 3);
        let out = -1, ok = true;
        for (let q = 1; q < n; q++) {
          const px = lx + dx * q / n, pz = lz + dz * q / n, cx = Math.floor(px), cz = Math.floor(pz);
          if (!pass(cx, cz)) { ok = false; break; }
          if (out < 0 && !z.cells.has(idx(cx, cz))) out = q / n * L;
        }
        if (!ok) continue;
        const beyond = L - (out < 0 ? L : out);
        const v = Math.pow(Math.max(0, 1 - beyond / 5.5), 1.6) * Math.min(1, 6 / (L + 1.5));
        if (v > T[i]) T[i] = v;
      }
    }
  }
  /* the long worm: its head and '~' tail squares are separate on the map; patch 0014 says which squares are
     joined (only where the map shows the worm). Each unbroken chain of them is one body: tail tip to head. */
  syncWorms() {
    const M = this.M; if (!this.wormPtr) return;
    const n = M._sdnethack_worms(this.wormPtr, 64), runs = [];
    let cur = null;
    for (let k = 0; k < n; k++) {
      const v = (j) => M.getValue(this.wormPtr + (k * 4 + j) * 4, "i32");
      const x1 = v(0), y1 = v(1), x2 = v(2), y2 = v(3), last = cur && cur[cur.length - 1];
      if (last && last[0] === x1 && last[1] === y1) cur.push([x2, y2]);
      else { cur = [[x1, y1], [x2, y2]]; runs.push(cur); }
    }
    const key = runs.map((r) => r.join(";")).join("|");
    if (key === this.wormKey) return; this.wormKey = key;
    const t = now(), prev = (this.worms || []).filter((w) => !w.stub), next = (this.worms || []).filter((w) => w.stub);
    for (const pts of runs) {
      // the same body as before: it shares its head or most of its squares
      const hk = pts[pts.length - 1], old = prev.find((w) => !w.taken && (w.pts.some((p) => p[0] === hk[0] && p[1] === hk[1]) || w.pts.some((p) => p[0] === pts[0][0] && p[1] === pts[0][1])));
      const w = old || { mesh: null, fade: 0 };
      if (old) {
        old.taken = true;
        // the tail end drew in (NetHack drops its last square): the tip slides up rather than jumping
        const ot = old.pts[0];
        if ((ot[0] !== pts[0][0] || ot[1] !== pts[0][1]) && cheb(ot[0], ot[1], pts[0][0], pts[0][1]) === 1 && !pts.some((p) => p[0] === ot[0] && p[1] === ot[1])) w.tip = { x: ot[0] + .5, z: ot[1] + .5, t0: t };
      }
      w.pts = pts; w.gone = false; next.push(w);
    }
    for (const w of prev) if (!w.taken) { w.gone = true; next.push(w); }   // killed, cut, out of sight: it fades where it lay
    for (const w of next) w.taken = false;
    this.worms = next;
  }
  /* each frame: the body as one length, laid through its squares on a smooth curve from the head (where the head is
     right now, mid-step or mid-lunge) to a rounded tail tip. Earthworm rings, a paler saddle behind the head, belly
     flat on the ground. A slow swell runs up it from the tail, and it sways a little; it's seen square by square. */
  updateWorms(t, dt) {
    /* a long worm with no tail showing (none grown yet, or out of sight) still has a body: a short length that
       trails behind its head, follow-the-leader, wherever the head goes */
    for (const e of this.ents) {
      if (!e.parts?.worm) continue;
      const hx = e.x, hy = e.y, has = this.worms?.some((w) => !w.gone && !w.stub && w.pts.length && w.pts[w.pts.length - 1][0] === hx && w.pts[w.pts.length - 1][1] === hy);
      if (has || e.leaving) { if (e.stubW) { e.stubW.gone = true; e.stubW = null; } continue; }
      if (!e.stubW) {
        const L = .62 * e.parts.worm / .15;
        e.stubW = { stub: true, ent: e, mesh: null, fade: 0, pts: [], tail: new THREE.Vector3(e.group.position.x - Math.sin(e.face) * L, 0, e.group.position.z - Math.cos(e.face) * L), len: L };
        (this.worms ||= []).push(e.stubW);
      }
    }
    if (!this.worms?.length) return;
    if (!this.wormMat) {
      const c = document.createElement("canvas"); c.width = 32; c.height = 2; const g = c.getContext("2d");
      for (let x = 0; x < 32; x++) { const u = x / 32, v = Math.round(255 * (.6 + .4 * Math.pow(Math.sin(Math.PI * u), .3))); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 1, 2); }
      const bump = new THREE.CanvasTexture(c); bump.wrapS = THREE.RepeatWrapping;
      this.wormMat = (u) => this.dissolve(new THREE.MeshStandardMaterial({ color: this.C("#4a4236"), vertexColors: true, roughness: .36, bumpMap: bump, bumpScale: .06 }), "body", u);
    }
    const RAD = 10, up = new THREE.Vector3(0, 1, 0);
    for (const w of this.worms) {
      w.fade = Math.max(0, Math.min(1, w.fade + (w.gone ? -dt / .5 : dt / .25)));
      if (!w.mesh) {
        const MAXR = 64 * 12 + 2, geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MAXR * (RAD + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(MAXR * (RAD + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(MAXR * (RAD + 1) * 2), 2).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(MAXR * (RAD + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage));
        const ix = []; for (let j = 0; j < MAXR - 1; j++) for (let q = 0; q < RAD; q++) { const a = j * (RAD + 1) + q, b = a + RAD + 1; ix.push(a, b, a + 1, b, b + 1, a + 1); }
        geo.setIndex(ix);
        w.uSelf = { value: 0 }; w.mesh = new THREE.Mesh(geo, this.wormMat(w.uSelf)); w.mesh.frustumCulled = false;
        w.mesh.castShadow = true; w.mesh.receiveShadow = true; this.entRoot.add(w.mesh);
      }
      w.uSelf.value = w.fade * (w.ent ? w.ent.vis : 1);
      if (w.gone && w.fade <= 0) { this.entRoot.remove(w.mesh); w.mesh.geometry.dispose(); w.mesh.material.dispose(); w.dead = true; continue; }
      if (w.gone) continue;   // fading: it keeps the shape it had
      // the points, head first: the head as it is drawn now, then the squares of its tail, then the tip drawing in
      let pts, hd;
      if (w.stub) {
        hd = w.ent; const H_ = hd.group.position, d = new THREE.Vector3(w.tail.x - H_.x, 0, w.tail.z - H_.z), dl = d.length() || 1;
        w.tail.set(H_.x + d.x / dl * w.len, 0, H_.z + d.z / dl * w.len);   // pulled along behind
        const mid = new THREE.Vector3(H_.x + d.x / dl * w.len * .5, 0, H_.z + d.z / dl * w.len * .5);
        pts = [new THREE.Vector3(H_.x, 0, H_.z), mid, w.tail.clone()];
      } else {
        pts = w.pts.slice().reverse().map((p) => new THREE.Vector3(p[0] + .5, 0, p[1] + .5));
        hd = this.ents.find((e) => !e.leaving && e.x === w.pts[w.pts.length - 1][0] && e.y === w.pts[w.pts.length - 1][1] && e.parts?.worm);
      }
      const R = hd ? hd.parts.worm : .15;
      if (hd) {
        pts[0].set(hd.group.position.x, 0, hd.group.position.z);
        // the head turns as far as its neck lets it: never back into its own body
        const nd = Math.atan2(pts[0].x - pts[1].x, pts[0].z - pts[1].z);
        let da = hd.face - nd; da = Math.atan2(Math.sin(da), Math.cos(da));
        if (Math.abs(da) > .9) { hd.face = nd + Math.sign(da) * .9; hd.faceT = hd.face; hd.group.rotation.y = hd.face; }
        const fx = Math.sin(hd.face), fz = Math.cos(hd.face);
        pts.unshift(new THREE.Vector3(pts[0].x + fx * R * 1.05, 0, pts[0].z + fz * R * 1.05));   // on to its blunt front end
      }
      if (w.tip) { const k = Math.min(1, (t - w.tip.t0) / .35), e_ = k * k * (3 - 2 * k), L = pts[pts.length - 1]; if (k < 1) pts.push(new THREE.Vector3(w.tip.x + (L.x - w.tip.x) * e_, 0, w.tip.z + (L.z - w.tip.z) * e_)); else w.tip = null; }
      const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal"), Ltot = curve.getLength();
      const n = Math.min(64 * 12, Math.max(10, Math.ceil(Ltot * 16)));
      const geo = w.mesh.geometry, P = geo.attributes.position.array, NN = geo.attributes.normal.array, UV = geo.attributes.uv.array, CO = geo.attributes.color.array;
      const wave = ((t * .5 + w.pts.length * .37) % 1.7) / 1.4 * (Ltot + .6) - .3;   // the swell, measured from the tail
      const c = new THREE.Vector3(), tg = new THREE.Vector3(), sd = new THREE.Vector3();
      for (let j = 0; j <= n; j++) {
        const u = j / n, a = u * Ltot, fromTail = Ltot - a;
        curve.getPointAt(u, c); curve.getTangentAt(u, tg); tg.y = 0; tg.normalize(); sd.crossVectors(tg, up).normalize();
        const capL = hd ? R * .85 : .3, capK = a < capL ? Math.sqrt(Math.max(0, 1 - Math.pow((capL - a) / capL, 2))) : 1;   // a blunt rounded front
        const tipK = (fromTail < .3 ? Math.sqrt(Math.max(0, 1 - Math.pow((.3 - fromTail) / .3, 2))) : 1) * Math.max(.3, capK);
        const sad = a > R * 2.6 && a < R * 4.6 ? Math.sin(Math.PI * (a - R * 2.6) / (R * 2)) : 0;   // the saddle: a band, thicker and paler
        const swell = .11 * Math.exp(-Math.pow((fromTail - wave) / .22, 2));
        const r = R * (1 - .28 * Math.min(1, a / Math.max(.5, Ltot))) * (1 + .07 * sad + swell) * Math.max(.04, tipK);
        const sway = .022 * Math.sin(a * 3.1 - t * 1.4) * Math.min(1, a / .4) * Math.min(1, fromTail / .3);
        const lift = hd ? (.035 + .035 * Math.sin(t * 1.1 + w.pts.length)) * Math.max(0, 1 - a / (R * 3.2)) : 0;   // the front end lifts a little, feeling the air
        c.x += sd.x * sway; c.z += sd.z * sway;
        for (let q = 0; q <= RAD; q++) {
          const th = q / RAD * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th), o = (j * (RAD + 1) + q) * 3;
          const yy = sn >= 0 ? sn * r * .82 : sn * r * .35;   // the belly flat on the ground
          P[o] = c.x + sd.x * cs * r; P[o + 1] = r * .4 + yy + .004 + lift; P[o + 2] = c.z + sd.z * cs * r;
          const nx = sd.x * cs, ny = sn * (sn >= 0 ? 1.2 : 2.6), nz = sd.z * cs, nl = Math.hypot(nx, ny, nz) || 1;
          NN[o] = nx / nl; NN[o + 1] = ny / nl; NN[o + 2] = nz / nl;
          const ou = (j * (RAD + 1) + q) * 2; UV[ou] = a / .085; UV[ou + 1] = q / RAD;
          const belly = sn < -.3 ? 1.12 : 1, pale = 1 + .3 * sad;
          CO[o] = pale * belly * 1.04; CO[o + 1] = pale * belly; CO[o + 2] = pale * belly * .97;
        }
      }
      geo.setDrawRange(0, n * RAD * 6);
      geo.attributes.position.needsUpdate = geo.attributes.normal.needsUpdate = geo.attributes.uv.needsUpdate = geo.attributes.color.needsUpdate = true;
    }
    this.worms = this.worms.filter((w) => !w.dead);
  }
  /* what's underfoot, said some other way than "You see here" (a pile's list comes in a window) */
  // the window comes up before the view has seen the hero arrive, so the note waits for the new square
  noteHere(text) { this.herePending = { text, i0: idx(this.ux, this.uy), t: now() }; this.hereKey = null; }
  readUnder() {
    const out = new Map(), M = this.M;
    if (!M || !this.underPtr) return out;
    const n = M._sdnethack_under(this.underPtr, 128);
    for (let k = 0; k < n; k++) {
      const v = (j) => M.getValue(this.underPtr + (k * 7 + j) * 4, "i32");
      const x = v(0), y = v(1), glyph = v(2), flags = v(5), tc = v(6);
      const sp = flags & MG.STATUE ? this.speciesOf(glyph) : -1;
      out.set(idx(x, y), { glyph, sym: v(3), color: v(4), flags, ch: sp >= 0 && MONS[sp] ? MONS[sp][1] : tc > 32 ? String.fromCharCode(tc) : "?", under: true });
    }
    return out;
  }

  /* what an object glyph looks like, as farlook would put it ("runed dagger"); "" when its appearance isn't known */
  looksOf(glyph) {
    const M = this.M, f = M && M._sdnethack_glyph_obj;
    return f && glyph >= 0 ? M.UTF8ToString(f(glyph)) : "";
  }

  mkItemMesh(c, x, y) {
    const C = this.C, rnd = cellRng(x, y, 7);
    const g = new THREE.Group(), glow = [];
    let uSelf = { value: this.visCur[idx(x, y)] };
    const m = (color, o) => { const mm = this.propMat(color, o, uSelf); if (o && o.emissiveIntensity) glow.push([mm, o.emissiveIntensity]); return mm; };
    const hex = nhc(c.color), col = C(hex);
    const cls = c.flags & MG.STATUE ? -1 : c.sym === SYM_BOULDER ? 14 : c.sym - SYM_O;
    let kind = ({ 2: "weapon", 3: "armor", 4: "ring", 5: "amulet", 6: "tool", 7: "food", 8: "potion", 9: "scroll", 10: "book", 11: "wand", 12: "gold", 13: "gem", 14: "boulder", 15: "ball", 16: "chain" })[cls] || "thing";
    if (cls === -1) kind = "statue";
    if (kind === "food" && (c.flags & MG.CORPSE)) kind = "corpse";
    const add = (geo, mat, px, py, pz) => this.addMesh(g, geo, mat, px, py, pz);
    let big = false, rock = null, lie = null, size = null;
    const looks = kind === "weapon" || kind === "tool" ? c.looks || this.looksOf(c.glyph) : "";
    if (looks) {
      const k = { add, rnd, m: (color, o) => m(color, Object.assign({ emissive: col, emissiveIntensity: .03 }, o)) };   // (a breath of its glyph's colour: what you'd find it by)
      if ((kind === "weapon" ? buildWeapon : buildTool)(k, looks)) size = settleThing(g);
    } else if (kind === "corpse") {
      const sp = this.speciesOf(c.glyph);
      if (sp >= 0) {
        const pl = corpsePlan(planOf(sp, MONS[sp]?.[1] || "@")), fig = this.mkFigure(pl.type, hex, pl.o);
        const us = Object.assign(fig.uSelf, { value: uSelf.value });
        lie = layCorpse(fig, pl, { C, rnd, dull: (mm) => this.dissolve(mm, "uni", us), paint: () => this.propMat("#ffffff", { vertexColors: true, flatShading: true, roughness: .88 }, us) });
        if (lie) { uSelf = us; g.add(fig.group); size = lie; }
      }
    }
    if (!size) switch (kind) {
      case "potion": {
        if (this.look?.glass === false) { const gl = this.dissolve(potionMaterial(C, hex), "uni", uSelf); glow.push([gl, .14]); add(new THREE.SphereGeometry(.085, 10, 8), gl, 0, .085, 0); add(new THREE.CylinderGeometry(.026, .03, .07, 8), gl, 0, .19, 0); add(new THREE.CylinderGeometry(.02, .02, .03, 6), m("#6b5135"), 0, .24, 0); break; }
        /* a bottle you can see into (finish.js): the liquid two thirds up, bending and colouring the floor behind
           it, under thin clear glass with an oily film. Neither casts a shadow: what it throws is light (shine) */
        const liq = this.dissolve(liquidMaterial(C, hex), "uni", uSelf), gls = this.dissolve(glassMaterial(), "uni", uSelf), th0 = .62, r = .074;
        glow.push([liq, .14]);
        const lb = add(new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, th0, Math.PI - th0), liq, 0, .085, 0);
        const lc = add(new THREE.CircleGeometry(r * Math.sin(th0), 12).rotateX(-Math.PI / 2), liq, 0, .085 + r * Math.cos(th0), 0);
        const gb = add(new THREE.SphereGeometry(.085, 14, 10), gls, 0, .085, 0), gn = add(new THREE.CylinderGeometry(.026, .03, .07, 10, 1, true), gls, 0, .19, 0);
        for (const o of [lb, lc, gb, gn]) o.castShadow = false;
        gb.renderOrder = gn.renderOrder = 3;
        add(new THREE.CylinderGeometry(.02, .02, .03, 6), m("#6b5135"), 0, .24, 0);
        break;
      }
      case "scroll": add(new THREE.CylinderGeometry(.042, .042, .27, 8), m("#d2c6a4", { roughness: .62, emissive: col, emissiveIntensity: .03 }), 0, .042, 0).rotation.z = Math.PI / 2; break;
      case "book": add(new THREE.BoxGeometry(.24, .07, .3), m(hex, { roughness: .7, emissive: col, emissiveIntensity: .04 }), 0, .035, 0); break;
      case "weapon": { const st = m("#dfe5e8", { metalness: .4, roughness: .22, emissive: col, emissiveIntensity: .05 }); add(new THREE.BoxGeometry(.045, .014, .27), st, 0, .012, .06); const hw = m("#3b2a1c"); add(new THREE.BoxGeometry(.12, .02, .025), hw, 0, .015, -.08); add(new THREE.BoxGeometry(.03, .025, .09), hw, 0, .015, -.13); g.rotation.y = .8; break; }
      case "armor": { const a = m(hex, { metalness: .45, roughness: .45, emissive: col, emissiveIntensity: .03 }); add(new THREE.CylinderGeometry(.14, .14, .03, 10), a, 0, .03, 0); add(new THREE.SphereGeometry(.04, 6, 4), a, 0, .06, 0); break; }
      case "ring": { const r = add(new THREE.TorusGeometry(.05, .014, 6, 14), m(hex, { metalness: .7, roughness: .25, emissive: col, emissiveIntensity: .08 }), 0, .016, 0); r.rotation.x = Math.PI / 2; break; }
      case "amulet": { const r = add(new THREE.TorusGeometry(.06, .008, 5, 14), m("#b9a46a", { metalness: .7, roughness: .3 }), 0, .01, 0); r.rotation.x = Math.PI / 2; add(new THREE.SphereGeometry(.035, 8, 6), m(hex, { metalness: .3, roughness: .2, emissive: col, emissiveIntensity: .12 }), 0, .03, .06); break; }
      case "tool": add(new THREE.BoxGeometry(.22, .14, .16), m("#5a4126", { roughness: .8, emissive: col, emissiveIntensity: .03 }), 0, .07, 0); break;
      case "food": add(new THREE.BoxGeometry(.16, .08, .12), m(hex, { roughness: .9 }), 0, .04, 0); break;
      case "wand": { const wd = m("#6a4a2c", { roughness: .3, emissive: col, emissiveIntensity: .08 }); const w = add(new THREE.CylinderGeometry(.012, .016, .32, 6), wd, 0, .016, 0); w.rotation.z = Math.PI / 2; add(new THREE.SphereGeometry(.022, 6, 4), m("#c9b484", { metalness: .45, roughness: .22, emissive: col, emissiveIntensity: .1 }), .16, .018, 0); break; }
      case "gold": { const au = m("#ecc04c", { metalness: .55, roughness: .26, emissive: col, emissiveIntensity: .06 }); for (let k = 0; k < 7; k++) add(new THREE.CylinderGeometry(.045, .045, .014, 10), au, (rnd() - .5) * .24, .008 + (k < 3 ? k * .015 : 0), (rnd() - .5) * .24); break; }
      case "gem": add(new THREE.OctahedronGeometry(.05, 0), m(hex, { metalness: .1, roughness: .1, emissive: col, emissiveIntensity: .15 }), 0, .05, 0); break;
      case "boulder": { // fills the square and stands taller than the hero: it's what blocks the way
        big = true; const st = m("#6d675e", { flatShading: true, roughness: 1 });
        const geo = new THREE.IcosahedronGeometry(.5, 1), pa = geo.attributes.position, seed = rnd() * 100;
        for (let v = 0; v < pa.count; v++) {   // dent each corner by a hash of where it is, so shared corners move together
          const px = pa.getX(v), py = pa.getY(v), pz = pa.getZ(v);
          const f = .84 + .26 * h3(Math.round(px * 40) + seed, Math.round(py * 40), Math.round(pz * 40));
          pa.setXYZ(v, px * f, py * f * (py < 0 ? .8 : 1), pz * f);
        }
        geo.computeVertexNormals();
        const b = rock = add(geo, st, 0, .45, 0); b.scale.set(1.02, 1, 1.06); b.rotation.set(rnd() * 6, rnd() * 6, 0);   // (no loose pebbles by it: they'd roll along with it, and read as rocks)
        g.rotation.y = rnd() * 6; break;
      }
      case "ball": add(new THREE.SphereGeometry(.13, 10, 8), m("#3a3b3d", { metalness: .7, roughness: .4 }), 0, .13, 0); break;
      case "chain": for (let k = 0; k < 4; k++) { const r = add(new THREE.TorusGeometry(.04, .01, 4, 8), m("#4a4b4e", { metalness: .7 }), -.12 + k * .08, .01, 0); r.rotation.x = Math.PI / 2; r.rotation.y = k % 2 ? 1.2 : 0; } break;
      case "corpse": { const fl = m("#3a2c22", { roughness: 1, flatShading: true, emissive: col, emissiveIntensity: .02 }); add(new THREE.SphereGeometry(.13, 7, 5), fl, 0, .07, 0).scale.set(.9, .5, 1.8); add(new THREE.SphereGeometry(.08, 6, 4), fl, .02, .07, .24).scale.set(1, .6, 1.1); add(new THREE.CylinderGeometry(.018, .015, .2, 4), fl, .1, .05, .05).rotation.z = 1.3; add(new THREE.CylinderGeometry(.018, .015, .2, 4), fl, .1, .05, -.1).rotation.z = 1.4; g.rotation.y = 2.2; break; }
      case "statue": {
        big = true;
        const pl = planOf(this.speciesOf(c.glyph), c.ch), fig = this.mkFigure(pl.type, "#6d675e", pl.o);
        fig.uSelf = uSelf; // statues share the item's visibility
        const stone = this.propMat("#6d675e", { flatShading: true, roughness: 1 }, uSelf);
        fig.inner.traverse((o) => { if (o.isMesh) { o.material = stone; o.castShadow = true; } });
        fig.inner.scale.multiplyScalar(pl.scale);
        g.add(fig.group); break;
      }
      default: add(new THREE.BoxGeometry(.12, .1, .12), m(hex, { emissive: col, emissiveIntensity: .05 }), 0, .05, 0);
    }
    let glint = null;
    if (kind !== "corpse" && !big) {
      /* the glint is how things on the floor are found: every one catches the light, again and again while the
         light is on it, in its glyph's colour (all kinds: a scroll or a ration is as much worth finding as a ring) */
      const tint = C(hex);
      glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glintTex(), color: tint.clone().lerp(new THREE.Color(1, 1, 1), .35).multiplyScalar(3.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      glint.scale.setScalar(.42); glint.position.y = size ? Math.max(.15, size.h * .8) : .17; glint.renderOrder = 6; g.add(glint);
    }
    /* a model of its own (objects.js) is made to size; the plainer ones are drawn a little larger than life. What
       stands up or has a front faces the hero's side of the room, near enough; what lies flat lies any way. */
    const own = !!size, loose = big ? 0 : own ? Math.max(0, Math.min(.2, .95 - Math.max(size.w, size.d))) : .2, scale = big || own || kind === "corpse" ? 1 : 1.3;
    g.position.set(x + .5 + (rnd() - .5) * loose, 0, y + .5 + (rnd() - .5) * loose);
    if (!big) { g.rotation.y += lie ? lie.yaw : own && (size.h > .2 || kind === "tool") ? (rnd() - .5) * 1.1 : rnd() * 6; g.scale.setScalar(scale); }
    /* something that takes up its square (a chest) is shoved back from under whoever stands there; a body just lies there, and you walk over it */
    const room = own && !lie && size.h > .12 && Math.max(size.w, size.d) > .3 ? Math.min(.3, .12 + Math.min(size.w, size.d) * .4) : 0;
    // a body lies heavy: a soft dark patch under it, which also quiets its glyph so a small one can be made out
    let blob = null;
    if (lie) {
      blob = new THREE.Mesh(this.blobGeo || (this.blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
        new THREE.MeshBasicMaterial({ color: 0x000000, map: this.blobTex(), transparent: true, depthWrite: false, opacity: 0 }));
      blob.scale.set(lie.w * 1.35 + .12, 1, lie.d * 1.35 + .12); blob.position.y = .014; blob.renderOrder = -1; g.add(blob);
    }
    this.entRoot.add(g);
    /* a potion lets light through: a soft spot of its own colour on the floor, thrown away from the lamp (under a lit
       room's light, beneath it). Its colour is the one NetHack already shows; a dark potion lets almost none through. */
    let shine = null;
    if (kind === "potion") {
      shine = new THREE.Mesh(this.shineGeo || (this.shineGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
        new THREE.MeshBasicMaterial({ map: this.look?.glass === false ? this.blobTex() : this.causticTex(), color: C(hex).lerp(new THREE.Color(1, 1, 1), .18).multiplyScalar(1.9), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      if (this.look?.glass !== false) {   // light through moving liquid: the lens's spot wavers with the same crawling lines as a pool's bed
        const sm = shine.material, ph = rnd() * 6;
        sm.onBeforeCompile = (sh) => {
          sh.uniforms.uWaterT = waterT; sh.uniforms.uPh = { value: ph };
          sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
            uniform float uWaterT, uPh;${CAUSTIC_GLSL}`).replace("#include <map_fragment>", `#include <map_fragment>
            diffuseColor.rgb *= 0.5 + 1.9 * causL(vMapUv * 5.0 + uPh, uWaterT * 0.45 + uPh);`);
        };
        sm.customProgramCacheKey = () => "potshine";
      }
      shine.position.set(g.position.x, .014, g.position.z); shine.renderOrder = 2; shine.visible = false; this.entRoot.add(shine);
    }
    return { group: g, uSelf, glow, glint, kind, phase: rnd() * 6, x, y, shine, rock, lie, size, scale, room, baseZ: g.position.z, blob };
  }
  glintTex() {
    if (this._glint) return this._glint;
    const S = 64, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"), m = S / 2;
    const gr = g.createRadialGradient(m, m, 0, m, m, m * .32); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, S, S);
    const ray = (a, len, w) => { g.save(); g.translate(m, m); g.rotate(a); const lg = g.createLinearGradient(-len, 0, len, 0); lg.addColorStop(0, "rgba(255,255,255,0)"); lg.addColorStop(.5, "rgba(255,255,255,1)"); lg.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = lg; g.fillRect(-len, -w / 2, len * 2, w); g.restore(); };
    ray(0, m, 3); ray(Math.PI / 2, m, 3); ray(Math.PI / 4, m * .45, 2); ray(-Math.PI / 4, m * .45, 2);
    return (this._glint = new THREE.CanvasTexture(c));
  }

  // ------------------------------------------------------ engine reads
  poll(t) {
    if (this.surf) { this.surfPoll(t); return; }   // the way in: the surface's map, not NetHack's
    const M = this.M, p = this.port;
    if (!M || !this.snapPtr || !p) return;
    const r = M._sdnethack_view(this.snapPtr) >>> 0;
    if (!r) {
      /* the game is over: end.c really_done() clears what the snapshot needs. The level stays as it was, and
         the hero with it: a quitter stands there; the dead fall, the earth takes them, a headstone rises */
      /* (the snapshot stops as soon as the game is lost, before the killing blow has been played: its events are
         still waiting, and the death scene plays them; the earth takes the hero once it's over) */
      if (this.active && (p.died || p.quitting)) {
        if (this.drainEvents()) { this.syncEntities(); this.handOver(); }
        if (p.died && !this.grave && !this.fin && (this.fallT !== undefined || !this.view)) this.dig(t);
        return;
      }
      this.active = false; return;
    }
    if (this.grave) { this.scene.remove(this.grave.g); this.grave = null; }   // a new game in the same page
    if (!this.active) document.body.classList.add("playing");   // film framing: the questions before the game leave the centre
    this.active = true;
    const ux = r & 255, uy = (r >>> 8) & 255, ledger = r >>> 16;
    if (ledger !== this.ledger) {
      /* a new level. Which way is by depth (a branch like Sokoban goes up to a higher ledger). Left
         by the stairs or a ladder the hero stood on, the old level stays a moment while they take
         them; keys wait till the new one is there. */
      if (this.trans?.mode !== "out") {
        // the new level's depth, without taking it on yet (the old level's air stays while the hero leaves it)
        const prevWhere = this.where, prevDepth = prevWhere ? prevWhere.depth : null, prevLedger = this.ledger;
        this.readWhere(); const nw = this.where; this.where = prevWhere;
        const down = prevLedger < 0 || (prevDepth != null && nw ? nw.depth > prevDepth : ledger > prevLedger);
        const sp = prevLedger >= 0 ? this.props.get(idx(this.ux, this.uy)) : null;
        const how = sp && STAIR[sp.key] && sp.key.endsWith(down ? ":down" : ":up") ? sp.key : null;
        this.goingDown = down; this.viaStairs = prevLedger < 0 || !!how;
        if (how && this.look.cineC && !reduceMotion) {
          this.trans = { mode: "out", key: how, t0: t, dur: stairDur(how) + .12 };
          this.sfx?.stairs({ down, ladder: how.startsWith("ladder"), n: STAIR[how].n, v: STAIR[how].v, dur: stairDur(how) + .12 });
          p.hold(true);
          return;
        }
      } else if (t - this.trans.t0 < this.trans.dur) return;
      this.newLevel(ledger, ux, uy);
      p.hold(false);
    }
    const blows = this.drainEvents();
    let terrain = false, visCh = false, litCh = false;
    for (let i = 0; i < N; i++) {
      const w = M.getValue(this.snapPtr + i * 4, "i32");
      const ty = w & 255, v = (w >>> 8) & 7, l = (w >>> 16) & 255, wy = w >>> 24;
      this.stoneSeen[i] = (w >>> 8) & 8 ? 1 : 0;   // remembered stone the hero has had in sight (patch 0032)
      const k = TYP_K[ty] ?? K.STONE;
      // rock or wall that was in sight and still is, opened up (dug through, blown out): a burst of dust
      if ((this.cls[i] === K.WALL || this.cls[i] === K.STONE) && k !== K.WALL && k !== K.STONE && (this.vis[i] & VIS.IN_SIGHT) && (v & VIS.IN_SIGHT)) this.puff(i % W, (i / W) | 0, .9, 1);
      if (ty !== this.typ[i] || k !== this.cls[i]) {
        if ((this.cls[i] === K.POOL || this.cls[i] === K.LAVA) && k !== this.cls[i]) (this.trapGone ||= new Map()).set(i, t);   // filled in (a boulder, perhaps)
        this.poolDirty = true; this.typ[i] = ty; this.cls[i] = k; this.markDirtyAround(i % W, (i / W) | 0); terrain = true; }
      if (wy !== this.way[i]) { this.way[i] = wy; this.propsDirty = true; }
      if (v !== this.vis[i]) { this.vis[i] = v; visCh = true; }
      if (k === K.STONE && (v & VIS.IN_SIGHT || this.seenStone[i])) {
        /* in sight with no terrain on record is rock, unless NetHack is showing something there that hides it: a cloud
           (only ever over ground, and newsym() doesn't look under it), a warning, an unseen monster's I */
        const c = p.map[(i / W) | 0]?.[i % W], s = c ? c.sym : -1;
        const cloud = s === 47 || s === 86, hid = cloud || (s >= SYM_W && s < SYM_X) || (c && c.flags & MG.INVIS);
        const st = cloud ? 0 : this.seenStone[i] || (hid ? 0 : 1);
        if (st !== this.seenStone[i]) { this.seenStone[i] = st; this.markDirtyAround(i % W, (i / W) | 0); }
      }
      if (l !== this.lit[i]) { this.lit[i] = l; litCh = true; }
    }
    /* stone NetHack says was in sight once, while it's out of sight now: rock again, as it was before the hero left
       the level or restored a save (this view's own record starts empty on every arrival). Only beside ground the
       hero knows: magic mapping marks every square of the level as seen, and a level isn't a solid block */
    if (terrain) this.updateWear();
    /* plants go by light found, not light in sight: NetHack's lit flag flickers at a room's edges as squares come
       into sight and go out (lit while seen, waslit after), and following that repainted floors every step */
    let litNew = false; const le = this.litEver || (this.litEver = new Uint8Array(N));
    if (litCh || !this.habitat) for (let i = 0; i < N; i++) if (this.lit[i] && !le[i]) { le[i] = 1; litNew = true; }
    if (terrain || litNew || !this.habitat) this.updateHabitat();
    if (terrain || this.stoneFresh) {
      this.stoneFresh = false;
      for (let i = 0; i < N; i++) {
        if (!this.stoneSeen[i] || this.seenStone[i] || this.cls[i] !== K.STONE || this.vis[i] & VIS.IN_SIGHT) continue;
        const x = i % W, y = (i / W) | 0, ms = this.port?.map?.[y]?.[x]?.sym; let near = false;
        if (ms === 47 || ms === 86) continue;   // seen only as a cloud: what's under it was never seen
        for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && inb(x + dx, y + dy) && this.floorish(x + dx, y + dy)) { near = true; break; }
        if (near) { this.seenStone[i] = 1; this.markDirtyAround(x, y); }
      }
    }
    if (visCh) for (let i = 0; i < N; i++) this.visNow[i] = this.vis[i] & VIS.IN_SIGHT ? 1 : 0;
    this.visNow[idx(ux, uy)] = 1;
    // the hero
    if (ux !== this.ux || uy !== this.uy) {
      const P = this.P;
      if (P.yank && now() > P.yank.at + 1) P.yank = null;
      if (P.yank && cheb(ux, uy, P.x, P.y) <= 1) { const g = P.yank; P.yank = null; this.dragEnt(P, ux, uy, g.at, g.dur); }   // yanked along a grappling hook's rope
      else if (cheb(ux, uy, P.x, P.y) <= 1 && !P.tele) this.moveEnt(P, ux, uy); else { this.snapEnt(P, ux, uy); this.camSnap = true; }
      this.uStep = { fx: this.ux, fy: this.uy, t };   // where the hero stepped from (a boulder push is told by it)
      this.ux = ux; this.uy = uy; this.lastMoveT = t;
      this.assignRoomLights();
    }
    // a light the hero carries shows as temporarily lit squares around them
    if (visCh) {
      let rad = 0;
      if (this.vis[idx(ux, uy)] & VIS.TEMP_LIT) {
        for (let y = Math.max(0, uy - 6); y <= Math.min(H - 1, uy + 6); y++) for (let x = Math.max(0, ux - 6); x <= Math.min(W - 1, ux + 6); x++) {
          const v = this.vis[idx(x, y)]; if ((v & VIS.TEMP_LIT) && (v & VIS.IN_SIGHT)) rad = Math.max(rad, cheb(x, y, ux, uy));
        }
      }
      this.lightRadius = Math.max(1, rad);
      this.findCandles();
    }
    // what lies under monsters and the hero changes without the map changing (you drop something)
    const prevUnder = this.under, under = this.under = this.readUnder();
    let usig = ""; for (const [i, c] of under) usig += i + ":" + c.glyph + ",";
    if (usig !== this.underSig) {
      this.underSig = usig; this.entsDirty = true;
      for (const m of [prevUnder, under]) if (m) for (const [i] of m) this.rowsDirty.add((i / W) | 0);
    }
    this.updateHere();
    this.readSwallow(t);
    for (const y of this.rowsDirty) { this.updateRow(y); this.floraRow(y); }
    this.rowsDirty.clear();
    if (terrain) { this.propsDirty = true; for (let i = 0; i < N; i++) if (this.cls[i] !== K.STONE) this.memTgt[i] = 1; }
    if (terrain || this.propsDirty) { this.syncProps(); this.propsDirty = false; }
    if (terrain || litCh) this.computeZones();
    if (this.entsDirty || visCh || blows) { this.syncEntities(); this.syncItems(); this.syncMinds(); this.syncWarns(); this.handOver(); this.entsDirty = false; }
    this.you = M._sdnethack_you ? M._sdnethack_you() : 0;
    this.syncWorms();
    // status: health drives the picture
    const st = p.status, hp = parseInt(st[18]?.text, 10), hpm = parseInt(st[19]?.text, 10);
    // who the hero is, from the rank title ("the Stripling"): it dresses them (roles.js)
    const rl = roleOf(st[0]?.text), nm = /^(.+?) the /.exec(st[0]?.text || "")?.[1]?.trim();
    if (nm && nm !== this.who?.name) { this.who = Object.assign({}, this.recallWho(nm), this.who, { name: nm }); if (this.who.race) this.keepWho(); this.redress(); }
    if (rl && rl !== this.role) { this.role = rl; this.redress(); }
    // and their alignment, in the colour of their eyes
    // how the hero is (hunger, burden, conditions, HP), worn on the body (states.js)
    this.heroCond = readCond(st, (k) => this.port.hasCondition ? this.port.hasCondition(k) : false);
    { const bk = (this.heroCond.blind ? 1 : 0) | (this.heroCond.hallu ? 2 : 0) | (this.you & 4); if (bk !== this.sightWas) { this.sightWas = bk; this.entsDirty = true; } }   // blinded, or seeing again: who's there is redrawn
    if (this.wherePtr && M._sdnethack_where(this.wherePtr)) {   // the turn (patch 0041): the stains dry by it (blood.js)
      const mv = M.getValue(this.wherePtr + 12, "i32");
      if (nm) { if (this.stains.setGame(nm, mv)) this.engrKnown?.clear(); this.wallStains.setGame(nm, mv); }
      this.stains.tick(mv); this.wallStains.tick(mv);
      this.stainU.value.y = this.heroCond.hallu ? 1 : 0; this.stainU.value.z = (mv * .618) % 1;   // (a new nonsense every turn)
      /* air and tap (sound.js): the hero's actions that took time (patch 0042). Steps tapped as they're drawn
         (moveEnt); anything else is one tap per command the player gave (a multi-turn search or a meal is one) */
      const acts = M.getValue(this.wherePtr + 16, "i32");
      if (acts !== this.actsSeen) {
        const ks = this.port?.keySeq || 0;
        if (this.actsSeen != null && acts > this.actsSeen && !this.heroStepped && !this.heroSwung && ks !== this.tapKey && this.P && !this.trans) {
          const c = this.heroCond; this.sfx?.tap({ act: true, surf: this.surfAt(this.P.x, this.P.y), cap: c?.cap, lev: !!(c && (c.lev || c.fly)) });
        }
        if (this.actsSeen != null && acts > this.actsSeen) this.actsBump = { t, n: acts - this.actsSeen, ks };   // (a meal is told by it: actsTick)
        this.tapKey = ks; this.actsSeen = acts; this.heroStepped = false; this.heroSwung = false;
      }
    }
    /* a counted rest or search (0044): the hero sits down to it, and stays sat until they do something else that
       takes time (acts.js) */
    { const doing = M._sdnethack_doing ? M._sdnethack_doing() : 0, P = this.P, A = P?.act, ks = this.port?.keySeq || 0;
      if (doing && P && !P.anim && !this.trans && !this.swal) {
        if (!A || A.kind !== "rest" || A.end !== undefined) startAct(this, P, "rest", t, { search: doing === 2, ks });
        else { A.search = doing === 2; A.ks = ks; }
      } else if (A && A.kind === "rest" && A.end === undefined && this.actsBump?.t === t && this.actsBump.ks !== A.ks) A.end = t;
    }
    const al = /\b(Lawful|Neutral|Chaotic)\b/.exec(st[7]?.text || "")?.[1];
    if (al) { this.align = al; if (this.P) setAlignment(this.P.parts, al); }
    if (Number.isFinite(hp) && Number.isFinite(hpm) && hpm > 0) {
      if (hp < this.hp && this.hpmax > 0 && this.swal) this.swal.squeeze = { t, k: Math.min(1, .45 + 2 * (this.hp - hp) / hpm) };   // its blow: NetHack reports no other
      if (hp < this.hp && this.hpmax > 0 && !this.heroStruck) this.P.hurtT = t;   // a blow already shook the hero
      /* the picture jolts when you're hurt, by how much of your health that took (the status line's own numbers):
         a newt's nibble is nothing, a third of your HP is a real knock, pushed from where the blow came from */
      if (hp < this.hp && this.hpmax > 0 && !reduceMotion) {
        const T = Math.min(1, Math.max(0, ((this.hp - hp) / hpm - .04) / .26));
        if (T > 0) {
          const q = this.heroHitQ && this.heroHitQ.at > t - .6 ? this.heroHitQ : null;
          let dx = q ? this.P.x + .5 - q.ax : Math.random() - .5, dz = q ? this.P.y + .5 - q.az : Math.random() - .5; const L = Math.hypot(dx, dz) || 1;
          const prev = this.shake && t - this.shake.at < .3 ? this.shake.T * .5 : 0;
          this.shake = { at: q ? Math.max(t, q.at) : t, T: Math.min(1, prev + T), dx: dx / L, dz: dz / L };
        }
      }
      /* healed (a spell, a potion, a prayer: more than the turn's slow mending, and not a new level's growth):
         motes rise round you, and a soft light */
      if (hp > this.hp && hpm === this.hpmax && hp - this.hp >= Math.max(2, hpm * .07) && this.P) {
        const n = 12 + Math.min(16, hp - this.hp), fx = () => { this.sparkle(this.P.dx, .4, this.P.dz, n, "rise", .32); this.flash(this.P.dx, .45, this.P.dz, "#eef0e6", 1.1, .7, .45); };
        if (this.tendAt > t) this.later(this.tendAt, fx); else fx();   // a nurse's: when her hand lands, not before
      }
      this.heroStruck = false;
      this.hp = hp; this.hpmax = hpm;
    }
    if (this.trip && this.port.cmdWaits !== this.trip.cmd) this.endTrip(t);   // last: the monsters and health are up to date
  }

  newLevel(ledger, ux, uy) {
    if (this.P?.act) endAct(this.P);   // (acts.js: a meal or a rest doesn't come along)
    for (const d of this.debris || []) { this.scene.remove(d.h); d.h.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
    this.debris = []; this.eatQ = null;
    if (this.mealHold) { this.dropItem(this.mealHold.it); this.mealHold = null; }
    this.cameDown = this.goingDown ?? (this.ledger < 0 || ledger > this.ledger);
    this.ledger = ledger;
    this.stains.level(ledger); this.wallStains.level(ledger);   // its own blood, as dry as it's got since (blood.js)
    // came by the stairs: the hero walks off them out of the dark (the game starts that way too)
    this.trans = this.viaStairs && this.look.cineC && !reduceMotion ? { mode: "in", t0: now() } : null;
    this.goingDown = this.viaStairs = undefined;
    levelSeed = Math.imul(ledger + 7, 2654435761) | 0; this.litEver = null; this.habitat = null;
    resetBounce(this);
    this.readWhere(); this.readDelphi(); this.regrow(); this.enterGarden(ledger); this.ruinFor();
    this.builtOnce = false;
    for (const c of this.chunks) { this.disposeChunk(c); c.dirty = true; }
    for (const [, p] of this.props) this.scene.remove(p.group);
    this.props.clear();
    for (const f of this.felled || []) this.scene.remove(f.p.group);
    this.felled = []; this.treeNews = null; this.candleSrc = [];
    for (const c of this.candles) { c.src = null; c.k = 0; }
    for (const e of this.ents) this.dropEnt(e);
    this.ents = [];
    for (const m of this.minds || []) { this.entRoot.remove(m.glow); this.entRoot.remove(m.core); this.dropMindBody(m); }   // (its form too: left, it stayed on the next level)
    this.minds = [];
    for (const m of this.warns || []) this.dropWarn(m);
    this.warns = []; this.rungGone = []; this.rungBorn = [];
    if (this.shards) this.shards.list = [];
    if (this.sunkB) { for (const b of this.sunkB) this.dropItem(b); this.sunkB = []; }
    if (this.lava) { this.lava.bubs.length = 0; for (const q of this.lava.smoke) q.age = q.life + 1; this.lava.cT = -9; }
    for (const f of this.flights) this.disposeFlight(f);
    this.flights = []; this.flyCells.clear(); this.swal = null;
    for (const q of this.spills || []) { this.entRoot.remove(q.m); q.m.material.dispose(); } this.spills = [];
    for (const w of this.worms || []) if (w.mesh) { this.entRoot.remove(w.mesh); w.mesh.geometry.dispose(); w.mesh.material.dispose(); }
    this.worms = []; this.wormKey = null;
    for (const [, it] of this.items) this.entRoot.remove(it.group);
    this.items.clear();
    this.cls.fill(255); this.typ.fill(0); this.way.fill(0); this.vis.fill(0); this.lit.fill(0);
    this.pool.fill(1); this.puffV.fill(0); this.walked.fill(-1); this.boulderAt.fill(0); this.poolDirty = true;
    { const a = ((levelSeed >>> 0) / 4294967296) * Math.PI * 2, sp = reduceMotion ? .3 : 1; this.windU.value.set(Math.cos(a) * sp, Math.sin(a) * sp); }
    this.featSym.fill(-1); this.doorState.fill(0); this.seenStone.fill(0); this.stoneSeen.fill(0); this.stoneFresh = true; this.floraBlock.fill(0); this.visCur.fill(0); this.memCur.fill(0); this.memTgt.fill(0);
    for (let y = 0; y < H; y++) this.rowsDirty.add(y);
    this.snapEnt(this.P, ux, uy); this.ux = ux; this.uy = uy; this.camSnap = true;
    this.arriveT = now(); this.fntT = 0; this.hatchI = undefined;
    if (this.entry?.on) return;   // the way in's surface (surfStart): no card, no air of a level
    const first = this.titleCard();
    this.sfx?.arrive({ where: this.where, stairs: !!this.trans, down: this.cameDown, first, seed: levelSeed, wind: [this.windU.value.x, this.windU.value.y] }); this.sfx?.space(this.openAt(ux, uy));
  }
  /* ---------------- the way in (surface.js) ----------------
     A new game opens above ground: a path through the trees at night to a ruined temple, the way down in it. It is a
     level of the view's own, drawn as any other (the floors, walls, plants, lamp and letters are the level's own):
     surfPoll feeds its map where NetHack's snapshot would be, the hero walks it a square at a time, and what they see
     comes up out of the letters and stays. The story (winport) comes up when they're past the left of the screen;
     closed, they go down the > as down any stairs, and the first level comes up the way every arrival does (poll,
     newLevel: the surface's ledger is its own, so NetHack's first level is a new one, come to by the stairs).
     Look > Tuning "The way in" turns it off; not with the cinematic camera off, nor with reduced motion. */
  entr() { return this.entry ||= new Surface(this); }
  /* the story's there: the walk starts; resolves when the story should come up (null: not doing it) */
  entranceBegin() {
    if (this.look.surface !== true || !this.look.cineC || reduceMotion || this.photo?.on) return null;   // (the surface is parked: Look > Tuning)
    const cue = this.entr().begin(now());
    document.body.classList.add("entering");
    clearTimeout(this.cardTO); document.getElementById("card")?.classList.remove("show"); this.visited?.clear();
    try { this.surfStart(); } catch (e) { console.error("[world3d] the way in", e); this.surf = null; this.entry.on = false; document.body.classList.remove("entering"); return null; }
    return cue;
  }
  /* the story's closed: down the >; resolves once they're down, the game waiting till then */
  entranceGo() {
    const E = this.entry; if (!E?.on) return Promise.resolve();
    return E.go(now()).then(() => document.body.classList.remove("entering"));
  }
  entryWalking() { return !!this.entry?.walking; }
  entryHurry() { this.entry?.hurryStory(); }
  entryBusy() { return !!this.entry?.busy; }
  entrySkip() { this.entry?.skip(now()); }
  surfStart() {
    const S = this.surfMap ||= surfaceMap(W, H), [sx, sy] = S.path[0];
    this.surf = { S, k: 0, next: now() + 1.6, seen: new Uint8Array(N), rooms: new Set(), lamp: [this.lampOn, this.lampCarried] };
    this.under = null; this.underSig = "";
    this.goingDown = true; this.viaStairs = false;   // (the camera comes down onto it, out of black, as onto any level)
    this.newLevel(SURF_LEDGER, sx, sy);
    // a level near the top of the main dungeon, kept (the lime-washed walls), green; not the basement
    this.where = { dnum: 0, dlevel: 0, depth: 1, dname: "The Dungeons of Doom" };
    this.regrow(); this.ruin = 0; this.base = 0; this.wallFull = undefined;
    this.growth = { ...this.growth, life: 1, dead: .15 };
    this.enterGarden(SURF_LEDGER);
    this.mem3U.value = 0; this.glyphMat.uniforms.uOn.value = 1;   // what's not been seen is NetHack's letters, whatever the Memory look
    for (let i = 0; i < N; i++) { const ty = S.typ[i]; this.typ[i] = ty; this.cls[i] = TYP_K[ty] ?? K.STONE; this.way[i] = S.way[i]; }
    for (let y = 0; y < H; y++) this.rowsDirty.add(y);
    this.lampOn = this.lampCarried = true; this.lightRadius = 2;
    this.active = true; document.body.classList.add("playing");
    this.updateWear(); this.updateHabitat();
    this.surfSee(sx, sy);
    this.computeZones();
  }
  /* what the hero sees from (x, y): round them as far as the lamp reaches, unless trees or a wall stand between; in a
     room of the ruin, the whole of it (it's lit: the moon on the white stone). Seen once, it stays */
  surfSee(x, y) {
    const s = this.surf, S = s.S; let ch = false;
    const see = (i) => { if (!s.seen[i]) { s.seen[i] = 1; ch = true; } };
    const R = 2.6, blocks = (xx, yy) => { const k = this.kAt(xx, yy); return k === K.TREE || k === K.WALL; };
    for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) {
      if (!inb(xx, yy) || Math.hypot(xx - x, yy - y) > R) continue;
      // the line from the hero: a tree or wall on it hides what's beyond (but is seen itself)
      const n = Math.max(Math.abs(xx - x), Math.abs(yy - y)); let open = true;
      for (let q = 1; q < n && open; q++) { const px = Math.round(x + (xx - x) * q / n), py = Math.round(y + (yy - y) * q / n); if (blocks(px, py)) open = false; }
      if (open) see(idx(xx, yy));
    }
    const r = S.roomOf[idx(x, y)];
    if (r >= 0) for (const rr of r === 0 ? [0, 2] : r === 1 ? [1, 3] : [r]) if (!s.rooms.has(rr)) {
      s.rooms.add(rr);
      for (let i = 0; i < N; i++) if (S.roomOf[i] === rr) {
        see(i); this.lit[i] = 1;
        const x0 = i % W, y0 = (i / W) | 0;   // and the ground round its walls, a square out (the ruin's own setting, under its eaves)
        for (const [dx, dy] of D8) { const xx = x0 + dx, yy = y0 + dy; if (inb(xx, yy) && S.roomOf[idx(xx, yy)] < 0 && S.typ[idx(xx, yy)]) see(idx(xx, yy)); }
      }
      this.computeZones();
    }
    if (ch) {
      for (let i = 0; i < N; i++) { const v = s.seen[i] ? VIS.COULD | VIS.IN_SIGHT : 0; this.vis[i] = v; this.visNow[i] = v ? 1 : 0; }
      this.entsDirty = true;
    }
  }
  /* each frame, in place of NetHack's snapshot (poll) */
  surfPoll(t) {
    const s = this.surf, S = s.S, P = this.P, E = this.entry, last = S.path.length - 1;
    const going = E?.phase === "go";
    if (s.k < last && (s.k < S.waitK || going) && t >= s.next && !this.trans) {   // (they wait before the shrine's porch till the story's closed)
      if (E?.skipT != null) { s.k = last; const [x, y] = S.path[last]; this.snapEnt(P, x, y); this.ux = x; this.uy = y; this.camSnap = true; }
      else { s.k++; const [x, y] = S.path[s.k]; this.moveEnt(P, x, y); this.ux = x; this.uy = y; }
      const [x, y] = S.path[s.k], [px, py] = S.path[Math.max(0, s.k - 1)];
      s.next = t + S.step * (x !== px && y !== py ? 1.35 : 1) * (going ? .7 : 1);
      this.surfSee(x, y); this.assignRoomLights();
      if (x >= S.storyX) E?.cueStory();
    }
    if (s.k >= S.waitK) E?.cueStory();
    for (const y of this.rowsDirty) { this.updateRow(y); this.floraRow(y); }
    this.rowsDirty.clear();
    if (this.propsDirty) { this.syncProps(); this.propsDirty = false; }
    // down the >, as down any stairs: the picture goes to black on the way (leaveK), and stays black till NetHack's first level
    if (going && s.k >= last && !this.trans && t >= s.next - S.step * .3) {
      const how = "stairs:down", dur = stairDur(how) + .12;
      this.trans = { mode: "out", key: how, t0: t, dur };
      this.sfx?.stairs({ down: true, ladder: false, n: STAIR[how].n, v: STAIR[how].v, dur });
    }
    if (this.trans?.mode === "out" && (t - this.trans.t0 >= this.trans.dur || E?.skipT != null && t - E.skipT > .35)) this.surfEnd(t);
  }
  surfEnd(t) {
    const s = this.surf; if (!s) return;
    this.surf = null; this.surfView = null;
    if (this.trans) this.trans.t0 = Math.min(this.trans.t0, t - this.trans.dur);   // held black till the first level
    [this.lampOn, this.lampCarried] = s.lamp;
    { const m = this.roomLights[0].L; m.distance = 10; m.decay = .65; m.intensity = 0; m.color.copy(this.C("#8c9eb5")); m.shadow.camera.far = 22; m.shadow.camera.updateProjectionMatrix(); }
    this.goingDown = true; this.viaStairs = true;   // the first level is come to by the stairs (newLevel)
    this.setMemory();
    this.entry?.finish();
  }
  /* the way in's light: a moon, high in the north-west, cool and low, casting the walls' and trees' shadows across
     the ground (one of the rooms' shadowing lights, taken for it: nothing new to compile). Everything seen stays in
     it, so what the hero has passed stays on the screen; the lamp is the only warm thing */
  surfMoon(t, dt) {
    const S = this.surf.S, b = S.box, [m, ...rest] = this.roomLights;
    m.L.position.set((b[0] + b[2]) / 2 - 13, 16, b[3] + 7); m.L.distance = 0; m.L.decay = 0;
    m.L.shadow.camera.far = 80; if (!this.surf.moonSet) { this.surf.moonSet = true; m.L.shadow.camera.updateProjectionMatrix(); }
    m.L.color.copy(this.C("#b9c2d2"));
    this.surf.moonK = Math.min(1, (this.surf.moonK || 0) + dt * .8);
    m.L.intensity = 4.2 * sm(this.surf.moonK); m.zone = null; m.level = 0;
    for (const rl of rest) { rl.L.intensity = 0; rl.zone = null; rl.level = 0; }
  }
  /* the surface's walls: the ruin stands higher than anything below, its inner room highest; the walls the camera
     looks over (with the floor behind them) low; the court's pillars whole or broken off; crumbled tops */
  surfTop(wx, wz, low) {
    const S = this.surf.S, x = Math.floor(wx), y = Math.floor(wz), i = idx(x, y), r = S.roomOf[i];
    const n = fbm2(wx * .55 + 3, wz * .55 + 7, 3), crumble = sm(Math.min(1, Math.max(0, (n - .46) / .16)));
    const st = h3(Math.floor(wx / .4), Math.floor(wz / .4), 21), st2 = h3(Math.floor(wx / .4 + .5), Math.floor(wz / .4 + .5), 23);
    let h;
    const sh = S.shrine;
    if (S.pillar[i] === 2) return 2.3;
    if (!S.pillar[i] && x >= sh[0] && x <= sh[2] && y >= sh[1] && y <= sh[3]) {   // the vault's walls: carrying it where it stands, down where it fell
      if (y === sh[1]) return 2.05 - .35 * crumble;                                  // its back, standing highest
      if (y === sh[3]) return VAULT_SY + .3 + .3 * (1 - crumble) - .1 * st;          // the jambs of the broken arch
      return y === sh[3] - 1 ? VAULT_SY + .1 + .2 * (1 - crumble) : VAULT_SY + .3;   // its sides (to the haunches, the vault's curve above them)
    }
    if (S.pillar[i]) { const q = h3(x, y, 77); h = q < .55 ? 2.3 : .45 + q * .9; }
    else if (r === 2) h = low ? .5 + .35 * (1 - crumble) : 2.35 - 1.25 * crumble;
    else h = low ? .36 + .25 * (1 - crumble) : 1.5 - .95 * crumble;
    if (!S.pillar[i] && st > .72) h -= low ? .05 : .14;   // stones gone from the top course
    if (ORTHO.some(([dx, dy]) => inb(x + dx, y + dy) && S.arch[idx(x + dx, y + dy)])) h = Math.max(h, 2.15 + .1 * h3(x, y, 31));   // beside an arch: high enough to carry it
    if (!S.pillar[i] && st2 > .86) h -= low ? .04 : .1;
    return Math.max(.2, h);
  }
  /* leaving by the stairs: how far the picture has gone to black (the last 60% of the way, then held) */
  leaveK(t) {
    const tr = this.trans;
    if (!tr || tr.mode !== "out") return 0;
    const D = tr.dur - .12;
    return sm(Math.min(1, Math.max(0, (t - tr.t0 - D * .4) / (D * .6))));
  }
  /* ---------------- the end: the death scene and the killcam ----------------
     When NetHack asks its first end-of-game question, the view waits for this before the YOU DIE card:
       blow    the killing blow plays out (its events come with the next poll)
       lie     the hero falls on their back, the lamp drops and rolls; a breath of stillness
       cut     the picture goes to black
       replay  "Moments earlier": the last few seconds again, from the tape, from a low angle to one side;
               the last blow in slow motion, and the fall again
     Any key skips to the card (main.js). Resolves when it's over. The killcam needs the cinematic camera. */
  deathScene() {
    if (this.fin) return this.fin.done;
    let resolve; const done = new Promise((r) => (resolve = r));
    this.fin = { phase: "blow", t0: now(), resolve, done };
    this.view?.renderMessages();
    return done;
  }
  sceneStep(t) {
    const S = this.fin, el = t - S.t0;
    const go = (phase) => { S.phase = phase; S.t0 = t; };
    if (S.phase === "blow") {
      // (the tape stops here: it ends on the killing blow)
      if ((el > .12 && t > (this.evCursor || 0) + .1) || el > 4) { this.fallDown(t); if (this.tape) this.tape.rec = false; go("lie"); }
    } else if (S.phase === "lie") {
      if (el > 1.1 && !S.grabbed) { S.grabbed = true; this.grabNow = true; }
      if (el > 1.4) {
        const clip = this.look.cineC && !reduceMotion && this.tape ? this.tape.cut(2.6, 2) : null;   // the last two moves
        if (clip) { S.clip = clip; go("cut"); } else this.endScene();
      }
    } else if (S.phase === "cut") {
      S.fade = sm(Math.min(1, el / .3));
      if (el > .4) { this.startReplay(S.clip, t); go("replay"); }
    } else if (S.phase === "replay") {
      const C = S.clip, rel = t - C.t0;
      const f = this.tape.play = this.tape.seek(C, rel);
      if (f.msgs !== S.msgs) { S.msgs = f.msgs; this.view?.renderMessages(); }
      S.fade = 1 - sm(Math.min(1, rel / .45));
      // the last blow: a moment slower as it lands, then on at speed
      if (!S.slow && rel > C.lastEvAt - .08) { S.slow = true; setRate(.5); }
      if (S.slow && !S.shot && rel > C.lastEvAt + .25) { S.shot = true; this.grabNow = true; }   // the postcard's picture: the blow landing
      if (S.slow && !S.eased && rel > C.lastEvAt + .4) { S.eased = true; setRate(1); }
      if (!S.fell && ((rel > C.len + .1 && t > (this.evCursor || 0) + .1) || rel > C.len + 2)) { S.fell = t; this.fallDown(t); }
      if (S.fell && t - S.fell > .8) { S.fade = Math.min(1, (t - S.fell - .8) / .3); if (t - S.fell > 1.1) this.endScene(); }
    }
  }
  /* a still of the picture for the death postcard: taken at the right moment of the scene (the blow in the
     killcam, else the body lying there), or at once when there's no scene */
  grabStill(cb) { this.stillCb = cb; if (!this.fin) this.grabNow = true; }
  /* back to the live game, on the scene as the tape left it (it ends where the game is now) */
  endScene() {
    const S = this.fin; if (!S) return;
    if (this.tape?.play) { this.tape.play = null; this.port = this.livePort; this.fallDown(now() - 5); }
    if (this.tape) this.tape.rec = false;
    setRate(1); this.kc = null; this.fin = null;
    document.getElementById("card")?.classList.remove("show");
    this.view?.renderMessages();
    S.resolve();
  }
  skipScene() {
    const S = this.fin; if (!S) return;
    if (!this.fallT) this.fallDown(now() - 5);
    else if (this.lampDrop && !S.clip) this.lampDrop.t0 = Math.min(this.lampDrop.t0, now() - 5);
    if (S.phase === "replay") { this.tape.play = this.tape.seek(S.clip, 1e9); this.poll(now()); }   // the tape to its end, so the scene is the game's
    this.endScene();
  }
  /* the replay starts from the first frame's whole picture: the level is rebuilt from it, as on arriving */
  startReplay(C, t) {
    C.i = -1; C.t0 = t;
    C.lastEvAt = 0; for (const f of C.frames) if (f.reads._sdnethack_events?.ret > 0) C.lastEvAt = f.at;
    this.tape.play = this.tape.seek(C, 0);
    this.port = this.tape.playPort(this.livePort);
    const r = this.tape.play.reads._sdnethack_view.ret >>> 0;
    /* whoever killed you, beside you in the frame, never in front: the camera looks across the line between you
       (from the south side, as the walls are cut away for). A killer to the south lifts the camera a little. */
    let side = 1, high = 0;
    const last = C.frames.filter((f) => f.reads._sdnethack_events?.ret > 0).pop(), endR = C.frames[C.frames.length - 1].reads._sdnethack_view.ret >>> 0;
    if (last) {
      const d = last.reads._sdnethack_events.data, hx = endR & 255, hy = (endR >>> 8) & 255;
      for (let k = 0; k < last.reads._sdnethack_events.ret; k++) if (d[k * 8 + 6] === 0 && d[k * 8 + 3] !== 0) {
        const vx = d[k * 8 + 1] - hx, vz = d[k * 8 + 2] - hy;
        let px = -vz, pz = vx; if (pz < 0) { px = -px; pz = -pz; }   // across the line, from the south
        side = px >= 0 ? 1 : -1; if (Math.abs(px) < .01) side = vx >= 0 ? -1 : 1;
        high = vz > 0 ? 1 : 0;
      }
    }
    this.kc = { t0: t, side, high, len: C.len };
    this.camYaw = side * 12 * Math.PI / 180; this.snapLights = t + .6;
    this.unfall();
    if (this.grave) { this.scene.remove(this.grave.g); this.grave = null; }
    this.ledger = -1; this.viaStairs = false; this.goingDown = undefined;
    this.newLevel(r >>> 16, r & 255, (r >>> 8) & 255);
    this.arriveT = undefined; this.camSnap = true;
    this.hp = this.hpmax = undefined; this.shake = this.punch = this.fight = null; this.fightK = this.fkH = 0; this.fkUp = false; this.camFree = this.camFrom = null; this.halt = this.trip = null; this.haltK = 0;
    this.stops = []; this.timed = []; this.evCursor = 0; this.msgSeen = new WeakSet();
    const P = this.P; P.lunge = P.kick = null; P.hurtT = -9;
    let el = document.getElementById("card");
    if (!el) { el = document.createElement("div"); el.id = "card"; el.setAttribute("aria-live", "polite"); document.body.appendChild(el); }
    el.innerHTML = `<div class="where">Moments earlier</div>`;
    el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
    clearTimeout(this.cardTO); this.cardTO = setTimeout(() => el.classList.remove("show"), 1400);
  }
  /* what the subtitles show during the scene: the tape's messages in the replay, no questions before it */
  get subsPort() {
    if (!this.fin) return null;
    return this.tape?.play ? this.port : { messages: this.livePort.messages, history: this.livePort.history, prompt: null };
  }
  /* dead: down on the back, all at once, with a thud of dust; a lamp in the hand drops, and rolls */
  fallDown(t) {
    if (this.fallT !== undefined) return;
    this.fallT = t;
    const P = this.P;
    // they twist round as they go down, to lie the way the grave will have them: head to the north, where its
    // stone stands (dig). Where there'll be no grave (stairs, an altar...) they fall as they stood
    if (!this.props.get(idx(P.x, P.y))) P.faceT = 0;
    this.later(t + .32, () => { if (this.fallT !== undefined) this.puff(P.x, P.y, .5, 1); });
    if (this.lampCarried && !this.lampDrop) {
      const L = P.parts.lamp, obj = L.clone(); L.getWorldPosition(obj.position); L.getWorldQuaternion(obj.quaternion);
      this.entRoot.add(obj);
      this.lampDrop = { obj, t0: t + .18, x: obj.position.x, y: obj.position.y, z: obj.position.z, yaw: P.face + Math.PI * .5 + (Math.random() - .5) * 1.2, dist: .45 + Math.random() * .35 };
    }
  }
  unfall() {
    this.fallT = undefined;
    if (this.P?.stK) this.P.stK.down = 0;
    if (this.lampDrop) { this.entRoot.remove(this.lampDrop.obj); this.lampDrop = null; }
  }
  /* the dropped lamp: it falls from the hand, lands on its side and rolls a little way, rocking to a stop */
  updateLampDrop(t) {
    const f = this.lampDrop; if (!f) return;
    const L = f.obj, k = Math.max(0, t - f.t0), tf = .3, kd = Math.max(0, k - tf), roll = f.dist * (1 - Math.exp(-kd * 2.2));
    let y; if (k < tf) { const u = k / tf; y = f.y + (.05 - f.y) * u * u; } else { const b = Math.max(0, 1 - kd * 3); y = .05 + Math.abs(Math.sin(kd * 14)) * .06 * b * b; }
    L.position.set(f.x + Math.sin(f.yaw) * roll, y, f.z + Math.cos(f.yaw) * roll);
    const q = this.ldQ ||= [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
    q[0].setFromAxisAngle(q[3], f.yaw); q[1].setFromAxisAngle(q[4], Math.min(1, k / (tf + .08)) * Math.PI / 2); q[2].setFromAxisAngle(q[3], -roll / .045);
    L.quaternion.copy(q[0]).multiply(q[1]).multiply(q[2]);
  }

  /* plants keep off any square where the map shows something lying or set there (an object, a
     trap, an engraving), so nothing NetHack shows is ever hidden; the square's chunk regrows its plants when that
     changes, the plants alone (regrowFlora): rebuilding the whole chunk for an object dropped or picked up remade its
     walls, floor and lamps too, and the lamps' light flickered with it */
  floraRow(y) {
    const map = this.port?.map; if (!map || !this.growth || (this.growth.life <= 0 && this.growth.dead <= 0)) return;
    for (let x = 0; x < W; x++) {
      const i = idx(x, y), c = map[y][x], u = this.under?.get(i);
      const b = (c && !(c.flags & MG.HERO) && (isObjSym(c.sym) || SEEN_GLYPH_CMAP.has(c.sym) || (c.flags & MG.STATUE))) || u ? 1 : 0;
      if (b === this.floraBlock[i]) continue;
      this.floraBlock[i] = b;
      const k = this.cls[i]; if (k !== K.ROOM && k !== K.CORR) continue;
      for (const ch of this.chunks) if (x >= ch.x0 && x < ch.x1 && y >= ch.y0 && y < ch.y1) ch.floraDirty = true;
    }
  }
  regrowFlora() {
    for (const c of this.chunks) {
      if (!c.floraDirty) continue;
      c.floraDirty = false;
      if (!c.group || c.dirty) continue;   // (a whole rebuild coming grows them anyway)
      const old = c.floraMesh; if (old) { c.group.remove(old); old.geometry.dispose(); }
      buildFloraChunk(this, c, c.group, cellRng, K);
    }
  }
  /* where the hero is: the dungeon's name and the depth, which the status line and #overview show */
  readWhere() {
    const M = this.M; this.where = null;
    if (!this.wherePtr || !M._sdnethack_where(this.wherePtr)) return;
    this.where = { dnum: M.getValue(this.wherePtr, "i32"), dlevel: M.getValue(this.wherePtr + 4, "i32"), depth: M.getValue(this.wherePtr + 8, "i32"), dname: M.UTF8ToString(M._sdnethack_dname()),
      temp: M.getValue(this.wherePtr + 20, "i32") };   // the level's temperature (patch 0046): hell.js
  }
  /* the Gnomish Mines are the dungeon falling apart: the same masonry, broken, more of it the deeper they go
     (Mines' End the worst). A town's houses are kept up (see wallTop's built). 0 anywhere else. */
  ruinFor() {
    const w = this.where || {};
    this.ruin = /Gnomish Mines/.test(w.dname || "") ? .55 + .45 * Math.min(1, Math.max(0, ((w.dlevel || 1) - 1) / 7)) : 0;
  }
  /* how alive this level is: green near the surface of the main dungeon, dying further down */
  regrow() {
    const w = this.where || {};
    this.growth = growthFor(w.dname, w.depth, this.look?.flora || 0);
    this.base = basementFor(w.dname, w.depth, this.look?.flora || 0);   // the first levels were somebody's basement (basement.js)
    // how far down the look is (depth.js): the decline curves read the aged depth; the first two levels are kept
    const dl = depthLook(w.dname, w.depth, this.look?.flora || 0);
    this.depthReal = dl.depth; this.depthLook = dl.aged; this.care = dl.care; this.wallFull = wallFullFor(dl);
    const wa = washFor(dl); this.washAmt = wa.amt; this.washTop = wa.top; this.washFull = wa.full; this.rockWashU.value.set(wa.rock, wa.started, 0, 0); this.washU.value.copy(this.C(wa.col)); this.renderU.value.set(wa.render, wa.plinth, wa.started, wa.spall);
    if (this.strataU) {
      const deep = Math.min(1, Math.max(0, (dl.aged - 3) / 18));
      const hell = /Gehennom/i.test(w.dname || "") ? 1 : /Vlad/i.test(w.dname || "") ? .55 : 0;
      this.strataU.value.set(deep, hell, /Gehennom/i.test(w.dname || "") ? 1 : 0, Math.min(1, this.growth?.grim || 0));
    }
    hellFor(this);
  }
  /* a new level comes up out of black. The first time, a card says where you are: the depth the
     status line shows and the dungeon's name, which #overview already tells you. */
  titleCard() {
    if (!this.look.cineC || !this.wherePtr || !this.M._sdnethack_where(this.wherePtr)) return;
    const M = this.M, dnum = M.getValue(this.wherePtr, "i32"), depth = M.getValue(this.wherePtr + 8, "i32");
    const key = dnum + ":" + M.getValue(this.wherePtr + 4, "i32");
    (this.visited ||= new Set());
    if (this.visited.has(key)) return;
    this.visited.add(key);
    const name = M.UTF8ToString(M._sdnethack_dname()).replace(/^The /, "");
    const W_ = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
    let el = document.getElementById("card");
    if (!el) { el = document.createElement("div"); el.id = "card"; el.setAttribute("aria-live", "polite"); document.body.appendChild(el); }
    el.innerHTML = `<div class="where">${name}</div><div class="deep">level ${W_[depth] || depth}</div>`;
    el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
    clearTimeout(this.cardTO); this.cardTO = setTimeout(() => el.classList.remove("show"), 3400);
    return true;
  }

  rebuildChunks() {
    this.pumpFloors(5);
    this.regrowFlora();
    /* light found nearby shifts where moss and plants grow, a square at a time as a lit room comes into view, and
       rebuilding the chunks round it on every step was a hitch in each step's glide (worst in big rooms). Those wait
       until the hero has stood still a moment, then go one a frame */
    if (this.ux !== this.rbU?.[0] || this.uy !== this.rbU?.[1]) { this.rbU = [this.ux, this.uy]; this.rbT = now(); }
    if (now() - this.rbT > .6) { const h = this.chunks.find((c) => c.habDirty && !c.dirty); if (h) h.dirty = true; }
    if (!this.chunks.some((c) => c.dirty)) return;
    if (this.townLedger !== this.ledger || !(now() - (this.townT || 0) < 4)) { this.townLedger = this.ledger; this.townT = now(); this.readTown(); this.readLayout(); }
    const dirty = this.chunks.filter((c) => c.dirty);
    const ux = this.ux + .5, uy = this.uy + .5;
    dirty.sort((a, b) => Math.hypot((a.x0 + a.x1) / 2 - ux, (a.y0 + a.y1) / 2 - uy) - Math.hypot((b.x0 + b.x1) / 2 - ux, (b.y0 + b.y1) / 2 - uy));
    const t0 = performance.now();
    for (const c of dirty) {
      /* the nearest first, as many as fit in a frame's budget: building every dirty chunk in sight at once
         froze a step for a fifth of a second in the open caves of the Mines, where each step uncovers squares
         at the edges of several chunks. Others in sight follow on the next frames, a few hundredths later */
      if (performance.now() - t0 > 10) {
        if (this.builtOnce) break;
        // a level just come up: what's in sight is built at once (the rest waits)
        let urgent = false;
        for (let y = c.y0; y < c.y1 && !urgent; y++) for (let x = c.x0; x < c.x1; x++) if (this.visNow[idx(x, y)]) { urgent = true; break; }
        if (!urgent) continue;
      }
      this.buildChunk(c);
    }
    if (!this.builtOnce) this.warmShaders();
    this.builtOnce = true;
  }

  /* the next command waits (winport nh_poskey) till this turn's blows are nearly played, so what's on the screen is
     the turn you're answering and the picture never falls behind the game (2026-12-11: in a big fight it ran
     seconds, then minutes, behind as keys came faster than the blows could be played). A frame first, so the
     turn's events have been drained (poll); keys pressed meanwhile wait in order. Not in photo mode, a death
     scene or between levels, and never longer than SETTLE_MAX. */
  settle(f0 = this.frameN || 0) {
    const t0 = performance.now();
    return new Promise((res) => {
      const go = () => {
        const back = (this.evCursor || 0) - now();
        if (((this.frameN || 0) > f0 && back <= SETTLE_LEAD) || _hold !== null || this.fin || this.trans || !this.active || performance.now() - t0 > SETTLE_MAX) res();
        else setTimeout(go, 8);
      };
      go();
    });
  }

  // ------------------------------------------------------------ frame
  /* ---------------- blows and deaths (sdnethack_events) ----------------
     A key press can bring a whole exchange at once: your blow, the reply, the pet joining in. They're
     played one after another, each attacker a beat after the last, so you can read who did what. */
  drainEvents() {
    const M = this.M; if (!this.evPtr) return 0;
    const fake = this.fakeEv?.length ? this.fakeEv : null; this.fakeEv = null;   // rows pushed from the console, for testing
    const n = fake ? fake.length : M._sdnethack_events(this.evPtr, 128); if (!n) return 0;
    const t = now(); let at = Math.max(t, this.evCursor || 0), lastAgr = null, lastDur = .2, lastImp = IMPACT, heroN = 0, blowN = 0;
    const sq = this.sfx ? [] : null;   // sounds for this exchange, played once it's all laid out (a kill takes over its blow's sound)
    const rows = []; for (let k = 0; k < n; k++) { const v = fake ? fake[k] : []; if (!fake) for (let q = 0; q < 8; q++) v.push(M.getValue(this.evPtr + (k * 8 + q) * 4, "i32")); rows.push(v); }
    /* tempo (2026-12-11): a big exchange (several fast monsters, the pet joining in) is played quicker, so a turn
       takes about a second to watch however many blows it holds, and quicker when the next key is already typed;
       the next command waits for it (settle) */
    const nb = rows.filter((v) => v[0] === EV.HIT || v[0] === EV.MISS || v[0] === EV.CAST || (v[0] === EV.WAND && v[7] === WAND.ZAP)).length;
    const f = Math.min(this.port?.keys?.length ? EAGER : 1, Math.max(.5, EXCH_S / (nb * .24 || 1)));   // (a key already waiting: quicker still)
    // who shrugs something off in this exchange (0039): a ray that only meets their shield doesn't knock them back
    const resisted = new Set(rows.filter((v) => v[0] === EV.SHIELD).map((v) => v[6] >= 0 ? "m" + v[6] : "s" + v[4] + "," + v[5]));
    let lastA = null, lastD = null;
    for (let k = 0; k < n; k++) {
      const v = rows[k]; if (v.later) continue;   // played when something gets there (a grappling hook's blow)
      const [type, ax, ay, aid, dx, dy, did, style] = v;
      if (type === EV.SHIELD) {   // NetHack's shield effect (0039): on the blow it answers if there was one, else now (a ray, a trap)
        const D = did >= 0 ? this.entFor(did, dx, dy) : null, blow = lastAgr && lastAgr !== "shot" && lastD && (lastD === D || (!D && lastD.x === dx && lastD.y === dy));
        const src = blow && lastA ? [lastA.dx, lastA.dz] : style === 9 || this.flights.some((q) => q.kind === "ray" && !q.done) || lastAgr === "shot" ? this.flyFrom(dx, dy).map((q) => q + .5) : null;
        this.shieldFx(D, dx, dy, style, blow ? at + lastImp : t, src);
        continue;
      }
      if (type >= EV.FLY_START && type <= EV.FLY_END) { this.flyEvent(v, t); continue; }
      if (type === EV.BREAK) { this.bottleBreaks(dx, dy, did, t); continue; }
      if (type === EV.KICK) {   // the hero kicks at a square with no monster in it (0044), and how it went (acts.js)
        if (!this.P) continue;
        if (lastAgr !== null) at += Math.max(.2 * f, lastDur * .58);
        lastAgr = "hero"; lastImp = impactOf("kick"); lastDur = durOf("kick");
        this.lunge(this.P, dx, dy, at, "kick", 0);
        kickFx(this, dx, dy, style, at, lastImp);
        if (sq) this.heroSwung = true;   // (its sound is the door's, or the stone's: from the messages)
        continue;
      }
      if (type === EV.GRAPPLE) {   // a grappling hook cast at a square (0045): whirled, thrown, and how it went (lash.js castAt)
        const P = this.P; if (!P) continue;
        if (lastAgr !== null) at += Math.max(.2 * f, lastDur * .58);
        const T = timing("grapple"); lastAgr = "hero"; lastImp = T.imp; lastDur = T.dur;
        this.lunge(P, dx, dy, at, "grapple", 0);
        const tx = dx + .5, tz = dy + .5, ox = tx - P.dx, oz = tz - P.dz, dist = Math.hypot(ox, oz) || 1, how = style;
        const fwd = new THREE.Vector3(ox / dist, 0, oz / dist), out = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
        const ent = did >= 0 ? this.entFor(did, dx, dy) : null, floor = P.stY || 0;
        const tr = at + T.imp, tl = tr + (how === GRAP.SELF ? .3 : .14 + dist * .07);
        let tp = tl + (how === GRAP.SELF ? .45 : how === GRAP.HIT ? .3 : .22), reel = .22 + dist * .12;
        if (how === GRAP.PULL && ent) { const d = .3 + dist * .09; ent.grab = { at: tl + .1, dur: d }; tp = tl + .1 + d + .06; reel = .25; }   // syncEntities: it comes when the hook's in
        if (how === GRAP.YANK) { P.yank = { at: tl + .12, dur: .32 }; tp = tl + .5; reel = .22 + Math.max(0, dist - 1) * .12; }   // and you go when it bites
        P.grapCast = { t0: at, tr, tl, tp, tb: tp + reel, to: new THREE.Vector3(tx, floor + .02, tz), fwd, out, arc: .14 + dist * .07, how, ent };
        if (how === GRAP.PULL || how === GRAP.YANK || how === GRAP.SNAG) this.lunge(P, dx, dy, tl + .04, "tug", 0, { chain: true, from: poseAt("grapple", tl + .04 - at) });   // a heave on the rope
        if (how === GRAP.SLICE && this.cls[idx(dx, dy)] === K.POOL) this.later(tl, () => splash(this, tx, tz, -fwd.x, -fwd.z));
        if (how === GRAP.SELF) this.later(tl, () => { this.knock(P, dx, dy, .1, now() - IMPACT); P.hurtT = now(); });
        if (how === GRAP.HIT) for (let k2 = k + 1; k2 < n; k2++) {   // the blow (a thrown hit or miss) lands with the hook
          const r = rows[k2]; if ((r[0] !== EV.SHOT && r[0] !== EV.SHOT_MISS) || (r[6] !== did && (r[4] !== dx || r[5] !== dy))) continue;
          r.later = true; const row = r.slice(); this.later(tl, () => (this.fakeEv ||= []).push(row)); break;
        }
        if (sq) this.heroSwung = true;
        continue;
      }
      if (type === EV.TELE) { this.teleport(ax, ay, aid, dx, dy, lastAgr !== null && lastAgr !== "shot" ? Math.max(t, at + lastImp + .12) : t); continue; }
      if (type === EV.SHOT || type === EV.SHOT_MISS) {
        // struck at range: knocked away from where the missile or ray came from, right now
        const D = this.entFor(did, dx, dy); if (!D) continue;
        const from = this.flyFrom(dx, dy);
        if (type === EV.SHOT && resisted.has(did >= 0 ? "m" + did : "s" + dx + "," + dy)) { lastAgr = "shot"; continue; }   // it only met their shield (shieldFx)
        if (D !== this.P && cheb(D.x, D.y, this.P.x, this.P.y) <= 7) this.fight = { t, foe: D };
        if (sq && (D === this.P || D.seen !== false)) sq.push([type === EV.SHOT ? "hit" : "miss", { w: t, in: t, ...this.sfxXZ(D, dx, dy, null, from[0], from[1]), kind: "shot", onHero: D === this.P, mat: this.sfxMat(D), D }]);
        const el = type === EV.SHOT ? this.rayFx() : 0;   // what the beam is made of (0040): it gets onto them (elemHit)
        if (type === EV.SHOT && el === 5) { D.deathRay = t; if (D === this.P) { this.heroStruck = true; hitStop(.08); } else hitStop(.06); lastAgr = "shot"; continue; }   // a death ray: no knock; if it kills, deathRayFx
        if (type === EV.SHOT && el) this.elemHit(D, el, [from[0] + .5, from[1] + .5], t);
        if (type === EV.SHOT && !el) { const mb = this.missileBlow(dx, dy); if (mb) this.bleed(D, mb, t, from[0], from[1], 1.6); }   // (blood carried on along its flight)
        if (type === EV.SHOT) { D.hurtT = t; this.knock(D, from[0], from[1], .14, t - IMPACT); if (D === this.P) { this.heroStruck = true; hitStop(.06); this.heroHitQ = { at: t, ax: from[0] + .5, az: from[1] + .5 }; } else hitStop(.04); }
        else this.dodge(D, from[0], from[1], t - IMPACT * .6);
        lastAgr = "shot"; continue;
      }
      if (type === EV.CAST) {   // a spell (0017): gathered and loosed, in turn like a blow
        const A = this.entFor(aid, ax, ay); if (!A) continue;
        const key = aid === 0 ? "hero" : "m" + aid;
        if (lastAgr !== null) at += key !== lastAgr ? Math.max(.2 * f, lastDur * .7) : lastDur * .62;
        lastAgr = key;
        const mo = style === CAST.CURSE ? "point" : A === this.P ? "hcast" : "cast", sk = (A === this.P ? 1 : SIZE_K[A.size ?? 2] || 1) * f;
        const imp = impactOf(mo) * sk; lastDur = durOf(mo) * sk; lastImp = imp;
        const T = A === this.P ? null : this.P;
        this.lunge(A, T ? T.x : A.x + Math.sin(A.face || 0), T ? T.y : A.y + Math.cos(A.face || 0), at, mo, 0).ts = sk;
        if (T && cheb(A.x, A.y, T.x, T.y) <= 7) this.fight = { t: at, foe: A };
        if (style !== CAST.CURSE) this.castFx(A, style, at, imp);
        continue;
      }
      /* a wand (0022). Zapped: the zapper points it, and a few pale motes leave its tip. An immediate wand's beam
         is never drawn (NetHack doesn't), but where NetHack lets you see it take (slowed, sped up, turned, sent
         away), the one it took on is wrapped in the same pale motes as any magic. */
      if (type === EV.WAND) {
        if (style === WAND.ZAP) {
          const A = this.entFor(aid, ax, ay); if (!A) continue;
          const key = aid === 0 ? "hero" : "m" + aid;
          if (lastAgr !== null && key !== lastAgr) at += Math.max(.2 * f, lastDur * .7);
          lastAgr = key; lastDur = .3 * f;
          const tx = dx === A.x && dy === A.y ? A.x + Math.sin(A.face || 0) : dx, ty = dx === A.x && dy === A.y ? A.y + Math.cos(A.face || 0) : dy;
          this.lunge(A, tx, ty, at).small = true;
          const L = Math.hypot(tx - A.x, ty - A.y) || 1, ux_ = (tx - A.x) / L, uz_ = (ty - A.y) / L;
          this.later(at + .12, () => { const x = A.dx + ux_ * .38, z = A.dz + uz_ * .38; this.sparkle(x, .45, z, 7, "spray", .2); this.flash(x, .45, z, "#e6eaf5", .5, .2, .45); });
        } else {
          const D = this.entFor(did, dx, dy), w0 = Math.max(t, at + .2);
          const x = D && D !== this.P ? D.dx : dx + .5, z = D && D !== this.P ? D.dz : dy + .5;
          this.later(w0, () => { this.sparkle(x, .35, z, 18, "rise", .4); this.flash(x, .45, z, "#e6eaf5", 1, .45, .6); });
          this.later(w0 + .12, () => this.sparkle(x, .35, z, 8, "rise", .3));
        }
        continue;
      }
      if (type === EV.MAGIC) {  // a magical trap goes off under someone (0017): where the trap is
        const D = this.entFor(did, dx, dy);
        this.trapFx(dx, dy, style, D, Math.max(t, at - .05));
        continue;
      }
      if (type === EV.DIE) {
        const D = this.entFor(did, dx, dy); if (D && D !== this.P) D.dying = at;
        if (D && D !== this.P && D.deathRay !== undefined && t - D.deathRay < 1.5) {   // the death ray took it: it drops where it stands, or (disintegrated) goes to dust
          const dust = (this.port?.messages || []).slice(-4).some((m) => / (?:is disintegrated|disintegrates)/.test(m.text || ""));
          D.dying = t; this.deathRayFx(D, dust, t);
        }
        if (sq && D && D !== this.P) {   // the blow that killed it becomes the kill; the hero's lands heaviest
          const big = (D.baseScale || 1) >= 1.25, last = [...sq].reverse().find((s) => s[0] === "hit" && s[1].D === D);
          if (last) { last[0] = "kill"; Object.assign(last[1], { big, byHero: last[1].byHero, hold: big ? .26 : .16 }); }
          else sq.push(["kill", { w: at, in: lastAgr === "shot" ? t : at, ...this.sfxXZ(D, dx, dy), big, byHero: false, mat: this.sfxMat(D) }]);
        }
        if (D && D !== this.P && D.pet) this.grieve(D, at);
        if (lastAgr === "hero") {   // your kill lands heavier; a big one holds, and the camera breathes in
          const big = D && (D.baseScale || 1) >= 1.25;
          this.stopAt(at + lastImp, big ? .26 : .16); this.punch = { t: at + lastImp, k: big ? 1 : .55, x: D ? D.dx : null, z: D ? D.dz : null };
        }
        if (lastAgr === "shot" && D && D !== this.P) D.dying = t;
        continue;
      }
      /* each blow is its own motion (motions.js): a bite snaps, a sword is wound up and swept. The next
         attacker waits for most of it; the same attacker's next blow (claw, claw, bite) follows on. */
      const key = aid === 0 ? "hero" : aid > 0 ? "m" + aid : "at" + ax + "," + ay;
      /* the same attacker's next blow (claw, claw, bite) is a combo: it winds up from where the last one's
         follow-through left it, just after that one landed. Another attacker waits for most of the last blow */
      if (lastAgr !== null) at += key !== lastAgr ? Math.max(.2 * f, lastDur * .58) : lastImp + .08 * f;
      blowN = key === lastAgr ? blowN + 1 : 0;   // a monster's second claw comes from the other side
      lastAgr = key;
      const A = this.entFor(aid, ax, ay), D = this.entFor(did, dx, dy);
      lastA = A; lastD = D;
      let imp = IMPACT, burst = false;
      const inner = this.swal && A === this.P && !D && dx === this.P.x && dy === this.P.y;   // swallowed, you strike what's round you
      const [ox, oy] = inner ? this.innerDir() : [0, 0];
      let mo = "lunge";
      const heal = type === EV.HIT && A && D === this.P && A !== this.P && this.nurseHeals(A);   // a nurse's touch that heals: a quick pat, not a blow
      if (A) {
        const hero = A === this.P, sk = (hero ? 1 : SIZE_K[A.size ?? 2] || 1) * f;
        mo = heal ? "touch" : hero ? heroMotion(style) : forBody(monMotion(style), A.parts, A.type);
        /* a creature of the dark (dwellers.js "dread") opening on you: sometimes it goes quite still first, its
           head cocking over and its eyes brightening, then strikes too fast (motions.js, the beats) */
        const fz = !heal && !hero && !A.pet && A.parts?.tilt && blowN === 0 && D === this.P && !reduceMotion && Math.random() < .55 ? .16 : 0;
        const prev = blowN > 0 && !heal ? A.lastBlow : null, o = prev || fz ? { chain: !!prev, fz, fast: !!fz } : null;
        if (prev) o.from = poseAt(prev.motion, (at - prev.t0) / (prev.ts || 1), prev.o);
        imp = impactOf(mo, o) * sk; lastDur = durOf(mo, o) * sk;
        const L = this.lunge(A, dx + ox, dy + oy, at, mo, hero ? this.heroSide(mo, heroN++) : blowN, o); L.ts = sk; A.lastBlow = L;
        if (mo === "burst") { burst = true; A.burstAt = at + imp; this.later(at + imp, () => this.burstFx(A)); }
      } else lastDur = .2;
      lastImp = imp;
      if (inner) {
        const L = Math.hypot(ox, oy) || 1, hit = type === EV.HIT, sw = this.swal; sw.struck = at + imp;
        this.later(at + imp, () => { sw.dent = { t: now(), x: ox / L, z: oy / L, k: hit ? 1 : .3 }; if (hit) this.innerBits(ox / L, oy / L); });
        if (hit) this.stopAt(at + imp, .065 * f);
      }
      if (sq && A === this.P && D) this.heroSwung = true;   // air and tap: this command's sound is the blow (sound.js strike), not a tap
      if (heal) { this.tendAt = Math.max(this.tendAt || 0, at + imp); continue; }   // no knock, no blood, no hit-stop, no blow's sound; the healing shows when her hand lands (poll)
      if (sq && D && (A === this.P || D === this.P || D.seen !== false)) sq.push([type === EV.HIT ? "hit" : "miss", { w: at, in: at + imp, ...this.sfxXZ(D, dx, dy, A, ax, ay), kind: mo, onHero: D === this.P, byHero: A === this.P, mat: this.sfxMat(D), D }]);
      const hitAt = at + imp - IMPACT;   // knock() and dodge() count IMPACT on from the time they're given
      if (A === this.P && D) this.fight = { t: at, foe: D }; else if (D === this.P && A) this.fight = { t: at, foe: A };
      if (type === EV.HIT) {
        if (D) { D.hurtT = at + imp; this.knock(D, ax, ay, D === this.P ? (burst ? .2 : .12) : .16, hitAt); }
        if (D && !burst) { const fx = A ? A.x + .5 : ax + .5, fz = A ? A.y + .5 : ay + .5; this.later(at + imp, () => this.impactBits(D, mo, fx, fz)); }
        if (A && D && A !== D && !burst && !inner) this.bleed(D, mo, at + imp, A.x, A.y, 1, A);
        if (D === this.P) this.heroHitQ = { at: at + imp, ax: A ? A.x + .5 : ax + .5, az: A ? A.y + .5 : ay + .5 };
        if (D === this.P) { this.heroStruck = true; this.stopAt(at + imp, .08 * f); }
        else if (A === this.P) this.stopAt(at + imp, .065 * f);
      } else if (D && !burst) this.dodge(D, ax, ay, hitAt);
    }
    this.evCursor = at + Math.max(.12, lastDur * .5);
    if (sq) { const hp = this.hp / Math.max(1, this.hpmax || 1); for (const [fn, o] of sq) { o.w = this.sfxIn(o.w); o.in = this.sfxIn(o.in); o.hp = hp; delete o.D; this.sfx[fn](o); } }
    return n;
  }
  /* a nurse heals when you come to her bare (uhitm.c mhitm_ad_heal), and says so: "(I hope you don't mind.)". One
     message per touch, so two nurses in one exchange each take their own */
  nurseHeals(A) {
    if (MONS[this.speciesOf(A.glyph)]?.[0] !== "nurse") return false;
    const port = this.port; if (!port) return false;
    const m = [...(port.history || []).slice(-8), ...(port.messages || [])].find((q) => !q.tended && /hits!\s+\(I hope you don't mind\.\)/.test(q.text || ""));
    if (!m) return false;
    m.tended = true; return true;
  }
  /* sound: how many real seconds until world time v, counting the hit-stops waiting before it */
  sfxIn(v) {
    const t = now(); let d = v - t;
    if (!reduceMotion) { for (const s of this.stops || []) if (s.at < v - 1e-3 && s.at >= t - 1e-3) d += s.d; d += Math.max(0, _sEnd - realT()); }
    return Math.max(0, d);
  }
  /* where a blow is heard, from the hero: on the one struck, or (when that's the hero) where it came from */
  sfxXZ(D, x, y, A, ax, ay) {
    const P = this.P;
    if (D === P) return A && A !== P ? { x: A.dx - P.dx, z: A.dz - P.dz } : ax != null ? { x: ax + .5 - P.dx, z: ay + .5 - P.dz } : { x: 0, z: 0 };
    return D ? { x: D.dx - P.dx, z: D.dz - P.dz } : { x: x + .5 - P.dx, z: y + .5 - P.dz };
  }
  sfxSq(i) { return this.sfxXZ(null, i % W, Math.floor(i / W)); }
  /* the square the hero is acting on: the direction just given, else the shut door (or sink) beside them */
  sfxTgt(want) {
    const P = this.P, D = { 1: [-1, 1], 2: [0, 1], 3: [1, 1], 4: [-1, 0], 6: [1, 0], 7: [-1, -1], 8: [0, -1], 9: [1, -1], h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] };
    const d = this.lastDir && now() - this.lastDir.t < 8 ? D[this.lastDir.k] : null;
    if (d) return { x: P.x + d[0], y: P.y + d[1] };
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = P.x + dx, y = P.y + dy; if (x >= 0 && y >= 0 && x < W && y < H && want(idx(x, y))) return { x, y }; }
    return { x: P.x, y: P.y };
  }
  /* sounds NetHack tells of in its messages: doors that don't give, the sink kicked, and what you hear out of sight */
  sfxNews(s) {
    const S = this.sfx; if (!S || !this.P) return;
    const door = (i) => this.cls[i] === K.DOOR, sink = (i) => this.cls[i] === K.FEAT && this.typ[i] === TYP.SINK;
    const at = (w) => { const q = this.sfxTgt(w); return this.sfxXZ(null, q.x, q.y); };
    let m;
    if (/^This door is locked\.$/.test(s)) S.door("locked", at(door));
    else if (/^The door resists!$/.test(s)) S.door("stuck", at(door));
    else if (/^(?:Whamm+|Thwack)!!$/i.test(s)) { const q = at(door), w0 = this.kickImpAt; if (w0 > now()) this.later(w0, () => S.door("kick", q)); else S.door("kick", q); }   // (with the foot: acts.js kickFx)
    else if (/^Klunk!  The pipes vibrate noisily\.$/.test(s)) S.sink("pipes", at(sink));
    else if (/^Klunk!$/.test(s) && this.lastDir && now() - this.lastDir.t < 8) S.sink("klunk", at(sink));
    else if (/^Flupp!|ooze gushes up from the drain!$/.test(s)) S.sink("gush", at(sink));
    else if ((m = /^You hear a door (unlock and open|open|crash open)\.$/.exec(s))) S.heard(m[1] === "crash open" ? "crash" : "door");
    else if (/^You hear bubbling water\.$/.test(s)) S.heard("bubbling");
    else if (/^You hear a slow drip\.$/.test(s)) S.heard("drip");
    else if (/^You hear a gurgling noise\.$/.test(s)) S.heard("gurgle");
    else if (/^You hear clanking from the pipes/.test(s)) S.heard("pipes");
    else if (/^You hear (?:crashing rock|the sound of digging|digging)/.test(s)) S.heard("dig");
    else if (/^You hear the chime of a cash register\.$/.test(s)) S.heard("register");
    // locks, boxes, armour, setting things down, traps (generated sounds, sound.js SMP)
    else if (/^You succeed in (?:unlocking|locking|forcing the lock)/.test(s)) S.act("unlock");
    else if (/turns out to be locked\.$/.test(s)) S.door("locked", { x: 0, z: .1 });
    else if (/loot it\? \[ynq\] \(q\) y$/.test(s) || /^You carefully open /.test(s)) S.act("chest");
    else if (/^What do you want to (?:wear|put on|take off|remove)\? .* [a-zA-Z]$/.test(s)) S.act("wear");
    else if (/bear trap closes on your /.test(s)) S.act("beartrap");
    else if (/^(?:A trap door opens up under you|There's a gaping hole under you)!$/.test(s)) S.act("trapdoor");
    // things in the hands, from the messages: what you pick up ("f - a dagger.", "$ - 12 gold pieces."), gold
    // dropped, and the answer to "What do you want to drink/eat?" (or "...drink from it? / eat it?" answered y)
    else if (/^(?:You have (?:a little|much) trouble lifting )?\$ - \d+ gold pieces?/.test(s) || /^You drop \d+ gold pieces?\.$/.test(s)) S.act("coins");
    else if (/^(?:You have (?:a little|much) trouble lifting )?[a-zA-Z] - .+\.$/.test(s) && !this.port?.prompt) S.act("pickup");
    else if (/^You drop /.test(s) || / lands? on the altar\.$/.test(s) || / hits? the altar\.$/.test(s)) S.act("drop");
    else if (/^What do you want to (?:drink|quaff)\? .* [a-zA-Z]$/.test(s) || /drink from (?:it|the fountain)\? \[ynq\] \(n\) y$/.test(s)) S.act("quaff");
    else if (/^What do you want to eat\? .* [a-zA-Z]$/.test(s) || /; eat (?:it|one)\? \[ynq\] \(n\) y$/.test(s)) S.act("eat");
  }
  /* the nearest fountain you know of, for its burble: looked for twice a second, placed every frame */
  sfxFount(t) {
    const P = this.P; if (!P || !this.sfx) return;
    if (!(t < (this.fntT || 0))) {
      this.fntT = t + .5; let best = null, bd = 13;
      for (let y = Math.max(0, P.y - 12); y <= Math.min(H - 1, P.y + 12); y++) for (let x = Math.max(0, P.x - 12); x <= Math.min(W - 1, P.x + 12); x++) {
        if (this.cls[idx(x, y)] !== K.FOUNT) continue; const dd = Math.hypot(x - P.x, y - P.y); if (dd < bd) { bd = dd; best = [x, y]; }
      }
      this.fntSq = best;
    }
    const f = this.fntSq;
    this.sfx.fountain(f && !this.trans ? { ...this.sfxXZ(null, f[0], f[1]), see: !!this.visNow[idx(f[0], f[1])] } : null);
  }
  /* footsteps from the feet you see: the walk cycle (gear.js pegIdle, e.wph) plants a foot every half stride,
     about 5 a second however fast the squares go. Setting off is a step at once. A plant along the way waits a
     moment to see the walk go on, so a single tap is one step, not a step and a flam. */
  heroFeet(e, t) {
    if (!this.sfx) return;
    const mv = !!e.anim && !noStep(e.cond) && !this.trans && !this.grave;
    if (mv && !this.footMv) e.wph = Math.round((e.wph || 0) / Math.PI) * Math.PI + 1e-6;   // set off from a planted foot: the stride starts here (sin 0, so the feet don't jump)
    const k = Math.floor((e.wph || 0) / Math.PI);
    if (mv && !this.footMv) this.footFall(e, t);
    else if (mv && k !== this.footK) this.footPend = t + .03;
    if (this.footPend && t >= this.footPend) { if (mv) this.footFall(e, t); this.footPend = 0; }
    this.footK = k; this.footMv = mv;
  }
  footFall(e, t) { if (t - (this.footT || -9) < .12) return; this.footT = t; this.sfx.step(this.surfAt(e.x, e.y), 0); }
  /* what a blow lands on, for its sound: the species' body (MONS name and flags), or the hero's own body armour */
  sfxMat(D) {
    if (!D) return "flesh";
    if (D === this.P) { const s = this.gear?.suit || ""; return /crystal/.test(s) ? "stone" : /plate|mail|mithril|scale|splint|banded|tanko|dou\b/.test(s) ? "metal" : /leather|jacket/.test(s) ? "leather" : "flesh"; }
    const m = MONS[this.speciesOf(D.glyph)] || [], n = m[0] || "", f = m[3] || "", c = m[1];
    if (/\b(iron|gold) golem/.test(n)) return "metal";
    if (/stone golem|glass golem|clay golem|gargoyle|xorn|earth elemental/.test(n)) return "stone";
    if (/wood golem/.test(n)) return "wood";
    if (/leather golem/.test(n)) return "leather";
    if (/paper golem|rope golem|straw golem/.test(n)) return "soft";
    if (/skeleton/.test(n)) return "bone";
    if (/UNSOLID/.test(f)) return "air";
    if (/AMORPHOUS/.test(f) || c === "P" || c === "j" || c === "b") return "goo";
    if (c === "a" || c === "s" || c === "x") return "chitin";
    return "flesh";
  }
  /* what the hero walks on, for the footsteps */
  surfAt(x, y) {
    const i = idx(x, y), k = this.cls[i], mines = /Mines/.test(this.where?.dname || "");
    if (k === K.DOOR) return "wood";
    if (k === K.ICE) return "ice";
    if (this.soko) return "gravel";
    if (this.town && this.town[i]) return "cobble";
    if (k === K.CORR) return mines ? "rubble" : "dirt";
    return mines ? "rubble" : "stone";
  }
  /* how open the known map is around a square: 0 in a corridor, 1 in a great hall (the reverb) */
  openAt(x, y) {
    let n = 0, m = 0;
    for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      m++; const k = this.cls[idx(X, Y)]; if (k !== K.WALL && k !== K.STONE && k !== 255) n++;
    }
    return Math.max(0, Math.min(1, (n / Math.max(1, m) - .1) / .6));
  }
  /* who the engine means: 0 is the hero, a positive id is a monster we know; -1 is one the hero can't spot */
  entFor(id, x, y) {
    if (id === 0) return this.P;
    if (id > 0) return this.ents.find((e) => e.mid === id && !e.dead) || null;
    return null;
  }
  /* a blow (or a nudge) from time at. A blow that starts while another of this one's is still to come or playing
     follows it (updateEnt moves on to it), rather than replacing it: before, a claw-claw-bite showed only the bite */
  lunge(e, tx, ty, at, motion, side, o) {
    const L = { dx: tx - e.x, dz: ty - e.y, t0: at, motion, side: side || 0, o: o || null };
    let c = e.lunge;
    if (c && c.motion && motion && c.t0 < at) { while (c.next) c = c.next; c.next = L; } else e.lunge = L;
    if (tx !== e.x || ty !== e.y) e.faceT = Math.atan2(tx - e.x, ty - e.y);
    return L;
  }
  /* a dog's, a pony's quiet: like the kitten's, it sits (a pony rests a hind leg) when you've stood still a while and lies
     down after longer (only beside you), looks up at what you face, and lifts its head at a threat */
  petRest(e, dt, t) {
    const P = this.P, p = e.parts, I = e.inner, base = e.baseScale || 1;
    const pose = e.foe || !e.pet ? 0 : e.rest >= 3 ? 2 : e.rest >= 1 ? 1 : 0;
    e.poseK = (e.poseK || 0) + (pose - (e.poseK || 0)) * Math.min(1, dt * (pose ? 3 : 8));   // up at once when it has to go
    const K = e.poseK < .004 && !pose ? 0 : e.poseK, ez = (k) => k * k * (3 - 2 * k), sit = ez(Math.min(1, K)), lie = ez(Math.max(0, K - 1));
    I.scale.set(base, base * (1 + .015 * Math.sin(t * (lie > .5 ? 1.5 : 2.6) + e.phase)), base);
    I.rotation.x = 0; I.position.y = I.position.z = 0;
    if (K > 0) { restBeast(e, sit, lie, pose ? 1 : Math.min(1, K * 2)); e.rested = true; }
    else if (e.rested) { e.rested = false; for (const l of p.legs || []) if (l.userData.mid) l.userData.mid.rotation.x = 0; }
    if (p.head) {
      let hy = 0, hx = 0;
      const tg = e.foe || (!e.anim && t - P.lastMoveT > .7 && cheb(e.x, e.y, P.x, P.y) <= 2 ? P : null);
      if (tg && lie < .5) { let a = Math.atan2(tg.dx - e.dx, tg.dz - e.dz) - e.face; a = Math.atan2(Math.sin(a), Math.cos(a)); hy = Math.max(-1, Math.min(1, a)); hx = e.foe ? -.15 : -.35; }
      if (lie > .5) hx = .25;   // chin down
      e.hy = (e.hy || 0) + (hy - (e.hy || 0)) * Math.min(1, dt * 5); e.hx = (e.hx || 0) + (hx - (e.hx || 0)) * Math.min(1, dt * 4);
      p.head.rotation.x += e.hx; p.head.rotation.y = e.hy;
    }
    if (p.tail) p.tail.rotation.y *= 1 - .7 * lie;
    e.eyesClosed = lie > .8;
  }
  /* a cat's mood (beasts.js catHead): a small one threatened (a pet with a foe near, a stray closing on you) puts its
     ears back, arches and fluffs its tail out, as the first kitten did; a big cat lays its ears back and lowers its
     head. Now and then an ear flicks. The displacer beast's tentacles weave over its back. */
  catMood(e, dt, t) {
    const p = e.parts, want = e.pet ? (e.foe ? 1 : 0) : (e.alert || 0);
    e.alarmK = (e.alarmK || 0) + (want - (e.alarmK || 0)) * Math.min(1, dt * 6);
    const al = e.alarmK, fl = reduceMotion ? 0 : Math.max(0, Math.sin(t * .9 + e.phase * 3) - .96) * 25;   // a flick, for a moment every few seconds
    if (p.ears) p.ears.forEach((er, q) => { er.rotation.x = -.95 * al; er.rotation.y = (q ? 1 : -1) * (.55 * al + (q === (e.phase > 3 ? 1 : 0) ? .5 * fl : 0)); });
    if (!p.bigCat) {
      if (p.body) p.body.scale.y = 1 + .14 * al;
      if (p.tail) { p.tail.scale.set(1 + 1.2 * al, 1, 1 + 1.2 * al); p.tail.rotation.x -= .35 * al; }
    } else if (p.neck) p.neck.rotation.x += .3 * al;
    if (p.tents && !reduceMotion) p.tents.forEach((g, q) => { g.rotation.x = Math.sin(t * 1.3 + q * 2.1 + e.phase) * .22; g.rotation.y = Math.sin(t * .9 + q * 1.3 + e.phase) * .25; });
  }
  /* which arm the hero strikes with: fists take turns when the other hand is free; with two weapons
     the second blow of a turn is the off hand's */
  heroSide(mo, n) {
    const p = this.P.parts;
    if (mo === "punch") return (this.punchSide = p.hangs?.[1] ? 1 - (this.punchSide || 0) : 0);
    return n % 2 === 1 && p.offWep ? 1 : 0;
  }
  /* struck: shoved back, and the body snaps over and springs back (flinchAt); missed: a smaller step aside, and it
     ducks the blow. Big things give less */
  knock(e, fx, fy, amt, at) { const dx = e.x - fx, dz = e.y - fy, L = Math.hypot(dx, dz) || 1; e.kick = { x: dx / L * amt, z: dz / L * amt, t0: at + IMPACT }; e.flinch = { x: dx / L, z: dz / L, k: (e === this.P ? .16 : .24) / Math.sqrt(e.baseScale || 1), t0: at + IMPACT }; }
  dodge(e, fx, fy, at) { const dx = e.x - fx, dz = e.y - fy, L = Math.hypot(dx, dz) || 1, sd = Math.random() < .5 ? -1 : 1; e.kick = { x: -dz / L * .1 * sd, z: dx / L * .1 * sd, t0: at + IMPACT * .6 }; e.flinch = { x: -dz / L * sd, z: dx / L * sd, k: .2 / Math.sqrt(e.baseScale || 1), duck: true, t0: at + IMPACT * .6 }; }
  stopAt(at, d) { (this.stops ||= []).push({ at, d }); }
  clock() { return now(); }
  slowmo(k = 1) { setRate(k); }   // (looking at a motion frame by frame: sdnethack.world.slowmo(.2))
  propAt(x, y) { return inb(x, y) ? this.props.get(idx(x, y)) || null : null; }
  later(at, fn) { (this.timed ||= []).push({ at, fn }); }
  /* a blow that landed, and was seen to land: drops thrown off the one hit, the way the blow went (from the square
     (fx, fy) it came from) and in the pattern of what did it (blood.js launches), flying as fight bits; each
     leaves its own mark where it comes down (splat), so the stain is the spray itself. Anyone's blows: the hero's,
     a monster's on the hero or on another, an arrow's or a rock's (far: a missile carries its drops on further
     along its flight). What bleeds is NetHack's own has_blood (the hero by the form they're in). Hallucinating,
     what was hit isn't known: blood, any colour (uStain). Blind, nothing. A drop that meets a wall is gone (for now) */
  bleed(D, mo, at, fx, fy, far = 1, A = null) {
    if (this.heroCond?.blind || !D || !this.P || (D !== this.P && D.seen === false) || this.swal || NO_BLOOD.has(mo)) return;
    const hero = D === this.P, hallu = !!this.heroCond?.hallu;
    let k = 0, m = null;
    if (!hallu) {
      if (hero) { const c = this.port?.map?.[this.uy]?.[this.ux]; m = c && (c.flags & MG.HERO) ? MONS[this.speciesOf(c.glyph)] : null; k = bloodOf(m, "flesh"); }   // (the hero's armour isn't what bleeds)
      else { m = MONS[this.speciesOf(D.glyph)]; k = bloodOf(m, this.sfxMat(D)); }
    }
    if (k < 0) return;
    const pal = k === 2 ? gooPal(nhc(m?.[4] ?? 7)) : null;   // a jelly's, a blob's, a pudding's own colour
    let ux = D.x - fx, uz = D.y - fy; const L = Math.hypot(ux, uz);
    if (L < 1e-3) { const a = Math.random() * 6.283; ux = Math.cos(a); uz = Math.sin(a); } else { ux /= L; uz /= L; }
    const KS = .7 + .09 * Math.min(7, Math.max(0, D.size ?? 2));   // (the size of the one hit)
    /* a blade's cast-off goes the way the blade was moving as it struck: its tip, a moment before and at the blow */
    const sweep = A?.parts?.weapon && /^(slash|great|mslash|chop|whip)$/.test(mo);
    const tip = () => { const w = A.parts.weapon; w.updateWorldMatrix(true, false); return new THREE.Vector3(0, .45, 0).applyMatrix4(w.matrixWorld); };
    let t0 = null; if (sweep) this.later(at - .06, () => { t0 = tip(); });
    this.later(at, () => {
      let side = Math.random() < .5 ? 1 : -1;
      if (t0) { const t1 = tip(), d = (t1.x - t0.x) * -uz + (t1.z - t0.z) * ux; if (Math.abs(d) > 1e-3) side = Math.sign(d); }
      const R = Math.random, rec = this.stains.begin(k, pal), h = hero ? .5 : .2 + .24 * Math.min(1.6, D.baseScale || 1);
      const c = pal ? pal[0].map((v) => Math.pow(v / 255, 2.2) * 1.6) : k === 1 ? [.16, .15, .03] : [.12, .006, .005];   // (unlit: the bits' colour is what's seen)
      const ox = D.dx - ux * .12, oz = D.dz - uz * .12, goo = k === 2;
      const solid = (x, z) => this.isSolid(x, z);
      for (const [vx, vy, vz, r] of launches(goo ? "goo" : mo, ux, uz, side, KS, far)) {
        this.bitList.push({ x: ox + (R() - .5) * .1, y: h * (.65 + .35 * R()), z: oz + (R() - .5) * .1, vx, vy, vz, g: 9, drag: .5, life: 4, age: 0, c, add: false, sz: r > .05 ? 2 : 1,
          land: (b) => { const q = this.kAt(Math.floor(b.x), Math.floor(b.z)); if (q !== K.POOL && q !== K.LAVA) this.stains.splat(rec, b.x, b.z, b.vx, b.vy, b.vz, r, goo); },
          wall: (b, cx, cz, f, along, y, va, vn) => this.wallStains.wallSplat(rec, cx, cz, f, along, y, va, b.vy, vn, r, solid) });
      }
    });
  }
  /* what a missile that struck (dx, dy) does to the body: "thrust" (points: arrows, bolts, darts, daggers, spears,
     shuriken), "chop" (an axe), "smash" (rocks, gems, clubs, an iron ball, anything else that's a weapon), or null
     (a beam, venom, a potion, a pie: no blood). The flight that went through that square, the last such */
  missileBlow(dx, dy) {
    let f = null;
    for (let k = this.flights.length - 1; k >= 0 && !f; k--) if (this.flights[k].steps.some((q) => Math.abs(q[0] - dx) <= 1 && Math.abs(q[1] - dy) <= 1)) f = this.flights[k];
    f ||= this.flights[this.flights.length - 1];
    if (!f || f.kind !== "missile") return null;
    const o = f.sym - SYM_O;
    if (o === 13 || o === 14 || o === 15) return "smash";   // gem or rock, boulder, iron ball
    if (o !== 2) return null;
    const looks = this.looksOf(f.glyph);
    if (/axe/.test(looks)) return "chop";
    if (/arrow|bolt|dart|dagger|knife|stiletto|spear|javelin|shuriken|throwing star|\bya\b|trident|lance|athame|scalpel/.test(looks)) return "thrust";
    return "smash";
  }

  /* ---------------- fight bits ----------------
     A blow that lands throws a handful of one-pixel pieces, by what hit what (motions.js names): a blade strikes
     sparks, a blunt blow knocks out grit (and a little dust), teeth and claws throw dark flecks. Hits only, never
     misses, so in a crowd a hit reads at a glance. Gone in well under a second. Drawn with the dust motes: over
     the finished picture, snapped to its pixels, hidden behind what's nearer; grit and flecks take the light. */
  initBits() {
    const MAX = 400, du = this.dustMat.uniforms, mk = (add) => {
      const g = new THREE.BufferGeometry(), pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 4), sz = new Float32Array(MAX);
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute("aCol", new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute("aSz", new THREE.BufferAttribute(sz, 1).setUsage(THREE.DynamicDrawUsage));
      g.setDrawRange(0, 0);
      const m = new THREE.ShaderMaterial({
        uniforms: { uPx: du.uPx, uScr: du.uScr, uSub: du.uSub, tDepth: du.tDepth, uLamp: du.uLamp, uOn: du.uOn, uR: du.uR, uNight: du.uNight, uNightK: du.uNightK, tVis: du.tVis, uGrid: du.uGrid },
        vertexShader: `attribute vec4 aCol; attribute float aSz; uniform float uPx,uOn,uR,uNightK; uniform vec2 uScr,uGrid,uSub; uniform vec3 uLamp,uNight; uniform sampler2D tVis;
          varying vec4 vC; varying vec3 vN;
          void main(){
            vec3 w=position; float lit=1.0;
            ${add ? "" : `vec4 vv=texture2D(tVis,w.xz/uGrid);
            float lk=uOn*pow(clamp(1.0-distance(w,uLamp)/(uR+0.9),0.0,1.0),1.2), nk=uNightK*pow(clamp(1.0-distance(w,uNight)/3.0,0.0,1.0),1.5);
            lit=clamp(0.5+lk*1.2+nk*0.9+vv.a*vv.r*0.9,0.0,1.4);`}
            vC=vec4(aCol.rgb*lit,aCol.a);
            gl_PointSize=aCol.a>0.003?uPx*aSz:0.0;
            vec4 cp=projectionMatrix*viewMatrix*vec4(w,1.0);
            vec2 sp=(cp.xy/cp.w*0.5+0.5)*uScr; sp=mod(aSz,2.0)>0.5?(floor(sp/uPx)+0.5)*uPx:floor(sp/uPx+0.5)*uPx;
            vN=vec3(sp/uScr,cp.z/cp.w*0.5+0.5); sp-=uSub*uPx;
            gl_Position=vec4((sp/uScr*2.0-1.0)*cp.w,cp.z,cp.w);
          }`,
        fragmentShader: `uniform sampler2D tDepth; varying vec4 vC; varying vec3 vN;
          void main(){ if(vC.a<0.01) discard; if(vN.z>texture2D(tDepth,vN.xy).x+0.00002) discard;
            ${add ? "gl_FragColor=vec4(pow(vC.rgb*vC.a,vec3(1.0/2.2)),1.0);" : "gl_FragColor=vec4(pow(vC.rgb,vec3(1.0/2.2)),vC.a);"} }`,
        depthTest: false, depthWrite: false, transparent: true, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const pts = new THREE.Points(g, m); pts.frustumCulled = false; this.dustScene.add(pts);
      return { pos, col, sz, g, MAX };
    };
    this.bitsAdd = mk(true); this.bitsNorm = mk(false); this.bitList = [];
  }
  impactBits(D, mo, fx, fz) {
    const SPARK = ["slash", "great", "thrust", "chop", "reach", "mslash", "mthrust"], GRIT = ["smash", "flail", "staff", "bash", "punch", "kick", "mkick", "msmash", "butt", "hug", "slam"], FLECK = ["bite", "claw", "sting", "tent", "whip", "pounce", "peck", "rear", "coil"];
    const kind = SPARK.includes(mo) ? 0 : GRIT.includes(mo) ? 1 : FLECK.includes(mo) ? 2 : -1;
    if (kind < 0 || !D) return;
    let dx = D.dx - fx, dz = D.dz - fz; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const h = D === this.P ? .5 : .2 + .24 * Math.min(1.6, D.baseScale || 1), cx = D.dx - dx * .2, cz = D.dz - dz * .2, base = Math.atan2(dz, dx), R = Math.random;
    const n = kind === 0 ? 8 + (R() * 5 | 0) : kind === 1 ? 10 + (R() * 6 | 0) : 7 + (R() * 4 | 0);
    if (kind === 0) this.bitList.push({ x: cx, y: h, z: cz, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, life: .09, age: 0, c: [2.2, 2.1, 1.9], add: true, sz: 3 });   // the strike itself
    for (let k = 0; k < n; k++) {
      let a, sp, up, g, drag, life, c;
      if (kind === 0) { a = base + (R() < .5 ? 1 : -1) * (Math.PI / 2 + (R() - .5) * 1.4); sp = 1.8 + R() * 2.2; up = .8 + R() * 1.8; g = 5; drag = 2.5; life = .22 + R() * .25; c = [1.7, 1.6, 1.4]; }
      else if (kind === 1) { a = base + (R() - .5) * 2.6; sp = .6 + R() * 1.3; up = 1.2 + R() * 1.6; g = 7; drag = 1; life = .65 + R() * .4; const v = .55 + R() * .15; c = [v, v * .94, v * .86]; }
      else { a = base + (R() - .5) * 1.6; sp = .9 + R() * 1.4; up = .6 + R() * 1.2; g = 9; drag = 1; life = .6 + R() * .35; c = [.1, .08, .07]; }
      this.bitList.push({ x: cx, y: h, z: cz, vx: Math.cos(a) * sp, vy: up, vz: Math.sin(a) * sp, g, drag, life, age: 0, c, add: kind === 0, sz: kind === 0 && R() < .5 ? 1 : 2 });
    }
    if (kind === 1) this.puff(Math.floor(cx), Math.floor(cz), .35, 0);
    if (this.bitList.length > 600) this.bitList.splice(0, this.bitList.length - 600);
  }
  updateBits(dt) {
    const L = this.bitList; if (!L) return;
    let na = 0, nn = 0; const A = this.bitsAdd, B = this.bitsNorm;
    for (let i = L.length - 1; i >= 0; i--) {
      const b = L[i]; b.age += dt;
      if (b.age >= b.life) { L.splice(i, 1); continue; }
      const dr = Math.max(0, 1 - b.drag * dt); b.vx *= dr; b.vz *= dr; b.vy = (b.vy - b.g * dt) * dr;
      const px = b.x, py = b.y, pz = b.z;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.land) {   // a drop of blood (bleed): into a wall (its mark there), or come down and left its mark
        const cx = Math.floor(b.x), cz = Math.floor(b.z);
        if (this.isSolid(cx, cz)) {
          /* which face it met: the first square side it crossed into a wall (blood.js wallFace's numbering) */
          const pcx = Math.floor(px), pcz = Math.floor(pz); let hit = null;
          if (cx !== pcx) { const xb = cx > pcx ? cx : cx + 1, t = (xb - px) / (b.x - px), zc = pz + (b.z - pz) * t, qz = Math.floor(zc);
            if (this.isSolid(cx, qz)) hit = { t, cx, cz: qz, f: cx > pcx ? 3 : 1, along: zc - qz, va: b.vz, vn: Math.abs(b.vx) }; }
          if (cz !== pcz) { const zb = cz > pcz ? cz : cz + 1, t = (zb - pz) / (b.z - pz), xc = px + (b.x - px) * t, qx = Math.floor(xc);
            if (this.isSolid(qx, cz) && (!hit || t < hit.t)) hit = { t, cx: qx, cz, f: cz > pcz ? 0 : 2, along: xc - qx, va: b.vx, vn: Math.abs(b.vz) }; }
          if (hit && b.wall) b.wall(b, hit.cx, hit.cz, hit.f, hit.along, py + (b.y - py) * hit.t, hit.va, hit.vn);
          L.splice(i, 1); continue;
        }
        if (this.kAt(cx, cz) === K.DOOR && this.doorState[idx(cx, cz)] === 2) { L.splice(i, 1); continue; }
        if (b.y <= .02) { b.land(b); L.splice(i, 1); continue; }
      }
      if (b.sw) { const an = b.sw * dt, ca = Math.cos(an), sa = Math.sin(an), ox = b.x - b.cx, oz = b.z - b.cz; b.x = b.cx + ox * ca - oz * sa; b.z = b.cz + ox * sa + oz * ca; }
      if (b.y < .015) { b.y = .015; b.vy *= -.25; b.vx *= .5; b.vz *= .5; }
      const k = b.age / b.life, al = (b.add ? (b.tw ? Math.min(1, k * 6) * (1 - k * k) : Math.pow(1 - k, 1.5)) : k < .6 ? 1 : 1 - (k - .6) / .4) * (b.tw ? .35 + .65 * Math.abs(Math.sin(b.age * b.tw + b.ph)) : 1);
      const T = b.add ? A : B, j = b.add ? na++ : nn++; if (j >= T.MAX) continue;
      T.pos[j * 3] = b.x; T.pos[j * 3 + 1] = b.y; T.pos[j * 3 + 2] = b.z;
      T.col[j * 4] = b.c[0]; T.col[j * 4 + 1] = b.c[1]; T.col[j * 4 + 2] = b.c[2]; T.col[j * 4 + 3] = al; T.sz[j] = b.sz || 2;
    }
    for (const [T, n] of [[A, na], [B, nn]]) { T.g.setDrawRange(0, Math.min(n, T.MAX)); if (n) { T.g.attributes.position.needsUpdate = true; T.g.attributes.aCol.needsUpdate = true; T.g.attributes.aSz.needsUpdate = true; } }
  }

  /* ---------------- magic (patch 0017) ----------------
     One look for everything magical, so it reads as magic wherever it turns up: pale motes that twinkle,
     and a soft pale light. Never a colour of their own (NetHack's colours are what mean something).
     A spell is gathered around the caster as it rises, and loosed: on its target (a spray), round itself
     (motes spiralling up), or into thin air. A fumbled one, "the air crackles", is a few motes popping and
     dying around the caster, with nothing gathered. A magical trap going off sends a column of motes up
     from its square (an anti-magic field draws them down into the floor instead). */
  sparkle(cx, cy, cz, n, mode, R0 = .5, big = false, col = null) {
    const L = this.bitList; if (!L) return;
    const R = Math.random, C = col || [1.45, 1.5, 1.72];
    for (let k = 0; k < n; k++) {
      const a = R() * Math.PI * 2, r = R0 * (.5 + .5 * R()), b = { c: C, add: true, sz: R() < (big ? .25 : .6) ? 1 : 2, age: 0, tw: 14 + R() * 18, ph: R() * 9, cx, cz, drag: 0, g: 0 };
      if (mode === "gather") Object.assign(b, { x: cx + Math.cos(a) * r, y: cy - .25 + R() * .6, z: cz + Math.sin(a) * r, life: .3 + R() * .2, sw: 4 + R() * 3 }), Object.assign(b, { vx: -Math.cos(a) * r / b.life * .9, vy: (cy + .1 - b.y) / b.life, vz: -Math.sin(a) * r / b.life * .9 });
      else if (mode === "spray") Object.assign(b, { x: cx, y: cy, z: cz, vx: Math.cos(a) * (.8 + R() * 1.6), vy: .3 + R() * 1.4, vz: Math.sin(a) * (.8 + R() * 1.6), drag: 3.2, g: -.4, life: .35 + R() * .45 });
      else if (mode === "rise") Object.assign(b, { x: cx + Math.cos(a) * r, y: .05 + R() * .4, z: cz + Math.sin(a) * r, vx: 0, vy: .6 + R() * .9, vz: 0, sw: (R() < .5 ? -1 : 1) * (2.5 + R() * 2), life: .55 + R() * .5 });
      else if (mode === "sink") Object.assign(b, { x: cx + Math.cos(a) * r, y: .5 + R() * .6, z: cz + Math.sin(a) * r, vx: -Math.cos(a) * r * 1.2, vy: -1 - R(), vz: -Math.sin(a) * r * 1.2, sw: 3, life: .45 + R() * .3 });
      else Object.assign(b, { x: cx + (R() - .5) * R0 * 2, y: cy + (R() - .5) * .5, z: cz + (R() - .5) * R0 * 2, vx: 0, vy: 0, vz: 0, life: .05 + R() * .1, sz: 1, tw: 0 });   // a crackle
      L.push(b);
    }
    if (L.length > 600) L.splice(0, L.length - 600);
  }
  flash(x, y, z, col, size, life, peak = 1) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blobTex(), color: this.C(col).multiplyScalar(1.6), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.position.set(x, y, z); sp.scale.setScalar(size); sp.renderOrder = 7; this.entRoot.add(sp);
    (this.flashes ||= []).push({ sp, t0: now(), life, size, peak });
  }
  updateFlashes(t) {
    if (!this.flashes?.length) return;
    this.flashes = this.flashes.filter((f) => {
      const k = (t - f.t0) / f.life;
      if (k >= 1) { this.entRoot.remove(f.sp); f.sp.material.dispose(); return false; }
      f.sp.material.opacity = f.peak * (k < .12 ? k / .12 : Math.pow(1 - (k - .12) / .88, 1.6));
      f.sp.scale.setScalar(f.size * (.8 + .4 * k)); return true;
    });
  }
  castFx(A, how, at, imp) {
    const hy = () => (A === this.P ? .62 : .12 + .4 * Math.min(1.6, A.baseScale || 1)) + (A.hop || 0);
    if (how === CAST.FIZZLE) {   // "the air crackles": it sputters and dies, nothing gathered
      for (let i = 0; i < 4; i++) this.later(at + imp * (.5 + i * .22), () => { this.sparkle(A.dx, hy(), A.dz, 3, "crackle", .4); if (i === 1) this.flash(A.dx, hy(), A.dz, "#dfe4f0", .5, .12, .5); });
      return;
    }
    this.later(at + imp * .15, () => this.sparkle(A.dx, hy(), A.dz, 12, "gather", .6));
    this.later(at + imp * .45, () => { this.sparkle(A.dx, hy(), A.dz, 8, "gather", .45); this.flash(A.dx, hy() + .15, A.dz, "#dfe4f0", .6, imp * .7, .35); });
    this.later(at + imp, () => {
      if (how === CAST.AT && A !== this.P) {
        const T = this.P; this.sparkle(T.dx, .55, T.dz, 18, "spray"); this.flash(T.dx, .5, T.dz, "#e6eaf5", 1.2, .45, .8);
      } else if (how === CAST.SELF) {
        this.sparkle(A.dx, hy(), A.dz, 22, "rise", .45); this.flash(A.dx, hy(), A.dz, "#e6eaf5", 1.1, .5, .7);
      } else {   // astray: loosed at nothing, a step in front of it
        const f = A.face || 0, x = A.dx + Math.sin(f) * .8, z = A.dz + Math.cos(f) * .8;
        this.sparkle(x, .5, z, 12, "spray"); this.flash(x, .5, z, "#e6eaf5", .8, .35, .5);
      }
    });
  }
  trapFx(x, y, ttyp, D, at) {
    const cx = x + .5, cz = y + .5, anti = ttyp === 21;
    this.later(at, () => {
      this.sparkle(cx, .3, cz, anti ? 26 : 40, anti ? "sink" : "rise", .5, true);
      this.flash(cx, anti ? .25 : .5, cz, "#e6eaf5", anti ? 1.2 : 1.9, anti ? .55 : .7, anti ? .7 : 1.25);
    });
    this.later(at + .15, () => this.sparkle(cx, .3, cz, anti ? 12 : 20, anti ? "sink" : "rise", .35, true));
  }
  /* a teleport (patch 0037): from (fx, fy) where it was seen go (fx -1: it wasn't), to (tx, ty) where it's seen
     arrive (tx -1: it isn't), from time at. It's drawn up into a thread and gone in a soft pale light, a ring of
     motes and a breath of haze; a few motes stay hanging where it stood, so you can tell what happened after it
     happened. Where it lands the motes gather first and it comes out of the air. The hero too. The same pale
     motes as any magic: no colour of its own. */
  teleport(fx, fy, fid, tx, ty, at) {
    let e = fid >= 0 ? this.entFor(fid, fx >= 0 ? fx : tx, fx >= 0 ? fy : ty) : null; if (e && e.leaving) e = null;   // (one already fading out of sight is another sighting)
    const isP = e === this.P;
    const hy = () => isP ? .55 : e ? .14 + .36 * Math.min(1.6, e.baseScale || 1) : .4;
    const seenGo = fx >= 0, seenCome = tx >= 0, out = seenGo ? at : null, inn = seenCome ? at + (seenGo ? TELE_GAP : .12) : null;
    if (seenGo) this.later(at + TELE_OUT * .7, () => this.poof(fx + .5, fy + .5, hy(), true));
    if (seenCome) this.later(inn - .12, () => this.poof(tx + .5, ty + .5, hy(), false));
    const lx = seenCome ? tx : null, ly = seenCome ? ty : null;   // where it lands (by the end of the turn it may have moved on: a fast pet)
    if (e && (seenGo || e.x !== tx || e.y !== ty)) e.tele = { ox: seenGo ? fx : null, oy: seenGo ? fy : null, out, in: inn, lx, ly };
    else if (seenCome && fid > 0) (this.telePend ||= []).push({ mid: fid, in: inn, lx, ly, t: now() });
  }
  poof(x, z, h, going) {
    const R = Math.random, L = this.bitList;
    if (going) {
      this.flash(x, h, z, "#e6eaf5", 1.5, .45, 1.1);
      if (L) for (let k = 0; k < 22; k++) {   // a ring thrown out flat, slowing to a hover
        const a = R() * Math.PI * 2, sp = 1.1 + R() * 1.1;
        L.push({ x, y: h * (.4 + R() * .9), z, vx: Math.cos(a) * sp, vy: (R() - .3) * .5, vz: Math.sin(a) * sp, drag: 4.5, g: -.15, life: .7 + R() * .5, age: 0, c: [1.45, 1.5, 1.72], add: true, sz: R() < .6 ? 1 : 2, tw: 14 + R() * 18, ph: R() * 9 });
      }
      this.puff(Math.floor(x), Math.floor(z), .75, 0);
    } else {
      this.sparkle(x, h, z, 16, "gather", .7);
      this.later(now() + .12, () => { this.flash(x, h, z, "#e6eaf5", 1.1, .4, .8); this.sparkle(x, h, z, 10, "spray", .25); });
      this.puff(Math.floor(x), Math.floor(z), .4, 0);
    }
    if (L) for (let k = 0; k < (going ? 26 : 12); k++) {   // and some stay a while, drifting up where it stood
      const a = R() * Math.PI * 2, r = .08 + R() * .32;
      L.push({ x: x + Math.cos(a) * r, y: .08 + R() * h * 1.6, z: z + Math.sin(a) * r, vx: 0, vy: .05 + R() * .14, vz: 0, drag: 0, g: 0, cx: x, cz: z, sw: (R() < .5 ? -1 : 1) * (.5 + R() * .8), life: 1.8 + R() * 1.6, age: 0, c: [1.75, 1.8, 2.05], add: true, sz: R() < .55 ? 1 : 2, tw: 5 + R() * 8, ph: R() * 9 });
    }
    if (L && L.length > 600) L.splice(0, L.length - 600);
  }
  /* a yellow light, a sphere: at its impact it's gone in a flash of its own colour, a spray, and a puff of dust */
  burstFx(A) {
    const col = A.col || "#ffffff", c = new THREE.Color(col), y = .3 + .25 * Math.min(1.6, A.baseScale || 1), R = Math.random;
    this.flash(A.dx, y, A.dz, col, 2.4, .5, 1.2);
    for (let k = 0; k < 26; k++) {
      const a = R() * Math.PI * 2, sp = 1.5 + R() * 2.5;
      this.bitList?.push({ x: A.dx, y, z: A.dz, vx: Math.cos(a) * sp, vy: (R() - .3) * 2.2, vz: Math.sin(a) * sp, g: 2, drag: 2.5, life: .25 + R() * .35, age: 0, c: [c.r * 1.8 + .3, c.g * 1.8 + .3, c.b * 1.8 + .3], add: true, sz: R() < .5 ? 1 : 2 });
    }
    this.puff(Math.floor(A.dx), Math.floor(A.dz), .5, 1);
    if (cheb(A.x, A.y, this.P.x, this.P.y) <= 1) hitStop(.06);
  }

  /* ---------------- resisting (patch 0039) ----------------
     NetHack flashes its shield effect over whoever shrugs something off (shieldeff: four frames in HI_ZAP).
     Here it's a shell round the body that the blow breaks over: struck where it came from, its front racing
     round to the far side in four pulses (NetHack's four frames), in NetHack's own shield blue; and what it
     was against (kind, 0039) does what it would do, outside the shell: fire splits round it and streams off
     behind, frost forms on the shell and drops, lightning crawls over it and into the floor, a death ray is
     swallowed, a reflection glints and goes back. The body doesn't flinch; it leans into it. kind: 0 magic,
     1 magic missile, 2 fire, 3 cold, 4 sleep, 5 death, 6 lightning, 7 poison, 8 acid, 9 reflected.
     src: where it came from, in world x, z (null: from above, a spell or a trap) */
  shieldFx(D, x, y, kind, at, src) {
    if (D && D.leaving) D = null;
    if (at > now() + .01) this.later(at, () => this.shieldNow(D, x, y, kind, src)); else this.shieldNow(D, x, y, kind, src);
  }
  shieldNow(e, x, y, kind, src) {
    const t = now(), R = Math.random, L = this.bitList, isP = e === this.P;
    // the shell: an ellipsoid round the body as it stands now (an unseen one: round its square)
    let cx = x + .5, cz = y + .5, cy = .36, rxz = .34, ry = .4;
    if (e) {
      const b = (this.shBox ||= new THREE.Box3()).setFromObject(e.inner || e.group);
      if (!b.isEmpty()) { const c = b.getCenter(this.shV ||= new THREE.Vector3()), sz = b.getSize(this.shS ||= new THREE.Vector3()); cy = c.y; ry = Math.min(1.5, Math.max(.28, sz.y * .62)); rxz = Math.min(.85, ry * 1.2, Math.max(.24, Math.max(sz.x, sz.z) * .58)); }   // round the body: a long tail or wide wings may reach out of it
      cx = e.dx; cz = e.dz;
    }
    let dx = 0, dy = 1, dz = 0;   // toward where it came from
    if (src) { const ux = src[0] - cx, uz = src[1] - cz, l = Math.hypot(ux, uz); if (l > .05) { dx = ux / l; dz = uz / l; dy = .12; const n = Math.hypot(dx, dy, dz); dx /= n; dy /= n; dz /= n; } }
    const px = cx + dx * rxz, py = cy + dy * ry, pz = cz + dz * rxz;   // where it strikes the shell
    const EL = { 0: [12, 3], 1: [12, 4], 2: [9, 8], 3: [15, 5], 4: [12, 3], 5: [0, 0], 6: [15, 7], 7: [11, 2], 8: [11, 3], 9: [15, 6] }[kind] || [12, 3];
    const tint = kind === 5 ? "#e8ecf6" : nhc(EL[0]), dur = kind === 9 ? .34 : kind === 0 || kind === 4 ? .5 : .6;
    // the shell itself
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uK: { value: kind === 0 || kind === 4 ? .6 : .85 }, uDir: { value: new THREE.Vector3(dx, dy, dz) }, uBase: { value: this.C(nhc(12)) }, uEl: { value: this.C(tint) } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vO;
        void main(){ vO=normalize(position); vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform float uT,uK; uniform vec3 uDir,uBase,uEl; varying vec3 vN; varying vec3 vV; varying vec3 vO;
        float h3(vec3 p){ return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453); }
        void main(){
          float ang=acos(clamp(dot(vO,normalize(uDir)),-1.0,1.0))/3.14159;   // 0 where it struck, 1 the far side
          float st=floor(uT*4.0), front=uT*1.3;
          float ring=smoothstep(front-.17,front,ang)*(1.0-smoothstep(front,front+.035,ang));
          float passed=1.0-smoothstep(front-.03,front,ang);
          float fres=pow(1.0-abs(dot(normalize(vN),normalize(vV))),2.2);
          float cell=.45+.55*h3(floor(vO*9.0)+st);   // facets that change with each of the four frames
          float pulse=.7+.3*cos(uT*4.0*6.2832);
          float hot=exp(-ang*ang*60.0)*pow(1.0-uT,2.0);
          float fade=1.0-smoothstep(.5,1.0,uT);
          float a=(ring*(1.2+cell)+passed*fres*cell*pulse*.35)*fade+hot*1.5;
          gl_FragColor=vec4(mix(uBase,uEl,clamp(hot*1.6+ring+.25,0.0,1.0))*a*uK,1.0);
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(this.shGeo ||= new THREE.SphereGeometry(1, 28, 18), mat);
    m.scale.set(rxz, ry, rxz); m.position.set(cx, cy, cz); m.renderOrder = 7; m.frustumCulled = false; this.entRoot.add(m);
    (this.shields ||= []).push({ m, e, oy: cy, t0: t, dur, rxz, ry });
    // its light on everything round it, and the strike's own flash
    const Lt = EL[1] && this.fxLights.find((q) => q.intensity === 0 && !(q.userData.busy > t));
    if (Lt) { Lt.userData.busy = t + dur + .1; Lt.color.copy(this.C(tint)); Lt.position.set(px + dx * .3, Math.max(.5, py), pz + dz * .3); Lt.distance = 4.5; (this.shLs ||= []).push({ L: Lt, t0: t, peak: EL[1], dur: dur * .9, flick: kind === 6 }); }
    if (kind !== 5) this.flash(px, py, pz, tint, kind === 9 ? .8 : 1, kind === 9 ? .2 : .32, kind === 9 ? 1.8 : .9);
    this.flash(px, py, pz, "#ffffff", .3, .1, 1);
    // the body stands its ground, leaning into it; the moment holds
    if (e) e.kick = { x: dx * .045, z: dz * .045, t0: t };
    hitStop(isP || rxz > .5 ? .09 : .06);
    this.shieldJuice(e, x, y, kind, tint, cx, cy, cz, rxz, ry, dx, dz, t);
    if (!L) return;
    const tan = () => { let a = R() - .5, b = R() - .5, c = R() - .5; const k = a * dx + b * dy + c * dz; a -= dx * k; b -= dy * k; c -= dz * k; const l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; };
    // a point on the shell within `spread` radians of where it struck, with its outward normal
    const onShell = (spread) => { const [a, b, c] = tan(), u = Math.sqrt(R()) * spread, k = Math.cos(u), q = Math.sin(u), nx = dx * k + a * q, ny = dy * k + b * q, nz = dz * k + c * q; return [cx + nx * rxz, cy + ny * ry, cz + nz * rxz, nx, ny, nz]; };
    // the way something flows over the shell from there: round it, away from where it came from
    const flow = (nx, ny, nz) => { let a = -dx, b = -dy, c = -dz; const k = a * nx + b * ny + c * nz; a -= nx * k; b -= ny * k; c -= nz * k; const l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; };
    const bit = (o) => L.push(Object.assign({ vx: 0, vy: 0, vz: 0, g: 0, drag: 0, age: 0, add: true, sz: 2 }, o));
    const C = (h, k = 1.8, a = .2) => { const c = this.C(h); return [c.r * k + a, c.g * k + a, c.b * k + a]; };
    const big = Math.min(2.2, Math.max(1, rxz / .34)), N = (n) => Math.round(n * big);   // a bigger body, more of it
    if (kind === 2) {   // fire: it pours over the side facing it, round the shell and off behind, licking upward; smoke and embers after
      const pour = (n) => { for (let k = 0; k < n; k++) { const [x0, y0, z0, nx, ny, nz] = onShell(1.7), [fa, fb, fc] = flow(nx, ny, nz), sp = 1.4 + R() * 1.6, hot = R() < .4;
        bit({ x: x0, y: y0, z: z0, vx: fa * sp + nx * .3, vy: fb * sp + .5, vz: fc * sp + nz * .3, g: -2.6, drag: 2.4, life: .28 + R() * .32, c: hot ? [1.55, 1.15, .5] : [1.35, .52, .13], sz: hot ? 2 : 3 }); } };
      pour(N(40)); this.later(t + .07, () => pour(N(34))); this.later(t + .15, () => pour(N(26)));
      this.later(t + .22, () => this.puff(x, y, .5, 0));   // smoke, in the air's own haze
      for (let k = 0; k < N(18); k++) { const [x0, y0, z0] = onShell(2.4); bit({ x: x0, y: y0, z: z0, vx: (R() - .5) * .4 - dx * .4, vy: .4 + R() * .6, vz: (R() - .5) * .4 - dz * .4, drag: .7, life: 1.0 + R() * 1.0, c: [1.5, .62, .15], sz: 1, tw: 8 + R() * 10, ph: R() * 9 }); }   // embers
    } else if (kind === 3) {   // cold: a crust of frost forms on the shell where it struck, hangs a moment and drops; shards; a breath of mist along the floor
      for (let k = 0; k < N(70); k++) { const [x0, y0, z0, nx, ny, nz] = onShell(1.6); bit({ x: x0 + nx * .02, y: y0 + ny * .02, z: z0 + nz * .02, vy: .04, g: .5 + R() * .6, drag: 2, life: .8 + R() * .7, c: R() < .5 ? [1.2, 1.35, 1.6] : [.8, .98, 1.35], sz: R() < .6 ? 1 : 2, tw: 16 + R() * 18, ph: R() * 9 }); }
      for (let k = 0; k < N(26); k++) { const [a, b, c] = tan(), sp = 2 + R() * 2.2; bit({ x: px, y: py, z: pz, vx: a * sp + dx * .9, vy: b * sp + 1, vz: c * sp + dz * .9, g: 8, drag: .8, life: .3 + R() * .3, c: [1.5, 1.6, 1.85], sz: R() < .5 ? 1 : 2 }); }
      this.puff(x, y, .6, 0);   // a breath of mist
    } else if (kind === 6) {   // lightning: arcs crawl over the shell and run down into the floor, flickering, four times
      const arcs = (n) => {
        for (let a = 0; a < n; a++) {
          let [qx, qy, qz] = onShell(.5);
          const [ta, , tc] = tan(), steps = 9 + (R() * 6 | 0);
          for (let s = 0; s < steps; s++) {   // over the shell, bending downward
            qx += ta * .07 + (R() - .5) * .07; qy += -.045 - R() * .04 + (R() - .5) * .04; qz += tc * .07 + (R() - .5) * .07;
            const l = Math.hypot((qx - cx) / rxz, (qy - cy) / ry, (qz - cz) / rxz) || 1; qx = cx + (qx - cx) / l; qy = cy + (qy - cy) / l; qz = cz + (qz - cz) / l;
            bit({ x: qx, y: qy, z: qz, life: .05 + R() * .06, c: [1.8, 1.8, 2.15], sz: s % 3 ? 1 : 2 });
            if (R() < .12) for (let b = 0, bx = qx, by = qy, bz = qz; b < 4; b++) { bx += (R() - .5) * .12; by -= R() * .06; bz += (R() - .5) * .12; bit({ x: bx, y: by, z: bz, life: .04 + R() * .04, c: [1.9, 2.0, 2.6], sz: 1 }); }   // a fork
          }
          for (let yy = qy; yy > .02; yy -= .045) bit({ x: qx + (R() - .5) * .06, y: yy, z: qz + (R() - .5) * .06, life: .04 + R() * .05, c: [2.3, 2.3, 2.8], sz: 1 });   // and down
          for (let k = 0; k < 5; k++) bit({ x: qx, y: .03, z: qz, vx: (R() - .5) * 2.6, vy: .8 + R() * 1.6, vz: (R() - .5) * 2.6, g: 9, drag: 1, life: .2 + R() * .25, c: [2.4, 2.2, 1.8], sz: 1 });
        }
      };
      arcs(N(6)); this.later(t + .07, () => arcs(N(4))); this.later(t + .16, () => { arcs(N(5)); this.flash(px, py, pz, tint, .8, .1, 1.1); }); this.later(t + .27, () => arcs(N(3)));
    } else if (kind === 5) {   // death (or disintegration): the dark is swallowed where it struck, then the shell rings white
      for (let k = 0; k < N(34); k++) { const [a, b, c] = tan(), r = .3 + R() * .55; bit({ x: px + a * r + dx * r * .7, y: py + b * r, z: pz + c * r + dz * r * .7, vx: -a * r * 3.4 - dx * r * 2.4, vy: -b * r * 3.4, vz: -c * r * 3.4 - dz * r * 2.4, drag: 1.4, life: .27 + R() * .08, c: [.008, .008, .012], add: false, sz: R() < .4 ? 3 : 2 }); }
      this.later(t + .25, () => { this.flash(px, py, pz, "#e8ecf6", 1.3, .3, 1.5); for (let k = 0; k < N(26); k++) { const [a, b, c] = tan(), sp = 1.5 + R() * 1.2; bit({ x: px, y: py, z: pz, vx: a * sp, vy: b * sp, vz: c * sp, drag: 3, life: .3 + R() * .35, c: [2.1, 2.15, 2.4], sz: R() < .5 ? 1 : 2 }); } });
    } else if (kind === 7) {   // poison gas: a yellow breath that parts round it and blows away
      for (let k = 0; k < N(22); k++) { const [x0, y0, z0, nx, ny, nz] = onShell(1.5), [fa, fb, fc] = flow(nx, ny, nz), sp = .6 + R() * .9; bit({ x: x0, y: y0, z: z0, vx: fa * sp + nx * .2, vy: fb * sp * .5 + .1, vz: fc * sp + nz * .2, drag: 1.3, life: .5 + R() * .5, c: C(tint, .7, 0), add: false, sz: R() < .6 ? 1 : 2 }); }
      this.puff(x, y, .8, 0);
    } else if (kind === 8) {   // acid: splashes off the shell in drops that fall, and hiss where they land
      for (let k = 0; k < N(22); k++) { const [a, b, c] = tan(), sp = 1 + R() * 1.6; bit({ x: px, y: py, z: pz, vx: a * sp + dx * 1, vy: b * sp + 1.1, vz: c * sp + dz * 1, g: 8, drag: .5, life: .45 + R() * .35, c: C(tint, 1.0, 0), add: false, sz: R() < .7 ? 1 : 2 }); }
      this.later(t + .35, () => this.puff(x, y, .35, 0));
    } else if (kind === 9) {   // reflected: a hard star of a glint, and a spray going back the way it came
      for (let r = 0; r < 4; r++) { const an = r * Math.PI / 4 + .3, ex = Math.cos(an), ey = Math.sin(an); for (let q = -6; q <= 6; q++) if (q) bit({ x: px + ex * q * .035, y: py + ey * q * .035, z: pz, life: .1 + (6 - Math.abs(q)) * .02, c: [2.0, 2.0, 2.2], sz: Math.abs(q) < 3 ? 2 : 1 }); }
      for (let k = 0; k < N(28); k++) { const [a, b, c] = tan(), sp = .5 + R() * .9, f = 2.4 + R() * 1.8; bit({ x: px, y: py, z: pz, vx: dx * f + a * sp, vy: dy * f + b * sp, vz: dz * f + c * sp, drag: 3, life: .2 + R() * .25, c: [1.8, 1.8, 2.0], sz: R() < .5 ? 1 : 2 }); }
    } else if (kind === 4) {   // sleep: motes drift onto it, can't settle, and are shrugged off
      this.sparkle(cx, cy, cz, N(26), "gather", rxz * 2.4);
      this.later(t + .3, () => this.sparkle(cx, cy, cz, N(20), "spray", .3));
    } else {   // magic, a magic missile: the motes break on the shell like water on glass
      for (let k = 0; k < N(kind === 1 ? 40 : 22); k++) { const [x0, y0, z0, nx, ny, nz] = onShell(1.2), [fa, fb, fc] = flow(nx, ny, nz), sp = 1 + R() * 1.8; bit({ x: x0, y: y0, z: z0, vx: fa * sp + nx * .8, vy: fb * sp + .3, vz: fc * sp + nz * .8, drag: 3, g: -.3, life: .35 + R() * .5, c: [1.6, 1.65, 1.9], sz: R() < .5 ? 1 : 2, tw: 14 + R() * 18, ph: R() * 9 }); }
      if (kind === 0) this.later(t + .2, () => this.sparkle(cx, cy, cz, 8, "crackle", rxz));
    }
    if (L.length > 600) L.splice(0, L.length - 600);
  }
  /* the weight of it (shieldNow): the camera leans in and jolts along the blow, the picture flashes its colour,
     the body squashes and springs back with its silhouette lit, a ring runs out along the floor, and the
     element lingers on it a moment and leaves its mark on the floor for a few seconds */
  shieldJuice(e, x, y, kind, tint, cx, cy, cz, rxz, ry, dx, dz, t) {
    const isP = e === this.P, bigK = Math.min(1.6, rxz / .34), R = Math.random, L = this.bitList, col = this.C(tint);
    const at = kind === 5 ? t + .25 : t;   // the death ray: when it rings white
    // camera: leans toward it and breathes in; the picture jolts a pixel or two along the blow
    this.punch = { t: at, k: isP ? .55 : .3 + .15 * bigK, x: cx, z: cz };
    const pl = Math.hypot(dx, dz);
    if (!this.shake || t - this.shake.at > .2) this.shake = { at, T: isP ? .62 : .42 + .1 * bigK, dx: pl > .1 ? -dx / pl : 0, dz: pl > .1 ? -dz / pl : 1 };
    // the whole picture takes a breath of its colour (the hero's own is stronger)
    const fk = kind === 5 ? .1 : isP ? .2 : .1 + .04 * bigK;
    this.scrFlash = { t0: at, d: kind === 9 ? .16 : .3, c: kind === 5 ? this.C("#dfe6ff") : col.clone(), k: fk };
    // the body: squashed by it, springing back; its edges lit by it
    if (e) { e.brace = { t0: at, k: isP ? .13 : .17 }; e.shRim = { t0: at, d: .5, c: col.clone(), k: kind === 5 ? 2.2 : 1.6 }; }
    // a ring out along the floor from its feet
    const ring = new THREE.Mesh(this.shRingGeo ||= new THREE.RingGeometry(.86, 1, 40), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.5), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(cx, .03, cz); ring.renderOrder = 7; this.entRoot.add(ring);
    (this.shRings ||= []).push({ m: ring, t0: at, d: .42, r0: rxz * .9, r1: rxz * .9 + .75 + .25 * bigK });
    this.floorMark(kind, cx, cz, rxz * 1.15 + .2, at);   // a mark left on the floor
    if (!L) return;
    // the element lingers on it a moment after
    const near = () => { const a = R() * Math.PI * 2, u = Math.acos(1 - 2 * R()); const ex = e ? e.dx : cx, ez = e ? e.dz : cz; return [ex + Math.sin(u) * Math.cos(a) * rxz * .9, cy + Math.cos(u) * ry * .9, ez + Math.sin(u) * Math.sin(a) * rxz * .9]; };
    if (kind === 2) for (let w = 1; w <= 5; w++) this.later(at + w * .13, () => {   // it smoulders, untouched
      for (let k = 0; k < 4; k++) { const [x0, y0, z0] = near(); L.push({ x: x0, y: y0, z: z0, vx: (R() - .5) * .2, vy: .5 + R() * .5, vz: (R() - .5) * .2, g: -1.2, drag: 1.5, life: .3 + R() * .3, age: 0, c: R() < .4 ? [1.5, 1.1, .45] : [1.3, .5, .12], add: true, sz: 2 }); }
    });
    else if (kind === 3) for (let k = 0; k < 16; k++) { const [x0, y0, z0] = near(); L.push({ x: x0, y: y0, z: z0, vx: 0, vy: 0, vz: 0, g: .15, drag: 2, life: 1.1 + R() * .9, age: -(.15 + R() * .3), c: [1.25, 1.4, 1.7], add: true, sz: 1, tw: 10 + R() * 12, ph: R() * 9 }); }   // frost glitters on it
    else if (kind === 6) for (const w of [.42, .66, .95]) this.later(at + w, () => {   // stray crackles
      let [qx, qy, qz] = near(); for (let s = 0; s < 6; s++) { qx += (R() - .5) * .09; qy -= R() * .07; qz += (R() - .5) * .09; L.push({ x: qx, y: qy, z: qz, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, life: .04 + R() * .05, age: 0, c: [1.8, 1.8, 2.15], add: true, sz: 1 }); }
    });
    // (a particle with age < 0 waits that long before it shows)
  }
  /* the alpha of a mark on the floor: a ragged blot, darker in the middle; lightning's is a star of burns */
  markTex(kind) {
    const key = kind === 6 ? "star" : "blot"; (this.markTexs ||= {});
    if (this.markTexs[key]) return this.markTexs[key];
    const N = 64, cv = document.createElement("canvas"); cv.width = cv.height = N; const g = cv.getContext("2d"), im = g.createImageData(N, N), rnd = mulberry32(key === "star" ? 71 : 29);
    const spokes = Array.from({ length: 9 }, () => [rnd() * Math.PI * 2, .55 + rnd() * .45]);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + .5) / N * 2 - 1, y = (j + .5) / N * 2 - 1, r = Math.hypot(x, y), a = Math.atan2(y, x);
      let v;
      if (key === "star") { v = Math.max(0, 1 - r / .35); for (const [sa, sl] of spokes) { const d = Math.abs(((a - sa + Math.PI * 3) % (Math.PI * 2)) - Math.PI); v = Math.max(v, Math.max(0, 1 - d * r * 14) * Math.max(0, 1 - r / sl)); } }
      else { const wob = .72 + .12 * Math.sin(a * 5 + 1.3) + .08 * Math.sin(a * 11 + .4); v = Math.max(0, 1 - r / wob) ** .6 * (.65 + .35 * rnd()); }
      const o = (j * N + i) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = Math.round(Math.min(1, v) * 255); im.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    const tx = new THREE.CanvasTexture(cv); tx.magFilter = THREE.NearestFilter; return (this.markTexs[key] = tx);
  }
  updateShieldJuice(t) {
    if (this.shRings?.length) this.shRings = this.shRings.filter((r) => {
      const k = (t - r.t0) / r.d; if (k >= 1) { this.entRoot.remove(r.m); r.m.material.dispose(); return false; }
      if (k < 0) return true;
      const s = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - k, 2.2)); r.m.scale.set(s, s, 1); r.m.material.opacity = .9 * Math.pow(1 - k, 1.4); return true;
    });
    if (this.shMarks?.length) this.shMarks = this.shMarks.filter((m) => {
      const k = (t - m.t0) / m.d; if (k >= 1) { this.entRoot.remove(m.m); m.m.material.dispose(); return false; }
      if (k < 0) return true;
      m.m.material.opacity = m.op * Math.min(1, k * m.d / .12) * (k < .55 ? 1 : 1 - sm((k - .55) / .45)); return true;
    });
  }
  /* ---------------- beams and what they do (patch 0040) ----------------
     A beam's glyph says what it's made of (sdnethack_glyph_fx: 1 + the beam type, the same numbers as the shield's
     kinds: 1 magic missile, 2 fire, 3 cold, 4 sleep, 5 death or disintegration, 6 lightning, 7 poison gas, 8 acid;
     16 + an explosion's kind). The beam carries it as it goes, and where it takes someone (no shield), it gets onto
     them: they catch alight, frost over and stiffen, convulse, choke, hiss, sag, are struck by hard sparks, or drop
     where they stand; disintegrated, they go to dust. All only where NetHack draws the beam and reports the hit. */
  beamFx(glyph) { const M = this.M; return M?._sdnethack_glyph_fx ? M._sdnethack_glyph_fx(glyph) : 0; }
  rayFx() { const f = this.flights.findLast((q) => q.kind === "ray" && !q.done && q.fx); return f ? f.fx : 0; }
  /* the extent of a body as it stands: an ellipsoid round it (shieldNow's shell), for an unseen one its square */
  bodyShell(e, x, y) {
    let cx = x + .5, cz = y + .5, cy = .36, rxz = .34, ry = .4;
    if (e) {
      const b = (this.shBox ||= new THREE.Box3()).setFromObject(e.inner || e.group);
      if (!b.isEmpty()) { const c = b.getCenter(this.shV ||= new THREE.Vector3()), sz = b.getSize(this.shS ||= new THREE.Vector3()); cy = c.y; ry = Math.min(1.5, Math.max(.28, sz.y * .62)); rxz = Math.min(.85, ry * 1.2, Math.max(.24, Math.max(sz.x, sz.z) * .58)); }
      cx = e.dx; cz = e.dz;
    }
    return { cx, cy, cz, rxz, ry };
  }
  /* a point on (k < 1: inside) a body's ellipsoid, following it if it moves */
  onBody(e, S, k = .8) {
    const R = Math.random, a = R() * Math.PI * 2, u = Math.acos(1 - 2 * R()), x = e ? e.dx : S.cx, z = e ? e.dz : S.cz;
    return [x + Math.sin(u) * Math.cos(a) * S.rxz * k, Math.max(.03, S.cy + Math.cos(u) * S.ry * k), z + Math.sin(u) * Math.sin(a) * S.rxz * k];
  }
  /* can the element mark this square's floor (marks.js)? Not water or lava; fire not ice (it melts it) */
  markable(fx, x, y) {
    const k = this.kAt(x, y);
    return k === K.ROOM || k === K.CORR || k === K.DOOR || k === K.FEAT || (k === K.ICE && fx !== 2);
  }
  /* where a beam bounced off a wall, its mark on the wall (the face it met: blood.js wallFace's numbering) */
  bounceMark(fx, bx, by, dx, dy) {
    if (!(fx === 2 || fx === 3 || fx === 6) || this.surf || this.look.blood === false || !this.visNow[idx(bx, by)] || !inb(bx, by)) return;
    const faces = [];
    if (this.isSolid(bx, by)) {   // (NetHack draws the beam on the wall itself, then turns it: the faces it came in by, where they're open)
      if (dx && !this.isSolid(bx - dx, by)) faces.push([bx, by, dx > 0 ? 3 : 1]);
      if (dy && !this.isSolid(bx, by - dy)) faces.push([bx, by, dy > 0 ? 0 : 2]);
    } else {
      if (dx && this.isSolid(bx + dx, by)) faces.push([bx + dx, by, dx > 0 ? 3 : 1]);
      if (dy && this.isSolid(bx, by + dy)) faces.push([bx, by + dy, dy > 0 ? 0 : 2]);
    }
    for (const [cx, cz, fc] of faces) { if (!inb(cx, cz)) continue; const [u0, v0] = wallFace(cx, cz, fc); wallMark(this.wallStains, fx, u0, v0, WALL_T, .5); }
  }
  /* a mark left on the floor (shieldJuice's): 2 a scorch, 3 frost, 6 a star of burns, 8 a stain, 5 a dark ring */
  floorMark(kind, cx, cz, size, at) {
    const MARK = { 2: ["#140d08", .62, 4.5], 3: ["#d6e6ff", .5, 3.5], 6: ["#0d0c0e", .55, 4], 8: ["#9fa83c", .42, 4], 5: ["#050507", .5, 2.5] }[kind]; if (!MARK) return;
    const marked = this.look.blood !== false && !this.surf && (kind === 2 || kind === 3 || kind === 6 || kind === 8) && this.markable(kind, Math.floor(cx), Math.floor(cz));
    if (marked) this.later(at, () => {   // the element's own mark round its feet (marks.js), as it takes them
      if (kind === 8) this.stains.addFloorEffect(kind, cx, cz, Math.min(.55, size * .85));
      else patchMark(this.stains, kind, cx, cz, Math.min(.6, size * .8));
    });
    if (marked && kind !== 8) return;   // (the stain is the mark: no blot over it)
    const m = new THREE.Mesh(this.shMarkGeo ||= new THREE.CircleGeometry(1, 28), new THREE.MeshStandardMaterial({ color: this.C(MARK[0]), roughness: kind === 3 ? .35 : 1, metalness: 0, transparent: true, opacity: 0, alphaMap: this.markTex(kind), depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.rotation.x = -Math.PI / 2; m.rotation.z = Math.random() * 6.3; m.scale.set(size, size, 1); m.position.set(cx, .012, cz); m.receiveShadow = true; this.entRoot.add(m);
    (this.shMarks ||= []).push({ m, t0: at, op: MARK[1], d: MARK[2] });
  }
  /* lightning crawling over a body and down into the floor: n arcs, each a jagged run of short-lived sparks */
  arcsOver(S, n, ex, ez, c = [1.8, 1.8, 2.15]) {
    const L = this.bitList, R = Math.random; if (!L) return;
    for (let a = 0; a < n; a++) {
      const th = R() * Math.PI * 2, ph = R() * 1.2; let qx = ex + Math.cos(th) * Math.sin(ph) * S.rxz, qy = S.cy + Math.cos(ph) * S.ry, qz = ez + Math.sin(th) * Math.sin(ph) * S.rxz;
      const tx = Math.cos(th + 1.3), tz = Math.sin(th + 1.3);
      for (let s = 0; s < 10; s++) {
        qx += tx * .05 + (R() - .5) * .07; qy -= .04 + R() * .04; qz += tz * .05 + (R() - .5) * .07;
        const l = Math.hypot((qx - ex) / S.rxz, (qy - S.cy) / S.ry, (qz - ez) / S.rxz) || 1; if (l > 1) { qx = ex + (qx - ex) / l; qy = S.cy + (qy - S.cy) / l; qz = ez + (qz - ez) / l; }
        L.push({ x: qx, y: Math.max(.02, qy), z: qz, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, life: .05 + R() * .06, age: 0, c, add: true, sz: s % 3 ? 1 : 2 });
      }
      for (let yy = qy; yy > .02; yy -= .045) L.push({ x: qx + (R() - .5) * .05, y: yy, z: qz + (R() - .5) * .05, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, life: .04 + R() * .05, age: 0, c, add: true, sz: 1 });
      for (let k = 0; k < 4; k++) L.push({ x: qx, y: .03, z: qz, vx: (R() - .5) * 2.4, vy: .7 + R() * 1.4, vz: (R() - .5) * 2.4, g: 9, drag: 1, life: .18 + R() * .2, age: 0, c: [2.2, 2.0, 1.6], add: true, sz: 1 });
    }
  }
  /* where a beam takes someone with no shield: what it's made of gets onto them. el: the beam's kind */
  elemHit(e, el, src, t) {
    if (!e || !el || el > 8) return;
    const isP = e === this.P, S = this.bodyShell(e, e.x, e.y), R = Math.random, L = this.bitList, tint = el === 5 ? "#e8ecf6" : nhc({ 1: 12, 2: 9, 3: 15, 4: 12, 6: 15, 7: 11, 8: 11 }[el]), col = this.C(tint);
    if (el !== 5) e.shRim = { t0: t, d: el === 2 ? 1.1 : .7, c: col.clone(), k: el === 2 ? 2.4 : 1.8 };
    e.hurtC = el === 2 ? this.C("#ff7a2a") : col.clone();
    if (isP) this.scrFlash = { t0: t, d: .35, c: col.clone(), k: el === 5 ? 0 : .22 };
    const hold = (o) => { (this.hits ||= []).push(Object.assign({ e, S, t0: t, el }, o)); };
    const F = this.later.bind(this);
    if (el === 2) {   // fire: it catches alight, flames running up it; then it smoulders; a scorch on the floor
      hold({ d: 1.1, emit: (h, k) => { const n = Math.round(9 * (1 - k) + 1); for (let q = 0; q < n; q++) { const [x, y, z] = this.onBody(h.e, h.S, .85); L?.push({ x, y, z, vx: (R() - .5) * .2, vy: .6 + R() * .7, vz: (R() - .5) * .2, g: -1.6, drag: 1.6, life: .25 + R() * .3, age: 0, c: R() < .4 ? [1.55, 1.15, .5] : [1.35, .52, .13], add: true, sz: R() < .5 ? 3 : 2 }); } } });
      F(t + .7, () => { this.puff(e.x, e.y, .45, 0); for (let q = 0; q < 12; q++) { const [x, y, z] = this.onBody(e, S, .8); L?.push({ x, y, z, vx: (R() - .5) * .3, vy: .4 + R() * .5, vz: (R() - .5) * .3, g: 0, drag: .7, life: 1 + R() * .9, age: 0, c: [1.5, .62, .15], add: true, sz: 1, tw: 8 + R() * 10, ph: R() * 9 }); } });
      this.floorMark(2, S.cx, S.cz, S.rxz * 1.1 + .2, t);
    } else if (el === 3) {   // cold: frost all over it, and it stiffens; then it shakes free, shedding ice
      for (let q = 0; q < 60; q++) { const [x, y, z] = this.onBody(e, S, .9); L?.push({ x, y, z, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, life: .75 + R() * .25, age: 0, c: R() < .5 ? [1.2, 1.35, 1.6] : [.8, .98, 1.35], add: true, sz: R() < .6 ? 1 : 2, tw: 14 + R() * 16, ph: R() * 9 }); }
      e.frost = { t0: t, d: .7, at: t };
      F(t + .7, () => { for (let q = 0; q < 26; q++) { const [x, y, z] = this.onBody(e, S, .9); L?.push({ x, y, z, vx: (R() - .5) * 1.4, vy: .4 + R() * .8, vz: (R() - .5) * 1.4, g: 7, drag: .8, life: .35 + R() * .3, age: 0, c: [1.5, 1.6, 1.85], add: true, sz: R() < .6 ? 1 : 2 }); } e.jolt = { t0: now(), d: .18, k: .5 }; });
      this.puff(e.x, e.y, .45, 0); this.floorMark(3, S.cx, S.cz, S.rxz * 1.1 + .15, t);
    } else if (el === 6) {   // lightning: it convulses, arcs crawling over it into the floor; a little smoke after
      e.jolt = { t0: t, d: .5, k: 1 };
      this.arcsOver(S, 5, S.cx, S.cz); for (const w of [.08, .17, .28, .4]) F(t + w, () => this.arcsOver(this.bodyShell(e, e.x, e.y), 3, e.dx, e.dz));
      F(t + .55, () => { this.puff(e.x, e.y, .35, 0); for (let q = 0; q < 8; q++) { const [x, y, z] = this.onBody(e, S, .7); L?.push({ x, y, z, vx: 0, vy: .3 + R() * .3, vz: 0, g: 0, drag: .5, life: .9 + R() * .6, age: 0, c: [.2, .19, .18], add: false, sz: 2 }); } });
      this.floorMark(6, S.cx, S.cz, S.rxz * 1.1 + .25, t);
    } else if (el === 7) {   // poison gas: it chokes and hunches, the yellow clinging to it
      e.choke = { t0: t, d: .9 };
      for (let q = 0; q < 30; q++) { const [x, y, z] = this.onBody(e, S, 1.1); L?.push({ x, y, z, vx: 0, vy: .05, vz: 0, g: 0, drag: 0, cx: e.dx, cz: e.dz, sw: (R() < .5 ? -1 : 1) * (1 + R()), life: .7 + R() * .6, age: 0, c: this.C(tint).toArray().map((v) => v * .75), add: false, sz: R() < .6 ? 1 : 2 }); }
      this.puff(e.x, e.y, .9, 0);
    } else if (el === 8) {   // acid: it hisses and steams, drops running off it; a stain
      hold({ d: .8, emit: (h, k) => { if (R() < .6) { const [x, y, z] = this.onBody(h.e, h.S, .9); L?.push({ x, y, z, vx: 0, vy: .35 + R() * .3, vz: 0, g: 0, drag: .6, life: .6 + R() * .5, age: 0, c: [.62, .62, .6], add: false, sz: 2 }); } if (R() < .5) { const [x, y, z] = this.onBody(h.e, h.S, .8); L?.push({ x, y, z, vx: 0, vy: 0, vz: 0, g: 6, drag: 0, life: .4, age: 0, c: this.C(tint).toArray(), add: false, sz: 1 }); } } });
      this.puff(e.x, e.y, .4, 0); this.floorMark(8, S.cx, S.cz, S.rxz + .15, t + .3);
    } else if (el === 4) {   // sleep: it sways and sags as it goes under (nothing that stays: NetHack doesn't show for how long)
      e.slump = { t0: t, d: 1.3, sd: R() < .5 ? -1 : 1 };
      this.sparkle(S.cx, S.cy, S.cz, 20, "gather", S.rxz * 2);
    } else if (el === 1) {   // magic missile: hard bright sparks breaking on it, three quick ones, and a heavier knock
      for (const w of [0, .06, .13]) F(t + w, () => { const [x, y, z] = this.onBody(e, this.bodyShell(e, e.x, e.y), .7); this.flash(x, y, z, "#dfe6ff", .55, .14, 1.4); this.sparkle(x, y, z, 10, "spray", .2); });
      if (src) this.knock(e, src[0] - .5, src[1] - .5, .1, t);
    }
    if (L && L.length > 600) L.splice(0, L.length - 600);
  }
  /* a death ray takes someone (their death, from drainEvents): something dark leaves them and they drop where
     they stood, not knocked back. Disintegrated (NetHack: "... is disintegrated!"): they go to dust, nothing left */
  deathRayFx(e, dust, t) {
    const S = this.bodyShell(e, e.x, e.y), R = Math.random, L = this.bitList;
    for (const o of e.parts.eyes) o.visible = false;   // the light goes out of them at once
    if (dust) { e.dust = t; this.puff(e.x, e.y, .9, 0); return; }
    if (L) for (let q = 0; q < 26; q++) { const [x, y, z] = this.onBody(e, S, .6); L.push({ x, y, z, vx: 0, vy: .5 + R() * .6, vz: 0, g: -.2, drag: .4, cx: e.dx, cz: e.dz, sw: (R() < .5 ? -1 : 1) * (1.5 + R()), life: .9 + R() * .7, age: -R() * .25, c: [.01, .01, .015], add: false, sz: R() < .5 ? 2 : 3 }); }
  }
  /* dust: the body runs down into a heap of itself and is gone, its stuff blowing off as it goes */
  dustAway(e, t) {
    const u = t - e.dust, I = e.inner, bs = e.baseScale || 1, k = Math.min(1, u / .7);
    if (!e.dustDone && u > 0) {
      const S = this.bodyShell(e, e.x, e.y), R = Math.random, L = this.bitList, base = [.3, .27, .24];   // ash
      const n = Math.round(20 * Math.min(1, (u - (e.dustT || 0)) / .05)); e.dustT = u;
      if (L) for (let q = 0; q < n && k < .9; q++) { const [x, y, z] = this.onBody(e, S, .9 * (1 - k * .8)); L.push({ x, y: y * (1 - k * .7), z, vx: (R() - .5) * .5, vy: R() * .3, vz: (R() - .5) * .5, g: 3, drag: 1.2, life: .8 + R() * .8, age: 0, c: base.map((v) => v * (.7 + R() * .6)), add: false, sz: R() < .5 ? 1 : 2 }); }
      if (k >= 1) e.dustDone = true;
    }
    I.scale.set(bs * (1 + .25 * k), bs * Math.max(.01, 1 - k), bs * (1 + .25 * k));
    if (k >= 1) e.group.visible = false;
  }
  updateHits(t) {
    if (!this.hits?.length) return;
    this.hits = this.hits.filter((h) => { const k = (t - h.t0) / h.d; if (k >= 1 || h.e.dead && h.e.dust) return false; if (k >= 0) h.emit(h, k); return true; });
  }
  /* the beam itself, as it's drawn (addRaySeg): what it's made of, along it and off it */
  beamEmit(f, sg, t, dt) {
    const fx = f.fx, L = this.bitList, R = Math.random; if (!L || !fx || fx > 8) return;
    const age = t - sg.t0, live = f.ended ? Math.max(0, 1 - (t - f.endT) / .3) : 1; if (live <= 0) return;
    const rate = { 1: 30, 2: 46, 3: 26, 4: 16, 5: 22, 6: 18, 7: 26, 8: 22 }[fx] * live * dt * (age < .1 ? 2.5 : 1);
    let n = Math.floor(rate) + (R() < rate % 1 ? 1 : 0); const { x0, z0, ux, uz, len } = sg;
    while (n-- > 0) {
      const s = (R() - .5) * len, x = x0 + ux * s, z = z0 + uz * s, y = .5 + (R() - .5) * .05;
      if (fx === 2) L.push({ x, y, z, vx: (R() - .5) * .3, vy: .5 + R() * .8, vz: (R() - .5) * .3, g: -1.8, drag: 2, life: .2 + R() * .3, age: 0, c: R() < .45 ? [1.6, 1.2, .5] : [1.4, .55, .14], add: true, sz: R() < .5 ? 2 : 3 });
      else if (fx === 3) L.push({ x, y, z, vx: (R() - .5) * .2, vy: -.1 - R() * .3, vz: (R() - .5) * .2, g: .6, drag: 1, life: .5 + R() * .5, age: 0, c: [1.25, 1.4, 1.7], add: true, sz: 1, tw: 14 + R() * 16, ph: R() * 9 });
      else if (fx === 6) L.push({ x, y, z, vx: (R() - .5) * 2.2, vy: (R() - .3) * 1.6, vz: (R() - .5) * 2.2, g: 4, drag: 2, life: .08 + R() * .12, age: 0, c: [2.1, 2.1, 2.5], add: true, sz: 1 });
      else if (fx === 4) L.push({ x, y, z, vx: (R() - .5) * .25, vy: (R() - .5) * .25, vz: (R() - .5) * .25, g: 0, drag: .8, cx: x, cz: z, sw: (R() < .5 ? -1 : 1) * 3, life: .6 + R() * .5, age: 0, c: [1.45, 1.5, 1.72], add: true, sz: 1, tw: 10 + R() * 12, ph: R() * 9 });
      else if (fx === 1) L.push({ x, y, z, vx: ux * (5 + R() * 2) * sg.dir, vy: 0, vz: uz * (5 + R() * 2) * sg.dir, g: 0, drag: 0, life: .1 + R() * .08, age: 0, c: [1.7, 1.75, 2.1], add: true, sz: 2 });
      else if (fx === 5) L.push({ x, y, z, vx: (R() - .5) * .2, vy: .1 + R() * .2, vz: (R() - .5) * .2, g: 0, drag: .5, life: .4 + R() * .4, age: 0, c: [.01, .01, .015], add: false, sz: R() < .5 ? 2 : 3 });
      else if (fx === 7) L.push({ x, y, z, vx: (R() - .5) * .4, vy: (R() - .4) * .3, vz: (R() - .5) * .4, g: 0, drag: 1.2, life: .5 + R() * .5, age: 0, c: [.62, .58, .16], add: false, sz: R() < .6 ? 1 : 2 });
      else if (fx === 8) L.push({ x, y, z, vx: 0, vy: 0, vz: 0, g: 7, drag: 0, life: .45, age: 0, c: [.75, .8, .2], add: false, sz: 1 });
    }
  }
  updateShields(t) {
    if (this.shields?.length) this.shields = this.shields.filter((s) => {
      const k = (t - s.t0) / s.dur;
      if (k >= 1 || (s.e && s.e.leaving && s.e.vis < .05)) { this.entRoot.remove(s.m); s.m.material.dispose(); return false; }
      s.m.material.uniforms.uT.value = k;
      if (s.e) s.m.position.set(s.e.dx, s.oy, s.e.dz);
      const p = 1 + .08 * Math.sin(Math.min(1, k * 1.7) * Math.PI);   // it swells a little as the front goes round
      s.m.scale.set(s.rxz * p, s.ry * p, s.rxz * p);
      return true;
    });
    if (this.shLs?.length) this.shLs = this.shLs.filter((a) => {
      const k = (t - a.t0) / a.dur; if (k >= 1) { a.L.intensity = 0; return false; }
      a.L.intensity = a.peak * (k < .08 ? k / .08 : Math.pow(1 - (k - .08) / .92, 1.6)) * (a.flick ? .3 + .7 * Math.random() : 1); return true;
    });
  }

  /* riding: the status line says Ride. The steed is no longer on the map (you are on its square), so it is
     drawn under you: the pet you last had beside you, or what "You mount ..." named, a pony failing both.
     It walks when you do; you sit on its back with your feet hidden in the hem */
  rideSteed(P, t) {
    const on = !!(this.heroCond && this.heroCond.ride);
    if (!on) { if (this.steed) { this.entRoot.remove(this.steed.group); this.steed = null; } this.rideY = 0; return; }
    const name = this.steedName || this.lastPet || "pony";
    if (!this.steed || this.steed.name !== name) {
      if (this.steed) this.entRoot.remove(this.steed.group);
      let mi = MONS.findIndex((m) => m[0] === name); if (mi < 0) mi = MONS.findIndex((m) => m[0] === "pony");
      const pl = planOf(mi, MONS[mi][1]), fig = this.mkFigure(pl.type, nhc(MONS[mi][4]), pl.o);
      const s = this.steed = Object.assign(fig, { name, type: pl.type, phase: 1.3, anim: null, hop: 0, baseScale: pl.scale, pet: true, vis: 1 });
      s.inner.scale.multiplyScalar(pl.scale); s.uSelf.value = 1; s.eyeSelf.value = 1;
      s.group.rotation.order = "YXZ"; this.entRoot.add(s.group);
      s.group.updateMatrixWorld(true);
      this.rideY = new THREE.Box3().setFromObject(s.inner).max.y * .74;   // the saddle: a little below the top of the back
    }
    const s = this.steed;
    s.anim = P.anim; s.group.position.set(P.group.position.x, P.group.position.y - this.rideY, P.group.position.z); s.group.rotation.y = P.face;
    P.group.scale.multiplyScalar(.8); P.group.position.add((this.rideV ||= new THREE.Vector3()).set(-Math.sin(P.face) * .04, 0, -Math.cos(P.face) * .04));   // smaller in the saddle, a little back from the withers, so the horse shows
    idleBody(s, t, t);
  }

  /* who the hero is: role (rank title), name (status line), race and sex (the welcome, "You are a lawful
     female dwarvish Valkyrie"), kept per name so a restored game still knows */
  whoGear() { const w = this.who || {}; return { role: this.role || null, name: w.name || null, race: w.race || null, gender: w.gender || null }; }
  redress() {
    if (!this.gear) return;
    this.gear = Object.assign({}, this.gear, this.whoGear());
    const key = gearKey(this.gear, this.lampCarried); if (key === this.gearKeyNow) return;
    this.gearKeyNow = key; this.dressHero();
  }
  recallWho(name) { try { return JSON.parse(localStorage.getItem("sdnethack.who." + name) || "{}"); } catch { return {}; } }
  keepWho() { const w = this.who; if (!w?.name) return; try { localStorage.setItem("sdnethack.who." + w.name, JSON.stringify({ race: w.race, gender: w.gender })); } catch { /* private window: forget it */ } }
  learnWho(text, t) {
    const RACES = { human: "human", elven: "elf", elvish: "elf", dwarven: "dwarf", dwarvish: "dwarf", gnomish: "gnome", orcish: "orc" };
    const m = /You are an? (?:lawful|neutral|chaotic|unaligned) (?:(male|female|neuter) )?(human|elven|elvish|dwarven|dwarvish|gnomish|orcish) (\w+)/.exec(text);
    if (m) {
      const gender = m[1] || (/Valkyrie|woman|ess\b/.test(m[3]) ? "female" : /Caveman|Priest\b/.test(m[3]) ? "male" : null);
      this.who = Object.assign({}, this.who, { race: RACES[m[2]], gender: gender || this.who?.gender || null }); this.keepWho(); this.redress(); return;
    }
    // changed: an amulet of change, a new body after polymorph. The doll re-shapes with a burst of motes
    let ch = null;
    const sx = /You are suddenly very (feminine|masculine)/.exec(text);
    if (sx) ch = { gender: sx[1] === "feminine" ? "female" : "male" };
    const nw = /You feel like a new (man|woman|elf|dwarf|gnome|orc|human)\b/.exec(text);
    if (nw) ch = { man: { gender: "male" }, woman: { gender: "female" }, human: { race: "human" } }[nw[1]] || { race: nw[1] };
    if (ch) {
      this.who = Object.assign({}, this.who, ch); this.keepWho(); this.redress();
      if (this.P) { this.sparkle(this.P.dx, .4, this.P.dz, 26, "rise", .36, true); this.flash(this.P.dx, .5, this.P.dz, "#eef0e6", 1.4, .6, .6); }
    }
  }

  /* what the game just said, read once each: praying lights a column over the hero */
  /* ---------------- trees (trees.js) ---------------- */
  /* how much stands on the far side of the tree at (x, y), where its crown would hide it from the camera */
  /* someone else's light. NetHack marks the squares any light source lights (TEMP_LIT); those in sight that the
     hero's own light doesn't account for are someone else's: a gnome's candle (one gnome in twenty made with a
     Mines level carries one, lit), a lamp left burning on the floor, a fire elemental. Each patch gets a light,
     at the monster standing in it if one is seen there, else at the patch's middle. Nothing is shown that the
     lit squares don't already tell. */
  findCandles() {
    const vis = this.vis, ux = this.ux, uy = this.uy;
    // the hero's own light: NetHack's circle (vision.c circle_data) of a lamp's 3 at most, a candelabrum's 4
    // (a nearby candle's squares would make lightRadius look bigger)
    const CIRC = [[0], [1, 1], [2, 2, 1], [3, 3, 2, 1], [4, 4, 4, 3, 2]];
    const r = this.lampOn && (vis[idx(ux, uy)] & VIS.TEMP_LIT) ? Math.min(4, this.lightRadius) : -1, row = r < 0 ? null : CIRC[r];
    const seen = new Uint8Array(N), out = [];
    const on = (i) => {
      if (!(vis[i] & VIS.TEMP_LIT) || !(vis[i] & VIS.IN_SIGHT)) return false;
      if (!row) return true;
      const dx = Math.abs(i % W - ux), dy = Math.abs(((i / W) | 0) - uy);
      return !(dy < row.length && dx <= row[dy]);
    };
    for (let i0 = 0; i0 < N; i0++) {
      if (seen[i0] || !on(i0)) continue;
      const st = [i0], cells = []; seen[i0] = 1;
      while (st.length) {
        const i = st.pop(), x = i % W, y = (i / W) | 0; cells.push(i);
        for (const [dx, dy] of N8) { const nx = x + dx, ny = y + dy; if (!inb(nx, ny)) continue; const j = idx(nx, ny); if (!seen[j] && on(j)) { seen[j] = 1; st.push(j); } }
      }
      let sx = 0, sy = 0; for (const i of cells) { sx += i % W; sy += (i / W) | 0; }
      out.push({ cells: new Set(cells), cx: sx / cells.length + .5, cz: sy / cells.length + .5, d: cheb(Math.round(sx / cells.length), Math.round(sy / cells.length), ux, uy) });
    }
    out.sort((a, b) => a.d - b.d);
    this.candleSrc = out.slice(0, this.candles.length);
  }
  updateCandles(t, dt) {
    const src = this.candleSrc || [], used = new Set(), pm = this.postMat?.uniforms;
    for (const c of this.candles) {
      // keep each light on the patch it had (it moves with its carrier), else take a free one
      let s = c.src && src.find((q) => !used.has(q) && [...q.cells].some((i) => c.src.cells.has(i)));
      if (!s) s = src.find((q) => !used.has(q) && !this.candles.some((o) => o !== c && o.src && [...q.cells].some((i) => o.src.cells.has(i))));
      if (s) { used.add(s); c.src = s; }
      const live = !!s && this.active;
      let e = null;
      // the carrier: whoever stands lit nearest the patch's middle (the light is the centre of its circle; others
      // may be standing in its light). A patch cut into by the hero's own light has its middle pulled off, hence 2.
      if (live) { let bd = 2.01; for (const en of this.ents) if (en.vis > .3 && en !== this.P && (this.vis[idx(en.x, en.y)] & VIS.TEMP_LIT)) { const d = Math.hypot(en.x + .5 - s.cx, en.y + .5 - s.cz); if (d < bd) { bd = d; e = en; } } }
      const sp = e ? MONS[this.speciesOf(e.glyph)] : null, hands = !!sp && !/NOHANDS|NOLIMBS/.test(sp[3]) && !this.heroCond?.hallu;
      const tgt = this.tmpC || (this.tmpC = new THREE.Vector3());
      if (e) {
        if (!e.hgt || e.hgtG !== e.glyph) { const bb = new THREE.Box3().setFromObject(e.group); e.hgt = Math.max(.2, bb.max.y); e.wid = Math.max(.1, bb.max.x - bb.min.x); e.hgtG = e.glyph; }
        const f = e.group.rotation.y, side = hands ? .4 * e.wid : 0, fwd = hands ? .22 * e.wid : 0;
        tgt.set(e.group.position.x + Math.cos(f) * side + Math.sin(f) * fwd, (hands ? .5 : .55) * e.hgt + Math.max(0, e.group.position.y), e.group.position.z - Math.sin(f) * side + Math.cos(f) * fwd);
      } else if (s) tgt.set(s.cx, .3, s.cz);
      if (live) { if (c.k < .02) c.L.position.copy(tgt); else c.L.position.lerp(tgt, Math.min(1, dt * 14)); }
      c.k += ((live ? 1 : 0) - c.k) * Math.min(1, dt * 4);
      if (!live && c.k < .01) c.src = null;
      const fl = reduceMotion ? 1 : .8 + .14 * vn2(t * 9 + c.ph, 2.1) + .08 * vn2(t * 23 + c.ph, 5.7);
      c.L.intensity = 2.6 * c.k * fl;
      if (pm) pm.uCand.value[this.candles.indexOf(c)].set(c.L.position.x, c.L.position.y, c.L.position.z, c.k * fl);
      // the candle itself, in the hand that holds it: a stub of tallow and its flame
      if (!c.flame && hands) {
        const g = new THREE.Group();
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(.011, .012, .07, 6), new THREE.MeshStandardMaterial({ color: this.C("#cfc6a8"), roughness: .7, emissive: this.C("#5a3a18"), emissiveIntensity: .25 }));
        stick.position.y = -.035; g.add(stick);
        const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blobTex(), color: this.C("#ffe2a8"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        core.scale.set(.035, .06, 1); core.position.y = .025; g.add(core);
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blobTex(), color: this.C("#ff9a4a"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .35 }));
        halo.scale.setScalar(.2); halo.position.y = .02; g.add(halo);
        g.renderOrder = 7; this.scene.add(g); c.flame = { g, core, halo };
      }
      if (c.flame) {
        const show = hands && c.k > .05;
        c.flame.g.visible = show;
        if (show) {
          c.flame.g.position.copy(c.L.position);
          c.flame.core.material.opacity = c.k * (.75 + .25 * fl); c.flame.core.scale.set(.035, .05 + .02 * fl, 1);
          c.flame.halo.material.opacity = .3 * c.k * fl;
        }
      }
    }
  }
  treeOcc(x, y) {
    let o = 0; const P = this.P;
    const at = (xx, yy, wt) => {   // someone there clears the crown; a thing lying there only thins it
      if (o >= wt || !inb(xx, yy)) return;
      if ((P.x === xx && P.y === yy) || this.ents.some((e) => e.x === xx && e.y === yy && (e.seen || e.shine) && !e.leaving)) o = wt;
      else if (this.items.has(idx(xx, yy))) o = Math.max(o, wt * .6);
    };
    at(x, y, 1); at(x, y - 1, 1); at(x - 1, y - 1, .7); at(x + 1, y - 1, .7); at(x, y - 2, .8); at(x - 1, y - 2, .4); at(x + 1, y - 2, .4);
    return o;
  }
  /* a tree leaves its square: cut down, it falls away from you; a door found in a hedge, the trees part for it;
     anything else (a wand of digging) and it bursts. One a mimic was posing as just stops being there. True if
     it's going with a show (the world drops it once that's done). */
  treeGoes(p, i) {
    if (!(p.uSelf.value > .3)) return false;
    const x = i % W, y = (i / W) | 0, t = now(), k = this.cls[i], P = this.P;
    const cut = (this.treeNews?.cut && t - this.treeNews.cut.t < 3) || this.port.messages.slice(-8).some((m) => m.text === "You cut down the tree." && !this.msgSeen?.has(m));
    let how = "burst", dir = null;
    if (k === K.DOOR) how = "part";
    else if (this.ents.some((e) => e.x === x && e.y === y && !e.leaving)) how = "fade";
    else if (cut && cheb(x, y, P.x, P.y) === 1) {
      how = "fall";
      // away from you, or as near that as there's room to lie
      const ax = x - P.x, ay = y - P.y, al = Math.hypot(ax, ay);
      const opts = N8.map(([dx, dy]) => [dx, dy, (dx * ax + dy * ay) / (Math.hypot(dx, dy) * al)]).sort((a, b) => b[2] - a[2]);
      const room = ([dx, dy]) => this.floorish(x + dx, y + dy) && this.kAt(x + dx, y + dy) !== K.TREE;
      const ok = opts.find((o) => o[2] > 0 && room(o)) || opts.find((o) => o[2] > -.1 && room(o)) || opts[0];   // or sideways, along a hedge
      const L = Math.hypot(ok[0], ok[1]); dir = [ok[0] / L, ok[1] / L];
    }
    const f = fellTree(this, p, how, dir, t); if (!f) return false;
    (this.felled ||= []).push(f);
    return true;
  }
  /* the tree the hero just kicked or swung at: the way they said, else the one beside them */
  heroTree() {
    const D = { 1: [-1, 1], 2: [0, 1], 3: [1, 1], 4: [-1, 0], 6: [1, 0], 7: [-1, -1], 8: [0, -1], 9: [1, -1], h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] };
    const d = this.lastDir && now() - this.lastDir.t < 8 ? D[this.lastDir.k] : null;
    const tp = (x, y) => { if (!inb(x, y)) return null; const p = this.props.get(idx(x, y)); return p?.tree ? p : null; };
    if (d) { const p = tp(this.ux + d[0], this.uy + d[1]); if (p) return p; }
    for (const [dx, dy] of N8) { const p = tp(this.ux + dx, this.uy + dy); if (p) return p; }
    return null;
  }
  /* what NetHack says about a tree you kicked or chopped at (dokick.c, dig.c) */
  treeNewsOf(s, t) {
    const TN = this.treeNews ||= {};
    if (s === "You cut down the tree.") { TN.cut = { t }; return; }
    const what = / falls? from the tree!$/.test(s) ? "fruit" : / got caught in the branches\.$/.test(s) ? "caught"
      : s === "You've attracted the tree's former occupants!" ? "bees" : s === "You smell stale honey." ? "honey"
      : /^Ouch! +That hurts/.test(s) ? "ouch" : /^You (?:start|continue) cutting the tree|^You hit the tree with all your might/.test(s) ? "chop" : null;
    if (!what) return;
    const p = this.heroTree(); if (!p) return;
    const x = p.i % W, y = (p.i / W) | 0;
    if (what === "fruit") {
      shakeTree(this, p, t, .07, 12);
      TN.fruit = { t, p, x, y };
      for (const [, it] of this.items) if (it.born > t - .8) this.fruitFall(it);
    } else if (what === "caught") {
      const m = /^(\d+) (.+?) got caught/.exec(s), n = m ? +m[1] : 1, nm = m ? m[2] : "";
      const c = /apple/.test(nm) ? 1 : /orange/.test(nm) ? 9 : /pear/.test(nm) ? 10 : /banana/.test(nm) ? 11 : /eucalyptus/.test(nm) ? 2 : 3;
      catchFruit(this, p, n, nhc(c), p.pm);
    } else if (what === "bees") {
      shakeTree(this, p, t, .09, 18);
      TN.bees = { t, p, x, y, n: 0 };
      for (const e of this.ents) if (e.born > t - .8) this.beesOut(e);
    } else shakeTree(this, p, t, what === "honey" ? .045 : .03, what === "honey" ? 4 : 2);
  }
  /* fruit shaken down drops out of the crown to where it landed */
  fruitFall(it) {
    const F = this.treeNews?.fruit; if (!F || it.fall || now() - F.t > 1 || !F.p.tree) return;
    if (cheb(it.i % W, (it.i / W) | 0, F.x, F.y) > 2 || it.kind !== "food") return;
    const c = crownAt(F.p), R = Math.random;
    it.fall = { t0: now() + R() * .15, fx: c.x + (R() - .5) * .4, fy: c.y - .15, fz: c.z + (R() - .5) * .3 };
  }
  /* the tree's former occupants come out of it */
  beesOut(e) {
    const B = this.treeNews?.bees; if (!B || e.outOf || now() - B.t > 1 || !B.p.tree) return;
    if (MONS[this.speciesOf(e.glyph)]?.[0] !== "killer bee" || cheb(e.x, e.y, B.x, B.y) > 3) return;
    const c = crownAt(B.p);
    e.outOf = { t0: now() + B.n++ * .09, x: c.x, y: c.y, z: c.z };
  }
  /* the hero sat down to a meal off the floor just now: the answer to "There is a newt corpse here; eat it?" */
  floorMealNow() {
    const used = this.mealUsed ||= new WeakSet();
    const m = (this.port?.messages || []).slice(-12).findLast((q) => / here; eat (?:it|one)\? \[ynq\] \(n\) y$/.test(q.text || ""));
    if (!m || used.has(m)) return false;
    used.add(m); return true;
  }
  /* a meal: the eat command answered, and a turn has gone by (the meal itself, NetHack eats all at once) */
  actsTick(t) {
    const q = this.eatQ, b = this.actsBump, P = this.P;
    if (q && t - q.t > 30) this.eatQ = null;
    if (q && b && b.t >= q.t - 1e-6 && P && !this.trans) {
      this.eatQ = null;
      const p = P.parts, hand = p.hangs?.[1] ? 1 : p.hangs?.[0] ? 0 : 1;
      const dur = q.stopped ? .95 : Math.min(3.6, Math.max(1.5, 1.05 + .3 * b.n));
      const A = startAct(this, P, "eat", t, { floor: q.floor, dur, turns: b.n, taste: q.taste, stopped: q.stopped, startle: q.stopped, hand, lead: .05, n: Math.min(3, 1 + Math.floor((b.n - 1) / 4)) });   // (a gulp for every few turns of it, three at most)
      if (q.floor) { const h = this.mealHold; if (h) { A.held = h.it; this.mealHold = null; } }
      // (no food in the hand: the arm raising it read static; the head alone does the eating)
    }
    if (this.mealHold && now() - this.mealHold.t > 2) { this.dropItem(this.mealHold.it); this.mealHold = null; }
  }
  readNews(t) {
    const port = this.port; if (!port || !this.P) return;
    const seen = this.msgSeen ||= new WeakSet();
    for (const m of port.messages) {
      if (seen.has(m)) continue; seen.add(m);
      { // a meal (acts.js): what's eaten, how it tasted, and being interrupted
        const ea = /^What do you want to eat\? .* ([a-zA-Z])$/.exec(m.text), ef = / here; eat (?:it|one)\? \[ynq\] \(n\) y$/.test(m.text);
        const A = this.P.act?.kind === "eat" && this.P.act.end === undefined ? this.P.act : null;
        if (ea || ef) this.eatQ = { t, floor: ef, letter: ea?.[1], taste: null };
        else if (this.eatQ) { tasted(this.eatQ, m.text); if (/^You stop eating/.test(m.text)) this.eatQ.stopped = true; }
        else if (A) { tasted(A, m.text); if (/^You stop eating/.test(m.text)) { A.stopped = true; A.startle = true; A.end ??= t; } }
        if (/^You stop (?:waiting|searching)/.test(m.text) && this.P.act?.kind === "rest" && this.P.act.end === undefined) { this.P.act.startle = true; this.P.act.end = t; }
      }
      this.learnWho(m.text, t);
      const dq = /^In what direction[^?]*\?.*?(\S)$/.exec(m.text); if (dq) this.lastDir = { k: dq[1], t };
      this.sfxNews(m.text);
      this.treeNewsOf(m.text, t);
      const mt = /You mount (?:the )?(?:saddled )?(.+?)\.$/.exec(m.text);
      if (mt) this.steedName = MONS.some((x) => x[0] === mt[1]) ? mt[1] : this.lastPet || null;
      this.shopNews(m.text, t);
      // an object dropped on an altar (do.c doaltarobj): amber is blessed, black is cursed; hallucinating, any colour
      const af = /^There is an? (.+?) flash as .+ the altar\.$/.exec(m.text);
      if (af) { this.altarAt = Math.max(t, (this.altarAt || 0) + .45); const at = this.altarAt, c = af[1]; this.later(at, () => this.altarFlash(c, at)); }
      if (/^You have a sad feeling for a moment/.test(m.text)) this.grieve(null, t);
      const pk = /^(?:(?:Your|The) )?(.+?) (picks up|drops) (.+)\.$/.exec(m.text);
      if (pk) this.petCarry(pk[1], pk[2] === "drops", t);
      if (/^You begin praying to /.test(m.text)) this.prayBeam(t, .55);
      else if (/You are surrounded by a shimmering light|You feel a hopeful feeling|reconciliation|You feel much better/.test(m.text) && this.beams?.length) this.prayBeam(t, 1);
      else if (/is displeased|Thou art arrogant|Thou hast angered me|Thou durst call upon me|You feel that .* is displeased|You feel guilty/.test(m.text)) for (const b of this.beams || []) b.snuff = b.snuff ?? t;   // an angry god: the light goes out
      /* an engraving underfoot: what it's made with (engrave.c read_engr_at, said each time it's stepped on), so its
         scratches look the part. What it says stays in the messages: the floor never shows words */
      const ek = /is written here in the frost/.test(m.text) ? "frost" : /is written here in the dust/.test(m.text) ? "dust"
        : /is engraved here on the/.test(m.text) ? "engrave" : /has been (?:burned|melted) into the .+ here/.test(m.text) ? "burn"
        : /graffiti on the .+ here/.test(m.text) ? "mark" : /message scrawled in blood here/.test(m.text) ? "blood" : null;
      if (ek && !this.surf) {
        (this.engrKnown ||= new Map()).set(this.ledger + ":" + this.ux + "," + this.uy, ek);
        this.propsDirty = true;
      }
      if (/^You wipe out the message|^The engraving on the .+ vanishes!/.test(m.text)) {
        if (this.engrKnown?.delete(this.ledger + ":" + this.ux + "," + this.uy)) this.propsDirty = true;   // (the scratches go with the glyph)
      }
    }
  }
  /* your pet is dead. Time holds; the colour goes out of the picture and the lamp sinks low for a few breaths;
     the bars close in; you turn to where it fell, and a few pale motes leave it. Out of sight ("You have a sad
     feeling"), only the colour and the lamp: you don't know where. */
  grieve(D, at) {
    if (this.grief && at - this.grief.t0 < 1) return;
    this.grief = { t0: at };
    if (!D) return;
    this.stopAt(at + .08, .4);
    const P = this.P, x = D.dx, z = D.dz;
    this.later(at + .55, () => { if (this.P === P && !P.anim) P.faceT = Math.atan2(x - P.dx, z - P.dz); });
    if (!reduceMotion) for (let k = 0; k < 3; k++) this.later(at + .9 + k * .5, () => this.sparkle(x, .2, z, 3, "rise", .2));
  }
  griefK(t) {
    const g = this.grief; if (!g) return 0;
    const u = t - g.t0; if (u < 0) return 0;
    if (u > 5) { this.grief = null; return 0; }
    return u < .4 ? sm(u / .4) : u < 1.8 ? 1 : 1 - sm((u - 1.8) / 3.2);
  }
  /* a pet carrying things: what it picks up in a shop and drops outside is yours for nothing, NetHack's oldest
     trick. A pet's pick-up is noted with whether a shopkeeper keeps that room; the drop outside gets a glint and
     a pleased little hop. */
  petCarry(name, drop, t) {
    const pets = this.ents.filter((e) => e.pet && e.seen && !e.dead && !e.leaving); if (!pets.length) return;
    const nm = name.toLowerCase(), e = pets.find((q) => (MONS[this.speciesOf(q.glyph)]?.[0] || "").toLowerCase() === nm) || (pets.length === 1 ? pets[0] : null);
    if (!e) return;
    const inShop = this.shopRoomAt(e.x, e.y);
    if (!drop) { if (inShop) e.loot = t; return; }
    if (e.loot !== undefined && !inShop) {
      e.loot = undefined; const at = t + .15, x = e.dx, z = e.dz;
      e.proudT = at;
      this.later(at, () => { this.sparkle(x, .12, z, 10, "spray", .22, true); this.flash(x, .15, z, "#f2f0e2", .7, .35, .45); });
    }
  }
  /* is (x, y) in a room a shopkeeper you can see stands in? Walks the floor, never through a doorway */
  shopRoomAt(x, y) {
    const shk = this.ents.filter((e) => e.parts.shop && !e.dead && !e.leaving); if (!shk.length) return false;
    const want = new Set(shk.map((e) => idx(e.x, e.y))), seen = new Set([idx(x, y)]), q = [[x, y]];
    for (let n = 0; q.length && n < 600; n++) {
      const [cx, cy] = q.shift(), i = idx(cx, cy);
      if (want.has(i)) return true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = idx(nx, ny); if (seen.has(j)) continue;
        const k = this.cls[j]; if (k !== K.ROOM && k !== K.FEAT) continue;
        seen.add(j); q.push([nx, ny]);
      }
    }
    return false;
  }
  /* the altar's flash, on the slab in front of you (what you drop goes there). Amber: a warm light for a moment, motes rising
     off the stone. Black: the light goes out of the place for a moment (the lamp and the rooms dip), a dark bloom
     on the altar and dark motes sinking into it. Any other colour (hallucinating) flashes in that colour. */
  altarFlash(col, t) {
    const cx = this.ux + .5, cz = this.uy + .5 + ALTAR.z, R = Math.random, y = ALTAR.top;   // (over the slab)
    if (col === "black") {
      this.dip = { t0: t, d: .9 };
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blobTex(), color: 0x000000, transparent: true, opacity: 0, depthWrite: false }));
      sp.position.set(cx, y, cz); sp.scale.setScalar(1.4); sp.renderOrder = 7; this.entRoot.add(sp);
      (this.flashes ||= []).push({ sp, t0: t, life: .8, size: 1.4, peak: .85 });
      for (let k = 0; k < 18; k++) { const a = R() * Math.PI * 2, r = .3 + R() * .5; this.bitList?.push({ x: cx + Math.cos(a) * r, y: y + .3 + R() * .5, z: cz + Math.sin(a) * r, vx: -Math.cos(a) * r * 1.6, vy: -.9 - R() * .6, vz: -Math.sin(a) * r * 1.6, g: 0, drag: .5, life: .45 + R() * .3, age: 0, c: [.02, .02, .025], add: false, sz: 2 }); }
      return;
    }
    const COL = { amber: "#f0b44a" }, hex = COL[col] || NHC[1 + ((R() * 14) | 0)] || "#ffffff", c = this.C(hex);
    this.flash(cx, y, cz, hex, 1.7, .6, 1.2);
    const L = this.fxLights.find((q) => q.intensity === 0 && !(q.userData.busy > t));
    if (L) { L.userData.busy = t + .7; L.color.copy(c); L.position.set(cx, .9, cz); L.distance = 5; (this.altarLs ||= []).push({ L, t0: t }); }
    for (let k = 0; k < 16; k++) { const a = R() * Math.PI * 2, r = R() * .3; this.bitList?.push({ x: cx + Math.cos(a) * r, y: y, z: cz + Math.sin(a) * r, vx: Math.cos(a) * .3, vy: .7 + R() * .9, vz: Math.sin(a) * .3, g: 0, drag: 1.2, life: .6 + R() * .5, age: 0, c: [c.r * 1.7 + .2, c.g * 1.7 + .2, c.b * 1.7 + .2], add: true, sz: R() < .5 ? 1 : 2, tw: 12 + R() * 10, ph: R() * 9 }); }
  }
  updateAltar(t) {
    if (this.altarLs?.length) this.altarLs = this.altarLs.filter((a) => { const k = (t - a.t0) / .6; if (k >= 1) { a.L.intensity = 0; return false; } a.L.intensity = 7 * (k < .1 ? k / .1 : Math.pow(1 - (k - .1) / .9, 1.5)); return true; });
    const d = this.dip, k = d ? (t - d.t0) / d.d : 1;
    if (d && k >= 1) this.dip = null;
    return d && k < 1 ? (k < .08 ? k / .08 : 1 - sm((k - .08) / .92)) : 0;   // how far the light has gone
  }
  /* what a shopkeeper hears: a welcome or a goodbye gets a bow, a sale a rub of the hands; anger turns the
     face red and the fists up until he calms down (shopkeep.js). It is the nearest shopkeeper you can see. */
  shopNews(text, t) {
    const P = this.P;
    let best = null, bd = 99;
    for (const e of this.ents) if (e.parts.shop && !e.dead && !e.leaving) { const d = cheb(e.x, e.y, P.x, P.y); if (d < bd) { bd = d; best = e; } }
    if (!best) return;
    const s = best.shk ||= {};
    if (/Welcome(?: again)? to .+'s|Thank you for shopping|Hello, .+! Welcome/.test(text)) s.greetT = t + .15;
    else if (/^You bought |gold pieces? for your |Thank you for your contribution|You have \d+ zorkmids? credit|offers? \d+ gold pieces? for/.test(text)) s.rubT = t;
    if (/gets angry|is furious|angrily|How dare you|You stole|is after your hide/.test(text)) s.angry = true;
    else if (/calms down|is mollified|is satisfied|Thank you for shopping/.test(text)) s.angry = false;
  }
  /* prayer: a soft column of light comes down on the hero, motes rising in it; brighter when the god answers kindly */
  prayBeam(t, k) {
    const P = this.P, H = 3.4;
    const m = new THREE.ShaderMaterial({
      uniforms: { uA: { value: 0 }, uC: { value: this.C("#f2ead6").multiplyScalar(1.4) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: "varying vec2 vU; varying float vF; void main(){ vU=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vec3 n=normalize(normalMatrix*normal); vF=abs(dot(n,normalize(-mv.xyz))); gl_Position=projectionMatrix*mv; }",
      fragmentShader: "uniform float uA; uniform vec3 uC; varying vec2 vU; varying float vF; void main(){ float a=uA*smoothstep(0.,.12,vU.y)*pow(1.-vU.y,1.1)*(.25+.75*pow(vF,1.6)); gl_FragColor=vec4(uC*a,a); }",
    });
    const g = new THREE.Mesh(new THREE.CylinderGeometry(.5, .34, H, 18, 1, true), m);
    g.position.set(P.dx, H / 2, P.dz); g.renderOrder = 7; this.entRoot.add(g);
    (this.beams ||= []).push({ g, m, t0: t, life: 3.2, k });
    this.sparkle(P.dx, .3, P.dz, Math.round(14 * k + 6), "rise", .34, true);
  }
  updateBeams(t) {
    if (!this.beams?.length) return;
    this.beams = this.beams.filter((b) => {
      const u = (t - b.t0) / b.life;
      if (u >= 1) { this.entRoot.remove(b.g); b.g.geometry.dispose(); b.m.dispose(); return false; }
      const sn = b.snuff != null ? Math.max(0, 1 - (t - b.snuff) / .35) : 1;
      if (sn <= 0) { b.t0 = -1e9; return true; }
      b.m.uniforms.uA.value = b.k * 1.15 * sn * Math.min(1, u / .15) * (u > .6 ? 1 - (u - .6) / .4 : 1);
      if (this.P) b.g.position.set(this.P.dx, b.g.position.y, this.P.dz);
      if (Math.random() < .35 * b.k * sn && this.P) this.sparkle(this.P.dx, .2, this.P.dz, 1, "rise", .3);
      return true;
    });
  }

  /* dazed: Stun on the status line puts little stars circling your head, Conf two pale motes wandering round it
     more slowly. Straight from NetHack's own status, so it's information, not decoration. */
  updateDaze(t, dt) {
    const P = this.P, port = this.port; if (!P || !port) return;
    const alive = !port.ended && this.active, stun = alive && !!port.hasCondition?.("STUN"), conf = alive && !!port.hasCondition?.("CONF");
    this.stunK = (this.stunK || 0) + ((stun ? 1 : 0) - (this.stunK || 0)) * Math.min(1, dt * 5);
    this.confK = (this.confK || 0) + ((conf ? 1 : 0) - (this.confK || 0)) * Math.min(1, dt * 5);
    if (!this.daze) {
      const g = new THREE.Group(), stars = [], motes = [];
      for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.OctahedronGeometry(.046, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color("#f4efdc"), transparent: true })); m.scale.set(1, 1.5, 1); g.add(m); stars.push(m); }
      for (let i = 0; i < 2; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(.04, 6, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color("#c4ccd4"), transparent: true })); g.add(m); motes.push(m); }
      g.renderOrder = 6; this.entRoot.add(g); this.daze = { g, stars, motes };
    }
    const { g, stars, motes } = this.daze, sk = this.stunK, ck = this.confK, sl = reduceMotion ? .35 : 1;
    g.visible = (sk > .02 || ck > .02) && this.active;
    if (!g.visible) return;
    g.position.set(P.dx, .98 + (P.hop || 0), P.dz);
    stars.forEach((m, i) => {
      const a = t * 3.2 * sl + i * Math.PI * 2 / 3;
      m.position.set(Math.cos(a) * .22, .05 * Math.sin(t * 5 * sl + i * 2), Math.sin(a) * .22);
      m.rotation.y = t * 6 * sl + i; m.scale.setScalar(.4 + .6 * sk); m.scale.y *= 1.5; m.material.opacity = sk; m.visible = sk > .02;
    });
    motes.forEach((m, i) => {
      const a = t * 1.25 * sl * (i ? 1 : -1) + i * Math.PI, r = .17 + .06 * Math.sin(t * .9 * sl + i * 2);
      m.position.set(Math.cos(a) * r, .1 * Math.sin(t * 1.7 * sl + i * 2), Math.sin(a) * r);
      m.material.opacity = ck * .9; m.visible = ck > .02;
    });
  }

  /* ---------------- things in flight (tmp_at): missiles, rays, blasts ----------------
     NetHack draws them a square at a time with a pause between, so the engine sets the pace;
     we only make the motion between squares smooth and give it light. */
  flyEvent(v, t) {
    const [type, x, y, glyph, style, sym, color, depth] = v;
    if (type === EV.FLY_START) {
      /* a new flight at this depth means any older one at this depth or deeper is over in the engine, even if
         its end never reached us: left alone it would hang there, tumbling on the spot */
      for (const q of this.flights) if (!q.ended && q.depth >= depth) this.endFlight(q, t);
      this.flights.push({ style, sym, color, glyph, kind: flyKind(sym), fx: this.beamFx(glyph), depth, steps: [], segs: [], t0: t, cmd: this.port?.cmdWaits || 0 });
      return;
    }
    const f = this.flights.findLast((q) => !q.ended && q.depth === depth); if (!f) return;
    if (type === EV.FLY_CHANGE) { f.sym = sym; f.color = color; if (!f.kind) f.kind = flyKind(sym); if (f.mesh && isObjSym(sym)) f.spin = true; return; }
    if (type === EV.FLY_END) { this.endFlight(f, t); return; }
    // a step
    if (!f.kind || f.crash) return;   // (NetHack draws the last step of a bottle that broke only once you've named it)
    const back = style === FLY_BACK;   // a tethered aklys on its way back (0022): the square it leaves is clear again
    if (back) f.back = true;
    const i = idx(x, y), keep = !back && (f.style === DISP_BEAM || f.style === DISP_ALL || f.style === DISP_TETHER);
    if (!keep && f.steps.length) { const [px, py] = f.steps[f.steps.length - 1]; const pi = idx(px, py); this.flyCells.delete(pi); this.markRow(py); }
    this.flyCells.add(i); this.markRow(y);
    const first = !f.steps.length;
    f.steps.push([x, y, t, sym, color]);
    if (f.kind === "roll") return;   // the stone itself rolls when it ends (see syncItems)
    if (f.kind === "missile") {
      if (!f.mesh) {
        const c = { sym: isObjSym(sym) ? sym : SYM_O + 2, color, flags: 0, ch: "", glyph: isObjSym(sym) ? glyph : -1, looks: sym === 80 || sym === 81 ? "boomerang" : "" };
        const looks = c.looks || (sym === SYM_O + 2 ? this.looksOf(glyph) : "");
        f.mesh = this.mkItemMesh(c, x, y); f.mesh.uSelf.value = 1;
        if (f.mesh.glint) f.mesh.glint.visible = false;
        f.flat = /boomerang|throwing star/.test(looks);   // spins flat
        f.spin = !f.flat && (sym === 80 || sym === 81 || sym - SYM_O !== 2 || /axe|club|mace|hammer|morning star|flail/.test(looks));   // weapons with a point fly point first, the rest tumble
        f.from = [x + .5, y + .5];
        this.sfx?.missile("fly", this.sfxXZ(null, x, y));
        // a faint streak behind it, so a small thing moving fast still reads
        f.trail = new THREE.Mesh(new THREE.PlaneGeometry(.06, 1), new THREE.MeshBasicMaterial({ color: this.C("#d8dde6"), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        f.trail.rotation.x = -Math.PI / 2; f.trail.renderOrder = 7; this.entRoot.add(f.trail);
        // the hero's throw: a small lunge toward where it goes
        if (cheb(x, y, this.ux, this.uy) === 1) this.lunge(this.P, x, y, t).small = true;
        /* a tethered weapon (an aklys) stays on its cord: the one beside its first square who threw it holds the
           other end, out and back */
        if (f.style === DISP_TETHER) {
          f.holder = cheb(x, y, this.ux, this.uy) === 1 ? this.P : this.ents.find((e) => e.vis > .3 && cheb(x, y, e.x, e.y) === 1 && !(e.x === x && e.y === y)) || null;
          if (f.holder) {
            f.cord = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: this.C("#4a3826"), roughness: .9 }));
            f.cord.castShadow = true; this.entRoot.add(f.cord);
          }
        }
      } else { const L = f.steps[f.steps.length - 2]; f.from = [L[0] + .5, L[1] + .5]; }
    } else if (f.kind === "ray") {
      const st = f.steps, n = st.length;
      if (n >= 3) {   // it bounced (NetHack: "The bolt of fire bounces!"): a flash where it turned, and a spray off it
        const [ax, ay] = st[n - 3], [bx, by] = st[n - 2];
        if ((bx - ax !== x - bx || by - ay !== y - by) && !(x === bx && y === by)) {
          const tint = f.fx === 5 ? "#c8d0e0" : nhc(color); this.flash(bx + .5, .5, by + .5, tint, 1.1, .22, 1.4);
          const c = this.C(tint); for (let q = 0; q < 14; q++) { const a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 2; this.bitList?.push({ x: bx + .5, y: .5, z: by + .5, vx: Math.cos(a) * sp, vy: (Math.random() - .3) * 1.6, vz: Math.sin(a) * sp, g: 4, drag: 2, life: .2 + Math.random() * .25, age: 0, c: [c.r * 1.6 + .2, c.g * 1.6 + .2, c.b * 1.6 + .2], add: f.fx !== 5, sz: 1 }); }
          let pa = n - 3; while (pa > 0 && st[pa][0] === bx && st[pa][1] === by) pa--;   // (straight back, NetHack draws the square it turned on twice: the way in is from before that)
          this.bounceMark(f.fx, bx, by, Math.sign(bx - st[pa][0]), Math.sign(by - st[pa][1]));
        }
      }
      this.addRaySeg(f, x, y, sym, color, t);
      if (!f.origin && f.steps.length >= 2) this.beamOrigin(f, t);
      if (first && cheb(x, y, this.ux, this.uy) === 1) this.lunge(this.P, x, y, t).small = true;
    } else if (f.kind === "blast" || f.kind === "spark") { this.addGlow(f, x, y, color, f.kind === "blast" ? (sym === 100 ? 1.9 : 1.35) : .7, t); if (f.kind === "blast") this.puff(x, y, .55, 0); }
    if (!f.light && (f.kind !== "missile")) f.light = this.fxLights.find((L) => !this.flights.some((q) => q.light === L && !q.done) && !(L.userData.busy > t)) || null;
  }
  /* a potion's bottle breaks (0028), on someone's head or on the floor. A monster's throw is still in the air as far
     as NetHack has drawn it, a square short, and stays there while it asks what to call the potion, though by then
     it has hit you: so the bottle goes the rest of the way here, and breaks when NetHack says it does */
  bottleBreaks(x, y, did, t) {
    const D = did === -2 ? null : this.entFor(did, x, y), lastOf = (q) => q.steps[q.steps.length - 1];
    const f = this.flights.findLast((q) => q.kind === "missile" && !q.done && !q.crash && !(q.ended && t - q.endT > .4) && (!q.steps.length || cheb(lastOf(q)[0], lastOf(q)[1], x, y) <= 1));
    const ty = !D ? .06 : D === this.P ? .78 : Math.max(.15, .2 + .42 * Math.min(1.6, D.baseScale || 1));
    let at = t, fx = x, fy = y;
    if (f) {
      if (!f.mesh && isObjSym(f.sym)) { f.mesh = this.mkItemMesh({ sym: f.sym, color: f.color, flags: 0, ch: "", glyph: f.glyph, looks: "" }, x, y); f.mesh.uSelf.value = 1; if (f.mesh.glint) f.mesh.glint.visible = false; }
      const L = lastOf(f), by = L ? null : this.ents.find((e) => !e.dead && !e.pet && e.vis > .3 && cheb(e.x, e.y, x, y) === 1);   // thrown from the next square: never drawn at all
      if (L || by) {
        fx = L ? L[0] : by.x; fy = L ? L[1] : by.y;
        const here = fx === x && fy === y;   // (already over them: it only has to come down)
        f.crash = { D, x, y, ty, from: [fx + .5, .42, fy + .5], t0: L ? Math.max(t, L[2] + .05) : t, dur: here ? .07 : .25 };
        at = f.crash.t0 + f.crash.dur;
        if (here && f.from) { fx = Math.floor(f.from[0]); fy = Math.floor(f.from[1]); }
      } else f.crash = { D, x, y, ty, from: [x + .5, ty, y + .5], t0: t, dur: .01 };
      // (its last square stays hidden till the engine ends the flight: NetHack still draws the potion there)
    }
    if (D) {
      D.hurtT = at; this.knock(D, fx, fy, .13, at - IMPACT);
      if (D === this.P) { this.heroStruck = true; this.heroHitQ = { at, ax: fx + .5, az: fy + .5 }; this.stopAt(at, .07); }
    }
    const col = f && !this.heroCond?.blind ? f.color : null, o = { x: x + .5, z: y + .5, y: ty, D, dx: x - fx, dz: y - fy };
    this.later(at, () => this.bottleFx(o, col));
  }
  bottleFx(o, color) {
    const R = Math.random, c = this.C(color === null ? "#8d939a" : nhc(color)), D = o.D, L = this.bitList, x = D ? D.dx : o.x, z = D ? D.dz : o.z;
    const lum = Math.max(c.r, c.g, c.b, .05), k = Math.max(1, .5 / lum), cc = [c.r * k, c.g * k, c.b * k];   // (a dark potion still shows)
    if (L) {
      for (let i = 0; i < 16; i++) {   // glass
        const a = R() * Math.PI * 2, sp = .5 + R() * 1.5;
        L.push({ x: x + (R() - .5) * .1, y: o.y, z: z + (R() - .5) * .1, vx: Math.cos(a) * sp + o.dx * .5, vy: .5 + R() * 1.6, vz: Math.sin(a) * sp + o.dz * .5, g: 7, drag: .8, life: .6 + R() * .6, age: 0, c: i < 5 ? [1.5, 1.6, 1.75] : [.5, .55, .6], add: i < 5, sz: 1, tw: i < 5 ? 14 + R() * 10 : 0, ph: R() * 9 });
      }
      for (let i = 0; i < 22; i++) {   // what was in it
        const a = R() * Math.PI * 2, sp = .3 + R() * 1.2;
        L.push({ x: x + (R() - .5) * .12, y: o.y - R() * .1, z: z + (R() - .5) * .12, vx: Math.cos(a) * sp + o.dx * .3, vy: .2 + R() * 1.3, vz: Math.sin(a) * sp + o.dz * .3, g: 7, drag: 1, life: .45 + R() * .5, age: 0, c: cc, add: false, sz: 2 });
      }
      if (L.length > 600) L.splice(0, L.length - 600);
    }
    this.flash(x, o.y, z, color === null ? "#c9d0d8" : nhc(color), .8, .22, .55);
    // a wet patch that dries, and the vapour: "The potion evaporates"
    const m = new THREE.Mesh(this.blobGeo || (this.blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), new THREE.MeshBasicMaterial({ map: this.blobTex(), color: c.clone().multiplyScalar(.35), transparent: true, opacity: 0, depthWrite: false }));
    m.position.set(x + o.dx * .12, .016, z + o.dz * .12); m.scale.setScalar(.75); m.renderOrder = 1; this.entRoot.add(m);
    (this.spills ||= []).push({ m, t0: now(), life: 2.4, x, z, y: o.y, D, c: cc, next: 0, vap: now() + 1.2 });
  }
  updateSpills(t) {
    if (!this.spills?.length) return;
    this.spills = this.spills.filter((s) => {
      const u = (t - s.t0) / s.life; if (u >= 1 && t > s.vap) { this.entRoot.remove(s.m); s.m.material.dispose(); return false; }
      s.m.material.opacity = .6 * Math.min(1, u * 12) * Math.max(0, 1 - u);
      /* it hangs about the hero while NetHack asks what to call it, in the colour the question names */
      if (s.D === this.P && /^Call /.test(this.port?.prompt?.text || "") && t - s.t0 < 60) s.vap = t + .5;
      if (t < s.vap && t > s.next && !reduceMotion) {
        s.next = t + .05; const R = Math.random; for (let k = 0; k < 2; k++) { const a = R() * Math.PI * 2, q = .14 + R() * .24, x = s.D ? s.D.dx : s.x, z = s.D ? s.D.dz : s.z;
        this.bitList?.push({ x: x + Math.cos(a) * q, y: s.D ? .25 + R() * .4 : .05, z: z + Math.sin(a) * q, cx: x, cz: z, vx: 0, vy: .28 + R() * .3, vz: 0, sw: (R() < .5 ? -1 : 1) * (.8 + R()), g: 0, drag: .2, life: .8 + R() * .7, age: 0, c: s.c.map((v) => v * .8), add: true, sz: 2 }); }
      }
      return true;
    });
  }
  /* ---------------- swallowed (swallow.js) ----------------
     The level goes dark from your feet outward and isn't drawn; the wall closes in; out again, the wall falls (or, if
     you struck the blow that did it, tears open) and the level comes up from black. */
  readSwallow(t) {
    const map = this.port.map, ux = this.ux, uy = this.uy; let g = null;
    for (let dy = -1; dy <= 1 && !g; dy++) for (let dx = -1; dx <= 1 && !g; dx++) { const c = map[uy + dy]?.[ux + dx]; if (c && isSwallowSym(c.sym)) g = c; }
    if (g) {
      if (!this.swal || this.swal.out) {
        const mon = MONS[this.speciesOf(g.glyph)];
        this.swal = { t0: t, k: 0, loose: whirls(mon) && !!this.look.fog, name: mon?.[0], br: 0, turn: Math.random() * 20, letters: (this.overview || 0) > .5, col: this.C(nhc(g.color)).clone() };
        for (let y = 0; y < H; y++) this.rowsDirty.add(y);   // (the map was blanked)
      }
      this.swal.want = nhc(g.color);   // (hallucinating, it changes)
    } else if (this.swal && !this.swal.out) {
      const s = this.swal, near = this.ents.some((e) => !e.dead && !e.pet && e.seen && cheb(e.x, e.y, ux, uy) <= 1 && MONS[this.speciesOf(e.glyph)]?.[0] === s.name);
      s.out = { t, torn: !near && s.struck !== undefined && t - s.struck < 1.2 };
    }
  }
  /* the way you struck, swallowed: the last direction key */
  innerDir() {
    const D = { 49: [-1, 1], 50: [0, 1], 51: [1, 1], 52: [-1, 0], 54: [1, 0], 55: [-1, -1], 56: [0, -1], 57: [1, -1] }[this.port.lastKey];
    return D || [Math.sin(this.P.face || 0), Math.cos(this.P.face || 0)];
  }
  innerBits(x, z) {
    const s = this.swal, R = Math.random; if (!s || !this.bitList) return;
    const c = s.col, P = this.P;
    for (let i = 0; i < 12; i++) {
      const a = Math.atan2(z, x) + (R() - .5) * 1.3, sp = .3 + R() * .9;
      this.bitList.push({ x: P.dx + x * .68, y: .35 + R() * .25, z: P.dz + z * .68, vx: -Math.cos(a) * sp, vy: .4 + R(), vz: -Math.sin(a) * sp, g: s.loose ? -.3 : 6, drag: s.loose ? 2.5 : 1, life: .4 + R() * .5, age: 0, c: [c.r * .9 + .04, c.g * .9 + .04, c.b * .9 + .04], add: s.loose, sz: 2 });
    }
  }
  updateSwallow(dt, t) {
    const pu = this.postMat.uniforms, s = this.swal, P = this.P;
    if (!s || !P) { pu.uIn.value.set(0, 0, 0, 0); pu.uInFog.value = 1; if (this.flesh) this.flesh.visible = false; return; }
    if (!this.flesh) { this.insideU = insideUniforms(); this.flesh = buildFlesh(this.insideU); this.scene.add(this.flesh); }
    if (this.grave && !s.out) s.out = { t, torn: false };   // dead in there: you fall in there, and it's gone when the headstone comes
    const U = this.insideU, fast = reduceMotion ? .01 : 1, u = t - s.t0, o = s.out ? Math.max(0, t - s.out.t) : 0;
    const dark = Math.min(1, u / (.28 * fast)), rise = sm(Math.min(1, Math.max(0, (u - .24 * fast) / (.5 * fast))));
    const gone = s.out ? Math.min(1, o / (.42 * fast)) : 0, back = s.out ? sm(Math.min(1, Math.max(0, (o - .34 * fast) / (.75 * fast)))) : 0;
    s.hide = dark >= 1 && back <= 0;
    if (back >= 1) { this.swal = null; this.flesh.visible = false; pu.uIn.value.set(0, 0, 0, 0); pu.uInFog.value = 1; return; }
    const hpF = this.hpmax > 0 ? this.hp / this.hpmax : 1;
    s.br += dt * (1.5 + 2.2 * Math.max(0, 1 - hpF)); s.turn += dt; s.col.lerp(this.C(s.want || "#a8a69d"), Math.min(1, dt * 3));
    const q = s.squeeze, qu = q ? t - q.t : 9, sq = qu >= 0 && qu < .7 ? q.k * Math.sin(Math.min(1, qu / .12) * Math.PI / 2) * Math.exp(-Math.max(0, qu - .12) * 5) : 0;
    const d = s.dent, du = d ? t - d.t : 9, dk = du >= 0 && du < 1 ? d.k * Math.min(1, du * 25) * Math.exp(-du * (s.loose ? 3.2 : 5)) * (s.loose ? 1 : 1 - .35 * Math.sin(du * 22)) : 0;
    const let_ = (this.overview || 0) > .5; if (let_ !== s.letters) { s.letters = let_; for (let dy = -1; dy <= 1; dy++) { this.updateRow(Math.min(H - 1, Math.max(0, this.uy + dy))); } }
    U.uA.value = s.turn; U.uBr.value = s.br; U.uB.value.set(rise, sq, s.out?.torn ? gone : 0, s.out && !s.out.torn ? gone : 0); if (d) U.uD.value.set(d.x, d.z, dk * .32);
    const F = this.flesh; F.visible = s.hide && !s.loose && gone < 1 && !s.letters;
    if (F.visible) { F.position.set(P.dx, 0, P.dz); F.material.color.copy(s.col).lerp(this.C("#8a625a"), .45).multiplyScalar(1.15); const l = Math.max(s.col.r, s.col.g, s.col.b, .01); F.material.emissive.copy(s.col).lerp(F.material.color, .4).multiplyScalar(.11 * Math.min(2.5, .4 / l)); }
    pu.uIn.value.set(P.dx, P.dz, s.out ? (back > 0 ? 1 - back : 0) : s.hide ? 0 : dark, s.loose ? rise * (1 - gone) * (1 - .85 * (this.overview || 0)) : 0);
    pu.uInFog.value = s.out ? back : 1 - dark; pu.uInB.value.copy(U.uB.value); pu.uInD.value.copy(U.uD.value); pu.uInA.value = s.turn;
    { const l = Math.max(s.col.r, s.col.g, s.col.b, .01), k = Math.max(.35, Math.min(.75, l)) / l; pu.uInCol.value.copy(s.col).multiplyScalar(k); }
  }
  /* swallowed, only you and the wall are drawn: the level stays where it is, just not for this picture */
  hideOutside() {
    if (!this.swal?.hide) return null;
    const off = [], keep = (o) => o.isLight || o === this.entRoot || o === this.flesh || o === this.heroRing || o === this.dirRing || (o.userData.inside && !this.swal.out);
    for (const o of this.scene.children) if (o.visible && !keep(o)) { o.visible = false; off.push(o); }
    for (const o of this.entRoot.children) if (o.visible && !(o === this.P.group || o === this.P.blob || o === this.daze?.g || o.isSprite)) { o.visible = false; off.push(o); }
    return () => { for (const o of off) o.visible = true; };
  }
  /* where a ranged blow came from: the square the missile or ray was on before it reached (x, y) */
  flyFrom(x, y) {
    for (let k = this.flights.length - 1; k >= 0; k--) {
      const st = this.flights[k].steps;
      for (let q = st.length - 1; q >= 0; q--) if (st[q][0] !== x || st[q][1] !== y) return [st[q][0], st[q][1]];
    }
    return [this.ux, this.uy];
  }
  fxMat(color, op) {
    return new THREE.MeshBasicMaterial({ color: this.C(nhc(color)).multiplyScalar(1.6), transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false });
  }
  /* where a beam comes from (once its second square gives its way): out of whoever loosed it, if you can see
     them (the hero's wand, a monster's mouth: never the square of one you can't see), a flash there and the beam
     growing out of a point over the half square to its first; its hot head is made here too (updateFlights) */
  beamOrigin(f, t) {
    const [x1, y1] = f.steps[0], [x2, y2] = f.steps[1], dx = Math.sign(x2 - x1), dy = Math.sign(y2 - y1);
    f.origin = true; f.dir0 = [dx, dy];
    if (!dx && !dy) return;
    const sx = x1 - dx, sy = y1 - dy, P = this.P;
    const src = sx === this.ux && sy === this.uy ? P : this.ents.find((e) => !e.dead && !e.leaving && e.seen && e.x === sx && e.y === sy);
    if (!src) return;
    const dark = f.fx === 5, tint = dark ? "#c8d0e0" : nhc(f.color);
    const ax = src.dx + dx * .18, az = src.dz + dy * .18, bx = x1 + .5 - dx * .5, bz = y1 + .5 - dy * .5, len = Math.hypot(bx - ax, bz - az);
    if (len < .05) return;
    const g = new THREE.Group(); g.position.set((ax + bx) / 2, .5, (az + bz) / 2); g.rotation.y = Math.atan2(bx - ax, bz - az); g.renderOrder = 7;
    const taper = (r0, r1, m) => { const geo = new THREE.CylinderGeometry(r1, r0, len, 4, 1); geo.rotateY(Math.PI / 4); geo.rotateX(Math.PI / 2); return new THREE.Mesh(geo, m); };   // narrow at the source, full where it meets the first square
    const cm = new THREE.MeshBasicMaterial({ color: this.C(dark ? "#000000" : "#ffffff"), transparent: true, opacity: .9, blending: dark ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false });
    const hm = dark ? new THREE.MeshBasicMaterial({ color: this.C("#c8d0e0"), transparent: true, opacity: .3, blending: THREE.AdditiveBlending, depthWrite: false }) : this.fxMat(f.color, .55);
    g.add(taper(.004, dark ? .057 : .036, cm), taper(.01, .141, hm)); this.entRoot.add(g);
    f.segs.unshift({ g, t0: t, mats: [cm, hm], base: [.9, dark ? .3 : .55], x0: (ax + bx) / 2, z0: (az + bz) / 2, ux: (bx - ax) / len, uz: (bz - az) / len, len, dir: 1 });
    // the flash where it leaves them, and a spray along its way
    this.flash(ax, .5, az, tint, 1, .2, 1.3); this.flash(ax, .5, az, "#ffffff", .35, .1, 1);
    const c = this.C(tint); for (let q = 0; q < 10; q++) { const sp = 1.5 + Math.random() * 2; this.bitList?.push({ x: ax, y: .5, z: az, vx: dx / Math.hypot(dx, dy) * sp + (Math.random() - .5) * 1.2, vy: (Math.random() - .5) * 1, vz: dy / Math.hypot(dx, dy) * sp + (Math.random() - .5) * 1.2, g: 0, drag: 4, life: .15 + Math.random() * .15, age: 0, c: dark ? [.02, .02, .03] : [c.r * 1.7 + .2, c.g * 1.7 + .2, c.b * 1.7 + .2], add: !dark, sz: 1 }); }
  }
  addRaySeg(f, x, y, sym, color, t) {
    // '|' along z, '-' along x, '\' and '/' on the diagonals (map y grows toward the viewer)
    const g = new THREE.Group(), rot = sym === 74 ? 0 : sym === 75 ? Math.PI / 2 : sym === 76 ? Math.PI / 4 : -Math.PI / 4;   // '\\' runs north-west to south-east
    const len = sym >= 76 ? 1.414 : 1;
    const dark = f.fx === 5;   // a death ray: dark at its heart, a pale edge round it
    const core = new THREE.Mesh(new THREE.BoxGeometry(dark ? .08 : .05, dark ? .08 : .05, len), new THREE.MeshBasicMaterial({ color: this.C(dark ? "#000000" : "#ffffff"), transparent: true, opacity: .9, blending: dark ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false }));
    const halo = new THREE.Mesh(new THREE.BoxGeometry(.2, .2, len), dark ? new THREE.MeshBasicMaterial({ color: this.C("#c8d0e0"), transparent: true, opacity: .3, blending: THREE.AdditiveBlending, depthWrite: false }) : this.fxMat(color, .55));
    g.add(core, halo); g.position.set(x + .5, .5, y + .5); g.rotation.y = rot; g.renderOrder = 7;
    const [ux, uz] = sym === 74 ? [0, 1] : sym === 75 ? [1, 0] : sym === 76 ? [.7071, .7071] : [.7071, -.7071];
    const pv = f.steps[f.steps.length - 2], dir = pv ? Math.sign((x - pv[0]) * ux + (y - pv[1]) * uz) || 1 : 1;
    const sg = { g, t0: t, mats: [core.material, halo.material], base: [.9, dark ? .3 : .55], x0: x + .5, z0: y + .5, ux, uz, len, dir };
    if (f.fx === 6) {   // lightning: the core breaks into a jagged run that jumps about while it's lit
      core.visible = false; sg.zig = [];
      for (let q = 0; q < 4; q++) { const m = new THREE.Mesh(new THREE.BoxGeometry(.04, .04, len / 4 * 1.35), core.material); m.position.z = (q - 1.5) * len / 4; g.add(m); sg.zig.push(m); }
    }
    if (f.fx && f.fx <= 8) this.flash(x + .5, .5, y + .5, dark ? "#c8d0e0" : nhc(color), .6, .12, dark ? .6 : 1.1);   // its head flares as it goes
    if (!this.surf && this.look.blood !== false && (f.fx === 2 || f.fx === 3 || f.fx === 6 || f.fx === 8) && this.visNow[idx(x, y)]) {
      const m_ = f.marked ||= new Set(), ci = idx(x, y);   // what it leaves along its way (marks.js), once a square
      if (!m_.has(ci) && this.markable(f.fx, x, y)) { m_.add(ci); if (f.fx === 8) this.stains.addFloorEffect(8, x + .5, y + .5, .36); else beamMark(this.stains, f.fx, x, y, ux * dir, uz * dir); }
    }
    this.entRoot.add(g); f.segs.push(sg);
  }
  addGlow(f, x, y, color, size, t) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blobTex(), color: this.C(nhc(color)).multiplyScalar(2.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.position.set(x + .5, .45, y + .5); sp.scale.setScalar(size); sp.renderOrder = 7;
    if (f.kind === "blast" && (f.fx === 21 || f.fx === 22) && this.visNow[idx(x, y)]) (f.cells ||= []).push([x, y]);   // (its mark goes down as it ends: endFlight)
    this.entRoot.add(sp); f.segs.push({ g: sp, t0: t, mats: [sp.material], base: [1], pop: true });
  }
  /* the light a round bottle of liquid throws, as a lens does: a wash of its colour, a bright rim where the rays
     cross (the caustic's edge, the curve on the far side) and a hot spot where they focus. The far side (from the
     lamp) is the bottom of the picture; the throw stretches it (see the shine in the frame loop) */
  causticTex() {
    if (this._caus) return this._caus;
    const S = 128, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d");
    const glow = (x, y, r, a, sy = 1) => { g.save(); g.translate(x, y); g.scale(1, sy); const gr = g.createRadialGradient(0, 0, 0, 0, 0, r); gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(.5, `rgba(255,255,255,${a * .35})`); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(-r, -r, 2 * r, 2 * r); g.restore(); };
    glow(64, 70, 50, .26, 1.1);                        // the wash
    g.save(); g.filter = "blur(3px)"; g.strokeStyle = "rgba(255,255,255,.5)"; g.lineWidth = 3;   // the ring where the rays cross
    g.beginPath(); g.ellipse(64, 80, 21, 25, 0, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 5; g.strokeStyle = "rgba(255,255,255,.35)"; g.beginPath(); g.ellipse(64, 84, 21, 25, 0, Math.PI * .15, Math.PI * .85); g.stroke();   // brighter on the far side
    g.restore();
    glow(64, 92, 13, 1);                               // the focus
    glow(64, 92, 5, 1);
    return (this._caus = new THREE.CanvasTexture(c));
  }
  blobTex() {
    if (this._blob) return this._blob;
    const S = 64, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d");
    const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(.35, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    return (this._blob = new THREE.CanvasTexture(c));
  }
  endFlight(f, t) {
    f.ended = true; f.endT = t;
    if (f.cells && !f.cellsDone && !this.surf && this.look.blood !== false) { f.cellsDone = true; const k = f.fx === 21 ? 2 : 3; blastMark(this.stains, f.fx, f.cells, (x, y) => this.markable(k, x, y)); }
    if (f.kind === "missile" && f.mesh && !f.crash && !f.back && f.steps.length) {   // it came down on an empty square: it lands (on someone, the blow is the sound)
      const [x, y] = f.steps[f.steps.length - 1];
      if (!(x === this.ux && y === this.uy) && !this.ents.some((e) => !e.dead && !e.leaving && e.x === x && e.y === y)) this.sfx?.missile("land", this.sfxXZ(null, x, y));
    }
    if (f.kind === "roll" && f.steps.length) {   // where the stone started and where it ended up (rests, or fell in)
      const a = f.steps[0], b = f.steps[f.steps.length - 1];
      (this.rollsDone ||= []).push({ fx: a[0], fy: a[1], tx: b[0], ty: b[1], t: now() });
    }
    for (const [x, y] of f.steps) { this.flyCells.delete(idx(x, y)); this.markRow(y); }
    this.entsDirty = true;   // what landed shows up as an item now
  }
  disposeFlight(f) {
    if (f.cord) { this.entRoot.remove(f.cord); f.cord.geometry.dispose(); f.cord.material.dispose(); }
    if (f.trail) { this.entRoot.remove(f.trail); f.trail.geometry.dispose(); f.trail.material.dispose(); }
    if (f.mesh) { this.entRoot.remove(f.mesh.group); f.mesh.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose?.(); }); }
    for (const sg of f.segs) { this.entRoot.remove(sg.g); sg.g.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); }); for (const m of sg.mats) m.dispose(); }
    if (f.light) f.light.intensity = 0;
    for (const h of [f.head, f.headCore]) if (h) { this.entRoot.remove(h); h.material.dispose(); }
    f.done = true;
  }
  updateFlights(t) {
    const STEP = .05;   // shim_delay_output's pause between squares
    const cmd = this.port?.cmdWaits || 0;
    for (const f of this.flights) {
      if (f.done) continue;
      // NetHack waits for your next command only once everything it threw has landed: a flight still up is stale
      if (!f.ended && f.cmd !== cmd) this.endFlight(f, t);
      const last = f.steps[f.steps.length - 1];
      if (f.crash && f.mesh) {   // the last of its way, into whoever it breaks on
        const q = f.crash, k = Math.min(1, Math.max(0, (t - q.t0) / q.dur)), e = k * k * .5 + k * .5, G = f.mesh.group, D = q.D;
        const tx = D ? D.dx : q.x + .5, tz = D ? D.dz : q.y + .5;
        G.position.set(q.from[0] + (tx - q.from[0]) * e, q.from[1] + (q.ty - q.from[1]) * e + .16 * Math.sin(Math.PI * k), q.from[2] + (tz - q.from[2]) * e);
        f.rx = (f.rx ?? 0) + 15 * (t - (f.lastT ?? t)); G.rotation.x = f.rx; G.scale.setScalar(f.mesh.scale);
        G.visible = k < 1; if (f.trail) f.trail.material.opacity = 0;
      } else if (f.mesh && last) {
        const k = Math.min(1, (t - last[2]) / STEP), tx = last[0] + .5, tz = last[1] + .5;
        const px = f.from[0] + (tx - f.from[0]) * k, pz = f.from[1] + (tz - f.from[1]) * k;
        const G = f.mesh.group; G.position.set(px, .42 + .05 * Math.sin(Math.PI * k), pz);
        if (f.spin) {
          /* it tumbles while it flies; once it has reached its square and NetHack holds it there (a message, a
             pause), the tumble dies away and it rights itself instead of spinning on the spot */
          const dtf = Math.min(.05, Math.max(0, t - (f.lastT ?? t))), held = Math.max(0, t - last[2] - STEP);
          const sp = Math.max(0, 1 - held / .3);
          f.rx = (f.rx ?? 0) + 13 * sp * dtf; f.ry = (f.ry ?? 0) + 7 * sp * dtf;
          if (sp < 1) { const TAU = Math.PI * 2, e = Math.min(1, dtf * 6 * (1 - sp)); f.rx += (Math.round(f.rx / TAU) * TAU - f.rx) * e; f.ry += (Math.round(f.ry / TAU) * TAU - f.ry) * e; }
          G.rotation.x = f.rx; G.rotation.y = f.ry;
        }
        else if (f.flat) G.rotation.set(.15, t * 22, 0);
        else { G.rotation.set(0, Math.atan2(tx - f.from[0], tz - f.from[1]), 0); }
        G.scale.setScalar(f.mesh.scale);
        G.visible = !f.ended || t - f.endT < STEP;
        if (f.trail) {
          const dx = tx - f.from[0], dz = tz - f.from[1], L = Math.hypot(dx, dz), moving = L > 0 && k < 1 && G.visible;
          const len = Math.min(.9, .25 + .65 * k) * (L ? 1 : 0);
          f.trail.scale.y = Math.max(.01, len);
          f.trail.position.set(px - (L ? dx / L : 0) * len / 2, .42, pz - (L ? dz / L : 0) * len / 2);
          f.trail.rotation.z = Math.atan2(dx, dz);
          f.trail.material.opacity = moving ? .32 : Math.max(0, f.trail.material.opacity - .08);
        }
      }
      if (f.cord) {
        const G = f.mesh?.group, H = f.holder, show = !!G && G.visible && !!H && !H.dead;
        f.cord.visible = show;
        if (show) {
          const a = this.tmpA || (this.tmpA = new THREE.Vector3()), b = this.tmpB || (this.tmpB = new THREE.Vector3());
          a.set(H.dx + Math.sin(H.face || 0) * .15, .45 + (H.hop || 0), H.dz + Math.cos(H.face || 0) * .15); b.copy(G.position);
          const L = a.distanceTo(b);
          f.cord.position.copy(a).add(b).multiplyScalar(.5); f.cord.scale.set(.018, .018, Math.max(.01, L));
          f.cord.lookAt(b); f.cord.position.y -= Math.min(.12, L * .05);   // it sags a little
        }
      }
      // rays and blasts: each square flares as it's drawn, holds, and everything fades after the end. A ray goes
      // out from the back: its light drains from where it came from toward its head, so it reads as having gone
      const fade = f.ended ? Math.max(0, 1 - (t - f.endT) / .35) : 1;
      const fdt = Math.min(.05, Math.max(0, t - (f.lastT ?? t)));
      if (f.kind === "ray" && last) {   // its hot head: a round glow leading it, over the flat end of its last square
        const st = f.steps, pv = st.length > 1 ? st[st.length - 2] : null, dr = pv && (pv[0] !== last[0] || pv[1] !== last[1]) ? [Math.sign(last[0] - pv[0]), Math.sign(last[1] - pv[1])] : f.dir0 || [0, 0];
        if (!f.head) {
          const dark = f.fx === 5;
          f.head = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blobTex(), color: this.C(dark ? "#c8d0e0" : nhc(last[4])).multiplyScalar(dark ? 1.2 : 2.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
          f.head.renderOrder = 8; this.entRoot.add(f.head);
          f.headCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blobTex(), color: this.C(dark ? "#000000" : "#ffffff").multiplyScalar(dark ? 1 : 1.6), transparent: true, opacity: 0, blending: dark ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false }));
          f.headCore.renderOrder = 8; this.entRoot.add(f.headCore);
        }
        const hx = last[0] + .5 + dr[0] * .45, hz = last[1] + .5 + dr[1] * .45, ek = f.ended ? (t - f.endT) / .28 : 0;
        const flare = f.ended ? (ek < .25 ? 1 + ek * 2.4 : Math.max(0, 1.6 * (1 - (ek - .25) / .75))) : 1;   // where it stops: a last flare, and out
        const pulse = 1 + .12 * Math.sin(t * 38 + f.t0), sz = (f.fx === 6 ? .5 + .2 * Math.random() : .55) * pulse * Math.max(.3, flare);
        f.head.position.set(hx, .5, hz); f.head.scale.setScalar(sz); f.head.material.opacity = Math.min(1, .85 * flare);
        f.headCore.position.set(hx, .5, hz); f.headCore.scale.setScalar(sz * .42); f.headCore.material.opacity = Math.min(1, .9 * flare);
      }
      const nSeg = f.segs.length;
      for (const [si, sg] of f.segs.entries()) {
        const fade = f.ended ? (f.kind === "ray" ? Math.max(0, 1 - (t - f.endT - .24 * si / Math.max(1, nSeg - 1)) / .16) : Math.max(0, 1 - (t - f.endT) / .35)) : 1;
        if (f.kind === "ray") { this.beamEmit(f, sg, t, fdt); if (sg.zig && t - (sg.zigT || 0) > .04) { sg.zigT = t; for (const m of sg.zig) { m.position.x = (Math.random() - .5) * .14; m.position.y = (Math.random() - .5) * .09; m.rotation.y = (Math.random() - .5) * .7; m.rotation.x = (Math.random() - .5) * .4; } } }
        const age = t - sg.t0, pop = sg.pop ? Math.min(1, age / .06) * (1 + .5 * Math.exp(-age * 8)) : 1 + 1.2 * Math.exp(-age * 14);
        sg.mats.forEach((m, q) => { m.opacity = Math.min(1, sg.base[q] * pop * fade); });
        if (sg.pop) sg.g.material.rotation = age * .6;
      }
      if (f.light && last) {
        const flick = f.fx === 6 ? .4 + .9 * Math.random() : f.fx === 2 ? .75 + .25 * Math.random() : .85 + .15 * Math.sin(t * 40 + f.t0);
        f.light.color.copy(this.C(nhc(last[4]))).lerp(new THREE.Color(1, 1, 1), .25);
        f.light.position.set(last[0] + .5, .7, last[1] + .5);
        f.light.intensity = (f.kind === "blast" ? 9 : f.kind === "spark" ? 5 : 6) * fade * flick;
        f.light.distance = f.kind === "blast" ? 6 : 4.5;
      }
      f.lastT = t;
      if (f.ended && t - f.endT > .45 && !(f.crash && t < f.crash.t0 + f.crash.dur + .1)) this.disposeFlight(f);
    }
    if (this.flights.some((f) => f.done)) this.flights = this.flights.filter((f) => !f.done);
  }

  updateEnt(e, dt, t) {
    const P = this.P, isP = e === P;
    // hostiles used to move in stop-motion (held poses, few frames); smooth read better, so it's off.
    // STOP_MOTION brings it back for comparison (lineup.html can show both).
    const stop = STOP_MOTION && !isP && !e.pet;
    const tq = stop ? Math.floor(t * 9) / 9 : t;
    let jx = 0, jz = 0;
    if (e.path) this.walkOn(e, t);
    if (e.anim) {
      let k = (t - e.anim.t0) / e.anim.dur; if (k >= 1) k = 1; if (k < 0) k = 0;
      if (stop && k < 1) { const st = Math.floor(k * 4); k = st / 4; jx = (hq(e.phase * 31 + st + e.anim.t0) - .5) * .05; jz = (hq(e.phase * 17 + st + e.anim.t0) - .5) * .05; }
      const pp = this.animAt(e.anim, k); e.dx = pp[0]; e.dz = pp[1]; e.hop = Math.sin(Math.PI * k) * .07; if (k >= 1) e.anim = null;
    } else { e.hop = 0; e.dx = e.x + .5; e.dz = e.y + .5; }
    const tp = e.tele;   // teleporting: it finishes what it was doing where it stood, and goes from there
    const tpHere = tp && tp.ox != null && tp.out != null && t < tp.out + TELE_OUT;
    if (tpHere) { e.dx = tp.ox + .5; e.dz = tp.oy + .5; }
    else if (tp && tp.lx != null && (e.x !== tp.lx || e.y !== tp.ly)) { e.dx = tp.lx + .5; e.dz = tp.ly + .5; }   // it comes back where it landed, and goes on from there
    e.teleHid = !!tp && !tpHere && (tp.in == null || t < tp.in);   // between the two: nowhere, not even its shadow
    let ox = 0, oz = 0, up = 0, lean = 0, roll = 0, sq = 0;
    e.pose = null;
    while (e.lunge && e.lunge.next && t >= e.lunge.next.t0) e.lunge = e.lunge.next;   // a combo's next blow
    if (e.lunge && e.lunge.motion) {   // a blow: its motion's pose (motions.js); hostiles keep to stop-motion
      let u = (t - e.lunge.t0) / (e.lunge.ts || 1);
      if (u >= durOf(e.lunge.motion, e.lunge.o)) e.lunge = e.lunge.next || null;
      else if (u > 0) {
        if (stop) u = Math.floor(u * 12) / 12;
        const p = e.pose = poseAt(e.lunge.motion, u, e.lunge.o), L = Math.hypot(e.lunge.dx, e.lunge.dz) || 1, fx = e.lunge.dx / L, fz = e.lunge.dz / L;
        ox += fx * p.fwd + fz * p.side; oz += fz * p.fwd - fx * p.side; up = p.up; lean = p.lean; roll = p.roll; sq = p.sq;
      }
    } else if (e.lunge) {   // a nudge: bumping into something
      let k = (t - e.lunge.t0) / .2;
      if (k >= 1) e.lunge = null;
      else if (k > 0) { if (stop) k = Math.floor(k * 3) / 3 + .17; const s = Math.sin(Math.PI * Math.min(1, k)) * (e.lunge.small ? .12 : .3), L = Math.hypot(e.lunge.dx, e.lunge.dz) || 1; ox += e.lunge.dx / L * s; oz += e.lunge.dz / L * s; }
    }
    if (e.kick) {
      const kk = t - e.kick.t0;
      if (kk > .4) e.kick = null;
      else if (kk > 0) { let s = kk < .05 ? kk / .05 : Math.pow(Math.max(0, 1 - (kk - .05) / .33), 2); if (stop) s = Math.round(s * 3) / 3; ox += e.kick.x * s; oz += e.kick.z * s; }
    }
    e.flinchA = 0;
    if (e.flinch) {
      const fl = reduceMotion ? null : flinchAt(e.flinch, t - e.flinch.t0, e.face);
      if (t - e.flinch.t0 > .7) e.flinch = null;
      else if (fl) { lean += fl.lean; roll += fl.roll; sq += fl.sq; e.flinchA = fl.a; e.flinchS = fl.s; }
    }
    if (e.jolt) {   // lightning through it (elemHit): it convulses
      const u = t - e.jolt.t0;
      if (u > e.jolt.d) e.jolt = null; else if (u > 0 && !reduceMotion) { const k = e.jolt.k * (1 - u / e.jolt.d), R = Math.random; ox += (R() - .5) * .07 * k; oz += (R() - .5) * .07 * k; roll += (R() - .5) * .3 * k; sq += (R() - .5) * .12 * k; }
    }
    if (e.choke) {   // poison gas: it hunches over, choking
      const u = (t - e.choke.t0) / e.choke.d;
      if (u > 1) e.choke = null; else if (u > 0) { const k = Math.sin(Math.PI * Math.min(1, u * 1.3)); sq += .09 * k; lean += .18 * k + (reduceMotion ? 0 : .03 * Math.sin(t * 30) * k); }
    }
    if (e.slump) {   // sleep: it sways and sags as it goes under
      const u = (t - e.slump.t0) / e.slump.d;
      if (u > 1) e.slump = null; else if (u > 0) { const k = Math.sin(Math.PI * u); roll += e.slump.sd * .28 * k; sq += .1 * k; lean += .1 * k; }
    }
    if (e.brace) {   // it took something and shrugged it off (shieldJuice): squashed, and springing back
      const u = t - e.brace.t0;
      if (u > .6) e.brace = null; else if (u > 0 && !reduceMotion) sq += e.brace.k * Math.exp(-u * 8) * Math.cos(u * 24);
    }
    if (e.pet && !e.leaving) {
      // the pet notices what you notice, and leans on you when you are hurt
      let fo = null, fd = 9;
      for (const o of this.ents) { if (o.leaving || o.pet || !(o.seen || o.shine)) continue; const d = cheb(o.x, o.y, e.x, e.y); if (d < fd && d <= 4) { fd = d; fo = o; } }
      e.foe = fo;
      const lt = (!fo && !e.anim && this.hp / this.hpmax < .45 && cheb(e.x, e.y, P.x, P.y) === 1) ? .13 : 0; e.leanK = (e.leanK || 0) + (lt - (e.leanK || 0)) * Math.min(1, dt * 3);
      if (e.leanK > .001) { const dx = P.dx - e.dx, dz = P.dz - e.dz, L = Math.hypot(dx, dz) || 1; ox += dx / L * e.leanK; oz += dz / L * e.leanK; }
      const still = t - Math.max(e.lastMoveT, P.lastMoveT);
      e.rest = cheb(e.x, e.y, P.x, P.y) <= 1 ? (still > 9 ? 3 : still > 3 ? 1 : 0) : 0;
    }
    if (!isP && !stop) { this.watchAndDrag(e, dt); lean += e.leanD; }
    const hk = t < e.hurtT ? 0 : Math.max(0, 1 - (t - e.hurtT) / .32), shake = hk * .045 * Math.sin(t * 85);
    /* on stairs, a figure stands on a tread: up stairs two steps above the floor, down stairs two steps down
       into their pit (the treads run east; see syncProps). It eases there as it arrives and off as it leaves. */
    const inn = isP && this.swal && !this.swal.out;   // swallowed: whatever you stood on isn't under you
    const sp = inn ? null : this.props.get(idx(e.x, e.y)), skey = sp && sp.key.startsWith("stairs") ? sp.key : null;
    const tr = isP && this.trans, wayKey = tr && (tr.mode === "out" ? tr.key : sp && STAIR[sp.key] ? sp.key : null);
    if (wayKey) {
      /* taking them: down the treads into the well and on out of sight, or up the flight and on up;
         arriving, the same way back, out of the dark to the tread you stand on */
      const D = stairDur(wayKey), el = t - tr.t0, tau = tr.mode === "out" ? Math.min(D, el) : Math.max(0, D - el);
      const [px, py, hop] = stairPose(wayKey, tau);
      e.stX = px; e.stY = py + hop; this.standY = stairPose(wayKey, 0)[1];
      if (tau > 0 && wayKey.startsWith("stairs")) e.faceT = tr.mode === "out" ? Math.PI / 2 : -Math.PI / 2;
      if (tr.mode === "in" && el > D) this.trans = null;
    } else {
      if (tr && tr.mode === "in") this.trans = null;   // arrived, but not onto a stair after all
      // on a fountain, a figure stands in the water (or at a town's well): FOUNT_STAND, fountains.js
      /* on a boulder's square (NetHack: "you can squeeze yourself into a small crevice"), a figure crouches in at
         the near side of it, and the boulder sits propped up and back over them (see the items' update) */
      const fo = sp && sp.key.startsWith("fountain"), fst = fo && FOUNT_STAND[sp.key.split(":")[1]], si = sp && sp.key === "sink", al = sp && sp.key.startsWith("altar"), th = sp && sp.key === "throne", bo = this.items.get(idx(e.x, e.y))?.kind === "boulder";
      // on a throne, a figure steps up, turns and sits once it has stopped; it stands to fight, or when it can't sit
      if (e.lunge || t - e.hurtT < .4) e.upTill = t + 3;
      const sit = th && !e.anim && !e.dead && !e.leaving && t - (e.lastMoveT || 0) > .4 && !(t < e.upTill) && !(isP && (this.grave || this.fallT !== undefined || this.rideY || isDown(this.heroCond)));
      e.sitK = (e.sitK || 0) + ((sit ? 1 : 0) - (e.sitK || 0)) * Math.min(1, dt * 7);
      const [sx, sy] = skey ? stairPose(skey, 0) : fo ? [fst[0], fst[1]] : al ? [0, ALTAR.sy] : th ? [0, sit ? THRONE.seat : THRONE.sy] : [0, 0], sz = fo ? fst[2] : al ? ALTAR.sz : th ? (sit ? THRONE.z : THRONE.sz) : si ? .34 : bo ? .42 : skey ? 0 : e.dead ? 0 : (this.items.get(idx(e.x, e.y))?.room || 0) * .5, ke = Math.min(1, dt * 11);
      e.sqzK = (e.sqzK || 0) + ((bo ? 1 : 0) - (e.sqzK || 0)) * Math.min(1, dt * 8);
      e.stX = (e.stX || 0) + (sx - (e.stX || 0)) * ke; e.stY = (e.stY || 0) + (sy - (e.stY || 0)) * ke; e.stZ = (e.stZ || 0) + (sz - (e.stZ || 0)) * ke;
    }
    ox += e.stX; oz += e.stZ || 0;
    if (!inn) ox += this.throneSide(e.dx + ox, e.dz + oz);
    e.climb = inn ? 0 : this.altarLift(e.dx + ox, e.dz + oz);
    if (!inn && !(isP ? this.heroCond?.lev || this.heroCond?.fly : e.parts.float || e.parts.fly || e.type === "bat" || e.type === "feye")) e.climb += this.pitDrop(e.dx + ox, e.dz + oz);
    this.footShadow(e, ox, oz, t);
    e.group.position.set(e.dx + ox + shake + jx, e.hop + up + e.stY + e.climb + (isP ? this.rideY || 0 : 0), e.dz + oz + jz);
    const qk = e.sqzK || 0;   // squeezed in: crouched low and broad
    e.group.rotation.x = lean + .22 * qk; e.group.rotation.z = roll; e.group.scale.set((1 + sq * .5) * (1 + .1 * qk), (1 - sq) * (1 - .3 * qk), (1 + sq * .5) * (1 + .1 * qk)).multiplyScalar(this.look.fig || 1);   // (Look > Figures: all of them a little larger)
    if (e.sitK > .01) { e.group.rotation.x -= .07 * e.sitK; e.group.scale.y *= 1 - .12 * e.sitK; }   // seated: lower, leaning back
    if (e.proudT !== undefined) { const k = (t - e.proudT) / .6; if (k >= 1) e.proudT = undefined; else if (k > 0 && !reduceMotion) e.group.position.y += Math.abs(Math.sin(k * Math.PI * 2)) * .13 * (1 - k * .5); }
    if (e.grow) { const k = (t - e.grow.t0) / .75; if (k >= 1) e.grow = null; else { const u = Math.max(0, k), g = e.grow.from + (1 - e.grow.from) * (1 - Math.pow(1 - u, 3)) + (reduceMotion ? 0 : Math.sin(u * Math.PI) * .12 * (1 - u)); e.group.scale.multiplyScalar(g); } }
    if (e.outOf) {   // out of a tree's crown (a kicked tree's bees)
      const o = e.outOf, k = (t - o.t0) / .45, gp = e.group.position;
      if (k >= 1) e.outOf = null;
      else { const u = Math.max(0, k), s = 1 - (1 - u) * (1 - u); gp.set(o.x + (gp.x - o.x) * s, o.y + (gp.y - o.y) * s, o.z + (gp.z - o.z) * s); if (k < 0) e.group.scale.setScalar(.001); }
    }
    if (tp) {
      const sc = e.group.scale;
      if (tp.out != null && t < tp.out) { /* still here */ }
      else if (tp.out != null && tp.ox != null && t < tp.out + TELE_OUT) { const k = (t - tp.out) / TELE_OUT, w = (1 - k) * (1 - k); sc.x *= w; sc.z *= w; sc.y *= 1 + .9 * k; }   // drawn up into a thread
      else if (e.teleHid) sc.setScalar(.001);   // nowhere
      else {   // out of a thread, and a little past itself
        const k = (t - tp.in) / TELE_IN;
        if (k >= 1) { e.tele = null; if (tp.lx != null && (e.x !== tp.lx || e.y !== tp.ly)) this.moveEnt(e, e.x, e.y); }
        else { const u = Math.max(0, k), w = 1 - Math.pow(1 - u, 3) + Math.sin(u * Math.PI) * .14 * (1 - u); sc.x *= Math.max(.02, w); sc.z *= Math.max(.02, w); sc.y *= 1 + .9 * (1 - u) * (1 - u) - Math.sin(u * Math.PI) * .07; }
      }
    }
    if (e.popT !== undefined) { const k = (t - e.popT) / .4; if (k >= 1) e.popT = undefined; else { const w = Math.sin(k * Math.PI * 2.5) * (1 - k) * .3; e.group.scale.x *= 1 - w * .6; e.group.scale.z *= 1 - w * .6; e.group.scale.y *= 1 + w; } }
    if (e.parts.watch) e.faceT = Math.atan2(P.dx - e.dx, P.dz - e.dz);
    else if (e.lunge || e.dead) { /* keeps facing its blow */ }
    else if (e.sitK > .3 && !e.anim) e.faceT = 0;   // on a throne: facing out from it (the head still follows you)
    else if (e.pet && e.foe && !e.anim) e.faceT = Math.atan2(e.foe.dx - e.dx, e.foe.dz - e.dz);
    else if (!isP && !e.pet && !e.anim && e.seen && cheb(e.x, e.y, P.x, P.y) <= 6) e.faceT = Math.atan2(P.dx - e.dx, P.dz - e.dz);
    else if (e.pet && e.rest > 0 && !e.anim) e.faceT = Math.atan2(P.dx - e.dx, P.dz - e.dz) + (e.rest >= 3 ? 1.3 : 0);
    if (!stop || tq !== e.lastQ) {
      // standing, a watcher's body comes round slowly: its head is already on you
      const slow = !isP && !e.pet && !e.anim && !e.lunge && !e.dead && (e.lookK || 0) > .5;
      const step = stop ? (e.lastQ === undefined ? 1 : Math.min(.5, (tq - e.lastQ) * 10)) : Math.min(1, dt * (slow ? 2.2 : 10)); e.lastQ = tq;
      let da = e.faceT - e.face; da = ((da + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; e.face += da * step;
    }
    e.group.rotation.y = e.face;
    // the pet is the only other warm thing: it catches the lamp
    let wr = 0, wg = 0, wb = 0;
    if (e.pet) { const d = Math.hypot(e.dx - this.lampLight.position.x, e.dz - this.lampLight.position.z), w = this.lampLevel * Math.max(0, 1 - d / (this.lightRadius + 1.4)); wr = .16 * w; wg = .075 * w; wb = .025 * w; }
    const hc = e.hurtC && t - e.hurtT < .5 ? e.hurtC : null;   // a beam's hurt flashes its own colour (elemHit), a blow's is red
    for (const m of e.bodyMats) m.emissive.setRGB(hk * (hc ? hc.r * .4 : .55) + wr, hk * (hc ? hc.g * .4 : .05) + wg, hk * (hc ? hc.b * .4 : .02) + wb);
    const ph = e.phase, I = e.inner;
    if (e.frost && t - e.frost.t0 >= e.frost.d) e.frost = null;
    const fzT = e.frost ? e.frost.at : null, tt = fzT ?? tq;   // frozen stiff (elemHit): it holds the pose it was in
    switch (e.type) {
      case "player":
        e.cond = this.grave || this.fallT !== undefined ? Object.assign({}, this.heroCond, { out: true, sleep: false, dead: true }) : this.heroCond || null;   // dead: down, the eyes shut
        heroIdle(e, fzT ?? t); this.heroFeet(e, t);
        if (e.sitK > .01 && e.parts.feet) for (const f of e.parts.feet) { f.position.z += .2 * e.sitK; f.position.y += .03 * e.sitK; }   // the feet stick out over the edge of the seat
        if (this.grave) this.tendGrave(e, t);
        this.rideSteed(e, t);
        { const dk = t - (e.dressT ?? -9); if (dk < .5) { const a = Math.sin(dk * 22) * Math.exp(-dk * 8) * .08; e.inner.scale.set(1 + a * .5, 1 - a, 1 + a * .5); } else if (e.inner.scale.y !== 1) e.inner.scale.set(1, 1, 1); }   // the settle after dressing
        if (e.cond && (e.cond.sleep || e.cond.out) && !this.grave && !reduceMotion && t > (e.zzAt || 0)) {   // asleep: a slow breath of pale motes from the face
          e.zzAt = t + .8 + Math.random() * .5;
          this.bitList?.push({ x: e.dx + (Math.random() - .5) * .05, y: .3, z: e.dz - .1, vx: .04, vy: .16, vz: 0, g: 0, drag: .4, life: 1.8, age: 0, c: [.8, .85, .95], add: true, sz: 2 });
        }
        if (e.pose) { poseHero(e, e.pose, e.lunge.side); e.posed = true; } else if (e.posed) { unposeHero(e); e.posed = false; }
        if (e.act) heroAct(this, e, t, dt);   // a kick's aftermath, a meal, a rest (acts.js)
        else lampWithHand(e, !!e.pose?.bal);
        overlap(e, dt, !!(e.act || e.pose));   // the hood's point and a cloak trail the body (acts.js)
        if (e.grapCast?.done) e.grapCast = null;
        if (e.parts.lash) {   // a whip's lash: it trails on the floor, and on a blow it unrolls and cracks at the tip (a hose, a hook's rope: lash.js)
          const lu = e.lunge && e.lunge.motion ? (t - e.lunge.t0) / (e.lunge.ts || 1) : -1, ll = e.lunge ? Math.hypot(e.lunge.dx, e.lunge.dz) || 1 : 1;
          const S = e.lunge ? whipAt(e.lunge.motion, lu, (this.lashV ||= new THREE.Vector3()).set(e.lunge.dx / ll, 0, e.lunge.dz / ll)) : null;
          e.parts.lash.cast = e.grapCast || null;   // (on the entity: a hook wielded for the cast rebuilds the figure)
          const c = e.parts.lash.update(t, S, e.stY || 0, (this.lashF ||= new THREE.Vector3()).set(Math.sin(e.face), 0, Math.cos(e.face)));
          if (c && e.parts.lash.kind === "whip") { this.flash(c.x, c.y, c.z, "#f4efe2", .28, .07, .9); this.sparkle(c.x, c.y, c.z, 4, "crackle", .12); }
        }
        heroStreaks(e, t);   // a katana's arc, a monk's fists (roles.js)
        twoHands(e);   // a two-handed weapon: the other hand back on its grip, wherever the blow took it (gear.js)
        if (e.parts.breath && !reduceMotion && t > (e.breathAt || 0)) {   // a Valkyrie's breath smokes in the cold
          e.breathAt = t + 2.6 + Math.random() * 1.4;
          const fx = Math.sin(e.face), fz = Math.cos(e.face), R = Math.random;
          for (let q = 0; q < 7; q++) this.bitList?.push({ x: e.dx + fx * .2, y: .76 + (e.hop || 0), z: e.dz + fz * .2, vx: fx * (.25 + R() * .25) + (R() - .5) * .12, vy: .02 + R() * .08, vz: fz * (.25 + R() * .25) + (R() - .5) * .12, g: -.12, drag: 1.6, life: .9 + R() * .6, age: 0, c: [.82, .85, .88], add: false, sz: R() < .5 ? 1 : 2 });
        }
        break;
      case "kitten": {
        const pose = e.rest >= 3 ? 2 : e.rest >= 1 ? 1 : 0; e.poseK = (e.poseK || 0) + (pose - (e.poseK || 0)) * Math.min(1, dt * 4);
        const sit = Math.min(1, e.poseK), curl = Math.max(0, e.poseK - 1), br = curl > .5 ? .035 * Math.sin(t * 1.6 + ph) : .02 * Math.sin(t * 3 + ph);
        I.rotation.x = -.32 * sit * (1 - curl); I.position.y = -.035 * curl;
        const base = e.baseScale || 1;
        I.scale.set(base * (1 + .12 * curl), base * (1 + br) * (1 - .33 * curl), base * (1 - .18 * curl));
        if (e.parts.tail) { e.parts.tail.rotation.z = Math.sin(t * (2.2 - 1.6 * sit) + ph) * .5 * (1 - .8 * curl); e.parts.tail.rotation.y = curl * 1.2; }
        e.eyesClosed = curl > .7;
        e.alarmK = (e.alarmK || 0) + ((e.foe ? 1 : 0) - (e.alarmK || 0)) * Math.min(1, dt * 6);
        const al = e.alarmK, idle = !e.anim && t - P.lastMoveT > .7 && cheb(e.x, e.y, P.x, P.y) <= 2;
        const tg = e.foe || (idle && e.pet ? P : null); let hy = 0, hx = 0;
        if (tg && curl < .5) { let a = Math.atan2(tg.dx - e.dx, tg.dz - e.dz) - e.face; a = Math.atan2(Math.sin(a), Math.cos(a)); hy = Math.max(-1.1, Math.min(1.1, a)); hx = e.foe ? .12 : -.5; }
        e.hy = (e.hy || 0) + (hy - (e.hy || 0)) * Math.min(1, dt * 5); e.hx = (e.hx || 0) + (hx - (e.hx || 0)) * Math.min(1, dt * 4);
        if (e.parts.head) e.parts.head.rotation.set(e.hx, e.hy, 0);
        if (e.parts.ears) e.parts.ears.forEach((er, q) => { er.rotation.x = -1.1 * al; er.rotation.z = (q ? -1 : 1) * .55 * al; });
        I.scale.y *= 1 + .1 * al;
        if (e.parts.tail) { e.parts.tail.rotation.x = -.6 + .45 * al; e.parts.tail.scale.set(1 + 1.3 * al, 1, 1 + 1.3 * al); }
        break;
      }
      default:
        idleBody(e, tt, fzT ?? t);
        if ((e.pet || e.rested) && e.parts.kind === "quad") this.petRest(e, dt, t);
        if (e.parts.form === "cat") this.catMood(e, dt, t);
    }
    if (!isP && (e.pose || e.accents || e.flinchA)) accentBody(e);
    if (isP) return;
    const tv = e.dead ? (e.seen && t - e.deathT < (e.pet ? 1.5 : .9) ? 1 : 0) : ((e.seen && !e.leaving) || (e.tele?.out != null && t < e.tele.out + TELE_OUT) ? 1 : 0);
    e.vis += (tv - e.vis) * Math.min(1, dt * (tv > e.vis ? 8 : 3));
    e.uSelf.value = e.vis;
    // eyeshine: what infravision gives you is two points in the dark, and they blink
    e.shineV = (e.shineV || 0) + (((e.shine && !e.leaving) ? 1 : 0) - (e.shineV || 0)) * Math.min(1, dt * (e.shine ? 5 : 2.5));
    if (!e.blinkAt || t > e.blinkAt + .14) e.blinkAt = t + 2 + Math.random() * 6;
    const blink = t > e.blinkAt && e.vis < .5;
    const ev = Math.max(e.vis, e.shineV);
    if (!e.parts.big) { const sc = 1 + 1.1 * e.shineV * (1 - e.vis), sy = (blink || e.eyesClosed) ? .12 : 1; for (const o of e.parts.eyes) o.scale.set(sc, sc * sy, sc); }
    { const glow = (1 + .6 * e.shineV * (1 - e.vis)) * (1 + .9 * (e.pose?.fz || 0)); for (const m of e.parts.eyeMats) m.color.copy(m.userData.base).multiplyScalar(glow); }
    e.eyeSelf.value = ev;
    e.group.visible = e.vis > .01 || ev > .01;
    if (e.burstAt !== undefined) {
      const k = 1 - Math.min(1, Math.max(0, (e.burstAt - t) / .4));
      if (t >= e.burstAt) e.group.visible = false;
      else if (k > 0) { const sw = 1 + .45 * k * k + .05 * k * Math.sin(t * 90); e.group.scale.multiplyScalar(sw); }
    }
    if (!e.meshes) { e.meshes = []; e.inner.traverse((o) => { if (o.isMesh && o.castShadow) e.meshes.push(o); }); }
    const cs = e.vis > .4; if (cs !== e.cs) { e.cs = cs; for (const o of e.meshes) o.castShadow = cs; }
    if (e.dead && e.dust !== undefined) this.dustAway(e, t);
    else if (e.dead && e.body) this.fallDead(e, t, stop);
    else if (e.dead && e.parts.crumble && !stop) this.crumble(e, t);
    else if (e.dead) {
      // it falls over, in a few held frames, and then the floor takes it
      const dk = Math.min(1, Math.max(0, (t - e.deathT - IMPACT) / .34)), q = stop ? Math.ceil(dk * 4) / 4 : sm(dk);
      if (!e.topSide) e.topSide = Math.random() < .5 ? -1 : 1;
      const sink = Math.max(0, t - e.deathT - (e.pet ? 1.5 : .75)) * .3, I = e.inner;
      const fall = e.parts.fall || "topple", bs = e.baseScale || 1;
      if (fall === "drop") { I.position.y = -.42 * q - sink; I.rotation.z = e.topSide * .5 * q; }
      else if (fall === "flip") { I.rotation.z = e.topSide * Math.PI * .92 * q; I.position.y = .14 * Math.sin(Math.PI * q) - sink; }
      else if (fall === "slump") { I.scale.set(bs * (1 + .3 * q), bs * (1 - .75 * q), bs * (1 + .3 * q)); I.position.y = -sink; }
      else { I.rotation.z = e.topSide * 1.42 * q; I.position.y = -sink; }
    }
    if (e.leaving && ev < .01 && t - e.leaving > .3) e.gone = true;
  }

  /* life between turns. A head follows the hero while it has you in sight and near (a pet's own head is
     petRest's); standing, the body comes round after it. Starting and stopping, the body leans into the
     change, and what hangs off it (a tail, a cloak) trails behind and swings out on the turns. */
  watchAndDrag(e, dt) {
    const P = this.P, near = cheb(e.x, e.y, P.x, P.y);
    const tg = !e.dead && !e.leaving && !e.pet && e.seen && near <= 7 ? P : null;
    let ly = 0;
    if (tg) { let a = Math.atan2(tg.dx - e.dx, tg.dz - e.dz) - e.face; a = Math.atan2(Math.sin(a), Math.cos(a)); ly = Math.max(-1.15, Math.min(1.15, a)); }
    e.lookY = (e.lookY || 0) + (ly - (e.lookY || 0)) * Math.min(1, dt * 7);
    e.lookK = (e.lookK || 0) + ((tg ? 1 : 0) - (e.lookK || 0)) * Math.min(1, dt * 3);
    e.alert = (e.alert || 0) + ((tg && near <= 3 ? 1 : 0) - (e.alert || 0)) * Math.min(1, dt * 1.5);
    if (dt < 1e-4) { e.leanD = e.leanD || 0; return; }
    const vx = (e.dx - (e.pdx ?? e.dx)) / dt, vz = (e.dz - (e.pdz ?? e.dz)) / dt; e.pdx = e.dx; e.pdz = e.dz;
    const vf = vx * Math.sin(e.face) + vz * Math.cos(e.face);
    let yr = (e.face - (e.pface ?? e.face)) / dt; e.pface = e.face; if (!isFinite(yr)) yr = 0;
    e.svf = (e.svf || 0) + (vf - (e.svf || 0)) * Math.min(1, dt * 5);
    e.syr = (e.syr || 0) + (yr - (e.syr || 0)) * Math.min(1, dt * 4);
    e.leanD = Math.max(-.16, Math.min(.16, (vf - e.svf) * .045));
    e.dragF = Math.max(0, Math.min(1, e.svf / 3.5));
    e.dragS = Math.max(-1, Math.min(1, e.syr * .12));
  }
  /* a soft dark patch where a figure meets the floor, so nothing stands pasted on it. Lighter under
     what flies or floats; gone with the figure. */
  footShadow(e, ox, oz, t) {
    if (!e.blob) {
      const box = new THREE.Box3().setFromObject(e.inner), sz = box.getSize(this.tmpV);
      const r = Math.max(.17, Math.min(.62, Math.max(sz.x, sz.z) * .5));
      const m = new THREE.Mesh(this.blobGeo || (this.blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
        new THREE.MeshBasicMaterial({ color: 0x000000, map: this.blobTex(), transparent: true, depthWrite: false, opacity: 0 }));
      m.scale.set(r * 2, 1, r * 2); m.renderOrder = -1; e.blob = m; this.entRoot.add(m);
      e.blobK = e.parts.float || e.parts.fly || e.type === "bat" || e.type === "feye" ? .4 : 1;
    }
    const b = e.blob, alive = e.type === "player" ? (this.active ? 1 : 0) : e.vis;
    const fade = e.dead ? Math.max(0, 1 - (t - e.deathT) * (e.parts.crumble ? 1.2 : .7)) : 1;
    b.position.set(e.dx + ox, .014 + (e.stY || 0) + (e.climb || 0), e.dz + oz);
    b.material.opacity = .55 * e.blobK * alive * fade * (1 - Math.min(.6, e.hop * 4)) * (e.teleHid ? 0 : 1);
    b.visible = b.material.opacity > .01;
  }
  dropEnt(e) {
    this.entRoot.remove(e.group);
    if (e.blob) { this.entRoot.remove(e.blob); e.blob.material.dispose(); }
    if (e.base) { this.entRoot.remove(e.base.g); e.base.disc.material.dispose(); e.base.ring.material.dispose(); }
  }
  /* zoomed out to the whole level, a figure is a few pixels seen from straight above: the top of a dark head. So
     as the camera rises, whoever the hero sees becomes a piece on a board: bigger, leaning back to face you, lit
     evenly and a little in its own map colour, on a dark base with a rim of that colour. Only how they're drawn:
     the pose is put on for the render and taken off again, and everything else goes by where they really stand.
     Nothing more is shown than up close, and the colour is the one the map letter has. */
  pieces(ov, t) {
    const k0 = Math.min(1, Math.max(0, (ov - .08) / .42)), k1 = k0 * k0 * (3 - 2 * k0), P = this.P;
    this.topLetters(this.look.mark === "letter" ? k1 : 0, t);
    if (k1 <= 0 && !this.piecesOn) return null;
    this.piecesOn = k1 > 0;
    const undo = [], all = [P, ...this.ents], ride = this.steed; if (ride) all.push(ride);
    const mark = this.look.mark, cp = this.cam.position, up = PIECE_Y / Math.max(8, cp.y);   // lifted toward the eye, so it stays over its square out at the map's edges too
    for (const e of all) {
      const st = e === ride, hero = e === P || st;
      const k = k1 * (hero ? (P.group.visible ? 1 - Math.min(1, (this.finK || 0) * 2) : 0) : e.vis * (e.wormTail ? 0 : 1) * (e.dead ? Math.max(0, 1 - (t - e.deathT) * 2.5) : 1));
      const c = e.pieceC || (e.pieceC = this.C(hero ? "#e9e4d6" : e.col || "#a8a8a8"));
      e.uSelf.piece.value.set(c.r, c.g, c.b, k * .9);
      if (!st) {
        if (!e.base && k > .01 && mark === "ring") e.base = this.pieceBase(c);
        if (e.base) {
          e.base.g.visible = k > .01 && mark === "ring";
          { const bx = e.dx + (e.stX || 0), bz = e.dz + (e.stZ || 0) + .08; e.base.g.position.set(bx + (cp.x - bx) * up, PIECE_Y, bz + (cp.z - bz) * up); } e.base.g.scale.setScalar((.4 + .6 * k) * (hero ? 1.12 : 1));
          e.base.disc.material.opacity = .82 * k; e.base.ring.material.opacity = .85 * k;
        }
      }
      if (k <= .01) continue;
      const m = e === P && ride ? ride : e, g = e.group, pv = m.group.position;   // mounted, rider and steed are one piece
      if (m.pieceS === undefined) {   // how tall and wide it is: the small grow most, the big hardly at all
        const bx = new THREE.Box3().setFromObject(m.inner), sz = bx.getSize(new THREE.Vector3()), w = Math.max(sz.x, sz.z);
        m.pieceS = Math.min(3, Math.max(1.1, 1.35 / Math.max(.2, sz.y, .85 * w)));
        m.pieceS2 = Math.min(m.pieceS * .76, Math.max(.75, .62 / Math.max(.1, Math.min(sz.x, sz.z))));   // over its letter: smaller, and the round ones smaller still, so it shows around them
        m.pieceLo = Math.max(0, bx.min.y - pv.y);   // what flies or floats comes down to its base
        m.pieceLean = -1.0 * Math.min(1, Math.max(.35, sz.y / w));   // what's low and long already shows its back
      }
      const r = g.rotation, sv = [r.x, r.y, r.z, g.scale.x, g.scale.y, g.scale.z, g.position.x, g.position.y, g.position.z];
      const s = 1 + ((mark === "letter" ? m.pieceS2 * TOP_FIG : m.pieceS) - 1) * k, lean = m.pieceLean * k, lo = m.pieceLo * k, f = e.face ?? P.face;
      const q = this.pieceQ.setFromAxisAngle(this.pieceX, lean), v = (this.pieceV ||= new THREE.Vector3());
      v.copy(g.position).sub(pv); v.y -= lo; v.multiplyScalar(s).applyQuaternion(q);
      v.x += pv.x + (cp.x - pv.x) * up * k; v.y += pv.y + PIECE_Y * k; v.z += pv.z + (cp.z - pv.z) * up * k - .36 * lean;
      undo.push([g, sv, v.x, v.y, v.z, s]);
      r.y = Math.atan2(Math.sin(f), Math.cos(f)) * (1 - .4 * k);   // turned a little toward you: never quite its back
      g.quaternion.premultiply(q);
    }
    if (mark === "letter") for (const [, it] of this.items) {   // things lie over their letter too, a little smaller, so it shows around them. (A boulder or a statue fills its square: there the letter's on top)
      const g = it.group, p = g.position; if (!g.visible || it.kind === "boulder" || it.kind === "statue" || it.roll || it.fall) continue;
      undo.push([g, [g.rotation.x, g.rotation.y, g.rotation.z, g.scale.x, g.scale.y, g.scale.z, p.x, p.y, p.z], p.x + (cp.x - p.x) * up * k1, p.y + PIECE_Y * k1, p.z + (cp.z - p.z) * up * k1, 1 - (1 - .72 * TOP_FIG) * k1]);
    }
    for (const [g, , x, y, z, s] of undo) { g.position.set(x, y, z); g.scale.multiplyScalar(s); }
    return () => { for (const [g, a] of undo) { g.rotation.set(a[0], a[1], a[2]); g.scale.set(a[3], a[4], a[5]); g.position.set(a[6], a[7], a[8]); } };
  }
  /* in the overview, what the hero sees gets its map letter too: everything the map shows there but walls and
     floors, bold, on its own square, glowing as the letters on the floor do up close. They're in the scene (so
     the grain, the haze and the halation take them like the rest) over the walls and what's built there, and
     under whoever stands or whatever lies on the square, as on the floor up close. Monsters' letters go with the figure. What's remembered is letters already. */
  initTopLetters() {
    const AP = 64, SLOT = AP * 1.5, cv = document.createElement("canvas"); cv.width = 16 * SLOT; cv.height = 6 * SLOT;
    const tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
    const draw = () => {   // red: the letter. Green: its glow. Blue: a wider soft shade, which keeps it readable on a pale floor
      const g = cv.getContext("2d"); g.globalCompositeOperation = "source-over"; g.shadowBlur = 0; g.fillStyle = "#000"; g.fillRect(0, 0, cv.width, cv.height);
      g.globalCompositeOperation = "lighter"; g.font = `700 ${Math.round(AP * .86)}px "IBM Plex Mono", ui-monospace, Menlo, monospace`; g.textAlign = "center"; g.textBaseline = "middle";
      for (const [col, blur, n] of [["#f00", 0, 1], ["#0f0", AP * .3, 2], ["#00f", AP * .4, 4]]) {
        g.fillStyle = g.shadowColor = col; g.shadowBlur = blur;
        for (let c = 0; c < 96; c++) {   // each clipped to its slot, so no glow runs into the next
          const x = (c % 16) * SLOT, y = Math.floor(c / 16) * SLOT;
          g.save(); g.beginPath(); g.rect(x, y, SLOT, SLOT); g.clip();
          for (let k = 0; k < n; k++) g.fillText(String.fromCharCode(c + 32), x + SLOT / 2, y + SLOT / 2 + .03 * AP);
          g.restore();
        }
      }
      tex.needsUpdate = true;
    };
    draw(); document.fonts?.load?.('700 30px "IBM Plex Mono"').then(draw).catch(() => {});
    const geo = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2.1, 2.1);
    geo.index = q.index; geo.setAttribute("position", q.attributes.position); geo.setAttribute("uv", q.attributes.uv);
    const A = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);   // x, z, code, alpha; r, g, b, phase
    A.setUsage(THREE.DynamicDrawUsage); B.setUsage(THREE.DynamicDrawUsage); geo.setAttribute("iA", A); geo.setAttribute("iB", B); geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { tA: { value: tex }, uK: { value: 0 }, uTime: { value: 0 }, uUp: { value: 0 }, uBig: { value: new THREE.Vector2(TOP_THING, TOP_MON) } },
      vertexShader: `attribute vec4 iA,iB; uniform float uTime,uUp; uniform vec2 uBig; varying vec2 vU; varying vec4 vC;
        void main(){
          vU=(vec2(mod(iA.z,16.0),floor(iA.z/16.0))+vec2(uv.x,1.0-uv.y))/vec2(16.0,6.0);
          vC=vec4(iB.rgb,iA.w*(0.95+0.05*sin(uTime*1.25+abs(iB.a))));
          float big=iB.a<0.0?uBig.y:uBig.x; vec3 w=vec3(iA.x+position.x*big,0.02,iA.y-position.y*big);
          w+=(cameraPosition-w)*(uUp/max(8.0,cameraPosition.y));   // up toward the eye: over the walls, under the figures
          gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
        }`,
      fragmentShader: `uniform sampler2D tA; uniform float uK; varying vec2 vU; varying vec4 vC;
        void main(){ vec3 t=texture2D(tA,vU).rgb; float a=vC.a*uK, core=smoothstep(0.25,0.75,t.r), sh=clamp(max(core,t.b*0.7),0.0,1.0);
          gl_FragColor=vec4(vC.rgb*(core*1.15+t.g*0.55)*a,sh*a); }`,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 30; m.visible = false; this.scene.add(m);
    // and a little of a letter's light comes through whatever stands on it
    const thru = new THREE.ShaderMaterial({ uniforms: mat.uniforms, vertexShader: mat.vertexShader, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      fragmentShader: `uniform sampler2D tA; uniform float uK; varying vec2 vU; varying vec4 vC;
        void main(){ vec3 t=texture2D(tA,vU).rgb; gl_FragColor=vec4(vC.rgb*smoothstep(0.25,0.75,t.r),0.3*vC.a*uK); }` });
    const m2 = new THREE.Mesh(geo, thru); m2.frustumCulled = false; m2.renderOrder = 31; m.add(m2);
    this.top = { m, geo, mat, A, B };
    this.topCol = NHC.map((h) => { const c = this.C(h); const l = Math.max(c.r, c.g, c.b), f = l < .3 ? .3 / l : 1; return [c.r * f, c.g * f, c.b * f]; });
  }
  topLetters(k, t) {
    const T = this.top, map = this.port?.map;
    T.m.visible = k > .003 && !!map; this.glyphMat.uniforms.uTop.value = k;
    T.mat.uniforms.uK.value = k; T.mat.uniforms.uUp.value = (PIECE_Y - .4) * k; T.mat.uniforms.uTime.value = t;
    /* on the way down (or up) the stairs NetHack's map is the next level's already: the letters stay as they were
       till it's shown (2026-12-02: you and your dog stood on the new level before you'd gone down). So they're
       kept up to date even while hidden (one pass over the map), in case you zoom out on the stairs. */
    if (!map || this.trans?.mode === "out") return;
    const a = T.A.array, b = T.B.array, at = new Map();
    for (const e of this.ents) if (!e.leaving && !e.dead) at.set(idx(e.x, e.y), e);
    let n = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = map[y][x], i = idx(x, y); if (!c || c.ch === " " || c.flags & (MG.UNEXPL | MG.NOTHING) || this.flyCells.has(i)) continue;
      const hero = x === this.ux && y === this.uy && !!(c.flags & MG.HERO), mon = hero || (c.sym >= SYM_M && !(c.flags & MG.STATUE) && c.sym < SYM_X);
      if (!mon && c.sym < SYM_O && (c.ch === "." || c.sym <= 12 || c.sym === 22 || c.sym === 23)) continue;   // walls, floors, corridors
      const e = hero ? this.P : mon ? at.get(i) : null, v = mon ? 1 : Math.max(this.visCur[i], this.memCur[i] * this.mem3U.value);   // (built memory has no letters on its floor: here they stand over it)
      if (v < .01) continue;
      const cc = c.ch.charCodeAt(0), col = hero && c.color === 15 ? this.topCol[15] : this.topCol[c.color >= 0 && c.color < 16 ? c.color : 7], o = n * 4;
      a[o] = e ? e.dx + (e.stX || 0) * .5 : x + .5; a[o + 1] = e ? e.dz + (e.stZ || 0) * .5 : y + .5; a[o + 2] = cc >= 32 && cc < 128 ? cc - 32 : 31;
      a[o + 3] = v * (c.sym === 38 || c.sym === 48 || c.sym === 40 ? .55 : 1);   // a lake or a lava field is many of the same: quieter
      b[o] = col[0]; b[o + 1] = col[1]; b[o + 2] = col[2]; b[o + 3] = (hq(i * 3.1) * 6.283 + .01) * (mon ? -1 : 1); n++;   // (negative: a creature's, drawn larger)
    }
    T.geo.instanceCount = n; T.A.needsUpdate = T.B.needsUpdate = true;
  }
  pieceBase(col) {
    const G = this.pieceG || (this.pieceG = { disc: new THREE.CircleGeometry(.5, 20).rotateX(-Math.PI / 2), ring: new THREE.RingGeometry(.45, .54, 28).rotateX(-Math.PI / 2) });
    const g = new THREE.Group(), mk = (geo, c, ro) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false, opacity: 0 })); m.renderOrder = ro; g.add(m); return m; };
    const disc = mk(G.disc, this.C("#0a0a0d"), 6), ring = mk(G.ring, col, 7);
    this.entRoot.add(g); return { g, disc, ring };
  }
  /* leaving a body: it falls over the way that body lies (objects.js layCorpse), its eyes go out, and the body
     takes its place, settling (see the items' update) */
  fallDead(e, t, stop) {
    const L = e.body.lie, I = e.inner, bs = e.baseScale || 1, d = e.pet ? .6 : .4;
    const dk = Math.min(1, Math.max(0, (t - e.deathT - IMPACT) / d)), q = stop ? Math.ceil(dk * 5) / 5 : dk * dk * (3 - 2 * dk);
    I.rotation.x = L.rot.x * q; I.rotation.z = L.rot.z * q;
    if (L.fall === "slump") I.scale.set(bs * (1 + .3 * q), bs * (1 - .75 * q), bs * (1 + .3 * q));
    else if (L.fall === "drop") I.position.y = -.42 * q;
    else if (L.fall === "flip") I.position.y = .14 * Math.sin(Math.PI * q);
    if (dk > .4) for (const o of e.parts.eyes) o.visible = !!e.parts.big;
    if (t >= e.body.appearAt) {
      if (!e.landed) { e.landed = true; if ((e.size ?? 2) >= 2) this.puff(e.x, e.y, .12 + .06 * Math.min(5, e.size), 0); }
      e.group.visible = false;
    }
  }
  /* creatures of the dark don't topple: struck down, they stagger, the light goes out of their eyes and
     they fall apart into dark shards that skitter across the floor. Those that leave a body fall (fallDead). */
  crumble(e, t) {
    const u = t - e.deathT - IMPACT, I = e.inner, bs = e.baseScale || 1;
    if (!e.topSide) e.topSide = Math.random() < .5 ? -1 : 1;
    const st = sm(Math.min(1, Math.max(0, u / .3)));
    I.rotation.z = e.topSide * .22 * st; I.rotation.x = .12 * st;
    if (u > .3 && !e.shattered) { e.shattered = true; this.shatter(e); for (const o of e.parts.eyes) o.visible = false; }
    const c = sm(Math.min(1, Math.max(0, (u - .3) / .4)));
    I.scale.set(bs * (1 + .3 * c), bs * Math.max(.02, 1 - c), bs * (1 + .3 * c));
    if (c >= 1) e.group.visible = false;
  }
  /* shards: one instanced mesh, simple physics on the floor */
  shatter(e) {
    this.puff(Math.floor(e.dx), Math.floor(e.dz), .45, 0);   // what it was made of hangs in the air a moment
    if (!this.shards) {
      const MAX = 600, mesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(.055, 0), new THREE.MeshStandardMaterial({ roughness: .75, flatShading: true }), MAX);
      mesh.setColorAt(0, new THREE.Color());   // before count is 0: the colour buffer is sized from it
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = false; this.scene.add(mesh);
      this.shards = { mesh, list: [], MAX, o: new THREE.Object3D(), c: new THREE.Color() };
    }
    const S = this.shards, src = [];
    e.inner.updateMatrixWorld(true);
    for (const m of e.meshes || []) if (m.visible && m.geometry?.attributes?.position && !e.parts.eyes.includes(m)) src.push(m);
    if (!src.length) return;
    const v = new THREE.Vector3(), n = Math.min(70, S.MAX - S.list.length), t = now();
    for (let q = 0; q < n; q++) {
      const m = src[(Math.random() * src.length) | 0], pa = m.geometry.attributes.position;
      v.fromBufferAttribute(pa, (Math.random() * pa.count) | 0).applyMatrix4(m.matrixWorld);
      const ax = v.x - e.dx, az = v.z - e.dz, L = Math.hypot(ax, az) || 1, sp = .25 + Math.random() * .8;
      const col = (m.material.color || S.c.setRGB(.1, .1, .1)).clone().lerp(this.C("#4a443c"), .8).multiplyScalar(.7 + Math.random() * .6);
      S.list.push({ x: v.x, y: Math.max(.03, v.y), z: v.z, vx: ax / L * sp + (Math.random() - .5) * .4, vy: Math.random() * 1.1, vz: az / L * sp + (Math.random() - .5) * .4,
        rx: Math.random() * 6, ry: Math.random() * 6, wr: (Math.random() - .5) * 18, s: .45 + Math.random() * .9, t0: t, life: 2.6 + Math.random() * 2, col });
    }
  }
  updateShards(dt, t) {
    const S = this.shards; if (!S || !S.list.length) { if (S) S.mesh.count = 0; return; }
    const o = S.o; let k = 0;
    S.list = S.list.filter((p) => t - p.t0 < p.life);
    for (const p of S.list) {
      if (p.y > .02 || p.vy > 0) {
        p.vy -= 9 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rx += p.wr * dt; p.ry += p.wr * .7 * dt;
        if (p.y < .02) { p.y = .02; p.vy = Math.abs(p.vy) > .6 ? -p.vy * .3 : 0; p.vx *= .45; p.vz *= .45; p.wr *= .4; }
      } else { p.vx *= Math.max(0, 1 - dt * 6); p.vz *= Math.max(0, 1 - dt * 6); p.x += p.vx * dt; p.z += p.vz * dt; }
      const a = t - p.t0, sc = p.s * Math.min(1, (p.life - a) / .8);
      o.position.set(p.x, p.y, p.z); o.rotation.set(p.rx, p.ry, 0); o.scale.setScalar(Math.max(.001, sc)); o.updateMatrix();
      S.mesh.setMatrixAt(k, o.matrix); S.mesh.setColorAt(k, p.col); k++;
    }
    S.mesh.count = k; S.mesh.instanceMatrix.needsUpdate = true; if (S.mesh.instanceColor) S.mesh.instanceColor.needsUpdate = true;
  }

  /* the lamp hangs from the hero's hand and swings: every stop, start and blow moves all the shadows */
  updateLampSwing(dt) {
    const P = this.P, S = P.parts.swing, L = P.parts.lamp; if (!S || dt <= 1e-4) return;
    const swV = this.tmpV;
    P.parts.pivot.getWorldPosition(swV);
    if (S.px === null) { S.px = swV.x; S.pz = swV.z; }
    const vx = (swV.x - S.px) / dt, vz = (swV.z - S.pz) / dt; S.px = swV.x; S.pz = swV.z;
    let ax = (vx - S.pvx) / dt, az = (vz - S.pvz) / dt; S.pvx = vx; S.pvz = vz;
    const A = Math.hypot(ax, az), AM = 260; if (A > AM) { ax *= AM / A; az *= AM / A; }
    if (reduceMotion) { ax *= .3; az *= .3; }
    const n = 4, h = dt / n, w2 = 24, c = 2.0, k = .006, dr = .016;
    let ex = -vx * dr, ez = -vz * dr; const E = Math.hypot(ex, ez); if (E > .11) { ex *= .11 / E; ez *= .11 / E; }
    for (let i = 0; i < n; i++) { S.vx += (-w2 * (S.x - ex) - c * S.vx - ax * k) * h; S.vz += (-w2 * (S.z - ez) - c * S.vz - az * k) * h; S.x += S.vx * h; S.z += S.vz * h; }
    const d = Math.hypot(S.x, S.z), DM = .13; if (d > DM) { S.x *= DM / d; S.z *= DM / d; }
    const f = P.group.rotation.y, cs = Math.cos(f), sn = Math.sin(f), lx = S.x * cs - S.z * sn, lz = S.x * sn + S.z * cs, Ln = .14;
    L.position.set(lx, -Math.sqrt(Math.max(0, Ln * Ln - lx * lx - lz * lz)), lz);
    L.rotation.set(-Math.atan2(lz, Ln), 0, Math.atan2(lx, Ln));
  }

  /* the map's edges never come inward past the screen's edges (soft clamp, see memory: camera-map-edges) */
  groundHit(nx, ny, y0 = 0) { const fp = this.fpCam, v = this.fpV; v.set(nx, ny, .5).unproject(fp).sub(fp.position).normalize(); const k = (y0 - fp.position.y) / Math.min(-1e-4, v.y); return [fp.position.x + v.x * k, fp.position.z + v.z * k]; }
  clampView(tx, tz, yaw, tilt, dist, pad) {
    const cam = this.cam, fp = this.fpCam;
    fp.fov = cam.fov; fp.aspect = cam.aspect; fp.near = cam.near; fp.far = cam.far; fp.updateProjectionMatrix();
    const hd = dist * Math.cos(tilt); fp.position.set(Math.sin(yaw) * hd, dist * Math.sin(tilt), Math.cos(yaw) * hd); fp.lookAt(0, .25, 0); fp.updateMatrixWorld();
    const ax = Math.cos(yaw), az = -Math.sin(yaw), fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const A = (p) => p[0] * ax + p[1] * az, F = (p) => p[0] * fx + p[1] * fz;
    /* the far side: the walls of the top row stand up past the floor's edge, so it's their tops the screen keeps, and
       the screen's top is where the film's bars leave it when things are tense (not the arrival's, which pass) */
    const top = 1 - 2 * Math.min(.075, (this.breathPx || 0) / (this.frameH || 1)), wallTop = (this.wallFull || 1.15) + .1;
    const L = A(this.groundHit(-1, 0)), Rr = A(this.groundHit(1, 0)), U = F(this.groundHit(0, top, wallTop)), D = F(this.groundHit(0, -1));
    const cs = [[-pad, -pad], [W + pad, -pad], [-pad, H + pad], [W + pad, H + pad]];
    const mA0 = Math.min(...cs.map(A)), mA1 = Math.max(...cs.map(A)), mF0 = Math.min(...cs.map(F)), mF1 = Math.max(...cs.map(F));
    const ta = softClamp(tx * ax + tz * az, mA0 - L, mA1 - Rr, 1.6), tf = softClamp(tx * fx + tz * fz, mF0 - D, mF1 - U, 1.6);
    return [ta * ax + tf * fx, ta * az + tf * fz];
  }

  frame() {
    requestAnimationFrame(() => this.frame());
    if (this.photo?.still) { this.photo.stillFrame(); return; }   // photo mode, time stopped: the same moment, drawn again
    this.tick();
  }
  tick() {
    if (this.stops?.length) { const t0 = now(); this.stops = this.stops.filter((s) => { if (t0 < s.at) return true; hitStop(s.d); return false; }); }
    if (this.timed?.length) { const t0 = now(); this.timed = this.timed.filter((q) => { if (t0 < q.at) return true; q.fn(); return false; }); }
    this.stains.flush(); this.wallStains.flush();   // (the drops that came down this frame, sent up together)
    this.fxTU.value = performance.now() / 1000 % 3600;
    const t = now(), dt = Math.min(.05, t - this.lastT); this.lastT = t;
    /* a stalled frame (a new level being built, shaders compiling) doesn't eat the stair walk, the fade up
       out of black or the arrival camera: their clocks skip what the frame lost */
    const lost = t - this.lastT0 - .05; this.lastT0 = t;
    if (lost > 0 && Number.isFinite(lost)) {
      if (this.arriveT !== undefined && t - this.arriveT < 4) this.arriveT += lost;
      if (this.trans) this.trans.t0 += lost;
    }
    if (this.fin) this.sceneStep(t);
    this.tape?.begin(t);
    try { this.poll(t); } catch (e) { console.error("[world3d] poll", e); }
    this.frameN = (this.frameN || 0) + 1;   // (settle: a frame has drained the turn's events)
    if (!this.tape?.play) this.tape?.end(this.livePort);
    if (this.pointer && t - this.tipT > .2) { this.tipT = t; this.updateTip(); }
    else if (this.dirRing && this.dirRing.visible !== this.dirMode()) { this.dirRing.visible = this.dirMode(); if (this.dirRing.visible) this.dirRing.position.set(this.P.x, .02, this.P.y); }
    this.updatePosMark(t, Math.min(.1, t - (this.posMarkT ?? t))); this.posMarkT = t;
    this.rebuildChunks();
    const { visNow, visCur, memTgt, memCur, visData, P } = this;

    // per-cell visibility: arrives fast, leaves slowly (the breakdown into text). Badly hurt, built memory fails in patches, as its letters do
    const glK = this.mem3U.value ? this.glyphMat.uniforms.uCorrupt.value : 0, glT = Math.floor((t % 600) * 2.6);
    const thin = this.memThin ||= new Uint8Array(N); thin.fill(0);
    if (this.mem3U.value && !this.soko) for (const e of this.ents) if (e.seen && !e.leaving) {   // nor does a wall that's only remembered stand in front of a creature in sight
      for (const [dx, dy] of N8) { const x = e.x + dx, y = e.y + dy; if (inb(x, y) && dx * Math.sin(this.camYaw || 0) + dy * Math.cos(this.camYaw || 0) > .3 && this.isSolid(x, y)) thin[idx(x, y)] = 1; }
    }
    let hasLava = false;
    for (let i = 0; i < N; i++) {
      const tg = visNow[i], c = visCur[i];
      if (tg > c) visCur[i] = Math.min(1, c + dt * 6); else if (tg < c) visCur[i] = Math.max(0, c - dt * 1.5);
      if (memTgt[i] && memCur[i] < 1) memCur[i] = Math.min(1, memCur[i] + dt * 2.5); else if (!memTgt[i]) memCur[i] = 0;
      const cl = this.cls[i]; if (cl === K.LAVA) hasLava = true;
      visData[i * 4] = visCur[i] * 255; visData[i * 4 + 1] = this.hole[i] ? [0, 255, 200, 225, 212, 206, 219][this.hole[i]] : cl === K.DOOR && this.doorState[i] === 2 ? 15 : cl === K.LAVA ? 122 : cl !== K.STONE && cl !== K.WALL ? 100 : 0; visData[i * 4 + 2] = memCur[i] * (thin[i] ? .3 : glK && h3(i, glT, 5) > .8 ? 1 - .7 * glK : 1) * 255; visData[i * 4 + 3] = this.lit[i] ? 255 : 0;
    }
    this.visTex.needsUpdate = true;
    if (this.pitHold?.size) for (const [i, h] of this.pitHold) if (t > h.until) { this.pitHold.delete(i); this.propsDirty = true; }
    if (this.propsDirty && this.active && !this.trans) { this.syncProps(); this.propsDirty = false; }   // a pit closing between turns
    this.updateFog(dt, t);
    this.updateAir(dt, t);
    for (const [, p] of this.props) {
      p.uSelf.value = Math.max(visCur[p.i], this.memCur[p.i] * this.mem3U.value);
      if (p.pivot) { // a door has weight: it swings wide, knocks against the wall and settles; shut, it slams and jumps
        const tg = this.doorState[p.i] === 1 ? 1 : 0, heard = this.sfx && visCur[p.i] > .3;
        // its sound comes from the swing: the creak as it starts to move, the knock into the wall, the slam home
        if (p.tgS !== tg) { if (heard && p.tgS !== undefined) { if (tg) this.sfx.door("open", this.sfxSq(p.i)); else if (reduceMotion) this.sfx.door("slam", { ...this.sfxSq(p.i), v: .6 }); } p.tgS = tg; }
        if (reduceMotion) { p.k += (tg - p.k) * Math.min(1, dt * 5); p.pivot.rotation.y = sm(Math.min(1, Math.max(0, p.k))) * p.ang; }
        else {
          const v0 = p.v || 0; p.v = v0 + ((tg - p.k) * 46 - v0 * 7) * dt; p.k += p.v * dt;
          if (p.k > 1.05) { if (heard && p.v > .7) this.sfx.door("knock", { ...this.sfxSq(p.i), v: Math.min(1, p.v / 2) }); p.k = 1.05; p.v = -Math.abs(p.v) * .3; }
          if (p.k < 0) { if (heard && p.v < -.7) this.sfx.door("slam", { ...this.sfxSq(p.i), v: Math.min(1, -p.v / 2) }); p.k = 0; p.v = Math.abs(p.v) * .3; }
          p.pivot.rotation.y = p.k * p.ang;
        }
        if (p.rattle !== undefined) {   // kicked and held: it jumps in its frame (acts.js kickFx)
          const u = t - p.rattle;
          if (u > .6) p.rattle = undefined; else if (u > 0 && !reduceMotion) { const a = Math.exp(-u * 7); p.pivot.rotation.y += p.ang * .07 * Math.sin(u * 55) * a; p.pivot.position.y = .02 * Math.abs(Math.sin(u * 41)) * a; }
          else p.pivot.position.y = 0;
        }
      }
      if (p.tick && p.uSelf.value > .01) p.tick(t);
      if (p.water) p.water.emissiveIntensity = .3 + .12 * Math.sin(t * 2.7) + .06 * Math.sin(t * 7.3);
    }
    if (this.felled?.length) this.felled = this.felled.filter((f) => {
      if (tickFelled(this, f, t, reduceMotion)) return true;
      this.scene.remove(f.p.group); f.p.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      return false;
    });
    this.lavaMat.emissiveIntensity = 1 + .15 * Math.sin(t * 1.3) + .08 * Math.sin(t * 3.7);
    this.lavaT.value = t * (reduceMotion ? .3 : 1); waterT.value = t * (reduceMotion ? .25 : 1);
    this.updateLava(dt, t);
    updateHell(this, K, dt, t, levelSeed, reduceMotion);

    for (const e of this.ents) this.updateEnt(e, dt, t);
    this.updateWorms(t, dt);
    for (const e of this.ents) if (e.gone) { this.dropEnt(e); e.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
    this.ents = this.ents.filter((e) => !e.gone);
    this.updateFlights(t); this.updateSpills(t); this.updateSwallow(dt, t);
    updateDebris(this, t, dt);
    this.updateEnt(P, dt, t); this.ghostHero(t, dt); this.updateMinds(t, dt); this.updateWarns(t, dt);
    this.updateShards(dt, t);
    this.updateBits(dt); this.updateFlashes(t); this.updateShields(t); this.updateShieldJuice(t); this.updateHits(t); this.updateDaze(t, dt); this.readNews(t); this.actsTick(t); this.updateBeams(t);

    // the lamp: warm, unsteady, the only warm thing here. It is there only if the hero carries a lit one.
    const hpF = Math.max(0, Math.min(1, this.hp / Math.max(1, this.hpmax)));
    const dead = !!this.port?.ended;
    const hurt = dead ? 1 : 1 - sm(Math.min(1, Math.max(0, (hpF - .12) / .38)));
    let fl = reduceMotion ? 1 : .86 + .1 * vn2(t * 7, 3.3) + .06 * vn2(t * 19, 8.1);
    // a lamp being lit catches: it sputters, nearly dies, then takes
    if (this.lampOn && !this.wasOn) this.lampOnAt = t; this.wasOn = this.lampOn;
    if (this.look.cineL && !reduceMotion && this.lampOnAt !== undefined && t - this.lampOnAt < .75) {
      const k = (t - this.lampOnAt) / .75; fl *= .25 + .75 * sm(k) * (vn2(t * 31, 4.4) > .35 || k > .7 ? 1 : .3);
    }
    this.lampLevel += (((this.lampOn && !dead) ? 1 : 0) - this.lampLevel) * Math.min(1, dt * (dead ? 2.2 : 5));
    this.sfx?.frame(this.lampLevel, fl); this.sfxFount(t);
    P.parts.lamp.visible = !this.lampDrop && (this.lampCarried || this.lampLevel > .02);
    this.updateLampSwing(dt); this.updateLampDrop(t);
    if (this.lampDrop) { this.lampDrop.obj.getWorldPosition(this.tmpV); this.tmpV.y += .1; this.lampLight.position.copy(this.tmpV); }   // dropped: it lights the floor where it lies
    else if (this.grave?.lampAt) this.lampLight.position.copy(this.grave.lampAt);   // the light stays where you fell, at your head height, on the stone
    else { P.parts.lamp.getWorldPosition(this.tmpV); this.lampLight.position.copy(this.tmpV); }
    const reach = (this.lightRadius + 1.7) * (1 - .18 * hurt);
    const dip = this.updateAltar(t); this.dipK = dip;
    this.lampLight.intensity = 7 * fl * this.lampLevel * (1 - .25 * hurt) * (1 - .8 * dip) * (1 - .45 * this.griefK(t)); this.lampLight.distance = reach;
    // no lamp lit: its shadow map isn't drawn (three draws it for a light at nothing too: six passes for no light)
    this.lampLight.shadow.autoUpdate = this.lampLight.intensity > .01;
    this.updateCandles(t, dt);
    P.parts.bulbMat.color.copy(this.C("#ffd08a")).multiplyScalar(.08 + .92 * this.lampLevel * fl);
    if (!this.bloom) { // the one bright point in the picture: a soft bloom on the bulb
      this.bloom = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blobTex(), color: this.C("#ffc27a"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
      this.bloom.renderOrder = 7; P.parts.lamp.add(this.bloom);
    }
    { const b = this.look.cineL ? this.lampLevel * fl : 0; this.bloom.material.opacity = .4 * b; this.bloom.scale.setScalar(.24 + .06 * b); this.bloom.visible = b > .01; }
    // light running along the blade's edge where the angle to a light is right (glint.js)
    if (P.parts.blades) {
      const gl = this.glintLs ||= [this.lampLight, ...this.candles.map((c) => c.L), ...this.fxLights, ...this.roomLights.map((r) => r.L), ...this.fixShadow.map((s) => s.L), ...this.fixLights.map((s) => s.L)];
      bladeGlints(P.parts.blades, gl, this.cam, dt, this.look.glint !== false && !this.grave && !dead ? Math.min(1, P.uSelf.value) : 0, this.rtH);
    }
    {
      const breathe = reduceMotion ? 1 : .9 + .07 * Math.sin(t * 1.05) + .03 * vn2(t * .7, 21.7);
      const dx = reduceMotion ? 0 : (vn2(t * .23, 5.1) - .5) * .12, dz = reduceMotion ? 0 : (vn2(t * .23, 9.4) - .5) * .12;
      this.nightLight.position.set(P.dx + dx, 1.25, P.dz + dz);
      this.nightLight.intensity = dead ? 0 : 3.1 * breathe * (1 - .7 * this.lampLevel) * (1 - .35 * hurt) * (1 - .8 * (this.dipK || 0)) * (this.expoFill || 1);   // (the dark's light kept as it was under a lower exposure)
    }
    { const du = this.dustMat.uniforms; du.uTime.value = t; du.uLamp.value.copy(this.tmpV); du.uOn.value = this.lampLevel; du.uR.value = reach - .9;
      du.uC.value.set(this.camTarget.x, this.camTarget.z); du.uNight.value.copy(this.nightLight.position); du.uNightK.value = this.nightLight.intensity / 3.1; du.uDust.value = this.air[9] * (1 - .85 * (this.overview || 0)); du.uFogD.value = this.air[0]; du.uLitKeep.value = this.air[8]; }
    this.glyphMat.uniforms.uTime.value = t; this.glyphMat.uniforms.uPlayer.value.set(P.dx, P.dz);
    if (this.grimeU) this.grimeU.uTime.value = t;
    updateTunnels(this, t, P.dx, P.dz);
    if (this.floraU) { this.floraU.uTime.value = t; this.floraU.uHero.value.set(P.dx, P.dz); }
    this.glyphMat.uniforms.uCorrupt.value = dead ? 0 : hurt * .9;

    // what lights the lit rooms: torches, strip lights (fixtures.js); where they burn, the sourceless light below
    // drops to a dim fill (zone.fixK), so they carry the room
    updateFixtures(this, t, dt, P.dx, P.dz, reduceMotion);
    // lit areas: high, pale, sourceless, and steady (a lit room in NetHack doesn't waver)
    let freed = false;
    for (const rl of this.roomLights) {
      rl.level += ((rl.zone && !rl.leaving ? 1 : 0) - rl.level) * (t < (this.snapLights || 0) ? 1 : Math.min(1, dt * 1.6));
      if (rl.leaving && rl.level < .03) { rl.zone = null; rl.leaving = false; freed = true; }
      /* (Look > Room fill: where the room's fixtures burn, what's left of its sourceless light. Past a fixture's reach
         (a torch's 4.6) this and the ambient are all that light anything, and they cast no shadow) */
      const fk = rl.zone?.fixK || 0;
      rl.L.intensity = (1 - fk + .2 * fk * (this.look.fill ?? 1)) * (this.look.cineL ? 9 : 4.4) * (1 - (this.look.mark === "letter" ? .5 : 0) * (this.overview || 0)) * rl.level * (1 - .75 * (this.dipK || 0));
    }
    if (freed && this.zones) this.assignRoomLights();   // a light gone out: a zone waiting for one gets it
    if (this.surf) this.surfMoon(t, dt);   // the way in: the moon, not the rooms' light

    // objects: how much light actually falls on them decides when they glint
    const occ = this.occ || (this.occ = new Set()); occ.clear(); occ.add(idx(P.x, P.y)); for (const e of this.ents) if (!e.dead && !e.gone) occ.add(idx(e.x, e.y));
    if (this.sunkB?.length) this.sunkB = this.sunkB.filter((it) => this.settleBoulder(it, t, dt, occ, visCur));
    if (this.plugs) for (const p of this.plugs) { const v = Math.max(visCur[p.i], this.memCur[p.i] * this.mem3U.value); p.uSelf.value = v; p.group.visible = v > .01; }
    if (this.garden) {
      if (this.gClear.length) this.gClear = this.gClear.filter((c) => { if (t < c.at) return true; if (this.gHoles.delete(c.i)) this.propsDirty = true, this.gardenDirty(c.i % W, (c.i / W) | 0, c.i % W + 1, ((c.i / W) | 0) + 1); return false; });
      this.gardenFlush();
    }
    for (const [, it] of this.items) {
      const v = this.itemVis(it, t, visCur); it.uSelf.value = v; it.group.visible = v > .01;
      if (it.fall) {   // fruit dropping out of a kicked tree's crown
        const F = it.fall, gp = it.group.position; if (!F.b) F.b = gp.clone();
        const k = (t - F.t0) / .5, u = Math.max(0, k);
        if (k >= 1) { gp.copy(F.b); it.fall = null; }
        else gp.set(F.fx + (F.b.x - F.fx) * u, F.b.y + (F.fy - F.b.y) * (1 - u * u), F.fz + (F.b.z - F.fz) * u);
      }
      if (it.blob) it.blob.material.opacity = .8 * v;
      if (it.settleAt !== undefined) {   // a body coming to rest, from how it fell
        const u = Math.min(1, Math.max(0, (t - it.settleAt) / .3)); it.lie.poseAt(1 - (1 - u) * (1 - u)); if (u >= 1) it.settleAt = undefined;
      }
      if (it.room && !it.onProp) {   // shoved back from under whoever stands there
        const k = it.roomK || 0, to = occ.has(it.i) && !(t < it.appearAt) ? 1 : 0;
        if (k !== to) { it.roomK = Math.abs(to - k) < .004 ? to : k + (to - k) * Math.min(1, dt * 8); it.group.position.z = it.baseZ - it.room * it.roomK; }
      }
      if (it.kind === "boulder") this.boulderMotion(it, t, dt, occ);
      else if (!it.fall) { const pk = this.props.get(it.i)?.key, on = pk === "throne" ? pk : pk === "trap:pit" || pk === "trap:spiked" ? "pit" : pk?.startsWith("trap:") && SUNK[pk.slice(5)] ? pk.slice(5) : pk?.startsWith("altar") ? "altar" : null; if (on !== (it.onProp || null)) this.setOnProp(it, on); }
      const ld = Math.hypot(it.group.position.x - this.lampLight.position.x, it.group.position.z - this.lampLight.position.z);
      const lampOnIt = (this.lampLight.intensity / 7) * Math.max(0, 1 - ld / Math.max(.1, this.lampLight.distance));
      const Lt = Math.min(1, Math.max(lampOnIt * 1.5, this.lit[it.i] ? .55 : 0, cheb(it.x, it.y, P.x, P.y) <= 1 ? .3 : 0));
      it.lit = it.lit === undefined ? Lt : it.lit + (Lt - it.lit) * Math.min(1, dt * 4);
      for (const [m, b] of it.glow) m.emissiveIntensity = b * (.3 + .7 * it.lit) * (.7 + .3 * Math.sin(t * 2.1 + it.phase)) * (it.shine ? 1 + 2.2 * lampOnIt : 1);
      if (it.shine) {
        const S = it.shine, gp = it.group.position, room = this.lit[it.i] && visCur[it.i] > .5 ? .45 : 0, lk = Math.min(1, lampOnIt * 1.6);
        const k = Math.min(1, Math.max(lk * 1.5, room)) * v;
        S.visible = k > .01;
        if (S.visible) {
          let dx = gp.x - this.lampLight.position.x, dz = gp.z - this.lampLight.position.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
          const far = lk / Math.max(.01, lk + room) * Math.min(1, L / 1.5);   // the lamp's share, and how slanting its light is: the spot is thrown further
          const th = it.onProp === "altar" ? .04 : .08 + .3 * far;   // (on an altar's slab there's no room to throw it)
          S.position.set(gp.x + dx * th, gp.y + .014, gp.z + dz * th);
          S.rotation.y = Math.atan2(dx, dz); S.scale.set(.5 - .06 * far, 1, .5 + .45 * far);
          S.material.opacity = k * (.85 + .1 * Math.sin(t * 1.3 + it.phase));
        }
      }
      if (it.glint) {
        if (v > .85 && it.lit > .15 && !it.noticed) { it.noticed = true; it.nextG = t + .15; }
        if (v < .05 || it.lit < .05) it.noticed = false;
        if (it.nextG === undefined) it.nextG = t + Math.random() * 3;
        if (t > it.nextG) { if (it.lit > .08) it.gt = t; it.nextG = t + ((it.kind === "gold" ? 1.3 : 2.1) + Math.random() * 2.6) / (.5 + it.lit); }
        const k = it.gt !== undefined ? (t - it.gt) / .34 : 9, s = k < 1 ? Math.pow(Math.sin(Math.PI * k), 2) : 0;
        it.glint.material.opacity = v * s * Math.min(1, it.lit * 1.8); it.glint.material.rotation = it.phase + k * .5; it.glint.scale.setScalar(.26 + .2 * s);
      }
    }

    // the body in the picture: colour drains, the edges close, then a pulse
    const pm = this.postMat.uniforms;
    const pulse = (!reduceMotion && !dead && hpF < .3) ? (() => { const ph = (t * 1.15) % 1; return Math.exp(-ph * ph * 90) + .6 * Math.exp(-(ph - .22) * (ph - .22) * 110); })() * (1 - hpF / .3 * .6) : 0;
    const gk = this.griefK(t);
    pm.uDrain.value = dead ? .85 : Math.max(hurt * .72, gk * .8); pm.uVig.value = hurt; pm.uPulse.value = pulse; pm.uTime.value = t; pm.uHeat.value = !reduceMotion && hasLava ? 1 : 0;
    pm.uGrade.value = this.look.cineL ? 1 : 0;
    pm.uVal.value = this.look.value !== false ? 1 : 0;
    if (pm.uVal.value) { const hv = this.tmpHv || (this.tmpHv = new THREE.Vector3()); hv.set(this.P.dx, .4, this.P.dz).project(this.cam); pm.uHero.value.set(hv.x * .5 + .5, hv.y * .5 + .5); }
    this.halluK = (this.halluK || 0) + ((this.heroCond?.hallu && !dead ? 1 : 0) - (this.halluK || 0)) * Math.min(1, dt * .8);
    { // metered light (Look): ease toward what the meter last asked for, quicker while arriving out of black
      const goal = this.look.expo !== false ? this.expoGoal || 0 : 0, E = this.expoE || 0;
      this.expoE = E + (goal - E) * Math.min(1, dt * (pm.uFade.value > .05 ? 6 : 1.6));
      pm.uExpo.value = 2 ** this.expoE; this.expoFill = 2 ** -this.expoE; pm.uSatK.value = this.look.expo !== false ? .25 : 0;
    }
    pm.uHallu.value = this.halluK; this.ambient.intensity = (this.look.cineL ? .3 : .5) * (this.look.fill ?? 1) * (this.expoFill || 1);
    { // arriving: up out of black
      const a = this.arriveT === undefined || !this.look.cineC ? 9 : (t - this.arriveT) / (reduceMotion ? .3 : 1.1);
      pm.uFade.value = a < 1 ? 1 - sm(Math.max(0, a)) : 0;
      pm.uFade.value = Math.max(pm.uFade.value, this.leaveK(t), this.fin?.fade || 0);   // leaving by the stairs, or cutting away at the end: down into black
    }
    // rim light: how much of the lamp (or, without one, the hero's cool aura) reaches each monster
    if (this.look.cineL) {
      const lampK = this.lampLight.intensity / 7, ngt = this.nightLight.intensity / 3.1;
      const warm = this.C("#ffb066"), cool = this.C("#8e99b0");
      for (const e of this.ents) {
        if (!e.uSelf.rim) continue;
        const ld = Math.hypot(e.dx - this.lampLight.position.x, e.dz - this.lampLight.position.z);
        const w = .75 * lampK * Math.max(0, 1 - ld / Math.max(.1, this.lampLight.distance));
        const c = .22 * ngt * Math.max(0, 1 - Math.hypot(e.dx - P.dx, e.dz - P.dz) / 3.6);
        e.uSelf.rim.value.set(warm.r * w + cool.r * c, warm.g * w + cool.g * c, warm.b * w + cool.b * c);
        // the room's light (Look): in a lit room it catches monsters' edges too, not only the lamp
        if (this.look.value !== false && this.lit[idx(e.x, e.y)] && (this.visCur[idx(e.x, e.y)] || 0) > .5) { const r = this.rimRoom || (this.rimRoom = this.C("#e6dccb")); e.uSelf.rim.value.x += r.r * .42; e.uSelf.rim.value.y += r.g * .42; e.uSelf.rim.value.z += r.b * .42; }
      }
    } else for (const e of this.ents) e.uSelf.rim?.value.set(0, 0, 0);
    for (const e of this.ents) if (e.shRim) {   // lit along its edges by what it shrugged off (shieldJuice)
      const u = (t - e.shRim.t0) / e.shRim.d; if (u >= 1) { e.shRim = null; continue; } if (u < 0 || !e.uSelf.rim) continue;
      const k = e.shRim.k * (u < .08 ? u / .08 : Math.pow(1 - u, 1.6)), c = e.shRim.c; e.uSelf.rim.value.x += c.r * k; e.uSelf.rim.value.y += c.g * k; e.uSelf.rim.value.z += c.b * k;
    }
    { const f = this.scrFlash, u = f ? (t - f.t0) / f.d : 1;   // the picture takes a breath of its colour
      if (u >= 1 || reduceMotion) { pm.uFlash.value.set(0, 0, 0); if (u >= 1) this.scrFlash = null; }
      else if (u >= 0) { const k = f.k * (u < .1 ? u / .1 : Math.pow(1 - (u - .1) / .9, 2)); pm.uFlash.value.set(f.c.r * k, f.c.g * k, f.c.b * k); } }
    if (t - this.lastGrain > 1 / 18) { this.lastGrain = t; pm.uSeed.value.set(Math.floor(Math.random() * 512), Math.floor(Math.random() * 512)); }

    // the bars: they close in a little when it's bad, and open on a new level as the picture comes up
    if (this.look.film) {
      const arr = this.arriveT === undefined || !this.look.cineC ? 1 : Math.min(1, (t - this.arriveT) / 1.7);
      const tgt = (this.look.breathe && !reduceMotion ? Math.min(1, this.tension * .8 + (this.fightK || 0) * .5) * .075 : 0) + Math.max(1 - sm(arr), this.leaveK(t), this.fin ? .5 + .5 * (this.fin.fade || 0) : 0, this.griefK(t) * .45) * .22;
      this.breath = (this.breath || 0) + (tgt - (this.breath || 0)) * Math.min(1, dt * (tgt > (this.breath || 0) ? 3 : 1.2));
      const px = Math.round(this.breath * this.frameH);
      if (px !== this.breathPx) { this.breathPx = px; document.documentElement.style.setProperty("--breath", px + "px"); }
    } else if (this.breathPx) { this.breathPx = 0; document.documentElement.style.setProperty("--breath", "0px"); }
    // tension: things that want you, wounds, darkness. The camera leans in; scroll still wins.
    let threat = 0;
    if (!dead) for (const m of this.ents) { if (m.leaving || m.pet || !(m.seen || m.shine)) continue; const d = cheb(m.x, m.y, P.x, P.y); threat += Math.max(0, 1 - (d - 1) / 8); }
    const darkHere = this.active && !this.lit[idx(this.ux, this.uy)] ? (this.lampOn ? .08 : .2) : 0;
    const tgtT = dead ? .55 : Math.min(1, Math.min(1, threat) * .75 + hurt * .5 + darkHere);
    this.tension += (tgtT - this.tension) * Math.min(1, dt * (tgtT > this.tension ? .7 : .3));
    if (this.leanOff && this.tension < .1) this.leanOff = false;   // once you've scrolled, it leans in again only after a calm
    this.leanK = (this.leanK ?? 1) + ((this.leanOff ? 0 : 1) - (this.leanK ?? 1)) * Math.min(1, dt * .5);
    const nudge = this.look.nudge ? this.tension * this.leanK : 0;

    // camera: near-overhead, drifting very slightly
    const cam = this.cam, look = this.look;
    if (this.camSnap) { this.camTarget.set(P.dx, 0, P.dz); this.camSnap = false; }
    // in a fight the camera frames both of you, a little closer and lower; after, it breathes back out
    const f = this.fight, blows = this.look.cineC && !dead && f && t - f.t < 2.8 && !f.foe.gone && (f.foe.seen || f.foe.dead);
    /* you took the camera in a fight (or were scrolling as one began): it's yours till nobody has been near for four
       seconds, or no blow has fallen for twenty (a shopkeeper is always near) */
    const scrolling = t - (this.wheelT ?? -9) < 1.5;
    if (scrolling && blows && this.fightK < .05) this.camFree ||= { t, quiet: t };
    const cf = this.camFree;
    if (cf) {
      if (blows) cf.blow = t;
      if (blows || this.ents.some((m) => m.seen && !m.pet && !m.leaving && cheb(m.x, m.y, P.x, P.y) <= 7)) cf.quiet = t;
      if (!scrolling && (t - cf.quiet > 4 || t - (cf.blow ?? cf.t) > 20)) this.camFree = null;
    }
    const fighting = blows && !this.camFree;
    this.fightK = (this.fightK || 0) + ((fighting ? 1 : 0) - (this.fightK || 0)) * Math.min(1, dt * (fighting ? 1.8 : .45));
    if (f && fighting) this.fightAt = [f.foe.dx, f.foe.dz];
    // stopped short on a travel: the same close view, held until things are quiet for a while (see endTrip)
    const hl = this.halt;
    if (hl) {
      if (dead || this.ents.some((m) => m.seen && !m.pet && !m.leaving && cheb(m.x, m.y, P.x, P.y) <= 7)) hl.quiet = t;
      if (dead || t - hl.quiet > 4) this.halt = null;
      else this.haltAt = hl.foe && hl.foe.seen && !hl.foe.gone && !hl.foe.leaving ? [hl.foe.dx, hl.foe.dz] : null;
    }
    if (this.swal && this.camFree) this.camFree.quiet = this.camFree.blow = t;   // taken while swallowed: yours till you're out
    const halting = this.look.cineC && (!!this.halt || !!(this.swal && !this.swal.out && !this.camFree && !dead)); if (this.swal) this.haltAt = null;
    this.haltK = (this.haltK || 0) + ((halting ? 1 : 0) - (this.haltK || 0)) * Math.min(1, dt * (halting ? 1.8 : .45));
    const fk0 = this.fightAt ? sm(this.fightK) : 0, hk = sm(this.haltK) * (1 - fk0), fk = Math.max(fk0, sm(this.haltK));
    /* a danger brings the camera in; when it's over the camera goes back out only as far as the default view,
       never to wherever you had zoomed out to (2026-12-02, user: going back out to where you were was annoying
       in play; but staying in close was too close). fkH holds how far the danger brought you in until it's over
       (fk all but gone); then your zoom is capped at the default (below, after dist) and fkH eases back down,
       so the pull-out is to the default. Swallowed or in the killcam, it's live. */
    /* (only once it has built up: on the way in fk is small too, and taking that for "over" cut your zoom to the
       default in a fight's first frame, a snap instead of the ease in; 2026-12-05, user: "almost snaps") */
    if (fk > .02) this.fkOut = false, this.fkUp = true;
    const fkH = this.fkH = this.swal || this.kc ? fk : this.fkOut ? fk + (Math.max(fk, this.fkH || 0) - fk) * Math.exp(-dt * 1.3) : this.fkUp ? Math.max(this.fkH || 0, fk) : fk;
    const fx = (fk0 ? (this.fightAt[0] - P.dx) * .4 * fk0 : 0) + (hk && this.haltAt ? (this.haltAt[0] - P.dx) * .4 * hk : 0);
    const fz = (fk0 ? (this.fightAt[1] - P.dz) * .4 * fk0 : 0) + (hk && this.haltAt ? (this.haltAt[1] - P.dz) * .4 * hk : 0);
    this.camTarget.x += (P.dx + fx - this.camTarget.x) * Math.min(1, dt * 3.2); this.camTarget.z += (P.dz + fz - this.camTarget.z) * Math.min(1, dt * 3.2);
    const pk = this.punch && this.look.cineC && !reduceMotion ? Math.max(0, t - this.punch.t) : 9, punch = pk < .7 ? this.punch.k * Math.exp(-pk * 6) * Math.min(1, pk * 40) : 0;
    /* zooming out goes all the way to the whole level: past 1.5x the camera tips toward looking
       straight down and drifts from the hero to the middle of the map, until all 80x21 fits */
    const tanh = Math.tan(cam.fov * Math.PI / 360), asp = cam.aspect, t0r = look.tilt * Math.PI / 180;
    const fitDist = Math.max((W + 1) / (asp * 2 * tanh), (H + 4) / (2 * tanh));
    this.zoomMax = Math.max(2, fitDist / (Math.max(10 * Math.sin(t0r) / (2 * tanh), (asp < 1 ? 9 : 17) / (asp * 2 * tanh)) * this.viewK()));
    if (this.zoom > this.zoomMax) this.zoom = this.zoomMax;
    // a fight brings the camera down out of the overview too (see FIGHT_ZOOM below)
    const kc = this.kc;   // the killcam: a little lower, closer and to one side
    const ov = kc || this.surf ? 0 : sm(Math.min(1, Math.max(0, (this.zoom - 1.5) / (this.zoomMax - 1.5)))) * (1 - fkH);
    // you've just taken the camera: how much is left of the view it had
    const cm = this.camFrom, cmK = cm ? Math.exp(-6 * Math.max(0, t - cm.t)) : 0; if (cm && cmK < .01) this.camFrom = null;
    const ovS = cm ? ov + (cm.ov - ov) * cmK : ov;
    this.overview = ovS;
    this.memLU.value = this.memL * (1 - .3 * ovS); this.glyphMat.uniforms.uOv.value = ovS; pm.uOvw.value = ovS;
    if (this.heroRing) {
      const r = this.heroRing; r.visible = ovS > .03;
      if (r.visible) { const k = (t * .7) % 1; r.position.set(P.dx, .03, P.dz); r.scale.setScalar(.7 + 1.9 * k); r.material.opacity = ovS * (look.mark === "letter" ? .4 : .75) * (1 - k); }
    }
    /* far out, the pixels get finer so the whole map stays readable (in two steps; not all the way in a big
       window). Coarser looked blurry; what made it dear was the fog, now marched at the game's own grain (draw) */
    const px2 = Math.max(1, Math.round(look.px / 2));
    /* (with a margin either side of each step, so a zoom near one isn't re-pixelated back and forth as danger brings
       the camera in a little and lets it out: 2026-12-11, Sokoban zoomed out "jerks a few pixels a lot") */
    const T_ = [.06, .2]; let tier = this.pxTier ?? (ovS > .2 ? 2 : ovS > .06 ? 1 : 0);
    while (tier < 2 && ovS > T_[tier] + .025) tier++;
    while (tier > 0 && ovS < T_[tier - 1] - .025) tier--;
    this.pxTier = tier;
    let pxEff = tier === 2 ? (innerWidth * this.frameH < 1.8e6 ? 1 : px2) : tier === 1 ? px2 : look.px;
    if (this.rec && pxEff !== look.px && !this.recFits(pxEff)) pxEff = look.px;   // recording: only whole screen pixels
    if (pxEff !== (this.pxEff || look.px) && this.rt && this.upMat) { this.pxEff = pxEff; this.resize(); }
    let tilt = ((look.tilt - (nudge * 7 + fk * 4) * (1 - ov) - (kc ? 5 * (1 - .8 * kc.high) : 0)) * (1 - ov) + 86 * ov) * Math.PI / 180;
    { let dy = (kc ? kc.side * 12 : look.yaw * (1 - ov)) * Math.PI / 180 - this.camYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.camYaw += dy * Math.min(1, dt * 6); }
    this.glyphMat.uniforms.uYaw.value = this.camYaw;
    /* a fight frames you and your foe at FIGHT_ZOOM of the default view if you were further out, and stays
       when it's over goes back out to the default view at most (fkH). Zoomed in closer than that, it leaves you there: a fight never pulls the
       camera back out. */
    const FIGHT_ZOOM = this.swal ? .8 - .2 * sm(this.haltK) : .8;   // (swallowed, there's less to see)
    const base = Math.max(10 * Math.sin(tilt) / (2 * tanh), (asp < 1 ? 9 : 17) / (asp * 2 * tanh)) * this.viewK();   // (a big window sees further: VIEW_REF_H)
    // dying, the camera comes in slowly on the body
    this.finK = (this.finK || 0) + ((this.fin && !kc ? 1 : 0) - (this.finK || 0)) * Math.min(1, dt * (this.fin ? .9 : 3));
    /* the lean: a little closer when things are tense, never as close as a fight brings you (2026-12-02: at .28 it
       took the camera nearer than a fight just walking about in the dark with a monster in view) */
    const lean = 1 - .1 * nudge * (1 - ov), fin = this.fin && this.finFree === this.fin ? 0 : sm(this.finK);
    // (a view you took over may be closer than you can scroll: leaning in from there never goes nearer than it could)
    const dNear = base * (kc ? .8 * lean : Math.min(this.zoom, Math.max(this.zoom * lean, Math.min(this.zoom, LEAN_FLOOR), ZOOM_MIN * .72)) * (1 - .3 * fin));
    const dOwn = dNear + (fitDist * 1.02 - dNear) * ov;
    /* taking the stairs: going down, the new level's camera starts high and sinks into it as the picture
       comes up out of black; going up, it starts close and rises out */
    const arrA = this.arriveT === undefined || this.arrFree === this.arriveT || !look.cineC || reduceMotion ? 1 : Math.min(1, (t - this.arriveT) / 1.7), arrK = 1 - sm(arrA);
    // leaving by the stairs, the camera goes a little way with you: in after you going down, up going up
    const tro = this.trans?.mode === "out" ? this.trans : null, lv = tro ? sm(Math.min(1, (t - tro.t0) / tro.dur)) : 0;
    const dPull = dOwn + (Math.min(dOwn, base * FIGHT_ZOOM) - dOwn) * fkH;
    /* the way in: the whole of the surface on the screen, from the game's own angle (and down the stairs, in after the hero) */
    const sv = this.surf ? (() => { const b = this.surf.S.box, sw = b[2] - b[0] + 1, sh = b[3] - b[1] + 1.5;
      return { d: Math.max(sw / (2 * tanh * asp), sh * Math.sin(tilt) / (2 * tanh)), x: (b[0] + b[2]) / 2, z: (b[1] + b[3]) / 2 + .4 }; })() : null;
    this.surfView = sv;
    const dist = sv ? sv.d * (1 + .3 * arrK * arrK) * (1 - .3 * lv) : dPull * (1 - .05 * punch * (1 - ov)) * (1 + (this.cameDown ? .55 : -.3) * arrK * arrK) * (1 + (tro && tro.key.endsWith(":up") ? .14 : -.16) * lv);
    this.sfx?.view(Math.max(0, Math.min(1, Math.log(dist / (base * FIGHT_ZOOM)) / Math.log(4))), Math.max(0, Math.min(1, (1 - this.zoom) / (1 - ZOOM_IN))));   // the camera is the microphone; pull = how far you've leaned in yourself
    this.camDist = dist; this.camAuto = fkH > .001 || nudge > .02 || fin > .001 || arrK > .001 || punch > .001;   // (is it doing anything by itself?)
    // the danger is over (the angle and aim have all but come back): out again, but no further than the default
    // view (with fkH near 1 the distance doesn't move as the zoom is capped; it eases out as fkH falls)
    if (this.fkUp && !this.fkOut && fk < .02 && !this.swal && !this.kc) { this.zoom = Math.min(this.zoom, 1); this.fkOut = true; this.fkUp = false; }
    if (cm) { if (cm.d === null) cm.d = cm.tilt - tilt; tilt += cm.d * cmK; }
    this.camTilt = tilt;
    const flt = this.camFloat(t, dt, ov), sway = 0, hd = dist * Math.cos(tilt);   // (the old slow sway that stood in when the float was off: gone too, 2026-12-21; with the float off the camera holds still)
    cam.far = dist * 2 + 30; cam.updateProjectionMatrix();
    if (sv) this.camLook.set(sv.x + (this.camTarget.x - sv.x) * lv * .6, 0, sv.z + (this.camTarget.z - sv.z) * lv * .6);
    else if (look.edge) { const c2 = this.clampView(this.camTarget.x, this.camTarget.z, this.camYaw, tilt, dist, .5), ik = sm(this.inK = (this.inK || 0) + ((this.swal && !this.swal.out ? 1 : 0) - (this.inK || 0)) * Math.min(1, dt * 1.8));   // (swallowed, there's no map to keep in view)
      this.camLook.set(c2[0] + (this.camTarget.x - c2[0]) * ik, 0, c2[1] + (this.camTarget.z - c2[1]) * ik); } else this.camLook.copy(this.camTarget);
    if (ov > 0) { this.camLook.x += (W / 2 + .5 - this.camLook.x) * ov; this.camLook.z += (H / 2 - this.camLook.z) * ov; }
    if (punch > 0 && this.punch.x != null) { const lk = .12 * punch * (1 - ov); this.camLook.x += (this.punch.x - this.camLook.x) * lk; this.camLook.z += (this.punch.z - this.camLook.z) * lk; }   // a kill: the camera leans toward it
    if (cm) { if (cm.dx === undefined) { cm.dx = cm.x - this.camLook.x; cm.dz = cm.z - this.camLook.z; } this.camLook.x += cm.dx * cmK; this.camLook.z += cm.dz * cmK; }
    cam.position.set(this.camLook.x + Math.sin(this.camYaw) * hd + Math.sin(t * .13) * sway, dist * Math.sin(tilt), this.camLook.z + Math.cos(this.camYaw) * hd + Math.cos(t * .11) * sway);
    // on the way in or out of a level the eye follows the hero down the well or up the flight
    const wayY = this.trans ? (P.stY || 0) - (this.standY || 0) : 0;
    this.lookY = (this.lookY || 0) + (wayY * .45 - (this.lookY || 0)) * Math.min(1, dt * (this.trans ? 12 : 4));
    const sw = look.steady !== false ? [Math.sin(t * .13) * sway, Math.cos(t * .11) * sway] : [0, 0];   // steady pixels: the camera's breath moves it, never turns it
    cam.lookAt(this.camLook.x + sw[0], .25 + this.lookY, this.camLook.z + sw[1]);
    if (this.shake && (reduceMotion || this.look.jolt === false)) this.shake = null;   // Look > Camera "Screen jolts" off (Steam's Camera Comfort)
    if (this.shake && !reduceMotion) {   // the hurt jolt: whole pixels, along the push and a little across it, gone in half a second
      const S = this.shake, u = t - S.at;
      if (u >= .5) this.shake = null;
      else if (u >= 0) {
        cam.updateMatrixWorld();
        const amp = S.T * S.T * 5 * Math.exp(-u / .1), main = Math.round(amp * Math.cos(u * 42)), side = Math.round(amp * .7 * (hq(Math.floor(u * 50) + S.at * 7) - .5));
        const wpp = 2 * dist * tanh / (this.rtH || 200);
        const sx = S.dx * Math.cos(this.camYaw) - S.dz * Math.sin(this.camYaw), sy = -(S.dx * Math.sin(this.camYaw) + S.dz * Math.cos(this.camYaw));
        const L = Math.hypot(sx, sy) || 1, px = sx / L * main - sy / L * side, py = sy / L * main + sx / L * side;
        const Rv = this.tmpR || (this.tmpR = new THREE.Vector3()), Uv = this.tmpU || (this.tmpU = new THREE.Vector3());
        Rv.setFromMatrixColumn(cam.matrixWorld, 0); Uv.setFromMatrixColumn(cam.matrixWorld, 1);
        cam.position.addScaledVector(Rv, -px * wpp).addScaledVector(Uv, -py * wpp);
      }
    }
    /* steady pixels: the camera put on the picture's own pixel grid (across and up the screen, at the distance it
       looks to), so as it follows you everything at that depth keeps to the same pixels instead of crawling; what
       that took off goes to the upscale (subU), which reads the picture that much further along, so it still moves
       smoothly, a fraction of a pixel at a time. Only while it turns the same way: turning, nothing holds still */
    if (this.subU) {
      this.subU.value.set(0, 0);
      if (look.steady !== false && !this.photo?.on) {
        cam.updateMatrixWorld();
        const wpp = 2 * dist * tanh / (this.rtH || 200);
        const Rv = this.tmpR || (this.tmpR = new THREE.Vector3()), Uv = this.tmpU || (this.tmpU = new THREE.Vector3());
        Rv.setFromMatrixColumn(cam.matrixWorld, 0); Uv.setFromMatrixColumn(cam.matrixWorld, 1);
        const pr = cam.position.dot(Rv), pu = cam.position.dot(Uv), dr = pr - Math.round(pr / wpp) * wpp, du = pu - Math.round(pu / wpp) * wpp;
        cam.position.addScaledVector(Rv, -dr).addScaledVector(Uv, -du);
        this.subU.value.set(dr / wpp, du / wpp);
      }
      this.subU.value.x += flt[0]; this.subU.value.y += flt[1];   // the camera float: the finished picture slides, its pixels as drawn
    }
    cam.updateMatrixWorld(); this.rimL.value.copy(this.lampLevel > .5 ? this.lampLight.position : this.nightLight.position).applyMatrix4(cam.matrixWorldInverse);

    P.group.visible = this.active && !(this.grave && this.grave.buried);
    this.lampFl = fl; this.lampReach = reach;
    /* not while the warm-up compiles (behind the title nothing of the world shows yet): a draw uses each new shader
       at once, and three reads its log, which makes the browser finish that compile there and then, holding the
       page and the GPU, and the loading screen's gears with them */
    if (this.warming) {} else if (this.photo?.on) this.photo.draw(); else this.draw(ov, t);
  }

  /* Camera float (Look): a film camera is never quite dead still, even locked off: a heavy head on a tripod drifts
     a little, and on film the whole frame weaves in the gate. That's this, and not a shake: three slow waves a side
     whose lengths share no rhythm (about 16, 7 and 3 seconds), so it never settles into a loop, never jitters, never
     stops. It moves the finished picture, not the camera (2026-12-10: moving the camera redrew every pixel as it
     went, so standing still the picture was never still): the upscale reads it shifted (subU, with steady pixels'
     own shift), smoothly by fractions of a screen pixel, while every pixel of it stays exactly as drawn. So only
     across and up, never a roll. Measured in the picture's own pixels (FLOAT_PX), the same at any zoom; looser when
     it's tense or there's a fight (an operator's hands), gone zoomed out to the map, in photo mode and for reduced
     motion. Returns [across, up] in the picture's pixels */
  camFloat(t, dt, ov) {
    const on = this.look.float !== false && !reduceMotion && !this.photo?.on;
    const want = on ? (1 + FLOAT_TENSE * Math.min(1, (this.tension || 0) * .8 + (this.fightK || 0))) * (1 - ov) : 0;
    const k = this.floatK = (this.floatK || 0) + (want - (this.floatK || 0)) * Math.min(1, dt * .7);
    if (k < .001) return [0, 0];
    const w = (f, p) => Math.sin(6.2832 * f * t + p);
    return [(.55 * w(.061, 1.3) + .3 * w(.147, 4.1) + .15 * w(.337, 2.2)) * FLOAT_PX[0] * k,
            (.55 * w(.053, 5.2) + .3 * w(.131, .7) + .15 * w(.293, 3.6)) * FLOAT_PX[1] * k];
  }

  /* Metered light (Look): as a camera meters, of what isn't black the brightest fourteenth should come out at METER_TO.
     A lit room's whitewash came out flat white; this brings the exposure down until it keeps its tone, by up to
     METER_MIN stops, and never up: the dark is never made brighter than the game draws it. The dark's own light
     (ambient, the hero's faint glow) is raised by as much as the exposure drops, so what only it lights stays as it
     was. Measured four times a second; the frame loop eases toward it.
     Measured without the game ever waiting on the GPU: right after a frame is drawn, a snapshot of the canvas
     (createImageBitmap: a copy on the GPU, nothing read back here) goes to a worker, which shrinks it to 64×36 and
     reads it back on its own thread, then hands the pixels over. (2026-12-10: reading back on the page, three.js's
     readRenderTargetPixelsAsync and a fenced pixel buffer alike, stalled the page 50-110 ms whenever the GPU was
     busy, several times a second: the stutter in play, worst in the desktop app.) */
  meterTick(t, fade) {
    if (this.meterBusy || t < (this.meterAt || 0) || fade > .6 || this.trans || typeof createImageBitmap !== "function") return;
    if (!this.meterWorker) {
      try {
        const src = `onmessage = (e) => { const b = e.data, c = (self.c ||= new OffscreenCanvas(64, 36).getContext("2d", { willReadFrequently: true }));
          c.drawImage(b, 0, 0, 64, 36); b.close(); const d = c.getImageData(0, 0, 64, 36).data; postMessage(d, [d.buffer]); };`;
        this.meterWorker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
        this.meterWorker.onmessage = (e) => { this.meterBusy = false; this.meterRead(e.data, this.meterE0, this.meterK); };
        this.meterWorker.onerror = () => { this.meterBusy = false; this.meterOff = true; };
      } catch (e) { this.meterOff = true; }
    }
    if (this.meterOff) return;
    this.meterAt = t + .25; this.meterE0 = this.expoE || 0; this.meterK = 1 / Math.max(.4, 1 - fade); this.meterBusy = true;
    createImageBitmap(this.renderer.domElement).then((b) => this.meterWorker.postMessage(b, [b]), () => { this.meterBusy = false; });
  }
  meterRead(buf, E0, k) {
    const lit = [];
    for (let i = 0; i < buf.length; i += 4) { const l = Math.max(.299 * buf[i] + .587 * buf[i + 1] + .114 * buf[i + 2], .78 * Math.max(buf[i], buf[i + 1], buf[i + 2])) * k; if (l > 14) lit.push(l); }   // (lamplight is bright though little of it is green)
    if (lit.length < 40) { this.expoGoal = 0; return; }
    lit.sort((a, b) => a - b);
    const hi = Math.max(.05, Math.min(1, lit[Math.floor(lit.length * .93)] / 255)), e = 2.2 * Math.log2(METER_TO / hi) * .8;   // (the picture is gamma-encoded: 2.2 to stops)
    const g = Math.min(0, Math.max(METER_MIN, E0 + Math.max(-1, Math.min(1, e))));
    if (Math.abs(g - (this.expoGoal || 0)) > .08) this.expoGoal = g;
  }

  /* Halation (Look, Tuning; off by default since 2026-12-10): a warm glow round the bright warm parts of the picture.
     It used to be twelve single taps in two rings round each pixel, so a small bright highlight (a glint on water, a
     shiny head) came out as a ring of separate red dots round it. Now the bright warm parts are taken out at a
     quarter of the picture's size (every pixel counted: 4×4 taps for each), blurred both ways, and looked up. */
  haloPass(renderer) {
    const H = this.halo ||= (() => {
      const half = renderer.extensions.has("EXT_color_buffer_float"), vs = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`;
      const mk = () => new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false });
      const pre = new THREE.ShaderMaterial({ uniforms: { tIn: { value: null }, uSrc: { value: new THREE.Vector2() }, uOut: { value: new THREE.Vector2() } }, vertexShader: vs, depthTest: false, depthWrite: false,
        fragmentShader: `uniform sampler2D tIn; uniform vec2 uSrc,uOut; varying vec2 vUv;
          void main(){ vec2 s=uSrc/uOut, o=floor(vUv*uOut)*s; float h=0.0;
            for(int i=0;i<4;i++) for(int j=0;j<4;j++){ vec3 t=texture2D(tIn,(o+(vec2(float(i),float(j))+0.5)*s*0.25)/uSrc).rgb;
              float warm=clamp((t.r-t.b)*2.2/max(t.r,1e-3),0.0,1.0); h+=max(dot(t,vec3(0.3,0.59,0.11))-0.3,0.0)*warm; }
            gl_FragColor=vec4(h/16.0,0.0,0.0,1.0); }` });
      const blur = new THREE.ShaderMaterial({ uniforms: { tIn: { value: null }, uDir: { value: new THREE.Vector2() } }, vertexShader: vs, depthTest: false, depthWrite: false,
        fragmentShader: `uniform sampler2D tIn; uniform vec2 uDir; varying vec2 vUv;
          void main(){ float h=texture2D(tIn,vUv).r;   // a gaussian, nine taps half a sigma apart
            h+=(texture2D(tIn,vUv+uDir).r+texture2D(tIn,vUv-uDir).r)*0.8825;
            h+=(texture2D(tIn,vUv+uDir*2.0).r+texture2D(tIn,vUv-uDir*2.0).r)*0.6065;
            h+=(texture2D(tIn,vUv+uDir*3.0).r+texture2D(tIn,vUv-uDir*3.0).r)*0.3247;
            h+=(texture2D(tIn,vUv+uDir*4.0).r+texture2D(tIn,vUv-uDir*4.0).r)*0.1353;
            gl_FragColor=vec4(h/4.898,0.0,0.0,1.0); }` });
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pre), scene = new THREE.Scene(); quad.frustumCulled = false; scene.add(quad);
      return { a: mk(), b: mk(), pre, blur, quad, scene };
    })();
    const qW = Math.max(4, Math.ceil(this.rtW / 4)), qH = Math.max(4, Math.ceil(this.rtH / 4));
    if (H.a.width !== qW || H.a.height !== qH) { H.a.setSize(qW, qH); H.b.setSize(qW, qH); }
    const sig = Math.max(1, this.rtH / 260);   // the old rings' reach (3 and 7 pixels in a picture 260 tall), in quarter pixels
    H.quad.material = H.pre; H.pre.uniforms.tIn.value = this.rt.texture; H.pre.uniforms.uSrc.value.set(this.rt.width, this.rt.height); H.pre.uniforms.uOut.value.set(qW, qH);
    renderer.setRenderTarget(H.a); renderer.render(H.scene, this.postCam);
    H.quad.material = H.blur; H.blur.uniforms.tIn.value = H.a.texture; H.blur.uniforms.uDir.value.set(sig * .5 / qW, 0);
    renderer.setRenderTarget(H.b); renderer.render(H.scene, this.postCam);
    H.blur.uniforms.tIn.value = H.b.texture; H.blur.uniforms.uDir.value.set(0, sig * .5 / qH);
    renderer.setRenderTarget(H.a); renderer.render(H.scene, this.postCam);
    return H.a.texture;
  }

  /* the picture, from the world as it stands */
  draw(ov, t) {
    const cam = this.cam, renderer = this.renderer, pm = this.postMat.uniforms, fl = this.lampFl, reach = this.lampReach, ph = this.photo?.on ? this.photo : null;
    { const e = this.envU;   // where there's light for shiny things to reflect (see ENV_LIT in init)
      e.uEnvLamp.value.copy(this.lampLight.position); e.uEnvLampK.value = this.lampLevel * fl; e.uEnvReach.value = reach;
      e.uEnvNight.value.copy(this.nightLight.position); e.uEnvNightK.value = this.nightLight.intensity / 3.1; }
    updateBounce(this, t, Math.min(.05, t - (this.bounceT ?? t))); this.bounceT = t;
    const unpiece = this.pieces(ov, t), unhide = this.hideOutside();
    renderer.setRenderTarget(this.rt); renderer.render(this.scene, cam);
    unhide?.(); unpiece?.();
    if (pm.uAO.value > .5) {
      const au = this.aoMat.uniforms;
      au.uInvProj.value.copy(cam.projectionMatrixInverse);
      au.uProj.value.copy(cam.projectionMatrix);
      au.uProjScale.value = cam.projectionMatrix.elements[5] * this.rtH * .5;
      const lv = this.tmpAoL || (this.tmpAoL = new THREE.Vector3());
      if (ph?.lightAt) lv.copy(ph.lightAt);
      else if (this.lampLevel * fl > .15) lv.copy(this.lampLight.position);
      else {
        let best = null, bd = 1e9;
        for (const s of this.fixShadow || []) if (s.f && s.L.intensity > .2) { const d = s.L.position.distanceToSquared(this.P.group.position); if (d < bd) { bd = d; best = s.L.position; } }
        for (const r of this.roomLights || []) if (!best && r.L.intensity > .3) best = r.L.position;
        lv.copy(best || this.nightLight.position);
      }
      lv.applyMatrix4(cam.matrixWorldInverse);
      au.uLightV.value.copy(lv);
      au.uCShK.value = Math.max(0, 1 - (ov || 0) * 1.5);
      renderer.setRenderTarget(this.aoRT); renderer.render(this.aoScene, this.postCam);
    }
    pm.uInvProj.value.copy(cam.projectionMatrixInverse); pm.uCamWorld.value.copy(cam.matrixWorld); pm.uCamPos.value.copy(cam.position);
    pm.uLamp.value.copy(this.lampLight.position); pm.uLampK.value = this.lampLevel * fl; pm.uReach.value = reach;
    pm.uNight.value.copy(this.nightLight.position); pm.uNightK.value = this.nightLight.intensity / 3.1;
    pm.uFogLo.value = 0;
    if (pm.uHal.value > .001) pm.tHal.value = this.haloPass(renderer);
    if (ph) { ph.develop(); return; }   // photo mode: through its own lens, film and paper
    /* far out the pixels are finer than the game's own (look.px), and the fog's march, done for every one of them,
       was most of the frame. So it's marched once per pixel of the game's own size, into a small picture of its
       own, and the post pass looks it up there (smoothly: fog is soft). Close in it's marched where it's used */
    const pxNow = this.pxEff || this.look.px;
    if (pm.uFog.value > .5 && pxNow < this.look.px && !this.fogFull) {
      const k = pxNow / this.look.px, fw = Math.max(16, Math.ceil(this.rtW * k)), fh = Math.max(12, Math.ceil(this.rtH * k));
      if (!this.fogLoRT) this.fogLoRT = new THREE.WebGLRenderTarget(fw, fh, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: renderer.extensions.has("EXT_color_buffer_float") ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false });
      else if (this.fogLoRT.width !== fw || this.fogLoRT.height !== fh) this.fogLoRT.setSize(fw, fh);
      pm.uFogPass.value = 1; pm.uRes.value.set(fw, fh);
      renderer.setRenderTarget(this.fogLoRT); renderer.render(this.postScene, this.postCam);
      pm.uFogPass.value = 0; pm.uRes.value.set(this.rtW, this.rtH); pm.tFogLo.value = this.fogLoRT.texture; pm.uFogLo.value = 1;
    }
    renderer.setRenderTarget(this.postRT); renderer.render(this.postScene, this.postCam);
    renderer.setRenderTarget(null); renderer.render(this.upScene, this.postCam);
    renderer.autoClear = false; renderer.render(this.dustScene, cam); renderer.autoClear = true;
    if (this.look.expo !== false) this.meterTick(t, pm.uFade.value);   // (the finished frame: the canvas is snapshotted)
    if (this.grabNow && this.stillCb) { this.grabNow = false; try { this.stillCb(renderer.domElement.toDataURL("image/jpeg", .9)); } catch (e) { console.warn("still", e); } }
  }

  resize() {
    /* film framing: the picture is a 2.39:1 frame between real black bars, which carry the text.
       On tall screens the frame keeps at least 62% of the height rather than becoming a slit. */
    const W0 = innerWidth, H0 = innerHeight;
    let bar = 0;
    if (this.look.film) bar = Math.max(0, Math.floor((H0 - Math.max(H0 * .62, Math.min(H0 - 96, W0 / 2.39))) / 2));
    /* recording (rec.html): the page is a 1920×1080 stage, so with a pixel size that divides it, a bar of
       whole pixels leaves the frame a whole number of pixels high too, and every pixel lands on the grid */
    this.rec = document.body.classList.contains("rec");
    if (this.rec) bar = Math.round(bar / this.look.px) * this.look.px;
    this.bar = bar; document.documentElement.style.setProperty("--bar", bar + "px");
    document.body.classList.toggle("film", !!this.look.film);
    let w = W0, h = H0 - 2 * bar, px = this.pxEff || this.look.px, fw = w, fh = h;
    this.frameH = h;
    const ph = this.photo?.on && !this.photo.playing ? this.photo : null;
    if (this.photo?.playing) px = this.photo.s.px;   // a setup played in: the game's frame, the photograph's pixels
    if (ph) { const L = ph.layout(w / h); w = L.w; h = L.h; fw = L.fw; fh = L.fh; px = ph.px || ph.s.px; }   // photo mode: its own frame, the picture's pixels as if it filled the window
    this.renderer.setSize(w, h, false);
    this.rtW = Math.max(64, Math.ceil(fw / px)); this.rtH = Math.max(48, Math.ceil(fh / px));
    this.rt.dispose(); if (this.rt.depthTexture) this.rt.depthTexture.dispose();
    /* "smooth edges": the scene drawn once with four coverage samples per pixel (multisampling): the edges of
       things get their in-between shade but each pixel is shaded once, so it costs little. The old way ("2x",
       and still photo mode's) drew everything at twice the resolution and averaged it down: four times the
       shading, and four times the see-through pass that water and glass need (2026-11-29: about 45% more per
       frame beside a fountain, multisampling about 8%) */
    const smooth = ph ? ph.s.ss : this.look.ss, msaa = smooth && !ph && this.aaMode === "msaa", ss = smooth && !msaa ? 2 : 1;
    this.rt = this.makeRT(this.rtW * ss, this.rtH * ss, true, msaa ? 4 : 0); this.msU.value = msaa ? 1 : 0; this.aoRT.setSize(this.rtW, this.rtH);
    this.postRT.setSize(this.rtW, this.rtH);
    this.upMat.uniforms.uRes.value.set(this.rtW, this.rtH); this.upMat.uniforms.uScale.value.set(w / this.rtW, h / this.rtH);
    const pu = this.postMat.uniforms; pu.uSS.value = ss - 1;
    pu.tScene.value = this.rt.texture; pu.tAO.value = this.aoRT.texture; pu.tDepth.value = this.rt.depthTexture; pu.uRes.value.set(this.rtW, this.rtH);
    this.aoMat.uniforms.tDepth.value = this.rt.depthTexture; this.aoMat.uniforms.uRes.value.set(this.rtW, this.rtH);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.dustMat.uniforms.uPx.value = Math.max(1, Math.round(h / 270)); this.dustMat.uniforms.uScr.value.set(w, h); this.dustMat.uniforms.tDepth.value = this.rt.depthTexture;
    if (this.photo?.on) this.photo.sized();
    if (this.rec) try { parent.sdnethackRec?.refit(this.look.px); } catch (e) { /* not inside rec.html */ }
  }
  /* recording: does a pixel size p tile the frame exactly, and cover a whole number of screen pixels at the
     scale rec.html shows the stage at (u screen pixels per page pixel)? */
  recFits(p) {
    let u = 1; try { u = parent.sdnethackRec?.u || 1; } catch (e) { /* not inside rec.html */ }
    const d = p * u;
    return innerWidth % p === 0 && this.frameH % p === 0 && Math.abs(d - Math.round(d)) < 1e-6;
  }

  /* ---------------- pointer: hover to see what a square is, click to go there ---------------- */
  initPointer() {
    const canvas = this.canvas, C = this.C;
    this.ray = new THREE.Raycaster(); this.ndc = new THREE.Vector2();
    const pts = [[.04, .04], [.96, .04], [.96, .96], [.04, .96]].map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.hoverMark = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: C("#d8d2c3"), transparent: true, opacity: .28, depthTest: false, depthWrite: false }));
    this.hoverMark.position.y = .02; this.hoverMark.visible = false; this.hoverMark.renderOrder = 9; this.scene.add(this.hoverMark);
    /* NetHack's cursor while it asks for a position (getpos: farlook, travel, a blessed scroll of fire, a jump...):
       bracketed corners on the square it's on, breathing, so the arrow keys show where you are (patch 0023) */
    {
      const g = this.posMark = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: C("#f1efe6"), transparent: true, opacity: .9, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      // flat strokes, not lines: a 1-pixel line all but vanishes in the pixelated picture
      const a = -.04, b = 1.04, k = .32, th = .07, bar = (x0, z0, x1, z1) => {
        const q = new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(x1 - x0) || th, Math.abs(z1 - z0) || th), m);
        q.rotation.x = -Math.PI / 2; q.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); q.renderOrder = 10; g.add(q);
      };
      for (const [x, z, sx, sz] of [[a, a, 1, 1], [b, a, -1, 1], [b, b, -1, -1], [a, b, 1, -1]]) {
        const xi = x + sx * th / 2, zi = z + sz * th / 2;
        bar(x, zi, x + sx * k, zi);   // along x
        bar(xi, z, xi, z + sz * k);   // along z
      }
      const fill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: C("#f1efe6"), transparent: true, opacity: .08, depthTest: false, depthWrite: false }));
      fill.rotation.x = -Math.PI / 2; fill.position.set(.5, 0, .5); fill.renderOrder = 10; g.add(fill);
      g.userData.mats = [m, fill.material]; g.visible = false; g.position.y = .03; this.scene.add(g);
    }
    this.tip = $("#tip"); this.hover = null; this.pointer = null; this.tipT = 0;
    const coarse = () => matchMedia("(pointer: coarse)").matches;
    let downAt = null;
    canvas.addEventListener("pointermove", (e) => { this.pointer = [e.clientX, e.clientY]; this.updateTip(); });
    canvas.addEventListener("pointerleave", (e) => { if (this.acts && this.acts.contains(e.relatedTarget)) return; this.pointer = null; this.updateTip(); });
    canvas.addEventListener("pointerdown", (e) => { downAt = [e.clientX, e.clientY, e.button]; });
    canvas.addEventListener("pointerup", (e) => {
      if (!downAt) return; const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]), btn = downAt[2]; downAt = null;
      if (moved > 10 || !this.port || !this.active) return;
      if (this.entry?.on) { if (this.entry.busy) this.entrySkip(); else if (this.port.textOpen) this.port.pushKey(27); else this.entryHurry(); return; }   // the way in: no map under the click yet
      const c = this.cellAt(e.clientX, e.clientY); if (!c) return;
      /* a click on the map while a text box waits for a key (the first farlook's tip): it closes the box, and
         if NetHack then asks for a position, the click answers that too */
      if (this.port.textOpen) { this.port.pendingClick = { x: c[0], y: c[1], mod: btn === 2 ? 2 : 1, t: performance.now() }; this.port.pushKey(27); return; }
      if (this.dirMode()) {   // "In what direction?": a square next to you (or you) answers it
        const dx = c[0] - this.P.x, dy = c[1] - this.P.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) <= 1 && btn !== 2) this.port.pushKey((dx || dy ? DIRKEY[dx + "," + dy] : ".").charCodeAt(0));
        return;
      }
      const gp = this.getposOn();
      if (this.port.pushClick(c[0], c[1], btn === 2 ? 2 : 1) && btn !== 2 && !gp && cheb(c[0], c[1], this.ux, this.uy) > 1) this.startTrip(c[0], c[1]);
      if (coarse()) { this.pointer = null; this.updateTip(); }
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    // the eight squares a direction can name, faintly, while the game asks for one
    this.dirRing = new THREE.Group(); this.dirRing.visible = false; this.dirRing.renderOrder = 9;
    const ringMat = new THREE.LineBasicMaterial({ color: C("#d8d2c3"), transparent: true, opacity: .13, depthTest: false, depthWrite: false });
    const sq = [[.1, .1], [.9, .1], [.9, .9], [.1, .9]].map(([x, z]) => new THREE.Vector3(x, 0, z));
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) { const l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(sq), ringMat); l.position.set(dx, 0, dy); l.renderOrder = 9; this.dirRing.add(l); }
    this.scene.add(this.dirRing);
    // in the whole-level overview the hero is a few pixels: a quiet ring says where they are
    { const pts = []; for (let k = 0; k < 40; k++) { const a = k / 40 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a))); }
      this.heroRing = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: C("#e9e4d6"), transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
      this.heroRing.renderOrder = 10; this.heroRing.visible = false; this.scene.add(this.heroRing); }
    // what you can do at the square: shown beside it, and the pointer can move onto it
    const acts = this.acts = $("#acts");
    if (acts) {
      acts.addEventListener("pointerenter", () => { this.actsHeld = true; });
      acts.addEventListener("pointerleave", (e) => { this.actsHeld = false; if (e.relatedTarget !== canvas) { this.pointer = null; this.updateTip(); } });
      acts.addEventListener("contextmenu", (e) => e.preventDefault());
    }
  }

  /* ---------------- actions: what NetHack's own #therecmdmenu offers at a square ----------------
     Over the hero's square or one next to it, after a moment's rest, a short list beside it of what
     can be done there, each with the keys that do it (patch 0011 asks the engine, so the list is
     NetHack's, never ours). A click on one types those keys, exactly as if you'd pressed them;
     anything the game asks next comes up as usual. Squares further off offer nothing here: a click
     there travels, as before. */
  updateActs(d) {
    const el = this.acts; if (!el || this.actsHeld) return;
    const c = this.hover, M = this.M, port = this.port, P = this.P;
    const waiting = !!(port && port.wantClick && port.keyWaiter && !port.keys.length);
    const ok = this.look.acts && c && P && waiting && !matchMedia("(pointer: coarse)").matches;
    const near = ok && M?._sdnethack_cmdmenu && Math.max(Math.abs(c[0] - P.x), Math.abs(c[1] - P.y)) <= 1;
    if (!near) { this.hideActs(); this.actsKey = null; return; }
    const key = c[0] + "," + c[1] + "," + P.x + "," + P.y, t = now();
    if (key !== this.actsKey) { this.actsKey = key; this.actsAt = t; this.hideActs(); return; }
    if (t - this.actsAt < .22) return;   // only once the pointer rests: no flicker as it sweeps past
    const raw = M.UTF8ToString(M._sdnethack_cmdmenu(c[0], c[1]));
    if (!raw) { this.hideActs(); return; }
    if (raw !== this.actsRaw || el.hidden) this.fillActs(raw, d, c);
    this.placeActs(c);
  }
  fillActs(raw, d, c) {
    const el = this.acts; this.actsRaw = raw; el.textContent = "";
    const self = c[0] === this.P.x && c[1] === this.P.y;
    // on yourself, the things you can do anywhere come last, set apart
    const GENERAL = new Set([6, 26, 27, 28, 33, 34]), MOVES = new Set([9, 30]);
    const ARROW = { 7: "↖", 8: "↑", 9: "↗", 4: "←", 6: "→", 1: "↙", 2: "↓", 3: "↘" };
    if (d) {
      const hd = document.createElement("div"); hd.className = "hd";
      const g = document.createElement("span"); g.className = "g"; g.textContent = d.g; g.style.color = d.col;
      hd.append(g, document.createTextNode(d.name)); el.appendChild(hd);
    }
    const rows = raw.split("\x1e").filter(Boolean).map((r) => r.split("\x1f")).map(([a, label, keys]) => ({ a: +a, label, keys }));
    rows.sort((p, q) => (self && GENERAL.has(p.a) ? 1 : 0) - (self && GENERAL.has(q.a) ? 1 : 0));
    let gen = false, kw = 1;
    for (const r of rows) {
      const b = document.createElement("button"), k = document.createElement("kbd");
      k.textContent = r.keys[0] === "#" ? r.keys.slice(0, r.keys.indexOf("\n")) : MOVES.has(r.a) && ARROW[r.keys[0]] ? ARROW[r.keys[0]] : r.keys[0];
      kw = Math.max(kw, k.textContent.length);
      b.append(k, document.createTextNode(r.label));
      if (self && GENERAL.has(r.a)) { b.className = "gen" + (gen ? "" : " first"); gen = true; }
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const port = this.port;
        if (!port || !port.wantClick || !port.keyWaiter || port.keys.length) return;   // the game has moved on
        for (const ch of r.keys) port.pushKey(ch.charCodeAt(0));
        this.actsHeld = false; this.actsKey = null; this.hideActs();
        this.pointer = [e.clientX, e.clientY];
      });
      el.appendChild(b);
    }
    el.style.setProperty("--kw", kw + "ch");   // one column for the keys, as wide as the longest
    el.hidden = false;
  }
  placeActs(c) {
    const el = this.acts, r = this.canvas.getBoundingClientRect(), v = this.actsV || (this.actsV = new THREE.Vector3());
    const at = (x, z) => { v.set(x, .3, z).project(this.cam); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; };
    const [sx, sy] = at(c[0] + .5, c[1] + .5), [ex] = at(c[0] + 1, c[1] + .5), half = Math.max(8, Math.abs(ex - sx));
    const b = el.getBoundingClientRect();
    // just over the square's edge, so the pointer reaches it without crossing another square; on the
    // side away from the hero, so it never covers you
    const left = c[0] < this.P.x, x = left ? Math.max(8, sx - half * .55 - b.width) : Math.min(sx + half * .55, innerWidth - b.width - 8), y = Math.max(8, Math.min(sy - 14, innerHeight - b.height - 8));
    el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
  hideActs() { if (this.acts && !this.acts.hidden) { this.acts.hidden = true; this.actsRaw = null; } }
  cellAt(cx, cy) {
    const r = this.canvas.getBoundingClientRect(); if (cy < r.top || cy > r.bottom) return null;
    this.ndc.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); this.ray.setFromCamera(this.ndc, this.cam);
    const o = this.ray.ray.origin, d = this.ray.ray.direction; if (Math.abs(d.y) < 1e-5) return null;
    const t = -o.y / d.y; if (t < 0) return null;
    const x = Math.floor(o.x + d.x * t), y = Math.floor(o.z + d.z * t);
    return x >= 1 && y >= 0 && x < W && y < H ? [x, y] : null;   // column 0 is never part of a level
  }
  /* what the map shows there, named with NetHack's own symbol descriptions; right-click asks the game itself */
  describeCell(x, y) {
    const c = this.port?.map[y]?.[x]; if (!c || c.ch === " " || (c.flags & (MG.UNEXPL | MG.NOTHING))) return null;
    const i = idx(x, y), s = c.sym, seen = !!this.visNow[i];
    let name = "", note = seen ? "in sight" : "remembered";
    if (c.flags & MG.HERO) { name = this.port.globals()?.svp?.plname || "you"; note = "you"; }
    else if (c.flags & MG.STATUE) { const sp = MONS[this.speciesOf(c.glyph)]?.[0]; name = "statue of " + (!sp ? "a monster" : /^[A-Z]/.test(sp) ? sp : (/^[aeiou]/.test(sp) ? "an " : "a ") + sp); }
    else if (s >= SYM_M && s < SYM_W) {
      // the species, as farlook would name it from the same glyph
      name = (c.flags & MG.PET ? "tame " : "") + (MONS[this.speciesOf(c.glyph)]?.[0] || MON_CLASS_NAMES[s - SYM_M] || "monster");
      if (c.flags & MG.INVIS) { name = "unseen monster"; note = "remembered"; }
      else if (c.flags & MG.DETECT) note = "sensed";
      else if (!seen) note = "eyes in the dark";
    } else if (s === SYM_BOULDER) name = "boulder";
    else if (s >= SYM_O && s < SYM_M) name = (OBJ_CLASS_NAMES[s - SYM_O] || "object").replace(/\s*\(.*\)$/, "").replace("useful item", "tool");
    else if (s >= SYM_W && s < SYM_X) { name = "warning of a monster"; note = "sensed"; }
    else name = CMAP_NAMES[s] || "";
    if (!name) return null;
    return { g: c.ch, col: nhc(c.color), name, note };
  }
  dirMode() { return this.port?.prompt?.kind === "dir" && !!this.P; }
  /* NetHack is asking for a position, and waiting for a key or a click to move or pick it */
  /* a click on a far square travels there. If something stops the hero on the way (a monster coming up, a
     trap, a blow: anything but the travel running out of way, which patch 0025 counts), the camera comes in
     from the overview the way a fight brings it, framing you and the nearest monster, and stays until things
     are quiet a while, you scroll, or you click to travel on. Arriving, or getting as close as the way allows
     to a square that can't be reached (a click into the unknown), leaves it where it is. */
  startTrip(x, y) {
    const seen = new Set(); for (const m of this.ents) if (m.seen && !m.pet && !m.leaving) seen.add(m.mid);
    this.trip = { x, y, cmd: this.port.cmdWaits, ends: this.travelEnds(), ledger: this.ledger, hp: this.hp, msg: this.port.msgN || 0, seen };
    this.halt = null;
  }
  endTrip(t) {
    const tr = this.trip; this.trip = null;
    if (this.ux === tr.x && this.uy === tr.y) return;   // got there
    const ends = this.travelEnds();
    if (ends !== null && ends !== tr.ends && this.ledger === tr.ledger) return;   // the travel ended itself: as close as it gets
    const P = this.P; let foe = null, fd = 99, fresh = false;
    for (const m of this.ents) {
      if (!m.seen || m.pet || m.leaving) continue;
      const d = cheb(m.x, m.y, P.x, P.y);
      if (d <= 7 && d < fd) { foe = m; fd = d; }
      if (!tr.seen.has(m.mid) || d <= 2) fresh = true;
    }
    // an older engine can't say how the travel ended: then only a monster, a wound or a message counts
    const why = ends !== null || fresh || this.ledger !== tr.ledger || (this.hp !== undefined && tr.hp !== undefined && this.hp < tr.hp) || (this.port.msgN || 0) !== tr.msg;
    if (why && !this.camFree && t - (this.wheelT ?? -9) > 1.5) this.halt = { t, quiet: t, foe };
  }
  travelEnds() { const M = this.M; return M?._sdnethack_travel_end ? M._sdnethack_travel_end() >>> 0 : null;
  }

  getposOn() { const p = this.port; return !!(p && p.wantClick && p.keyWaiter && this.M?._sdnethack_getpos?.()); }
  updatePosMark(t, dt) {
    const g = this.posMark; if (!g) return;
    const on = this.active && this.getposOn(), c = this.port?.cursor;
    if (!on || !c) { g.visible = false; g.userData.at = null; return; }
    // it glides to the next square (a run of 8 with Shift too), so the eye follows it
    const at = g.userData.at || (g.userData.at = [c.x, c.y]), e = Math.min(1, dt * 22);
    at[0] += (c.x - at[0]) * e; at[1] += (c.y - at[1]) * e;
    g.position.set(at[0], .03, at[1]); g.visible = true;
    const br = .72 + .28 * Math.sin(t * 5);
    g.userData.mats[0].opacity = .95 * br; g.userData.mats[1].opacity = .1 * br;
  }
  updateTip() {
    const tip = this.tip, p = this.pointer;
    this.hover = p && this.active ? this.cellAt(p[0], p[1]) : null;
    const d = this.hover && this.describeCell(this.hover[0], this.hover[1]);
    const dm = this.dirMode(), near = dm && this.hover && Math.max(Math.abs(this.hover[0] - this.P.x), Math.abs(this.hover[1] - this.P.y)) <= 1;
    if (this.dirRing) { this.dirRing.visible = dm; if (dm) this.dirRing.position.set(this.P.x, .02, this.P.y); }
    const gp = this.getposOn();
    this.hoverMark.visible = dm ? !!near : gp ? !!this.hover : !!d;   // nothing to outline over the unknown (a click there still travels); any square while picking one
    this.hoverMark.material.opacity = gp ? .5 : .28;
    if (this.hover) this.hoverMark.position.set(this.hover[0], .02, this.hover[1]);
    this.updateActs(d);
    if (!tip) return;
    // the action list names the square itself; the caption keeps to the top bar in film framing
    const show = !!d && !matchMedia("(pointer: coarse)").matches && !(this.acts && !this.acts.hidden && !this.look.film);
    if (!show) { tip.hidden = true; return; }
    tip.textContent = "";
    const g = document.createElement("span"); g.className = "g"; g.textContent = d.g; g.style.color = d.col;
    const n = document.createElement("span"); n.textContent = d.name;
    const sm_ = document.createElement("small"); sm_.textContent = d.note;
    tip.append(g, n, sm_); tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.transform = `translate(${Math.min(p[0] + 16, innerWidth - r.width - 12)}px,${Math.min(p[1] + 16, innerHeight - r.height - 12)}px)`;
  }

  /* ---------------- look controls (remembered per viewer) ---------------- */
  // (LOOK_PLAYER, at the top: the ones players see)
  initLook() {
    const look = this.look = { bounce: 16, glass: true, px: 2, grain: .6, tilt: 40, yaw: 0, mem: true, memo: "built", mem3d: true, post: false, ao: true, relief: true, nudge: true, fog: true, fogDark: true, lens: 45, hal: .1, edge: true, ss: true, cineL: true, cineC: true, fixtures: true, fill: 1, reach: false, film: true, breathe: true, run: 10, flora: 0, acts: true, steady: true, value: true, glint: true, surface: false, blood: true, expo: true, float: false, jolt: true, mark: "letter", fig: 1.1, v: 8 };   // fig: every figure, hero and monsters, this much larger (2026-12-02 experiment: easier to see)
    try {
      const s = JSON.parse(localStorage.getItem("sdnethack-game-look") || "null");
      if (s && s.v === 1) { if (s.tilt === 60) delete s.tilt; if (s.lens === 42) delete s.lens; s.v = 2; }   // the old defaults move to the new, lower and longer ones
      if (s && s.long !== undefined) { if (s.long && s.longWas) [s.lens, s.tilt] = s.longWas; delete s.long; delete s.longWas; }   // the Long lens switch (2026-12-09, removed): back to the lens and tilt from before it
      // players keep only what Look shows them; the tuning (localhost only, index.html) stays at the defaults above
      if (s && !document.body.classList.contains("dev")) for (const k of Object.keys(s)) if (!LOOK_PLAYER.has(k)) delete s[k];
      // 2026-12-10, before the first Steam build: built memory, smooth edges and 2px pixels became the defaults; a saved
      // pixel size, smoothing and memory from before go back to them, once
      if (s && s.v === 2) { delete s.px; delete s.ss; delete s.memo; delete s.mem; s.v = 3; }
      // then tilt 50° and a 40mm lens (were 54° and 50mm): kept only where someone had set their own
      if (s && s.v === 3) { if (s.tilt === 54) delete s.tilt; if (s.lens === 50) delete s.lens; s.v = 4; }
      // then halation off (its ring of taps made red dots round small highlights; now a smooth glow when it's on)
      if (s && s.v === 4) { if (s.hal === .6) delete s.hal; s.v = 5; }
      // then halation at 10% (the user's choice, the same day)
      if (s && s.v === 5) { if (s.hal === 0) delete s.hal; s.v = 6; }
      // then tilt 40° and a 45mm lens (were 50° and 40mm; the user, 2026-12-21): kept only where someone had set their own
      if (s && s.v === 6) { if (s.tilt === 50) delete s.tilt; if (s.lens === 40) delete s.lens; s.v = 7; }
      // then the camera float off (it didn't play out well on a PC monitor; the user, 2026-12-21)
      if (s && s.v === 7) { if (s.float === true) delete s.float; s.v = 8; }
      if (s && s.v === 8) Object.assign(look, s);
    } catch (e) { /* no storage */ }
    const save = () => { try { localStorage.setItem("sdnethack-game-look", JSON.stringify(look)); } catch (e) { /* no storage */ } };
    const bindRange = (id, key, fmt, apply) => {
      const el = $("#" + id), out = $("#o" + id.slice(1)); if (!el) { apply(look[key]); return; }
      el.value = look[key]; if (out) out.textContent = fmt(look[key]); apply(look[key]);
      el.addEventListener("input", () => { look[key] = +el.value; if (out) out.textContent = fmt(look[key]); apply(look[key]); save(); });
    };
    const bindCheck = (id, key, apply) => { const el = $("#" + id); if (!el) { apply(look[key]); return; } el.checked = look[key]; apply(look[key]); el.addEventListener("change", () => { look[key] = el.checked; apply(look[key]); save(); }); };
    const pu = this.postMat.uniforms;
    bindRange("cPx", "px", (v) => v + "px", () => { this.pxEff = 0; if (this.rt) this.resize(); });
    bindRange("cGrain", "grain", (v) => Math.round(v * 100) + "%", (v) => { pu.uGrain.value = v; });
    bindRange("cTilt", "tilt", (v) => v + "°", () => {});
    bindRange("cYaw", "yaw", (v) => v + "°", () => {});
    bindRange("cLens", "lens", (v) => v + "mm", (v) => { this.cam.fov = 2 * Math.atan(12 / v) * 180 / Math.PI; this.cam.updateProjectionMatrix(); });
    bindRange("cHal", "hal", (v) => Math.round(v * 100) + "%", (v) => { pu.uHal.value = v; });
    { const el = $("#cMark"); if (el) { el.value = look.mark; el.addEventListener("change", () => { look.mark = el.value; save(); }); } }
    bindCheck("cEdge", "edge", () => {});
    bindCheck("cSS", "ss", () => { if (this.rt && this.upMat) this.resize(); });
    bindCheck("cCineL", "cineL", () => { if (this.zones) this.assignRoomLights(); });
    bindCheck("cCineC", "cineC", () => {});
    bindCheck("cFix", "fixtures", (v) => setFixtureMode(this, v));
    bindCheck("cReach", "reach", (v) => setFixtureReach(v));
    bindRange("cBounce", "bounce", (v) => v ? "×" + v : "off", () => {});
    bindRange("cFill", "fill", (v) => Math.round(v * 100) + "%", () => {});
    bindRange("cRun", "run", (v) => v + "/s", () => {});
    look.flora = 0;   // the "Depth look (test)" slider is gone (2026-11-30): a value saved with it no longer applies
    bindCheck("cFilm", "film", () => { if (this.rt && this.upMat) this.resize(); });
    bindCheck("cBreathe", "breathe", () => {});
    bindCheck("cSteady", "steady", () => {});
    bindCheck("cValue", "value", () => {});
    bindCheck("cExpo", "expo", () => {});
    bindCheck("cFloat", "float", () => {});
    bindCheck("cJolt", "jolt", () => {});
    bindCheck("cGlint", "glint", () => {});
    bindCheck("cEntrance", "surface", () => {});   // (the way in above ground: parked, 2026-12-14)
    bindCheck("cBlood", "blood", (v) => { this.stainU.value.x = v ? 1 : 0; });
    bindCheck("cActs", "acts", () => this.hideActs?.());
    { const el = $("#cFig"); if (el) { el.value = String(look.fig); el.addEventListener("change", () => { look.fig = +el.value || 1; save(); }); } }
    { const el = $("#cMemo"); if (el) { el.value = look.memo; el.addEventListener("change", () => { look.memo = el.value; this.setMemory(); save(); }); } }
    bindCheck("cMem3", "mem3d", () => this.setMemory());
    bindCheck("cPost", "post", (v) => { pu.uPost.value = v ? 1 : 0; });
    bindCheck("cAO", "ao", (v) => { pu.uAO.value = v ? 1 : 0; });
    // glass you see into and clear water (finish.js), or the old dark ones: the level, its props and the things on
    // the floor are built again with the one chosen (the first switch compiles the other's shaders, a moment)
    bindCheck("cGlass", "glass", () => {
      if (!this.chunks) return;
      for (const c of this.chunks) if (c.group) c.dirty = true;
      for (const [, p] of this.props) this.scene.remove(p.group); this.props.clear(); this.propsDirty = true;
      for (const [, it] of this.items) this.dropItem(it); this.items.clear(); this.entsDirty = true;
    });
    bindCheck("cNudge", "nudge", () => {});
    bindCheck("cFog", "fog", (v) => { pu.uFog.value = v ? 1 : 0; });
    bindCheck("cFogDark", "fogDark", (v) => { pu.uFogDark.value = v ? 1 : 0; });
    bindCheck("cRelief", "relief", (v) => {
      for (const s of this.SURF) { s.m.normalMap = v ? s.n : null; s.m.needsUpdate = true; }
      for (const c of this.chunks) if (c.floorMat) { const u = c.floorMat.userData.surf; c.floorMat.normalMap = v ? u.n : null; c.floorMat.roughnessMap = v ? u.r : null; c.floorMat.needsUpdate = true; }
    });
  }
}

const hq = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
/* soft clamp of x into [lo, hi] (~k of give at each end). Whole over every x and every room: the old one met its two
   halves at the middle with a step between them, as much as two squares once the screen was nearly as wide (or tall)
   as the map, so at some zooms the board jumped as you crossed the map's middle (2026-12-15). Each half is now scaled
   to start from the middle and still end at its limit; with room to spare it's the same as before */
function softClamp(x, lo, hi, k) {
  const r = (hi - lo) / 2, m = (lo + hi) / 2; if (r <= 0) return m;
  const D = k * Math.log1p(Math.exp(r / k)), u = Math.abs(x - m);
  return m + Math.sign(x - m) * r * (D - k * Math.log1p(Math.exp((r - u) / k))) / D;
}
