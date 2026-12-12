# Memo: should we route models inside Pi?

**Recommendation: not yet.** On our ten held-out tasks the router (Best) passed fewer tasks than either
pinned model and cost more than the strong one. Keep the plugin in observer mode for its logs and
receipts, pin the cheap model where cost matters, and re-test routing once we have an endpoint that is
not throttled.

## What we ran

Ten SWE-rebench tasks drawn by seed (two each in Go, Java, Python, Rust and TypeScript), none used for
tuning. Every task was run once in each of three configurations of Pi 1.8.0 inside the task's Docker
container under Harbor 0.28.0:

| | Passed | Ref. cost (all 10) | Cost per pass | Completed calls per task (median) | Ran into the 50-min limit |
|---|---|---|---|---|---|
| A: strongest model pinned (Kimi K3.1 Pro) | **4** | **$3.27** | **$0.82** | 13 | 9 of 10 |
| B: cheapest model pinned (Nemotron 3 Ultra) | **5** | $6.70 | $1.34 | 82 | 5 of 10 |
| Best: our router, rules engine, no LLM | 2 | $4.54 | $2.27 | 58 | 8 of 10 |

Actual spend was $0: both models ran on NVIDIA's free API. Costs are what the same tokens would cost at
list prices, cache reads included. Details are in RESULTS.md; how sure we are of each claim is in
CLAIMS.md.

## Why routing did not pay off here

1. **The free API throttled everything.** NVIDIA refused 1,407 requests across the trials (rate limits,
   overload), and most trials hit the 50-minute limit while waiting. Kimi completed only about 13 calls
   per task, and each completed call took a median of 32 seconds, against 5 for Nemotron.
2. **Throttling made the router a slower cheap model.** It started five tasks on Kimi. Each time,
   Kimi's overload errors pushed it down to Nemotron, as the policy says to. In the end 94% of its calls
   ran on Nemotron, but with fewer calls in the time limit than B, which ran mostly alone overnight.
3. **It did not save money against the strong model.** Under throttling A made so few calls that it was
   cheapest. Cost followed the number of calls that got through, not the routing.

The ten tasks, one trial each, cannot separate a 2-pass difference from noise. The result is "routing
showed no benefit under these conditions", not "routing is worse".

## What an engineer will see

- **At the end of every task, a receipt:** the model mix, calls, switches, cache hit rate, the reference
  cost split into cached input, uncached input and output, and the cost of staying pinned to the strong
  model, labelled as an estimate. The last line says how to turn routing off.
- **`/route`** explains the last five decisions in plain words: which model ran, why, the rule that
  fired, whether the cache was warm, and what staying and switching were estimated to cost.
- **Every decision as one JSONL line** (`decisions.jsonl`), with the usage the provider reported, so a
  policy change can be replayed over past runs before it ships. Replaying the logs through the plugin's
  own code reproduces all 1,172 of Best's decisions.

## How to turn it off

- **In a session:** type `/route off`. Pi pins the policy's pinned model (Kimi K3.1 Pro, configuration
  A's model) at its default effort from the next call; `/route on` turns routing back on.
- **For a whole run or the whole team:** set `COPPERLINE_ROUTER=off`. The plugin then only observes and
  logs, which is how configurations A and B ran. Removing the plugin from Pi's extensions removes it
  entirely.

## What the work found

Ten failures are written up in FAILURES.md; five were fixed in the plugin or policy. They include a
Gemini history error on every mid-task switch (F-01), a rate-limit rule that banned the strong model
after one burst (F-07), and a cost ceiling that never saw spend on free models (F-08, fixed after the
runs). One is not fixed and matters most: a cheap-model session that is quietly wrong never triggers a
step-up, because every step-up signal sees only visible failures (F-10).

## What would change the recommendation

- **An unthrottled strong model.** Throttling took away most of what a router can trade. Next test: the
  same ten tasks, three trials each, on a paid or dedicated endpoint (about $10–20 at list prices).
- **A strong model that can lower its effort.** Neither model here takes one, so the latency rule had
  nothing to act on.
- **Work under sensitive paths.** The floors (payments, auth, migrations) never came into play on these
  tasks; there, routing gives control that pinning cannot.

## Changes made to get here

The strong model was meant to be Gemini 4 Hydrogen; its free tier allows 20 requests a day and one task
needs 75–210, so Kimi replaced it before any held-out A or Best trial (F-06). The first A/Best batch was
voided whole after nine agents overloaded one key (F-07). Kimi's and Nemotron's prices come from
third-party summaries of the list prices.

Gaps are listed in KNOWN_GAPS.md.
