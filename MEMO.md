# Memo: should we route models inside Pi?

**Recommendation: not yet.** On the five shared held-out tasks the router (Best) passed none, against
three for the strong model pinned and one for the cheap model pinned, and it cost slightly more than the
strong model. Keep the plugin in observer mode for its logs and receipts, pin the strong model, and
re-test routing on an endpoint that is not throttled, with the one policy change these runs point to.

## What we ran

The program's five shared SWE-rebench tasks (HELDOUT.md), none used for tuning. Each ran once in each
of three configurations of Pi 1.8.0, inside the task's Docker container under Harbor 0.28.0, all three
side by side on 2026-12-14:

| | Passed | Ref. cost (all 5) | Cost per pass | Completed calls per task (median) | Ran into the 50-min limit |
|---|---|---|---|---|---|
| A: strongest model pinned (Kimi K3.1 Pro) | **3** | **$2.06** | **$0.69** | 15 | 3 of 5 |
| B: cheapest model pinned (Nemotron 3 Ultra) | 1 | $2.22 | $2.22 | 51 | 3 of 5 |
| Best: our router, rules engine, no LLM | 0 | $2.17 | none | 53 | 2 of 5 |

Actual spend was $0: both models ran on NVIDIA's free API. Costs are what the same tokens would cost at
list prices, cache reads included. Details are in RESULTS.md; how sure we are of each claim is in
CLAIMS.md. An earlier ten-task draw of our own pointed the same way (Best 2, A 4, B 5;
`docs/seeded-heldout/`).

## Why routing did not pay off here

1. **The router could not stay on the strong model.** It started on Nemotron and stepped up to Kimi when
   a session stalled, as designed. But NVIDIA's free API answered Kimi with "queue full" errors in
   bursts, and the policy switches tier after two of those. Four of Best's six stretches on Kimi ended
   that way after 2 to 15 calls, so 89% of its calls ran on Nemotron (FAILURES F-12). A, pinned to Kimi,
   waited through the same errors and passed three tasks.
2. **It did not save money against the strong model.** Throttling held A to about 15 completed calls per
   task, so A was the cheapest per pass. Cost followed the number of calls that got through, not routing.
3. **Five tasks, one trial each, cannot separate small differences from noise.** The result is
   "routing showed no benefit under these conditions", not "routing is worse".

## What an engineer will see

- **At the end of every task, a receipt:** model mix, calls, switches, cache hit rate, the reference cost
  split into cached input, uncached input and output, and the cost of staying pinned to the strong model,
  labelled as an estimate. The last line says how to turn routing off.
- **`/route`** explains the last five decisions in plain words: which model ran, why, the rule that
  fired, whether the cache was warm, and what staying and switching were estimated to cost.
- **Every decision as one JSONL line**, with the usage the provider reported, so a policy change can be
  replayed over past runs before it ships. Replaying the logs reproduces all 429 of Best's decisions.

## How to turn it off

- **In a session:** type `/route off`. Pi pins the strong model (Kimi K3.1 Pro) from the next call;
  `/route on` turns routing back on.
- **For a run or the whole team:** set `COPPERLINE_ROUTER=off`. The plugin then only observes and logs,
  which is how A and B ran. Removing it from Pi's extensions removes it entirely.

## What would change the recommendation

- **An unthrottled strong model, and a longer 503 budget.** Replaying these runs with the router allowed
  to wait through Kimi's queue errors keeps 43 more calls on Kimi, at a modelled +$0.29 over five tasks.
  Only a fresh run can show whether that passes more tasks.
- **A step-up signal that sees wrong work, not only failing work.** A cheap session that edits cleanly
  and is wrong never steps up (F-10; pyinfra here).
- **Work under sensitive paths.** The floors (payments, auth, migrations) never came into play on these
  tasks; there, routing gives control that pinning cannot.

## What the work found

Twelve failures are written up in FAILURES.md; all but two (F-10, F-12) were fixed or worked around.
They include a Gemini history error on every mid-task switch (F-01), a rate-limit rule that banned the
strong model after one burst (F-07), and a cost ceiling that never saw spend on free models (F-08). The
strong model was meant to be Gemini 4 Hydrogen, but its free tier allows 20 requests a day and one task
needs more, so Kimi replaced it before any held-out run (F-06).

These runs were made on 2026-12-14, after the 2026-12-12 deadline, once the shared list was found. Gaps
are listed in KNOWN_GAPS.md.
