"""Reproduce the tuning-set draw. Run: python -I eval/select_tuning.py
Reads tasks/swe_rebench_index.json (built from the Harbor download of
swe-rebench/swe-rebench-leaderboard 1.0.1) and writes tasks/tuning.json."""
import collections, json, random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
rows = json.loads((ROOT / "tasks/swe_rebench_index.json").read_text(encoding="utf-8"))
pool = [r for r in rows if "2026-01-01" <= r["created"][:10] <= "2026-05-12"]
SEED = 20261207
rng = random.Random(SEED)
by_repo = collections.defaultdict(list)
for r in sorted(pool, key=lambda r: r["task"]):
    by_repo[r["repo"]].append(r)
repos = sorted(by_repo)
rng.shuffle(repos)
chosen = [rng.choice(by_repo[repo]) for repo in repos[:20]]
out = {"seed": SEED, "rule": "seeded random, one task per repo, created 2026-01-01..2026-05-12, from swe-rebench/swe-rebench-leaderboard 1.0.1",
       "tasks": [r["task"] for r in chosen], "f_subset": [r["task"] for r in chosen[:10]]}
prev = json.loads((ROOT / "tasks/tuning.json").read_text())
assert prev["tasks"] == out["tasks"], "draw does not reproduce the committed tuning set"
print("tuning set reproduces:", len(out["tasks"]), "tasks")
