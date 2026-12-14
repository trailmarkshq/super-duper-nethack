/* An engraving on the floor (NetHack's S_engroom / S_engrcorr): scratches like writing, never words. What it says
   is read the NetHack way (stepping on it, or :); what it's made with (dust, carved, burnt, blood...) is known once
   the game has said so, and changes how the scratches look. Seeded by the square, so the same engraving always
   looks the same. Drawn into a small texture of its own, cut out hard (alphaTest), so the strokes stay crisp in
   the game's big pixels: the floor's stain map (24 pixels a square, smoothed) blurred them into smudges. */
import * as THREE from "./three.js";

const PX = 64;   // texture pixels a square

/* colour of the groove, of its lit edge (null: none), stroke width in pixels. Against the floor's own colour (the
   paving is about #636363 before the light; the lamps make it look pale): a groove has to be far darker, an edge
   only a little lighter, or the edge is all that shows */
const STYLE = {
  dust: ["#24211d", "#7c776d", 1.8],       // a finger's trail: the darker stone under the dust
  frost: ["#b4cbe2", null, 1.8],            // rime on the ice
  engrave: ["#161411", "#8a8376", 1.4],     // cut in: a dark groove with a lip the light catches
  burn: ["#060403", null, 2.4],
  blood: ["#330806", null, 2.3],            // dried dark
  mark: ["#1d1f25", null, 2.1],             // graffiti: a marker's line
};

export function engravingTexture(x, y, kind) {
  const [groove, lip, lw] = STYLE[kind] || STYLE.dust;
  const cv = document.createElement("canvas"); cv.width = cv.height = PX;
  const g = cv.getContext("2d");
  let h = (x * 73856093) ^ (y * 19349663) ^ 0x5bd1e995;
  const R = () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  const strokes = [];
  const rows = R() < .45 ? 2 : 1, cw = 7, gap = 3, ht = 10, slant = (R() - .5) * .5;
  for (let r = 0; r < rows; r++) {
    const n = (rows === 2 ? 3 : 4) + ((R() * 2) | 0), wd = n * cw + (n - 1) * gap;
    const x0 = PX / 2 - wd / 2 + (R() - .5) * 5, yr = PX / 2 + (rows === 2 ? (r ? 8 : -8) : 0) + (R() - .5) * 3;
    for (let k = 0; k < n; k++) {
      const lx = x0 + k * (cw + gap), ly = yr + (R() - .5) * 2;
      const P = (u, v) => [lx + u * cw + (R() - .5) * 1.2 + slant * (v - .5) * ht, ly + (v - .5) * ht + (R() - .5) * 1.2];
      const m = 1 + ((R() * 2.3) | 0);
      for (let q = 0; q < m; q++) {
        const t = R();
        strokes.push(t < .35 ? [P(R() * .7, 0), P(.3 + R() * .7, 1)]   // a down-stroke
          : t < .6 ? [P(0, .2 + R() * .6), P(1, .2 + R() * .6)]          // across
          : t < .85 ? [P(0, R() < .5 ? 0 : 1), P(1, .5 + (R() - .5) * .4)]   // a slant
          : [P(.5, 0), P(.5, .35)]);                                     // a tick
      }
    }
  }
  if (kind === "blood") for (const [, b] of strokes) if (R() < .18) strokes.push([b, [b[0] + (R() - .5), b[1] + 2 + R() * 4]]);   // a run
  g.lineCap = "round"; g.lineJoin = "round";
  const pass = (col, dx, dy, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); for (const [a, b] of strokes) { g.moveTo(a[0] + dx, a[1] + dy); g.lineTo(b[0] + dx, b[1] + dy); } g.stroke(); };
  if (lip) pass(lip, .9, 1.1, lw * .8);   // the edge the light catches, just below the groove
  pass(groove, 0, 0, lw);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  return tex;
}
