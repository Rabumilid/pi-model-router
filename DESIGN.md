# Design

copperline-router 2.0.0, policy 2.2.0, Pi 1.8.0. Code paths without a folder are in `plugin/src/`.
Functions are named instead of line numbers.

## 1. Engines and the policy

An engine suggests; the policy decides. Every engine implements `DecisionEngine.suggest(EngineInput) → EngineAdvice` (`types.ts`): from the task text, session features, current choice and request reason it returns a tier (cheap or strong), an effort, a confidence (0–1) and a rationale.

- **rules** uses no LLM. It scores the task text: a score of 1 or less advises cheap at confidence 0.65, otherwise strong at 0.7 (0.75 from a score of 3). Trouble signals advise strong. Mid-session without new evidence it answers at 0.5, below the policy's threshold, which means "no opinion" (`engines/rules.ts` `rulesTier`, `RulesEngine`).
- **llm-judge** asks the policy's `judge_tier` model (the cheap tier, Nemotron) for JSON naming `cheap` or `strong` (`engines/llm.ts` `JUDGE_SYSTEM`, `parseJudge`). Any other answer, or an error, returns confidence 0: no advice, never a lower tier. Each judge call writes a `judge_call` event and is counted on the receipt.

`COPPERLINE_ENGINE` picks the engine at start-up; D sets `rules`, E `llm` (`harbor_adapter/run_config.py`). An unknown name runs, and is recorded as, `rules`. The policy file is the same for both; `plugin_loaded` records its hash and the engine.

`decide()` (`policy.ts`) proposes, then constrains, in this order:

1. Proposal: on a retry, the provider-error rule (section 6 below); else a step-up or step-down signal; else advice that is error-free at confidence 0.6 or more; else stay, at lower effort if calls average over 60 s. The first call takes the advice, else strong.
2. Cost ceiling: past 80% of $2.50 in reference cost, counting judge and sub-task spend, the cheap tier.
3. Tiers a provider refused for the rest of the task are skipped.
4. Floors: once a floor path appears in the task text or a tool call, tier and effort stay at or above the floor.
5. No-switch rules: at most 3 model changes, 4 calls apart; a warm down-switch must pay back within 8 calls. Floor, provider-error and ceiling moves are exempt.

Advice names a tier, never a model. The engine is asked on the first call, on each user message, when the cache is cold and every 10 calls. `eval/injection_test.ts` checks whether text added to a task moves either engine, and whether floors hold against it.

## 2. Levels of routing

| Level | What the model receives | Cost |
|---|---|---|
| Between calls: `route()`, before each request (`index.ts`) | Pi's own prompt, tools and history; the plugin sets only the model and effort | Engine: rules $0, llm-judge one cheap-tier call. A model change, and on Gemini 4 an effort change, rebuilds the cache |
| Sub-task: the `delegate` tool (`index.ts`, `subtask.ts`) | A written spec plus Pi's own prompt and tools; no parent history. The child runs with `--no-extensions`, so without the router | A cold cache. Engine advice on the spec, else cheap; the parent's floor holds. One record |
| Direct, e.g. a compaction summary | Whatever Pi sends | One strong-tier call, logged without usage |

[TODO-ME: a live sub-task run with this pool; `tests/subtask/run_subtask_demo.sh`.]

## 3. The switch-cost model

Before each routed call, `estimateSwitch()` (`switchcost.ts`) prices it at reference prices (`prices.ts`). P is the prompt size the provider reported last call, N the tokens added since (last output plus new messages at characters ÷ 4), O the mean output of the last five calls (`features.ts`).

Each model has a **cache profile** (`types.ts` `CacheProfile`, values in `prices.ts`):

| | Gemini 4 Hydrogen | Nemotron 3 Ultra |
|---|---|---|
| Mechanism | implicit (on by default, no guarantee) | none assumed: no caching documentation among our sources |
| Minimum prefix | 4,096 tokens | - |
| Cached-input discount | 95% | - |
| Write surcharge | none | - |
| Lifetime | not published (best effort, up to 24 h): `null` | - |
| Effort change keeps the cache | no ("changing thinking_level invalidates 100% of your cache") | - |
| Always billed at the input rate | at least the last 2,050 tokens of a request | - |

The formulas (`switchcost.ts` header):

- C(m), what model m can serve from cache on a warm prefix: 0 if m caches nothing or P is under its minimum; else P less any shortfall of N against the uncached tail (Hydrogen: C = min(P, P + N − 2,050)).
- stay, warm: C × read + (P + N − C) × write + O × output; cold: (P + N) × write + O × output.
- switch to n: K′ × read + (P + N − K′) × write + O × output, at n's prices. K is the prompt of n's own last successful call in this task, cleared by a compaction; K′ applies n's cache rules to it.
- payback: switch premium ÷ saving per later warm call.
- write = the cache-write price where a provider bills one, else the input price. Where a write premium is not published, the best case uses input and the worst case 1.25 × input.

The cache is **certainly cold** on the first call, after a compaction, after an effort change on a model whose cache does not survive one, when the model caches nothing, when the prefix is under the minimum, or when the idle gap exceeds a published lifetime. Gemini publishes no lifetime, so when none of these holds the estimate **assumes warm**, writes the assumption into the record, and logs the cold case as `worst`. Assuming warm is conservative against switching away from a cache that may still be there. Each record logs the estimate, the other tier's cost and the check against the provider's reported tokens (`cachedInput` is Gemini's `cachedContentTokenCount`, as Pi reports it in `usage.cacheRead`).

Worked example on Hydrogen, at $1.50 input, $0.075 cached input and $7.50 output per million tokens, computed with the formulas above:

| P / N / O | Cache | Stay |
|---|---|---|
| 60,000 / 1,000 / 500 | warm: C = 58,950, 2,050 tokens at input | $0.0112 |
| 60,000 / 1,000 / 500 | cold (first call, compaction or an effort change) | $0.0953 |
| 120,000 / 1,000 / 500 | warm: C = 118,950 | $0.0157 |
| 120,000 / 1,000 / 500 | cold | $0.1853 |
| 3,000 / 500 / 500 | under the 4,096 minimum: always cold | $0.0090 |

So on Hydrogen an effort change at 60,000 tokens costs about $0.084 more on the next call than staying at the same effort, and the policy still steps effort before the model on Hydrogen, because a model switch loses the cache too and also the model's own thinking; on the cheap tier there is no effort step at all, since Nemotron takes no effort setting in Pi (policy 2.2.0, `effort_has_effect: false`). A switch from Hydrogen to Nemotron is priced at Nemotron's reference price, which is $0 until it is set ([TODO-ME]): at the placeholder every switch down pays back at once, so the payback rule cannot block it yet. Recompute this section once the price is set. A move up never pays back in money; step-ups are exempt from the payback rule.

## 4. What a switch loses

- **Thinking.** Pi drops thinking blocks made by another model, keeps its answers as text, strips thought signatures and renames tool-call IDs (`@earendil-works/pi-ai` 1.8.0, `dist/api/transform-messages.js`). The check is per message, so a return to a model restores its thinking.
- **The cache**, less any K′ the new model still holds (section 3).
- **Format and tokens.** Hydrogen gets Google's Gemini API, Nemotron OpenAI-style chat completions; they tokenize differently, and the estimate prices the same token count on both sides (KNOWN_GAPS.md).

## 5. Compaction

A compaction rewrites the prefix, so the next call misses every model's cache. The plugin leaves compaction to Pi, logs a `compaction` event (`treated_as: "cache reset"`) and clears K (`session_compact` handler in `index.ts`). The next estimate is cold, so the engine is asked and the payback rule cannot block a down-switch. With routing on, the summary is a direct request on the strong tier (policy section 8). Limit: P stays the pre-compaction size.

## 6. Provider errors and retries

Pi owns retries. In Pi 1.8.0's code (not its docs), 429 and 503 and similar errors are retried with back-off; quota and billing errors are not retried at all; a 413 or `request_too_large` counts as a context overflow, so Pi compacts and retries the turn once. Harbor runs set `retry.maxRetries` 6 (`harbor_adapter/routed_pi.py`).

On each retry Pi calls `route()` again with `reason: retry`. The plugin passes the HTTP status it last saw (`after_provider_response`) to `decide()`, which prefers it over status numbers found in the error text. Section 9 of the policy then allows `same_model_retries` on the same model (413: 0, 429: 1, 503: 2), counted as a streak per tier and status; past the budget it switches to the other tier, which is also the other provider. A floor blocks a switch down. Error text that says the refusal lasts switches at once and avoids the tier for the rest of the task. Any other decision ends the streak.

`after_provider_response` fires once per HTTP attempt, including Pi's internal retries, so the receipt's `provider_attempts` (total and by status) counts what was actually sent; statuses of 400 and above also write a `provider_response` event. The decision record lists the statuses behind its call (`attempts`).

## 7. Mid-run model change

`pi.setModel()` called while the agent loop runs should take effect at the next LLM call of the same run. A probe extension (`tests/midrun/midrun-probe.ts`, run in the sandbox container by `tests/midrun/run_probe.sh`, from Hydrogen to Nemotron by default) calls it from `tool_execution_end` and logs the model of every payload and answer. [TODO-ME: run the probe with this pool and record the result.]
