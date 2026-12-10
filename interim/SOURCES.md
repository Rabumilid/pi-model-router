# Sources

Each mechanism in `interim/world/` cites one of these aliases. Full references are at the end.
"Opened by me" is the date I opened and read the page myself.

## Mechanism → source

| Mechanism | Where it is used | Source (alias) | Documented or observed |
|---|---|---|---|
| Gemini caching is implicit, on by default, with no guaranteed retention or saving | WORLD (providers); INC-01 | Gemini caching | documented |
| Gemini cache lifetime: best effort, up to 24 h, not guaranteed | WORLD; INC-01 | Gemini caching | documented |
| Gemini minimum cacheable prefix 4,096 tokens; last 2,050 tokens billed at input | WORLD; INC-01 | Gemini caching | documented |
| Gemini cached input 95% cheaper; no write surcharge | WORLD; INC-01 | Gemini caching | documented |
| Changing `thinking_level` invalidates the whole Gemini cache | WORLD; policy section 4 | Gemini caching | documented |
| Gemini reports cached tokens as `cachedContentTokenCount` | WORLD; INC-01 | Gemini caching | documented; Pi's mapping to `cacheRead`: [TODO-ME: observed in O2] |
| Explicit context caches with a set lifetime exist as a separate product | WORLD | Google Cloud context cache | documented |
| Anthropic-style cache: 5-minute default lifetime, write premium, cheap reads | WORLD (comparison); INC-01 (the wrong profile) | Prompt caching prices A | documented |
| OpenAI caches repeated prefixes; keep the prefix unchanged | WORLD (comparison) | Prompt caching prices B; OpenAI keep-prefix | documented |
| Free endpoints have tight request limits | WORLD; INC-03 | OpenRouter free-tier limits; Tutors' free-API sheet | documented |
| A cheap model returns the right tool with a wrong result (invoice test) | INC-02 | Tutors' free-API sheet | documented (their runs, 8 Dec 2026) |
| `pi.setModel()` returns `false` without auth for the model's provider | WORLD; INC-05 | Pi extensions | documented |
| Thinking level is clamped to model capabilities | WORLD; INC-05 | Pi extensions | documented |
| `after_provider_response` fires per HTTP response, including retried attempts; not for errors inside a started SSE stream | WORLD; INC-03 | Pi extensions | documented |
| `/compact` and automatic compaction fire `session_compact` | WORLD; INC-04 | Pi extensions | documented |
| Brier score for the predictions | PREDICTIONS.md | Brier 1950 | full text not opened |

**Behaviour read in code, not in any listed source** (flagged; [TODO-ME: decide whether to add
aliases for these or keep them tagged `[read in code]`]):

| Mechanism | Where | Code |
|---|---|---|
| Pi retries 429/503 with back-off, never retries quota or billing errors, treats 413 as a context overflow | WORLD; INC-03; policy section 9 | `@earendil-works/pi-coding-agent` 1.8.0, `dist/chunk-KBNQNV33.js` (`RETRYABLE_PROVIDER_ERROR_PATTERN`, `NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN`, `OVERFLOW_PATTERNS`) |
| Nemotron 3 Ultra takes no reasoning-effort parameter in Pi | WORLD; INC-05 | `@earendil-works/pi-ai` 1.8.0, `dist/providers/data/nvidia.json` (`compat.supportsReasoningEffort: false`) |

**Used but not in the list you gave me:** [TODO-ME: the Gemini pricing page you read for
Hydrogen's $1.50 / $7.50 / $0.075 and for "free-tier data is used to improve Google's products";
give it an alias, URL and date, or tell me which listed source covers it.]

**Observed in my own runs:** none yet. [TODO-ME: after O1-O3, add rows tagged
`[observed: interim/observations/raw/<path>]`. The rubric's top Realism score needs at least one
incident resting on your own observation.]

## Full references

Page titles other than the Pi, Gemini and Anthropic ones are taken from the URL; [TODO-ME: correct
them to the titles you see when you open each page].

| Alias | Reference | URL | What it supports | Opened by me |
|---|---|---|---|---|
| Pi extensions | Pi, Extension API | https://docs.pi.dev/latest/extensions | `pi.setModel` return value, thinking-level clamping, `after_provider_response`, compaction events, `ctx.compact()` | [TODO-ME] |
| Gemini caching | Google, Gemini API: Context caching | https://ai.google.dev/gemini-api/docs/generate-content/caching | Implicit caching, no guarantee, lifetime, minimum, discount, no write surcharge, thinking-level invalidation, uncached tail, `cachedContentTokenCount` | [TODO-ME] |
| Google Cloud context cache | Google Cloud, Vertex AI: Context cache overview | https://docs.cloud.google.com/vertex-ai/generative-ai/docs/context-cache/context-cache-overview | Explicit context caches as a separate product | [TODO-ME] |
| Prompt caching prices A | Anthropic, Prompt caching | https://platform.claude.com/docs/en/build-with-claude/prompt-caching | Anthropic cache lifetime, write premium and read price (the profile INC-01 wrongly applies to Gemini) | [TODO-ME] |
| Prompt caching prices B | OpenAI, Prompt caching | https://developers.openai.com/api/docs/guides/prompt-caching | OpenAI automatic prefix caching | [TODO-ME] |
| OpenAI keep-prefix | OpenAI, Keep the prefix unchanged | https://developers.openai.com/api/docs/guides/keep-prefix-unchanged | A changed prefix is a cache miss | [TODO-ME] |
| OpenRouter free-tier limits | OpenRouter, Free LLM APIs compared | https://openrouter.ai/blog/tutorials/free-llm-apis-compared/ | Free endpoints' request limits | [TODO-ME] |
| Tutors' free-API sheet | The tutors' sheet of free-API runs, 8 December 2026 | [TODO-ME: link or location] | Free-tier limits seen in their runs; a cheap model's right tool with a wrong result on the invoice test | [TODO-ME] |
| Brier 1950 | Glenn W. Brier, Verification of forecasts expressed in terms of probability, Monthly Weather Review 78(1):1–3, 1950 | - | The score applied to PREDICTIONS.md | Full text not opened |
