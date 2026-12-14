Replay of policy 2.4.1-503stay (eval/replay/policies/2.4.1-503stay.yaml) over shared runs of D.

| Config | Task | Trial | Reward | Recorded under | Decisions | Changed | First change (call) | Rule text differs | Switches rec → replay | Refusals rec / avoided | Calls onto / off cheap | Advice missing | Paid | Modelled rec → replay |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| D | copier-org__copier-2646 | DUFvZFa | 0 | plugin 2.3.1, policy 2.4.1 | 126 | 22 | 13 | 4 | 4 → 2 | 51 / 0 | 0 / 22 | 0 | $0.0000 | $0.4949 → $0.6564 |
| D | nesquena__hermes-webui-330_interface | pmPsp5o | 0 | plugin 2.3.1, policy 2.4.1 | 61 | 10 | 15 | 2 | 2 → 2 | 8 / 0 | 0 / 10 | 0 | $0.0000 | $0.5221 → $0.6251 |
| D | olofk__fusesoc-776_interface | PTvPta3 | 0 | plugin 2.3.1, policy 2.4.1 | 39 | 0 | - | 0 | 1 → 1 | 22 / 0 | 0 / 0 | 0 | $0.0000 | $0.1163 → $0.1163 |
| D | pyinfra-dev__pyinfra-1679_interface | XBoPdis | 0 | plugin 2.3.1, policy 2.4.1 | 79 | 11 | 16 | 2 | 1 → 1 | 26 / 0 | 0 / 11 | 0 | $0.0000 | $0.2823 → $0.3143 |
| D | sigma67__ytmusicapi-909_interface | JeP5SDH | 0 | plugin 2.3.1, policy 2.4.1 | 124 | 0 | - | 0 | 1 → 1 | 61 / 0 | 0 / 0 | 0 | $0.0000 | $0.3812 → $0.3812 |

| Config | Trials replayed | Skipped | Decisions | Changed | Trials with a change | Switches rec → replay | Refusals rec / avoided (s saved) | Calls onto / off cheap | Advice missing | Paid | Modelled rec → replay | Feature fields that differ (points checked) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| D | 5 | 0 | 429 | 43 | 3 | 9 → 7 | 168 / 0 (0.0) | 0 / 43 | 0 | $0.0000 | $1.7968 → $2.0933 | none (248) |

Decisions that differ (tier/effort, or the rule text):

- D copier-org__copier-2646 DUFvZFa:
  - call 13 (retry): recorded cheap/medium [provider_error:switch] → replay strong/medium [provider_error:retry_same]
  - call 14 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 15 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 16 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 17 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 18 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 19 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 20 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 21 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 22 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 23 (continuation): recorded strong/medium [step_up:calls_without_progress] → replay strong/medium [step_up:calls_without_progress:at_top]
  - call 25 (retry): recorded cheap/medium [provider_error:switch] → replay strong/medium [provider_error:retry_same]
  - call 26 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 27 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 28 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 29 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 30 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 31 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 32 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 33 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 34 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 35 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 36 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 37 (continuation): recorded cheap/medium [stay] → replay cheap/medium [step_down:quiet_calls_with_progress]
- D nesquena__hermes-webui-330_interface pmPsp5o:
  - call 15 (retry): recorded cheap/medium [provider_error:switch] → replay strong/medium [provider_error:retry_same]
  - call 16 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 17 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 18 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 19 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 20 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 21 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 22 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 23 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 24 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 25 (continuation): recorded cheap/medium [stay] → replay cheap/medium [step_down:tests_pass_for_2_calls]
- D pyinfra-dev__pyinfra-1679_interface XBoPdis:
  - call 16 (retry): recorded cheap/medium [provider_error:switch] → replay strong/medium [provider_error:retry_same]
  - call 17 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 18 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 19 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 20 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 21 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 22 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 23 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 24 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 25 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 26 (continuation): recorded cheap/medium [stay] → replay strong/medium [stay]
  - call 27 (continuation): recorded cheap/medium [stay] → replay cheap/medium [step_down:tests_pass_for_2_calls]
