# REPLAY

Policy changes replayed over the decisions Best (configuration D, rules engine) made on the five shared held-out tasks in HELDOUT.md. `eval/replay.ts` rebuilds, from each trial's Pi session, the messages the router saw before every model call and runs the plugin's own code on them (`computeFeatures`, the rules engine, the switch-cost estimate, `decide`) under another policy. Nothing is sent to a model. All variants ran with plugin 2.3.1, the code the shared trials ran (`plugin/src` hash in `runs/shared-launch.txt`).

**What a replay can and cannot say.** It shows which decisions a policy would have made differently *on the recorded path*. After the first changed decision the transcript is still the recorded one: a different model would have written different code. So a replay says nothing about pass rates. Modelled costs price each call's recorded tokens on the model the replay chose, at the plugin's reference prices.

| Variant | Policy | Trials | Decisions | Changed | Trials with a change | Model switches rec → replay | Calls onto / off cheap | Modelled cost rec → replay ($) |
|---|---|---|---|---|---|---|---|---|
| fidelity | policy/routing-policy.yaml (2.4.1, the policy the trials ran under) | 5 | 429 | 0 | 0 | 9 → 9 | 0 / 0 | 1.80 → 1.80 |
| 503stay | candidate: 2.4.1 with `"503": 20` | 5 | 429 | 43 | 3 | 9 → 7 | 0 / 43 | 1.80 → 2.09 |
| cheapstart | candidate: 2.4.1 with `start_tier_when_unsure: cheap` | 5 | 429 | 0 | 0 | 9 → 9 | 0 / 0 | 1.80 → 1.80 |

## fidelity: policy/routing-policy.yaml (2.4.1, the policy the trials ran under)

Checks the replay itself: the plugin's own code, fed the recorded transcripts, should make every recorded decision again. Command: `node eval/replay.ts --policy policy/routing-policy.yaml --split shared --configs D --out eval/replay/shared-fidelity`. Per-call table: `eval/replay/shared-fidelity/README-table.md`.

**Result:** 429 of 429 decisions made again exactly (0 differ). Feature fields that differ: none.

## 503stay: candidate: 2.4.1 with `"503": 20`

Four of Best's six stretches on Kimi (one start, five step-ups) were ended by Kimi's queue 503s, after 2 to 15 calls (F-12). What if it had stayed on Kimi and let Pi back off? Command: `node eval/replay.ts --policy eval/replay/policies/2.4.1-503stay.yaml --split shared --configs D --out eval/replay/shared-503stay`. Per-call table: `eval/replay/shared-503stay/README-table.md`.

**Result:** 43 of 429 decisions change, in 3 trial(s): copier-org__copier-2646 (22, first at call 13), nesquena__hermes-webui-330_interface (10, first at call 15), pyinfra-dev__pyinfra-1679_interface (11, first at call 16). Calls moved off cheap: 43. Modelled cost on the recorded tokens: $1.80 → $2.09.

## cheapstart: candidate: 2.4.1 with `start_tier_when_unsure: cheap`

Would starting on the cheap tier when the engine is unsure have changed anything? Command: `node eval/replay.ts --policy eval/replay/policies/2.4.1-cheapstart.yaml --split shared --configs D --out eval/replay/shared-cheapstart`. Per-call table: `eval/replay/shared-cheapstart/README-table.md`.

**Result:** no decision changes (429 decisions).

## What the replays say

1. **The replay is faithful.** Every recorded decision comes out again under the policy and code the trials ran, so the candidate rows measure the policy, not replay error.
2. **The 503 budget is what turned Best into B.** Staying on Kimi through its queue 503s keeps the stepped-up calls on Kimi in the three trials where a 503 bounced it back. On the recorded path that is a modest cost rise. Whether it would have passed more tasks a replay cannot say; A, which stayed on Kimi through the same 503s, passed three of these five.
3. **The engine was never unsure,** so `start_tier_when_unsure` changes nothing.
4. **No variant is adopted yet.** Policy 2.4.1 stays live. `503stay` is the change these runs argue for; adopting it needs a run on tasks it was not chosen on (KNOWN_GAPS).

The same replays over the earlier seeded ten-task draw are in `docs/seeded-heldout/REPLAY.md`.

