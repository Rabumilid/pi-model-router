# copperline-router

copperline-router is a plugin (an extension) for the Pi coding agent that picks a model and a reasoning effort before every LLM call in a Pi session, and for sub-tasks the agent hands off with its `delegate` tool, which runs a fresh Pi process on a written spec. The pool has two models: NVIDIA Nemotron 3 Ultra (cheap tier) and Google Gemini 4 Hydrogen (strong tier). A decision engine gives advice: `rules` uses no LLM, `llm-judge` asks the policy's `judge_tier` model (the cheap tier). The policy in [`policy/routing-policy.yaml`](policy/routing-policy.yaml) decides, and its floors for sensitive paths hold whatever the engine or the task text says. Before each call the plugin estimates what staying and switching would cost from the prompt size, each model's cache profile and reference prices; it writes one JSONL record per call and per sub-task with the usage the provider reported, explains itself with `/route`, prints a receipt at the end of each run, and `/route off` pins Pi to one model.

How it works, and its limits: [DESIGN.md](DESIGN.md), [KNOWN_GAPS.md](KNOWN_GAPS.md). The policy in plain words: [POLICY.md](POLICY.md).

**Costs.** Both models run on free tiers, so actual spend is $0. Every dollar figure the plugin and the scripts report is a **reference cost**: an ESTIMATE of what the same tokens would cost at the provider's paid prices (`plugin/src/prices.ts`). Nemotron's reference price is not set yet ([TODO-ME]), so its tokens count as $0.

**Held-out runs.** [TODO-ME: the held-out rules and date for your cohort.] A (Hydrogen pinned), B (Nemotron pinned) and Best each run once on every held-out id. Best is [TODO-ME: chosen after your tuning runs].

## Pinned versions

| What | Version | Where it is set |
|---|---|---|
| Pi | `@earendil-works/pi-coding-agent` 1.8.0 | Harbor: `--ak version=1.8.0` (`harbor_adapter/run_config.py`); sandbox: `docker/pi-sandbox/Dockerfile`; unit tests: `plugin/package.json` |
| Harbor | 0.28.0 | the `harbor` command on the host |
| Agent adapter | `harbor_adapter.routed_pi:RoutedPi`, a subclass of Harbor's built-in Pi agent (`harbor.agents.installed.pi.Pi`) | Harbor imports it from `-a harbor_adapter.routed_pi:RoutedPi`; `run_config.py` puts the repository root on `PYTHONPATH` |
| Node | 22 in Harbor's task containers (Harbor installs it with nvm); 24 in the sandbox image (`node:24-bookworm-slim`) | Harbor's Pi install; `docker/pi-sandbox/Dockerfile` |
| Plugin | copperline-router 2.0.0 | `package.json`, `plugin/package.json`, `PLUGIN_VERSION` in `plugin/src/index.ts` |
| Policy | 2.2.0 | `policy/routing-policy.yaml` (`version`) |
| Runtime dependency | `yaml` 2.8.1 | `plugin/package-lock.json` |
| Pi's retry settings in Harbor runs | `retry.maxRetries` 6, `retry.baseDelayMs` 5000, `retry.maxAgentDelayMs` 60000 | `harbor_adapter/routed_pi.py` (`PI_RETRY_SETTINGS`), written to `~/.pi/agent/settings.json` in each task container |

Every run writes a `plugin_loaded` event with the plugin, Pi, Node and policy versions, the policy file's hash, the engine (and the name asked for, `engine_requested`) and the Harbor adapter.

## Install

Into Pi 1.8.0, one command (inside the container or machine where Pi runs):

```sh
pi install git:[TODO-ME: your repository, e.g. github.com/<you>/<repo>]
```

The repository root is a Pi package (`package.json`, key `pi.extensions` → `plugin/src/index.ts`). Pi clones the repository, installs the one runtime dependency (`yaml` 2.8.1), and loads the router in every session. Pi supplies its own packages (`@earendil-works/pi-coding-agent`, `typebox`) to the extension, so they are peer dependencies only. [TODO-ME: check the `git:` install from your repository in a fresh container.]

For the unit tests and the type check, on the host: `npm --prefix plugin ci`, then `npm --prefix plugin test`, and for the type check `npx tsc --noEmit` inside `plugin/`. This installs `plugin/package-lock.json`: `yaml`, Pi 1.8.0 (types only), TypeScript and Node types.

We run Pi only inside Docker containers, never on the host. In Harbor runs nothing else is needed: Harbor's Pi agent installs Pi 1.8.0 in each task container, then `RoutedPi.install()` copies `plugin/src`, `plugin/package.json`, `plugin/node_modules/yaml` and `policy/` to `/opt/copperline-router` and checks the extension file is there. `RoutedPi.build_cli_flags()` adds `--extension /opt/copperline-router/plugin/src/index.ts` to every Pi command.

To run Pi with the plugin by hand, build the sandbox image (Pi 1.8.0 on Node 24) with `docker build -t copperline-pi-sandbox:1.8.0 docker/pi-sandbox`, mount the repository at `/opt/copperline-router`, and load the plugin for one run with `-e /opt/copperline-router/plugin/src/index.ts --provider google --model copperline-router`. [`tests/smoke/run_smoke.sh`](tests/smoke/run_smoke.sh) is a worked example. `pi --list-models` inside the image shows the models your keys unlock.

## Run on a list of task ids

The held-out runs, in one command. The file has one task id per line:

```sh
python -I harbor_adapter/run_batch.py --split heldout --plan A:1,B:1,D:1 --tasks tasks/heldout.txt --parallel 1 --max-usd 15
```

It runs A, B and D once on each id (replace D with Best once chosen). `--parallel 1` runs them one after another: B and D then do not share NVIDIA's rate limit, and D does not read a cache A has just written. Each finished job is scanned for keys before it is copied to `runs/heldout-<config>-<task>/`. A held-out trial is reported as it ended; a trial whose agent never started, or one refused for the account's own quota or billing, is rerun, and the first try stays listed and flagged. `--max-usd` is a limit on the reference cost (an estimate), not on money spent.

The tables come from:

```sh
python -I eval/summarize_runs.py --split heldout --json eval/out/heldout-rows.json
```

Docker must be running, and the keys come from `.env` (see below).

### One configuration

```sh
python -I harbor_adapter/run_config.py --config D --tasks tasks/tuning.txt --repeats 1
```

| Flag | Meaning |
|---|---|
| `--config` | `A`, `B`, `D` or `E` |
| `--tasks` | a file with one task name per line; lines starting with `#` are skipped |
| `--split` | `tuning` (default; dataset `swe-rebench/swe-rebench-leaderboard`) or `heldout` (`ibragim-badertdinov/swe-rebench-07-2026`) |
| `--repeats` | samples per task (Harbor's `-k`), default 1 |
| `--concurrency` | trials at once (Harbor's `-n`), default 1 |
| `--only` | run only these task names from the list |
| `--job-name` | default `<split>-<config>-<UTC time>` |
| `--dry-run` | print the Harbor command and stop |

`run_config.py` builds and runs `harbor run -d <dataset> -a <agent> -m <model> -k … -n … -o jobs … -i "*<task>" …`, adding `--ak version=1.8.0` and the configuration's settings as `--ae`. Output goes to `jobs/<job>/` (git-ignored).

Several configurations over a task list, one Harbor job per task and configuration:

```sh
python -I harbor_adapter/run_batch.py --plan A:1,B:1,D:1,E:1 --tasks tasks/tuning.txt --max-usd 40
```

`run_batch.py` copies each finished job to `runs/<split>-<config>-<task>/` after checking it for keys, reruns trials where the agent never ran or Pi ended on a provider error (as `-fill<k>`), and stops before a new task once the batch's reference cost reaches `--max-usd`. Other flags: `--split`, `--only`, `--parallel`, `--task-parallel`, `--keep-images`, `--dry-run`.

## Configurations

As implemented in `harbor_adapter/run_config.py` (`CONFIGS`). Every configuration loads the plugin and gets `COPPERLINE_CONFIG=<letter>`.

| | Harbor agent | Model selected | Plugin | Keys passed |
|---|---|---|---|---|
| A | `RoutedPi` | `google/gemini-4-hydrogen` | observer (`COPPERLINE_ROUTER=off`): records and receipt, no routing | `GEMINI_API_KEY` |
| B | `RoutedPi` | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | observer | `NVIDIA_API_KEY` |
| C | pi-jev-router | not run: no TypeSafe/Jev credentials (KNOWN_GAPS.md); not in `run_config.py` | - | - |
| D | `RoutedPi` | `google/copperline-router` (the router) | routing on, engine `rules` | `GEMINI_API_KEY`, `NVIDIA_API_KEY` |
| E | `RoutedPi` | `google/copperline-router` | routing on, engine `llm` (llm-judge on the cheap tier, Nemotron) | `GEMINI_API_KEY`, `NVIDIA_API_KEY` |

The router's tiers (policy 2.2.0): cheap `nvidia/nvidia/nemotron-3-ultra-550b-a55b` (NVIDIA Developer Program, free; reference price [TODO-ME]), strong `google/gemini-4-hydrogen` (Gemini API free tier; reference $1.50 in / $7.50 out / $0.075 cached input per million tokens). `/route off` pins Hydrogen, configuration A's model.

## What the engineer sees and controls

All in `plugin/src/index.ts`:

- **`/route`** explains the last five decisions in plain words: which model ran and at what effort, why, the rule that fired, whether the cache was warm (or assumed warm, with the worst case), the stay and switch estimates, and the reference cost.
- **`/route receipt`** shows the receipt so far; **`/route policy`** shows the policy version, tiers, pinned model, floors, ceiling, latency target and engine.
- **`/route off`** is the switch-off. It selects the policy's pinned model, `google/gemini-4-hydrogen` at medium effort, and logs a `routing_off` event; later calls are recorded as `routing_off:pinned`, and sub-tasks use the pinned model. **`/route on`** selects the router again.
- **`COPPERLINE_ROUTER=off`** at start-up does the same for a whole run, as in A and B: the plugin only observes, and if the router model is selected it pins the pinned model. The `delegate` tool is then not registered, and `/route on` later does not add it.
- **The receipt.** When each run ends the plugin writes `receipt.txt`, `receipt.json` and `route.txt` (every decision explained) next to the decision records, and shows the receipt in the UI, or on stderr when there is no UI. It lists calls, sub-tasks, switches, the model mix, reference cost split into cached input, uncached input, output and decision engine, the llm-judge's calls, provider attempts by HTTP status, the cache hit rate, the cost of the same calls repriced on the pinned model (ESTIMATE), and the router's own decision time.
- **Decision records.** One JSONL line per decision in `decisions.jsonl`: engine inputs and output, the rule that fired and why, the floor, the stay and switch estimates (with any assumption and worst case), the provider-reported usage including cached input, the HTTP attempts behind the call, the estimate check, and `outcome`. The plugin writes `outcome: null`, because Pi exits before Harbor's verifier runs the tests; `eval/assemble_traces.py` fills it in from Harbor's reward when it copies the records to `traces/`. Other events (`plugin_loaded`, `compaction`, `direct_request`, `judge_call`, `provider_response` for statuses of 400 and above, `model_select`, `routing_off`, `routing_on`) go to `events.jsonl`. The folder is `COPPERLINE_TRACE_DIR`; by default `~/.pi/agent/copperline-router/<session id>`, and in Harbor `/logs/agent/copperline`, which Harbor syncs to `jobs/<job>/<trial>/agent/copperline/`.
- In Pi's interactive UI the status line shows `route <model>/<effort> · <rule>`.

Plugin settings, all environment variables (header of `plugin/src/index.ts`): `COPPERLINE_ENGINE` (`rules` default, or `llm`; an unknown name runs `rules` and is recorded as `rules`), `COPPERLINE_ROUTER` (`on`/`off`), `COPPERLINE_POLICY` (policy file; default `policy/routing-policy.yaml`), `COPPERLINE_VIRTUAL_PROVIDER` (provider the router model is listed under; default the pinned model's provider, `google`), `COPPERLINE_TRACE_DIR`, `COPPERLINE_CONFIG`, `COPPERLINE_TASK_ID`, `COPPERLINE_JUDGE_MODEL` (default the policy's `judge_tier` model), and `COPPERLINE_PI_BIN` (the `pi` binary for sub-tasks; default the running Pi).

## Keys and safety

- API keys live only in `.env` at the repository root, which git ignores (`.gitignore`; template in `.env.example`: `GEMINI_API_KEY`, `NVIDIA_API_KEY`). The plugin never reads `.env`.
- Google states that data sent on the Gemini API free tier is used to improve its products. Do not send code you may not share.
- Pi has no permission prompts, so it runs only inside Docker: Harbor's task containers, or the sandbox image.
- `run_config.py` reads `.env` and the host environment and passes on only the keys the configuration lists; every other credential-like variable (names ending in `_API_KEY`, `_TOKEN`, `_SECRET`, `_SECRET_KEY`, `_ACCESS_KEY`, `_ACCESS_KEY_ID`) is removed from Harbor's environment, and a missing key stops the run. Harbor forwards the key of the selected model's provider into the container. `RoutedPi` adds `GEMINI_API_KEY` and `NVIDIA_API_KEY` only if they are in Harbor's environment, that is, only when the configuration lists them.
- `run_batch.py` scans every finished job folder for the value of every key in `.env` and every credential-like host variable; a job with a hit is not copied to `runs/`, and the batch stops.
- `python -I harbor_adapter/scan_keys.py` scans the files git tracks or would add (every file except `.env`, `node_modules` and `jobs` when there is no git), and prints only key names and counts, never a value. `--patterns` also counts key-shaped strings, in files and in git history.

## Where things are

| Path | What |
|---|---|
| `policy/routing-policy.yaml`, `POLICY.md` | The policy file and its plain-words description, with the change log |
| `plugin/src/` | The plugin: `index.ts` (Pi glue, `/route`, the `delegate` tool), `policy.ts`, `engines/rules.ts`, `engines/llm.ts`, `switchcost.ts`, `prices.ts`, `features.ts`, `subtask.ts`, `trace.ts`, `receipt.ts`, `types.ts` |
| `plugin/tests/router.test.ts` | Unit tests (`npm --prefix plugin test`) |
| `harbor_adapter/` | `routed_pi.py` (the adapter), `run_config.py` (one configuration), `run_batch.py` (several), `scan_keys.py` (key scan) |
| `tasks/` | `tuning.txt` (20 tuning tasks), `TUNING.md` (how they were chosen) |
| `runs/` | Harbor output of runs, copied by `run_batch.py`: per-trial `result.json`, Pi's session and output, and `agent/copperline/` with the decision records, events, receipt and `route.txt` |
| `traces/`, `eval/assemble_traces.py` | Decision records per trial, `traces/<split>/<config>/<task>/<trial>.jsonl`, with `outcome` filled in from Harbor's verifier. Written by `python -I eval/assemble_traces.py` from `runs/`, which it does not change |
| `eval/summarize_runs.py`, `eval/paired.py` | Per-trial and per-configuration tables from `runs/`: pass rate, reference costs as routed and repriced on Hydrogen, cache hit rate, latency, switches; and each configuration against A, task by task |
| `eval/claims_check.py`, `eval/estimate_error.py` | Recount figures for CLAIMS.md from the decision records: calls answered by the chosen model, cache kept across effort changes, latency; and the switch-cost estimate's error against reported usage |
| `eval/replay.ts`, `REPLAY.md` | The replay: `node eval/replay.ts --policy <yaml>` re-decides every logged call of the routed runs with the plugin's own code and another policy, from Pi's saved sessions, with no model calls |
| `eval/injection_test.ts` | The injection test: first-call decisions of both engines on the tuning tasks with routing instructions added to the task text; writes `eval/injection/` |
| `CLAIMS.md`, `FAILURES.md`, `KNOWN_GAPS.md` | Claims with confidence and evidence, failures seen, known gaps |
| `docs/landscape-check-2026-12-07.md` | Routers released since 5 December (the original author's check) |
| `docker/pi-sandbox/` | The sandbox image |
| `tests/` | The mid-run probe, smoke runs, the live cache check, the sub-task demo, Pi's retry classification |

## Credits, and which parts are ours

This repository started as another trainee's copperline-router (policy 1.0.0–1.5.0, three tiers on Anthropic and NVIDIA). Its run records were removed; the code was moved to the two-model pool, a cache-profile switch-cost model and status-based provider-error handling (POLICY.md change log).

| Source | What we used | Where |
|---|---|---|
| Pi's subagent example, `examples/extensions/subagent/` in `@earendil-works/pi-coding-agent` 1.8.0 (MIT) | Read, and the starting point for the sub-task runner: start a separate `pi` process in JSON print mode without a session, and add up its usage from its `message_end` events. Cut down to one child per call | `plugin/src/subtask.ts` (its header says so), `plugin/src/index.ts` |
| Pi's documentation (`docs/virtual-models.md`, `docs/extensions.md`) | Read. The router uses Pi's public extension API as documented: `registerVirtualModel` and `route()`, events (including `after_provider_response`), `registerCommand`, `registerTool` | `plugin/src/index.ts` |
| Pi 1.8.0's code, `@earendil-works/pi-coding-agent` | Read, not documented: which provider errors Pi retries, and that it treats 413 as a context overflow | policy section 9; KNOWN_GAPS.md |
| Harbor 0.28.0's Pi agent, `harbor.agents.installed.pi.Pi` | Subclassed. Harbor's install step and Pi command line are used unchanged | `harbor_adapter/routed_pi.py` |
| Google's Gemini pricing and caching pages (read 2026-12-10) | Hydrogen's reference prices and cache profile | `plugin/src/prices.ts` |
| pi-router 0.7.0 (jiangge, MIT) | Its README was read by the original author; not installed or run, and no code from it is in this repository. Its quota cooldown was the idea behind policy section 9's "avoid the tier for the rest of the task" | `docs/landscape-check-2026-12-07.md`; `plugin/src/policy.ts` |
| pi-jev-router | Not forked, installed or run; configuration C was not run | - |
| `yaml` 2.8.1 (ISC) | Parses the policy file | `plugin/src/policy.ts` |

Everything else is ours or the original author's: the policy and its rules, both engines, the switch-cost model, session features and signals, decision records, receipts, `/route`, the spec format and routing of sub-tasks, the Harbor adapter's additions, the run and evaluation scripts and the tests. It was written with coding agents (Claude Code), as the brief allows.
