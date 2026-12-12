Reference costs: ESTIMATES at the reference prices in plugin/src/prices.ts; actual spend on the free tiers is $0.

| Config | Task | Trial | Reward | Reference cost ($, ESTIMATE) | Standalone ($, ESTIMATE) | Pinned to A's model ($, ESTIMATE) | Cache read from other trials (tokens, upper bound) | Calls (failed) | Switches | Model mix | Flags |
|---|---|---|---|---|---|---|---|---|---|---|---|
| D | a2aproject__a2a-python-682_interface | 2vfNv6D | 1.0 | 0.0604 | 0.0604 | 0.0604 | 0 | 9 (0) | 0 | gemini-4-hydrogen 9 |  |
| D | harumiweb__exstruct-113 | KQkzwgk | None | 0.0000 | 0.0000 | 0.0000 | 0 | None (None) | None | - | NOT COUNTED: agent never ran; exception RuntimeError |
| D | harumiweb__exstruct-113 | dX3Mwer | None | 0.0000 | 0.0000 | 0.0000 | 0 | None (None) | None | - | NOT COUNTED: agent never ran; exception RuntimeError |
| D | scrapy__scrapy-7255 | pQEsFYf | 0.0 | 0.0335 | 0.0335 | 0.0929 | 0 | 12 (2) | 1 | nemotron-3-ultra-550b-a55b 10, gemini-4-hydrogen 2 | ended on error: {"error":{"message":"{\n  \"error\": {\n    \"code\": 429,\n    \"message\": \"You exceeded your cur |
| D | scrapy__scrapy-7255 | u3sv5TL | 0.0 | 0.0286 | 0.0286 | 0.0788 | 507 | 15 (5) | 1 | nemotron-3-ultra-550b-a55b 14, gemini-4-hydrogen 1 | ended on error: {"error":{"message":"{\n  \"error\": {\n    \"code\": 429,\n    \"message\": \"You exceeded your cur |
| D | scrapy__scrapy-7255 | AE4v2de | 0.0 | 0.0236 | 0.0236 | 0.0698 | 0 | 11 (1) | 1 | nemotron-3-ultra-550b-a55b 10, gemini-4-hydrogen 1 | ended on error: {"error":{"message":"{\n  \"error\": {\n    \"code\": 429,\n    \"message\": \"You exceeded your cur |
| E | a2aproject__a2a-python-682_interface | eG2T4rC | 1.0 | 0.2026 | 0.2026 | 0.3175 | 412 | 47 (8) | 2 | nemotron-3-ultra-550b-a55b 36, gemini-4-hydrogen 11 |  |
| E | scrapy__scrapy-7255 | rpoSTDh | 0.0 | 0.0000 | 0.0000 | 0.0000 | 0 | 1 (1) | 0 | gemini-4-hydrogen 1 | ended on error: {"error":{"message":"{\n  \"error\": {\n    \"code\": 429,\n    \"message\": \"You exceeded your cur |
| E | scrapy__scrapy-7255 | 6wyfSXP | 0.0 | 0.0000 | 0.0000 | 0.0000 | 0 | 1 (1) | 0 | gemini-4-hydrogen 1 | ended on error: {"error":{"message":"{\n  \"error\": {\n    \"code\": 429,\n    \"message\": \"You exceeded your cur |
| E | scrapy__scrapy-7255 | 8kmkbo5 | 0.0 | 0.0000 | 0.0000 | 0.0000 | 0 | 1 (1) | 0 | gemini-4-hydrogen 1 | ended on error: {"error":{"message":"{\n  \"error\": {\n    \"code\": 429,\n    \"message\": \"You exceeded your cur |

| Config | Trials | Scored | Passed | Pass rate | Reference cost, total ($, ESTIMATE) | Per scored trial ($, ESTIMATE) | Per pass ($, ESTIMATE) | Standalone, total ($, ESTIMATE) | Pinned to A's model, total ($, ESTIMATE) | Not counted (ended on error, or agent never ran) | Model switches |
|---|---|---|---|---|---|---|---|---|---|---|---|
| D | 6 | 1 | 1 | 100% | 0.1461 | 0.1461 | 0.1461 | 0.1461 | 0.3018 | 5 | 3 |
| E | 4 | 1 | 1 | 100% | 0.2026 | 0.2026 | 0.2026 | 0.2026 | 0.3175 | 3 | 2 |

| Config | Per pass: cached input ($) | Per pass: uncached input ($) | Per pass: output ($) | Per pass: llm-judge ($) | Cache hit rate | LLM call latency median / p90 (s) | Agent wall-clock per task median / p90 (s) | Plugin decision time per task, mean (ms) | Switches per trial |
|---|---|---|---|---|---|---|---|---|---|
| D | 0.0097 | 0.1152 | 0.0212 | 0.0000 | 37.5% | 3.9 / 19.4 | 123 / 297 | 38 | 0.50 |
| E | 0.0355 | 0.1464 | 0.0207 | 0.0000 | 68.9% | 5.7 / 39.9 | 22 / 1904 | 98769 | 0.50 |
