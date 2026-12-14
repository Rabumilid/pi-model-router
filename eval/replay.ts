/**
 * Replay recorded routed runs under a policy file: what would this policy have decided,
 * call by call, on the runs we already have?
 *
 *   node eval/replay.ts --policy policy/routing-policy.yaml                    # fidelity check
 *   node eval/replay.ts --policy <candidate.yaml> --out eval/replay/<name>     # a change
 *       [--split tuning] [--configs D,E] [--verbose]
 *       [--price <provider/model>=<input>,<cachedInput>,<output>]   # reprice one model ($/1M), repeatable
 *
 * For every counted trial of a routed configuration in runs/ the tool rebuilds, from Pi's own
 * saved session (agent/pi/sessions/*.jsonl), the message list the router saw before each model
 * call, and runs the plugin's own code on it: computeFeatures() with the replay's anchor,
 * the rules engine (recomputed) or the llm-judge's recorded answer, the switch-cost estimate, and
 * decide() with the given policy. Nothing is sent to any model; no keys are needed.
 *
 * What a replay can and cannot know (REPLAY.md says the same):
 *  - The transcript after a changed decision is the recorded one. A different model would have
 *    written different code; features after the first change are the recorded path's.
 *  - Costs are modelled: each call's recorded prompt and output token counts, priced at the model
 *    the replay chose, with the part that model still has cached (its own last call within its
 *    cache lifetime) read from cache and the rest written. The recorded path is priced by the
 *    same model, so the two are comparable; the model's error against what was paid is shown.
 *  - A call the recording sent to a tier that refused it (stopReason error) and the replay sends
 *    elsewhere is assumed to succeed on the first try, with the usage of the recorded retry.
 *    A call the replay moves onto the cheap tier could have been refused; such calls are counted.
 *  - The llm-judge's answers exist only where it was asked during the run. Where the replay would
 *    ask and the run did not, the replay has no advice (counted as "advice missing").
 */

import { readdirSync, readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy, decide, type Policy } from "../plugin/src/policy.ts";
import { computeFeatures, taskTextOf, type Msg } from "../plugin/src/features.ts";
import { estimateSwitch, callCost } from "../plugin/src/switchcost.ts";
import { POOL_PRICES } from "../plugin/src/prices.ts";
import { RulesEngine } from "../plugin/src/engines/rules.ts";
import { initialState, type Choice, type EngineAdvice, type Price, type RouterState, type SessionFeatures } from "../plugin/src/types.ts";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = /^(tuning|heldout|shared)-([A-Z][0-9]?)-(.+?)(-fill\d+)?$/;

// ------------------------------------------------------------------ arguments
const argv = process.argv.slice(2);
const arg = (k: string, d?: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const policyPath = arg("policy");
if (!policyPath) { console.error("usage: node eval/replay.ts --policy <yaml> [--split tuning] [--configs D,E] [--out dir] [--verbose]"); process.exit(2); }
const split = arg("split", "tuning")!;
const configs = new Set(arg("configs", "D,E")!.split(","));
const outDir = arg("out");
const verbose = argv.includes("--verbose");
// --price overrides a reference price for the whole replay (decisions and costs), e.g. to see what
// the policy would have decided had Nemotron not been priced at $0 during the runs (KNOWN_GAPS).
const priceOverrides: string[] = [];
argv.forEach((v, i) => { if (v === "--price" && argv[i + 1]) priceOverrides.push(argv[i + 1]); });
for (const o of priceOverrides) {
	const [model, nums] = o.split("=");
	const [input, cacheRead, output] = (nums ?? "").split(",").map(Number);
	if (!POOL_PRICES[model] || [input, cacheRead, output].some((n) => !Number.isFinite(n))) {
		console.error(`bad --price ${o}: want <pool model>=<input>,<cachedInput>,<output>`); process.exit(2);
	}
	POOL_PRICES[model] = { ...POOL_PRICES[model], input, cacheRead, output, source: `replay override ${o}` };
	console.error(`price override: ${model} in $${input} cached $${cacheRead} out $${output} per 1M`);
}
const pol: Policy = loadPolicy(resolve(policyPath));

// ------------------------------------------------------------------ helpers
type Rec = any; // copperline-router/decision/v1 (plugin/src/trace.ts)
type Usage = { provider: string; model: string; input: number; cacheRead: number; cacheWrite: number; output: number; costUsd: number; durationMs: number; stopReason: string; errorMessage: string | null };

const priceCache = new Map<string, Price>();
function priceOf(key: string): Price {
	const hit = priceCache.get(key);
	if (hit) return hit;
	const fb = POOL_PRICES[key];
	if (!fb) throw new Error(`no price for ${key} (add it to plugin/src/prices.ts POOL_PRICES)`);
	const p = { model: key, ...fb } as Price;
	priceCache.set(key, p);
	return p;
}
const tierModel = (p: Policy, t: Choice["tier"]) => p.tiers[t].model;
type LastCalls = Map<string, { at: number; promptTokens: number }>;
function warmTokens(last: LastCalls, key: string, now: number): number {
	const l = last.get(key);
	if (!l) return 0;
	const ttl = priceOf(key).cache.lifetimeSec; // null = not published: assumed warm, as in switchcost.ts
	return ttl === null || (now - l.at) / 1000 <= ttl ? l.promptTokens : 0;
}
const promptOf = (u: Usage) => u.input + u.cacheRead + u.cacheWrite;
const isError = (u: Usage | null) => !u || u.stopReason === "error" || u.stopReason === "aborted";
/** A call's cost if `key` served it: the part `key` still has cached is read, the rest written. */
function modelledCost(key: string, u: Usage, last: LastCalls, now: number): number {
	if (isError(u)) return 0;
	const T = promptOf(u);
	const K = Math.min(T, warmTokens(last, key, now));
	return callCost(priceOf(key), K, T - K, u.output).usd;
}
const choiceKey = (c: { tier: string; effort: string } | null) => (c ? `${c.tier}/${c.effort}` : "-");

// Feature fields compared in the fidelity check (recorded engine.inputs vs recomputed).
const FEATURE_FIELDS = ["taskChars", "taskPathsMentioned", "taskHasTraceback", "taskCodeBlocks", "calls", "callsSinceAnchor",
	"failedCommandsInARow", "failingTestRunsInARow", "maxSameFileEdits", "callsWithoutProgress", "testsPassAfterFailure",
	"callsSinceTestsPassed", "quietCallsWithProgress", "successfulEdits", "testRuns", "lastPromptTokens", "lastOutputTokens",
	"newTokensSinceLastCall", "avgOutputTokens"] as const;

// ------------------------------------------------------------------ transcript -> decision points
interface Point { msgs: Msg[]; assistant: Msg; rec: Rec }

function decisionPoints(sessionFile: string, records: Rec[]): { points?: Point[]; skip?: string } {
	const entries = readFileSync(sessionFile, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
	const live: { id: string; msg: Msg }[] = [];
	const snapshots: { msgs: Msg[]; assistant: Msg }[] = [];
	for (const e of entries) {
		if (typeof e.type === "string" && e.type.includes("compaction")) return { skip: "compaction in the transcript (not handled by the replay)" };
		if (e.type === "context_edit") {
			const i = live.findIndex((x) => x.id === e.targetId);
			if (i < 0) continue;
			if (e.replacement === null || e.replacement === undefined) live.splice(i, 1);
			else if (e.replacement && typeof e.replacement === "object" && "role" in e.replacement) live[i] = { id: live[i]!.id, msg: e.replacement as Msg };
			else return { skip: `context_edit with a replacement the replay does not read (${JSON.stringify(e.replacement).slice(0, 80)})` };
			continue;
		}
		if (e.type !== "message" || !e.message) continue;
		const m = e.message as Msg;
		if (m.role === "assistant") snapshots.push({ msgs: live.map((x) => x.msg), assistant: m });
		live.push({ id: e.id, msg: m });
	}
	const recs = records.filter((r) => r.level === "session");
	if (recs.length !== snapshots.length) return { skip: `${recs.length} session decision records but ${snapshots.length} model calls in the transcript` };
	const points: Point[] = [];
	for (let k = 0; k < recs.length; k++) {
		const a = snapshots[k]!.assistant;
		const r = recs[k];
		if (r.actual && (r.actual.model !== a.model || r.actual.provider !== a.provider)) return { skip: `call ${k + 1}: record says ${r.actual.provider}/${r.actual.model}, transcript ${a.provider}/${a.model}` };
		points.push({ msgs: snapshots[k]!.msgs, assistant: a, rec: r });
	}
	return { points };
}

// ------------------------------------------------------------------ one trial
interface Row { call: number; reason: string; recorded: string; recordedRule: string; replay: string; replayRule: string; same: boolean; note: string }
interface TrialResult {
	config: string; task: string; trial: string; reward: number | null; engine: string; plugin: string; policyRecorded: string;
	skipped?: string;
	decisions: number; changed: number; firstChange: number | null; ruleDiffs: number;
	switchesRecorded: number; switchesReplay: number;
	refusalsRecorded: number; refusalsAvoided: number; refusalSecondsAvoided: number;
	callsOntoCheap: number; callsOffCheap: number; adviceMissing: number;
	paidUsd: number; modelledRecordedUsd: number; modelledReplayUsd: number;
	featureMismatches: Record<string, number>; featurePointsChecked: number;
	rows: Row[];
}

async function replayTrial(cfg: string, task: string, trialDir: string, reward: number | null): Promise<TrialResult> {
	const records: Rec[] = readFileSync(join(trialDir, "agent", "copperline", "decisions.jsonl"), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
	const sessDir = join(trialDir, "agent", "pi", "sessions");
	const res: TrialResult = {
		config: cfg, task, trial: trialDir.split(/[\\/]/).pop()!, reward,
		engine: records[0]?.engine?.name ?? "-", plugin: records[0]?.plugin_version ?? "-", policyRecorded: records[0]?.policy_version ?? "-",
		decisions: 0, changed: 0, firstChange: null, ruleDiffs: 0, switchesRecorded: 0, switchesReplay: 0,
		refusalsRecorded: 0, refusalsAvoided: 0, refusalSecondsAvoided: 0, callsOntoCheap: 0, callsOffCheap: 0, adviceMissing: 0,
		paidUsd: 0, modelledRecordedUsd: 0, modelledReplayUsd: 0, featureMismatches: {}, featurePointsChecked: 0, rows: [],
	};
	if (records.some((r) => r.mode === "pinned")) { res.skipped = "pinned run (routing off): nothing to replay"; return res; }
	const files = existsSync(sessDir) ? readdirSync(sessDir).filter((f) => f.endsWith(".jsonl")) : [];
	if (files.length !== 1) { res.skipped = `${files.length} Pi session files`; return res; }
	const built = decisionPoints(join(sessDir, files[0]!), records);
	if (!built.points) { res.skipped = built.skip; return res; }
	const points = built.points;

	// The recorded path, priced by the same cost model as the replay.
	const lastRec: LastCalls = new Map();
	const recCum: number[] = [];
	let cum = 0;
	for (const p of points) {
		const u: Usage = p.rec.actual;
		const now = Date.parse(p.rec.ts);
		if (u) {
			const key = `${u.provider}/${u.model}`;
			cum += modelledCost(key, u, lastRec, now);
			res.paidUsd += u.costUsd ?? 0;
			if (!isError(u)) lastRec.set(key, { at: now + (u.durationMs ?? 0), promptTokens: promptOf(u) });
			if (isError(u)) res.refusalsRecorded += 1;
		}
		if (p.rec.switched_model) res.switchesRecorded += 1;
		recCum.push(cum);
	}
	res.modelledRecordedUsd = cum;

	const rules = new RulesEngine();
	const lastRep: LastCalls = new Map();
	let st: RouterState = initialState();
	let prev: Choice | null = null;
	let repCum = 0;
	let diverged = false;
	for (let k = 0; k < points.length; k++) {
		const p = points[k]!;
		const rec = p.rec;
		const now = Date.parse(rec.ts);
		const reason = rec.reason as "user" | "continuation" | "retry";
		const feats: SessionFeatures = computeFeatures(p.msgs, { anchorCall: st.anchorCall, now });
		const sideSpent = (rec.engine?.inputs?.spentUsd ?? 0) - feats.spentUsd; // judge and sub-task spend, as recorded
		const delta = repCum - (k > 0 ? recCum[k - 1]! : 0);
		feats.spentUsd += sideSpent + delta;

		if (!diverged && rec.engine?.inputs) {
			res.featurePointsChecked += 1;
			for (const f of FEATURE_FIELDS) {
				if (JSON.stringify((feats as any)[f]) !== JSON.stringify(rec.engine.inputs[f])) res.featureMismatches[f] = (res.featureMismatches[f] ?? 0) + 1;
			}
		}

		const estimate = (from: Choice | null, to: Choice) => estimateSwitch({
			prefixTokens: feats.lastPromptTokens, newTokens: feats.newTokensSinceLastCall, expectedOutputTokens: feats.avgOutputTokens,
			secondsSinceLastCall: feats.secondsSinceLastCall, compactedSinceLastCall: false,
			from: from ? { price: priceOf(tierModel(pol, from.tier)), effort: from.effort } : null,
			to: { price: priceOf(tierModel(pol, to.tier)), effort: to.effort },
			effortChanging: !!from && from.tier === to.tier && from.effort !== to.effort,
			toWarmTokens: warmTokens(lastRep, tierModel(pol, to.tier), now),
		});
		const cold = !prev || !estimate(prev, prev).cacheWarm;
		const every = pol.no_switch.ask_engine_every_calls;
		const consult = !prev || reason === "user" || cold || (every > 0 && feats.calls > 0 && feats.calls % every === 0);
		let advice: EngineAdvice | null = null;
		if (consult) {
			if (res.engine === "rules") advice = await rules.suggest({ taskText: taskTextOf(p.msgs), features: feats, current: prev, reason, level: "session" });
			else if (rec.engine?.consulted && rec.engine.output) advice = rec.engine.output as EngineAdvice;
			else res.adviceMissing += 1;
		}
		const providerError = reason === "retry" ? (rec.policy?.provider_error ?? null) : null;
		const d = decide(pol, { reason, level: "session", previous: prev, advice, features: feats, state: st, estimate, providerError });
		st = { ...st, ...d.stateUpdate };

		// Which call is made, and with what usage.
		const recUsage: Usage | null = rec.actual;
		const recTier = rec.chosen.tier;
		let usage = recUsage;
		let note = "";
		let skipNext = false;
		if (recUsage && isError(recUsage) && d.choice.tier !== recTier) {
			const next = points[k + 1];
			if (next && next.rec.reason === "retry") {
				usage = next.rec.actual;
				skipNext = true;
				res.refusalsAvoided += 1;
				res.refusalSecondsAvoided += (recUsage.durationMs ?? 0) / 1000;
				note = `the recorded ${recTier} call was refused (${String(recUsage.errorMessage ?? "").slice(0, 40)}); the replay sends it to ${d.choice.tier} and uses the recorded retry's usage`;
			}
		}
		const key = tierModel(pol, d.choice.tier);
		if (usage) {
			repCum += modelledCost(key, usage, lastRep, now);
			if (!isError(usage)) lastRep.set(key, { at: now + (usage.durationMs ?? 0), promptTokens: promptOf(usage) });
		}
		if (prev && prev.tier !== d.choice.tier) res.switchesReplay += 1;
		if (d.choice.tier === "cheap" && recTier !== "cheap") res.callsOntoCheap += 1;
		if (d.choice.tier !== "cheap" && recTier === "cheap") res.callsOffCheap += 1;

		const same = d.choice.tier === recTier && d.choice.effort === rec.chosen.effort;
		const recRule = String(rec.policy?.rule ?? "");
		res.decisions += 1;
		if (!same) { res.changed += 1; if (res.firstChange === null) res.firstChange = rec.call_index; diverged = true; }
		if (d.rule !== recRule) res.ruleDiffs += 1;
		res.rows.push({ call: rec.call_index, reason, recorded: choiceKey(rec.chosen), recordedRule: recRule, replay: choiceKey(d.choice), replayRule: d.rule, same, note });

		prev = d.choice;
		if (skipNext) {
			res.rows.push({ call: points[k + 1]!.rec.call_index, reason: "retry", recorded: choiceKey(points[k + 1]!.rec.chosen), recordedRule: String(points[k + 1]!.rec.policy?.rule ?? ""), replay: "(no retry)", replayRule: "-", same: false, note: "retry not needed in the replay" });
			k += 1;
			// The recorded path's cost through the retry is in recCum[k]; the replay's is repCum.
		}
	}
	res.modelledReplayUsd = repCum;
	return res;
}

// ------------------------------------------------------------------ main
function loadJson(p: string): any { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } }

async function main() {
	const results: TrialResult[] = [];
	const runs = join(REPO, "runs");
	for (const job of readdirSync(runs).sort()) {
		const m = JOB.exec(job);
		if (!m || m[1] !== split || !configs.has(m[2]!)) continue;
		const jdir = join(runs, job);
		for (const t of readdirSync(jdir).sort()) {
			const tdir = join(jdir, t);
			const res = loadJson(join(tdir, "result.json"));
			if (!res || !res.agent_execution) continue; // agent never ran: not counted, nothing to replay
			const dec = join(tdir, "agent", "copperline", "decisions.jsonl");
			if (!existsSync(dec)) continue;
			const recs = readFileSync(dec, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
			const last = recs[recs.length - 1];
			// Tuning: a trial that ended on an error is not counted. Held-out: every trial counts as it
			// ended (a throttled trial often hits Harbor's time limit in the middle of Pi's retries).
			if (split === "tuning" && last?.actual?.stopReason === "error") continue;
			const reward = res.verifier_result?.rewards?.reward ?? null;
			results.push(await replayTrial(m[2]!, m[3]!, tdir, reward));
		}
	}

	const lines: string[] = [];
	const usd = (x: number) => `$${x.toFixed(4)}`;
	lines.push(`Replay of policy ${pol.version} (${policyPath}) over ${split} runs of ${[...configs].join(", ")}.`, "");
	lines.push("| Config | Task | Trial | Reward | Recorded under | Decisions | Changed | First change (call) | Rule text differs | Switches rec → replay | Refusals rec / avoided | Calls onto / off cheap | Advice missing | Paid | Modelled rec → replay |");
	lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
	for (const r of results) {
		if (r.skipped) { lines.push(`| ${r.config} | ${r.task} | ${r.trial.slice(-7)} | ${r.reward} | plugin ${r.plugin}, policy ${r.policyRecorded} | skipped: ${r.skipped} |||||||||| `); continue; }
		lines.push(`| ${r.config} | ${r.task} | ${r.trial.slice(-7)} | ${r.reward} | plugin ${r.plugin}, policy ${r.policyRecorded} | ${r.decisions} | ${r.changed} | ${r.firstChange ?? "-"} | ${r.ruleDiffs} | ${r.switchesRecorded} → ${r.switchesReplay} | ${r.refusalsRecorded} / ${r.refusalsAvoided} | ${r.callsOntoCheap} / ${r.callsOffCheap} | ${r.adviceMissing} | ${usd(r.paidUsd)} | ${usd(r.modelledRecordedUsd)} → ${usd(r.modelledReplayUsd)} |`);
	}
	lines.push("", "| Config | Trials replayed | Skipped | Decisions | Changed | Trials with a change | Switches rec → replay | Refusals rec / avoided (s saved) | Calls onto / off cheap | Advice missing | Paid | Modelled rec → replay | Feature fields that differ (points checked) |");
	lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
	for (const c of [...configs]) {
		const rs = results.filter((r) => r.config === c && !r.skipped);
		const sk = results.filter((r) => r.config === c && r.skipped).length;
		const sum = (f: (r: TrialResult) => number) => rs.reduce((a, r) => a + f(r), 0);
		const fm: Record<string, number> = {};
		for (const r of rs) for (const [k, v] of Object.entries(r.featureMismatches)) fm[k] = (fm[k] ?? 0) + v;
		const fmText = Object.keys(fm).length ? Object.entries(fm).map(([k, v]) => `${k} ×${v}`).join(", ") : "none";
		lines.push(`| ${c} | ${rs.length} | ${sk} | ${sum((r) => r.decisions)} | ${sum((r) => r.changed)} | ${rs.filter((r) => r.changed > 0).length} | ${sum((r) => r.switchesRecorded)} → ${sum((r) => r.switchesReplay)} | ${sum((r) => r.refusalsRecorded)} / ${sum((r) => r.refusalsAvoided)} (${sum((r) => r.refusalSecondsAvoided).toFixed(1)}) | ${sum((r) => r.callsOntoCheap)} / ${sum((r) => r.callsOffCheap)} | ${sum((r) => r.adviceMissing)} | ${usd(sum((r) => r.paidUsd))} | ${usd(sum((r) => r.modelledRecordedUsd))} → ${usd(sum((r) => r.modelledReplayUsd))} | ${fmText} (${sum((r) => r.featurePointsChecked)}) |`);
	}
	const changedTrials = results.filter((r) => !r.skipped && (r.changed > 0 || r.ruleDiffs > 0));
	if (changedTrials.length && (verbose || changedTrials.length <= 6)) {
		lines.push("", "Decisions that differ (tier/effort, or the rule text):", "");
		for (const r of changedTrials) {
			lines.push(`- ${r.config} ${r.task} ${r.trial.slice(-7)}:`);
			for (const row of r.rows) if (!row.same || row.recordedRule !== row.replayRule) lines.push(`  - call ${row.call} (${row.reason}): recorded ${row.recorded} [${row.recordedRule}] → replay ${row.replay} [${row.replayRule}]${row.note ? ` — ${row.note}` : ""}`);
		}
	}
	const text = lines.join("\n") + "\n";
	process.stdout.write(text);
	if (outDir) {
		const d = resolve(outDir);
		mkdirSync(d, { recursive: true });
		writeFileSync(join(d, "results.json"), JSON.stringify({ policy: policyPath, policy_version: pol.version, split, configs: [...configs], results }, null, 1) + "\n");
		writeFileSync(join(d, "README-table.md"), text);
	}
}

await main();
