# Super-duper NetHack

NetHack 5.0.0 in lamplit 3D. It runs the real NetHack engine (the DevTeam's own code, compiled to WebAssembly)
under a new window port that draws the dungeon as pixel-rendered, low-poly 3D: what you see is lit, what you
remember is ASCII on the floor. Same rules and same game, nothing added that NetHack wouldn't tell you.

By Trailmarks HQ, on NetHack 5.0.0 by the NetHack DevTeam.

## Play

- **In the browser, free:** the GitHub Pages version (link once public).
- **Desktop (Windows, macOS):** on Steam (link once the store page is up); Linux and the Steam Deck run the
  Windows version through Proton. To make a desktop build yourself, see below.
- A plain text mode is included (`text.html`), for browsers without WebGL.

## Build from source

Needs Node 24, git, make, python3 and the [emscripten SDK](https://emscripten.org) 7.0.0 in `~/emsdk`
(or set `EMSDK_DIR`).

```sh
git clone --recurse-submodules https://github.com/trailmarkshq/super-duper-nethack.git
cd super-duper-nethack/game
npm install           # three.js and the fonts, pinned, copied into web/vendor/
npm run build         # NetHack 5.0.0 + game/patches/ -> web/nethack.wasm
npm run serve         # http://localhost:8080/
npm run desktop       # the same game in the desktop shell
npm run dist          # Windows and macOS apps in game/dist/ (on a Mac); add -- linux for Linux
```

Sending a build to Steam: `game/steam/README.md`.

`game/nethack` is NetHack's own repository at the tag `NetHack-5.0.0_Released`; every change to it is a patch
in `game/patches/`, applied by the build. `game/README.md` describes the window port and the renderer.

## License

Super-duper NetHack is distributed under the [NetHack General Public License](LICENSE), like NetHack itself.
NetHack: Copyright (c) Stichting Mathematisch Centrum, Amsterdam, 1985. NetHack may be freely redistributed.
See license for details.

Third-party parts (Lua, three.js, IBM Plex Mono, IM Fell English, Emscripten, Electron) and their licenses are
listed in [game/licenses/THIRD-PARTY-NOTICES.txt](game/licenses/THIRD-PARTY-NOTICES.txt); every build ships
them in its `licenses/` folder.

This is not an official NetHack release and isn't endorsed by the NetHack DevTeam.
