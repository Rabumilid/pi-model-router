# copperline-router

A model router **inside** the [Pi coding agent](https://www.npmjs.com/package/@earendil-works/pi-coding-agent).
Before every LLM call, and for every sub-task handed to a fresh context, it decides which model does the
next piece of work. The rules live in one readable policy file, every decision is priced and logged, and
one command turns routing off.

It is a **model** router, not a harness router: Pi's tools, prompts, loop and context handling stay
exactly as they are. The plugin only chooses the model (and effort, where a model supports it).

> **Result in one line:** on ten held-out SWE-rebench tasks, the router (Best) passed **2/10**, the
> strongest pinned model (A) **4/10** and the cheapest pinned model (B) **5/10**, under heavy throttling
> on a free API. Routing did not pay off here. The memo's recommendation is **"not yet"**
> ([MEMO.md](MEMO.md)).

---

## Contents

1. [How it works, in 60 seconds](#how-it-works-in-60-seconds)
2. [Results](#results)
3. [Quick start](#quick-start)
4. [What the engineer sees and controls](#what-the-engineer-sees-and-controls)
5. [Reproduce the evaluation](#reproduce-the-evaluation)
6. [Pinned versions](#pinned-versions)
7. [Configurations](#configurations)
8. [Keys and safety](#keys-and-safety)
9. [Where things are](#where-things-are)
10. [Documents](#documents)
11. [Credits, and which parts are ours](#credits-and-which-parts-are-ours)

---

## How it works, in 60 seconds

```
 Pi asks for the next LLM call
            │
            ▼
 ┌─────────────────────┐   advice: tier + effort + confidence
 │  Decision engine    │──────────────────────────────┐
 │  rules (no LLM)  or │                              │
 │  llm-judge          │                              ▼
 └─────────────────────┘               ┌──────────────────────────────┐
                                       │  Policy (routing-policy.yaml) │
  session signals: failed commands,    │  1. step up / step down       │
  failing tests, repeated edits,  ───► │  2. cost ceiling per task     │
  calls without progress               │  3. floors for payments/,     │
                                       │     auth/, migrations/ ...    │
  switch-cost estimate: prompt size,   │  4. when NOT to switch        │
  cache warm or cold, prices      ───► │     (payback, max switches)   │
                                       └──────────────┬───────────────┘
                                                      │ model for this call
                                                      ▼
                         Pi sends the request · plugin logs the decision + the provider's usage
```

- **Two engines, one interface.** `rules` uses no LLM; `llm-judge` asks the cheap model. Swap them with
  `COPPERLINE_ENGINE`; the policy file does not change.
- **The engine only advises; the policy decides.** Floors for sensitive paths are applied *after* the
  engine, so nothing in the task text can push work below them.
- **Every switch is priced first.** Staying vs switching is estimated from the prompt size, whether the
  cache is still warm, and each provider's prices (including cache-write premiums), then checked against
  the tokens the provider actually reported.
- **Two levels of routing.** Between calls in one session (`route()`), and for sub-tasks the agent hands
  to a fresh Pi process with a written spec (the `delegate` tool).
- **Context is left alone.** The plugin assembles context only for a sub-task's spec. Compaction is
  treated as a cache reset.

Details: [DESIGN.md](DESIGN.md) (two pages). The rules in plain words: [POLICY.md](POLICY.md).

**Model pool (policy 2.4.1):**

| Tier | Model | Reference price per 1M tokens (in / cached / out) |
|---|---|---|
| cheap | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | $0.50 / $0.10 / $2.20 |
| strong (and the pinned model) | `nvidia/moonshotai/kimi-k3.1-pro` | $2.00 / $0.20 / $10.00 |

Both run on NVIDIA's free API, so **actual spend is $0**. Every dollar figure in this repository is a
**reference cost**: an estimate of what the same tokens would cost at list prices (secondary sources;
see Credits). The tuning runs used Google Gemini 4 Hydrogen as the strong model; its free tier (20
requests a day) could not finish one held-out task, so it was replaced before any held-out A or Best
trial ([FAILURES.md](FAILURES.md) F-06).

---

## Results

Ten held-out tasks, each run once per configuration through Harbor. Full table and per-task detail:
[RESULTS.md](RESULTS.md).

| Configuration | Passed | Reference cost per passed task | Cache hit rate | Median latency per call | Model switches |
|---|---|---|---|---|---|
| A: Kimi K3.1 Pro pinned (strongest) | 4 / 10 | $0.82 | 82% | 34.2 s | 0 |
| B: Nemotron 3 Ultra pinned (cheapest) | 5 / 10 | $1.34 | 95% | 5.2 s | 0 |
| Best: router, `rules` engine | 2 / 10 | $2.27 | 92% | 5.3 s | 9 |

Why: NVIDIA's free tier refused 1,407 requests across the runs, and most trials hit Harbor's 50-minute
limit while waiting. Each time the router started on Kimi, overload errors pushed it down to Nemotron,
as the policy says, so 94% of its calls ran on the cheap model. Ten tasks with one trial each cannot
separate a two-pass difference from noise ([CLAIMS.md](CLAIMS.md)).

**Held-out tasks.** No shared id list reached us, so [HELDOUT.md](HELDOUT.md) is the scaffold's file,
unchanged (empty). The ten ids are a seeded draw (`eval/select_heldout.py`, seed 20261211, fixed before
any held-out run): two per language (Go, Java, Python, Rust, TypeScript) from
`ibragim-badertdinov/swe-rebench-07-2026`, none used for tuning. List: [tasks/heldout.txt](tasks/heldout.txt).
Best is configuration **D** (rules engine), chosen in the tuning pass ([tasks/TUNING.md](tasks/TUNING.md)).

---

## Quick start

### 1. Install the plugin into Pi 1.8.0

Run this inside the container where Pi runs. Pi has no permission prompts, so never run it on a machine
that holds your own credentials.

```sh
pi install git:github.com/Rabumilid/pi-model-router
```

The repository root is a Pi package (`package.json` → `pi.extensions` → `plugin/src/index.ts`). Pi clones
it, installs the one runtime dependency (`yaml` 2.8.1) and loads the router in every session. (The `git:`
install was not tested in a fresh container; Harbor runs load the plugin with `--extension` instead.)

### 2. Add your keys

```sh
cp .env.example .env      # then fill in NVIDIA_API_KEY (and GEMINI_API_KEY for the tuning pool)
```

`.env` is git-ignored. The plugin never reads it; the run scripts pass on only the keys a configuration needs.

### 3. Try it in the sandbox container

```sh
docker build -t copperline-pi-sandbox:1.8.0 docker/pi-sandbox
bash tests/smoke/run_smoke.sh          # a small routed task; prints the receipt
```

To run Pi by hand in that image: mount the repository at `/opt/copperline-router` and start Pi with
`-e /opt/copperline-router/plugin/src/index.ts --provider nvidia --model copperline-router`.

### 4. Run the unit tests (on the host; no Pi, no keys)

```sh
npm --prefix plugin ci
npm --prefix plugin test                 # 50 tests
(cd plugin && npx tsc --noEmit)          # type check
```

### 5. Run one configuration through Harbor on a list of task ids

Needs Docker running, Harbor 0.28.0 on the host, and `.env`. The task file has one id per line.

```sh
python -I harbor_adapter/run_config.py --config D --split heldout --tasks tasks/heldout.txt
```

`--config` is `A`, `B`, `D` or `E` (see [Configurations](#configurations)). Add `--dry-run` to print the
Harbor command without running it.

---

## What the engineer sees and controls

| Command / output | What it does |
|---|---|
| `/route` | Explains the last five decisions in plain words: which model ran, why, the rule that fired, whether the cache was warm, the stay and switch estimates, and the reference cost |
| `/route receipt` | The receipt so far |
| `/route policy` | Policy version, tiers, pinned model, floors, ceiling, latency target and engine |
| **`/route off`** | **Turns routing off.** Pins the policy's pinned model (Kimi K3.1 Pro, A's model) at its default effort from the next call, and logs `routing_off`. `/route on` turns it back on |
| `COPPERLINE_ROUTER=off` | Starts a whole run with routing off: the plugin only observes and logs (how A and B ran) |
| Receipt (end of every task) | `receipt.txt` / `receipt.json`: model mix, calls, switches, cache hit rate, reference cost split into cached input / uncached input / output / decision engine, provider attempts by HTTP status, and the cost of staying pinned to A's model, **labelled as an estimate** |
| `decisions.jsonl` | One JSON line per decision: engine inputs and output, the policy rule that fired, the floor, the stay and switch estimates, the provider-reported usage (cached and uncached tokens), and the estimate check. `eval/assemble_traces.py` fills in `outcome` from Harbor's verifier when it copies the records to `traces/` |
| `events.jsonl` | `plugin_loaded`, `compaction` (treated as a cache reset), `model_select`, `routing_off` / `routing_on`, `signature_patch`, `provider_response` for errors |
| Status line (interactive UI) | `route <model>/<effort> · <rule>` |

Records go to `COPPERLINE_TRACE_DIR`: by default `~/.pi/agent/copperline-router/<session id>`, in Harbor
`/logs/agent/copperline`, which Harbor syncs to `jobs/<job>/<trial>/agent/copperline/`.

<details>
<summary>All plugin settings (environment variables)</summary>

| Variable | Meaning | Default |
|---|---|---|
| `COPPERLINE_ENGINE` | `rules` or `llm` (an unknown name runs, and is recorded as, `rules`) | `rules` |
| `COPPERLINE_ROUTER` | `on` / `off` | `on` |
| `COPPERLINE_POLICY` | Path to the policy file | `policy/routing-policy.yaml` |
| `COPPERLINE_VIRTUAL_PROVIDER` | Provider the router model is listed under | the pinned model's provider (`nvidia`) |
| `COPPERLINE_TRACE_DIR` | Where records and receipts go | see above |
| `COPPERLINE_CONFIG`, `COPPERLINE_TASK_ID` | Labels written into every record | none |
| `COPPERLINE_JUDGE_MODEL` | Model for the `llm` engine | the policy's `judge_tier` model |
| `COPPERLINE_PI_BIN` | `pi` binary for sub-tasks | the running Pi |

</details>

---

## Reproduce the evaluation

**Run A, B and Best on the held-out ids** (what we ran):

```sh
python -I harbor_adapter/run_batch.py --split heldout --plan B:1   --tasks tasks/heldout.txt       --parallel 1 --max-usd 15
python -I harbor_adapter/run_batch.py --split heldout --plan A:1,D:1 --tasks tasks/heldout-order.txt --parallel 2 --task-parallel 3 --max-usd 15
```

- B ran overnight on 2026-12-11, one task at a time. A and D ran on 2026-12-12 with a task's A and D
  side by side, so they shared NVIDIA's load at the same moment. (`heldout-order.txt` holds the same ids,
  with languages interleaved.) A first try with nine agents on one key was voided (FAILURES.md F-07).
- Each finished job is scanned for keys, then copied to `runs/heldout-<config>-<task>/`.
- A held-out trial counts as it ended. Only a trial whose agent never started is rerun, as `-fill<k>`;
  the first try stays listed.
- `--max-usd` caps the *reference* cost of a batch, not money spent.
- `--dry-run` shows what would run and skips tasks already complete in `runs/`.

**Rebuild every table and trace from `runs/`** (no model calls):

```sh
python -I eval/summarize_runs.py --split heldout --json eval/out/heldout-rows.json > eval/out/heldout-summary.md
python -I eval/make_results.py --best D          # RESULTS.md (held-out ids only)
python -I eval/assemble_traces.py                # traces/ with outcomes filled in
node eval/rebuild_receipts.ts                    # receipts for trials Harbor stopped at its time limit
node eval/replay.ts --policy policy/routing-policy.yaml --split heldout --configs D --out eval/replay/fidelity
python -I eval/make_replay.py                    # REPLAY.md
```

The replay re-decides every logged call with the plugin's own code. Under the policy the trials ran, it
reproduces all 1,172 of Best's decisions. The other replay variants are in [REPLAY.md](REPLAY.md).

<details>
<summary><code>run_config.py</code> and <code>run_batch.py</code> flags</summary>

`run_config.py` (one configuration, one Harbor job):

| Flag | Meaning |
|---|---|
| `--config` | `A`, `B`, `D` or `E` |
| `--tasks` | file with one task id per line; lines starting with `#` are skipped |
| `--split` | `tuning` (default; `swe-rebench/swe-rebench-leaderboard`) or `heldout` (`ibragim-badertdinov/swe-rebench-07-2026`) |
| `--repeats` | samples per task (Harbor's `-k`), default 1 |
| `--concurrency` | trials at once (Harbor's `-n`), default 1 |
| `--only` | run only these task ids from the list |
| `--job-name` | default `<split>-<config>-<UTC time>` |
| `--dry-run` | print the Harbor command and stop |

It runs `harbor run -d <dataset> -a harbor_adapter.routed_pi:RoutedPi -m <model> --ak version=1.8.0 …`
and writes to `jobs/<job>/` (git-ignored).

`run_batch.py` (several configurations, one job per task and configuration) adds: `--plan A:1,B:1,D:1`,
`--parallel`, `--task-parallel`, `--max-usd`, `--keep-images`. It copies each finished job to
`runs/<split>-<config>-<task>/` after a key scan, and stops before a new task once the reference cost
reaches `--max-usd`.

</details>

---

## Pinned versions

| What | Version | Where it is set |
|---|---|---|
| Pi | `@earendil-works/pi-coding-agent` **1.8.0** | Harbor: `--ak version=1.8.0` (`harbor_adapter/run_config.py`); sandbox: `docker/pi-sandbox/Dockerfile`; tests: `plugin/package.json` |
| Harbor | **0.28.0** | the `harbor` command on the host |
| Agent adapter | **`harbor_adapter.routed_pi:RoutedPi`**, a subclass of Harbor's built-in Pi agent (`harbor.agents.installed.pi.Pi`) | `-a harbor_adapter.routed_pi:RoutedPi` |
| Plugin | copperline-router **2.3.1** (held-out trials ran 2.3.0; 2.3.1 fixes F-08 and F-09 after the runs) | `package.json`, `plugin/package.json`, `PLUGIN_VERSION` in `plugin/src/index.ts` |
| Policy | **2.4.1** | `policy/routing-policy.yaml` |
| Node | 22 in Harbor's task containers; 24 in the sandbox image | Harbor's Pi install; `docker/pi-sandbox/Dockerfile` |
| Runtime dependency | `yaml` 2.8.1 | `plugin/package-lock.json` |
| Pi retries in Harbor runs | `maxRetries` 15, `baseDelayMs` 5000, `maxAgentDelayMs` 90000 | `harbor_adapter/routed_pi.py` (`PI_RETRY_SETTINGS`) |

**Does a model change take effect at the next LLM call? Yes, tested** (2026-12-11 and 2026-12-12, Pi
1.8.0 in the sandbox): `pi.setModel()` called mid-run changed the very next request's model.
How it was tested: [DESIGN.md §7](DESIGN.md); evidence in `docs/evidence/crossmodel-probe-2026-12-11/`
and `docs/evidence/kimi-probe-2026-12-12/`.

**The plugin was loaded in Harbor runs.** Every run writes a `plugin_loaded` event with the plugin, Pi
and policy versions, the policy file's hash, the engine and the adapter. Example, the first line of
[`runs/heldout-D-intellectronica__ruler-556/intellectronica__ruler-556__FqsuCuz/agent/copperline/events.jsonl`](runs/heldout-D-intellectronica__ruler-556/intellectronica__ruler-556__FqsuCuz/agent/copperline/events.jsonl):
`"type":"plugin_loaded"`, `"plugin_version":"2.3.0"`, `"pi_version":"1.8.0"`, `"policy_version":"2.4.1"`,
`"harbor":"harbor-0.28.0/routed-pi"`, `"selected_model":"nvidia/copperline-router"`. All 30 scored
held-out trials start with one. The one trial folder without it (`runs/heldout-A-tailscale__tailscale-19847/`)
failed to install Pi during a DNS outage; it was rerun as `heldout-A-tailscale__tailscale-19847-fill1`.

---

## Configurations

From `harbor_adapter/run_config.py` (`CONFIGS`). Every configuration loads the plugin, so A and B also
get decision records and receipts.

| | Model selected | Plugin | Keys passed |
|---|---|---|---|
| **A** | `nvidia/moonshotai/kimi-k3.1-pro` (strongest) | observer (`COPPERLINE_ROUTER=off`): logs, no routing | `NVIDIA_API_KEY` |
| **B** | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` (cheapest) | observer | `NVIDIA_API_KEY` |
| C | pi-jev-router: **not run** (no Jev credentials; KNOWN_GAPS.md) | - | - |
| **D = Best** | `nvidia/copperline-router` (the router) | routing on, engine `rules` | `NVIDIA_API_KEY` |
| E | `nvidia/copperline-router` | routing on, engine `llm` (llm-judge on Nemotron) | `NVIDIA_API_KEY` |

---

## Keys and safety

- Keys live only in `.env` (git-ignored; template `.env.example`). The plugin never reads it.
- Pi runs **only inside Docker**: Harbor's task containers, or the sandbox image. Never on the host.
- `run_config.py` passes on only the keys a configuration lists, and strips every other credential-like
  variable (`*_API_KEY`, `*_TOKEN`, `*_SECRET`, …) from Harbor's environment.
- `run_batch.py` scans every finished job for every key value before copying it to `runs/`. A hit stops
  the batch.
- `python -I harbor_adapter/scan_keys.py` scans every file git tracks or would add, and prints key names
  and counts only, never values. Last run: 0 key values in 1,619 files.
- Google uses data sent on the Gemini free tier to improve its products: do not send code you may not share.

---

## Where things are

| Path | What |
|---|---|
| `policy/routing-policy.yaml` | The policy file (described in POLICY.md) |
| `plugin/src/` | The plugin: `index.ts` (Pi glue, `/route`, `delegate`), `policy.ts`, `engines/rules.ts`, `engines/llm.ts`, `switchcost.ts`, `prices.ts`, `features.ts`, `subtask.ts`, `crossmodel.ts`, `trace.ts`, `receipt.ts`, `types.ts` |
| `plugin/tests/router.test.ts` | Unit tests |
| `harbor_adapter/` | `routed_pi.py` (the adapter), `run_config.py`, `run_batch.py`, `scan_keys.py` |
| `tasks/` | `heldout.txt` (the ten held-out ids), `heldout-order.txt`, `tuning.txt`, `TUNING.md` |
| `runs/` | Harbor output of every trial: `result.json` (test result), Pi's session (provider-reported usage), and `agent/copperline/` (decision records, events, receipt). `_void-*` folders are voided batches, kept for the record |
| `traces/` | Decision records with outcomes: `traces/<split>/<config>/<task>/<trial>.jsonl` |
| `eval/` | Results, traces, replay, receipt rebuild, claim checks, estimate error, injection test, task selection |
| `docs/evidence/` | Raw output of the live probes (model change, sub-task, cross-model) |
| `tests/` | Smoke run, mid-run probes, sub-task demo, Pi retry classification |
| `docker/pi-sandbox/` | The sandbox image |
| `interim/` | The interim Sim Hours world and scenarios |

---

## Documents

| File | Read it for |
|---|---|
| [MEMO.md](MEMO.md) | One page for Copperline's VP of Engineering: the recommendation first |
| [RESULTS.md](RESULTS.md) | A, B and Best on the held-out ids: every required figure |
| [POLICY.md](POLICY.md) | The routing rules in plain words, with the change log |
| [DESIGN.md](DESIGN.md) | Engines, levels of routing, the switch-cost model, what a switch loses, compaction, the next-call test |
| [CLAIMS.md](CLAIMS.md) | Each claim with its confidence and evidence; the predictions scored |
| [PREDICTIONS.md](PREDICTIONS.md) | Failure predictions for the interim scenarios |
| [FAILURES.md](FAILURES.md) | Every failure seen, matched to a predicted scenario |
| [KNOWN_GAPS.md](KNOWN_GAPS.md) | Everything we know this work does not cover |
| [REPLAY.md](REPLAY.md) | Policy variants replayed over the logged decisions |
| [HELDOUT.md](HELDOUT.md) | The shared held-out list (unchanged; empty, see Results) |

---

## Credits, and which parts are ours

This repository started as another trainee's copperline-router (policy 1.0.0–1.5.0, three tiers on
Anthropic and NVIDIA). Its run records were removed. The code was then moved to the two-model pool, a
cache-profile switch-cost model and status-based provider-error handling (POLICY.md change log).

| Source | What we used | Where |
|---|---|---|
| Pi's subagent example (`examples/extensions/subagent/`, Pi 1.8.0, MIT) | Starting point for the sub-task runner: a separate `pi` process in JSON print mode, with usage summed from its `message_end` events. Cut down to one child per call | `plugin/src/subtask.ts` (its header says so) |
| Pi's documentation (`docs/virtual-models.md`, `docs/extensions.md`) | The public extension API: `registerVirtualModel` / `route()`, events, `registerCommand`, `registerTool` | `plugin/src/index.ts` |
| Pi 1.8.0's code | Read, not documented: which errors Pi retries; 413 treated as context overflow | policy section 9; KNOWN_GAPS.md |
| Harbor 0.28.0's Pi agent (`harbor.agents.installed.pi.Pi`) | Subclassed; install step and command line unchanged | `harbor_adapter/routed_pi.py` |
| Google's Gemini pricing and caching pages (read 2026-12-10) | Hydrogen's prices and cache profile (tuning pool) | `plugin/src/prices.ts` |
| qcode.cc summary of Moonshot's Kimi K3.1 Pro list price (read 2026-12-12; secondary) | Kimi's reference price | `plugin/src/prices.ts`, `eval/make_results.py` |
| DeepInfra's Nemotron 3 Ultra listing via pricepertoken.com (read 2026-12-12; secondary) | Nemotron's reference price | `plugin/src/prices.ts`, `eval/make_results.py` |
| pi-router 0.7.0 (jiangge, MIT) | README read only; no code. Its quota cooldown inspired "avoid the tier for the rest of the task" | `docs/landscape-check-2026-12-07.md` |
| pi-jev-router | Not forked, installed or run | - |
| `yaml` 2.8.1 (ISC) | Parses the policy file | `plugin/src/policy.ts` |

**Ours (or the original author's):** the policy and its rules, both engines, the switch-cost model,
session signals, decision records, receipts, `/route`, the sub-task spec format, the cross-model signature
repair, the Harbor adapter's additions, the run and evaluation scripts, and the tests. Written with coding
agents (Claude Code), as the brief allows.
