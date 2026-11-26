// Boot NetHack 5.0 (WebAssembly) with the Super-duper NetHack window port, drawn either
// by the lamplight 3D view (index.html) or the plain text view (text.html).
import createNetHack from "./nethack.js";
import { WinPort } from "./winport.js";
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
const OPTIONS = ["time", "showexp", "hilite_pet", "color", "number_pad:1", "runmode:walk", "menu_objsyms:entries", "statushilites:3", "hitpointbar"].join(",");
const HILITES = [
  "hitpoints/criticalhp/red&inverse/<34%/red",
  "hunger/hungry/yellow/weak/red/fainting/red&inverse",
  "carrying-capacity/burdened/yellow/stressed/orange/strained/red/overtaxed/red&inverse/overloaded/red&inverse",
  "condition/major_troubles/red&inverse",
  "condition/minor_troubles/yellow",
].map((h) => `OPTIONS=hilite_status:${h}\n`).join("");
const RCFILE = "/sdnethackrc";
const RC = `OPTIONS=${OPTIONS}\n${HILITES}SYMBOLS=S_boulder:0\nBIND=mouse1:mouseaction\nBIND=mouse2:clicklook\n`;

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
let world = null, view;
if (mode3d) {
  const { World3D } = await import("./world3d.js");
  const { View3D } = await import("./view3d.js");
  world = new World3D(document.querySelector("#view"));
  if (!world.ok) document.querySelector("#nogl").hidden = false;
  view = new View3D(document.querySelector("#hud"), world);
} else {
  view = new TextView(document.querySelector(".term"));
}
const port = new WinPort(view);
port.stepMs = () => 1000 / (world?.look?.run || 10);   // a run or travel at "Run speed" steps a second
world?.attach(port);
// sound (sound.js): starts on the first key or click; F8 cycles the style frames (and off)
let sound = null;
if (world) {
  const { Sound, STYLES } = await import("./sound.js");
  sound = world.sfx = new Sound();
  for (const ev of ["keydown", "pointerdown"]) addEventListener(ev, () => sound.unlock(), { capture: true });
  const sel = document.querySelector("#cSnd"), vol = document.querySelector("#cVol"), ov = document.querySelector("#oVol");
  const showVol = () => { if (ov) ov.textContent = Math.round(sound.vol * 100) + "%"; };
  if (sel) { sel.value = sound.mode; sel.addEventListener("change", () => { sound.unlock(); sound.setMode(sel.value); }); }
  if (vol) { vol.value = sound.vol; showVol(); vol.addEventListener("input", () => { sound.setVol(+vol.value); showVol(); }); }
  const NAMES = { ...Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, "Sound: " + v])), off: "Sound off" };
  let toastTO = 0;
  sound.cycle = () => {
    const order = [...Object.keys(STYLES), "off"], m = order[(order.indexOf(sound.mode) + 1) % order.length];
    sound.unlock(); sound.setMode(m); if (sel) sel.value = m;
    let el = document.getElementById("sndToast");
    if (!el) { el = document.createElement("div"); el.id = "sndToast"; el.style.cssText = "position:fixed;top:14px;right:16px;z-index:50;font:13px/1.3 ui-monospace,monospace;color:#cfd3da;background:rgba(10,11,14,.82);padding:6px 10px;border:1px solid #2a2d34;pointer-events:none;transition:opacity .4s"; document.body.appendChild(el); }
    el.textContent = NAMES[m]; el.style.opacity = 1; clearTimeout(toastTO); toastTO = setTimeout(() => { el.style.opacity = 0; }, 1400);
  };
}
const loading = document.querySelector(".loading");
globalThis.sdnethack = { port, view, world, sound };   // for poking at from the devtools console
// the pack folds away when you click its title
document.querySelector(".invpanel")?.addEventListener("click", (e) => {
  if (e.target.closest(".head")) e.currentTarget.classList.toggle("folded");
});

// the link to the other view (text.html, or back): another page, so a game in progress that isn't saved is lost.
// The first click says so; a second within a few seconds goes. Saved (S) or over, it just goes.
for (const a of document.querySelectorAll("a.leave")) {
  const label = a.textContent;
  let armed = 0;
  a.addEventListener("click", (e) => {
    a.blur();
    if (armed || port.ended || !document.body.classList.contains("playing")) return;
    e.preventDefault();
    a.textContent = `${label}: this game isn't saved. S saves it; click again to leave without`;
    armed = setTimeout(() => { armed = 0; a.textContent = label; }, 6000);
  });
}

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
  if (e.key === "F2" && mode3d) { e.preventDefault(); view.toggleDebug(); return; }
  if (e.key === "F8" && sound) { e.preventDefault(); sound.cycle(); return; }
  // the postcard takes its own keys: s saves it, Esc (or anything else) puts it away
  if (view.postcard?.open && !e.metaKey && !/^(Shift|Control|Alt|Meta)$/.test(e.key)) { e.preventDefault(); if (e.key === "s") view.postcard.save(); else view.postcard.hide(); return; }
  if (world?.fin && !e.metaKey && !/^(Shift|Control|Alt|Meta)$/.test(e.key)) { e.preventDefault(); world.skipScene(); return; }   // any key skips the death scene
  if (port.ended) return;
  // the look controls keep their own keys (arrows on a slider)
  if (e.target.closest?.("input, select, textarea")) return;
  if (e.metaKey) return;
  if (e.key in DIGIT) {
    e.preventDefault();
    // in a menu the up/down keys page it; in a line of text they do nothing; otherwise they move
    if (port.inMenu) { if (/Down|PageDown/.test(e.key)) port.pushKey(62); else if (/Up|PageUp/.test(e.key)) port.pushKey(60); return; }
    if (port.prompt?.input !== undefined) return;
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
function persistSaves(M) {
  if (!M.FS) return;
  if (syncing) { again = true; return; }
  syncing = true;
  try { copyKept(M); } catch (e) { console.warn("keeping bones and scores failed", e); }
  const done = (err) => {
    syncing = false; if (err) console.warn("save sync failed", err);
    if (again) { again = false; persistSaves(M); }
  };
  if (DISK) diskStore(M).then(() => done(), done);
  else M.FS.syncfs(false, done);
}

/* The desktop build (electron/preload.cjs) keeps saves, bones and scores as real files in the app's data
   folder, where Steam Cloud can sync them, instead of in the browser's IndexedDB. */
const DISK = globalThis.sdnethackDisk || null;
const SAVE_DIRS = () => ["/save", KEEP];
function diskLoad(M) {
  for (const dir of SAVE_DIRS()) {
    M.FS.mkdir(dir);
    for (const [name, bytes] of Object.entries(DISK.load(dir.slice(1)))) M.FS.writeFile(dir + "/" + name, bytes);
  }
}
function diskStore(M) {
  return Promise.all(SAVE_DIRS().map((dir) => {
    const files = {};
    for (const f of M.FS.readdir(dir)) if (M.FS.isFile(M.FS.stat(dir + "/" + f).mode)) files[f] = M.FS.readFile(dir + "/" + f);
    return DISK.store(dir.slice(1), files);
  }));
}

/* ?wiz on a local server only: NetHack's wizard (debug) mode, for staging scenes while developing
   (^G makes a monster, ^W wishes, ^V level-teleports). The published page never has it. */
const WIZ = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has("wiz");
const KEEP = WIZ ? "/keep-wiz" : "/keep";   // wizard mode's dead and scores stay out of the real games
const Module = {
  arguments: WIZ ? ["-D"] : [],
  noExitRuntime: true,
  preRun: [(M) => {
    M.FS.writeFile(RCFILE, RC);
    M.ENV.NETHACKOPTIONS = RCFILE;   // a leading '/' makes NetHack read it as a config file
    // emscripten defaults USER to "web_user"; unset it so NetHack asks the name
    M.ENV.USER = undefined;
    M.ENV.LOGNAME = undefined;
    if (DISK) try {
      diskLoad(M); restoreKept(M);
      port.savesReady = Promise.resolve();
    } catch (e) {
      console.warn("loading saves failed", e);
    } else try {
      for (const dir of ["/save", KEEP]) { M.FS.mkdir(dir); M.FS.mount(M.IDBFS, {}, dir); }
      port.savesReady = new Promise((resolve) =>
        M.FS.syncfs(true, (err) => {
          if (err) console.warn("loading saves failed", err);
          else try { restoreKept(M); } catch (e) { console.warn("loading bones and scores failed", e); }
          resolve();
        }));
    } catch (e) {
      console.warn("no persistent saves:", e);
    }
    setInterval(() => persistSaves(M), 15000);  // e.g. a restored game's save file is deleted
    document.addEventListener("visibilitychange", () => { if (document.hidden) persistSaves(M); });
  }],
  onRuntimeInitialized() {
    // the wizard check matches the OS account (emscripten's "web_user"), so let anyone be one
    if (WIZ) try { this.FS.writeFile("/sysconf", this.FS.readFile("/sysconf", { encoding: "utf8" }).replace(/^WIZARDS=.*$/m, "WIZARDS=*")); } catch (e) { console.warn("wizard mode:", e); }
    port.attach(this);
    if (world?.ok) world.setModule(this);
    port.onEnded = () => persistSaves(this);
    if (DISK) DISK.onFlush(() => { copyKept(this); return diskStore(this); });
    this.ccall("shim_graphics_set_callback", null, ["string"], ["sdnethackShim"]);
    loading.hidden = true;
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
