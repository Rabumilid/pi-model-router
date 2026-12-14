"""Run one configuration (A, B, D, E) through Harbor on a list of tasks.

    python -I harbor_adapter/run_config.py --config D --tasks tasks/tuning.txt --repeats 3
    python -I harbor_adapter/run_config.py --config A --tasks tasks/tuning.txt --only holoviz__holoviews-6783 --dry-run

Configurations (see README.md; models from policy/routing-policy.yaml):
  A  Pi pinned to the strongest model (nvidia/moonshotai/kimi-k3.1-pro; google/gemini-4-hydrogen
     until policy 2.4.0), default effort; plugin as observer
  B  Pi pinned to the cheapest model (nvidia/nvidia/nemotron-3-ultra-550b-a55b, NVIDIA's free API); plugin as observer
  C  pi-jev-router - not run (no TypeSafe/Jev credentials), see KNOWN_GAPS.md
  D  Pi with the router, engine 1 (rules, no LLM)
  E  Pi with the router, engine 2 (llm-judge; its calls run on the policy's judge_tier, cheap)
  Best is whichever of D and E is named best; it is what runs on the held-out ids.

Keys are read from .env (git-ignored) and the host environment. Each configuration
lists the keys it needs ("keys"); only those reach Harbor and its containers. Every
other variable that looks like a credential (KEY_PATTERN) is removed from the Harbor
process environment.
"""

from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PI_VERSION = "1.8.0"
DATASETS = {
    "tuning": "swe-rebench/swe-rebench-leaderboard",
    "heldout": "ibragim-badertdinov/swe-rebench-07-2026",
    # The program's shared held-out list (HELDOUT.md): five tasks from the leaderboard dataset.
    "shared": "swe-rebench/swe-rebench-leaderboard",
}

# Values filled in when a configuration lists the variable and it is not set.
DEFAULTS: dict[str, str] = {}

ROUTED = "harbor_adapter.routed_pi:RoutedPi"
# The router is listed under the pinned model's provider (plugin/src/index.ts), so "nvidia/"
# from policy 2.4.0 (both tiers on NVIDIA's API; only NVIDIA_API_KEY is passed).
CONFIGS: dict[str, dict] = {
    "A": {"agent": ROUTED, "model": "nvidia/moonshotai/kimi-k3.1-pro", "env": {"COPPERLINE_ROUTER": "off"},
          "keys": ("NVIDIA_API_KEY",)},
    "B": {"agent": ROUTED, "model": "nvidia/nvidia/nemotron-3-ultra-550b-a55b", "env": {"COPPERLINE_ROUTER": "off"},
          "keys": ("NVIDIA_API_KEY",)},
    "D": {"agent": ROUTED, "model": "nvidia/copperline-router", "env": {"COPPERLINE_ENGINE": "rules"},
          "keys": ("NVIDIA_API_KEY",)},
    "E": {"agent": ROUTED, "model": "nvidia/copperline-router", "env": {"COPPERLINE_ENGINE": "llm"},
          "keys": ("NVIDIA_API_KEY",)},
}

# Anything that looks like a credential. Only the names a configuration lists in "keys" pass
# through to Harbor; every other match is removed from Harbor's environment.
KEY_PATTERN = re.compile(r"(_API_KEY|_TOKEN|_SECRET|_SECRET_KEY|_ACCESS_KEY|_ACCESS_KEY_ID)$")


def is_credential(name: str) -> bool:
    return bool(KEY_PATTERN.search(name))


def load_dotenv(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.exists():
        return out
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        if v.strip():
            out[k.strip()] = v.strip()
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True, choices=sorted(CONFIGS))
    ap.add_argument("--tasks", required=True, help="file with one task name per line")
    ap.add_argument("--split", default="tuning", choices=sorted(DATASETS))
    ap.add_argument("--repeats", type=int, default=1, help="samples per task (harbor -k)")
    ap.add_argument("--concurrency", type=int, default=1)
    ap.add_argument("--only", nargs="*", help="subset of task names from the list")
    ap.add_argument("--job-name", default=None)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    cfg = CONFIGS[a.config]
    tasks = [t.strip() for t in (REPO / a.tasks).read_text().splitlines() if t.strip() and not t.startswith("#")]
    if a.only:
        tasks = [t for t in tasks if t in set(a.only)]
    if not tasks:
        print("no tasks selected", file=sys.stderr)
        return 2
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    job = a.job_name or f"{a.split}-{a.config}-{stamp}"

    cmd = [shutil.which("harbor") or "harbor", "run", "-d", DATASETS[a.split],
           "-a", cfg["agent"], "-m", cfg["model"], "-k", str(a.repeats), "-n", str(a.concurrency),
           "-o", str(REPO / "jobs"), "--job-name", job, "-y", "--max-retries", "1",
           "--retry-include", "NetworkConnectionError",
           # Setup only, not the agent's or the verifier's time limits: installing Node and Pi in the
           # task container took over the default 360 s when several trials downloaded at once on
           # this connection (8 trials, 2026-12-07 22:11, FAILURES.md N-10). The image build gets
           # the same headroom; run_batch.py pulls the base image before the build anyway.
           "--agent-setup-timeout-multiplier", "5", "--environment-build-timeout-multiplier", "2"]
    for t in tasks:
        cmd += ["-i", f"*{t}"]
    if cfg["agent"].startswith("harbor_adapter"):
        cmd += ["--ak", f"version={PI_VERSION}"]
        for k, v in cfg.get("ak", {}).items():
            cmd += ["--ak", f"{k}={v}"]
        env_items = {**cfg["env"], "COPPERLINE_CONFIG": a.config}
        for k, v in env_items.items():
            cmd += ["--ae", f"{k}={v}"]

    keep = set(cfg.get("keys", ()))
    env = {k: v for k, v in os.environ.items() if not is_credential(k) or k in keep}
    env.update({k: v for k, v in load_dotenv(REPO / ".env").items() if not is_credential(k) or k in keep})
    env["PYTHONPATH"] = str(REPO) + os.pathsep + env.get("PYTHONPATH", "")
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    for k, v in DEFAULTS.items():
        if k in keep and not env.get(k):
            env[k] = v
    missing = [k for k in cfg["keys"] if not env.get(k)]

    print("job:", job)
    print(" ".join(c if " " not in c else f'"{c}"' for c in cmd))
    if missing:
        print(f"missing keys: {', '.join(missing)} (add them to .env)", file=sys.stderr)
        if not a.dry_run:
            return 3
    if a.dry_run:
        return 0
    (REPO / "jobs").mkdir(exist_ok=True)
    with open(REPO / "jobs" / f"{job}.launch.txt", "w", encoding="utf-8") as fh:
        fh.write(f"{datetime.now(timezone.utc).isoformat()}\n{' '.join(cmd)}\n")
    return subprocess.call(cmd, env=env, cwd=str(REPO))


if __name__ == "__main__":
    sys.exit(main())
