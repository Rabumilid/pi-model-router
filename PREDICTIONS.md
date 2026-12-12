# Predictions

For each incident in `interim/world/incidents/`, the probability (0 to 1) that **my own plugin**
causes it during this week's tuning and held-out runs, with reasons. Scored on Saturday against
FAILURES.md with a Brier score (Brier 1950). **Not committed at the interim deadline.** The
probabilities below were filled in on 2026-12-11 by the coding agent (Claude Code), after the
F-01 fix and during the Best-selection tuning pass, and frozen **before any held-out run**: the
file's SHA-256 is written to `runs/heldout-launch.txt` when the held-out batch starts. They see one more day of
evidence than interim predictions would have (the 2026-12-10 tuning trials and F-01).

Plugin 2.0.0, policy 2.2.0, Pi 1.8.0. Pool: cheap Nemotron 3 Ultra (NVIDIA), strong Gemini 4
Hydrogen (Google), both on free tiers. "Facts" below are read from the code at those versions,
with file and line; they are the inputs to the probabilities, not the probabilities.

| Incident | What would count as it happening in my runs | Probability | Reasons |
|---|---|---|---|
| INC-01 cache estimate wrong for Gemini | A decision whose estimate says cold (or warm) while the provider's reported cached tokens say the opposite, moving a switch decision | 0.30 | Hydrogen is assumed warm with no lifetime, so the INC-01 direction (cold while cached) cannot happen on strong. On cheap, though, Nemotron is modelled `mechanism: none` (always cold), and the 2026-12-10 routed scrapy trial reported a 74.7% cache hit rate over 25 Nemotron calls. So estimate and usage already disagree on every cheap call. It moves a *decision* only if the stay/switch comparison flips, and at Nemotron's $0 reference price it rarely does. Likely visible as drift, unlikely to move a switch. |
| INC-02 wrong result looks like progress | A routed task on the cheap tier that fails its verifier tests while no step-up signal fired in the session | 0.90 | Step-up signals fire only on failures, and a clean edit counts as progress. The rules engine sends short, low-signal tasks to cheap, and SWE-rebench grades with hidden tests after Pi exits. With about 16 routed trials, at least one cheap-only trial failing its verifier with no step-up is close to certain: the 2026-12-10 D trial already had 24 cheap calls before a step-up. |
| INC-03 retries burn the free cap; attempts miscounted | A task that ends on a quota/rate-limit error after retries, or a receipt whose `provider_attempts` disagrees with the requests actually sent | 0.97 | **Revised 2026-12-11 17:45 UTC, before any held-out run (was 0.40).** The first 2.1.0 tuning trial (D, a2aproject) made 9 Hydrogen calls, and its receipt shows 0 provider attempts. pi-ai 1.8.0's Google adapter (`dist/api/google-generative-ai.js`) never calls `onResponse`, so `after_provider_response` does not fire for Gemini's successful responses, and every receipt with Hydrogen calls undercounts its attempts. The 'attempts disagree with requests sent' half of the incident is therefore close to certain in A, D and E. The quota half alone stays near 0.4. |
| INC-04 "warm" after a compaction | A call right after a compaction whose estimate says warm, or a compaction that the plugin did not record | 0.05 | Compaction forces cold and clears warm-prefix memory, so 'warm after compaction' would need a code bug the unit tests miss. Also, no 2026-12-10 trial compacted: prompts stayed far below Pi's threshold for 1M-token-class windows. Most likely it never happens. |
| INC-05 `/route` reports a change that did not happen | A record, receipt or `route.txt` line that states a model or effort change the provider did not receive | 0.10 | `/route off` and start-up pinning act only on `setModel` returning true. Routed calls go through `route()`, not `setModel`. Effort on cheap is recorded as the default, since policy 2.2.0 has `effort_has_effect: false`. Harbor passes both keys to D/E, so the no-key branch needs a key that fails mid-run. What remains is the catalog flag drifting, which won't happen within this week's pinned Pi. |

The five probabilities must differ, and each reason should name the facts below that move it.

## Facts about my plugin, per incident

### INC-01: cache profile and the estimate

- Gemini 4 Hydrogen's profile has no fixed lifetime: `lifetimeSec: null` — **yes, unknown lifetime**
  (`plugin/src/prices.ts:40`). No 5-minute TTL anywhere for Gemini.
- Write premium for Hydrogen: `writePremium: 0` (`plugin/src/prices.ts:39`); the 1.25× multiplier
  is used only for a *worst case* when a premium is "unknown" (`plugin/src/prices.ts:33`,
  `:96-98`).
- Minimum prefix 4,096 and the 2,050-token uncached tail are modelled
  (`plugin/src/prices.ts:37`, `:42`; `plugin/src/switchcost.ts:52-57`).
- With no published lifetime the estimate **assumes warm** and logs the cold case as `worst`
  (`plugin/src/switchcost.ts:80`, `:84`, `:112-115`). So the remaining risk is the opposite
  direction from the seed: "warm" when Google has dropped the cache.
- Estimator uses time since last call: **only against a published lifetime**, which Hydrogen does
  not have (`plugin/src/switchcost.ts:80`).
- Nemotron is assumed to cache nothing: `mechanism: "none"` → always "cold"
  (`plugin/src/prices.ts:46-55`; `plugin/src/switchcost.ts:78`). If NVIDIA does report cached
  tokens (O2 part c will show), every Nemotron estimate drifts from usage. At Nemotron's $0
  placeholder price (`plugin/src/prices.ts:65-72`) the drift is in tokens, not dollars.
- Reported cached tokens are recorded: `cachedInput = usage.cacheRead`, raw usage kept
  (`plugin/src/index.ts:165`). Whether Pi fills `cacheRead` from Gemini's
  `cachedContentTokenCount`: not yet seen. Both 2026-12-10 A trials failed every Hydrogen call
  (503s and a DNS error), so no Hydrogen usage exists. NVIDIA does report cached tokens through Pi
  (280,576 of the D trial's input tokens on Nemotron), which contradicts the `none` profile.
- Each record carries `estimate_check` against the reported usage (`plugin/src/index.ts:370`).

### INC-02: signals only see failures

- Step-up triggers are all failure counts: failed commands, failing test runs, same-file edits,
  calls without progress (`plugin/src/policy.ts:109-112`).
- A successful edit or write counts as progress and resets "calls without progress"
  (`plugin/src/features.ts:146-153`, `:204`). **yes, a wrong but successful edit looks like progress.**
- A passing test run counts as progress and can start a step-down 2 calls later
  (`plugin/src/features.ts:162-166`; `plugin/src/policy.ts:117`). A test the agent wrote itself is
  not told apart from the repository's tests.
- No signal reads the content of a result (no check of values, only exit codes and test counts)
  (`plugin/src/features.ts:68-82`, `:159-178`).
- The rules engine advises cheap for a task scoring 1 or less (`plugin/src/engines/rules.ts:22`);
  floors cover only the listed paths (`policy/routing-policy.yaml:91-99`).
- SWE-rebench tasks are verified by the repository's own tests (in Harbor's verifier, after Pi
  ends), so a wrong result shows as reward 0 in `runs/`.

### INC-03: retries, quota and the attempt count

- Retries belong to Pi; the plugin never retries (`plugin/src/index.ts:375-376`).
- Harbor runs set `retry.maxRetries` 6 (`harbor_adapter/routed_pi.py:47`): up to 7 requests per
  rate-limited call.
- Attempts are counted **only** in `after_provider_response` (`plugin/src/index.ts:77-79`,
  `:377-384`); `message_end` does not count them (`plugin/src/index.ts:362-373`). **Double count:
  no, by construction.**
- Pi's docs say `after_provider_response` does not fire for errors inside an already started SSE
  stream (Pi 1.8.0 `docs/extensions.md:897`), so the count can be **low**, not high.
- Status rules: 429 → one same-model retry then switch; quota/"per day" text → switch at once
  and avoid that tier for the task (`policy/routing-policy.yaml:181-189`;
  `plugin/src/policy.ts:236-265`).
- Pi does not retry quota or billing errors at all [read in code: Pi 1.8.0], so `route()` is not
  called again and no switch is possible; the session ends.
- Both tiers are free tiers with provider-set limits; floored work cannot leave the strong tier
  (`plugin/src/policy.ts:337-345`).

### INC-04: compaction

- `session_compact` sets `compactedSinceLastCall` and clears every model's warm-prefix memory
  (`plugin/src/index.ts:387-391`). **Compaction forces cold: yes.**
- The flag reaches the estimate (`plugin/src/index.ts:288`, `:294`) and makes it cold with reason
  "compaction since last call" (`plugin/src/switchcost.ts:76`), then is cleared
  (`plugin/src/index.ts:314`). With routing off, the observer path uses it too
  (`plugin/src/index.ts:349-352`).
- `session_compact_failed` is not handled: a failed compaction leaves the flag unset (correct,
  the prefix did not change) (`plugin/src/index.ts`, no handler).
- After a compaction the prefix size P is still the pre-compaction one
  (`plugin/src/features.ts:186`, `:210`): the cost of that call is overstated, not called warm.
- The compaction summary itself is a direct request on strong, logged without usage
  (`plugin/src/index.ts:274-279`).
- Whether a run compacts at all depends on session length: the longest prompt in the
  2026-12-10 trials was 28,953 tokens (D, scrapy), far below Pi's threshold.

### INC-05: what `/route` reports vs what Pi did

- `/route off`: routing is marked off **only if `pi.setModel` returned true**; otherwise routing
  stays on, the `routing_off` event records `ok: false, routing: "on"`, and the engineer is told
  "Routing is still ON" (`plugin/src/index.ts:450-463`). Fixed on 2026-12-10, before any run; until
  then `routingOn = false` was set even when the pin failed.
- Start-up with `COPPERLINE_ROUTER=off`: a failed pin leaves routing on, records it, and warns on
  stderr (`plugin/src/index.ts:410-420`). Same fix, same date.
- `/route on` uses the result (`plugin/src/index.ts:466-468`).
- Not covered by a unit test: the plugin glue in `index.ts` has none; O1c checks it live.
- Routed calls do not use `setModel`: `route()` returns the model and thinking level
  (`plugin/src/index.ts:322`); a model not in the registry throws (`plugin/src/index.ts:117-121`).
  Pi documents that `route()` may return only a model whose provider has credentials and that it
  clamps the thinking level to the returned model (Pi 1.8.0 `docs/virtual-models.md:65`).
- Pi's catalog marks Nemotron 3 Ultra `supportsReasoningEffort: false` (`@earendil-works/pi-ai`
  1.8.0 `dist/providers/data/nvidia.json`). Policy 2.2.0 marks the cheap tier
  `effort_has_effect: false` (`policy/routing-policy.yaml:57`): no effort steps on it
  (`plugin/src/policy.ts:124-126`, `:136`, `:146`, `:306`), a step-up on cheap moves straight to
  strong, and any effort on cheap is recorded as its default (`plugin/src/policy.ts:350`). Fixed on
  2026-12-10, before any run; unit test "policy 2.2.0: no effort steps on a tier whose model takes
  no effort". **Remaining risk:** the flag is set by hand from Pi's catalog; if Pi's catalog or
  NVIDIA changes, the policy does not notice.
- Gemini 4 Hydrogen takes effort (low, medium, high map to Gemini thinking levels in Pi's catalog,
  `dist/providers/data/google.json`), so effort steps remain on strong.
- The record keeps both the chosen effort and the assistant message's `thinkingLevel`
  (`plugin/src/index.ts:167`), so the mismatch is visible in traces, but `/route` explains the
  chosen one.
- In Harbor runs both keys are passed for D and E (`harbor_adapter/run_config.py`), so the
  no-key branch needs a missing or rotated key: O1 was not run. The 2026-12-11 probe shows
  `setModel` to Hydrogen returning `ok: true` mid-run, taking effect on the next request.

## Before you choose the numbers

- Evidence used: the four 2026-12-10 tuning trials (A on scrapy twice, D on scrapy once, a stopped
  A batch) and the 2026-12-11 cross-model probe (FAILURES.md F-01). The O1-O3 observation scripts
  were not run.
- Runs this week: Best-selection pass (D and E once each on six tuning tasks), then A, B and Best
  once each on the ten held-out tasks (tasks/heldout.txt), with plugin 2.1.0.
