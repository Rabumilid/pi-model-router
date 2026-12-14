"""Run several configurations over a task list.

    python -I harbor_adapter/run_batch.py --plan A:3,D:1,E:1,B:1 --tasks tasks/tuning.txt --max-usd 40
    python -I harbor_adapter/run_batch.py --plan A:3 --tasks tasks/tuning.txt --only getmoto__moto-9903 --dry-run

For each task, every configuration in --plan runs as its own Harbor job (via run_config.py, so the
same key rules apply). Configurations of one task run in parallel up to --parallel jobs, and up to
--task-parallel tasks are in flight at once (B on NVIDIA's free endpoint can take most of Harbor's
3,000 s, and the other jobs of its task finish long before).

Before a task's jobs start, its base image (swerebench/..., 5 GB or more) is pulled with
`docker pull`, outside Harbor's environment build timeout (1,800 s in the task files). Pulled
inside the build, the huggingface__trl-5135 image did not arrive in 1,800 s on 2026-12-07, and all
its trials failed before the agent ran (EnvironmentStartTimeoutError).

When a job ends, its folder is scanned for the values of every provider key (from .env and the host
environment). A clean job is copied to runs/<job>; a job with a hit is NOT copied and the batch
stops. A tuning trial counts when Harbor ran the agent and Pi's session did not end on a provider or
network error. A held-out trial counts when Harbor ran the agent: it is reported as it ended, so a
session that ended on a rate limit or network error is not rerun. The one exception is a refusal
for our own account's quota, credit or spend, which says nothing about the configuration. If fewer trials count than the plan asks for,
the missing ones are run again as
runs/<job>-fill<k> (at most two fills per job per batch). Trials that did not count stay in runs/
and are reported apart by eval/summarize_runs.py.

After a task, its base image is removed (unless --keep-images) and build cache older than an hour
is pruned. A job is skipped when runs/ already holds enough counting trials, so a stopped batch can be
started again; a jobs/<job> folder left by a stopped batch is moved aside first.
--max-usd stops the batch before starting a task once the cost of this batch's finished jobs
(Harbor's cost_usd) reaches the limit. Harbor's figure comes from Pi's catalog prices, not from
what was paid: on the free tiers this project uses, actual spend is $0, so treat it as an
estimate. E's llm-judge calls are not in it.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
# Harbor's task cache: packages/<dataset org>/<task>/<digest>/environment/Dockerfile. Tuning tasks are
# under swe-rebench/, held-out tasks under ibragim-badertdinov/ (filled by Harbor on first use, or ahead
# of time by `harbor dataset download <dataset> --cache`).
TASK_CACHE = Path.home() / ".cache" / "harbor" / "tasks" / "packages"
sys.path.insert(0, str(Path(__file__).resolve().parent))
from run_config import is_credential  # noqa: E402  (one definition of "looks like a credential")

MAX_FILLS = 2


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def read_list(path: Path) -> list[str]:
    return [t.strip() for t in path.read_text(encoding="utf-8").splitlines() if t.strip() and not t.startswith("#")]


def load(p: Path):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def secret_values() -> dict[str, str]:
    """Values of every credential-like variable in .env and the host environment (12+ chars)."""
    vals: dict[str, str] = {}
    env_file = REPO / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                v = v.strip().strip('"')
                if len(v) >= 12:
                    vals[k.strip()] = v
    for k, v in os.environ.items():
        if is_credential(k) and len(v) >= 12:
            vals.setdefault(f"{k} (environment)", v)
    return vals


def scan(folder: Path, vals: dict[str, str]) -> list[str]:
    hits = []
    for p in folder.rglob("*"):
        if p.is_file():
            text = p.read_bytes().decode("utf-8", "ignore")
            hits += [f"{k} in {p.relative_to(REPO)}" for k, v in vals.items() if v in text]
    return hits


def base_image(task: str) -> str | None:
    for d in sorted(TASK_CACHE.glob(f"*/{task}/*/environment/Dockerfile")):
        for line in d.read_text(encoding="utf-8").splitlines():
            if line.startswith("FROM "):
                return line.split()[1]
    return None


def job_cost(job_dir: Path) -> tuple[float, str]:
    r = load(job_dir / "result.json")
    if not r:
        return 0.0, "no result.json"
    s = r.get("stats", {})
    rewards = []
    for ev in s.get("evals", {}).values():
        for value, trials in ev.get("reward_stats", {}).get("reward", {}).items():
            rewards += [value] * len(trials)
    errors = s.get("n_errored_trials", 0)
    return float(s.get("cost_usd") or 0.0), f"rewards {sorted(rewards)} errors {errors}"


# Refusals caused by our own account (credit or spend), not by the configuration under test.
# On the held-out list such a trial is flagged and rerun once access is restored.
ACCOUNT_REFUSAL = ("enforced_spend_limit_reached", "usage limits", "credit balance", "billing_error",
                   "insufficient_balance", "insufficient credit", "payment required", "402")


def account_refusal(err: str | None) -> bool:
    return bool(err) and any(w in err.lower() for w in ACCOUNT_REFUSAL)


def ended_on_error(tdir: Path) -> str | None:
    """The error message if the trial's Pi session ended on a provider or network error (last
    decision record has stopReason "error"). Its reward says nothing about the model."""
    dec = tdir / "agent" / "copperline" / "decisions.jsonl"
    if not dec.exists():
        return None
    lines = [l for l in dec.read_text(encoding="utf-8").splitlines() if l.strip()]
    if not lines:
        return None
    actual = json.loads(lines[-1]).get("actual") or {}
    return (actual.get("errorMessage") or "")[:120] if actual.get("stopReason") == "error" else None


def not_counted(tdir: Path) -> str | None:
    """Why a trial does not count, or None if it does."""
    r = load(tdir / "result.json")
    if not r:
        return "no result.json"
    if not r.get("agent_execution"):
        exc = (r.get("exception_info") or {}).get("exception_type") or "agent never ran"
        return f"agent never ran ({exc})"
    err = ended_on_error(tdir)
    if tdir.parent.name.startswith(("heldout-", "shared-")):
        # Held-out runs are reported as they ended (rate limits, timeouts and network errors
        # included). Only a refusal for our own credit or spend is rerun, and both are shown.
        return f"refused for our account's credit or spend: {err}" if account_refusal(err) else None
    if err is not None and (r.get("exception_info") or {}).get("exception_type") == "AgentTimeoutError":
        return None  # stopped by Harbor's time limit during a retry: it ran its full time and counts (N-12)
    return f"ended on error: {err}" if err is not None else None


def job_folders(job: str) -> list[Path]:
    runs = REPO / "runs"
    return [p for p in [runs / job, *sorted(runs.glob(f"{job}-fill*"))] if p.is_dir()]


def counted_trials(job: str) -> int:
    return sum(1 for d in job_folders(job) for t in d.iterdir()
               if t.is_dir() and (t / "result.json").exists() and not_counted(t) is None)


class Batch:
    def __init__(self, a: argparse.Namespace, log_path: Path):
        self.a = a
        self.log_path = log_path
        self.lock = threading.Lock()
        self.spent = 0.0
        self.stop = 0
        self.vals = secret_values()

    def log(self, msg: str) -> None:
        line = f"{now()}  {msg}"
        with self.lock:
            print(line, flush=True)
            with open(self.log_path, "a", encoding="utf-8") as fh:
                fh.write(line + "\n")

    def harbor(self, cfg: str, repeats: int, task: str, name: str) -> int:
        """One Harbor job. A job that ends without result.json never ran a trial (an SSL error while
        Harbor fetched the dataset manifest, 2026-12-07); it is retried, each failed attempt kept."""
        a = self.a
        cmd = [sys.executable, "-I", str(REPO / "harbor_adapter" / "run_config.py"), "--config", cfg,
               "--tasks", a.tasks, "--split", a.split, "--only", task, "--repeats", str(repeats),
               "--concurrency", str(min(repeats, 2)), "--job-name", name]
        env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1"}
        jobs = REPO / "jobs"
        jobs.mkdir(exist_ok=True)
        if (jobs / name).exists():
            stale = jobs / f"{name}.interrupted-{stamp()}"
            (jobs / name).rename(stale)
            self.log(f"{name}: moved a folder left by a stopped batch to {stale.name}")
        code = 1
        for attempt in range(1, 4):
            console = jobs / f"{name}.console.txt"
            with open(console, "w", encoding="utf-8") as out:
                code = subprocess.call(cmd, stdout=out, stderr=subprocess.STDOUT, env=env, cwd=str(REPO))
            if (jobs / name / "result.json").exists():
                break
            shutil.copy2(console, jobs / f"{name}.attempt{attempt}-no-result.console.txt")
            if (jobs / name).exists():
                (jobs / name).rename(jobs / f"{name}.attempt{attempt}-no-result")
            self.log(f"{name}: attempt {attempt} produced no result.json (exit {code}); retrying" if attempt < 3
                     else f"{name}: no result.json after 3 attempts (exit {code})")
            if attempt < 3:
                # Harbor fails fast when DNS is down; 30 s between tries all fell inside one outage on
                # 2026-12-12 (FAILURES.md F-05). Wait 2, then 4 minutes.
                time.sleep(120 * attempt)
        return code

    def keep(self, name: str, code: int) -> bool:
        """Scan and copy a finished job to runs/. False if a key was found (the batch stops)."""
        src, dst = REPO / "jobs" / name, REPO / "runs" / name
        if not (src / "result.json").exists() or dst.exists():
            return True
        hits = scan(src, self.vals)
        if hits:
            with self.lock:
                self.stop = 5
            self.log(f"KEY FOUND in {name}: {hits[:3]} - not copied; batch stopped")
            return False
        shutil.copytree(src, dst)
        for suffix in ("launch.txt", "console.txt"):
            f = REPO / "jobs" / f"{name}.{suffix}"
            if f.exists():
                shutil.copy2(f, dst / suffix)
        cost, summary = job_cost(dst)
        with self.lock:
            self.spent += cost
            total = self.spent
        self.log(f"done {name}: exit {code}, {summary}, cost ${cost:.4f} (batch ${total:.4f})")
        for t in sorted(p for p in dst.iterdir() if p.is_dir()):
            why = not_counted(t)
            if why:
                self.log(f"NOT COUNTED (rerun, do not score): {name}/{t.name}: {why}")
        return True

    def run_config(self, cfg: str, repeats: int, task: str) -> None:
        job = f"{self.a.split}-{cfg}-{task}"
        for rnd in range(MAX_FILLS + 1):
            have = counted_trials(job)
            need = repeats - have
            if need <= 0:
                if rnd == 0:
                    self.log(f"skip {job} ({have} counting trials in runs/)")
                return
            if self.stop:
                return
            name = job
            if (REPO / "runs" / job).exists():
                k = 1
                while (REPO / "runs" / f"{job}-fill{k}").exists():
                    k += 1
                name = f"{job}-fill{k}"
                if k > MAX_FILLS * 3:  # fills from earlier batches too; stop somewhere
                    self.log(f"{job}: {have}/{repeats} counting trials after {k - 1} fills; giving up")
                    return
                self.log(f"{job}: {have}/{repeats} trials count; running {need} more as {name}")
            code = self.harbor(cfg, need, task, name)
            if not self.keep(name, code):
                return
            if not (REPO / "runs" / name).exists():
                return  # no result after 3 attempts; logged
        need = repeats - counted_trials(job)
        if need > 0:
            self.log(f"{job}: still {need} short after {MAX_FILLS} fills")

    def pull(self, img: str) -> bool:
        if subprocess.run(["docker", "image", "inspect", img], capture_output=True).returncode == 0:
            return True
        # Backoff between attempts: on 2026-12-12 all three immediate retries failed inside one
        # second during a DNS outage and two held-out tasks were skipped (FAILURES.md F-05).
        waits = [0, 30, 60, 120, 240, 300]
        for attempt, wait in enumerate(waits, 1):
            if wait:
                time.sleep(wait)
            t0 = time.monotonic()
            r = subprocess.run(["docker", "pull", "-q", img], capture_output=True, text=True,
                               encoding="utf-8", errors="replace")
            if r.returncode == 0:
                self.log(f"pulled {img} in {time.monotonic() - t0:.0f} s")
                return True
            self.log(f"pull {img} failed (attempt {attempt}): {r.stderr.strip()[:200]}")
        return False

    def task(self, i: int, n: int, task: str, jobs: list[tuple[str, int]]) -> None:
        a = self.a
        with self.lock:
            stop_msg = ""
            if not self.stop and self.spent >= a.max_usd:
                self.stop = 4
                stop_msg = f"STOP: spent ${self.spent:.2f} >= max ${a.max_usd:.2f} before task {task}"
            stopped = bool(self.stop)
        if stop_msg:
            self.log(stop_msg)
        if stopped:
            return
        self.log(f"task {i}/{n} {task}: {', '.join(f'{c}x{r}' for c, r in jobs)}")
        todo = [(c, r) for c, r in jobs if counted_trials(f"{a.split}-{c}-{task}") < r]
        if not todo:
            self.log(f"skip task {task} (runs/ complete)")
            return
        if a.dry_run:
            self.log(f"dry run: would run {', '.join(c for c, _ in todo)} on {task}")
            return
        img = base_image(task)
        if img is None:
            self.log(f"{task}: no Dockerfile in Harbor's task cache; Harbor will pull inside the build")
        elif not self.pull(img):
            self.log(f"{task}: image not pulled; task skipped (rerun the batch later)")
            return
        def staggered(k_cr: tuple[int, tuple[str, int]]) -> None:
            # F-11: configurations of one task started together raced to unpack the same package into
            # Harbor's task cache (~/.cache/harbor/tasks/packages); the losers failed before the agent ran.
            # The first configuration unpacks and builds alone; the others start a little later.
            k, (c, r) = k_cr
            if k:
                time.sleep(min(k, 1) * a.stagger)
            self.run_config(c, r, task)

        with ThreadPoolExecutor(max_workers=max(1, a.parallel)) as pool:
            list(pool.map(staggered, enumerate(todo)))
        if img and not a.keep_images:
            r = subprocess.run(["docker", "rmi", img], capture_output=True, text=True)
            self.log(f"removed image {img}" if r.returncode == 0 else f"could not remove {img}: {r.stderr.strip()[:200]}")
            subprocess.run(["docker", "builder", "prune", "-f", "--filter", "until=1h"], capture_output=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--plan", required=True, help="CONFIG:REPEATS,... e.g. A:3,D:1,E:1,B:1")
    ap.add_argument("--tasks", required=True)
    ap.add_argument("--split", default="tuning", choices=["tuning", "heldout", "shared"])
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--parallel", type=int, default=2, help="jobs of one task running at once")
    ap.add_argument("--task-parallel", type=int, default=1, help="tasks in flight at once")
    ap.add_argument("--stagger", type=int, default=90,
                    help="seconds the other configurations of a task wait after the first starts (F-11)")
    ap.add_argument("--max-usd", type=float, default=40.0)
    ap.add_argument("--keep-images", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    plan = [(c.split(":")[0], int(c.split(":")[1]) if ":" in c else 1) for c in a.plan.split(",")]
    tasks = read_list(REPO / a.tasks)
    if a.only:
        tasks = [t for t in tasks if t in set(a.only)]
    (REPO / "jobs").mkdir(exist_ok=True)
    b = Batch(a, REPO / "jobs" / f"batch-{stamp()}.log")
    b.log(f"batch plan={a.plan} tasks={len(tasks)} split={a.split} parallel={a.parallel} "
          f"task_parallel={a.task_parallel} max_usd={a.max_usd}")

    def guarded(it: tuple[int, str]) -> None:
        i, task = it
        try:
            b.task(i, len(tasks), task, plan)
        except Exception as exc:  # one task's crash must not stop the others
            b.log(f"task {task} crashed: {type(exc).__name__}: {exc}")

    with ThreadPoolExecutor(max_workers=max(1, a.task_parallel)) as tp:
        list(tp.map(guarded, enumerate(tasks, 1)))
    if b.stop:
        b.log(f"batch stopped (code {b.stop}), cost ${b.spent:.4f}")
        return b.stop
    b.log(f"batch finished, cost ${b.spent:.4f}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
