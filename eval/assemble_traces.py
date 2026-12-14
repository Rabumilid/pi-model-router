"""Assemble traces/ from the Harbor runs in runs/: one JSONL file per trial, one decision record
per line, with the task outcome filled in from Harbor's verifier.

    python -I eval/assemble_traces.py            # every batch run in runs/ (pilots too)

The plugin writes `outcome: null` because Pi exits before Harbor's verifier runs the tests
(plugin/src/trace.ts). This script sets, on every record of a trial,

    outcome = {"reward": <Harbor reward or null>, "passed": reward >= 1,
               "source": "runs/<job>/<trial>/result.json verifier_result.rewards.reward",
               "counted": <false if the agent never ran, or (tuning only) Pi's session ended on an error>,
               "not_counted_reason": <why, or null>}

and writes traces/<split>/<config>/<task>/<trial>.jsonl, plus that trial's events.jsonl
next to it (plugin_loaded, compaction, direct_request, model_select, sub-task events) as
<trial>.events.jsonl. A trial with no decision records (the plugin never ran) is listed in
traces/INDEX.md with its outcome only. The files in runs/ are not changed.
"""

from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
JOB = re.compile(r"^(tuning|heldout|shared)-([A-Z][0-9]?)-(.+?)(-fill\d+)?$")


def load(p: Path):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def main() -> int:
    out_root = REPO / "traces"
    for sub in ("tuning", "heldout", "shared"):
        if (out_root / sub).exists():
            shutil.rmtree(out_root / sub)
    index = ["# Decision records", "",
             "Written by `eval/assemble_traces.py` from `runs/`. One file per trial, one record per routing "
             "decision (schema `copperline-router/decision/v1`, `plugin/src/trace.ts`), with `outcome` filled in "
             "from Harbor's verifier. Trials marked not counted are left out of pass rates (agent never ran, or "
             "Pi's session ended on a provider or network error).", "",
             "| Split | Config | Task | Trial | Records | Plugin | Policy | Reward | Counted | File |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    n_files = n_records = 0
    for jdir in sorted((REPO / "runs").iterdir()):
        m = JOB.match(jdir.name)
        if not m or not jdir.is_dir():
            continue
        split, cfg, task = m.group(1), m.group(2), m.group(3)
        for tdir in sorted(p for p in jdir.iterdir() if p.is_dir() and (p / "result.json").exists()):
            res = load(tdir / "result.json") or {}
            reward = ((res.get("verifier_result") or {}).get("rewards") or {}).get("reward")
            dec = tdir / "agent" / "copperline" / "decisions.jsonl"
            records = [json.loads(l) for l in dec.read_text(encoding="utf-8").splitlines() if l.strip()] if dec.exists() else []
            why = None
            if not res.get("agent_execution"):
                why = f"agent never ran ({(res.get('exception_info') or {}).get('exception_type')})"
            elif split == "tuning" and records and (records[-1].get("actual") or {}).get("stopReason") == "error":
                # Held-out trials count as they ended (README); only tuning drops error endings.
                why = "ended on error: " + ((records[-1]["actual"].get("errorMessage") or "")[:120])
            outcome = {
                "reward": reward, "passed": bool(reward is not None and reward >= 1),
                "source": f"runs/{jdir.name}/{tdir.name}/result.json verifier_result.rewards.reward",
                "counted": why is None, "not_counted_reason": why,
            }
            rel = "-"
            if records:
                dest = out_root / split / cfg / task
                dest.mkdir(parents=True, exist_ok=True)
                f = dest / f"{tdir.name}.jsonl"
                with open(f, "w", encoding="utf-8", newline="\n") as fh:
                    for r in records:
                        r["outcome"] = outcome
                        fh.write(json.dumps(r, ensure_ascii=False) + "\n")
                ev = tdir / "agent" / "copperline" / "events.jsonl"
                if ev.exists():
                    shutil.copy2(ev, dest / f"{tdir.name}.events.jsonl")
                rel = f.relative_to(REPO).as_posix()
                n_files += 1
                n_records += len(records)
            plugin = sorted({str(r.get("plugin_version")) for r in records}) or ["-"]
            policy = sorted({str(r.get("policy_version")) for r in records}) or ["-"]
            index.append(f"| {split} | {cfg} | {task} | {tdir.name[-7:]} | {len(records)} | {', '.join(plugin)} | "
                         f"{', '.join(policy)} | {reward} | {'yes' if why is None else 'no: ' + why[:60]} | {rel} |")
    out_root.mkdir(exist_ok=True)
    (out_root / "INDEX.md").write_text("\n".join(index) + "\n", encoding="utf-8", newline="\n")
    print(f"{n_files} trace files, {n_records} records -> traces/")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
