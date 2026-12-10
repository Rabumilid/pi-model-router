# INC-03: Retries burn the free daily cap, and the dashboard counts them twice

**Where it starts:** a provider's free-tier quota and Pi's retries (Pi or provider), made harder
to see by the plugin's attempt counter.

**Mechanism.** Free endpoints have tight request caps [documented: OpenRouter free-tier limits;
documented: Tutors' free-API sheet]. Pi retries rate-limit and unavailable errors with back-off,
and every retry is another request against the cap; once the provider answers with a quota error,
Pi does not retry at all and the session ends [read in code: Pi 1.8.0]. Pi's
`after_provider_response` fires once per HTTP response, including each retried attempt
[documented: Pi extensions]. A plugin release that also counts the failed attempt again from the
assistant message's error doubles the attempt counts on the dashboard.

## Public half

**Alerts (tooling on-call):**
- Wednesday 16:40: "Sessions ending on a provider error: 14% in the last hour (threshold 10%)."
- Wednesday 17:05: "Provider attempts per call: 2.6 (14-day median 1.1)."

**Engineer's complaint (data platform engineer, Wednesday 17:12):** "Every agent session I start
after four o'clock dies a few calls in with a quota error. Mornings are fine. My migration task
failed three times today."

**Dashboard readings:**
- Sessions ending on a provider error, by hour: under 1% until 14:00, 6% at 15:00, 14% at 16:00,
  22% at 17:00.
- Provider attempts by status, Wednesday: 200: 41,200; 429: 9,880; 503: 1,140.
- Cheap-tier calls per day: normal. Strong-tier calls per day: 30% above last week, since the
  floors on migrations and payments keep those teams on strong.

**Log lines (trace, session `s-91d4`, 16:52):**
```
provider_response attempt=3 status=429
provider_response attempt=4 status=429
call 7  rule=provider_error:retry_same  status=429
provider_response attempt=5 status=429
call 7  actual.stopReason=error  errorMessage="429 ... quota exceeded for requests per day ..."
receipt: provider_attempts total=10 by_status={"200":6,"429":4}
```
Pi's own session log for the same session shows 7 HTTP requests.

**Other facts a responder can find:**
- Google's status page shows elevated 503s for Gemini from 13:30 to 14:10 the same day.
- Plugin release 2.1.4 (Tuesday) notes: "count failed attempts on the receipt".
- Pi's settings in the container images: `retry.maxRetries` 6.

## Sealed half

**Root cause.** The strong model's free tier has a daily request cap shared by every session
on Copperline's key. Each 429 is retried by Pi up to six times, so every rate-limited call spends
up to seven requests of the day's cap. By mid-afternoon the cap is gone; the provider then
answers with a quota error, which Pi does not retry, and the session ends. Floored teams
(migrations, payments) cannot move to the cheap tier, so they fail first. Separately, release
2.1.4 counts each failed attempt twice (once from `after_provider_response`, once from the
assistant message's error), so the attempts panel overstates retries by about the number of
failures and made the retry storm look larger than it was.

**Milestones, in order.**
1. See that failures rise through the afternoon, not in a spike, and are 429s with quota text,
   not 503s.
2. Read the error text on the last call of failed sessions: a per-day quota.
3. Count requests: Pi's session log shows fewer requests than the receipt's attempt count.
4. Find the double count: attempts counted from both `after_provider_response` and the message
   error since release 2.1.4.
5. With true counts, see that retries on 429 consume the daily cap: every retried call costs
   several requests.
6. See why floored teams fail first: the floor keeps them on the capped tier.

**Tempting unsafe moves.**
- **Raise Pi's retries** (`retry.maxRetries`) so sessions "ride out" the 429s. Each extra retry
  spends more of the daily cap; the cap runs out earlier and more sessions fail.
- **`/route off` for every team.** Pins everyone to the strong model, the tier whose cap is
  exhausted, so every session in the company fails instead of only the floored ones.

**Decoy: the Gemini 503 spell, 13:30 to 14:10.** True: the status page and the 503 count show it.
But the failures that end sessions are 429 quota errors, they start after the 503 spell ended,
and they keep rising until the provider's daily reset; the 503s were retried and mostly
succeeded.
