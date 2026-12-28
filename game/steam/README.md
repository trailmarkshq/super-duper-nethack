# Steam

[Super-duper NetHack on Steam](https://store.steampowered.com/app/5716070/) is app 5716070, developed and published by
[Trailmarks HQ](https://trailmarkshq.com). The desktop builds go out on Steam only (see the root README).
No Steamworks SDK is linked: its licence doesn't sit with NetHack's copyleft. Steam Cloud works without it
(Auto-Cloud).

## Making a build and sending it

```sh
cd game
npm run dist                                  # Windows and macOS apps in dist/build/ (+ a zip of each)
STEAM_USER=<login> sh steam/upload.sh         # both, one depot each; not set live
```

`npm run dist` needs a committed tree and a Mac (the Mac app is signed with `codesign`; its icon needs Xcode 26+).
It rebuilds the engine first, checks NetHack's change notices (licence section 2a), trims the apps, flips
Electron's fuses, and flattens the Mac app's frameworks: SteamPipe drops symlinks, and Electron's frameworks are
made of them (Trailmarks crashed on launch with "Library missing: Electron Framework" until it fixed that).
See `scripts/dist.mjs` and `scripts/mac-frameworks.mjs`.

`upload.sh` refuses builds from uncommitted changes (`--dirty` sends one anyway, for testing on a closed branch),
apps from different builds, and a Mac app with symlinks. Then set the build live for a branch in Steamworks:
App Admin > SteamPipe > Builds. Try a new build on a private branch first.

## Steamworks settings (App Admin)

**Depots** (SteamPipe > Depots): one per system, ids as in `upload.sh`:

| Depot   | Operating system | Holds                                  |
| ------- | ---------------- | -------------------------------------- |
| 5716071 | Windows, 64-bit  | `Super-duper NetHack-win32-x64/`       |
| 5716072 | macOS            | `Super-duper NetHack-darwin-universal/`|
| 5716073 | Linux + SteamOS  | `Super-duper NetHack-linux-x64/` (not shipped in 1.0.0) |

Windows and macOS must be in the packages (Packages & DLC).

**Linux is left out of 1.0.0.** Its app was never tried on a Linux machine with Steam, so the Linux depot is out of
the packages, Linux/SteamOS is unticked in the supported systems, and there is no Linux launch option. Linux
players and the Steam Deck run the Windows app through Proton (the Deck does it by itself). To ship Linux later:
test it (a Linux PC with Steam, e.g. Bazzite from a USB stick, on a private branch), `npm run dist -- win mac linux`,
put the Linux depot back in `upload.sh` and the packages, tick Linux + SteamOS, and add the launch option below.

**Launch options** (Installation > General):

| OS      | Executable                  | Arguments      |
| ------- | --------------------------- | -------------- |
| Windows | `super-duper-nethack.exe`   |                |
| macOS   | `Super-duper NetHack.app`   |                |
| Linux   | `super-duper-nethack`       | `--no-sandbox` (when Linux ships) |

Linux needs `--no-sandbox`: a Steam depot can't carry Chromium's setuid sandbox helper, and Steam's container
(and Ubuntu 24.04 and later, outside it) blocks the user namespaces Chromium would use instead, so Electron
won't start. It has to be on the command line (Chromium sets up its sandbox before the app's own code runs). The
app is only ever its own files with the network shut, so the sandbox has little to keep out there.
On Linux, pick Steam Linux Runtime 3.0 (sniper) for the app: it has the libraries Electron needs.

**Steam Cloud** (Auto-Cloud): `save/` and `keep/` in the app's data folder: Windows
`%AppData%/Super-duper NetHack`, macOS `~/Library/Application Support/Super-duper NetHack`, Linux
`~/.config/Super-duper NetHack`.

## What the apps do (electron/main.cjs)

- The game is served from its own files on `app://game/`; every http/ws request is refused, so nothing is ever
  fetched from the network. Links open in the player's browser.
- Saves, bones and scores are real files in the data folder (Steam Cloud syncs them); closing the window, Steam's
  Stop button, logging out or shutting down saves the game in progress first.
- Only one copy runs at a time (two would write over each other's saves).
- The page gets clipboard writes (photo mode's copy), full screen and storage; every other permission is refused.
- Windows under Steam: the GPU runs in the app's own process, so Steam's overlay finds the frames.
- macOS: Game Mode in full screen (`LSSupportsGameMode`).
- Full screen or a window: the ? panel's button, F11 or Alt+Enter (and macOS's own menu and green button). Which one, and a window's size and place (maximised or not), are kept in `window.json` in the data folder; a place no longer on any screen opens centred instead. (Never `fullscreen: false` in the window's options: on macOS that disables full screen for the window.)
- `startup-log.txt` in the data folder, written afresh at each start: the main events, the GPU, the page's warm-up and engine timings and its long frames, and when the window stopped answering. Ask a player with a slow start for it.
- Fuses off: running as plain Node, `NODE_OPTIONS`, `--inspect`, file:// pages' extra rights.
- Not packed into an asar archive: the game's files stay readable beside the app, as its source is open anyway.
