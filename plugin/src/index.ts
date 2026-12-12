// Copperline router: a Pi extension that routes each LLM call and each sub-task to
// a model and effort. Pi glue only; the logic lives in policy.ts, engines/,
// switchcost.ts and features.ts.
//
// Level 1 (between calls): a virtual model, <pinned provider>/copperline-router, whose
// route() Pi calls before EVERY request. route() returns the physical model and
// effort; Pi's own context management is untouched (no context/before_provider_request
// rewrites anywhere in this plugin).
// Level 2 (sub-tasks): the `delegate` tool runs a fresh Pi process on a written spec.
//
// Configuration (environment):
//   COPPERLINE_ENGINE      rules | llm | llm-judge  (default rules; any other name runs rules)
//   COPPERLINE_ROUTER      on | off               (off = pinned observer: logs, no routing)
//   COPPERLINE_POLICY      path to routing-policy.yaml
//   COPPERLINE_VIRTUAL_PROVIDER  provider the router model is listed under (default: the pinned model's provider)
//   COPPERLINE_TRACE_DIR   where decisions.jsonl / receipt.json go
//   COPPERLINE_CONFIG      run label (A..F) written into every record
//   COPPERLINE_TASK_ID     task label written into every record
//   COPPERLINE_JUDGE_MODEL decision model for the llm engine (default: the policy's judge_tier model)

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { VERSION, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { LlmJudgeEngine } from "./engines/llm.ts";
import { RulesEngine } from "./engines/rules.ts";
import { patchForeignFunctionCalls } from "./crossmodel.ts";
import { computeFeatures, taskTextOf, type Msg } from "./features.ts";
import { decide, lastingRefusal, loadPolicy, type Policy } from "./policy.ts";
import { priceFromCatalog, rateFor, writeRate, type CatalogModel } from "./prices.ts";
import { buildReceipt, explainDecision, receiptText } from "./receipt.ts";
import { childArgs, parseChildOutput, renderSpec, type SubtaskSpec } from "./subtask.ts";
import { estimateSwitch } from "./switchcost.ts";
import { SCHEMA, Tracer, checkEstimate, engineInputsOf, type ActualUsage, type DecisionRecord } from "./trace.ts";
import { TIERS, initialState, type Choice, type DecisionEngine, type Effort, type Price, type RouterState, type Tier } from "./types.ts";

export const PLUGIN_VERSION = "2.3.1";
// The router appears as a model of a provider so Pi (and Harbor, which forwards the key of
// the selected model's provider) treat it like any model. By default that is the pinned
// model's provider (read from the policy, so no model or provider name is hard-coded here);
// COPPERLINE_VIRTUAL_PROVIDER overrides it.
export const VIRTUAL_ID = "copperline-router";
const SYSTEM_PROMPT_TOKENS_EST = 6000; // Pi's prompt + tools for a fresh sub-task context (checked against usage)

const here = dirname(fileURLToPath(import.meta.url));
const env = (name: string): string | undefined => (process.env[name] && process.env[name]!.length ? process.env[name] : undefined);
const short = (m: string) => m.slice(m.indexOf("/") + 1);

function splitKey(key: string): [string, string] {
	const i = key.indexOf("/");
	return [key.slice(0, i), key.slice(i + 1)];
}

function normEffort(level: string | undefined, fallback: Effort): Effort {
	if (level === "low" || level === "medium" || level === "high") return level;
	if (level === "xhigh" || level === "max") return "high";
	if (level === "minimal" || level === "off") return "low";
	return fallback;
}

export default function copperlineRouter(pi: ExtensionAPI) {
	const policyPath = env("COPPERLINE_POLICY") ?? join(here, "..", "..", "policy", "routing-policy.yaml");
	const policy: Policy = loadPolicy(policyPath);
	const policySha = createHash("sha256").update(readFileSync(policyPath)).digest("hex").slice(0, 16);
	// An unknown name runs the rules engine and is recorded as "rules", so records never name an
	// engine that did not run (the requested name is kept in plugin_loaded as engine_requested).
	const engineRequested = env("COPPERLINE_ENGINE") ?? "rules";
	const engineName = ["rules", "llm", "llm-judge"].includes(engineRequested) ? engineRequested : "rules";
	const configLabel = env("COPPERLINE_CONFIG") ?? null;
	const taskId = env("COPPERLINE_TASK_ID") ?? null;
	const startOff = env("COPPERLINE_ROUTER") === "off";
	const VIRTUAL_PROVIDER = env("COPPERLINE_VIRTUAL_PROVIDER") ?? policy.pinned_model.slice(0, policy.pinned_model.indexOf("/"));
	let judgeCalls = 0;
	// Provider attempts, counted ONLY from Pi's after_provider_response (one event per HTTP
	// response, retried attempts included), never from message_end, so none is counted twice.
	const attempts = { total: 0, byStatus: {} as Record<string, number> };
	let lastHttpStatus: number | null = null;

	let tracer: Tracer | null = null;
	let sessionId = "unknown";
	let records: DecisionRecord[] = [];
	let pending: DecisionRecord | null = null;
	let compactedSinceLastCall = false;
	// Each model's last successful call in this task: when, and how big its prompt was. A model
	// switched back to within its cache lifetime still has that prefix cached (F-10).
	const lastCallByModel = new Map<string, { at: number; promptTokens: number }>();
	// Spend Pi's messages do not show: the llm-judge's calls and sub-task children. Added to the
	// session's spend for the cost ceiling (F-11).
	let sideSpentUsd = 0;
	const warmTokensFor = (ctx: ExtensionContext, modelKey: string, now: number): number => {
		const last = lastCallByModel.get(modelKey);
		if (!last) return 0;
		// Unpublished lifetime: assumed still cached, as in switchcost.ts (the record logs the assumption).
		const ttl = priceOf(ctx, modelKey).cache.lifetimeSec;
		return ttl === null || (now - last.at) / 1000 <= ttl ? last.promptTokens : 0;
	};
	let taskStartedAt: number | null = null;
	let routingOn = !startOff;
	let lastState: RouterState = initialState();
	// Lasting refusals seen at message_end (Pi does not retry them, so route() never sees them as a
	// retry). Merged into the state on the next route() call; agent_before_settle asks Pi to go on.
	const refusedTiers = new Set<Tier>();
	let refusalToResume: { tier: Tier; model: string; phrase: string } | null = null;
	let resumes = 0;
	// The choice that was refused, handed to the first route() of the resumed run: Pi passes no
	// `previous` after an errored call, and without it the move would be recorded as a first call.
	let resumeFrom: Choice | null = null;
	let subtaskCounter = 0;
	const prices = new Map<string, Price>();

	const tierModel = (t: Tier) => policy.tiers[t].model;

	function priceOf(ctx: ExtensionContext, key: string): Price {
		const hit = prices.get(key);
		if (hit) return hit;
		const [prov, id] = splitKey(key);
		const p = priceFromCatalog(ctx.modelRegistry.find(prov, id) as unknown as CatalogModel | undefined, key);
		prices.set(key, p);
		return p;
	}

	function findModel(ctx: ExtensionContext, key: string) {
		const [prov, id] = splitKey(key);
		const m = ctx.modelRegistry.find(prov, id);
		if (!m) throw new Error(`copperline-router: model ${key} is not in Pi's catalog (policy v${policy.version})`);
		return m;
	}

	function choiceOf(provider: string, id: string, thinking: string | undefined): Choice | null {
		const key = `${provider}/${id}`;
		const tier = TIERS.find((t) => tierModel(t) === key);
		return tier ? { tier, effort: normEffort(thinking, policy.tiers[tier].default_effort) } : null;
	}

	function makeEngine(ctx: ExtensionContext): DecisionEngine {
		if (engineName === "llm" || engineName === "llm-judge") {
			const judgeKey = env("COPPERLINE_JUDGE_MODEL") ?? tierModel(policy.judge_tier);
			return new LlmJudgeEngine(async (system, user, signal) => {
				const model = findModel(ctx, judgeKey);
				const t0 = performance.now();
				const msg = await ctx.modelRegistry.complete(model, { systemPrompt: system, messages: [{ role: "user", content: user, timestamp: Date.now() }] }, { maxTokens: 2048, signal } as never);
				// Every judge call is counted and logged, whether or not its answer can be used.
				judgeCalls += 1;
				const u = msg.usage;
				ensureTracer(ctx).event("judge_call", {
					n: judgeCalls, model: judgeKey, ms: Math.round(performance.now() - t0), stop_reason: msg.stopReason,
					input: u?.input ?? null, cache_read: u?.cacheRead ?? null, output: u?.output ?? null, cost_usd: u?.cost?.total ?? 0,
					error: msg.errorMessage ? String(msg.errorMessage).slice(0, 300) : null,
				});
				if (msg.stopReason === "error" || msg.stopReason === "aborted") throw new Error(msg.errorMessage ?? `judge ${msg.stopReason}`);
				const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("\n");
				return { text, costUsd: msg.usage?.cost?.total ?? 0 };
			}, judgeKey);
		}
		return new RulesEngine();
	}

	function ensureTracer(ctx: ExtensionContext): Tracer {
		if (tracer) return tracer;
		sessionId = ctx.sessionManager.getSessionId?.() ?? "unknown";
		const dir = env("COPPERLINE_TRACE_DIR") ?? join(homedir(), ".pi", "agent", "copperline-router", sessionId);
		tracer = new Tracer(dir);
		return tracer;
	}

	function actualOf(m: { provider: string; model: string; usage?: { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning?: number; cost?: { total?: number } }; durationMs?: number; stopReason?: string; thinkingLevel?: string; errorMessage?: string }): ActualUsage {
		const u = m.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
		return {
			provider: m.provider, model: m.model, input: u.input, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite,
			cachedInput: u.cacheRead ?? 0, raw: m.usage ? JSON.parse(JSON.stringify(m.usage)) as Record<string, unknown> : null,
			output: u.output, reasoning: u.reasoning, costUsd: u.cost?.total ?? 0, durationMs: m.durationMs ?? null,
			stopReason: m.stopReason ?? null, thinkingLevel: m.thinkingLevel ?? null,
			errorMessage: m.errorMessage ? m.errorMessage.slice(0, 500) : null,
		};
	}

	function inputSideFor(ctx: ExtensionContext, modelKey: string) {
		const p = priceOf(ctx, modelKey);
		return (cached: number, written: number, uncached: number) => {
			const r = rateFor(p, cached + written + uncached);
			return (cached * r.cacheRead + written * writeRate(r) + uncached * r.input) / 1e6;
		};
	}

	function commit(r: DecisionRecord) {
		records.push(r);
		tracer?.decision(r);
	}

	function flushPending(why: string) {
		if (!pending) return;
		pending.policy.because += ` [no usage reported: ${why}]`;
		commit(pending);
		pending = null;
	}

	/** Build a decision record from a policy decision (session level). */
	/** Pi's system prompt plus the active tools' declarations, in estimated tokens. The `context`
	 * event leaves system messages out, so on the first observed call this is the part of the
	 * prompt the messages do not show (FAILURES.md F-07). Best effort: 0 if Pi cannot say. */
	function systemPromptTokens(ctx: ExtensionContext): number {
		let chars = 0;
		try { chars += (ctx as { getSystemPrompt?: () => string }).getSystemPrompt?.()?.length ?? 0; } catch { /* not available */ }
		try {
			const active = new Set(pi.getActiveTools());
			const tools = pi.getAllTools().filter((t) => active.has(t.name)).map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
			chars += JSON.stringify(tools).length;
		} catch { /* not available */ }
		return Math.ceil(chars / 4);
	}

	function sessionRecord(ctx: ExtensionContext, args: {
		reason: string; mode: "routed" | "pinned"; callIndex: number; t0: number; now: number;
		features: ReturnType<typeof computeFeatures>; consulted: boolean; advice: DecisionRecord["engine"]["output"];
		d: ReturnType<typeof decide> | null; previous: Choice | null; chosen: Choice; chosenKey: string; rule?: string; because?: string;
		providerError?: string | null;
	}): DecisionRecord {
		const est = args.d?.estimate ?? null;
		const alternatives = args.previous
			? TIERS.filter((t) => t !== args.previous!.tier).map((t) => {
				const e = estimateSwitch({
					prefixTokens: args.features.lastPromptTokens, newTokens: args.features.newTokensSinceLastCall,
					expectedOutputTokens: args.features.avgOutputTokens, secondsSinceLastCall: args.features.secondsSinceLastCall,
					compactedSinceLastCall: compactedSinceLastCall,
					from: { price: priceOf(ctx, tierModel(args.previous!.tier)), effort: args.previous!.effort },
					to: { price: priceOf(ctx, tierModel(t)), effort: policy.tiers[t].default_effort }, effortChanging: false,
					toWarmTokens: warmTokensFor(ctx, tierModel(t), args.now),
				});
				return { model: tierModel(t), first_call_usd: e.switchTo?.cost.usd ?? 0, payback_calls: e.paybackCalls };
			})
			: [];
		return {
			schema: SCHEMA,
			id: `${sessionId}:${args.callIndex}`,
			ts: new Date(args.now).toISOString(),
			config: configLabel,
			task_id: taskId,
			session_id: sessionId,
			plugin_version: PLUGIN_VERSION,
			policy_version: policy.version,
			level: "session",
			call_index: args.callIndex,
			reason: args.reason,
			mode: args.mode,
			engine: { name: engineName, consulted: args.consulted, inputs: engineInputsOf(args.features), output: args.advice },
			policy: {
				rule: args.rule ?? args.d?.rule ?? "unknown", because: args.because ?? args.d?.because ?? "",
				floor: args.d?.floor ?? null, blocked_by: args.d?.blockedBy ?? null, proposed: args.d?.proposed ?? null,
				provider_error: args.providerError ? args.providerError.slice(0, 500) : null,
			},
			previous: args.previous ? { ...args.previous, model: tierModel(args.previous.tier) } : null,
			chosen: { ...args.chosen, model: args.chosenKey },
			switched_model: !!args.previous && args.previous.tier !== args.chosen.tier,
			changed_effort: !!args.previous && args.previous.tier === args.chosen.tier && args.previous.effort !== args.chosen.effort,
			estimate: est,
			alternatives,
			decide_ms: performance.now() - args.t0,
			actual: null,
			estimate_check: null,
			outcome: null,
		};
	}

	// ---------------------------------------------------------------- level 1
	pi.registerVirtualModel<RouterState>({
		provider: VIRTUAL_PROVIDER,
		id: VIRTUAL_ID,
		name: "Copperline router (auto)",
		thinkingLevels: ["medium"],
		contextWindow: 1_000_000,
		maxTokens: 128_000,
		async route(request, ctx) {
			const t0 = performance.now();
			ensureTracer(ctx);
			flushPending("superseded by a new request");
			const now = Date.now();
			if (taskStartedAt === null) taskStartedAt = now;

			if (request.reason === "direct") {
				// Outside the agent loop (e.g. compaction summary). No state, no usage event.
				const t = policy.direct_requests_tier;
				const choice = { tier: t, effort: policy.tiers[t].default_effort };
				ensureTracer(ctx).event("direct_request", { tier: t, model: tierModel(t), rule: "direct" });
				return { model: findModel(ctx, tierModel(t)), thinkingLevel: choice.effort };
			}

			const st: RouterState = { ...initialState(), ...((request.state as RouterState | undefined) ?? {}) };
			if (refusedTiers.size) st.unavailableTiers = [...new Set([...(st.unavailableTiers ?? []), ...refusedTiers])];
			const messages = request.messages as unknown as Msg[];
			const features = computeFeatures(messages, { anchorCall: st.anchorCall, now });
			features.spentUsd += sideSpentUsd;
			const src = request.reason === "retry" ? (request.failed ?? request.previous) : request.previous;
			const previous = src ? choiceOf(src.model.provider, src.model.id, src.thinkingLevel) : resumeFrom;
			resumeFrom = null;
			const compacted = compactedSinceLastCall;
			const estimate = (from: Choice | null, to: Choice) => estimateSwitch({
				prefixTokens: features.lastPromptTokens,
				newTokens: features.newTokensSinceLastCall,
				expectedOutputTokens: features.avgOutputTokens,
				secondsSinceLastCall: features.secondsSinceLastCall,
				compactedSinceLastCall: compacted,
				from: from ? { price: priceOf(ctx, tierModel(from.tier)), effort: from.effort } : null,
				to: { price: priceOf(ctx, tierModel(to.tier)), effort: to.effort },
				effortChanging: !!from && from.tier === to.tier && from.effort !== to.effort,
				toWarmTokens: warmTokensFor(ctx, tierModel(to.tier), now),
			});
			const cold =!previous || !estimate(previous, previous).cacheWarm;
			const every = policy.no_switch.ask_engine_every_calls;
			const consult = !previous || request.reason === "user" || cold || (every > 0 && features.calls > 0 && features.calls % every === 0);
			const advice = consult
				? await makeEngine(ctx).suggest({ taskText: taskTextOf(messages), features, current: previous, reason: request.reason, level: "session" })
				: null;
			sideSpentUsd += advice?.costUsd ?? 0;
			const providerError = request.reason === "retry" ? ((request.failed?.message as { errorMessage?: string } | undefined)?.errorMessage ?? null) : null;
			const providerStatus = request.reason === "retry" ? lastHttpStatus : null;
			lastHttpStatus = null;
			const d = decide(policy, { reason: request.reason, level: "session", previous, advice, features, state: st, estimate, providerError, providerStatus });
			const chosenKey = tierModel(d.choice.tier);
			const newState: RouterState = { ...st, ...d.stateUpdate };
			lastState = newState;
			compactedSinceLastCall = false;

			pending = sessionRecord(ctx, {
				reason: request.reason, mode: "routed", callIndex: features.calls + 1, t0, now, features,
				consulted: consult, advice, d, previous, chosen: d.choice, chosenKey, providerError,
			});
			if (ctx.hasUI) ctx.ui.setStatus("copperline", `route ${short(chosenKey)}/${d.choice.effort} · ${d.rule}`);
			const changed = !request.state || JSON.stringify(newState) !== JSON.stringify(st);
			return { model: findModel(ctx, chosenKey), thinkingLevel: d.choice.effort, state: changed ? newState : undefined };
		},
	});

	const virtualSelected = (ctx: ExtensionContext) => ctx.model?.provider === VIRTUAL_PROVIDER && ctx.model?.id === VIRTUAL_ID;

	// Pinned observer: when a physical model is selected (configs A/B, or /route off),
	// record each call with the same schema so receipts and replays work the same way.
	// This handler only reads; it returns nothing, so the context is not changed.
	pi.on("context", (event, ctx) => {
		if (virtualSelected(ctx) || !ctx.model) return;
		ensureTracer(ctx);
		flushPending("superseded by a new request");
		const t0 = performance.now();
		const now = Date.now();
		if (taskStartedAt === null) taskStartedAt = now;
		const messages = event.messages as unknown as Msg[];
		const features = computeFeatures(messages, { anchorCall: 0, now });
		// `context` has no system messages: add the prompt and tools on the first call (F-07).
		if (!features.calls) features.newTokensSinceLastCall += systemPromptTokens(ctx);
		const key = `${ctx.model.provider}/${ctx.model.id}`;
		const tier = TIERS.find((t) => tierModel(t) === key) ?? "strong";
		const effort = normEffort(ctx.thinkingLevel, policy.pinned_effort);
		const current: Choice = { tier, effort };
		const est = estimateSwitch({
			prefixTokens: features.lastPromptTokens, newTokens: features.newTokensSinceLastCall,
			expectedOutputTokens: features.avgOutputTokens, secondsSinceLastCall: features.secondsSinceLastCall,
			compactedSinceLastCall, from: features.calls ? { price: priceOf(ctx, key), effort } : null,
			to: { price: priceOf(ctx, key), effort }, effortChanging: false,
		});
		compactedSinceLastCall = false;
		const r = sessionRecord(ctx, {
			reason: features.calls ? "continuation" : "user", mode: "pinned", callIndex: features.calls + 1, t0, now, features,
			consulted: false, advice: null, d: null, previous: features.calls ? current : null, chosen: current, chosenKey: key,
			rule: "routing_off:pinned", because: `routing is off; Pi is pinned to ${short(key)} at ${effort} effort`,
		});
		r.estimate = est;
		pending = r;
	});

	pi.on("message_end", (event, ctx) => {
		const m = event.message as unknown as Parameters<typeof actualOf>[0] & { role: string };
		if (m.role !== "assistant" || !pending) return;
		const a = actualOf(m);
		pending.actual = a;
		if (a.stopReason === "error" && pending.mode === "routed") {
			const phrase = lastingRefusal(policy, (m as { errorMessage?: string }).errorMessage);
			const tier = TIERS.find((t) => tierModel(t) === `${a.provider}/${a.model}`);
			if (phrase && tier) {
				refusedTiers.add(tier);
				refusalToResume = { tier, model: `${a.provider}/${a.model}`, phrase };
			}
		}
		// Pi 1.8.0's Google adapter never calls onResponse, so a successful Gemini call fires no
		// after_provider_response (KNOWN_GAPS.md). Count that one attempt as inferred, under its own
		// label, so receipts show it was not observed.
		if (a.stopReason !== "error" && a.stopReason !== "aborted" && !(pending.attempts ?? []).some((st) => st >= 200 && st < 300)) {
			attempts.total += 1;
			attempts.byStatus["200_inferred"] = (attempts.byStatus["200_inferred"] ?? 0) + 1;
		}
		if (a.stopReason !== "error" && a.stopReason !== "aborted") {
			lastCallByModel.set(`${a.provider}/${a.model}`, { at: Date.now(), promptTokens: a.input + a.cacheRead + a.cacheWrite });
		}
		pending.estimate_check = checkEstimate(pending.estimate, `${a.provider}/${a.model}`, a, inputSideFor(ctx, `${a.provider}/${a.model}`));
		commit(pending);
		pending = null;
	});

	// One event per HTTP response from a provider, including each retried attempt (Pi extensions:
	// "one request can fire it more than once"). The plugin never retries; Pi does.
	pi.on("after_provider_response", (event, ctx) => {
		attempts.total += 1;
		const k = String(event.status);
		attempts.byStatus[k] = (attempts.byStatus[k] ?? 0) + 1;
		lastHttpStatus = event.status;
		if (pending) (pending.attempts ??= []).push(event.status);
		if (event.status >= 400) ensureTracer(ctx).event("provider_response", { attempt: attempts.total, status: event.status });
	});

	// Gemini refuses a history whose function calls carry no thought signature, and Pi strips the
	// signatures of tool calls another model made: without this, every switch from Nemotron to Hydrogen
	// ends the session on a 400 (crossmodel.ts). Only Gemini-shaped payloads with such turns change.
	pi.on("before_provider_request", (event, ctx) => {
		const fixed = patchForeignFunctionCalls(event.payload);
		if (!fixed) return undefined;
		ensureTracer(ctx).event("signature_patch", { turns: fixed.patched, signature: "skip_thought_signature_validator" });
		return fixed.payload;
	});

	// Compaction rewrites the prefix: the next call is a cache miss whatever the model.
	pi.on("session_compact", (event, ctx) => {
		compactedSinceLastCall = true;
		lastCallByModel.clear(); // the old prefix is gone for every model
		ensureTracer(ctx).event("compaction", { reason: event.reason, treated_as: "cache reset", will_retry: event.willRetry });
	});

	pi.on("model_select", (event, ctx) => {
		ensureTracer(ctx).event("model_select", {
			to: `${event.model.provider}/${event.model.id}`,
			from: event.previousModel ? `${event.previousModel.provider}/${event.previousModel.id}` : null,
			source: event.source,
		});
	});

	pi.on("session_start", async (event, ctx) => {
		const t = ensureTracer(ctx);
		records = [];
		t.event("plugin_loaded", {
			plugin: "copperline-router", plugin_version: PLUGIN_VERSION, engine_requested: engineRequested, pi_version: VERSION, node: process.version,
			policy_version: policy.version, policy_sha256_16: policySha, policy_path: policyPath, engine: engineName,
			routing: routingOn ? "on" : "off", selected_model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null,
			config: configLabel, task_id: taskId, harbor: env("COPPERLINE_HARBOR") ?? null, session_reason: event.reason, cwd: ctx.cwd,
		});
		if (startOff && virtualSelected(ctx)) {
			const ok = await pi.setModel(findModel(ctx, policy.pinned_model));
			if (ok) pi.setThinkingLevel(policy.pinned_effort);
			else {
				// The pin failed, so the router model stays selected and route() decides every call:
				// say "on", not the "off" that was asked for.
				routingOn = true;
				t.event("routing_off", { pinned_model: policy.pinned_model, pinned_effort: policy.pinned_effort, ok, routing: "on", at: "start" });
				process.stderr.write(`copperline-router: COPPERLINE_ROUTER=off, but ${policy.pinned_model} could not be pinned (no credentials); routing stays ON\n`);
			}
		}
	});

	// A lasting refusal ends the run: Pi does not retry quota or billing errors. Ask for one more
	// run; the next route() avoids the refused tier (policy section 9, resume_after_lasting_refusal).
	pi.on("agent_before_settle", (event, ctx) => {
		const r = refusalToResume;
		refusalToResume = null;
		if (!r || !virtualSelected(ctx)) return undefined;
		const max = policy.provider_errors.resume_after_lasting_refusal ?? 0;
		const t = ensureTracer(ctx);
		if (resumes >= max) {
			t.event("failover_continue", { refused_tier: r.tier, model: r.model, phrase: r.phrase, resumed: false, why: `limit ${max} reached` });
			return undefined;
		}
		resumes += 1;
		resumeFrom = { tier: r.tier, effort: lastState.choice?.tier === r.tier ? lastState.choice.effort : policy.tiers[r.tier].default_effort };
		t.event("failover_continue", { refused_tier: r.tier, model: r.model, phrase: r.phrase, resumed: true, resume: resumes, of: max });
		return {
			entries: [...event.entries, {
				type: "custom_message", customType: "copperline-failover", display: false,
				content: `The model provider refused the last request ("${r.phrase}"); the router has moved to another model. Continue the task from where you left off.`,
			}],
			continue: true,
		};
	});

	pi.on("agent_settled", (_event, ctx) => {
		flushPending("run ended");
		const t = ensureTracer(ctx);
		const receipt = currentReceipt(ctx);
		t.file("receipt.json", JSON.stringify(receipt, null, 2) + "\n");
		t.file("receipt.txt", receiptText(receipt) + "\n");
		t.file("route.txt", records.map(explainDecision).join("\n") + "\n");
		if (ctx.hasUI) ctx.ui.notify(receiptText(receipt), "info");
		else process.stderr.write(receiptText(receipt) + "\n");
	});

	function currentReceipt(ctx: ExtensionContext) {
		return buildReceipt(records, {
			config: configLabel, taskId, policyVersion: policy.version, engine: engineName, routing: routingOn ? "on" : "off", judgeCalls, providerAttempts: attempts,
			pinnedPrice: priceOf(ctx, policy.pinned_model),
			prices: (k) => { try { return priceOf(ctx, k); } catch { return null; } },
			startedAt: taskStartedAt, endedAt: Date.now(),
		});
	}

	// ---------------------------------------------------------------- /route
	pi.registerCommand("route", {
		description: "Explain recent routing decisions. /route off | on | receipt | policy",
		getArgumentCompletions: (prefix: string) => ["off", "on", "receipt", "policy"].filter((x) => x.startsWith(prefix)).map((x) => ({ value: x, label: x })),
		handler: async (args, ctx) => {
			const a = args.trim().toLowerCase();
			ensureTracer(ctx);
			if (a === "off") {
				// pi.setModel returns false without credentials for the model's provider (Pi extensions).
				// Only a pin that happened turns routing off; otherwise the router stays selected and
				// keeps routing, and every record and the receipt must say so.
				const ok = await pi.setModel(findModel(ctx, policy.pinned_model));
				if (ok) {
					pi.setThinkingLevel(policy.pinned_effort);
					routingOn = false;
				}
				tracer!.event("routing_off", { pinned_model: policy.pinned_model, pinned_effort: policy.pinned_effort, ok, routing: routingOn ? "on" : "off" });
				ctx.ui.notify(ok
					? `Routing is OFF. Pi is pinned to ${policy.pinned_model} at ${policy.pinned_effort} effort. Turn it back on with /route on.`
					: `Routing is still ON: could not pin ${policy.pinned_model} (Pi has no credentials for it). Nothing changed.`, ok ? "info" : "error");
				return;
			}
			if (a === "on") {
				const v = ctx.modelRegistry.find(VIRTUAL_PROVIDER, VIRTUAL_ID);
				const ok = v ? await pi.setModel(v) : false;
				routingOn = ok;
				tracer!.event("routing_on", { ok });
				ctx.ui.notify(ok ? `Routing is ON (${VIRTUAL_PROVIDER}/${VIRTUAL_ID}).` : "Could not select the router model.", ok ? "info" : "error");
				return;
			}
			if (a === "receipt") { ctx.ui.notify(receiptText(currentReceipt(ctx)), "info"); return; }
			if (a === "policy") {
				ctx.ui.notify([
					`Policy v${policy.version} (${policyPath})`,
					`tiers: ${TIERS.map((t) => `${t}=${short(tierModel(t))}`).join(", ")}`,
					`pinned when off: ${policy.pinned_model} @ ${policy.pinned_effort}`,
					`floors: ${policy.floors.map((f) => `${f.name}>=${f.min_tier}`).join(", ")}`,
					`cost ceiling $${policy.cost_ceiling_per_task_usd}/task, latency target ${policy.latency_target_per_call_seconds}s/call, engine ${engineName}`,
				].join("\n"), "info");
				return;
			}
			const last = records.slice(-5);
			ctx.ui.notify(last.length ? last.map(explainDecision).join("\n\n") : "No routing decisions yet in this session.", "info");
		},
	});

	// ---------------------------------------------------------------- level 2
	if (!startOff) {
		pi.registerTool({
			name: "delegate",
			label: "Delegate sub-task",
			description: "Hand a self-contained sub-task to a fresh agent in a separate context. The routing policy picks its model. It cannot see this conversation: the spec must contain every fact it needs.",
			promptSnippet: "Hand a self-contained sub-task to a fresh agent with a written spec",
			promptGuidelines: [
				"Use delegate only for self-contained work that a written spec fully describes (for example: write a regression test for a described behaviour, or find every caller of a function). The delegate cannot see this conversation, so put the facts it needs in the spec.",
			],
			parameters: Type.Object({
				goal: Type.String({ description: "What the sub-task must achieve, in one or two sentences." }),
				context: Type.String({ description: "Everything the parent already knows that the sub-agent needs: relevant findings, file locations, commands that work." }),
				files: Type.Optional(Type.Array(Type.String(), { description: "Files the sub-task should read or change." })),
				constraints: Type.Optional(Type.String({ description: "What it must not do." })),
				acceptance: Type.Optional(Type.String({ description: "How to check it is done, e.g. a test command." })),
			}),
			async execute(_toolCallId, params, signal, _onUpdate, ctx) {
				const t0 = performance.now();
				ensureTracer(ctx);
				const spec = renderSpec(params as SubtaskSpec);
				const now = Date.now();
				const features = computeFeatures([{ role: "user", content: spec }], { anchorCall: 0, now });
				subtaskCounter += 1;
				let advice: DecisionRecord["engine"]["output"] = null;
				let choice: Choice;
				let rule: string;
				let because: string;
				let d: ReturnType<typeof decide> | null = null;
				const estimate = (_from: Choice | null, to: Choice) => estimateSwitch({
					prefixTokens: 0, newTokens: Math.ceil(spec.length / 4) + SYSTEM_PROMPT_TOKENS_EST, expectedOutputTokens: 1500,
					secondsSinceLastCall: null, compactedSinceLastCall: false, from: null,
					to: { price: priceOf(ctx, tierModel(to.tier)), effort: to.effort }, effortChanging: false,
				});
				if (!routingOn) {
					const t = TIERS.find((x) => tierModel(x) === policy.pinned_model) ?? "strong";
					choice = { tier: t, effort: policy.pinned_effort };
					rule = "routing_off:pinned";
					because = "routing is off, so the sub-task uses the pinned model";
				} else {
					advice = await makeEngine(ctx).suggest({ taskText: spec, features, current: null, reason: "subtask", level: "subtask" });
					d = decide(policy, { reason: "subtask", level: "subtask", previous: null, advice, features, state: { ...initialState(), floorName: lastState.floorName, floorTier: lastState.floorTier, floorEffort: lastState.floorEffort, unavailableTiers: lastState.unavailableTiers ?? [] }, estimate });
					choice = d.choice; rule = d.rule; because = d.because;
					sideSpentUsd += advice?.costUsd ?? 0;
				}
				// The decision ends here; the child's run time is not decision time.
				const decideMs = performance.now() - t0;
				const modelKey = tierModel(choice.tier);
				const piBin = env("COPPERLINE_PI_BIN");
				const [cmd, pre] = piBin ? [piBin, [] as string[]] : [process.execPath, [process.argv[1]!]];
				const res = await pi.exec(cmd, [...pre, ...childArgs(modelKey, choice.effort), spec], { cwd: ctx.cwd, signal, timeout: 20 * 60 * 1000 });
				const out = parseChildOutput(res.stdout);
				const sum = out.usages.reduce((s, u) => ({ input: s.input + u.input, output: s.output + u.output, cacheRead: s.cacheRead + u.cacheRead, cacheWrite: s.cacheWrite + u.cacheWrite, cost: s.cost + u.costUsd, ms: s.ms + u.durationMs }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, ms: 0 });
				sideSpentUsd += sum.cost;
				for (const u of out.usages) {
					pi.appendUsage({ kind: "subagent", provider: u.provider, model: u.model, note: `copperline-subtask-${subtaskCounter}`, usage: { input: u.input, output: u.output, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite, totalTokens: u.input + u.output + u.cacheRead + u.cacheWrite, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: u.costUsd } } } as never);
				}
				const [prov, id] = splitKey(modelKey);
				const actual: ActualUsage = { provider: prov, model: id, input: sum.input, cacheRead: sum.cacheRead, cacheWrite: sum.cacheWrite, cachedInput: sum.cacheRead, raw: null, output: sum.output, costUsd: sum.cost, durationMs: sum.ms, stopReason: res.code === 0 ? "stop" : `exit ${res.code}`, thinkingLevel: choice.effort };
				const est = d?.estimate ?? estimate(null, choice);
				const r: DecisionRecord = {
					schema: SCHEMA, id: `${sessionId}:subtask-${subtaskCounter}`, ts: new Date(now).toISOString(), config: configLabel, task_id: taskId,
					session_id: sessionId, plugin_version: PLUGIN_VERSION, policy_version: policy.version, level: "subtask", call_index: subtaskCounter,
					reason: "subtask", mode: routingOn ? "routed" : "pinned",
					engine: { name: engineName, consulted: !!advice, inputs: engineInputsOf(features), output: advice },
					policy: { rule, because, floor: d?.floor ?? null, blocked_by: null, proposed: d?.proposed ?? null },
					previous: null, chosen: { ...choice, model: modelKey }, switched_model: false, changed_effort: false,
					estimate: est, alternatives: [], decide_ms: decideMs, actual, estimate_check: null,
					subtask: { spec_chars: spec.length, turns: out.turns, tool_calls: out.toolCalls, exit_code: res.code, summary: out.finalText.slice(0, 500) },
					outcome: null,
				};
				commit(r);
				return {
					content: [{ type: "text" as const, text: `Sub-task ran on ${modelKey} at ${choice.effort} effort (${out.turns} model calls, $${sum.cost.toFixed(4)}, rule ${rule}).\n\n${out.finalText || res.stderr.slice(-2000) || "(no answer)"}` }],
					details: { model: modelKey, effort: choice.effort, rule, costUsd: sum.cost, turns: out.turns, exitCode: res.code },
				};
			},
		});
	}
}
