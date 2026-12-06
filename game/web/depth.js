// How far down the look is. The dungeon falls apart as you go down: plants die, grime and fog take over, the
// basement's lights go dead. The first two levels come before all that: a cellar somebody still keeps (care),
// with clear air, whitewashed walls, lights that work and daylight down a window well. Everything that decays
// starts SHIFT levels later, so the old first level is now the third.
//
// aged: the depth the decline curves (plants, grime, fog, tunnels) read. care: 1 on the first level, less on the
// second, gone by the third. Only in the main dungeon; the branches keep their own air but shift with it.

export const SHIFT = 2;
const CARE = [1, .6];   // (the second: kept, but not well: some of the wear, rust, writing and services of the third)

export function depthLook(dname, depth, testDepth) {
  if (testDepth > 0) { dname = "The Dungeons of Doom"; depth = testDepth; }
  const d = Math.max(1, Math.round(depth || 1)), main = /Dungeons of Doom/i.test(dname || "") && depth > 0;
  return { depth: d, aged: Math.max(1, d - SHIFT), care: main ? CARE[d - 1] ?? 0 : 0, main };
}

/* the full walls' height (the camera's side is always cut down): on the first level a fifth taller, more plaster
   above the windows (basement.js keeps them where they were). It's a better house up there, and the levels below
   feel lower and closer for it */
export function wallFullFor(look) { return look.main && look.depth === 1 ? 1.38 : 1.15; }

/* the lime on the walls and the rock. Kept (Dlvl 1, 2): the walls plastered and whitewashed all over, tops too, with
   a painted band at the foot (render, plinth), and the tunnels' rock limewashed (rock), Santorini-style, worn on the
   second. The third: somebody started on it and gave up (started): whole stretches painted over the brick and the
   rock, as high as the brush reached, then nothing. Below, bare. col is sRGB */
const WASH_COL = ["#7f7c75", "#7a766e", "#7d7972"];
export function washFor(look) {
  const d = look.depth, none = { amt: 0, col: WASH_COL[0], top: 0, render: 0, plinth: 0, full: false, rock: 0, started: 0, spall: 2 };
  if (!look.main || d > 3) return none;
  if (d === 3) return { amt: 1, col: WASH_COL[2], top: 0, render: 0, plinth: 0, full: true, rock: 1, started: 1, spall: 2 };
  // spall: where the render has come away, showing the brick (the shader's threshold: higher, rarer; 2 none)
  return { amt: 1, col: WASH_COL[d - 1], top: 1, render: 1, plinth: look.care, full: true, rock: d === 1 ? .97 : .72, started: 0, spall: d === 1 ? .78 : .68 };
}
