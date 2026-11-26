// The tape: what the picture was drawn from, frame by frame, for the last stretch of play, so the end can be
// shown again (the killcam, world3d deathScene). It records the renderer's own reads (the engine getters and
// the window port's map, status and messages) and nothing else, so a replay shows only what the hero saw.
//
// While recording, wrap(M) is a stand-in for the emscripten Module that copies what each sdnethack_* getter
// wrote. While playing, the same stand-in answers those getters from the tape, and playPort() stands in for
// the window port. Frames are kept only when something changed; unchanged buffers are shared, not copied.

const KEEP_S = 45;                 // seconds of play kept
const MAX_FRAMES = 3000;
const GAP = .4;                    // a replay squeezes any longer pause down to this
/* each getter: how many 32-bit words it wrote into its buffer, from what it returned */
const READS = {
  _sdnethack_view: (r, N) => (r ? N : 0),
  _sdnethack_events: (r) => r * 8,
  _sdnethack_mons: (r) => r * 2,
  _sdnethack_under: (r) => r * 7,
  _sdnethack_worms: (r) => r * 4,
};
const ONCE = new Set(["_sdnethack_events"]);   // played once per frame; the rest carry forward

const sameArr = (a, b) => { if (a === b) return true; if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

export class Tape {
  constructor(N) {
    this.N = N; this.frames = []; this.rec = true; this.play = null;
    this.last = {};               // getter -> { ret, data } as last read (shared between frames while unchanged)
    this.cur = null;              // the frame being filled by this poll
    this.mem = new Map();         // playing: buffer address -> its words, for getValue
  }

  /* the Module stand-in. Anything that isn't a recorded getter, or getValue on a recorded buffer while playing,
     goes straight to the real Module. */
  wrap(M) {
    const tape = this, bound = new Map();
    const fn = (k) => { let f = bound.get(k); if (!f) { f = M[k].bind(M); bound.set(k, f); } return f; };
    const recFn = new Map(), playFn = new Map();
    for (const k in READS) {
      if (typeof M[k] !== "function") continue;
      recFn.set(k, (ptr, ...a) => {
        const r = M[k](ptr, ...a);
        if (tape.rec && tape.cur) tape.note(k, r, ptr, READS[k](r, tape.N), M);
        return r;
      });
      playFn.set(k, (ptr) => {
        const got = tape.play && tape.play.reads[k];
        if (!got) return 0;
        tape.mem.set(ptr, got.data);
        return got.ret;
      });
    }
    const getValue = (p, type) => {
      if (tape.play) for (const [base, d] of tape.mem) {
        const w = (p - base) >> 2;
        if (p >= base && w < d.length) return type === "i8" ? (d[w] >> ((p - base & 3) * 8)) << 24 >> 24 : d[w];
      }
      return M.getValue(p, type);
    };
    return new Proxy(M, {
      get(target, k) {
        if (k === "getValue") return getValue;
        if (tape.play && playFn.has(k)) return playFn.get(k);
        if (recFn.has(k)) return recFn.get(k);
        const v = target[k];
        return typeof v === "function" ? fn(k) : v;
      },
    });
  }

  /* a getter was called while recording: keep what it wrote, sharing the last copy when nothing changed */
  note(k, ret, ptr, words, M) {
    if (k === "_sdnethack_view" && !ret) return;
    if (ONCE.has(k) && !ret) return;   // no events: nothing to keep   // the game is over: the picture stays as it was (the last view carries on)
    const data = new Int32Array(words);
    for (let i = 0; i < words; i++) data[i] = M.getValue(ptr + i * 4, "i32");
    const prev = this.last[k];
    const rd = prev && prev.ret === ret && sameArr(prev.data, data) ? prev : { ret, data };
    this.cur.reads[k] = rd;
    if (!ONCE.has(k)) this.last[k] = rd;
    if (k === "_sdnethack_events" && ret > 0) this.cur.news = true;
  }

  /* around each poll: begin() opens a frame, end() keeps it if anything differs from the one before */
  begin(t) {
    if (!this.rec) return;
    this.cur = { t, reads: {} };
  }
  end(port) {
    const f = this.cur; this.cur = null;
    if (!f || !this.rec || !port) return;
    for (const k in this.last) if (!f.reads[k]) f.reads[k] = this.last[k];
    const prev = this.frames[this.frames.length - 1];
    // the window port's side: the map rows (cells are never changed in place, only replaced), status, messages
    const map = port.map.map((row, y) => (prev && sameArr(prev.map[y], row) ? prev.map[y] : row.slice()));
    const st = port.status, status = prev && Object.keys(st).every((k) => prev.status[k] === st[k]) && Object.keys(prev.status).length === Object.keys(st).length ? prev.status : { ...st };
    const msgs = prev && sameArr(prev.msgs, port.messages) ? prev.msgs : port.messages.slice();
    Object.assign(f, { map, status, msgs, cond: port.conditionMask, prompt: !!port.prompt });
    const same = prev && !f.news && prev.cond === f.cond && prev.status === status && prev.msgs === msgs
      && prev.map.every((r, y) => r === map[y]) && Object.keys(f.reads).every((k) => prev.reads[k] === f.reads[k]);
    if (same) return;
    this.frames.push(f);
    const t0 = f.t - KEEP_S;
    while (this.frames.length > MAX_FRAMES || (this.frames.length > 1 && this.frames[0].t < t0)) this.frames.shift();
  }

  /* the last `moves` turns of play, at most `secs` long (pauses squeezed), on the level the tape ends on. Returns
     frames with .at, the time each comes in the replay, and the replay's length; null when there's too little. */
  cut(secs, moves = Infinity) {
    const F = this.frames; if (F.length < 2) return null;
    const ledgerOf = (f) => (f.reads._sdnethack_view?.ret || 0) >>> 16, turnOf = (f) => parseInt(f.status?.[16]?.text, 10);
    const L = ledgerOf(F[F.length - 1]), T = turnOf(F[F.length - 1]);
    let k = F.length - 1, span = 0;
    while (k > 0 && ledgerOf(F[k - 1]) === L && (F[k - 1].reads._sdnethack_view?.ret || 0) && !(turnOf(F[k - 1]) < T - moves)) {
      span += Math.min(GAP, F[k].t - F[k - 1].t);
      if (span > secs) break;
      k--;
    }
    const out = F.slice(k);
    let at = 0;
    out.forEach((f, i) => { if (i) at += Math.min(GAP, f.t - out[i - 1].t); f.at = at; });
    return out.length > 1 ? { frames: out, len: at } : null;
  }

  /* playing: the frame for time `el` into the replay. Events of frames skipped over are gathered into it, so
     no blow is lost when a frame of the picture spans several of the tape's. */
  seek(clip, el) {
    const i = clip.i ?? -1;
    let j = i;
    while (j + 1 < clip.frames.length && (clip.frames[j + 1].at <= el || j < 0)) j++;
    if (j === i) return this.held(clip.frames[i]);
    const evs = [];
    for (let q = i + 1; q <= j; q++) { const e = clip.frames[q].reads._sdnethack_events; if (e && e.ret > 0) evs.push(e); }
    clip.i = j;
    const f = clip.frames[j], reads = { ...f.reads };
    if (evs.length === 1) reads._sdnethack_events = evs[0];
    else if (evs.length > 1) { const n = evs.reduce((s, e) => s + e.ret, 0), d = new Int32Array(n * 8); let o = 0; for (const e of evs) { d.set(e.data.subarray(0, e.ret * 8), o); o += e.ret * 8; } reads._sdnethack_events = { ret: n, data: d }; }
    else delete reads._sdnethack_events;
    return { ...f, reads };
  }
  /* the same frame again: everything but its events, which have been played */
  held(f) { if (!f.reads._sdnethack_events) return f; const reads = { ...f.reads }; delete reads._sdnethack_events; return { ...f, reads }; }

  /* a window port stand-in for the picture while playing: the tape's map, status and messages */
  playPort(port) {
    const tape = this;
    const p = Object.create(port);
    Object.defineProperties(p, {
      map: { get: () => tape.play?.map || port.map },
      status: { get: () => tape.play?.status || port.status },
      messages: { get: () => tape.play?.msgs || [] },
      conditionMask: { get: () => tape.play?.cond ?? port.conditionMask },
      prompt: { get: () => null },
      ended: { get: () => false },
      died: { get: () => false },
    });
    p.hold = () => {}; p.pushKey = () => {}; p.pushClick = () => false;
    return p;
  }
}
