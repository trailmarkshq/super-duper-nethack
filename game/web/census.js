// The sound census: counts, while you play, everything in the game that could make a sound, to find out
// which sounds actually matter (how often each would play per minute of real play) before choosing any.
//
// It counts whether sound is on or off, and plays nothing. Three taps:
//   sfx   every call the world makes into sound.js (steps by surface, blows by kind and material, doors,
//         sinks, stairs, "You hear", picking up, eating...), whether or not a sound exists for it yet
//   msg   every message line, numbers folded to #, for the sounds NetHack only tells of
//   mon   visible monsters' steps, by species (their feet would be the next most frequent sound after ours)
// plus key presses, active minutes (input within the last 20 s, page shown), time per branch and per zoom,
// and seconds within earshot of a fountain.
//
// Kept in localStorage across sessions, and posted every 20 s to the local server (scripts/serve.sh writes
// game/census.json). On only when served from localhost. Console: sdnethack.census.report(), .reset().

import { MONS } from "./symnames.js";

const KEY = "sdnethack-census-v1", MAXK = 4000;

export class Census {
  constructor({ port, world, sound }) {
    this.port = port; this.world = world; this.sound = sound;
    try { this.d = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { this.d = null; }
    if (!this.d) this.reset(false);
    this.d.sessions++;
    this.lastInput = -1e9; this.lastT = performance.now(); this.dirty = true;
    this.tapSound(); this.tapWorld(); this.tapPort(); this.tapInput();
    setInterval(() => this.tick(), 1000);
    setInterval(() => this.flush(), 20000);
    addEventListener("pagehide", () => this.flush(true));
  }
  reset(save = true) {
    this.d = { v: 1, since: new Date().toISOString(), sessions: 0, activeS: 0, branch: {}, zoom: {}, fountS: 0, sfx: {}, msg: {}, mon: {}, keys: {} };
    if (save) this.flush();
  }
  bump(cat, k, n = 1) {
    const m = this.d[cat];
    if (!(k in m) && Object.keys(m).length >= MAXK) k = "(other)";
    m[k] = (m[k] || 0) + n; this.dirty = true;
  }
  active() { return performance.now() - this.lastInput < 20000 && document.visibilityState === "visible"; }

  /* every call into sound.js, named by what it would sound like; the calls still go through */
  tapSound() {
    const S = this.sound; if (!S) return;
    const wrap = (name, key) => {
      const f = S[name]; if (typeof f !== "function") return;
      S[name] = (...a) => { try { const k = key(...a); if (k) this.bump("sfx", k); } catch (e) { /* never break the game */ } return f.apply(S, a); };
    };
    const who = (o) => (o.byHero ? "hero>" : o.onHero ? ">hero" : "other");
    wrap("step", (surf, inS, o) => "step:" + (o && o.g != null ? "stairs" : surf));
    wrap("hit", (o) => `hit:${o.kind || "?"}:${o.mat || "?"}:${who(o)}`);
    wrap("miss", (o) => `miss:${o.kind || "?"}:${who(o)}`);
    wrap("kill", (o) => `kill:${o.big ? "big" : "small"}:${o.mat || "?"}:${o.byHero ? "byHero" : "other"}`);
    wrap("door", (what) => "door:" + what);
    wrap("sink", (what) => "sink:" + what);
    wrap("heard", (what) => "heard:" + what);
    wrap("act", (k) => "act:" + k);
    wrap("stairs", (o) => "stairs:" + (o.ladder ? "ladder" : "stairs") + ":" + (o.down ? "down" : "up"));
    wrap("arrive", (o) => "arrive:" + (o.first ? "new" : "again"));
    wrap("ignite", () => "lamp:ignite");
    wrap("boulder", () => "boulder");
    wrap("nhSound", (ev) => "nh:" + ev.name);   // NetHack's own named sounds (patch 0043)
    wrap("missile", (what) => "missile:" + what);
    wrap("view", (k, pull) => { this.zoomK = k; this.pull = pull; return null; });
    wrap("fountain", (f) => { this.fountNear = !!(f && f.see && Math.hypot(f.x, f.z) < 6); return null; });
  }
  /* monsters' steps that you can see, by species */
  tapWorld() {
    const W = this.world; if (!W || typeof W.moveEnt !== "function") return;
    const f = W.moveEnt;
    W.moveEnt = (e, nx, ny, ...r) => {
      try {
        if (e && e !== W.P && (nx !== e.x || ny !== e.y) && e.seen !== false) {
          const sp = typeof W.speciesOf === "function" ? W.speciesOf(e.glyph) : -1;
          this.bump("mon", (e.pet ? "pet:" : "") + (MONS[sp]?.[0] || "?"));
        }
      } catch (err) { /* never break the game */ }
      return f.call(W, e, nx, ny, ...r);
    };
  }
  /* every message line */
  tapPort() {
    const P = this.port, f = P.addMessage;
    P.addMessage = (text, ...r) => {
      try { const s = String(text ?? "").trim(); if (s) this.bump("msg", s.replace(/\d+/g, "#").slice(0, 160)); } catch (e) { /* */ }
      return f.call(P, text, ...r);
    };
  }
  tapInput() {
    addEventListener("keydown", (e) => {
      this.lastInput = performance.now();
      if (e.repeat && /^Arrow/.test(e.key)) return this.bump("keys", "(held arrow)");
      const k = /^Arrow/.test(e.key) ? "arrow" : e.key.length === 1 ? (e.ctrlKey ? "^" + e.key.toUpperCase() : e.key) : e.key;
      this.bump("keys", k);
    }, { capture: true });
    addEventListener("pointerdown", () => { this.lastInput = performance.now(); }, { capture: true });
    addEventListener("wheel", () => { this.lastInput = performance.now(); }, { capture: true, passive: true });
  }
  tick() {
    const t = performance.now(), dt = Math.min(5, (t - this.lastT) / 1000); this.lastT = t;
    if (!this.active()) return;
    this.d.activeS += dt; this.dirty = true;
    const w = this.world?.where, br = w ? `${w.dname || "?"}` : "(title)";
    this.d.branch[br] = (this.d.branch[br] || 0) + dt;
    if (this.zoomK != null) { const z = this.pull > .3 ? "leaned in" : this.zoomK < .25 ? "near" : this.zoomK < .7 ? "usual" : "far"; this.d.zoom[z] = (this.d.zoom[z] || 0) + dt; }
    if (this.fountNear) this.d.fountS += dt;
  }
  flush(beacon = false) {
    if (!this.dirty) return; this.dirty = false;
    const body = JSON.stringify(this.d);
    try { localStorage.setItem(KEY, body); } catch (e) { /* full */ }
    try {
      if (beacon) navigator.sendBeacon("/census", body);
      else fetch("/census", { method: "POST", body, headers: { "Content-Type": "application/json" } }).catch(() => {});
    } catch (e) { /* no server */ }
  }
  /* the top of each list, per minute of active play */
  report(n = 25) {
    const min = Math.max(1e-6, this.d.activeS / 60), top = (m) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ what: k, count: v, perMin: +(v / min).toFixed(2) }));
    console.log(`census: ${min.toFixed(1)} active minutes over ${this.d.sessions} sessions since ${this.d.since}`);
    for (const c of ["sfx", "mon", "msg", "keys"]) { console.log(c); console.table(top(this.d[c])); }
    return this.d;
  }
}
