// Performance check: the same scenes on the same seed, measured the same way, so what a change costs shows up
// as a number instead of as a surprise in play (2026-11-28: Minetown had become unplayable, from several costs
// that had built up unnoticed: bounce probes rebaked for ever round flickering torches, a door drawn as 19
// meshes, every creature drawn twice for a well's clear water).
//
//   game/scripts/serve.sh 8091 &           (any port; the page is served as it is on disk)
//   node game/scripts/perf.mjs [port]      prints the table, compares with perf-baseline.json
//   node game/scripts/perf.mjs [port] --save     makes this run the baseline
//   PERF_QUERY="&nomerge" node ...         extra page options (A/B)
//
// It starts its own headless Chrome (its own throwaway profile: never your saves) and closes it after.
// Scenes, in wizard mode:
//   settle    Dlvl 1: how long after arriving the bounce light has everything in sight baked
//   arrival   Dlvl 1, once it has
//   minetown  Minetown, the map revealed, standing in the middle once the bounce light has settled
//   crowd     the same, with twenty gnomes round the hero
//   arrive    the three longest frames from the level teleport into Minetown (the new level built and first seen)
//   walk      then walked through: long frames, and shader programs (more than arrival's: compiled in play)
// Per scene: draw calls a frame (all passes), JavaScript ms a frame, meshes in the scene, shader programs.
// Draw calls and meshes don't depend on the machine and repeat exactly; ms do (compare runs on the same Mac, and
// expect a third either way from run to run: only a jump beyond that is flagged).
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2), PORT = args.find((a) => /^\d+$/.test(a)) || "8091", SAVE = args.includes("--save");
const Q = process.env.PERF_QUERY || "", CDP = 9341;
const BASE = join(dirname(fileURLToPath(import.meta.url)), "perf-baseline.json");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// PERF_RUNTIME: headless Chrome (default); "window", Chrome in a visible window (frames paced by the display, as in
// play); "electron", the desktop build's Electron in a visible window (scripts/perf-electron.cjs). PERF_PROFILE keeps
// the profile in that folder instead of a throwaway one (run twice: the second run has the GPU's shader cache warm).
const RUNTIME = process.env.PERF_RUNTIME || "headless";
const prof = process.env.PERF_PROFILE || mkdtempSync(join(tmpdir(), "rehack-perf-"));
const chrome = RUNTIME === "electron"
  ? spawn(join(dirname(fileURLToPath(import.meta.url)), "../node_modules/.bin/electron"), [join(dirname(fileURLToPath(import.meta.url)), "perf-electron.cjs"), `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`], { stdio: "ignore" })
  : spawn(CHROME, [...(RUNTIME === "window" ? [] : ["--headless=new"]), `--remote-debugging-port=${CDP}`, "--use-angle=metal", `--user-data-dir=${prof}`, "--window-size=1440,900", "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: "ignore" });
const done = () => { try { chrome.kill(); } catch {} if (!process.env.PERF_PROFILE) try { rmSync(prof, { recursive: true, force: true }); } catch {} };
process.on("exit", done);

let ws, id = 0; const pend = new Map();
for (let k = 0; k < 40 && !ws; k++) {
  await sleep(250);
  try {
    const t = RUNTIME === "electron" ? (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((x) => x.type === "page")
      : await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: "PUT" })).json();
    if (!t) throw new Error("no page yet");
    ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  } catch { ws = null; }
}
if (!ws) { console.error("no headless Chrome"); process.exit(1); }
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const { r, j } = pend.get(d.id); pend.delete(d.id); d.error ? j(new Error(JSON.stringify(d.error))) : r(d.result); } };
const send = (method, params = {}) => new Promise((r, j) => { const i = ++id; pend.set(i, { r, j }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

await send("Page.enable"); await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
// the same dungeon every run: seeded randomness and clock
await send("Page.addScriptToEvaluateOnNewDocument", { source: `(()=>{let s=12345;const r=()=>{s=(s*16807)%2147483647;return s};crypto.getRandomValues=(a)=>{for(let i=0;i<a.length;i++)a[i]=r()&0xff;return a};let t=1764000000000;Date.now=()=>(t+=1);})()` });

// PERF_LOOK: Look settings to start from, e.g. '{"px":3,"ss":false}' (a local server keeps them all: index.html's dev flag)
if (process.env.PERF_LOOK) await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("sdnethack-game-look", JSON.stringify(Object.assign({ v: 6 }, ${process.env.PERF_LOOK}))); } catch (e) {}` });

// page-side helpers
const HELP = `(() => {
  const w8 = (ms) => new Promise((r) => setTimeout(r, ms));
  const H = window.__perf = {};
  H.key = async (seq, wait = 350) => { const p = sdnethack.port; for (const c of seq) { p.pushKey(typeof c === "string" ? c.charCodeAt(0) : c); await w8(wait); } await w8(1500); };
  H.start = async () => {
    for (let i = 0; i < 60 && !(window.sdnethack?.port?.prompt); i++) await w8(250);
    const p = sdnethack.port;
    for (let i = 0; i < 14; i++) { const t = p.prompt?.text || ""; const conf = !t && p.inMenu && [...p.windows.values()].some((w) => (w.menu?.items || []).some((it) => /start game/.test(it.text)));
      if (/pick character/.test(t) || conf) p.pushKey(121); else if (/tutorial/.test(t)) p.pushKey(110); else if (/More|--/.test(t)) p.pushKey(13); else if (!t && sdnethack.world.ledger > 0) break; else p.pushKey(27); await w8(700); }
    const w = sdnethack.world; w.look.px = 2; w.resize?.();
  };
  H.toMinetown = async () => {
    const p = sdnethack.port; await H.key([27, 27, 22, "?", 13]);
    for (const win of p.windows.values()) for (const it of win.menu?.items || []) if (/minetn/.test(it.text) && it.acc) { await H.key([it.acc]); await H.key([27, 27]); return true; }
    return false;
  };
  H.goto = async (tx, ty, max = 80) => {
    const w = sdnethack.world, p = sdnethack.port, W = w.W, Hh = 21, bad = (H.bad ||= new Set());
    const D = { "0,-1": "8", "0,1": "2", "-1,0": "4", "1,0": "6", "-1,-1": "7", "1,-1": "9", "-1,1": "1", "1,1": "3" };
    const pass = (i) => !bad.has(i) && ([2, 3, 4, 7, 11].includes(w.cls[i]) || (w.cls[i] === 0 && !w.seenStone?.[i]));
    for (let s = 0; s < max; s++) {
      if (Math.abs(w.ux - tx) <= 1 && Math.abs(w.uy - ty) <= 1) return true;
      if (p.prompt) { p.pushKey(27); await w8(300); continue; }
      const st = w.uy * W + w.ux, goal = ty * W + tx, prev = new Int32Array(W * Hh).fill(-1); prev[st] = st; const q = [st];
      while (q.length && prev[goal] < 0) { const i = q.shift(), x = i % W, y = (i / W) | 0;
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) { const nx = x + dx, ny = y + dy; if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= Hh - 1) continue; const j = ny * W + nx; if (prev[j] >= 0 || (!pass(j) && j !== goal) || (dx && dy && (w.cls[i] === 4 || w.cls[j] === 4))) continue; prev[j] = i; q.push(j); } }
      if (prev[goal] < 0) return false;
      let n = goal; while (prev[n] !== st) n = prev[n];
      const bx = w.ux, by = w.uy; p.pushKey(D[[(n % W) - w.ux, ((n / W) | 0) - w.uy].join(",")].charCodeAt(0)); await w8(420);
      if (w.ux === bx && w.uy === by) bad.add(n);
    }
    return false;
  };
  /* until the bounce light has had nothing to bake for a second (lights fading in and handing over re-mark it) */
  H.settle = async (ms = 90000) => { const B = sdnethack.world.bounce, t0 = performance.now(); let quiet = 0; while (quiet < 60 && performance.now() - t0 < ms) { await new Promise(requestAnimationFrame); quiet = B?.n ? 0 : quiet + 1; } };
  /* draw calls (every pass), JavaScript time and frame times over a stretch of frames */
  H.measure = async (ms = 2000) => {
    const w = sdnethack.world, R = w.renderer, rb = R.renderBufferDirect, tk = w.tick; let calls = 0, js = 0, n = 0, last = 0; const gaps = [];
    R.renderBufferDirect = function () { calls++; return rb.apply(this, arguments); };
    w.tick = function () { const t = performance.now(); if (last) gaps.push(t - last); last = t; const r = tk.apply(this, arguments); js += performance.now() - t; n++; return r; };
    await w8(ms); R.renderBufferDirect = rb; w.tick = tk;
    let meshes = 0; w.scene.traverse((o) => { if (o.isMesh) meshes++; });
    return { calls: Math.round(calls / n), js: +(js / n).toFixed(2), fps: +(1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)).toFixed(0), meshes, programs: R.info.programs.length };
  };
  /* the longest frames over a stretch (an arrival: the new level built, its first look) */
  H.worst = async (ms) => { const gaps = []; let on = true, last = 0; const loop = (t) => { if (last) gaps.push(t - last); last = t; if (on) requestAnimationFrame(loop); }; requestAnimationFrame(loop); await w8(ms); on = false; gaps.sort((a, b) => b - a); return gaps.slice(0, 3).map(Math.round); };
  H.walk = async (pts) => {
    const gaps = []; let on = true, last = 0; const loop = (t) => { if (last) gaps.push(t - last); last = t; if (on) requestAnimationFrame(loop); }; requestAnimationFrame(loop);
    for (const [x, y] of pts) await H.goto(x, y, 60);
    await w8(1000); on = false;
    return { frames: gaps.length, over20: gaps.filter((d) => d > 20).length, over34: gaps.filter((d) => d > 34).length, over50: gaps.filter((d) => d > 50).length, worst: Math.round(Math.max(...gaps)) };
  };
  return 1;
})()`;

const load = async () => { await send("Page.navigate", { url: `http://127.0.0.1:${PORT}/?wiz${Q}&perf=${Date.now()}` }); await sleep(4000); await ev(HELP); await ev("__perf.start()"); await sleep(2500); };
const out = {};
const t0 = Date.now();

await load();
out.settle = { ms: Math.round(await ev("(async () => { const t = performance.now(); await __perf.settle(); return performance.now() - t - 1000; })()")) };   // the bounce light baked round the hero
out.arrival = await ev("__perf.measure()");
if (!(await ev("__perf.toMinetown()"))) { console.error("couldn't find Minetown in the level menu"); process.exit(1); }
await ev("__perf.key([6, 27])");   // ^F: the level mapped
await ev("__perf.goto(40, 11)"); await ev("__perf.settle()");
out.minetown = await ev("__perf.measure()");
await ev(`__perf.key(["n", "2", "0", 7])`); await ev(`__perf.key(["g", "n", "o", "m", "e", 13])`); await ev("__perf.key([27])"); await sleep(2500);
out.crowd = await ev("__perf.measure()");
out.crowd.creatures = await ev("[...sdnethack.world.ents].filter((e) => e.group?.visible).length");
await load();
const arr = ev("__perf.worst(5000)"); await ev("__perf.toMinetown()");
out.arrive = { worst3: (await arr).join("/") };
out.walk = await ev("__perf.walk([[45, 15], [40, 11], [30, 11], [40, 8]])");
out.walk.programs = await ev("sdnethack.world.renderer.info.programs.length");   // shaders compiled in play show here
out.warmMs = Math.round(await ev("sdnethack.world.warmMs || 0"));

// the table, against the baseline
const base = existsSync(BASE) ? JSON.parse(readFileSync(BASE, "utf8")) : null;
const worse = [];
const cell = (scene, k, v) => {
  const b = base?.[scene]?.[k]; if (b === undefined || typeof v !== "number") return String(v);
  const lowerIsBetter = k !== "fps" && k !== "frames" && k !== "creatures";
  const d = b ? (v - b) / b : 0, bad = lowerIsBetter ? (k === "over20" ? v > b + 6 : k === "over34" || k === "over50" ? v > b + 2 : k === "js" || k === "ms" ? d > .4 && v - b > 1 : d > .15 && v - b > 1) : (k === "fps" && d < -.1);
  if (bad) worse.push(`${scene}.${k}: ${b} -> ${v}`);
  return `${v}${bad ? " !" : ""} (${b})`;
};
console.log(`\nperf ${Q || "(default)"} in ${RUNTIME} on :${PORT}, ${(Date.now() - t0) / 1000 | 0}s${base ? "  [baseline in brackets]" : ""}`);
for (const [scene, r] of Object.entries(out)) {
  if (typeof r !== "object") { console.log(`  ${scene.padEnd(9)} ${cell(scene, "v", r)}`); continue; }
  console.log(`  ${scene.padEnd(9)} ` + Object.entries(r).map(([k, v]) => `${k} ${cell(scene, k, v)}`).join("   "));
}
if (SAVE) { writeFileSync(BASE, JSON.stringify(out, null, 1) + "\n"); console.log(`\nsaved as the baseline: ${BASE}`); }
else if (worse.length) { console.log("\nWORSE than the baseline:\n  " + worse.join("\n  ")); process.exitCode = 2; }
else if (base) console.log("\nno worse than the baseline");
ws.close(); done();
