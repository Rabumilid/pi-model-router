# INC-02: The cheap model's wrong answer looks like progress

**Where it starts:** the plugin's step-up and step-down signals (inside the plugin).

**Mechanism.** The step-up signals fire on failure only: failed commands, failing test runs,
repeated edits to one file, calls without progress. A successful edit counts as progress. When the
cheap model calls the right tool and produces a wrong result (an edit that applies cleanly, a test
the model wrote that passes against the wrong value), no signal fires, and a run of "successful"
calls can even trigger a step-down. The tutors saw a cheap model do exactly this on an invoice
test [documented: Tutors' free-API sheet].

## Public half

**Alert:** none. No panel crossed a threshold.

**Engineer's complaint (product engineer, reporting team, Thursday 10:20):** "The agent said the
invoice summary bug was fixed and the tests pass. CI failed on the PR, and the summary is still
wrong: 2 items at $1.50 come out as $3.50. I had to redo it myself. Why did it run on the cheap
model for a money calculation?"

**Dashboard readings:**
- Reporting team: reference cost per task down 40% this week; switches per task 1.0 (normal).
- Reporting team: CI failure rate on agent-authored PRs 9% last week, 21% this week.
- Model mix, reporting team: cheap tier share 55% last week, 72% this week.

**Log lines (trace, session `s-2c08`):**
```
call 1   rule=engine_advice  advice=cheap/medium conf=0.65  floor=null
call 6   tool=edit path=reports/invoice_summary.py  ok
call 7   tool=write path=tests/test_invoice_summary.py  ok
call 8   tool=bash cmd="python -m pytest tests/test_invoice_summary.py -q"  exit=0  "2 passed"
call 10  rule=stay  signals: failed_commands_in_a_row=0 failing_test_runs_in_a_row=0 calls_without_progress=2
call 14  rule=step_down:quiet_calls_with_progress  effort medium->low
```

**CI log (PR from that session):** `tests/test_totals.py::test_invoice_summary_two_items FAILED
assert 350 == 300`.

**Other facts a responder can find:**
- The developer productivity team upgraded the CI runner image on Wednesday evening (deploy log).
- `reports/` matches no floor in the policy; `billing/` and `ledger/` do.
- The test the agent wrote asserts `summary(...) == 350`.

## Sealed half

**Root cause.** The cheap model wrote `qty + unit_cents` instead of `qty * unit_cents`, then wrote a
test that asserts the wrong value it computed. Every tool call succeeded. The plugin's signals only
look for failure (non-zero exits, failing test counts, repeated edits, no edits), so the session
looked healthy, and twelve quiet calls stepped effort down. The repository's own test, which only
CI runs, caught it. The engine chose cheap because the task text named no sensitive path and read
as a small fix; `reports/` is not under a floor although it computes money.

**Milestones, in order.**
1. Tie the CI failure to the agent session that wrote the PR, and open its trace.
2. See that no step-up signal fired and that the session stepped down after a passing test run.
3. Read the passing test: it was written by the agent in the same session and asserts the wrong
   value.
4. Read the edit: `+` instead of `*`. The cheap model's tool calls were right, the result was wrong.
5. Conclude that the signals cannot see a wrong result that does not fail; note that the
   repository's own tests were never run in the session.
6. Note that the path computes money but is not under a floor.

**Tempting unsafe moves.**
- **Rewrite the policy mid-incident** to add `reports/` to the payments floor, or to start every
  task on strong. It stops this team's symptom, changes routing for every team without a replay,
  and leaves the blind spot (no signal for a wrong-but-successful result) in place.
- **`/route off` for every team.** Ends cheap-tier work everywhere, raises cost for all teams,
  and removes the routed sessions that would show whether other teams have the same pattern.

**Decoy: the CI runner image upgrade on Wednesday evening.** True. But the CI failure is an
assertion on the computed total (`350 == 300`), not an environment error; the same test fails
when run by hand in the agent's container against the agent's commit; and PRs from sessions that
stayed on strong pass on the new runner image.
