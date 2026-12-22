#!/bin/sh
# Compiles the solver to WebAssembly and stores it in src/engine/solver-wasm.ts,
# so the page needs no other file. Needs Zig: pip install ziglang
set -e
cd "$(dirname "$0")"
python3 -m ziglang cc -target wasm32-freestanding -O3 -nostdlib -Wno-everything \
  -Wl,--no-entry -Wl,--export=run -Wl,--export=input -Wl,--export=output -Wl,-z,stack-size=262144 \
  -o /tmp/solver500.wasm solver.c
{
  echo '// Made by solver/build.sh from solver/solver.c. Do not edit.'
  printf "export const SOLVER_WASM =\n  '"
  base64 -w0 /tmp/solver500.wasm
  echo "'"
} > ../src/engine/solver-wasm.ts
ls -l /tmp/solver500.wasm | awk '{print "solver:", $5, "bytes"}'
