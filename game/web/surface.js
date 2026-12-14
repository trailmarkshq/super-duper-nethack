// The way in (the user's design, 2026-12-14, v4). A new game opens above ground, at night: a path across the screen
// from the left, through grass and trees, to a ruined temple on the right, sprawling, overgrown, higher than anything
// below, with arches over its doorways and the way down (>) in its inner room. All of it on one screen, laid out by
// NetHack's own rules (a corridor through to a room, walls, doorways, trees), and shown first as NetHack shows a map:
// its letters. The hero walks it, a square at a time, and what they see becomes the world, and stays.
//
// It isn't a scene of its own. The surface is a level the game's renderer draws like any other (world3d surfPoll):
// this file is its map and its walk, fed in where NetHack's snapshot would be, so the floors, the lime-washed walls,
// the plants, the trees, the lamp, the letters and the stairs are the game's own, at the game's own scale. Nothing
// here touches the game: it's drawn during the story NetHack shows anyway ("It is written in the Book of ..."), the
// story waiting for its cue (winport), the game for the walk down.
//
// The map: LW x LH squares placed at (OX, OY) on the 80 x 21 grid. Legend of the plan below:
//   ' ' nothing (dark)   ,  grass   T  tree   #  the path (a corridor)   W  wall (its kind from its neighbours)
//   .  the ruin's floor  o  doorway (an arch over it)   >  the way down   r  grass where a wall has come down

export const LW = 34, LH = 15, OX = 23, OY = 3;
export const STORY_X = 14;         // past here (local x) the story comes up on the left
const STEP = .3;                    // seconds a square: an unhurried walk

/* the ruin: rooms as rectangles (local), their doorways, the pillars of the court, what's fallen */
/* a small walled precinct, half fallen, two columns still carrying their beam; at its back the vault over the way
   down: a broken arch (its key and a stone beside it gone), and behind it a short barrel vault whose front has come
   down, its stones heaped before it, roots and ivy hanging from the break (ruin.js vault). The > is in the dark under
   what still stands; the hero walks in under it and down */
const PREC = [24, 5, 31, 11], SHRINE = [27, 1, 29, 5];
const DOORS = [[24, 7], [28, 5]];
const PILLARS = [[25, 6], [25, 8], [30, 8], [27, 10]];
const WHOLE = [[25, 6], [25, 8]];   // these two stand whole, the beam still across them
const FALLEN = [[29, 10]];          // a column down: its drums lie across the floor
const GONE = [[31, 9], [31, 10], [27, 11], [28, 11], [24, 10], [25, 5]];   // wall that's come down: grass where it stood
const INNER_T = [[30, 10]];         // a tree grown up inside the walls
export const DOWN = [28, 3];
const WAIT = [28, 7];               // where the hero waits for the story to close: before the broken arch
const ROUTE_IN = [[23, 7], [28, 7], [28, 3]];   // from the path's end: in at the precinct's door, across it, in under the vault
/* the path: a corridor from the left edge to the court's gate, as NetHack digs one (mostly straight, a step aside now and then) */
const PATH = (() => {
  const p = [], seg = [[0, 9], [4, 9], [5, 8], [9, 8], [10, 7], [14, 7], [15, 8], [19, 8], [20, 7], [23, 7]];
  for (let s = 0; s + 1 < seg.length; s++) {
    let [x, y] = seg[s]; const [tx, ty] = seg[s + 1];
    if (!p.length) p.push([x, y]);
    while (x !== tx || y !== ty) { x += Math.sign(tx - x); y += Math.sign(ty - y); p.push([x, y]); }
  }
  return p;
})();

function hash(x, y, s) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }

/* the plan, as rows of the legend's letters */
export function plan() {
  const g = Array.from({ length: LH }, () => new Array(LW).fill(" "));
  const inR = (x, y) => x >= 0 && y >= 0 && x < LW && y < LH;
  const room = ([x0, y0, x1, y1]) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const edge = x === x0 || x === x1 || y === y0 || y === y1;
      if (edge) { if (g[y][x] !== ".") g[y][x] = "W"; } else g[y][x] = ".";
    }
  };
  room(PREC); room(SHRINE);
  for (const [x, y] of DOORS) g[y][x] = "o";
  for (const [x, y] of PILLARS) g[y][x] = "W";
  for (const [x, y] of FALLEN) g[y][x] = ".";
  for (const [x, y] of GONE) g[y][x] = "r";
  for (const [x, y] of INNER_T) g[y][x] = "T";
  g[DOWN[1]][DOWN[0]] = ">";
  for (const [x, y] of PATH) g[y][x] = "#";
  /* the green either side: grass along the path, then trees close in, thick, so the path is a way through them;
     round the ruin, grass where the walls have come down and trees at its back */
  const ruin = (x, y) => "W.or>".includes(g[y]?.[x] ?? " ");
  for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) {
    if (g[y][x] !== " ") continue;
    let dp = 99; for (const [px, py] of PATH) dp = Math.min(dp, Math.hypot(px - x, py - y));
    let dr = 99; for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) if (inR(xx, yy) && ruin(xx, yy)) dr = Math.min(dr, Math.hypot(xx - x, yy - y));
    const n = hash(x, y, 5), edge = 3.4 + 1.6 * hash(x >> 1, y, 9);   // how far out the green goes: ragged
    if (dp <= 1.01) g[y][x] = n < .12 && dp > .9 ? "T" : ",";                 // grass beside the path (a sapling here and there)
    else if (dp <= 2.3) g[y][x] = n < .78 ? "T" : ",";                       // the trees close in
    else if (dp <= edge) g[y][x] = n < .45 ? "T" : ",";                      // and thin out into the dark
    else if (dr <= 1.5 && x > 22) g[y][x] = y < 4 || n < .3 ? "T" : ",";     // round the ruin: trees at its back, grass at its feet
    else if (dr <= 2.6 && x > 22 && y < 6 && n < .6) g[y][x] = "T";
  }
  return g.map((r) => r.join(""));
}

/* NetHack's wall kinds from which neighbours are walls (rm.h: VWALL 1 .. TRWALL 11), with their letter and cmap symbol */
function wallTyp(g, x, y) {
  const w = (xx, yy) => { const c = g[yy]?.[xx]; return c === "W" || c === "o"; };   // (a doorway is in the wall's line)
  const n = w(x, y - 1), s = w(x, y + 1), e = w(x + 1, y), wv = w(x - 1, y);
  const c = (n ? 1 : 0) + (s ? 2 : 0) + (e ? 4 : 0) + (wv ? 8 : 0);
  switch (c) {
    case 3: case 1: case 2: return [1, "|", 1];
    case 12: case 4: case 8: return [2, "-", 2];
    case 6: return [3, "-", 3]; case 10: return [4, "-", 4]; case 5: return [5, "-", 5]; case 9: return [6, "-", 6];
    case 15: return [7, "-", 7]; case 13: return [8, "-", 8]; case 14: return [9, "-", 9]; case 7: return [10, "|", 10]; case 11: return [11, "|", 11];
    default: return [1, "|", 1];   // a pillar standing alone
  }
}

/* The map in the world's terms: per square of the 80 x 21 grid, NetHack's terrain type, what NetHack would draw there
   (its glyph cell), the stairs' way, and what the surface knows that NetHack doesn't: ground (grass to grow on), the
   rooms (lit when the hero comes in), pillars, arches */
export function surfaceMap(W, H) {
  const g = plan(), N = W * H;
  const typ = new Uint8Array(N), way = new Uint8Array(N), ground = new Uint8Array(N), roomOf = new Int8Array(N).fill(-1), pillar = new Uint8Array(N), arch = new Uint8Array(N), fallen = new Uint8Array(N);
  const cells = Array.from({ length: H }, () => new Array(W).fill(null));
  const put = (X, Y, t, ch, col, sym) => { typ[Y * W + X] = t; cells[Y][X] = { ch, color: col, flags: 0, sym, glyph: 0 }; };
  const inRect = (x, y, [x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) {
    const X = x + OX, Y = y + OY, i = Y * W + X, c = g[y][x];
    switch (c) {
      case ",": put(X, Y, 25, ".", 2, 19); ground[i] = 2; break;
      case "r": put(X, Y, 25, ".", 2, 19); ground[i] = 1; break;
      case "T": put(X, Y, 13, "#", 2, 18); break;
      case "#": put(X, Y, 24, "#", 7, 22); break;
      case ".": put(X, Y, 25, ".", 7, 19); break;
      case "o": put(X, Y, 23, ".", 7, 12); arch[i] = 1; break;
      case ">": put(X, Y, 26, ">", 7, 26); way[i] = 2; break;
      case "W": { const [t, ch, sym] = wallTyp(g, x, y); put(X, Y, t, ch, 7, sym); break; }
    }
    if (c === "W" && PILLARS.some(([px, py]) => px === x && py === y)) pillar[i] = WHOLE.some(([px, py]) => px === x && py === y) ? 2 : 1;
    if (FALLEN.some(([px, py]) => px === x && py === y)) fallen[i] = 1;
    // which room: the court 0, the inner room 1, the stoa 2 (the arcade goes with the court, the wall between court and inner room with the court)
    if ("W.o>rT".includes(c)) roomOf[i] = inRect(x, y, SHRINE) && y < SHRINE[3] ? 3 : inRect(x, y, PREC) ? 1 : -1;
  }
  const path = PATH.map(([x, y]) => [x + OX, y + OY]);
  // on from the path's end, in at the precinct's door and across it to the broken arch; and in under the vault to the way down
  for (let s = 0; s + 1 < ROUTE_IN.length; s++) {
    let [x, y] = ROUTE_IN[s]; const [tx, ty] = ROUTE_IN[s + 1];
    while (x !== tx || y !== ty) { x += Math.sign(tx - x); y += Math.sign(ty - y); path.push([x + OX, y + OY]); }
  }
  const dx = DOWN[0] + OX, dy = DOWN[1] + OY, waitK = path.findIndex(([x, y]) => x === WAIT[0] + OX && y === WAIT[1] + OY);
  const shrine = [SHRINE[0] + OX, SHRINE[1] + OY, SHRINE[2] + OX, SHRINE[3] + OY], porch = [];
  /* the vault's broken front edge (ruin.js vault): where the last stones of each ring end, on their tops, for what
     hangs from them (flora.js) */
  const vaultEdge = [], vcx = (SHRINE[0] + SHRINE[2] + 1) / 2 + OX, vz0 = SHRINE[1] + 1 + OY;
  for (let k = 0; k < 8; k++) for (let v = 0; v < 9; v++) {
    const gone = k < 6 ? false : k === 6 ? v >= 3 && v <= 5 : v >= 2 && v <= 6, nextGone = k + 1 >= 8 || (k + 1 === 6 ? v >= 3 && v <= 5 : k + 1 > 6 && v >= 2 && v <= 6);
    if (gone || !nextGone) continue;
    const a = Math.PI * (v + .5) / 9;
    vaultEdge.push([vcx + Math.cos(a) * .7, 1.0 + Math.sin(a) * .7, vz0 + (k + 1) / 3]);
  }
  return { typ, way, ground, roomOf, pillar, arch, fallen, cells, path, waitK, shrine, porch, vaultEdge, down: [dx, dy], box: [OX, OY, OX + LW, OY + LH], storyX: OX + STORY_X, step: STEP, LOCAL: [OX, OY] };
}

/* the walk's state for the story (winport) and the keys (main.js): when the story should come up, the way down once
   it's closed (world3d surfPoll does the walking) */
export class Surface {
  constructor(world) { this.w = world; this.on = false; }
  begin(t) {
    this.on = true; this.phase = "walk"; this.t0 = t; this.done = null; this.skipT = null;
    return new Promise((res) => { this.cue = res; });
  }
  go(t) {
    if (!this.on) return Promise.resolve();
    this.phase = "go"; this.goT = t;
    return new Promise((res) => { this.done = res; });
  }
  hurryStory() { if (this.phase === "walk" && this.cue) { const c = this.cue; this.cue = null; c(); } }
  skip(t) { if (this.phase === "go" && this.skipT == null) this.skipT = t; }
  get walking() { return this.on && this.phase === "walk" && !!this.cue; }
  get busy() { return this.on && this.phase === "go"; }
  cueStory() { if (this.cue) { const c = this.cue; this.cue = null; c(); } }
  finish() { this.on = false; const d = this.done; this.done = null; d?.(); }
}
