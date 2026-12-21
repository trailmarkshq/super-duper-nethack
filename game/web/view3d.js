// The 3D page's view: the lamplight world (world3d.js) plus a HUD in the
// prototype's style.  Menus, text windows, prompts and the inventory panel
// reuse the text view's code with different CSS; the 80x21 text map is kept
// as a debug overlay (F2, or the checkbox under Look).

import { TextView } from "./textview.js";
import { ROWNO, ATR, SAVE_KEY } from "./winport.js";
import { Postcard, findRip } from "./postcard.js";

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const colorCls = (c) => (c >= 0 && c < 16 && c !== 8 ? ` c${c}` : "");
const attrCls = (a) => ({ [ATR.BOLD]: " bold", [ATR.DIM]: " dim", [ATR.ITALIC]: " ital", [ATR.ULINE]: " ul", [ATR.BLINK]: " bold", [ATR.INVERSE]: " inv" })[a & 0x1f] || "";
const FADE = [0.26, 0.44, 0.68];
/* the answers to a question, as buttons that type their key (the item questions get the side
   panel instead, see syncChoices) */
/* (q is NetHack's "stop asking", the same as Esc: "Sell it? [ynaq]" ends the selling, a [ynq] skips the rest;
   it never quits the game, whose own question is only [yn]. It said "quit" until 2026-12-21: confusing in shops) */
const WORD = { y: "yes", n: "no", q: "cancel", a: "all" };
const kb = (code, k, label, cls) => `<button data-key="${code}"${cls ? ` class="${cls}"` : ""}><kbd>${esc(k)}</kbd>${label ? `<span>${esc(label)}</span>` : ""}</button>`;
/* a letter's word: the stock ones, else the capitalised word in the question that starts with it
   ("Which ring-finger, Right or Left? [rl]"); the question's own first word doesn't count */
function wordFor(k, text) {
  if (WORD[k]) return WORD[k];
  const words = (text || "").replace(/\[.*$/, "").split(/[^A-Za-z-]+/).filter(Boolean).slice(1);
  const w = words.find((x) => x[0] === k.toUpperCase() && x[0] !== x[0].toLowerCase());
  return w ? w.toLowerCase() : "";
}
function answers(pr) {
  if (pr.kind === "keys") return `<p class="choices">${pr.keys.map((k) => kb(k.charCodeAt(0), k, wordFor(k, pr.text), k === pr.def ? "def" : "")).join("")}</p>`;
  if (pr.kind === "dir") {
    const pad = [["7", "↖"], ["8", "↑"], ["9", "↗"], ["4", "←"], [".", "·"], ["6", "→"], ["1", "↙"], ["2", "↓"], ["3", "↘"]];
    return `<p class="choices dir"><span class="pad">${pad.map(([k, a]) => kb(k.charCodeAt(0), a, "", k === "." ? "self" : "")).join("")}</span>`
      + kb(60, "<", "up") + kb(62, ">", "down") + kb(27, "Esc", "cancel") + `</p>`;
  }
  return "";
}   // the last few retired messages, oldest faintest

/* under the name prompt, your saved characters: a quiet line of names to carry on with (winport getline) */
function savesLine(pr) {
  const o = pr.saves; if (!o) return "";
  const names = o.names.map((g) => `<button data-key="${SAVE_KEY.PICK + g.i}"${g.i === o.at ? ' class="on"' : ""}>${esc(g.name)}</button>`).join('<span class="dot">·</span>');
  return `<p class="saves"><span class="lead">or carry on as</span>${names}${o.more ? `<span class="more">+${o.more}</span>` : ""}</p>`
    + `<p class="saves who">${o.who ? esc(o.who) : "\u00a0"}</p>`;
}

export class View3D extends TextView {
  constructor(root, world) {
    super(root);
    this.world = world;
    world.view = this;
    this.debugEl = root.querySelector(".debugmap");
    this.subsNow = document.querySelector("#subs .now"); this.subsWas = document.querySelector("#subs .was");
    this.wireAnswers();
    const box = document.querySelector("#cText");
    if (box) {
      box.checked = false;
      box.addEventListener("change", () => this.setDebug(box.checked));
    }
  }

  markMapDirty(y) { super.markMapDirty(y); this.world.markRow(y); }

  setDebug(on) {
    this.debugEl.hidden = !on;
    this.wireAnswers();
    const box = document.querySelector("#cText"); if (box) box.checked = on;
    if (on) { for (let y = 0; y < ROWNO; y++) this.dirtyRows.add(y); this.lastCursor = null; if (this.port) this.schedule(this.port); }
  }
  toggleDebug() { this.setDebug(this.debugEl.hidden); }

  render() {
    const p = this.port;
    if (!this.debugEl.hidden) {
      const cur = p.cursor;
      if (!this.lastCursor || this.lastCursor.x !== cur.x || this.lastCursor.y !== cur.y) {
        if (this.lastCursor) this.dirtyRows.add(this.lastCursor.y);
        this.dirtyRows.add(cur.y);
        this.lastCursor = { ...cur };
      }
      for (const y of this.dirtyRows) if (y >= 0 && y < ROWNO) this.renderRow(y);
      this.dirtyRows.clear();
    }
    this.renderMessages();
    if (this.statusDirty) { this.renderStatus(); this.statusDirty = false; }
  }

  // messages since your last key in full, the few before them fading out
  renderMessages() {
    const p = this.world?.subsPort || this.port, cur = p.messages;
    const nOld = Math.max(0, FADE.length - Math.max(0, cur.length - 1)), old = nOld ? p.history.slice(-nOld) : [];
    let html = "";
    old.forEach((m, i) => { html += `<p style="opacity:${FADE[FADE.length - old.length + i]}"${m.attr === ATR.BOLD ? ' class="bad"' : ""}>${esc(m.text)}</p>`; });
    for (const m of cur) html += `<p${m.attr === ATR.BOLD ? ' class="bad"' : ""}>${esc(m.text)}</p>`;
    if (p.prompt) {
      const pr = p.prompt;
      html += `<p class="prompt">${esc(pr.text)}`;
      if (pr.input !== undefined) html += ` <span class="input">${esc(pr.input)}</span><span class="caret"> </span>`;
      html += `</p>`;
      if (pr.hint) html += `<p class="hint">${esc(pr.hint)}</p>`;
      html += answers(pr) + savesLine(pr);
    }
    this.msgEl.innerHTML = html;
    this.syncChoices();
    this.renderSubs();
  }

  /* film framing: this turn's messages as subtitles in the bottom bar. When you act they don't
     vanish; the last ones fade out where they were, the way a subtitle leaves the screen. */
  renderSubs() {
    if (!this.subsNow) return;
    const p = this.world?.subsPort || this.port, cur = p.messages.slice(-3);
    let html = "";
    cur.forEach((m, i) => { html += `<p class="${m.attr === ATR.BOLD ? "bad" : ""}${i < cur.length - 1 ? " older" : ""}">${esc(m.text)}</p>`; });
    if (p.prompt) {
      const pr = p.prompt;
      html += `<p class="prompt">${esc(pr.text)}`;
      if (pr.input !== undefined) html += ` <span class="input">${esc(pr.input)}</span><span class="caret"> </span>`;
      html += `</p>` + answers(pr) + savesLine(pr);
    }
    if (html === this.subsHtml) return;
    // typing into a question changes only what's typed: set that alone, so the line doesn't fade in again
    const shape = p.prompt?.input !== undefined ? html.replace(/<span class="input">[^<]*<\/span>/, "") : null;
    const inEl = shape && shape === this.subsShape && this.subsNow.querySelector(".prompt .input");
    if (inEl) { inEl.textContent = p.prompt.input; this.subsHtml = html; return; }
    this.subsShape = shape;
    if (!html && this.subsHtml) {
      this.subsWas.innerHTML = this.subsHtml.replace(/<span class="caret"> <\/span>/g, "");
      this.subsWas.classList.remove("go"); void this.subsWas.offsetWidth; this.subsWas.classList.add("go");
    } else if (html) this.subsWas.classList.remove("go"), this.subsWas.innerHTML = "";
    this.subsNow.innerHTML = html; this.subsHtml = html;
  }

  renderStatus() {
    super.renderStatus();
    // the HP figure turns blood-coloured below a third, as in the prototype, unless a hilite_status rule colours it
    const st = this.port.status, hp = parseInt(st[18]?.text, 10), hpm = parseInt(st[19]?.text, 10);
    const ruled = st[18] && st[18].color !== 8 && st[18].color >= 0 && st[18].color < 16;
    const low = !ruled && hpm > 0 && hp <= Math.ceil(hpm / 3);
    /* the hitpointbar option: a thin bar under the status, as long as the hit points are (NetHack's own percent),
       in the HP figure's highlight colour */
    const ig = this.port.globals()?.iflags;
    if (ig?.wc2_hitpointbar && hpm > 0) {
      const pc = Math.max(0, Math.min(100, this.port.hpPercent ?? Math.round(100 * hp / hpm)));
      const bar = document.createElement("div"); bar.className = "hpbar";
      bar.innerHTML = `<span class="${ruled ? "c" + st[18].color : hp <= Math.ceil(hpm / 3) ? "low" : "plain"}" style="width:${pc}%"></span>`;
      this.statusEl.appendChild(bar);
    }
    let inHp = false;
    for (const sp of this.statusEl.querySelectorAll("span")) {
      if (/^\s*HP:/.test(sp.textContent)) inHp = true;
      else if (inHp && !/^\(/.test(sp.textContent)) inHp = false;
      if (inHp && low) sp.classList.add("hp-low");
    }
  }

  // ------------------------------------------------------------ menus
  // NetHack's menus, on the right, so the hero and what's around stay in view. Every row and
  // button carries the key it stands for: a click just types that key (the window port's
  // runMenu() does the rest), so the mouse and the keyboard can't disagree, and the key is
  // always on show to learn.
  showMenu(state) {
    const { menu, how, items } = state, PICK_ANY = 2;
    const key = (c) => c ? ` data-key="${c.charCodeAt(0)}"` : "";
    const syms = items.some((it) => it.glyph);   // a symbol column only where there are symbols
    let html = menu.prompt ? `<div class="head">${esc(menu.prompt)}</div>` : "";
    html += `<div class="body menu">`;
    for (const it of items) {
      const tcls = (colorCls(it.color) + attrCls(it.attr)).trim();
      if (!it.selectable || how === 0 && !it.acc) {
        const head = !it.selectable && (it.attr & 0x1f) !== 0;
        html += head ? `<div class="heading">${esc(it.text.trim())}</div>` : `<div class="line">${esc(it.text) || "&nbsp;"}</div>`;
        continue;
      }
      const mark = it.selected ? (it.count > 0 ? String(it.count) : "+") : "";
      const sym = !syms ? "" : it.glyph ? `<span class="sym${colorCls(it.glyph.color)}">${esc(it.glyph.ch)}</span>` : `<span class="sym"></span>`;
      html += `<div class="item${it.selected ? " sel" : ""}${how === 0 ? " ro" : ""}"${how ? key(it.acc) : ""}>`
        + `<kbd>${esc(it.acc || "")}</kbd>${how === PICK_ANY ? `<span class="mk">${mark}</span>` : ""}${sym}<span class="t ${tcls}">${esc(it.text)}</span></div>`;
    }
    html += `</div><div class="foot"><span class="info">${state.count ? "count " + esc(state.count) : ""}</span><span class="where"></span>`;
    const btn = (k, code, label) => `<button data-key="${code}"><kbd>${k}</kbd>${label}</button>`;
    if (how === PICK_ANY) html += btn(",", 44, "all") + btn("-", 45, "none") + btn("Esc", 27, "cancel") + btn("Enter", 13, "done");
    else if (how === 1) html += btn("Esc", 27, "cancel");
    else html += btn("Esc", 27, "close");
    html += `</div>`;
    this.footerExtra = "";
    this.openOverlay(html);
    this.overlayEl.className = "overlay side" + (how === 0 ? " ro" : "");
    this.wireOverlay();
  }
  showText(lines, title, { pre = false, legacy = false } = {}) {
    // NetHack lists a pile underfoot in a window, not a message: the standing-on hint says how many
    const tl = (lines || []).map((l) => (l.text || "").trim()).filter(Boolean);
    const th = tl.findIndex((t) => /^Things that are here/.test(t)), pile = th < 0 ? [] : tl.slice(th + 1);
    if (pile.length) this.world?.noteHere?.(pile.length === 1 ? pile[0] : `${pile.length} things`);
    let html = title ? `<div class="head">${esc(title)}</div>` : "";
    // a line's leading spaces become its margin, so when a long line wraps it carries on under its own text
    const line = (l) => { const tx = l.text || "", n = tx.length - tx.trimStart().length; return `<div class="line" style="--i:${n}"><span class="${attrCls(l.attr).trim()}">${esc(tx.slice(n)) || "&nbsp;"}</span></div>`; };
    // pre: a table NetHack lines up with spaces (the high scores), shown as it is, centred, your own line marked (bold)
    const preLine = (l) => `<div class="line"><span class="${attrCls(l.attr).trim()}">${esc(l.text || "") || "&nbsp;"}</span></div>`;
    html += `<div class="body text${pre ? " pre" : ""}">${lines.map(pre ? preLine : line).join("")}</div>`;
    html += `<div class="foot"><span class="info"></span><span class="where"></span><button data-key="27"><kbd>Esc</kbd>close</button></div>`;
    this.footerExtra = "";
    this.openOverlay(html);
    this.overlayEl.className = pre ? "overlay text scores" : "overlay side text" + (legacy ? " legacy" : "");
    this.wireOverlay();
  }
  /* "What do you want to eat? [fg or ?*]": the items it suggests, on the right, like a menu.
     It's only a picture of the question: a click types the letter, which the question takes. */
  syncChoices() {
    const pr = this.port?.prompt, want = pr && pr.kind === "obj" ? pr : null;
    if (want === this.choicesFor) return;
    const was = this.choicesFor; this.choicesFor = want;
    if (!want) { if (was && this.overlayEl.classList.contains("ask")) this.closeOverlay(); return; }
    if (!this.overlayEl.hidden && !this.overlayEl.classList.contains("ask")) return;   // a real menu is up
    const inv = this.port.permInvent || [], rows = [];
    for (const l of want.lets) { const it = inv.find((i) => i.selectable && i.acc === l); rows.push({ acc: l, text: it ? it.text : l === "$" ? "gold" : "", glyph: it?.glyph }); }
    let html = `<div class="head">${esc(want.question)}</div><div class="body menu">`;
    const row = (r) => `<div class="item" data-key="${r.acc.charCodeAt(0)}"><kbd>${esc(r.acc)}</kbd><span class="sym${r.glyph ? colorCls(r.glyph.color) : ""}">${r.glyph ? esc(r.glyph.ch) : ""}</span><span class="t">${esc(r.text)}</span></div>`;
    if (want.hands) html += row({ acc: "-", text: /wield/.test(want.question) ? "your bare hands" : "nothing" });
    for (const r of rows) html += row(r);
    if (!rows.length && !want.hands) html += `<div class="line">(nothing that seems to fit)</div>`;
    html += `</div><div class="foot"><span class="info"></span><span class="where"></span>`
      + `<button data-key="42"><kbd>*</kbd>any item</button><button data-key="27"><kbd>Esc</kbd>cancel</button></div>`;
    this.footerExtra = "";
    this.openOverlay(html);
    this.overlayEl.className = "overlay side ask";
    this.wireOverlay();
  }
  /* the pile underfoot, from NetHack's "Things that are here": it doesn't wait for a key (winport); a click
     on a thing picks it up, "pick up all" takes the lot */
  showPile(lines) {
    const tl = lines.map((l) => (l.text || "").trim());
    const th = tl.findIndex((t) => /^Things that (?:are|you feel) here/.test(t));
    const pre = tl.slice(0, th).filter(Boolean), pile = tl.slice(th + 1).filter(Boolean);
    if (pile.length) this.world?.noteHere?.(pile.length === 1 ? pile[0] : `${pile.length} things`);
    let html = `<div class="head">${esc(tl[th].replace(/:$/, ""))}</div><div class="body menu">`;
    for (const t of pre) html += `<div class="line">${esc(t)}</div>`;
    for (const t of pile) html += `<div class="item pick" data-pick="${esc(t)}"><span class="t">${esc(t)}</span><span class="act">pick up</span></div>`;
    html += `</div><div class="foot"><span class="info"></span><span class="where"></span><button data-pickall="1"><kbd>,</kbd>pick up</button></div>`;
    this.footerExtra = "";
    this.openOverlay(html);
    this.overlayEl.className = "overlay side pile";
    this.overlayEl.querySelectorAll("[data-pick],[data-pickall]").forEach((el) => el.addEventListener("click", (e) => {
      e.preventDefault();
      this.port.pickFromPile(el.dataset.pickall ? null : el.dataset.pick);
    }));
  }
  closePile() { if (this.overlayEl.classList.contains("pile")) { this.closeOverlay(); this.overlayEl.className = "overlay side"; } }
  /* a click on a row or a button types its key */
  wireOverlay() {
    const el = this.overlayEl;
    if (el.dataset.wired) return;
    el.dataset.wired = "1";
    el.addEventListener("click", (e) => {
      const t = e.target.closest("[data-key]"); if (!t || !this.port) return;
      e.preventDefault();
      this.port.pushKey(+t.dataset.key);
    });
  }
  /* what's left to scroll, instead of tty's pages */
  updateFooter() {
    const body = this.overlayEl.querySelector(".body"), where = this.overlayEl.querySelector(".foot .where");
    if (!body || !where) return super.updateFooter();
    const more = body.scrollHeight - body.clientHeight - body.scrollTop > 2;
    where.textContent = more ? "more below ↓" : "";
  }

  showPermInvent(items) {
    super.showPermInvent(items);
    this.world.setInventory(items);
    this.renderPack(items);
  }
  /* film framing's pack: letter and symbol per item, names on hover (index.html #pack) */
  renderPack(items) {
    const el = document.querySelector("#pack"); if (!el) return;
    let html = "", gap = false;
    for (const it of items) {
      if (!it.selectable) { if (html) gap = true; continue; }
      if (gap) { html += `<div class="gap"></div>`; gap = false; }
      const g = it.glyph;
      html += `<div class="it" data-acc="${esc(it.acc || "")}"><kbd>${esc(it.acc || " ")}</kbd><span class="sym${g ? colorCls(g.color) : ""}">${g ? esc(g.ch) : ""}</span><span class="t">${esc(it.text)}</span></div>`;
    }
    el.innerHTML = html; el.hidden = !html;
    this.wirePack();
  }
  /* a click on an item in either pack: while the game waits for a command, "i" and the item's letter,
     which in NetHack 5 opens the item's own menu (apply, wield, drop...) */
  wirePack() {
    if (this.packWired) return; this.packWired = true;
    for (const el of [document.querySelector("#pack"), document.querySelector(".invpanel")]) el?.addEventListener("click", (e) => {
      const r = e.target.closest(".it[data-acc]"), p = this.port; if (!r || !r.dataset.acc || !p) return;
      if (!(p.wantClick && p.keyWaiter && !p.keys.length)) return;   // only between commands
      e.preventDefault(); p.pushKey(105); p.pushKey(r.dataset.acc.charCodeAt(0));
    });
  }

  /* answer buttons under a question type their key, like the menus' rows */
  wireAnswers() {
    if (this.answersWired) return; this.answersWired = true;
    for (const el of [this.msgEl, document.querySelector("#subs")]) el?.addEventListener("click", (e) => {
      const t = e.target.closest("[data-key]"); if (!t || !this.port?.prompt || this.world?.fin) return;
      e.preventDefault(); this.port.pushKey(+t.dataset.key);
    });
  }

  /* the end of the game: YOU DIE (or THE END, for a quit, an escape, an ascension) across the middle in
     the title's hand, tilted, with who you were above it at the same width; a name too long to fit that
     width without going tiny is left off, and YOU DIE stands alone */
  ending(kind, who) {
    if (kind === "die") this.notePostcard(who);
    // a death is shown first: the blow, the fall, and the last moments again (world3d deathScene)
    if (kind === "die" && this.world?.deathScene && !this.endingShown) { this.endingShown = true; this.world.deathScene().then(() => this.ending(kind, who)); return; }
    let el = document.getElementById("fin");
    if (!el) { el = document.createElement("div"); el.id = "fin"; el.setAttribute("aria-live", "assertive"); document.body.appendChild(el); }
    el.className = kind === "die" ? "die" : "end";
    el.innerHTML = '<div class="fancy"><span class="super"></span><span class="big"></span></div>';
    const sup = el.querySelector(".super"), big = el.querySelector(".big");
    sup.textContent = who || (kind === "die" ? "and so" : "and so ends the tale");
    big.textContent = kind === "die" ? "You die" : "The end";
    if (!fitAbove(sup, big)) sup.remove();
    // clicking a death's card opens the postcard: the tombstone, and the moment it happened
    if (kind === "die" && this.postcard) {
      el.classList.add("card");
      el.querySelector(".fancy").addEventListener("click", () => this.postcard.show());
    }
    requestAnimationFrame(() => el.classList.add("show"));
  }
  /* what the postcard says, from what the game shows: the name, the gold and the turn on the status line,
     where you are (the dungeon and depth, as #overview has them), and NetHack's own words for the death
     (patch 0019), which the tombstone uses too */
  notePostcard(who) {
    const st = this.port.status, M = this.port.M, w = this.world?.where;
    const name = this.port.globals()?.svp?.plname || (who || "").replace(/ the .*$/, "");
    const gold = parseInt((st[10]?.text || "").replace(/\D+/g, ""), 10) || 0, turns = parseInt(st[16]?.text, 10) || 0;
    const death = M?._sdnethack_death ? M.UTF8ToString(M._sdnethack_death()) : "";
    const where = !w ? "" : /Dungeons of Doom/.test(w.dname) ? `on dungeon level ${w.depth}` : `in ${w.dname} on level ${w.depth}`;
    (this.postcard ||= new Postcard()).set({ name, gold, death, where, turns, year: new Date().getFullYear() });
    this.world?.grabStill?.((still) => this.postcard.set({ still }));
  }
  /* NetHack's last window: its own tombstone, which takes over the postcard's */
  endText(lines) { const rip = findRip(lines); if (rip && this.postcard) this.postcard.set({ rip }); }

  bell() {
    for (const el of [this.msgEl, this.subsNow]) {
      if (!el) continue;
      el.classList.remove("bell"); void el.offsetWidth; el.classList.add("bell");
    }
  }
}

/* the small line over a big one, sized so the two are the same width (both in the display face's italic
   capitals, whose widths differ letter by letter); kept between .3 and .8 of the big size. Returns false when
   the small line is too long to fit even at .3 (it would run wider than the big one), so the caller can drop it */
export function fitAbove(sup, big) {
  const cs = getComputedStyle(big), fs = parseFloat(cs.fontSize) || 100, c = (fitAbove.c ||= document.createElement("canvas").getContext("2d"));
  const w = (el, px) => { c.font = `italic ${px}px ${cs.fontFamily}`; return c.measureText(el.textContent.toUpperCase()).width; };
  const r = w(big, 100) / Math.max(1, w(sup, 100));
  sup.style.fontSize = (fs * Math.max(.3, Math.min(.8, r))).toFixed(1) + "px";
  return r >= .3;
}
