// The death postcard: a still of your last moment, NetHack's own tombstone in its own ASCII, and the line
// that says what happened. Opened by a click on the YOU DIE card; it can be saved as a PNG to share.
//
// The stone is built the way rip.c genl_outrip() builds it (name, gold, the death in up to four lines of
// sixteen, the year) from the moment you die. When NetHack writes its real tombstone at the very end, that
// replaces it, character for character.

const RIP = [
  "                       ----------",
  "                      /          \\",
  "                     /    REST    \\",
  "                    /      IN      \\",
  "                   /     PEACE      \\",
  "                  /                  \\",
  "                  |                  |",
  "                  |                  |",
  "                  |                  |",
  "                  |                  |",
  "                  |                  |",
  "                  |                  |",
  "                  |       1001       |",
  "                 *|     *  *  *      | *",
  "        _________)/\\\\_//(\\/(/\\)/\\//\\/|_)_______",
];
const CENT = 28, LEN = 16;

/* rip.c genl_outrip(), in JavaScript */
export function ripLines(name, gold, death, year) {
  const rows = RIP.slice();
  const center = (line, text) => {
    const st = CENT - ((text.length + 1) >> 1), r = rows[line];
    rows[line] = r.slice(0, st) + text + r.slice(st + text.length);
  };
  center(6, String(name || "").slice(0, LEN));
  center(7, `${Math.min(999999999, Math.max(0, gold | 0))} Au`);
  let d = String(death || "");
  for (let line = 8; line < 12; line++) {
    let i0 = d.length, i = LEN;
    if (i0 > LEN) {
      for (i = LEN; i > 0 && i0 > LEN; --i) if (d[i] === " ") i0 = i;
      if (!i) i0 = LEN;
    }
    const piece = d.slice(0, i0);
    center(line, piece);
    d = d[i0] === " " ? d.slice(i0 + 1) : d.slice(i0);
  }
  center(12, String(year).padStart(4));
  return rows;
}
/* the tombstone NetHack wrote into its last window, if it's among these lines */
export function findRip(lines) {
  const t = lines.map((l) => (typeof l === "string" ? l : l.text || ""));
  const a = t.findIndex((s) => /^\s*-{10}\s*$/.test(s));
  if (a < 0) return null;
  const b = t.findIndex((s, i) => i > a && /_{5,}.*\)\/\\/.test(s));
  return b < 0 ? null : t.slice(a, b + 1);
}
/* the lines without the indentation they share */
function trimRip(rows) {
  const ind = Math.min(...rows.filter((r) => r.trim()).map((r) => r.length - r.trimStart().length));
  return rows.map((r) => r.slice(ind).replace(/\s+$/, ""));
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export class Postcard {
  constructor() { this.el = null; this.d = null; }
  get open() { return !!(this.el && !this.el.hidden); }
  /* what's known so far: { name, gold, death, where, turns, year, still (a data URL), rip (NetHack's own lines) } */
  set(d) { this.d = Object.assign(this.d || {}, d); if (this.open) this.render(); }
  show() {
    if (!this.d) return;
    if (!this.el) {
      this.el = document.createElement("div"); this.el.id = "postcard"; this.el.hidden = true;
      this.el.setAttribute("role", "dialog"); this.el.setAttribute("aria-label", "Your tombstone");
      document.body.appendChild(this.el);
      this.el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-pc]");
        if (b?.dataset.pc === "save") this.save();
        else if (b?.dataset.pc === "close" || e.target === this.el) this.hide();
      });
    }
    this.render(); this.el.hidden = false;
    requestAnimationFrame(() => this.el.classList.add("on"));
  }
  hide() { if (!this.el) return; this.el.classList.remove("on"); this.el.hidden = true; }
  stone() { const d = this.d; return trimRip(d.rip || ripLines(d.name, d.gold, d.death, d.year)); }
  line() {
    const d = this.d, death = d.death ? d.death[0].toUpperCase() + d.death.slice(1) : "Died";
    return `${death}${d.where ? `, ${d.where}` : ""}${d.turns ? `, after ${d.turns} turn${d.turns === 1 ? "" : "s"}` : ""}.`;
  }
  render() {
    const d = this.d;
    this.el.innerHTML = `<div class="pc">`
      + (d.still ? `<img class="still" alt="Your last moment" src="${d.still}">` : "")
      + `<div class="side"><pre class="stone" aria-label="Tombstone">${esc(this.stone().join("\n"))}</pre>`
      + `<p class="why">${esc(this.line())}</p>`
      + `<p class="acts"><button data-pc="save"><kbd>s</kbd>save</button><button data-pc="close"><kbd>Esc</kbd>close</button></p></div></div>`;
  }
  /* the card as a picture: the still across the top, the stone and the line under it */
  async save() {
    const d = this.d, W = 1200, still = d.still ? await loadImg(d.still) : null;
    const sh = still ? Math.round(W * Math.min(.56, still.height / still.width)) : 0;
    const rows = this.stone(), lh = 22, H = sh + 70 + rows.length * lh + 120;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d");
    g.fillStyle = "#060608"; g.fillRect(0, 0, W, H);
    if (still) {   // cropped to the frame's middle, no stretching
      const sr = sh / W, ih = Math.min(still.height, still.width * sr), iw = ih / sr;
      g.filter = "brightness(1.35) contrast(1.06)";
      g.drawImage(still, (still.width - iw) / 2, (still.height - ih) / 2, iw, ih, 0, 0, W, sh);
      g.filter = "none";
      const fade = g.createLinearGradient(0, sh - 90, 0, sh); fade.addColorStop(0, "rgba(6,6,8,0)"); fade.addColorStop(1, "#060608");
      g.fillStyle = fade; g.fillRect(0, sh - 90, W, 90);
    }
    await document.fonts?.ready;
    g.font = `500 18px "IBM Plex Mono", Menlo, monospace`; g.fillStyle = "#d8d2c3"; g.textBaseline = "top";
    const cw = g.measureText("M").width, tw = Math.max(...rows.map((r) => r.length)) * cw, x0 = (W - tw) / 2;
    g.shadowColor = "rgba(216,210,195,.35)"; g.shadowBlur = 8;
    rows.forEach((r, i) => g.fillText(r, x0, sh + 40 + i * lh));
    g.shadowBlur = 0;
    g.font = `italic 26px "IM Fell English", Georgia, serif`; g.fillStyle = "#8d877b"; g.textAlign = "center";
    g.fillText(this.line(), W / 2, sh + 40 + rows.length * lh + 28, W - 80);
    g.font = `500 12px "IBM Plex Mono", Menlo, monospace`; g.fillStyle = "#58544c";
    g.fillText("S U P E R - D U P E R   N E T H A C K   \u00b7   T R A I L M A R K S   H Q", W / 2, H - 30);   // the imprint, as on a postcard's back
    const a = document.createElement("a");
    a.download = `super-duper-nethack-rip-${(d.name || "hero").replace(/[^\w-]+/g, "_")}.png`;
    a.href = c.toDataURL("image/png"); a.click();
  }
}
function loadImg(src) { return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
