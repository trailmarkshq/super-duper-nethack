// The neck stays pinned. Each successive band of cloth follows the one above
// it, so a turn travels down the folds and the train settles after the boots.
import * as THREE from "./three.js";

const across = 24, down = 8, stride = across + 1;
const still = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function mantle(k, name, material, metal) {
  const cape = k.parts.cape = k.grp(k.inner, 0, .63, -.012);
  const geo = new THREE.BufferGeometry(), index = [];
  const pos = new THREE.BufferAttribute(new Float32Array(stride * (down + 1) * 3), 3);
  geo.setAttribute("position", pos.setUsage(THREE.DynamicDrawUsage));
  for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
    const a = j * stride + i, b = a + stride;
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  geo.setIndex(index);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -.3, -.18), .64);
  const opera = /opera/.test(name);
  const cloth = k.parts.cloth = {
    mesh: k.part(geo, material, 0, 0, 0, cape),
    length: opera ? .6 : .56, ragged: /tattered/.test(name),
    trail: new Float32Array(down + 1), turn: new Float32Array(down + 1),
  };
  shape(cloth);
  if (opera) k.part(new THREE.CylinderGeometry(.15, .09, .1, 12, 1, true, 2, 2.3), material, 0, .02, -.01, cape);
  if (/ornamental|cope/.test(name)) {
    const gold = metal("#9a8240");
    for (const s of [-1, 1]) k.part(k.Sp(.025, 7, 4), gold, s * .085, -.035, .04, cape).scale.z = .5;
  }
}

function shape(c) {
  const geo = c.mesh.geometry, pos = geo.attributes.position;
  for (let j = 0; j <= down; j++) {
    const v = j / down, train = c.trail[j] * v * v, twist = c.turn[j] * v;
    for (let i = 0; i <= across; i++) {
      const x = 2 * i / across - 1;
      const fold = Math.cos(x * 6 * Math.PI + v * .6) + .34 * Math.sin(x * 11);
      const r = .091 + .18 * v + (.006 + .014 * v) * fold + .035 * Math.sin(v * Math.PI);
      const a = x * (2.08 - .74 * v) + twist;
      const tear = c.ragged && j === down ? .012 * ((i * 7) % 5) : 0;
      const lift = v * v * (.052 * x * x - .009 * fold) + train * train + tear;
      pos.setXYZ(j * stride + i, r * Math.sin(a), -c.length * v + lift, -r * Math.cos(a) - train);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

export function followCloak(c, yaw, walk, phase, dt) {
  if (still || !dt) return;
  const delta = yaw - (c.yaw ?? yaw);
  c.yaw = yaw;
  if (!walk && !delta && !c.moving) return;
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
  const n = Math.ceil(dt * 120), blend = 1 - Math.exp(-40 * dt / n);
  c.trail[0] = walk * .19;
  c.turn[0] = .095 * walk * Math.sin(phase);
  let moving = false;
  for (let step = 0; step < n; step++) {
    for (let j = down; j > 0; j--) {
      c.trail[j] += (c.trail[j - 1] - c.trail[j]) * blend;
      const drift = c.turn[j] + (c.turn[j - 1] - c.turn[j]) * blend + turn / n;
      c.turn[j] = Math.max(-.68, Math.min(.68, drift));
      moving ||= Math.abs(c.turn[j]) + c.trail[j] > .0005;
    }
  }
  c.moving = moving;
  shape(c);
}
