# Tuning set

Twenty tasks from `swe-rebench/swe-rebench-leaderboard` (Harbor Hub, version 1.0.1, 860 Python tasks), all from windows older than the newest one.
The newest window (15 May - 1 July 2026, 111 tasks) is published as a separate Harbor dataset, `ibragim-badertdinov/swe-rebench-07-2026`, and is reserved for the autograder's held-out draw.

**Selection rule (no hand-picking):** seeded random, one task per repo, created 2026-01-01..2026-05-12, from swe-rebench/swe-rebench-leaderboard 1.0.1. Seed `20261207`. Script: `eval/select_tuning.py` (rerun it to check the list). One task per repository, so the 20 tasks cover 20 codebases. The list was chosen by the original author of this repository and is kept unchanged.

Note: the tuning tasks are all Python; the held-out window spans Go, Java, Python, Rust and TypeScript. This shift is disclosed in KNOWN_GAPS.md.

| # | Task | Created | FAIL_TO_PASS tests | Gold patch lines | Interface task |
|---|---|---|---|---|---|
| 1 | `a2aproject__a2a-python-682_interface` | 2026-02-11 | 2 | 33 | yes |
| 2 | `harumiweb__exstruct-113` | 2026-03-21 | 2 | 262 | no |
| 3 | `huggingface__trl-5135` | 2026-02-20 | 6 | 153 | no |
| 4 | `holoviz__holoviews-6783` | 2026-01-22 | 1 | 21 | no |
| 5 | `careamics__careamics-688` | 2026-01-20 | 2 | 32 | no |
| 6 | `scrapy__scrapy-7255` | 2026-02-13 | 1 | 39 | no |
| 7 | `youssofal__mtplx-21` | 2026-05-07 | 4 | 130 | no |
| 8 | `getmoto__moto-9903` | 2026-03-23 | 2 | 46 | no |
| 9 | `hiero-ledger__hiero-sdk-python-1914_interface` | 2026-03-06 | 12 | 307 | yes |
| 10 | `macbre__sql-metadata-625_interface` | 2026-05-07 | 1 | 27 | yes |
| 11 | `pyjanitor-devs__pyjanitor-1593` | 2026-02-11 | 3 | 330 | no |
| 12 | `pytorch__ignite-3532_interface` | 2026-02-12 | 6 | 35 | yes |
| 13 | `omni-us__jsonargparse-827` | 2026-01-07 | 2 | 33 | no |
| 14 | `sissbruecker__linkding-1291` | 2026-01-25 | 9 | 157 | no |
| 15 | `jsonpickle__jsonpickle-588` | 2026-01-12 | 1 | 83 | no |
| 16 | `containers__ramalama-2487` | 2026-03-05 | 1 | 79 | yes |
| 17 | `koxudaxi__datamodel-code-generator-2993` | 2026-02-14 | 2 | 38 | no |
| 18 | `nolar__kopf-1225` | 2026-01-30 | 4 | 34 | no |
| 19 | `mempalace__mempalace-1004` | 2026-04-18 | 2 | 68 | no |
| 20 | `packit__packit-2684` | 2026-02-10 | 3 | 29 | no |

`eval/score_tasks.ts` runs the rules engine and the floors on each task's `instruction.md` (what Pi receives as the first message), offline, with no model calls.

## Tuning log

**2026-12-10, plugin 2.0.0:** A twice and D once on `scrapy__scrapy-7255`. Both A trials failed
every call (Google 503s, then a DNS error). D failed on its step-up to Hydrogen (FAILURES.md F-01).
None of these trials is usable.

**2026-12-11, plugin 2.1.0 / policy 2.2.0, Best-selection pass:** D and E once each on the first six
tasks of this list (`tasks/tuning-pass2.txt`), one job at a time.

| Task | D (rules) | E (llm-judge) |
|---|---|---|
| a2aproject__a2a-python-682_interface | **pass**, 9 calls (all Hydrogen), 9.3 min, $0.060 ref. | **pass**, 47 calls (36 Nemotron, 11 Hydrogen) + 37 judge calls, 31.6 min (357 s deciding), $0.109 ref. |
| harumiweb__exstruct-113 | not run: image build failed (network, F-03) | not run (batch moved on) |
| huggingface__trl-5135, holoviz__holoviews-6783, careamics__careamics-688 | not run: image pull failed (network, F-03) | same |
| scrapy__scrapy-7255 | 3 tries, all ended on Hydrogen's daily quota (F-02) | 3 tries, same |

**Choice: Best = D.** Both engines passed the only task they both finished. D took 3.4x less wall
clock and 1.8x less reference cost, makes no extra model calls (E made 37 judge calls on Nemotron,
which share NVIDIA's rate limit with the agent), and is deterministic. This is a speed and cost
choice on one task, not evidence that D routes better (KNOWN_GAPS.md).

**After the choice (2026-12-12):** the strong tier changed from Gemini 4 Hydrogen to Kimi K3.1 Pro on
NVIDIA before any held-out A or Best trial (policy 2.4.0, FAILURES.md F-06), then policy 2.4.1 changed
how a 429 is handled (F-07). The engine choice (D over E) rests on decision time and judge calls, which
do not depend on the strong model, so it was kept. No tuning was redone on the new pool, and the tuning
numbers above are for the Hydrogen pool only.
