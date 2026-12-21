// Build the desktop releases: Windows and macOS apps in game/dist/build/ (what game/steam/upload.sh sends to
// Steam), and a zip of each in game/dist/. Linux is built only when asked for: 1.0.0 ships without it (untested;
// Linux and the Steam Deck run the Windows app through Proton), see steam/README.md.
//
//   npm run dist                 Windows and macOS (needs a clean git tree: builds must match a commit)
//   npm run dist -- mac win      some of them
//   npm run dist -- linux        the Linux app (not uploaded)
//   npm run dist -- --dirty      allow uncommitted changes (for testing; don't upload those)
//   npm run dist -- --no-build   don't run scripts/build.sh first (the wasm on disk is used as it is)
//
// Each zip holds the app, licenses/ (the NGPL and every third-party notice) and source/ (the complete source
// of the build: this repository plus NetHack 5.0.0, which the patches apply to). The game is fully offline:
// three.js and the fonts come from web/vendor/ (scripts/vendor.mjs), never from a CDN.
//
// macOS: ad-hoc signed (no Apple account; Apple Silicon needs at least that) and not notarized. That's fine
// through Steam, which doesn't quarantine what it installs; a browser download would be blocked by Gatekeeper,
// so the desktop builds are distributed on Steam only. The Mac app's frameworks are flattened after signing
// (scripts/mac-frameworks.mjs), because SteamPipe drops symlinks.
//
// Trimmed and locked down for a game that is only in English and only runs its own files: Chromium's other
// languages are left out (about 9 MB on the Mac, more on Windows and Linux), and Electron's fuses switch off
// what the game never uses and others could misuse: running the app as plain Node (ELECTRON_RUN_AS_NODE),
// NODE_OPTIONS, the --inspect arguments, and file:// pages' extra rights (the game is served on app://).
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { packager } from "@electron/packager";
import { flipFuses, FuseVersion, FuseV1Options } from "@electron/fuses";
import { flattenFrameworks } from "./mac-frameworks.mjs";

const GAME = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = join(GAME, "..");
const DIST = join(GAME, "dist");
const STAGE = join(DIST, "stage");
const PKG = JSON.parse(readFileSync(join(GAME, "package.json"), "utf8"));
const VERSION = PKG.version;
const NAME = "Super-duper NetHack";
const SLUG = "super-duper-nethack";

const args = process.argv.slice(2);
const dirty = args.includes("--dirty");
const noBuild = args.includes("--no-build");
const wanted = args.filter((a) => !a.startsWith("--"));
const TARGETS = { win: ["win32", "x64"], mac: ["darwin", "universal"], linux: ["linux", "x64"] };
const SHIPPED = ["win", "mac"];
const targets = wanted.length ? wanted : SHIPPED;
for (const t of targets) if (!TARGETS[t]) throw new Error(`unknown target ${t} (win, mac, linux)`);

const sh = (cmd, a, o = {}) => execFileSync(cmd, a, { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", ...o });

// ---- checks ----------------------------------------------------------------------------------------------
const status = sh("git", ["status", "--porcelain"], { cwd: REPO }).trim();
if (status && !dirty) throw new Error("uncommitted changes; commit first, or pass --dirty for a test build\n" + status);
const commit = sh("git", ["rev-parse", "--short", "HEAD"], { cwd: REPO }).trim() + (status ? "-dirty" : "");

/* NetHack's licence, section 2(a): every file of NetHack's that we change must say that it was changed, and the
   date of any change. Patch 0030 added the notices and 0047 brought them up to date; this keeps them so. Each
   file a patch touches needs a notice added by some patch, and the latest notice's date must reach the month of
   the newest patch (when it was committed; its file date while it isn't). A new patch in a later month: add a
   patch moving the notices' dates on (as 0047 did). */
{
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const dir = join(GAME, "patches"), touched = new Set(), noticed = new Set();
  let latest = null, newest = 0;
  for (const p of readdirSync(dir).filter((f) => f.endsWith(".patch")).sort()) {
    let file = null;
    for (const line of readFileSync(join(dir, p), "utf8").split("\n")) {
      const m = /^\+\+\+ b\/(.+)$/.exec(line);
      if (m) { file = m[1]; touched.add(file); continue; }
      if (file && line.startsWith("+") && line.includes("Changed by Trailmarks HQ")) noticed.add(file);
      const d = line.startsWith("+") && new RegExp(`(?:${MONTHS.join("|")})(?:-(${MONTHS.join("|")}))? (\\d{4});`).exec(line);
      if (d && file) { const [all, to, y] = d; latest = +y * 12 + MONTHS.indexOf(to || all.split(" ")[0]); }
    }
    const f = join(dir, p);
    const changed = sh("git", ["status", "--porcelain", "--", f], { cwd: REPO }).trim();
    const when = changed ? statSync(f).mtime : new Date(sh("git", ["log", "-1", "--format=%cI", "--", f], { cwd: REPO }).trim());
    newest = Math.max(newest, when.getFullYear() * 12 + when.getMonth());
  }
  const missing = [...touched].filter((f) => !noticed.has(f));
  if (missing.length) throw new Error("NetHack files changed without a change notice (NGPL 2a; see patches 0030, 0047):\n" + missing.join("\n"));
  if (latest === null || latest < newest) throw new Error(`the change notices' date is older than the newest patch (${MONTHS[newest % 12]} ${Math.floor(newest / 12)}): add a patch moving it on (NGPL 2a; see patch 0047)`);
}

// the engine, built from NetHack 5.0.0 + patches/ as they are now (build.sh refuses a nethack/ that doesn't match)
if (!noBuild) execFileSync("sh", [join(GAME, "scripts/build.sh")], { stdio: "inherit" });
if (!existsSync(join(GAME, "web/nethack.wasm"))) throw new Error("web/nethack.wasm is missing: run scripts/build.sh first");
// the version players see (the title's line and the ? panel's credit) is written in index.html: it must be this one
{ const page = readFileSync(join(GAME, "web/index.html"), "utf8");
  for (const s of [`Super-duper version ${VERSION} by`, `Super-duper NetHack ${VERSION} by`]) if (!page.includes(s)) throw new Error(`web/index.html doesn't say "${s}": update the version there (package.json is ${VERSION})`); }

// ---- stage the app ---------------------------------------------------------------------------------------
sh("node", [join(GAME, "scripts/vendor.mjs")]);
rmSync(DIST, { recursive: true, force: true });
mkdirSync(join(STAGE, "web"), { recursive: true });

// the game's pages and scripts; the review pages (bestiary, wardrobe...) and local-only files stay out
const PAGES = new Set(["index.html", "text.html"]);
for (const f of readdirSync(join(GAME, "web"))) {
  if (PAGES.has(f) || /\.(js|wasm)$/.test(f)) cpSync(join(GAME, "web", f), join(STAGE, "web", f));
}
cpSync(join(GAME, "web/vendor"), join(STAGE, "web/vendor"), { recursive: true });
cpSync(join(GAME, "web/audio"), join(STAGE, "web/audio"), { recursive: true });   // the sounds (CC0; their credits inside)
cpSync(join(GAME, "electron/main.cjs"), join(STAGE, "main.cjs"));
cpSync(join(GAME, "electron/preload.cjs"), join(STAGE, "preload.cjs"));
cpSync(join(GAME, "electron/icon.png"), join(STAGE, "icon.png"));
writeFileSync(join(STAGE, "package.json"), JSON.stringify({
  name: SLUG, productName: NAME, version: VERSION, main: "main.cjs",
  description: "NetHack 5.0.0 in lamplit 3D", author: "Trailmarks HQ", license: "NGPL", build: commit,
}, null, 2));

// ---- licenses --------------------------------------------------------------------------------------------
const LIC = join(DIST, "licenses");
mkdirSync(LIC, { recursive: true });
cpSync(join(REPO, "LICENSE"), join(LIC, "LICENSE.txt"));
cpSync(join(GAME, "licenses/THIRD-PARTY-NOTICES.txt"), join(LIC, "THIRD-PARTY-NOTICES.txt"));
for (const f of readdirSync(join(GAME, "web/vendor"))) if (/^(LICENSE|OFL)/.test(f)) cpSync(join(GAME, "web/vendor", f), join(LIC, f));
cpSync(join(GAME, "licenses/LICENSE-Lua.txt"), join(LIC, "LICENSE-Lua.txt"));
cpSync(join(GAME, "licenses/LICENSE-Emscripten.txt"), join(LIC, "LICENSE-Emscripten.txt"));

// ---- source ----------------------------------------------------------------------------------------------
// every tracked file of this repository, plus NetHack 5.0.0 itself (the submodule) unpatched: build.sh
// applies game/patches/ to it
const SRC = join(DIST, "source");
const SRCDIR = join(SRC, `${SLUG}-${VERSION}-src`);
mkdirSync(SRCDIR, { recursive: true });
for (const f of sh("git", ["ls-files", "-z"], { cwd: REPO }).split("\0").filter(Boolean)) {
  if (f === "game/nethack") continue;
  mkdirSync(dirname(join(SRCDIR, f)), { recursive: true });
  cpSync(join(REPO, f), join(SRCDIR, f));
}
const nhTar = join(DIST, "nethack.tar");
sh("git", ["-C", join(GAME, "nethack"), "archive", "--format=tar", `--prefix=game/nethack/`, "-o", nhTar, "HEAD"]);
sh("tar", ["-xf", nhTar, "-C", SRCDIR]);
rmSync(nhTar);
sh("zip", ["-qry", join(SRC, `${SLUG}-${VERSION}-src.zip`), `${SLUG}-${VERSION}-src`], { cwd: SRC });
rmSync(SRCDIR, { recursive: true });

// ---- package ---------------------------------------------------------------------------------------------
for (const t of targets) {
  const [platform, arch] = TARGETS[t];
  const opts = {
    dir: STAGE, out: join(DIST, "build"), platform, arch, overwrite: true, asar: false, prune: false,
    name: NAME, executableName: SLUG, appVersion: VERSION, buildVersion: VERSION,
    appCopyright: "Super-duper changes © 2026 Trailmarks HQ. NetHack © 1985 Stichting Mathematisch Centrum, Amsterdam.",
    appBundleId: "com.trailmarkshq.superdupernethack", appCategoryType: "public.app-category.role-playing-games",
    extendInfo: { LSSupportsGameMode: true },   // macOS Game Mode in full screen (CPU and GPU first, lower input latency)
    win32metadata: { CompanyName: "Trailmarks HQ", FileDescription: NAME, ProductName: NAME, OriginalFilename: `${SLUG}.exe` },
  };
  const icon = join(GAME, "electron/icon");
  if (existsSync(icon + (platform === "darwin" ? ".icns" : ".ico"))) opts.icon = icon;
  console.log(`packaging ${t} (${platform}-${arch})...`);
  const [appDir] = await packager(opts);
  const app = platform === "darwin" ? join(appDir, `${NAME}.app`) : appDir;
  if (platform === "darwin" && process.platform !== "darwin") throw new Error("the Mac build is signed with codesign: build it on a Mac");

  // English only: Chromium's other languages go (it falls back to en-US whatever the system's language)
  if (platform === "darwin") {
    const res = join(app, "Contents/Frameworks/Electron Framework.framework/Resources");
    for (const f of readdirSync(res)) if (f.endsWith(".lproj") && f !== "en.lproj") rmSync(join(res, f), { recursive: true });
  } else {
    const loc = join(appDir, "locales");
    for (const f of readdirSync(loc)) if (f !== "en-US.pak") rmSync(join(loc, f));
  }

  // fuses (see the top); before signing, since they're bytes in the binary
  const exe = platform === "darwin" ? app : join(appDir, platform === "win32" ? `${SLUG}.exe` : SLUG);
  await flipFuses(exe, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
  });

  if (platform === "darwin") {
    sh("codesign", ["--force", "--deep", "--sign", "-", app]);
    sh("codesign", ["--verify", "--deep", "--strict", app]);
    console.log("  flattened for Steam: " + flattenFrameworks(app).join(", "));
    sh("codesign", ["--verify", join(app, "Contents/MacOS", SLUG)]);   // the binaries keep their own signatures
    sh("codesign", ["--verify", join(app, "Contents/Frameworks/Electron Framework.framework/Electron Framework")]);
  }
  cpSync(LIC, join(appDir, "licenses"), { recursive: true });
  cpSync(SRC, join(appDir, "source"), { recursive: true });
  // the licenses and source sit beside the .app, so the signature over the bundle stays intact
  const zip = join(DIST, `${SLUG}-${t}-${VERSION}.zip`);
  if (platform === "darwin") sh("ditto", ["-c", "-k", "--sequesterRsrc", appDir, zip]);
  else sh("zip", ["-qry", zip, "."], { cwd: appDir });
  console.log(`  -> ${zip}`);
}
console.log(`\ndone: version ${VERSION}, build ${commit}`);
console.log(`for Steam: game/steam/upload.sh sends the apps in ${join(DIST, "build")}`);
