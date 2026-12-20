#!/bin/sh
exec "$(dirname "$0")/../node_modules/.bin/tsx" "$(dirname "$0")/mock-engine.ts"
