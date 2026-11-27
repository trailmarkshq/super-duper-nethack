// Inside something that has swallowed you: one picture for all of them.
//
// While you're swallowed NetHack blanks the map and draws / - \ | round you, in the swallower's colour. Those eight
// squares are the wall here: it closes in round you, low on the side you're seen from and leaning over your head on
// the far one, and breathes. Its colour is the glyph's; the species (patch 0029, the same glyph) only picks between
// two stuffs: flesh (this mesh) for what has a body, vapour (INSIDE_GLSL, in the fog's march) for what whirls.
// Your blows dent it where you strike, its own squeeze it in. How long you have left isn't shown: NetHack doesn't say.

import * as THREE from "./three.js";

/* the swallow glyphs' symbols (defsym.h, S_sw_tl to S_sw_br) */
export const isSwallowSym = (s) => s >= 88 && s <= 95;
/* vortices, fog clouds and air elementals whirl (NetHack's is_whirly) */
export const whirls = (mon) => !!mon && (mon[1] === "v" || mon[0] === "air elemental");

/* the wall's uniforms, shared by the mesh and the fog: uA turn (seconds), uB (how closed 0..1, squeeze, how torn, fallen),
   uD (dent's direction x z, how deep) */
export function insideUniforms() {
  return { uA: { value: 0 }, uB: { value: new THREE.Vector4(0, 0, 0, 0) }, uD: { value: new THREE.Vector3(0, 1, 0) }, uBr: { value: 0 } };
}

export function buildFlesh(U) {
  const NU = 120, NV = 56, pos = [], uv = [], ix = [];
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) { pos.push(0, 0, 0); uv.push(i / NU, j / NV); }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + NU + 1; ix.push(a, b, a + 1, b, b + 1, a + 1); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(ix);
  const mat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: .38, metalness: 0, flatShading: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = "uniform float uA,uBr; uniform vec4 uB; uniform vec3 uD; varying vec2 vIn;\n" + sh.vertexShader.replace("#include <begin_vertex>", `
      float th_=uv.x*6.28318, c_=cos(th_), s_=sin(th_), v_=uv.y;
      float f_=clamp(v_/0.2,0.0,1.0), w_=clamp((v_-0.2)/0.48,0.0,1.0), o_=clamp((v_-0.68)/0.32,0.0,1.0);   // its floor, the wall, and the mass it's a hollow in
      float near_=smoothstep(-0.6,0.8,s_);                         // the side you're seen from
      float H_=mix(1.55,0.36,near_), in_=smoothstep(0.0,0.2,w_);
      // folds round it, like a gullet's, wandering and breaking up; and lumps
      float wob_=0.8*sin(th_*2.0+uA*0.3)+0.5*sin(th_*3.0-uA*0.21)+0.25*sin(th_*7.0+1.7);
      float fold_=sin(w_*mix(25.0,9.0,near_)+wob_), lump_=sin(th_*6.0+2.0*sin(w_*5.0+uA*0.25)+0.6)*sin(w_*7.0+th_*3.0+uA*0.2);
      float r_=0.9*f_+0.16*sin(w_*2.2)-mix(0.5,0.04,near_)*w_*w_+o_*(1.9+0.3*sin(th_*3.0+1.0));
      vec2 fp_=vec2(c_,s_)*r_;
      float fl_=sin(fp_.x*9.0+2.0*sin(fp_.y*5.0+uA*0.4))*sin(fp_.y*8.0+1.6*sin(fp_.x*6.0-uA*0.3));   // underfoot and on top: soft lumps
      float y_=0.02+0.05*f_*f_*f_+0.022*fl_*f_*(1.0-in_)+H_*(w_*w_*(1.7-0.7*w_))+o_*(0.09*fl_+0.14*sin(o_*3.1)-0.35*o_*o_);
      float d_=in_*(0.085*fold_+0.05*lump_)*(1.0-o_);
      float dn_=pow(max(dot(vec2(c_,s_),uD.xy),0.0),12.0)*uD.z*exp(-pow((y_-0.42)/0.45,2.0));
      r_*=1.0+0.045*sin(uBr-w_*1.8)*in_;                           // it breathes, the swell climbing it
      r_*=1.0-uB.y*in_*(0.12+0.24*exp(-pow((w_-0.4)/0.4,2.0)));    // squeezes
      r_+=d_+dn_*in_*(1.0-o_);
      y_-=0.05*(0.5+0.5*fold_)*in_*(1.0-o_);                         // each fold hangs a little over the one under it
      float jag_=fract(sin(floor(uv.x*13.0)*12.99)*43758.5);
      r_*=1.0+(1.0-uB.x)*0.4+uB.z*(0.25+0.9*w_*(0.5+jag_));        // closing in from further out; torn open
      y_*=uB.x*(1.0-uB.w)*(1.0-uB.z*(0.45+0.55*jag_));
      vIn=vec2(mix(0.45+0.3*fl_,clamp(0.5+0.5*(0.75*fold_+0.5*lump_),0.0,1.0),in_*(1.0-o_)),o_);
      vec3 transformed=vec3(c_*r_,y_,s_*r_);`);
    sh.fragmentShader = "varying vec2 vIn; uniform vec4 uB;\n" + sh.fragmentShader.replace("#include <color_fragment>", `
diffuseColor.rgb*=mix(0.12,1.0,vIn.x*vIn.x)*mix(1.0,0.4,smoothstep(0.0,0.12,vIn.y))*(1.0-smoothstep(0.05,0.8,vIn.y))*smoothstep(0.0,0.5,uB.x)*(1.0-uB.z*uB.z);`).replace("#include <roughnessmap_fragment>", `
      float roughnessFactor=mix(mix(0.6,0.36,vIn.x),1.0,smoothstep(0.0,0.1,vIn.y));`).replace("#include <emissivemap_fragment>", `
totalEmissiveRadiance*=mix(0.06,1.0,vIn.x*vIn.x)*(1.0-smoothstep(0.0,0.4,vIn.y))*uB.x*(1.0-uB.z);`);
  };
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.receiveShadow = true; m.userData.inside = true; m.visible = false;
  return m;
}

/* the vapour: how thick it is at a point, in the fog's march. uIn: centre x z, how dark outside, how much vapour;
   uInB as uB above, uInD as uD, uInA the turn */
export const INSIDE_GLSL = `
        uniform vec4 uIn,uInB; uniform vec3 uInD,uInCol; uniform float uInA,uInFog;
        float insideD(vec3 p,out float lit){
          vec2 q=p.xz-uIn.xy; float r=length(q); lit=1.0;
          if(r>2.3||p.y>1.95) return 0.0;
          vec2 u=q/max(r,1e-3); float w=uInA*1.5-r*1.7+p.y*1.1, cw=cos(w), sw=sin(w); vec2 k=vec2(cw*q.x-sw*q.y,sw*q.x+cw*q.y);
          float n=vn3(vec3(k.x*2.1,p.y*2.3-uInA*0.4,k.y*2.1)), n2=vn3(vec3(k.x*5.2,p.y*4.6-uInA*0.7,k.y*5.2)+7.0);
          float R=0.74*(1.0-0.34*uInB.y)*(1.0+0.5*(1.0-uInB.x)+1.4*uInB.z), near=smoothstep(-0.5,0.7,u.y);
          float ring=smoothstep(R-0.16,R+0.2,r+(n-0.5)*0.5)*(1.0-smoothstep(R+0.35,R+0.95,r+(n2-0.5)*0.5));
          float top=mix(1.75,0.42,near)*uInB.x*(1.0-uInB.w), hm=1.0-smoothstep(top-0.55*top,top,p.y+(n-0.5)*0.45);
          ring*=1.0-0.95*smoothstep(0.55,0.95,dot(u,uInD.xy)+(n-0.5)*0.3)*clamp(uInD.z*4.5,0.0,1.0);   // your blow parts it
          float veil=0.16*(1.0-smoothstep(0.0,0.2,p.y))*(1.0-smoothstep(R,R+0.3,r));
          lit=0.35+0.95*smoothstep(0.25,0.8,n*0.6+n2*0.4)*(1.0-0.45*smoothstep(R,R+0.8,r));
          return (ring*hm*(0.25+3.4*n*n2+0.8*n)+veil*n)*uIn.w*(1.0-uInB.z);
        }`;
