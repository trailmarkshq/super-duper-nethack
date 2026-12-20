/* Lava: its surface's crust, its banks, and NetHack 5.0's walls of lava.

   The surface (world3d's lavaMat) is a dark crust in plates drifting on the melt, the melt showing in the cracks
   between them. The plates stand up from the cracks, so the lamp finds their edges: rock floating on liquid, not
   a picture of it. Along the bank, where it touches cold stone, the lava has chilled: the crust there is one
   sheet, black and glassy (it catches the light like obsidian), its cracks hairlines, and a little way out a seam
   of melt where the moving crust tears away from the frozen rim. Where the bank is (tLavaM) comes from what's
   known of the map, unknown squares counting as lava, so no rim shows before its bank is seen.

   A wall of lava (LAVAWALL, the hellfill mazes) blocks the way and the sight like stone, so it stands like a wall:
   a mass of molten rock, crusted over, slumping, its foot spread on the ground, cracks glowing, now and then a
   runnel of melt starting down a face and cooling as it goes. Drawn low on the camera's side as the walls are.
   It is lava to the bounce light (uBakeGlow), so the stone round it goes red. */
import * as THREE from "./three.js";
import { COLNO as W, ROWNO as H } from "./winport.js";

const SUB = 4;   // the bank mask's texels a square

// the crust: Voronoi plates (lavaK) and what the bank does to them (op_: 0 at the bank, 1 out in the open melt)
const LAVA_GLSL = `
  uniform float uLavaT, uBakeGlow; uniform sampler2D tLavaM; uniform vec2 uLavaG;
  vec2 lh2(vec2 p){ p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))); return fract(sin(p)*43758.5453); }
  float lvn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
    float a=fract(sin(dot(i,vec2(12.9898,78.233)))*43758.5453), b=fract(sin(dot(i+vec2(1.0,0.0),vec2(12.9898,78.233)))*43758.5453);
    float c=fract(sin(dot(i+vec2(0.0,1.0),vec2(12.9898,78.233)))*43758.5453), d=fract(sin(dot(i+vec2(1.0,1.0),vec2(12.9898,78.233)))*43758.5453);
    return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
  float lavaK(vec2 p,float t,float op,float aa,out float hg){   // aa: how much of a plate a pixel covers (fwidth of p*2.4): a crack finer than that fades, it doesn't flicker
    vec2 q=p*2.4+vec2(t*0.05,t*0.03);
    q+=0.35*vec2(sin(q.y*1.7+t*0.4),cos(q.x*1.3-t*0.3));
    vec2 i=floor(q),f=fract(q); float d1=8.0,d2=8.0; vec2 c1=i;
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(float(x),float(y)),o=lh2(i+g); o=0.5+0.4*sin(t*0.25+6.2831*o);
      vec2 r=g+o-f; float d=dot(r,r); if(d<d1){d2=d1;d1=d;c1=i+g;} else if(d<d2) d2=d; }
    float e=sqrt(d2)-sqrt(d1);
    vec2 np=p*7.0; float nz=fract(sin(dot(floor(np),vec2(12.9898,78.233)))*43758.5453);       // the crust's grain
    float wv=(0.06+0.1*(0.5+0.5*sin(q.x*2.3+q.y*1.9+t*0.2)))*mix(0.2,1.0,op);                  // cracks wide here, hairline there; by the bank, hairlines
    float core=(1.0-smoothstep(max(0.0,wv-aa),wv+aa,e))*min(1.0,wv/max(aa,1e-4)), halo=exp(-e*9.0)*0.35;
    nz=mix(nz,0.5,smoothstep(0.1,0.3,aa));
    float pulse=0.65+0.35*sin(t*1.6+dot(c1,vec2(3.1,1.7)));
    vec2 hc=lh2(c1+7.3); float warm=hc.x>0.82?(0.25+0.2*sin(t*0.9+hc.y*6.0))*op:0.0;              // a plate here and there still soft and glowing dully
    // a plate stands up from its cracks, its top not quite flat; each sits a little higher or lower than the next
    hg=smoothstep(0.0,0.2,e)*(0.75+0.25*hc.y)+0.25*min(e,0.5)+0.025*lvn(p*13.0);
    return 0.015+0.03*nz+(1.9*core+halo*mix(0.25,1.0,op))*pulse*mix(0.1,1.0,op)+warm;   // (thick crust: the heat doesn't show through it beside the cracks)
  }
  // the lamp on the plates' edges: the height, as a bump (three's perturbNormalArb)
  vec3 lavaBump(vec3 n,float h,float s){
    vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition); float hx=dFdx(h)*s, hy=dFdy(h)*s;
    vec3 r1=cross(sy,n), r2=cross(n,sx); float det=dot(sx,r1);
    return normalize(abs(det)*n-sign(det)*(hx*r1+hy*r2));
  }`;

// basalt, and the chilled rim's black glass
const CRUST = "vec3(0.014,0.011,0.01)", GLASS = "vec3(0.007,0.0065,0.0065)";

const POOL_FRAG = `#include <normal_fragment_maps>
  float lm_=texture2D(tLavaM,vWPos.xz/uLavaG).r, op_=smoothstep(0.5,0.985,lm_);
  float lh_, lk_=lavaK(vWPos.xz,uLavaT,op_,length(fwidth(vWPos.xz))*2.4,lh_);
  { // the seam where the drifting crust tears from the frozen rim: a thread of melt, broken, here and there
    float sn_=lvn(vWPos.xz*3.2+vec2(uLavaT*0.015,-uLavaT*0.01))*0.7+lvn(vWPos.xz*7.0)*0.3, se_=exp(-pow((op_-0.3)/0.07,2.0))*smoothstep(0.52,0.72,sn_);
    lk_+=se_*(1.1+0.5*sin(uLavaT*1.2+sn_*11.0)); lh_*=1.0-0.8*se_; }
  normal=lavaBump(normal,lh_*(1.0-smoothstep(0.6,1.0,lk_)),0.045);
  diffuseColor.rgb=mix(mix(${GLASS},${CRUST},smoothstep(0.1,0.5,op_)),diffuseColor.rgb,min(lk_,1.0));
  roughnessFactor=mix(0.48,0.9,smoothstep(0.08,0.5,op_));`;

const WALL_VERT = ["#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\nvLwN=normalize((modelMatrix*vec4(objectNormal,0.0)).xyz);"];
const WALL_FRAG = `#include <normal_fragment_maps>
  vec3 wn_=normalize(vLwN); float up_=wn_.y, lh_=0.0, lk_=0.0;
  vec2 tg_=normalize(vec2(-wn_.z,wn_.x)+vec2(1e-4,0.0)); float al_=dot(vWPos.xz,tg_);
  float toe_=1.0-smoothstep(-0.12,0.2,vWPos.y);   // its foot, spread on the ground: hotter, the crust thinner
  float tw_=smoothstep(0.5,0.72,up_);
  vec2 sp_=vec2(al_*0.8,vWPos.y*0.85+uLavaT*0.05);   // a face's plates, bigger (the camera looks down on it), slumping slowly down
  float aT_=length(fwidth(vWPos.xz))*2.4, aS_=length(fwidth(sp_))*2.4;
  if(tw_>0.0){ float h1_; lk_+=tw_*0.55*lavaK(vWPos.xz+vec2(31.0,17.0),uLavaT*0.5,0.14,aT_,h1_); lh_+=tw_*h1_; }   // its top crusted hardest
  if(tw_<1.0){ float h2_; float k2_=lavaK(sp_,uLavaT*0.5,mix(0.38,1.0,toe_),aS_,h2_);
    // a runnel of melt starting down the face, a bright head and the trail cooling behind it
    float cw_=al_*2.5, ci_=floor(cw_), rh_=fract(sin(ci_*91.7+7.0)*4375.85);
    if(rh_>0.8){ float x_=abs(fract(cw_)-0.5+0.05*sin(vWPos.y*6.0+rh_*20.0)), w_=1.0-smoothstep(0.05,0.11,x_);
      float s_=1.0-fract(vWPos.y*0.55+uLavaT*(0.04+0.07*rh_)+rh_*5.0); k2_+=w_*(0.12+1.5*pow(s_,6.0)); h2_*=1.0-0.6*w_; }
    lk_+=(1.0-tw_)*k2_; lh_+=(1.0-tw_)*h2_; }
  normal=lavaBump(normal,lh_*(1.0-smoothstep(0.6,1.0,lk_)),0.04);
  diffuseColor.rgb=mix(${CRUST},diffuseColor.rgb,min(lk_,1.0));
  roughnessFactor=0.86;`;

const EMIT = ["#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance*=lk_*(1.0+(uBakeGlow-1.0)*0.4);"];

/* the lava materials' shaders: world3d's lavaMat (the surface) and the walls' */
export function initLava(world, bakeGlowU) {
  const L = world.lavaS = { mask: new Uint8Array(W * SUB * H * SUB * 4), dirty: true, key: "" };
  L.tex = new THREE.DataTexture(L.mask, W * SUB, H * SUB, THREE.RGBAFormat);
  L.tex.magFilter = L.tex.minFilter = THREE.LinearFilter; L.tex.needsUpdate = true;
  const U = { tLavaM: { value: L.tex }, uLavaG: { value: new THREE.Vector2(W, H) } };
  world.lavaT = { value: 0 };
  const patch = (mat, wall, key) => {
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh) => {
      prev(sh); Object.assign(sh.uniforms, U); sh.uniforms.uLavaT = world.lavaT; sh.uniforms.uBakeGlow = bakeGlowU;
      if (wall) sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLwN;").replace(...WALL_VERT);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + LAVA_GLSL + (wall ? "\nvarying vec3 vLwN;" : ""))
        .replace("#include <normal_fragment_maps>", wall ? WALL_FRAG : POOL_FRAG).replace(...EMIT);
    };
    mat.customProgramCacheKey = () => key;
  };
  patch(world.lavaMat, false, "lava2_dis_rock");
  const C = (c) => new THREE.Color(c);
  world.lavaWallMat = world.dissolve(new THREE.MeshStandardMaterial({ color: C("#2a0a04"), roughness: .86, emissive: C("#e0542e"), emissiveIntensity: 1.1 }), "rock");
  patch(world.lavaWallMat, true, "lavawall_dis_rock");
}

export const isLavaWall = (world, x, y) => x >= 0 && y >= 0 && x < W && y < H && world.typ[y * W + x] === 21;   // (TYP LAVAWALL)

/* the bank mask: 1 on lava, 0 on what's known not to be, blurred over about half a square; redone when the map
   changes (lavaDirty) and the lava's in sight */
export function updateLavaMask(world, K) {
  const L = world.lavaS; if (!L || !L.dirty) return; L.dirty = false;
  const cls = world.cls, SW = W * SUB, SH = H * SUB, a = new Float32Array(SW * SH), b = new Float32Array(SW * SH);
  let key = "";
  for (let i = 0; i < W * H; i++) { const k = cls[i]; key += k === K.LAVA ? "L" : k === 255 ? "?" : "."; }
  if (key === L.key) return; L.key = key;
  for (let sy = 0; sy < SH; sy++) for (let sx = 0; sx < SW; sx++) { const k = cls[((sy / SUB) | 0) * W + ((sx / SUB) | 0)]; a[sy * SW + sx] = k === K.LAVA || k === 255 ? 1 : 0; }
  const R = 1, blur = (src, dst, dx, dy) => {
    for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
      let s = 0; for (let k = -R; k <= R; k++) { const xx = Math.min(SW - 1, Math.max(0, x + k * dx)), yy = Math.min(SH - 1, Math.max(0, y + k * dy)); s += src[yy * SW + xx]; }
      dst[y * SW + x] = s / (2 * R + 1);
    }
  };
  blur(a, b, 1, 0); blur(b, a, 0, 1); blur(a, b, 1, 0); blur(b, a, 0, 1);
  const m = L.mask; for (let i = 0; i < SW * SH; i++) { const v = Math.round(a[i] * 255); m[i * 4] = m[i * 4 + 1] = m[i * 4 + 2] = v; m[i * 4 + 3] = 255; }
  L.tex.needsUpdate = true;
}

// a smooth noise in three dimensions, for the walls' shape
const hq = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const vn3 = (x, y, z) => {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z); let fx = x - ix, fy = y - iy, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hq(ix, iy, iz), hq(ix + 1, iy, iz), fx), l(hq(ix, iy + 1, iz), hq(ix + 1, iy + 1, iz), fx), fy),
    l(l(hq(ix, iy, iz + 1), hq(ix + 1, iy, iz + 1), fx), l(hq(ix, iy + 1, iz + 1), hq(ix + 1, iy + 1, iz + 1), fx), fy), fz);
};

/* the walls of lava in a chunk: one mass across neighbouring squares. Every point is worked out from where it is,
   not from which square asks, so neighbours' faces and tops meet */
export function buildLavaWallChunk(world, c, group, K) {
  const LW = (x, y) => isLavaWall(world, x, y);
  let any = false;
  for (let y = c.y0; y < c.y1 && !any; y++) for (let x = c.x0; x < c.x1; x++) if (LW(x, y)) { any = true; break; }
  if (!any) return;
  const kAt = (x, y) => world.kAt(x, y), open = (x, y) => { const k = kAt(x, y); return k >= 2 && k !== 255 && !LW(x, y); };
  const lowC = (x, y) => open(x, y - 1) || open(x - 1, y - 1) || open(x + 1, y - 1);   // the camera's side of open ground: low, to see over
  const isInt = (v) => Math.abs(v - Math.round(v)) < 1e-6;
  const span = (v) => isInt(v) ? [Math.round(v) - 1, Math.round(v)] : [Math.floor(v)];
  const NS = 5;
  // which way the point faces out of the mass (none inside it), and how near open ground it is
  const outOf = (wx, wz) => {
    const xi = isInt(wx), zi = isInt(wz); let sx = 0, sz = 0, bd = false;
    for (const cx of span(wx)) for (const cz of span(wz)) if (!LW(cx, cz)) { bd = true; if (xi) sx += cx + .5 - wx; if (zi) sz += cz + .5 - wz; }
    const l = Math.hypot(sx, sz); return bd && l > 1e-6 ? [sx / l, sz / l] : null;
  };
  const edgeD = (wx, wz) => {
    let d = 9; const fx = Math.floor(wx), fz = Math.floor(wz);
    for (let cz = fz - 1; cz <= fz + 1; cz++) for (let cx = fx - 1; cx <= fx + 1; cx++) {
      if (LW(cx, cz)) continue;
      d = Math.min(d, Math.hypot(Math.max(cx - wx, 0, wx - cx - 1), Math.max(cz - wz, 0, wz - cz - 1)));
    }
    return d;
  };
  const topY = (wx, wz) => {
    let low = false; for (const cx of span(wx)) for (const cz of span(wz)) if (LW(cx, cz) && lowC(cx, cz)) low = true;
    const n = vn3(wx * 1.3 + 7, 3, wz * 1.3);
    const d = edgeD(wx, wz), lip = 1 - Math.min(1, d / .4);
    return (low ? .46 + (n - .5) * .1 : .98 + (n - .5) * .22) - (low ? .12 : .18) * lip * lip;
  };
  // a point of the mass: at its edges it spreads at the foot, bulges and sags, and rounds over at the top
  const shape = (wx, wz, yy, top) => {
    let x = wx, z = wz;
    const o = outOf(wx, wz);
    if (o) {
      const v = (yy + .12) / (top + .12), n = vn3(wx * 2.6, yy * 2.6 + 5, wz * 2.6);
      const d = .13 * (1 - v) ** 2.2 - .13 * v ** 3 + (n - .5) * .16;
      x += o[0] * d; z += o[1] * d;
    }
    x += (vn3(wx * 1.8, yy * 1.8, wz * 1.8 + 9) - .5) * .05; z += (vn3(wx * 1.8 + 13, yy * 1.8, wz * 1.8) - .5) * .05;
    return [x, yy, z];
  };
  const pos = [], nrm = [], ix = [];
  const push = (p, a0, a1, b0, b1, ox, oy, oz) => {
    const ax = a1[0] - a0[0], ay = a1[1] - a0[1], az = a1[2] - a0[2], bx = b1[0] - b0[0], by = b1[1] - b0[1], bz = b1[2] - b0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    if (nx * ox + ny * oy + nz * oz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1; pos.push(p[0], p[1], p[2]); nrm.push(nx / l, ny / l, nz / l);
  };
  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) {
    if (!LW(x, y)) continue;
    // the top
    const tp = (i, j) => { const wx = x + i / NS, wz = y + j / NS, t = topY(wx, wz); return shape(wx, wz, t, t); };
    let b0 = pos.length / 3;
    for (let j = 0; j <= NS; j++) for (let i = 0; i <= NS; i++) push(tp(i, j), tp(i - 1, j), tp(i + 1, j), tp(i, j - 1), tp(i, j + 1), 0, 1, 0);
    for (let j = 0; j < NS; j++) for (let i = 0; i < NS; i++) { const q = b0 + j * (NS + 1) + i; ix.push(q, q + NS + 1, q + 1, q + 1, q + NS + 1, q + NS + 2); }
    // a face to each side that isn't lava wall, from below the floor (into the hole) to the top
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      if (LW(x + dx, y + dy)) continue;
      const MR = lowC(x, y) ? 4 : 8;
      const at = (t) => dx === -1 ? [x, y + t] : dx === 1 ? [x + 1, y + 1 - t] : dy === -1 ? [x + 1 - t, y] : [x + t, y + 1];
      const fp = (i, j) => { const [wx, wz] = at(i / NS), t = topY(wx, wz), jj = Math.min(MR, Math.max(0, j)); return shape(wx, wz, -.12 + (t + .12) * jj / MR, t); };
      b0 = pos.length / 3;
      for (let i = 0; i <= NS; i++) for (let j = 0; j <= MR; j++) push(fp(i, j), fp(i - 1, j), fp(i + 1, j), fp(i, j - 1), fp(i, j + 1), dx, 0, dy);
      for (let i = 0; i < NS; i++) for (let j = 0; j < MR; j++) { const q = b0 + i * (MR + 1) + j, r = q + MR + 1; ix.push(q, r, q + 1, q + 1, r, r + 1); }
    }
  }
  // each triangle wound to face the way its normals do (front faces only are drawn)
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, cc = ix[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[cc] - pos[a], vy = pos[cc + 1] - pos[a + 1], vz = pos[cc + 2] - pos[a + 2];
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    if (gx * (nrm[a] + nrm[b] + nrm[cc]) + gy * (nrm[a + 1] + nrm[b + 1] + nrm[cc + 1]) + gz * (nrm[a + 2] + nrm[b + 2] + nrm[cc + 2]) < 0) { const s = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = s; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(ix);
  const m = new THREE.Mesh(g, world.lavaWallMat); m.castShadow = true; m.receiveShadow = false; group.add(m);   // (its own lumps shadowing it came out as speckle; it glows anyway)
}

/* the top of a wall of lava at a square's middle, for its smoke */
export const lavaWallTop = (world, x, y) => {
  const open = (xx, yy) => { const k = world.kAt(xx, yy); return k >= 2 && k !== 255 && !isLavaWall(world, xx, yy); };
  return open(x, y - 1) || open(x - 1, y - 1) || open(x + 1, y - 1) ? .42 : .9;
};
