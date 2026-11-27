/* Finishes three r187's physical material can do that r128's couldn't, for the things they suit:
     gems      light goes in and comes out split: transmission, refraction (ior) and dispersion, tinted inside
     potions   the glass has an oily film that turns colour as it turns: iridescence
     eyes      eyes catch your lamp and throw it back at you: retroreflection
     cloth     a cloak or robe has velvet's soft bright rim where it turns away: sheen
     steel     a blade's brushed grain stretches its highlight along it: anisotropy (needs uvs, so the
               showcase only: the game's blades are built without them)
   Each takes the game's colour helper C (sRGB hex -> linear). They're plain materials: the game passes them
   through its dissolve() like any other. materials.html shows each beside what it replaced. */
import * as THREE from "./three.js";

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
