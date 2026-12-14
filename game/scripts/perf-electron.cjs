// perf.mjs's runtime for PERF_RUNTIME=electron: the desktop build's Electron, in a plain visible window that perf.mjs
// drives over the DevTools port (it loads the page from the local server, so wizard mode works there)
const { app, BrowserWindow } = require("electron");
app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1440, height: 900, show: true, backgroundColor: "#000000", webPreferences: { backgroundThrottling: false, contextIsolation: true, sandbox: true } });
  // on top and focused: a window covered by others is throttled by macOS and Chromium, which reads as stutter
  win.setAlwaysOnTop(true, "screen-saver"); win.focus();
  win.loadURL("about:blank");
});
app.on("window-all-closed", () => app.quit());
