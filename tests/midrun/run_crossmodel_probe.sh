#!/bin/sh
# Run inside copperline-pi-sandbox (see tests/midrun/README in run_probe.sh). Starts on Nemotron,
# switches to Hydrogen after the first tool call, twice: without the plugin (Pi as shipped) and with
# copperline-router loaded in observer mode (its before_provider_request signature patch is always on).
# Output: /out/crossmodel-{bare,plugin}-*.{jsonl,txt}
set -u
cd "$(mktemp -d)"
export PROBE_TO=google/gemini-4-hydrogen COPPERLINE_ROUTER=off COPPERLINE_TRACE_DIR=/out/crossmodel-trace
PROMPT="Use the bash tool to run: echo one. After it finishes, use the bash tool again to run: echo two. Then reply with the single word DONE."
for variant in bare plugin; do
  export PROBE_LOG=/out/crossmodel-$variant-probe.jsonl; rm -f "$PROBE_LOG"
  ext=""; [ "$variant" = plugin ] && ext="-e /opt/copperline-router/plugin/src/index.ts"
  pi --print --mode json --no-session --provider nvidia --model nvidia/nemotron-3-ultra-550b-a55b \
    -e /opt/copperline-router/tests/midrun/midrun-probe.ts $ext "$PROMPT" \
    > /out/crossmodel-$variant-output.jsonl 2>/out/crossmodel-$variant-stderr.txt
  echo "== $variant exit=$?"; cat "$PROBE_LOG"
done
