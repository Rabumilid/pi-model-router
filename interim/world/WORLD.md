# Copperline's agent platform

Plain description of the world, to paste into the Sim Hours authoring skill. Tags on provider and
Pi behaviour: `[documented: <alias>]` (aliases in `interim/SOURCES.md`), `[observed: <log file>]`
for what our own runs showed, `[read in code: <file>]` for behaviour read in a package's source
that its docs do not state. People are named by role only.

## The company and the engineers

- Copperline is a payments company in Toronto with 220 engineers. Its engineers run coding
  agents on most of their work, and the internal tooling team has standardised on Pi.
- Every session used to run on one frontier model at its default effort. The agent bill doubled
  in two quarters; the VP of Engineering asked the tooling team for a router the engineers can
  read and switch off.
- The work engineers hand to Pi:
  - **Payments backend engineers**: changes under `payments/`, `ledger/`, `billing/`; small bug
    fixes with a failing test, refactors, invoice and rounding logic. Sensitive paths.
  - **Identity engineers**: changes under `auth/`, `credentials`, `secrets/`. Sensitive paths.
  - **Data platform engineers**: schema changes under `migrations/` and `alembic/`.
  - **Product engineers**: everything else: API handlers, reports, CLI tools, tests, docs. Most
    sessions; many are short, some turn into long debugging loops.
- Engineers run Pi in containers (Pi has no permission prompts). A typical session is 20 to 60
  model calls; long ones reach 100K+ prompt tokens.

## The plugin: copperline-router

Owned by the **internal tooling team**. Loaded into every Pi session as an extension.

- **Policy file** `policy/routing-policy.yaml`, version 2.1.0, readable by non-engineers. Two
  tiers: cheap and strong. Pinned model for `/route off`: strong at medium effort. Cost ceiling
  $2.50 per task (soft, at 80%), latency target 60 s per call, floors (payments, auth, billing,
  ledger, secrets, crypto, credentials and migrations work stays on strong at medium effort or
  above), step-up and step-down signals, no-switch rules (4 calls between switches, at most 3 per
  task, payback within 8 calls), provider-error rules by HTTP status. Changes to it are reviewed
  by the tooling team and the policy owner (an engineering manager in the tooling team).
- **Two decision engines**, swappable without touching the policy: `rules` (no LLM: task text
  keywords, paths, tracebacks, session signals) and `llm-judge` (asks the cheap model for a tier
  and a confidence). The engine advises; the policy decides; floors are applied last.
- **Switch-cost estimate** before every call: stay vs switch from the prompt size, the cache state
  and each model's cache profile and reference prices. Where a provider publishes no cache
  lifetime, the estimate assumes warm and logs the cold case as the worst case.
- **Decision records**: one JSONL line per call in `decisions.jsonl` (engine input and output,
  rule that fired, estimates, provider-reported usage including cached tokens, HTTP attempts).
  Events (`compaction`, `provider_response`, `judge_call`, `model_select`, `routing_off`) in
  `events.jsonl`.
- **`/route`**: explains the last five decisions in plain words. `/route off` pins the session to
  the strong model; `/route on` turns routing back on; `/route receipt`, `/route policy`.
- **Receipt** at the end of each task: model mix, reference cost split into cached input,
  uncached input, output and judge calls, cache hit rate, provider attempts by status, and the
  estimated cost of staying pinned to the strong model (labelled an estimate).

## Model providers

No gateway: Pi calls each provider's API directly with a key held in the container's environment.

### Strong tier: Google Gemini 4 Hydrogen (Gemini API)

- Reference price $1.50 input, $7.50 output, $0.075 cached input per million tokens
  [documented: TODO-ME alias for the Gemini pricing page]. Copperline's actual spend is on the free
  tier, $0; dashboards show reference cost.
- Caching is implicit and on by default, with no guaranteed retention window or cost saving
  [documented: Gemini caching].
- Cache lifetime: best effort, up to 24 hours, not guaranteed [documented: Gemini caching].
- Minimum cacheable prefix 4,096 tokens [documented: Gemini caching].
- Cached input is 95% cheaper; no storage fee and no cache-write surcharge [documented: Gemini
  caching].
- Changing `thinking_level` invalidates the whole cache [documented: Gemini caching].
- At least the last 2,050 tokens of every request are billed at the input rate [documented:
  Gemini caching].
- Reported cached tokens: `usageMetadata.cachedContentTokenCount` [documented: Gemini caching];
  Pi exposes it as `usage.cacheRead` [observed: TODO-ME interim/observations/raw/o2].
- Explicit context caches, with a set lifetime, exist as a separate product [documented: Google
  Cloud context cache]. Copperline does not use them.
- Free-tier data is used by Google to improve its products [documented: TODO-ME alias for the
  Gemini pricing page].

### Cheap tier: NVIDIA Nemotron 3 Ultra (NVIDIA API, Developer Program)

- Free under the NVIDIA Developer Program; reference price [TODO-ME].
- Caching: no documentation among our sources. The plugin assumes none [TODO-ME: observed in
  interim/observations/raw/o2].
- Pi's catalog lists it as a reasoning model that takes no reasoning-effort parameter
  (`supportsReasoningEffort: false`), so the effort Pi selects is not sent to NVIDIA [read in code:
  `@earendil-works/pi-ai` 1.8.0, `dist/providers/data/nvidia.json`].
- Free endpoints have tight, provider-set request limits [documented: OpenRouter free-tier
  limits; documented: Tutors' free-API sheet].

### How other providers price caches (for comparison, not in the pool)

- Anthropic: explicit cache breakpoints, a 5-minute default lifetime, writes at a premium over
  input, reads at a small fraction [documented: Prompt caching prices A].
- OpenAI: automatic caching of repeated prompt prefixes; keep the prefix unchanged to hit it
  [documented: Prompt caching prices B; documented: OpenAI keep-prefix].

## Pi behaviour the world depends on

- `pi.setModel()` returns `false` if authentication is not configured for the model's provider
  [documented: Pi extensions].
- The thinking level is clamped to the model's capabilities; non-reasoning models always use
  "off" [documented: Pi extensions].
- `after_provider_response` fires for each HTTP response, including errors and retried attempts
  [documented: Pi extensions].
- `/compact` or automatic compaction fires `session_before_compact`, then `session_compact`
  [documented: Pi extensions]. A compaction rewrites the start of the conversation, so the next
  request has a new prefix.
- Retries: Pi retries 429 and 503 with back-off; it does not retry quota or billing errors; it
  treats 413 as a context overflow (compact, then retry once) [read in code:
  `@earendil-works/pi-coding-agent` 1.8.0, `dist/chunk-KBNQNV33.js`].
- A model change made during a run takes effect at the next call [TODO-ME: observed in
  `tests/midrun` output].

## CI, dashboards and traces

- **CI** runs each repository's own tests on every pull request. An agent session's change that
  fails CI comes back to the engineer who ran it. Read by: the engineer, and the reviewing
  engineer.
- **Cost dashboard** (tooling team): built nightly from every session's `receipt.json`.
  Panels: reference cost per team per day, cost per task, cache hit rate, model mix, switches per
  task, provider attempts by status, judge calls. All costs are reference estimates. Read by: the
  tooling team daily, engineering managers weekly, the VP of Engineering monthly.
- **Traces**: every session's `decisions.jsonl` and `events.jsonl` are shipped to the trace store,
  searchable by session id, team and rule. Read by: the tooling team when investigating;
  engineers via `/route` in their own session.
- **Provider status**: the providers' public status pages. Read by: the tooling on-call.
- **Deploys**: a deploy log lists every service and plugin release with its time. Read by:
  everyone on call.

## Owners and paging

| Part | Owner | Paged when it breaks |
|---|---|---|
| copperline-router plugin and its policy file | internal tooling team (policy owner: tooling engineering manager) | tooling on-call |
| Pi install and container images | internal tooling team | tooling on-call |
| Provider accounts and keys (Google, NVIDIA) | platform team | platform on-call; tooling on-call is told |
| Cost dashboard | internal tooling team | not paged; tickets in the tooling queue |
| Trace store | platform team | platform on-call |
| CI | developer productivity team | developer productivity on-call |
| Each repository's code | the team that owns it | that team's on-call |

Alerts that page the tooling on-call: reference cost per team per day more than twice its
14-day median; share of sessions ending on a provider error over 10% in an hour; cache hit rate
under half its 14-day median for a day; switches per task over 3 for a team's median.
