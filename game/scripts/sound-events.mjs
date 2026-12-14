// The list of sounds a sound pack can cover, made from NetHack's own source, so it stays right when NetHack
// changes. Writes game/sound-packs/EVENTS.md (the table to read) and game/sound-packs/template/pack.json (every
// sound as an empty slot to fill in).
//
//   node game/scripts/sound-events.mjs
//
// NetHack's sounds: every name in include/seffects.h, with each place in src/*.c that plays it (Soundeffect),
// its volume there (1-100) and the message printed next to it, as an example of when it happens. Ours: the few
// sounds the game makes for itself (the tap, the attack, the air). Instruments: the hero playing notes.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const GAME = join(dirname(fileURLToPath(import.meta.url)), "..");
const NH = join(GAME, "nethack"), OUT = join(GAME, "sound-packs");

// ---------------------------------------------------------------- NetHack's names
const names = [...readFileSync(join(NH, "include/seffects.h"), "utf8").matchAll(/^\s*seffect\((\w+)\)/gm)].map((m) => m[1]).filter((n) => n !== "basename");
const uses = Object.fromEntries(names.map((n) => [n, []]));
// a message near the call: the closest string literal in pline/You/You_hear/verbalize/etc. within a few lines
const MSG = /\b((?:pline|You|Your|You_hear|You_feel|You_see|pline_The|Norep|verbalize|There|Strcpy|Sprintf|Snprintf|You_cant|Hear|hear)\w*)\s*\(\s*(?:\w+\s*,\s*)?"((?:[^"\\]|\\.)+)"/;
const MSG_ANY = /\b((?:pline|You|Your|You_hear|You_feel|You_see|pline_The|Norep|verbalize|There|You_cant|Hear|hear)\w*)\s*\((?:[^"()]|\([^()]*\))*?"((?:[^"\\]|\\.)+)"/;
// how the message starts, for the functions that write its first words themselves
const LEAD = { You: "You ", Your: "Your ", You_hear: "You hear ", You_hear1: "You hear ", You_feel: "You feel ", You_see: "You see ", You_cant: "You can't ", pline_The: "The ", There: "There " };
for (const f of readdirSync(join(NH, "src")).filter((f) => f.endsWith(".c"))) {
  const L = readFileSync(join(NH, "src", f), "utf8").split("\n");
  L.forEach((line, i) => {
    // played by name (Soundeffect(se_door_open, 100)), or picked from a table or a variable first (the squeaky
    // board's notes, animal cries, what hits iron bars): any other mention of se_<name> counts, its volume "varies"
    const direct = /Soundeffect(?:EvenIfDeaf)?\(\s*se_(\w+)\s*,\s*([^)]+)\)/.exec(line);
    const found = direct ? [[direct[1], direct[2].trim()]] : [...line.matchAll(/\bse_(\w+)\b/g)].map((m) => [m[1], "varies"]);
    for (const [n, vol] of found) {
      if (!uses[n] || /^#|seffect\(/.test(line.trim())) continue;
      let msg = "";   // the nearest message whose text comes first; failing that, any text in a message call
      for (const R of [MSG, MSG_ANY]) { for (const d of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5]) { const q = L[i + d]; const mm = q && R.exec(q); if (mm) { msg = (R === MSG ? LEAD[mm[1]] || "" : "") + mm[2]; break; } } if (msg) break; }
      uses[n].push({ file: f, line: i + 1, vol, msg: msg.replace(/\\"/g, '"').replace(/%s/g, "…").replace(/%d/g, "N") });
    }
  });
}

// ---------------------------------------------------------------- ours
const OURS = [
  ["air.dungeon", "Always: the air of the dungeon, under everything. Long, even, no events in it (it's woven: played in stretches from anywhere in the file, crossfaded). Not on Dlvl 1-2 (the kept top levels have none); light on 3-4, darker deeper."],
  ["air.gehennom", "Always, in Gehennom instead of air.dungeon. Played whole, as a loop."],
  ["tap.stone", "The hero steps onto a square of dressed stone (a room's floor). One per square walked. The most frequent sound in the game: make it tiny."],
  ["tap.dirt", "A step in a corridor (packed earth)."],
  ["tap.wood", "A step in a doorway (the sill)."],
  ["tap.cobble", "A step on Minetown's cobbles."],
  ["tap.rubble", "A step in the Gnomish Mines."],
  ["tap.gravel", "A step in Sokoban."],
  ["tap.ice", "A step on ice."],
  ["tap.act", "Any other command that takes time and has no sound of its own (search, pick up, eat, quaff, wield, wait...). One per command, even when it lasts several turns."],
  ["tap.lev", "The same while levitating or flying: nothing underfoot."],
  ["strike", "The hero's attack: every melee blow, hit or miss, at the moment it lands."],
];
const INSTR = [["flute", "wooden flute, magic flute"], ["french_horn", "tooled horn, frost horn, fire horn"], ["trumpet", "bugle"], ["orchestral_harp", "wooden harp, magic harp"], ["tinkle_bell", "bell, Bell of Opening"], ["taiko_drum", "leather drum, drum of earthquake"]];

// ---------------------------------------------------------------- EVENTS.md
const used = names.filter((n) => uses[n].length), unused = names.filter((n) => !uses[n].length);
const esc = (s) => String(s).replace(/\|/g, "\\|");
let md = `# Sounds a pack can cover

Made by \`game/scripts/sound-events.mjs\` from NetHack's source; don't edit by hand. ${used.length} of NetHack's own sounds are
played somewhere in the game, plus ${OURS.length} of ours and ${INSTR.length} instruments. Cover as few or as many as you like: anything a pack
leaves out falls back to the base pack, then to the tap or to silence. See README.md for the pack format.

Keys: NetHack's sounds use NetHack's own names (\`door_open\`, from \`se_door_open\` in include/seffects.h). Ours have a dot
(\`tap.stone\`). Instruments are \`notes.<instrument>\`.

## Ours

| key | when |
|---|---|
${OURS.map(([k, w]) => `| \`${k}\` | ${esc(w)} |`).join("\n")}

## Instruments

The hero plays notes: the key is \`notes.<instrument>\`, and the game passes the notes (A to G, e.g. "CCC" or an
improvisation). Give one file per note (\`A\`...\`G\`), or one file the game pitches.

| key | played on |
|---|---|
${INSTR.map(([k, w]) => `| \`notes.${k}\` | ${w} |`).join("\n")}

## NetHack's sounds

"Volume" is what NetHack asks for there (1-100; 100 is close and loud). "Example" is the message printed next to the
call, when there is one (… is a name filled in). A sound is only played when the hero can hear (never when Deaf).

| key | places | volume | where (source) | example |
|---|---|---|---|---|
${used.map((n) => {
  const u = uses[n], vols = [...new Set(u.map((q) => q.vol))].join(", "), files = [...new Set(u.map((q) => q.file.replace(/\.c$/, "")))].join(", ");
  const ex = u.map((q) => q.msg).find(Boolean) || "";
  return `| \`${n}\` | ${u.length} | ${esc(vols)} | ${files} | ${esc(ex)} |`;
}).join("\n")}

## Named but never played

These are in NetHack's list but no code plays them (yet). A pack can leave them out.

${unused.map((n) => `\`${n}\``).join(", ")}
`;
mkdirSync(join(OUT, "template"), { recursive: true });
writeFileSync(join(OUT, "EVENTS.md"), md);

// ---------------------------------------------------------------- template/pack.json
const slot = (when) => ({ files: [], gain_db: 0, _when: when });
const pack = {
  format: 1,
  name: "My sound pack",
  author: "",
  license: "",
  _help: "Fill in files (paths inside this folder; several = picked in turn) for the sounds you cover, delete the rest. gain_db raises or lowers one. Every sound used needs its source and licence in credits. See ../README.md and ../EVENTS.md.",
  credits: [{ file: "", title: "", author: "", source: "", license: "" }],
  sounds: {
    ...Object.fromEntries(OURS.map(([k, w]) => [k, slot(w)])),
    ...Object.fromEntries(INSTR.map(([k, w]) => [`notes.${k}`, { ...slot(`The hero plays notes on: ${w}.`), notes: { A: [], B: [], C: [], D: [], E: [], F: [], G: [] } }])),
    ...Object.fromEntries(used.map((n) => { const ex = uses[n].map((q) => q.msg).find(Boolean); return [n, slot(ex ? `e.g. "${ex}"` : `see EVENTS.md (${uses[n].map((q) => q.file).join(", ")})`)]; })),
  },
};
writeFileSync(join(OUT, "template", "pack.json"), JSON.stringify(pack, null, 2) + "\n");
console.log(`sound-packs: ${used.length} NetHack sounds (${unused.length} named but unused), ${OURS.length} ours, ${INSTR.length} instruments`);
