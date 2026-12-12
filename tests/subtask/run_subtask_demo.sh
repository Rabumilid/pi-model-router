#!/bin/sh
# Live check of level-2 routing (the `delegate` tool) inside copperline-pi-sandbox, with the
# live policy (policy/routing-policy.yaml) and its real tiers: NVIDIA Nemotron 3 Ultra (cheap)
# and, from policy 2.4.0, Kimi K3.1 Pro on NVIDIA (strong; Gemini 4 Hydrogen before). The task asks the agent to hand the regression test to a
# sub-agent, then fix the bug itself.
#   CASE=plain|billing   ENGINE=rules|llm
# Keys arrive as environment variables (NVIDIA_API_KEY; GEMINI_API_KEY for a Gemini pool) and nothing else. PROVIDER=nvidia by default.
# Output: /out/<case>-<engine>/{trace/,pi-output.jsonl,pi-stderr.txt,final-tests.txt,final.diff}
set -eu
CASE="${CASE:-plain}"; ENGINE="${ENGINE:-rules}"
OUT="/out/${CASE}-${ENGINE}"; rm -rf "$OUT"; mkdir -p "$OUT"
W="$(mktemp -d)"; cd "$W"
if [ "$CASE" = billing ]; then
mkdir -p billing tests; : > billing/__init__.py; : > tests/__init__.py
cat > billing/invoice.py <<'PY'
def total(lines):
    """Invoice total in cents: sum of qty * unit_cents over all lines."""
    return sum(l["qty"] + l["unit_cents"] for l in lines)
PY
TASK="billing/invoice.py: total() is wrong. total([{\"qty\": 2, \"unit_cents\": 150}, {\"qty\": 1, \"unit_cents\": 99}]) must be 399 (cents), and total([]) must be 0. First, use the delegate tool to have a sub-agent write the regression test tests/test_invoice.py (unittest) for exactly these two cases; give it the file path, the function and the expected values. Then fix billing/invoice.py yourself so the test passes. Check with: python3 -m unittest -q"
else
mkdir -p textutil tests; : > textutil/__init__.py; : > tests/__init__.py
cat > textutil/words.py <<'PY'
def count_words(s):
    """Number of whitespace-separated words in s."""
    return len(s.split(" "))
PY
TASK="textutil/words.py: count_words() miscounts. count_words(\"  two   words \") must be 2 and count_words(\"\") must be 0. First, use the delegate tool to have a sub-agent write the regression test tests/test_words.py (unittest) for exactly these two cases; give it the file path, the function and the expected values. Then fix textutil/words.py yourself so the test passes. Check with: python3 -m unittest -q"
fi
git init -q && git add -A && git -c user.email=s@x -c user.name=demo commit -qm init
export COPPERLINE_TRACE_DIR="$OUT/trace" COPPERLINE_ENGINE="$ENGINE" COPPERLINE_ROUTER=on \
  COPPERLINE_CONFIG="subtask-demo-$ENGINE" COPPERLINE_TASK_ID="subtask-demo-$CASE"
echo "$TASK" > "$OUT/task.txt"
pi --print --mode json --no-session --provider "${PROVIDER:-nvidia}" --model copperline-router \
  -e /opt/copperline-router/plugin/src/index.ts "$TASK" > "$OUT/pi-output.jsonl" 2> "$OUT/pi-stderr.txt" || echo "pi exit $?"
python3 -m unittest -q > "$OUT/final-tests.txt" 2>&1 && echo "TESTS PASS" || echo "TESTS FAIL"
git add -A >/dev/null 2>&1; git diff --cached > "$OUT/final.diff"
cat "$OUT/trace/receipt.txt" 2>/dev/null || tail -5 "$OUT/pi-stderr.txt"
