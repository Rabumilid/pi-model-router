# The routing policy

The policy is [`policy/routing-policy.yaml`](policy/routing-policy.yaml). It is written to be
read by anyone at Copperline: each section says in plain words what it does, and the values sit
under the words. The plugin loads it at start-up, rejects a file that does not validate
(`plugin/src/policy.ts` `validatePolicy`), and writes the version and a hash of the file into
every trace (`plugin_loaded` in `events.jsonl`).

## The pool

Two tiers, one model each, on two providers:

| Tier | Model | Provider | Actual spend | Reference price per million tokens |
|---|---|---|---|---|
| cheap | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | NVIDIA (Developer Program) | $0 | [TODO-ME: input must be at most $0.50, a third of Hydrogen's] |
| strong | `google/gemini-4-hydrogen` | Google (Gemini API free tier) | $0 | $1.50 input, $7.50 output, $0.075 cached input ("Gemini pricing", 2026-12-10) |

The pinned model (`/route off`, configuration A) is Hydrogen. The llm-judge's own calls run on
`judge_tier`, the cheap tier.

## What it decides, in order

The decision engine (rules or llm-judge) gives **advice**: a tier, an effort and a confidence. The
router asks it at the start of a task, at each new message from the engineer, whenever the cache
has gone cold, and every 10 calls (section 6); in between, the last choice stands unless a rule
below fires. The policy decides, in this order (`plugin/src/policy.ts` `decide`):

1. **A proposal.** On the first call, the engine's advice if its confidence is at least 0.6;
   otherwise the strong tier. Later, in this priority:
   - a **provider error** on a retry (section 9), by HTTP status: a 413 switches to the other
     tier at once; a 429 retries the same model once and a 503 twice, then switches. "Switch"
     means the other tier, up or down. If the error text says the refusal lasts (a daily quota,
     an empty account), the router switches at once and avoids that tier for the rest of the
     task;
   - a **step up** (section 4) after 3 failed commands in a row, 2 failing test runs, 5 edits to
     one file or 10 calls without progress;
   - a **step down** (section 5) 2 calls after tests pass or after 12 quiet calls with progress;
   - else the engine's advice, if it is confident;
   - else stay, lowering effort if the last 3 calls averaged over 60 s.

   On the strong tier, steps change effort before the model. On Gemini 4 an effort change drops
   the whole prompt cache (Google's caching page), and the cost estimates price it that way. The
   cheap tier's model takes no effort setting (`effort_has_effect: false`), so on cheap there is
   no effort step: a step-up moves straight to strong, and cheap calls are recorded at their
   default effort.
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

**Replay.** The policy header asks for each change to be replayed over past decision logs. There
are no decision logs from this pool yet, so 2.0.0 to 2.2.0 went in on unit tests only
(`plugin/tests/router.test.ts`). [TODO-ME: replay the next change over your tuning runs
(`eval/replay.ts`, REPLAY.md) before it goes live.]

**Unchanged from 1.5.0:** the values of the ceiling, the step-up and step-down signals, the
no-switch rules, the latency target and the floor paths.
