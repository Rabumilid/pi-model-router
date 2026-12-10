#!/bin/sh
# O3: trigger a compaction mid-session (ctx.compact(), the documented equivalent of /compact) on
# Gemini 4 Hydrogen with a ~33K-token prefix, and log reported cached tokens before and after it,
# plus the plugin's estimate (cacheWarm, coldReason) for the call after the compaction.
# Run inside copperline-pi-sandbox:1.8.0 with GEMINI_API_KEY. Output: /out/o3/
set -eu
PLUGIN=/opt/copperline-router/plugin/src/index.ts
PROBE=/opt/copperline-router/interim/observations/obs-probe.ts
HERE=/opt/copperline-router/interim/observations
OUT=/out/o3; rm -rf "$OUT"; mkdir -p "$OUT"
python3 "$HERE/make_prefix.py" "$OUT/prefix.txt" > "$OUT/prefix-info.txt"
cd "$(mktemp -d)"
OBS_LOG="$OUT/probe.jsonl" OBS_PREFIX_FILE="$OUT/prefix.txt" OBS_COMPACT_AFTER_TOOLS=2 \
  COPPERLINE_ROUTER=off COPPERLINE_TRACE_DIR="$OUT/trace" COPPERLINE_CONFIG=O3 COPPERLINE_TASK_ID=o3-compact \
  pi --print --mode json --no-session --provider google --model gemini-4-hydrogen -e "$PLUGIN" -e "$PROBE" \
  "Use the bash tool to run: echo one. Then run: echo two. Then run: echo three. Then run: echo four. Then reply with the single word DONE." \
  > "$OUT/pi-output.jsonl" 2> "$OUT/pi-stderr.txt" || echo "pi exit $?" > "$OUT/exit.txt"
echo "O3 done. Raw logs in /out/o3/. If probe.jsonl has no session_compact line, see README.md (O3 fallback)."
