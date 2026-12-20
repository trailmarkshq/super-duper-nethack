// The Mac app's frameworks without symlinks, for Steam.
//
// A macOS framework is a versioned bundle: Electron Framework.framework/Electron Framework is a symlink to
// Versions/Current/Electron Framework, and Versions/Current a symlink to A. SteamPipe doesn't carry those
// symlinks across (Trailmarks crashed on launch with "Library missing: Electron Framework"), so they have to
// become real files before the upload.
//
// Trailmarks replaced each symlink with hardlinks or copies, which keeps up to three copies of every framework
// on the player's disk (the universal Electron Framework is about 200 MB). Here each framework is flattened
// instead: Versions/A's contents move up to the framework's root, where the symlinks pointed, and Versions/
// goes. Every binary in the app loads its frameworks by that root path (@rpath/X.framework/X; checked with
// otool -L), so nothing looked for under Versions/ is missing, and there is only one copy.
//
// codesign won't seal a flattened framework (it wants the versioned layout), so sign first and flatten after:
// each binary keeps its own signature, which is what Apple Silicon checks when it runs the code. The bundle's
// seal over the whole app no longer verifies, which only matters to Gatekeeper on a quarantined download, and
// Steam doesn't quarantine what it installs.
import { existsSync, lstatSync, readdirSync, readlinkSync, renameSync, rmSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export function flattenFrameworks(app) {
  const dir = join(app, "Contents", "Frameworks");
  const done = [];
  for (const fw of readdirSync(dir).filter((f) => f.endsWith(".framework"))) {
    const root = join(dir, fw), versions = join(root, "Versions");
    if (!existsSync(versions)) continue;
    // the real version: Versions/Current's target (A)
    const cur = join(versions, "Current");
    const real = lstatSync(cur).isSymbolicLink() ? join(versions, readlinkSync(cur)) : cur;
    // the root's symlinks all point into Versions/Current; drop them, then move the real things up
    for (const f of readdirSync(root)) if (lstatSync(join(root, f)).isSymbolicLink()) unlinkSync(join(root, f));
    for (const f of readdirSync(real)) {
      if (existsSync(join(root, f))) throw new Error(`${fw}: ${f} is at the root already`);
      renameSync(join(real, f), join(root, f));
    }
    rmSync(versions, { recursive: true });
    done.push(fw);
  }
  // nothing left that SteamPipe would drop
  const links = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f), s = lstatSync(p); if (s.isSymbolicLink()) links.push(p); else if (s.isDirectory()) walk(p); } };
  walk(app);
  if (links.length) throw new Error("symlinks left in the app:\n" + links.join("\n"));
  return done;
}

// node scripts/mac-frameworks.mjs <path/to/App.app>
if (import.meta.url === `file://${process.argv[1]}`) console.log("flattened:", flattenFrameworks(process.argv[2]).join(", "));
