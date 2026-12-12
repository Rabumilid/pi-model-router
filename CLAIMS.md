# CLAIMS

Each claim says how sure we are and where the evidence is. "Shown" means a test or a run shows it;
"measured" means held-out numbers; "not shown" means we claim nothing. Results claims use only
held-out ids (RESULTS.md).

## The plugin

| # | Claim | Confidence | Evidence |
|---|---|---|---|
| P1 | **A model change takes effect on the next call** of the same Pi run (Pi 1.8.0), both for `setModel()` from an extension and for the router's per-call `route()`. | High: shown live twice in the sandbox (Nemotron to Hydrogen, Nemotron to Kimi), and per call in every held-out Best trial (decision record model = transcript model, call by call). | DESIGN §7; `docs/evidence/crossmodel-probe-2026-12-11/`, `docs/evidence/kimi-probe-2026-12-12/`; `eval/replay.ts` fidelity check (0 mismatches over the held-out Best decisions, REPLAY.md) |
| P2 | **The policy is separate from the engines, and two engines swap with one variable** (`COPPERLINE_ENGINE=rules` / `llm`); the rules engine calls no LLM. | High | `plugin/src/policy.ts`, `plugin/src/engines/`; unit tests "rules engine …", "llm engine parses JSON and fails safe"; tuning runs of D and E (`tasks/TUNING.md`) |
| P3 | **Floors for sensitive paths hold** against a confident engine, against task text, and against the cost ceiling and provider errors. | High for the rules as written (unit tests); untested on held-out tasks, which touched no floored path we know of. | unit tests "floor holds against a confident engine (injection)", "cost ceiling cannot break a floor", "a floor blocks a switch down …", "policy 2.3.0 (F-02): a floor still holds …" |
| P4 | **Every switch is priced before it happens** (prefix size, cache warmth and lifetime, prices including write premiums, with a best and worst case where a provider publishes nothing), and the estimate and the provider's actual usage are both recorded. | High that it is computed and recorded. **The cache profiles were wrong for the NVIDIA pool:** Nemotron was assumed to cache nothing, but NVIDIA read 95% of its input from cache. Until plugin 2.3.1 the cost ceiling also saw $0 of spend (F-08). | `plugin/src/switchcost.ts`; unit tests "switch-cost model reproduces the brief's worked example", cache-profile tests; `decisions.jsonl` in `traces/heldout/` (fields `estimate`, `actual`) |
| P5 | **Routing is inspectable and reversible**: one JSONL record per decision, `/route`, an end-of-task receipt, and `/route off` / `COPPERLINE_ROUTER=off` pin one model. | High. A and B ran with routing off and the plugin as observer; every held-out trial left `decisions.jsonl` and `events.jsonl`. **Receipts are missing for trials Harbor stopped at its time limit** (Pi is killed before `agent_settled`). | `traces/heldout/`; README "What the engineer sees"; KNOWN_GAPS |
| P6 | **Context handling is Pi's own.** The plugin does not edit the context; the only payload change is the Gemini signature placeholder (F-01), which no 2.4.x pool needs. Compaction is logged and marks the cache cold. | High | `plugin/src/index.ts` (`before_provider_request` hook does nothing for non-Gemini payloads); unit test "cross-model: … non-Gemini payloads are left alone" |
| P7 | **Fresh-context sub-tasks with a written spec** run through the `delegate` tool on a routed tier. | Medium: unit-tested, and run live on the 2.4.1 pool (the child wrote the test from the spec; the tests pass). Best never delegated on a held-out task. | `plugin/src/subtask.ts`; `docs/evidence/subtask-demo-2026-12-12/`; DESIGN §2 |
| P8 | **A lasting provider refusal does not end a routed session**: the router marks the tier unavailable and asks Pi for one continuation on the other tier (policy 2.3.0+). | High (live probe); not triggered in held-out runs, where refusals were per-minute rate limits, which Pi retries. | FAILURES F-02; `docs/evidence/failover-probe-2026-12-11/` |

## The held-out results

All figures: RESULTS.md (10 held-out tasks, one trial per configuration per task). A = Kimi K3.1 Pro
pinned, B = Nemotron 3 Ultra pinned, Best = D (router, rules engine), all on NVIDIA's free API.

| # | Claim | Confidence | Evidence |
|---|---|---|---|
| R1 | **On these ten tasks, routing lost success.** Best passed 2 of 10. A passed 4 and B passed 5. Best passed no task that A or B failed; A passed 2 that Best failed (arcadedb, ruler) and B passed 3 (arcadedb, fallow, ruler). | Measured. Low confidence that it generalises: ten tasks, one trial each, on a throttled free API. A 2-task gap between Best and A is within run-to-run noise. | RESULTS.md, per task and paired sections |
| R2 | **Routing did not save money against the strong model here.** Reference cost, totals: A $3.27, Best $4.54, B $6.70. Per pass: A $0.82, B $1.34, Best $2.27. A was cheapest only because throttling held it to a median 13 completed calls per task, against Best's 58 and B's 82. Cost followed completed calls, not routing. | Measured, at secondary-source list prices. | RESULTS.md, per configuration; KNOWN_GAPS (prices) |
| R3 | **Time was capped by the free tier, not by the models.** 22 of 30 trials ended at Harbor's 50-minute agent limit. NVIDIA refused 1,407 attempts (429/503) across the trials. Counting only completed calls, Kimi's median latency was 32 s (90th percentile 75 s) and Nemotron's 5 s (15 s). | Measured. | RESULTS.md; `runs/heldout-*/…/decisions.jsonl` (`actual.durationMs`) |
| R4 | **What Best actually did:** 94% of its completed calls (531 of 562) ran on Nemotron. Five trials started on Kimi; six of its nine model switches were forced moves from Kimi down to Nemotron after repeated 503 overloads, and three were step-ups back on failures. It made no sub-task calls, no session compacted, and the cost ceiling never acted. | Measured. | RESULTS.md, "What routing did"; `traces/heldout/` |
| R5 | **The router's logs are faithful.** Replaying the recorded transcripts through the plugin's own code reproduces all 1,172 held-out Best decisions, with no feature field differing. | High | REPLAY.md, `fidelity` |
| R6 | **The F-07 policy fix mattered.** Under policy 2.4.0 the same transcripts would have produced 416 different decisions in all ten trials, banning a tier for the rest of the task after one NVIDIA rate-limit burst. | High for the decisions, which are deterministic. The effect on passes is unknown: a replay cannot say. | REPLAY.md, `2.4.0`; FAILURES F-07 |
| R7 | **The switch-cost estimate's input side is close on warm NVIDIA calls**: median error 4% (90th percentile 83%). On Kimi it is 8% (87%). The tail comes from cache reads the profile did not predict. | Measured, small sample on Kimi (31 calls). | `eval/estimate_error.py`; KNOWN_GAPS (cache profiles) |

### Predictions, scored

`PREDICTIONS.md` (frozen by hash before the held-out runs) gave the chance that each interim incident
would happen to this plugin. Scored on the held-out runs and the probes:

| Incident | Predicted | Happened? | Why |
|---|---|---|---|
| INC-01 cache estimate wrong | 0.30 | **yes** | On every Nemotron call the estimate said "cold, caches nothing" while NVIDIA reported 93–95% of input read from cache. At Nemotron's $0 placeholder price it moved no decision during the runs. With the real price (plugin 2.3.1) 4 decisions move (REPLAY.md). |
| INC-02 wrong result looks like progress | 0.90 | **yes** | Best on vinext and hermes-webui ran entirely on the cheap tier, failed the verifier, and no step-up signal fired. |
| INC-03 retries burn the cap | 0.97 | **yes** | The first A/Best batch ended sessions on NVIDIA 429s after Pi's retries (F-07), and 22 scored trials hit the time limit mid-back-off. |
| INC-04 "warm" after a compaction | 0.05 | no | No session compacted; there was no opportunity. |
| INC-05 `/route` reports a change that did not happen | 0.10 | no | In all 1,172 replayed decisions the recorded model is the model in Pi's transcript. |

Brier score over the five: 0.10 (0.49 + 0.01 + 0.001 + 0.003 + 0.01, divided by 5). Most of it comes
from INC-01, where the prediction assumed the Gemini pool and missed that the NVIDIA pool caches.


## What we do not claim

- **Nothing about Gemini 4 Hydrogen on held-out tasks.** It was the strong tier during tuning only (F-06).
- **No statistical significance.** There are ten tasks, one trial each, on a throttled free API.
- **No measured savings from routing.** Cache reads on NVIDIA were high in every configuration (82–95%), and RESULTS.md prices them at the cached rate, but routing did not cut cost against A (R2).
- **No comparison with an existing router.** Configuration C was not run.
