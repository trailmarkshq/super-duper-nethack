#!/bin/sh
# Build NetHack 5.0.0 to WebAssembly and copy the result into game/web/.
#
#   game/scripts/build.sh          incremental build
#   game/scripts/build.sh clean    wipe the WASM objects first
#
# Needs the emscripten SDK (default ~/emsdk, override with EMSDK_DIR).
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
NH="$ROOT/nethack"
EMSDK_DIR=${EMSDK_DIR:-"$HOME/emsdk"}

# use emcc from PATH if it's there (CI sources emsdk_env.sh itself: Ubuntu's sh can't)
# shellcheck disable=SC1091
command -v emcc >/dev/null || . "$EMSDK_DIR/emsdk_env.sh" >/dev/null 2>&1
command -v emcc >/dev/null || { echo "emcc not found (EMSDK_DIR=$EMSDK_DIR)"; exit 1; }

# Bring the pinned NetHack checkout to "5.0.0 + patches/*.patch".
# The series is applied in a scratch index to get the expected tree, which is
# compared with the working tree; nothing in nethack/ is ever discarded.
tree_of() {  # $1 = scratch index file; prints a tree hash
    GIT_INDEX_FILE="$1" git -C "$NH" write-tree
}
TMPIDX=$(mktemp -d)
trap 'rm -rf "$TMPIDX"' EXIT
GIT_INDEX_FILE="$TMPIDX/want" git -C "$NH" read-tree HEAD
for p in "$ROOT"/patches/*.patch; do
    [ -e "$p" ] && GIT_INDEX_FILE="$TMPIDX/want" git -C "$NH" apply --cached "$p"
done
GIT_INDEX_FILE="$TMPIDX/have" git -C "$NH" read-tree HEAD
GIT_INDEX_FILE="$TMPIDX/have" git -C "$NH" add -u
WANT=$(tree_of "$TMPIDX/want"); HAVE=$(tree_of "$TMPIDX/have")
if [ "$WANT" = "$HAVE" ]; then
    echo "nethack/: 5.0.0 + patches, up to date"
elif git -C "$NH" diff --quiet; then
    for p in "$ROOT"/patches/*.patch; do
        [ -e "$p" ] || continue
        echo "applying patch: $(basename "$p")"
        git -C "$NH" apply "$p"
    done
else
    echo "nethack/ has changes that don't match game/patches/." >&2
    echo "Save them as a patch (git -C game/nethack diff) or revert them." >&2
    exit 1
fi

# the host's hints file (the WASM target is the same either way): macOS here, Linux on GitHub Actions
case "$(uname -s)" in Darwin) HINTS=macOS.500 ;; *) HINTS=linux.500 ;; esac
(cd "$NH/sys/unix" && sh setup.sh "hints/$HINTS" >/dev/null)
cd "$NH"
ls -d lib/lua-*/src >/dev/null 2>&1 || make fetch-lua

if [ "${1:-}" = clean ]; then
    rm -rf targets/wasm
fi

# Overrides, all on the make command line so NetHack's hints stay untouched:
#   NO_NHUUID=1   macuuid.m is Objective-C for the host Mac; not for WASM.
#   HACKDIR=/     data is embedded at / in the emscripten filesystem (and the
#                 default would bake the builder's home path into the binary).
#   EMCC_CFLAGS   the hints' list minus -Werror: emscripten 7 flags warnings
#                 that 5.0.0 doesn't expect (e.g. -Wunused-but-set-global).
#                 SND_LIB_WEBPORT: the web port's sound library (patch 0043),
#                 so NetHack's sound calls are compiled in and reach the page.
make CROSS_TO_WASM=1 NO_NHUUID=1 HACKDIR=/ \
    EMCC_CFLAGS="-Wall -DNO_SIGNAL -DSND_LIB_WEBPORT -O3"

cp targets/wasm/nethack.js targets/wasm/nethack.wasm "$ROOT/web/"
echo "built: $(ls -la "$ROOT/web/nethack.wasm" | awk '{print $5}') bytes -> game/web/"
