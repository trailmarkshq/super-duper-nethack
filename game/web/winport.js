// Super-duper NetHack's window port for NetHack 5.0's "shim" interface.
//
// The engine calls globalThis[cbName](name, ...args) for every window-port
// function (see doc/window.txt) and waits, via emscripten Asyncify, for the
// returned promise.  This module owns the display *model* (map cells,
// messages, status fields, menus) and the interaction logic (prompts, menus,
// --More--).  Drawing is delegated to a view object, so the plain-text view
// of phase 1 can later be swapped for the 3D renderer.
//
// Rule from winshim.c: never call back into the engine in a way that makes
// it call the window port again before the current call has returned.

export const COLNO = 80, ROWNO = 21;
export const NHW = { MESSAGE: 1, STATUS: 2, MAP: 3, MENU: 4, TEXT: 5, PERMINVENT: 6 };
export const ATR = { NONE: 0, BOLD: 1, DIM: 2, ITALIC: 3, ULINE: 4, BLINK: 5, INVERSE: 7 };
const PICK = { NONE: 0, ONE: 1, ANY: 2 };
const MENU_BEHAVE_PERMINV = 0x1;
const NO_COLOR = 8;
const MG = { HERO: 0x1, PET: 0x10, DETECT: 0x8, OBJPILE: 0x80 };
const BUFSZ = 256, PL_NSIZ = 32;
// struct glyph_info / menu_item layouts on wasm32, measured with emcc offsetof()
const GI = { glyph: 0, ttychar: 4, glyphflags: 12, color: 16, symidx: 20 };
const MENU_ITEM_SIZE = 16; // anything item @0 (8 bytes), long count @8, unsigned itemflags @12
// struct ext_func_tab flags (include/func_tab.h)
const ECF = { AUTOCOMPLETE: 0x2, WIZMODE: 0x4, NOT_AVAILABLE: 0x10, INTERNAL: 0x40 };

const KEY = { ESC: 27, ENTER: 10, CR: 13, BS: 8, DEL: 127, SPACE: 32, TAB: 9, CTRL_U: 21 };
/* not bytes NetHack knows: only the name prompt's saved games are sent these (main.js the arrows, view3d a click) */
export const SAVE_KEY = { PREV: 0x10000, NEXT: 0x10001, PICK: 0x20000 };
export const TUTORIAL_DONE = "sdnethack-tutorial-done";   // set once the tutorial has been taken in this browser
const isEnter = (k) => k === KEY.ENTER || k === KEY.CR;
const isBackspace = (k) => k === KEY.BS || k === KEY.DEL;

// status fields (enum statusfields in include/botl.h) and tty's formats
const BL = {
  TITLE: 0, STR: 1, DX: 2, CO: 3, IN: 4, WI: 5, CH: 6, ALIGN: 7, SCORE: 8, CAP: 9, GOLD: 10,
  ENE: 11, ENEMAX: 12, XP: 13, AC: 14, HD: 15, TIME: 16, HUNGER: 17, HP: 18, HPMAX: 19,
  LEVELDESC: 20, EXP: 21, CONDITION: 22, FLUSH: -1, RESET: -2,
};
const STATUS_LINES = [
  [[BL.TITLE, "%s"], [BL.STR, " St:%s"], [BL.DX, " Dx:%s"], [BL.CO, " Co:%s"], [BL.IN, " In:%s"],
   [BL.WI, " Wi:%s"], [BL.CH, " Ch:%s"], [BL.ALIGN, " %s"], [BL.SCORE, " S:%s"]],
  [[BL.LEVELDESC, "%s"], [BL.GOLD, " %s"], [BL.HP, " HP:%s"], [BL.HPMAX, "(%s)"], [BL.ENE, " Pw:%s"],
   [BL.ENEMAX, "(%s)"], [BL.AC, " AC:%s"], [BL.XP, " Xp:%s"], [BL.EXP, "/%s"], [BL.HD, " HD:%s"],
   [BL.TIME, " T:%s"], [BL.HUNGER, " %s"], [BL.CAP, " %s"], [BL.CONDITION, "%s"]],
];
// condition names in tty's priority order (src/botl.c conditions[])
const CONDITIONS = [
  ["GRAB", "Grab"], ["STRNGL", "Strngl"], ["FOODPOIS", "FoodPois"], ["SLIME", "Slime"],
  ["STONE", "Stone"], ["TERMILL", "TermIll"], ["INLAVA", "InLava"], ["BLIND", "Blind"],
  ["CONF", "Conf"], ["DEAF", "Deaf"], ["FLY", "Fly"], ["HALLU", "Hallu"], ["LEV", "Lev"],
  ["RIDE", "Ride"], ["STUN", "Stun"], ["ELF_IRON", "Iron"], ["SUBMERGED", "Submrg"],
  ["BAREH", "Bare"], ["BUSY", "Busy"], ["GLOWHANDS", "Glow"], ["HELD", "Held"], ["ICY", "Icy"],
  ["PARLYZ", "Parlyz"], ["SLEEPING", "Zzz"], ["SLIPPERY", "Slip"], ["TETHERED", "Teth"],
  ["TRAPPED", "Trap"], ["UNCONSC", "Out"], ["WOUNDEDL", "WLegs"], ["HOLDING", "UHold"],
];

const MAX_CURRENT_MESSAGES = 6, MAX_HISTORY = 300;
/* a status highlight's attributes come as botl.h's HL_ bits; shown as the one ATR it most looks like */
const HL = { NONE: 0x01, BOLD: 0x02, DIM: 0x04, ITALIC: 0x08, ULINE: 0x10, BLINK: 0x20, INVERSE: 0x40 };
const hlAtr = (m) => m & HL.INVERSE ? ATR.INVERSE : m & HL.BOLD ? ATR.BOLD : m & HL.BLINK ? ATR.BOLD : m & HL.ULINE ? ATR.ULINE : m & HL.DIM ? ATR.DIM : m & HL.ITALIC ? ATR.ITALIC : ATR.NONE;
/* conditions' highlights (colormasks): one mask per colour (CLR_MAX of them), then one per attribute
   (botl.h HL_ATTCLR_NONE = CLR_MAX + 1 ... HL_ATTCLR_INVERSE = CLR_MAX + 7) */
const CLR_MAX = 16, ATTCLR = [[2, ATR.BOLD], [3, ATR.DIM], [4, ATR.ITALIC], [5, ATR.ULINE], [6, ATR.BOLD], [7, ATR.INVERSE]];

/* "lawful human Samurai — saved 2 hours ago", said of a saved game under the name prompt (header abbreviations as in role.c) */
const ROLE_NAME = { Arc: "Archeologist", Bar: "Barbarian", Cav: ["Caveman", "Cavewoman"], Hea: "Healer", Kni: "Knight", Mon: "Monk",
  Pri: ["Priest", "Priestess"], Rog: "Rogue", Ran: "Ranger", Sam: "Samurai", Tou: "Tourist", Val: "Valkyrie", Wiz: "Wizard" };
const RACE_ADJ = { Hum: "human", Elf: "elven", Dwa: "dwarven", Gno: "gnomish", Orc: "orcish" };
const ALIGN_ADJ = { Law: "lawful", Neu: "neutral", Cha: "chaotic" };
function savedWhen(ms) {
  const s = (Date.now() - ms) / 1000, rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (!(s >= 0) || s < 60) return "saved just now";
  for (const [unit, n] of [["minute", 60], ["hour", 3600], ["day", 86400], ["week", 604800], ["month", 2629800], ["year", 31557600]].reverse())
    if (s >= n) return "saved " + rtf.format(-Math.floor(s / n), unit);
  return "saved " + rtf.format(-Math.floor(s / 60), "minute");
}
function describeSave(g) {
  const r = ROLE_NAME[g.role], role = Array.isArray(r) ? r[g.gend === "Fem" ? 1 : 0] : r || g.role;
  const who = [ALIGN_ADJ[g.algn], RACE_ADJ[g.race], role].filter(Boolean).join(" ");
  return `${who}${g.mode === "X" ? " (explore mode)" : ""} \u2014 ${savedWhen(g.mtime)}`;
}

export class WinPort {
  constructor(view) {
    this.view = view;
    view.port = this;              // now, not at the first redraw: the saved-games menu comes before any drawing, and its rows type their keys through it
    this.M = null;                 // emscripten Module, set in attach()
    this.keys = [];                // queued key codes
    this.keyWaiter = null;
    this.nextWin = 0;
    this.windows = new Map();      // winid -> { type, lines, menu }
    this.map = Array.from({ length: ROWNO }, () => new Array(COLNO).fill(null));
    this.cursor = { x: 0, y: 0 };
    this.messages = [];            // shown since the last key the player gave
    this.history = [];
    this.prompt = null;            // { text, input?, hint? } shown on the message line
    this.status = {};              // fld -> { text, color, attr }
    this.conditionMask = 0;
    this.extcmds = null;
    this.ended = false;
    this.savesReady = Promise.resolve();  // main.js replaces this when saves persist
  }

  attach(Module) { this.M = Module; }

  // ------------------------------------------------------------------ input
  pushKey(code) {
    this.lastKey = code;   // (the way a blow went, swallowed: world3d innerDir)
    this.keySeq = (this.keySeq || 0) + 1;   // each input the player gives (world3d: one tap per command)
    if (this.keyWaiter && !this.held) { const w = this.keyWaiter; this.keyWaiter = null; w(code); }
    else this.keys.push(code);
  }
  // a click on map square (x, y); mod 1 = left (CLICK_1), 2 = right (CLICK_2).
  // Only taken while the engine is reading a command or a position (nh_poskey);
  // anywhere else (menus, prompts) it's dropped, as tty has no mouse there.
  pushClick(x, y, mod) {
    if (this.held || !this.wantClick || !this.keyWaiter || this.keys.length) return false;
    const w = this.keyWaiter; this.keyWaiter = null; this.keySeq = (this.keySeq || 0) + 1; w({ x, y, mod });
    return true;
  }
  nextKey() {
    if (this.hungUp) return Promise.resolve(KEY.ESC);
    const got = (k) => { if (this.pileUp) { this.pileUp = false; this.view.closePile(); } return k; };
    if (this.keys.length && !this.held) return Promise.resolve(got(this.keys.shift()));
    return new Promise((res) => { this.keyWaiter = (k) => res(got(k)); });
  }
  /* The page is going and the engine is saving (main.js closing, patch 0031 sdnethack_hangup): whatever
     waits now is answered with ESC, as a terminal that hung up would, and so is anything asked after.
     The engine soon stops asking (it has switched to the no-op window procs), saves and exits. */
  hangUp() {
    this.hungUp = true;
    if (this.keyWaiter) { const w = this.keyWaiter; this.keyWaiter = null; w(KEY.ESC); }
    if (this.pauseWake) { const w = this.pauseWake; this.pauseWake = null; w(); }
  }
  /* keys wait (queued, in order) while the picture is between levels: taking the stairs */
  hold(on) {
    this.held = on;
    if (!on && this.keyWaiter && this.keys.length) { const w = this.keyWaiter; this.keyWaiter = null; w(this.keys.shift()); }
  }
  /* pick up from the pile list: "," and, in NetHack's "Pick up what?" menu that follows, that thing.
     Without a thing it's just "," (the menu). Only between commands. */
  pickFromPile(text) {
    if (this.held || !(this.wantClick && this.keyWaiter && !this.keys.length)) return false;
    this.autoPick = text == null ? null : { text, armed: false };
    this.pushKey(44);
    return true;
  }
  // a key the player gives to the game: messages so far become history
  async commandKey() {
    this.redraw();
    const k = await this.nextKey();
    if (this.autoPick) { if (this.autoPick.armed) this.autoPick = null; else this.autoPick.armed = true; }   // good for the "," it came with only
    this.retireMessages();
    return k;
  }

  // ------------------------------------------------------------ dispatcher
  /* A handler that answers at once returns its value, not a promise: the engine then carries on without
     Asyncify unwinding its stack (patch 0020). Only the ones that wait (keys, menus, pauses) are async. */
  call(name, args) {
    const fn = this[name];
    if (!fn) { console.warn("[winport] unhandled", name, args); return 0; }
    // a rejected promise would hang the engine forever; log and carry on
    const fail = (e) => {
      console.error("[winport]", name, e);
      this.view.error(`${name}: ${e.message}`);
      return DEFAULT_RETURNS[name] ?? 0;
    };
    let r;
    try { r = fn.apply(this, args); } catch (e) { return fail(e); }
    return r && typeof r.then === "function" ? r.catch(fail) : r;
  }

  // ------------------------------------------------------ memory helpers
  str(ptr) { return ptr ? this.M.UTF8ToString(ptr) : ""; }
  i32(ptr) { return this.M.getValue(ptr, "i32"); }
  globals() { return globalThis.nethackGlobal?.globals; }

  // ------------------------------------------------------ messages / redraw
  addMessage(text, attr = ATR.NONE) {
    if (text == null) return;
    this.messages.push({ text: String(text), attr });
    this.msgN = (this.msgN || 0) + 1;   // how many so far (the view asks whether any came during a travel)
    // the end: "You die..." (unless "But wait..." follows: a life saved), shown when the game asks DYWYPI
    if (/\bYou die\.\.\./.test(text)) this.died = true;
    if (/^But wait\.\.\./.test(text)) this.died = false;
    while (this.messages.length > MAX_CURRENT_MESSAGES) this.toHistory(this.messages.shift());
    this.redraw();
  }
  toHistory(m) {
    if (!m.text) return;
    this.history.push(m);
    if (this.history.length > MAX_HISTORY) this.history.shift();
  }
  retireMessages() {
    this.messages.forEach((m) => this.toHistory(m));
    this.messages = [];
    this.redraw();
  }
  redraw() { this.view.schedule(this); }

  async more() {
    this.prompt = { text: "--More--" };
    this.redraw();
    for (;;) {
      const k = await this.nextKey();
      if (k === KEY.SPACE || isEnter(k) || k === KEY.ESC) break;
    }
    this.prompt = null;
    this.retireMessages();
  }

  // ======================================================== window procs
  shim_init_nhwindows() {}
  shim_player_selection_or_tty() { return true; } // use the core's menu-driven genl_player_setup
  shim_get_nh_event() {}
  shim_suspend_nhwindows() {}
  shim_resume_nhwindows() {}
  shim_mark_synch() { this.redraw(); }
  shim_wait_synch() { this.redraw(); }
  shim_cliparound() {}
  shim_update_positionbar() {}
  shim_number_pad() {}
  shim_change_color() {}
  shim_change_background() {}
  shim_get_color_string() { return ""; }
  shim_preference_update() {}
  shim_status_init() {}
  shim_update_inventory() {}
  /* the message history goes into the save file: save.c asks for it one message at a time (init on the first),
     until we return 0. Each is copied into one buffer of ours, which save.c writes out before asking again.
     (The shim returns it as a pointer: patch 0022.) */
  shim_getmsghistory(init) {
    if (init) { this.histOut = [...this.history, ...this.messages].map((m) => m.text).filter(Boolean); this.histAt = 0; }
    if (!this.histOut || this.histAt >= this.histOut.length) { this.histOut = null; return 0; }
    this.histBuf ||= this.M._malloc(BUFSZ);
    this.M.stringToUTF8(this.histOut[this.histAt++], this.histBuf, BUFSZ);
    return this.histBuf;
  }
  /* and back out of it on restore, oldest first */
  shim_putmsghistory(msg) { if (msg) this.toHistory({ text: msg, attr: 0 }); }
  shim_raw_print(str) { console.log("[nethack]", str); this.addMessage(str); }
  shim_raw_print_bold(str) { console.log("[nethack]", str); this.addMessage(str, ATR.BOLD); }
  shim_nhbell() { this.view.bell(); }
  /* NetHack pauses here between the frames of a missile or ray, and (runmode:walk) after each step
     of a run or travel. A step gets a longer pause, set by the view, so you can watch the walk;
     a missile keeps the short one its animation is timed to. */
  shim_delay_output() {
    this.redraw();
    const stepped = this.heroAt !== this.heroAtPause; this.heroAtPause = this.heroAt;
    // a run pauses twice a step (after moving, and again before the next); the step's pause covers both
    const ms = stepped && this.stepMs ? this.stepMs() : this.lastPauseStep ? 5 : 50;
    this.lastPauseStep = stepped;
    if (this.hungUp) return 0;
    return new Promise((r) => {
      const wake = () => { clearTimeout(t); if (this.pauseWake === wake) this.pauseWake = null; r(); };
      const t = setTimeout(wake, ms);
      this.pauseWake = wake;   // a hangup cuts the pause short (no timer runs while a page unloads)
    });
  }

  /* "Who are you?", with your saved characters in a quiet line under it: type a new name, or carry on with one
     of them (click it, or ↑/↓ to it and Enter; Tab completes a name begun). A saved name typed in full restores
     it too, as in any NetHack. Wizard-mode saves are left out (wizard mode won't restore them). */
  async shim_askname() {
    // the core looks for a saved game right after this; make sure saves are loaded
    await this.savesReady;
    const saves = this.listSaves ? this.savedGames().filter((g) => g.mode !== "D") : [];
    let name = "";
    while (!name || name === "\x1b") name = (await this.getline("Who are you?", { max: PL_NSIZ - 1, saves })).trim();
    this.globals().svp.plname = name;
  }

  /* the saved games in /save, newest first, as their headers have them (patch 0031 sdnethack_save_who):
     { file, name, role, race, gend, algn, mode ('-' normal, 'X' explore, 'D' wizard), mtime } */
  savedGames() {
    const M = this.M, out = [];
    let files = [];
    try { files = M.FS.readdir("/save"); } catch { return out; }
    for (const file of files) {
      if (!/^\d+./.test(file)) continue;
      let who = "";
      try { who = M.ccall("sdnethack_save_who", "string", ["string"], ["save/" + file]); } catch (e) { console.warn("reading", file, e); }
      if (!who) continue;
      const [id, mode] = who.split("\t"), parts = id.split("-");
      if (parts.length < 5) continue;
      const [role, race, gend, algn] = parts.slice(-4), name = parts.slice(0, -4).join("-");
      out.push({ file, name, role, race, gend, algn, mode, mtime: +M.FS.stat("/save/" + file).mtime });
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  }

  // the last window call of a game (save, quit or death); the engine exits
  // right after, without emscripten's onExit firing (Asyncify keeps it alive)
  shim_exit_nhwindows(str) {
    if (str) this.addMessage(str);
    this.ended = true;
    this.addMessage("— Press any key to return to the title. —", ATR.DIM);
    this.onEnded?.();
  }

  shim_create_nhwindow(type) {
    const id = ++this.nextWin;
    this.windows.set(id, { id, type, lines: [], menu: null });
    if (type === NHW.MESSAGE) this.msgWin = id;
    if (type === NHW.MAP) this.mapWin = id;
    return id;
  }

  shim_clear_nhwindow(w) {
    const win = this.windows.get(w);
    if (!win) return;
    if (win.type === NHW.MAP) {
      this.map.forEach((row) => row.fill(null));
      this.redraw();
    } else if (win.type === NHW.MENU || win.type === NHW.TEXT) {
      win.lines = [];
    }
    // NHW_MESSAGE: kept on screen until the player's next key (see commandKey)
  }

  async shim_display_nhwindow(w, blocking) {
    const win = this.windows.get(w);
    if (!win) return;
    if (win.type === NHW.MESSAGE) {
      // like tty: the message window being shown means windows are usable,
      // so pline() stops falling back to raw_print
      const g = this.globals();
      if (g && !g.iflags.window_inited) g.iflags.window_inited = true;
      if (blocking && this.messages.length) await this.more();
      else this.redraw();
    } else if (win.type === NHW.MAP) {
      if (blocking && this.messages.length) await this.more();
      else this.redraw();
    } else if (win.type === NHW.MENU || win.type === NHW.TEXT) {
      // what's on the square you step onto: shown without waiting, gone with your next key (which still
      // counts), and each thing in it can be picked up with a click
      if (win.lines.some((l) => /^Things that (?:are|you feel) here/.test((l.text || "").trim()))) { this.pileUp = true; this.view.showPile(win.lines); return; }
      // the score list at the end (toptenwin, main.js): NetHack lays its columns out with spaces, so it keeps them
      if (win.lines.some((l) => /^\s*No\s+Points\s+Name/.test(l.text || ""))) {
        const lines = win.lines.slice(win.lines.findIndex((l) => (l.text || "").trim()));
        await this.showText(lines, "High scores", { pre: true });
      } else if (win.lines.length) {
        /* a new game's story (flags.legacy): above ground, it comes up once the hero has walked past the left of the
           screen; closed, they go down, the game waiting for it as for a stair walk (world3d entranceBegin, surface.js) */
        const cue = /^It is written in the Book of\b/.test((win.lines.find((l) => (l.text || "").trim())?.text || "").trim()) ? this.view.world?.entranceBegin?.() : null;
        if (cue) await cue;
        await this.showText(win.lines, "", cue ? { legacy: true } : {});
        if (cue) await this.view.world.entranceGo();
      }
    }
  }

  shim_destroy_nhwindow(w) {
    this.windows.delete(w);
    if (this.pileUp) return;   // the pile list stays until the next key
    this.view.closeOverlay();
  }

  shim_curs(w, x, y) {
    if (w === this.mapWin) { this.cursor = { x, y }; }
  }

  shim_putstr(w, attr, str) {
    const win = this.windows.get(w);
    if (!win) return;
    if (win.type === NHW.MESSAGE) this.addMessage(str, attr);
    else if (win.type === NHW.MENU || win.type === NHW.TEXT) {
      win.lines.push({ text: str, attr });
      // the farewell that heads the final window (end.c, role.c Goodbye()): the end card, if no question put it up
      if (/^(?:Goodbye|Farvel|Aloha|Sayonara|Fare thee well) .+\.\.\.$/.test(str || "")) { this.view.endText?.(win.lines); this.showEnding(); }
    }
    // NHW_STATUS putstr is unused: status arrives field by field
  }

  shim_print_glyph(w, x, y, gi /*, bkgi */) {
    if (w !== this.mapWin || y < 0 || y >= ROWNO || x < 0 || x >= COLNO) return;
    const M = this.M;
    const ch = M.getValue(gi + GI.ttychar, "i32");
    const flags = M.getValue(gi + GI.glyphflags, "i32");
    const color = M.getValue(gi + GI.color, "i32");
    const glyph = M.getValue(gi + GI.glyph, "i32");
    const sym = M.getValue(gi + GI.symidx, "i32");
    // NetHack's shield effect (shieldeff: S_ss1..S_ss4, flashed over whoever resists): the view draws its own
    // (patch 0039, world3d.js shieldFx), and the one under it stays on the map meanwhile
    if (sym >= 82 && sym <= 85) return;
    const g = this.globals()?.iflags;
    if (flags & MG.HERO) this.heroAt = x + y * COLNO;
    this.map[y][x] = {
      ch: String.fromCodePoint(ch || 32), color, glyph, flags, sym,
      pet: !!(flags & MG.PET) && !!g?.wc_hilite_pet,
      pile: !!(flags & MG.OBJPILE) && !!g?.hilite_pile,
      detected: !!(flags & MG.DETECT),
    };
    this.view.markMapDirty(y);
  }

  // ----------------------------------------------------------- key input
  shim_nhgetch() { return this.commandKey(); }
  // like nhgetch, but a mouse click returns 0 with the square in *xp, *yp and the button in *modp
  async shim_nh_poskey(xp, yp, modp) {
    this.cmdWaits = (this.cmdWaits || 0) + 1;   // a wait for a command: nothing NetHack threw is still in the air (world3d)
    this.redraw();
    this.wantClick = true;
    // a click that closed a text box just before (the farlook tip) picks the square NetHack now asks for
    const pc = this.pendingClick; this.pendingClick = null;
    let k;
    const mark = this.settleMark?.(), getpos = !!this.M?._sdnethack_getpos?.();
    if (pc && !this.keys.length && performance.now() - pc.t < 2000 && getpos) { this.wantClick = false; k = pc; }
    else try { k = await this.nextKey(); } finally { this.wantClick = false; }
    /* a command, not a square picked: it waits till the picture has caught up with the turn it answers (world3d
       settle), however fast it was typed. Asked here, after the key, so a click is still taken meanwhile */
    if (!getpos && this.settle && !this.hungUp) await this.settle(mark);
    this.retireMessages();
    if (typeof k === "object") {
      this.M.setValue(xp, k.x, "i16");   // coordxy is int16_t
      this.M.setValue(yp, k.y, "i16");
      this.M.setValue(modp, k.mod, "i32");
      return 0;
    }
    return k;
  }

  async shim_doprev_message() {
    // the latest on top (2026-12-02, user), so the one you missed is where you start reading
    const lines = [...this.history, ...this.messages].filter((m) => m.text).slice(-60).reverse().map((m) => ({ text: m.text, attr: m.attr }));
    await this.showText(lines.length ? lines : [{ text: "(no previous messages)", attr: 0 }], "Message history");
    return 0;
  }

  showEnding() {
    if (this.endShown) return;
    this.endShown = true;
    this.view.ending?.(this.died ? "die" : "end", (this.status[0]?.text || "").trim());
  }

  // ---------------------------------------------------------- yn_function
  async shim_yn_function(query, resp, def) {
    /* the end card goes up at the first of the end-of-game questions (end.c disclose()). Which comes first
       depends: a shopkeeper who killed you has taken your pack ("what you had when you died"), an empty
       pack skips the possessions altogether, and the disclose option can skip any of them */
    if (/possessions identified\?|what you had when you (?:died|quit)\?|see your attributes\?|creatures vanquished\?|genocided\?|see your conduct|see the dungeon overview\?/.test(query || "")) this.showEnding();
    const defCh = def ? String.fromCharCode(def) : "";
    let visible = resp || "", hidden = "";
    const esc = visible.indexOf("\x1b");
    if (esc >= 0) { hidden = visible.slice(esc + 1); visible = visible.slice(0, esc); }
    const allowed = visible + hidden;
    let text = query;
    if (visible) text += ` [${visible}]`;
    if (defCh) text += ` (${defCh})`;
    this.prompt = Object.assign({ text }, this.promptKind(query, visible, defCh));
    this.redraw();
    let answer;
    for (;;) {
      const k = await this.nextKey();
      if (!allowed) { answer = k; break; }                      // e.g. getdir(): any key
      if (k === KEY.ESC) {
        answer = allowed.includes("q") ? 113 : allowed.includes("n") ? 110 : def || KEY.ESC;
        break;
      }
      if ((k === KEY.SPACE || isEnter(k)) && def) { answer = def; break; }
      let c = String.fromCharCode(k);
      if (!allowed.includes(c)) c = c.toLowerCase();
      if (allowed.includes(c)) { answer = c.charCodeAt(0); break; }
      this.view.bell();
    }
    this.prompt = null;
    if (answer === 121 && /^Really quit\?/.test(query || "")) this.quitting = true;   // the view keeps the hero standing (world3d poll)
    // like tty, answering a prompt clears the message line; the answered
    // prompt stays visible until the next key
    this.retireMessages();
    const shown = answer === KEY.ESC ? "ESC" : String.fromCharCode(answer);
    this.addMessage(`${text} ${shown.trim() ? shown : ""}`.trimEnd());
    return answer > 127 ? KEY.ESC : answer;  // the shim only accepts 7-bit chars here
  }

  /* what kind of question it is, so the view can offer the answers to click:
     - dir: getdir() asking for a direction (patch 0011 says so: input_state 3);
     - obj: getobj()'s "What do you want to eat? [fg or ?*]", with the letters it suggests
       (ranges like a-d spelled out; a leading "-" is bare hands or nothing);
     - keys: an ordinary [ynq] question, with its answers and the default. */
  promptKind(query, visible, defCh) {
    const M = this.M;
    if (!visible && M?._sdnethack_input_state && M._sdnethack_input_state() === 3) return { kind: "dir" };
    const m = !visible && /^(.*\?) \[(.*?)(?: or \?\*)?\]$/.exec(query);
    if (m && (/ or \?\*\]$/.test(query) || m[2] === "*")) {
      let s = m[2] === "*" ? "" : m[2], hands = false;
      if (s === "-" || s.startsWith("- ")) { hands = true; s = s.slice(2); }
      const lets = [];
      for (let i = 0; i < s.length; i++) {
        if (s[i + 1] === "-" && s[i + 2]) { for (let c = s.charCodeAt(i); c <= s.charCodeAt(i + 2); c++) lets.push(String.fromCharCode(c)); i += 2; }
        else if (s[i] !== " ") lets.push(s[i]);
      }
      return { kind: "obj", question: m[1], lets, hands };
    }
    if (visible) return { kind: "keys", keys: [...visible], def: defCh };
    // some questions carry their answers in the text itself: libnh's role choice asks "...for you? [ynaq]"
    const t = /\[([a-zA-Z]{2,8})\](?: \((\w)\))?$/.exec(query);
    if (t) return { kind: "keys", keys: [...t[1]], def: t[2] || defCh };
    return {};
  }

  // --------------------------------------------------------------- getlin
  async shim_getlin(query, bufp) {
    const s = await this.getline(query, { max: BUFSZ - 1 });
    this.M.stringToUTF8(s, bufp, BUFSZ);
  }

  // returns the typed text, or "\x1b" if cancelled (what the core expects)
  async getline(query, { max = BUFSZ - 1, complete = null, saves = [] } = {}) {
    let input = "";
    /* saved games to offer (the name prompt): the four in view slide along to keep the chosen one showing */
    const SHOW = 4, at = () => saves.findIndex((g) => g.name === input.trim());
    const offer = () => {
      if (!saves.length) return undefined;
      const i = at(), from = Math.max(0, Math.min(i - SHOW + 1, saves.length - SHOW));
      return { names: saves.slice(from, from + SHOW).map((g, j) => ({ i: from + j, name: g.name })), at: i,
        more: saves.length - Math.min(SHOW, saves.length), who: i >= 0 ? describeSave(saves[i]) : "" };
    };
    const show = () => {
      const hint = complete ? complete(input).hint : "";
      this.prompt = { text: query, input, hint, saves: offer() };
      this.redraw();
    };
    show();
    for (;;) {
      const k = await this.nextKey();
      if (saves.length && k >= SAVE_KEY.PICK && k < SAVE_KEY.PICK + saves.length) { input = saves[k - SAVE_KEY.PICK].name; break; }
      if (saves.length && (k === SAVE_KEY.NEXT || k === SAVE_KEY.PREV)) {
        const i = at(), n = saves.length;
        input = saves[k === SAVE_KEY.NEXT ? (i + 1) % n : i < 0 ? n - 1 : (i - 1 + n) % n].name.slice(0, max);
        show(); continue;
      }
      if (typeof k !== "number" || k >= SAVE_KEY.PREV) continue;
      if (k === KEY.TAB && !complete && input && saves.length) {
        const g = saves.find((s) => s.name.toLowerCase().startsWith(input.toLowerCase()));
        if (g) input = g.name.slice(0, max);
        show(); continue;
      }
      if (k === KEY.ESC) { input = "\x1b"; break; }
      if (isEnter(k)) break;
      if (isBackspace(k)) input = input.slice(0, -1);
      else if (k === KEY.CTRL_U) input = "";
      else if (k === KEY.TAB && complete) input = complete(input).completion ?? input;
      else if (k >= 32 && k < 127 && input.length < max) input += String.fromCharCode(k);
      show();
    }
    this.prompt = null;
    this.retireMessages();
    if (input !== "\x1b") this.addMessage(`${query} ${input}`);
    this.redraw();
    return input;
  }

  // ---------------------------------------------------- extended commands
  loadExtcmds() {
    if (this.extcmds) return this.extcmds;
    const M = this.M, list = [];
    for (let i = 0; i < 1000; i++) {
      const t = M._sdnethack_extcmd_text(i);
      if (!t) break;
      const flags = M._sdnethack_extcmd_flags(i) >>> 0;
      if (flags & (ECF.INTERNAL | ECF.WIZMODE)) continue;
      list.push({ i, name: M.UTF8ToString(t), desc: this.str(M._sdnethack_extcmd_desc(i)), flags });
    }
    return (this.extcmds = list);
  }

  async shim_get_ext_cmd() {
    const cmds = this.loadExtcmds();   // synchronous, before the first await (see header)
    const matches = (s) => cmds.filter((c) => c.name.startsWith(s.toLowerCase()));
    const complete = (s) => {
      if (!s) return { hint: "type a command, Tab completes" };
      const m = matches(s);
      if (!m.length) return { hint: "no such command" };
      if (m.length === 1) return { completion: m[0].name, hint: `${m[0].name} — ${m[0].desc}` };
      let p = m[0].name;
      for (const c of m) while (!c.name.startsWith(p)) p = p.slice(0, -1);
      return { completion: p, hint: m.slice(0, 8).map((c) => c.name).join("  ") + (m.length > 8 ? "  …" : "") };
    };
    const s = await this.getline("#", { complete, max: 40 });
    if (s === "\x1b" || !s) return -1;
    const exact = cmds.find((c) => c.name === s.toLowerCase());
    const m = exact ? [exact] : matches(s);
    if (m.length === 1) return m[0].i;
    this.addMessage(m.length ? `#${s}: ambiguous (${m.map((c) => c.name).join(", ")})` : `#${s}: unknown extended command.`);
    return -1;
  }

  // ---------------------------------------------------------------- menus
  shim_start_menu(w, behavior) {
    const win = this.windows.get(w);
    if (win) win.menu = { items: [], prompt: "", behavior };
  }

  shim_add_menu(w, gi, ident, ch, gch, attr, clr, str, itemflags) {
    const win = this.windows.get(w);
    if (!win?.menu) return;
    let glyph = null;
    if (gi) {
      const g = this.M.getValue(gi + GI.glyph, "i32");
      const tc = this.M.getValue(gi + GI.ttychar, "i32");
      const nothing = globalThis.nethackGlobal?.constants?.GLYPH?.NO_GLYPH;
      if (tc > 32 && g !== nothing) glyph = { ch: String.fromCodePoint(tc), color: this.M.getValue(gi + GI.color, "i32") };
    }
    win.menu.items.push({
      ident,                          // first 32 bits of the `anything` identifier
      selectable: ident !== 0,
      acc: ch ? String.fromCharCode(ch & 0xff) : "",
      gacc: gch ? String.fromCharCode(gch & 0xff) : "",
      attr, color: clr, text: str, glyph,
      selected: !!(itemflags & 1),   // MENU_ITEMFLAGS_SELECTED
      count: -1,
    });
  }

  shim_end_menu(w, prompt) {
    const win = this.windows.get(w);
    if (win?.menu) win.menu.prompt = prompt || "";
  }

  async shim_select_menu(w, how, outPtr) {
    const win = this.windows.get(w);
    if (!win?.menu) return -1;
    if (win.menu.behavior & MENU_BEHAVE_PERMINV) {
      // perm_invent refresh (libnh's sysconf turns perm_invent on): this is
      // the always-visible inventory panel, never a blocking menu
      this.permInvent = win.menu.items;
      this.view.showPermInvent(this.permInvent);
      return 0;
    }
    const chosen = await this.runMenu(win.menu, how);
    if (chosen === null) return -1;
    if (!chosen.length || how === PICK.NONE) return 0;
    const M = this.M;
    const arr = M._malloc(MENU_ITEM_SIZE * chosen.length); // the core free()s it
    chosen.forEach((it, n) => {
      const p = arr + n * MENU_ITEM_SIZE;
      M.setValue(p, it.ident, "i32");
      M.setValue(p + 4, 0, "i32");
      M.setValue(p + 8, it.count, "i32");
      M.setValue(p + 12, 0, "i32");
    });
    M.setValue(outPtr, arr, "*");
    return chosen.length;
  }

  shim_message_menu(_let, _how, mesg) {
    this.addMessage(mesg);
    return 0;
  }

  // tty-like menu interaction: letters pick, , all, - none, digits = count,
  // > < page, Enter accepts, Esc cancels.  Resolves to items or null.
  async runMenu(menu, how) {
    const items = menu.items;
    // assign letters to selectable items that the core left without one
    const used = new Set(items.map((i) => i.acc).filter(Boolean));
    const letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
    let li = 0;
    for (const it of items) {
      if (!it.selectable || it.acc || how === PICK.NONE) continue;
      while (li < letters.length && used.has(letters[li])) li++;
      if (li < letters.length) { it.acc = letters[li]; used.add(letters[li++]); }
    }
    const ap = this.autoPick;
    if (ap && how !== PICK.NONE && /^Pick up what/.test(menu.prompt || "")) {
      this.autoPick = null;
      const norm = (t) => (t || "").trim().toLowerCase();
      const hits = items.filter((i) => i.selectable && norm(i.text) === norm(ap.text));
      if (hits.length) { hits.forEach((i) => { i.selected = true; i.count = -1; }); return how === PICK.ONE ? [hits[0]] : hits; }
    }
    const state = { menu, how, items, count: "" };
    this.view.showMenu(state);
    /* "Do you want a tutorial?": moving is a no. The arrows go through as moves (not paging), the
       menu answers "No, just start play", and the move is kept for the first turn. */
    const moveSaysNo = how === PICK.ONE && /^Do you want a tutorial\?/.test(menu.prompt || "");
    this.inMenu = !moveSaysNo;   // main.js: arrow keys page the menu instead of typing a count
    this.textOpen = how === PICK.NONE;   // only to read (the farlook tip): a click on the map closes it (world3d)
    const finish = (v) => {
      this.inMenu = false; this.textOpen = false; this.view.closeOverlay();
      // took the tutorial once: main.js puts !tutorial in the config from now on, so it isn't asked again
      if (moveSaysNo && v?.some((i) => i.acc === "y")) try { localStorage.setItem(TUTORIAL_DONE, "1"); } catch { /* no storage */ }
      return v;
    };
    const picked = () => items.filter((i) => i.selectable && i.selected);
    for (;;) {
      const k = await this.nextKey();
      const c = String.fromCharCode(k);
      if (k === KEY.ESC) return finish(how === PICK.NONE ? [] : null);
      if (isEnter(k)) return finish(how === PICK.NONE ? [] : picked());
      if (k === KEY.SPACE) {
        if (this.view.pageMenu(1)) continue;
        return finish(how === PICK.NONE ? [] : picked());
      }
      if (c === ">") { this.view.pageMenu(1); continue; }
      if (c === "<") { this.view.pageMenu(-1); continue; }
      if (how === PICK.NONE) continue;
      if (moveSaysNo && /[1-9]/.test(c)) {
        const no = items.find((i) => i.selectable && i.acc === "n");
        if (no) { this.keys.unshift(k); no.count = -1; return finish([no]); }
      }
      if (/[0-9]/.test(c)) { state.count += c; this.view.showMenu(state); continue; }
      if (how === PICK.ANY && (c === "," || c === "-")) {
        items.forEach((i) => { if (i.selectable) { i.selected = c === ","; i.count = -1; } });
        this.view.showMenu(state); continue;
      }
      const byAcc = items.filter((i) => i.selectable && i.acc === c);
      const byGroup = byAcc.length ? [] : items.filter((i) => i.selectable && i.gacc === c);
      const hits = byAcc.length ? byAcc : byGroup;
      if (!hits.length) { this.view.bell(); continue; }
      const count = state.count ? parseInt(state.count, 10) : -1;
      state.count = "";
      if (how === PICK.ONE) {
        hits[0].count = count;
        return finish([hits[0]]);
      }
      for (const it of hits) {
        if (count > 0) { it.selected = true; it.count = count; }
        else { it.selected = !it.selected; it.count = -1; }
      }
      this.view.showMenu(state);
    }
  }

  // text window: Space pages, Enter/Esc close
  async showText(lines, title = "", opts = {}) {
    this.view.showText(lines, title, opts);
    this.textOpen = true;   // a click on the map closes it (world3d)
    for (;;) {
      const k = await this.nextKey();
      if (k === KEY.SPACE && this.view.pageMenu(1)) continue;
      if (String.fromCharCode(k) === "<") { this.view.pageMenu(-1); continue; }
      if (String.fromCharCode(k) === ">") { this.view.pageMenu(1); continue; }
      if (k === KEY.SPACE || isEnter(k) || k === KEY.ESC) break;
    }
    this.textOpen = false;
    this.view.closeOverlay();
    this.retireMessages();  // tty redraws the whole screen after a text window
  }

  // --------------------------------------------------------------- status
  /* is a status condition on (key as in CONDITIONS, e.g. "STUN")? */
  hasCondition(key) {
    const bit = (globalThis.nethackGlobal?.constants?.BL_MASK || {})["BL_MASK_" + key];
    return !!(bit && (this.conditionMask & bit));
  }
  shim_status_update(fld, ptr, chg, percent, color, colormasks) {
    if (fld === BL.FLUSH || fld === BL.RESET) { this.view.markStatusDirty(); this.redraw(); return; }
    if (fld === BL.CONDITION) {
      this.conditionMask = ptr ? this.i32(ptr) >>> 0 : 0;
      // the hilite_status rules' colours and attributes for the conditions (unsigned long is 32 bits here)
      this.condMasks = colormasks ? Array.from({ length: CLR_MAX + 8 }, (_, i) => this.i32(colormasks + i * 4) >>> 0) : null;
      return;
    }
    if (fld === BL.HP) this.hpPercent = percent;   // for the hit point bar
    if (fld < 0) return;
    let text = this.str(ptr);
    // gold arrives as "\GXXXXXXXX:123", where \G... encodes the gold glyph
    text = text.replace(/\\G[0-9a-fA-F]{8}/g, "$");
    this.status[fld] = { text, color: color & 0xff, attr: hlAtr((color >> 8) & 0xff) };
  }

  statusLines() {
    const masks = globalThis.nethackGlobal?.constants?.BL_MASK || {};
    const flags = this.globals()?.flags;
    const hidden = new Set();
    if (flags && !flags.showexp) hidden.add(BL.EXP);
    if (flags && !flags.time) hidden.add(BL.TIME);
    return STATUS_LINES.map((line) => {
      const parts = [];
      for (const [fld, fmt] of line) {
        if (fld === BL.CONDITION) {
          for (const [key, label] of CONDITIONS) {
            const bit = masks[`BL_MASK_${key}`];
            if (!bit || !(this.conditionMask & bit)) continue;
            const cm = this.condMasks;
            let c = NO_COLOR, at = 0;
            if (cm) { for (let i = 0; i < CLR_MAX; i++) if (cm[i] & bit) { c = i; break; } for (const [q, a] of ATTCLR) if (cm[CLR_MAX + q] & bit) { at = a; break; } }
            parts.push({ text: " ", color: NO_COLOR, attr: 0 }, { text: label, color: c, attr: at });
          }
          continue;
        }
        if (hidden.has(fld)) continue;
        const f = this.status[fld];
        const v = f?.text?.trim();
        if (!v) continue;
        if (fld === BL.HD && (v === "0" || this.status[BL.XP]?.text?.trim())) continue;
        parts.push({ text: fmt.replace("%s", v), color: f.color, attr: f.attr });
      }
      return parts;
    });
  }
}

const DEFAULT_RETURNS = {
  shim_player_selection_or_tty: true,
  shim_yn_function: KEY.ESC,
  shim_select_menu: -1,
  shim_get_ext_cmd: -1,
  shim_nhgetch: KEY.ESC,
  shim_nh_poskey: KEY.ESC,
  shim_getmsghistory: 0,
  shim_get_color_string: "",
};
