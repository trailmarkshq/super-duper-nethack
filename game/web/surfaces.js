// Small repeating reliefs for the dead and the constructs. One pair of maps per
// material, shared across species. Mipmaps average out the fibres at game zoom.
import * as THREE from "./three.js";
import { seeded } from "./forms.js";

const tiles = new Map(), size = 128;
function maps(kind) {
  if (tiles.has(kind)) return tiles.get(kind);
  const rnd = seeded(kind), n = size * size;
  const height = new Float32Array(n);
  // Periodic value noise. Long, narrow cells give the fibres their direction.
  function layer(w, h, amount, bend = 0) {
    const grid = Float32Array.from({ length: w * h }, () => rnd() - .5);
    const at = (x, y) => grid[y % h * w + x % w];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = w * (1 + x / size + bend * Math.sin(2 * Math.PI * y / size)), v = h * y / size;
      const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
      height[y * size + x] += amount * ((1 - b) * ((1 - a) * at(i, j) + a * at(i + 1, j)) +
        b * ((1 - a) * at(i, j + 1) + a * at(i + 1, j + 1)));
    }
  }
  layer(5, 5, .57);
  switch (kind) {
    case "timber": layer(22, 3, .95, .027); layer(57, 4, .6, .027); break;
    case "endgrain":
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const radius = Math.hypot(x - 69, (y - 61) * .94);
        height[i] += .41 * Math.sin(radius * .88 + height[i] * 3);
      }
      break;
    case "linen": layer(42, 7, .53); layer(6, 42, .67); break;
    case "hide": layer(12, 15, .45); layer(44, 53, .48); break;
    case "rock": layer(13, 11, .94); layer(34, 32, .73); break;
    case "metal": layer(17, 17, .42); layer(46, 46, .62); break;
  }
  layer(96, 96, .27);
  const pigment = new Uint8ClampedArray(n * 4), normal = new Uint8ClampedArray(n * 4);
  const sample = (x, y) => height[((y + size) % size) * size + (x + size) % size];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, h = sample(x, y);
    const dx = sample(x - 1, y) - sample(x + 1, y), dy = sample(x, y - 1) - sample(x, y + 1);
    const k = 127 / Math.hypot(dx, dy, 1);
    normal.set([128 + dx * k, 128 + dy * k, 128 + k, 255], i);
    const v = 206 + h * 148;
    pigment.set([v, v, v, 255], i);
  }
  function tile(data) {
    const t = new THREE.DataTexture(new Uint8Array(data.buffer), size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }
  const pair = { map: tile(pigment), normalMap: tile(normal) };
  tiles.set(kind, pair);
  return pair;
}

export function surface(k, o, kind, color, roughness = .95, metalness = 0, relief = .48) {
  const m = k.mat(color, { roughness, metalness });
  return o.smooth ? m : weather(m, kind, relief);
}

export function weather(m, kind, relief = .44) {
  Object.assign(m, maps(kind));
  m.userData.grain = kind;
  m.normalScale.setScalar(relief);
  if (kind === "endgrain") m.userData.endgrain = true;
  m.color.multiplyScalar(1.25);   // keep the mean value when the tile shrinks to a pixel
  return m;
}

// Project in the piece's own space before the moving pieces are merged.
// Keep grain along the limb, and the same texel density on large and small cuts.
export function grainUVs(root, horizontal = false) {
  root.traverse(m => {
    if (!m.isMesh || !m.material.normalMap) return;
    const g = m.geometry, p = g.attributes.position, uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) * m.scale.x, y = p.getY(i) * m.scale.y, z = p.getZ(i) * m.scale.z;
      if (m.material.userData.endgrain) uv.setXY(i, .5 + x * 3.6, .5 + z * 3.6);
      else if (horizontal && m.material.userData.grain === "timber") uv.setXY(i, (y + .83 * z) * 3.5, (x - .31 * z) * 3.5);
      else if (horizontal) uv.setXY(i, (x + .57 * y) * 4.4, (z - .81 * y) * 4.4);
      else uv.setXY(i, (x + .73 * z) * 3.6, (y - .34 * z) * 3.6);
    }
    g.setAttribute("uv", uv);
  });
}
