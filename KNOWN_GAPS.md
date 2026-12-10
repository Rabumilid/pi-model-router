# Known gaps

What the plugin, the harness and our evidence do **not** cover, as of 2026-12-10. Plugin 2.0.0,
policy 2.2.0. No runs have been made with this pool yet, so every gap below comes from the code,
the providers' documentation or the brief, not from run records. Each gap says what it affects and
where it is shown.

## The plugin

| Gap | Effect | Shown in |
|---|---|---|
| **Pi's retry classes come from its code, not its docs.** Which errors Pi 1.8.0 retries (429, 503 and similar, with back-off), which it never retries (quota and billing), and that it treats 413 as a context overflow (compact, retry once) were read in `@earendil-works/pi-coding-agent` 1.8.0's bundled code. Pi does not document them. | Policy section 9 assumes this behaviour. A Pi update could change it without notice. An error Pi does not retry never reaches `route()` again, so no switch is possible: the run ends at that call. | DESIGN §6; `tests/pi-behaviour/retry_classification.mjs` |
| **Gemini's cache lifetime is unknown.** Google's implicit caching is best effort, "no guaranteed retention window or cost savings", up to 24 hours. The estimate assumes a cache is warm unless it is certainly cold, and logs the cold case as `worst`. | A stay estimate can be too low when Google has dropped the cache early. The record shows both figures. | DESIGN §3; `switchcost.ts` |
| **Nemotron's caching is not documented among our sources.** The profile assumes no cache. | If NVIDIA's endpoint does cache, stay estimates on the cheap tier are too high in tokens. At the placeholder price of $0 this changes no decision. | `prices.ts` (`NO_CACHE_ASSUMED`) |
| **Nemotron's reference price is not set.** [TODO-ME: price, source and date.] Until then it counts as $0. | Every switch down looks free and pays back at once, so the payback rule never blocks one; the cost ceiling counts only Hydrogen and judge spend in tokens priced at $0. The brief's rule (cheap input at most a third of strong's, $0.50) cannot be checked yet. | `prices.ts`; DESIGN §3 |
| **All costs are reference estimates.** Actual spend is $0 on both free tiers. | Receipts, the ceiling and `--max-usd` act on an estimate, not on money. The figures say what a paid account would have cost, not what was paid. | README (Costs); `receipt.ts` |
| **Token counts differ between providers and the estimate ignores it.** A switch carries the previous provider's prompt size; Gemini and Nemotron tokenize differently. | Switch estimates in either direction can be off by the tokenizer difference. [TODO-ME: measure it on your runs with `eval/estimate_error.py`.] | DESIGN §4; `switchcost.ts` header |
| **Direct requests are logged without usage.** Compaction summaries reach `route()` with `reason: direct` and are recorded as a `direct_request` event with the chosen model but no tokens or cost. | Receipts under-count cost for long sessions that compact. | `index.ts` (direct branch) |
| **A delegated sub-task has no router.** The child Pi runs with `--no-extensions` on one model. It gets the parent's avoided tiers only if the parent already saw a lasting refusal. | A provider error inside a sub-task is retried by Pi on the same model and then ends the sub-task. | `subtask.ts`; unit tests in `plugin/tests/router.test.ts` |
| **A and B do not see the `delegate` tool.** It is registered only when routing starts on. | D and E's prompt carries one more tool definition than A's. Part of the plugin's cost, but the comparison is not tool-for-tool. | `index.ts` (tool registration) |
| **First-call size estimate is low.** On the first call the prompt is counted as characters ÷ 4, which undercounts JSON tool schemas and the provider's own tool prompt. | The estimate fields understate first-call cost; the first tier chosen does not depend on it. | `features.ts` |
| **After a compaction the prefix size is the pre-compaction one.** The estimate is marked cold (correct), but P is still the last prompt before the summary. | Overstates the cost of the first call after a compaction. | `features.ts` (`lastPromptTokens`) |
| **The cost ceiling is soft.** At 80% of $2.50 the router moves to the cheapest tier the floors allow; nothing stops a task at $2.50. | A floored task can exceed the ceiling, as POLICY.md says. | POLICY.md; `policy.ts` |
| **Free tiers share their limits.** NVIDIA's and Google's free tiers rate-limit by account; their limits are set by the providers. | B and the routed configurations depend on provider load and on other runs using the same keys at the same time. | policy section 9 |
| **Google uses free-tier data.** Google states that data sent on the Gemini API free tier is used to improve its products. | Task code and prompts sent to Hydrogen leave our control. Only run tasks whose code may be shared. | README (Keys and safety) |

## The evaluation

| Gap | Effect |
|---|---|
| **No runs yet.** CLAIMS.md, FAILURES.md and REPLAY.md are empty, and policies 2.0.0 to 2.2.0 were not replayed over any decision log. | Every behaviour above is shown by unit tests and code reading only. [TODO-ME: tuning runs, then the replay.] |
| **Configuration C (pi-jev-router) is not run.** No TypeSafe/Jev credentials. | No comparison with an existing router. |
| **The tuning tasks are all Python.** The held-out window spans Go, Java, Python, Rust and TypeScript. | Tuning choices (keyword lists, thresholds) may not carry over to other languages. |
| **One run per configuration per held-out task.** | Per-task differences of one or two passes are within run-to-run noise. |
| **Trials of one task may share Gemini's cache.** Requests with the same prefix can read a cache another trial left, for an unknown time (up to 24 hours). | Cost favours a configuration whose trials run close together. `eval/summarize_runs.py` reports a standalone figure that reprices reads beyond a trial's own prompts at the input rate, with a 24-hour window as an upper bound. |
| **Harbor runs Pi on Node 22** (Harbor's install); the sandbox uses Node 24. | Not yet compared. Paths in floors are matched on tool-call text, not on the working directory. |
