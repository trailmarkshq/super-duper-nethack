/* three.js, as every file of the game imports it: `import * as THREE from "./three.js"`.

   The game was made on three r128 and keeps that look on r187. Everything here runs once, before any
   material is compiled:

   - Colours stay as the game gives them. The game converts its sRGB hex colours to linear itself
     (`new THREE.Color(hex).convertSRGBToLinear()`, world.C); r152+ would convert them a second time.
   - Lights light as they did. r165 removed the old ("legacy") light model the game's lights were tuned
     for: point lights fell off as pow(1 - d/distance, decay), and every light (ambient, hemisphere,
     directional, point, spot) counted π times what the new model counts. Both come back here, in the
     shader chunks, so no intensity or decay in the game needs retuning.
   - The light loop skips a light that adds nothing to the pixel (see below).
   - One patch to three itself, made as scripts/vendor.mjs copies it in (marked REHACK PATCH there): glass and clear
     water (transmission) make three draw every opaque thing in view a second time, to have something to see
     through them. With `renderer.transmissionNear` set, that second drawing takes only what's within that many
     squares of the glass: a well's shaft, the floor under a potion. A potion on the floor, or a town's wells, cost a
     whole second picture every frame before (every creature in sight drawn twice). world3d sets it. */
import * as THREE from "./vendor/three.module.js";

THREE.ColorManagement.enabled = false;

function patch(name, from, to) {
  const C = THREE.ShaderChunk, s = C[name];
  if (!s.includes(from)) { console.warn(`[three] ${name} not patched (r${THREE.REVISION} changed it)`); return false; }
  C[name] = s.replace(from, to);
  return true;
}

// the old falloff, and the old π, for point and spot lights
patch("lights_pars_begin",
  /float getDistanceAttenuation\( const in float lightDistance, const in float cutoffDistance, const in float decayExponent \) \{[\s\S]*?\n\}/.exec(THREE.ShaderChunk.lights_pars_begin)?.[0] ?? "\0",
  `float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {
	// three r128's non-physical falloff, which the game's lights were tuned with (x PI: r128's light units)
	if ( cutoffDistance > 0.0 && decayExponent > 0.0 ) return PI * pow( saturate( - lightDistance / cutoffDistance + 1.0 ), decayExponent );
	return PI;
}`);
// ... and the old π for ambient, hemisphere and directional lights
patch("lights_pars_begin", "vec3 irradiance = ambientLightColor;", "vec3 irradiance = ambientLightColor * PI;");
patch("lights_pars_begin", "vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );",
  "vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight ) * PI;");
patch("lights_pars_begin", "light.color = directionalLight.color;", "light.color = directionalLight.color * PI;");

/* three's light loop does all the lighting sums for every point light on every pixel, even a light at nothing (the
   pool keeps its lights, so shaders don't recompile as torches come and go) or a pixel out of a light's reach. Its
   own falloff already says when a light adds nothing there (directLight.visible): skip the rest then. The picture
   is the same; zoomed in on a lit room at fine pixels, that was most of a frame */
{
  const C = THREE.ShaderChunk, a = "getPointLightInfo( pointLight, geometryPosition, directLight );", s = C.lights_fragment_begin, i = s.indexOf(a);
  const b = "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );", j = i < 0 ? -1 : s.indexOf(b, i);
  if (j > 0) C.lights_fragment_begin = s.slice(0, i) + a + "\n\t\tif ( directLight.visible ) {" + s.slice(i + a.length, j) + b + "\n\t\t}" + s.slice(j + b.length);
  else console.warn("[three] light loop not patched");
}

globalThis.THREE = THREE;   // for the console
export * from "./vendor/three.module.js";
