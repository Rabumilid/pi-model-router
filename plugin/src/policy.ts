// The policy: the only component that decides. It reads routing-policy.yaml and
// turns (engine advice, session features, router state) into a choice of tier and
// effort, naming the rule that fired. Order: initial/step/engine proposal -> latency
// -> cost ceiling -> floors -> no-switch rules. Floors are applied AFTER the engine
// and after the ceiling, so no engine answer and no text in the task can go below one.

import { readFileSync } from "node:fs";
import { parse } from "yaml";
import {
	EFFORTS, TIERS, effortRank, maxEffort, maxTier, tierRank,
	type Choice, type Effort, type EngineAdvice, type RouteLevel, type RouteReason,
	type RouterState, type SessionFeatures, type SwitchEstimate, type Tier,
} from "./types.ts";

export interface Floor { name: string; paths: string[]; min_tier: Tier; min_effort: Effort }
export interface Policy {
	version: string;
	effective_date: string;
	/** effort_has_effect: false for a model that takes no reasoning-effort parameter (default true). */
	tiers: Record<Tier, { model: string; default_effort: Effort; effort_has_effect?: boolean }>;
	allowed_efforts: Effort[];
	pinned_model: string;
	pinned_effort: Effort;
	/** Tier whose model runs the llm engine's own calls. */
	judge_tier: Tier;
	start_tier_when_unsure: Tier;
	cost_ceiling_per_task_usd: number;
	cost_ceiling_soft_share: number;
	latency_target_per_call_seconds: number;
	floors: Floor[];
	step_up: { failed_commands_in_a_row: number; failing_test_runs_in_a_row: number; same_file_edits: number; calls_without_progress: number; raise_effort_before_model: boolean };
	step_down: { calls_after_tests_pass: number; quiet_calls_with_progress: number; lower_effort_before_model: boolean };
	no_switch: { min_calls_between_model_switches: number; max_model_switches_per_task: number; payback_within_calls: number; engine_min_confidence: number; ask_engine_every_calls: number };
	subtasks: { default_tier: Tier; max_tier: Tier; default_effort: Effort };
	direct_requests_tier: Tier;
	provider_errors: { same_model_retries: Record<string, number>; move_up_when: string[]; avoid_tier_for_rest_of_task_when: string[]; resume_after_lasting_refusal?: number };
}

function fail(msg: string): never {
	throw new Error(`routing-policy.yaml: ${msg}`);
}
const isTier = (t: unknown): t is Tier => typeof t === "string" && (TIERS as readonly string[]).includes(t);
const isEffort = (e: unknown): e is Effort => typeof e === "string" && (EFFORTS as readonly string[]).includes(e);
const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

/** Validate a parsed policy. Throws with a plain-words message on the first problem. */
export function validatePolicy(raw: unknown): Policy {
	const p = raw as Policy;
	if (!p || typeof p !== "object") fail("not a YAML mapping");
	if (typeof p.version !== "string") fail("version must be a quoted string");
	for (const t of TIERS) {
		if (!p.tiers?.[t]?.model) fail(`tiers.${t}.model is missing`);
		if (!isEffort(p.tiers[t].default_effort)) fail(`tiers.${t}.default_effort must be low, medium or high`);
		const ehe = p.tiers[t].effort_has_effect;
		if (ehe !== undefined && typeof ehe !== "boolean") fail(`tiers.${t}.effort_has_effect must be true or false`);
	}
	if (!Array.isArray(p.allowed_efforts) || !p.allowed_efforts.length || !p.allowed_efforts.every(isEffort)) fail("allowed_efforts must list low/medium/high");
	if (typeof p.pinned_model !== "string") fail("pinned_model is missing");
	if (!isEffort(p.pinned_effort)) fail("pinned_effort must be low, medium or high");
	if (!isTier(p.start_tier_when_unsure)) fail("start_tier_when_unsure must be cheap or strong");
	if (!isTier(p.judge_tier)) fail("judge_tier must be cheap or strong");
	for (const k of ["cost_ceiling_per_task_usd", "cost_ceiling_soft_share", "latency_target_per_call_seconds"] as const) if (!isNum(p[k])) fail(`${k} must be a number`);
	if (!Array.isArray(p.floors)) fail("floors must be a list");
	for (const f of p.floors) {
		if (!f.name || !Array.isArray(f.paths) || !f.paths.length) fail("each floor needs a name and paths");
		if (!isTier(f.min_tier) || !isEffort(f.min_effort)) fail(`floor ${f.name}: min_tier/min_effort invalid`);
	}
	for (const k of ["failed_commands_in_a_row", "failing_test_runs_in_a_row", "same_file_edits", "calls_without_progress"] as const) if (!isNum(p.step_up?.[k])) fail(`step_up.${k} must be a number`);
	for (const k of ["calls_after_tests_pass", "quiet_calls_with_progress"] as const) if (!isNum(p.step_down?.[k])) fail(`step_down.${k} must be a number`);
	for (const k of ["min_calls_between_model_switches", "max_model_switches_per_task", "payback_within_calls", "engine_min_confidence", "ask_engine_every_calls"] as const) if (!isNum(p.no_switch?.[k])) fail(`no_switch.${k} must be a number`);
	if (!isTier(p.subtasks?.default_tier) || !isTier(p.subtasks?.max_tier) || !isEffort(p.subtasks?.default_effort)) fail("subtasks section invalid");
	if (!isTier(p.direct_requests_tier)) fail("direct_requests_tier invalid");
	const pe = p.provider_errors;
	const isStrList = (x: unknown) => Array.isArray(x) && x.every((s) => typeof s === "string" && s.length > 0);
	if (!pe || !isStrList(pe.move_up_when) || !isStrList(pe.avoid_tier_for_rest_of_task_when)) fail("provider_errors needs move_up_when and avoid_tier_for_rest_of_task_when (lists of phrases)");
	const smr = pe.same_model_retries;
	if (!smr || typeof smr !== "object" || !Object.entries(smr).every(([k, v]) => /^[1-5][0-9][0-9]$/.test(k) && Number.isInteger(v) && (v as number) >= 0)) {
		fail('provider_errors.same_model_retries must map HTTP statuses ("429") to whole numbers of retries');
	}
	return p;
}

export function loadPolicy(path: string): Policy {
	return validatePolicy(parse(readFileSync(path, "utf8")));
}

/** Floors whose paths appear in the task text or in any tool-call argument. Highest wins. */
export function matchFloor(p: Policy, haystack: string): Floor | null {
	const h = haystack.toLowerCase();
	let best: Floor | null = null;
	for (const f of p.floors) {
		if (f.paths.some((x) => h.includes(x.toLowerCase()))) {
			if (!best || tierRank(f.min_tier) > tierRank(best.min_tier)) best = f;
		}
	}
	return best;
}

function allowedEfforts(p: Policy): Effort[] {
	return [...p.allowed_efforts].sort((a, b) => effortRank(a) - effortRank(b));
}
export function clampEffort(p: Policy, e: Effort): Effort {
	const allowed = allowedEfforts(p);
	if (allowed.includes(e)) return e;
	return allowed.reduce((best, x) => (Math.abs(effortRank(x) - effortRank(e)) < Math.abs(effortRank(best) - effortRank(e)) ? x : best), allowed[0]!);
}

export function stepUpTrigger(p: Policy, f: SessionFeatures): string | null {
	if (f.failedCommandsInARow >= p.step_up.failed_commands_in_a_row) return `failed_commands_in_a_row=${f.failedCommandsInARow}`;
	if (f.failingTestRunsInARow >= p.step_up.failing_test_runs_in_a_row) return `failing_test_runs_in_a_row=${f.failingTestRunsInARow}`;
	if (f.maxSameFileEdits >= p.step_up.same_file_edits) return `same_file_edits=${f.maxSameFileEdits} (${f.maxSameFileEditsPath})`;
	if (f.callsWithoutProgress >= p.step_up.calls_without_progress) return `calls_without_progress=${f.callsWithoutProgress}`;
	return null;
}

export function stepDownTrigger(p: Policy, f: SessionFeatures): string | null {
	if (f.testsPassAfterFailure && f.callsSinceTestsPassed >= p.step_down.calls_after_tests_pass) return `tests_pass_for_${f.callsSinceTestsPassed}_calls`;
	if (f.quietCallsWithProgress >= p.step_down.quiet_calls_with_progress) return `quiet_calls_with_progress=${f.quietCallsWithProgress}`;
	return null;
}

/** False when the tier's model takes no reasoning-effort parameter: changing effort there changes
 * nothing the provider receives, so the policy neither steps nor records effort on it. */
export function effortWorks(p: Policy, t: Tier): boolean {
	return p.tiers[t].effort_has_effect !== false;
}

/** The effort to record for `t`: as asked where effort works, else the tier's default. */
function effortFor(p: Policy, t: Tier, e: Effort): Effort {
	return effortWorks(p, t) ? clampEffort(p, e) : clampEffort(p, p.tiers[t].default_effort);
}

export function stepUp(p: Policy, c: Choice): Choice | null {
	const allowed = allowedEfforts(p);
	const top = allowed[allowed.length - 1]!;
	if (p.step_up.raise_effort_before_model && effortWorks(p, c.tier) && effortRank(c.effort) < effortRank(top)) {
		return { tier: c.tier, effort: allowed.find((e) => effortRank(e) > effortRank(c.effort))! };
	}
	const i = tierRank(c.tier);
	if (i < TIERS.length - 1) { const t = TIERS[i + 1]!; return { tier: t, effort: clampEffort(p, p.tiers[t].default_effort) }; }
	return null; // already at the top
}

export function stepDown(p: Policy, c: Choice): Choice | null {
	const def = clampEffort(p, p.tiers[c.tier].default_effort);
	if (p.step_down.lower_effort_before_model && effortWorks(p, c.tier) && effortRank(c.effort) > effortRank(def)) return { tier: c.tier, effort: def };
	const i = tierRank(c.tier);
	if (i > 0) { const t = TIERS[i - 1]!; return { tier: t, effort: clampEffort(p, p.tiers[t].default_effort) }; }
	return null; // already at the bottom
}

export interface DecideInput {
	reason: RouteReason;
	level: RouteLevel;
	previous: Choice | null;
	advice: EngineAdvice | null;
	features: SessionFeatures;
	state: RouterState;
	/** Estimate the cost of staying on `from` vs switching to `to` for the next call. */
	estimate: (from: Choice | null, to: Choice) => SwitchEstimate;
	/** For a retry: the error text of the failed request (Pi's `failed.message.errorMessage`). */
	providerError?: string | null;
	/** For a retry: the HTTP status of the failed attempt, from Pi's after_provider_response event. */
	providerStatus?: number | null;
}

/** The HTTP status a retry is about: the one Pi reported, else the first status from
 * `same_model_retries` found in the error text. Null when neither says. */
export function retryStatus(p: Policy, i: Pick<DecideInput, "providerError" | "providerStatus">): number | null {
	if (typeof i.providerStatus === "number" && i.providerStatus >= 400) return i.providerStatus;
	const keys = Object.keys(p.provider_errors.same_model_retries);
	if (!i.providerError || !keys.length) return null;
	const m = i.providerError.match(new RegExp(`(?<![0-9])(${keys.join("|")})(?![0-9])`));
	return m ? Number(m[1]) : null;
}

/** The tier to switch to after a refusal on `t`: the other provider's tier, the next one up if
 * there is one, else the next one down; never a tier refused for the rest of the task. */
function otherTier(t: Tier, unavailable: Set<Tier>): Tier | null {
	const r = tierRank(t);
	for (const c of [...TIERS.slice(r + 1), ...TIERS.slice(0, r).reverse()]) if (!unavailable.has(c)) return c;
	return null;
}

const phraseIn = (text: string, phrases: string[]) => {
	const t = text.toLowerCase();
	return phrases.find((ph) => t.includes(ph.toLowerCase())) ?? null;
};

/** The lowest tier at or above `t` that is not unavailable; null if every such tier is unavailable. */
function availableAtOrAbove(t: Tier, unavailable: Set<Tier>): Tier | null {
	for (let r = tierRank(t); r < TIERS.length; r++) if (!unavailable.has(TIERS[r]!)) return TIERS[r]!;
	return null;
}

/** Nearest available tier, preferring up; down only when nothing at or above is available. */
function nearestAvailable(t: Tier, unavailable: Set<Tier>): Tier | null {
	const up = availableAtOrAbove(t, unavailable);
	if (up) return up;
	for (let r = tierRank(t) - 1; r >= 0; r--) if (!unavailable.has(TIERS[r]!)) return TIERS[r]!;
	return null;
}

/** The phrase of a lasting refusal (policy section 9) in a provider error, or null. */
export function lastingRefusal(p: Policy, errorText: string | null | undefined): string | null {
	return errorText ? phraseIn(errorText, p.provider_errors.avoid_tier_for_rest_of_task_when) : null;
}

export interface PolicyDecision {
	choice: Choice;
	proposed: Choice;
	rule: string;
	because: string;
	floor: string | null;
	blockedBy: string | null;
	estimate: SwitchEstimate;
	stateUpdate: Partial<RouterState>;
}

const same = (a: Choice | null, b: Choice | null) => !!a && !!b && a.tier === b.tier && a.effort === b.effort;

export function decide(p: Policy, i: DecideInput): PolicyDecision {
	const f = i.features;
	const minConf = p.no_switch.engine_min_confidence;
	const adviceOk = !!i.advice && !i.advice.error && i.advice.confidence >= minConf;
	const update: Partial<RouterState> = {};

	// Floors are sticky for the task: once sensitive work is seen, it stays sensitive.
	const matched = matchFloor(p, f.floorHaystack);
	let floorTier = i.state.floorTier;
	let floorEffort = i.state.floorEffort;
	let floorName = i.state.floorName;
	if (matched && (!floorTier || tierRank(matched.min_tier) >= tierRank(floorTier))) {
		floorTier = matched.min_tier; floorEffort = matched.min_effort; floorName = matched.name;
		update.floorTier = floorTier; update.floorEffort = floorEffort; update.floorName = floorName;
	}

	let proposed: Choice;
	let rule: string;
	let because: string;
	const unavailable = new Set<Tier>(i.state.unavailableTiers ?? []);
	let providerForced = false;

	// A retry Pi makes after the provider refused the call (section 9). Pi owns the retry and
	// its back-off; the policy only picks the model: the same one while the status's
	// same-model budget lasts, then the other tier. A lasting refusal (daily quota, empty
	// account) switches at once and avoids that tier for the rest of the task.
	const isRetry = i.reason === "retry" && !!i.previous && i.level === "session";
	const status = isRetry ? retryStatus(p, i) : null;
	const budget = status !== null ? p.provider_errors.same_model_retries[String(status)] : undefined;
	const refusal = isRetry && i.providerError ? phraseIn(i.providerError, p.provider_errors.move_up_when) : null;
	const lasting = isRetry && i.providerError ? phraseIn(i.providerError, p.provider_errors.avoid_tier_for_rest_of_task_when) : null;

	if (isRetry && i.previous && (budget !== undefined || refusal || lasting)) {
		const failedTier = i.previous.tier;
		const what = status !== null ? `HTTP ${status}` : `"${refusal ?? lasting}"`;
		const streak = i.state.retryStreak;
		const count = streak && streak.tier === failedTier && streak.status === (status ?? -1) ? streak.count + 1 : 1;
		if (lasting) unavailable.add(failedTier);
		if (!lasting && budget !== undefined && count <= budget) {
			proposed = i.previous;
			rule = "provider_error:retry_same";
			because = `${what} from the ${failedTier} model's provider; retry ${count} of ${budget} on the same model (Pi waits before each retry)`;
			update.retryStreak = { tier: failedTier, status: status ?? -1, count };
		} else {
			const other = otherTier(failedTier, unavailable);
			if (other) {
				proposed = { tier: other, effort: clampEffort(p, p.tiers[other].default_effort) };
				rule = "provider_error:switch";
				providerForced = true;
			} else {
				proposed = i.previous;
				rule = "provider_error:no_other_tier";
			}
			because = `${what} from the ${failedTier} model's provider (${(i.providerError ?? "").slice(0, 120)})`
				+ (lasting ? `; "${lasting}" means the refusal lasts, so ${failedTier} is avoided for the rest of the task` : budget !== undefined ? `; the ${budget} same-model ${budget === 1 ? "retry is" : "retries are"} used up` : "")
				+ (other ? `; the retry switches to ${other}` : "; no other tier is available, so the retry stays");
			update.retryStreak = null;
		}
		update.anchorCall = f.calls;
	} else if (i.level === "subtask") {
		proposed = adviceOk ? { tier: i.advice!.tier, effort: i.advice!.effort } : { tier: p.subtasks.default_tier, effort: p.subtasks.default_effort };
		if (tierRank(proposed.tier) > tierRank(p.subtasks.max_tier)) proposed = { tier: p.subtasks.max_tier, effort: proposed.effort };
		rule = adviceOk ? "subtask:engine" : "subtask:default";
		because = adviceOk ? `the engine rated the sub-task ${proposed.tier} (confidence ${i.advice!.confidence.toFixed(2)}); a sub-task starts with a cold cache, so changing model costs nothing extra` : "sub-tasks start on the policy's default tier";
	} else if (i.reason === "direct") {
		proposed = { tier: p.direct_requests_tier, effort: p.tiers[p.direct_requests_tier].default_effort };
		rule = "direct";
		because = "a request outside the agent loop (for example a compaction summary) uses the policy's direct-request tier";
	} else if (!i.previous) {
		proposed = adviceOk ? { tier: i.advice!.tier, effort: i.advice!.effort } : { tier: p.start_tier_when_unsure, effort: p.tiers[p.start_tier_when_unsure].default_effort };
		rule = adviceOk ? "initial:engine" : "initial:unsure";
		because = adviceOk
			? `first call of the task; the engine suggested ${proposed.tier}/${proposed.effort} with confidence ${i.advice!.confidence.toFixed(2)} (${i.advice!.rationale})`
			: `first call of the task; the engine was not confident enough (${i.advice ? i.advice.confidence.toFixed(2) : "no advice"} < ${minConf}), so the policy starts on ${p.start_tier_when_unsure}`;
	} else {
		proposed = i.previous;
		rule = i.reason === "retry" ? "retry:stay" : "stay";
		because = i.reason === "retry" ? "a retry stays on the model that failed, so its cache and thinking stay valid" : "no rule asked for a change";
		const up = stepUpTrigger(p, f);
		const down = up ? null : stepDownTrigger(p, f);
		if (up) {
			const next = stepUp(p, i.previous);
			if (next) { proposed = next; rule = `step_up:${up.split("=")[0]}`; because = `trouble signal: ${up}`; }
			else { rule = `step_up:${up.split("=")[0]}:at_top`; because = `trouble signal (${up}) but already on the top tier and effort`; }
			update.anchorCall = f.calls;
		} else if (down) {
			const next = stepDown(p, i.previous);
			if (next) { proposed = next; rule = `step_down:${down.split("=")[0]}`; because = `the hard part looks done: ${down}`; }
			update.anchorCall = f.calls;
		} else if (adviceOk && !same(i.previous, { tier: i.advice!.tier, effort: i.advice!.effort })) {
			proposed = { tier: i.advice!.tier, effort: i.advice!.effort };
			const raise = tierRank(proposed.tier) > tierRank(i.previous.tier) || (proposed.tier === i.previous.tier && effortRank(proposed.effort) > effortRank(i.previous.effort));
			rule = raise ? "engine:raise" : "engine:lower";
			because = `engine checkpoint: ${i.advice!.engine} suggested ${proposed.tier}/${proposed.effort} (confidence ${i.advice!.confidence.toFixed(2)}: ${i.advice!.rationale})`;
		} else {
			const lat = f.recentLatenciesSec;
			const avg = lat.length >= 3 ? lat.reduce((a, b) => a + b, 0) / lat.length : 0;
			if (avg > p.latency_target_per_call_seconds && effortWorks(p, i.previous.tier) && effortRank(i.previous.effort) > 0) {
				const lower = allowedEfforts(p).filter((e) => effortRank(e) < effortRank(i.previous!.effort)).pop();
				if (lower) { proposed = { tier: i.previous.tier, effort: lower }; rule = "latency_target"; because = `last 3 calls averaged ${avg.toFixed(0)} s, over the ${p.latency_target_per_call_seconds} s target; lowering effort keeps the model (on Gemini 4 an effort change also resets its cache)`; }
			}
		}
	}

	// Cost ceiling: past the soft share, no step-ups and drop to the cheapest tier.
	const soft = p.cost_ceiling_per_task_usd * p.cost_ceiling_soft_share;
	let ceilingHit = false;
	if (i.level === "session" && f.spentUsd >= soft && tierRank(proposed.tier) > 0) {
		proposed = { tier: "cheap", effort: clampEffort(p, p.tiers.cheap.default_effort) };
		rule = "cost_ceiling";
		because = `spent $${f.spentUsd.toFixed(2)} of the $${p.cost_ceiling_per_task_usd.toFixed(2)} ceiling (soft limit ${Math.round(p.cost_ceiling_soft_share * 100)}%)`;
		ceilingHit = true;
	}

	// Tiers a provider refused for the rest of the task are skipped (moving up, never down).
	let avoidForced = false;
	if (unavailable.has(proposed.tier)) {
		// Up first; down only when every tier above refused too (policy 2.3.0, FAILURES.md F-02).
		const up = nearestAvailable(proposed.tier, unavailable);
		if (up) {
			because += `; ${proposed.tier} is unavailable for this task (its provider refused earlier), so ${up} is used`;
			proposed = { tier: up, effort: clampEffort(p, p.tiers[up].default_effort) };
			rule = `${rule}+avoid_unavailable`;
			avoidForced = true;
		}
	}
	if (unavailable.size !== (i.state.unavailableTiers ?? []).length) update.unavailableTiers = [...unavailable];

	// Floors: applied after the engine and the ceiling. Nothing goes below them.
	let floorForced = false;
	if (floorTier && floorEffort) {
		const t = maxTier(proposed.tier, floorTier);
		const e = maxEffort(proposed.effort, floorEffort);
		if (t !== proposed.tier || e !== proposed.effort) {
			floorForced = t !== proposed.tier;
			proposed = { tier: t, effort: e };
			rule = ceilingHit ? `ceiling_overridden_by_floor:${floorName}` : `${rule}+floor:${floorName}`;
			because += `; the floor "${floorName}" keeps this work at ${floorTier}/${floorEffort} or above`;
		}
	}
	// On a tier whose model takes no effort parameter, record its default effort, not one that
	// would never reach the provider (engine advice, a floor's min_effort, a carried-over effort).
	proposed = { tier: proposed.tier, effort: effortFor(p, proposed.tier, proposed.effort) };

	// No-switch rules apply to model (tier) changes inside a session.
	let choice = proposed;
	let blockedBy: string | null = null;
	const prev = i.previous;
	const est = i.estimate(prev, proposed);
	// Forced moves (a floor, a provider refusal, an unavailable tier, the cost ceiling) are not subject
	// to no-switch rules. Up to plugin 1.0.2 the ceiling's move down could be blocked (FAILURES.md F-11).
	if (i.level === "session" && i.reason !== "direct" && prev && proposed.tier !== prev.tier && !floorForced && !providerForced && !avoidForced && !ceilingHit) {
		const goingDown = tierRank(proposed.tier) < tierRank(prev.tier);
		const sinceSwitch = f.calls - i.state.callsAtLastModelSwitch;
		if (i.state.modelSwitches >= p.no_switch.max_model_switches_per_task) blockedBy = `no_switch:max_switches(${i.state.modelSwitches})`;
		else if (i.state.modelSwitches > 0 && sinceSwitch < p.no_switch.min_calls_between_model_switches) blockedBy = `no_switch:too_soon(${sinceSwitch}<${p.no_switch.min_calls_between_model_switches})`;
		else if (goingDown && !ceilingHit && est.cacheWarm && (est.paybackCalls === null || est.paybackCalls > p.no_switch.payback_within_calls)) {
			blockedBy = `no_switch:payback(${est.paybackCalls ?? "never"}>${p.no_switch.payback_within_calls})`;
		}
		if (blockedBy) {
			// Keep the model (and its cache). A blocked step-up may still raise effort.
			const effortOnly = goingDown ? prev.effort : (stepUp(p, prev)?.tier === prev.tier ? stepUp(p, prev)!.effort : prev.effort);
			choice = { tier: prev.tier, effort: effortFor(p, prev.tier, effortOnly) };
			because += `; but ${blockedBy.replace("no_switch:", "the no-switch rule ")} kept ${prev.tier}`;
		}
	}

	if (prev && choice.tier !== prev.tier) {
		update.modelSwitches = i.state.modelSwitches + 1;
		update.callsAtLastModelSwitch = f.calls;
		update.anchorCall = f.calls;
	}
	if (prev && choice.tier === prev.tier && choice.effort !== prev.effort) update.effortChanges = i.state.effortChanges + 1;
	if (rule.startsWith("step_down")) update.stepDownsDone = i.state.stepDownsDone + 1;
	// A streak only counts back-to-back retries: any other decision ends it.
	if (!("retryStreak" in update) && i.state.retryStreak) update.retryStreak = null;
	update.choice = choice;

	return { choice, proposed, rule: blockedBy ? `${rule}|${blockedBy}` : rule, because, floor: floorName, blockedBy, estimate: est, stateUpdate: update };
}
