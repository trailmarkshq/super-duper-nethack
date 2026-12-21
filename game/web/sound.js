/* Sound, first pass, as style frames: the same moments in four sonic identities (F8 switches, Look → Sound).

   - Cinematic: film craft. Layered blows, the room ducking before a kill, bass kept for big moments, HRTF
     placement, reverb sized from the map.
   - Close and dry: intimate foley. Small sounds, near and tight: cloth, the lamp's handle, teeth and steel. No sub,
     no ducking, little room.
   - Lo-fi: the twin of the pixel rendering. The cinematic mix rendered at low resolution (12 kHz, 10 bits, a faint
     grain), so it sounds remembered.
   - Sparse: almost no foley. The room hums, the lamp sings faintly, and the rare event is a tonal moment: a blow
     is a muted note, a kill a stone bell.

   Shared rules: silence is the material, and the most frequent sound (the feet) is the quietest, at or under the
   room. It's mixed for headphones. Everything is synthesised (noise, filters, oscillators); no recordings yet.
   Times passed in are seconds from now (`in`); positions are squares relative to the hero (x east, z south).

   Air and tap (2026-12-10, the default): only two things sound. The level's air, which has its own voice on every
   level (seeded, so it means nothing and gives nothing away) and follows the branch and the depth; and the tap,
   one small physical sound the hero makes for everything they do: a tap per square walked, one per other command
   that takes time. The tap is coloured only by what the player already knows: the floor under them, the room as
   far as it's been seen (corridor dry, a hall with a tail), the camera's distance, and Burdened / Levitation from
   the status line. Next, one at a time: the sounds NetHack itself names (soundlib, "You hear"). */

const TREAD = .17, CLIMB = .18;   // world3d's TREAD_T / CLIMB_T
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const BLADE = new Set(["thrust", "chop", "slash", "great", "mthrust", "mslash", "reach"]);
const FLESH = new Set(["bite", "claw", "sting", "tent", "hug", "touch", "engulf", "lunge", "pounce", "peck", "rear", "coil"]);   // (the last four: bites and claws by body, motions.js forBody)
/* recordings (CC0, from Freesound; picked by ear on cc0.html, 2026-11-23), kept in sounds/<name>.mp3, which git
   ignores: a checkout without them plays the synthesised sounds. u = the Freesound preview each came from. pk = the
   peak (dBFS) each plays at by default, busG = its bus's gain at the usual view (so pk is what you hear there);
   room is set by loudness instead (rms -40). Until one has loaded, the synthesised sound plays in its place.
   gen: generated sounds (ElevenLabs on fal.ai, 2026-12-02: scripts/sfx-gen.mjs into sounds/gen/, judged on
   sfx.html, whose picks this reads from localStorage). The first of these slots with a pick plays that pick
   ("silence": nothing, "ours": the recording or synthesis as before); with no pick anywhere, every candidate of the
   first slot plays in turn. Generated ones win over the CC0 recording under the same name. */
const SMP = {
  room:   { u: "530/530161_2683450", rms: -40, gen: ["room-edit", "room"] },        // Dungeon Air, Flamiffer
  hit:    { u: "321/321810_5501856", pk: -21, busG: .37, gen: ["hit-flesh"] },   // Blocking Arm With Hand, mmasonghi
  hitMetal:  { pk: -21, busG: .37, gen: ["hit-metal"] },
  hitChitin: { pk: -22, busG: .37, gen: ["hit-chitin"] },
  swish:  { u: "352/352719_6513636", pk: -28, busG: .37 },   // Woosh (stick swung in the air), Dalesome
  fall:   { u: "417/417994_7482766", pk: -18, busG: .37, gen: ["fall"] },   // Body fall, DylanTheFish
  dopen:  { u: "702/702171_12873144", pk: -23, busG: .94, gen: ["door-creak", "door-open"] },  // Door Opening, Foxfire-
  dclose: { u: "216/216879_4049088", pk: -20, busG: .94, gen: ["door-close"] },   // squeaky wooden door solid close, CastIronCarousel
  pickup: { u: "422/422709_8457618", pk: -26, busG: .94, gen: ["pickup"] },   // inspect item, niamhd00145229
  coins:  { u: "121/121990_943560", pk: -25, busG: .94, gen: ["coins"] },    // coinBag, tomf_
  dlock:  { u: "321/321087_1196020", pk: -25, busG: .94, gen: ["door-locked"] },   // Door Locked, BenjaminNelan
  dstuck: { pk: -22, busG: .94, gen: ["door-stuck"] },
  dkick:  { u: "411/411694_5218537", pk: -9, busG: .94 },    // DoorKick2, deoking
  dcrash: { u: "447/447922_9159316", pk: -7, busG: .94, gen: ["door-kick"] },    // Thud / Falling on wooden floor, Breviceps
  quaff:  { u: "574/574077_10443988", pk: -26, busG: .94, gen: ["quaff"] },  // Potion - drink - swallow, ValentinPetiteau
  eat:    { u: "392/392883_3530854", pk: -26, busG: .94, gen: ["eat"] },   // Hard Candy / Bone Crunch, clif_creates
  stairs: { u: "397/397921_7590410", pk: -22, busG: .9 },    // Walk Down The Stairs, nozefian
  stairsDown: { pk: -22, busG: .9, gen: ["stairs-down"] },
  drip:   { u: "166/166325_2104797", pk: -36, busG: .27 },   // Water_drop_9, deleted_user_2104797
  sink:   { u: "369/369137_4067257", pk: -10, busG: .94 },   // VSH-35 knuckle rattle metal pipe, newagesoup
  // generated only: things in the hands, traps, boulders, missiles, and what you hear out of sight
  boulder:  { pk: -22, busG: .94, gen: ["boulder-rumble", "boulder"] },
  unlock:   { pk: -26, busG: .94, gen: ["unlock"] },
  chest:    { pk: -25, busG: .94, gen: ["chest"] },
  wear:     { pk: -28, busG: .94, gen: ["wear"] },
  drop:     { pk: -27, busG: .94, gen: ["drop"] },
  beartrap: { pk: -14, busG: .94, gen: ["beartrap"] },
  trapdoor: { pk: -12, busG: .94, gen: ["trapdoor"] },
  missFly:  { pk: -28, busG: .37, gen: ["missile-fly"] },
  missLand: { pk: -26, busG: .94, gen: ["missile-land"] },
  heardDig: { pk: -22, busG: .94, gen: ["heard-dig"] },
  heardDoor: { pk: -22, busG: .94, gen: ["heard-door"] },
  heardReg: { pk: -22, busG: .94, gen: ["heard-register"] },
  // air and tap: the hero's attack, one sound for every blow they swing (the user's pick of the generated blows)
  strike:   { pk: -22, busG: 1, url: "./audio/strike.mp3" },   // hit-flesh-4: generated (ElevenLabs via fal.ai, 2026-12-02), the user's pick
};
const SILENT = [];   // a slot picked as "Silence": nothing plays, and nothing stands in for it
export const STYLES = { hush: "Air and tap", film: "Cinematic", dry: "Close and dry", lofi: "Lo-fi", sparse: "Sparse" };
export const OFFERED = ["hush"];   // what Look → Sound and F8 offer (the older style frames stay in the code)
/* air and tap's levels, measured in the game (2026-12-10, master at .8, the usual view): the recorded air -4.5 dB
   = about -39 dBFS RMS on a gloomy level, as the room was when the user liked it ("so gloomy"); the tap peaks
   about -27 on a step. No synthesised draught (airK 0): raised to be heard, it came off as white noise, hard on
   the ears (user, 2026-12-10). Console knobs: sdnethack.sound.tapG (the tap), Look → Volume (everything). */
/* the hall (Dlvl 1-2): a soft echo of what the hero does, nothing else. v1, a chord the air kept sounding, was "a
   permanent drone"; v2, the chord rung by every step, "too loud and too much"; v3, wind chimes ("skip the chimes")
   and one repeat of the step ("just sounds like the sound repeated") (user, 2026-12-10). Now the echo is many
   reflections (echoNet), the first about 12 dB under the step. */
const HUSH = { recDb: -4.5, airK: 0, echoG: .4 };   // echoG: the echo's first reflections peak about -40, 13 dB under the step (measured)
const GLOOM_HP = 141;   // the highpass on the lightest floors (Dlvl 1–2): the gloom's rumble taken out
/* The sounds the game ships, in web/audio/ (tracked, credited in audio/CREDITS.txt and licenses/THIRD-PARTY-NOTICES).
   The air and the attack are AI-generated (ElevenLabs via fal.ai), which Steam's content survey discloses; Gehennom's
   air is a CC0 recording. (2026-12-21: CC0 recordings replaced the two for a day, a crypt air and a sword hit, picked
   by ear on air.html; after playing with them the user went back to these.)
   web/sounds/ is the local workshop (git-ignored): candidates and the older experiments, never shipped. */
const AIR_MAIN = "./audio/air.wav";   // the air: generated room-1, its drip cut, looped (15.3 s; woven in play)
const AIR_GEHENNOM = "./audio/gehennom.wav";   // Gehennom's own: Grubzyy's dungeon loop, the far choir (the user's idea, 2026-12-10)
/* the weave: the air never plays as a loop. Stretches of 7-13 s from anywhere in the recording, each a hair off
   pitch, crossfaded over 3 s at equal power, so nothing in it comes back on a beat (the user found the 15 s loop
   repetitive in play). Gehennom's loop is music-like and plays whole. sdnethack.sound.weave = false: plain loop */
const XF = 3, UP = new Float32Array(64).map((_, i) => Math.sin(i / 63 * Math.PI / 2)), DOWN = UP.slice().reverse();

/* each branch's air: brown = the low room weight, lp its colour, air = the draught's level and pitch, sub = a
   pressure you barely hear, f0 = the note the room hums on (Sparse), drip = how wet it is (drops a minute / 10) */
function bedFor(where, seed = 0) {
  const B = bedBranch(where), d = where?.depth || 1;
  /* the level's own voice: the same level always sounds the same, and the differences mean nothing (they come
     from the level's number, like its fog's draught). rate pitches the recorded air, gust = seconds between
     shifts of the draught, airK its strength, airFk its colour */
  const h = (salt) => { let x = Math.imul((seed | 0) ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296; };
  const main = !/Mines|Sokoban|Gehennom|Quest|Vlad|Astral|Earth|Air|Fire|Water/i.test(where?.dname || ""), top = main && d <= 2;   // the kept top levels: nearer the surface
  /* gloom, shifted two levels down (user, 2026-12-10, twice: still "too gloomy at level 1 and 2"; "at that point
     we're basically in a greek basement, so it's more like a spa at level 1 than a dungeon"). Dlvl 1-2 have no
     dungeon air at all (roomK 0) but the hall: an echo and its harmony (spa). The air comes in on Dlvl 3, light
     (thinned rumble, quieter) through Dlvl 4, darkening from 5, full from 8. */
  const gloom = /Gehennom|Vlad/i.test(where?.dname || "") ? 1 : [.1, .1, .1, .1, .1, .45, .72, .9][d] ?? 1, lift = 1 - gloom;
  /* the hall (Dlvl 1-2 of the Dungeons, a trace on 3): plastered stone that rings. Its harmony is the room's own
     resonance, an open chord (no melody, no rhythm) that the air keeps faintly sounding and every step sets
     ringing; each of the two levels has its own. */
  const spa = main ? [0, 1, .8, .25][d] ?? 0 : 0;
  const HALL = { 1: [130.81, [1, 1.5, 2, 2.5, 3, 4]], 2: [110, [1, 1.5, 2, 2.25, 3, 3.75]], 3: [98, [1, 1.5, 2, 3, 4, 4.5]] }[d] || [98, [1, 1.5, 2, 3, 4, 4.5]];
  return Object.assign(B, {
    airFile: /Gehennom/i.test(where?.dname || "") ? AIR_GEHENNOM : null,
    roomK: main ? [0, 0, 0, .7][d] ?? 1 : 1, spa, root: HALL[0], chord: HALL[1],
    gloomDb: -4 * lift, gloomHp: 20 + (GLOOM_HP - 20) / Math.pow(.9, 1.4) * Math.pow(lift, 1.4),
    rate: (top ? 1.04 : 1 - .1 * clamp((d - 3) / 20, 0, 1)) * (.93 + .1 * h(1)),
    recLp: top ? 9000 : 2400 + 4200 * clamp(1 - (d - 1) / 18, 0, 1) * (.8 + .4 * h(2)),
    gust: 2.5 * (.6 + .9 * h(3)), airK: (top ? 1.3 : 1) * (.7 + .6 * h(4)), airFk: .8 + .45 * h(5),
  });
}
function bedBranch(where) {
  const n = where?.dname || "", d = where?.depth || 1, k = clamp((d - 1) / 14, 0, 1);
  if (/Sokoban/i.test(n)) return { brown: .18, lp: 140, air: .004, airF: 700, sub: 0, f0: 0, drip: 0 };          // perfectly still
  if (/Gehennom/i.test(n)) return { brown: .95, lp: 95, air: .03, airF: 260, sub: .5, f0: 36.7, drip: 0 };         // too hot for water
  if (/Mines/i.test(n)) return { brown: .5, lp: 220, air: .05, airF: 1100, sub: .08 + .12 * k, f0: 61.7, drip: .25 };   // dry dust
  if (/Quest|Vlad|Astral|Earth|Air|Fire|Water/i.test(n)) return { brown: .7, lp: 130, air: .03, airF: 500, sub: .3, f0: 41.2, drip: .6 };
  return { brown: .45 + .35 * k, lp: 170 - 50 * k, air: .02 + .02 * k, airF: 520 - 140 * k, sub: .04 + .3 * k, f0: 55 * Math.pow(2, -5 * k / 12), drip: .55 + .6 * k };   // wetter the deeper
}

/* the lo-fi render: hold each sample for `hold` samples, round to `bits` */
const CRUSH = `class C extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: "hold", defaultValue: 4 }, { name: "bits", defaultValue: 10 }]; }
  constructor() { super(); this.ph = 0; this.h = [0, 0]; }
  process(ins, outs, P) {
    const i = ins[0], o = outs[0]; if (!i || !i.length) return true;
    const hold = P.hold[0], q = Math.pow(2, P.bits[0] - 1);
    for (let n = 0; n < o[0].length; n++) {
      if (++this.ph >= hold) { this.ph -= hold; for (let c = 0; c < o.length; c++) this.h[c] = Math.round((i[c] || i[0])[n] * q) / q; }
      for (let c = 0; c < o.length; c++) o[c][n] = this.h[c];
    }
    return true;
  }
}
registerProcessor("sdnethack-crush", C);`;

export class Sound {
  constructor(opts = {}) {
    this.mode = "hush"; this.vol = .8;   // air and tap, on by default (2026-12-10; new storage key, so the parked "off" doesn't carry over)
    try { const s = JSON.parse(localStorage.getItem("sdnethack-sound-v5") || "null"); if (s) { if (s.mode in STYLES || s.mode === "off") this.mode = s.mode; if (s.vol != null) this.vol = s.vol; } } catch (e) { /* no storage */ }
    this.where = null; this.open = .4; this.lampK = 0; this.nextDrift = 0; this.seed = 0; this.windX = 0; this.tapG = 1;
    if (opts.ctx) this.build(opts.ctx);
  }
  save() { try { localStorage.setItem("sdnethack-sound-v5", JSON.stringify({ mode: this.mode, vol: this.vol })); } catch (e) { /* no storage */ } }
  get on() { return !!this.ctx && this.mode !== "off"; }
  get full() { return this.on && this.mode !== "hush"; }   // the style frames' whole set: events, lamp, water, feet
  get S() { return this.mode === "off" ? "film" : this.mode; }   // the style in force

  /* the audio device opened and the graph built ahead, behind the loading screen (main.js), held suspended so
     nothing plays before a key: on the first key all that was about 200ms in one frame, the first step's hitch
     (2026-12-21). The browser allows a context before a gesture, it just starts suspended; unlock resumes it */
  prepare() {
    if (this.mode === "off" || this.ctx) return;
    const C = globalThis.AudioContext || globalThis.webkitAudioContext; if (!C) return;
    this.build(new C({ latencyHint: "interactive" }));
    if (this.ctx.state === "running") this.ctx.suspend();   // (a desktop window may start it running)
  }
  /* the browser lets audio start only from a key or a click */
  unlock() {
    if (this.mode === "off") return;   // off costs nothing: no audio graph, no files loaded
    if (!this.ctx) { const C = globalThis.AudioContext || globalThis.webkitAudioContext; if (!C) return; this.build(new C({ latencyHint: "interactive" })); }
    if (this.ctx.state === "suspended" && this.mode !== "off") this.ctx.resume();
  }
  setMode(m) {
    const changed = m !== this.mode; this.mode = m; this.save(); if (!this.ctx) this.unlock(); if (!this.ctx) return;
    if (m === "off") { this.master.gain.setTargetAtTime(0, this.ctx.currentTime, .05); return; }
    if (this.ctx.resume) this.ctx.resume();
    this.master.gain.setTargetAtTime(this.vol, this.ctx.currentTime, .05);
    if (changed || !this.bed) this.startBed(); this.space(this.open);
  }
  setVol(v) { this.vol = v; this.save(); if (this.ctx && this.mode !== "off") this.master.gain.setTargetAtTime(v, this.ctx.currentTime, .05); }

  // ------------------------------------------------------------------ the graph
  build(ctx) {
    this.ctx = ctx; const c = ctx, sr = c.sampleRate;
    const mk = (fn) => { const b = c.createBuffer(1, sr * 4, sr), d = b.getChannelData(0); fn(d); let p = 0; for (const v of d) p = Math.max(p, Math.abs(v)); for (let i = 0; i < d.length; i++) d[i] /= p || 1; return b; };
    this.N = {
      w: mk((d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }),
      p: mk((d) => { let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b0 = .99886 * b0 + w * .0555179; b1 = .99332 * b1 + w * .0750759; b2 = .969 * b2 + w * .153852; b3 = .8665 * b3 + w * .3104856; b4 = .55 * b4 + w * .5329522; b5 = -.7616 * b5 - w * .016898; d[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * .5362; b6 = w * .115926; } }),
      b: mk((d) => { let l = 0; for (let i = 0; i < d.length; i++) { l = (l + .02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l; } }),
    };
    // the end of the chain: hurt (a muffle when you're struck) → [lo-fi render] → glue → limiter → soft clip → volume
    this.master = c.createGain(); this.master.gain.value = this.mode === "off" ? 0 : this.vol;
    const clip = c.createWaveShaper(); { const n = 2048, cu = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; cu[i] = Math.tanh(x * 1.1) / Math.tanh(1.1); } clip.curve = cu; clip.oversample = "4x"; }
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = .001; lim.release.value = .12;
    this.glue = c.createDynamicsCompressor(); this.glue.knee.value = 6; this.glue.attack.value = .015; this.glue.release.value = .25; this.glue.threshold.value = -16; this.glue.ratio.value = 2;
    this.hurt = c.createBiquadFilter(); this.hurt.type = "lowpass"; this.hurt.frequency.value = 20000; this.hurt.Q.value = .5;
    this.mix = c.createGain();
    this.clean = c.createGain(); this.crushed = c.createGain(); this.crushed.gain.value = 0;
    this.mix.connect(this.hurt); this.hurt.connect(this.clean).connect(this.glue);
    this.crushed.connect(this.glue); this.glue.connect(lim).connect(clip).connect(this.master).connect(c.destination);
    // the lo-fi path joins when its worklet has loaded; the grain is a faint hiss under it, like the picture's
    this.grain = c.createGain(); this.grain.gain.value = 0; { const s = c.createBufferSource(); s.buffer = this.N.w; s.loop = true; const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 1500; s.connect(hp).connect(this.grain).connect(this.glue); s.start(); }
    this.ready = (async () => {
      try {
        const url = URL.createObjectURL(new Blob([CRUSH], { type: "text/javascript" }));
        await c.audioWorklet.addModule(url);
        const cr = new AudioWorkletNode(c, "sdnethack-crush", { outputChannelCount: [2] }), lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 5500; lp.Q.value = .4;
        this.hurt.connect(cr).connect(lp).connect(this.crushed);
      } catch (e) { /* no worklets: lo-fi plays clean */ this.noCrush = true; if (this.S === "lofi") this.applyMode(); }
    })();
    // buses. The bed, the lamp and the feet can be ducked (the hole before a big blow); the blows can't.
    this.duck = c.createGain(); this.duck.connect(this.mix);
    // the camera is the microphone: zoomed out, what's close to the hero (feet, lamp) falls back and the blows recede (view())
    this.zNear = c.createGain(); this.zNear.connect(this.duck); this.zFx = c.createGain(); this.zFx.connect(this.mix);
    this.amb = c.createGain(); this.amb.connect(this.duck);
    this.lampB = c.createGain(); this.lampB.connect(this.zNear);
    this.feet = c.createGain(); this.feet.connect(this.zNear);
    this.fx = c.createGain(); this.fx.connect(this.zFx);
    // fights have their own bus: it follows how far in you've zoomed yourself (view(), pull), quiet at the usual view
    this.fight = c.createGain(); this.zFight = c.createGain(); this.fight.connect(this.zFight).connect(this.mix);
    // water (drips, a fountain): zoomed like what's near you, and duckable
    this.water = c.createGain(); this.water.connect(this.duck);
    // the sub: a touch of saturation gives it a body you hear as well as feel (one for the world, one for fights)
    const mkSub = (dest) => { const g = c.createGain(), ws = c.createWaveShaper(), n = 1024, cu = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; cu[i] = Math.tanh(x * 1.8) / Math.tanh(1.8); } ws.curve = cu; const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 320; g.connect(ws).connect(lp).connect(dest); return g; };
    this.sub = mkSub(this.fx); this.fsub = mkSub(this.fight);
    // the room: a short stone room and a long hall, crossfaded by how open the map is around you
    this.wet = c.createGain();
    this.rvS = c.createConvolver(); this.rvS.buffer = this.impulse(.7, 6000, .9);
    this.rvL = c.createConvolver(); this.rvL.buffer = this.impulse(2.8, 3800, .55);
    this.rvH = c.createConvolver(); this.rvH.buffer = this.impulse(2.3, 8000, 1);   // air and tap's hall (Dlvl 1-2): plaster and stone, bright, long
    this.gS = c.createGain(); this.gL = c.createGain(); this.gH = c.createGain(); this.gH.gain.value = 0;
    this.wet.connect(this.gS).connect(this.rvS); this.wet.connect(this.gL).connect(this.rvL); this.wet.connect(this.gH).connect(this.rvH);
    this.rvRet = c.createGain(); this.rvS.connect(this.rvRet); this.rvL.connect(this.rvRet); this.rvH.connect(this.rvRet); this.rvRet.connect(this.mix);
    this.listen();
    this.startBed(); this.space(this.open);
    this.loadSmp();
  }
  /* fetch and decode one recording, measured (peak, loudness) and its leading silence skipped; null if it fails */
  async decode(u, air = false) {
    try {
      const r = await fetch(new URL(u, import.meta.url)); if (!r.ok) return null;
      const b = await this.ctx.decodeAudioData(await r.arrayBuffer());
      const chs = [...Array(b.numberOfChannels)].map((_, i) => b.getChannelData(i));
      let pk = 0, e = 0; for (const d of chs) for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > pk) pk = v; e += v * v; }
      let st = 0; find: for (let i = 0; i < b.length; i++) for (const d of chs) if (Math.abs(d[i]) > pk * .03) { st = i; break find; }
      const A = { b, pk: pk || 1, rms: Math.sqrt(e / (b.length * chs.length)) || 1e-4, off: Math.max(0, st / b.sampleRate - .005) };
      if (air) {   // the air: its loudness also through the lightest gloom's highpass, so every recording keeps its level on every floor
        const thru = async (f) => {   // its loudness above f Hz (what's under 20 is felt at most, and the air's filter takes it out)
          const O = new OfflineAudioContext(1, b.length, b.sampleRate), src = O.createBufferSource(), hp = O.createBiquadFilter();
          src.buffer = b; hp.type = "highpass"; hp.Q.value = .5; hp.frequency.value = f; src.connect(hp).connect(O.destination); src.start();
          const d = (await O.startRendering()).getChannelData(0); let eh = 0; for (let i = 0; i < d.length; i++) eh += d[i] * d[i];
          return Math.sqrt(eh / d.length) || A.rms;
        };
        A.rms = await thru(20); A.rmsHp = await thru(GLOOM_HP);
      }
      return A;
    } catch (e) { return null; }   // offline or blocked: the synthesised sound stays
  }
  /* the gloom's gain in dB for this place, plus what the highpass takes out of this recording put back */
  gloomGain(P, A) {
    const k = clamp((P.gloomHp - 20) / (GLOOM_HP - 20), 0, 1), comp = A?.rmsHp ? clamp(20 * Math.log10(A.rms / A.rmsHp), 0, 24) : 0;
    return Math.pow(10, (P.gloomDb + comp * k) / 20);
  }
  /* air and tap, a test on localhost (Look → Air): play another recording as the level's air, through the same
     gloom, voice and level. url null = the game's own air (AIR_MAIN). Kept in localStorage across reloads. */
  get airUrl() { try { return localStorage.getItem("sdnethack-air-test") || null; } catch (e) { return null; } }
  async setAir(url, keep = true) {
    if (keep) try { if (url) localStorage.setItem("sdnethack-air-test", url); else localStorage.removeItem("sdnethack-air-test"); } catch (e) { /* no storage */ }
    else this.airOverride = url;   // air.html: only this page
    if (!this.ctx) return false;
    const A = await this.loadAir(url || AIR_MAIN); if (!A) return false;
    await this.ensureAir(); return true;
  }
  /* the attack, the same kind of test (air.html, 2026-12-21: CC0 candidates for the generated clink): another
     recording as the strike, cut and played as the strike is. url null = the game's own (SMP.strike.url) */
  get strikeUrl() { try { return localStorage.getItem("sdnethack-strike-test") || null; } catch (e) { return null; } }
  async setStrike(url, keep = true) {
    if (keep) try { if (url) localStorage.setItem("sdnethack-strike-test", url); else localStorage.removeItem("sdnethack-strike-test"); } catch (e) { /* no storage */ }
    if (!this.ctx || !this.smp) return false;
    const C = this.strikeCache ||= new Map(), k = url || SMP.strike.url;
    if (!C.has(k)) C.set(k, this.decode(k).then((A) => A || (C.delete(k), null)));
    const A = await C.get(k); if (!A) return false;
    const set = [A]; set.db = 0; this.smp.strike = set; this.genUsed.strike = url || SMP.strike.url; return true;
  }
  /* the recording the air plays on ordinary levels: the test's choice, or ours */
  airBase() { return this.airOverride !== undefined ? this.airOverride || AIR_MAIN : this.airUrl || AIR_MAIN; }
  /* air and tap: the air this place should have (Gehennom its own, elsewhere airBase), crossfaded in if it isn't */
  async ensureAir() {
    const B = this.bed; if (!B || this.S !== "hush") return;
    const want = B.P?.airFile || this.airBase(), weave = this.weave !== false && want !== AIR_GEHENNOM;
    if (B.airWant === want && B.airWeave === weave) return;
    B.airWant = want; B.airWeave = weave;
    const A = await this.loadAir(want);
    if (this.bed !== B || B.airWant !== want || !A) return;
    if (B.rec) { B.rec.stop(1.5); B.rec = null; }
    this.smp.room = [A]; this.roomSmp(A, want, weave);
  }
  /* one air, decoded and measured once (air.html loads them all up front) */
  loadAir(url) { const k = url || AIR_MAIN, C = this.airCache ||= new Map(); if (!C.has(k)) C.set(k, this.decode(k, true).then((A) => A || (C.delete(k), null))); return C.get(k); }
  /* fetch and decode the recordings; each one measured (peak, loudness) and its leading silence skipped */
  async loadSmp() {
    this.smp = {}; this.rr = {};
    if (typeof fetch !== "function" || this.ctx.startRendering) return;   // offline renders (the test page's measurer) stay synthesised
    const decode = (u) => this.decode(u, u === AIR_MAIN || u === this.airUrl);
    // the generated sounds and the picks made on sfx.html (the older styles only; air and tap plays what it ships)
    const hush = this.mode === "hush";
    let man = null, picks = {};
    if (!hush) try { const r = await fetch(new URL("./sounds/gen/manifest.json", import.meta.url), { cache: "no-store" }); if (r.ok) man = await r.json(); } catch (e) { /* none */ }
    try { picks = JSON.parse(localStorage.getItem("rehack-gen-picks") || "{}"); } catch (e) { /* none */ }
    const choose = (slots) => {
      for (const k of slots) {
        const p = picks[k]?.id; if (!p) continue;
        if (p === "silence") return "silence"; if (p === "ours") return null;
        if (man.find((s) => s.k === k)?.c.includes(p)) return { files: [p], db: picks[k].db || 0 };
      }
      const s = man.find((q) => q.k === slots[0]); return s?.c.length ? { files: s.c, db: 0 } : null;
    };
    this.genUsed = {};
    // air and tap loads only the attack here (the air comes with the level: ensureAir)
    for (const k of hush ? ["strike"] : Object.keys(SMP).filter((q) => !SMP[q].url)) (async () => {
      const g = hush ? { files: [this.strikeUrl || SMP[k].url], db: 0 } : man && SMP[k].gen ? choose(SMP[k].gen) : null;
      if (g === "silence") { this.smp[k] = SILENT; this.genUsed[k] = "silence"; return; }
      const urls = hush ? g.files : g ? g.files.map((f) => `./sounds/gen/${f}`) : SMP[k].u ? [`./sounds/${k}.mp3`] : [];
      const set = (await Promise.all(urls.map(decode))).filter(Boolean); if (!set.length) return;
      set.db = g?.db || 0; this.smp[k] = set; this.genUsed[k] = g ? g.files : "recording";
      if (k === "room") this.roomSmp();
    })();
  }
  /* play a recording into node d at time t; g scales it, rate pitches it. False if it isn't loaded (use the synth) */
  play(k, d, t, { g = 1, rate = 1, len = 0 } = {}) {
    const set = this.smp?.[k]; if (!set) return false; if (set === SILENT) return true;
    const A = set.length > 1 ? set[this.rr[k] = ((this.rr[k] ?? -1) + 1) % set.length] : set[0];   // several candidates: each in turn
    const c = this.ctx, s = c.createBufferSource(); s.buffer = A.b; s.playbackRate.value = rate;
    const G = c.createGain(); G.gain.value = Math.pow(10, (SMP[k].pk + (set.db || 0)) / 20) / A.pk / SMP[k].busG * g;
    const t0 = Math.max(t, c.currentTime);
    s.connect(G).connect(d); s.start(t0, A.off);
    if (len) { const g0 = G.gain.value; G.gain.setValueAtTime(g0, t0 + len); G.gain.setTargetAtTime(0, t0 + len, .022); s.stop(t0 + len + .2); }   // cut short: faded out from len on (seconds of the file)
    return true;
  }
  /* the recorded room replaces the synthesised one (Sparse keeps its hum) */
  roomSmp(A = this.smp?.room?.[0], url = null, weave = false) {
    const B = this.bed; if (!B || !A || B.rec || this.S === "sparse") return;
    const c = this.ctx, inN = c.createGain();
    const g = c.createGain(); g.gain.value = Math.pow(10, (SMP.room.rms + (this.smp.room.db || 0) + (this.S === "hush" ? HUSH.recDb : 0)) / 20) / A.rms / .026;   // the bed's out sits at .026
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = .4; lp.frequency.value = B.P?.recLp || 20000; B.recLp = lp;
    const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.Q.value = .5; hp.frequency.value = this.S === "hush" ? B.P?.gloomHp || 20 : 20; B.recHp = hp;
    const gg = c.createGain(); gg.gain.value = this.S === "hush" && B.P ? this.gloomGain(B.P, A) * B.P.roomK : 1; B.recGloom = gg; B.recOut = gg; B.recA = A;
    inN.connect(hp).connect(lp).connect(g).connect(gg).connect(B.out);
    const R = B.rec = { url, A, rate: B.P?.rate || 1, segs: new Set() };
    R.stop = (f = .5) => { clearInterval(R.timer); gg.gain.setTargetAtTime(0, c.currentTime, f / 3); setTimeout(() => R.segs.forEach((q) => { try { q.stop(); } catch (e) { /* stopped */ } }), f * 1000 + 1500); };
    if (!weave) {   // the whole recording, looped
      const s = c.createBufferSource(); s.buffer = A.b; s.loop = true; s.playbackRate.value = R.rate;
      s.connect(inN); s.start(0, rnd(0, A.b.duration)); R.segs.add(s);
      R.setRate = (r, t) => { R.rate = r; s.playbackRate.setTargetAtTime(r, t, .5); };
    } else {   // woven: a new stretch from somewhere else every 4-10 s (see XF)
      const seg = (t0) => {
        const len = rnd(7, 13), s = c.createBufferSource(), e = c.createGain();
        s.buffer = A.b; s.loop = true; s.playbackRate.value = R.rate * rnd(.985, 1.015);
        e.gain.value = 0; e.gain.setValueCurveAtTime(UP, t0, XF); e.gain.setValueCurveAtTime(DOWN, t0 + len - XF, XF);
        s.connect(e).connect(inN); s.start(t0, rnd(0, A.b.duration)); s.stop(t0 + len + .05);
        R.segs.add(s); s.onended = () => R.segs.delete(s);
        return t0 + len - XF;
      };
      R.next = c.currentTime + .05;
      R.tick = () => { const now = c.currentTime; while (R.next < now + 2) R.next = seg(Math.max(R.next, now + .03)); };
      R.timer = setInterval(R.tick, 400); R.tick();
      R.setRate = (r) => { R.rate = r; };   // the next stretches take it
    }
    if (this.S === "hush") B.brW.gain.setTargetAtTime(0, c.currentTime, .5);
    else B.syn.gain.setTargetAtTime(0, c.currentTime, .5);
  }
  /* things in the hands: pickup, coins, quaff, eat, unlock, chest, wear, drop; and what happens to you: beartrap,
     trapdoor. At you, one at a time (a pile picked up is a few in a row) */
  act(k) {
    if (!this.full) return;
    const t = Math.max(this.T(0), this.actNext || 0); this.actNext = t + .14;
    this.play(k, this.at(.08, .1, this.fx, .15), t, { rate: rnd(.96, 1.04) });
  }
  /* a stone room's impulse: a few early reflections, then a decaying tail that darkens as it goes */
  impulse(rt, bright, er) {
    const c = this.ctx, sr = c.sampleRate, n = Math.ceil(sr * (rt + .1)), b = c.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, env = Math.exp(-6.9 * t / rt) * Math.min(1, t / .006), f = bright * Math.exp(-t * 2.2 / rt) + 300, a = 1 - Math.exp(-2 * Math.PI * f / sr);
        lp += a * ((Math.random() * 2 - 1) - lp); d[i] = lp * env * .6;
      }
      for (let k = 0; k < 7; k++) { const at = Math.floor(sr * rnd(.004, .045) * (rt > 1.5 ? 1.8 : 1)); if (at < n) d[at] += er * rnd(.3, .8) * (Math.random() < .5 ? -1 : 1); }
    }
    return b;
  }
  listen() {
    const L = this.ctx.listener;
    if (L.positionX) { L.positionX.value = 0; L.positionY.value = 0; L.positionZ.value = 0; L.forwardX.value = 0; L.forwardY.value = 0; L.forwardZ.value = -1; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0; }
    else { L.setPosition(0, 0, 0); L.setOrientation(0, 0, -1, 0, 1, 0); }
  }
  /* the style's mix: which buses speak and how loud, the lo-fi render, the grain */
  applyMode() {
    const t = this.ctx.currentTime, S = this.S;
    const lv = { hush: { amb: 1, lampB: 0, feet: 1, sub: 1, fsub: 1 }, film: { amb: 1, lampB: 1, feet: 1, sub: 1, fsub: 1 }, lofi: { amb: 1.2, lampB: 1, feet: 1, sub: 1, fsub: 1 }, dry: { amb: .6, lampB: 3.2, feet: .8, sub: 0, fsub: 0 }, sparse: { amb: 1, lampB: 1, feet: 0, sub: 1, fsub: 1 } }[S];
    for (const k in lv) this[k].gain.setValueAtTime(lv[k], t);
    const lo = S === "lofi" && !this.noCrush;
    this.clean.gain.setValueAtTime(lo ? 0 : 1, t); this.crushed.gain.setValueAtTime(lo ? 1 : 0, t); this.grain.gain.setValueAtTime(lo ? .0003 : 0, t);
    this.duck.gain.cancelScheduledValues(t); this.duck.gain.setValueAtTime(1, t);
  }

  // ------------------------------------------------------------------ building blocks
  T(dt) { return this.ctx.currentTime + Math.max(0, dt || 0) + .01; }
  /* where a sound sits: HRTF around your head, a square ~1 m (south is a little behind you, as the camera looks
     north). Returns the node to feed, which goes to `bus` and, by `wet`, to the room. */
  at(x, z, bus, wet = .25) {
    const c = this.ctx; let n;
    if (x != null && (x || z)) {
      n = c.createPanner(); n.panningModel = "HRTF"; n.distanceModel = "inverse"; n.refDistance = 1.2; n.rolloffFactor = .5;
      const px = x * 1.1, pz = z * .6, py = .3;
      if (n.positionX) { n.positionX.value = px; n.positionY.value = py; n.positionZ.value = pz; } else n.setPosition(px, py, pz);
    } else n = c.createGain();
    n.connect(bus);
    if (wet > 0) { const s = c.createGain(); s.gain.value = wet; n.connect(s).connect(this.wet); }
    return n;
  }
  /* filtered noise with an envelope */
  burst(dest, t, { n = "w", ft = "bandpass", f = 1000, f1, q = 1, a = .002, d = .1, g = .5, rate = 1 }) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.N[n]; s.playbackRate.value = rate;
    const fl = c.createBiquadFilter(); fl.type = ft; fl.Q.value = q; fl.frequency.setValueAtTime(f, t); if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + a + d);
    const e = c.createGain(); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + a); e.gain.exponentialRampToValueAtTime(.0001, t + a + d);
    s.connect(fl).connect(e).connect(dest); s.start(t, rnd(0, 3)); s.stop(t + a + d + .05);
  }
  /* an oscillator with a pitch glide and an envelope */
  tone(dest, t, { f = 60, f1, type = "sine", a = .004, d = .3, g = .5, hold = 0 }) {
    const c = this.ctx, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + a + hold + d);
    const e = c.createGain(); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + a); if (hold) e.gain.setValueAtTime(g, t + a + hold); e.gain.exponentialRampToValueAtTime(.0001, t + a + hold + d);
    o.connect(e).connect(dest); o.start(t); o.stop(t + a + hold + d + .05);
  }
  /* struck metal or stone: inharmonic partials, each dying at its own rate */
  ring(dest, t, { f = 1800, g = .1, d = .5, R = [[1, 1, 1], [2.32, .6, .6], [3.71, .4, .45], [5.12, .25, .3]], a = .001 }) {
    for (const [r, k, dd] of R) this.tone(dest, t, { f: f * r * rnd(.997, 1.003), a, d: d * dd, g: g * k });
  }
  /* the hole and the breath: the bed, lamp and feet go quiet from t0, come back from t1 (not in Close and dry) */
  hole(t0, depth, t1, back = .6) {
    if (this.S === "dry") return;
    const g = this.duck.gain; g.cancelScheduledValues(t0); g.setTargetAtTime(depth, t0, .03); g.setTargetAtTime(1, t1, back);
  }
  /* a stick-slip creak: the lamp's handle in its bail, or old wood */
  creak(d, t, { f = 1500, n = 9, g = .02, len = .18 }) {
    for (let i = 0; i < n; i++) { const u = i / n; this.burst(d, t + len * u * u, { f: f * (1 + .35 * u) * rnd(.97, 1.03), q: 9, a: .0005, d: .006, g: g * (1 - .5 * u) }); }
  }
  /* the note the room hums on, for Sparse, and notes of a minor pentatonic above it */
  get f0() { return this.bed?.P?.f0 || 55; }
  note(k) { const SC = [1, 1.2, 1.333, 1.5, 1.8]; return this.f0 * 4 * SC[((k % 5) + 5) % 5] * Math.pow(2, Math.floor(k / 5)); }

  // ------------------------------------------------------------------ the bed and the lamp
  startBed() {
    const c = this.ctx; if (!c) return;
    if (this.bed) { const old = this.bed, t = c.currentTime; old.rec?.stop(.3); old.out.gain.setTargetAtTime(0, t, .3); old.lampOut.gain.setTargetAtTime(0, t, .1); setTimeout(() => old.nodes.forEach((n) => { try { n.stop(); } catch (e) { /* stopped */ } }), 2000); }
    const B = { nodes: [] }, out = c.createGain(); out.gain.value = 0; out.connect(this.amb); B.out = out;
    const lampOut = c.createGain(); lampOut.connect(this.lampB); B.lampOut = lampOut;
    const loop = (buf, rate = 1) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start(0, rnd(0, 3)); B.nodes.push(s); return s; };
    // the room's weight, L and R from different stretches of noise so it's wide on headphones
    const syn = c.createGain(); syn.connect(out); B.syn = syn;
    const mg = c.createChannelMerger(2), brW = c.createGain(); mg.connect(brW).connect(syn); B.brW = brW; if (this.S === "hush") brW.gain.value = 0;   // air and tap: no noise bed, even before the recording loads
    B.lp = []; B.br = [];
    for (let ch = 0; ch < 2; ch++) { const s = loop(this.N.b, rnd(.9, 1.1)), lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = .3; const g = c.createGain(); s.connect(lp).connect(g).connect(mg, 0, ch); B.lp.push(lp); B.br.push(g); }
    // the draught: a faint band of air that drifts across
    { const s = loop(this.N.p, rnd(.95, 1.05)), bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = .7; const ag = c.createGain(), pn = c.createStereoPanner(); s.connect(bp).connect(ag).connect(pn).connect(syn); B.bp = bp; B.air = ag; B.pan = pn; }
    // a pressure under it all, two close tones beating
    { const sg = c.createGain(); sg.gain.value = 0; sg.connect(syn); B.sub = sg; for (const f of [40.8, 43.1]) { const o = c.createOscillator(); o.frequency.value = f; const og = c.createGain(); og.gain.value = .5; o.connect(og).connect(sg); o.start(); B.nodes.push(o); } }
    // Sparse: the room hums. Noise through narrow bands on a chord of the room's note; each band drifts on its own.
    B.hum = [];
    if (this.S === "sparse") for (const [r, w] of [[1, 1], [1.5, .6], [2.38, .35], [3, .25], [4.76, .12]]) {
      const s = loop(this.N.p, rnd(.95, 1.05)), bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 45; const g = c.createGain(); g.gain.value = 0;
      s.connect(bp).connect(g).connect(mg, 0, B.hum.length % 2); B.hum.push({ bp, g, r, w });
    }
    // the lamp: a close hiss and a low burn, breathing with the flame (Sparse: a faint sung tone instead)
    { const ls = loop(this.N.p, 1), hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 2400; const lg = c.createGain(); lg.gain.value = 0; ls.connect(hp).connect(lg).connect(lampOut); B.hiss = lg; }
    { const lb = loop(this.N.b, 1.3), llp = c.createBiquadFilter(); llp.type = "lowpass"; llp.frequency.value = 260; const bg = c.createGain(); bg.gain.value = 0; lb.connect(llp).connect(bg).connect(lampOut); B.burn = bg; }
    { const s = loop(this.N.p, 1), bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 60; bp.frequency.value = 880; const g = c.createGain(); g.gain.value = 0; s.connect(bp).connect(g).connect(lampOut); B.sing = g; B.singBp = bp; }
    this.bed = B; this.applyMode(); this.place(this.where, 1.5); this.roomSmp();
  }
  /* a new level (or the first): its branch's air, coming up over `rise` seconds from `inS` */
  place(where, rise = 2.5, inS = 0) {
    this.where = where; const B = this.bed; if (!B) return;
    const t = this.ctx.currentTime + inS, P = bedFor(where, this.seed); B.P = P;
    if (B.rec) B.rec.setRate(P.rate, t);
    if (B.recLp) B.recLp.frequency.setTargetAtTime(P.recLp, t, .5);
    if (B.recHp && this.S === "hush") { B.recHp.frequency.setTargetAtTime(P.gloomHp, t, .5); B.recGloom.gain.setTargetAtTime(this.gloomGain(P, B.recA) * P.roomK, t, .5); }
    this.spaK = this.S === "hush" ? P.spa : 0; this.space(this.open);
    this.ensureAir();   // a new place may want another recording (Gehennom)
    this.leak = null; this.nextDrip = t + rnd(2, 6);   // a new place: its own water
    const sp = this.S === "sparse";
    B.br.forEach((g) => g.gain.setTargetAtTime(P.brown * (sp ? .5 : 1), t, .5)); B.lp.forEach((l) => l.frequency.setTargetAtTime(P.lp, t, .5));
    const hu = this.S === "hush";
    B.air.gain.setTargetAtTime(P.air * (sp ? .5 : 2) * (hu ? P.airK * HUSH.airK : 1), t, .5); B.bp.frequency.setTargetAtTime(P.airF * (hu ? P.airFk : 1), t, .5); B.sub.gain.setTargetAtTime(P.sub * .05, t, .8);
    for (const h of B.hum) { h.bp.frequency.setTargetAtTime(P.f0 * h.r * 2, t, .5); h.g.gain.setTargetAtTime(P.f0 ? 2.2 * h.w : 0, t, .8); }
    B.singBp.frequency.setValueAtTime(P.f0 ? P.f0 * 16 : 880, t);
    B.out.gain.setTargetAtTime(.026, t, rise / 3);   // about -40 dBFS: the quiet the big moments rise out of
  }
  /* the camera is the microphone. k = how far out the camera is: 0 at the fight framing, 1 at the whole-level
     overview; close sounds fall back, the world's sounds recede a little, the room's reverb comes up. The room tone
     stays: the room is the room. pull = how far in you've zoomed yourself past the usual view: 0 there, 1 right in.
     Fights and water are subtle at the usual view, and only come close and full when you lean in. */
  view(k, pull = 0) {
    if (!this.ctx || (Math.abs(k - (this.viewK ?? -1)) < .01 && Math.abs(pull - (this.pullK ?? -1)) < .01)) return;
    this.viewK = k; this.pullK = pull;
    const t = this.ctx.currentTime, p = pull * pull * (3 - 2 * pull);
    this.zNear.gain.setTargetAtTime(1 - .62 * k, t, .25); this.zFx.gain.setTargetAtTime(1 - .38 * k, t, .25); this.rvRet.gain.setTargetAtTime(1 + .7 * k, t, .25);
    this.zFight.gain.setTargetAtTime((.4 + .4 * p) * (1 - .45 * k), t, .3);
    this.water.gain.setTargetAtTime((.3 + .7 * p) * (1 - .7 * k), t, .3);
  }
  /* water, somewhere in the dark: single drops at any distance, and now and then a leak, one spot dripping
     steadily for a while before it stops. Only single drops, never bubbling or running water, so they can't be
     mistaken for NetHack's "You hear bubbling water" (a fountain on the level). */
  drips(t) {
    const P = this.bed?.P; if (!P || !P.drip) return;
    const L = this.leak;
    if (L && t >= L.next) { if (t > L.end) this.leak = null; else { this.drop(L.x, L.z, L.f * rnd(.98, 1.02), L.far, t + .02); L.next = t + L.per * rnd(.95, 1.05); } }
    if (t < (this.nextDrip || 0)) return;
    const mean = 12 / P.drip; this.nextDrip = t + Math.max(1.2, -Math.log(1 - Math.random()) * mean);
    if (this.nextDrip - t > 30) return;
    const far = Math.pow(Math.random(), .6), a = rnd(0, Math.PI * 2), r = 1.5 + far * 8;
    if (!this.leak && Math.random() < .08) { this.leak = { x: Math.cos(a) * r, z: Math.sin(a) * r, far, f: rnd(700, 1300), per: rnd(1.1, 2.6), next: t, end: t + rnd(15, 45) }; return; }
    this.drop(Math.cos(a) * r, Math.sin(a) * r, rnd(650, 1500), far, t + .02);
    if (Math.random() < .2) this.drop(Math.cos(a) * r, Math.sin(a) * r, rnd(1200, 2000), far, t + rnd(.07, .14), .4);   // a second, smaller one off the first
  }
  /* one drop: a quick upward chirp (the bubble a drop leaves), a tiny click, darker and wetter the further off */
  drop(x, z, f, far, t, k = 1) {
    if (this.S === "sparse") f = this.note(5 + ((Math.random() * 5) | 0));   // Sparse: the drops fall on the room's scale
    const d0 = this.at(x, z, this.water, .45 + .45 * far), lp = this.ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 6000 - 4500 * far; lp.connect(d0);
    const g = .02 * k * (1 - .55 * far);
    if (this.play("drip", lp, t, { g: k * (1 - .55 * far) / .75, rate: .8 + .4 * clamp((f - 650) / 850, 0, 1) })) return;
    this.tone(lp, t, { f, f1: f * rnd(1.8, 2.6), a: .002, d: rnd(.05, .11), g });
    this.burst(lp, t, { f: 3000, q: 1.5, a: .0005, d: .004, g: g * .5 });
  }
  /* how open the map is around you, 0 (a corridor) .. 1 (a great hall): the reverb */
  space(open) {
    this.open = open; if (!this.ctx) return; const t = this.ctx.currentTime, S = this.S;
    if (S === "dry") { this.gS.gain.setTargetAtTime(.12, t, .4); this.gL.gain.setTargetAtTime(0, t, .4); }
    else if (S === "sparse") { this.gS.gain.setTargetAtTime(.1, t, .4); this.gL.gain.setTargetAtTime(.35 + .3 * open, t, .4); }
    else { const h = this.spaK || 0; this.gS.gain.setTargetAtTime((.5 * (1 - open) + .15) * (1 - .6 * h), t, .4); this.gL.gain.setTargetAtTime((.45 * open * open + .04) * (1 - h), t, .4); this.gH.gain.setTargetAtTime(h * (.15 + .2 * open), t, .4); }
  }
  /* every frame: the lamp's level and flicker, and the bed's slow drift */
  frame(lamp, flicker) {
    if (!this.on || !this.bed) return;
    const c = this.ctx, t = c.currentTime, B = this.bed, S = this.S, k = lamp * clamp(flicker, 0, 1.3);
    if (S === "hush") { B.hiss.gain.setTargetAtTime(0, t, .05); B.burn.gain.setTargetAtTime(0, t, .05); B.sing.gain.setTargetAtTime(0, t, .05); }
    else if (S === "sparse") { B.sing.gain.setTargetAtTime(.12 * k, t, .08); B.hiss.gain.setTargetAtTime(0, t, .05); B.burn.gain.setTargetAtTime(.0015 * k, t, .05); }
    else {
      const dry = S === "dry";
      B.hiss.gain.setTargetAtTime((dry ? .0016 : .0022) * k * k, t, .03); B.burn.gain.setTargetAtTime((dry ? .005 : .012) * k, t, .05); B.sing.gain.setTargetAtTime(0, t, .05);
      if (lamp > .3 && Math.random() < (dry ? .08 : .045) * (1 + 4 * Math.abs(flicker - .9))) this.crackle();
    }
    if (lamp > .05 && this.lampK <= .05 && S !== "hush") this.ignite();
    if (S !== "hush") this.drips(t);
    if (t > this.nextDrift && B.P) {   // the air drifts, slowly: a gust, a lull
      const P = B.P, k2 = rnd(.75, 1.25), sp = S === "sparse" ? .5 : 1, hu = S === "hush";
      this.nextDrift = t + (hu ? P.gust * rnd(.6, 1.4) : rnd(1.5, 3.5));
      B.br.forEach((g, i) => g.gain.setTargetAtTime(P.brown * sp * (i ? 2 - k2 : k2) * rnd(.9, 1.1), t, 2.2));
      B.air.gain.setTargetAtTime(P.air * 2 * sp * (hu ? P.airK * HUSH.airK * rnd(.5, 1.4) : rnd(.3, 1.6)), t, 2); B.bp.frequency.setTargetAtTime(P.airF * (hu ? P.airFk : 1) * rnd(.8, 1.25), t, 2.5);
      B.pan.pan.setTargetAtTime(hu ? clamp(this.windX * .55 + rnd(-.25, .25), -.8, .8) : rnd(-.7, .7), t, 3);   // air and tap: the draught crosses the way the level's fog drifts
      for (const h of B.hum) h.g.gain.setTargetAtTime(P.f0 ? 2.2 * h.w * rnd(.3, 1.4) : 0, t, 3);
    }
    this.lampK = lamp;
  }
  crackle() { const t = this.T(0), d = this.at(rnd(-.15, .15), -.1, this.lampB, .05); this.burst(d, t, { f: rnd(2500, 5000), q: 3, a: .0005, d: rnd(.004, .012), g: rnd(.002, .008) * (this.S === "dry" ? 1.6 : 1) }); }
  ignite() {
    const t = this.T(0), d = this.at(0, -.1, this.lampB, .1);
    if (this.S === "sparse") { this.tone(d, t, { f: this.f0 * 16, a: .3, d: 1.2, g: .01 }); return; }
    this.burst(d, t, { n: "b", ft: "lowpass", f: 200, f1: 700, a: .12, d: .35, g: .05 }); this.burst(d, t + .05, { f: 3000, q: .6, a: .2, d: .3, g: .008 });
  }

  // ------------------------------------------------------------------ the hero's feet
  /* one footfall, from the walk cycle (world3d heroFeet). surf: stone | dirt | wood | cobble | gravel | rubble | ice.
     o.dark / o.wet / o.g for the stairs. Quiet: at or under the room. Sparse has none. */
  step(surf, inS = 0, o = {}) {
    if (!this.full || this.S === "sparse") return;
    const t = this.T(inS), side = (this.foot = !this.foot) ? 1 : -1, dry = this.S === "dry";
    const v = rnd(.7, 1.1) * (o.g ?? 1), p = rnd(.9, 1.1), d0 = this.at(side * .12, .1, this.feet, dry ? .08 : (o.wet ?? .3));
    let d = d0;
    if (o.dark) { const lp = this.ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = o.dark; lp.connect(d0); d = lp; }
    this.voice(d, t, surf, .16 * v, p);
    if (dry) {   // close: the cloak brushing, and now and then the lamp's handle creaking in its bail
      this.burst(d0, Math.max(this.ctx.currentTime, t - .03), { n: "p", f: rnd(1600, 2600), q: .6, a: .03, d: .12, g: .012 * v });
      if (this.lampK > .3 && Math.random() < .18) this.creak(this.at(-.2, -.1, this.lampB, .05), t + rnd(.05, .12), { f: rnd(1300, 1900), g: .01 });
    }
  }
  /* the tap (air and tap): the one sound the hero makes, for everything they do. o: { surf, act, cap, lev, in }.
     A step is a tap on the floor under them (one per square, alternating feet); any other command that takes time
     is the same tap, centred. Quieter than the room. The room's reverb comes from how open the known map is
     (space()); the camera's distance from view(). tapG scales them all (console: sdnethack.sound.tapG). */
  tap(o = {}) {
    if (!this.on || this.S !== "hush") return;
    const t = this.T(o.in), act = !!o.act, side = act ? 0 : (this.foot = !this.foot) ? 1 : -1;
    const cap = clamp(o.cap || 0, 0, 4), G0 = (this.tapG ?? 1) * rnd(.8, 1.05) * (act ? .8 : 1);
    const d = this.at(side * .12, .1, this.feet, .1 + .4 * this.open + .15 * (this.spaK || 0));
    if (this.spaK && !o.lev) d.connect(this.echo(this.spaK));   // the hall: its echo
    if (o.lev) { this.burst(d, t, { n: "p", f: rnd(1500, 2200), q: .7, a: .02, d: .07, g: .02 * G0 }); return; }   // nothing underfoot: only the cloak's air
    this.voice(d, t, o.surf || "stone", .16 * G0 * (1 + .12 * cap), rnd(.93, 1.07) * (1 - .05 * cap));   // Burdened and worse: a heavier, lower tap
  }
  /* the hall's echo (air and tap, Dlvl 1-2): what goes in comes back off the walls, left and right at different
     distances, each pass darker and more smeared (two allpasses in the loop), crossing sides, so the reflections
     never fall into a beat and melt into the hall's reverb. Built once; echo(node) gives a send. */
  echoNet() {
    if (this.echoIn) return this.echoIn;
    const c = this.ctx, inN = c.createGain(), out = c.createGain(), mg = c.createChannelMerger(2);
    const side = (dt) => {
      const d = c.createDelay(1); d.delayTime.value = dt;
      const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2400; lp.Q.value = .5;
      const a1 = c.createBiquadFilter(); a1.type = "allpass"; a1.frequency.value = 700; a1.Q.value = .6;
      const a2 = c.createBiquadFilter(); a2.type = "allpass"; a2.frequency.value = 1900; a2.Q.value = .6;
      const fb = c.createGain(); fb.gain.value = .42;
      d.connect(lp).connect(a1).connect(a2); return { d, end: a2, fb };
    };
    const L = side(.083), Rr = side(.127);
    const pre = c.createDelay(1); pre.delayTime.value = .045; inN.connect(pre);   // the first wall is a few metres off
    pre.connect(L.d); pre.connect(Rr.d);
    L.end.connect(L.fb).connect(Rr.d); Rr.end.connect(Rr.fb).connect(L.d);         // each side feeds the other
    L.end.connect(mg, 0, 0); Rr.end.connect(mg, 0, 1);
    mg.connect(out); out.connect(this.feet);
    const w = c.createGain(); w.gain.value = .6; out.connect(w).connect(this.wet);   // and the room's tail after them
    return (this.echoIn = inN);
  }
  echo(k = 1) { const g = this.ctx.createGain(); g.gain.value = HUSH.echoG * k; g.connect(this.echoNet()); return g; }
  /* one footfall on a surface, into d at t: G its level, p its pitch */
  voice(d, t, surf, G, p) {
    switch (surf) {
      case "dirt":   // a corridor's packed earth and grit
        this.tone(d, t, { f: 95 * p, f1: 60, d: .06, g: .16 * G }); this.burst(d, t, { n: "p", f: 900 * p, q: .6, a: .004, d: .07, g: .12 * G });
        for (let i = 0; i < 3; i++) this.burst(d, t + rnd(.005, .05), { f: rnd(3000, 6000), q: 4, d: .008, g: .05 * G });
        break;
      case "wood":   // a doorway's sill
        this.burst(d, t, { f: 320 * p, q: 5, d: .07, g: .35 * G }); this.burst(d, t + .02, { f: 1500 * p, q: 2, d: .02, g: .05 * G }); break;
      case "cobble":
        this.tone(d, t, { f: 110 * p, f1: 70, d: .04, g: .15 * G }); this.burst(d, t, { f: 1900 * p, q: 3, d: .03, g: .14 * G }); this.burst(d, t + .03, { f: 2600 * p, q: 3, d: .02, g: .06 * G }); break;
      case "gravel":   // Sokoban's raked garden: the heel beds in and the stones shift under the roll of the foot
        /* (2026-12-11, user: "like someone stepping in mud". It was resonant blips, droplets more than stones, over a
           soft low pff. Now dry grains: short, wide, never ringing, as loud and as bright as the other floors) */
        this.tone(d, t, { f: 90 * p, f1: 60, d: .035, g: .16 * G });
        this.burst(d, t, { n: "p", f: 2200 * p, q: .7, a: .004, d: .05, g: .16 * G });
        for (let i = 0; i < 16; i++) { const u = Math.random(), late = i > 11; this.burst(d, t + (late ? .03 + .04 * u : .06 * u * u), { n: "p", f: rnd(1000, 4500) * p, q: rnd(.7, 1.2), a: .0015, d: rnd(.004, .01), g: rnd(.11, .25) * G * (late ? .6 : 1) }); }
        break;
      case "rubble":   // the Mines: stone with grit, now and then a pebble kicked on
        this.tone(d, t, { f: 100 * p, f1: 65, d: .045, g: .16 * G }); this.burst(d, t, { f: 2000 * p, q: .9, d: .045, g: .1 * G });
        for (let i = 0; i < 4; i++) this.burst(d, t + rnd(.005, .07), { f: rnd(2500, 6500), q: 4, d: .008, g: .05 * G });
        if (Math.random() < .12) { const q = t + rnd(.15, .3); for (let i = 0; i < 3; i++) this.burst(d, q + i * rnd(.06, .1), { f: rnd(2500, 4000), q: 6, d: .01, g: .03 * G / (i + 1) }); }
        break;
      case "ice":
        this.burst(d, t, { f: 3500 * p, q: 2, d: .03, g: .1 * G }); this.tone(d, t, { f: 130, f1: 90, d: .04, g: .1 * G }); break;
      default:   // dressed stone: a heel, the scuff, the toe
        this.tone(d, t, { f: 110 * p, f1: 70, d: .04, g: .18 * G }); this.burst(d, t, { f: 2200 * p, q: .8, d: .04, g: .09 * G });
        this.burst(d, t + rnd(.015, .03), { f: 1400 * p, q: 1.5, d: .015, g: .045 * G });
    }
  }

  // ------------------------------------------------------------------ blows
  /* Fights, minimal (2026-11-22: the layered blows sold nothing and dominated; flesh came out as wood). One soft
     sound per blow and no resonance (a ringing band in the low mids reads as a knock on wood); only steel rings.
     They're on their own bus, which follows your own zoom (view): subtle at the usual view, close only right in.
     A kill is told in three beats: the room drops away, the blow, and after a breath the body falls. */
  swish(d, t0, t1, g) { const len = Math.max(.06, t1 - t0); this.burst(d, t0, { n: "p", f: 500, f1: 1400, q: .8, a: len * .85, d: len * .3 + .03, g }); }
  /* NetHack names a sound (patch 0043): ev = { kind: "effect" | "notes" | "achievement", name ("door_open", the se_
     name without its prefix), vol (NetHack's 1-100), text (notes played), msg (how many messages came before) }.
     Heard nothing yet: what each sounds like comes with the sound packs (game/sound-packs). */
  nhSound(ev) {
    if (!this.on) return;
    this.lastNh = ev;
  }
  /* air and tap: the hero's own blows, hit or miss or the kill, are one sound (strike); everything else in a fight
     stays silent for now. True when the mode is air and tap (the caller stops there) */
  hushed(o) {
    if (this.mode !== "hush") return false;
    if (this.on && o.byHero && o.kind !== "shot") this.strike(o);   // (a throw or a shot is its command's tap)
    return true;
  }
  /* the hero's attack: at the moment the blow lands in the picture (o.in), on the one struck. The tap's bigger
     sibling, on the same near bus, so the camera's distance and the room's size colour it the same way */
  strike(o) {
    /* only the bright clink: the file's first ~60 ms. It's faded from .085 s (its tail ran on to half a second,
       user 2026-12-10: "a bit too long"), and sends half the tap's share to the room so the reverb doesn't
       lengthen it again. strikeLen in the console to try other lengths */
    const t = this.T(o.in), d = this.at(o.x, o.z, this.feet, .05 + .2 * this.open);
    if (this.play("strike", d, t, { g: this.strikeG ?? 1, rate: rnd(.93, 1.07), len: this.strikeLen ?? .085 })) return;
    this.blow(d, t, o.kind || "lunge", "flesh", 1);   // not loaded (yet): the synthesised blow
  }
  /* a blow lands. o: { w, in, x, z, kind, mat, onHero, byHero, hp } (w = when the swing starts, hp = your health 0..1) */
  hit(o) {
    if (this.hushed(o)) return;
    if (!this.full) return;
    const t = this.T(o.in), near = o.onHero || o.byHero;
    if (this.S === "sparse") return this.hitSparse(o, t);
    const d = this.at(o.x, o.z, this.fight, this.S === "dry" ? .08 : near ? .25 : .4);
    this.blow(d, t, o.kind || "lunge", o.mat, near ? 1 : .5);
    if (o.onHero) { this.dull(t, o.hp); this.hole(t - .02, .6, t + .08, .25); }   // struck: for a moment the world goes dull
  }
  dull(t, hp = 1) { const f = 900 + 5000 * hp, h = this.hurt.frequency; h.cancelScheduledValues(t); h.setValueAtTime(20000, t); h.exponentialRampToValueAtTime(f, t + .02); h.setTargetAtTime(20000, t + .08, .12 + .25 * (1 - hp)); }
  /* one blow, as what it lands on (mat: world3d sfxMat, the species' body or your own armour) */
  blow(d, t, kind, mat = "flesh", G = 1) {
    const thud = (f, len, g) => this.burst(d, t, { n: "b", ft: "lowpass", f, q: .5, a: .003, d: len, g: .2 * g * G });
    if (mat === "metal" && this.play("hitMetal", d, t, { g: G, rate: rnd(.94, 1.06) })) return;
    if (mat === "chitin" && this.play("hitChitin", d, t, { g: G, rate: rnd(.94, 1.06) })) return;
    if (!/^(metal|bone|stone|goo|air|chitin)$/.test(mat) && this.play("hit", d, t, { g: G, rate: rnd(.94, 1.06) * (mat === "wood" ? 1.15 : 1) })) return;
    switch (mat) {
      case "metal": this.burst(d, t, { ft: "highpass", f: 3000, a: .0005, d: .012, g: .1 * G }); this.ring(d, t, { f: rnd(1900, 2600), g: .01 * G, d: .14 }); thud(500, .05, .5); return;
      case "bone": this.burst(d, t, { f: 1600, q: 1.2, a: .0005, d: .014, g: .2 * G }); this.burst(d, t + .022, { f: 1250, q: 1.2, d: .012, g: .09 * G }); return;
      case "stone": this.burst(d, t, { f: 3200, q: 1, a: .0005, d: .01, g: .13 * G }); thud(350, .07, .7); return;
      case "goo": this.burst(d, t, { n: "p", ft: "lowpass", f: 900, f1: 220, q: 1.5, a: .006, d: .14, g: .3 * G }); return;
      case "air": this.burst(d, t, { n: "p", ft: "lowpass", f: 700, a: .02, d: .12, g: .05 * G }); return;   // a ghost: it goes through
      case "chitin": this.burst(d, t, { f: 3000, q: .8, a: .0005, d: .008, g: .09 * G }); this.burst(d, t + .009, { f: 2400, q: .8, d: .008, g: .06 * G }); thud(300, .06, .6); return;
    }
    // flesh (and wood, leather, straw): a dull push and the contact, nothing more
    thud(mat === "wood" ? 420 : 240, mat === "soft" ? .06 : .1, 1);
    this.burst(d, t, { n: "p", ft: "lowpass", f: 1200, a: .001, d: .016, g: .12 * G });
    if (BLADE.has(kind) && mat === "flesh") this.burst(d, t + .006, { n: "p", f: 2300, q: .5, a: .004, d: .035, g: .03 * G });   // the edge, barely
    if (FLESH.has(kind)) this.burst(d, Math.max(this.ctx.currentTime, t - .012), { f: 2600, q: .7, a: .0005, d: .006, g: .05 * G });   // teeth, claws
  }
  /* Sparse: your blows are muted notes; a blow on you is a low dissonance; the rest is silence */
  hitSparse(o, t) {
    if (o.byHero) { const d = this.at(o.x, o.z, this.fight, .5); this.tone(d, t, { type: "triangle", f: this.note((Math.random() * 7) | 0), a: .002, d: .22, g: .065 }); this.burst(d, t, { n: "p", ft: "lowpass", f: 500, d: .05, g: .07 }); }
    else if (o.onHero) { const d = this.at(o.x, o.z, this.fight, .6), f = this.f0 * 2; this.tone(d, t, { type: "triangle", f, a: .004, d: .5, g: .06 }); this.tone(d, t, { type: "triangle", f: f * 1.06, a: .004, d: .5, g: .05 }); this.dull(t, o.hp); }
  }
  /* a blow that misses: only the swing's air (Sparse: nothing) */
  miss(o) {
    if (this.hushed(o)) return;
    if (!this.full || this.S === "sparse") return;
    const t = this.T(o.in), tw = this.T(o.w ?? o.in), near = o.onHero || o.byHero;
    const d = this.at(o.x, o.z, this.fight, .2);
    if (!this.play("swish", d, t - .12, { g: near ? 1 : .4, rate: rnd(.94, 1.06) })) this.swish(d, Math.min(tw, t - .12), t + .04, near ? .04 : .015);
  }
  /* a death. o: { w, in, x, z, big, byHero, kind, mat, hold } (hold = the hit-stop's length) */
  kill(o) {
    if (this.hushed(o)) return;
    if (!this.full) return;
    const S = this.S, t = this.T(o.in), tw = this.T(o.w ?? o.in), big = !!o.big, hold = o.hold ?? (big ? .26 : .16);
    if (S === "sparse") return this.killSparse(o, t, tw, big);
    const d = this.at(o.x, o.z, this.fight, S === "dry" ? .1 : .4), K = big ? 1.25 : 1;
    if (o.byHero) {
      this.hole(Math.min(tw, t - .12), .1, t + hold + .6, .8);   // the room drops away: only the blow is left in it
      this.blow(d, t, o.kind || "lunge", o.mat, 1.5 * K);
      this.tone(this.fsub, t, { f: big ? 58 : 70, f1: big ? 30 : 38, a: .004, d: big ? 1 : .6, g: big ? .04 : .025 });
    } else this.blow(d, t, o.kind || "lunge", o.mat, .5);
    this.fall(d, t + hold + rnd(.3, .42), big, K * (o.byHero ? 1 : .5), o.mat);
  }
  /* the body goes down: a weight on the floor, the last of it settling (bones and steel clatter; a ghost doesn't fall) */
  fall(d, t, big, K, mat) {
    if (mat === "air") return;
    if (mat === "goo") { this.burst(d, t, { n: "p", ft: "lowpass", f: 500, f1: 150, q: 1, a: .02, d: .3, g: .2 * K }); return; }
    if (mat === "bone" || mat === "metal" || mat === "stone") for (let i = 0; i < 5; i++) this.burst(d, t + i * rnd(.03, .07), { f: rnd(1300, 2800), q: 1.5, d: .012, g: .07 * K / (i + 1) });
    if (this.play("fall", d, t, { g: K, rate: (big ? .85 : 1) * rnd(.95, 1.05) })) return;
    this.burst(d, t, { n: "b", ft: "lowpass", f: big ? 160 : 210, q: .5, a: .01, d: big ? .35 : .22, g: .2 * K });
    this.burst(d, t + .015, { n: "p", ft: "lowpass", f: 900, a: .005, d: .05, g: .04 * K });
    this.burst(d, t + rnd(.18, .3), { n: "b", ft: "lowpass", f: 190, a: .01, d: .12, g: .05 * K });
  }
  /* Sparse: a kill is a stone bell, struck once, left to ring out in the dark */
  killSparse(o, t, tw, big) {
    const d = this.at(o.x, o.z, this.fight, .8), hold = o.hold ?? (big ? .26 : .16);
    if (o.byHero) this.hole(Math.min(tw, t - .1), .15, t + hold + .4, 1.2);
    const f = this.f0 * (big ? 2 : 4) * (o.byHero ? 1 : 1.5);
    this.ring(d, t, { f, g: o.byHero ? .085 : .03, d: big ? 4 : 2.8, a: .002, R: [[1, 1, 1], [2.76, .5, .7], [5.4, .25, .45], [8.93, .12, .3], [.5, .3, 1.2]] });
    this.burst(d, t, { n: "p", ft: "lowpass", f: 700, d: .06, g: .25 });   // the strike
  }

  // ------------------------------------------------------------------ doors, the sink, the fountain, what you hear
  /* doors. world3d drives open / knock / slam from the door's own swing (the creak as it starts to move, the knock
     when it swings wide into the wall, the slam when it shuts home: v = how hard), crash from a shut door seen
     broken in, and the rest from NetHack's messages: locked (the handle, the bolt), stuck ("The door resists!",
     it shudders in its frame), kick ("WHAMM!!", it holds). */
  door(what, o = {}) {
    if (!this.full) return;
    const t = this.T(o.in), v = o.v ?? 1, d = o.d || this.at(o.x, o.z, this.fx, .35);
    switch (what) {
      case "open":   // the latch lifts, the hinge complains (not always), the air it moves
        if (this.play("dopen", d, t, { rate: rnd(.95, 1.05) })) return;
        this.burst(d, t, { f: 2600, q: 2, a: .0005, d: .01, g: .05 }); this.burst(d, t + .03, { f: 1900, q: 2, a: .0005, d: .008, g: .03 });
        if (Math.random() < .6) this.creak(d, t + .07, { f: rnd(450, 800), n: (rnd(10, 18)) | 0, g: .011, len: rnd(.3, .55) });
        this.burst(d, t + .05, { n: "p", ft: "lowpass", f: 600, a: .12, d: .25, g: .03 }); return;
      case "knock": if (this.smp?.dopen) return; this.burst(d, t, { n: "b", ft: "lowpass", f: 300, q: .5, a: .002, d: .08, g: .06 * v }); this.burst(d, t, { n: "p", ft: "lowpass", f: 1400, a: .001, d: .012, g: .05 * v }); return;
      case "slam":
        if (this.play("dclose", d, t, { g: v, rate: rnd(.95, 1.05) })) return;
        this.burst(d, t, { n: "b", ft: "lowpass", f: 240, q: .5, a: .002, d: .18, g: .1 * v }); this.burst(d, t, { n: "p", ft: "lowpass", f: 1500, a: .001, d: .02, g: .06 * v });
        this.burst(d, t + .014, { f: 2400, q: 2, a: .0005, d: .01, g: .06 * v }); return;   // the latch catches
      case "locked":   // the handle tried against the bolt
        if (this.play("dlock", d, t)) return;
        for (let i = 0; i < 3; i++) this.burst(d, t + i * rnd(.07, .1), { f: rnd(2000, 2800), q: 3, a: .0005, d: .01, g: .05 });
        this.burst(d, t + .02, { n: "b", ft: "lowpass", f: 250, q: .5, d: .07, g: .05 }); this.burst(d, t + .11, { n: "b", ft: "lowpass", f: 250, q: .5, d: .06, g: .03 }); return;
      case "stuck": if (this.play("dstuck", d, t, { rate: rnd(.95, 1.05) })) return; this.burst(d, t, { n: "b", ft: "lowpass", f: 220, q: .5, a: .004, d: .12, g: .08 }); this.creak(d, t + .02, { f: 260, n: 7, g: .018, len: .12 }); return;
      case "kick": if (this.smp?.dkick) { if (!o.far) this.hole(t - .06, .12, t + .7, 2.2); this.play("dkick", d, t); return; } this.kick(d, t, .9, !o.far); return;
      case "crash": if (this.smp?.dcrash) { if (!o.far) this.hole(t - .06, .12, t + .7, 2.2); this.play("dcrash", d, t); return; } this.kick(d, t, 1.1, !o.far); this.splinters(d, t + .01, o.shatter); return;
    }
  }
  /* a boot on a door: the room holds its breath, a heavy wooden boom, the frame rattling, dust off the lintel */
  kick(d, t, K, near = true) {
    if (near) this.hole(t - .06, .12, t + .7, 2.2);   // and after it the dungeon holds still, listening
    this.burst(d, t, { n: "b", ft: "lowpass", f: 220, q: .5, a: .002, d: .35, g: .25 * K });
    this.burst(d, t, { n: "p", ft: "lowpass", f: 1100, a: .001, d: .04, g: .2 * K });
    if (near) this.tone(this.sub, t, { f: 60, f1: 36, a: .003, d: .45, g: .035 * K });
    for (let i = 0; i < 6; i++) this.burst(d, t + .03 + i * rnd(.02, .04), { f: rnd(1400, 2600), q: 3, d: .008, g: .045 * K * (1 - i / 6) });
    const s = this.ctx.createGain(); s.gain.value = .6; s.connect(this.wet); this.burst(s, t, { n: "b", ft: "lowpass", f: 400, d: .3, g: .15 * K });
    for (let i = 0; i < 7; i++) this.burst(d, t + rnd(.15, .7), { f: rnd(3000, 7000), q: 4, d: .006, g: rnd(.008, .02) * K });
  }
  /* the door gives: splinters, then planks landing (here a wooden knock is right) */
  splinters(d, t, shatter) {
    for (let i = 0, n = shatter ? 40 : 22; i < n; i++) { const u = Math.pow(Math.random(), 1.5); this.burst(d, t + u * .3, { f: rnd(1200, 5000), q: rnd(2, 5), d: rnd(.006, .02), g: rnd(.04, .12) * (1 - u) }); }
    for (let i = 0; i < (shatter ? 6 : 3); i++) this.burst(d, t + rnd(.2, .8), { f: rnd(250, 500), q: 3, d: .05, g: rnd(.12, .25) });
  }
  /* kicking a sink. what: pipes ("Klunk!  The pipes vibrate noisily."), klunk ("Klunk!"), gush (something comes up
     the drain). The one place a kick gets drama: a dead klunk, then the iron behind the walls takes it up. */
  sink(what, o = {}) {
    if (!this.full) return;
    const t = this.T(o.in), d = this.at(o.x, o.z, this.fx, .4);
    this.hole(t - .05, .1, t + (what === "pipes" ? 2.6 : .8), 2.6);
    if (this.play("sink", d, t, { g: what === "pipes" ? 1 : .5 })) { if (what === "gush") this.gurgle(d, t + .4, 1); return; }
    this.burst(d, t, { n: "b", ft: "lowpass", f: 300, q: .5, a: .002, d: .14, g: .15 });
    this.burst(d, t, { f: 1400, q: 1.2, a: .0005, d: .02, g: .2 });
    this.ring(d, t, { f: rnd(300, 360), g: .04, d: .5, R: [[1, 1, 1], [2.76, .5, .6], [5.4, .25, .4]] });
    this.tone(this.sub, t, { f: 55, f1: 40, a: .003, d: .5, g: .045 });
    if (what === "pipes") this.pipes(t + .05, 1);
    if (what === "gush") this.gurgle(d, t + .4, 1);
  }
  /* the pipes behind the walls: low iron ringing that runs off along them, beating, rattling in their brackets */
  pipes(t, K, far = false) {
    [[-3, -2], [2.5, -3], [-4, 1], [4, .5]].forEach(([x, z], i) => {
      const lp = this.ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = far ? 500 : 1400;
      lp.connect(far ? this.at(null, null, this.fx, .9) : this.at(x, z, this.fx, .7));
      const q = t + i * rnd(.05, .1), f = rnd(85, 115) * (1 + i * .19), R = [[1, 1, 1], [2.02, .6, .8], [3.1, .35, .6], [4.3, .2, .4]], dd = rnd(2.2, 3.2);
      this.ring(lp, q, { f, g: .03 * K, d: dd, a: .004, R }); this.ring(lp, q, { f: f * 1.013, g: .02 * K, d: dd, a: .004, R });   // two close: it beats
      for (let j = 0; j < 14; j++) { const u = j / 14; this.burst(lp, q + u * u * 1.8 + rnd(0, .03), { f: rnd(1200, 2600), q: 4, d: .008, g: .025 * K * (1 - u) }); }
    });
  }
  gurgle(d, t, K) { for (let i = 0; i < 6; i++) this.burst(d, t + i * rnd(.08, .16), { n: "p", ft: "lowpass", f: rnd(500, 900), f1: rnd(150, 260), q: 2, a: .01, d: .1, g: rnd(.1, .2) * K }); }
  /* the nearest fountain you know of, every frame: f = { x, z, see } in squares from you, or null. Quiet and slow,
     heard only when you can see it and are near (a few squares); never through walls. The user picked A (2026-11-22);
     B and C stay on the test page for reference (this.fntStyle):
       a  the first version slowed: a faint trickle and the basin under short tonal bubbles, ~5 a second (the one)
       b  glugs: bubbles rung from noise (watery, not tonal) in small clusters, over a faint trickle
       c  glugs alone, rarer, nothing under them */
  fountain(f, ahead = .12) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, st = this.fntStyle || "a";
    let F = this.fnt;
    if (F && F.st !== st) { F.g.disconnect(); F.nodes.forEach((n) => n.stop()); F = this.fnt = null; }
    const dist = f ? Math.hypot(f.x, f.z) : 99, g = f && f.see && this.full ? clamp(1.4 / (1 + .8 * dist) - .15, 0, 1) : 0;
    if (!g) { if (F && F.on) { F.g.gain.setTargetAtTime(0, t, .6); F.on = false; } return; }
    if (!F) {
      F = this.fnt = { st, nodes: [] }; F.pan = c.createPanner(); F.pan.panningModel = "HRTF"; F.pan.rolloffFactor = 0; F.pan.connect(this.water);
      const s = c.createGain(); s.gain.value = .35; F.pan.connect(s).connect(this.wet);
      F.g = c.createGain(); F.g.gain.value = 0; F.in = c.createGain(); F.in.gain.value = 2.5; F.in.connect(F.g).connect(F.pan);   // +8 dB: the user found all three too subtle
      const loop = (buf, ft, fr, q, gg) => { const n = c.createBufferSource(); n.buffer = buf; n.loop = true; n.start(0, rnd(0, 3)); F.nodes.push(n); const fl = c.createBiquadFilter(); fl.type = ft; fl.frequency.value = fr; fl.Q.value = q; const gn = c.createGain(); gn.gain.value = gg; n.connect(fl).connect(gn).connect(F.in); };
      if (st === "a") { loop(this.N.p, "bandpass", 1700, .7, .012); loop(this.N.b, "lowpass", 380, .5, .02); }
      if (st === "b") loop(this.N.p, "bandpass", 1500, .8, .006);
      F.next = t + rnd(.2, .6);
    }
    const px = f.x * 1.1, pz = f.z * .6;
    if (F.pan.positionX) { F.pan.positionX.setTargetAtTime(px, t, .05); F.pan.positionY.value = .3; F.pan.positionZ.setTargetAtTime(pz, t, .05); } else F.pan.setPosition(px, .3, pz);
    F.g.gain.setTargetAtTime(g, t, .5); F.on = true;
    // a glug: a bubble rung out of noise by a narrow filter rising as it closes; short, so it's water, not a tone
    const glug = (q, k = 1) => { const b = rnd(450, 1300); this.burst(F.in, q, { n: "w", f: b, f1: b * rnd(1.3, 1.7), q: rnd(10, 16), a: .002, d: rnd(.025, .05), g: rnd(.55, 1) * k }); };
    while (F.next < t + ahead) {
      const q = Math.max(t, F.next);
      if (st === "a") { const b = rnd(280, 950); this.tone(F.in, q, { f: b, f1: b * rnd(1.5, 2.2), a: .002, d: rnd(.025, .06), g: rnd(.012, .035) }); F.next = q + rnd(.08, .35); }
      else {
        const n = 1 + ((Math.random() * (st === "b" ? 4 : 3)) | 0); let u = 0;
        for (let i = 0; i < n; i++) { glug(q + u, 1 - i * .15); u += rnd(.04, .11); }
        F.next = q + u + (st === "b" ? rnd(.4, 1.2) : rnd(.9, 2.4));
      }
    }
  }
  /* "You hear ...": NetHack's own sounds from out of sight, from no particular direction, dark through the stone.
     what: door, crash, bubbling (a fountain on the level), drip (a sink), gurgle, pipes */
  heard(what) {
    if (!this.full) return;
    const t = this.T(.05), lp = this.ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 700; lp.connect(this.at(null, null, this.fx, .9));
    const d = this.ctx.createGain(); d.gain.value = .5; d.connect(lp);
    switch (what) {
      case "door": if (this.play("heardDoor", d, t)) return; this.door("open", { d, in: .05 }); this.door("slam", { d, in: rnd(.9, 1.6), v: .5 }); return;
      case "dig": this.play("heardDig", d, t); return;   // crashing rock: a dwarf digging, somewhere
      case "register": this.play("heardReg", d, t); return;
      case "crash": this.door("crash", { d, far: true, in: .05 }); return;
      case "bubbling": for (let q = t; q < t + 2.5; q += rnd(.3, .8)) { const b = rnd(400, 1000); this.burst(d, q, { n: "w", f: b, f1: b * 1.5, q: 12, a: .002, d: .04, g: .5 }); } return;   // water, somewhere: a few glugs
      case "drip": { const f = rnd(800, 1100); for (let i = 0; i < 4; i++) this.drop(rnd(-3, 3), -4, f, .9, t + i * rnd(1.6, 2.1)); return; }
      case "gurgle": this.gurgle(d, t, 1.2); return;
      case "pipes": if (!this.play("sink", d, t, { g: .6 })) this.pipes(t, .5, true); return;
    }
  }

  /* a boulder moves (pushed, or set rolling): a quick rumble where it starts */
  boulder(o) {
    if (!this.full) return;
    this.play("boulder", this.at(o.x, o.z, this.fx, .4), this.T(o.in), { rate: rnd(.94, 1.06) * (o.dist > 1.5 ? .9 : 1) });
  }
  /* a dart or a dagger: fly = it sets off (on the fight bus, so it's heard in a fight); land = it comes down on the floor */
  missile(what, o) {
    if (!this.full) return;
    if (what === "fly") this.play("missFly", this.at(o.x, o.z, this.fight, .2), this.T(o.in), { rate: rnd(.95, 1.08) });
    else this.play("missLand", this.at(o.x, o.z, this.fx, .35), this.T(o.in), { rate: rnd(.92, 1.08) });
  }

  // ------------------------------------------------------------------ the stairs
  /* leaving by the stairs or a ladder. o: { down, ladder, n, v, dur, in } (n treads and v climbs, as world3d's STAIR) */
  stairs(o) {
    if (!this.on) return;
    const c = this.ctx, S = this.S, t = this.T(o.in), dur = o.dur || 1, B = this.bed, at0 = t - c.currentTime;
    if (B) B.out.gain.setTargetAtTime(0, t, dur * .35);   // the level you leave goes, with the picture
    if (S === "hush") { this.hole(t + dur, 0, t + dur + 9, 1); return; }
    if (S === "sparse") {   // a slow glide, down or up, and then nothing
      const d = this.at(0, 0, this.fx, .6), f = this.f0 * 4;
      const os = c.createOscillator(); os.type = "triangle"; os.frequency.setValueAtTime(f, t); os.frequency.exponentialRampToValueAtTime(o.down ? f / 2 : f * 1.5, t + dur);
      const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.06, t + .2); g.gain.setTargetAtTime(0, t + dur * .8, .15);
      os.connect(g).connect(d); os.start(t); os.stop(t + dur + 1);
      this.hole(t + dur, 0, t + dur + 9, 1); return;
    }
    const n = o.n ?? 4, v = o.v ?? 2, total = n + v, dry = S === "dry";
    const sd = this.at(0, 0, this.feet, o.down ? .5 : .3);
    const rec = !o.ladder && ((o.down && this.play("stairsDown", sd, t)) || this.play("stairs", sd, t, { rate: o.down ? 1 : 1.06 }));
    for (let i = 0; i < (rec ? 0 : total); i++) {
      const k = (i + 1) / total, at = i < n ? (i + .5) * TREAD : n * TREAD + (i - n + .5) * CLIMB;
      if (o.ladder) { const dd = this.at(0, 0, this.feet, .4); this.burst(dd, t + at, { f: 420, q: 4, d: .06, g: .05 * (1 - .4 * k) }); continue; }
      this.step("stone", at0 + at, dry ? { g: 1.3 - .5 * k } : o.down ? { dark: 6000 - 5200 * k, wet: .35 + .5 * k, g: 1.6 - .6 * k } : { wet: .3 - .1 * k, g: 1.4 - .7 * k });
    }
    if (!dry && o.down) {   // the draught breathing out of the well, and a weight rising under it
      const s = c.createBufferSource(); s.buffer = this.N.b; s.loop = true;
      const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(140, t); lp.frequency.exponentialRampToValueAtTime(60, t + dur);
      const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.08, t + dur); g.gain.setTargetAtTime(0, t + dur, .06);
      s.connect(lp).connect(g).connect(this.fx); s.start(t, rnd(0, 3)); s.stop(t + dur + .6);
      const o2 = c.createOscillator(); o2.frequency.setValueAtTime(48, t); o2.frequency.exponentialRampToValueAtTime(31, t + dur);
      const g2 = c.createGain(); g2.gain.setValueAtTime(0, t); g2.gain.linearRampToValueAtTime(.022, t + dur * .9); g2.gain.setTargetAtTime(0, t + dur, .07);
      o2.connect(g2).connect(this.sub); o2.start(t); o2.stop(t + dur + .6);
    } else if (!dry) this.burst(this.at(0, -.3, this.fx, .3), t, { n: "p", f: 350, f1: 1300, q: .8, a: dur * .9, d: .15, g: .06 });   // going up: the air opens above you
    else if (this.lampK > .3) this.creak(this.at(-.2, -.1, this.lampB, .05), t + .2, { f: 1500, g: .012, n: 12, len: .3 });
    this.hole(t + dur, 0, t + dur + 9, 1);   // then nothing: arrive() brings the new place
  }
  /* arriving on a level: the new air comes up out of silence; by the stairs, the hero's feet coming off them;
     the first sight of a level, a deep low swell under the title card (Sparse: the room's chord) */
  arrive(o) {
    if (o.seed != null) this.seed = o.seed; if (o.wind) this.windX = o.wind[0];   // the level's own voice, and the way its draught goes
    if (!this.on) { this.where = o.where; return; }   // remembered, so turning sound on mid-level gets this place's air
    const S = this.S, t = this.T(o.in), at0 = t - this.ctx.currentTime;
    this.place(o.where, S === "dry" ? 1.2 : 3, at0);
    const g = this.duck.gain; g.cancelScheduledValues(t); g.setTargetAtTime(1, t, .5);
    if (S === "hush") return;
    if (o.stairs) for (let i = 0; i < 4; i++) { const k = i / 3; this.step("stone", at0 + .12 + i * .19, S === "dry" ? { g: .8 + .3 * k } : o.down ? { dark: 1200 + 4800 * k, wet: .75 - .4 * k, g: 1 + .5 * k } : { wet: .35, g: 1 + .5 * k }); }
    if (!o.first || S === "dry") return;
    if (S === "sparse") { const d = this.at(0, -.5, this.fx, .9), f = this.f0 * 2; [1, 1.5, 2.38].forEach((r, i) => this.tone(d, t + .3 + i * .25, { type: "triangle", f: f * r, a: 1.2, d: 3, g: .05 / (i + 1) })); return; }
    const s = this.ctx.createGain(); s.gain.value = .5; s.connect(this.wet);
    this.tone(this.sub, t + .2, { f: 36, f1: 33, a: .7, d: 2.6, g: .025 });
    this.burst(this.fx, t + .2, { n: "b", ft: "lowpass", f: 90, a: .8, d: 2.4, g: .06 });
    // a stone's groan, far off: a low saw through a narrow band, sliding down
    const c = this.ctx, o2 = c.createOscillator(); o2.type = "sawtooth"; o2.frequency.setValueAtTime(58, t + .4); o2.frequency.exponentialRampToValueAtTime(51, t + 3);
    const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 170; bp.Q.value = 9; const g2 = c.createGain(); g2.gain.setValueAtTime(0, t + .4); g2.gain.linearRampToValueAtTime(.07, t + 1.4); g2.gain.exponentialRampToValueAtTime(.0001, t + 3.2);
    o2.connect(bp).connect(g2); g2.connect(s); g2.connect(this.fx); o2.start(t + .4); o2.stop(t + 3.3);
  }
}
