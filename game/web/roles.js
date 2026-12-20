// Who the hero is, beyond what they wear: each role's own touch and its own way of moving.
//
// The role comes from the status line's rank title ("X the Digger"): every role has its own ranks, so
// the picture knows it the moment you do. Tools show when the inventory says you carry them (a
// stethoscope round the Healer's neck, a pick-axe on the Archeologist's back), so it still only knows
// what you know. Each role gets one thing to wear and one thing it does:
//
//   Archeologist  the pick-axe slung across the back         (and the whip: lash.js)
//   Barbarian     a fur mantle                                 rests the two-hander on the shoulder when still
//   Caveman       hair and beard spilling out of the hood      stoops, and the club is a knotted one
//   Healer        a stethoscope round the neck                 (any hero healed: motes rise round them, world3d)
//   Knight        a cross on the shield, a plume on the helm   stands tall
//   Monk          a saffron robe and a dark sash               fists and feet leave streaks: they are fast
//   Priest        a pale stole and a sun disc                  (any hero praying: a column of light, world3d)
//   Ranger        a bow across the back                        the cloak of displacement shows where you seem to be
//   Rogue         a bandolier of daggers                       goes low and soft-footed
//   Samurai       the hood down, a topknot                     the blade leaves a bright arc
//   Tourist       a camera on its strap                        (and the shirt: gear.js)
//   Valkyrie      pale braids                                  her breath smokes in the cold (world3d)
//   Wizard        a tall pointed hood                          motes circle the head of the staff

import * as THREE from "./three.js";
const PI = Math.PI;

/* rank titles, as NetHack names them by experience level (both forms where they differ) */
const RANKS = {
  Archeologist: "Digger|Field Worker|Investigator|Exhumer|Excavator|Spelunker|Speleologist|Collector|Curator",
  Barbarian: "Plunderer|Plunderess|Pillager|Bandit|Brigand|Raider|Reaver|Slayer|Chieftain|Chieftainess|Conqueror|Conqueress",
  Caveman: "Troglodyte|Aborigine|Wanderer|Vagrant|Wayfarer|Roamer|Nomad|Rover|Pioneer",
  Healer: "Rhizotomist|Empiric|Embalmer|Dresser|Medicus ossium|Medica ossium|Herbalist|Magister|Magistra|Physician|Chirurgeon",
  Knight: "Gallant|Esquire|Bachelor|Sergeant|Knight|Banneret|Chevalier|Chevaliere|Seignieur|Dame|Paladin",
  Monk: "Candidate|Novice|Initiate|Student of Stones|Student of Waters|Student of Metals|Student of Winds|Student of Fire|Master",
  Priest: "Aspirant|Acolyte|Adept|Priest|Priestess|Curate|Canon|Canoness|Lama|Patriarch|Matriarch|High Priest|High Priestess",
  Ranger: "Tenderfoot|Lookout|Trailblazer|Reconnoiterer|Reconnoiteress|Scout|Arbalester|Archer|Sharpshooter|Marksman|Markswoman",
  Rogue: "Footpad|Cutpurse|Rogue|Pilferer|Robber|Burglar|Filcher|Magsman|Magswoman|Thief",
  Samurai: "Hatamoto|Ronin|Ninja|Kunoichi|Joshu|Ryoshu|Kokushu|Daimyo|Kuge|Shogun",
  Tourist: "Rambler|Sightseer|Excursionist|Peregrinator|Peregrinatrix|Traveler|Traveller|Journeyer|Voyager|Explorer|Adventurer",
  Valkyrie: "Stripling|Skirmisher|Fighter|Man-at-arms|Woman-at-arms|Warrior|Swashbuckler|Hero|Heroine|Champion|Lord|Lady",
  Wizard: "Evoker|Conjurer|Thaumaturge|Magician|Enchanter|Enchantress|Sorcerer|Sorceress|Necromancer|Wizard|Mage",
};
const BY_RANK = new Map();
for (const r in RANKS) for (const t of RANKS[r].split("|")) BY_RANK.set(t.toLowerCase(), r);
/* "Agnes the Stripling" -> "Valkyrie"; null when it isn't a rank (polymorphed: "Agnes the Newt") */
export function roleOf(title) {
  const m = /\bthe\s+(.+?)\s*$/i.exec(title || ""); return m ? BY_RANK.get(m[1].toLowerCase()) || null : null;
}

const smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

/* ------------------------------------------------------------ dressing
   c: { g (gear), role, body (the torso group), hd (head group), hr, hoodUp, rAt, metal, weapon(parent, kind, n),
        wk (wielded kind), two, lean (the cone's slope) } */
export function dressRole(k, c) {
  const { part, Sp, Cy, Co, B, mat, parts } = k, { g, role, body, hd, hr, rAt, metal, wk } = c;
  /* something laid on the front of the cone at height y, angle a round it (0: straight ahead) */
  const onFront = (geo, m, y, a = 0, out = .012) => { const r = rAt(y) + out, me = part(geo, m, Math.sin(a) * r, y, Math.cos(a) * r, body); me.rotation.order = "YXZ"; me.rotation.set(-c.lean, a, 0); return me; };
  const onSurf = (y, a, out = .012) => { const r = rAt(y) + out; return [Math.sin(a) * r, y, Math.cos(a) * r]; };
  /* a strap or cord through points (in the body's space) */
  const cord = (pts, r, m) => { for (let i = 0; i < pts.length - 1; i++) k.limb(body, pts[i], pts[i + 1], r, r, m, 4); };
  /* slung across the back: tilted in a holder, then turned on its own shaft so the head (or the bow's curve) lies flat */
  const onBack = (kind, n, y, tilt, s) => { const h = k.grp(body, 0, y, -rAt(y) - .045); h.rotation.set(-.2, 0, tilt); const w = c.weapon(h, kind, n); w.rotation.set(0, PI / 2, 0); w.scale.setScalar(s || 1.1); return w; };

  // tools carried show on the body (whoever carries them)
  if (g.pick && wk !== "pick") onBack("pick", "pick-axe", .3, .62, 1.0);
  if (g.bow && wk !== "bow" && wk !== "crossbow") onBack("bow", g.bow, .4, -.5, 1.15);
  if (g.steth) {   // over the neck, both ends down the front: the earpieces left, the chest piece right
    const tube = mat("#1b1b1f", { roughness: .4 }), steel = metal("#b8bcc0", { roughness: .2 });
    const nk = k.To(.062, .009, 4, 12), n = part(nk, tube, 0, .655, -.005, body); n.rotation.x = PI / 2 - .25;
    cord([[-.055, .64, .03], onSurf(.55, -.42, .014), onSurf(.47, -.3, .016)], .012, tube);
    part(Sp(.02, 5, 4), steel, ...onSurf(.47, -.3, .02), body);
    cord([[.055, .64, .03], onSurf(.53, .4, .014), onSurf(.4, .25, .016)], .012, tube);
    onFront(Cy(.032, .032, .014, 8), steel, .385, .25, .022).rotation.x += PI / 2;
  }
  if (g.camera) {   // the Tourist's camera, on its strap round the neck
    const strap = mat("#2a221c"), body_ = mat("#1c1b1a", { roughness: .45 }), glass = metal("#9aa6b0", { roughness: .08, metalness: .6 });
    cord([[-.06, .63, .02], onSurf(.5, -.35, .02)], .006, strap); cord([[.06, .63, .02], onSurf(.5, .35, .02)], .006, strap);
    onFront(B(.1, .06, .045), body_, .47, 0, .028);
    const l = onFront(Cy(.022, .024, .04, 8), body_, .465, 0, .06); l.rotation.x += PI / 2;
    const gl = onFront(Cy(.016, .016, .006, 8), glass, .465, 0, .082); gl.rotation.x += PI / 2;
    onFront(B(.022, .014, .006), mat("#e8e4da", { roughness: .3 }), .495, -.6, .04);   // the flash
  }
  if (g.daggers && wk) {   // a bandolier from the right shoulder to the left hip, hilts up
    const leather = mat("#3a2a1c", { roughness: .7 }), steel = metal("#a9afb2", { roughness: .26 }), dark = mat("#2c241c");
    const pts = []; for (let i = 0; i <= 6; i++) { const s = i / 6; pts.push(onSurf(.62 - .34 * s, -1.05 + 1.9 * s, .016)); }
    cord(pts, .011, leather);
    for (let i = 1; i <= 4; i++) {
      const s = .16 + i * .15, y = .62 - .34 * s, a = -1.05 + 1.9 * s, [x, , z] = onSurf(y, a, .03), h = k.grp(body, x, y, z);
      h.rotation.order = "YXZ"; h.rotation.set(-.25, a, -.75);
      part(Cy(.007, .007, .045, 4), dark, 0, .025, 0, h); part(B(.03, .006, .01), steel, 0, .0, 0, h); part(Sp(.009, 4, 3), steel, 0, .05, 0, h);
    }
  }

  /* hair on a bare head: a cap over the crown and the back, and locks standing out of it and falling, more and
     longer the wilder (the face stays the dark ball everyone has, under its brow) */
  const mane = (col, n, len, wild, sd) => {
    const hair = mat(col, { roughness: .95 }), R = ((q) => () => (q = (q * 16807) % 2147483647) / 2147483647)(sd);
    const cap = part(new THREE.SphereGeometry(hr * 1.06, 10, 5, 0, PI * 2, 0, PI * .55), hair, 0, hr * .02, -hr * .1, hd); cap.rotation.x = -.42;
    const v = new THREE.Vector3(), u = new THREE.Vector3();
    for (let q = 0; q < n; q++) {
      const a = (R() * 2 - 1) * 2.1, e = -.25 + R() * 1.25, l = hr * len * (.65 + R() * .6);
      v.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
      u.copy(v).add(new THREE.Vector3((R() - .5) * wild, -.7 - R() * .5, -.25)).normalize();
      const me = part(Co(hr * (.16 + R() * .08), l, 4), hair, v.x * hr * .9 + u.x * l * .45, v.y * hr * .9 + u.y * l * .45 + hr * .05, v.z * hr * .9 + u.z * l * .45 - hr * .05, hd);
      me.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), u);
    }
    return hair;
  };

  switch (role) {
    case "Barbarian": {   // bare-headed, a wild mane; a fur mantle round the shoulders
      if (!c.hoodUp && !g.helm) mane("#4a2e1a", 22, 1.0, 1.4, 11);
      const fur = mat("#4a3826", { roughness: 1 }), tip = mat("#6a5238", { roughness: 1 });
      part(Sp(.125, 8, 5), fur, 0, .6, -.01, body).scale.set(1.05, .42, 1);
      for (let q = 0; q < 14; q++) {
        const a = q / 14 * PI * 2 + .2, r = .108, me = part(Co(.042, .12, 4), q % 3 ? fur : tip, Math.sin(a) * r, .585, Math.cos(a) * r - .01, body);
        me.rotation.order = "YXZ"; me.rotation.set(PI - .62 - (q % 2) * .12, a, 0);
      }
      if (c.two && /great|axe2|long|hammer/.test(wk || "")) parts.rest = { k: 0 };   // the two-hander goes up on the shoulder
      break;
    }
    case "Caveman": {   // bare-headed: a shaggy mop, a fringe over the eyes, a shaggy beard
      if (!c.hoodUp && !g.helm) mane("#3a2a1c", 16, .75, .8, 7);
      const hair = mat("#3a2a1c", { roughness: 1 }), R = ((q) => () => (q = (q * 16807) % 2147483647) / 2147483647)(7);
      for (let q = 0; q < 9; q++) {   // the fringe, hanging down over the top of the face
        const x = (q / 8 - .5) * hr * 1.35, me = part(Co(hr * .17, hr * (.42 + R() * .3), 3), hair, x, hr * .5 - Math.abs(x) * .35, hr * 1.02 - Math.abs(x) * .4, hd);
        me.rotation.set(PI - .5, 0, x * 2.2);
      }
      for (const sd of [-1, 1]) for (let q = 0; q < 3; q++) { const me = part(Co(hr * .18, hr * (.6 + R() * .25), 3), hair, sd * hr * .8, hr * (.05 - q * .28), hr * .78, hd); me.rotation.set(PI - .2, 0, -sd * (.35 + q * .1)); }
      for (let q = 0; q < 7; q++) {   // the beard
        const x = (q / 6 - .5) * hr * 1.1, l = 1.1 - Math.abs(x) / hr * .9 + R() * .25, me = part(Co(hr * .22, hr * l, 3), hair, x, -hr * .68, hr * .98 - Math.abs(x) * .3, hd);
        me.rotation.set(PI + .25, 0, x * 1.4);
      }
      parts.stance = { lean: .13, drop: .02, roll: 1.3 };
      if (wk === "club" && parts.weapon) { const wood = mat("#4a3624", { roughness: .9 }); for (const [x, y, z] of [[.022, .2, 0], [-.02, .24, .01], [0, .27, -.022], [.012, .15, .02]]) part(Sp(.017, 4, 3), wood, x, y, z, parts.weapon); }
      break;
    }
    case "Knight": {   // the shield bears a cross; the helm a plume
      const s = parts.shieldG;
      if (s && s.children[0]) {
        s.children[0].material = mat("#5c2320", { roughness: .7 }); if (s.children[1]) s.children[1].visible = false;
        const pale = mat("#d9cfb6", { roughness: .6 });
        part(B(.03, .19, .008), pale, 0, 0, .014, s); part(B(.19, .03, .008), pale, 0, .02, .014, s);
      }
      if (!c.hoodUp && !/^helmet\b|plumed|crested|fedora|hat|pot|kabuto|conical|cornuthaum|dunce/.test(g.helm || "")) for (let q = 0; q < 4; q++) part(Co(hr * .13, hr * 1.4, 4), mat("#7a2a24"), 0, hr * (1.2 + q * .04), -hr * (.2 + q * .35), hd).rotation.x = -1 - q * .25;
      parts.stance = { lean: -.035, drop: 0, roll: .8 };
      break;
    }
    case "Monk": {   // bare-headed, prayer beads at the neck, a dark sash on the saffron robe; fast hands
      const sash = mat("#2c2018", { roughness: .8 });
      { const bead = mat("#5e3f22", { roughness: .45 }), nb = 16;
        for (let q = 0; q < nb; q++) { const a = q / nb * PI * 2, x = Math.sin(a) * .082, z = Math.cos(a) * .075 + .008, y = .628 - Math.max(0, Math.cos(a)) * .07;
          part(Sp(q % 8 ? .0105 : .015, 5, 4), bead, x, y, z + Math.max(0, Math.cos(a)) * .02, body); }
        part(Co(.012, .04, 5), mat("#7a2a1e", { roughness: .9 }), 0, .53, rAt(.53) + .022, body).rotation.x = PI - c.lean; }
      const t = part(k.To(rAt(.37) + .01, .016, 4, 14), sash, 0, .37, 0, body); t.rotation.x = PI / 2;
      for (const [dx, dy, l] of [[0, 0, .15], [.028, -.01, .12]]) { const e = part(B(.032, l, .008), sash, rAt(.37) * .72 + dx, .37 - l / 2 - .01 + dy, rAt(.37) * .7, body); e.rotation.order = "YXZ"; e.rotation.set(-.1, PI / 4, .1); }
      parts.streaks = [];
      for (const h of parts.hands || []) parts.streaks.push({ obj: h, a: [0, .045, 0], b: [0, -.045, 0], col: [1.1, 1.05, .95], life: .16 });
      for (const f of parts.feet || []) parts.streaks.push({ obj: f, a: [0, .07, .1], b: [0, -.005, .1], col: [1.1, 1.05, .95], life: .16 });
      break;
    }
    case "Priest": {   // a pale stole down the front, and a sun disc
      const stole = mat("#cdbf9c", { roughness: .7 }), gold = metal("#b9963e", { roughness: .3 });
      for (const sd of [-1, 1]) for (let i = 0; i < 4; i++) { const y = .59 - i * .1; onFront(B(.034, .105, .006), stole, y, sd * (.36 - i * .015), .01); }
      if (!g.amulet) {
        part(Cy(.003, .003, .1, 3), gold, 0, .6, .045, body).rotation.x = .45;
        const d = onFront(Cy(.03, .03, .008, 10), gold, .53, 0, .02); d.rotation.x += PI / 2;
        for (let q = 0; q < 8; q++) { const a = q * PI / 4, r = onFront(B(.008, .022, .004), gold, .53 + Math.cos(a) * .042, Math.sin(a) * .042 / rAt(.53), .02); r.rotation.z = -a; }
      }
      parts.stance = { lean: .02, drop: 0, roll: .7 };
      break;
    }
    case "Rogue": {   // a low hood (gear.js), a scarf over the lower face, a belt hung with pouches
      if (c.hoodUp) {
        const scarf = mat("#1f1b19", { roughness: .95 });   // dark, and low: below the eyes, never over them
        part(Sp(hr * .6, 10, 6), scarf, 0, -hr * .66, hr * .56, hd).scale.set(1.05, .4, .5);
        k.limb(hd, [hr * .55, -hr * .7, -hr * .1], [hr * .78, -hr * 1.75, -hr * .55], hr * .13, hr * .07, scarf, 5);   // its tail, down the back
      }
      const leather = mat("#3a2a1c", { roughness: .7 }), brass = metal("#8a7444", { roughness: .35 });
      const bt = part(k.To(rAt(.36) + .008, .011, 4, 18), leather, 0, .36, 0, body); bt.rotation.x = PI / 2;
      for (const [a, w] of [[.62, .042], [1.25, .036], [-.95, .04]]) { onFront(B(w, .048, .028), leather, .33, a, .022); onFront(Sp(.006, 4, 3), brass, .348, a, .038); }
      parts.stance = { lean: .15, drop: .035, roll: .55 };
      break;
    }
    case "Ranger": {   // a short hood with a mantle over the shoulders, its hem cut in leaves
      const wool = mat("#3e4632", { roughness: .9, side: THREE.DoubleSide });
      part(Cy(rAt(.63) + .02, rAt(.49) + .03, .14, 14, 1, true), wool, 0, .56, 0, body);
      for (let q = 0; q < 12; q++) { const a = q / 12 * PI * 2 + .13, r = rAt(.49) + .028, d = part(Co(.026, .055, 3), wool, Math.sin(a) * r, .47, Math.cos(a) * r, body); d.rotation.order = "YXZ"; d.rotation.set(PI + c.lean * Math.cos(a), a, 0); }
      break;
    }
    case "Samurai": {   // the hood down: black hair, a topknot laid forward; the blade's arc
      if (!c.hoodUp && !g.helm) {
        const hair = mat("#1d1917", { roughness: .32 });
        part(new THREE.SphereGeometry(hr * 1.05, 8, 5, 0, PI * 2, 0, PI * .5), hair, 0, hr * .02, -hr * .12, hd).rotation.x = -.35;
        const tk = part(Cy(hr * .2, hr * .24, hr * 1.05, 6), hair, 0, hr * 1.18, hr * .02, hd); tk.rotation.x = PI / 2 - .5;   // the topknot, laid forward
        part(Sp(hr * .26, 6, 4), hair, 0, hr * .98, -hr * .42, hd);
        part(Cy(hr * .25, hr * .25, hr * .12, 6), mat("#e8e2d2"), 0, hr * 1.08, -hr * .34, hd).rotation.x = PI / 2 - .5;   // its white tie
      }
      if (parts.weapon && /curved|long|short|great/.test(wk || "")) parts.streaks = [{ obj: parts.weapon, a: [0, .22, 0], b: [.022, .52, 0], col: [1.2, 1.22, 1.3], blade: true }];
      parts.stance = { lean: .05, drop: .015, roll: .7 };
      break;
    }
    case "Valkyrie": {   // a fur-trimmed hood (gear.js) with pale gold braids coming out from under it, swinging
      /* The face stays in the hood's dark like everyone's; what's lit is the hair: a strand at each temple
         inside the fur, gathered into a braid that comes out under the ruff and hangs over the shoulder onto
         the chest. A braid is plaited lobes leaning left and right in turn (the herringbone that says "braid"
         even at a few pixels), tapering to a leather tie and a tuft. Under a helmet she has no hood, and the
         braids come out under its rim instead. */
      const hair = mat("#c4ab72", { roughness: .55 }), tie = mat("#3a2a1c");
      const hooded = c.hoodUp;
      parts.braids = [];
      for (const sd of [-1, 1]) {
        const from = hooded ? [sd * hr * .52, hr * .2, hr * .72] : [sd * hr * .9, hr * .3, -hr * .02];
        const to = hooded ? [sd * hr * 1.0, -hr * .78, hr * .52] : [sd * hr * .78, -hr * .46, hr * .4];   // out under the fur at the jaw, over the shoulder
        k.limb(hd, from, to, hr * .17, hr * .2, hair, 6);   // the hair drawn back from the brow, down past the cheek
        const b = k.grp(hd, to[0], to[1] - hr * .05, to[2]); b.rotation.order = "XZY"; b.userData.rx = hooded ? -.22 : -.16; b.userData.rz = sd * (hooded ? .2 : .1);
        const n = 8, step = hr * .24;
        for (let i = 0; i < n; i++) {
          const w = 1 - i / n * .45, alt = i % 2 ? 1 : -1;
          const lobe = part(Sp(hr * .17 * w, 6, 4), hair, alt * hr * .045 * w, -i * step, 0, b);
          lobe.scale.set(.78, 1.3, .8); lobe.rotation.z = alt * .5;
        }
        part(Cy(hr * .085, hr * .085, hr * .1, 6), tie, 0, -n * step + hr * .12, 0, b);
        const tuft = part(Co(hr * .11, hr * .3, 5), hair, 0, -n * step - hr * .06, 0, b); tuft.rotation.x = PI;
        parts.braids.push(b);
      }
      parts.breath = true;
      parts.stance = { lean: -.01, drop: 0, roll: .9 };
      break;
    }
    case "Tourist": {   // a straw sun hat (when no helmet), its red band, sunglasses pushed up on it
      if (!g.helm) {
        const straw = mat("#d6bf7c", { roughness: .9 }), band = mat("#27324a", { roughness: .6 }), lens = mat("#101214", { roughness: .08, metalness: .5 });
        /* worn back a little, so the brim shades the eyes but doesn't hide them; down on the head, the crown's
           opening as wide as the head where it sits, so it grips it and doesn't perch on top */
        const hat = k.grp(hd, 0, hr * .04, -hr * .1); hat.rotation.x = -.34;
        part(Cy(hr * 1.36, hr * 1.42, hr * .06, 14), straw, 0, hr * .3, 0, hat);
        part(Cy(hr * .86, hr * 1.0, hr * .6, 12), straw, 0, hr * .6, 0, hat);
        part(Cy(hr * 1.0, hr * 1.0, hr * .1, 12, 1, true), band, 0, hr * .38, 0, hat);
      }
      if (g.shirt && !g.suit && !g.cloak) {   // sunglasses hooked into the open shirt, one arm down the placket
        const lens = mat("#101214", { roughness: .08, metalness: .5 }), sg = k.grp(body, -.05, .56, rAt(.56) + .012);   // off to one side of the camera, so the two don't stack
        sg.rotation.set(-c.lean, -.25, .3);
        for (const sd of [-1, 1]) part(Cy(.021, .021, .006, 8), lens, sd * .026, 0, 0, sg).rotation.x = PI / 2;
        part(B(.016, .005, .005), lens, 0, .008, 0, sg);
      }
      break;
    }
    case "Wizard": {   // a wizard's hat (when no helmet): deep blue, gold stars, tall and bent at the tip; motes circling the staff's head
      if (!g.helm) {
        const felt = mat("#2d3a84", { roughness: .75 }), gold = mat("#e2bd55", { roughness: .4, metalness: .3, emissive: k.C("#3a2a08") });
        part(Cy(hr * 1.75, hr * 1.85, hr * .08, 14), felt, 0, hr * .58, 0, hd);
        const crown = k.grp(hd, 0, hr * .6, -hr * .05); crown.rotation.x = -.14;
        const cone = part(Co(hr * .98, hr * 2.4, 10), felt, 0, hr * 1.2, 0, crown);
        const tip = k.grp(crown, 0, hr * 2.2, 0); tip.rotation.x = -.95; tip.userData.rx = -.95;
        part(Co(hr * .36, hr * 1.1, 8), felt, 0, hr * .48, 0, tip);
        parts.hoodTip = tip;   // it flops when you walk, as the hood's point does
        for (const [a, y, s] of [[.3, .45, 1], [-.9, .95, .8], [1.5, 1.3, .9], [-.2, 1.65, .7], [2.6, .7, .8], [-2.2, .5, .9]]) {
          const r = hr * .98 * (1 - y / 2.4) + .004, st = part(new THREE.OctahedronGeometry(hr * .17 * s, 0), gold, Math.sin(a) * r, hr * y, Math.cos(a) * r, crown);
          st.rotation.set(a, a * 2, 0); st.scale.z = .45;
        }
        void cone;
      }
      if (wk === "staff" && parts.weapon) {
        parts.motes = [];
        part(Sp(.026, 5, 4), mat("#3a2c1e", { roughness: .9 }), 0, .565, 0, parts.weapon);
        for (let q = 0; q < 3; q++) { const m = new THREE.Mesh(Sp(.011, 5, 3), k.glow("#eef0f6", 1.25)); parts.weapon.add(m); parts.motes.push(m); }
      }
      break;
    }
  }

  // the cloak of displacement, known as such: a pale image of you, never quite where you are
  if (/displacement/.test(g.cloak || "")) {
    const pm = new THREE.MeshBasicMaterial({ color: k.C("#a9bcc4"), transparent: true, opacity: .2, depthWrite: false, blending: THREE.AdditiveBlending });
    const ph = new THREE.Group(), H = .68;
    ph.add(new THREE.Mesh(new THREE.ConeGeometry(.23, H / (1 - .05 / .23), 8), pm)).position.y = H / (1 - .05 / .23) / 2;
    const hm = new THREE.Mesh(new THREE.SphereGeometry(hr * 1.06, 8, 6), pm); hm.position.y = .8; ph.add(hm);
    const tp = new THREE.Mesh(new THREE.ConeGeometry(hr * .62, hr * 1.5, 6), pm); tp.position.set(0, .8 + hr * .9, -hr * 1.05); tp.rotation.x = -.95; ph.add(tp);
    const em = new THREE.MeshBasicMaterial({ color: k.C("#e9e4d6"), transparent: true, opacity: .55, depthWrite: false });
    for (const sd of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(hr * .1, 5, 3), em); e.position.set(sd * hr * .3, .8, hr * 1.06); ph.add(e); }
    ph.renderOrder = 6; k.inner.parent.add(ph);
    parts.phantom = { g: ph, mats: [pm, em], at: 0, x: .4, z: .1, tx: .4, tz: .1 };
  }
}

/* the eyes by alignment, as the status line has it: lawful white (with a glint now and then), neutral a pale
   green, chaotic red. Only the two points of the face, not the other lights a role carries. */
const ALIGN_EYE = { Lawful: "#f6f4ec", Neutral: "#4fe07e", Chaotic: "#ff2a12" };
export function setAlignment(parts, align) {
  const c = ALIGN_EYE[align]; if (!c || parts.align === align) return;
  parts.align = align;
  const seen = new Set();
  for (const o of parts.eyes || []) { const m = o.material; if (seen.has(m)) continue; seen.add(m); m.userData.base = new THREE.Color(c).multiplyScalar(.85); m.color.copy(m.userData.base); }
}

/* ------------------------------------------------------------ behaviour, every frame (after gear.js's idle) */
export function roleIdle(e, t, m) {
  const p = e.parts, dt = Math.min(.05, Math.max(0, t - (e.roleT ?? t))); e.roleT = t;
  const still = !e.anim && !e.posed && !e.pose && !(e.swing && e.swing.mo);
  e.stillFor = still ? (e.stillFor || 0) + dt : 0;
  // a bearing: leaning in, dropping low, how much it rocks when it walks
  if (p.stance || p.raceLean) {
    const s = p.stance || { lean: 0, drop: 0, roll: 1 };
    e.inner.rotation.x = s.lean + (p.raceLean || 0); e.inner.position.y -= s.drop;   // pegIdle set the step's bob this frame
    e.inner.rotation.z *= s.roll;
  }
  // the two-hander rests on the shoulder once you've stood still a moment; any blow takes it straight down
  if (p.rest && p.arms && p.weapon) {
    const want = still && e.stillFor > .9 ? 1 : 0, r = p.rest;
    r.k += (want - r.k) * Math.min(1, dt * (want ? 3 : 14));
    const kk = smooth(0, 1, r.k);
    if (kk > .001) {
      p.arms[0].rotation.x += (-.95 - p.arms[0].rotation.x) * kk; p.arms[0].rotation.z = -.25 * kk;
      if (p.arms[1]) p.arms[1].rotation.x += (.5 - p.arms[1].rotation.x) * kk;
      const rx0 = p.weapon.userData.rx0 ?? .55, rz0 = p.weapon.userData.rz0 || 0;
      p.weapon.rotation.x = rx0 + (-.42 - rx0) * kk; p.weapon.rotation.z = rz0 * (1 - kk) + .03 * Math.sin(t * 1.1) + .1 * kk;   // up from the raised fist, back over the shoulder
    }
  }
  // a lawful glint: now and then the eyes catch a star's flare
  if (p.align === "Lawful" && p.eyes) {
    if (!e.glintAt || t > e.glintAt + .3) e.glintAt = t + 2 + ((Math.sin(t * 37.3) + 1) * 1.6);
    const u = (t - e.glintAt) / .3, f = u > 0 && u < 1 ? Math.sin(u * PI) : 0;
    for (const o of p.eyes) o.scale.x = 1 + 1.7 * f;
  }
  // braids swing with the step and settle
  if (p.braids) for (const [q, b] of p.braids.entries()) {
    const sw = m * Math.sin(t * 17 + q * PI) * .22;
    b.rotation.x = b.userData.rx + .06 * Math.sin(t * 1.3 + q) - m * .18; b.rotation.z = b.userData.rz + sw;
  }
  // the staff's motes, circling and bobbing
  if (p.motes) p.motes.forEach((o, q) => {
    const a = t * 1.7 + q * PI * 2 / 3, r = .055 + .012 * Math.sin(t * 2.3 + q * 2);
    o.position.set(Math.cos(a) * r, .58 + .03 * Math.sin(t * 2.9 + q * 1.7), Math.sin(a) * r);
    o.scale.setScalar(.75 + .35 * Math.abs(Math.sin(t * 5 + q * 2.1)));
  });
  // the displaced image: it drifts round you, and now and then it isn't where it was
  if (p.phantom) {
    const ph = p.phantom;
    if (t > ph.at) {
      const a = Math.random() * PI * 2, r = .3 + Math.random() * .25;
      ph.tx = Math.cos(a) * r; ph.tz = Math.sin(a) * r; ph.at = t + 1.6 + Math.random() * 2.6; ph.jump = t;
      if (Math.random() < .5) { ph.x = ph.tx; ph.z = ph.tz; }   // gone from there, here instead
    }
    ph.x += (ph.tx - ph.x) * Math.min(1, dt * 1.5); ph.z += (ph.tz - ph.z) * Math.min(1, dt * 1.5);
    const g = ph.g, src = e.inner.parent;
    g.position.set(ph.x + .02 * Math.sin(t * 7.3), 0, ph.z + .02 * Math.sin(t * 6.1)); g.rotation.copy(e.inner.rotation);
    const pop = Math.min(1, (t - (ph.jump || 0)) / .25), fl = (.75 + .25 * Math.sin(t * 23) * Math.sin(t * 3.1)) * pop;
    ph.mats[0].opacity = .085 * fl; ph.mats[1].opacity = .45 * fl;
    g.visible = src.visible;
  }
}

/* ------------------------------------------------------------ streaks: where a fast thing has just been
   Called after the blow's pose. Each streak is the band two points on a part sweep through over the last tenth of
   a second, bright only while it moves fast: a katana's arc, a monk's fist. Sampled in the world, drawn added. */
const NS = 9;
export function heroStreaks(e, t) {
  const p = e.parts; if (!p.streaks) return;
  const par = e.group;   // kept inside the figure (so it goes when the figure is rebuilt), its points converted from the world
  const dt = t - (e.strT ?? t); e.strT = t;
  for (const s of p.streaks) {
    if (!s.mesh) {
      const g = new THREE.BufferGeometry(), pos = new Float32Array(NS * 2 * 3), col = new Float32Array(NS * 2 * 3), idx = [];
      for (let i = 0; i < NS - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setIndex(idx);
      s.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      s.mesh.frustumCulled = false; s.mesh.renderOrder = 7; s.hist = []; s.A = new THREE.Vector3(...s.a); s.B = new THREE.Vector3(...s.b);
    }
    if (s.mesh.parent !== par) par.add(s.mesh);
    s.obj.updateWorldMatrix(true, false);
    const A = s.A.clone().applyMatrix4(s.obj.matrixWorld), Bp = s.B.clone().applyMatrix4(s.obj.matrixWorld);
    const last = s.hist[0], sp = last && dt > 0 ? Bp.distanceTo(last.b) / dt : 0;
    const k = e.posed ? smooth(s.blade ? 2.2 : 1.6, s.blade ? 6 : 4, sp) : 0;   // only in a blow: walking with it is no streak
    if (dt > 0 || !last) s.hist.unshift({ a: A, b: Bp, k, t });
    if (s.hist.length > NS) s.hist.length = NS;
    if (Math.hypot(A.x - (last?.a.x ?? A.x), A.z - (last?.a.z ?? A.z)) > 1.2) s.hist.length = 1;   // moved a square at once: no streak across it
    par.updateWorldMatrix(true, false);
    const inv = (s.inv ||= new THREE.Matrix4()).copy(par.matrixWorld).invert(), P = s.mesh.geometry.attributes.position, Cc = s.mesh.geometry.attributes.color, v = new THREE.Vector3();
    let any = false;
    for (let i = 0; i < NS; i++) {
      const h = s.hist[Math.min(i, s.hist.length - 1)], age = t - h.t, f = i < s.hist.length ? h.k * Math.max(0, 1 - age / (s.life || .11)) * (1 - i / NS) : 0;
      if (f > .01) any = true;
      v.copy(h.a).applyMatrix4(inv); P.setXYZ(i * 2, v.x, v.y, v.z);
      v.copy(h.b).applyMatrix4(inv); P.setXYZ(i * 2 + 1, v.x, v.y, v.z);
      Cc.setXYZ(i * 2, s.col[0] * f * .35, s.col[1] * f * .35, s.col[2] * f * .35); Cc.setXYZ(i * 2 + 1, s.col[0] * f, s.col[1] * f, s.col[2] * f);
    }
    P.needsUpdate = true; Cc.needsUpdate = true; s.mesh.visible = any && e.group.visible;
  }
}
