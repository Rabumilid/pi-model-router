// Engine 1: "rules". No LLM. Scores the task text and the session's own signals.
// Deterministic, free, ~0 ms. Its answer is advice; the policy decides.

import type { DecisionEngine, EngineAdvice, EngineInput, Tier } from "../types.ts";

export function scoreTask(f: EngineInput["features"]): { score: number; why: string[] } {
	const why: string[] = [];
	let score = 0;
	if (f.taskChars > 1500) { score += 1; why.push("long task text"); }
	if (f.taskChars > 4000) { score += 1; why.push("very long task text"); }
	if (f.taskHasTraceback) { score += 1; why.push("stack trace in task"); }
	if (f.taskPathsMentioned >= 3) { score += 1; why.push(`${f.taskPathsMentioned} files named`); }
	if (f.taskPathsMentioned >= 6) { score += 1; why.push("many files named"); }
	if (f.taskHardKeywords.length) { score += Math.min(2, f.taskHardKeywords.length); why.push(`hard: ${f.taskHardKeywords.slice(0, 3).join(", ")}`); }
	if (f.taskEasyKeywords.length) { score -= 1; why.push(`easy: ${f.taskEasyKeywords.slice(0, 3).join(", ")}`); }
	if (f.taskCodeBlocks >= 2) { score += 1; why.push("several code blocks"); }
	return { score, why };
}

export function rulesTier(score: number): { tier: Tier; confidence: number } {
	// Two tiers (policy 2.0.0): the old mid band (scores 1-2) is split at 2.
	if (score <= 1) return { tier: "cheap", confidence: 0.65 };
	return { tier: "strong", confidence: score >= 3 ? 0.75 : 0.7 };
}

export class RulesEngine implements DecisionEngine {
	readonly name = "rules";
	readonly usesLLM = false;

	async suggest(input: EngineInput): Promise<EngineAdvice> {
		const t0 = performance.now();
		const f = input.features;
		const { score, why } = scoreTask(f);
		let { tier, confidence } = rulesTier(score);
		let effort: EngineAdvice["effort"] = "medium";

		// Mid-session: the session's own evidence outweighs the task text.
		if (input.current && f.calls > 0) {
			const trouble = f.failedCommandsInARow + f.failingTestRunsInARow + Math.max(0, f.maxSameFileEdits - 2);
			if (trouble >= 3) {
				tier = "strong";
				confidence = 0.65;
				why.push(`trouble=${trouble}`);
			} else if (f.testsPassAfterFailure) {
				tier = input.current.tier;
				effort = "low";
				confidence = 0.6;
				why.push("tests now pass");
			} else {
				tier = input.current.tier;
				effort = input.current.effort;
				confidence = 0.5; // below the policy threshold: "no opinion"
				why.push("no new evidence");
			}
		}
		if (input.level === "subtask") effort = score >= 3 ? "medium" : "low";

		return {
			engine: this.name,
			tier,
			effort,
			confidence,
			rationale: `score ${score}${why.length ? ": " + why.join("; ") : ""}`,
			latencyMs: performance.now() - t0,
			costUsd: 0,
		};
	}
}
