#!/bin/sh
# Written for the policy 2.3.0 pool (strong = Gemini 4 Hydrogen); kept as the F-02 evidence script. On 2.4.x there is no daily quota to spend.
# Run inside copperline-pi-sandbox while Hydrogen's daily free quota is spent (or with a key that
# has none). The router (engine rules) sends this concurrency task to strong; Google refuses with a
# per-day quota error, which Pi does not retry. Policy 2.3.0 / plugin 2.2.0 should mark strong
# unavailable, ask Pi to continue (agent_before_settle), and finish on Nemotron. Output: /out/failover-*.
set -u
cd "$(mktemp -d)"
export COPPERLINE_TRACE_DIR=/out/failover-trace COPPERLINE_ENGINE=rules
pi --print --mode json --no-session --provider google --model copperline-router \
  -e /opt/copperline-router/plugin/src/index.ts \
  "There is a race condition in our threading code and a deadlock under concurrency. First, use the bash tool to run: echo one. Then reply with the single word DONE." \
  > /out/failover-output.jsonl 2>/out/failover-stderr.txt
echo "exit=$?"
