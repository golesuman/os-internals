#!/usr/bin/env bash
# Serve OS Internals locally on http://127.0.0.1:8080 (or $PORT).
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PORT:-8080}"
exec python3 -m http.server "$PORT" --bind 127.0.0.1
