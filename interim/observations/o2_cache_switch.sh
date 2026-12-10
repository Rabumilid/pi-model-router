#!/bin/sh
# O2: the same ~33K-token prefix sent twice to Gemini 4 Hydrogen, then to model B (Nemotron);
# then one session that starts on Hydrogen and switches to B mid-run. Every call's reported usage
# (cached tokens included) is logged by the probe and by the plugin as observer.
# Run inside copperline-pi-sandbox:1.8.0 with GEMINI_API_KEY and NVIDIA_API_KEY. Output: /out/o2/
# SLEEP_BETWEEN (seconds, default 0) waits between runs a, b and c.
set -eu
A="gemini-4-hydrogen"; B="nvidia/nemotron-3-ultra-550b-a55b"
PLUGIN=/opt/copperline-router/plugin/src/index.ts
PROBE=/opt/copperline-router/interim/observations/obs-probe.ts
HERE=/opt/copperline-router/interim/observations
mkdir -p /out/o2
python3 "$HERE/make_prefix.py" /out/o2/prefix.txt > /out/o2/prefix-info.txt
export OBS_PREFIX_FILE=/out/o2/prefix.txt COPPERLINE_ROUTER=off COPPERLINE_CONFIG=O2

run() { # name provider model prompt
	OUT="/out/o2/$1"; rm -rf "$OUT"; mkdir -p "$OUT"; cd "$(mktemp -d)"
	OBS_LOG="$OUT/probe.jsonl" COPPERLINE_TRACE_DIR="$OUT/trace" COPPERLINE_TASK_ID="o2-$1" \
	  pi --print --mode json --no-session --provider "$2" --model "$3" -e "$PLUGIN" -e "$PROBE" "$4" \
	  > "$OUT/pi-output.jsonl" 2> "$OUT/pi-stderr.txt" || echo "pi exit $?" > "$OUT/exit.txt"
}
ASK="Reply with the single word OK."
run a-hydrogen-1 google "$A" "$ASK"
sleep "${SLEEP_BETWEEN:-0}"
run b-hydrogen-2 google "$A" "$ASK"
sleep "${SLEEP_BETWEEN:-0}"
run c-nemotron nvidia "$B" "$ASK"

# d) One session: Hydrogen for two tool calls, then pi.setModel(B), same growing prefix.
export OBS_SWITCH_TO="nvidia/$B" OBS_SWITCH_AFTER_TOOLS=2
run d-in-session-switch google "$A" "Use the bash tool to run: echo one. Then run: echo two. Then run: echo three. Then reply with the single word DONE."
unset OBS_SWITCH_TO OBS_SWITCH_AFTER_TOOLS

echo "O2 done. Raw logs in /out/o2/."
