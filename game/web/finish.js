/* Finishes three r187's physical material can do that r128's couldn't, for the things they suit:
     gems      light goes in and comes out split: transmission, refraction (ior) and dispersion, tinted inside
     potions   the glass has an oily film that turns colour as it turns: iridescence
     eyes      eyes catch your lamp and throw it back at you: retroreflection
     cloth     a cloak or robe has velvet's soft bright rim where it turns away: sheen
     steel     a blade's brushed grain stretches its highlight along it: anisotropy (needs uvs, so the
               showcase only: the game's blades are built without them)
     glass     a potion's bottle: a clear thin shell, and the liquid in it, which bends and tints what's
               behind it (transmission) and glows a little in its own colour
     water     pools, moats and fountains: clear and deep, bending and tinting what's under it with depth, the
               surface moving (ripples made in the shader), so what's beneath wavers and the lamp glitters on it.
               While the bounce light bakes it glows strongly, so the probes see it as a light and its colour
               spills on the stone round it (bakeGlowU, bounce.js)
   Each takes the game's colour helper C (sRGB hex -> linear). They're plain materials: the game passes them
   through its dissolve() like any other. materials.html shows each beside what it replaced. */
import * as THREE from "./three.js";
import { bakeGlowU } from "./bounce.js";

const col = (C, c) => (c && c.isColor ? c.clone() : C(c));

/* a cut stone: clear, tinted from inside by its colour (thicker = deeper), splitting the light a little */
export function gemMaterial(C, hex, o = {}) {
  const tint = col(C, hex), pale = tint.clone().lerp(new THREE.Color(1, 1, 1), .3);
  return new THREE.MeshPhysicalMaterial(Object.assign({
    color: pale, metalness: 0, roughness: .03, flatShading: true,
    transmission: 1, thickness: (o.size ?? .08) * 1.5, ior: 2.4, dispersion: 9,
    attenuationColor: tint, attenuationDistance: (o.size ?? .08) * 4,
    specularIntensity: 1, emissive: tint, emissiveIntensity: o.glow ?? .32,
  }, o.mat || {}));
}

/* a potion's glass: the liquid's colour, a clear coat, and over it a thin film of oil */
export function potionMaterial(C, hex, o = {}) {
  const c = col(C, hex);
  return new THREE.MeshPhysicalMaterial(Object.assign({
    color: c.clone().multiplyScalar(.4), roughness: .12, metalness: 0, clearcoat: 1, clearcoatRoughness: .2,
    iridescence: .85, iridescenceIOR: 1.45, iridescenceThicknessMinimum: 260, iridescenceThicknessMaximum: 640,
    emissive: c, emissiveIntensity: o.glow ?? .14,
  }, o.mat || {}));
}

/* eyes: they still glow in the monster's colour (emissive is the same Color as color, so the game's dimming,
   blinking and hallucination colours, which set color, still work), and a light near your eye comes back off
   them, bright, the way a cat's eyes throw back a torch */
export function eyeMaterial(C, color, o = {}) {
  const c = col(C, color), shine = c.clone(); shine.multiplyScalar(1 / Math.max(1e-3, shine.r, shine.g, shine.b)).lerp(new THREE.Color(1, 1, 1), .25);
  const m = new THREE.MeshPhysicalMaterial(Object.assign({
    color: c, roughness: .42, metalness: 0, ior: 2.2, specularIntensity: 1, specularColor: shine,
    retroreflectivity: 1, transparent: o.transparent ?? false, opacity: o.opacity ?? 1, depthWrite: o.depthWrite ?? true,
  }, o.mat || {}));
  m.emissive = m.color;   // one colour: what glows is what's set
  return m;
}

/* cloth with a nap: wool, velvet. The sheen colour is the cloth's own, lifted */
export function clothMaterial(C, color, o = {}) {
  const c = col(C, color);
  return new THREE.MeshPhysicalMaterial(Object.assign({
    color: c, roughness: .92, metalness: 0, flatShading: true,
    sheen: o.sheen ?? 1, sheenRoughness: .42, sheenColor: c.clone().lerp(new THREE.Color(1, 1, 1), .35).multiplyScalar(1.4),
  }, o.mat || {}));
}

/* brushed steel: the grain runs along the uv's u */
export function brushedMaterial(C, color = "#c9cfd2", o = {}) {
  return new THREE.MeshPhysicalMaterial(Object.assign({
    color: col(C, color), metalness: .85, roughness: .3, anisotropy: .85, anisotropyRotation: 0,
  }, o.mat || {}));
}

/* a potion's bottle: thin clear glass with the oily film. Not transmissive itself (a transmissive shell would hide
   the liquid: three bends only what's opaque behind it), but see-through, so the liquid shows inside */
export function glassMaterial(o = {}) {
  return new THREE.MeshPhysicalMaterial(Object.assign({
    color: 0xffffff, transparent: true, opacity: .2, depthWrite: false, roughness: .05, metalness: 0, ior: 1.5,
    specularIntensity: 1, clearcoat: 1, clearcoatRoughness: .06,
    iridescence: .7, iridescenceIOR: 1.45, iridescenceThicknessMinimum: 260, iridescenceThicknessMaximum: 640,
  }, o.mat || {}));
}
/* the liquid in it: what's behind is bent and coloured through it (a dark potion lets almost nothing through),
   and it glows a little in its colour (the game sets emissiveIntensity) */
export function liquidMaterial(C, hex, o = {}) {
  const c = col(C, hex);
  return new THREE.MeshPhysicalMaterial(Object.assign({
    color: 0xffffff, roughness: .06, metalness: 0, transmission: 1, ior: 1.34, thickness: .16,
    attenuationColor: c.clone().multiplyScalar(1 / Math.max(.05, c.r, c.g, c.b)).multiplyScalar(Math.max(.15, Math.max(c.r, c.g, c.b) ** .35)), attenuationDistance: .05,
    specularIntensity: 1, emissive: c, emissiveIntensity: o.glow ?? .14,
  }, o.mat || {}));
}

/* a tileable water caustic (after joltz0r): bright lines that wander. Shared by the water's shimmer and the light
   on a pool's bed (world3d basinMat) */
export const CAUSTIC_GLSL = `
float causL(vec2 p, float t) {
  p = mod(p, 6.2831853) - 250.0; vec2 i = p; float c = 1.0;
  for (int n = 0; n < 4; n++) { float tt = t * (1.0 - 3.5 / float(n + 1)); i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x)); c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / 0.005), p.y / (cos(i.y + tt) / 0.005))); }
  c = 1.17 - pow(c / 4.0, 1.4); return pow(abs(c), 8.0);
}`;
/* water. depth: how deep what's under it lies (more bends it further); tint: what colour the depth turns it */
export const waterT = { value: 0 };
export function waterMaterial(C, o = {}) {
  return new THREE.MeshPhysicalMaterial(Object.assign({
    color: 0xffffff, roughness: .045, metalness: 0, transmission: 1, ior: 1.33, thickness: o.depth ?? .4,
    attenuationColor: C(o.tint ?? "#2a6b74"), attenuationDistance: o.clear ?? .3, specularIntensity: 1,
    emissive: C(o.glow ?? "#4a6be0"), emissiveIntensity: o.glowK ?? .03,
  }, o.mat || {}));
}
/* ripples, on a water material already through the game's dissolve(): a few small waves crossing, moving, tilt
   the surface's normal (its geometry's own, so a fountain's rings stay), and its glow follows bakeGlowU.
   amp: how much they tilt it; shimmer: its glow gathers in bright moving lines (a spring's water lit from within)
   rather than lying evenly on it */
export function rippleWater(mat, amp = 1, shimmer = 0) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uWaterT = waterT; sh.uniforms.uBakeGlow = bakeGlowU; sh.uniforms.uRipAmp = { value: amp }; sh.uniforms.uShimmer = { value: shimmer };
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
uniform float uWaterT, uBakeGlow, uRipAmp, uShimmer;${CAUSTIC_GLSL}
vec2 ripG(vec2 p, float t) {   // the slope of a few small waves crossing
  vec2 g = vec2(0.0);
  for (int i = 0; i < 5; i++) {
    float fi = float(i), a = fi * 2.399 + 0.6; vec2 d = vec2(cos(a), sin(a));
    float f = 7.0 + fi * 4.3, ph = dot(p, d) * f + t * (1.1 + 0.37 * fi) + fi * 1.7;
    g += d * cos(ph) * (0.034 / (1.0 + 0.55 * fi));
  }
  return g;
}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
{ vec2 g_ = ripG(vWPos.xz, uWaterT) * uRipAmp; normal = normalize(normal + (viewMatrix * vec4(-g_.x, 0.0, -g_.y, 0.0)).xyz); }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
totalEmissiveRadiance *= uBakeGlow * mix(1.0, 0.3 + 3.2 * causL(vWPos.xz * 7.0 + 3.0, uWaterT * 0.7), uShimmer * step(uBakeGlow, 1.5));`);
  };
  mat.customProgramCacheKey = () => "water_" + (key ? key.call(mat) : "");
  return mat;
}
