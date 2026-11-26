// Build the desktop releases: Windows, macOS and Linux zips in game/dist/, ready to upload to Steam.
//
//   npm run dist                 all three (needs a clean git tree: builds must match a commit)
//   npm run dist -- mac win      some of them
//   npm run dist -- --dirty      allow uncommitted changes (for testing; don't upload those)
//
// Each zip holds the app, licenses/ (the NGPL and every third-party notice) and source/ (the complete source
// of the build: this repository plus NetHack 5.0.0, which the patches apply to). The game is fully offline:
// three.js and the fonts come from web/vendor/ (scripts/vendor.mjs), never from a CDN.
//
// macOS: signed with a "Developer ID Application" certificate from the keychain and notarized with the
// notarytool profile NOTARY_PROFILE (default "sdnethack-notary"; create it once with
// `xcrun notarytool store-credentials sdnethack-notary --apple-id ... --team-id ...`).
// Without the certificate the Mac build is left unsigned, with a warning.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { packager } from "@electron/packager";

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
const wanted = args.filter((a) => !a.startsWith("--"));
const TARGETS = { win: ["win32", "x64"], mac: ["darwin", "universal"], linux: ["linux", "x64"] };
const targets = wanted.length ? wanted : Object.keys(TARGETS);
for (const t of targets) if (!TARGETS[t]) throw new Error(`unknown target ${t} (win, mac, linux)`);

const sh = (cmd, a, o = {}) => execFileSync(cmd, a, { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", ...o });

// ---- checks ----------------------------------------------------------------------------------------------
if (!existsSync(join(GAME, "web/nethack.wasm"))) throw new Error("web/nethack.wasm is missing: run scripts/build.sh first");
const status = sh("git", ["status", "--porcelain"], { cwd: REPO }).trim();
if (status && !dirty) throw new Error("uncommitted changes; commit first, or pass --dirty for a test build\n" + status);
const commit = sh("git", ["rev-parse", "--short", "HEAD"], { cwd: REPO }).trim() + (status ? "-dirty" : "");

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
cpSync(join(GAME, "electron/main.cjs"), join(STAGE, "main.cjs"));
cpSync(join(GAME, "electron/preload.cjs"), join(STAGE, "preload.cjs"));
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
const devId = (() => {
  if (process.platform !== "darwin") return null;
  const ids = sh("security", ["find-identity", "-v", "-p", "codesigning"]);
  return /"(Developer ID Application: [^"]+)"/.exec(ids)?.[1] || null;
})();

for (const t of targets) {
  const [platform, arch] = TARGETS[t];
  const opts = {
    dir: STAGE, out: join(DIST, "build"), platform, arch, overwrite: true, asar: false, prune: false,
    name: NAME, executableName: SLUG, appVersion: VERSION, buildVersion: VERSION,
    appCopyright: "Super-duper changes © 2026 Trailmarks HQ. NetHack © 1985 Stichting Mathematisch Centrum, Amsterdam.",
    appBundleId: "com.trailmarkshq.superdupernethack", appCategoryType: "public.app-category.role-playing-games",
    win32metadata: { CompanyName: "Trailmarks HQ", FileDescription: NAME, ProductName: NAME, OriginalFilename: `${SLUG}.exe` },
  };
  const icon = join(GAME, "electron/icon");
  if (existsSync(icon + (platform === "darwin" ? ".icns" : ".ico"))) opts.icon = icon;
  if (platform === "darwin") {
    if (devId) {
      opts.osxSign = { identity: devId };
      opts.osxNotarize = { keychainProfile: process.env.NOTARY_PROFILE || "sdnethack-notary" };
    } else console.warn("\n!! no Developer ID Application certificate in the keychain: the Mac build is NOT signed or notarized\n");
  }
  console.log(`packaging ${t} (${platform}-${arch})...`);
  const [appDir] = await packager(opts);
  cpSync(LIC, join(appDir, "licenses"), { recursive: true });
  cpSync(SRC, join(appDir, "source"), { recursive: true });
  // the licenses and source sit beside the .app, so the signature over the bundle stays intact
  const zip = join(DIST, `${SLUG}-${t}-${VERSION}.zip`);
  if (platform === "darwin") sh("ditto", ["-c", "-k", "--sequesterRsrc", appDir, zip]);
  else sh("zip", ["-qry", zip, "."], { cwd: appDir });
  console.log(`  -> ${zip}`);
}
console.log(`\ndone: version ${VERSION}, build ${commit}`);
