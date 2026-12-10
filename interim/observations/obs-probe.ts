// Observation probe for O1-O3 (interim/observations/README.md). Logs, one JSON line each, what
// Pi did, never what we expected. Uses only the extension API in Pi 1.8.0's docs/extensions.md:
// before_agent_start (systemPrompt), before_provider_request, after_provider_response,
// message_end, tool_execution_end, model_select, thinking_level_select, session_compact,
// session_compact_failed, pi.setModel (returns false without auth), pi.setThinkingLevel,
// pi.getThinkingLevel, ctx.modelRegistry.find, ctx.compact, ctx.model, ctx.thinkingLevel.
//
// Settings (environment):
//   OBS_LOG                  output JSONL (default /out/probe.jsonl)
//   OBS_PREFIX_FILE          text appended to the system prompt, the same on every run (O2, O3)
//   OBS_SWITCH_TO            provider/model to pi.setModel() to ...
//   OBS_SWITCH_AFTER_TOOLS   ... after this many finished tool calls (O1, O2)
//   OBS_EFFORT_AFTER_SWITCH  thinking level to set right after the switch (O1)
//   OBS_COMPACT_AFTER_TOOLS  call ctx.compact() after this many finished tool calls (O3)
// The payload is never logged whole (it holds the prompt): only its model and top-level keys.
import { appendFileSync, readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	const out = process.env.OBS_LOG ?? "/out/probe.jsonl";
	const log = (o: Record<string, unknown>) => appendFileSync(out, JSON.stringify({ ts: new Date().toISOString(), ...o }) + "\n");
	const num = (k: string) => (process.env[k] ? Number(process.env[k]) : null);
	const switchAfter = num("OBS_SWITCH_AFTER_TOOLS");
	const compactAfter = num("OBS_COMPACT_AFTER_TOOLS");
	const prefix = process.env.OBS_PREFIX_FILE ? readFileSync(process.env.OBS_PREFIX_FILE, "utf8") : null;
	let tools = 0;
	let request = 0;

	pi.on("before_agent_start", (event, ctx) => {
		log({ ev: "agent_start", selected: `${ctx.model?.provider}/${ctx.model?.id}`, thinking: ctx.thinkingLevel, prefix_chars: prefix?.length ?? 0 });
		if (prefix) return { systemPrompt: `${event.systemPrompt}\n\n${prefix}` };
	});

	pi.on("before_provider_request", (e, ctx) => {
		request += 1;
		const p = (e.payload ?? {}) as Record<string, unknown>;
		log({ ev: "request", n: request, selected: `${ctx.model?.provider}/${ctx.model?.id}`, thinking: ctx.thinkingLevel, payload_model: p.model ?? null, payload_keys: Object.keys(p).sort() });
	});

	pi.on("after_provider_response", (e) => log({ ev: "response", n: request, status: e.status }));

	pi.on("message_end", (e) => {
		const m = e.message as { role: string; provider?: string; model?: string; thinkingLevel?: string; stopReason?: string; errorMessage?: string; usage?: unknown };
		if (m.role !== "assistant") return;
		log({ ev: "assistant", answered_by: `${m.provider}/${m.model}`, thinking: m.thinkingLevel ?? null, stop: m.stopReason ?? null, error: m.errorMessage?.slice(0, 300) ?? null, usage: m.usage ?? null });
	});

	pi.on("tool_execution_end", async (e, ctx) => {
		tools += 1;
		log({ ev: "tool_end", n: tools, tool: e.toolName });
		if (switchAfter !== null && tools === switchAfter && process.env.OBS_SWITCH_TO) {
			const spec = process.env.OBS_SWITCH_TO;
			const prov = spec.slice(0, spec.indexOf("/")), id = spec.slice(spec.indexOf("/") + 1);
			const target = ctx.modelRegistry.find(prov, id);
			const ok = target ? await pi.setModel(target) : null;
			log({ ev: "setModel", to: spec, found_in_registry: !!target, returned: ok, selected_after: `${ctx.model?.provider}/${ctx.model?.id}` });
			const level = process.env.OBS_EFFORT_AFTER_SWITCH;
			if (level) {
				pi.setThinkingLevel(level as Parameters<typeof pi.setThinkingLevel>[0]);
				log({ ev: "setThinkingLevel", asked: level, got: pi.getThinkingLevel() });
			}
		}
		if (compactAfter !== null && tools === compactAfter) {
			log({ ev: "compact_requested" });
			ctx.compact({
				onComplete: () => log({ ev: "compact_complete" }),
				onError: (err) => log({ ev: "compact_error", message: String((err as Error)?.message ?? err).slice(0, 300) }),
			});
		}
	});

	pi.on("model_select", (e) => log({ ev: "model_select", to: `${e.model.provider}/${e.model.id}`, source: e.source }));
	pi.on("thinking_level_select", (e) => log({ ev: "thinking_level_select", event: e as unknown as Record<string, unknown> }));
	pi.on("session_compact", (e) => log({ ev: "session_compact", reason: e.reason, will_retry: e.willRetry }));
	pi.on("session_compact_failed", (e) => log({ ev: "session_compact_failed", reason: e.reason, error: e.errorMessage ?? null, aborted: e.aborted }));
	pi.on("agent_end", () => log({ ev: "agent_end" }));
}
