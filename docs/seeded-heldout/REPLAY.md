# REPLAY: the earlier seeded ten-task draw (supplementary)

Policy changes replayed over the decisions Best (configuration D, rules engine) made on the held-out tasks. `eval/replay.ts` rebuilds, from each trial's Pi session, the messages the router saw before every model call and runs the plugin's own code on them (`computeFeatures`, the rules engine, the switch-cost estimate, `decide`) under another policy. Nothing is sent to a model.

**What a replay can and cannot say.** It shows which decisions a policy would have made differently *on the recorded path*. After the first changed decision the transcript is still the recorded one: a different model would have written different code. So a replay says nothing about pass rates. Modelled costs price each call's recorded tokens on the model the replay chose, with the plugin's prices (Nemotron $0 unless overridden); they compare a policy with the recording, not with RESULTS.md's repriced figures.

**Which code.** Every variant except `plugin-2.3.1` was run with plugin 2.3.0's code, the code the held-out trials ran (same `plugin/src` hash as `runs/heldout-launch.txt`). `plugin-2.3.1` was run after the F-08 fix (FAILURES.md), with the same policy, to show what the fix would have changed.

| Variant | Policy | Trials | Decisions | Changed | Trials with a change | Model switches rec → replay | Calls onto / off cheap | Refusals avoided (rec.) | Modelled cost rec → replay ($) |
|---|---|---|---|---|---|---|---|---|---|
| fidelity | policy/routing-policy.yaml (2.4.1, the policy the trials ran under) | 10 | 1172 | 0 | 0 | 9 → 9 | 0 / 0 | 0 (610) | 0.68 → 0.68 |
| nemotron-priced | 2.4.1, with Nemotron priced at $0.50 in / $0.10 cached / $2.20 out per 1M | 10 | 1172 | 0 | 0 | 9 → 9 | 0 / 0 | 0 (610) | 3.84 → 3.84 |
| plugin-2.3.1 | 2.4.1 under plugin 2.3.1 (after the runs: spend at reference prices, Nemotron priced, observed cache profile) | 10 | 1169 | 4 | 1 | 9 → 8 | 4 / 0 | 3 (610) | 3.84 → 3.73 |
| 2.4.0 | 2.4.0 (before F-07) | 10 | 952 | 416 | 10 | 9 → 15 | 37 / 379 | 220 (610) | 0.68 → 4.44 |
| 503stay | candidate: 2.4.1 with `"503": 20` | 10 | 1055 | 240 | 6 | 9 → 3 | 0 / 240 | 117 (610) | 0.68 → 3.06 |
| cheapstart | candidate: 2.4.1 with `start_tier_when_unsure: cheap` | 10 | 1172 | 0 | 0 | 9 → 9 | 0 / 0 | 0 (610) | 0.68 → 0.68 |

*Decisions* differ between rows because a retry the variant would have avoided (a refused attempt it would not have sent to that model) is no longer a decision: recorded decisions minus refusals avoided.

## fidelity: policy/routing-policy.yaml (2.4.1, the policy the trials ran under)

Checks the replay itself: the plugin's own code, fed the recorded transcripts, should make every recorded decision again. Command: `node eval/replay.ts --policy policy/routing-policy.yaml --split heldout --configs D --out eval/replay/fidelity`. Per-call table: `eval/replay/fidelity/README-table.md`.

**Result:** 1172 of 1172 decisions made again exactly (0 differ). Feature fields that differ: none. The replay is faithful, so the variants below measure the policy, not replay error.

## nemotron-priced: 2.4.1, with Nemotron priced at $0.50 in / $0.10 cached / $2.20 out per 1M

During the runs the plugin priced Nemotron at $0 (KNOWN_GAPS). Did that price change any decision? Command: `node eval/replay.ts --policy policy/routing-policy.yaml --price nvidia/nvidia/nemotron-3-ultra-550b-a55b=0.5,0.1,2.2 --split heldout --configs D --out eval/replay/nemotron-priced`. Per-call table: `eval/replay/nemotron-priced/README-table.md`.

**Result:** no decision changes (1172 decisions). The variant makes no difference on these runs.

## plugin-2.3.1: 2.4.1 under plugin 2.3.1 (after the runs: spend at reference prices, Nemotron priced, observed cache profile)

F-08: during the runs the cost ceiling saw $0 of spend. What would the fixed plugin have decided on the same transcripts? Command: `node eval/replay.ts --policy policy/routing-policy.yaml` (run with plugin 2.3.1's code) --split heldout --configs D --out eval/replay/plugin-2.3.1`. Per-call table: `eval/replay/plugin-2.3.1/README-table.md`.

**Result:** 4 of 1169 decisions change, in 1 trial(s): fallow-rs__fallow-821 (4, first at call 29). Calls moved onto cheap: 4; off cheap: 0. Modelled cost on the recorded tokens: $3.84 → $3.73.

## 2.4.0: 2.4.0 (before F-07)

The policy that ran from 07:14 to 07:45 UTC: a 429 is retried once, then switched, and NVIDIA's 429 text bans the tier for the rest of the task. Command: `node eval/replay.ts --policy eval/replay/policies/2.4.0.yaml --split heldout --configs D --out eval/replay/2.4.0`. Per-call table: `eval/replay/2.4.0/README-table.md`.

**Result:** 416 of 952 decisions change, in 10 trial(s): ArcadeData__arcadedb-4411 (15, first at call 2), Gentleman-Programming__gentle-ai-595 (74, first at call 7), cloudflare__vinext-1574 (85, first at call 2), fallow-rs__fallow-821 (5, first at call 2), gleam-lang__gleam-5798 (6, first at call 1), intellectronica__ruler-556 (83, first at call 5), kestra-io__kestra-16067 (8, first at call 1), marimo-team__marimo-9754 (3, first at call 4), nesquena__hermes-webui-3069 (69, first at call 4), tailscale__tailscale-19847 (68, first at call 3). Calls moved onto cheap: 37; off cheap: 379. Modelled cost on the recorded tokens: $0.68 → $4.44.

## 503stay: candidate: 2.4.1 with `"503": 20`

Best's only moves off Kimi were 503 overload switches. What if it had stayed on Kimi and let Pi back off? Command: `node eval/replay.ts --policy eval/replay/policies/2.4.1-503stay.yaml --split heldout --configs D --out eval/replay/503stay`. Per-call table: `eval/replay/503stay/README-table.md`.

**Result:** 240 of 1055 decisions change, in 6 trial(s): ArcadeData__arcadedb-4411 (13, first at call 8), fallow-rs__fallow-821 (43, first at call 3), gleam-lang__gleam-5798 (93, first at call 4), intellectronica__ruler-556 (11, first at call 63), kestra-io__kestra-16067 (30, first at call 5), marimo-team__marimo-9754 (50, first at call 4). Calls moved onto cheap: 0; off cheap: 240. Modelled cost on the recorded tokens: $0.68 → $3.06.

## cheapstart: candidate: 2.4.1 with `start_tier_when_unsure: cheap`

Would starting on the cheap tier when the engine is unsure have changed anything? Command: `node eval/replay.ts --policy eval/replay/policies/2.4.1-cheapstart.yaml --split heldout --configs D --out eval/replay/cheapstart`. Per-call table: `eval/replay/cheapstart/README-table.md`.

**Result:** no decision changes (1172 decisions). The variant makes no difference on these runs.

## What the replays say

1. **The replay is faithful.** Every recorded decision comes out again with the policy and code the trials ran, so the other rows measure the policy, not replay error.
2. **The $0 Nemotron price did not drive Best's choices.** Pricing Nemotron alone changes nothing. Pricing it and fixing the cost ceiling's spend (plugin 2.3.1) changes 4 decisions in one trial; the ceiling itself never fires, because no trial reached the $2.00 soft limit at reference prices.
3. **F-07 was real.** Policy 2.4.0 would have rerouted a large share of every trial after NVIDIA's first 429 burst, banning a tier for the rest of the task, with both tiers on the same rate-limited account.
4. **Best's few moves off Kimi were overload failovers.** Staying on Kimi through 503s (`503stay`) changes decisions in the trials that started on Kimi and keeps those calls there. That raises the modelled cost and avoids some refusals on the recorded path. Whether it would pass more tasks a replay cannot say. With Kimi's completed calls taking a median 32 s against Nemotron's 5 s, it would also cut the number of calls that fit in 50 minutes.
5. **The engine was never unsure,** so `start_tier_when_unsure` did nothing. The rules engine's own first-call scores (five trials to strong, five to cheap) decided the starting tier.
6. **None of these variants is adopted.** Policy 2.4.1 stays live. The one change these replays argue for is outside the policy: a less loaded endpoint, or fewer agents per key.

