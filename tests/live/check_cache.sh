#!/bin/sh
# One-off check that a provider serves a model to this account and that prompt caching
# works through Pi: a three-call Pi run with the plugin as observer, then the
# provider-reported token counts per call (a cache read on calls 2-3 = caching works).
# Runs inside copperline-pi-sandbox:1.8.0; the keys come from the git-ignored .env:
#   set -a; . ./.env; set +a
#   (for NVIDIA: PROVIDER=nvidia MODEL=nvidia/nemotron-3-ultra-550b-a55b)
#   MSYS_NO_PATHCONV=1 docker run --rm -e GEMINI_API_KEY -e NVIDIA_API_KEY -e PROVIDER -e MODEL \
#     -v "$PWD:/opt/copperline-router:ro" -v "$PWD/eval/out/cache-check:/out" \
#     --entrypoint sh copperline-pi-sandbox:1.8.0 /opt/copperline-router/tests/live/check_cache.sh
# Gemini's implicit cache does not cache prompts under 4,096 tokens and gives no guarantee
# (Gemini caching docs, read 2026-12-10): cacheRead 0 on a short prompt does not by itself mean
# caching is broken. Check the prompt size (input + cacheRead) in the output first.
set -eu
PROVIDER="${PROVIDER:-google}"
MODEL="${MODEL:-gemini-4-hydrogen}"
OUT="/out/$PROVIDER-$(echo "$MODEL" | tr / _)"; rm -rf "$OUT"; mkdir -p "$OUT"
W="$(mktemp -d)"; cd "$W"
export COPPERLINE_ROUTER=off COPPERLINE_TRACE_DIR="$OUT/trace" COPPERLINE_CONFIG=cache-check \
  COPPERLINE_TASK_ID=cache-check COPPERLINE_POLICY=/opt/copperline-router/policy/routing-policy.yaml
pi --print --mode json --no-session --provider "$PROVIDER" --model "$MODEL" \
  -e /opt/copperline-router/plugin/src/index.ts \
  "Run the shell command 'echo one' with your bash tool. Then run 'echo two'. Then reply with the single word DONE." \
  > "$OUT/pi-output.jsonl" 2> "$OUT/pi-stderr.txt" || echo "pi exit $?"
python3 - "$OUT/trace/decisions.jsonl" <<'PY'
import json, sys
try:
    lines = open(sys.argv[1]).read().splitlines()
except FileNotFoundError:
    sys.exit("no decision records (see pi-stderr.txt)")
for l in lines:
    r = json.loads(l); a = r.get("actual") or {}
    print(r["call_index"], a.get("model"), "input", a.get("input"), "cacheRead", a.get("cacheRead"),
          "cacheWrite", a.get("cacheWrite"), "output", a.get("output"), "usd %.5f" % (a.get("costUsd") or 0),
          a.get("stopReason"), (a.get("errorMessage") or "")[:300])
PY
