// Gives the page (web/main.js) its saves as files on disk, and a last chance to write them on close.
const { contextBridge, ipcRenderer } = require("electron");

let flush = null;
ipcRenderer.on("flush", async () => {
  try { if (flush) await flush(); } catch (e) { console.warn("saving on close failed", e); }
  ipcRenderer.send("flushed");
});

contextBridge.exposeInMainWorld("sdnethackDisk", {
  load: (dir) => ipcRenderer.sendSync("disk-load", dir),
  store: (dir, files) => ipcRenderer.invoke("disk-store", dir, files),
  storeSync: (dir, files) => ipcRenderer.sendSync("disk-store-sync", dir, files),
  onFlush: (fn) => { flush = fn; },
  quit: () => ipcRenderer.send("quit"),   // Look's Exit: closes the window (which saves first, as its close button does)
});
