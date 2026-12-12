Replay of policy 2.4.1 (policy/routing-policy.yaml) over heldout runs of D.

| Config | Task | Trial | Reward | Recorded under | Decisions | Changed | First change (call) | Rule text differs | Switches rec → replay | Refusals rec / avoided | Calls onto / off cheap | Advice missing | Paid | Modelled rec → replay |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| D | ArcadeData__arcadedb-4411 | j4fnzWZ | 0 | plugin 2.3.0, policy 2.4.1 | 45 | 0 | - | 0 | 1 → 1 | 27 / 0 | 0 / 0 | 0 | $0.0000 | $0.2079 → $0.2079 |
| D | Gentleman-Programming__gentle-ai-595 | dvn6j4m | 1 | plugin 2.3.0, policy 2.4.1 | 123 | 0 | - | 0 | 0 → 0 | 68 / 0 | 0 / 0 | 0 | $0.0000 | $0.3022 → $0.3022 |
| D | cloudflare__vinext-1574 | 8d8SZAV | 0 | plugin 2.3.0, policy 2.4.1 | 132 | 0 | - | 2 | 0 → 0 | 70 / 0 | 0 / 0 | 0 | $0.0000 | $0.4480 → $0.4480 |
| D | fallow-rs__fallow-821 | SE7UT5t | 0 | plugin 2.3.0, policy 2.4.1 | 88 | 4 | 29 | 1 | 2 → 1 | 62 / 3 | 4 / 0 | 0 | $0.0000 | $0.2801 → $0.1734 |
| D | gleam-lang__gleam-5798 | KEJ4YB6 | 0 | plugin 2.3.0, policy 2.4.1 | 175 | 0 | - | 0 | 1 → 1 | 91 / 0 | 0 / 0 | 0 | $0.0000 | $0.4901 → $0.4901 |
| D | intellectronica__ruler-556 | FqsuCuz | 0 | plugin 2.3.0, policy 2.4.1 | 141 | 0 | - | 2 | 2 → 2 | 64 / 0 | 0 / 0 | 0 | $0.0000 | $0.6436 → $0.6436 |
| D | kestra-io__kestra-16067 | KmDjbyA | 0 | plugin 2.3.0, policy 2.4.1 | 55 | 0 | - | 0 | 1 → 1 | 26 / 0 | 0 / 0 | 0 | $0.0000 | $0.2086 → $0.2086 |
| D | marimo-team__marimo-9754 | o7VdPGV | 0 | plugin 2.3.0, policy 2.4.1 | 108 | 0 | - | 0 | 2 → 2 | 65 / 0 | 0 / 0 | 0 | $0.0000 | $0.3132 → $0.3132 |
| D | nesquena__hermes-webui-3069 | vieDFfe | 0 | plugin 2.3.0, policy 2.4.1 | 153 | 0 | - | 5 | 0 → 0 | 69 / 0 | 0 / 0 | 0 | $0.0000 | $0.4397 → $0.4397 |
| D | tailscale__tailscale-19847 | uXoUUpX | 1 | plugin 2.3.0, policy 2.4.1 | 149 | 0 | - | 0 | 0 → 0 | 68 / 0 | 0 / 0 | 0 | $0.0000 | $0.5020 → $0.5020 |

| Config | Trials replayed | Skipped | Decisions | Changed | Trials with a change | Switches rec → replay | Refusals rec / avoided (s saved) | Calls onto / off cheap | Advice missing | Paid | Modelled rec → replay | Feature fields that differ (points checked) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| D | 10 | 0 | 1169 | 4 | 1 | 9 → 8 | 610 / 3 (32.3) | 4 / 0 | 0 | $0.0000 | $3.8353 → $3.7286 | none (1166) |

Decisions that differ (tier/effort, or the rule text):

- D cloudflare__vinext-1574 8d8SZAV:
  - call 42 (continuation): recorded cheap/medium [engine:lower] → replay cheap/medium [stay]
  - call 48 (continuation): recorded cheap/medium [engine:lower] → replay cheap/medium [stay]
- D fallow-rs__fallow-821 SE7UT5t:
  - call 29 (continuation): recorded strong/medium [engine:raise] → replay cheap/medium [stay] — the recorded strong call was refused (429 {"status":429,"title":"Too Many Requ); the replay sends it to cheap and uses the recorded retry's usage
  - call 29 (retry): recorded strong/medium [provider_error:retry_same] → replay (no retry) [-] — retry not needed in the replay
  - call 30 (continuation): recorded strong/medium [stay] → replay cheap/medium [stay] — the recorded strong call was refused (503: {"message":"Service temporarily ove); the replay sends it to cheap and uses the recorded retry's usage
  - call 30 (retry): recorded strong/medium [provider_error:retry_same] → replay (no retry) [-] — retry not needed in the replay
  - call 30 (retry): recorded strong/medium [provider_error:retry_same] → replay cheap/medium [provider_error:retry_same] — the recorded strong call was refused (503: {"message":"router policy class \"d); the replay sends it to cheap and uses the recorded retry's usage
  - call 30 (retry): recorded strong/medium [provider_error:retry_same] → replay (no retry) [-] — retry not needed in the replay
  - call 30 (retry): recorded strong/medium [provider_error:retry_same] → replay cheap/medium [provider_error:retry_same]
- D intellectronica__ruler-556 FqsuCuz:
  - call 72 (continuation): recorded cheap/medium [engine:lower] → replay cheap/medium [stay]
  - call 73 (continuation): recorded cheap/medium [engine:lower] → replay cheap/medium [stay]
- D nesquena__hermes-webui-3069 vieDFfe:
  - call 63 (continuation): recorded cheap/medium [engine:lower] → replay cheap/medium [stay]
  - call 63 (retry): recorded cheap/medium [engine:lower] → replay cheap/medium [retry:stay]
  - call 64 (continuation): recorded cheap/medium [engine:lower] → replay cheap/medium [stay]
  - call 72 (continuation): recorded cheap/medium [engine:lower] → replay cheap/medium [stay]
  - call 73 (continuation): recorded cheap/medium [engine:lower] → replay cheap/medium [stay]
