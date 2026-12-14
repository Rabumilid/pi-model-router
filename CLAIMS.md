# CLAIMS

Each claim says how sure we are and where the evidence is. "Shown" means a test or a run shows it;
"measured" means held-out numbers; "not shown" means we claim nothing. Results claims use only
held-out ids: the five shared ids in HELDOUT.md (RESULTS.md). The earlier seeded ten-task draw is
supplementary and reported in `docs/seeded-heldout/`.

## The plugin

| # | Claim | Confidence | Evidence |
|---|---|---|---|
| P1 | **A model change takes effect on the next call** of the same Pi run (Pi 1.8.0), both for `setModel()` from an extension and for the router's per-call `route()`. | High: shown live twice in the sandbox (Nemotron to Hydrogen, Nemotron to Kimi), and per call in every held-out Best trial (decision record model = transcript model, call by call: 429 of 429 decisions on the shared tasks, 1,172 of 1,172 on the seeded draw). | DESIGN §7; `docs/evidence/crossmodel-probe-2026-12-11/`, `docs/evidence/kimi-probe-2026-12-12/`; `eval/replay.ts` fidelity check (0 mismatches, REPLAY.md) |
| P2 | **The policy is separate from the engines, and two engines swap with one variable** (`COPPERLINE_ENGINE=rules` / `llm`); the rules engine calls no LLM. | High | `plugin/src/policy.ts`, `plugin/src/engines/`; unit tests "rules engine …", "llm engine parses JSON and fails safe"; tuning runs of D and E (`tasks/TUNING.md`) |
| P3 | **Floors for sensitive paths hold** against a confident engine, against task text, and against the cost ceiling and provider errors. | High for the rules as written (unit tests); untested on held-out tasks, which touched no floored path we know of. | unit tests "floor holds against a confident engine (injection)", "cost ceiling cannot break a floor", "a floor blocks a switch down …", "policy 2.3.0 (F-02): a floor still holds …" |
| P4 | **Every switch is priced before it happens** (prefix size, cache warmth and lifetime, prices including write premiums, with a best and worst case where a provider publishes nothing), and the estimate and the provider's actual usage are both recorded. | High that it is computed and recorded. On the shared runs (plugin 2.3.1) the input-side estimate runs low: median 13% on warm Nemotron calls, 4.5% on Kimi, because it assumes the whole warm prefix is read from cache and NVIDIA read about 95% of it. On the seeded runs (plugin 2.3.0) Nemotron was wrongly modelled as caching nothing (F-09) and the ceiling saw $0 (F-08). | `plugin/src/switchcost.ts`; unit tests "switch-cost model reproduces the brief's worked example", cache-profile tests; `traces/shared/D/` (fields `estimate`, `actual`, `estimate_check`); `eval/estimate_error.py --provider nvidia --split shared` |
| P5 | **Routing is inspectable and reversible**: one JSONL record per decision, `/route`, an end-of-task receipt, and `/route off` / `COPPERLINE_ROUTER=off` pin one model. | High. A and B ran with routing off and the plugin as observer; every scored held-out trial left `decisions.jsonl` and `events.jsonl`. **Harbor's 50-minute stop kills Pi before the receipt is written**: on the shared tasks 7 of 15 receipts are live and 8 were rebuilt afterwards from the decision records, marked REBUILT. | `traces/shared/`; `runs/shared-*/…/agent/copperline/receipt*.json`; README; KNOWN_GAPS |
| P6 | **Context handling is Pi's own.** The plugin does not edit the context; the only payload change is the Gemini signature placeholder (F-01), which no 2.4.x pool needs. Compaction is logged and marks the cache cold. | High | `plugin/src/index.ts` (`before_provider_request` hook does nothing for non-Gemini payloads); unit test "cross-model: … non-Gemini payloads are left alone" |
| P7 | **Fresh-context sub-tasks with a written spec** run through the `delegate` tool on a routed tier. | Medium: unit-tested, and run live on the 2.4.1 pool (the child wrote the test from the spec; the tests pass). Best never delegated on a held-out task. | `plugin/src/subtask.ts`; `docs/evidence/subtask-demo-2026-12-12/`; DESIGN §2 |
| P8 | **A lasting provider refusal does not end a routed session**: the router marks the tier unavailable and asks Pi for one continuation on the other tier (policy 2.3.0+). | High (live probe); the switch it makes after a short 503 budget is what undid Best's step-ups on the shared tasks (F-12). | FAILURES F-02, F-12; `docs/evidence/failover-probe-2026-12-11/` |

## The held-out results

All figures: RESULTS.md (the five shared held-out ids in HELDOUT.md, one trial per configuration per
task). A = Kimi K3.1 Pro pinned, B = Nemotron 3 Ultra pinned, Best = D (router, rules engine), all on
NVIDIA's free API with one key, run side by side on 2026-12-14 with plugin 2.3.1 and policy 2.4.1.

| # | Claim | Confidence | Evidence |
|---|---|---|---|
| R1 | **On these five tasks, routing lost success.** Best passed 0 of 5. A passed 3 (hermes-webui, pyinfra, copier) and B passed 1 (fusesoc). Best passed no task that A or B failed. | Measured. Low confidence that it generalises: five tasks, one trial each, all Python, on a throttled free API. The direction matches the seeded draw (Best 2/10, A 4/10, B 5/10). | RESULTS.md, per task and paired sections |
| R2 | **Routing did not save money against the strong model here.** Reference cost, totals: A $2.06, Best $2.17, B $2.22. Per pass: A $0.69, B $2.22, Best none. A was not dearer because throttling held it to a median 15 completed calls per task, against Best's 53 and B's 51. | Measured, at secondary-source list prices; actual spend $0. | RESULTS.md, per configuration; KNOWN_GAPS (prices) |
| R3 | **Time was capped by the free tier, not by the models.** 8 of 15 scored trials ended at Harbor's 50-minute agent limit; NVIDIA refused 481 attempts (A 194, B 119, Best 168). Counting only completed calls, Kimi's median latency was 39.7 s and Nemotron's 7.4 s. | Measured. | RESULTS.md, "Cache and latency"; `actual.durationMs` in `runs/shared-*/…/decisions.jsonl` |
| R4 | **What Best actually did:** 89% of its completed calls (231 of 261) ran on Nemotron. It made 9 switches: 5 step-ups to Kimi (4 on calls without progress, 1 on failed commands) and 4 forced moves back to Nemotron on Kimi's queue 503s (F-12). It made no sub-task calls, no session compacted, and the cost ceiling never acted. | Measured. | RESULTS.md, "What routing did"; `traces/shared/D/` |
| R5 | **The router's logs are faithful.** Replaying the recorded transcripts through the plugin's own code reproduces all 429 shared Best decisions, with no feature field differing. | High | REPLAY.md, `fidelity` |
| R6 | **The 503 budget, not the step-up signals, decided Best's model mix.** With `"503": 20` the same transcripts keep 43 more calls on Kimi in three trials, at a modelled $1.80 → $2.09. | High for the decisions, which are deterministic. Whether it would pass more tasks is unknown: a replay cannot say. | REPLAY.md, `503stay`; FAILURES F-12 |
| R7 | **The switch-cost estimate's input side is close but biased low on warm calls**: median error 13% on Nemotron (515 calls) and 4.5% on Kimi (100), 90th percentile 44% over both. The estimate assumes the whole warm prefix is cached; NVIDIA reported 94.7% of it cached on Nemotron, leaving 3.4x the uncached tokens the estimate expected. No switch was moved by it: every switch was a step-up or a 503 failover, which the payback rule does not gate. | Measured. | `eval/estimate_error.py --provider nvidia --split shared`; `estimate_check` in `traces/shared/` |
| R8 | **When a switch pays, on this pool.** At a 60,000-token warm prefix, moving from Kimi to Nemotron costs $0.0126 more on the switch call and saves $0.0114 on each later call, so it pays back after 2 calls; a cold cache makes the move free. Step-ups never pay back in money and are taken for quality. | Computed with the plugin's estimator at reference prices (DESIGN §3), not measured on a held-out switch: no held-out switch was a voluntary step-down. | DESIGN §3; `plugin/src/switchcost.ts` |

### Predictions, scored

`PREDICTIONS.md` was committed (cce0a97) before the first shared held-out run (launch record
`runs/shared-launch.txt`). Scored on the shared runs, by each incident's written definition:

| Incident | Predicted | Happened? | Why |
|---|---|---|---|
| INC-01 cache estimate wrong, moving a switch | 0.30 | **no** | The estimate said warm on 34 of Best's 261 completed calls where NVIDIA reported no cached tokens, but every switch was a step-up or a 503 failover, which the payback rule does not gate. The estimate was wrong; it moved no switch. |
| INC-02 wrong result looks like progress | 0.90 | **yes** | Best on pyinfra fell back to Nemotron at call 16 and ran its last 37 calls there with no step-up signal, then failed the verifier. |
| INC-03 retries burn the cap | 0.97 | **yes** | Kimi's 503s ended four of Best's six stretches on Kimi (F-12); 8 of 15 trials hit the 50-minute limit mid-back-off. |
| INC-04 "warm" after a compaction | 0.05 | no | No session compacted. |
| INC-05 `/route` reports a change that did not happen | 0.10 | no | In all 429 replayed decisions the recorded model is the model in Pi's transcript. |

Brier score over the five: **0.023** ((0.09 + 0.01 + 0.0009 + 0.0025 + 0.01) / 5). Read loosely, with
INC-01 counted as happening because the estimate disagreed with usage at all, it is 0.103, the same
reading the seeded draw was scored on (0.10, `docs/seeded-heldout/`). The miss that matters is INC-01's
reason: the prediction expected the cheap-tier profile to be the problem, and on the shared runs the
estimate's error came from NVIDIA caching less of the prefix than the profile assumes.

## What we do not claim

- **Nothing about Gemini 4 Hydrogen on held-out tasks.** It was the strong tier during tuning only (F-06).
- **No statistical significance.** Five shared tasks, one trial each, on a throttled free API.
- **No measured savings from routing.** Cache reads on NVIDIA were high in every configuration (89–93%), and RESULTS.md prices them at the cached rate, but routing did not cut cost against A (R2).
- **Nothing on the seeded draw beyond what `docs/seeded-heldout/` reports.** It used plugin 2.3.0 and is not part of RESULTS.md.
- **No comparison with an existing router.** Configuration C was not run.
