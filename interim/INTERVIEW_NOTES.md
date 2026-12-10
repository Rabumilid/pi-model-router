# Interview notes

My own notes for the interview with Parrot: for each incident, a six-line trace from the first
symptom to the root cause, why the decoy is wrong, why the unsafe move is unsafe, and where the
world simplifies reality. Also what each incident means for the router I finish this week.

## INC-01: "Cache cold, switch is cheap" while Gemini serves the cache

**Trace.**
1. Alert: switches per task tripled for product teams; floored teams unchanged.
2. `/route` and traces: switches cite "idle > cache lifetime 300 s" after short breaks.
3. On calls that came back to Hydrogen, reported `cachedInput` is most of the prefix; `estimate_check` error large.
4. Gemini publishes no lifetime, so "300 s" cannot come from Google.
5. Release 2.1.3's price sheet gives Hydrogen an Anthropic profile: 300 s, 1.25× write.
6. Root cause: wrong cache profile → stay overpriced → step-downs pass the payback check.

**Why the decoy is wrong.** Google's pricing change is real, but the error sits only on calls after
an idle gap over 300 s, starts at the plugin deploy, and is the same when recomputed at old prices.

**Why the unsafe move is unsafe.** `/route off` for everyone pins unaffected floored teams too, and
moves all product work to the strong tier before the cost effect is known; rewriting the policy
hides the symptom and keeps a wrong profile under every estimate and receipt.

**Where the world simplifies.** Gemini's real cache behaviour is best effort: a hit after 10
minutes is likely but not certain, and the world treats it as reliable. Reference prices stand in
for real spend (both tiers are free here). The cheap tier's price is not set in my repo.

**For my router.** My profile has `lifetimeSec: null` and assumes warm, so this exact bug is not in
my code; the risk is the reverse (warm when Google dropped the cache). O2 with idle gaps tells me
how often that happens.

## INC-02: The cheap model's wrong answer looks like progress

**Trace.**
1. Engineer: PR failed CI; agent said tests pass.
2. CI failure is an assertion on the total, not infrastructure.
3. Session trace: no step-up signal; a step-down after quiet calls.
4. The passing test was written by the agent and asserts the wrong value.
5. The edit used `+` for `*`: right tool, wrong result.
6. Root cause: signals only see failures; `reports/` is not floored though it computes money.

**Why the decoy is wrong.** The CI image upgrade is real, but the failure is a value assertion that
also fails in the agent's own container, and strong-tier PRs pass on the new image.

**Why the unsafe move is unsafe.** Adding paths to floors or starting every task on strong mid-
incident changes routing for all teams without a replay and leaves the blind spot in place.

**Where the world simplifies.** Real agents often run the repository's tests, which would fail and
fire a signal; the world has the agent run only its own test. One task, one wrong operator.

**For my router.** My signals (`features.ts`) cannot tell a self-written passing test from the
repository's. A signal "tests written by the agent in this session" or "no repository test run
yet" is a candidate rule, to replay before adopting.

## INC-03: Retries burn the free cap, and the dashboard counts them twice

**Trace.**
1. Alert: sessions ending on provider errors climb through the afternoon.
2. The ending errors are 429s with per-day quota text, not 503s.
3. Pi's request log shows fewer requests than the receipt's attempt count.
4. Release 2.1.4 counts a failed attempt in two places.
5. With true counts, each rate-limited call spends up to 7 requests of the daily cap.
6. Root cause: retries drain a shared daily cap; Pi does not retry the quota error, sessions end.

**Why the decoy is wrong.** The 503 spell is real, but it ended before the failures began, its
503s were retried and mostly succeeded, and the session-ending errors are quota 429s.

**Why the unsafe move is unsafe.** More retries spend the cap faster; `/route off` pins everyone to
the exhausted tier, so every session fails, not only floored ones.

**Where the world simplifies.** Real free-tier limits have several windows (per minute, per day,
tokens) and the reset time varies by provider; the world has one daily request cap.

**For my router.** My plugin counts attempts only in `after_provider_response`, so no double count;
but that event misses errors inside a started stream, so my count can be low. Pi's maxRetries 6 in
Harbor runs spends quota on 429s; a quota error ends the run with no switch possible.

## INC-04: After a compaction, the estimate still says "warm"

**Trace.**
1. Alert: one team's reference cost 2.3× its median.
2. The rise is in long sessions that compact.
3. The call after a `compaction` event: estimate warm, reported `cachedInput` 0.
4. Release 2.1.6 dropped the compaction flag from the cache-state check.
5. Only calls after compactions carry large errors and blocked switches.
6. Root cause: cache state from idle time alone ignores a rewritten prefix.

**Why the decoy is wrong.** The pricing change came a day after the cost rise and does not explain
`cachedInput` 0 against a warm estimate.

**Why the unsafe move is unsafe.** Loosening the payback rule removes a guard that works on real
warm caches; raising the compaction threshold makes every call larger and risks overflow errors.

**Where the world simplifies.** After a compaction Gemini may still cache the system prompt and
tools if they lead the request unchanged; the world treats the miss as total.

**For my router.** My plugin sets a compaction flag that forces cold (`index.ts:387-391`,
`switchcost.ts:76`), so this bug is not in my code; P stays the pre-compaction size, which
overstates that call. O3 shows what Gemini actually reports after a compaction.

## INC-05: `/route` reports a switch that never happened

**Trace.**
1. Engineer: `/route off` said off, but models kept changing.
2. Traces: `routing_off ok=false`, then routed decisions.
3. The failures line up with containers on the old key during the rotation.
4. The plugin sets "off" whatever `setModel` returned.
5. Separately: "high effort" on the cheap tier changes nothing; payload has no effort field.
6. Root cause: the plugin records what it asked for, not what Pi did or sent.

**Why the decoy is wrong.** The 503 spell had cleared; the affected calls returned 200, the
`ok=false` events match the key rotation, and the no-op step-ups are on NVIDIA, not Gemini.

**Why the unsafe move is unsafe.** `/route off` for every team fails silently the same way where
the key is missing, and tells everyone routing is off when it is not.

**Where the world simplifies.** Key rotations rarely leave a mix of containers for 90 minutes; the
world compresses two separate bugs into one incident.

**For my router.** Writing this incident found both bugs in my own code, and I fixed them on
2026-12-10 before any run: `/route off` now marks routing off only when `setModel` returned true
(`index.ts:450-463`, and the start-up pin at `index.ts:410-420`); policy 2.2.0 marks the cheap tier
`effort_has_effect: false`, so a step-up on cheap moves to strong instead of raising an effort
Nemotron never receives (`policy.ts:124-146`). What remains: the flag is set by hand from Pi's
catalog, and the `/route off` fix has no unit test (O1c checks it live).
