#!/bin/sh
# Compiles solver.c to WebAssembly and stores it in ../src/five-hundred/engine/solver-wasm.ts,
# so the page needs no other file.
#
#   solver/build.sh           rebuild it
#   solver/build.sh --check   rebuild it elsewhere, and fail unless it's identical
#
# It needs the compiler pinned in requirements.txt, and uses PYTHON if that's set.
set -eu
cd "$(dirname "$0")"
PYTHON=${PYTHON:-python3}
ZIG=0.17.1
OUT=../src/five-hundred/engine/solver-wasm.ts

found=$("$PYTHON" -m ziglang version 2>/dev/null || echo none)
if [ "$found" != "$ZIG" ]; then
  echo "This needs Zig $ZIG, and found: $found. Install it with:" >&2
  echo "  python3 -m pip install --require-hashes -r solver/requirements.txt" >&2
  exit 1
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# -s leaves out debug info, which names the folder it was built in and would
# make the result differ from one machine to the next.
"$PYTHON" -m ziglang cc -target wasm32-freestanding -O3 -s -nostdlib -Wno-everything \
  -Wl,--no-entry -Wl,--export=run -Wl,--export=input -Wl,--export=output -Wl,-z,stack-size=262144 \
  -o "$tmp/solver.wasm" solver.c

"$PYTHON" - "$tmp/solver.wasm" "$tmp/solver-wasm.ts" <<'PY'
import base64, hashlib, sys
wasm = open(sys.argv[1], 'rb').read()
with open(sys.argv[2], 'w', newline='\n') as f:
    f.write('// Made by solver/build.sh from solver/solver.c. Do not edit.\n')
    f.write("export const SOLVER_WASM =\n  '" + base64.b64encode(wasm).decode() + "'\n")
print(f'solver.wasm: {len(wasm)} bytes, sha256 {hashlib.sha256(wasm).hexdigest()}')
PY

if [ "${1:-}" = --check ]; then
  if cmp -s "$tmp/solver-wasm.ts" "$OUT"; then
    echo "The committed solver-wasm.ts matches."
  else
    echo "The committed solver-wasm.ts does NOT match what solver.c builds." >&2
    exit 1
  fi
else
  cp "$tmp/solver-wasm.ts" "$OUT"
fi
