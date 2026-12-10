// Requirement 9 probe: does a model change made DURING an agent run take effect
// at the next LLM call? Starts on PROBE_FROM, calls pi.setModel(PROBE_TO) from
// tool_execution_end (after the first tool call, before the next request of the
// same run), and logs which physical model answered every request.
import { appendFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	const out = process.env.PROBE_LOG ?? "/tmp/midrun-probe.jsonl";
	const log = (o: Record<string, unknown>) => appendFileSync(out, JSON.stringify({ ts: new Date().toISOString(), ...o }) + "\n");
	let switched = false;
	pi.on("agent_start", (_e, ctx) => log({ ev: "agent_start", selected: `${ctx.model?.provider}/${ctx.model?.id}` }));
	pi.on("turn_start", (e, ctx) => log({ ev: "turn_start", turn: e.turnIndex, selected: `${ctx.model?.provider}/${ctx.model?.id}` }));
	pi.on("before_provider_request", (e, ctx) => { log({ ev: "request", payload_model: (e.payload as { model?: string })?.model ?? null, selected: `${ctx.model?.provider}/${ctx.model?.id}` }); });
	pi.on("tool_execution_end", async (e, ctx) => {
		if (switched) return;
		switched = true;
		const spec = process.env.PROBE_TO ?? "nvidia/nvidia/nemotron-3-ultra-550b-a55b";
		const prov = spec.slice(0, spec.indexOf("/")), id = spec.slice(spec.indexOf("/") + 1);
		const target = ctx.modelRegistry.find(prov, id);
		const ok = target ? await pi.setModel(target) : false;
		log({ ev: "setModel", hook: "tool_execution_end", tool: e.toolName, ok, to: `${prov}/${id}`, agent_idle: ctx.isIdle() });
	});
	pi.on("message_end", (e) => {
		const m = e.message as { role: string; provider?: string; model?: string; stopReason?: string; usage?: { cacheRead: number; cacheWrite: number; input: number } };
		if (m.role === "assistant") log({ ev: "assistant", answered_by: `${m.provider}/${m.model}`, stop: m.stopReason, usage: m.usage && { input: m.usage.input, cacheRead: m.usage.cacheRead, cacheWrite: m.usage.cacheWrite } });
	});
	pi.on("agent_end", () => log({ ev: "agent_end" }));
}
