// Boot NetHack 5.0 (WebAssembly) with the Super-duper NetHack window port, drawn either
// by the lamplight 3D view (index.html) or the plain text view (text.html).
import createNetHack from "./nethack.js";
import { WinPort, SAVE_KEY, TUTORIAL_DONE } from "./winport.js";
import { TextView } from "./textview.js";

// the settings this browser kept under the project's working name (the look, the sound, who you were) move to
// the new names once, so nobody's settings reset with the rename
try {
  for (const k of Object.keys(localStorage)) {
    if (!/^rehack(-game-look|-sound-v3|\.who\.)/.test(k)) continue;
    const to = "sdnethack" + k.slice(6);
    if (localStorage.getItem(to) == null) localStorage.setItem(to, localStorage.getItem(k));
    localStorage.removeItem(k);
  }
} catch (e) { /* no storage */ }

// NetHack options: stock defaults plus a few readability ones.  They go in a
// config file (not NETHACKOPTIONS itself) because only a config file can BIND:
// left click walks or travels to the square, right click looks at it.
// number_pad:1 moves with digits (which the arrow keys send, see below), so the
// letters keep their commands: k kick, l loot, j jump, u untrap...
// menu_objsyms:entries gives each menu item its map symbol, which the menus draw in its colour
// runmode:walk redraws after every step of a run or travel (the default only every 7th), so you see the walk
// S_boulder:0 shows a boulder as a zero, as most players set it: the default ` is the rocks' symbol and
// hard to see (and a letter O would be an ogre)
// statushilites:3 and the hilite_status rules colour the status by NetHack's own rules (see "Configuring Status
// Hilites" in the Guidebook), only where something is wrong: hit points low, hunger, a heavy load, a trouble.
// hitpointbar draws NetHack's hit point bar (under the status here). All of it can be changed in O.
const OPTIONS = ["time", "showexp", "hilite_pet", "color", "number_pad:1", "runmode:walk", "menu_objsyms:entries", "statushilites:3", "hitpointbar", "toptenwin", "soundlib:webport"].join(",");   // soundlib: NetHack's sounds reach the page (patch 0043, sound.js)
const HILITES = [
  "hitpoints/criticalhp/red&inverse/<34%/red",
  "hunger/hungry/yellow/weak/red/fainting/red&inverse",
  "carrying-capacity/burdened/yellow/stressed/orange/strained/red/overtaxed/red&inverse/overloaded/red&inverse",
  "condition/major_troubles/red&inverse",
  "condition/minor_troubles/yellow",
].map((h) => `OPTIONS=hilite_status:${h}\n`).join("");
const RCFILE = "/sdnethackrc";
// once the tutorial has been taken here, !tutorial in the config file stops NetHack asking at every new game
let tutorialDone = false;
try { tutorialDone = localStorage.getItem(TUTORIAL_DONE) === "1"; } catch { /* no storage: keep asking */ }
const RC = `OPTIONS=${OPTIONS}${tutorialDone ? ",!tutorial" : ""}\n${HILITES}SYMBOLS=S_boulder:0\nBIND=mouse1:mouseaction\nBIND=mouse2:clicklook\n`;

const mode3d = document.body.dataset.view === "3d";
// ?rec: recording mode, normally inside rec.html. The help button goes, and the pointer, with the
// tip and menu it brings up, hides once it rests (moving it brings them back, and the Look panel).
if (mode3d && new URLSearchParams(location.search).has("rec")) {
  document.body.classList.add("rec", "idle");
  let idleTimer = 0;
  addEventListener("pointermove", () => {
    document.body.classList.remove("idle");
    clearTimeout(idleTimer); idleTimer = setTimeout(() => document.body.classList.add("idle"), 1500);
  });
}
/* the desktop's startup-log.txt (electron/main.cjs writes it): the start's milestones (performance marks: the
   world, the warm-up, the engine, "Who are you?") and every frame that took more than 0.2 s, the first two minutes */
const startGaps = [];
if (globalThis.sdnethackDisk?.log) {
  let last = performance.now();
  const rec = (t) => { if (t - last > 200) startGaps.push([Math.round(last), Math.round(t - last)]); last = t; if (t < 120000) requestAnimationFrame(rec); };
  requestAnimationFrame(rec);
  setTimeout(() => startLog(0), 120000);
}
function startLog(delay) {
  const log = globalThis.sdnethackDisk?.log;
  if (!log) return;
  setTimeout(() => {
    const s = (ms) => (ms / 1000).toFixed(2).padStart(7) + " s";
    const marks = performance.getEntriesByType("mark").filter((m) => !/^warm:batch /.test(m.name));
    const batches = performance.getEntriesByType("mark").filter((m) => /^warm:batch /.test(m.name)).length;
    const w = world?.renderer;
    log([`page (from its start; ${innerWidth}x${innerHeight} at ${devicePixelRatio}x${w ? `, ${w.info.programs.length} programs` : ""}, warm-up ${world?.warmMs ? Math.round(world.warmMs) + " ms" : "-"}, ${batches} batches)`]
      .concat(marks.map((m) => `${s(m.startTime)}  ${m.name}`))
      .concat(["", "frames longer than 0.2 s (started at, lasted):"], startGaps.map(([t, d]) => `${s(t)}  ${s(d)}`)).join("\n"));
  }, delay);
}
let world = null, view, warming = Promise.resolve();
if (mode3d) {
  const { World3D } = await import("./world3d.js");
  const { View3D } = await import("./view3d.js");
  performance.mark("start:world");
  world = new World3D(document.querySelector("#view"));
  performance.mark("start:world built");
  if (!world.ok) document.querySelector("#nogl").hidden = false;
  view = new View3D(document.querySelector("#hud"), world);
  /* the shaders, compiled behind the title while the engine loads, not on arriving (world3d warmUp): the gears
     turn on the loading line until it's done */
  if (world.ok) warming = world.warmUp();
} else {
  view = new TextView(document.querySelector(".term"));
}
const port = new WinPort(view);
port.stepMs = () => 1000 / (world?.look?.run || 10);   // a run or travel at "Run speed" steps a second
port.settleMark = () => world?.frameN || 0;   // the next command waits for the turn's blows (world3d settle)
port.settle = (mark) => world?.settle?.(mark);
world?.attach(port);
// sound (sound.js): starts on the first key or click; F8 turns it on and off (air and tap; the older style frames stay in the code)
let sound = null;
if (world) {
  const { Sound, STYLES, OFFERED } = await import("./sound.js");
  sound = world.sfx = new Sound();
  for (const ev of ["keydown", "pointerdown"]) addEventListener(ev, () => sound.unlock(), { capture: true });
  const sel = document.querySelector("#cSnd"), vol = document.querySelector("#cVol"), ov = document.querySelector("#oVol");
  const showVol = () => { if (ov) ov.textContent = Math.round(sound.vol * 100) + "%"; };
  if (sel) { sel.value = OFFERED.includes(sound.mode) ? sound.mode : "off"; sel.addEventListener("change", () => { sound.unlock(); sound.setMode(sel.value); }); }
  if (vol) { vol.value = sound.vol; showVol(); vol.addEventListener("input", () => { sound.setVol(+vol.value); showVol(); }); }
  // a test, localhost only: which recording is the air (the generated one, or the CC0 candidates from cc0.html)
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && vol) (async () => {
    let cands = []; try { const r = await fetch("./cc0-candidates.json", { cache: "no-store" }); if (r.ok) cands = (await r.json()).find((s) => s.k === "room")?.c || []; } catch (e) { /* none */ }
    const lab = document.createElement("label"), as = document.createElement("select"), out = document.createElement("output");
    lab.htmlFor = as.id = "cAir"; lab.textContent = "Air (test)";
    as.add(new Option("Generated: room-1 (15 s loop)", ""));
    for (const c of cands) as.add(new Option(`${c.title.replace(/\.wav$/, "")} · ${c.user} · ${Math.round(c.dur)} s`, c.mp3));
    as.value = sound.airUrl || "";
    as.addEventListener("change", async () => { sound.unlock(); out.textContent = "loading"; out.textContent = (await sound.setAir(as.value || null)) ? "" : "failed"; });
    const after = vol.nextElementSibling || vol; after.after(lab, as, out);
  })();
  const NAMES = { ...Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, "Sound: " + v])), off: "Sound off" };
  let toastTO = 0;
  sound.cycle = () => {
    const order = [...OFFERED, "off"], m = order[(order.indexOf(sound.mode) + 1) % order.length];
    sound.unlock(); sound.setMode(m); if (sel) { sel.value = m; sel.dispatchEvent(new Event("sync")); }
    let el = document.getElementById("sndToast");
    if (!el) { el = document.createElement("div"); el.id = "sndToast"; el.style.cssText = "position:fixed;top:14px;right:16px;z-index:50;font:13px/1.3 ui-monospace,monospace;color:#cfd3da;background:rgba(10,11,14,.82);padding:6px 10px;border:1px solid #2a2d34;pointer-events:none;transition:opacity .4s"; document.body.appendChild(el); }
    el.textContent = NAMES[m]; el.style.opacity = 1; clearTimeout(toastTO); toastTO = setTimeout(() => { el.style.opacity = 0; }, 1400);
  };
}
/* NetHack's own sounds (patch 0043, the "webport" soundlib): each one as it happens, in order with the messages.
   kind 0 a sound effect (its name from NetHack's list, seffects.h: "door_open"), 1 the hero playing notes on an
   instrument, 2 an achievement. Kept in port.soundLog (the last 200, for the console) and handed to the sound. */
{
  const G = globalThis.nethackGlobal ||= {};
  const KIND = ["effect", "notes", "achievement"];
  G.onSound = (kind, id, vol, text) => {
    const ev = { kind: KIND[kind] || kind, id, vol, name: kind === 0 ? G.constants?.SE?.[id] || "se_" + id : kind === 1 ? "notes" : "achievement", text, msg: port.messages?.length || 0, t: performance.now() };
    const L = port.soundLog ||= []; L.push(ev); if (L.length > 200) L.shift();
    try { sound?.nhSound(ev); } catch (e) { console.warn("sound", e); }
  };
}
const loading = document.querySelector(".loading");
// the sound census (census.js): counts what happens in play that could make a sound; local test builds only
let census = null;
if (world && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) census = new (await import("./census.js")).Census({ port, world, sound });
globalThis.sdnethack = { port, view, world, sound, census };   // for poking at from the devtools console
// the pack folds away when you click its title
document.querySelector(".invpanel")?.addEventListener("click", (e) => {
  if (e.target.closest(".head")) e.currentTarget.classList.toggle("folded");
});

// the link to the other view (text.html, or back) is another page: leaving saves the game in progress (see
// "Closing saves the game" below), and the other page offers it at the start.

// The engine looks this name up on globalThis for every window-port call.
globalThis.sdnethackShim = (name, ...args) => port.call(name, args);

// ----------------------------------------------------------- keyboard
// Translate browser keys to the bytes a terminal would send NetHack.
const NAMED = { Enter: 10, Escape: 27, Backspace: 8, Tab: 9, Delete: 127 };
// Movement, number_pad style: the digit for each direction (7 8 9 / 4 . 6 / 1 2 3).
// Home/PgUp/End/PgDn are the diagonals, as on a number pad.
const DIGIT = { ArrowUp: "8", ArrowDown: "2", ArrowLeft: "4", ArrowRight: "6", Home: "7", PageUp: "9", End: "1", PageDown: "3" };
const ARROW_V = { ArrowUp: -1, ArrowDown: 1 }, ARROW_H = { ArrowLeft: -1, ArrowRight: 1 };
const DIR_DIGIT = { "-1,-1": "7", "0,-1": "8", "1,-1": "9", "-1,0": "4", "1,0": "6", "-1,1": "1", "0,1": "2", "1,1": "3" };
function keyCode(e) {
  if (e.metaKey) return null;                     // leave Cmd shortcuts to the browser
  if (e.key in NAMED) return NAMED[e.key];
  // Ctrl/Alt: use the physical key, since macOS Option rewrites e.key (Option+e = ´)
  const letter = /^Key([A-Z])$/.exec(e.code)?.[1];
  if (e.ctrlKey && letter) return letter.charCodeAt(0) & 0x1f;
  if (e.altKey && letter) return 0x80 | (e.shiftKey ? letter : letter.toLowerCase()).charCodeAt(0); // M-x
  if (e.altKey && /^Digit\d$/.test(e.code)) return 0x80 | e.code.charCodeAt(5);
  if (e.key.length === 1 && !e.ctrlKey) return e.key.charCodeAt(0);
  return null;
}
/* Two arrows pressed together make a diagonal (Up+Left = north-west). A first press waits
   a moment (CHORD ms) for its partner; held keys repeat at once, diagonal if both are down. */
const CHORD = 55;
const TYPEAHEAD = 6;   // keys that may wait for the game (a command and its direction, a count: a few)
const held = new Set();
let pendingArrow = null;   // { key, shift, timer }
function sendMove(dx, dy, shift) {
  const d = DIR_DIGIT[dx + "," + dy]; if (!d) return;
  if (shift) port.pushKey("5".charCodeAt(0));   // number_pad's run prefix
  port.pushKey(d.charCodeAt(0));
}
const arrowDir = (keys) => {
  let dx = 0, dy = 0;
  for (const k of keys) { dx += ARROW_H[k] || 0; dy += ARROW_V[k] || 0; }
  return [Math.sign(dx), Math.sign(dy)];
};
function arrowDown(e) {
  held.add(e.key);
  if (e.repeat) { const [dx, dy] = arrowDir(held); sendMove(dx, dy, e.shiftKey); return; }
  if (pendingArrow) {
    const other = pendingArrow.key, perpendicular = (other in ARROW_V) !== (e.key in ARROW_V);
    clearTimeout(pendingArrow.timer);
    const shift = pendingArrow.shift || e.shiftKey; pendingArrow = null;
    if (perpendicular) { const [dx, dy] = arrowDir([other, e.key]); sendMove(dx, dy, shift); return; }
    const [dx, dy] = arrowDir([other]); sendMove(dx, dy, shift);   // two arrows the same way: two steps
  }
  pendingArrow = { key: e.key, shift: e.shiftKey, timer: setTimeout(() => { const p = pendingArrow; pendingArrow = null; if (p) { const [dx, dy] = arrowDir([p.key]); sendMove(dx, dy, p.shift); } }, CHORD) };
}
window.addEventListener("keyup", (e) => held.delete(e.key));
window.addEventListener("blur", () => held.clear());

window.addEventListener("keydown", (e) => {
  if (!loading.hidden) return;   // the gears are turning: NetHack isn't asking yet, and a stray key shouldn't land in "Who are you?"
  if (e.key === "F2" && mode3d) { e.preventDefault(); view.toggleDebug(); return; }
  // a performance readout (perfhud.js); Shift+F3: the torches' shadows off and on
  if (e.key === "F3" && world) { e.preventDefault(); import("./perfhud.js").then((m) => e.shiftKey ? m.toggleFixShadows(world) : m.togglePerfHud(world)); return; }
  if (e.key === "F8" && sound) { e.preventDefault(); sound.cycle(); return; }
  // the postcard takes its own keys: s saves it, Esc (or anything else) puts it away
  if (view.postcard?.open && !e.metaKey && !/^(Shift|Control|Alt|Meta)$/.test(e.key)) { e.preventDefault(); if (e.key === "s") view.postcard.save(); else view.postcard.hide(); return; }
  // the way in (surface.js): a key while they walk brings the story up now; one while they go down skips to the level
  if (world?.entry?.on && !e.metaKey && !/^(Shift|Control|Alt|Meta)$/.test(e.key)) { if (world.entryWalking()) { e.preventDefault(); world.entryHurry(); return; } if (world.entryBusy()) { e.preventDefault(); world.entrySkip(); return; } }
  if (world?.fin && !e.metaKey && !/^(Shift|Control|Alt|Meta)$/.test(e.key)) { e.preventDefault(); world.skipScene(); return; }   // any key skips the death scene
  if (port.ended) { if (!e.metaKey && !/^(Shift|Control|Alt|Meta)$/.test(e.key)) { e.preventDefault(); backToTitle(); } return; }
  // the look controls keep their own keys (arrows on a slider)
  if (e.target.closest?.("input, select, textarea")) return;
  if (e.metaKey) return;
  /* type-ahead stays short (2026-12-11): a key held down doesn't pile up repeats while the game is still answering the
     last (they come again once it has), and past a few keys waiting, more are dropped */
  if (!/^(Shift|Control|Alt)$/.test(e.key) && (e.repeat ? port.keys.length > 0 : port.keys.length >= TYPEAHEAD)) { e.preventDefault(); return; }
  if (e.key in DIGIT) {
    e.preventDefault();
    // in a menu the up/down keys page it; in a line of text they do nothing; otherwise they move
    if (port.inMenu) { if (/Down|PageDown/.test(e.key)) port.pushKey(62); else if (/Up|PageUp/.test(e.key)) port.pushKey(60); return; }
    if (port.prompt?.input !== undefined) {
      // the name prompt's saved characters: up and down go through them
      if (port.prompt.saves && /^Arrow(Up|Down)$/.test(e.key)) port.pushKey(e.key === "ArrowDown" ? SAVE_KEY.NEXT : SAVE_KEY.PREV);
      return;
    }
  }
  if (e.key in ARROW_V || e.key in ARROW_H) { e.preventDefault(); arrowDown(e); return; }
  if (e.key in DIGIT) { e.preventDefault(); const d = DIGIT[e.key]; if (e.shiftKey) port.pushKey(53); port.pushKey(d.charCodeAt(0)); return; }
  const k = keyCode(e);
  if (k == null) return;
  e.preventDefault();
  port.pushKey(k);
});

// -------------------------------------------------------------- engine
// Saved games live in /save, backed by IndexedDB so they survive a reload. So do the bones your dead leave
// and the score list: NetHack keeps those at the root, which can't be backed itself, so they're copied to
// /keep and, before a game starts, back again. Bones a game has used are gone from the root, and then from
// /keep too, as NetHack means them to be.
const KEPT = /^(bon[A-Z].*|record|logfile|xlogfile)$/;
let kept = null;   // once /keep has been read back: name -> "size:mtime" of the root's file when last copied
const stampOf = (FS, f) => { const st = FS.stat(f); return st.size + ":" + +st.mtime; };
function restoreKept(M) {
  const FS = M.FS; kept = new Map();
  for (const f of FS.readdir(KEEP)) {
    if (!KEPT.test(f)) continue;
    FS.writeFile("/" + f, FS.readFile(KEEP + "/" + f));
    FS.chmod("/" + f, 0o660);
    kept.set(f, stampOf(FS, "/" + f));
  }
}
function copyKept(M) {
  if (!kept) return;
  const FS = M.FS, here = FS.readdir("/").filter((f) => KEPT.test(f) && FS.isFile(FS.stat("/" + f).mode));
  for (const f of here) {
    const st = stampOf(FS, "/" + f);
    if (kept.get(f) === st) continue;
    if (FS.stat("/" + f).size) FS.writeFile(KEEP + "/" + f, FS.readFile("/" + f));
    kept.set(f, st);
  }
  for (const f of [...kept.keys()]) if (!here.includes(f)) { kept.delete(f); try { FS.unlink(KEEP + "/" + f); } catch { /* it was never copied */ } }
}
let syncing = false, again = false;
/* The game is over (saved, quit or died): any key goes back to the title and "Who are you?", the way a NetHack
   server goes back to its menu. The app stays open; leaving it is closing the window. Not before the files
   are written out, and not on a key still going from the last --More-- (the score list would flash past). */
let endedAt = 0, endedM = null, leaving = false;
function backToTitle() {
  if (leaving || !endedM || Date.now() - endedAt < 1200) return;
  leaving = true;
  const go = () => (syncing || again ? setTimeout(go, 50) : location.reload());
  go();
}
/* Writing back is a mirror: IndexedDB is made to match /save, and whatever /save lacks is deleted there. So
   nothing is written back until the saves have been read in, and read in without an error: an empty /save
   from a load that failed or hasn't finished would wipe every saved game. */
let savesLoaded = false;
let syncedAt = 0;   // when the last write-back that went through began: save files changed after it aren't out yet
function persistSaves(M) {
  if (!M.FS || (!DISK && !savesLoaded)) return;
  if (syncing) { again = true; return; }
  syncing = true;
  try { copyKept(M); } catch (e) { console.warn("keeping bones and scores failed", e); }
  const began = Date.now();
  const done = (err) => {
    syncing = false; if (err) console.warn("save sync failed", err); else syncedAt = Math.max(syncedAt, began);
    if (again) { again = false; persistSaves(M); }
  };
  if (DISK) diskStore(M).then(() => done(), done);
  else M.FS.syncfs(false, done);
  askToPersist();
}
/* Browsers may clear a site's IndexedDB when the disk runs short, unless the site asked to keep it. Asked
   once there's something worth keeping (a save, a bones file, a score), not on the first visit. */
let askedPersist = false;
function askToPersist() {
  if (askedPersist || DISK || !navigator.storage?.persist) return;
  askedPersist = true;
  navigator.storage.persisted().then((yes) => yes || navigator.storage.persist()).catch(() => {});
}

/* The desktop build (electron/preload.cjs) keeps saves, bones and scores as real files in the app's data
   folder, where Steam Cloud can sync them, instead of in the browser's IndexedDB. */
const DISK = globalThis.sdnethackDisk || null;
const SAVE_DIRS = () => ["/save", KEEP];
function diskLoad(M) {
  for (const dir of SAVE_DIRS()) {
    M.FS.mkdir(dir);
    for (const [name, f] of Object.entries(DISK.load(dir.slice(1)))) {
      const bytes = f instanceof Uint8Array ? f : f.data;
      M.FS.writeFile(dir + "/" + name, bytes);
      if (f.mtime) M.FS.utime(dir + "/" + name, f.mtime, f.mtime);   // the saved-games list says when
    }
  }
}
function diskFiles(M, dir) {
  const files = {};
  for (const f of M.FS.readdir(dir)) if (M.FS.isFile(M.FS.stat(dir + "/" + f).mode)) files[f] = M.FS.readFile(dir + "/" + f);
  return files;
}
function diskStore(M) {
  return Promise.all(SAVE_DIRS().map((dir) => DISK.store(dir.slice(1), diskFiles(M, dir))));
}

/* Closing saves the game: the tab, the window, the browser, a reload, or the link to the other view. The
   page asks the engine for what a terminal hangup gets (patch 0031): it answers whatever is waiting with
   ESC, saves and exits, all before the page is gone (microtasks still run while a page unloads; timers
   don't). The save then has to be written out at once, while the page still can:
   - the desktop build writes the files through the preload, synchronously;
   - a browser starts the IndexedDB write, which may not finish while the page closes, so the new save
     also goes into localStorage (synchronous), and the next start puts it back if IndexedDB lost it.
   The desktop window's close button asks first (flush in preload.cjs) and waits for all of it. */
const STASH = "sdnethack-closing-save";
let hangup = null;     // once the page has started to go: resolves true when the game was saved
let hangupAt = 0, hangupDone = null;
function hangUp(M) {
  if (hangup) return hangup;
  let ok = 0;
  if (M?.ccall && !port.ended && !WIZ)
    try { ok = M.ccall("sdnethack_hangup", "number", [], []); } catch (e) { console.warn("saving on close failed", e); }
  if (!ok) {
    /* nothing left to save: no game, or the game has saved itself already and waits on its last --More--
       ("Saving..."), or is over. What it wrote since the last write-back still goes out now, or closing on
       that --More-- loses the save. */
    if (M?.FS) { hangupAt = syncedAt - 2000; writeOutNow(M); }
    return (hangup = Promise.resolve(false));
  }
  hangupAt = Date.now() - 2000;   // (MEMFS times are whole milliseconds; leave room)
  hangup = new Promise((res) => { hangupDone = res; });
  setTimeout(() => hangupDone?.(false), 3000);   // the desktop close waits on this; never forever
  port.hangUp();
  return hangup;
}
function writeOutNow(M) {   // the game has just saved itself on the way out
  try { copyKept(M); } catch (e) { console.warn("keeping bones and scores failed", e); }
  if (DISK) {
    for (const dir of SAVE_DIRS()) try { DISK.storeSync(dir.slice(1), diskFiles(M, dir)); } catch (e) { console.warn("saving on close failed", e); }
    return;
  }
  try {
    const fresh = {};
    for (const f of M.FS.readdir("/save")) {
      const st = M.FS.stat("/save/" + f);
      if (M.FS.isFile(st.mode) && +st.mtime >= hangupAt) fresh[f] = { mtime: +st.mtime, data: binToStr(M.FS.readFile("/save/" + f)) };
    }
    if (Object.keys(fresh).length) localStorage.setItem(STASH, JSON.stringify(fresh));
  } catch (e) { console.warn("no room to stash the save; trusting IndexedDB", e); }
  if (!savesLoaded) return;   // the stash is in localStorage; the next start puts it back (see persistSaves)
  M.FS.syncfs(false, (err) => {
    if (err) return console.warn("save sync failed", err);
    try { localStorage.removeItem(STASH); } catch { /* the next start checks it anyway */ }
  });
}
/* on the next start, after IndexedDB is read: a stashed save that IndexedDB doesn't have (or has older) goes
   back into /save. Then the stash goes, whatever happens, so a save the game has since used up (restored and
   deleted) can't come back from it. */
function unstash(M, done) {
  let stash = null;
  try { stash = JSON.parse(localStorage.getItem(STASH) || "null"); } catch { /* unreadable: drop it */ }
  if (!stash) { try { localStorage.removeItem(STASH); } catch { /* none */ } return done(); }
  let put = 0;
  for (const [f, { mtime, data }] of Object.entries(stash)) {
    if (!/^[\w.+-]+$/.test(f)) continue;
    const p = "/save/" + f;
    let have = -1; try { have = +M.FS.stat(p).mtime; } catch { /* not there */ }
    if (have >= mtime) continue;
    M.FS.writeFile(p, strToBin(data)); M.FS.utime(p, mtime, mtime); put++;
  }
  const finish = (err) => { if (err) console.warn("save sync failed", err); try { localStorage.removeItem(STASH); } catch { /* */ } done(); };
  if (put) { console.log(`put back ${put} save file(s) kept on closing`); M.FS.syncfs(false, finish); } else finish();
}
// bytes <-> a string of char codes 0-255 (one char a byte; localStorage holds strings)
function binToStr(b) { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return s; }
function strToBin(s) { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }

/* ?wiz on a local server only: NetHack's wizard (debug) mode, for staging scenes while developing
   (^G makes a monster, ^W wishes, ^V level-teleports). The published page never has it. */
const WIZ = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has("wiz");
const KEEP = WIZ ? "/keep-wiz" : "/keep";   // wizard mode's dead and scores stay out of the real games
let runtimeIsUp;
const runtimeUp = new Promise((r) => { runtimeIsUp = r; });   // the engine's runtime is initialized (its own files unpacked)
const Module = {
  arguments: WIZ ? ["-D"] : [],
  noExitRuntime: true,
  preRun: [(M) => {
    /* NetHack starts once the warm-up is done: the engine loads alongside it, but its first question waits. Before,
       on a slow PC you could answer "Who are you?" and pick a role while the gears still turned, and the game began
       with nothing drawn (no draws while warming: world3d tick) for the 10-15 s the warm-up had left. */
    M.addRunDependency("warm-up");
    warming.finally(() => M.removeRunDependency("warm-up"));
    M.FS.writeFile(RCFILE, RC);
    M.ENV.NETHACKOPTIONS = RCFILE;   // a leading '/' makes NetHack read it as a config file
    // emscripten defaults USER to "web_user"; unset it so NetHack asks the name
    M.ENV.USER = undefined;
    M.ENV.LOGNAME = undefined;
    if (DISK) try {
      diskLoad(M);   // (the bones and scores go back in onRuntimeInitialized: see there)
      port.savesReady = Promise.resolve();
    } catch (e) {
      console.warn("loading saves failed", e);
    } else try {
      for (const dir of ["/save", KEEP]) { M.FS.mkdir(dir); M.FS.mount(M.IDBFS, {}, dir); }
      port.savesReady = new Promise((resolve) =>
        M.FS.syncfs(true, (err) => {
          if (err) { console.warn("loading saves failed; not writing any back this time", err); return resolve(); }
          savesLoaded = true; syncedAt = Date.now();
          /* the bones and scores go back once the engine is up (as the desktop's do: onRuntimeInitialized). Since
             NetHack waits for the warm-up, IndexedDB can be back first, and the engine's own files, unpacked
             after preRun, then met these and it wouldn't start (ErrnoError) */
          runtimeUp.then(() => {
            try { restoreKept(M); } catch (e) { console.warn("loading bones and scores failed", e); }
            try { unstash(M, resolve); } catch (e) { console.warn("putting back the closing save failed", e); resolve(); }
          });
        }));
    } catch (e) {
      console.warn("no persistent saves:", e);
    }
    setInterval(() => persistSaves(M), 15000);  // e.g. a restored game's save file is deleted
    document.addEventListener("visibilitychange", () => { if (document.hidden) persistSaves(M); });
    // the page is going: save the game (see "Closing saves the game"). pagehide is the one that always comes;
    // beforeunload comes earlier, while there's a little more time, when the browser sends it at all
    addEventListener("beforeunload", () => { hangUp(M); });
    addEventListener("pagehide", () => { hangUp(M); });
    // back from the browser's back-forward cache after a save on the way out: that game is over; start afresh
    addEventListener("pageshow", (e) => { if (e.persisted && hangup) location.reload(); });
  }],
  onRuntimeInitialized() {
    performance.mark("engine:runtime");
    /* the desktop build's bones and scores go back now, not in preRun: the engine's own empty record, logfile
       and xlogfile are made between the two, and made over one already there they stop it from starting
       (the first death or quit would have been the last game). The browser's come later anyway, from IndexedDB. */
    if (DISK) try { restoreKept(this); } catch (e) { console.warn("loading bones and scores failed", e); }
    runtimeIsUp();   // (the browser's bones and scores, once IndexedDB is back: preRun)
    // the wizard check matches the OS account (emscripten's "web_user"), so let anyone be one
    if (WIZ) try { this.FS.writeFile("/sysconf", this.FS.readFile("/sysconf", { encoding: "utf8" }).replace(/^WIZARDS=.*$/m, "WIZARDS=*")); } catch (e) { console.warn("wizard mode:", e); }
    port.attach(this);
    if (world?.ok) world.setModule(this);
    port.listSaves = !WIZ;   // the saved-games list before the name prompt (wizard mode won't restore them)
    port.onEnded = () => {
      // quit before there was a hero (at "Shall I pick a character for you?" and the role menus, patch 0036):
      // back to the title and "Who are you?", not a dead page
      if (!hangup && !document.body.classList.contains("playing")) return location.reload();
      if (!hangup) { endedAt = Date.now(); endedM = this; return persistSaves(this); }
      writeOutNow(this);
      hangupDone?.(true);
    };
    if (DISK) DISK.onFlush(() => hangUp(this).then(() => { copyKept(this); return diskStore(this); }));
    /* the desktop build's Exit, in the ? panel (it was at the foot of Look until 2026-12-21): it closes the window,
       which saves a game in progress the same way as the close button does (wizard mode's games are never saved,
       so that one is just Exit) */
    const exit = document.querySelector("#helpExit");
    // the credit's line on the license and source: in the install folder (desktop) or on GitHub (the browser)
    if (DISK) for (const [sel, show] of [[".credit .src-desk", true], [".credit .src-web", false]]) { const el = document.querySelector(sel); if (el) el.hidden = !show; }
    // the desktop's Full screen / Window button above it, saying what it does next, and the F11 line in the key list
    const scr = document.querySelector("#helpScreen");
    if (scr && DISK?.fullscreen) {
      const say = (on) => { scr.textContent = on ? "Window" : "Full screen"; };
      say(DISK.isFullscreen()); DISK.onFullscreen(say); scr.hidden = false;
      scr.addEventListener("click", () => DISK.fullscreen());
      for (const el of document.querySelectorAll("#help .desk")) el.hidden = false;
    }
    if (exit && DISK?.quit) {
      const note = document.querySelector("#helpExitNote");   // (the game is what's saved, not the settings: they keep themselves)
      const label = () => { if (note) note.hidden = !(document.body.classList.contains("playing") && !port.ended && !WIZ); };
      label(); exit.hidden = false;
      document.querySelector("#help")?.addEventListener("toggle", label);
      exit.addEventListener("click", () => { exit.disabled = true; DISK.quit(); });
    }
    this.ccall("shim_graphics_set_callback", null, ["string"], ["sdnethackShim"]);
    warming.finally(() => { try { sound?.prepare(); } catch (e) { console.warn("sound", e); } });   // (the audio opened behind the gears too: sound.js prepare)
    performance.mark("engine:up");
    /* the gears turn till "Who are you?" (or the saved games) is on screen, not just till the warm-up ends: on the
       user's PC the engine's start took 10-15 s more after it, with nothing on screen (2026-12-21) */
    const subs = document.querySelector("#subs");
    const asked = () => { loading.hidden = true; performance.mark("engine:asked"); startLog(5000); };
    if (!subs) asked();
    else { const mo = new MutationObserver(() => { if (subs.querySelector("p.prompt, p.saves")) { mo.disconnect(); asked(); } }); mo.observe(subs, { childList: true, subtree: true }); }
    document.body.classList.add("ready");
  },
  print: (s) => console.log("[stdout]", s),
  printErr: (s) => console.warn("[stderr]", s),
  onExit() {  // rarely reached: shim_exit_nhwindows normally marks the end
    port.ended = true;
    persistSaves(this);
  },
  onAbort(what) {
    port.ended = true;
    view.error(`engine aborted: ${what}`);
  },
};

createNetHack(Module).catch((e) => {
  loading.textContent = `Failed to start NetHack: ${e.message || e}`;
  console.error(e);
});
