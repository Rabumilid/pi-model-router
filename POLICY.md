# The routing policy

The policy is [`policy/routing-policy.yaml`](policy/routing-policy.yaml). It is written to be
read by anyone at Copperline: each section says in plain words what it does, and the values sit
under the words. The plugin loads it at start-up, rejects a file that does not validate
(`plugin/src/policy.ts` `validatePolicy`), and writes the version and a hash of the file into
every trace (`plugin_loaded` in `events.jsonl`).

## The pool

Two tiers, one model each. From policy 2.4.0 both are on NVIDIA's free API (the table below); until 2.3.0 strong was Gemini 4 Hydrogen on Google's free tier ($1.50 / $7.50 / $0.075 cached).

| Tier | Model | Provider | Actual spend | Reference price per million tokens |
|---|---|---|---|---|
| cheap | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | NVIDIA (Developer Program) | $0 | $0.50 input, $2.20 output, $0.10 cached (DeepInfra list, read 2026-12-12; in the plugin from 2.3.1, $0 placeholder before) |
| strong | `nvidia/moonshotai/kimi-k3.1-pro` | NVIDIA (Developer Program) | $0 | $2.00 input, $10.00 output, $0.20 cached (Moonshot list, read 2026-12-12) |

The pinned model (`/route off`, configuration A) is Kimi K3.1 Pro (Hydrogen until 2.3.0). Cheap input is a quarter of strong's. The llm-judge's own calls run on
`judge_tier`, the cheap tier.

## What it decides, in order

The decision engine (rules or llm-judge) gives **advice**: a tier, an effort and a confidence. The
router asks it at the start of a task, at each new message from the engineer, whenever the cache
has gone cold, and every 10 calls (section 6); in between, the last choice stands unless a rule
below fires. The policy decides, in this order (`plugin/src/policy.ts` `decide`):

1. **A proposal.** On the first call, the engine's advice if its confidence is at least 0.6;
   otherwise the strong tier. Later, in this priority:
   - a **provider error** on a retry (section 9), by HTTP status: a 413 switches to the other
     tier at once; a 429 retries the same model up to 20 times (both tiers share one NVIDIA account, so
     switching would not escape the limit) and a 503 twice, then switches. "Switch"
     means the other tier, up or down. If the error text says the refusal lasts (a daily quota,
     an empty account), the router switches at once and avoids that tier for the rest of the
     task;
   - a **step up** (section 4) after 3 failed commands in a row, 2 failing test runs, 5 edits to
     one file or 10 calls without progress;
   - a **step down** (section 5) 2 calls after tests pass or after 12 quiet calls with progress;
   - else the engine's advice, if it is confident;
   - else stay, lowering effort if the last 3 calls averaged over 60 s.

   Where a model takes an effort setting, steps change effort before the model. Neither model in
   the 2.4.x pool does (`effort_has_effect: false` on both tiers), so a step moves straight to the
   other tier and calls are recorded at their default effort. (On the tuning pool's Gemini 4, an
   effort change drops the whole prompt cache, and the estimates priced it that way.)
2. **Cost ceiling** (section 2): $2.50 per task, in reference cost. Once 80% of it is spent, the
   proposal becomes the cheapest tier the floors allow. Spend counts the model calls, the
   llm-judge's calls and sub-tasks. It is a soft ceiling: nothing stops a task at $2.50, and a
   floor wins over it. With actual spend at $0 the ceiling acts on the estimate only.
3. **Refused tiers** a provider turned down for the rest of the task are skipped.
4. **Floors** (section 3). Payments, auth, billing, ledger, secrets, crypto and credentials work,
   and data migrations, run on the strong tier at medium effort at least. A floor applies once a
   matching path appears in the task or in any tool call, and it stays for the task. Floors are
   applied after the engine and the ceiling, so nothing goes below them: not the engine, not the
   cost ceiling, not text in the task, not a provider error (a 413 on floored work stays on
   strong).
5. **No-switch rules** (section 6) can keep the current model: at least 4 calls between model
   switches and at most 3 per task; a down-switch on a warm cache must pay back its cache rebuild
   within 8 calls, estimated before switching and logged. They never block a move made by a
   floor, a provider error or the cost ceiling.

**Retries belong to Pi.** Pi decides whether a failed call is retried and how long to wait. The
router never retries anything itself; it only picks the model for each retry Pi makes, and counts
each real HTTP attempt once, from Pi's `after_provider_response` event.

**Latency target: 60 seconds per model call** (`latency_target_per_call_seconds`). When no other
rule fires and the last 3 calls averaged more than 60 seconds, the router lowers effort by one
step and keeps the model. It never changes the model for speed, and it does nothing at low
effort. On Gemini 4 the lower effort costs a cold cache on the next call. Unit test: "latency
target" in `plugin/tests/router.test.ts`.

Sub-tasks (section 7) start in a fresh context, which is a cold cache anyway. The engine's
advice on the spec sets their tier; with no confident advice they start on the cheap tier. The
parent's floor carries over. Requests outside the agent loop, such as compaction summaries, go to
the strong tier (section 8).

## Change log

Every change bumps `version`.

| Version | When | Tiers | Why |
|---|---|---|---|
| 1.0.0–1.5.0 | 2026-12-07 to 2026-12-08 | three tiers on Anthropic and NVIDIA | Earlier versions by the original author of this repository. Their run records were removed, so they are not carried over or compared against. |
| 2.0.0 | 2026-12-10 | cheap Nemotron 3 Ultra (NVIDIA) / strong Gemini 4 Hydrogen (Google) | Moved to a two-model pool on free tiers. The mid tier is gone: the data-migrations floor and compaction summaries (`direct_requests_tier`) move to strong, since the cheap tier is not trusted with them. The llm-judge runs on `judge_tier: cheap`. Prices are now reference prices with a cache profile per model (`plugin/src/prices.ts`). |
| 2.1.0 | 2026-12-10 | unchanged | Provider errors by HTTP status (section 9, `same_model_retries`): 413 switches on the next retry (the request is too large for that provider, and Pi has already compacted once), 429 retries the same model once, 503 twice, then switch. With two tiers on two providers, a switch is also a change of provider. Floors still win. |
| 2.2.0 | 2026-12-10 | unchanged | The cheap tier gets `effort_has_effect: false`. Pi's model catalog lists Nemotron 3 Ultra as taking no reasoning-effort parameter, so raising its effort changed nothing NVIDIA received while the records said "effort raised", and a step-up on cheap spent its move on a no-op. Now a step-up on cheap moves straight to strong, step-downs and the latency rule do not touch effort on cheap, and cheap calls are recorded at their default effort. Found while writing incident INC-05. |
| 2.3.0 | 2026-12-11 | unchanged | Section 9 now works for the refusal this pool actually hits: Gemini 4 Hydrogen's free tier allows 20 requests per day per project. Pi does not retry a quota error, so the old rule (switch on the retry) never ran, and every routed session ended on the refusal. Two changes. (1) `resume_after_lasting_refusal: 2`: when a call ends on a lasting refusal, the plugin marks that tier unavailable for the task and asks Pi for one more run (`agent_before_settle`), at most twice per task. (2) An unavailable tier moves work to the nearest available tier, *down* if nothing above is left (before, only up, so a refused top tier was kept). Floors still win: floored work stays on strong even if strong refused. FAILURES.md F-02. Unit tests: `policy 2.3.0 (F-02)`. Live: `tests/midrun/run_failover_probe.sh`. |
| 2.4.0 | 2026-12-12 | cheap Nemotron 3 Ultra (NVIDIA) / strong **Kimi K3.1 Pro (NVIDIA)** | The strong tier and the pinned model move from Gemini 4 Hydrogen to Kimi K3.1 Pro on NVIDIA's free API. Hydrogen's free tier (20 requests a day) cannot run one held-out task: B used 75 to 209 calls per task. Kimi, like Nemotron, takes no effort parameter in Pi's catalog, so the strong tier gets `effort_has_effect: false` too. Rules are otherwise unchanged. Reference price: Moonshot list, $2 / $10 / $0.20 cached per 1M. FAILURES.md F-06. Live: a Nemotron to Kimi switch took effect on the next call (sandbox probe). |
| 2.4.1 | 2026-12-12 | unchanged | Both tiers now share one NVIDIA account, so a 429 says nothing about the tier. `same_model_retries."429"` goes from 1 to 20 (stay, and let Pi back off), and NVIDIA's per-minute 429 text (`"title":"too many requests"`, added in 1.5.0 when the tiers were on two providers) leaves `avoid_tier_for_rest_of_task_when`. Under 2.4.0 the first rate-limit burst banned Kimi for the rest of the task. FAILURES.md F-07. |

**Replay.** The policy header asks for each change to be replayed over past decision logs. 2.0.0 to 2.2.0
went in on unit tests only (`plugin/tests/router.test.ts`). 2.3.0 went in on unit tests and a live
sandbox probe. It changes decisions only after a lasting refusal, and no logged decision had a
continuation after one, so replaying the earlier logs could not show a difference. 2.4.0 changes only the model behind the strong tier and its effort flag; it was checked with unit tests (the effort tests now run on a copy of the policy where strong honours effort) and a live probe. 2.4.1 changes only what a 429 does; the cross-provider behaviour is unit-tested on a copy of the policy. REPLAY.md replays variants over the held-out decisions made under 2.4.1.

**Unchanged from 1.5.0:** the values of the ceiling, the step-up and step-down signals, the
no-switch rules, the latency target and the floor paths.
