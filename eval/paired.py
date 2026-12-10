"""Paired differences against configuration A, with 95% confidence intervals, and the smallest
drop in pass rate the task set can detect.

    python -I eval/summarize_runs.py --split tuning --json eval/out/tuning-rows.json > eval/out/tuning-summary.md
    python -I eval/paired.py eval/out/tuning-rows.json [--baseline A] [--configs B,D,E,F] [--n-plan 20]

Unit of analysis: the task. For each task and configuration, the pass rate over its counted
trials (agent ran, and Pi's session did not end on a provider error) and the mean cost paid per
counted trial. A configuration is compared with A on the tasks where both have at least one
counted trial: per-task difference X - A, then the mean over tasks with

  - a t interval: mean ± t(0.975, n-1) · sd / √n,
  - a bootstrap interval: 2.5th and 97.5th percentiles of the mean over 20,000 resamples of the
    tasks (seed 7), as a check that does not assume normality.

Smallest detectable drop (two-sided α = 0.05, power 0.8) for a paired comparison on n tasks:
(t(0.975, n-1) + z(0.80)) · sd_d / √n, with sd_d the standard deviation of the per-task pass-rate
differences observed here. With few discordant tasks sd_d is small and unstable, so a second
figure assumes a discordance rate (the share of tasks where the two configurations disagree):
sd_d ≈ √(q - δ²) with δ = 0, i.e. √q.
"""

from __future__ import annotations

import argparse
import json
import math
import random
import sys
from collections import defaultdict
from pathlib import Path

# t(0.975, df) for df = 1..40; beyond that the normal 1.96 is close enough.
T975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145,
        2.131, 2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048,
        2.045, 2.042, 2.040, 2.037, 2.035, 2.032, 2.030, 2.028, 2.026, 2.024, 2.023, 2.021]
Z80 = 0.8416


def t975(df: int) -> float:
    return T975[df - 1] if 1 <= df <= len(T975) else 1.96


def mean(xs: list[float]) -> float:
    return sum(xs) / len(xs)


def sd(xs: list[float]) -> float:
    if len(xs) < 2:
        return float("nan")
    m = mean(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1))


def t_ci(d: list[float]) -> tuple[float, float]:
    n = len(d)
    if n < 2:
        return (float("nan"), float("nan"))
    h = t975(n - 1) * sd(d) / math.sqrt(n)
    return (mean(d) - h, mean(d) + h)


def boot_ci(d: list[float], reps: int = 20000, seed: int = 7) -> tuple[float, float]:
    if len(d) < 2:
        return (float("nan"), float("nan"))
    rng = random.Random(seed)
    n = len(d)
    ms = sorted(mean([d[rng.randrange(n)] for _ in range(n)]) for _ in range(reps))
    return (ms[int(0.025 * reps)], ms[int(0.975 * reps) - 1])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("rows", help="JSON written by eval/summarize_runs.py --json")
    ap.add_argument("--baseline", default="A")
    ap.add_argument("--configs", default="B,D,E,F")
    ap.add_argument("--n-plan", type=int, default=20, help="tasks in the comparison the drop is computed for")
    ap.add_argument("--count-provider-errors", action="store_true",
                    help="also count trials whose Pi session ended on a provider error (their reward stands)")
    ap.add_argument("--max-per-task", default="B=1",
                    help="keep only the first N counted trials per task for these configurations, in start order "
                         "(default B=1: B is planned once per task; reruns the batch runner started under an older "
                         "counting rule are left out). Use '' to keep all.")
    a = ap.parse_args()
    cap = {k: int(v) for k, v in (x.split("=") for x in a.max_per_task.split(",") if x)}
    sys.stdout.reconfigure(encoding="utf-8")
    rows = json.loads(Path(a.rows).read_text(encoding="utf-8"))

    per: dict[tuple[str, str], dict[str, list[float]]] = defaultdict(lambda: {"pass": [], "cost": [], "standalone": []})
    dropped = 0
    for r in sorted(rows, key=lambda r: r.get("started_at") or ""):
        if not r["agent_ran"] or (r["ended_on_error"] and not a.count_provider_errors):
            continue
        g = per[(r["config"], r["task"])]
        if r["config"] in cap and len(g["pass"]) >= cap[r["config"]]:
            dropped += 1
            continue
        g["pass"].append(1.0 if (r["reward"] or 0) >= 1 else 0.0)
        g["cost"].append(r["cost_paid_usd"])
        g["standalone"].append(r["cost_standalone_usd_estimate"])

    base = a.baseline
    f = lambda x: "-" if x != x else f"{x:+.3f}"
    fu = lambda x: "-" if x != x else f"{x:+.4f}"
    rule = ("every trial where the agent ran, including sessions that ended on a provider error"
            if a.count_provider_errors else "trials where the agent ran and Pi's session did not end on a provider error")
    capnote = (f" At most {', '.join(f'{n} for {c}' for c, n in cap.items())} counted trial(s) per task, the first "
               f"started ({dropped} later counted trial(s) left out).") if cap else ""
    print(f"Paired over tasks against {base}. Counted: {rule}. Pass rate per task = share of its counted trials "
          f"that passed; cost = mean paid per counted trial.{capnote}\n")
    print(f"| Config | Tasks paired | Pass rate {base} | Pass rate X | Difference X - {base} (pass rate) | 95% CI (t) | 95% CI (bootstrap) | "
          f"Tasks where they disagree | Cost per trial {base} ($) | Cost per trial X ($) | Difference X - {base} ($) | 95% CI (t) | 95% CI (bootstrap) | Cost ratio X / {base} |")
    print("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    sds: dict[str, float] = {}
    for cfg in a.configs.split(","):
        tasks = sorted(t for (c, t) in per if c == cfg and (base, t) in per)
        if not tasks:
            print(f"| {cfg} | 0 | | | | | | | | | | | | |")
            continue
        pa = [mean(per[(base, t)]["pass"]) for t in tasks]
        px = [mean(per[(cfg, t)]["pass"]) for t in tasks]
        ca = [mean(per[(base, t)]["cost"]) for t in tasks]
        cx = [mean(per[(cfg, t)]["cost"]) for t in tasks]
        dp = [x - y for x, y in zip(px, pa)]
        dc = [x - y for x, y in zip(cx, ca)]
        sds[cfg] = sd(dp)
        disagree = sum(1 for d in dp if abs(d) > 1e-9)
        lo, hi = t_ci(dp)
        blo, bhi = boot_ci(dp)
        clo, chi = t_ci(dc)
        cblo, cbhi = boot_ci(dc)
        ratio = sum(cx) / sum(ca) if sum(ca) else float("nan")
        print(f"| {cfg} | {len(tasks)} | {mean(pa):.2f} | {mean(px):.2f} | {f(mean(dp))} | [{f(lo)}, {f(hi)}] | [{f(blo)}, {f(bhi)}] | "
              f"{disagree} | {mean(ca):.4f} | {mean(cx):.4f} | {fu(mean(dc))} | [{fu(clo)}, {fu(chi)}] | [{fu(cblo)}, {fu(cbhi)}] | {ratio:.2f} |")

    n = a.n_plan
    k = (t975(n - 1) + Z80) / math.sqrt(n)
    print(f"\nSmallest detectable drop in pass rate against {base} on {n} paired tasks (two-sided α = 0.05, power 0.8): "
          f"(t + z) · sd_d / √n = {k:.3f} · sd_d.\n")
    print("| Basis | sd of per-task differences | Smallest detectable drop (pass rate) |")
    print("|---|---|---|")
    for cfg, s in sds.items():
        if s == s and s > 0:
            print(f"| observed, {cfg} vs {base} | {s:.3f} | {k * s:.2f} |")
        elif s == s:
            print(f"| observed, {cfg} vs {base} | 0 (no task where they disagree yet) | not estimable |")
    for q in (0.1, 0.2, 0.3):
        print(f"| assumed: the configurations disagree on {q:.0%} of tasks | {math.sqrt(q):.3f} | {k * math.sqrt(q):.2f} |")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
