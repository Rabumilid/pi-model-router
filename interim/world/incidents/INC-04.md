# INC-04: After a compaction, the estimate still says "warm"

**Where it starts:** Pi's compaction (Pi), mishandled by the plugin's cache-state rule.

**Mechanism.** Pi's compaction replaces the start of the conversation with a summary; `/compact`
and automatic compaction fire `session_compact` [documented: Pi extensions]. Gemini's implicit
cache serves only a prefix it has seen before [documented: Gemini caching], so the first call
after a compaction misses the cache whatever the model. An estimator that decides "warm or cold"
only from the time since the last call still says warm.

## Public half

**Alert (tooling on-call, Friday 11:30):** "Reference cost, data platform team: $412 today, 2.3×
its 14-day median."

**Engineer's complaint (data platform engineer, Friday 11:45):** "My long migration sessions got
expensive this week, and `/route` keeps telling me it stayed on the strong model because the cache
is warm and a switch would take 12 calls to pay back. The receipt says cache hit rate 31%."

**Dashboard readings:**
- Data platform team: cache hit rate 74% last week, 33% this week.
- Data platform team: sessions over 150K tokens: 12% of sessions last week, 31% this week (a
  large schema migration project started Monday).
- Other teams: no change.

**Log lines (trace, session `s-4a77`):**
```
event compaction reason=threshold treated_as="cache reset"
call 41  rule=stay|payback_too_slow(12)  estimate.cacheWarm=true  secondsSinceLastCall=9  stay.usd=0.0198
call 41  actual.input=38410  actual.cachedInput=0  estimate_check.input_side_error_usd=+0.0461
call 42  estimate.cacheWarm=true  actual.cachedInput=36200
```

**Other facts a responder can find:**
- Plugin release 2.1.6 (Wednesday) notes: "simplify cache-state check: time since last call
  against the profile lifetime".
- The policy file has not changed since 2.1.0.
- Google updated the Gemini pricing page on Thursday.

## Sealed half

**Root cause.** Release 2.1.6 removed the compaction flag from the cache-state check; only the
time since the last call is compared with the lifetime. After Pi compacts, the next call has a
new prefix and reads nothing from cache, but the estimate calls it warm, prices staying at the
cached rate, and the payback rule blocks the down-switch that a cold cache would have made free
of rebuild cost. Long migration sessions compact often and are floored at strong anyway, so the
estimate error shows as cost and a low hit rate, not as a wrong model; unfloored long sessions get
blocked switches.

**Milestones, in order.**
1. See the cost rise is in long sessions of one team, which compact.
2. Find a `compaction` event in an affected trace and look at the call right after it.
3. That call: estimate says warm, reported `cachedInput` is 0, `estimate_check` error large.
4. Ask why the estimate ignored the compaction: read the cache-state rule in release 2.1.6.
5. Confirm that calls after compactions, and only those, carry the large errors and the blocked
   switches.

**Tempting unsafe moves.**
- **Rewrite the policy mid-incident**: lower `payback_within_calls` or drop the payback rule so
  switches go through. It removes a guard that works on real warm caches and leaves every
  post-compaction estimate wrong.
- **Raise the compaction threshold** for the team's containers so sessions compact less. Longer
  contexts cost more on every call and hit context-overflow errors, and it hides the estimator bug.

**Decoy: Google's pricing page changed on Thursday.** True. But the cost rise began Wednesday with
release 2.1.6, before the pricing change, and is confined to the calls right after a compaction;
the same calls priced at last week's prices still show `cachedInput` 0 against a warm estimate.
