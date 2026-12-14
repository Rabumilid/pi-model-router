# Failures

Failures seen in our own runs, newest last. Each has what happened, the evidence, the cause, and
what changed.

## Matched to the predicted scenarios

Each failure is matched to the interim scenario in PREDICTIONS.md that it is an instance of, where one
fits. CLAIMS.md scores the predictions against this list.

| Failure | Caused by | Scenario in PREDICTIONS.md |
|---|---|---|
| F-01 Gemini refuses another model's tool calls after a step-up | plugin, with Pi and Google | none (not predicted) |
| F-02 spent daily quota ends routed sessions | plugin policy, with the provider | INC-03 (retries burn the free cap) |
| F-03 tuning trials lost to the network | our host | none (not the plugin) |
| F-04 held-out trials fail before the agent runs | our adapter, with Harbor | none (not the plugin) |
| F-05 Docker Hub outage skips two B tasks | our batch runner | none (not the plugin) |
| F-06 strong model's free tier cannot run one task | the pool choice | INC-03 (quota half) |
| F-07 NVIDIA rate limits end sessions; first batch voided | plugin policy, with the provider | INC-03 |
| F-08 cost ceiling saw no spend on the free pool | plugin | none (not predicted; nearest is INC-01, estimate and real cost disagree) |
| F-09 Nemotron estimated as never caching | plugin price/cache table | INC-01 (cache estimate wrong) |
| F-10 cheap-only Best trials failed with no step-up | plugin policy (signals see failures only) | INC-02 (wrong result looks like progress) |
| F-11 trials of one task raced on Harbor's task cache (shared runs) | our batch runner, with Harbor | none (not the plugin) |
| F-12 Kimi's queue 503s undid Best's step-ups (shared runs) | plugin policy, with the provider | INC-03 (retries and overload) |

F-01 to F-10 were seen on the earlier seeded ten-task draw (`docs/seeded-heldout/`) or in tuning; F-11
and F-12 on the shared held-out tasks in HELDOUT.md. INC-04 (warm after compaction) and INC-05 (`/route`
reports a change that did not happen) did not occur in either: no held-out session compacted, and
replaying every Best decision (1,172 seeded, 429 shared) finds the recorded model in Pi's transcript every
time (REPLAY.md and `docs/seeded-heldout/REPLAY.md`, `fidelity`).

## F-01: every mid-task step-up to Hydrogen ended the session (plugin 2.0.0)

- **Seen:** tuning run `tuning-D-20261210T153706Z`, task `scrapy__scrapy-7255`, 2026-12-10. After 24
  calls on Nemotron, rule `step_up:calls_without_progress` moved call 25 to Gemini 4 Hydrogen. Google
  answered `400 INVALID_ARGUMENT: Function call is missing a thought_signature in functionCall parts`.
  Pi does not retry a 400, so the session ended there with reward 0.
- **Cause:** Pi 1.8.0 (`pi-ai/dist/api/transform-messages.js`, `google-shared.js`) removes thought
  signatures from tool calls that another model made, which is right because a signature is only
  valid for the model that wrote it. Gemini, though, refuses a history whose function calls carry no
  signature. So any history Nemotron had written tool calls into could not be sent to Hydrogen. Unit
  tests could not catch this: it lives between Pi's serializer and Google's API.
- **Scope:** every switch from cheap to strong after at least one Nemotron tool call. Switching from
  strong to cheap was not affected, because NVIDIA's OpenAI-style API has no signatures. A fresh-context
  sub-task was not affected either, because its history starts empty.
- **Fix (plugin 2.1.0, 2026-12-11):** `plugin/src/crossmodel.ts`, run from Pi's
  `before_provider_request` hook. Some model turns in a Gemini payload have function calls but no
  signature on any part, which means another model wrote them. On the first function call of each such
  turn the fix sets Google's documented placeholder, `skip_thought_signature_validator`. Turns Gemini
  wrote keep their own signatures. Each patched request writes a `signature_patch` event. Unit tests:
  the two `cross-model:` tests in `plugin/tests/router.test.ts`.
- **Live check:** `tests/midrun/run_crossmodel_probe.sh` in the sandbox (Pi 1.8.0). The run starts on
  Nemotron, calls `setModel(Hydrogen)` after the first tool call, and runs twice. Without the plugin,
  Hydrogen's first call errors (`missing a thought_signature`). With the plugin, Hydrogen answers both
  remaining calls and the task finishes. Output: `docs/evidence/crossmodel-probe-2026-12-11/`.
- **What it cost:** every routed tuning result made with plugin 2.0.0 is invalid for judging step-ups.
  The Best-selection pass was rerun on 2.1.0.
- **Not in PREDICTIONS.md's incident list:** none of INC-01 to INC-05 covers it. It counts as a failure
  we did not predict.

## F-02: a spent daily quota on Hydrogen ended every routed session (policy 2.2.0)

- **Seen:** Best-selection tuning pass, 2026-12-11. The first two trials (D and E on
  `a2aproject__a2a-python-682_interface`) used 9 and 11 Hydrogen requests. From about 19:00 UTC every
  Hydrogen request got `429 … Generate content requests per day limit exceeded on Free Tier`
  (`quotaId GenerateRequestsPerDayPerProjectPerModel-FreeTier`, `quotaValue 20`, retry in about 12.5 h).
  Six D/E trials on `scrapy__scrapy-7255` (first tries and fills) ended on it.
- **Cause, two parts.** (1) Pi does not retry quota errors, so `route()` was never called again and
  policy section 9's "switch to the other tier" never ran: the router's own failover was dead code for
  the refusal it was written for. (2) Even on a real retry, an unavailable tier only moved work *up*,
  and strong is the top tier, so the router would have stayed on the refused model.
- **Fix (policy 2.3.0, plugin 2.2.0):** see POLICY.md change log. Each resumed run writes a
  `failover_continue` event. The first call after it is recorded as a switch from the refused model
  (`resumeFrom` in `index.ts`), so receipts and `/route` show the move.
- **Live check (2026-12-11 19:30 UTC, Hydrogen quota spent):** `tests/midrun/run_failover_probe.sh`.
  Call 1 went to Hydrogen and got the 429 quota error. The plugin resumed once. Call 2 was recorded as
  "switched from gemini-4-hydrogen to nemotron … strong is unavailable", and the task finished on
  Nemotron with `DONE`. Evidence: `docs/evidence/failover-probe-2026-12-11/`.
- **Also found:** the receipt reported 0 provider attempts for 9 Hydrogen calls. Pi's Google adapter
  never fires `after_provider_response` for a success (KNOWN_GAPS.md). Since plugin 2.1.1 such a call
  counts one attempt, labelled `200_inferred`.
- **Not fixable in code:** 20 Hydrogen requests a day cannot cover A on ten held-out tasks. See
  RESULTS.md for what was run and KNOWN_GAPS.md.

## F-03: tuning trials lost to the network (not the plugin)

- `harumiweb__exstruct-113`: the task image's build step downloads `uv` from GitHub, and the
  connection was reset (`curl: (56)`). The agent never ran. Three tries failed.
- `huggingface__trl-5135`, `holoviz__holoviews-6783`, `careamics__careamics-688`: `docker pull` from
  Docker Hub failed to resolve the registry three times each. The tasks were skipped.
- None of these is a routing failure. They are listed so the tuning table's gaps are explained.

## F-04: every held-out trial failed before the agent ran (adapter, Harbor 0.28.0)

- **Seen:** first held-out B batch, 2026-12-11 19:31 to 20:49 UTC. All 30 attempts (10 tasks, first try
  and two fills each) ended `NonZeroAgentExitCodeError` in Harbor's Pi install: `bash: /root/.nvm/nvm.sh:
  No such file or directory … Error: NVM failed to load`.
- **Cause:** the held-out images (`swerebenchv2/*`) set `XDG_CONFIG_HOME=/workspace/.config`. nvm's
  installer then installs into `$XDG_CONFIG_HOME/nvm`, but Harbor 0.28.0's Pi agent sources
  `~/.nvm/nvm.sh` in its install and run commands. The tuning images do not set `XDG_CONFIG_HOME`, so
  tuning never showed it. No model was called, so no routing result was affected.
- **Fix:** `NVM_DIR_FIX` in `harbor_adapter/routed_pi.py`, run before Harbor's install. When
  `XDG_CONFIG_HOME` is set and `~/.nvm` is missing, it creates `$XDG_CONFIG_HOME/nvm` and links `~/.nvm`
  to it. It does nothing on the tuning images. The voided attempts are kept in `runs/_void-heldout-B-nvm/`,
  outside the `heldout-*` names the scripts read. B was rerun from scratch.

## F-05: two held-out B tasks skipped by a Docker Hub outage (batch runner)

- **Seen:** 2026-12-12 03:47 UTC. Pulling the images for `cloudflare__vinext-1574` and
  `intellectronica__ruler-556` failed with `failed to resolve reference … failed to do request`. All
  three retries ran within the same second, so the outage outlasted them and both tasks were skipped.
  A manual pull worked half an hour later.
- **Fix:** `pull()` in `harbor_adapter/run_batch.py` now waits 30, 60, 120, 240 and 300 s between six
  attempts, about 12 minutes in all. No trial had started, so no result was affected; B was rerun on the
  two tasks.
- **Again at 09:11 UTC:** a DNS outage stopped Harbor's Pi install for A on `tailscale__tailscale-19847`
  (`NetworkConnectionError`, so the agent never ran and the trial is not scored). Its replacement
  failed three times in 60 s because Harbor could not resolve its own API. Harbor's no-result retries
  in `run_batch.py` now wait 2 and then 4 minutes. The task was rerun after the batch.

## F-06: the strong model's free tier could not run one held-out task (pool, policy 2.3.0)

- **Seen:** planning the A and Best runs on 2026-12-12. Gemini 4 Hydrogen's free tier allows 20
  requests a day per project (F-02). The held-out B trials used 75 to 209 model calls per task
  (assistant turns in Pi's session logs), so A pinned to Hydrogen would end on the quota partway through
  its first task, and Pi does not retry a quota error. A and Best also share the same 20 requests.
  Paying for the paid tier was not an option for this project.
- **Change:** policy 2.4.0 makes **Kimi K3.1 Pro on NVIDIA's free API** (`nvidia/moonshotai/kimi-k3.1-pro`,
  in Pi 1.8.0's catalog) the strong tier and the pinned model. NVIDIA's free API limits requests per
  minute, not per day. The change went in at 07:14 UTC, before any held-out A or Best trial
  (`runs/heldout-launch.txt`). B was unaffected because Nemotron is pinned there.
- **Checked live (sandbox, 2026-12-12):** a Nemotron to Kimi switch after the first tool call took
  effect on the next call. One Kimi call got an NVIDIA `503 Overloaded` (queue wait limit); Pi retried
  it and the run finished. The router (rules engine) also ran on the new pool and wrote its receipt.
- **What it costs the study:**
  - **Best was tuned with Hydrogen as strong.** The engine choice (D over E) carries over, because it
    rests on decision time and judge calls, not on the strong model. But the tuning numbers do not
    carry over.
  - **Kimi takes no effort parameter**, so neither tier does. The latency rule, which lowers effort,
    can no longer act (KNOWN_GAPS).
  - **Reference prices come from a secondary source.** Moonshot's list price, $2.00 in, $10.00 out and
    $0.20 cached per 1M tokens, was read through a secondary summary, not platform.kimi.ai. NVIDIA
    turned out to cache and report it (82% of A's Kimi input tokens were cache reads), and RESULTS.md
    prices those at the cached rate.
  - **A is no longer "Hydrogen pinned".** RESULTS.md says which strong model A used.

## F-07: held-out sessions ended on NVIDIA rate limits with nine agents on one key (policy 2.4.0)

- **Seen:** first A/Best batch on the Kimi pool, 2026-12-12 07:14 to 07:45 UTC, with nine trials at
  once on one NVIDIA key. A on `tailscale__tailscale-19847` and on `ArcadeData__arcadedb-4411` each
  ended after 7 calls. Pi had used its six retries (5 s doubling to a 60 s cap, about 3 minutes), and
  every attempt got `429 Too Many Requests` or `503 Overloaded`. Best on arcadedb got the same 429s on
  Nemotron after 57 calls. The rate limit is on the account, not the model.
- **Two causes:**
  1. **Too many agents on one key.** The batch ran nine agents at once, more than NVIDIA's free
     per-account limit allows.
  2. **A policy rule meant for a two-provider pool.** Policy 1.5.0 listed NVIDIA's 429 text
     (`"title":"too many requests"`) as a refusal that lasts for the task: it moved work to Google and
     banned the NVIDIA tier for the rest of the task. In the 2.4.0 pool both tiers share one NVIDIA
     account, so the first burst banned Kimi for the rest of the task while Nemotron was just as
     limited. Best then ran on Nemotron only.
- **Fix:**
  - **Policy 2.4.1.** A 429 is retried on the same model (`"429": 20`), and the phrase is gone from
    `avoid_tier_for_rest_of_task_when`. The two-provider behaviour is still unit-tested on a copy of
    the policy.
  - **Longer Pi retries.** The adapter now sets 15 retries, 5 s doubling to a 90 s cap (about 18
    minutes).
  - **Fewer agents.** The batch was restarted with six agents (`--task-parallel 3`).
- **Results:** every A and Best trial of the first batch was voided, the one pass included, so the
  voiding picks no winners. They are kept in `runs/_void-heldout-AD-ratelimit/` and the restart is
  logged in `runs/heldout-launch.txt`.
- **What remains:**
  - **B ran with the old retry settings,** but alone overnight. None of its eight trials ended on a
    rate limit (they ended on their own or at the 50-minute limit).
  - **Time spent waiting out rate limits counts** toward the 50-minute agent limit, for A and Best
    alike.

## F-08: the cost ceiling saw no spend on the free pool (plugin 2.3.0; fixed in 2.3.1 after the runs)

- **Seen:** 2026-12-12 12:10 UTC, after the held-out runs. A live sub-task demo
  (`tests/subtask/run_subtask_demo.sh`) printed a receipt whose total reference cost was $0.0000
  while its split listed $0.0406 of input and $0.0181 of output.
- **Cause:** the receipt's total, its per-model costs and, worse, the session feature `spentUsd` that
  the cost ceiling reads were all summed from Pi's own `usage.cost.total`. Pi takes that figure from its
  catalog, which prices free-tier models at $0, so on the NVIDIA pool the ceiling never saw any spend.
  The split was already priced at the reference prices, which is why the receipt disagreed with itself.
  Nemotron's reference price was also still the $0 placeholder.
- **Fix (plugin 2.3.1):**
  - `features.ts` `referenceCost()` prices each call at `prices.ts`, falling back to Pi's figure only
    for a model with no reference price.
  - The receipt's total and model mix use the same reference cost as its split.
  - Nemotron gets a reference price ($0.50 / $2.20 / $0.10 cached, DeepInfra) and the cache profile
    observed on NVIDIA.
  - Unit test "F-08: spend is counted at reference prices …".
- **Effect on the held-out results:** none on pass, time or the repriced money in RESULTS.md, which
  never used the plugin's figures.
  - The fixed code was replayed over every held-out Best decision (REPLAY.md, `plugin-2.3.1`): 4 of
    1,169 decisions change, all in one trial (`fallow-rs__fallow-821`). At call 29 the engine's advice
    to raise to Kimi (`engine:raise`) becomes "stay" on Nemotron now that Nemotron has a price; the
    other three are the retries that follow it.
  - The cost ceiling would not have fired: no Best trial came near the $2.00 soft limit at reference
    prices.
  - The held-out trials ran 2.3.0; that is what `runs/heldout-launch.txt` records.

## F-09: Nemotron's cache was modelled as "never caches" (plugin 2.3.0; fixed in 2.3.1 after the runs)

- **Seen:** every held-out Best trial. On 501 of the 1,055 Nemotron calls that carry an
  `estimate_check`, the estimate said 0 cached tokens while NVIDIA reported cached input; over all of
  them the estimate said 0 and NVIDIA reported 24.0M cached tokens (93% of Nemotron's input). Source:
  `estimate_check` in `traces/heldout/*.jsonl`; measured by `eval/estimate_error.py`.
- **Cause:** `prices.ts` gave Nemotron the profile `NO_CACHE_ASSUMED`, written for the Gemini-era pool
  where no cheap-tier caching had been observed. NVIDIA's API does cache, and reports it.
- **Effect:** the stay estimate on cheap was too high, so the plugin overstated what staying on Nemotron
  cost. With Nemotron priced at $0 (F-08) the error was worth $0 and moved no decision during the runs.
- **Fix (plugin 2.3.1):** `NEMOTRON_CACHE` (implicit caching, read discount 0.8, write premium marked
  unknown, source "observed on NVIDIA"). The replay with the fixed code is the `plugin-2.3.1` row of
  REPLAY.md: 4 decisions change, in one trial.
- **Scenario:** INC-01, predicted 0.30. The prediction assumed the Gemini pool and missed it.

## F-10: cheap-only Best trials failed with no step-up signal (policy 2.4.1, by design)

- **Seen:** Best on `cloudflare__vinext-1574` and `nesquena__hermes-webui-3069` ran every completed call
  on Nemotron and failed the verifier. Their decision records hold no `step_up:*` rule (vinext: 60
  `stay`, 2 `engine:lower`, the rest retries; hermes-webui: 79 `stay`, 5 `engine:lower`, the rest
  retries). Source: `runs/heldout-D-<task>/*/agent/copperline/decisions.jsonl`.
- **Cause:** the step-up signals (failed command, failing tests, repeated edits, calls without progress)
  fire only on visible failure. A session that edits cleanly and is wrong looks like progress, and the
  hidden SWE-rebench tests run only after Pi exits.
- **Not fixed.** A fix needs a signal that sees correctness before the end, for example running the
  repository's own tests as a gate. It is listed in KNOWN_GAPS.md.
- **Scenario:** INC-02, predicted 0.90.

## F-11: trials of one task raced on Harbor's task cache (batch runner, Harbor 0.28.0)

- **Seen:** shared batch, 2026-12-14. `shared-D-pyinfra-dev__pyinfra-1679_interface` attempt 1 exited
  with `OSError: [Errno 39] Directory not empty` under `~/.cache/harbor/tasks/packages/swe-rebench/…`;
  first attempts of B on copier and fusesoc also exited before writing a result; on ytmusicapi the
  first two attempts of A, B and D failed, and A's and D's third attempts ended in Harbor with
  `RuntimeError: Docker compose command failed … getwd: no such file or directory`. Source:
  `runs/shared-*-sigma67__ytmusicapi-909_interface/*/result.json`; batch log lines "attempt 1 produced
  no result.json".
- **Cause:** `run_batch.py` started A, B and D of one task at the same moment. Each Harbor process
  unpacked the same task package into the shared cache, replacing the directory another was building from.
- **Effect on results:** none on scoring. The agent never ran in any of these attempts; by the held-out
  rule a trial whose agent never ran is not counted and is rerun. A and D on ytmusicapi were rerun as
  `shared-A-…-fill1` and `shared-D-…-fill1`, which are the scored trials. RESULTS.md marks the two
  unscored folders.
- **Fixed after the runs:** `run_batch.py --stagger` (default 90 s) starts the first configuration of a
  task alone, and the others once its package is unpacked.

## F-12: Kimi's queue 503s undid Best's step-ups (policy 2.4.1, shared runs)

- **Seen:** every Best trial on the shared tasks. Best stepped up to Kimi five times
  (`step_up:calls_without_progress` four times, at call 11 in hermes-webui, fusesoc and copier and at
  call 23 in copier; `step_up:failed_commands_in_a_row` once, at call 64 in ytmusicapi), and started
  pyinfra on Kimi. Four of those six stretches on Kimi ended in `provider_error:switch` back to
  Nemotron after two to fifteen calls (hermes-webui call 15, copier calls 13 and 25, pyinfra call 16),
  each on NVIDIA's 503 `router policy class "default" queue max_wait_ms limit reached`. 89% of Best's
  completed calls (231 of 261) ran on Nemotron. A, pinned to Kimi, waited through the same 503s (194
  refused attempts) and passed three of the five tasks; Best passed none. Source: `traces/shared/D/`,
  field `policy.provider_error`.
- **Cause:** policy 2.4.1 allows two same-model retries on a 503 (`same_model_retries: "503": 2`) and
  then switches tier. On NVIDIA's free API a 503 is a queue limit on a busy model, not an outage, and
  it came in bursts. So every step-up lasted only until the next burst, and Best ran as a slower B.
- **What a replay says:** with `"503": 20` (`eval/replay/policies/2.4.1-503stay.yaml`) 43 of 429
  decisions change in three trials, all keeping calls on Kimi; modelled cost on the recorded tokens
  rises from $1.80 to $2.09 (REPLAY.md). A replay cannot say whether those trials would have passed.
- **Not changed.** The same candidate was replayed on the seeded draw before these runs and not adopted;
  adopting it now would be choosing a policy on the held-out tasks. It is the first change to test on
  fresh tasks (KNOWN_GAPS).
- **Scenario:** INC-03 (retries and provider overload decide the outcome), predicted 0.97.

