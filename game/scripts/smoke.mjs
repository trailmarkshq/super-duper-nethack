// Headless test of the real window port: boots the WASM engine in Node with
// winport.js and a stub view, feeds a key script, and prints what the player
// would see each time the engine waits for a key.
//
//   node game/scripts/smoke.mjs ["keys"]      (\n = Enter, \e = Esc, \t = Tab)
import factory from "../web/nethack.js";
import fs from "node:fs";
import path from "node:path";
import { WinPort, ROWNO } from "../web/winport.js";

const raw = process.argv[2] ?? "Spike\\nn";
const script = [...raw.replace(/\\n/g, "\n").replace(/\\e/g, "\x1b").replace(/\\t/g, "\t")];
let overlay = null, permInv = null;

const view = {
  schedule() {}, markMapDirty() {}, markStatusDirty() {},
  showMenu(s) {
    overlay = [s.menu.prompt && `== ${s.menu.prompt}`, ...s.items.map((i) =>
      i.selectable && s.how ? `  ${i.acc} ${i.selected ? "+" : "-"} ${i.text}` : `  ${i.text}`)].filter(Boolean);
  },
  showText(lines, title) { overlay = [title && `== ${title}`, ...lines.map((l) => "  " + l.text)].filter(Boolean); },
  closeOverlay() { overlay = null; },
  showPermInvent(items) { permInv = items.filter((i) => i.selectable).length; },
  pageMenu() { return false; }, bell() {}, error(m) { console.log("VIEW ERROR:", m); },
};
const port = new WinPort(view);
port.onEnded = () => setTimeout(() => {
  console.log(snapshot("end"));
  const saves = port.M.FS.readdir("/save").filter((f) => f[0] !== ".");
  console.log("/save contains:", saves);
  // SAVE_DIR=dir: carry saves between runs (written here, preloaded below)
  if (process.env.SAVE_DIR) for (const f of saves) fs.writeFileSync(path.join(process.env.SAVE_DIR, f), port.M.FS.readFile("/save/" + f));
  process.exit(0);
}, 0);
const TRACE = !!process.env.TRACE;
globalThis.sdnethackShim = (name, ...args) => {
  if (TRACE && name !== "shim_print_glyph" && name !== "shim_status_update") console.log("  call", name, JSON.stringify(args));
  return port.call(name, args);
};

function snapshot(step) {
  const out = [`----- wait #${step}`];
  if (port.messages.length) out.push("msg: " + port.messages.map((m) => m.text).join("  "));
  if (port.prompt) out.push(`prompt: ${port.prompt.text}${port.prompt.input !== undefined ? " " + port.prompt.input + "_" : ""}${port.prompt.hint ? "   [" + port.prompt.hint + "]" : ""}`);
  if (permInv !== null) out.push(`inv panel: ${permInv} items`);
  if (overlay) out.push(...overlay.slice(0, 30), overlay.length > 30 ? `  … ${overlay.length - 30} more` : "");
  else {
    const rows = port.map.map((r) => r.map((c) => c?.ch ?? " ").join("").trimEnd());
    const used = rows.map((r, i) => [r, i]).filter(([r]) => r);
    if (used.length) out.push(...used.map(([r, i]) => `${String(i).padStart(2)}|${r}`));
    out.push(...port.statusLines().map((p) => "st: " + p.map((x) => x.text).join("")));
  }
  return out.join("\n");
}

// feed one scripted key each time the engine blocks on input
let step = 0;
const origNext = port.nextKey.bind(port);
port.nextKey = () => {
  const p = origNext();
  setTimeout(() => {
    if (!port.keyWaiter) return;
    console.log(snapshot(++step));
    const k = script.shift();
    if (k === undefined) { console.log("----- script done"); process.exit(0); }
    console.log(`>>> key ${JSON.stringify(k)}`);
    port.pushKey(k.charCodeAt(0));
  }, 0);
  return p;
};

await factory({
  arguments: [],
  preRun: [(M) => { M.FS.mkdir("/save");
    if (process.env.SAVE_DIR) for (const f of fs.readdirSync(process.env.SAVE_DIR)) M.FS.writeFile("/save/" + f, fs.readFileSync(path.join(process.env.SAVE_DIR, f)));
    M.ENV.NETHACKOPTIONS = "time,showexp,hilite_pet,color"; M.ENV.USER = undefined; M.ENV.LOGNAME = undefined; }],
  onRuntimeInitialized() { port.attach(this); this.ccall("shim_graphics_set_callback", null, ["string"], ["sdnethackShim"]); },
  print: (s) => console.log("[stdout]", s),
  printErr: (s) => console.log("[stderr]", s),
  onExit: (c) => { console.log("engine exited", c); console.log(snapshot("exit")); process.exit(0); },
});
setTimeout(() => { console.log("timeout"); process.exit(1); }, 60000);
