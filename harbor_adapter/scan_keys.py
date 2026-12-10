"""Scan the repository for leaked keys. Prints only names, paths and counts, never a value.

    python -I harbor_adapter/scan_keys.py [folder ...]   # key values from .env / environment
    python -I harbor_adapter/scan_keys.py --patterns     # also count key-shaped strings, incl. git history

1. Key values: every credential-like variable in .env and the host environment
   (run_batch.secret_values) is searched for in every file git tracks or would add. Without
   git (e.g. a ZIP download), every file under the repository is scanned instead, except
   .env itself (the source of the values), node_modules/ and jobs/.
2. --patterns: counts strings shaped like provider keys, per pattern, in the same files and,
   when git is available, in the full git history (`git log -p --all`). Deleting a file does
   not remove it from history: any count above 0 there means the key must be rotated.

Exit 1 if anything is found. The same value check runs on every job before run_batch.py
copies it into runs/.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import run_batch  # noqa: E402

REPO = run_batch.REPO
SKIP_DIRS = {".git", "node_modules", "jobs"}
# Key shapes (counted, never printed): Google AI Studio, NVIDIA, OpenRouter, Anthropic.
PATTERNS = {
    "AIza[0-9A-Za-z_-]{20,}": re.compile(r"AIza[0-9A-Za-z_-]{20,}"),
    "nvapi-": re.compile(r"nvapi-"),
    "sk-or-": re.compile(r"sk-or-"),
    "sk-ant-": re.compile(r"sk-ant-"),
}


def has_git() -> bool:
    try:
        return subprocess.run(["git", "rev-parse", "--is-inside-work-tree"], cwd=REPO, capture_output=True).returncode == 0
    except OSError:
        return False


def candidate_files(args: list[str], git: bool) -> list[Path]:
    if args:
        return [p for a in args for p in ([Path(a)] if Path(a).is_file() else Path(a).rglob("*")) if p.is_file()]
    if git:
        out = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                             cwd=REPO, capture_output=True, check=True).stdout.decode("utf-8", "ignore")
        return [REPO / f for f in out.split("\0") if f]
    return [p for p in REPO.rglob("*")
            if p.is_file() and p.name != ".env" and not (SKIP_DIRS & set(p.relative_to(REPO).parts))]


def count_patterns(text: str) -> dict[str, int]:
    return {name: len(rx.findall(text)) for name, rx in PATTERNS.items()}


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    args = [a for a in sys.argv[1:] if a != "--patterns"]
    want_patterns = "--patterns" in sys.argv[1:]
    git = has_git()
    vals = run_batch.secret_values()
    files = candidate_files(args, git)

    hits: list[str] = []
    file_counts = {name: 0 for name in PATTERNS}
    for p in files:
        try:
            text = p.read_bytes().decode("utf-8", "ignore")
        except OSError:
            continue
        hits += [f"{k} in {p.relative_to(REPO) if p.is_absolute() else p}" for k, v in vals.items() if v in text]
        if want_patterns and p.resolve() != Path(__file__).resolve():  # this file names the patterns itself
            for name, n in count_patterns(text).items():
                file_counts[name] += n

    print(f"Git: {'yes' if git else 'no (scanning the folder; .env, node_modules/ and jobs/ skipped)'}. "
          f"Key values checked: {len(vals)} ({', '.join(sorted(vals)) or 'none found in .env'}). Files scanned: {len(files)}.")
    for h in hits:
        print(f"KEY FOUND: {h}")
    print(f"Key values found: {len(hits)}")

    found = len(hits)
    if want_patterns:
        print("Key-shaped strings in files (counts only): " + ", ".join(f"{k}: {n}" for k, n in file_counts.items()))
        found += sum(file_counts.values())
        if git:
            log = subprocess.run(["git", "log", "-p", "--all", "--no-color"], cwd=REPO, capture_output=True).stdout.decode("utf-8", "ignore")
            hist = count_patterns(log)
            print("Key-shaped strings in git history (counts only): " + ", ".join(f"{k}: {n}" for k, n in hist.items()))
            found += sum(hist.values())
        else:
            print("Git history: not scanned (no git repository here).")
    return 1 if found else 0


if __name__ == "__main__":
    raise SystemExit(main())
