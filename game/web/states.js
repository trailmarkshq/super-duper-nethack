// How the hero is, worn on the body: the status line's hunger, burden and conditions, and how low the
// hit points are. Only what the status line already says, so the picture knows nothing you don't.
//   Burdened..Overloaded  a stoop, the head down, a slower step
//   Weak, Fainting        slumped; fainting, a sway. Fainted (and asleep, or knocked out): lying on the floor
//   Stun                  a wobble, and little stars circling the head
//   Conf                  the head turns this way and that
//   Hallu                 the eyes drift through colours
//   Blind                 the eyes go dim (a blindfold is drawn by gear.js)
//   Lev, Fly              off the floor, the hem drifting
//   low HP                heavier breathing, a hand pressed to the side
//   WLegs                 favouring one leg
//   Stone, Slime          greying, or greening, from the outside in
// e.cond comes from world3d (from the status line), or from the test pages.
import * as THREE from "./three.js";

const PI = Math.PI;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/* the hero's conditions from the status fields: hunger (BL_HUNGER), burden (BL_CAP), the condition bits, HP */
export function readCond(st, has) {
  const hunger = { Hungry: 1, Weak: 2, Fainting: 3, Fainted: 4 }[(st[17]?.text || "").trim()] || 0;
  const cap = { Burdened: 1, Stressed: 2, Strained: 3, Overtaxed: 4, Overloaded: 4 }[(st[9]?.text || "").trim()] || 0;
  const hp = parseInt(st[18]?.text, 10), hpm = parseInt(st[19]?.text, 10);
  return {
    hunger, cap, hpf: hpm > 0 && Number.isFinite(hp) ? hp / hpm : 1,
    stun: has("STUN"), conf: has("CONF"), hallu: has("HALLU"), blind: has("BLIND"), lev: has("LEV"), fly: has("FLY"),
    ride: has("RIDE"), sleep: has("SLEEPING"), out: has("UNCONSC"), para: has("PARLYZ"), wlegs: has("WOUNDEDL"),
    stone: has("STONE"), slime: has("SLIME"),
  };
}
export const condKey = (c) => c ? JSON.stringify(c, (k, v) => k === "hpf" ? Math.round(v * 20) : v) : "";
/* lying down: a faint, sleep, or knocked out */
export const isDown = (c) => !!(c && (c.hunger >= 4 || c.sleep || c.out));
/* no stepping: carried, floating, or down */
export const noStep = (c) => !!(c && (c.ride || c.lev || c.fly || isDown(c)));

export function heroState(e, t) {
  const c = e.cond, p = e.parts, I = e.inner, K = e.stK ||= {};
  const dt = clamp(t - (e.stT ?? t), 0, .05); e.stT = t;
  const ease = (k, v, r = 3) => (K[k] = (K[k] || 0) + (v - (K[k] || 0)) * Math.min(1, dt * r));
  const cap = ease("cap", c ? c.cap : 0), hun = ease("hun", c ? Math.max(0, Math.min(2, c.hunger - 1)) : 0, 2);
  // dead: down all at once, the way a body goes (a faint or sleep settles slowly)
  const down = c?.dead ? (K.down = Math.min(1, (K.down || 0) + dt * (1.2 + 9 * (K.down || 0)))) : ease("down", isDown(c) ? 1 : 0, 2.2), stun = ease("stun", c?.stun ? 1 : 0), conf = ease("conf", c?.conf ? 1 : 0);
  const hallu = ease("hallu", c?.hallu ? 1 : 0, 2), blind = ease("blind", c?.blind ? 1 : 0, 4), lev = ease("lev", c && (c.lev || c.fly) ? 1 : 0, 1.6);
  const hurt = ease("hurt", c ? clamp((.4 - c.hpf) / .3) : 0, 2), wl = ease("wl", c?.wlegs ? 1 : 0), stone = ease("stone", c?.stone ? 1 : 0, .6), slime = ease("slime", c?.slime ? 1 : 0, .6);

  // ---- bearing: burden and hunger bend you, low health hunches you a little
  const bend = .07 * cap + .1 * hun + .05 * hurt;
  I.rotation.x += bend; I.position.y -= .009 * cap + .012 * hun;
  if (p.head) p.head.rotation.x += .1 * cap + .2 * hun + .1 * hurt;
  if (hun > 1) I.rotation.z += Math.sin(t * 1.3) * .06 * (hun - 1);   // fainting: the world tilts
  if (wl > 0) I.rotation.z += .06 * wl;   // favouring the good leg

  // ---- stunned: a wobble, and stars round the head
  if (stun > .002) {
    I.rotation.z += (Math.sin(t * 5.1) * .1 + Math.sin(t * 2.3) * .05) * stun; I.rotation.x += Math.sin(t * 3.7) * .05 * stun;
    if (p.head) {
      if (!p.stars) {
        p.stars = new THREE.Group(); p.head.add(p.stars);
        const m = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffe08a").multiplyScalar(1.4) });
        for (let q = 0; q < 3; q++) { const s = new THREE.Mesh(new THREE.OctahedronGeometry(.03, 0), m); s.scale.y = 1.5; p.stars.add(s); }
      }
      p.stars.visible = stun > .15; p.stars.position.y = .2;
      p.stars.children.forEach((s, q) => { const a = t * 4 + q * PI * 2 / 3; s.position.set(Math.cos(a) * .14, Math.sin(a * 2) * .015, Math.sin(a) * .14); s.rotation.y = t * 6; });
    }
  } else if (p.stars) p.stars.visible = false;

  // ---- confused: the head turns about, as if it can't tell which way is which
  if (conf > .002 && p.head) {
    if (!K.confAt || t > K.confAt) { K.confAt = t + .45 + Math.random() * .6; K.confY = (Math.random() - .5) * 1.8; K.confZ = (Math.random() - .5) * .5; }
    p.head.rotation.y += (K.confY - p.head.rotation.y) * .12 * conf;
    p.head.rotation.z = (K.confZL = (K.confZL || 0) + (K.confZ - (K.confZL || 0)) * .1) * conf;
  } else if (p.head) p.head.rotation.z = 0;

  // ---- floating: off the floor, the hem drifting
  if (lev > .002) { I.position.y += (.15 + .025 * Math.sin(t * 1.7)) * lev; if (p.torso) p.torso.rotation.z = Math.sin(t * 1.1) * .05 * lev; }
  else if (p.torso) p.torso.rotation.z = 0;

  // ---- hurt: breathing hard, a hand pressed to the side
  if (hurt > .002) {
    if (p.torso) p.torso.scale.y *= 1 + .045 * hurt * Math.sin(t * 5.5);
    if (p.arms && p.hangs && p.hangs[1]) { p.arms[1].rotation.x = p.arms[1].rotation.x * (1 - hurt) - .45 * hurt; p.arms[1].rotation.z = -.5 * hurt; }
  } else if (p.arms && p.hangs && p.hangs[1] && K.hurtWas) p.arms[1].rotation.z = 0;
  K.hurtWas = hurt > .002;

  // ---- riding: the feet are tucked out of sight in the hem, on the steed's back
  const ride = !!(c && c.ride);
  if (p.feet) for (const f of p.feet) f.visible = !ride;
  if (p.legs2) for (const l of p.legs2) l.visible = !ride;

  // ---- down: fainted, asleep or out, lying on the back with the eyes shut
  if (down > .002) {
    I.rotation.x = I.rotation.x * (1 - down) - 1.38 * down; I.rotation.z *= 1 - down; I.position.y += .13 * down;
    if (p.head) p.head.rotation.y *= 1 - down;
  }
  e.eyesShut = down > .5;

  // ---- the eyes: dim when blind, colours drifting when hallucinating
  if (p.eyeMats && (hallu > .002 || blind > .002 || K.eyesWas)) {
    p.eyeMats.forEach((m, q) => {
      const base = m.userData.base; if (!base) return;
      m.color.copy(base);
      if (hallu > .002) m.color.lerp((K.hc ||= new THREE.Color()).setHSL((t * .3 + q * .17) % 1, 1, .6), hallu);
      m.color.multiplyScalar(1 - .8 * blind);
    });
    K.eyesWas = hallu > .002 || blind > .002;
  }

  // ---- turning to stone, or to slime: the body's colours go, from the outside in
  if (e.bodyMats && (stone > .002 || slime > .002 || K.tintWas)) {
    const grey = K.grey ||= new THREE.Color("#8d8a82"), green = K.green ||= new THREE.Color("#4f9a34");
    for (const m of e.bodyMats) {
      if (!m.color || m.userData.clear) continue;
      const c0 = m.userData.c0 ||= m.color.clone();
      m.color.copy(c0).lerp(grey, .85 * stone).lerp(green, .75 * slime);
    }
    K.tintWas = stone > .002 || slime > .002;
  }
}
