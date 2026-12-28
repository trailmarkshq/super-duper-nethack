# Super-duper NetHack

NetHack 5.0.0 in lamplit 3D. It runs the real NetHack engine (the DevTeam's own code, compiled to WebAssembly)
under a new window port that draws the dungeon as pixel-rendered, low-poly 3D: what you see is lit, what you
remember is ASCII on the floor. Same rules and same game, nothing added that NetHack wouldn't tell you.

Developed and published by [Trailmarks HQ](https://trailmarkshq.com), on NetHack 5.0.0 by the NetHack DevTeam.

**[Get it on Steam](https://store.steampowered.com/app/5716070/)** · **[Play in the browser](https://trailmarkshq.github.io/super-duper-nethack/)** · **[Trailmarks HQ](https://trailmarkshq.com)**

## Play

- **Desktop (Windows, macOS):** [Super-duper NetHack on Steam](https://store.steampowered.com/app/5716070/), the home of the
  desktop game. The ready-made desktop builds and their updates come out there only, with Steam Cloud saves. Linux
  and the Steam Deck run the Windows version through Proton. To make a desktop build yourself, see below.
- **In the browser, free:** [trailmarkshq.github.io/super-duper-nethack](https://trailmarkshq.github.io/super-duper-nethack/),
  built from this repository by GitHub Actions. Saves stay in your browser.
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

The browser version is built and published by `.github/workflows/pages.yml`, on a version tag (`v1.0.0`, ...) or by
hand from the Actions tab.

`game/nethack` is NetHack's own repository at the tag `NetHack-5.0.0_Released`; every change to it is a patch
in `game/patches/`, applied by the build. `game/README.md` describes the window port and the renderer.

## Who makes it

[Trailmarks HQ](https://trailmarkshq.com) is the developer and publisher of Super-duper NetHack: the window port, the 3D
renderer and the changes to the engine in `game/patches/`. NetHack itself is the work of the
[NetHack DevTeam](https://www.nethack.org).

- **The game:** [its Steam page](https://store.steampowered.com/app/5716070/)
- **The studio:** [trailmarkshq.com](https://trailmarkshq.com), also the makers of
  [Trailmarks](https://store.steampowered.com/app/4015290/Trailmarks/)
- **Help:** support@trailmarkshq.com
- **Source and bug reports:** [this repository](https://github.com/trailmarkshq/super-duper-nethack) and its [issues](https://github.com/trailmarkshq/super-duper-nethack/issues)

## License

Super-duper NetHack is distributed under the [NetHack General Public License](LICENSE), like NetHack itself.
NetHack: Copyright (c) Stichting Mathematisch Centrum, Amsterdam, 1985. NetHack may be freely redistributed.
See license for details.

Third-party parts (Lua, three.js, IBM Plex Mono, IM Fell English, Emscripten, Electron) and their licenses are
listed in [game/licenses/THIRD-PARTY-NOTICES.txt](game/licenses/THIRD-PARTY-NOTICES.txt); every build ships
them in its `licenses/` folder.

This is not an official NetHack release and isn't endorsed by the NetHack DevTeam.
