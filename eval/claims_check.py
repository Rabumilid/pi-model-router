"""Recount three figures from the recorded decision records, for claims in CLAIMS.md.

    python -I eval/claims_check.py [--split tuning] [--configs D,E] [--verbose]

No keys, no model calls. Reads runs/<split>-<config>-<task>*/<trial>/agent/copperline/decisions.jsonl
for the counted trials of the routed configurations: the agent ran and Pi's session did not end on a
provider error (the rule in eval/summarize_runs.py, which this script reuses).

  chosen   Successful routed calls answered by the model the router chose: `chosen.model` against
           `actual.provider/actual.model`. A call is successful when it has no error message and did
           not stop on "error" or "aborted".
  effort   Effort-only changes, any provider (same model, different effort, previous call successful
           on that model): the share of the previous call's prompt read from cache. Google's Gemini
           caching page says a thinking_level change invalidates the whole cache, so on Gemini 4 this
           share is expected to be 0; the script reports what the records show.
  latency  Latency per successful routed call (`actual.durationMs`), and how often the latency target
           (policy section 2) fired.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import summarize_runs  # noqa: E402  (same folder; -I leaves it off sys.path)


def ok(a: dict | None) -> bool:
    return bool(a) and not a.get("errorMessage") and a.get("stopReason") not in ("error", "aborted")


def pct(xs: list[float], q: float) -> float:
    xs = sorted(xs)
    k = (len(xs) - 1) * q
    lo, hi = int(k), min(int(k) + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="tuning")
    ap.add_argument("--configs", default="D,E")
    ap.add_argument("--verbose", action="store_true")
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    cfgs = a.configs.split(",")
    pat = re.compile(rf"^{re.escape(a.split)}-({'|'.join(map(re.escape, cfgs))})-")

    trials = 0
    calls = 0
    answered_by_chosen = 0
    mismatches: list[str] = []
    durations: list[float] = []
    latency_rule = 0
    effort_only: list[tuple[str, int, float, int, float]] = []

    for jdir in sorted((ROOT / "runs").iterdir()):
        m = pat.match(jdir.name)
        if not m or not jdir.is_dir():
            continue
        for tdir in sorted(p for p in jdir.iterdir() if p.is_dir()):
            dec = tdir / "agent" / "copperline" / "decisions.jsonl"
            if not dec.exists():
                continue
            row = summarize_runs.trial_row(jdir.name, m.group(1), tdir)
            if not row["agent_ran"] or row["ended_on_error"]:
                continue
            trials += 1
            recs = [json.loads(l) for l in dec.read_text(encoding="utf-8").splitlines() if l.strip()]
            recs = [r for r in recs if r.get("mode") == "routed" and r.get("level") == "session"]
            prev = None
            for r in recs:
                act = r.get("actual")
                if "latency" in str((r.get("policy") or {}).get("rule", "")):
                    latency_rule += 1
                if not ok(act):
                    prev = None
                    continue
                calls += 1
                served = f"{act['provider']}/{act['model']}"
                if served == r["chosen"]["model"]:
                    answered_by_chosen += 1
                else:
                    mismatches.append(f"{tdir.name} call {r['call_index']}: chose {r['chosen']['model']}, served {served}")
                if act.get("durationMs") is not None:
                    durations.append(act["durationMs"] / 1000)
                if (prev is not None and r.get("changed_effort")
                        and not r.get("switched_model") and prev["chosen"]["model"] == r["chosen"]["model"]):
                        pa = prev["actual"]
                        prompt = (pa.get("input") or 0) + (pa.get("cacheRead") or 0) + (pa.get("cacheWrite") or 0)
                        share = (act.get("cacheRead") or 0) / prompt if prompt else 0.0
                        gap = (r.get("engine", {}).get("inputs", {}) or {}).get("secondsSinceLastCall")
                        effort_only.append((f"{tdir.name} [{act['provider']}/{act['model']}]", r["call_index"],
                                            share, prompt, gap if gap is not None else float("nan")))
                prev = r

    print(f"Counted {a.split} trials of {', '.join(cfgs)}: {trials}. Successful routed calls: {calls}.\n")
    print(f"chosen   answered by the chosen model: {answered_by_chosen} of {calls}")
    for x in mismatches:
        print(f"         mismatch: {x}")
    warm = sum(1 for e in effort_only if e[2] >= 0.9)
    print(f"effort   effort-only changes: {len(effort_only)}; read at least 90% of the previous prompt from cache: {warm}")
    for name, call, share, prompt, gap in effort_only:
        if share >= 0.9 or a.verbose:
            print(f"         {name} call {call}: {share:.0%} of {prompt:,} tokens, {gap:.0f} s after the previous call")
    if durations:
        print(f"latency  per successful routed call: median {pct(durations, 0.5):.1f} s, "
              f"90th percentile {pct(durations, 0.9):.1f} s, slowest {max(durations):.1f} s ({len(durations)} calls)")
    print(f"         decisions made by the latency target: {latency_rule}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
