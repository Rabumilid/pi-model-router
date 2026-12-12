#!/bin/sh
# Run inside copperline-pi-sandbox: sh /opt/copperline-router/tests/midrun/run_probe.sh
# PROBE_FROM / PROBE_TO = provider/model. Output goes to /out.
set -eu
# Defaults: the 2.3.0 pool (Hydrogen to Nemotron; needs GEMINI_API_KEY and NVIDIA_API_KEY). Set PROBE_FROM/PROBE_TO for the 2.4.x pool (see docs/evidence/kimi-probe-2026-12-12).
cd "$(mktemp -d)"
FROM="${PROBE_FROM:-google/gemini-4-hydrogen}"
export PROBE_LOG=/out/midrun-probe.jsonl PROBE_TO="${PROBE_TO:-nvidia/nvidia/nemotron-3-ultra-550b-a55b}"
rm -f "$PROBE_LOG"
pi --print --mode json --no-session --provider "${FROM%%/*}" --model "${FROM#*/}" \
  -e /opt/copperline-router/tests/midrun/midrun-probe.ts \
  "Use the bash tool to run: echo one. After it finishes, use the bash tool again to run: echo two. Then reply with the single word DONE." > /out/midrun-pi-output.jsonl 2>/out/midrun-pi-stderr.txt || true
cat "$PROBE_LOG"
