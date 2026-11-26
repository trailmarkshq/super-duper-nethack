// Plain-text view for the phase 1 spike: draws the WinPort model as an
// 80x24 terminal (message line, 21 map rows, 2 status lines) plus a menu /
// text overlay and a message history.  Rendering only — no game logic.

import { COLNO, ROWNO, ATR } from "./winport.js";

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const colorClass = (c) => (c >= 0 && c < 16 && c !== 8 ? ` c${c}` : "");
const attrClass = (a) =>
  ({ [ATR.BOLD]: " bold", [ATR.DIM]: " dim", [ATR.ITALIC]: " ital", [ATR.ULINE]: " ul", [ATR.BLINK]: " bold", [ATR.INVERSE]: " inv" })[a & 0x1f] || "";

export class TextView {
  constructor(root) {
    this.root = root;
    this.msgEl = root.querySelector(".msg");
    this.mapEl = root.querySelector(".map");
    this.statusEl = root.querySelector(".status");
    this.overlayEl = root.querySelector(".overlay");
    this.historyEl = document.querySelector(".history");
    this.rows = [];
    for (let y = 0; y < ROWNO; y++) {
      const row = document.createElement("div");
      row.className = "row";
      row.textContent = " ".repeat(COLNO);
      this.mapEl.appendChild(row);
      this.rows.push(row);
    }
    this.dirtyRows = new Set();
    this.statusDirty = true;
    this.lastCursor = null;
    this.pending = false;
    this.historyShown = -1;
  }

  markMapDirty(y) { this.dirtyRows.add(y); }
  markStatusDirty() { this.statusDirty = true; }

  schedule(port) {
    this.port = port;
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => { this.pending = false; this.render(); });
  }

  render() {
    const p = this.port;
    // cursor moves dirty both its old and new rows
    const cur = p.cursor;
    if (!this.lastCursor || this.lastCursor.x !== cur.x || this.lastCursor.y !== cur.y) {
      if (this.lastCursor) this.dirtyRows.add(this.lastCursor.y);
      this.dirtyRows.add(cur.y);
      this.lastCursor = { ...cur };
    }
    for (const y of this.dirtyRows) if (y >= 0 && y < ROWNO) this.renderRow(y);
    this.dirtyRows.clear();
    // a game is on, as the 3D view marks it: the link to the other view warns before it loses it (main.js)
    if (!this.started && p.map.some((r) => r.some(Boolean))) { this.started = true; document.body.classList.add("playing"); }
    this.renderMessages();
    if (this.statusDirty) { this.renderStatus(); this.statusDirty = false; }
    this.renderHistory();
  }

  renderRow(y) {
    const row = this.port.map[y], cur = this.port.cursor;
    let html = "", runCls = null, run = "";
    const flush = () => {
      if (!run) return;
      html += runCls ? `<span class="${runCls.trim()}">${esc(run)}</span>` : esc(run);
      run = "";
    };
    for (let x = 0; x < COLNO; x++) {
      const cell = row[x];
      let cls = "", ch = " ";
      if (cell) {
        ch = cell.ch;
        cls = colorClass(cell.color);
        if (cell.pet) cls += " ul";
        if (cell.pile || cell.detected) cls += " inv";
      }
      if (x === cur.x && y === cur.y) cls += " cur";
      if (cls !== runCls) { flush(); runCls = cls; }
      run += ch;
    }
    flush();
    this.rows[y].innerHTML = html;
  }

  renderMessages() {
    const p = this.port;
    let html = p.messages.map((m) => `<span class="m${attrClass(m.attr)}">${esc(m.text)}</span>`).join("  ");
    if (p.prompt) {
      const pr = p.prompt;
      html += (html ? "  " : "") + `<span class="prompt">${esc(pr.text)}</span>`;
      if (pr.input !== undefined) html += ` <span class="input">${esc(pr.input)}</span><span class="caret"> </span>`;
      if (pr.hint) html += `<div class="hint">${esc(pr.hint)}</div>`;
    }
    this.msgEl.innerHTML = `<div>${html || "&nbsp;"}</div>`;   // one block, at the foot of a space that never changes height (text.html)
  }

  renderStatus() {
    this.statusEl.innerHTML = this.port.statusLines()
      .map((parts) => `<div>${parts.map((s) => `<span class="${(colorClass(s.color) + attrClass(s.attr)).trim()}">${esc(s.text)}</span>`).join("") || "&nbsp;"}</div>`)
      .join("");
  }

  renderHistory() {
    const h = this.port.history;
    if (!this.historyEl || this.historyShown === h.length) return;
    this.historyShown = h.length;
    this.historyEl.innerHTML = h.slice(-40).map((m) => `<div>${esc(m.text)}</div>`).join("");
    this.historyEl.scrollTop = this.historyEl.scrollHeight;
  }

  // ------------------------------------------------------------ overlays
  openOverlay(html) {
    const body = this.overlayEl.querySelector(".body");
    const keep = this.overlayEl.hidden ? 0 : body?.scrollTop || 0;
    this.overlayEl.classList.remove("pile");
    this.overlayEl.innerHTML = html;
    this.overlayEl.hidden = false;
    const nb = this.overlayEl.querySelector(".body");
    nb.scrollTop = keep;
    this.updateFooter();
    nb.onscroll = () => this.updateFooter();
  }

  showMenu(state) {
    const { menu, how, items } = state;
    let html = menu.prompt ? `<div class="head">${esc(menu.prompt)}</div>` : "";
    html += `<div class="body">`;
    for (const it of items) {
      const cls = (colorClass(it.color) + attrClass(it.attr)).trim();
      const glyph = it.glyph ? `<span class="${colorClass(it.glyph.color).trim()}">${esc(it.glyph.ch)}</span> ` : "";
      if (!it.selectable || how === 0) {
        html += `<div class="line${it.selectable ? "" : " heading"}"><span class="${cls}">${esc(it.text) || "&nbsp;"}</span></div>`;
      } else {
        const mark = it.selected ? (it.count > 0 ? "#" : "+") : "-";
        html += `<div class="line item${it.selected ? " sel" : ""}"><span class="acc">${esc(it.acc || " ")}</span> ${mark} ${glyph}<span class="${cls}">${esc(it.text)}</span></div>`;
      }
    }
    html += `</div><div class="foot"></div>`;
    this.footerExtra = state.count ? `Count: ${state.count}` : "";
    this.openOverlay(html);
  }

  showText(lines, title) {
    let html = title ? `<div class="head">${esc(title)}</div>` : "";
    html += `<div class="body text">${lines.map((l) => `<div class="line"><span class="${attrClass(l.attr).trim()}">${esc(l.text) || "&nbsp;"}</span></div>`).join("")}</div><div class="foot"></div>`;
    this.footerExtra = "";
    this.openOverlay(html);
  }

  // what's on the square you step onto: it doesn't wait for a key, and goes with your next one (winport)
  showPile(lines) { this.showText(lines); this.overlayEl.classList.add("pile"); }
  closePile() { if (this.overlayEl.classList.contains("pile")) this.closeOverlay(); }

  updateFooter() {
    const body = this.overlayEl.querySelector(".body"), foot = this.overlayEl.querySelector(".foot");
    if (!body || !foot) return;
    const pages = Math.max(1, Math.ceil(body.scrollHeight / body.clientHeight - 0.01));
    const page = Math.min(pages, Math.floor(body.scrollTop / body.clientHeight + 0.01) + 1);
    const where = pages > 1 ? `(${page} of ${pages})` : "(end)";
    foot.textContent = [this.footerExtra, where].filter(Boolean).join("  ");
  }

  // scroll the overlay a page; false if already at that end
  pageMenu(dir) {
    const body = this.overlayEl.querySelector(".body");
    if (!body || this.overlayEl.hidden) return false;
    const before = body.scrollTop;
    const max = body.scrollHeight - body.clientHeight;
    if (dir > 0 && before >= max - 1) return false;
    if (dir < 0 && before <= 0) return false;
    body.scrollTop = Math.max(0, Math.min(max, before + dir * (body.clientHeight - 4)));
    this.updateFooter();
    return true;
  }

  showPermInvent(items) {
    const el = document.querySelector(".invpanel");
    if (!el) return;
    el.hidden = false;
    el.innerHTML = `<div class="head">Inventory</div>` + items.map((it) => {
      if (!it.selectable) return `<div class="heading">${esc(it.text) || "&nbsp;"}</div>`;
      return `<div class="it" data-acc="${esc(it.acc || "")}"><span class="acc">${esc(it.acc || " ")}</span> - <span class="${(colorClass(it.color) + attrClass(it.attr)).trim()}">${esc(it.text)}</span></div>`;
    }).join("");
  }

  closeOverlay() {
    this.overlayEl.hidden = true;
    this.overlayEl.innerHTML = "";
  }

  bell() {
    this.root.classList.remove("bell");
    void this.root.offsetWidth;
    this.root.classList.add("bell");
  }

  error(msg) {
    const el = document.querySelector(".errors");
    if (el) { el.hidden = false; el.textContent += msg + "\n"; }
  }
}
