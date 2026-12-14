"""How far the switch-cost estimate's input side was from the provider's reported usage, priced
at the reference prices in plugin/src/prices.ts (both sides are ESTIMATES; actual spend on the free
tiers is $0).

    python -I eval/estimate_error.py [--provider google] [--split shared]

Reads every decision record in runs/tuning-*/, runs/heldout-*/ and runs/shared-*/ (or one split). For calls that stayed on a
warm model, it reports the absolute error of `estimate_check.input_side_error_usd`, in dollars
and relative to the billed input side. For first or cold calls, it reports the median error.
Model switches and failed calls are left out.
"""

from __future__ import annotations

import argparse
import json
import statistics as st
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent


def q(xs: list[float], p: float) -> float:
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(p * len(xs)))]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--provider", default="google")
    ap.add_argument("--split", choices=["tuning", "heldout", "shared"], default=None,
                    help="only this split's runs (default: all)")
    a = ap.parse_args()
    prefixes = (f"{a.split}-",) if a.split else ("tuning-", "heldout-", "shared-")
    absd: list[float] = []
    rel: list[float] = []
    cold: list[float] = []
    for f in sorted(REPO.glob("runs/*/*/agent/copperline/decisions.jsonl")):
        if not f.parts[-5].startswith(prefixes):
            continue
        for line in f.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            r = json.loads(line)
            act = r.get("actual") or {}
            chk = r.get("estimate_check")
            if not chk or act.get("provider") != a.provider or act.get("stopReason") in ("error", "aborted") or r.get("switched_model"):
                continue
            if not (r.get("estimate") or {}).get("cacheWarm"):
                cold.append(abs(chk["input_side_error_usd"]))
                continue
            absd.append(abs(chk["input_side_error_usd"]))
            if chk["act_input_side_usd"] > 0:
                rel.append(abs(chk["input_side_error_usd"]) / chk["act_input_side_usd"])
    if absd:
        print(f"{a.provider}: {len(absd)} calls that stayed on a warm model: |error| median ${st.median(absd):.5f}, "
              f"90th percentile ${q(absd, 0.9):.5f}; relative median {st.median(rel):.1%}, 90th percentile {q(rel, 0.9):.1%}")
    if cold:
        print(f"{a.provider}: {len(cold)} first or cold calls: |error| median ${st.median(cold):.5f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
