// The hero, dressed in what they're wearing.
//
// What the hero wears and wields comes from the inventory lines NetHack already shows you:
// "an uncursed +0 leather armor (being worn)", "a blessed +1 long sword (weapon in hand)". So
// the picture knows exactly what you know. An unidentified "tattered cape" is drawn as a
// tattered cape, and it only looks like a cloak of protection once the game calls it one.
// (Monsters stay ungeared: the map doesn't say what they carry.)
//
// Models are by kind, not by item: a family of body armour, a type of helmet, a weapon family.

import { mantle, followCloak } from "./cloak.js";
import { Lash } from "./lash.js";
import { dressRole, roleIdle } from "./roles.js";
import { heroState, noStep } from "./states.js";
import { edgeOf, faceOf } from "./glint.js";

import * as THREE from "./three.js";
const PI = Math.PI;
const UP = new THREE.Vector3(0, 1, 0);

// ------------------------------------------------------------ reading the inventory
const WORN = /\((being worn|being donned|being doffed|embedded in your skin)/;
const WIELD = /\((weapon in (right |left )?hands?|wielded\)|wielded in (right|left)|tethered to)/;

function slotOf(t) {
  if (/\b(round)?shield\b/.test(t)) return "shield";   // "dwarvish roundshield" is one word
  if (/\b(cloak|cape|cope|piece of cloth|pall|mantelet|robe|smock|apron|mummy wrapping)\b/.test(t)) return "cloak";
  if (/\b(helm|helmet|hat|cap|fedora|cornuthaum|dented pot|kabuto)\b/.test(t)) return "helm";
  if (/\b(gloves|gauntlets|yugake)\b/.test(t)) return "gloves";
  if (/\b(boots|shoes|jackboots)\b/.test(t)) return "boots";
  if (/\bshirt\b/.test(t)) return "shirt";
  if (/\b(mail|armor|armour|mithril-coat|jacket|scales|tanko|dou)\b/.test(t)) return "suit";
  if (/\bamulet\b/.test(t)) return "amulet";
  if (/\b(blindfold|towel)\b/.test(t)) return "blind";
  if (/\blenses\b/.test(t)) return "lenses";
  return null;
}
/* the object's own name, without its count, curse state, enchantment and the bracketed state */
const nameOf = (t) => t.replace(/^[a-z$#] - /, "").replace(/\s*\(.*$/, "").replace(/^(an?|the|\d+)\s+/i, "").replace(/\b(uncursed|cursed|blessed|greased|rusty|very|thoroughly|corroded|burnt|rotted|fireproof|rustproof|erodeproof|partly eaten)\s+/gi, "").replace(/[+-]\d+\s+/, "").trim();

/* the weapon artifacts, by the name NetHack gives them ("long sword named Excalibur", or once known, "Excalibur").
   You can't give an ordinary weapon one of these names (it slips), so the name is enough. */
const ARTI = /(^|named )(excalibur|stormbringer|mjollnir|cleaver|grimtooth|orcrist|sting|magicbane|frost brand|fire brand|dragonbane|demonbane|werebane|grayswandir|giantslayer|ogresmasher|trollsbane|vorpal blade|snickersnee|sunsword|the staff of aesculapius|staff of aesculapius|the longbow of diana|longbow of diana|the tsurugi of muramasa|tsurugi of muramasa|the sceptre of might|sceptre of might)\b/;
/* Fully identified, an artifact goes by its own name alone ("the blessed +0 Excalibur"), which says nothing of
   what it is. Swap in the object it's made from (artilist.h) before reading the slot and the weapon family.
   Not after "named " (the name is already beside the object) or "pole " (a voulge, unidentified, is a "pole cleaver"). */
const ARTI_BASE = {
  "excalibur": "long sword", "stormbringer": "runesword", "mjollnir": "war hammer", "cleaver": "battle-axe", "grimtooth": "orcish dagger",
  "orcrist": "elven broadsword", "sting": "elven dagger", "magicbane": "athame", "frost brand": "long sword", "fire brand": "long sword",
  "dragonbane": "broadsword", "demonbane": "silver mace", "werebane": "silver saber", "grayswandir": "silver saber", "giantslayer": "long sword",
  "ogresmasher": "war hammer", "trollsbane": "morning star", "vorpal blade": "long sword", "snickersnee": "katana", "sunsword": "long sword",
  "sceptre of might": "mace", "staff of aesculapius": "quarterstaff", "longbow of diana": "bow", "tsurugi of muramasa": "tsurugi",
  "mitre of holiness": "helm of brilliance", "eyes of the overworld": "pair of lenses", "eye of the aethiopica": "amulet of esp",
};
const ARTI_NAME = new RegExp("(?<!named |pole )\\b(the )?(" + Object.keys(ARTI_BASE).join("|") + ")\\b");
const unArtifact = (t) => t.replace(ARTI_NAME, (m, the, a) => ARTI_BASE[a]);

/* the gear from perm_invent's lines (the inventory menu's items) */
export function parseGear(items) {
  const g = {};
  for (const it of items || []) {
    const told = (it.text || "").toLowerCase(); if (!told) continue;
    const raw = unArtifact(told);
    if (WORN.test(raw)) { const s = slotOf(raw); if (s && !g[s]) g[s] = nameOf(raw); }
    if (WIELD.test(raw)) {
      const n = nameOf(raw), glow = /glowing/.test(raw), two = /weapon in hands/.test(raw), art = ARTI.test(nameOf(told));
      if (/wielded in left/.test(raw) || g.wep) { if (!g.off) g.off = { n, glow, art }; } else g.wep = { n, glow, two, art };
    }
    if (/\(in quiver\)/.test(raw) && /\b(arrows?|bolts?|ya)\b/.test(raw)) g.quiver = true;
    // tools and spare arms you carry, which show on the body (roles.js)
    if (!WIELD.test(raw)) {
      if (/\b(pick-axe|dwarvish mattock)\b/.test(raw)) g.pick = true;
      if (/\bstethoscope\b/.test(raw)) g.steth = true;
      if (/\bexpensive camera\b/.test(raw)) g.camera = true;
      if (/\b(bow|yumi|crossbow)\b/.test(raw) && !/\b(arrows?|bolts?)\b/.test(raw)) g.bow = nameOf(raw);
      if (/\b(daggers|knives|athames)\b/.test(raw) || /\(in quiver\)/.test(raw) && /\b(dagger|knife)\b/.test(raw)) g.daggers = true;
    }
  }
  return g;
}
export const gearKey = (g, lamp) => JSON.stringify(g) + (lamp ? "L" : "");

// ------------------------------------------------------------ families
export function weaponKind(n) {
  const r = [
    [/unicorn horn/, "horn"], [/crossbow bolt/, "pebble"], [/rubber hose/, "hose"], [/grappling hook/, "grapnel"], [/pick-axe|mattock|broad pick/, "pick"], [/crossbow/, "crossbow"], [/\bbow\b|yumi/, "bow"],
    [/\bsling\b/, "sling"], [/whip/, "whip"], [/\blance\b/, "lance"], [/trident/, "trident"], [/spear|javelin/, "spear"],
    [/naginata|polearm|poleaxe|halberd|glaive|bardiche|voulge|spetum|ranseur|partisan|guisarme|bec de corbin|lucern|fauchard|pole cleaver|pole[- ]sickle|pruning hook|\bfork\b/, "polearm"],
    [/quarterstaff|\bstaff\b|^bo$/, "staff"], [/battle-axe|double-headed axe/, "axe2"], [/\baxe\b/, "axe"], [/flail|nunchaku/, "flail"],
    [/morning star/, "mstar"], [/\bmace\b/, "mace"], [/hammer|mallet/, "hammer"], [/club|aklys/, "club"],
    [/dagger|knife|stiletto|athame|scalpel|crysknife|shito|worm tooth/, "dagger"], [/two-handed sword|tsurugi|claymore/, "great"],
    [/scimitar|saber|sabre|katana|samurai sword|curved sword/, "curved"], [/short sword|wakizashi/, "short"],
    [/sword|ninja-to|broadsword/, "long"], [/boomerang/, "boomerang"], [/corpse/, "corpse"],
    [/arrows?\b|bolts?\b|\bya\b|darts?\b|shuriken|throwing star|rocks?\b|stones?\b|gems?\b|flint/, "pebble"],
  ];
  for (const [re, k] of r) if (re.test(n)) return k;
  return "thing";
}
export const metalOf = (n) => /silver/.test(n) ? "#d5d9dc" : /crude|orcish/.test(n) ? "#6a6560" : /runed|elven/.test(n) ? "#b6b8aa" : /bronze/.test(n) ? "#9c7a45" : /crystal|glass/.test(n) ? "#cfe0e6" : "#a9afb2";
const DRAGON = { gray: "#6a6a66", gold: "#a08440", silver: "#b8bcc0", shimmering: "#4f8f90", red: "#7a2e26", white: "#b9b6ac", orange: "#8c5a2a", black: "#1e1d1f", blue: "#2f3f78", green: "#2f5a2e", yellow: "#9a8a3a" };
const CLOAKS = ["#4a3c34", "#2b2230", "#4b3d26", "#3e4438", "#3d3529", "#4a3a2a", "#2f3a3c", "#3b3440"];
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

// ------------------------------------------------------------ the body
/* k is bodies.js's kit (part, mat, limb...); gear from parseGear; lamp: the hero carries a lamp */
export function buildHero(k, gear, lamp) { return buildPeg(k, gear, lamp); }

// ------------------------------------------------------------ the hooded wanderer
// The first hero's shape, kept: a hooded cone with a big head, the size of a square, and the lamp
// held out. Gear goes onto that shape in layers, like dressing a peg doll: armour is a shell on the
// upper cone, a cloak an open cone over it, a helmet takes the hood's place. A big head and a simple
// body are what make a helmet, a shield or a weapon read at forty pixels.
const PEG = { H: .68, R0: .23, Rt: .05, headY: .8, hr: .125 };
const rAt = (y) => PEG.R0 - (PEG.R0 - PEG.Rt) * y / PEG.H;   // the cone's radius at height y
/* the Tourist's shirt: a red aloha print, cream hibiscus and dark leaves, the motifs big enough to survive
   the pixels. Painted once and shared; it wraps around the body cone seamlessly. */
let ALOHA = null;
function alohaPrint() {
  if (ALOHA) return ALOHA;
  const W = 256, Hc = 128, c = document.createElement("canvas"); c.width = W; c.height = Hc;
  const g = c.getContext("2d");
  g.fillStyle = "#c0332a"; g.fillRect(0, 0, W, Hc);
  const wrap = (f) => { for (const dx of [-W, 0, W]) f(dx); };
  const leaf = (x, y, a, L) => wrap((dx) => {
    g.save(); g.translate(x + dx, y); g.rotate(a);
    g.fillStyle = "#1f4a32"; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(L * .5, -L * .32, L, 0); g.quadraticCurveTo(L * .5, L * .32, 0, 0); g.fill();
    g.strokeStyle = "#b3362a"; g.lineWidth = 1.5; for (let i = 1; i < 5; i++) { const u = i / 5 * L; g.beginPath(); g.moveTo(u, 0); g.lineTo(u + L * .08, -L * .2 * (1 - i / 6)); g.moveTo(u, 0); g.lineTo(u + L * .08, L * .2 * (1 - i / 6)); g.stroke(); }
    g.restore();
  });
  const flower = (x, y, r, a) => wrap((dx) => {
    g.save(); g.translate(x + dx, y); g.rotate(a);
    g.fillStyle = "#fff8e6";
    for (let i = 0; i < 5; i++) { g.rotate(PI * 2 / 5); g.beginPath(); g.ellipse(r * .55, 0, r * .55, r * .4, 0, 0, PI * 2); g.fill(); }
    g.fillStyle = "#d9a23a"; g.beginPath(); g.arc(0, 0, r * .22, 0, PI * 2); g.fill();
    g.strokeStyle = "#d9a23a"; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(r * .75, -r * .2); g.stroke();
    g.restore();
  });
  for (const [x, y, a, L] of [[10, 30, -.6, 46], [70, 100, 2.4, 50], [120, 20, .3, 44], [180, 70, -2.2, 48], [230, 110, -.9, 40], [40, 75, 1.2, 38], [150, 115, -.2, 36], [210, 18, 2.8, 42]]) leaf(x, y, a, L);
  for (const [x, y, r, a] of [[36, 46, 19, .2], [100, 82, 22, 1.1], [158, 36, 20, 2.0], [214, 88, 21, .6], [86, 14, 14, 2.6], [190, 124, 15, 1.7], [12, 108, 15, .9]]) flower(x, y, r * 1.15, a);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return ALOHA = t;
}

/* your own wool and hair: dyed from the character's name, so each new hero comes out in a colour of their own */
const WOOLS = ["#3f382f", "#4a3a2a", "#3b4434", "#2f3a46", "#4a2e2e", "#3d3348", "#4b4430", "#2e3d3c", "#45362f", "#353a2c"];
const HAIRS = ["#2a2017", "#4a3220", "#6b4426", "#1a1614", "#8a6a3e", "#7a3a22", "#5c5650"];
/* a race's proportions: the same doll, from another box. [width, height, depth, head size] */
const RACE = { human: [1, 1, 1, 1], elf: [.9, 1.1, .9, .93], dwarf: [1.18, .8, 1.12, 1], gnome: [.86, .78, .86, 1.07], orc: [1.08, .95, 1.06, 1.03] };

/* the hood: a cowl drawn round the face, open at the front, its rim rolled; the face sits back in its dark */
let COWL = null;
function cowlGeo(hr) {
  if (COWL && COWL.hr === hr) return COWL.geo;
  const prof = [[.02, -1.04], [.5, -.9], [.85, -.58], [1.05, -.12], [1.07, .22], [1.0, .52], [.9, .76], [.82, .9], [.75, .88], [.72, .72]];
  const geo = new THREE.LatheGeometry(prof.map(([r, a]) => new THREE.Vector2(r * hr, a * hr)), 16);   // (at 10 sides its flat faces cut in far enough for the dark inside to show through them, a band across the side and back of the head)
  geo.rotateX(PI / 2);   // the lathe's axis turned to face forward
  COWL = { hr, geo }; return geo;
}

function buildPeg(k, gear, lamp) {
  const { part, Sp, Cy, Co, B, mat, grp, inner, parts } = k;
  const g = gear || {}, { H, headY, hr } = PEG, role = g.role || null;
  const seed = g.name ? hashStr(g.name) : 0, wool = WOOLS[seed % WOOLS.length], hairCol = HAIRS[(seed >>> 8) % HAIRS.length];
  const race = RACE[g.race] ? g.race : "human", male = g.gender === "male", female = g.gender === "female";
  parts.peg = true;
  const metal = (c, o) => mat(c, Object.assign({ metalness: .42, roughness: .4 }, o || {}));
  const suit = g.suit || "", cloak = g.cloak || "", helm = g.helm || "";
  const robe = /\brobe\b/.test(cloak), cloakM = cloak ? mat(robe && role === "Monk" ? "#7a4a1c" : cloakCol(cloak), Object.assign({ side: THREE.DoubleSide }, /oilskin|slippery/.test(cloak) ? { roughness: .18, metalness: .15 } : {})) : null;
  // the garment underneath: the first hero's dun cloth, a robe, or the shirt when nothing hides it
  const shirtShows = g.shirt && !suit && !cloak;
  const aloha = shirtShows && /hawaiian/.test(g.shirt);
  const cloth = robe ? cloakM : shirtShows ? (aloha ? mat("#ffffff", { map: alohaPrint() }) : mat("#bdb8ab")) : mat(wool);

  // ---- the body: one cone, breathing
  const body = parts.torso = grp(inner, 0, 0, 0);
  if (shirtShows) {
    /* a shirt on its own is a shirt, not a robe: it ends at the hips, with legs below. The Tourist's are bare
       under khaki shorts, in white socks; anyone else's are in trousers */
    const hem = .27, tour = aloha || role === "Tourist";
    part(Cy(rAt(H), rAt(hem) * .9, H - hem, 8), cloth, 0, (H + hem) / 2, 0, body);
    const pants = mat(tour ? "#b39f72" : "#3a332b", { roughness: .85 }), skin = mat("#7a6656", { roughness: .8 }), sock = mat("#e6e2d6");
    // jointed: a thigh from the hip, a shin from the knee; pegIdle bends them so the ankle stays over the foot
    parts.legs2 = [];
    for (const sd of [-1, 1]) {
      const th = grp(inner, sd * .08, .31, .05), kn = grp(th, 0, -.14, 0);
      k.limb(th, [0, 0, 0], [0, -.14, 0], tour ? .03 : .04, tour ? .028 : .034, tour ? skin : pants, 6);
      if (tour) part(Cy(.056, .062, .11, 7), pants, -sd * .008, -.045, 0, th);   // the shorts, flapping with the thigh
      k.limb(kn, [0, 0, 0], [0, -.15, 0], tour ? .028 : .033, .026, tour ? skin : pants, 6);
      if (tour) part(Cy(.031, .031, .06, 6), sock, 0, -.12, 0, kn);
      th.userData.knee = kn; parts.legs2.push(th);
    }
  } else part(clothCone(seed, female, robe), cloth, 0, 0, 0, body);
  // the cone's tip is hidden in the head, so its true height runs past the shoulders
  if (aloha) {   // deadpan: the only flowers this deep are on your shirt. An open collar, and the buttons down the front
    const cm = mat("#ffffff", { map: alohaPrint(), side: THREE.DoubleSide });
    for (const sd of [-1, 1]) { const c = part(B(.075, .055, .008), cm, sd * .04, .615, rAt(.615) - .005, body); c.rotation.set(-.55, 0, sd * .62); }
    const bm = mat("#e9dcc0", { roughness: .5 });
    for (const y of [.5, .4, .3, .2]) part(Sp(.008, 4, 3), bm, 0, y, rAt(y) + .002, body);
  }
  if (robe) {   // a rope belt
    const t = part(k.To(rAt(.4) + .006, .011, 4, 12), mat("#8a7a5a"), 0, .4, 0, body); t.rotation.x = PI / 2;
  }
  pegSuit(k, body, suit, metal);
  if (/apron|smock/.test(cloak)) { const a = part(B(.2, .4, .012), cloakM, 0, .3, rAt(.3) + .005, body); a.rotation.x = -Math.atan((PEG.R0 - PEG.Rt) / H); }
  if (/mummy/.test(cloak)) for (let q = 0; q < 7; q++) { const y = .08 + q * .085, w = part(Cy(rAt(y + .03) + .008, rAt(y - .03) + .008, .045, 8, 1, true), cloakM, 0, y, 0, body); w.rotation.z = q % 2 ? .1 : -.1; }
  if (g.amulet) { part(Cy(.003, .003, .1, 3), metal("#8a7a50"), 0, .62, .045, body).rotation.x = .5; part(Sp(.022, 6, 4), metal("#b9a46a"), 0, .57, rAt(.57) + .02, body); }
  if (g.quiver) {
    const q = part(Cy(.04, .034, .3, 6), mat("#4b3726"), .06, .48, -rAt(.48) - .03, body); q.rotation.z = -.4;
    const fm = mat("#9a9384");
    for (const dx of [-.014, .012, 0]) part(Co(.014, .06, 3), fm, .13 + dx, .66, -rAt(.48) - .03 + dx, body).rotation.z = -.4;
  }

  // ---- feet, peeping from under the hem: boots, or wrapped feet
  const boots = g.boots || "", bootM = /hard shoes|iron shoes/.test(boots) ? metal("#5c5f61") : mat(boots ? (/jungle|mud|hiking/.test(boots) ? "#3b3326" : "#2a221c") : "#241e19", { roughness: .7 });
  parts.feet = [];
  for (const sd of [-1, 1]) {
    const f = grp(inner, sd * .085, 0, .02);
    part(Sp(.05, 6, 4), bootM, 0, .022, .1, f).scale.set(.85, .55, 1.3);
    if (/jackboots|high boots|riding|combat|kicking|elven/.test(boots)) part(Cy(.04, .045, .1, 6), bootM, 0, .07, .07, f);
    parts.feet.push(f);
  }

  // ---- the head: the hood, or a helmet over a face in shadow
  const hd = parts.head = grp(inner, 0, headY, 0);
  let helmEyes = null;   // (a visor moves them to its slit)
  const hoodUp = !helm && !/Samurai|Wizard|Tourist|Barbarian|Caveman|Monk/.test(role || ""), furHood = hoodUp && role === "Valkyrie", roundHood = hoodUp && /Healer|Priest/.test(role || ""), hoodM = cloak && !robe && /hooded|pall|opera|cloak of|cape|tattered/.test(cloak) ? cloakM : robe ? cloakM : mat(wool, { side: THREE.DoubleSide });
  const shade = mat("#120f0d", { roughness: 1 });
  if (hoodUp) {
    // a cowl open at the front, its brow a little over the face; inside it, the dark the eyes look out of
    const cw = part(cowlGeo(hr), hoodM, 0, 0, -hr * .04, hd); cw.rotation.x = .1; cw.scale.set(.97, 1.03, 1);
    part(Sp(hr * .8, 8, 6), shade, 0, -hr * .04, -hr * .12, hd);
    part(Sp(hr * .86, 10, 7), shade, 0, -hr * .12, hr * .38, hd).scale.set(.94, 1.03, .5);   // the dark fills the whole opening, chin to brow: nothing below shows through
    if (furHood) {
      /* the Valkyrie's: a northern hood, rounded, no point, its opening trimmed with a thick ruff of pale fur that
         stands round the face; her braids come out from under it (roles.js). Not a helmet: she starts with none,
         and a helmet on the screen would say she wears one */
      /* a pelt, not a ring: a thick roll round the opening, every point of it pushed about, and tufts of
         guard hair standing out of it at odd angles, so its edge is ragged against the dark */
      const fur = mat("#6a6152", { roughness: 1 }), rg = new THREE.TorusGeometry(hr * .84, hr * .22, 4, 15).toNonIndexed(), rp = rg.attributes.position;
      const hsh = (x, y, z) => { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); };   // the same push for the same point, so the faces stay closed
      for (let v = 0; v < rp.count; v++) {
        const x = rp.getX(v), y = rp.getY(v), z = rp.getZ(v), n = hsh(Math.round(x * 1e3), Math.round(y * 1e3), Math.round(z * 1e3)) - .5;
        const l = Math.hypot(x, y) || 1, cx = x / l * hr * .84, cy = y / l * hr * .84, kk = 1 + 1.1 * n;   // pushed out from the roll's own core
        rp.setXYZ(v, cx + (x - cx) * kk, cy + (y - cy) * kk, z * kk);
      }
      rg.computeVertexNormals();
      part(rg, fur, 0, 0, hr * .84, cw).scale.set(1, 1, .8);
      for (let q = 0; q < 11; q++) {
        const a = q / 11 * PI * 2 + .3 * Math.sin(q * 3.1), rr = hr * 1.02, tf = part(Co(hr * .09, hr * (.26 + .12 * Math.abs(Math.sin(q * 2.3))), 3), fur, Math.cos(a) * rr, Math.sin(a) * rr, hr * .86, cw);
        tf.quaternion.setFromUnitVectors(UP, new THREE.Vector3(Math.cos(a), Math.sin(a), .5 + .3 * Math.sin(q * 1.7)).normalize());
      }
    } else if (roundHood) {
      /* a monastic cowl, the Healer's and the Priest's: no point, its cloth gathered soft at the back of the head and
         falling onto the shoulders. The Healer's opening is edged in pale linen */
      part(Sp(hr * .66, 9, 6), hoodM, 0, hr * .02, -hr * .62, hd).scale.set(1.05, .9, .8);
      part(Sp(hr * .5, 9, 6), hoodM, 0, -hr * .55, -hr * .7, hd).scale.set(1.25, .8, .7);
      if (role === "Healer") { const t = part(k.To(hr * .8, hr * .045, 4, 16), mat("#8f8576", { roughness: .9 }), 0, -hr * .04, hr * .78, hd); t.scale.set(1, 1.14, 1); t.rotation.x = -.1; }
    } else {
      const tip = parts.hoodTip = grp(hd, 0, hr * .55, -hr * .55);   // the point of the hood, flopping back (a gnome's is tall)
      /* a gnome's stands tall; anyone else's is a liripipe, lying down the back of the hood (seen from behind, a
         short one standing back read as ears) */
      const gn = race === "gnome", low = role === "Rogue" || role === "Ranger";
      const tl = hr * (gn ? 2.6 : low ? 1.25 : 1.75);
      const c = part(Co(hr * (gn ? .62 : .5), tl, 8), hoodM, 0, tl * .4, 0, tip); c.rotation.x = 0;
      tip.position.set(0, hr * (gn ? .55 : .42), -hr * (gn ? .55 : .72));
      tip.rotation.x = gn ? -.75 : low ? -2.2 : -1.95; tip.userData.rx = tip.rotation.x;
    }
  } else {
    part(Sp(hr, 8, 6), shade, 0, 0, 0, hd);
    if (role !== "Tourist") { const col = part(k.To(hr * .62, hr * .22, 5, 10), hoodM, 0, -hr * 1.02, -hr * .1, hd); col.rotation.x = PI / 2 + .25; }   // the hood, down (a tourist never had one)
    if (helm) helmEyes = buildHelm(k, hd, helm, hr, metal);
  }
  // two points of light in the dark of the face: white, like the @ on the map
  /* in a hood, set back inside it. Bare-headed (or under a hat), higher on the face, under a brow of shadow:
     seen from the game's camera, eyes at the middle of a dark ball read as being at the chin */
  const bare = !hoodUp && !helm;
  if (!g.blind) k.eyesOn(hd, "#e9e4d6", hr * .3, helmEyes ? helmEyes.y : bare ? hr * .14 : -hr * .04, helmEyes ? helmEyes.z : hoodUp ? hr * .7 : bare ? hr * 1.0 : hr * 1.06, hr * .1, .85);
  if (bare) { const br = part(new THREE.SphereGeometry(hr * 1.035, 10, 4, PI * .18, PI * .64, PI * .26, PI * .14), mat("#070605", { roughness: 1 }), 0, 0, 0, hd); br.userData.brow = true; }
  else part(Cy(hr * 1.05, hr * 1.05, hr * .3, 8, 1, true), mat(/towel/.test(g.blind) ? "#8a8478" : "#1b1816"), 0, 0, 0, hd);
  if (g.lenses) for (const sd of [-1, 1]) part(k.To(hr * .2, hr * .04, 4, 10), metal("#8a8f92"), sd * hr * .3, -hr * .02, hr * .9, hd);

  // ---- a cloak: an open cone over the shoulders, longer behind than in front
  if (cloak && !robe && !/apron|smock|mummy/.test(cloak)) mantle(k, cloak, cloakM, metal);

  // ---- arms: short, from the shoulders, jointed at the elbow, mittened
  const shY = .56, shX = male ? .097 : female ? .078 : .085;   // a man's shoulders a little broader, a woman's a little narrower
  const armSleeve = !robe && /mail|plate|tanko|dou|mithril|dragon|leather|jacket|studded/.test(suit);
  const sleeve = robe ? cloakM : /mail|plate|tanko|dou|mithril|dragon/.test(suit) ? (/dragon/.test(suit) ? mat(dragonCol(suit), { roughness: .5, metalness: .2 }) : metal(metalOf(suit), { roughness: .5 })) : /leather|jacket|studded/.test(suit) ? mat("#5b4630", { roughness: .7 }) : cloakM && !/apron|smock|mummy/.test(cloak) ? cloakM : cloth;
  const handM = g.gloves ? (/gauntlets/.test(g.gloves) ? mat("#4f4a44", { metalness: .3 }) : mat("#4a3a2a", { roughness: .7 })) : mat("#5e5246");
  /* An upper arm and a forearm meeting at an elbow that always bends the way an elbow does: down, back and a
     little out, so a lamp held out is held from a lowered elbow rather than on a stiff rod, and an arm at rest
     hangs with a soft crook. The hand stays exactly where it was (weapons, shields and the lamp hang off that
     point); only the path to it bends. Thick at the shoulder, thinner to the wrist, a cuff, a mitten with a thumb.
     A free hand's forearm (parts.fores) lags behind the swing as you walk (pegIdle). */
  const arm = (sd, hand, bendTo) => {
    const am = grp(inner, sd * shX, shY, 0), Hn = [hand[0] - sd * shX, hand[1] - shY, hand[2]];
    const S = new THREE.Vector3(), Hv = new THREE.Vector3(...Hn), L = Hv.length(), dir = Hv.clone().normalize();
    const bend = bendTo ? new THREE.Vector3(...bendTo) : new THREE.Vector3(sd * .6, -1, -.9); bend.addScaledVector(dir, -bend.dot(dir)).normalize();   // (back as much as down: from above, a dropped elbow alone doesn't show)
    const E = S.clone().lerp(Hv, .42).addScaledVector(bend, L * .42);
    /* sleeves, not tubes: full at the shoulder, easing in at the elbow; cloth opens into a bell at the wrist with
       the hand coming out of it, armour and leather close round it at a cuff */
    const r0 = .041, rE = .033, rW = .026, bell = !armSleeve;
    const prof = (pairs) => pairs.map(([t, r]) => new THREE.Vector2(r, t));
    const seg = (par, b, pr) => { const d = new THREE.Vector3(...b), L = d.length() || 1e-3, geo = new THREE.LatheGeometry(prof(pr).map((v) => new THREE.Vector2(v.x, v.y * L)), 9);
      const me = part(geo, sleeve, 0, 0, 0, par); me.quaternion.setFromUnitVectors(UP, d.normalize()); return me; };
    seg(am, E.toArray(), [[-.02, r0 * .2], [0, r0 * .9], [.18, r0 * 1.04], [.55, r0 * .97], [1, rE * 1.02], [1.06, rE * .5]]);
    part(Sp(r0 * .98, 9, 6), sleeve, 0, 0, 0, am);   // the shoulder, rounded into the body
    const fore = grp(am, E.x, E.y, E.z), Hf = Hv.clone().sub(E);
    part(Sp(rE * 1.06, 9, 6), sleeve, 0, 0, 0, fore);   // the elbow
    const fd = Hf.clone().normalize(), fl = Hf.length(), endT = 1 - .014 / fl;
    seg(fore, Hf.clone().multiplyScalar(endT).toArray(), bell
      ? [[0, rE], [.45, rE * .94], [.78, rW * 1.32], [1, rW * 1.75], [1.001, rW * .95]]
      : [[0, rE], [.6, rE * .9], [.92, rW * 1.02], [1, rW * 1.25], [1.001, rW * .9]]);
    const hr_ = g.gloves ? .04 : .036, hm = part(Sp(hr_, 7, 5), handM, ...Hf.toArray(), fore);   // a mitten, longer than wide, along the forearm
    hm.quaternion.setFromUnitVectors(UP, fd); hm.scale.set(.88, 1.12, .82);
    const th = part(Sp(hr_ * .42, 5, 4), handM, 0, 0, 0, fore);   // the thumb, on the side toward the body and up
    th.position.copy(Hf).addScaledVector(new THREE.Vector3(-sd, .6, .4).normalize(), hr_ * .82);
    (parts.hands ||= []).push(hm);
    (parts.fores ||= []).push(fore);
    am.userData.rx = 0; return { am, hand: Hn, fore };
  };
  const wep = g.wep, wk = wep ? weaponKind(wep.n) : null, two = !!(wep && wep.two), shield = g.shield, off = g.off;
  const TG = two && !shield && !off ? twoGrip(wk) : null;
  const R = TG ? arm(-1, TG.hand) : wep ? arm(-1, [-.21, .4, .14]) : arm(-1, [-.2, .33, .03]);
  if (wep) {
    const w = buildWeapon(k, R.am, wk, wep, metal); w.position.set(...R.hand); w.scale.setScalar(1.45); parts.weapon = w; parts.lash = w.userData.lash || null;
    if (TG) w.rotation.set(TG.rx, 0, TG.rz);
    w.userData.rx0 = w.rotation.x; w.userData.rz0 = w.rotation.z;   // its rest, which the idle sway, the blows and the shoulder rest come back to
  }
  let L, pivotAt;
  if (shield) { L = arm(1, [.21, .42, .13]); const sg = buildShield(k, L.am, shield, L.hand, metal); }
  else if (off) { L = arm(1, [.21, .4, .14]); const w = buildWeapon(k, L.am, weaponKind(off.n), off, metal); w.position.set(...L.hand); w.scale.setScalar(1.45); }
  else if (TG) {
    /* the other hand on the grip too: the arm is built reaching to where the grip is at rest, then hung from a
       shoulder of its own that turns it after the grip wherever the blow or the idle takes it (twoHands) */
    const w = parts.weapon, at = new THREE.Vector3(0, TG.u0 * w.scale.y, 0).applyEuler(w.rotation).add(w.position).add(R.am.position);
    L = arm(1, at.toArray(), TG.bend);
    const S = grp(inner, ...L.am.position.toArray()); S.add(L.am); L.am.position.set(0, 0, 0);
    const d = at.clone().sub(S.position), len = d.length(), d0 = d.clone().normalize();
    /* let go (the blade up on the shoulder), the hand goes to the hip, the elbow out: the arm turned whole, so the
       point it reaches is on the body's side where the hand just sinks into the cloth, as far down as the arm is long */
    const E = L.fore.position.clone(), e0 = E.addScaledVector(d0, -E.dot(d0)).normalize();
    let hip = null, hd = 1e9;
    for (let y = .12; y <= .5; y += .005) {
      const r = rAt(y) - .004, P = new THREE.Vector3(r * Math.cos(.32), y, r * Math.sin(.32)), dd = Math.abs(P.distanceTo(S.position) - len);
      if (dd < hd) { hd = dd; hip = P; }
    }
    const d1 = hip.sub(S.position).normalize(), e1 = new THREE.Vector3(1, .15, -.4); e1.addScaledVector(d1, -e1.dot(d1)).normalize();
    const frame = (dv, ev) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(dv, ev, new THREE.Vector3().crossVectors(dv, ev)));
    parts.grip = { u: TG.u, u0: TG.u0, dir: d0, len, hipQ: frame(d1, e1).multiply(frame(d0, e0).invert()) };
    L = { am: S };
  }
  else if (lamp) { L = arm(1, [.25, .55, .12]); pivotAt = [.25, .53, .12]; }
  else L = arm(1, [.2, .33, .03]);
  parts.arms = [R.am, L.am]; parts.hangs = [!wep, !(shield || off || two || pivotAt)];
  parts.twoHand = two; parts.offWep = !!off;   // for the attack motions (motions.js)
  if (!pivotAt) pivotAt = [.21, .4, .1];   // no free hand: the lamp hangs from the belt
  parts.lampOnBelt = pivotAt[1] < .45;
  buildLamp(k, pivotAt);
  if (parts.lampOnBelt && lamp) part(Cy(.005, .005, .05, 4), metal("#4a3b28"), pivotAt[0], pivotAt[1] - .02, pivotAt[2]);
  parts.kind = "hero";
  dressRole(k, { g, role, body, hd, hr, hoodUp, rAt, metal, wk, two, lean: Math.atan((PEG.R0 - PEG.Rt) / H), weapon: (par, kind, n) => buildWeapon(k, par, kind, { n }, metal) });

  // ---- who you are: your sex in the shoulders and the hem, your race in the doll's proportions and a few marks
  if (male) part(Sp(.1, 8, 5), sleeve, 0, .585, -.005, body).scale.set(1.38, .38, .92);   // a yoke of shoulder under the hood
  // (a woman's hem flares: clothCone)
  const hair = mat(hairCol, { roughness: .7 }), skin = mat("#7a6656", { roughness: .8 });
  if (female && !/Caveman|Valkyrie|Samurai/.test(role || "")) {   // a lock of hair escaping the hood, the hat or the helmet
    if (hoodUp) k.limb(hd, [-hr * .74, hr * .12, hr * .62], [-hr * .84, -hr * .62, hr * .7], hr * .1, hr * .05, hair, 5);
    else k.limb(hd, [-hr * .86, hr * .02, hr * .5], [-hr * .95, -hr * .78, hr * .6], hr * .11, hr * .05, hair, 5);
  }
  if (race === "elf") for (const sd of [-1, 1]) { const e = part(Co(hr * .21, hr * (helm ? .78 : .66), 4), skin, sd * hr * (helm ? 1.12 : hoodUp ? 1.0 : .92), hr * .18, -hr * .02, hd); e.scale.z = .5; e.rotation.set(-.35, 0, -sd * 1.05); }   // ear tips through the hood (or out from under the helmet)
  if (race === "dwarf" && !female) for (const [x, l] of [[-.42, .9], [-.2, 1.2], [0, 1.4], [.2, 1.2], [.42, .9]]) { const b = part(Co(hr * .2, hr * l * 1.3, 4), hair, x * hr, -hr * .62, hr * .84, hd); b.rotation.set(PI + .55, 0, x * .5); }   // a beard spilling out, long enough to show below any brim
  if (race === "orc") { const tusk = mat("#d6cdb8", { roughness: .35 }); tusk.userData.noShade = true; for (const sd of [-1, 1]) { const t = part(Co(hr * .07, hr * .3, 4), tusk, sd * hr * .24, -hr * .36, hoodUp ? hr * .74 : hr * .95, hd); t.rotation.set(-.3, 0, -sd * .2); } parts.raceLean = .08; }
  const [sx, sy, sz, hs] = RACE[race];
  if (sx !== 1 || sy !== 1 || sz !== 1 || hs !== 1) {   // the whole doll scaled, the head kept round and big
    const doll = new THREE.Group(); while (inner.children.length) doll.add(inner.children[0]);
    inner.add(doll); doll.scale.set(sx, sy, sz); hd.scale.set(hs / sx, hs / sy, hs / sz); parts.doll = doll;
  }
}

/* The body cone, as cloth rather than turned wood. The same cone (rAt) where anything sits on it (armour, belts,
   the apron), so nothing else moves, but below the waist it hangs in a few soft folds that deepen toward the hem,
   the hem flares a touch and is lifted in front where the feet step out of it, and it dips where a fold hangs
   lowest. A woman's hem flares more. The folds lie where the wearer's name puts them, like the wool's colour.
   Still flat-shaded and few-sided enough to stay a peg doll at forty pixels. */
const CONES = new Map();
function clothCone(seed, female, robe) {
  const key = (seed % 97) + (female ? "f" : "") + (robe ? "r" : "");
  if (CONES.has(key)) return CONES.get(key);
  const N = 22, ph = (seed % 97) / 97 * PI * 2, top = PEG.H / (1 - PEG.Rt / PEG.R0) * .9;
  const YS = [0, .022, .045, .09, .14, .2, .27, .35, .44, .55, .68, top];
  /* -1..1: out where a fold hangs, in between. Broad folds, and narrower ones between them that start lower */
  const fold = (a, y) => .5 * Math.sin(5 * a + ph) + .3 * Math.sin(3 * a + ph * 1.7) + .28 * Math.sin(9 * a + ph * 2.3) * Math.max(0, 1 - y / .22);
  const pos = [], idx = [];
  YS.forEach((y, j) => {
    const low = Math.max(0, 1 - y / .46), deep = Math.pow(low, 1.6), flare = 1 + (female ? .14 : .05) * Math.max(0, 1 - y / .12);
    const hemK = j === 1 ? 1.025 : 1;   // the turned-up hem: a slight lip just above the edge
    for (let i = 0; i < N; i++) {
      const a = i / N * PI * 2, f = fold(a, y);
      let yy = y, r = Math.max(.004, PEG.R0 - (PEG.R0 - PEG.Rt) * y / PEG.H) * (1 + .095 * deep * f) * flare * hemK;
      if (j === 0) yy = Math.max(.002, .012 - .012 * f + .028 * Math.max(0, Math.cos(a)) ** 3);
      if (j === 1) yy = Math.max(yy, .03 - .012 * f + .028 * Math.max(0, Math.cos(a)) ** 3);   // the hem: lifted in front, dipping under the folds
      if (j === YS.length - 1) r = .006;
      pos.push(Math.sin(a) * r, yy, Math.cos(a) * r);
    }
  });
  for (let j = 0; j < YS.length - 1; j++) for (let i = 0; i < N; i++) {
    const a = j * N + i, b = j * N + (i + 1) % N, c = a + N, d = b + N;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g.computeVertexNormals();
  CONES.set(key, g); return g;
}

/* body armour on the cone: a shell over its upper part, by family */
function pegSuit(k, body, s, metal) {
  if (!s) return;
  const { part, Sp, Cy, Co, B, mat } = k;
  const shell = (m, y0, y1, grow) => part(Cy(rAt(y1) * grow + .012, rAt(y0) * grow + .006, y1 - y0, 8, 1, false), m, 0, (y0 + y1) / 2, 0, body);
  const pauldrons = (m, r) => { for (const sd of [-1, 1]) part(new THREE.SphereGeometry(r, 7, 4, 0, PI * 2, 0, PI / 2), m, sd * .1, .58, 0, body).rotation.z = -sd * .55; };
  const lean = Math.atan((PEG.R0 - PEG.Rt) / PEG.H);
  const onFront = (geo, m, y, a = 0) => { const r = rAt(y) + .012, me = part(geo, m, Math.sin(a) * r, y, Math.cos(a) * r, body); me.rotation.order = "YXZ"; me.rotation.set(-lean, a, 0); return me; };
  if (/dragon/.test(s)) {
    const m = mat(dragonCol(s), { roughness: .45, metalness: .25 });
    shell(m, /scales/.test(s) ? .3 : .12, .64, 1.08); pauldrons(m, .06);
    for (let q = 0; q < 5; q++) { const y = .25 + q * .085, sp = part(Co(.016, .07, 4), m, 0, y, -rAt(y) - .01, body); sp.rotation.x = -1; }   // a ridge down the back
  } else if (/crystal plate/.test(s)) {
    const m = k.clear("#cfe0e6", .55, { roughness: .08, metalness: .1 }); shell(m, .1, .64, 1.1); pauldrons(m, .065);
  } else if (/plate|tanko/.test(s)) {
    const m = metal(/bronze/.test(s) ? "#8a6a3a" : "#8f9396", { roughness: .32 });
    shell(m, .12, .64, 1.1); pauldrons(m, .068);
    onFront(B(.012, .32, .014), m, .38);   // the breastplate's ridge
  } else if (/splint|banded|dou/.test(s)) {
    const m = metal("#7d8083", { roughness: .45 }); shell(m, .14, .64, 1.06); pauldrons(m, .056);
    for (let q = 0; q < 5; q++) { const y = .17 + q * .095; part(Cy(rAt(y + .01) * 1.1 + .01, rAt(y - .01) * 1.1 + .01, .02, 8), m, 0, y, 0, body); }
  } else if (/mithril/.test(s)) {
    shell(metal(/elven/.test(s) ? "#c4c9c2" : "#b8bec4", { roughness: .26, metalness: .8 }), .16, .64, 1.04);
  } else if (/chain|ring|scale/.test(s)) {
    const crude = /crude|orcish/.test(s), m = metal(crude ? "#5f5c57" : "#7c7f80", { roughness: .55 });
    shell(m, .14, .64, 1.05);
    if (/scale/.test(s)) for (let r = 0; r < 4; r++) for (let q = -2; q <= 2; q++) onFront(Sp(.017, 4, 3), m, .22 + r * .1, q * .28).scale.z = .4;
    if (/ring/.test(s)) for (let r = 0; r < 3; r++) for (let q = -1; q <= 1; q++) onFront(k.To(.014, .004, 3, 8), m, .26 + r * .11, q * .3 + (r % 2) * .15);
  } else if (/studded|leather|jacket/.test(s)) {
    const m = mat("#5b4630", { roughness: .7 }), jacket = /jacket/.test(s);
    shell(m, jacket ? .3 : .18, .64, 1.04);
    if (jacket) onFront(B(.008, .26, .01), mat("#2a201a"), .45);
    if (/studded/.test(s)) { const st = metal("#9a9a92"); for (let r = 0; r < 3; r++) for (let q = -1; q <= 1; q++) onFront(Sp(.01, 4, 3), st, .26 + r * .11, q * .32); }
  } else shell(mat("#4a4238"), .2, .64, 1.04);
}


/* the lamp, exactly as before: a cage and a bulb on a pivot the swing physics moves */
function buildLamp(k, at) {
  const { part, Sp, Cy, mat, inner, parts } = k;
  const pivot = k.grp(inner, at[0], at[1], at[2]);
  const lamp = k.grp(pivot, 0, -.14, 0);
  parts.pivot = pivot; parts.swing = { x: 0, z: 0, vx: 0, vz: 0, px: null, pz: null, pvx: 0, pvz: 0 };
  const cage = mat("#4a3b28", { metalness: .5 });
  part(Cy(.035, .045, .03), cage, 0, -.065, 0, lamp).castShadow = false;
  part(Cy(.02, .035, .03), cage, 0, .065, 0, lamp).castShadow = false;
  const bulbMat = new THREE.MeshBasicMaterial({ color: k.C("#ffd08a") });
  lamp.add(new THREE.Mesh(Sp(.05), bulbMat));
  parts.lamp = lamp; parts.bulbMat = bulbMat;
}

const dragonCol = (n) => { for (const c in DRAGON) if (n.includes(c)) return DRAGON[c]; return DRAGON.gray; };
const cloakCol = (n) => /leather/.test(n) ? "#4f3a26" : /robe/.test(n) ? "#4a3424" : /mummy/.test(n) ? "#7f786a" : /oilskin|slippery/.test(n) ? "#2f3a3c" : /apron|smock/.test(n) ? "#8a8273" : CLOAKS[hashStr(n) % CLOAKS.length];

/* a fedora, soft felt: the crown narrows to a pinch at the front and is creased down the middle, the brim is
   snapped down in front, turned up a little behind and at the sides, and not quite even; worn tipped forward.
   (A flat brim on a round crown reads as some other hat entirely.) The archeologists' monsters wear it too */
export function fedora(k, hd, hr, col) {
  const { part, mat } = k, felt = mat(col || "#5a4632", { roughness: .85, side: THREE.DoubleSide }), band = mat("#2a201a", { roughness: .7, side: THREE.DoubleSide });
  const hat = k.grp(hd, 0, hr * .6, hr * .03); hat.rotation.x = .12;
  const cr = hr * .92, ch = hr * .86;
  const cg = new THREE.LatheGeometry([[1, 0], [.99, .3], [.95, .6], [.88, .82], [.72, .9], [.4, .86], [0, .82]].map(([r, y]) => new THREE.Vector2(r * cr, y * ch)), 14);
  const p = cg.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i); const z = p.getZ(i), h = y / ch, front = Math.max(0, z / cr);
    x *= 1 - .36 * h * h * front * front;   // the pinch: narrower toward the front, the more so near the top
    const top = Math.min(1, Math.max(0, (y - ch * .55) / (ch * .3)));
    y -= ch * .24 * top * Math.exp(-((x / (hr * .3)) ** 2)) * (1 - .45 * Math.max(0, -z / cr));   // the crease, shallower behind
    p.setXYZ(i, x, y, z);
  }
  cg.computeVertexNormals();
  part(cg, felt, 0, 0, 0, hat);
  part(new THREE.CylinderGeometry(cr * 1.03, cr * 1.04, hr * .17, 14, 1, true), band, 0, hr * .09, 0, hat);
  const A = 28, R = 4, pos = [], ix = [];
  for (let j = 0; j <= R; j++) for (let a = 0; a <= A; a++) {
    const th = a / A * PI * 2, c = Math.cos(th), sn = Math.sin(th), s = j / R;
    const r = cr * .97 + (hr * (1.6 + .16 * c * c) - cr * .97) * s;   // a touch longer front and back
    const y = hr * s * s * (-.46 * Math.max(0, c) ** 2 + .18 * Math.max(0, -c) ** 2 + .2 * sn * sn + .04 * Math.sin(3 * th + .7));
    pos.push(r * sn, y, r * c);
  }
  for (let j = 0; j < R; j++) for (let a = 0; a < A; a++) { const i = j * (A + 1) + a; ix.push(i, i + A + 1, i + 1, i + 1, i + A + 1, i + A + 2); }
  const bg = new THREE.BufferGeometry(); bg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); bg.setIndex(ix); bg.computeVertexNormals();
  part(bg, felt, 0, 0, 0, hat);
  return hat;
}

/* A helmet's shell, lathed round the head: for each angle a round it (0 the face, ±PI the nape), it runs down from
   th0(a) to th1(a) (angles from straight up), so one shell can be open at the face and long at the neck, or be only a
   strip of it (a0..a1: a rib, a visor, a tier of a neck guard). r its radius, point how far the crown rises to a point,
   flare how far the lower edge stands out, bulge(a, th) a push out (ribs, a snout), dent the hammer's work: all
   times the head's radius */
function helmShell(k, hd, hr, m, o) {
  const A = o.A || 14, Rn = o.R || 5, a0 = o.a0 ?? -PI, a1 = o.a1 ?? PI, full = a1 - a0 >= PI * 2 - 1e-6, cols = full ? A : A + 1;
  const pos = [], ix = [], y0 = o.y ?? hr * .06, z0 = o.z ?? -hr * .04;
  const hsh = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < cols; i++) {
    const a = a0 + (a1 - a0) * i / A, t0 = o.th0 ? o.th0(a) : 0, t1 = o.th1(a);
    for (let j = 0; j <= Rn; j++) {
      const u = j / Rn, th = t0 + (t1 - t0) * u;
      const r = hr * (o.r || 1.12) * (1 + (o.flare || 0) * Math.pow(u, 3)) * (o.bulge ? o.bulge(a, th) : 1) * (1 + (o.dent ? (hsh(i % A, j) - .5) * o.dent : 0));
      const hz = Math.sin(th) * r, y = Math.cos(th) * r + (o.point || 0) * hr * Math.pow(Math.max(0, 1 - th / 1.25), 2.2);
      pos.push(Math.sin(a) * hz, y + y0, Math.cos(a) * hz + z0);
    }
  }
  for (let i = 0; i < A; i++) {
    const i2 = full ? (i + 1) % A : i + 1;
    for (let j = 0; j < Rn; j++) { const p = i * (Rn + 1) + j, q = i2 * (Rn + 1) + j; ix.push(p, p + 1, q, q, p + 1, q + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix);
  const ng = g.toNonIndexed(); ng.computeVertexNormals();
  return k.part(ng, m, 0, 0, 0, hd);
}
/* where the shell is at angle a round and th down, as a point on the head */
const helmAt = (hr, a, th, r = 1.12, y0 = .06, z0 = -.04) => new THREE.Vector3(Math.sin(a) * Math.sin(th) * r * hr, (Math.cos(th) * r + y0) * hr, (Math.cos(a) * Math.sin(th) * r + z0) * hr);
const hsm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/* open at the face, down over the ears and the nape: front (the brow) and back are angles from straight up */
const faceRim = (front, back, w0 = .55, w1 = 1.25) => (a) => front + (back - front) * hsm(w0, w1, Math.abs(a));

/* a tube along points, its radius running from r0 to r1: a plume's tail, a horn */
function helmTube(k, hd, pts, r0, r1, m, sides = 5) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], d = b.clone().sub(a), L = d.length(), u0 = i / (pts.length - 1), u1 = (i + 1) / (pts.length - 1);
    const c = k.part(k.Cy(r0 + (r1 - r0) * u1, r0 + (r1 - r0) * u0, L * 1.08, sides), m, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, hd);
    c.quaternion.setFromUnitVectors(UP, d.normalize());
  }
}

/* Helmets by what they look like, as NetHack has them: each known name wears its unknown one's look (objects.h), so
   naming a helmet doesn't change it. A helmet has to read at forty pixels from above and in front: each has its own
   outline (the plume's tail, the crest's fin, the visor's snout, the kabuto's flared tiers, the hard hat's brim) and
   leaves the face open where the eyes are, or shows them through a slit. Returns where the eyes go, when it moves them */
function buildHelm(k, hd, h, hr, metal) {
  const { part, Sp, Cy, Co, B, mat } = k;
  const look = /fedora/.test(h) ? "fedora" : /conical|cornuthaum|dunce/.test(h) ? "conical" : /dented pot/.test(h) ? "pot"
    : /crystal|brilliance/.test(h) ? "crystal" : /etched|caution/.test(h) ? "etched" : /crested|opposite/.test(h) ? "crested"
    : /visored|telepathy/.test(h) ? "visored" : /leather/.test(h) ? "leather" : /skull cap|orcish/.test(h) ? "orcish"
    : /hard hat|dwarvish/.test(h) ? "hard" : /kabuto/.test(h) ? "kabuto" : /plumed|^helmet\b/.test(h) ? "plumed" : "plain";
  const shell = (m, o) => helmShell(k, hd, hr, m, o);
  const band = (m, th1, o = {}) => shell(m, Object.assign({ th0: (a) => th1(a) - (o.w || .16), th1, R: 1, r: (o.r || 1.12) + .035, A: o.A || 14 }, o));   // a band along the rim
  const rib = (m, a, th1, w = .07, r = 1.15) => shell(m, { a0: a - w, a1: a + w, A: 1, R: 6, th1: () => th1, r });
  const dark = mat("#100d0b", { roughness: 1 });
  switch (look) {
    case "fedora": fedora(k, hd, hr); return null;
    case "conical": { const m = mat(/dunce/.test(h) ? "#a09a8a" : "#33304a"); part(Cy(hr * 1.4, hr * 1.4, hr * .07, 10), m, 0, hr * .6, 0, hd); const c = part(Co(hr * .9, hr * 3.6, 8), m, 0, hr * 2.4, -hr * .1, hd); c.rotation.x = -.12; return null; }
    case "pot": { const m = metal("#4c4b48", { roughness: .55 }); const p = part(Cy(hr * 1.12, hr * 1.05, hr * .95, 9), m, 0, hr * .7, 0, hd); p.rotation.z = .08; part(k.To(hr * 1.08, hr * .06, 3, 12), m, 0, hr * .25, 0, hd).rotation.x = PI / 2; part(B(hr * 1.1, hr * .14, hr * .2), m, hr * 1.5, hr * .85, 0, hd); return null; }
    case "crystal": {   // a helm of brilliance: cut from one crystal, its facets catching the lamp, a spark at the brow
      const m = k.clear("#d6e8ee", .42, { roughness: .04, side: THREE.DoubleSide });
      shell(m, { A: 9, R: 3, r: 1.2, point: .25, th1: faceRim(1.32, 2.05) });
      if (k.lum) part(new THREE.OctahedronGeometry(hr * .13), k.lum("#cfeaff", 1.5), 0, hr * .5, hr * 1.12, hd);
      return null;
    }
    case "etched": {   // a helm of caution: a round pale helm, its bands and ribs etched in gold
      const m = metal("#a7abac", { roughness: .3 }), gold = metal("#a08a4a", { roughness: .3, metalness: .6 }), th1 = faceRim(1.36, 2.05);
      shell(m, { point: .12, th1, flare: .08 });
      band(gold, th1, { w: .14, flare: .08 });
      for (const a of [0, PI / 2, -PI / 2, PI]) rib(gold, a, th1(a) - .1, .06, 1.14);
      return null;
    }
    case "crested": {   // a helm of opposite alignment: bronze, closed at the cheeks, a stiff dark crest from brow to nape
      const m = metal("#8c7142", { roughness: .38, metalness: .55 }), th1 = (a) => { const x = Math.abs(a); return x < .62 ? 1.5 : 1.5 + .62 * hsm(.62, 1.2, x); };
      shell(m, { point: .08, th1, flare: .1 });
      for (const sd of [-1, 1]) shell(m, { a0: sd > 0 ? .2 : -.95, a1: sd > 0 ? .95 : -.2, A: 4, R: 2, th0: () => 1.62, th1: () => 2.15, r: 1.13, flare: .05 });   // the cheek pieces, a slit between
      part(B(hr * .14, hr * .42, hr * .1), m, 0, hr * .02, hr * 1.1, hd);   // the nose guard
      const crest = mat("#2a201a", { roughness: 1 });
      for (let q = 0; q < 8; q++) {
        const f = -.55 + q / 7 * 2.35, p = helmAt(hr, 0, Math.abs(f), 1.12 + .28, .14), t = q === 0 || q === 7 ? .6 : 1;
        const c = part(B(hr * .13, hr * .5 * t, hr * .42), crest, 0, p.y, f < 0 ? Math.abs(p.z) : -Math.abs(p.z), hd);
        c.rotation.x = -f;
      }
      return null;
    }
    case "visored": {   // a helm of telepathy: a pointed bascinet, its visor drawn out to a snout, the eyes in the slit
      const m = metal("#959a9d", { roughness: .3 }), th1 = faceRim(1.3, 2.2, .5, 1.3);
      shell(m, { point: .5, th1, flare: .06 });
      shell(m, { a0: -1.3, a1: 1.3, A: 8, R: 4, th0: () => 1.56, th1: (a) => 2.2 - .2 * Math.cos(a), r: 1.16, bulge: (a, th) => 1 + .38 * Math.pow(Math.cos(a), 6) * Math.sin(Math.min(PI, (th - 1.56) * 2.6)) });
      for (let q = 0; q < 3; q++) part(B(hr * .05, hr * .05, hr * .05), dark, hr * (.22 + q * .1), -hr * (.2 + q * .06), hr * 1.32 - q * hr * .05, hd);   // breaths
      band(metal("#6c7073"), th1, { w: .12, flare: .06 });
      return { y: hr * .2, z: hr * 1.08 };
    }
    case "leather": {   // an elven leather helm: a close cap, a seam over the top, flaps falling to points by the ears
      const m = mat("#5b4630", { roughness: .75 }), th1 = (a) => faceRim(1.34, 1.95)(a) + .42 * Math.exp(-Math.pow((Math.abs(a) - 1.1) / .28, 2));
      shell(m, { r: 1.09, point: .14, th1 });
      rib(mat("#3e2f20", { roughness: .8 }), 0, 2.2, .05, 1.11);
      band(mat("#3e2f20", { roughness: .8 }), faceRim(1.34, 1.95), { w: .1 });
      return null;
    }
    case "orcish": {   // an orcish helm: crude iron, beaten round unevenly, low over the eyes, a spike
      const m = metal("#4a4440", { roughness: .62 }), th1 = faceRim(1.52, 1.95, .5, 1.1);
      shell(m, { r: 1.1, th1, dent: .16, A: 11, R: 4 });
      band(mat("#2e2926", { roughness: .7 }), th1, { w: .18, dent: .12, A: 11 });
      for (let q = 0; q < 9; q++) { const a = (q / 9 - .5) * PI * 1.9; part(Sp(hr * .07, 4, 3), metal("#6a625a"), ...helmAt(hr, a, th1(a) - .1, 1.17).toArray(), hd); }   // rivets
      part(Co(hr * .14, hr * .55, 4), metal("#5e5650"), 0, hr * 1.42, -hr * .1, hd).rotation.x = -.15;
      return null;
    }
    case "hard": {   // a dwarvish iron helm: round and tall, a ridge over it, a brim all round
      const m = metal("#6f6a62"), th1 = faceRim(1.42, 1.75);
      shell(m, { r: 1.13, point: .1, th1 });
      rib(m, 0, 1.55, .06, 1.18);
      const br = part(Cy(hr * 1.55, hr * 1.5, hr * .06, 12), m, 0, hr * .2, hr * .05, hd); br.rotation.x = .1;
      return null;
    }
    case "kabuto": {   // a kabuto: a ribbed bowl lacquered dark, a neck guard flaring in tiers, gold horns at the brow
      const lac = metal("#2a2422", { roughness: .3, metalness: .3 }), lace = mat("#7a2a24", { roughness: .7 }), gold = metal("#b0903f", { roughness: .3, metalness: .65 });
      shell(lac, { A: 16, r: 1.12, point: .06, th1: faceRim(1.36, 1.6), bulge: (a) => 1 + .035 * Math.cos(a * 8) });
      for (let q = 0; q < 3; q++) {
        const t0 = 1.55 + q * .2, o = { a0: .75, a1: PI * 2 - .75, A: 12, R: 1, th0: () => t0, th1: () => t0 + .3, r: 1.2 + q * .13, flare: .22 };
        shell(lac, o);
        band(lace, () => t0 + .3, { a0: o.a0, a1: o.a1, A: 12, flare: o.flare, w: .05, r: o.r + .02 });
      }
      for (const sd of [-1, 1]) { const f = part(B(hr * .08, hr * .5, hr * .42), lac, sd * hr * 1.15, hr * .05, hr * .55, hd); f.rotation.set(0, sd * .7, -sd * .25); }   // the turnbacks
      for (const sd of [-1, 1]) helmTube(k, hd, [new THREE.Vector3(sd * hr * .12, hr * .55, hr * 1.1), new THREE.Vector3(sd * hr * .55, hr * 1.1, hr * 1.2), new THREE.Vector3(sd * hr * .85, hr * 1.85, hr * 1.05)], hr * .1, hr * .03, gold, 4);
      return null;
    }
  }
  // the helmet (as found, a plumed helmet): a nasal helm, rising a little to a point, a horsehair plume falling behind
  const m = metal("#8a8e91", { roughness: .34 }), th1 = faceRim(1.38, 2.15);
  shell(m, { point: .3, th1, flare: .08 });
  band(metal("#62666a"), th1, { w: .14, flare: .08 });
  part(B(hr * .16, hr * .66, hr * .1), m, 0, -hr * .04, hr * 1.1, hd);   // the nasal
  if (look === "plumed") {
    const red = mat("#7a2a24", { roughness: 1 }), top = helmAt(hr, 0, 0, 1.12).add(new THREE.Vector3(0, hr * .32, 0));
    part(Cy(hr * .07, hr * .1, hr * .22, 5), m, top.x, top.y - hr * .1, top.z, hd);   // its holder
    for (const sd of [-1, 0, 1]) {   // three locks of it, a little apart, so it's a tail and not a rope
      const pts = []; for (let q = 0; q <= 7; q++) { const u = q / 7; pts.push(new THREE.Vector3(sd * hr * .13 * (.3 + u), top.y + hr * (.7 * Math.sin(u * PI * .85) - 1.9 * u * u + (sd ? -.08 : 0)), top.z + hr * (.15 - 1.75 * u))); }
      helmTube(k, hd, pts, hr * (sd ? .2 : .27), hr * .07, red, 5);
    }
  }
  return null;
}

function buildShield(k, am, s, hand, metal) {
  const { part, Cy, B, Sp, mat } = k;
  const g = k.parts.shieldG = k.grp(am, hand[0] + .065, hand[1] + .03, hand[2] - .035); g.rotation.y = .55;
  g.scale.setScalar(1.3);
  const disc = (r, m) => { const d = part(Cy(r, r, .022, 12), m, 0, 0, 0, g); d.rotation.x = PI / 2; return d; };
  if (/large shield/.test(s)) { part(B(.23, .34, .026), mat("#4a3c2c", { roughness: .8 }), 0, 0, 0, g); part(B(.25, .02, .03), metal("#6f6a62"), 0, .16, 0, g); part(B(.25, .02, .03), metal("#6f6a62"), 0, -.16, 0, g); return; }
  if (/polished silver|reflection/.test(s)) { const d = disc(.13, metal("#e3e6e8", { roughness: .1, metalness: .55, emissive: k.C("#3a3c3e") })); return; }
  if (/large round|roundshield/.test(s)) { disc(.16, metal("#6c6a65", { roughness: .5 })); part(Sp(.03, 6, 4), metal("#8a8680"), 0, 0, .02, g); return; }
  if (/blue and green|elven/.test(s)) {
    disc(.125, mat("#2f4a6a", { roughness: .6 }));
    const h = part(new THREE.CylinderGeometry(.127, .127, .024, 12, 1, false, 0, PI), mat("#35583a", { roughness: .6 }), 0, 0, 0, g); h.rotation.x = PI / 2; return;
  }
  if (/white-handed|uruk/.test(s)) { disc(.13, mat("#2a2826")); part(B(.05, .06, .01), mat("#c9c4b6"), 0, .01, .015, g); return; }
  if (/red-eyed|orcish/.test(s)) { disc(.12, mat("#33302b")); part(Sp(.02, 6, 4), mat("#8a2a24"), 0, .02, .012, g).scale.z = .3; return; }
  disc(.11, mat("#5a4430", { roughness: .85 })); part(Sp(.025, 6, 4), metal("#8a8680"), 0, 0, .014, g);   // a wooden shield with a boss
}

/* a flat profile cut from a shape and given a thickness, centred on it. side: the shape's x runs forward (+z),
   for a head standing out from a haft; otherwise sideways (+x), for a blade */
function flatGeo(sh, depth, side) {
  const geo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 4 });
  geo.translate(0, 0, -depth / 2);
  if (side) geo.rotateY(-PI / 2);
  return geo;
}

/* a two-handed weapon ("weapon in hands"): where the right hand holds it (the figure's frame), how it sits, and the
   stretch of it the left hand may take hold of (u: along the weapon's own +y, its hand at 0; u0 where it rests).
   Blades, axes and picks come round to the front in a guard, the point up and out to the right, the left hand
   under the right on the grip, held well out from the body; a haft (a polearm) stays upright, the left hand higher up it. */
const ELBOW_OUT = [1, -.6, .5];   // the reaching arm's elbow out, down and a little forward: dropped back (the usual bend), it runs through the body
function twoGrip(wk) {
  if (wk === "staff") return null;   // the quarterstaff stays a walking staff, in the one hand (the user's call)
  if (/polearm|spear|trident|lance/.test(wk || "")) return { hand: [-.13, .38, .2], rx: .5, rz: .06, u: [.06, .16], u0: .1, bend: ELBOW_OUT };
  const u = wk === "great" ? [-.1, -.045] : /axe/.test(wk || "") ? [-.14, -.05] : /pick|hammer|mace|mstar|club/.test(wk || "") ? [-.11, -.045] : [-.08, -.04];
  return { hand: [-.06, .42, .28], rx: .6, rz: .5, u, u0: u[0] + (u[1] - u[0]) * .35, bend: ELBOW_OUT };
}
/* every frame, after the blows and the idle have moved the weapon arm: the other arm turned (and let a hair longer
   or shorter) to the point on the grip nearest its reach. */
const _gv = new THREE.Vector3(), _gb = new THREE.Vector3(), _gq = new THREE.Quaternion(), _gh = new THREE.Quaternion();
export function twoHands(e) {
  const p = e.parts, G = p.grip, w = p.weapon; if (!G || !w || !p.arms) return;
  const A = p.arms[0], S = p.arms[1];
  let bd = 1e9, dist = G.len;
  for (let i = 0; i <= 8; i++) {
    const u = G.u[0] + (G.u[1] - G.u[0]) * i / 8;
    _gv.set(0, u * w.scale.y, 0).applyQuaternion(w.quaternion).add(w.position).applyQuaternion(A.quaternion).add(A.position).sub(S.position);
    const l = _gv.length(), d = Math.abs(l - G.len) + Math.abs(u - G.u0) * .3;
    if (d < bd) { bd = d; dist = l; _gb.copy(_gv); }
  }
  /* it holds on while the grip is in its reach, give or take a few per cent (an arm let longer than that shows);
     beyond, it lets go and goes to the hip, as with the blade up on the shoulder. The let-go eases, frame to frame. */
  const reach = e.posed ? 1.18 : 1.04;   // (in a blow it may stretch: too quick to see, and the hands stay together)
  const ratio = G.ratio = dist / G.len, want = ratio > reach || ratio < .8 ? 0 : 1;
  G.hold = (G.hold ?? want) + (want - (G.hold ?? want)) * .18;
  const hold = G.hold * G.hold * (3 - 2 * G.hold);
  _gq.setFromUnitVectors(G.dir, _gb.normalize());
  if (hold < .999) S.quaternion.copy(_gh.copy(G.hipQ).slerp(_gq, hold));
  else S.quaternion.copy(_gq);
  S.scale.setScalar(1 + (Math.min(e.posed ? 1.12 : 1.03, Math.max(.94, ratio)) - 1) * hold);
}

/* a weapon in a hand: +y runs from the grip to the point, tipped forward a little */
function buildWeapon(k, am, kind, w, metal) {
  const { part, Sp, Cy, Co, B, mat } = k;
  const g = k.grp(am, 0, 0, 0); g.rotation.x = .55; g.scale.setScalar(1.3);   // a little larger than life, so it reads at this size
  /* steel: polished enough to mirror the lamp (and the made-up dungeon round it, world3d dungeonEnv); an artifact's
     a little brighter still, with a faint sheen of its own so it never goes quite dark */
  const art = !!w.art && !w.glow, sheen = art ? { emissive: k.C(metalOf(w.n)), emissiveIntensity: .07 } : {};
  const n = w.n, steel = w.glow ? k.glow("#6fa8d8", 1.3) : metal(metalOf(n), Object.assign({ roughness: art ? .12 : .2, metalness: art ? .75 : .6 }, sheen)), wood = mat(/elven|runed/.test(n) ? "#6a5a3c" : "#4a3624", { roughness: .8 }), dark = mat("#2c241c");
  /* the edges that catch the light (glint.js): a glowing blade has its own light and needs none */
  const blades = w.glow ? [] : (k.parts.blades ||= []);
  const blade = (len, wd, y0) => {
    for (const sd of [1, -1]) blades.push(edgeOf(g, [[sd * wd / 2, y0, 0], [sd * wd / 2, y0 + len * .6, 0], [sd * wd / 2, y0 + len, 0]], [0, 0, 1], sd, art));
    blades.push(faceOf(g, [0, y0 + len / 2, 0], [0, 0, 1], art));
    return part(B(wd, len, .008), steel, 0, y0 + len / 2, 0, g);
  };
  const hilt = (gw) => { part(B(gw, .014, .02), metal("#6f6a62"), 0, .02, 0, g); part(Cy(.011, .011, .07, 5), dark, 0, -.02, 0, g); part(Sp(.014, 5, 4), metal("#6f6a62"), 0, -.06, 0, g); };
  const pole = (lo, hi, r) => part(Cy(r || .011, r || .011, hi - lo, 5), wood, 0, (lo + hi) / 2, 0, g);
  switch (kind) {
    case "dagger": hilt(.06); blade(.15, .024, .027); break;
    case "short": hilt(.08); blade(.26, .028, .027); break;
    case "long": hilt(.11); blade(.42, .03, .027); break;
    case "great": hilt(.14); part(Cy(.011, .011, .08, 5), dark, 0, -.07, 0, g); blade(.56, .036, .027); break;
    case "curved": {   // one clean blade with a gentle curve in its own plane, an angled point; a katana's round guard and long grip
      const kat = /katana|samurai/.test(n), L = kat ? .5 : .42, c = kat ? .028 : .06, w0 = kat ? .03 : .036, sh = new THREE.Shape(), N = 10;
      const off = (t) => c * t * t, wd = (t) => w0 * (1 - .22 * t);
      for (let i = 0; i <= N; i++) { const t = i / N; i ? sh.lineTo(off(t) - wd(t) / 2, .03 + t * L) : sh.moveTo(-wd(0) / 2, .03); }   // the back
      sh.lineTo(off(1) - wd(1) * .35, .03 + L + .03);   // the point
      for (let i = N; i >= 0; i--) { const t = i / N; sh.lineTo(off(t) + wd(t) / 2 + (t > .88 ? -(t - .88) * .2 : 0), .03 + t * L); }   // the edge, curving up into it
      const bl = part(flatGeo(sh, .007), w.glow ? steel : metal(metalOf(n), Object.assign({ roughness: art ? .1 : .14, metalness: art ? .78 : .65 }, sheen)), 0, 0, 0, g);
      blades.push(edgeOf(g, [0, .25, .5, .75, .95].map((t) => [off(t) + wd(t) / 2, .03 + t * L, .0035]), [0, 0, 1], 1, art), faceOf(g, [off(.5), .03 + L / 2, .0035], [0, 0, 1], art));
      if (kat) { const gd = part(Cy(.032, .032, .009, 10), metal("#3a342c", { roughness: .5 }), 0, .025, 0, g); part(Cy(.012, .013, .13, 6), dark, 0, -.045, 0, g); part(Cy(.013, .013, .012, 6), metal("#8a7a50"), 0, -.11, 0, g); }
      else hilt(.07);
      break;
    }
    case "axe": case "axe2": {   // a dark iron head flaring to a bright, curved edge
      pole(-.14, .4); part(Sp(.016, 5, 4), wood, 0, -.15, 0, g);
      const iron = metal("#5f6164", { roughness: .38 }), edge = metal("#dfe3e6", { roughness: .1, metalness: .6 });
      const head = (sd) => {
        const H = new THREE.Shape(), arc = [];
        for (let i = 0; i <= 8; i++) { const a = -1 + i / 4; arc.push([.112 + .026 * (1 - a * a), .3 + a * .1]); }
        H.moveTo(-.016, .275); H.lineTo(.035, .262); H.lineTo(.085, .215);
        for (const [x, y] of arc) H.lineTo(x, y);
        H.lineTo(.085, .385); H.lineTo(.035, .338); H.lineTo(-.016, .325); H.lineTo(-.016, .275);
        const E = new THREE.Shape(); E.moveTo(arc[0][0] - .022, arc[0][1] + .01);
        for (const [x, y] of arc) E.lineTo(x + .002, y);
        for (let i = arc.length - 1; i >= 0; i--) E.lineTo(arc[i][0] - .024 * (1 - Math.abs(i - 4) / 6), arc[i][1]);
        for (const [sh, m, d] of [[H, iron, .014], [E, edge, .016]]) { const me = part(flatGeo(sh, d, true), m, 0, 0, 0, g); me.scale.z = sd; }
      };
      head(1); if (kind === "axe2") head(-1);
      { const arc = []; for (let i = 0; i <= 8; i++) { const a = -1 + i / 4; arc.push([.114 + .026 * (1 - a * a), .3 + a * .1, .008]); } blades.push(edgeOf(g, arc, [0, 0, 1], 1, art)); }
      break;
    }
    case "pick": { pole(-.12, .36); const h = part(Co(.018, .14, 4), steel, 0, .34, .07, g); h.rotation.x = PI / 2; const t = part(Co(.016, .08, 4), steel, 0, .34, -.04, g); t.rotation.x = -PI / 2; break; }
    case "mace": pole(-.08, .26, .012); part(Sp(.04, 6, 4), steel, 0, .28, 0, g); break;
    case "mstar": { pole(-.08, .26, .012); part(Sp(.038, 6, 4), steel, 0, .28, 0, g); for (let q = 0; q < 6; q++) { const a = q * 1.05, s = part(Co(.008, .035, 3), steel, Math.cos(a) * .04, .28 + (q % 2 ? .02 : -.02), Math.sin(a) * .04, g); s.rotation.set(Math.sin(a) * 1.4, 0, -Math.cos(a) * 1.4); } break; }
    case "hammer": pole(-.1, .3, .012); part(B(.05, .05, .11), steel, 0, .31, 0, g); break;
    case "club": part(Cy(.026, .012, .34, 6), wood, 0, .1, 0, g); break;
    case "flail": { pole(-.08, .12, .012); for (let q = 0; q < 3; q++) part(k.To(.012, .004, 3, 6), steel, 0, .14 + q * .022, .01 * q, g); part(Sp(.035, 6, 4), steel, 0, .22, .04, g); break; }
    case "staff": pole(-.4, .55, .013); break;
    case "spear": pole(-.3, .58); part(Co(.022, .1, 4), steel, 0, .63, 0, g); break;
    case "lance": part(Co(.04, .95, 6), wood, 0, .4, 0, g); part(Cy(.05, .05, .02, 8), steel, 0, -.05, 0, g); break;
    case "trident": { pole(-.3, .55); part(B(.09, .012, .012), steel, 0, .55, 0, g); for (const x of [-.04, 0, .04]) part(Co(.008, .09, 3), steel, x, .6, 0, g); break; }
    case "polearm": pole(-.35, .62); part(B(.012, .14, .07), steel, 0, .56, .03, g); part(Co(.015, .07, 4), steel, 0, .66, 0, g); break;
    case "bow": {   // held upright, limbs curving away from the string
      const pts = [-1, -.6, -.2, .2, .6, 1].map((a) => [0, .26 * a + .02, .07 * (1 - a * a) - .02]);
      for (let q = 0; q < pts.length - 1; q++) k.limb(g, pts[q], pts[q + 1], .011, .009, wood, 4);
      k.limb(g, pts[0], pts[5], .002, .002, mat("#9a9384"), 3); g.rotation.x = .1; break;
    }
    case "crossbow": { part(B(.03, .3, .03), wood, 0, .08, 0, g); const b = part(new THREE.TorusGeometry(.13, .008, 4, 10, PI * .7), wood, 0, .2, 0, g); b.rotation.set(-PI / 2, 0, PI * .15); break; }
    case "sling": part(Cy(.003, .003, .22, 3), mat("#5b4630"), 0, -.1, 0, g); part(Sp(.02, 5, 4), mat("#5b4630"), 0, -.21, 0, g); g.rotation.x = 0; break;
    case "whip": {   // a braided handle with a knob; the lash is a live chain (lash.js), tied to the handle's tip
      const hide = mat("#4a3624", { roughness: .62 });
      part(Cy(.012, .014, .15, 5), dark, 0, .035, 0, g); part(Sp(.017, 5, 4), dark, 0, -.045, 0, g);
      const lash = new Lash(hide, { len: /bullwhip/.test(n) ? 1.0 : .8, anchor: new THREE.Vector3(0, .11, 0) });
      g.add(lash.mesh); g.userData.lash = lash; g.rotation.x = .3; break;
    }
    case "hose": {   // a length of rubber hose: one end in the fist, the rest hanging, springy, its end on the floor (lash.js)
      const rub = mat("#26262a", { roughness: .42 });
      part(Cy(.008, .008, .1, 6), rub, 0, .025, 0, g);   // the end in the fist, sticking out above it
      const lash = new Lash(rub, { kind: "hose", len: .52, n: 14, r0: .0115, r1: .0115, sides: 6, anchor: new THREE.Vector3(0, .075, 0) });
      g.add(lash.mesh); g.userData.lash = lash; g.rotation.x = .3; break;
    }
    case "grapnel": {   // a grappling hook: an iron grapnel dangling on a short drop of rope from the fist, the rest coiled over it
      const iron = metal("#5c5e60", { roughness: .42 }), rope = mat("#8a7a56", { roughness: .9 });
      for (const [r, y, rz] of [[.028, .005, .2], [.025, -.004, -.15]]) { const h = part(k.To(r, .0042, 4, 12), rope, 0, y, .004, g); h.rotation.set(0, PI / 2, rz); }   // the hank
      // the hook, built with its eye up +y and hung by it: a shank, a ring, a crown, and three flukes curling up to barbed points
      const hook = new THREE.Group(); g.add(hook);
      part(Cy(.0042, .0048, .066, 5), iron, 0, .033, 0, hook);
      const eye = part(k.To(.0075, .0022, 4, 8), iron, 0, .072, 0, hook); eye.rotation.y = PI / 2;
      part(Sp(.0075, 6, 4), iron, 0, 0, 0, hook);
      for (let q = 0; q < 3; q++) {
        const a = q * PI * 2 / 3, cx = Math.cos(a), cz = Math.sin(a);
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, .002, 0), new THREE.Vector3(cx * .034, -.004, cz * .034), new THREE.Vector3(cx * .032, .03, cz * .032));
        part(new THREE.TubeGeometry(curve, 6, .0034, 4), iron, 0, 0, 0, hook);
        const pt = part(Co(.0042, .014, 4), iron, cx * .03, .036, cz * .03, hook); pt.rotation.set(-cz * .45, 0, cx * .45);   // its point, turned in a little
      }
      const lash = new Lash(rope, { kind: "rope", len: .15, n: 14, r0: .0068, r1: .0068, sides: 4, anchor: new THREE.Vector3(0, -.01, 0), end: hook, endOff: .072 });
      g.add(lash.mesh); g.userData.lash = lash; g.rotation.x = .2; break;
    }
    case "horn": { const h = part(Co(.022, .3, 6), mat("#d2ccbc", { roughness: .4 }), 0, .15, 0, g); h.rotation.y = 0; for (let q = 0; q < 4; q++) part(k.To(.022 - q * .005, .003, 3, 8), mat("#b9b2a0"), 0, .05 + q * .06, 0, g).rotation.x = PI / 2 + .3; break; }
    case "boomerang": part(B(.18, .02, .04), wood, .05, .05, 0, g).rotation.z = .6; part(B(.18, .02, .04), wood, -.04, .05, 0, g).rotation.z = -.6; break;
    case "pebble": part(Sp(.022, 5, 4), mat("#6d675e"), 0, .02, 0, g); break;
    case "corpse": { const fl = mat("#3a2c22", { roughness: 1 }); part(Sp(.07, 6, 4), fl, 0, -.04, .02, g).scale.set(.8, .5, 1.6); g.rotation.x = 0; break; }
    default: part(B(.07, .06, .07), mat("#5a4126"), 0, .02, 0, g);
  }
  return g;
}

export const heroIdle = (e, t) => pegIdle(e, t);
/* legs that show (a shirt over shorts or trousers): a two-bone reach from the hip to wherever the foot is now,
   the knee going forward. Again after anything moves a foot (a kick, sitting down: motions.js, acts.js) */
export function solveLegs(p) {
  const legs = p.legs2; if (!legs || !p.feet) return;
  legs.forEach((th, q) => {
    const f = p.feet[q], kn = th.userData.knee, l1 = .14, l2 = .15;
    const dy = .04 + f.position.y - th.position.y, dz = f.position.z + .06 - th.position.z, L = Math.min(l1 + l2 - .003, Math.hypot(dy, dz));
    const cl = (v) => Math.max(-1, Math.min(1, v)), a = Math.atan2(dz, -dy);
    const al = Math.acos(cl((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L))), be = Math.acos(cl((l1 * l1 + l2 * l2 - L * L) / (2 * l1 * l2)));
    th.rotation.x = -(a + al); kn.rotation.x = PI - be;
  });
}

/* the wanderer's motion: it rocks from foot to foot when it walks, the hood's point lags behind and
   flops, the head looks about a little when you stand still, and the eyes blink */
function pegIdle(e, t) {
  const p = e.parts, mv = !!e.anim && !noStep(e.cond), ph = e.phase || 0;
  // the step's own clock: a load slows it (states.js)
  const sdt = Math.min(.1, Math.max(0, t - (e.stepT ?? t))); e.stepT = t;
  e.wph = (e.wph || 0) + sdt * 17 * (1 - .1 * Math.min(4, e.cond?.cap || 0));
  const W = e.wph, sw = mv ? Math.sin(W) : 0;
  e.mvK = (e.mvK || 0) + ((mv ? 1 : 0) - (e.mvK || 0)) * .15;
  e.inner.rotation.x = 0;
  const m = e.mvK, legs = p.legs2;
  /* a step: the body rides highest over the planted foot and dips as the feet spread (twice a stride),
     the feet staying on the floor. With legs showing, the stride is longer, the rock smaller, and the
     shoulders turn against the hips */
  const bob = m * (legs ? .018 : .007) * (.5 + .5 * Math.cos(W * 2));
  e.inner.position.y = bob;
  e.inner.rotation.z = sw * (legs ? .045 : .07);
  if (p.torso) { p.torso.scale.set(1 - .01 * Math.sin(t * 2.1), 1 + .018 * Math.sin(t * 2.1), 1); if (legs) p.torso.rotation.y = -sw * .11; }
  const st = legs ? .078 : .06, up = legs ? .045 : .03;
  if (p.feet) p.feet.forEach((f, q) => { const s = q ? -sw : sw, c = mv ? Math.cos(W) * (q ? -1 : 1) : 0; f.position.z = .02 + s * st; f.position.y = (legs ? Math.max(0, c) : Math.max(0, s)) * up - bob; });
  solveLegs(p);
  if (p.arms) p.arms.forEach((a, q) => { a.rotation.x = p.hangs[q] ? (q ? -.4 : .4) * sw : .05 * Math.sin(t * 1.3 + q); });
  if (p.fores) p.fores.forEach((f, q) => { if (p.hangs[q]) f.rotation.x = -.12 * m - Math.max(0, (q ? 1 : -1) * Math.cos(W)) * .35 * m; });   // a free forearm folds a little as it swings forward
  if (p.cloth) followCloak(p.cloth, e.group.rotation.y, m, W, sdt);   // the cape trails and swings (cloak.js)
  if (p.cape) p.cape.rotation.x = 0;
  if (p.weapon) p.weapon.rotation.z = (p.weapon.userData.rz0 || 0) + .03 * Math.sin(t * 1.1);
  // standing, the head turns now and then to look about; walking, it faces the way it goes
  const look = Math.sin(t * .31 + ph) * Math.sin(t * .17 + ph * 2), hy = (1 - m) * .45 * Math.sign(look) * Math.min(1, Math.abs(look) * 2.2);
  if (p.head) { p.head.rotation.y += (hy - p.head.rotation.y) * .06; p.head.rotation.x = .04 * Math.sin(t * 2.1 + .6) - .06 * m; }
  if (p.hoodTip) p.hoodTip.rotation.x = p.hoodTip.userData.rx - .35 * m + Math.sin(W + .8) * .12 * m + .04 * Math.sin(t * 1.4);
  roleIdle(e, t, m);
  heroState(e, t);
  if (p.eyes.length) { if (!e.blinkAt || t > e.blinkAt + .13) e.blinkAt = t + 2.5 + ((Math.sin(t * 91.7) + 1) * 2.5); const b = t > e.blinkAt || e.eyesShut ? .1 : 1; for (const o of p.eyes) o.scale.y = b; }
}
