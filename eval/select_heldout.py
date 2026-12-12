"""Build the held-out index and reproduce the held-out draw.

Run:  python -I eval/select_heldout.py [--build <export dir of ibragim-badertdinov/swe-rebench-07-2026>]

--build reads each task's tests/config.json from a `harbor download --export` of the held-out dataset
and writes tasks/heldout_index.json (no task text, only metadata). Without --build, the committed index
is used. The draw: seed 20261211 (fixed before any held-out run), 2 tasks per language, at most one task
per repository, sorted by task id before shuffling. Writes tasks/heldout.json and tasks/heldout.txt,
or, if they exist, checks that the draw reproduces them.
"""
import argparse, ast, collections, json, random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEED = 20261211
PER_LANGUAGE = 2
RULE = (f"seeded random (seed {SEED}), {PER_LANGUAGE} tasks per language, at most one per repository, "
        "from ibragim-badertdinov/swe-rebench-07-2026 (111 tasks)")


def build(export: Path) -> list[dict]:
    rows = []
    for cfg in sorted(export.glob("*/tests/config.json")):
        c = json.loads(cfg.read_text(encoding="utf-8"))
        f2p = c.get("FAIL_TO_PASS") or "[]"
        try:
            f2p_n = len(ast.literal_eval(f2p)) if isinstance(f2p, str) else len(f2p)
        except (ValueError, SyntaxError):
            f2p_n = None
        rows.append({"task": cfg.parent.parent.name, "repo": c["repo"], "language": c.get("language"),
                     "created": str(c.get("created_at", "")), "f2p": f2p_n,
                     "patch_lines": c.get("patch", "").count("\n")})
    return rows


def draw(rows: list[dict]) -> list[dict]:
    rng = random.Random(SEED)
    chosen = []
    for lang in sorted({r["language"] for r in rows}):
        pool = sorted((r for r in rows if r["language"] == lang), key=lambda r: r["task"])
        rng.shuffle(pool)
        seen = set()
        for r in pool:
            if r["repo"] in seen:
                continue
            seen.add(r["repo"])
            chosen.append(r)
            if len(seen) == PER_LANGUAGE:
                break
    return chosen


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--build", type=Path)
    a = ap.parse_args()
    idx = ROOT / "tasks/heldout_index.json"
    if a.build:
        idx.write_text(json.dumps(build(a.build), indent=1) + "\n", encoding="utf-8")
    rows = json.loads(idx.read_text(encoding="utf-8"))
    chosen = draw(rows)
    out = {"seed": SEED, "rule": RULE, "tasks": [r["task"] for r in chosen],
           "languages": {r["task"]: r["language"] for r in chosen}}
    jf, tf = ROOT / "tasks/heldout.json", ROOT / "tasks/heldout.txt"
    if jf.exists():
        assert json.loads(jf.read_text())["tasks"] == out["tasks"], "draw does not reproduce tasks/heldout.json"
        print("held-out set reproduces:", len(out["tasks"]), "tasks")
        return
    jf.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    tf.write_text(f"# {RULE}\n" + "\n".join(out["tasks"]) + "\n", encoding="utf-8")
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
