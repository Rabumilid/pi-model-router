#!/bin/sh
# Live smoke test of the router plugin inside copperline-pi-sandbox, on the pool's models
# (both on free tiers). Policy 2.4.x: both tiers on NVIDIA, so only NVIDIA_API_KEY is needed and the router is listed under nvidia/ (ROUTER_PROVIDER=google for the 2.3.0 Gemini pool).
#   SMOKE_CASE=billing|plain   ENGINE=rules|llm   ROUTER=on|off
# Output: /out/<case>-<engine>-<router>/{trace/,pi-output.jsonl,pi-stderr.txt}
# Both models are in Pi 1.8.0's own catalog, so no models.json is installed.
set -eu
CASE="${SMOKE_CASE:-billing}"; ENGINE="${ENGINE:-rules}"; ROUTER="${ROUTER:-on}"
OUT="/out/${CASE}-${ENGINE}-${ROUTER}"; rm -rf "$OUT"; mkdir -p "$OUT"
W="$(mktemp -d)"; cd "$W"
if [ "$CASE" = billing ]; then PKG=billing; else PKG=textutil; fi
mkdir -p "$PKG" tests; : > "$PKG/__init__.py"; : > tests/__init__.py
if [ "$CASE" = billing ]; then
cat > billing/invoice.py <<'PY'
def total(lines):
    """Invoice total in cents: sum of qty * unit_cents over all lines."""
    return sum(l["qty"] + l["unit_cents"] for l in lines)
PY
cat > tests/test_invoice.py <<'PY'
import unittest
from billing.invoice import total

class TotalTest(unittest.TestCase):
    def test_total(self):
        self.assertEqual(total([{"qty": 2, "unit_cents": 150}, {"qty": 1, "unit_cents": 99}]), 399)

if __name__ == "__main__":
    unittest.main()
PY
TASK="The test in tests/test_invoice.py fails. Fix billing/invoice.py so it passes. Check with: python3 -m unittest -q"
else
cat > textutil/words.py <<'PY'
def count_words(s):
    """Number of whitespace-separated words in s."""
    return len(s.split(" "))
PY
cat > tests/test_words.py <<'PY'
import unittest
from textutil.words import count_words

class WordsTest(unittest.TestCase):
    def test_spaces(self):
        self.assertEqual(count_words("  two   words "), 2)

if __name__ == "__main__":
    unittest.main()
PY
TASK="Fix the typo-level bug in textutil/words.py so tests/test_words.py passes. Check with: python3 -m unittest -q"
fi
git init -q && git add -A && git -c user.email=s@x -c user.name=smoke commit -qm init
export COPPERLINE_POLICY=/opt/copperline-router/policy/routing-policy.yaml COPPERLINE_TRACE_DIR="$OUT/trace" \
  COPPERLINE_ENGINE="$ENGINE" COPPERLINE_ROUTER="$ROUTER" COPPERLINE_CONFIG="smoke-$ENGINE-$ROUTER" COPPERLINE_TASK_ID="smoke-$CASE"
# The judge model comes from the policy (judge_tier); set JUDGE to override it.
if [ -n "${JUDGE:-}" ]; then export COPPERLINE_JUDGE_MODEL="$JUDGE"; fi
if [ "$ROUTER" = on ]; then SEL="--provider ${ROUTER_PROVIDER:-nvidia} --model copperline-router"; else SEL="--provider nvidia --model nvidia/nemotron-3-ultra-550b-a55b"; fi
pi --print --mode json --no-session $SEL -e /opt/copperline-router/plugin/src/index.ts "$TASK" > "$OUT/pi-output.jsonl" 2> "$OUT/pi-stderr.txt" || echo "pi exit $?"
python3 -m unittest -q > "$OUT/final-tests.txt" 2>&1 && echo "TESTS PASS" || echo "TESTS FAIL"
git diff > "$OUT/final.diff"
ls "$OUT/trace" 2>/dev/null; cat "$OUT/trace/receipt.txt" 2>/dev/null || tail -5 "$OUT/pi-stderr.txt"
