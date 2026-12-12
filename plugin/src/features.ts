// Session features and run signals, computed from the transcript Pi hands the
// router. Signals are counted only after `anchorCall` (the call at which routing
// last changed), so one burst of trouble triggers one step, not one per call.

import type { SessionFeatures } from "./types.ts";
import { POOL_PRICES } from "./prices.ts";

// Minimal message shapes (structurally compatible with @earendil-works/pi-ai).
export interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number; cost?: { total?: number } }
export type Block =
	| { type: "text"; text: string }
	| { type: "thinking"; thinking?: string }
	| { type: "toolCall"; id: string; name: string; arguments: Record<string, unknown> }
	| { type: string; [k: string]: unknown };
export interface Msg {
	role: string;
	content?: string | Block[];
	toolName?: string;
	toolCallId?: string;
	isError?: boolean;
	usage?: Usage;
	timestamp?: number;
	durationMs?: number;
	provider?: string;
	model?: string;
	stopReason?: string;
	/** System messages: named prompt sections and tool declarations (Pi message-types.md). */
	sections?: Record<string, string | null>;
	toolsAdded?: unknown[];
}

const HARD = ["race", "concurren", "thread", "async", "deadlock", "leak", "performance", "regression", "refactor",
	"migrat", "security", "vulnerab", "timezone", "unicode", "encoding", "recursion", "parser", "generic", "overflow",
	"segfault", "flaky", "intermittent", "serializ", "inherit", "metaclass", "descriptor", "backward compat"];
const EASY = ["typo", "docstring", "documentation", "readme", "rename", "deprecat", "error message", "log message",
	"add a parameter", "add an option", "default value", "spelling"];

/** Keyword at the start of a word ("race" in "race condition", not in "Traceback"). */
function startsWord(text: string, k: string): boolean {
	return new RegExp("\\b" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(text);
}

const TEST_CMD = /\b(pytest|py\.test|tox|nox|unittest|go test|cargo test|npm (run )?test|yarn test|pnpm test|jest|vitest|mvn( -\S+)* test|gradle(w)? test|\.\/gradlew test|make test|phpunit|rspec|ctest)\b/;

export function textOf(m: Msg): string {
	if (typeof m.content === "string") return m.content;
	if (!Array.isArray(m.content)) return "";
	return m.content.map((b) => (b.type === "text" && typeof (b as { text?: unknown }).text === "string" ? (b as { text: string }).text : "")).join("\n");
}

/** Characters a system message adds to the prompt: its text (or, without text, its named
 * sections) plus the tool declarations it adds. The leading system message carries Pi's whole
 * prompt and tool list, which is most of a task's first-call input. */
export function systemChars(m: Msg): number {
	let n = textOf(m).length;
	if (!n && m.sections) for (const v of Object.values(m.sections)) n += v ? v.length : 0;
	if (Array.isArray(m.toolsAdded) && m.toolsAdded.length) n += JSON.stringify(m.toolsAdded).length;
	return n;
}

export function taskTextOf(messages: readonly Msg[]): string {
	const firstUser = messages.find((m) => m.role === "user");
	return firstUser ? textOf(firstUser) : "";
}

export interface TestRun { failed: number; passed: number; ok: boolean }

/** Parse a test command's output. Returns null if it does not look like a test run. */
export function parseTestRun(command: string, output: string, isError: boolean): TestRun | null {
	if (!TEST_CMD.test(command)) return null;
	let failed = 0;
	let passed = 0;
	const num = (re: RegExp) => { let s = 0; for (const m of output.matchAll(re)) s += Number(m[1]); return s; };
	failed += num(/(\d+) failed/g) + num(/(\d+) errors?\b(?! occurred)/g);
	passed += num(/(\d+) passed/g);
	failed += (output.match(/^--- FAIL/gm) ?? []).length; // go
	passed += (output.match(/^ok\s+\S+/gm) ?? []).length;
	if (/test result: FAILED/.test(output)) failed += Math.max(1, num(/; (\d+) failed;/g)); // cargo
	const mvn = [...output.matchAll(/Tests run: \d+, Failures: (\d+), Errors: (\d+)/g)];
	for (const m of mvn) failed += Number(m[1]) + Number(m[2]);
	if (/BUILD FAILURE/.test(output) && failed === 0) failed = 1;
	if (isError && failed === 0) failed = 1; // non-zero exit with no parsable count
	return { failed, passed, ok: !isError && failed === 0 };
}

export interface FeatureOptions { anchorCall: number; now: number }

/** What one call cost at the pool's REFERENCE prices (prices.ts), for the cost ceiling. Pi's own
 * usage.cost comes from its catalog, which prices free-tier access at $0, so on the NVIDIA pool the
 * ceiling never saw any spend (FAILURES.md F-08). A model with no reference price falls back to Pi's. */
export function referenceCost(m: Msg): number {
	const u = m.usage;
	if (!u) return 0;
	const p = m.provider && m.model ? POOL_PRICES[`${m.provider}/${m.model}`] : undefined;
	if (!p) return u.cost?.total ?? 0;
	return ((u.input ?? 0) * p.input + (u.cacheRead ?? 0) * p.cacheRead + (u.cacheWrite ?? 0) * (p.cacheWrite || p.input) + (u.output ?? 0) * p.output) / 1e6;
}

export function computeFeatures(messages: readonly Msg[], opts: FeatureOptions): SessionFeatures {
	const task = taskTextOf(messages);
	const lower = task.toLowerCase();
	const paths = new Set(task.match(/[\w./-]+\.(py|ts|tsx|js|go|rs|java|rb|toml|yaml|yml|json|cfg|sql)\b/g) ?? []);

	// Index tool calls by id so results can be matched to the call that made them.
	const calls = new Map<string, { name: string; args: Record<string, unknown> }>();
	const argTexts: string[] = [];
	for (const m of messages) {
		if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
		for (const b of m.content) {
			if (b.type === "toolCall") {
				const tc = b as { id: string; name: string; arguments: Record<string, unknown> };
				calls.set(tc.id, { name: tc.name, args: tc.arguments ?? {} });
				argTexts.push(JSON.stringify(tc.arguments ?? {}));
			}
		}
	}

	// Walk the transcript in order, tracking signals after the anchor call.
	let callIdx = 0;
	let failedInARow = 0;
	let failingTestsInARow = 0;
	let editsSoFar = 0;
	const editsByFile = new Map<string, number>();
	let lastProgressCall = opts.anchorCall;
	let lastFailureCall = opts.anchorCall;
	let lastTestFailedCalls = -1;
	let testsPassAfterFailure = false;
	let passCall = -1;
	let prevFailed: number | null = null;
	let testRuns = 0;
	let successfulEdits = 0;
	let sawProgressSinceFailure = false;
	let spent = 0;
	let lastAssistant: Msg | null = null;
	let tokensAfterLast = 0;
	const outputs: number[] = [];
	const latencies: number[] = [];

	for (const m of messages) {
		if (m.role === "assistant") {
			callIdx += 1;
			lastAssistant = m;
			tokensAfterLast = 0;
			if (m.usage) {
				spent += referenceCost(m);
				outputs.push(m.usage.output);
			}
			if (typeof m.durationMs === "number") latencies.push(m.durationMs / 1000);
			continue;
		}
		if (m.role === "toolResult" || m.role === "user") tokensAfterLast += Math.ceil(textOf(m).length / 4);
		if (m.role === "system") tokensAfterLast += Math.ceil(systemChars(m) / 4);
		if (m.role !== "toolResult" || callIdx <= opts.anchorCall) continue;

		const call = m.toolCallId ? calls.get(m.toolCallId) : undefined;
		const name = m.toolName ?? call?.name ?? "";
		const out = textOf(m);
		if (name === "edit" || name === "write") {
			if (!m.isError) {
				const p = String(call?.args.path ?? call?.args.file_path ?? "?");
				editsByFile.set(p, (editsByFile.get(p) ?? 0) + 1);
				editsSoFar += 1;
				successfulEdits += 1;
				lastProgressCall = callIdx;
				sawProgressSinceFailure = true;
			}
			continue;
		}
		if (name === "bash") {
			const cmd = String(call?.args.command ?? "");
			const tr = parseTestRun(cmd, out, m.isError === true);
			if (tr) {
				testRuns += 1;
				if (tr.ok) {
					if (lastTestFailedCalls >= 0) { testsPassAfterFailure = true; passCall = callIdx; }
					failingTestsInARow = 0;
					lastProgressCall = callIdx;
					sawProgressSinceFailure = true;
				} else {
					lastTestFailedCalls = callIdx;
					testsPassAfterFailure = false;
					if (editsSoFar > 0) failingTestsInARow += 1; // reproducing the bug before any edit is not trouble
					if (prevFailed !== null && tr.failed < prevFailed) { lastProgressCall = callIdx; sawProgressSinceFailure = true; }
					else if (editsSoFar > 0) { lastFailureCall = callIdx; sawProgressSinceFailure = false; }
				}
				prevFailed = tr.failed;
				continue;
			}
			if (m.isError) { failedInARow += 1; lastFailureCall = callIdx; sawProgressSinceFailure = false; }
			else failedInARow = 0;
		}
	}

	let maxEdits = 0;
	let maxPath: string | null = null;
	for (const [p, n] of editsByFile) if (n > maxEdits) { maxEdits = n; maxPath = p; }

	const lastPrompt = lastAssistant?.usage ? lastAssistant.usage.input + lastAssistant.usage.cacheRead + lastAssistant.usage.cacheWrite : 0;
	const lastOut = lastAssistant?.usage?.output ?? 0;
	const lastEnd = lastAssistant?.timestamp ? lastAssistant.timestamp + (lastAssistant.durationMs ?? 0) : null;
	const recentOut = outputs.slice(-5);

	return {
		taskChars: task.length,
		taskPathsMentioned: paths.size,
		taskHasTraceback: /Traceback \(most recent call last\)|panic:|Exception in thread|at [\w.$]+\([\w.]+:\d+\)|^\s+File ".*", line \d+/m.test(task),
		taskCodeBlocks: Math.floor((task.match(/```/g) ?? []).length / 2),
		taskHardKeywords: HARD.filter((k) => startsWord(lower, k)),
		taskEasyKeywords: EASY.filter((k) => startsWord(lower, k)),
		calls: callIdx,
		callsSinceAnchor: Math.max(0, callIdx - opts.anchorCall),
		failedCommandsInARow: failedInARow,
		failingTestRunsInARow: failingTestsInARow,
		maxSameFileEdits: maxEdits,
		maxSameFileEditsPath: maxPath,
		callsWithoutProgress: Math.max(0, callIdx - lastProgressCall),
		testsPassAfterFailure,
		callsSinceTestsPassed: testsPassAfterFailure ? callIdx - passCall : 0,
		quietCallsWithProgress: sawProgressSinceFailure ? Math.max(0, callIdx - Math.max(lastFailureCall, opts.anchorCall)) : 0,
		successfulEdits,
		testRuns,
		lastPromptTokens: lastPrompt,
		lastOutputTokens: lastOut,
		newTokensSinceLastCall: lastOut + tokensAfterLast,
		avgOutputTokens: recentOut.length ? Math.round(recentOut.reduce((a, b) => a + b, 0) / recentOut.length) : 1500,
		secondsSinceLastCall: lastEnd === null ? null : Math.max(0, (opts.now - lastEnd) / 1000),
		spentUsd: spent,
		recentLatenciesSec: latencies.slice(-3),
		floorHaystack: [task, ...argTexts].join("\n"),
	};
}
