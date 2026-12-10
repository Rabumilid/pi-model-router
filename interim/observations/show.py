"""Print the raw probe logs of O1-O3 as a per-call table. Reads only; writes nothing.

    python -I interim/observations/show.py interim/observations/raw/o2
"""

import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
for probe in sorted(root.rglob("probe.jsonl")):
    print(f"\n== {probe.parent.relative_to(root.parent)}")
    for line in probe.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        r = json.loads(line)
        ev = r.get("ev")
        if ev == "assistant":
            u = r.get("usage") or {}
            print(f"  assistant  {r['answered_by']:<45} thinking={r.get('thinking')} stop={r.get('stop')} "
                  f"input={u.get('input')} cacheRead={u.get('cacheRead')} cacheWrite={u.get('cacheWrite')} output={u.get('output')}"
                  + (f"  error={r['error']}" if r.get("error") else ""))
        elif ev in ("request", "response", "tool_end"):
            continue
        else:
            rest = {k: v for k, v in r.items() if k not in ("ts", "ev")}
            print(f"  {ev:<10} {json.dumps(rest)}")
    statuses = [json.loads(l).get("status") for l in probe.read_text(encoding="utf-8").splitlines() if '"ev": "response"' in l or '"ev":"response"' in l]
    print(f"  HTTP responses: {statuses}")
