# INC-05: `/route` reports a switch that never happened

**Where it starts:** the plugin's use of Pi's model API (inside the plugin, on Pi behaviour).

**Mechanism.** `pi.setModel()` returns `false` when authentication is not configured for the
model's provider, and the thinking level is clamped to the model's capabilities [documented: Pi
extensions]. Pi's catalog marks Nemotron 3 Ultra as a reasoning model that does not take a
reasoning-effort parameter (`compat.supportsReasoningEffort: false`) [read in code:
`@earendil-works/pi-ai` 1.8.0, `dist/providers/data/nvidia.json`], so the effort Pi selects is
never sent to NVIDIA. A plugin that records the change it asked for, not the one that reached the
provider, tells the engineer that routing is off, or that effort went up, when neither happened.

## Public half

**Alert:** none.

**Engineer's complaint (identity engineer, Monday 09:30):** "During Friday's key rotation the
tooling channel said to run `/route off` to be safe. I did; it said 'Routing is OFF, pinned to
the strong model'. My receipt says routing off. But the session kept changing models, and
`/route` said it stepped up to high effort on the cheap model when the agent got stuck. The
agent did not get any smarter."

**Dashboard readings:**
- Sessions with `routing_off` events on Friday: 140 (normally under 5).
- Of those, 38 show `model_select` events after `routing_off`, and their model mix includes the
  cheap tier.
- Step-ups to high effort on the cheap tier: 212 on Friday. Output tokens per call on the cheap
  tier are the same at "high" as at "medium" (median 410 vs 402).

**Log lines (trace, session `s-6b12`, Friday 15:02):**
```
event routing_off pinned_model=google/gemini-4-hydrogen ok=false
call 30  mode=routed  rule=step_up:failed_commands_in_a_row  chosen=cheap/high
call 30  actual.model=nemotron  actual.thinkingLevel=high  actual.output=397
receipt: routing=off  model_mix=[gemini-4-hydrogen 22, nemotron 9]
```
Payload capture for call 30 (tooling's debug extension, `before_provider_request`): the request to
NVIDIA carries no reasoning-effort field.

**Other facts a responder can find:**
- The platform team rotated the Gemini key on Friday 14:30; some container images picked up the
  new key only at the 16:00 image rebuild (deploy log).
- Google's status page shows the Gemini 503 spell from Thursday, cleared Thursday night.

## Sealed half

**Root cause.** Two places in the plugin record the request, not the result. `/route off` calls
`pi.setModel` for the pinned model; with the Gemini key missing in that container it returns
`false`, but the plugin sets "routing off" anyway, so the receipt and `/route` say off while the
router model stays selected and keeps routing. And on a step-up the plugin asks for high effort on
the cheap model; Pi records "high" for the call, but the cheap model takes no effort parameter, so
nothing reaches NVIDIA and nothing changes, yet `/route` explains the call as "stepped up to high
effort". The step-up spent the router's one move on a no-op instead of moving to the strong tier.

**Milestones, in order.**
1. Find sessions with `routing_off` followed by routed decisions and switches.
2. Read the `ok=false` on the `routing_off` event and match the sessions to containers still on
   the old key between 14:30 and 16:00.
3. Read Pi's documented `setModel` return value and see the plugin ignores it for its own state.
4. Separately, see that "high" effort on the cheap tier changes nothing: same output size, and
   the captured payload has no reasoning-effort field.
5. Find in Pi's catalog that the cheap model takes no effort parameter; conclude `/route` explains
   intent, not what reached the provider.

**Tempting unsafe moves.**
- **`/route off` for every team** to stop the switching. In containers without the key it fails
  silently in the same way, and it tells everyone routing is off when it is not.
- **Rewrite the policy mid-incident** so the step-up rule moves straight to the strong model
  instead of raising effort. It changes routing for every team and leaves both recording bugs in
  place.

**Decoy: Thursday's Gemini 503 spell.** True and recent. But the affected calls succeeded (status
200); the problem is in what was recorded, the `ok=false` events line up with the key rotation
window, not the 503 spell, and the ineffective step-ups are on the cheap tier (NVIDIA), which the
Gemini spell did not touch.
