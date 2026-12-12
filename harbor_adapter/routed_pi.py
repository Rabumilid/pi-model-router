"""Harbor agent adapter: Harbor's built-in Pi agent plus the Copperline router.

Use with:  harbor run --agent harbor_adapter.routed_pi:RoutedPi --ak version=1.8.0 ...
(PYTHONPATH must contain the repository root; harbor_adapter/run_config.py does it.)

What it adds to harbor.agents.installed.pi.Pi (Harbor 0.28.0):
  * install(): runs Harbor's Pi install (retried up to 3 times, see below), then
    uploads plugin/ (src, package.json, node_modules/yaml) and policy/ to
    /opt/copperline-router. Every model in the pool is in Pi 1.8.0's own catalog, so
    no models.json is needed.
  * build_cli_flags(): appends --extension /opt/copperline-router/plugin/src/index.ts,
    so the plugin loads in every configuration. A and B run it with
    COPPERLINE_ROUTER=off: a pinned observer that only writes records and receipts.
  * extra env: forwards GEMINI_API_KEY and NVIDIA_API_KEY when run_config.py lets them
    through (both explicitly, so a routed run does not depend on Harbor finding the key for
    the virtual <pinned provider>/copperline-router model, nvidia/ from policy 2.4.0),
    the router settings, the trace directory (/logs/agent/copperline, which Harbor
    syncs to jobs/<job>/<trial>/agent/copperline) and the task id.
Nothing else in Harbor's Pi adapter changes: same install, same `pi --print --mode json`.
"""

from __future__ import annotations

import asyncio
import os
import shlex
import shutil
import tempfile
from pathlib import Path, PurePosixPath

from harbor.agents.installed.base import NonZeroAgentExitCodeError
from harbor.agents.installed.pi import Pi

REPO = Path(__file__).resolve().parent.parent
REMOTE = PurePosixPath("/opt/copperline-router")
EXTENSION = REMOTE / "plugin" / "src" / "index.ts"

# The pool's two providers (policy 2.x): Gemini (strong) and NVIDIA (cheap). Only keys that
# run_config.py let through are in the environment, so A gets only Gemini's and B only NVIDIA's.
FORWARD_FROM_HOST = ("GEMINI_API_KEY", "NVIDIA_API_KEY")
INSTALL_ATTEMPTS = 3
# Pi's agent-level retry settings (~/.pi/agent/settings.json; Pi docs/settings.md, "Network and
# retries"). Pi's default is 3 retries from 2 s (about 14 s in all). NVIDIA's free API limits
# requests per minute, so B trials ended on `429 Too Many Requests` before the limit reset
# (FAILURES.md N-12). 6 retries from 5 s, capped at 60 s, wait out a minute. Same for every Pi
# configuration; a routed run moves up a tier on the first retry anyway (policy section 9).
# 15 attempts, 5 s doubling to a 90 s cap: about 18 minutes before a session gives up on a
# rate-limited account. Was 6 attempts / 60 s cap (about 3 minutes) until 2026-12-12, which
# ended held-out sessions on NVIDIA 429 bursts when several trials shared the key (FAILURES.md F-07).
PI_RETRY_SETTINGS = '{"retry": {"maxRetries": 15, "baseDelayMs": 5000, "maxAgentDelayMs": 90000}}'


NVM_DIR_FIX = (
    'if [ -n "${XDG_CONFIG_HOME:-}" ] && [ ! -e "$HOME/.nvm" ]; then '
    'mkdir -p "$XDG_CONFIG_HOME/nvm" && ln -s "$XDG_CONFIG_HOME/nvm" "$HOME/.nvm" && '
    'echo "copperline: ~/.nvm -> $XDG_CONFIG_HOME/nvm"; fi'
)


class RoutedPi(Pi):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        for key in FORWARD_FROM_HOST:
            if os.environ.get(key):
                self._extra_env.setdefault(key, os.environ[key])
        self._extra_env.setdefault("COPPERLINE_TRACE_DIR", str(self.environment_logs_dir / "copperline"))
        self._extra_env.setdefault("COPPERLINE_HARBOR", "harbor-0.28.0/routed-pi")
        trial = Path(self.logs_dir).parent.name  # <task>__<suffix>
        self._extra_env.setdefault("COPPERLINE_TASK_ID", trial.rsplit("__", 1)[0] if "__" in trial else trial)
        self._extra_env.setdefault("COPPERLINE_TRIAL", trial)

    @staticmethod
    def _stage() -> Path:
        """Copy only what the plugin needs at run time into a temp dir."""
        stage = Path(tempfile.mkdtemp(prefix="copperline-stage-"))
        plugin = REPO / "plugin"
        shutil.copytree(plugin / "src", stage / "plugin" / "src")
        shutil.copy2(plugin / "package.json", stage / "plugin" / "package.json")
        shutil.copytree(plugin / "node_modules" / "yaml", stage / "plugin" / "node_modules" / "yaml")
        shutil.copytree(REPO / "policy", stage / "policy")
        return stage

    async def install(self, environment) -> None:
        # Harbor's Pi install (nvm + `npm install -g`) failed once on 2026-12-07 inside the
        # task container and passed when re-run by hand in the same image (observed by the
        # original author of this repository): a transient download failure. Harbor
        # reports it as NonZeroAgentExitCodeError, which --retry-include NetworkConnectionError
        # does not cover, so the install step itself is retried here (3 attempts).
        # The held-out images (swerebenchv2, 07-2026 window) set XDG_CONFIG_HOME=/workspace/.config.
        # nvm's installer then installs into $XDG_CONFIG_HOME/nvm, while Harbor 0.28.0's Pi agent
        # sources ~/.nvm/nvm.sh everywhere, so every held-out trial failed before the agent ran
        # (FAILURES.md F-04). Point ~/.nvm at nvm's chosen directory first. No-op without XDG_CONFIG_HOME.
        await self.exec_as_agent(environment, command=NVM_DIR_FIX)
        for attempt in range(1, INSTALL_ATTEMPTS + 1):
            try:
                await super().install(environment)
                break
            except NonZeroAgentExitCodeError as exc:
                if attempt == INSTALL_ATTEMPTS:
                    raise
                Path(self.logs_dir).mkdir(parents=True, exist_ok=True)
                note = Path(self.logs_dir) / f"install-attempt-{attempt}-failed.txt"
                note.write_text(str(exc)[-4000:], encoding="utf-8")
                await asyncio.sleep(10 * attempt)
        stage = self._stage()
        try:
            await environment.upload_dir(stage, REMOTE.as_posix())
        finally:
            shutil.rmtree(stage, ignore_errors=True)
        await self.exec_as_root(environment, command=f"chmod -R a+rX {shlex.quote(REMOTE.as_posix())}")
        await self.exec_as_agent(
            environment,
            command=f"test -f {shlex.quote(EXTENSION.as_posix())}",
        )
        await self.exec_as_agent(
            environment,
            command=(
                "mkdir -p ~/.pi/agent && if [ -f ~/.pi/agent/settings.json ]; then "
                "echo 'copperline: ~/.pi/agent/settings.json exists, retry settings not written' >&2; "
                f"else printf '%s\\n' {shlex.quote(PI_RETRY_SETTINGS)} > ~/.pi/agent/settings.json; fi"
            ),
        )

    def build_cli_flags(self) -> str:
        base = super().build_cli_flags()
        ext = f"--extension {shlex.quote(EXTENSION.as_posix())}"
        return f"{base} {ext}".strip()
