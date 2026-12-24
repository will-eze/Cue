#!/bin/sh
# Builds the app and refreshes the check copy in $CUE_BENCH. Stops if the build failed, so an old app is never tested.
cd "$(dirname "$0")/../.." || exit 1
# A dropped connection can leave the packager waiting for ever: give each of three tries 3 minutes.
once() { npm run package > "$CUE_BENCH/build.log" 2>&1 & p=$!; ( sleep 180; pkill -P $p; kill $p ) 2>/dev/null & w=$!; wait $p; r=$?; kill $w 2>/dev/null; return $r; }
once || once || once || { tail -20 "$CUE_BENCH/build.log"; exit 1; }
rm -rf "$CUE_BENCH/Cue Bench.app"
cd benchmarks/memory && CUE_APP=../../out/Cue-darwin-arm64/Cue.app node --no-warnings run.mjs setup > /dev/null && echo "built and set up"
