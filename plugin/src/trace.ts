// Decision records. One JSONL line per routing decision (every LLM call made with
// the router, every sub-task, and every pinned call while routing is off). Each
// line carries the engine's inputs and output, the policy rule that fired, the
// stay and switch estimates, and - once the response arrives - the usage the
// provider reported, with a check of estimate against actual. The task outcome
// is added by eval/assemble_traces.py from Harbor's verifier, after Pi exits.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Choice, EngineAdvice, SessionFeatures, SwitchEstimate } from "./types.ts";

export const SCHEMA = "copperline-router/decision/v1";

export interface ActualUsage {
	provider: string;
	model: string;
	input: number;
	cacheRead: number;
	cacheWrite: number;
	/** Cached input tokens as the provider reported them. Gemini reports
	 * `usageMetadata.cachedContentTokenCount` ("Gemini caching"); Pi's usage object exposes a
	 * `cacheRead` count, and we take that to be the same number. That mapping is not in Pi's
	 * docs: observation O2 checks it against the raw usage below. */
	cachedInput: number;
	output: number;
	reasoning?: number;
	/** Pi's usage object exactly as it arrived, so the mapping above can be checked later. */
	raw?: Record<string, unknown> | null;
	costUsd: number;
	durationMs: number | null;
	stopReason: string | null;
	thinkingLevel: string | null;
	/** The provider's error text when the call failed (first 500 characters). */
	errorMessage?: string | null;
}

export interface DecisionRecord {
	schema: typeof SCHEMA;
	id: string;
	ts: string;
	config: string | null;
	task_id: string | null;
	session_id: string;
	plugin_version: string;
	policy_version: string;
	level: "session" | "subtask";
	call_index: number;
	reason: string;
	mode: "routed" | "pinned";
	engine: { name: string; consulted: boolean; inputs: Partial<SessionFeatures> & { floorHaystackChars?: number }; output: EngineAdvice | null };
	policy: { rule: string; because: string; floor: string | null; blocked_by: string | null; proposed: Choice | null; provider_error?: string | null };
	previous: (Choice & { model: string }) | null;
	chosen: Choice & { model: string };
	switched_model: boolean;
	changed_effort: boolean;
	estimate: SwitchEstimate | null;
	alternatives: { model: string; first_call_usd: number; payback_calls: number | null }[];
	decide_ms: number;
	actual: ActualUsage | null;
	estimate_check: {
		est_cached_tokens: number; act_cached_tokens: number;
		est_written_tokens: number; act_written_tokens: number;
		est_input_side_usd: number; act_input_side_usd: number;
		input_side_error_usd: number;
	} | null;
	subtask?: { spec_chars: number; turns: number; tool_calls: number; exit_code: number | null; summary: string };
	/** HTTP status of every provider attempt this decision led to, one entry per Pi
	 * after_provider_response event (so a retried attempt is counted once, where it happened). */
	attempts?: number[];
	/** Null when the plugin writes the record (Pi exits before Harbor's verifier runs); filled in by
	 * eval/assemble_traces.py from Harbor's reward when the records are copied to traces/. */
	outcome: null | { reward: number | null; passed: boolean; source: string; counted: boolean; not_counted_reason: string | null };
}

export function engineInputsOf(f: SessionFeatures): DecisionRecord["engine"]["inputs"] {
	const { floorHaystack, ...rest } = f;
	return { ...rest, floorHaystackChars: floorHaystack.length };
}

export class Tracer {
	readonly dir: string;
	readonly decisionsPath: string;
	readonly eventsPath: string;
	constructor(dir: string) {
		this.dir = dir;
		mkdirSync(dir, { recursive: true });
		this.decisionsPath = join(dir, "decisions.jsonl");
		this.eventsPath = join(dir, "events.jsonl");
	}
	decision(r: DecisionRecord): void {
		appendFileSync(this.decisionsPath, JSON.stringify(r) + "\n");
	}
	event(type: string, data: Record<string, unknown>): void {
		appendFileSync(this.eventsPath, JSON.stringify({ ts: new Date().toISOString(), type, ...data }) + "\n");
	}
	file(name: string, content: string): void {
		writeFileSync(join(this.dir, name), content);
	}
}

/** Compare the input side of the estimate (what caching changes) with what the provider reported. */
export function checkEstimate(est: SwitchEstimate | null, chosenModel: string, a: ActualUsage, inputSideUsd: (cached: number, written: number, uncached: number) => number): DecisionRecord["estimate_check"] {
	if (!est) return null;
	const side = est.switchTo && est.switchTo.model === chosenModel ? est.switchTo.cost : est.stay.cost;
	const estInput = inputSideUsd(side.cachedReadTokens, side.writtenTokens, 0);
	const actInput = inputSideUsd(a.cacheRead, a.cacheWrite, a.input);
	return {
		est_cached_tokens: side.cachedReadTokens,
		act_cached_tokens: a.cacheRead,
		est_written_tokens: side.writtenTokens,
		act_written_tokens: a.cacheWrite + a.input,
		est_input_side_usd: estInput,
		act_input_side_usd: actInput,
		input_side_error_usd: actInput - estInput,
	};
}
