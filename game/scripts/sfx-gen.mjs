// Generated sound candidates: ElevenLabs Sound Effects v3 on fal.ai, from the prompts in game/sfx-prompts.json.
//
//   node game/scripts/sfx-gen.mjs            generates what's missing (files already there are kept)
//   node game/scripts/sfx-gen.mjs step-dirt  only these slots
//
// The key comes from game/.fal.env (FAL_KEY=..., git-ignored). Files go to game/web/sounds/gen/ (git-ignored, like
// all recordings) with a manifest.json that game/web/sfx.html reads, where they're judged by ear in our mix.
// Cost: $0.002 a second of audio. Commercial use: the model page carries fal's "Commercial use" badge (2026-12-02).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const GAME = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(GAME, "web/sounds/gen");
const KEY = (readFileSync(join(GAME, ".fal.env"), "utf8").match(/^FAL_KEY=(.+)$/m) || [])[1]?.trim();
if (!KEY) { console.error("no FAL_KEY in game/.fal.env"); process.exit(1); }
const SPEC = JSON.parse(readFileSync(join(GAME, "sfx-prompts.json"), "utf8"));
const only = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });

async function gen(text, o) {
  const body = { text, prompt_influence: o.influence ?? SPEC.influence ?? .45, output_format: "mp3_44100_192" };
  if (o.dur) body.duration_seconds = o.dur;
  if (o.loop) body.loop = true;
  for (let tries = 0; ; tries++) {
    const r = await fetch("https://fal.run/elevenlabs/sound-effects/v3", { method: "POST", headers: { Authorization: `Key ${KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.ok) { const j = await r.json(); const a = await fetch(j.audio.url); if (!a.ok) throw new Error("download " + a.status); return Buffer.from(await a.arrayBuffer()); }
    const msg = (await r.text()).slice(0, 300);
    if (tries < 2 && (r.status === 429 || r.status >= 500)) { await new Promise((res) => setTimeout(res, 3000 * (tries + 1))); continue; }
    throw new Error(`${r.status} ${msg}`);
  }
}

const jobs = [];
for (const s of SPEC.slots) {
  if (s.files || (only.length && !only.includes(s.k))) continue;   // files: made by hand (an edit of a pick), nothing to generate
  for (let i = 1; i <= (s.n || 5); i++) {
    const f = `${s.k}-${i}.mp3`;
    if (!existsSync(join(OUT, f))) jobs.push({ s, f, text: s.prompt + (s.noStyle ? "" : ", " + SPEC.style) });
  }
}
let sec = 0;
console.log(`${jobs.length} to generate`);
const run = async () => {
  for (let j; (j = jobs.shift());) {
    try { writeFileSync(join(OUT, j.f), await gen(j.text, j.s)); sec += j.s.dur || 5; console.log("ok  ", j.f); }
    catch (e) { console.log("FAIL", j.f, e.message); }
  }
};
await Promise.all([run(), run(), run(), run()]);

// the manifest for sfx.html: every slot with the files that exist
const man = SPEC.slots.map((s) => ({ k: s.k, name: s.name, when: s.when, play: s.play, prompt: s.prompt, c: (s.files || [...Array(s.n || 5)].map((_, i) => `${s.k}-${i + 1}.mp3`)).filter((f) => existsSync(join(OUT, f))) }));
writeFileSync(join(OUT, "manifest.json"), JSON.stringify(man, null, 1));
console.log(`done; about ${Math.round(sec)} s of audio, about $${(sec * .002).toFixed(2)}`);
