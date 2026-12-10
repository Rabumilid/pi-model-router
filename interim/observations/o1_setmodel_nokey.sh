#!/bin/sh
# O1: pi.setModel() for model B (Nemotron) when NVIDIA_API_KEY is NOT set.
# Does it return false, what does Pi do next, and what do the plugin's records and route.txt say?
# Run inside copperline-pi-sandbox:1.8.0 with ONLY GEMINI_API_KEY (see README.md). Output: /out/o1/
set -eu
if [ -n "${NVIDIA_API_KEY:-}" ]; then echo "O1 needs NVIDIA_API_KEY unset; do not pass -e NVIDIA_API_KEY"; exit 2; fi
B="nvidia/nvidia/nemotron-3-ultra-550b-a55b"
PLUGIN=/opt/copperline-router/plugin/src/index.ts
PROBE=/opt/copperline-router/interim/observations/obs-probe.ts
TASK="Use the bash tool to run: echo one. After it finishes, use the bash tool again to run: echo two. Then reply with the single word DONE."

# a) Probe only: Hydrogen, then pi.setModel(B) after the first tool call, then ask for high effort.
OUT=/out/o1/a; rm -rf "$OUT"; mkdir -p "$OUT"; cd "$(mktemp -d)"
OBS_LOG="$OUT/probe.jsonl" OBS_SWITCH_TO="$B" OBS_SWITCH_AFTER_TOOLS=1 OBS_EFFORT_AFTER_SWITCH=high \
  pi --print --mode json --no-session --provider google --model gemini-4-hydrogen -e "$PROBE" "$TASK" \
  > "$OUT/pi-output.jsonl" 2> "$OUT/pi-stderr.txt" || echo "pi exit $?" > "$OUT/exit.txt"

# b) Router on, rules engine, a task the rules engine scores as small (advice: cheap tier = B).
OUT=/out/o1/b; rm -rf "$OUT"; mkdir -p "$OUT"; cd "$(mktemp -d)"
OBS_LOG="$OUT/probe.jsonl" COPPERLINE_ROUTER=on COPPERLINE_ENGINE=rules COPPERLINE_TRACE_DIR="$OUT/trace" \
  COPPERLINE_CONFIG=O1 COPPERLINE_TASK_ID=o1-router-no-nvidia-key \
  pi --print --mode json --no-session --provider google --model copperline-router -e "$PLUGIN" -e "$PROBE" \
  "Fix a typo in a comment: run 'echo fixed' with the bash tool, then reply with the single word DONE." \
  > "$OUT/pi-output.jsonl" 2> "$OUT/pi-stderr.txt" || echo "pi exit $?" > "$OUT/exit.txt"

echo "O1 done. Raw logs in /out/o1/{a,b}. Part c (/route off) is manual: README.md."
