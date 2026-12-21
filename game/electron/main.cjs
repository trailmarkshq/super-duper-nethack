// Super-duper NetHack, desktop build: the web game in an Electron window.
// The page is served from the app's own files under app://game/ (nothing is fetched from the network), and
// saves, bones and scores are real files in the app's data folder, where Steam Cloud can sync them.
const { app, BrowserWindow, Menu, ipcMain, protocol, net, screen, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

// packaged, web/ sits beside this file; run from the repo (npm run desktop), it is game/web/
const WEB = fs.existsSync(path.join(__dirname, "web")) ? path.join(__dirname, "web") : path.join(__dirname, "..", "web");
const DATA = () => app.getPath("userData");
const SAVE_DIRS = new Set(["save", "keep", "keep-wiz"]);

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) app.quit();   // two copies would write over each other's saves

// Started by Steam on Windows: Steam's overlay (Shift+Tab, F12 screenshots) hooks the process that draws, and
// Chromium draws in a separate GPU process through DirectComposition; draw in this process, without it, so the
// overlay finds the frames. No Steamworks SDK involved. (macOS: Steam's overlay doesn't reach Electron apps.)
if (process.platform === "win32" && (process.env.SteamGameId || process.env.SteamAppId)) {
  app.commandLine.appendSwitch("in-process-gpu");
  app.commandLine.appendSwitch("disable-direct-composition");
}

// a 3D game: on a laptop with two GPUs, draw on the fast one
app.commandLine.appendSwitch("force_high_performance_gpu");

app.setAboutPanelOptions({
  applicationName: "Super-duper NetHack",
  applicationVersion: app.getVersion(),
  credits: "by Trailmarks HQ, on NetHack 5.0.0 by the NetHack DevTeam.\nNetHack General Public License; see the licenses folder.",
  copyright: "Super-duper changes © 2026 Trailmarks HQ. NetHack: Copyright (c) Stichting Mathematisch Centrum, Amsterdam, 1985. NetHack may be freely redistributed. See license for details.",
});

// ---- saves on disk ---------------------------------------------------------------------------------------
const dirOf = (name) => {
  if (!SAVE_DIRS.has(name)) throw new Error("not a save folder: " + name);
  const dir = path.join(DATA(), name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
const safeName = (f) => /^[\w.+-]+$/.test(f) && f !== "." && f !== "..";

ipcMain.on("disk-load", (ev, name) => {
  try {
    const dir = dirOf(name), out = {};
    for (const f of fs.readdirSync(dir)) {
      if (!safeName(f) || f.endsWith(".tmp")) continue;
      const p = path.join(dir, f), st = fs.statSync(p);
      if (st.isFile()) out[f] = { data: new Uint8Array(fs.readFileSync(p)), mtime: st.mtimeMs };   // (the saved-games list shows when)
    }
    ev.returnValue = out;
  } catch (e) {
    console.error("disk-load", e);
    ev.returnValue = {};
  }
});

function store(name, files) {
  const dir = dirOf(name);
  for (const [f, bytes] of Object.entries(files)) {
    if (!safeName(f)) continue;
    const p = path.join(dir, f), data = Buffer.from(bytes);
    try { if (fs.readFileSync(p).equals(data)) continue; } catch { /* new file */ }
    fs.writeFileSync(p + ".tmp", data);
    fs.renameSync(p + ".tmp", p);   // a crash mid-write leaves the old file, never half of one
  }
  for (const f of fs.readdirSync(dir)) if (safeName(f) && !f.endsWith(".tmp") && !(f in files)) fs.rmSync(path.join(dir, f), { force: true });
}
ipcMain.handle("disk-store", (ev, name, files) => store(name, files));
// the same, answered before the page goes on: for the save the game writes while the page is closing
ipcMain.on("disk-store-sync", (ev, name, files) => {
  try { store(name, files); ev.returnValue = true; } catch (e) { console.error("disk-store-sync", e); ev.returnValue = false; }
});

// the ? panel's Full screen / Window button, and what it says
ipcMain.on("fullscreen-toggle", (ev) => { const w = BrowserWindow.fromWebContents(ev.sender); if (w) w.setFullScreen(!w.isFullScreen()); });
ipcMain.on("fullscreen-state", (ev) => { ev.returnValue = !!BrowserWindow.fromWebContents(ev.sender)?.isFullScreen(); });
// Look's Exit: the window closes the usual way (the page saves first), and with the last window the app goes
ipcMain.on("quit", (ev) => BrowserWindow.fromWebContents(ev.sender)?.close());

// ---- start-up log ----------------------------------------------------------------------------------------
/* startup-log.txt in the data folder, written afresh at each start: when the app's main events came, when the
   window stopped and started answering, the GPU, and the page's own timings (main.js: the warm-up, the engine,
   "Who are you?", every frame that took long). For a slow start on someone's PC (2026-12-21: 10-15 s of nothing
   between the gears and "Who are you?" on the user's Windows PC, not on a Mac): they send this file. */
const T0 = Date.now(), mainLog = [];
let pageLog = "";
const writeStartLog = () => {
  if (!app.isReady()) return;
  const head = `Super-duper NetHack ${app.getVersion()}, ${process.platform} ${process.arch}, Electron ${process.versions.electron}, started ${new Date(T0).toISOString()}`
    + `\nswitches: ${["in-process-gpu", "disable-direct-composition", "force_high_performance_gpu"].filter((s) => app.commandLine.hasSwitch(s)).join(", ") || "none"}`;
  try { fs.writeFileSync(path.join(DATA(), "startup-log.txt"), `${head}\n\n${mainLog.join("\n")}\n\n${pageLog}\n`); } catch { /* not important */ }
};
const slog = (s) => { mainLog.push(`${((Date.now() - T0) / 1000).toFixed(2)} s  ${s}`); writeStartLog(); };
ipcMain.on("startup-log", (ev, text) => { pageLog = String(text).slice(0, 30000); writeStartLog(); });
app.on("child-process-gone", (e, d) => slog(`child process gone: ${d.type} ${d.reason} ${d.exitCode}`));
app.whenReady().then(() => {
  slog("app ready");
  try { const f = app.getGPUFeatureStatus(); slog(`gpu features: webgl2 ${f.webgl2}, compositing ${f.gpu_compositing}, rasterization ${f.rasterization}`); } catch { /* */ }
  app.getGPUInfo("basic").then((i) => slog(`gpu: ${JSON.stringify((i.gpuDevice || []).map((d) => ({ active: d.active, vendor: d.vendorId, device: d.deviceId, driver: d.driverVersion })))}`)).catch(() => {});
});

// ---- window ----------------------------------------------------------------------------------------------
const PREFS = () => path.join(DATA(), "window.json");
const readPrefs = () => { try { return JSON.parse(fs.readFileSync(PREFS(), "utf8")); } catch { return { fullscreen: true }; } };
const writePrefs = (p) => { try { fs.writeFileSync(PREFS(), JSON.stringify(p)); } catch { /* not important */ } };

function createWindow() {
  const prefs = readPrefs();
  /* the window as it was left (its size and place, maximised or not), when that place is still on a screen (a
     monitor may have gone); else 1600x900 in the middle */
  const b = prefs.bounds, onScreen = b && screen.getAllDisplays().some((d) => { const a = d.workArea;
    return b.x < a.x + a.width - 100 && b.x + b.width > a.x + 100 && b.y >= a.y - 10 && b.y < a.y + a.height - 100; });
  const win = new BrowserWindow({
    ...(onScreen ? { x: b.x, y: b.y, width: Math.max(960, b.width), height: Math.max(540, b.height) } : { width: 1600, height: 900 }),
    minWidth: 960, minHeight: 540,
    /* (only when it's to start full screen: on macOS an explicit fullscreen: false disables full screen for the
       window, its green button and setFullScreen too, so a player who once chose a window could never go back) */
    ...(prefs.fullscreen ? { fullscreen: true } : {}),
    fullscreenable: true,
    backgroundColor: "#000000",
    title: "Super-duper NetHack",
    // Windows and macOS take the icon from the executable; Linux needs it on the window
    ...(process.platform === "linux" ? { icon: path.join(__dirname, "icon.png") } : {}),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  win.once("ready-to-show", () => { slog("ready to show"); if (prefs.maximized && !prefs.fullscreen) win.maximize(); win.show(); });
  slog("window made");
  win.webContents.once("did-finish-load", () => slog("page loaded"));
  win.on("unresponsive", () => slog("window NOT ANSWERING"));
  win.on("responsive", () => slog("window answering again"));

  // F11 and Alt+Enter toggle full screen; nothing else is taken from the game (NetHack uses the Ctrl keys)
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11" || (input.key === "Enter" && input.alt)) {
      e.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });
  const remember = () => { writePrefs({ ...readPrefs(), fullscreen: win.isFullScreen() }); win.webContents.send("fullscreen", win.isFullScreen()); };
  win.on("enter-full-screen", remember);
  win.on("leave-full-screen", remember);
  // a window's size and place, kept as it's left (not while full screen or maximised: those come back by themselves)
  let boundsTO = null;
  const keepBounds = () => { clearTimeout(boundsTO); boundsTO = setTimeout(() => {
    if (win.isDestroyed() || win.isFullScreen() || win.isMinimized()) return;
    const p = { ...readPrefs(), maximized: win.isMaximized() }; if (!win.isMaximized()) p.bounds = win.getBounds(); writePrefs(p);
  }, 400); };
  for (const ev of ["resize", "move", "maximize", "unmaximize"]) win.on(ev, keepBounds);

  // the game never navigates away; outside links open in the player's browser
  const outside = (url) => { if (/^https?:/.test(url)) shell.openExternal(url); };
  win.webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: "deny" }; });
  // (a reload comes this way too. Not by .origin: Node's URL doesn't know the app: scheme and makes it "null")
  win.webContents.on("will-navigate", (e, url) => {
    const u = new URL(url);
    if (u.protocol === "app:" && u.host === "game") return;
    e.preventDefault();
    outside(url);
  });

  // give the page a moment to write its saves before the window goes
  let flushed = false;
  win.on("close", (e) => {
    if (flushed) return;
    e.preventDefault();
    const go = () => { if (flushed) return; flushed = true; win.close(); };
    ipcMain.once("flushed", go);
    win.webContents.send("flush");
    setTimeout(go, 2000);
  });

  win.loadURL("app://game/index.html");
}

app.on("second-instance", () => {
  const w = BrowserWindow.getAllWindows()[0];
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
});

app.whenReady().then(() => {
  const ses = session.defaultSession;
  // Nothing from the network, ever: the game is its own files on app://, and any web request is refused before it
  // leaves. (Links the player follows open in their own browser: see the window's handlers above.)
  ses.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*", "ftp://*/*"] }, (d, cb) => {
    console.warn("blocked a network request:", d.url);
    cb({ cancel: true });
  });
  // only what the game uses: copying a photo (photo mode), full screen, keeping its storage; no camera, microphone,
  // location, notifications or the like
  const ALLOWED = new Set(["clipboard-sanitized-write", "fullscreen", "persistent-storage"]);
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(ALLOWED.has(permission)));
  ses.setPermissionCheckHandler((wc, permission) => ALLOWED.has(permission));
  // photo mode's "save": the save dialog opens in the player's Pictures folder
  ses.on("will-download", (e, item) => {
    try { item.setSaveDialogOptions({ defaultPath: path.join(app.getPath("pictures"), item.getFilename()) }); } catch { /* the default folder then */ }
  });

  protocol.handle("app", (req) => {
    const { host, pathname } = new URL(req.url);
    const file = path.normalize(path.join(WEB, decodeURIComponent(pathname)));
    if (host !== "game" || !file.startsWith(WEB + path.sep)) return new Response("not found", { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // macOS keeps a small app menu (About, full screen, Quit); elsewhere there is none, so Ctrl keys reach the game
  Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate([
    { role: "appMenu", submenu: [{ role: "about" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }] },
    { label: "Edit", submenu: [{ role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { role: "windowMenu", submenu: [{ role: "togglefullscreen" }, { role: "minimize" }] },
  ]) : null);

  createWindow();
});

app.on("window-all-closed", () => app.quit());

// Asked to stop from outside (Steam's Stop button, the OS logging out or shutting down, a terminal's ^C):
// close the window the usual way, so the game in progress is saved before the app goes.
let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  const w = BrowserWindow.getAllWindows()[0];
  if (w) { w.once("closed", () => app.quit()); w.close(); } else app.quit();
  setTimeout(() => app.exit(0), 4000);   // never hang on the way out
};
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(sig, stop);
app.on("session-end", stop);   // Windows: logging off or shutting down
