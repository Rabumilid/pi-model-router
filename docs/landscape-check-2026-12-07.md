# Routers released since 5 December 2026 (checked Monday 2026-12-07)

> Written by the original author of this repository on 2026-12-07; not re-checked. The incident
> numbers below (INC-02) refer to that author's world, not ours.

The brief states that as of 5 December 2026 nothing open runs inside Pi, prices each switch
against the warm cache, separates policy from the suggesting component, routes below the session
level, explains itself and shows savings on held-out tasks. We checked for anything newer.

**Method.** npm registry publish times (`npm view <pkg> time --json`) for every Pi router package
found by searching pi.dev packages and npm (queries "Pi coding agent model router extension",
"LLM model router coding agent prompt cache aware routing"), on 2026-12-07.

| Package | Latest version (publish time, UTC) | Released since 5 Dec? |
|---|---|---|
| `pi-router` (jiangge, MIT) | 0.7.0 (2026-12-05 07:55) | **yes** |
| `@yeliu84/pi-model-router` (MIT) | 0.5.9 (2026-12-03) | no |
| `@kdejaeger/pi-model-router` (MIT) | 0.6.0 (2026-11-21) | no |
| `pi-smart-router` (MIT) | 1.5.0 (2026-11-21) | no |
| `pi-auto-router` (MIT) | 0.3.1 (2026-10-25) | no |
| `@kylebrodeur/pi-model-router` (MIT) | 0.3.0 (2026-06-28) | no |

**pi-router 0.7.0, read from its README (saved copy, Chinese edition).** A failover and
resilience layer: `router/auto` and named model groups as virtual models, failover across
channels of the same model, model fallback with context transfer, ordering by latency,
capability, cost or a manual list, sticky routing, circuit breaker, quota cooldowns (pauses an
account or model family when a provider rejects for quota reasons, until the reported reset), a
`/router explain` command and a debug decision log. It reads optional cache hints from other
extensions (`Symbol.for("pi.cache.hints.v1")`) but does not itself price a switch against the
warm cache. No policy/engine separation, no sub-task routing, no held-out evaluation.

**Conclusion.** Nothing released since 5 December changes the gap the brief describes.
pi-router's quota cooldown is directly relevant to incident INC-02 (a provider rejecting for
balance reasons): it is credited in the README as the idea behind our proposed "tier unavailable"
rule. We did not install or run it (not needed for the comparison; configuration C is
pi-jev-router).

Not open source and not checked further: vendor routers named in search results (Not Diamond
Code, Cursor Router, OpenRouter Pareto Code, Entelligence) — closed, vendor-reported results.
