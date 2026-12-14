Reference costs: ESTIMATES at the reference prices in plugin/src/prices.ts; actual spend on the free tiers is $0.

| Config | Task | Trial | Reward | Reference cost ($, ESTIMATE) | Standalone ($, ESTIMATE) | Pinned to A's model ($, ESTIMATE) | Cache read from other trials (tokens, upper bound) | Calls (failed) | Switches | Model mix | Flags |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A | copier-org__copier-2646 | Zeg9Vr3 | 1.0 | 0.2624 | 0.2624 | 0.2624 | 0 | 49 (37) | 0 | kimi-k3.1-pro 49 | ended on a provider error (held-out: counted as it ended) |
| A | nesquena__hermes-webui-330_interface | 3bBb38B | 1.0 | 1.0153 | 1.0153 | 1.0153 | 312 | 61 (37) | 0 | kimi-k3.1-pro 61 | exception AgentTimeoutError |
| A | olofk__fusesoc-776_interface | 3cnT7st | 0.0 | 0.1088 | 0.1088 | 0.1088 | 0 | 40 (34) | 0 | kimi-k3.1-pro 40 | ended on a provider error (held-out: counted as it ended) |
| A | pyinfra-dev__pyinfra-1679_interface | vuC9o7H | 1.0 | 0.2921 | 0.2921 | 0.2921 | 0 | 69 (47) | 0 | kimi-k3.1-pro 69 | exception AgentTimeoutError; ended on a provider error (held-out: counted as it ended) |
| A | sigma67__ytmusicapi-909_interface | FUBsuwX | None | 0.0000 | 0.0000 | 0.0000 | 0 | None (None) | None | - | NOT COUNTED: agent never ran; exception RuntimeError |
| A | sigma67__ytmusicapi-909_interface | V9Sa7fC | 0.0 | 0.3829 | 0.3829 | 0.3829 | 502 | 54 (39) | 0 | kimi-k3.1-pro 54 | exception AgentTimeoutError; ended on a provider error (held-out: counted as it ended) |
| B | copier-org__copier-2646 | sgn9E2X | 0.0 | 0.2748 | 0.2748 | 0.7570 | 33 | 66 (19) | 0 | nemotron-3-ultra-550b-a55b 66 | exception AgentTimeoutError; ended on a provider error (held-out: counted as it ended) |
| B | nesquena__hermes-webui-330_interface | CCmQ5AW | 0.0 | 0.5783 | 0.5783 | 1.5952 | 332 | 66 (1) | 0 | nemotron-3-ultra-550b-a55b 66 |  |
| B | olofk__fusesoc-776_interface | J4U5bmf | 1.0 | 0.1719 | 0.1719 | 0.5293 | 27 | 83 (41) | 0 | nemotron-3-ultra-550b-a55b 83 | exception AgentTimeoutError; ended on a provider error (held-out: counted as it ended) |
| B | pyinfra-dev__pyinfra-1679_interface | 9MtEeae | 0.0 | 0.2670 | 0.2670 | 0.7681 | 2,516 | 51 (0) | 0 | nemotron-3-ultra-550b-a55b 51 |  |
| B | sigma67__ytmusicapi-909_interface | wmXKoJv | 0.0 | 0.9307 | 0.9307 | 2.3665 | 4,228 | 150 (58) | 0 | nemotron-3-ultra-550b-a55b 150 | exception AgentTimeoutError |
| D | copier-org__copier-2646 | DUFvZFa | 0.0 | 0.6030 | 0.6030 | 1.4765 | 1,029 | 126 (51) | 4 | nemotron-3-ultra-550b-a55b 110, kimi-k3.1-pro 16 | exception AgentTimeoutError; ended on a provider error (held-out: counted as it ended) |
| D | nesquena__hermes-webui-330_interface | pmPsp5o | 0.0 | 0.5785 | 0.5785 | 1.3525 | 2,683 | 61 (8) | 2 | nemotron-3-ultra-550b-a55b 49, kimi-k3.1-pro 12 |  |
| D | olofk__fusesoc-776_interface | PTvPta3 | 0.0 | 0.1247 | 0.1247 | 0.2051 | 0 | 39 (22) | 1 | nemotron-3-ultra-550b-a55b 10, kimi-k3.1-pro 29 | ended on a provider error (held-out: counted as it ended) |
| D | pyinfra-dev__pyinfra-1679_interface | XBoPdis | 0.0 | 0.4212 | 0.4212 | 0.7979 | 3,106 | 79 (26) | 1 | kimi-k3.1-pro 41, nemotron-3-ultra-550b-a55b 38 |  |
| D | sigma67__ytmusicapi-909_interface | kehxA6c | None | 0.0000 | 0.0000 | 0.0000 | 0 | None (None) | None | - | NOT COUNTED: agent never ran; exception RuntimeError |
| D | sigma67__ytmusicapi-909_interface | JeP5SDH | 0.0 | 0.4407 | 0.4407 | 1.2266 | 2,151 | 124 (61) | 1 | nemotron-3-ultra-550b-a55b 121, kimi-k3.1-pro 3 | exception AgentTimeoutError; ended on a provider error (held-out: counted as it ended) |

| Config | Trials | Scored | Passed | Pass rate | Reference cost, total ($, ESTIMATE) | Per scored trial ($, ESTIMATE) | Per pass ($, ESTIMATE) | Standalone, total ($, ESTIMATE) | Pinned to A's model, total ($, ESTIMATE) | Not counted (ended on error, or agent never ran) | Model switches |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 6 | 5 | 3 | 60% | 2.0615 | 0.4123 | 0.6872 | 2.0615 | 2.0615 | 1 | 0 |
| B | 5 | 5 | 1 | 20% | 2.2228 | 0.4446 | 2.2228 | 2.2228 | 6.0160 | 0 | 0 |
| D | 6 | 5 | 0 | 0% | 2.1681 | 0.4336 | - | 2.1681 | 5.0585 | 1 | 9 |

| Config | Per pass: cached input ($) | Per pass: uncached input ($) | Per pass: output ($) | Per pass: llm-judge ($) | Cache hit rate | LLM call latency median / p90 (s) | Agent wall-clock per task median / p90 (s) | Plugin decision time per task, mean (ms) | Switches per trial |
|---|---|---|---|---|---|---|---|---|---|
| A | 0.2518 | 0.3116 | 0.1238 | 0.0000 | 89.0% | 39.7 / 102.2 | 3000 / 3000 | 101 | 0.00 |
| B | 1.4849 | 0.5647 | 0.1733 | 0.0000 | 92.9% | 7.4 / 25.0 | 3000 / 3000 | 208 | 0.00 |
| D | - | - | - | - | 89.8% | 8.2 / 36.5 | 2618 / 3000 | 208 | 1.50 |
