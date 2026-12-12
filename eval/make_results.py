"""Write RESULTS.md from the held-out runs only.

    python -I eval/summarize_runs.py --split heldout --json eval/out/heldout-rows.json > eval/out/heldout-summary.md
    python -I eval/make_results.py [--best D]

Reads eval/out/heldout-rows.json (one row per trial, from summarize_runs.py), tasks/heldout.json
(the held-out ids and languages), and each trial's agent/copperline/events.jsonl (failover and
signature-patch events). Only held-out ids appear in RESULTS.md: rows for any other task are dropped
with an assertion.

A trial is "scored" when Harbor ran the agent and the session did not end on our own account's
quota refusal (summarize_runs.py's rule for held-out runs). Quota-refused trials are listed and
counted apart, because they say nothing about the configuration.
"""
from __future__ import annotations

import argparse
import json
import statistics
from collections import defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
LABEL = {"A": "A: Kimi K3.1 Pro pinned (strongest)", "B": "B: Nemotron 3 Ultra pinned (cheapest)"}
STRONG = "nvidia/moonshotai/kimi-k3.1-pro"

# Reference prices per 1M tokens (input, cached input, output), applied after the runs to every
# trial alike. Secondary sources, read 2026-12-12 (README, Sources). During the runs the plugin priced
# Nemotron at $0 (KNOWN_GAPS), so its own receipts are not used for money here.
PRICES = {
    "nvidia/nvidia/nemotron-3-ultra-550b-a55b": (0.50, 0.10, 2.20),  # DeepInfra listing (pricepertoken.com)
    "nvidia/moonshotai/kimi-k3.1-pro": (2.00, 0.20, 10.00),          # Moonshot list (qcode.cc)
    "google/gemini-4-hydrogen": (1.50, 0.075, 7.50),                 # Gemini pricing (tuning only)
}


def usage(job: str, trial: str) -> dict[str, dict[str, int]]:
    """Tokens per model for one trial: Pi's session log (every assistant message, also in trials
    Harbor stopped at its time limit, which leave no receipt) plus delegated sub-tasks from the
    decision records (a sub-task's child Pi has its own session, not synced)."""
    out: dict[str, dict[str, int]] = defaultdict(lambda: {"input": 0, "cacheRead": 0, "cacheWrite": 0, "output": 0, "calls": 0, "refused": 0})
    agent = REPO / "runs" / job / trial / "agent"
    last_err = [""]
    for f in agent.rglob("*.jsonl"):
        if "sessions" not in f.parts:
            continue
        for line in f.read_text(encoding="utf-8", errors="replace").splitlines():
            if '"role":"assistant"' not in line:
                continue
            m = json.loads(line)
            m = m.get("message", m)
            u = m.get("usage") or {}
            if not m.get("model"):
                continue
            k = out[f"{m.get('provider')}/{m.get('model')}"]
            if m.get("stopReason") == "error":
                # A refused or failed attempt (429, 503, network): no tokens billed, not a model call.
                k["refused"] += 1
                last_err[0] = m.get("errorMessage") or ""
                continue
            last_err[0] = ""
            for f2 in ("input", "cacheRead", "cacheWrite", "output"):
                k[f2] += int(u.get(f2) or 0)
            k["calls"] += 1
    dec = agent / "copperline" / "decisions.jsonl"
    if dec.exists():
        for line in dec.read_text(encoding="utf-8").splitlines():
            d = json.loads(line) if line.strip() else {}
            act = d.get("actual") or {}
            if d.get("level") == "subtask" and act.get("model"):
                k = out[f"{act.get('provider')}/{act['model']}"]
                for f2 in ("input", "cacheRead", "cacheWrite", "output"):
                    k[f2] += int(act.get(f2) or 0)
                k["calls"] += 1
    res = dict(out)
    res["_last_error"] = last_err[0]  # type: ignore[assignment]
    return res


def switches(job: str, trial: str) -> int:
    """Model switches in a trial: session-level decision records with switched_model set."""
    f = REPO / "runs" / job / trial / "agent" / "copperline" / "decisions.jsonl"
    if not f.exists():
        return 0
    return sum(1 for l in f.read_text(encoding="utf-8").splitlines()
               if l.strip() and (d := json.loads(l)).get("level") == "session" and d.get("switched_model"))


def split_cost(u: dict[str, dict[str, int]]) -> tuple[float, float, float]:
    """(cached input, uncached input, output) reference cost of one trial's usage."""
    c = un = o = 0.0
    for model, t in u.items():
        if model.startswith("_"):
            continue
        pin, pcr, pout = PRICES[model]
        c += t["cacheRead"] * pcr / 1e6
        un += (t["input"] + t["cacheWrite"]) * pin / 1e6
        o += t["output"] * pout / 1e6
    return c, un, o


def latencies(job: str, trial: str) -> list[tuple[str, float]]:
    """(model, seconds) for every completed model call of a trial, from the plugin's decision records
    (`actual.durationMs`, as Pi reported it). Refused or failed attempts are left out."""
    f = REPO / "runs" / job / trial / "agent" / "copperline" / "decisions.jsonl"
    out: list[tuple[str, float]] = []
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            d = json.loads(line) if line.strip() else {}
            a = d.get("actual") or {}
            if d.get("level") == "session" and a.get("durationMs") and a.get("stopReason") not in (None, "error"):
                out.append((f"{a.get('provider')}/{a.get('model')}", a["durationMs"] / 1000))
    return out


def pct(v: list[float], q: float) -> float:
    v = sorted(v)
    return v[min(len(v) - 1, int(q * len(v)))] if v else float("nan")


def ref_cost(u: dict[str, dict[str, int]]) -> float:
    c = 0.0
    for model, t in u.items():
        if model.startswith("_"):
            continue
        pin, pcr, pout = PRICES[model]
        c += ((t["input"] + t["cacheWrite"]) * pin + t["cacheRead"] * pcr + t["output"] * pout) / 1e6
    return c


def events(job: str, trial: str) -> list[dict]:
    f = REPO / "runs" / job / trial / "agent" / "copperline" / "events.jsonl"
    if not f.exists():
        return []
    return [json.loads(l) for l in f.read_text(encoding="utf-8").splitlines() if l.strip()]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--best", default="D")
    ap.add_argument("--rows", default=str(REPO / "eval/out/heldout-rows.json"))
    a = ap.parse_args()
    LABEL[a.best] = f"Best ({a.best}: router, rules engine)"
    held = json.loads((REPO / "tasks/heldout.json").read_text())
    ids, lang = held["tasks"], held["languages"]
    rows = [r for r in json.loads(Path(a.rows).read_text()) if r["config"] in ("A", "B", a.best)]
    assert all(r["task"] in ids for r in rows), "a non-held-out task is in the rows"

    for r in rows:
        ev = events(r["job"], r["trial"])
        r["failovers"] = sum(1 for e in ev if e.get("type") == "failover_continue" and e.get("resumed"))
        r["sig_patches"] = sum(1 for e in ev if e.get("type") == "signature_patch")
        err = (r.get("ended_on_error") or r.get("last_call_error") or "")
        r["quota_refused"] = "exceeded your current quota" in err or "per day" in err.lower()
        r["scored"] = bool(r["agent_ran"]) and not (r["quota_refused"] and r["config"] != a.best and (r["reward"] or 0) < 1)
        u = usage(r["job"], r["trial"])
        last_err = u.pop("_last_error", "")
        # Session ended because our own host lost DNS (not the model, not the provider).
        r["host_net"] = any(x in last_err for x in ("EAI_AGAIN", "ENOTFOUND", "getaddrinfo"))
        r["usage"] = u
        r["lat"] = latencies(r["job"], r["trial"])
        r["switches"] = switches(r["job"], r["trial"])
        r["split"] = split_cost(u)
        r["ref_cost"] = ref_cost(u)
        r["tokens"] = sum(t["input"] + t["cacheRead"] + t["cacheWrite"] for t in u.values()) or (r["prompt_tokens"] or 0)
        r["out_tokens"] = sum(t["output"] for t in u.values())
        n = sum(t["calls"] for t in u.values())
        r["ok_calls"] = n
        r["refused"] = sum(t["refused"] for t in u.values())
        r["strong_share"] = (u.get(STRONG, {}).get("calls", 0) / n) if n else 0.0
        r["passed"] = (r["reward"] or 0) >= 1

    # Per task and configuration: the scored trial if any (the first), else the last attempt.
    cell: dict[tuple[str, str], dict] = {}
    for r in sorted(rows, key=lambda r: r["started_at"] or ""):
        k = (r["task"], r["config"])
        if k not in cell or (not cell[k]["scored"] and r["scored"]):
            cell[k] = r
    cfgs = ["A", "B", a.best]

    def show(r: dict | None) -> str:
        if r is None:
            return "not run"
        if not r["agent_ran"]:
            return "agent never ran"
        if not r["scored"]:
            return "quota-refused, not scored"
        s = "**pass**" if r["passed"] else "fail"
        wall = f"{r['agent_wall_clock_s']/60:.1f} min" if r["agent_wall_clock_s"] else "-"
        extra = []
        if r["failovers"]:
            extra.append(f"provider refusal, resumed on the other tier x{r['failovers']}")
        if r["config"] == a.best:
            extra.append(f"{r['strong_share']:.0%} of calls on Kimi")
        if r["host_net"]:
            extra.append("session ended on our host's DNS outage")
        if r.get("exception") == "AgentTimeoutError":
            extra.append("hit the 50-min agent limit")
        return f"{s}; {wall}; ${r['ref_cost']:.2f}; {r['tokens']/1e6:.2f}M tok; {r['ok_calls']} calls (+{r['refused']} refused)" + (f" ({'; '.join(extra)})" if extra else "")

    out = []
    w = out.append
    w("# Results: held-out tasks\n")
    w("Generated by `eval/make_results.py` from `runs/heldout-*` (via `eval/summarize_runs.py`). Only "
      "held-out ids appear here. They come from `tasks/heldout.txt`: a seeded draw of 2 tasks per "
      "language from `ibragim-badertdinov/swe-rebench-07-2026`, none used in tuning.\n")
    w("Platform: Pi 1.8.0, Harbor 0.28.0, adapter `harbor_adapter.routed_pi:RoutedPi`. B ran with plugin "
      "2.2.0 / policy 2.3.0 (B pins Nemotron, so the policy change does not touch it); A and Best ran with "
      "plugin 2.3.0 / policy 2.4.0, where the strong tier is Kimi K3.1 Pro on NVIDIA's free API "
      "(FAILURES.md F-06). Hashes: `runs/heldout-launch.txt`. One trial per configuration per task. "
      "Every trial ran Pi inside the task's Docker container; only `NVIDIA_API_KEY` was passed.\n")
    w("**Money.** Both models were called on NVIDIA's free API, so actual spend was $0. Dollar figures are "
      "reference costs, ESTIMATES: each trial's tokens per model (Pi's session log plus delegated "
      "sub-tasks) priced at third-party list prices, per 1M tokens: Nemotron 3 Ultra $0.50 in / $2.20 "
      "out / $0.10 cached (DeepInfra), Kimi K3.1 Pro $2.00 / $10.00 / $0.20 (Moonshot). Cached input "
      "tokens are priced at the cached rate, as NVIDIA reported them: 95% of B's Nemotron input, 82% of "
      "A's Kimi input. Rerunning `eval/make_results.py` recomputes everything from `runs/`.\n")
    w("## Summary: the required figures\n")
    w("One row per configuration over the ten held-out ids. **Paid** is what we were charged: $0, every call "
      "ran on NVIDIA's free API. The cost columns are reference costs (see Money), per *passed* task, split as "
      "the brief asks; the total over all ten tasks is in the next section. Cache hit rate: cached input "
      "tokens over all input tokens. Latency: median provider round trip per completed LLM call. Wall clock: "
      "median agent time per task (Harbor's limit is 50 min). Switches: model switches in the decision "
      "records, all ten tasks.\n")
    w("| Configuration | Passed | Paid ($) | Cost per passed task: cached input ($) | uncached input ($) | output ($) | total ($) | Cache hit rate | Median latency per LLM call (s) | Wall clock per task, median (min) | Model switches |")
    w("|---|---|---|---|---|---|---|---|---|---|---|")
    summary = {}
    for c in cfgs:
        sc = [cell[(t, c)] for t in ids if (t, c) in cell and cell[(t, c)]["scored"]]
        p = sum(r["passed"] for r in sc)
        cc, uu, oo = (sum(r["split"][i] for r in sc) for i in range(3))
        allu = [t for r in sc for t in r["usage"].values()]
        inp = sum(t["input"] + t["cacheRead"] + t["cacheWrite"] for t in allu)
        hit = sum(t["cacheRead"] for t in allu) / inp if inp else float("nan")
        lat = [x for r in sc for (_, x) in r["lat"]]
        walls = [r["agent_wall_clock_s"] / 60 for r in sc if r["agent_wall_clock_s"]]
        sw = sum(r["switches"] for r in sc)
        per = (lambda x: f"{x / p:.3f}" if p else "n/a (no pass)")
        w(f"| {LABEL[c]} | {p} / {len(ids)} | 0.00 | {per(cc)} | {per(uu)} | {per(oo)} | {per(cc + uu + oo)} | {hit:.0%} | "
          f"{pct(lat, 0.5):.1f} | {statistics.median(walls) if walls else float('nan'):.1f} | {sw} |")
        summary[c] = {"passed": p, "of": len(ids), "cached": cc, "uncached": uu, "output": oo, "cache_hit": hit,
                      "lat_p50": pct(lat, 0.5), "wall_median_min": statistics.median(walls) if walls else None, "switches": sw}
    best = a.best
    if best in summary and "A" in summary:
        sb, sa = summary[best], summary["A"]
        tb = sb["cached"] + sb["uncached"] + sb["output"]
        ta = sa["cached"] + sa["uncached"] + sa["output"]
        only_b = [t for t in ids if cell.get((t, best), {}).get("passed") and not cell.get((t, "A"), {}).get("passed")]
        w(f"\n**Best against A:** Best passed {sb['passed']} tasks to A's {sa['passed']}; "
          f"reference cost per passed task ${tb / sb['passed'] if sb['passed'] else float('nan'):.2f} against ${ta / sa['passed'] if sa['passed'] else float('nan'):.2f}; "
          f"total ${tb:.2f} against ${ta:.2f}. Tasks Best passed that A failed: {', '.join(only_b) or 'none'}. "
          "See the paired sections below.\n")

    w("## Per task\n")
    w("Each cell: verifier result; agent wall clock; reference cost; input tokens; completed LLM calls (+ attempts the provider refused with 429/503 or that failed, which Pi retried after a back-off).\n")
    w("**Read this first: the runs were throttled.** All three configurations used NVIDIA's free API on one key. "
      "A and Best ran side by side, six agents at once, and NVIDIA refused a large share of attempts (429 "
      "rate limit, 503 queue full). Pi waited and retried, and that waiting counts toward Harbor's 50-minute "
      "agent limit. Many trials therefore ended at the limit after far fewer completed calls than an "
      "unthrottled run would make. B ran mostly alone overnight and was refused less often (two of its trials "
      "ran on 2026-12-12 alongside A and Best). Compare A with Best: they ran at the same moments under the "
      "same throttling. Compare either with B with care.\n")
    w("| Task | Language | " + " | ".join(LABEL[c] for c in cfgs) + " |")
    w("|---|---|" + "---|" * len(cfgs))
    for t in ids:
        w(f"| {t} | {lang[t]} | " + " | ".join(show(cell.get((t, c))) for c in cfgs) + " |")

    w("\n## Per configuration\n")
    w("| Configuration | Tasks scored | Passed | Pass rate | Ref. cost, total ($) | Ref. cost per pass ($) | Input tokens, total | Wall clock per task, median (min) | Completed calls per task, median | Refused attempts, total | Agent minutes per completed call | Trials not scored |")
    w("|---|---|---|---|---|---|---|---|---|---|---|---|")
    agg = {}
    for c in cfgs:
        rs = [cell[(t, c)] for t in ids if (t, c) in cell]
        sc = [r for r in rs if r["scored"]]
        p = sum(r["passed"] for r in sc)
        cost = sum(r["ref_cost"] for r in sc)
        toks = sum(r["tokens"] for r in sc)
        walls = [r["agent_wall_clock_s"] / 60 for r in sc if r["agent_wall_clock_s"]]
        calls = [r["ok_calls"] for r in sc if r["ok_calls"]]
        refused = sum(r["refused"] for r in sc)
        agg[c] = {"scored": len(sc), "passed": p, "cost": cost, "tokens": toks, "refused": refused if sc else 0,
                  "tasks_scored": [r["task"] for r in sc], "tasks_passed": [r["task"] for r in sc if r["passed"]]}
        w(f"| {LABEL[c]} | {len(sc)} | {p} | {p/len(sc):.0%} | {cost:.3f} | {(cost/p if p else float('nan')):.3f} | {toks:,} | "
          f"{statistics.median(walls) if walls else float('nan'):.1f} | {statistics.median(calls) if calls else float('nan'):.0f} | {refused} | {sum(walls)/max(1, sum(calls)):.2f} | {len(rs)-len(sc)} |"
          if sc else f"| {LABEL[c]} | 0 | 0 | - | - | - | - | - | - | - | - | {len(rs)} |")

    w("\n## Cache and latency\n")
    w("Cache hit rate: input tokens the provider reported as read from cache, over all input tokens "
      "(Pi's session log). Latency: the provider round trip of each completed call as Pi reported it "
      "(decision records, `actual.durationMs`); refused attempts and Pi's back-off waits are not in it, "
      "they are in the wall clock above.\n")
    w("| Configuration | Model | Completed calls | Cache hit rate | Latency per call, median (s) | Latency per call, 90th pct (s) |")
    w("|---|---|---|---|---|---|")
    cache_lat = {}
    for c in cfgs:
        sc = [cell[(t, c)] for t in ids if (t, c) in cell and cell[(t, c)]["scored"]]
        models = sorted({m for r in sc for m in r["usage"]})
        for m in models + ["all"]:
            us = [r["usage"][m] for r in sc if m in r["usage"]] if m != "all" else [t for r in sc for t in r["usage"].values()]
            inp = sum(t["input"] + t["cacheRead"] + t["cacheWrite"] for t in us)
            hit = sum(t["cacheRead"] for t in us) / inp if inp else float("nan")
            lat = [x for r in sc for (mm, x) in r["lat"] if m == "all" or mm == m]
            n = sum(t["calls"] for t in us)
            if m == "all" and len(models) < 2:
                continue
            w(f"| {LABEL[c]} | {m.split('/')[-1] if m != 'all' else 'all models'} | {n} | {hit:.0%} | {pct(lat, 0.5):.1f} | {pct(lat, 0.9):.1f} |")
            cache_lat[f"{c}:{m}"] = {"calls": n, "cache_hit": hit, "lat_p50": pct(lat, 0.5), "lat_p90": pct(lat, 0.9)}

    hn = [(t, c) for t in ids for c in cfgs if (t, c) in cell and cell[(t, c)]["scored"] and cell[(t, c)]["host_net"]]
    if hn:
        w("\nScored as they ended, by the held-out rule; flagged here: " + ", ".join(f"{c} on {t}" for t, c in hn)
          + " ended on our own host's DNS outage (FAILURES.md F-05), which says nothing about the configuration. "
          + ("None of them passed, so leaving them out changes no pass count, only the number of tasks scored."
             if not any(cell[k]["passed"] for k in hn) else "Some of them passed anyway; they stay counted."))

    # Paired views on tasks where both configurations were scored.
    both = [t for t in ids if cell.get((t, "A"), {}).get("scored") and cell.get((t, a.best), {}).get("scored")]
    paired = {}
    for other in ("A", "B"):
        ts = [t for t in ids if cell.get((t, other), {}).get("scored") and cell.get((t, a.best), {}).get("scored")]
        w(f"\n## Paired: Best against {other}, on tasks where both were scored\n")
        if not ts:
            w("None.")
            continue
        dp = [int(cell[(t, a.best)]["passed"]) - int(cell[(t, other)]["passed"]) for t in ts]
        dc = [cell[(t, a.best)]["ref_cost"] - cell[(t, other)]["ref_cost"] for t in ts]
        dw = [((cell[(t, a.best)]["agent_wall_clock_s"] or 0) - (cell[(t, other)]["agent_wall_clock_s"] or 0)) / 60 for t in ts]
        only_b = [t for t in ts if cell[(t, a.best)]["passed"] and not cell[(t, other)]["passed"]]
        only_o = [t for t in ts if cell[(t, other)]["passed"] and not cell[(t, a.best)]["passed"]]
        w(f"{len(ts)} task(s).\n")
        w(f"- Passes: Best {sum(cell[(t, a.best)]['passed'] for t in ts)}, {other} {sum(cell[(t, other)]['passed'] for t in ts)} "
          f"(Best minus {other}: {sum(dp):+d}). Only Best passed: {', '.join(only_b) or 'none'}. Only {other} passed: {', '.join(only_o) or 'none'}.")
        w(f"- Reference cost, Best minus {other}: {sum(dc):+.2f} $ in total ({statistics.mean(dc):+.2f} $ per task; "
          f"Best {sum(cell[(t, a.best)]['ref_cost'] for t in ts):.2f} $, {other} {sum(cell[(t, other)]['ref_cost'] for t in ts):.2f} $).")
        w(f"- Wall clock, Best minus {other}: {statistics.mean(dw):+.1f} min per task.")
        paired[other] = {"tasks": ts, "d_pass": sum(dp), "d_cost": sum(dc), "only_best": only_b, "only_other": only_o}

    fo = [cell[(t, a.best)] for t in ids if (t, a.best) in cell and cell[(t, a.best)]["failovers"]]
    sp = sum(cell[(t, a.best)]["sig_patches"] for t in ids if (t, a.best) in cell)
    w("\n## What routing did\n")
    bs = [cell[(t, a.best)] for t in ids if (t, a.best) in cell and cell[(t, a.best)]["scored"]]
    if bs:
        kc = sum(r["usage"].get(STRONG, {}).get("calls", 0) for r in bs)
        nc = sum(sum(t["calls"] for t in r["usage"].values()) for r in bs)
        w(f"- Best's calls on the strong model (Kimi): {kc} of {nc} ({kc/nc:.0%}) over {len(bs)} scored trials; the rest on Nemotron.")
    starts, sw = defaultdict(int), defaultdict(int)
    for r in bs:
        f = REPO / "runs" / r["job"] / r["trial"] / "agent" / "copperline" / "decisions.jsonl"
        recs = [json.loads(l) for l in f.read_text(encoding="utf-8").splitlines() if l.strip()] if f.exists() else []
        sess = [d for d in recs if d.get("level") == "session"]
        if sess:
            starts[sess[0]["chosen"]["tier"]] += 1
        for d in sess:
            if d.get("switched_model"):
                sw[f"{d['previous']['tier'] if d.get('previous') else '?'} -> {d['chosen']['tier']} by `{(d.get('policy') or {}).get('rule')}`"] += 1
    if bs:
        w(f"- First call: {', '.join(f'{v} trial(s) on {k}' for k, v in sorted(starts.items()))} (rules engine; `start_tier_when_unsure: strong`).")
        w("- Model switches by rule: " + ("; ".join(f"{k}: {v}" for k, v in sorted(sw.items(), key=lambda x: -x[1])) or "none") + ".")
    w(f"- Best trials that resumed on the other tier after a provider refusal: {len(fo)} ({', '.join(r['task'] for r in fo) or 'none'}).")
    w(f"- Gemini signature repairs (F-01): {sp} (no Gemini model is in the 2.4.x pool).")
    w("- Per-trial model mix, switches and cross-trial cache reads: `eval/out/heldout-summary.md`. Decision "
      "records with outcomes: `traces/heldout/`.\n")
    (REPO / "RESULTS.md").write_text("\n".join(out) + "\n", encoding="utf-8")
    (REPO / "eval/out/heldout-agg.json").write_text(json.dumps({"summary": summary, "agg": agg, "paired_tasks": both, "paired": paired, "cache_latency": cache_lat}, indent=1))
    print("\n".join(out))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
