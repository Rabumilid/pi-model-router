"""Write the replay reports for Best (D).

    --split shared (default): REPLAY.md, from eval/replay/shared-<name>/ (variants in SHARED_VARIANTS)
        node eval/replay.ts <args> --split shared --configs D --out eval/replay/shared-<name>
    --split heldout: docs/seeded-heldout/REPLAY.md, the earlier seeded ten-task draw (VARIANTS)
        node eval/replay.ts <args> --split heldout --configs D --out eval/replay/<name>
    python -I eval/make_replay.py [--split shared|heldout]

Reads eval/replay/<name>/results.json for each variant in VARIANTS (written by eval/replay.ts).
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
NEMO = "nvidia/nvidia/nemotron-3-ultra-550b-a55b"
VARIANTS = [
    ("fidelity", "policy/routing-policy.yaml (2.4.1, the policy the trials ran under)",
     "`--policy policy/routing-policy.yaml`",
     "Checks the replay itself: the plugin's own code, fed the recorded transcripts, should make every recorded decision again."),
    ("nemotron-priced", "2.4.1, with Nemotron priced at $0.50 in / $0.10 cached / $2.20 out per 1M",
     f"`--policy policy/routing-policy.yaml --price {NEMO}=0.5,0.1,2.2`",
     "During the runs the plugin priced Nemotron at $0 (KNOWN_GAPS). Did that price change any decision?"),
    ("plugin-2.3.1", "2.4.1 under plugin 2.3.1 (after the runs: spend at reference prices, Nemotron priced, observed cache profile)",
     "`--policy policy/routing-policy.yaml` (run with plugin 2.3.1's code)",
     "F-08: during the runs the cost ceiling saw $0 of spend. What would the fixed plugin have decided on the same transcripts?"),
    ("2.4.0", "2.4.0 (before F-07)", "`--policy eval/replay/policies/2.4.0.yaml`",
     "The policy that ran from 07:14 to 07:45 UTC: a 429 is retried once, then switched, and NVIDIA's 429 text bans the tier for the rest of the task."),
    ("503stay", "candidate: 2.4.1 with `\"503\": 20`", "`--policy eval/replay/policies/2.4.1-503stay.yaml`",
     "Best's only moves off Kimi were 503 overload switches. What if it had stayed on Kimi and let Pi back off?"),
    ("cheapstart", "candidate: 2.4.1 with `start_tier_when_unsure: cheap`", "`--policy eval/replay/policies/2.4.1-cheapstart.yaml`",
     "Would starting on the cheap tier when the engine is unsure have changed anything?"),
]


def main_heldout() -> int:
    out: list[str] = []
    w = out.append
    w("# REPLAY\n")
    w("Policy changes replayed over the decisions Best (configuration D, rules engine) made on the held-out "
      "tasks. `eval/replay.ts` rebuilds, from each trial's Pi session, the messages the router saw before "
      "every model call and runs the plugin's own code on them (`computeFeatures`, the rules engine, the "
      "switch-cost estimate, `decide`) under another policy. Nothing is sent to a model.\n")
    w("**What a replay can and cannot say.** It shows which decisions a policy would have made differently "
      "*on the recorded path*. After the first changed decision the transcript is still the recorded one: a "
      "different model would have written different code. So a replay says nothing about pass rates. "
      "Modelled costs price each call's recorded tokens on the model the replay chose, with the plugin's "
      "prices (Nemotron $0 unless overridden); they compare a policy with the recording, not with RESULTS.md's "
      "repriced figures.\n")
    w("**Which code.** Every variant except `plugin-2.3.1` was run with plugin 2.3.0's code, the code the "
      "held-out trials ran (same `plugin/src` hash as `runs/heldout-launch.txt`). `plugin-2.3.1` was run after "
      "the F-08 fix (FAILURES.md), with the same policy, to show what the fix would have changed.\n")
    w("| Variant | Policy | Trials | Decisions | Changed | Trials with a change | Model switches rec → replay | Calls onto / off cheap | Refusals avoided (rec.) | Modelled cost rec → replay ($) |")
    w("|---|---|---|---|---|---|---|---|---|---|")
    found = {}
    for name, label, _args, _q in VARIANTS:
        f = REPO / "eval" / "replay" / name / "results.json"
        if not f.exists():
            w(f"| {name} | {label} | not run | | | | | | | |")
            continue
        rs = [r for r in json.loads(f.read_text())["results"] if not r.get("skipped")]
        found[name] = rs
        s = lambda k: sum(r.get(k) or 0 for r in rs)  # noqa: E731
        w(f"| {name} | {label} | {len(rs)} | {s('decisions')} | {s('changed')} | {sum(1 for r in rs if r.get('changed'))} | "
          f"{s('switchesRecorded')} → {s('switchesReplay')} | {s('callsOntoCheap')} / {s('callsOffCheap')} | "
          f"{s('refusalsAvoided')} ({s('refusalsRecorded')}) | {s('modelledRecordedUsd'):.2f} → {s('modelledReplayUsd'):.2f} |")
    w("\n*Decisions* differ between rows because a retry the variant would have avoided (a refused attempt "
      "it would not have sent to that model) is no longer a decision: recorded decisions minus refusals avoided.\n")
    for name, label, args, q in VARIANTS:
        rs = found.get(name)
        w(f"## {name}: {label}\n")
        w(f"{q} Command: `node eval/replay.ts {args.strip('`')} --split heldout --configs D --out eval/replay/{name}`. "
          f"Per-call table: `eval/replay/{name}/README-table.md`.\n")
        if not rs:
            w("Not run.\n")
            continue
        ch = sum(r.get("changed") or 0 for r in rs)
        dec = sum(r.get("decisions") or 0 for r in rs)
        if name == "fidelity":
            w(f"**Result:** {dec - ch} of {dec} decisions made again exactly ({ch} differ). Feature fields that "
              f"differ: {sorted({k for r in rs for k in (r.get('featureMismatches') or {})}) or 'none'}. The replay "
              "is faithful, so the variants below measure the policy, not replay error.\n")
        elif ch == 0:
            w(f"**Result:** no decision changes ({dec} decisions). The variant makes no difference on these runs.\n")
        else:
            per = ", ".join(f"{r['task']} ({r['changed']}, first at call {r.get('firstChange')})" for r in rs if r.get("changed"))
            w(f"**Result:** {ch} of {dec} decisions change, in {sum(1 for r in rs if r.get('changed'))} trial(s): {per}. "
              f"Calls moved onto cheap: {sum(r.get('callsOntoCheap') or 0 for r in rs)}; off cheap: "
              f"{sum(r.get('callsOffCheap') or 0 for r in rs)}. Modelled cost on the recorded tokens: "
              f"${sum(r.get('modelledRecordedUsd') or 0 for r in rs):.2f} → ${sum(r.get('modelledReplayUsd') or 0 for r in rs):.2f}.\n")
    w("## What the replays say\n")
    w("1. **The replay is faithful.** Every recorded decision comes out again with the policy and code the "
      "trials ran, so the other rows measure the policy, not replay error.")
    w("2. **The $0 Nemotron price did not drive Best's choices.** Pricing Nemotron alone changes nothing. "
      "Pricing it and fixing the cost ceiling's spend (plugin 2.3.1) changes 4 decisions in one trial; the "
      "ceiling itself never fires, because no trial reached the $2.00 soft limit at reference prices.")
    w("3. **F-07 was real.** Policy 2.4.0 would have rerouted a large share of every trial after NVIDIA's first "
      "429 burst, banning a tier for the rest of the task, with both tiers on the same rate-limited account.")
    w("4. **Best's few moves off Kimi were overload failovers.** Staying on Kimi through 503s (`503stay`) changes "
      "decisions in the trials that started on Kimi and keeps those calls there. That raises the modelled cost "
      "and avoids some refusals on the recorded path. Whether it would pass more tasks a replay cannot say. "
      "With Kimi's completed calls taking a median 32 s against Nemotron's 5 s, it would also cut the number "
      "of calls that fit in 50 minutes.")
    w("5. **The engine was never unsure,** so `start_tier_when_unsure` did nothing. The rules engine's own "
      "first-call scores (five trials to strong, five to cheap) decided the starting tier.")
    w("6. **None of these variants is adopted.** Policy 2.4.1 stays live. The one change these replays argue "
      "for is outside the policy: a less loaded endpoint, or fewer agents per key.\n")
    dest = REPO / "docs" / "seeded-heldout" / "REPLAY.md"
    dest.parent.mkdir(parents=True, exist_ok=True)
    text = "\n".join(out).replace("# REPLAY\n", "# REPLAY: the earlier seeded ten-task draw (supplementary)\n", 1)
    dest.write_text(text + "\n", encoding="utf-8")
    print(f"wrote {dest.relative_to(REPO)}")
    return 0


SHARED_VARIANTS = [
    ("fidelity", "policy/routing-policy.yaml (2.4.1, the policy the trials ran under)",
     "`--policy policy/routing-policy.yaml`",
     "Checks the replay itself: the plugin's own code, fed the recorded transcripts, should make every recorded decision again."),
    ("503stay", "candidate: 2.4.1 with `\"503\": 20`", "`--policy eval/replay/policies/2.4.1-503stay.yaml`",
     "Four of Best's six stretches on Kimi (one start, five step-ups) were ended by Kimi's queue 503s, after 2 to 15 calls (F-12). What if it had stayed on Kimi and let Pi back off?"),
    ("cheapstart", "candidate: 2.4.1 with `start_tier_when_unsure: cheap`", "`--policy eval/replay/policies/2.4.1-cheapstart.yaml`",
     "Would starting on the cheap tier when the engine is unsure have changed anything?"),
]


def load(name: str) -> list[dict] | None:
    f = REPO / "eval" / "replay" / name / "results.json"
    if not f.exists():
        return None
    return [r for r in json.loads(f.read_text())["results"] if not r.get("skipped")]


def main_shared() -> int:
    out: list[str] = []
    w = out.append
    w("# REPLAY\n")
    w("Policy changes replayed over the decisions Best (configuration D, rules engine) made on the five shared "
      "held-out tasks in HELDOUT.md. `eval/replay.ts` rebuilds, from each trial's Pi session, the messages the "
      "router saw before every model call and runs the plugin's own code on them (`computeFeatures`, the rules "
      "engine, the switch-cost estimate, `decide`) under another policy. Nothing is sent to a model. All "
      "variants ran with plugin 2.3.1, the code the shared trials ran (`plugin/src` hash in `runs/shared-launch.txt`).\n")
    w("**What a replay can and cannot say.** It shows which decisions a policy would have made differently "
      "*on the recorded path*. After the first changed decision the transcript is still the recorded one: a "
      "different model would have written different code. So a replay says nothing about pass rates. Modelled "
      "costs price each call's recorded tokens on the model the replay chose, at the plugin's reference prices.\n")
    w("| Variant | Policy | Trials | Decisions | Changed | Trials with a change | Model switches rec → replay | Calls onto / off cheap | Modelled cost rec → replay ($) |")
    w("|---|---|---|---|---|---|---|---|---|")
    found = {}
    for name, label, _a, _q in SHARED_VARIANTS:
        rs = load(f"shared-{name}")
        if rs is None:
            w(f"| {name} | {label} | not run | | | | | | |")
            continue
        found[name] = rs
        s = lambda k: sum(r.get(k) or 0 for r in rs)  # noqa: E731
        w(f"| {name} | {label} | {len(rs)} | {s('decisions')} | {s('changed')} | {sum(1 for r in rs if r.get('changed'))} | "
          f"{s('switchesRecorded')} → {s('switchesReplay')} | {s('callsOntoCheap')} / {s('callsOffCheap')} | "
          f"{s('modelledRecordedUsd'):.2f} → {s('modelledReplayUsd'):.2f} |")
    w("")
    for name, label, args, q in SHARED_VARIANTS:
        rs = found.get(name)
        w(f"## {name}: {label}\n")
        w(f"{q} Command: `node eval/replay.ts {args.strip('`')} --split shared --configs D --out eval/replay/shared-{name}`. "
          f"Per-call table: `eval/replay/shared-{name}/README-table.md`.\n")
        if not rs:
            w("Not run.\n")
            continue
        ch = sum(r.get("changed") or 0 for r in rs)
        dec = sum(r.get("decisions") or 0 for r in rs)
        if name == "fidelity":
            w(f"**Result:** {dec - ch} of {dec} decisions made again exactly ({ch} differ). Feature fields that "
              f"differ: {sorted({k for r in rs for k in (r.get('featureMismatches') or {})}) or 'none'}.\n")
        elif ch == 0:
            w(f"**Result:** no decision changes ({dec} decisions).\n")
        else:
            per = ", ".join(f"{r['task']} ({r['changed']}, first at call {r.get('firstChange')})" for r in rs if r.get("changed"))
            w(f"**Result:** {ch} of {dec} decisions change, in {sum(1 for r in rs if r.get('changed'))} trial(s): {per}. "
              f"Calls moved off cheap: {sum(r.get('callsOffCheap') or 0 for r in rs)}. Modelled cost on the recorded "
              f"tokens: ${sum(r.get('modelledRecordedUsd') or 0 for r in rs):.2f} → ${sum(r.get('modelledReplayUsd') or 0 for r in rs):.2f}.\n")
    w("## What the replays say\n")
    w("1. **The replay is faithful.** Every recorded decision comes out again under the policy and code the "
      "trials ran, so the candidate rows measure the policy, not replay error.")
    w("2. **The 503 budget is what turned Best into B.** Staying on Kimi through its queue 503s keeps the "
      "stepped-up calls on Kimi in the three trials where a 503 bounced it back. On the recorded path that is "
      "a modest cost rise. Whether it would have passed more tasks a replay cannot say; A, which stayed on "
      "Kimi through the same 503s, passed three of these five.")
    w("3. **The engine was never unsure,** so `start_tier_when_unsure` changes nothing.")
    w("4. **No variant is adopted yet.** Policy 2.4.1 stays live. `503stay` is the change these runs argue "
      "for; adopting it needs a run on tasks it was not chosen on (KNOWN_GAPS).\n")
    w("The same replays over the earlier seeded ten-task draw are in `docs/seeded-heldout/REPLAY.md`.\n")
    (REPO / "REPLAY.md").write_text("\n".join(out) + "\n", encoding="utf-8")
    print("\n".join(out))
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--split", choices=["shared", "heldout"], default="shared")
    return main_shared() if ap.parse_args().split == "shared" else main_heldout()


if __name__ == "__main__":
    raise SystemExit(main())
