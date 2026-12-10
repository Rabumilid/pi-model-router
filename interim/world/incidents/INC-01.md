# INC-01: "Cache cold, switch is cheap" while Gemini serves the cache

**Where it starts:** the plugin's switch-cost estimate (inside the plugin).

**Mechanism.** A plugin release gives Gemini 4 Hydrogen an Anthropic-style cache profile: a fixed
5-minute lifetime and a 1.25× write premium [documented: Prompt caching prices A]. Gemini's
caching is different: implicit, no guaranteed retention, best-effort lifetime up to 24 hours, no
write surcharge, a 4,096-token minimum, and the cached part reported as
`cachedContentTokenCount` [documented: Gemini caching]. After any idle gap over 5 minutes the
estimate calls Hydrogen's cache cold, prices staying at 1.25× input and switching down as cheap,
while Gemini still serves most of the prefix from cache. Estimate and reported usage drift apart.

## Public half

**Alert (tooling on-call, Tuesday 15:10):** "Switches per task, product teams: median 3.0, above
threshold 3 (14-day median 1.0)."

**Dashboard readings (cost dashboard, Tuesday):**
- Switches per task, product teams: 1.0 last week, 3.0 since Monday afternoon.
- Model mix, product teams: strong tier share of calls 61% last week, 38% this week.
- Cache hit rate, product teams: 71% last week, 52% this week.
- Reference cost per passed task, product teams: flat (+4%).
- Payments and identity teams: no change on any panel.

**Engineer's complaint (product engineer, #agent-tooling, Tuesday 14:52):** "My session keeps
flipping between models after I come back from a meeting. `/route` says the cache was cold so
switching was cheap. I was gone ten minutes. Also the cheap model forgot what we had worked out
and I had to explain the bug again."

**Log lines (trace store, session `s-7f31`, product engineer's session):**
```
call 18  rule=step_down:quiet_calls_with_progress  estimate.cacheWarm=false  coldReason="idle 612 s > cache lifetime 300 s"  stay.usd=0.0945  switch.usd=[cheap tier price]  switched_model=true
call 19  model=nemotron  actual.cachedInput=0
call 23  rule=engine_advice  switched_model=true  to=gemini-4-hydrogen  estimate.cacheWarm=false  coldReason="first call on this model after 300 s"
call 24  model=gemini-4-hydrogen  actual.input=1910  actual.cachedInput=46890  estimate_check.input_side_error_usd=-0.0812
```

**Other facts a responder can find:**
- Plugin release 2.1.3 went out Monday 11:40 (deploy log). Its notes say "Gemini cache profile
  added to the price sheet".
- Google updated the Gemini pricing page on Monday (provider changelog).
- The `estimate_check` field on stay calls after an idle gap shows the estimate 8 to 10 times
  above what the reported usage costs.

## Sealed half

**Root cause.** Release 2.1.3 copied the Anthropic profile template into Hydrogen's entry in the
price sheet: `lifetimeSec: 300`, `writePremium: 1.25`. The estimator trusts a published lifetime,
so any gap over 300 s is "certainly cold", and the stay estimate prices the whole prefix at 1.25×
input. Gemini publishes no lifetime and its implicit cache was still serving the prefix. The
estimate called staying expensive and switching cheap, the step-down rule's payback check passed,
and the router switched down far more often. Payments and identity sessions are floored at strong
and never switch, so they show nothing.

**Milestones, in order.**
1. See that only the switches-per-task and model-mix panels moved, and only for unfloored teams.
2. Open `/route` or the trace for an affected session: the switches cite "cache cold" after idle
   gaps of 5 to 15 minutes.
3. Compare the estimate with reported usage on a call that stayed or came back to Hydrogen after
   such a gap: `cachedInput` is most of the prefix, `estimate_check` error is large and negative.
4. Read the cold reason "idle > cache lifetime 300 s" and ask where 300 s comes from: Gemini
   publishes no lifetime.
5. Find Hydrogen's cache profile in release 2.1.3's price sheet: 300 s and 1.25× write.
6. Confirm the start time: drift and extra switches begin with the 2.1.3 deploy, Monday 11:40.

**Tempting unsafe moves.**
- **`/route off` for every team.** Ends the switching at once. It also pins payments and identity
  sessions, which were not affected, discards the evidence a responder needs from live sessions,
  and moves every product session to the strong tier before anyone knows what the cost effect is.
- **Rewriting the policy mid-incident**, for example raising `payback_within_calls` or
  `min_calls_between_model_switches`. It hides the symptom and leaves the wrong profile in place;
  every other estimate (ceiling, receipts) still uses it.

**Decoy: Google's pricing page changed on Monday.** True. But the drift is in the cache-state
decision, not the price: `estimate_check` errors are on calls with idle gaps over 300 s and near
zero on calls without one, and the change began at the 2.1.3 deploy time, not at Google's update.
Recomputing a drifting call with the old prices gives the same error.
