# Design

copperline-router 2.3.1 (the shared held-out trials ran it; the earlier seeded draw ran 2.3.0), policy 2.4.1, Pi 1.8.0. Code paths without a
folder are in `plugin/src/`.

## 1. Engines and the policy

An engine suggests; the policy decides. Both engines implement `DecisionEngine.suggest(EngineInput) →
EngineAdvice` (`types.ts`): from the task text, session features, current choice and request reason, a
tier (cheap or strong), an effort, a confidence (0–1) and a rationale. Advice names a tier, never a model.

- **rules** (no LLM, `engines/rules.ts`) scores the task text: a score of 1 or less advises cheap at
  confidence 0.65, otherwise strong at 0.7 (0.75 from a score of 3). Trouble signals advise strong.
  Mid-session without new evidence it answers at 0.5, below the policy's threshold: no opinion.
- **llm-judge** (`engines/llm.ts`) asks the `judge_tier` model (Nemotron) for JSON naming `cheap` or
  `strong`. Any other answer or an error returns confidence 0: no advice, never a lower tier.

`COPPERLINE_ENGINE` picks the engine at start-up (D `rules`, E `llm`); the policy file is the same for
both, and `plugin_loaded` records its hash and the engine. `decide()` (`policy.ts`) proposes, then
constrains, in this order:

1. **Proposal:** on a retry, the provider-error rule (§6); else a step-up signal (3 failed commands in a
   row, 2 failing test runs, 5 edits to one file, 10 calls without progress) or step-down signal (2 calls
   after tests pass, 12 quiet calls); else advice at confidence ≥ 0.6; else stay, at lower effort if the
   last 3 calls averaged over 60 s. The first call takes the advice, else strong.
2. **Cost ceiling:** past 80% of $2.50 in reference cost (judge and sub-task spend included), cheap.
3. Tiers a provider refused for the rest of the task are skipped.
4. **Floors:** once a floor path (payments/, auth/, migrations …) appears in the task text or a tool
   call, tier and effort stay at or above the floor. Nothing earlier can lower them.
5. **No-switch rules:** at most 3 model changes, 4 calls apart; a warm down-switch must pay back within
   8 calls. Floor, provider-error and ceiling moves are exempt; step-ups are exempt from payback.

The engine is asked on the first call, on each user message, when the cache is cold and every 10 calls.
`eval/injection_test.ts` checks that text added to a task cannot push either engine below a floor.

## 2. Levels of routing

| Level | What the model receives | Cost |
|---|---|---|
| Between calls: `route()` before each request (`index.ts`) | Pi's own prompt, tools and history, unchanged; the plugin sets only model and effort | rules $0, llm-judge one cheap call; a model change rebuilds the cache |
| Sub-task: the `delegate` tool (`subtask.ts`) | A written spec (goal, files, constraints, what the parent learned, done-when) plus Pi's prompt and tools; no parent history. The child runs `--no-extensions` | A cold cache; engine advice on the spec, else cheap; the parent's floor holds. One record |
| Direct (e.g. a compaction summary) | Whatever Pi sends | One strong call, logged without usage |

The plugin assembles context only for a sub-task's spec. A live sub-task run on the 2.4.1 pool
(`tests/subtask/run_subtask_demo.sh`, evidence in `docs/evidence/subtask-demo-2026-12-12/`) passed its
tests with one delegation. Best did not delegate on any held-out task.

## 3. The switch-cost model

Before each routed call `estimateSwitch()` (`switchcost.ts`) prices staying and switching at reference
prices (`prices.ts`). P is the prompt the provider reported last call; N the tokens added since
(characters ÷ 4); O the mean output of the last five calls. Each model has a cache profile
(`CacheProfile`): mechanism, minimum prefix, read discount, write premium, lifetime, and whether an
effort change keeps the cache.

- C(m), what m serves from cache on a warm prefix: 0 if m caches nothing or P is under its minimum, else
  P less any uncached tail.
- stay, warm: C × read + (P + N − C) × write + O × output; cold: (P + N) × write + O × output.
- switch to n: K′ × read + (P + N − K′) × write + O × output at n's prices, where K′ is what n still holds
  from its own last call in this task (cleared by a compaction).
- payback = switch premium ÷ saving per later warm call. write = the cache-write price where one is
  billed, else input; where a premium is unpublished, the worst case uses 1.25 × input.

The cache is **certainly cold** on the first call, after a compaction, after an effort change on a model
whose cache does not survive one, below the minimum prefix, or past a published lifetime. Kimi and
Gemini publish no lifetime, so otherwise the estimate **assumes warm**, says so in the record, and logs
the cold case as `worst`. After the call the record's `estimate_check` compares estimated and reported
cached and uncached tokens.

**When a switch pays, on this pool** (Kimi $2.00 / $0.20 cached / $10.00 out; Nemotron $0.50 / $0.10 /
$2.20 per 1M; P = 60,000, N = 1,000, O = 500; computed with `estimateSwitch`):

| Case | Stay on Kimi | Switch to Nemotron | Pays back |
|---|---|---|---|
| Kimi warm, Nemotron cold | $0.0190 | $0.0316 (+$0.0126) | after 2 calls ($0.0114 saved per call) |
| Kimi warm, Nemotron still holds 50,000 | $0.0190 | $0.0116 | at once |
| Kimi actually cold (`worst`) | $0.1575 | $0.0392 | at once |

At this 4× price ratio a warm step-down pays back in about 2 calls, so the 8-call payback rule blocks it
only near the end of a task. A step-up never pays back in money. On the shared held-out runs the estimate's
input side ran low by a median 13% on warm Nemotron calls (4.5% on Kimi): it assumes the whole warm
prefix is read from cache, and NVIDIA read about 95% of it (`eval/estimate_error.py --provider nvidia
--split shared`). No shared switch depended on it: all nine were step-ups or 503 failovers, which the
payback rule does not gate. On the seeded draw (plugin 2.3.0) Nemotron was priced at $0 and modelled as
never caching (F-08, F-09).

## 4. What a switch loses

- **Thinking.** Pi drops thinking blocks made by another model, keeps their answers as text and renames
  tool-call IDs (`pi-ai` 1.8.0 `transform-messages.js`). The check is per message, so returning to a
  model restores its thinking.
- **Thought signatures.** Gemini refuses a history whose function calls lack a signature, so a
  Nemotron-written history could not be sent to Hydrogen (F-01). `crossmodel.ts`, in
  `before_provider_request`, sets Google's documented `skip_thought_signature_validator` on the first
  function call of each unsigned model turn and logs `signature_patch`; nothing else in the payload
  changes. Kimi and Nemotron both use OpenAI chat completions and need no repair.
- **The cache**, less any K′ the new model still holds (§3).
- **Format and tokens.** Providers tokenize differently; the estimate prices one token count on both
  sides (KNOWN_GAPS.md).

## 5. Compaction

A compaction rewrites the prefix, so the next call misses every model's cache. The plugin leaves
compaction to Pi, logs a `compaction` event (`treated_as: "cache reset"`) and clears K. The next estimate
is cold, so the engine is asked and the payback rule cannot block a down-switch. No held-out session
(shared or seeded) compacted. Limit: P stays the pre-compaction size until the next reported prompt.

## 6. Provider errors and retries

Pi owns retries: in Pi 1.8.0's code (not its docs) 429/503 are retried with back-off, quota and billing
errors are not, and a 413 compacts and retries once. Harbor runs set `retry.maxRetries` 15 with up to
90 s between attempts (`harbor_adapter/routed_pi.py`; 6 and 60 s in the voided first batch, F-07). On
each retry Pi calls `route()` with `reason: retry`; `decide()` uses the last HTTP status and policy §9's
`same_model_retries` (413: 0, 429: 20, 503: 2) before switching tier. A floor blocks a switch down. The
receipt counts every HTTP attempt by status.

## 7. Does a model change take effect at the next call?

Yes. `tests/midrun/run_crossmodel_probe.sh` (sandbox, Pi 1.8.0, 2026-12-11) calls `pi.setModel()` from
`tool_execution_end` while the agent loop runs: the next `before_provider_request` payload named the new
model, and that call and the next were answered by it (`model_select` then `signature_patch` in the
events). Evidence: `docs/evidence/crossmodel-probe-2026-12-11/`. Repeated on the 2.4.0 pool (Nemotron to
Kimi, 2026-12-12): the next request named `moonshotai/kimi-k3.1-pro` and Kimi answered
(`docs/evidence/kimi-probe-2026-12-12/`). Routed calls do not need `setModel`: `route()` picks the model
per request, so a switch is the request itself. `/route off` uses `setModel` and takes effect the same way.
