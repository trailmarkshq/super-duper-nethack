#!/bin/sh
# Upload the desktop builds (game/dist/build/, made by `npm run dist`) to Steam: one depot per system.
#
#   STEAM_USER=<steamworks login> sh game/steam/upload.sh            all three
#   STEAM_USER=... sh game/steam/upload.sh --dirty                   allow a build from uncommitted changes
#
# The build is uploaded but not set live: pick it for a branch in Steamworks (App Admin > SteamPipe > Builds).
# Depot ids below: check them against App Admin > SteamPipe > Depots (see README.md here).
set -eu

APP=5716070
DEPOT_WIN=5716071
DEPOT_MAC=5716072
DEPOT_LINUX=5716073

HERE=$(cd "$(dirname "$0")" && pwd)
BUILD="$HERE/../dist/build"
OUT="$HERE/../dist/steam"
WIN="Super-duper NetHack-win32-x64"
MAC="Super-duper NetHack-darwin-universal"
LINUX="Super-duper NetHack-linux-x64"

[ -n "${STEAM_USER:-}" ] || { echo "set STEAM_USER to your Steamworks login" >&2; exit 1; }
command -v steamcmd >/dev/null || { echo "steamcmd not found (brew install steamcmd)" >&2; exit 1; }
for d in "$WIN" "$MAC" "$LINUX"; do
  [ -d "$BUILD/$d" ] || { echo "missing $BUILD/$d: run npm run dist first" >&2; exit 1; }
done

# the build each app was made from (dist.mjs writes it into the app's package.json)
build_of() { sed -n 's/.*"build": "\(.*\)".*/\1/p' "$1"; }
B_WIN=$(build_of "$BUILD/$WIN/resources/app/package.json")
B_MAC=$(build_of "$BUILD/$MAC/Super-duper NetHack.app/Contents/Resources/app/package.json")
B_LINUX=$(build_of "$BUILD/$LINUX/resources/app/package.json")
[ "$B_WIN" = "$B_MAC" ] && [ "$B_MAC" = "$B_LINUX" ] || { echo "the three apps come from different builds: $B_WIN / $B_MAC / $B_LINUX" >&2; exit 1; }
case "$B_MAC" in *-dirty) [ "${1:-}" = --dirty ] || { echo "build $B_MAC has uncommitted changes; pass --dirty to upload it anyway (for testing)" >&2; exit 1; } ;; esac
# SteamPipe drops symlinks; dist.mjs flattens the Mac app so it has none
if [ -n "$(find "$BUILD/$MAC" -type l | head -1)" ]; then echo "symlinks in the Mac app: build it with npm run dist" >&2; exit 1; fi
VERSION=$(sed -n 's/.*"version": "\(.*\)".*/\1/p' "$BUILD/$MAC/Super-duper NetHack.app/Contents/Resources/app/package.json")

mkdir -p "$OUT"
cat > "$OUT/app_build.vdf" <<VDF
"AppBuild"
{
	"AppID" "$APP"
	"Desc" "$VERSION ($B_MAC)"
	"BuildOutput" "$OUT/output/"
	"ContentRoot" "$BUILD/"
	"SetLive" ""
	"Depots"
	{
		"$DEPOT_WIN"
		{
			"FileMapping" { "LocalPath" "$WIN/*" "DepotPath" "." "Recursive" "1" }
		}
		"$DEPOT_MAC"
		{
			"FileMapping" { "LocalPath" "$MAC/*" "DepotPath" "." "Recursive" "1" }
		}
		"$DEPOT_LINUX"
		{
			"FileMapping" { "LocalPath" "$LINUX/*" "DepotPath" "." "Recursive" "1" }
		}
	}
}
VDF

echo "uploading $VERSION ($B_MAC) to app $APP..."
steamcmd +login "$STEAM_USER" +run_app_build "$OUT/app_build.vdf" +quit
echo "done: set the build live for a branch in Steamworks (App Admin > SteamPipe > Builds)"
