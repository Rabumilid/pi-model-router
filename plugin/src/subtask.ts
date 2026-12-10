// Level 2 routing: sub-tasks handed to a fresh context with a written spec.
//
// What the child receives: Pi's own system prompt, tool list and context files
// (AGENTS.md) for the same working directory, plus the written spec below - and
// nothing of the parent's conversation. Its cache starts cold, so choosing a
// different model here costs no cache rebuild beyond what any fresh context pays.
// The child runs with --no-extensions, so it cannot route or spawn sub-tasks
// itself. Started from Pi's subagent example (examples/extensions/subagent),
// reduced to one child per call and a structured spec.

export interface SubtaskSpec {
	goal: string;
	context: string;
	files?: string[];
	constraints?: string;
	acceptance?: string;
}

/** The spec is the child's whole view of the task: make it self-sufficient. */
export function renderSpec(s: SubtaskSpec): string {
	return [
		"You are doing one sub-task for a parent agent that is fixing a repository.",
		"You cannot see the parent's conversation. Everything you know is below.",
		"",
		`## Goal\n${s.goal.trim()}`,
		`## What the parent already knows\n${s.context.trim() || "(nothing beyond the goal)"}`,
		s.files?.length ? `## Files that matter\n${s.files.map((f) => `- ${f}`).join("\n")}` : "",
		s.constraints ? `## Constraints\n${s.constraints.trim()}` : "",
		`## Done when\n${(s.acceptance ?? "The goal is met and you have checked it.").trim()}`,
		"",
		"Work in the current directory. When done, reply with: what you changed (files), how you checked it, and anything the parent must still do.",
	].filter(Boolean).join("\n\n");
}

export interface ChildUsage {
	provider: string;
	model: string;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	costUsd: number;
	durationMs: number;
}

export interface ChildResult {
	finalText: string;
	usages: ChildUsage[];
	turns: number;
	toolCalls: number;
}

/** Parse `pi --mode json` output: assistant message_end events carry usage. */
export function parseChildOutput(stdout: string): ChildResult {
	const usages: ChildUsage[] = [];
	let finalText = "";
	let toolCalls = 0;
	for (const line of stdout.split("\n")) {
		let ev: { type?: string; message?: Record<string, unknown> };
		try { ev = JSON.parse(line); } catch { continue; }
		if (ev.type !== "message_end" || !ev.message || ev.message.role !== "assistant") continue;
		const m = ev.message as { provider: string; model: string; usage?: { input: number; output: number; cacheRead: number; cacheWrite: number; cost?: { total?: number } }; durationMs?: number; content?: { type: string; text?: string }[] };
		if (m.usage) usages.push({ provider: m.provider, model: m.model, input: m.usage.input, output: m.usage.output, cacheRead: m.usage.cacheRead, cacheWrite: m.usage.cacheWrite, costUsd: m.usage.cost?.total ?? 0, durationMs: m.durationMs ?? 0 });
		const text = (m.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n").trim();
		toolCalls += (m.content ?? []).filter((b) => b.type === "toolCall").length;
		if (text) finalText = text;
	}
	return { finalText, usages, turns: usages.length, toolCalls };
}

export function childArgs(model: string, effort: string): string[] {
	const slash = model.indexOf("/");
	return ["--print", "--mode", "json", "--no-session", "--no-extensions", "--provider", model.slice(0, slash), "--model", model.slice(slash + 1), "--thinking", effort];
}
